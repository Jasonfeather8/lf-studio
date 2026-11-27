import { test, expect } from "@playwright/test";
import { SUPABASE_URL } from "./fixtures/ai-data";

const URL_DA_LIMPEZA = `${SUPABASE_URL}/functions/v1/ai-cleanup-cron`;

/**
 * A limpeza semanal das conversas vencidas é disparada pelo agendador do banco
 * com um segredo compartilhado (tabela public.cron_secrets). O segredo não pode
 * aparecer num arquivo de teste, então aqui só se verifica o lado que protege o
 * endpoint: sem o segredo certo, nada é apagado.
 */
test("a limpeza semanal recusa chamadas sem o segredo do agendador", async ({ request }) => {
  const semSegredo = await request.post(URL_DA_LIMPEZA, { data: {} });
  expect(semSegredo.status()).toBe(401);

  const segredoErrado = await request.post(URL_DA_LIMPEZA, {
    data: { cron_secret: "segredo-incorreto" },
  });
  expect(segredoErrado.status()).toBe(401);

  const metodoInvalido = await request.get(URL_DA_LIMPEZA);
  expect(metodoInvalido.status()).toBe(405);
});
