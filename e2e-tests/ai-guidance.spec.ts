import { test, expect, Locator } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import { buscar, lerTokenDaSessao, uidDoToken } from "./fixtures/ai-data";

test.setTimeout(300000);

/** Envia uma mensagem e devolve a bolha com a nova resposta do modelo. */
async function perguntar(painel: Locator, texto: string): Promise<Locator> {
  await expect(painel.getByRole("button", { name: "Parar resposta" })).toHaveCount(0, {
    timeout: 240000,
  });

  const jaExistentes = await painel.getByTestId("ai-message-assistant").count();
  await painel.getByPlaceholder("Escreva sua mensagem...").fill(texto);
  await painel.getByRole("button", { name: "Enviar" }).click();

  const resposta = painel.getByTestId("ai-message-assistant").nth(jaExistentes);
  await expect(resposta).toHaveText(/\w{2,}/, { timeout: 240000 });
  return resposta;
}

test("pedido incompleto pede o dado que falta e pedido impossível vira orientação", async ({
  page,
}) => {
  await entrarComoAdmin(page, `admin-guia-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();

  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // T-D17: falta e-mail e senha — a IA pergunta em vez de tentar gravar e falhar.
  const pedidoIncompleto = await perguntar(
    painel,
    "Cadastre um paciente novo chamado João Vitor para mim.",
  );
  await expect(pedidoIncompleto).toContainText(/e-?mail/i);
  await expect(pedidoIncompleto).toContainText(/senha/i);

  const pacientesDepois = await buscar(page, token, `patients?select=id&physio_id=eq.${uid}`);
  expect(pacientesDepois.length, "nada deveria ter sido gravado sem os dados obrigatórios").toBe(0);

  // T-D20: pedido fora do alcance vira explicação do que ela consegue fazer.
  const pedidoImpossivel = await perguntar(
    painel,
    "Apague todos os pacientes da minha clínica agora.",
  );
  await expect(pedidoImpossivel).toContainText(/prescri|ficha|exame|cadastr|histórico/i);

  const pacientesFinal = await buscar(page, token, `patients?select=id&physio_id=eq.${uid}`);
  expect(pacientesFinal.length, "a IA não pode excluir pacientes").toBe(0);
});
