const CHAT_COMPLETIONS_URL = 'https://api.openai.com/v1/chat/completions';

export const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 90_000;
const STREAM_TIMEOUT_MS = 180_000;
const BACKOFF_BASE_MS = 700;

export interface OpenAIModels {
  text: string;
  vision: string;
  compact: string;
}

export interface RetryNotice {
  attempt: number;
  total: number;
}

export class AIRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;

  constructor(message: string, code: string, status: number, retryable: boolean) {
    super(message);
    this.name = 'AIRequestError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export const AI_NOT_CONFIGURED_CODE = 'AI_NOT_CONFIGURED';

export const readApiKey = (): string | null => {
  const key = Deno.env.get('OPENAI_API_KEY')?.trim();
  return key && key.length > 0 ? key : null;
};

export const readModels = (): OpenAIModels => ({
  text: Deno.env.get('AI_MODEL_TEXT')?.trim() || 'gpt-5',
  vision: Deno.env.get('AI_MODEL_VISION')?.trim() || 'gpt-5',
  compact: Deno.env.get('AI_MODEL_COMPACT')?.trim() || 'gpt-5-mini',
});

const isRetryableStatus = (status: number): boolean =>
  status === 408 || status === 409 || status === 429 || status >= 500;

interface FailureInfo {
  message: string;
  code: string;
}

const describeFailure = (status: number, body: string): FailureInfo => {
  if (status === 401) {
    return { message: 'A chave de acesso à IA foi recusada.', code: 'AI_AUTH_FAILED' };
  }
  if (status === 403) {
    return { message: 'A chave de acesso à IA não tem permissão para usar este modelo.', code: 'AI_AUTH_FAILED' };
  }
  if (status === 404) {
    return { message: 'O modelo de IA configurado não está disponível.', code: 'AI_MODEL_UNAVAILABLE' };
  }
  if (status === 429) {
    return {
      message: 'O limite de uso da IA foi atingido. Tente novamente em instantes.',
      code: 'AI_RATE_LIMITED',
    };
  }
  if (status >= 500) {
    return { message: 'O serviço de IA está instável no momento.', code: 'AI_UNAVAILABLE' };
  }

  const detail = body.replace(/\s+/g, ' ').trim().slice(0, 300);
  return {
    message: detail
      ? `A IA não conseguiu processar este pedido: ${detail}`
      : `A IA não conseguiu processar este pedido (código ${status}).`,
    code: 'AI_REQUEST_REJECTED',
  };
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const backoffDelay = (attempt: number): number =>
  BACKOFF_BASE_MS * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);

const requireApiKey = (): string => {
  const apiKey = readApiKey();
  if (!apiKey) {
    throw new AIRequestError('A inteligência artificial ainda não foi ativada.', AI_NOT_CONFIGURED_CODE, 0, false);
  }
  return apiKey;
};

const normalizeError = (error: unknown): AIRequestError =>
  error instanceof AIRequestError
    ? error
    : new AIRequestError(
        'Não foi possível falar com a IA. Verifique a conexão e tente novamente.',
        'AI_UNAVAILABLE',
        0,
        true,
      );

const post = (apiKey: string, payload: Record<string, unknown>, stream: boolean, signal: AbortSignal) =>
  fetch(CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...payload, stream }),
    signal,
  });

/** Envia uma requisição sem streaming, com até 5 tentativas e timeout por tentativa. */
export async function requestChatCompletion(
  payload: Record<string, unknown>,
  onRetry: (notice: RetryNotice) => void,
): Promise<Record<string, unknown>> {
  const apiKey = requireApiKey();
  let lastError: AIRequestError | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await post(apiKey, payload, false, controller.signal);
      if (response.ok) {
        return (await response.json()) as Record<string, unknown>;
      }

      const detail = await response.text().catch(() => '');
      const info = describeFailure(response.status, detail);
      const failure = new AIRequestError(
        info.message,
        info.code,
        response.status,
        isRetryableStatus(response.status),
      );
      if (!failure.retryable || attempt === MAX_ATTEMPTS) throw failure;
      lastError = failure;
    } catch (error) {
      const failure = normalizeError(error);
      if (!failure.retryable || attempt === MAX_ATTEMPTS) throw failure;
      lastError = failure;
    } finally {
      clearTimeout(timer);
    }

    onRetry({ attempt: attempt + 1, total: MAX_ATTEMPTS });
    await sleep(backoffDelay(attempt));
  }

  throw lastError ?? new AIRequestError('Não foi possível falar com a IA.', 'AI_UNAVAILABLE', 0, true);
}

export interface StreamHandle {
  response: Response;
  release: () => void;
}

/**
 * Abre uma resposta em streaming. As tentativas cobrem apenas a abertura da
 * conexão: uma vez que o primeiro byte chegou, repetir duplicaria o texto já
 * enviado ao usuário.
 */
export async function openChatStream(
  payload: Record<string, unknown>,
  onRetry: (notice: RetryNotice) => void,
): Promise<StreamHandle> {
  const apiKey = requireApiKey();
  let lastError: AIRequestError | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);
    let handle: StreamHandle | null = null;

    try {
      const response = await post(apiKey, payload, true, controller.signal);

      if (response.ok && response.body) {
        handle = {
          response,
          release: () => {
            clearTimeout(timer);
            try {
              controller.abort();
            } catch {
              // conexão já encerrada
            }
          },
        };
        return handle;
      }

      const detail = await response.text().catch(() => '');
      const info = describeFailure(response.status, detail);
      const failure = new AIRequestError(
        info.message,
        info.code,
        response.status,
        isRetryableStatus(response.status),
      );
      if (!failure.retryable || attempt === MAX_ATTEMPTS) throw failure;
      lastError = failure;
    } catch (error) {
      const failure = normalizeError(error);
      if (!failure.retryable || attempt === MAX_ATTEMPTS) throw failure;
      lastError = failure;
    } finally {
      if (!handle) clearTimeout(timer);
    }

    onRetry({ attempt: attempt + 1, total: MAX_ATTEMPTS });
    await sleep(backoffDelay(attempt));
  }

  throw lastError ?? new AIRequestError('Não foi possível falar com a IA.', 'AI_UNAVAILABLE', 0, true);
}

/** Percorre as linhas `data:` de um stream SSE. */
export async function* readSseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary = buffer.indexOf('\n');
      while (boundary !== -1) {
        const line = buffer.slice(0, boundary).replace(/\r$/, '').trim();
        buffer = buffer.slice(boundary + 1);
        if (line.startsWith('data:')) {
          yield line.slice('data:'.length).trim();
        }
        boundary = buffer.indexOf('\n');
      }
    }
  } finally {
    reader.releaseLock();
  }
}
