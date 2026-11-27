import { test, expect } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import { buscar, inserir, lerTokenDaSessao } from "./fixtures/ai-data";

// Duas respostas reais, mais a chamada de compactação.
test.setTimeout(300000);

test("compactação por limiar: resumo gravado, contexto preservado e janela cortada", async ({
  page,
}) => {
  await entrarComoAdmin(page, `admin-comp-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();

  const token = await lerTokenDaSessao(page);
  const [conversa] = await buscar(page, token, "ai_conversations?select=id&limit=1");
  expect(conversa?.id, "a conversa inicial não foi criada").toBeTruthy();

  // 32 mensagens antigas com datas crescentes; a primeira carrega o fato a lembrar.
  const agora = Date.now();
  const semente = Array.from({ length: 32 }, (_, indice) => ({
    conversation_id: conversa.id,
    role: indice % 2 === 0 ? "user" : "assistant",
    content:
      indice === 0
        ? "Anote: meu paciente de teste se chama Zeca Prado e tem lesão no ombro direito."
        : `Mensagem de histórico número ${indice}, sem fato relevante.`,
    created_at: new Date(agora - (32 - indice) * 60000).toISOString(),
  }));
  await inserir(page, token, "ai_messages", semente);

  // Passar de 30 mensagens é o limiar que dispara a compactação ao fim da resposta.
  await painel
    .getByPlaceholder("Escreva sua mensagem...")
    .fill("Qual é o nome do paciente de teste que eu mencionei?");
  await painel.getByRole("button", { name: "Enviar" }).click();

  const resposta = painel.getByTestId("ai-message-assistant");
  await expect(resposta).toHaveText(/\w{2,}/, { timeout: 180000 });

  // T-C2: a compactação grava o resumo depois de responder, então espero ele aparecer.
  await expect
    .poll(
      async () => {
        const resumos = await buscar(
          page,
          token,
          "ai_conversation_summaries?select=state,covers_up_to_message_id",
        );
        return resumos.length;
      },
      { timeout: 120000 },
    )
    .toBeGreaterThan(0);

  const [resumo] = await buscar(
    page,
    token,
    "ai_conversation_summaries?select=state,covers_up_to_message_id",
  );

  // T-C2 + T-C4: o resumo guarda o fato que saiu da janela e a marca de corte avançou.
  expect(JSON.stringify(resumo.state)).toContain("Zeca");
  expect(resumo.covers_up_to_message_id).toBeTruthy();

  // T-C3: o contexto anterior sobrevive à compactação.
  await expect(resposta).toContainText(/zeca/i);

  // T-C5: uma nova mensagem não recompacta — a marca de corte continua a mesma.
  await painel.getByPlaceholder("Escreva sua mensagem...").fill("Obrigado, era só isso.");
  await painel.getByRole("button", { name: "Enviar" }).click();
  await expect(painel.getByTestId("ai-message-assistant")).toHaveCount(2, { timeout: 180000 });

  const [resumoDepois] = await buscar(
    page,
    token,
    "ai_conversation_summaries?select=covers_up_to_message_id",
  );
  expect(resumoDepois.covers_up_to_message_id).toBe(resumo.covers_up_to_message_id);
});
