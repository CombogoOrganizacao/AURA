import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import type { Documento } from "../src/core/document/types";
import { abrirDocumento, confirmarTabela, tresSecoes } from "./apoio";

// Passo 6.6.4 — revisão de acessibilidade básica. Três garantias:
// - nenhuma violação WCAG 2.1 A/AA que o axe-core detecte, nas telas e nos
//   estados do editor (contraste, nome acessível, ARIA);
// - toda parada de Tab mostra o foco;
// - a ação que só funcionava com o mouse (grade da tabela) responde ao
//   teclado.
// O contraste do bordô sobre o creme, que o passo nomeia, está no axe e em
// números no to-do do passo (8,79:1, acima do AA e do AAA).

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

// Botão que nasce desabilitado e fica pronto ("Novo documento", quando a
// persistência abre; "Baixar .zip", quando o projeto fica montado) troca de
// cor com transição, e o axe chegou a medir o contraste no meio dela
// (13/10/2026). Antes de varrer, espera a página parar. Animação infinita
// (indicador de carregamento) não conta, ou a espera não terminaria.
async function semTransicaoEmCurso(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((animacao) => animacao.effect?.getTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0);
}

async function semViolacoes(page: Page, onde: string) {
  await semTransicaoEmCurso(page);
  const resultado = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const resumo = resultado.violations.map(
    (violacao) =>
      `${onde}: ${violacao.id} — ${violacao.nodes.map((no) => no.target.join(" ")).join(" | ")}`,
  );
  expect(resumo).toEqual([]);
}

async function novoDocumento(page: Page) {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  await page.locator(".ProseMirror").waitFor();
}

test.describe("axe: nenhuma violação WCAG 2.1 AA detectável", () => {
  for (const rota of ["/", "/entrar", "/cadastrar", "/recuperar", "/documentos", "/editais"]) {
    test(rota, async ({ page }) => {
      await page.goto(rota);
      // O botão fica pronto quando a persistência abre; varrer antes deixa a
      // transição de cor começar no meio da varredura.
      if (rota === "/documentos") {
        await expect(page.getByRole("button", { name: "Novo documento" })).toBeEnabled();
      }
      await semViolacoes(page, rota);
    });
  }

  test("editor, com os painéis, as abas e a janela de exportação abertos", async ({ page }) => {
    await novoDocumento(page);
    await semViolacoes(page, "editor");

    for (const painel of [
      "Dados do trabalho",
      "Folha de aprovação",
      "Resumo e palavras-chave",
      "Elementos opcionais",
      "Abreviaturas e siglas",
      "Referências",
    ]) {
      await page.getByText(painel, { exact: true }).click();
    }
    await page.getByRole("button", { name: "Nova referência" }).click();
    await semViolacoes(page, "editor com os painéis abertos");

    await page.getByRole("tab", { name: /Histórico/ }).click();
    await semViolacoes(page, "aba Histórico");
    await page.getByRole("tab", { name: "IA" }).click();
    await semViolacoes(page, "aba IA");

    await page.getByRole("banner").getByRole("button", { name: "Exportar", exact: true }).click();
    // O .zip é montado ao abrir a janela; varrer no meio da montagem pega o
    // botão em transição de cor, entre desabilitado e pronto. Habilitado não
    // basta: o atributo muda na hora, e a cor leva a transição do botão, que
    // `semViolacoes()` espera terminar.
    await expect(page.getByRole("button", { name: "Baixar .zip" })).toBeEnabled();
    await semViolacoes(page, "janela de exportação");
  });
});

// O que muda de visível quando um elemento ganha foco. Olha o próprio
// elemento e os vizinhos que desenham o anel no lugar dele: o rádio e a caixa
// de seleção têm o `<input>` escondido e o anel no irmão (`peer-focus-visible`),
// e a alça de redimensionar desenha a linha no filho (`group-focus-visible`).
const ESTILOS = [
  "outlineStyle",
  "outlineWidth",
  "boxShadow",
  "backgroundColor",
  "borderColor",
] as const;

async function paradaDeTab(page: Page) {
  return page.evaluate((estilos) => {
    const ativo = document.activeElement as HTMLElement | null;
    if (!ativo || ativo === document.body) return null;
    // O botão das ferramentas do Next só existe no `next dev`.
    if (ativo.tagName.toLowerCase() === "nextjs-portal") return null;
    const alvos = [ativo, ativo.nextElementSibling, ativo.firstElementChild, ativo.parentElement];
    const ler = () =>
      alvos.map((alvo) => {
        if (!alvo) return "";
        const estilo = getComputedStyle(alvo);
        return estilos.map((nome) => estilo[nome]).join(";");
      });
    const comFoco = ler();
    ativo.blur();
    const semFoco = ler();
    ativo.focus();
    const descricao = `${ativo.tagName.toLowerCase()} "${(
      ativo.getAttribute("aria-label") ??
      ativo.textContent ??
      ""
    )
      .trim()
      .slice(0, 50)}"`;
    return {
      descricao,
      editavel: ativo.isContentEditable,
      mudou: comFoco.some((valor, indice) => valor !== semFoco[indice]),
    };
  }, ESTILOS);
}

async function percorrerComTab(page: Page, limite: number) {
  const semFoco: string[] = [];
  const vistas = new Set<string>();
  for (let i = 0; i < limite; i++) {
    await page.keyboard.press("Tab");
    const parada = await paradaDeTab(page);
    if (!parada) continue;
    // O texto do editor mostra o foco pelo cursor, não por estilo.
    if (!parada.editavel && !parada.mudou) semFoco.push(parada.descricao);
    if (vistas.has(parada.descricao) && i > 5) break;
    vistas.add(parada.descricao);
  }
  return semFoco;
}

test.describe("teclado: toda parada de Tab mostra o foco", () => {
  for (const rota of ["/", "/entrar", "/cadastrar", "/recuperar", "/documentos", "/editais"]) {
    test(rota, async ({ page }) => {
      await page.goto(rota);
      expect(await percorrerComTab(page, 40)).toEqual([]);
    });
  }

  test("editor", async ({ page }) => {
    await novoDocumento(page);
    await page.getByText("Dados do trabalho", { exact: true }).click();
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    expect(await percorrerComTab(page, 120)).toEqual([]);
  });
});

test("grade da tabela: o Enter num botão faz o que o clique faz", async ({ page }) => {
  await novoDocumento(page);
  await page.locator(".ProseMirror p").first().click();
  await page
    .getByRole("button", { name: "Tabela (só no computador) — padrão IBGE, laterais abertas" })
    .click();
  await confirmarTabela(page);
  await page.locator(".ProseMirror .doc-tabela td").first().click();

  const linhas = page.locator(".ProseMirror .doc-tabela tr");
  const antes = await linhas.count();
  // Pelo teclado: a alça abre o menu, as setas andam, o Enter age.
  await page.getByRole("button", { name: "Linha: mais opções" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Inserir linha acima" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Inserir linha abaixo" })).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(linhas).toHaveCount(antes + 1);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

// Fase 10 (seções até a quinária e alíneas), revisão de 29/11/2026. O axe nos
// estados novos; o leitor de tela recebendo a letra da alínea; e o botão
// Alíneas pelo teclado.
function trabalhoDaFase10(): Documento {
  const documento = tresSecoes();
  documento.sections = [
    { ...documento.sections[0], titulo: "Objetivos" },
    ...([2, 3, 4, 5] as const).map((nivel, i) => ({
      id: `n${nivel}`,
      ordem: i + 1,
      nivel,
      titulo: `Seção de nível ${nivel}`,
      content: [
        { type: "paragraph" as const, content: [{ type: "text" as const, text: "Texto." }] },
      ],
    })),
  ];
  documento.sections[0].content = [
    { type: "paragraph", content: [{ type: "text", text: "Os objetivos são" }] },
    {
      type: "alineas",
      itens: [
        { content: [{ type: "text", text: "Levantar os dados" }] },
        {
          content: [{ type: "text", text: "analisar os dados:" }],
          subalineas: [{ content: [{ type: "text", text: "por ano;" }] }],
        },
      ],
    },
  ];
  return documento;
}

test.describe("Fase 10: níveis 4 e 5, alíneas e os avisos novos", () => {
  test("axe: editor com alíneas e cinco níveis, cursor na alínea, conferência e prévia", async ({
    page,
  }) => {
    await abrirDocumento(page, trabalhoDaFase10());
    await semViolacoes(page, "editor com alíneas");

    await page.locator(".ProseMirror ol.alineas > li", { hasText: "por ano;" }).click();
    await expect(page.getByRole("button", { name: /^Alíneas — a\), b\), c\)/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await semViolacoes(page, "cursor na alínea");

    // A pontuação fora da norma gera os avisos novos (alíneas e salto de
    // nível não há aqui; a pontuação, sim): o painel com eles.
    await expect(page.getByText(/não termina em/).first()).toBeVisible({ timeout: 10_000 });
    await semViolacoes(page, "conferência com os avisos de alínea");

    await page.getByRole("button", { name: "Prévia", exact: true }).click();
    const tela = page.getByRole("dialog", { name: "Prévia do trabalho" });
    await expect(tela.getByRole("status")).toHaveText(/\d+ páginas?/, { timeout: 30_000 });
    await semViolacoes(page, "prévia com alíneas");
  });

  test("o leitor de tela recebe a letra e o travessão de cada alínea", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "a árvore de acessibilidade é lida pelo protocolo do Chrome",
    );
    await abrirDocumento(page, trabalhoDaFase10());
    await expect(page.locator(".ProseMirror .alinea-marcador")).toHaveCount(3);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Accessibility.enable");
    const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as {
      nodes: { role?: { value: string }; name?: { value: string }; ignored: boolean }[];
    };
    const textos = nodes
      .filter((no) => !no.ignored && no.role?.value === "StaticText")
      .map((no) => (no.name?.value ?? "").trim());
    for (const marca of ["a)", "b)", "–"]) expect(textos).toContain(marca);
    // E a lista é lista, com os itens.
    const papeis = nodes.filter((no) => !no.ignored).map((no) => no.role?.value);
    expect(papeis).toContain("list");
    expect(papeis.filter((papel) => papel === "listitem").length).toBeGreaterThanOrEqual(3);
  });

  test("o botão Alíneas funciona pelo teclado, e mostra o foco", async ({ page }) => {
    await abrirDocumento(page, tresSecoes());
    await page.locator(".ProseMirror p").first().click();
    const botao = page.getByRole("button", { name: /^Alíneas — a\), b\), c\)/ });
    await botao.focus();
    await expect(botao).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".ProseMirror ol.alineas > li")).toHaveCount(1);
    await expect(botao).toHaveAttribute("aria-pressed", "true");
  });
});
