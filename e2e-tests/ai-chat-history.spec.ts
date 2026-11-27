import { test, expect } from "@playwright/test";
import { abrirGaveta, abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";

// A resposta depende de uma chamada real ao modelo.
test.setTimeout(180000);

test("primeira mensagem gera o título e o histórico reabre ao trocar de conversa", async ({
  page,
}) => {
  await entrarComoAdmin(page, `admin-hist-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  // O envio só habilita depois que a conversa inicial termina de carregar.
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();
  const enviar = painel.getByRole("button", { name: "Enviar" });

  const pergunta = "Olá, preciso de ajuda com um paciente";
  await painel.getByPlaceholder("Escreva sua mensagem...").fill(pergunta);
  await expect(enviar).toBeEnabled();
  await enviar.click();

  const bolhaUsuario = painel.getByTestId("ai-message-user");
  await expect(bolhaUsuario).toHaveText(new RegExp(pergunta));

  // A resposta do modelo chega de verdade (o balão nasce vazio e é preenchido).
  const resposta = painel.getByTestId("ai-message-assistant");
  await expect(resposta).toHaveText(/\w{2,}/, { timeout: 150000 });

  // T-B11: o título automático vem da primeira mensagem.
  await expect(painel.locator("header").getByText(pergunta, { exact: true })).toBeVisible();

  // T-B4: outra conversa limpa a tela e voltar para a primeira recarrega o histórico.
  const gaveta = await abrirGaveta(painel);
  await gaveta.getByRole("button", { name: "Nova conversa" }).click();
  await expect(bolhaUsuario).toHaveCount(0);

  const gavetaComDuas = await abrirGaveta(painel);
  await gavetaComDuas.getByRole("button", { name: new RegExp(pergunta) }).click();
  await expect(bolhaUsuario).toHaveText(new RegExp(pergunta));
});
