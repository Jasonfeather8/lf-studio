import { test, expect, Page } from "@playwright/test";

const PASSWORD = "TesteIa2026!";

/**
 * Cria um profissional (papel admin) pelo cadastro real da tela de login e deixa
 * a sessão aberta. O papel vem de user_metadata e é normalizado pelo trigger.
 */
async function entrarComoAdmin(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Criar Conta/i }).click();
  await expect(page.getByText("Cadastro de Profissional")).toBeVisible();

  await page.getByPlaceholder("Seu nome").fill("Admin Bateria IA");
  await page.getByPlaceholder("Registro Profissional").fill("CREFITO-123456");
  await page.getByPlaceholder("exemplo@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: /Criar Minha Conta/i }).click();

  // Com a confirmação de e-mail desativada, o cadastro já abre a sessão e o app entra.
  try {
    await page.waitForURL(/\/dashboard$/, { timeout: 20000 });
    return;
  } catch {
    // Instância que exige entrar manualmente depois do cadastro.
  }

  await expect(page.getByText("Conta criada com sucesso! Você já pode entrar.")).toBeVisible();
  await page.getByPlaceholder("exemplo@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("menu de IA abre o painel, preserva o estado e devolve a sidebar", async ({ page }) => {
  await entrarComoAdmin(page, `admin-ia-${Date.now()}@lfstudio-teste.com`);

  const sidebar = page.getByTestId("app-sidebar");

  // Uma navegação client-side antes de abrir o painel, para poder voltar de rota depois.
  await sidebar.getByRole("button", { name: "Pacientes" }).click();
  await expect(page).toHaveURL(/\/patients$/);

  // T-A1: o menu "Inteligência Artificial" aparece para o dono de clínica (admin).
  const menuIa = sidebar.getByRole("button", { name: "Inteligência Artificial" });
  await expect(menuIa).toBeVisible();
  const larguraSidebar = (await sidebar.boundingBox())!.width;

  // T-A2: o clique fecha a sidebar e abre o painel à esquerda, mais largo que ela.
  await menuIa.click();

  const painel = page.getByTestId("ai-chat-panel");
  await expect(painel).toBeVisible();
  await expect(painel.getByRole("heading", { name: "Inteligência Artificial" })).toBeVisible();
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();
  await expect(sidebar).toBeHidden();

  const larguraPainel = (await painel.boundingBox())!.width;
  expect(larguraPainel).toBeGreaterThan(larguraSidebar);

  // T-A4: o restante do sistema continua visível e operável à direita.
  await expect(page.getByRole("heading", { name: "Painel de Controle" })).toBeVisible();

  // T-A6: trocar de rota com o painel aberto não reinicia o chat.
  const composer = painel.getByPlaceholder("Escreva sua mensagem...");
  await composer.fill("Rascunho de teste");
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(painel).toBeVisible();
  await expect(composer).toHaveValue("Rascunho de teste");

  // T-A3: o botão voltar fecha o chat e restaura a sidebar.
  await painel.getByRole("button", { name: "Voltar" }).click();
  await expect(painel).toHaveCount(0);
  await expect(sidebar).toBeVisible();
});

test("painel de IA ocupa a tela inteira no mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComoAdmin(page, `admin-ia-mobile-${Date.now()}@lfstudio-teste.com`);

  await page.getByRole("button", { name: "Abrir menu" }).click();
  const sidebar = page.getByTestId("app-sidebar");
  await sidebar.getByRole("button", { name: "Inteligência Artificial" }).click();

  // T-A5: abaixo de 1024px o painel toma a largura toda.
  const painel = page.getByTestId("ai-chat-panel");
  await expect(painel).toBeVisible();
  const larguraPainel = (await painel.boundingBox())!.width;
  expect(larguraPainel).toBeGreaterThan(380);
});
