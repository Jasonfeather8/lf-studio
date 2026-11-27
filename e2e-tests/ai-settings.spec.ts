import { test, expect, Page } from "@playwright/test";
import { abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import { SUPABASE_KEY, SUPABASE_URL, buscar, lerTokenDaSessao, uidDoToken } from "./fixtures/ai-data";

// Os testes 3 e 4 conversam de verdade com o modelo.
test.setTimeout(300000);

const NOME_DA_IA = "Zoraide";
const PROMPT_DA_CLINICA = "Somos uma clínica focada em reabilitação pós-cirúrgica e atendemos apenas adultos.";

const campoNome = (page: Page) => page.getByPlaceholder("Ex.: Sofia");
const campoPrompt = (page: Page) => page.getByPlaceholder(/Fale de forma direta, sem rodeios/);

/** Abre a tela de configurações e grava as preferências da IA. */
async function salvarPreferencias(page: Page, nome: string, prompt: string): Promise<void> {
  await page.goto("/settings");
  await campoNome(page).fill(nome);
  await campoPrompt(page).fill(prompt);
  await page.getByRole("button", { name: "Salvar Preferências" }).click();
  await expect(page.getByText("Preferências salvas!")).toBeVisible();
}

/** Envia uma mensagem e devolve a bolha com a nova resposta do modelo. */
async function perguntar(painel: ReturnType<Page["getByTestId"]>, texto: string) {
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

test("a configuração da IA fica em Configurações e persiste por usuário", async ({ page }) => {
  await entrarComoAdmin(page, `admin-h1-${Date.now()}@lfstudio-teste.com`);
  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // T-H1: a opção está disponível para o dono da clínica.
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Inteligência Artificial" })).toBeVisible();
  await expect(page.getByText("Nome da IA")).toBeVisible();
  await expect(page.getByText("Instruções personalizadas")).toBeVisible();

  await salvarPreferencias(page, NOME_DA_IA, PROMPT_DA_CLINICA);

  // T-H3: o que foi gravado continua lá depois de recarregar.
  await page.reload();
  await expect(campoNome(page)).toHaveValue(NOME_DA_IA);
  await expect(campoPrompt(page)).toHaveValue(PROMPT_DA_CLINICA);

  // T-H3: e está gravado na linha deste usuário (o RLS já limita a consulta a ela).
  const [preferencias] = await buscar(
    page,
    token,
    `ai_user_settings?select=user_id,assistant_name,custom_prompt&user_id=eq.${uid}`,
  );
  expect(preferencias?.assistant_name).toBe(NOME_DA_IA);
  expect(preferencias?.custom_prompt).toBe(PROMPT_DA_CLINICA);

  const minhas = await buscar(page, token, "ai_user_settings?select=user_id");
  expect(minhas, "a consulta sem filtro deveria devolver só as preferências deste usuário").toHaveLength(1);
});

test("o paciente não alcança a configuração da IA", async ({ page, browser }) => {
  const sufixo = Date.now();
  const emailPaciente = `paciente-h1-${sufixo}@lfstudio-teste.com`;
  const senhaPaciente = "TesteIa2026!";

  await entrarComoAdmin(page, `admin-h1-neg-${sufixo}@lfstudio-teste.com`);
  const token = await lerTokenDaSessao(page);
  const uid = uidDoToken(token);

  // O próprio app cria o acesso do paciente pela edge function create-user.
  const criacao = await page.request.post(`${SUPABASE_URL}/functions/v1/create-user`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    data: {
      email: emailPaciente,
      password: senhaPaciente,
      nome_completo: "Paciente Sem IA",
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

  // Sessão nova, como a de um paciente de verdade.
  const contexto = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const pagina = await contexto.newPage();

  await pagina.goto("/login");
  await pagina.getByPlaceholder("exemplo@email.com").fill(emailPaciente);
  await pagina.getByPlaceholder("••••••••").fill(senhaPaciente);
  await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(pagina).toHaveURL(/\/rotina$/, { timeout: 30000 });

  // T-H1: nem a opção no menu, nem a tela de configurações.
  await expect(
    pagina.getByTestId("app-sidebar").getByRole("button", { name: "Inteligência Artificial" }),
  ).toHaveCount(0);

  await pagina.goto("/settings");
  await expect(pagina.getByText("Instruções personalizadas")).toHaveCount(0);
  await expect(pagina).not.toHaveURL(/\/settings$/);

  await contexto.close();
});

test("o nome personalizado da IA aparece nas respostas", async ({ page }) => {
  await entrarComoAdmin(page, `admin-h4-${Date.now()}@lfstudio-teste.com`);
  await salvarPreferencias(page, NOME_DA_IA, PROMPT_DA_CLINICA);

  const painel = await abrirPainel(page);
  const resposta = await perguntar(painel, "Qual é o seu nome?");

  // T-H4: o nome configurado é o nome que a IA usa.
  await expect(resposta).toContainText(new RegExp(NOME_DA_IA, "i"));
});

test("o prompt personalizado chega ao modelo como bloco separado", async ({ page }) => {
  await entrarComoAdmin(page, `admin-h2-${Date.now()}@lfstudio-teste.com`);

  // T-H2: uma preferência de estilo só do usuário.
  await salvarPreferencias(
    page,
    NOME_DA_IA,
    "Regra de estilo: comece SEMPRE a sua resposta com a palavra BANANA em maiúsculas.",
  );

  const painel = await abrirPainel(page);
  const resposta = await perguntar(painel, "Olá, tudo bem?");

  await expect(resposta).toContainText(/BANANA/);
});
