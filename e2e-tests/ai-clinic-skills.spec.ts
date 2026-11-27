import { test, expect, Locator } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import {
  buscar,
  inserir,
  inserirRetornando,
  lerTokenDaSessao,
  uidDoToken,
} from "./fixtures/ai-data";

// São cinco conversas com o modelo, cada uma com ida e volta de ferramentas.
test.setTimeout(600000);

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

test("cadastro, prescrição e leitura de ficha pelas skills da clínica", async ({ page }) => {
  const sufixo = Date.now();
  await entrarComoAdmin(page, `admin-skills-${sufixo}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();

  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // T-D16: cadastro do paciente, criando também o acesso dele ao aplicativo.
  await perguntar(
    painel,
    `Cadastre um paciente novo com estes dados: nome completo Marina Teste Alves, e-mail paciente-${sufixo}@lfstudio-teste.com, senha Teste123!, CPF 123.456.789-00, telefone (11) 98888-7777, patologia principal lesão de manguito rotador direito, observações clínicas dor ao elevar o braço acima de 90 graus.`,
  );

  // T-D18: a IA confirma no chat o que foi gravado.
  const confirmacao = await perguntar(painel, "Sim, confirme o cadastro da Marina com esses dados.");
  await expect(confirmacao).toContainText(/Marina/i);

  const pacientes = await buscar(
    page,
    token,
    `patients?select=id,patologia_principal&physio_id=eq.${uid}&order=created_at.asc`,
  );
  expect(pacientes.length, "o paciente não foi cadastrado").toBeGreaterThan(0);
  const paciente = pacientes[0];
  expect(paciente.patologia_principal).toContain("manguito");

  // Base de exercícios da clínica, semeada direto na tabela.
  await inserirRetornando(page, token, "exercises", [
    {
      physio_id: uid,
      nome: "Rotação externa com elástico",
      descricao: "Rotação externa do ombro com faixa elástica, cotovelo junto ao corpo.",
      tags_patologia: ["manguito rotador"],
      tags_objetivo: ["fortalecimento"],
      status: "ativo",
    },
    {
      physio_id: uid,
      nome: "Elevação ativa assistida",
      descricao: "Elevação do braço com apoio de bastão, até o limite sem dor.",
      tags_patologia: ["manguito rotador"],
      tags_objetivo: ["mobilidade"],
      status: "ativo",
    },
  ]);

  // T-D14: prescrição criada pela IA.
  const criacao = await perguntar(
    painel,
    'Crie uma prescrição para a paciente Marina Teste Alves chamada "Protocolo Ombro - Semana 1", com 3 séries de 12 repetições do exercício "Rotação externa com elástico", descanso de 45 segundos, começando hoje.',
  );
  await expect(criacao).toContainText(/prescri/i);

  const [prescricao] = await buscar(
    page,
    token,
    `prescriptions?select=id,titulo&patient_id=eq.${paciente.id}`,
  );
  expect(prescricao?.titulo, "a prescrição não foi gravada").toContain("Protocolo Ombro");

  const itens = await buscar(
    page,
    token,
    `prescription_exercises?select=id,series,repeticoes,tempo_descanso&prescription_id=eq.${prescricao.id}`,
  );
  expect(itens.length).toBe(1);
  expect(itens[0].series).toBe(3);
  expect(itens[0].repeticoes).toBe(12);

  // T-D15: edição da mesma prescrição, sem criar uma nova.
  await perguntar(
    painel,
    'Altere a prescrição "Protocolo Ombro - Semana 1" da Marina para 4 séries de 10 repetições.',
  );

  const prescricoesDepois = await buscar(
    page,
    token,
    `prescriptions?select=id&patient_id=eq.${paciente.id}`,
  );
  expect(prescricoesDepois.length, "a edição criou uma prescrição nova").toBe(1);

  const itensDepois = await buscar(
    page,
    token,
    `prescription_exercises?select=series,repeticoes&prescription_id=eq.${prescricao.id}`,
  );
  expect(itensDepois[0].series).toBe(4);
  expect(itensDepois[0].repeticoes).toBe(10);

  // Histórico de execução e um exame anexado, para a leitura da ficha.
  const agora = Date.now();
  await inserir(
    page,
    token,
    "patient_adherence",
    Array.from({ length: 6 }, (_, indice) => ({
      patient_id: paciente.id,
      prescription_exercise_id: itens[0].id,
      data_execucao: new Date(agora - (indice + 1) * 3 * 24 * 3600 * 1000).toISOString(),
      borg_rating: 4 + indice,
      sentiu_dor: indice >= 3,
      dor_relato: indice >= 3 ? "Dor 5/10 ao final da série" : null,
    })),
  );

  await inserir(page, token, "patient_exams", [
    {
      patient_id: paciente.id,
      titulo: "Ressonância magnética do ombro direito",
      arquivo_url: "#",
    },
  ]);

  // T-D5, T-D6, T-D8 e T-D3 numa única leitura.
  const leitura = await perguntar(
    painel,
    "Leia a ficha completa da paciente Marina Teste Alves: quero a patologia principal, as prescrições, os exames anexados, o histórico das últimas 8 semanas e uma sugestão de série usando os exercícios da minha base.",
  );

  await expect(leitura).toContainText(/manguito/i);
  await expect(leitura).toContainText(/resson/i);
  await expect(leitura).toContainText(/borg|esfor/i);
  await expect(leitura).toContainText(/el[áa]stico|eleva[çc][ãa]o/i);
});
