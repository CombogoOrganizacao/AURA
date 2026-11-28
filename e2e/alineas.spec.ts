import { expect, test, type Page } from "@playwright/test";

import type { Documento } from "../src/core/document/types";

import { abrirDocumento, documentoSalvo, tresSecoes } from "./apoio";

// Fase 10, passo 10.2.2: alíneas e subalíneas no editor (NBR 6024). A letra e
// o travessão não são texto: vêm do CSS. O que se confere é a estrutura
// (`li`, `data-subalinea`), a marcação desenhada e que ela sobrevive a
// recarregar a página.

// O navegador devolve o `content` do `::before` sem resolver o contador
// ("counter(alinea, lower-alpha) \")\""): o que se confere aqui é o tipo de
// marcação de cada linha, letra ou travessão. A letra calculada aparece na
// prévia (`marcadorDaAlinea()`), conferida em `alineasNoDocumento.test.ts`.
async function marcadores(page: Page): Promise<string[]> {
  return page.locator(".ProseMirror ol.alineas > li").evaluateAll((itens) =>
    itens.map((li) => {
      const conteudo = getComputedStyle(li, "::before").content;
      if (conteudo.includes("counter(alinea, lower-alpha)")) return "letra";
      return conteudo.replace(/"/g, "");
    }),
  );
}

test("cria alíneas e subalíneas pelo teclado, sai delas e as mantém ao recarregar", async ({
  page,
}) => {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  await page.getByLabel("1 Título da seção", { exact: true }).fill("Objetivos");

  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.type("Os objetivos são:");
  await page.keyboard.press("Enter");

  const botao = page.getByRole("button", { name: /^Alíneas — a\), b\), c\)/ });
  await botao.click();
  await expect(botao).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Estilo do parágrafo")).toHaveValue("alinea");

  await page.keyboard.type("levantar os dados;");
  await page.keyboard.press("Enter");
  await page.keyboard.type("analisar os dados:");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("por região;");
  await page.keyboard.press("Enter");
  await page.keyboard.type("por ano;");
  // Shift+Tab devolve a subalínea a alínea, e as letras se refazem; Tab a
  // torna subalínea de novo. O cursor está na linha por ter digitado nela:
  // mover o cursor pelo teclado dependeria do `selectionchange` chegar antes
  // da tecla seguinte, e o teste mediria a pressa do robô.
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => marcadores(page)).toEqual(["letra", "letra", "–", "letra"]);
  await page.keyboard.press("Tab");
  await expect.poll(() => marcadores(page)).toEqual(["letra", "letra", "–", "–"]);
  await page.keyboard.press("Enter");
  // Subalínea vazia + Enter: volta a alínea.
  await page.keyboard.press("Enter");
  await page.keyboard.type("publicar.");
  await page.keyboard.press("Enter");
  // Alínea vazia + Enter: sai das alíneas, para um parágrafo.
  await page.keyboard.press("Enter");
  await page.keyboard.type("Texto depois.");

  const itens = page.locator(".ProseMirror ol.alineas > li");
  await expect(itens).toHaveText([
    "levantar os dados;",
    "analisar os dados:",
    "por região;",
    "por ano;",
    "publicar.",
  ]);
  await expect.poll(() => marcadores(page)).toEqual(["letra", "letra", "–", "–", "letra"]);
  await expect(page.locator(".ProseMirror p", { hasText: "Texto depois." })).toHaveCount(1);
  await expect(page.locator(".ProseMirror p", { hasText: "Os objetivos são:" })).toHaveCount(1);

  // O salvamento automático grava, e o que foi gravado é o formato canônico:
  // as subalíneas dentro da alínea "b)". Ao reabrir, a estrutura está lá.
  const id = page.url().split("/documento/")[1].split(/[?#]/)[0];
  await expect
    .poll(async () => {
      const salvo = await documentoSalvo(page, id);
      const bloco = salvo.sections[0].content.find((no) => no.type === "alineas");
      return bloco?.type === "alineas"
        ? bloco.itens.map((item) => item.subalineas?.length ?? 0)
        : null;
    })
    .toEqual([0, 2, 0]);
  await page.reload();
  await expect(itens).toHaveCount(5);
  await expect(page.locator(".ProseMirror ol.alineas > li[data-subalinea]")).toHaveText([
    "por região;",
    "por ano;",
  ]);
  await expect.poll(() => marcadores(page)).toEqual(["letra", "letra", "–", "–", "letra"]);
});

test("o botão transforma parágrafos em alíneas e as alíneas de volta em parágrafos", async ({
  page,
}) => {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);

  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.type("Um;");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Dois.");
  // O parágrafo do cursor, que a digitação já deu ao editor. Vários
  // parágrafos selecionados de uma vez estão em `alineas.test.ts`: aqui a
  // seleção pelo teclado dependeria do `selectionchange` chegar antes do
  // clique, e o teste mediria a pressa do robô.
  const botao = page.getByRole("button", { name: /^Alíneas — a\), b\), c\)/ });
  await botao.click();
  await expect(page.locator(".ProseMirror ol.alineas > li")).toHaveText(["Dois."]);
  await expect(page.locator(".ProseMirror p")).toHaveText(["Um;"]);

  await botao.click();
  await expect(page.locator(".ProseMirror ol.alineas")).toHaveCount(0);
  await expect(page.locator(".ProseMirror p")).toHaveText(["Um;", "Dois."]);
});

// Fase 10, passo 10.2.7: as alíneas na prévia paginada (a letra de verdade,
// que a tela só desenha pelo CSS), na busca e nas estatísticas.
function trabalhoComAlineas(): Documento {
  const documento = tresSecoes();
  documento.sections[0].content = [
    { type: "paragraph", content: [{ type: "text", text: "Os objetivos são:" }] },
    {
      type: "alineas",
      itens: [
        { content: [{ type: "text", text: "levantar os dados;" }] },
        {
          content: [{ type: "text", text: "analisar os dados:" }],
          subalineas: [
            { content: [{ type: "text", text: "por região;" }] },
            { content: [{ type: "text", text: "por município;" }] },
          ],
        },
        { content: [{ type: "text", text: "publicar." }] },
      ],
    },
  ];
  return documento;
}

test("prévia: as letras e o travessão das alíneas, com o texto", async ({ page }) => {
  await abrirDocumento(page, trabalhoComAlineas());
  await page.getByRole("button", { name: "Prévia", exact: true }).click();
  const tela = page.getByRole("dialog", { name: "Prévia do trabalho" });
  await expect(tela.getByRole("status")).toHaveText(/\d+ páginas?/, { timeout: 30_000 });
  await expect(page.locator(".pagedjs_page .pv-alinea")).toHaveText([
    "a)levantar os dados;",
    "b)analisar os dados:",
    "–por região;",
    "–por município;",
    "c)publicar.",
  ]);
  await expect(page.locator(".pagedjs_page .pv-subalinea")).toHaveCount(2);
});

test("busca: acha o termo dentro da subalínea e o realça na linha certa", async ({ page }) => {
  await abrirDocumento(page, trabalhoComAlineas());
  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.press("ControlOrMeta+f");
  const busca = page.getByRole("search", { name: "Localizar e substituir" });
  await busca.getByRole("textbox", { name: "Localizar" }).fill("município");
  await expect(busca).toContainText("1 resultado");
  // Realçado na subalínea, e só nela; Enter a torna a ocorrência atual.
  const naSubalinea = page.locator(".ProseMirror ol.alineas > li[data-subalinea] .realce-busca");
  await expect(naSubalinea).toHaveText("município");
  await expect(page.locator(".ProseMirror .realce-busca")).toHaveCount(1);
  await busca.getByRole("textbox", { name: "Localizar" }).press("Enter");
  await expect(
    page.locator(".ProseMirror ol.alineas > li[data-subalinea] .realce-busca-atual"),
  ).toHaveText("município");
});

test("estatísticas: cada alínea e subalínea conta como parágrafo", async ({ page }) => {
  await abrirDocumento(page, trabalhoComAlineas());
  const barra = page.getByRole("region", { name: "Estatísticas do texto" });
  // Introdução (título), "Os objetivos são:", cinco linhas de alínea, e as
  // outras duas seções com título e parágrafo: 11 parágrafos.
  await expect(barra).toContainText("11 parágrafos");
});
