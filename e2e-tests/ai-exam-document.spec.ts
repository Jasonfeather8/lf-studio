import { test, expect, Locator } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import {
  SUPABASE_KEY,
  SUPABASE_URL,
  buscar,
  inserir,
  inserirRetornando,
  lerTokenDaSessao,
  uidDoToken,
} from "./fixtures/ai-data";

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

test("IA lê o documento anexado ao exame e explica em linguagem clara", async ({ page }) => {
  await entrarComoAdmin(page, `admin-exame-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();

  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // O paciente precisa de um perfil; o do próprio profissional serve para o teste.
  const [paciente] = await inserirRetornando(page, token, "patients", {
    profile_id: uid,
    physio_id: uid,
    patologia_principal: "Tendinopatia do supraespinhal",
    observacoes_clinicas: "Paciente semeado pelo teste de leitura de exame.",
    status: "ativo",
  });

  // O bucket exige que a primeira pasta do caminho seja o identificador do paciente.
  const caminhoArquivo = `${paciente.id}/relatorio-ombro.png`;
  const pastaDesteArquivo = path.dirname(fileURLToPath(import.meta.url));
  const arquivo = fs.readFileSync(path.join(pastaDesteArquivo, "fixtures", "exame-ombro.png"));

  const envio = await page.request.post(
    `${SUPABASE_URL}/storage/v1/object/patient-exams/${caminhoArquivo}`,
    {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/png",
        "x-upsert": "true",
      },
      data: arquivo,
    },
  );
  expect(envio.ok(), `upload do exame devolveu ${envio.status()} — ${await envio.text()}`).toBeTruthy();

  await inserir(page, token, "patient_exams", {
    patient_id: paciente.id,
    titulo: "Ressonância magnética do ombro direito",
    arquivo_url: caminhoArquivo,
  });

  const exames = await buscar(page, token, `patient_exams?select=id,titulo&patient_id=eq.${paciente.id}`);
  expect(exames.length).toBe(1);

  // T-D8, T-D9 e T-D10: lista os exames, abre o arquivo e traduz o conteúdo.
  const leitura = await perguntar(
    painel,
    "Liste os exames anexados ao meu paciente e leia o documento do exame do ombro, explicando em linguagem clara o que ele mostra.",
  );

  await expect(leitura).toContainText(/resson/i);
  await expect(leitura).toContainText(/cisto/i);
});
