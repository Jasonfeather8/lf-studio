/**
 * Cliente HTTP compartilhado da API do Asaas.
 *
 * A URL base e a chave de acesso vêm dos segredos do projeto:
 * ASAAS_BASE_URL (sandbox: https://api-sandbox.asaas.com/v3) e ASAAS_API_KEY.
 * Nenhuma credencial é escrita no código.
 */

export const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api-sandbox.asaas.com/v3';
export const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY') ?? '';

export async function asaasFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('content-type', 'application/json');
  headers.set('accept', 'application/json');
  headers.set('User-Agent', 'lf-studio/1.0');
  headers.set('access_token', ASAAS_API_KEY);

  const response = await fetch(`${ASAAS_BASE_URL}${path}`, { ...init, headers });
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(`Asaas ${response.status}: ${JSON.stringify(body)}`);
  }

  return body;
}

/** Endereço público da página de checkout do Asaas, conforme o ambiente configurado. */
export function asaasCheckoutUrl(id: string) {
  const host = ASAAS_BASE_URL.includes('sandbox') ? 'https://sandbox.asaas.com' : 'https://asaas.com';
  return `${host}/checkoutSession/show?id=${id}`;
}
