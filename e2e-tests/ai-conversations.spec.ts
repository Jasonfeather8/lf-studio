import { test, expect, Page, Locator } from "@playwright/test";

const PASSWORD = "TesteIa2026!";

async function entrarComoAdmin(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Criar Conta/i }).click();
  await expect(page.getByText("Cadastro de Profissional")).toBeVisible();

  await page.getByPlaceholder("Seu nome").fill("Admin Bateria IA");
  await page.getByPlaceholder("Registro Profissional").fill("CREFITO-123456");
  await page.getByPlaceholder("exemplo@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: /Criar Minha Conta/i }).click();

  try {
    await page.waitForURL(/\/dashboard$/, { timeout: 20000 });
    return;
  } catch {
    // Instância que exige entrar manualmente depois do cadastro.
  }

  await page.getByPlaceholder("exemplo@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function abrirPainel(page: Page): Promise<Locator> {
  await page
    .getByTestId("app-sidebar")
    .getByRole("button", { name: "Inteligência Artificial" })
    .click();

  const painel = page.getByTestId("ai-chat-panel");
  await expect(painel).toBeVisible();
  return painel;
}

async function abrirGaveta(painel: Locator): Promise<Locator> {
  await painel.getByRole("button", { name: "Conversas" }).click();
  const gaveta = painel.locator("aside");
  await expect(gaveta.getByRole("heading", { name: "Conversas" })).toBeVisible();
  return gaveta;
}

async function renomearPrimeiraConversa(gaveta: Locator, titulo: string) {
  await gaveta.getByRole("button", { name: "Renomear conversa" }).first().click();
  await gaveta.locator("input").fill(titulo);
  await gaveta.getByRole("button", { name: "Salvar nome" }).click();
  await expect(gaveta.getByText(titulo, { exact: true })).toBeVisible();
}

test("conversas: criação automática, renomear, persistir e abrir a última usada", async ({
  page,
}) => {
  await entrarComoAdmin(page, `admin-conv-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  // T-B1 + T-B3: no primeiro acesso a conversa é criada e aparece na lista interna.
  const gaveta = await abrirGaveta(painel);
  await expect(gaveta.getByText("Nova conversa", { exact: true })).toBeVisible();

  // T-B5: renomear a conversa persiste.
  await renomearPrimeiraConversa(gaveta, "Conversa renomeada");
  await gaveta.getByRole("button", { name: "Fechar lista" }).click();

  // T-B9: o histórico da conversa sobrevive ao recarregamento.
  await page.reload();
  const painelRecarregado = page.getByTestId("ai-chat-panel");
  await expect(painelRecarregado).toBeVisible();
  const gavetaRecarregada = await abrirGaveta(painelRecarregado);
  await expect(gavetaRecarregada.getByText("Conversa renomeada", { exact: true })).toBeVisible();

  // T-B2: a segunda conversa é criada, renomeada e é ela que reabre como última usada.
  await gavetaRecarregada.getByRole("button", { name: "Nova conversa" }).click();
  const gavetaComDuas = await abrirGaveta(painelRecarregado);
  await expect(gavetaComDuas.getByText("Conversa renomeada", { exact: true })).toBeVisible();
  await renomearPrimeiraConversa(gavetaComDuas, "Segunda conversa");
  await gavetaComDuas.getByRole("button", { name: "Fechar lista" }).click();

  await page.reload();
  await expect(
    page.getByTestId("ai-chat-panel").getByText("Segunda conversa", { exact: true }),
  ).toBeVisible();
});

test("excluir conversa pede confirmação antes e só remove ao confirmar", async ({ page }) => {
  await entrarComoAdmin(page, `admin-del-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  const gaveta = await abrirGaveta(painel);
  await renomearPrimeiraConversa(gaveta, "Conversa para excluir");

  // T-B6: excluir pede confirmação.
  await gaveta.getByRole("button", { name: "Excluir conversa" }).first().click();
  await expect(page.getByRole("heading", { name: "Excluir conversa?" })).toBeVisible();

  // T-B7: cancelar não exclui.
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("heading", { name: "Excluir conversa?" })).toHaveCount(0);
  await expect(gaveta.getByText("Conversa para excluir", { exact: true })).toBeVisible();

  // T-B8: confirmar exclui e a lista é atualizada.
  await gaveta.getByRole("button", { name: "Excluir conversa" }).first().click();
  await page.getByRole("button", { name: "Sim, Excluir" }).click();
  await expect(gaveta.getByText("Conversa para excluir", { exact: true })).toHaveCount(0);
  await expect(gaveta.getByText("Nova conversa", { exact: true })).toBeVisible();
});

test("conversas de um usuário não aparecem para outro", async ({ page }) => {
  await entrarComoAdmin(page, `admin-a-${Date.now()}@lfstudio-teste.com`);
  const painelA = await abrirPainel(page);
  const gavetaA = await abrirGaveta(painelA);
  await renomearPrimeiraConversa(gavetaA, "Conversa do admin A");
  await gavetaA.getByRole("button", { name: "Fechar lista" }).click();
  await painelA.getByRole("button", { name: "Voltar" }).click();

  // T-B10: outra conta não enxerga a conversa da primeira.
  await page.getByTestId("app-sidebar").getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await entrarComoAdmin(page, `admin-b-${Date.now()}@lfstudio-teste.com`);

  const painelB = await abrirPainel(page);
  const gavetaB = await abrirGaveta(painelB);
  await expect(gavetaB.getByText("Conversa do admin A")).toHaveCount(0);
  await expect(gavetaB.getByText("Nova conversa", { exact: true })).toBeVisible();
});
