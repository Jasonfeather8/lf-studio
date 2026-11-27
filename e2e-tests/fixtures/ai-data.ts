import { expect, Page } from "@playwright/test";

export const SUPABASE_URL = "https://ztbhwbkqiknsoqflofqr.supabase.co";
export const SUPABASE_KEY = "sb_publishable_XtC1vNvKqq0ui0-tZ2sGDQ_SM9BotEs";

/**
 * Lê o token da sessão que o app guardou no navegador. Os dados semeados pelas
 * chamadas abaixo passam pelas mesmas políticas de RLS do usuário logado.
 */
export async function lerTokenDaSessao(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    const chave = Object.keys(localStorage).find((chaveLocal) => chaveLocal.includes("-auth-token"));
    if (!chave) return null;

    const bruto = localStorage.getItem(chave);
    if (!bruto) return null;

    try {
      const dados = JSON.parse(bruto);
      return dados?.access_token ?? dados?.currentSession?.access_token ?? null;
    } catch {
      return null;
    }
  });

  expect(token, "não encontrei a sessão do Supabase no navegador").toBeTruthy();
  return token as string;
}

const cabecalhos = (token: string) => ({
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

export async function buscar(page: Page, token: string, caminho: string): Promise<any[]> {
  const resposta = await page.request.get(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    headers: cabecalhos(token),
  });
  expect(resposta.ok(), `GET ${caminho} devolveu ${resposta.status()}`).toBeTruthy();
  return (await resposta.json()) as any[];
}

export async function inserir(
  page: Page,
  token: string,
  tabela: string,
  linhas: unknown,
): Promise<void> {
  await inserirRetornando(page, token, tabela, linhas);
}

/** Igual a `inserir`, mas devolve as linhas gravadas (para reusar os ids). */
export async function inserirRetornando(
  page: Page,
  token: string,
  tabela: string,
  linhas: unknown,
): Promise<any[]> {
  const resposta = await page.request.post(`${SUPABASE_URL}/rest/v1/${tabela}`, {
    headers: { ...cabecalhos(token), Prefer: "return=representation" },
    data: linhas,
  });
  const detalhe = resposta.ok() ? "" : ` — ${await resposta.text()}`;
  expect(resposta.ok(), `POST ${tabela} devolveu ${resposta.status()}${detalhe}`).toBeTruthy();
  return (await resposta.json()) as any[];
}

/** Identificador do usuário logado, lido do próprio token da sessão. */
export function uidDoToken(token: string): string {
  const payload = token.split(".")[1];
  const dados = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  return dados.sub as string;
}
