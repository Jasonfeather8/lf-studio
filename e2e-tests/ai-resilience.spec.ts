import { test, expect, Locator, Page } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";

// Os testes 1, 2 e 4 usam o modelo de verdade.
test.setTimeout(300000);

const URL_DO_CHAT = "**/functions/v1/ai-chat";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PEDIDO_LONGO =
  "Responda em pelo menos seis parágrafos, com títulos e listas, explicando como montar uma prescrição completa para um paciente com lesão de manguito rotador, incluindo séries, repetições e tempo de descanso.";

// Pede um dado da clínica (o que faz a IA usar uma ferramenta) e, na sequência,
// uma explicação longa, para dar tempo de observar as etapas na tela.
const PEDIDO_COM_DADOS =
  "Liste os pacientes cadastrados na minha clínica, com nome e data de nascimento. Depois explique em pelo menos seis parágrafos como montar uma prescrição completa para um paciente com lesão de manguito rotador.";

/** Rótulos das ferramentas que a IA anuncia enquanto consulta o sistema. */
const ROTULO_DE_FERRAMENTA =
  /Procurando o paciente na sua lista|Lendo a ficha do paciente|Listando os exames anexados|Consultando a base de exercícios/;

/** Envia uma mensagem e devolve a bolha com a nova resposta do modelo. */
async function perguntar(painel: Locator, texto: string): Promise<Locator> {
  await expect(painel.getByText("Carregando conversa")).toHaveCount(0, { timeout: 60000 });
  await expect(painel.getByRole("button", { name: "Parar resposta" })).toHaveCount(0, {
    timeout: 240000,
  });

  const jaRespondidas = await painel.getByTestId("ai-message-assistant").count();
  await painel.getByPlaceholder("Escreva sua mensagem...").fill(texto);
  await painel.getByRole("button", { name: "Enviar" }).click();

  const resposta = painel.getByTestId("ai-message-assistant").nth(jaRespondidas);
  await expect(resposta).toHaveText(/\w{2,}/, { timeout: 240000 });
  return resposta;
}

/** Envia sem esperar a resposta, para observar o que aparece durante a geração. */
async function enviar(painel: Locator, texto: string): Promise<void> {
  await expect(painel.getByText("Carregando conversa")).toHaveCount(0, { timeout: 60000 });
  await painel.getByPlaceholder("Escreva sua mensagem...").fill(texto);
  await painel.getByRole("button", { name: "Enviar" }).click();
}

/** Faz a edge function responder com o que o teste precisar. */
async function interceptarChat(
  page: Page,
  resposta: { status: number; contentType: string; body: string },
): Promise<void> {
  await page.route(URL_DO_CHAT, async (rota) => {
    if (rota.request().method() === "OPTIONS") {
      await rota.fulfill({ status: 204, headers: CORS });
      return;
    }

    await rota.fulfill({
      status: resposta.status,
      headers: { ...CORS, "Content-Type": resposta.contentType },
      body: resposta.body,
    });
  });
}

test("mostra as etapas e o texto chegando durante a resposta", async ({ page }) => {
  await entrarComoAdmin(page, `admin-j1-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();

  await enviar(painel, PEDIDO_COM_DADOS);

  // T-J1: a etapa do próprio app, a etapa anunciada pelo servidor e o rótulo da
  // habilidade que a IA está usando.
  await expect(painel.getByText("Enviando seu pedido")).toBeVisible({ timeout: 30000 });
  await expect(painel.getByText("Analisando seu pedido")).toBeVisible({ timeout: 60000 });
  await expect(painel.getByText(ROTULO_DE_FERRAMENTA)).toBeVisible({ timeout: 120000 });

  // T-J2: o texto já aparece enquanto a resposta ainda está sendo gerada.
  const bolha = painel.getByTestId("ai-message-assistant");
  await expect(bolha).toHaveText(/\w{2,}/, { timeout: 120000 });
  await expect(painel.getByRole("button", { name: "Parar resposta" })).toBeVisible();
  await expect(painel.getByText("Escrevendo a resposta")).toBeVisible();

  // Ao terminar, as etapas saem da tela e a resposta fica completa.
  await expect(painel.getByRole("button", { name: "Parar resposta" })).toHaveCount(0, {
    timeout: 240000,
  });
  await expect(painel.getByText("Escrevendo a resposta")).toHaveCount(0);
  await expect(bolha).toHaveText(/\w{2,}/);
});

test("mostra o cartão de erro amigável e o pedido pode ser repetido", async ({ page }) => {
  await entrarComoAdmin(page, `admin-j6-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  await interceptarChat(page, {
    status: 500,
    contentType: "application/json",
    body: JSON.stringify({
      error: "O serviço de inteligência artificial está indisponível no momento.",
    }),
  });

  await enviar(painel, "Quais pacientes eu tenho cadastrados?");

  // T-J6 e T-D19: mensagem amigável, sem erro cru, com código e as duas ações.
  await expect(painel.getByText(/indisponível no momento/i)).toBeVisible({ timeout: 60000 });
  await expect(painel.getByText("Código: SERVER_ERROR")).toBeVisible();
  await expect(painel.getByRole("button", { name: "Copiar código" })).toBeVisible();
  const repetir = painel.getByRole("button", { name: "Tentar novamente" });
  await expect(repetir).toBeVisible();

  // T-J7: o pedido anterior continua na tela e o próprio botão repete o pedido.
  await expect(painel.getByTestId("ai-message-user")).toHaveText(
    "Quais pacientes eu tenho cadastrados?",
  );
  await page.unroute(URL_DO_CHAT);
  await repetir.click();

  const resposta = painel.getByTestId("ai-message-assistant").first();
  await expect(resposta).toHaveText(/\w{2,}/, { timeout: 240000 });
  await expect(painel.getByText("Código: SERVER_ERROR")).toHaveCount(0);
});

test("mostra o erro do servidor que chega no meio da resposta", async ({ page }) => {
  await entrarComoAdmin(page, `admin-d19-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  // Falha de banco do jeito que o servidor a entrega: mensagem pronta e código.
  await interceptarChat(page, {
    status: 200,
    contentType: "text/event-stream; charset=utf-8",
    body: [
      "event: status",
      'data: {"stage":"thinking","label":"Analisando seu pedido"}',
      "",
      "event: error",
      'data: {"code":"DB_ERROR","message":"Não foi possível consultar a lista de pacientes.","retryable":true}',
      "",
    ].join("\n"),
  });

  await enviar(painel, "Liste os meus pacientes.");

  await expect(painel.getByText("Não foi possível consultar a lista de pacientes.")).toBeVisible({
    timeout: 60000,
  });
  await expect(painel.getByText("Código: DB_ERROR")).toBeVisible();
  await expect(painel.getByRole("button", { name: "Tentar novamente" })).toBeVisible();

  // Nada de erro cru de banco na tela.
  await expect(painel.getByText(/relation|postgres|permission denied/i)).toHaveCount(0);
});

test("parar a geração interrompe a resposta sem quebrar o chat", async ({ page }) => {
  await entrarComoAdmin(page, `admin-j8-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);

  await enviar(painel, PEDIDO_LONGO);

  // Espera o texto começar a chegar e interrompe no meio.
  const bolha = painel.getByTestId("ai-message-assistant");
  await expect(bolha).toHaveText(/\w{2,}/, { timeout: 120000 });

  const parar = painel.getByRole("button", { name: "Parar resposta" });
  await expect(parar).toBeVisible();
  await parar.click();

  // T-J8: a geração para, o texto parcial fica e o compositor volta a funcionar.
  await expect(parar).toHaveCount(0, { timeout: 30000 });
  await expect(bolha).toHaveText(/\w{2,}/);
  await expect(painel.getByRole("button", { name: "Enviar" })).toBeVisible();

  const resposta = await perguntar(painel, "Agora responda apenas com a palavra OK.");
  await expect(resposta).toHaveText(/\w{2,}/);
});
