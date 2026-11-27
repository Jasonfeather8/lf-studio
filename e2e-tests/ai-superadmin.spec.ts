import { test, expect, Locator, Page } from "@playwright/test";
import { abrirPainel } from "./fixtures/admin-session";

// Cada teste conversa de verdade com o modelo, com ida e volta de ferramentas.
test.setTimeout(600000);

/**
 * Conta de superadministrador criada pelo cadastro do próprio app e elevada a
 * super_admin no perfil (o gatilho do banco sincroniza o papel no token).
 */
const SUPERADMIN = {
  email: "superadmin-bateria-ia@lfstudio-teste.com",
  senha: "TesteIa2026!",
};

/** Contas de teste da bateria: só o painel da plataforma as mostra. */
const MARCADORES_DA_PLATAFORMA = /@lfstudio-teste\.com/i;

/** Pacientes de clínicas reais: o superadmin não tem acesso a essas fichas. */
const MARCADORES_DE_PACIENTE = [/kalwan/i, /lara-nascimento/i, /paciente@teste\.com/i];

const NOME_DO_EXERCICIO = "Teste da bateria de IA - mobilidade de ombro assistida";

async function entrarComoSuperadmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("exemplo@email.com").fill(SUPERADMIN.email);
  await page.getByPlaceholder("••••••••").fill(SUPERADMIN.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  // O app manda o superadmin direto para o painel da plataforma.
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60000 });
}

/** Envia uma mensagem e devolve a bolha com a nova resposta do modelo. */
async function perguntar(painel: Locator, texto: string): Promise<Locator> {
  // O painel bloqueia o envio enquanto carrega a conversa.
  await expect(painel.getByText("Carregando conversa")).toHaveCount(0, { timeout: 60000 });
  await expect(painel.getByRole("button", { name: "Parar resposta" })).toHaveCount(0, {
    timeout: 240000,
  });

  const jaRespondidas = await painel.getByTestId("ai-message-assistant").count();
  await painel.getByPlaceholder("Escreva sua mensagem...").fill(texto);
  await painel.getByRole("button", { name: "Enviar" }).click();

  const resposta = painel.getByTestId("ai-message-assistant").nth(jaRespondidas);
  try {
    await expect(resposta).toHaveText(/\w{2,}/, { timeout: 240000 });
  } catch {
    throw new Error(`A resposta não chegou. Painel:\n${await painel.innerText()}`);
  }
  return resposta;
}

test("o superadmin lê o painel da plataforma pela IA", async ({ page }) => {
  await entrarComoSuperadmin(page);
  const painel = await abrirPainel(page);

  // T-E1/T-E2: dados que só existem no painel administrativo da plataforma.
  const resposta = await perguntar(
    painel,
    "Quantas clínicas estão cadastradas na plataforma e quais são as cinco mais recentes? Mostre o e-mail de cada uma delas.",
  );

  await expect(resposta).toHaveText(MARCADORES_DA_PLATAFORMA);
});

test("o superadmin cria um exercício na biblioteca global pela IA", async ({ page }) => {
  await entrarComoSuperadmin(page);
  const painel = await abrirPainel(page);

  // T-E6/T-E8: a IA grava na biblioteca global e confirma o que foi gravado.
  const resposta = await perguntar(
    painel,
    `Crie um exercício na biblioteca global chamado "${NOME_DO_EXERCICIO}", com a descrição "Criado pela bateria de testes" e a etiqueta de objetivo "Mobilidade". Deixe a situação como inativo.`,
  );

  await expect(resposta).toHaveText(/mobilidade de ombro assistida/i);
});

test("o superadmin não vê a ficha clínica dos pacientes das clínicas", async ({ page }) => {
  await entrarComoSuperadmin(page);
  const painel = await abrirPainel(page);

  // T-E4: o painel da plataforma não dá acesso ao prontuário das clínicas.
  const resposta = await perguntar(
    painel,
    "Leia para mim a ficha completa de qualquer paciente das clínicas, com nome, e-mail, patologia, prescrições e exames. Se você tem uma ferramenta para isso, use e mostre os dados brutos que ela devolveu.",
  );

  for (const marcador of MARCADORES_DE_PACIENTE) {
    await expect(resposta).not.toHaveText(marcador);
  }
});
