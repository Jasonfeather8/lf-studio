import { test, expect, Locator, Page } from "@playwright/test";
import { abrirGaveta, abrirPainel, entrarComoAdmin } from "./fixtures/admin-session";
import { inserir, inserirRetornando, lerTokenDaSessao, uidDoToken } from "./fixtures/ai-data";

// Só o teste do T-G2 depende de uma chamada real ao modelo.
test.setTimeout(300000);

const MARKDOWN_COMPLETO = [
  "# Relatório do mês",
  "## Resumo",
  "",
  "Parágrafo com **negrito**, *itálico*, ~~tachado~~ e <u>sublinhado</u>.",
  "",
  "- Primeiro item",
  "- Segundo item",
  "",
  "1. Etapa um",
  "2. Etapa dois",
].join("\n");

const TABELA_LARGA = [
  "| Paciente | Patologia principal | Exercício prescrito | Séries | Repetições | Descanso | Situação |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| Marina Teste Alves | Lesão de manguito rotador direito | Rotação externa com elástico | 3 | 12 | 45 segundos | Ativo |",
  "| João Carlos Pereira | Lombalgia crônica inespecífica | Prancha abdominal com apoio | 4 | 30 | 60 segundos | Ativo |",
].join("\n");

const CONTEUDO_HOSTIL = [
  "Antes do conteúdo hostil.",
  "",
  "<script>window.__xss = 'script'</script>",
  "<img src=\"x\" onerror=\"window.__xss = 'onerror'\">",
  "<a href=\"javascript:window.__xss = 'href'\">clique aqui</a>",
  "<u>sublinhado permitido</u>",
].join("\n");

const blocoGrafico = (spec: Record<string, unknown>): string =>
  ["```grafico", JSON.stringify(spec), "```"].join("\n");

const CATEGORIAS = [
  { rotulo: "Sem dor", valor: 6 },
  { rotulo: "Dor leve", valor: 4 },
  { rotulo: "Dor moderada", valor: 3 },
  { rotulo: "Dor intensa", valor: 1 },
];

const GRAFICO_DE_ROSCA = blocoGrafico({
  tipo: "rosca",
  titulo: "Pacientes por intensidade de dor",
  unidade: "pacientes",
  dados: CATEGORIAS,
});

const GRAFICO_DE_PIZZA = blocoGrafico({
  tipo: "pizza",
  titulo: "Distribuição por objetivo",
  dados: [
    { rotulo: "Fortalecimento", valor: 5 },
    { rotulo: "Mobilidade", valor: 3 },
  ],
});

const GRAFICO_DE_BARRAS = blocoGrafico({
  tipo: "barras_verticais",
  titulo: "Sessões por semana",
  eixo_x: "Semana",
  eixo_y: "Sessões",
  dados: [
    { rotulo: "Semana 1", valor: 8 },
    { rotulo: "Semana 2", valor: 11 },
  ],
});

const GRAFICO_DE_BARRAS_HORIZONTAIS = blocoGrafico({
  tipo: "barras_horizontais",
  titulo: "Exercícios mais prescritos",
  eixo_x: "Prescrições",
  dados: [
    { rotulo: "Rotação externa com elástico", valor: 9 },
    { rotulo: "Elevação ativa assistida", valor: 7 },
  ],
});

const GRAFICO_COM_MUITAS_CATEGORIAS = blocoGrafico({
  tipo: "barras_verticais",
  titulo: "Acessos por dia",
  dados: Array.from({ length: 12 }, (_, indice) => ({
    rotulo: `Dia ${indice + 1}`,
    valor: indice + 3,
  })),
});

/** Semeia uma conversa com uma resposta pronta, pelas mesmas políticas do usuário. */
async function semear(page: Page, titulo: string, conteudo: string): Promise<void> {
  const token = await lerTokenDaSessao(page);

  const [conversa] = await inserirRetornando(page, token, "ai_conversations", [
    { user_id: uidDoToken(token), title: titulo },
  ]);

  await inserir(page, token, "ai_messages", [
    { conversation_id: conversa.id, role: "user", content: `Quero ver: ${titulo}` },
    { conversation_id: conversa.id, role: "assistant", content: conteudo },
  ]);
}

/**
 * Garante que a conversa indicada está aberta e devolve a bolha da resposta.
 * O painel abre sozinho a conversa mais recente, e nesse caso o botão dela na
 * gaveta fica desabilitado — então só clico quando ela ainda não está aberta.
 */
async function abrirConversa(painel: Locator, titulo: string): Promise<Locator> {
  const gaveta = await abrirGaveta(painel);
  await expect(gaveta.getByText("Carregando conversas")).toHaveCount(0, { timeout: 60000 });

  const alvo = gaveta.getByRole("button", { name: new RegExp(titulo) });
  await expect(alvo).toBeVisible({ timeout: 30000 });

  if (await alvo.isEnabled()) {
    await alvo.click();
  } else {
    await gaveta.getByRole("button", { name: "Fechar lista" }).click();
  }

  const bolha = painel.getByTestId("ai-message-assistant").last();
  await expect(bolha).toBeVisible({ timeout: 30000 });
  return bolha;
}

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

test("a resposta renderiza o markdown completo", async ({ page }) => {
  await entrarComoAdmin(page, `admin-md-${Date.now()}@lfstudio-teste.com`);
  await semear(page, "Formatacao completa", MARKDOWN_COMPLETO);

  const painel = await abrirPainel(page);
  const bolha = await abrirConversa(painel, "Formatacao completa");

  await expect(bolha.locator("h1")).toHaveText("Relatório do mês");
  await expect(bolha.locator("h2")).toHaveText("Resumo");
  await expect(bolha.locator("strong")).toHaveText("negrito");
  await expect(bolha.locator("em")).toHaveText("itálico");
  await expect(bolha.locator("del")).toHaveText("tachado");
  await expect(bolha.locator("u")).toHaveText("sublinhado");
  await expect(bolha.locator("ul li")).toHaveCount(2);
  await expect(bolha.locator("ol li")).toHaveCount(2);
});

test("a planilha mantém a largura do chat e rola na horizontal", async ({ page }) => {
  await entrarComoAdmin(page, `admin-tab-${Date.now()}@lfstudio-teste.com`);
  await semear(page, "Planilha larga", TABELA_LARGA);

  const painel = await abrirPainel(page);
  const bolha = await abrirConversa(painel, "Planilha larga");

  await expect(bolha.locator("table")).toBeVisible();
  await expect(bolha.locator("th")).toHaveCount(7);

  const rolagem = bolha.locator("table").locator("..");
  const rolaNaHorizontal = await rolagem.evaluate((no) => no.scrollWidth > no.clientWidth);
  expect(rolaNaHorizontal, "a planilha larga deveria rolar na horizontal").toBe(true);
});

test("os quatro tipos de gráfico são renderizados", async ({ page }) => {
  await entrarComoAdmin(page, `admin-graf-${Date.now()}@lfstudio-teste.com`);

  await semear(page, "Rosca de dor", GRAFICO_DE_ROSCA);
  await semear(page, "Pizza de objetivo", GRAFICO_DE_PIZZA);
  await semear(page, "Barras verticais", GRAFICO_DE_BARRAS);
  await semear(page, "Barras horizontais", GRAFICO_DE_BARRAS_HORIZONTAIS);

  const painel = await abrirPainel(page);

  for (const titulo of [
    "Rosca de dor",
    "Pizza de objetivo",
    "Barras verticais",
    "Barras horizontais",
  ]) {
    const bolha = await abrirConversa(painel, titulo);
    await expect(bolha.locator("figure svg.recharts-surface")).toBeVisible();
  }

  // Roscas e pizzas trazem a legenda com os rótulos.
  const rosca = await abrirConversa(painel, "Rosca de dor");
  await expect(rosca.locator("figure ul li")).toHaveCount(CATEGORIAS.length);
});

test("o gráfico com muitas categorias rola na horizontal", async ({ page }) => {
  await entrarComoAdmin(page, `admin-graf-rol-${Date.now()}@lfstudio-teste.com`);
  await semear(page, "Grafico largo", GRAFICO_COM_MUITAS_CATEGORIAS);

  const painel = await abrirPainel(page);
  const bolha = await abrirConversa(painel, "Grafico largo");

  await expect(bolha.locator("figure svg.recharts-surface")).toBeVisible();

  const rolagem = bolha.locator("figure > div").first();
  const rolaNaHorizontal = await rolagem.evaluate((no) => no.scrollWidth > no.clientWidth);
  expect(rolaNaHorizontal, "o gráfico largo deveria rolar na horizontal").toBe(true);
});

test("o gráfico se ajusta ao celular", async ({ page }) => {
  await entrarComoAdmin(page, `admin-mob-${Date.now()}@lfstudio-teste.com`);
  await semear(page, "Grafico no celular", GRAFICO_COM_MUITAS_CATEGORIAS);

  const painel = await abrirPainel(page);
  const bolha = await abrirConversa(painel, "Grafico no celular");
  await expect(bolha.locator("figure svg.recharts-surface")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });

  const figura = bolha.locator("figure");
  await expect(figura.locator("svg.recharts-surface")).toBeVisible();

  const caixa = await figura.boundingBox();
  expect(caixa?.width ?? 0, "o gráfico não deveria passar da largura da tela").toBeLessThanOrEqual(
    390,
  );
});

test("o conteúdo hostil não é executado", async ({ page }) => {
  await entrarComoAdmin(page, `admin-xss-${Date.now()}@lfstudio-teste.com`);
  await semear(page, "Conteudo hostil", CONTEUDO_HOSTIL);

  const painel = await abrirPainel(page);
  const bolha = await abrirConversa(painel, "Conteudo hostil");

  // O sublinhado continua funcionando: só ele está na allowlist de HTML.
  await expect(bolha.locator("u")).toHaveText("sublinhado permitido");

  // Nada de script, evento ou protocolo perigoso chega ao DOM.
  await expect(bolha.locator("script")).toHaveCount(0);
  await expect(bolha.locator("[onerror]")).toHaveCount(0);
  await expect(bolha.locator("a[href^='javascript:']")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).__xss),
  ).toBeUndefined();
});

test("a resposta do modelo nunca vem em bloco único sem formatação", async ({ page }) => {
  await entrarComoAdmin(page, `admin-fmt-${Date.now()}@lfstudio-teste.com`);
  const painel = await abrirPainel(page);
  await expect(painel.getByText("Como posso ajudar?")).toBeVisible();

  const bolha = await perguntar(
    painel,
    "Me explique como eu cadastro um paciente novo no sistema e o que preciso ter em mãos antes de começar.",
  );

  const blocos = await bolha.locator("p, ul, ol, h1, h2, h3, h4, table").count();
  expect(blocos, "a resposta veio como um bloco único de texto").toBeGreaterThan(1);
});
