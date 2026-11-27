import { expect, Page, Locator } from "@playwright/test";

export const SENHA_PADRAO = "TesteIa2026!";

/**
 * Cria um profissional (papel admin) pelo cadastro real da tela de login e deixa
 * a sessão aberta. O papel vem de user_metadata e é normalizado pelo trigger.
 */
export async function entrarComoAdmin(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Criar Conta/i }).click();
  await expect(page.getByText("Cadastro de Profissional")).toBeVisible();

  await page.getByPlaceholder("Seu nome").fill("Admin Bateria IA");
  await page.getByPlaceholder("Registro Profissional").fill("CREFITO-123456");
  await page.getByPlaceholder("exemplo@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(SENHA_PADRAO);
  await page.getByRole("button", { name: /Criar Minha Conta/i }).click();

  // Com a confirmação de e-mail desativada, o cadastro já abre a sessão e o app entra.
  try {
    await page.waitForURL(/\/dashboard$/, { timeout: 20000 });
    return;
  } catch {
    // Instância que exige entrar manualmente depois do cadastro.
  }

  await page.getByPlaceholder("exemplo@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(SENHA_PADRAO);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** Abre o painel de conversa pelo item "Inteligência Artificial" da sidebar. */
export async function abrirPainel(page: Page): Promise<Locator> {
  await page
    .getByTestId("app-sidebar")
    .getByRole("button", { name: "Inteligência Artificial" })
    .click();

  const painel = page.getByTestId("ai-chat-panel");
  await expect(painel).toBeVisible();
  return painel;
}

/** Abre a lista interna de conversas do painel. */
export async function abrirGaveta(painel: Locator): Promise<Locator> {
  await painel.getByRole("button", { name: "Conversas" }).click();
  const gaveta = painel.locator("aside");
  await expect(gaveta.getByRole("heading", { name: "Conversas" })).toBeVisible();
  return gaveta;
}
