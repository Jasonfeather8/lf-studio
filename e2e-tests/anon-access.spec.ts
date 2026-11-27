import { test, expect, Page } from "@playwright/test";

// A chave publicável é a mesma que o navegador recebe: ela não autentica ninguém.
const SUPABASE_URL = "https://ztbhwbkqiknsoqflofqr.supabase.co";
const CHAVE_PUBLICA = "sb_publishable_XtC1vNvKqq0ui0-tZ2sGDQ_SM9BotEs";

/** Consulta a API de dados sem sessão, como faria um visitante anônimo. */
async function lerSemSessao(page: Page, tabela: string) {
  const resposta = await page.request.get(
    `${SUPABASE_URL}/rest/v1/${tabela}?select=id&limit=1&apikey=${CHAVE_PUBLICA}`,
  );

  return { status: resposta.status(), corpo: await resposta.text() };
}

test("um visitante anônimo não lê dados de clínicas e pacientes", async ({ page }) => {
  for (const tabela of ["profiles", "patients", "prescriptions", "exercises"]) {
    const { status, corpo } = await lerSemSessao(page, tabela);

    expect(status, `${tabela} não deveria ser legível sem sessão`).toBeGreaterThanOrEqual(400);
    expect(corpo, `${tabela} deveria negar por permissão`).toContain("permission denied");
  }
});

test("um visitante anônimo não vê assinaturas, pagamentos nem webhooks", async ({ page }) => {
  for (const tabela of ["subscription_payments", "asaas_webhook_events", "plan_features"]) {
    const { status, corpo } = await lerSemSessao(page, tabela);

    // Sem sessão a resposta é uma negativa ou uma lista vazia — nunca dados.
    if (status === 200) {
      expect(corpo, `${tabela} não deveria devolver linhas`).toBe("[]");
    } else {
      expect(status, `${tabela} deveria negar por permissão`).toBeGreaterThanOrEqual(400);
      expect(corpo, `${tabela} deveria negar por permissão`).toContain("permission denied");
    }
  }
});

test("um visitante anônimo não grava nas tabelas da plataforma", async ({ page }) => {
  const resposta = await page.request.post(`${SUPABASE_URL}/rest/v1/plans?apikey=${CHAVE_PUBLICA}`, {
    data: { code: "anon-teste", name: "Anon teste", price_monthly: 0 },
  });

  expect(resposta.ok(), "a gravação anônima deveria ser recusada").toBe(false);
  expect(await resposta.text()).toContain("permission denied");
});
