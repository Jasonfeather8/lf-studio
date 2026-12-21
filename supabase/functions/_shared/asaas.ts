/**
 * Cliente HTTP compartilhado da API do Asaas.
 *
 * O ambiente e a chave de acesso são definidos apenas pelos segredos do projeto:
 * ASAAS_BASE_URL (produção: https://api.asaas.com/v3 ou sandbox) e ASAAS_API_KEY.
 * Nenhuma credencial é escrita no código e a ausência de um segredo falha explicitamente.
 */

export function asaasConfig() {
  const baseUrl = (Deno.env.get('ASAAS_BASE_URL') ?? '').trim();
  const apiKey = (Deno.env.get('ASAAS_API_KEY') ?? '').trim();
  if (!baseUrl) throw new Error('Segredo ASAAS_BASE_URL não configurado.');
  if (!apiKey) throw new Error('Segredo ASAAS_API_KEY não configurado.');
  const normalized = baseUrl.replace(/\/+$/, '');
  return { baseUrl: normalized, apiKey, sandbox: normalized.includes('sandbox') };
}

export async function asaasFetch(path: string, init?: RequestInit) {
  const { baseUrl, apiKey } = asaasConfig();
  const headers = new Headers(init?.headers);
  headers.set('content-type', 'application/json');
  headers.set('accept', 'application/json');
  headers.set('User-Agent', 'lf-studio/1.0');
  headers.set('access_token', apiKey);

  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(`Asaas ${response.status}: ${JSON.stringify(body)}`);
  }

  return body;
}

/** Endereço público da página de checkout do Asaas, conforme o ambiente definido pelos segredos do projeto. */
export function asaasCheckoutUrl(id: string) {
  const { sandbox } = asaasConfig();
  const host = sandbox ? 'https://sandbox.asaas.com' : 'https://asaas.com';
  return `${host}/checkoutSession/show?id=${id}`;
}
