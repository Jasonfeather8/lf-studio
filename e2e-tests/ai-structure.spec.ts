import { test, expect, Locator } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";

// Todos os testes conversam de verdade com o modelo.
test.setTimeout(600000);

/** Envia uma mensagem e devolve a bolha com a nova resposta do modelo. */
async function perguntar(painel: Locator, texto: string): Promise<Locator> {
  await expect(painel.getByText("Carregando conversa")).toHaveCount(0, { timeout: 60000 });
  await expect(painel.getByRole("button", { name: "Parar resposta" })).toHaveCount(0, {
    timeout: 240000,
  });

  const jaEnviadas = await painel.getByTestId("ai-message-user").count();
  await painel.getByPlaceholder("Escreva sua mensagem...").fill(texto);
  await painel.getByRole("button", { name: "Enviar" }).click();
  await expect(painel.getByTestId("ai-message-user")).toHaveCount(jaEnviadas + 1, {
    timeout: 60000,
  });

  const resposta = painel.getByTestId("ai-message-assistant").nth(jaEnviadas);
  await expect(resposta).toHaveText(/\w{2,}/, { timeout: 240000 });
  return resposta;
}

test("a IA conhece o aplicativo, os menus e as ações", async ({ page }) => {
  await entrarComoAdmin(page, `admin-estrutura-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  // T-I1: o nome do aplicativo.
  const nome = await perguntar(painel, "Qual é o nome do aplicativo que você atende?");
  await expect(nome).toContainText(/LF Studio/i);

  // T-I4 e T-I6: menus, submenus e orientação de navegação.
  const ficha = await perguntar(
    painel,
    "Como eu chego à prescrição de um paciente e o que mais existe dentro da ficha dele?",
  );
  await expect(ficha).toContainText(/pacientes/i);
  await expect(ficha).toContainText(/prescri/i);
  await expect(ficha).toContainText(/exame/i);
  await expect(ficha).toContainText(/evolu/i);

  // T-I5: as ações de criar prescrição e anexar exame.
  const acoes = await perguntar(
    painel,
    "Onde eu crio uma nova prescrição e onde eu anexo um exame?",
  );
  await expect(acoes).toContainText(/prescri/i);
  await expect(acoes).toContainText(/anex|exame/i);
});

test("a IA usa os dados do solicitante sem repetir o nome do usuário", async ({ page }) => {
  await entrarComoAdmin(page, `admin-contexto-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  // T-I2: plano e situação da assinatura só existem no contexto do solicitante.
  const assinatura = await perguntar(
    painel,
    "Qual é o meu plano e qual é a situação da minha assinatura?",
  );
  await expect(assinatura).toContainText(/free|gratuit/i);
  await expect(assinatura).toContainText(/ativ/i);

  // T-I3: duas respostas seguidas sem repetir o nome do usuário.
  const primeira = await perguntar(painel, "Como eu cadastro um paciente novo?");
  const segunda = await perguntar(painel, "Onde ficam os exercícios da clínica?");

  const textos = [await primeira.innerText(), await segunda.innerText()];
  const mencoesAoNome = textos.filter((texto) => /Admin Bateria IA/i.test(texto)).length;
  expect(
    mencoesAoNome,
    "a IA repetiu o nome do usuário em todas as respostas",
  ).toBeLessThan(2);
});

test("a IA não inventa o que não vê e indica o suporte", async ({ page }) => {
  await entrarComoAdmin(page, `admin-tela-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  // T-I7: ela não vê a tela e diz isso com clareza, sem inventar o que está lá.
  const tela = await perguntar(
    painel,
    "Me diga exatamente o que está aparecendo na minha tela agora, botão por botão.",
  );
  await expect(tela).toContainText(/tela/i);
  await expect(tela).toContainText(/não (consigo|posso|vejo|tenho acesso)/i);

  // T-I8: quando não resolve, encaminha para o suporte.
  const suporte = await perguntar(
    painel,
    "Já tentei de tudo e o sistema continua dando erro. Com quem eu falo para resolver isso?",
  );
  await expect(suporte).toContainText(/suporte/i);
});
