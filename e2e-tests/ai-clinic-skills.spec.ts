import { test, expect, Locator, Page } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import {
  buscar,
  inserir,
  inserirRetornando,
  lerTokenDaSessao,
  SUPABASE_KEY,
  SUPABASE_URL,
  uidDoToken,
} from "./fixtures/ai-data";

// São sete conversas com o modelo, cada uma com ida e volta de ferramentas.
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

/** Cria um paciente pelo caminho do app (create-user + ficha) e devolve o id. */
async function criarPaciente(
  page: Page,
  token: string,
  uid: string,
  nome: string,
  email: string,
): Promise<string> {
  const criacao = await page.request.post(`${SUPABASE_URL}/functions/v1/create-user`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    data: {
      email,
      password: "TesteIa2026!",
      nome_completo: nome,
      documento_cpf: "123.456.789-00",
      telefone: "(11) 90000-0000",
      physio_id: uid,
      role: "client",
    },
  });
  expect(
    criacao.ok(),
    `create-user devolveu ${criacao.status()}: ${await criacao.text()}`,
  ).toBeTruthy();

  const { user } = (await criacao.json()) as { user: { id: string } };

  const [paciente] = await inserirRetornando(page, token, "patients", [
    {
      profile_id: user.id,
      physio_id: uid,
      patologia_principal: "Lesão de manguito rotador direito",
      observacoes_clinicas: "Acompanhamento semanal.",
      status: "ativo",
    },
  ]);

  return paciente.id as string;
}

/** Exercício, prescrição e histórico de execução do paciente. */
async function semearHistorico(
  page: Page,
  token: string,
  uid: string,
  pacienteId: string,
  sessoes: Array<{ diasAtras: number; borg: number; dor: boolean }>,
): Promise<void> {
  const [exercicio] = await inserirRetornando(page, token, "exercises", [
    {
      physio_id: uid,
      nome: "Elevação de ombro assistida",
      descricao: "Elevação do braço com apoio de bastão, até o limite sem dor.",
      status: "ativo",
    },
  ]);

  const [prescricao] = await inserirRetornando(page, token, "prescriptions", [
    { patient_id: pacienteId, physio_id: uid, titulo: "Protocolo Ombro" },
  ]);

  const [item] = await inserirRetornando(page, token, "prescription_exercises", [
    {
      prescription_id: prescricao.id,
      exercise_id: exercicio.id,
      series: 3,
      repeticoes: 12,
      tempo_descanso: 45,
    },
  ]);

  const agora = Date.now();
  await inserir(
    page,
    token,
    "patient_adherence",
    sessoes.map((sessao) => ({
      patient_id: pacienteId,
      prescription_exercise_id: item.id,
      data_execucao: new Date(agora - sessao.diasAtras * 24 * 3600 * 1000).toISOString(),
      borg_rating: sessao.borg,
      sentiu_dor: sessao.dor,
      dor_relato: sessao.dor ? "Dor 7/10 ao final da série" : null,
    })),
  );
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

test("a IA avisa sozinha quando os dados do paciente pioram", async ({ page }) => {
  const sufixo = Date.now();
  await entrarComoAdmin(page, `admin-alerta-${sufixo}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // T-D12: frequência caindo, esforço subindo e dor nas últimas sessões.
  const paciente = await criarPaciente(
    page,
    token,
    uid,
    "Carla Mendes",
    `paciente-alerta-${sufixo}@lfstudio-teste.com`,
  );
  await semearHistorico(page, token, uid, paciente, [
    { diasAtras: 30, borg: 4, dor: false },
    { diasAtras: 28, borg: 5, dor: false },
    { diasAtras: 26, borg: 5, dor: false },
    { diasAtras: 24, borg: 6, dor: false },
    { diasAtras: 22, borg: 6, dor: false },
    { diasAtras: 5, borg: 8, dor: true },
    { diasAtras: 2, borg: 9, dor: true },
  ]);

  // Pergunta neutra: o aviso tem de vir por conta da própria IA.
  const resposta = await perguntar(
    painel,
    "Como está a paciente Carla Mendes nas últimas semanas?",
  );

  await expect(resposta).toContainText(
    /aten[çc][ãa]o|alerta|preocup|recomend|sugir|importante|cuidado/i,
  );
  await expect(resposta).toContainText(/borg|dor/i);
});

test("a IA não inventa alerta quando os dados estão normais", async ({ page }) => {
  const sufixo = Date.now();
  await entrarComoAdmin(page, `admin-sem-alerta-${sufixo}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // T-D13: frequência regular, esforço estável e nenhuma dor relatada.
  const paciente = await criarPaciente(
    page,
    token,
    uid,
    "Diego Ramos",
    `paciente-estavel-${sufixo}@lfstudio-teste.com`,
  );
  await semearHistorico(page, token, uid, paciente, [
    { diasAtras: 21, borg: 3, dor: false },
    { diasAtras: 18, borg: 4, dor: false },
    { diasAtras: 15, borg: 3, dor: false },
    { diasAtras: 12, borg: 4, dor: false },
    { diasAtras: 9, borg: 3, dor: false },
    { diasAtras: 6, borg: 4, dor: false },
    { diasAtras: 3, borg: 3, dor: false },
  ]);

  const resposta = await perguntar(
    painel,
    "Os números do paciente Diego Ramos mostram algum sinal de alerta? Responda com base nos dados.",
  );

  await expect(resposta).toContainText(
    /n[ãa]o h[áa]|nenhum|sem sinal|sem alerta|nada anormal|dentro do esperado|est[áa]vel|normal/i,
  );
  await expect(resposta).toContainText(/borg|sess[õo]es|esfor[çc]o|n[úu]meros/i);
});
