import { supabase } from '@/integrations/supabase/client';
import { AiChatStage } from '../types';

export interface AiChatMetaEvent {
  conversation_id: string;
  user_message_id: string;
}

export interface AiChatStatusEvent {
  stage: AiChatStage;
  label: string;
}

export interface AiChatRetryEvent {
  attempt: number;
  max_attempts: number;
  message: string;
}

export interface AiChatDeltaEvent {
  text: string;
}

export interface AiChatDoneEvent {
  conversation_id: string;
  message_id: string;
  content: string;
  tokens: number | null;
}

export interface AiChatErrorEvent {
  code: string;
  message: string;
  retryable: boolean;
}

/**
 * Falha ao abrir a conversa (antes de qualquer resposta). Carrega o código e se
 * vale a pena tentar de novo, para a tela montar o cartão de erro.
 */
export class AiChatRequestError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, code: string, retryable: boolean) {
    super(message);
    this.name = 'AiChatRequestError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface AiChatStreamHandlers {
  onMeta?: (data: AiChatMetaEvent) => void;
  onStatus?: (data: AiChatStatusEvent) => void;
  onRetry?: (data: AiChatRetryEvent) => void;
  onDelta?: (data: AiChatDeltaEvent) => void;
  onDone?: (data: AiChatDoneEvent) => void;
  onError?: (data: AiChatErrorEvent) => void;
}

/**
 * A resposta do chat chega em SSE, e `functions.invoke` devolve o corpo já
 * interpretado — não há como consumir o stream. Por isso aqui usamos `fetch`.
 * A URL e a chave são lidas do próprio cliente para não duplicar a configuração
 * do arquivo gerado em `integrations/supabase/client.ts`.
 */
const readClientConfig = (): { url: string; key: string } => {
  const internals = supabase as unknown as { supabaseUrl?: string; supabaseKey?: string };
  const url = internals.supabaseUrl;
  const key = internals.supabaseKey;

  if (!url || !key) {
    throw new Error('Não foi possível identificar a configuração do servidor.');
  }

  return { url, key };
};

const parseBlock = (block: string): { event: string; payload: Record<string, unknown> } | null => {
  let event = 'message';
  const dataLines: string[] = [];

  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trim());
    }
  }

  if (dataLines.length === 0) return null;

  try {
    return { event, payload: JSON.parse(dataLines.join('\n')) as Record<string, unknown> };
  } catch {
    return null;
  }
};

const dispatch = (block: string, handlers: AiChatStreamHandlers): void => {
  const parsed = parseBlock(block);
  if (!parsed) return;

  const { event, payload } = parsed;
  const cast = <T,>(value: Record<string, unknown>) => value as unknown as T;

  switch (event) {
    case 'meta':
      handlers.onMeta?.(cast<AiChatMetaEvent>(payload));
      break;
    case 'status':
      handlers.onStatus?.(cast<AiChatStatusEvent>(payload));
      break;
    case 'retry':
      handlers.onRetry?.(cast<AiChatRetryEvent>(payload));
      break;
    case 'delta':
      handlers.onDelta?.(cast<AiChatDeltaEvent>(payload));
      break;
    case 'done':
      handlers.onDone?.(cast<AiChatDoneEvent>(payload));
      break;
    case 'error':
      handlers.onError?.(cast<AiChatErrorEvent>(payload));
      break;
    default:
      break;
  }
};

/** Traduz a resposta HTTP sem sucesso em um código que a tela entende. */
const describeHttpFailure = (status: number, detail: string | null): AiChatRequestError => {
  if (status === 401) {
    return new AiChatRequestError(
      detail ?? 'Sua sessão expirou. Entre novamente para continuar.',
      'SESSION_EXPIRED',
      false,
    );
  }
  if (status === 403) {
    return new AiChatRequestError(
      detail ?? 'Sua conta não tem acesso a este recurso.',
      'FORBIDDEN',
      false,
    );
  }
  if (status === 429) {
    return new AiChatRequestError(
      detail ?? 'Muitos pedidos em sequência. Aguarde alguns instantes.',
      'RATE_LIMITED',
      true,
    );
  }
  if (status >= 500) {
    return new AiChatRequestError(
      detail ?? 'O serviço de inteligência artificial está indisponível no momento.',
      'SERVER_ERROR',
      true,
    );
  }
  return new AiChatRequestError(
    detail ?? 'Não foi possível falar com a inteligência artificial.',
    'CONNECTION',
    true,
  );
};

export const aiChatService = {
  /**
   * Envia uma mensagem e acompanha a resposta em tempo real. O stream é lido até
   * o fim, mesmo depois de `done`: é o que permite a função concluir a
   * compactação da conversa antes de encerrar.
   */
  send: async (params: {
    conversationId: string | null;
    message: string;
    handlers: AiChatStreamHandlers;
    signal?: AbortSignal;
  }): Promise<void> => {
    const { url, key } = readClientConfig();
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;

    if (!token) {
      throw new AiChatRequestError(
        'Sua sessão expirou. Entre novamente para continuar.',
        'SESSION_EXPIRED',
        false,
      );
    }

    const response = await fetch(`${url}/functions/v1/ai-chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        conversation_id: params.conversationId,
        message: params.message,
      }),
      signal: params.signal,
    });

    if (!response.ok) {
      let detail: string | null = null;
      try {
        const payload = (await response.json()) as { error?: unknown };
        if (typeof payload?.error === 'string' && payload.error.trim()) detail = payload.error.trim();
      } catch {
        // corpo sem JSON: a mensagem é montada a partir do status
      }
      throw describeHttpFailure(response.status, detail);
    }

    if (!response.body) {
      throw new AiChatRequestError(
        'A resposta da inteligência artificial chegou vazia.',
        'CONNECTION',
        true,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          dispatch(buffer.slice(0, boundary), params.handlers);
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf('\n\n');
        }
      }

      if (buffer.trim()) dispatch(buffer, params.handlers);
    } finally {
      reader.releaseLock();
    }
  },
};
