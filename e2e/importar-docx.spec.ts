import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";

import { fromDocumento } from "../src/core/export/docx/fromDocumento";
import { PNG_1X1 } from "../src/core/export/latex/__fixtures__/documento";
import type { Documento, NoConteudo } from "../src/core/document/types";

import { abrirDocumento, documentoSalvo, secao, tresSecoes } from "./apoio";

// Passos 8.7.1 e 8.7.2 — importar um `.docx`. O Vitest prova a leitura da árvore
// (`core/import/docx/`); aqui, o caminho inteiro no navegador: o mammoth, o
// `DOMParser`, o relatório e a gravação.

async function importar(page: Page, bytes: Uint8Array, nome = "trabalho.docx") {
  await page.getByLabel("Arquivo .docx, .tex ou .zip").setInputFiles({
    name: nome,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from(bytes),
  });
}

function trabalhoExportado(): Documento {
  const documento = tresSecoes();
  documento.metadados.resumo = "Resumo do trabalho em um parágrafo.";
  documento.metadados.palavrasChave = ["educação", "escola"];
  documento.sections = [
    secao("s1", 0, "Introdução", "Texto da introdução."),
    { ...secao("s2", 1, "Objetivos", "Os objetivos."), nivel: 2 },
    { ...secao("s3", 2, "Específicos", "Os específicos."), nivel: 3 },
    secao("s4", 3, "Método", ""),
  ];
  documento.sections[3].content = [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Um " },
        { type: "text", text: "termo", marks: [{ type: "italico" }] },
        { type: "text", text: " e um " },
        { type: "text", text: "destaque", marks: [{ type: "negrito" }] },
        { type: "text", text: "." },
      ],
    },
  ];
  documento.apendices = [
    {
      id: "ap1",
      titulo: "Questionário",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Perguntas." }] }],
    },
  ];
  return documento;
}

test("o .docx exportado pelo AURA volta com títulos, níveis, texto e resumo", async ({ page }) => {
  const aberto = tresSecoes();
  await abrirDocumento(page, aberto);
  const bytes = await Packer.toBuffer(fromDocumento(trabalhoExportado(), new Map()));
  await importar(page, bytes);

  const dialogo = page.getByRole("dialog", { name: "Importar do Word" });
  await expect(dialogo).toContainText("Lido pelos estilos do Word");
  await dialogo.getByRole("radio", { name: /Substituir o conteúdo de/ }).check({ force: true });
  const secoes = dialogo.getByRole("region", { name: "Seções" });
  await expect(secoes).toContainText("Novos (4)");
  await expect(secoes).toContainText("Específicos");
  await expect(dialogo.getByRole("region", { name: "Dados do trabalho alterados" })).toContainText(
    "Resumo do trabalho em um parágrafo.",
  );
  await dialogo.getByRole("button", { name: "Substituir" }).click();
  await expect(dialogo).toBeHidden();

  await expect
    .poll(async () => {
      const salvo = await documentoSalvo(page, aberto.id);
      return salvo.sections.map(({ nivel, titulo }) => [nivel, titulo]);
    })
    .toEqual([
      [1, "Introdução"],
      [2, "Objetivos"],
      [3, "Específicos"],
      [1, "Método"],
    ]);
  const salvo = await documentoSalvo(page, aberto.id);
  expect(salvo.metadados.resumo).toBe("Resumo do trabalho em um parágrafo.");
  expect(salvo.metadados.palavrasChave).toEqual(["educação", "escola"]);
  expect(salvo.sections[3].content).toEqual(trabalhoExportado().sections[3].content);
  expect(salvo.apendices.map((apendice) => apendice.titulo)).toEqual(["QUESTIONÁRIO"]);

  await expect(page.locator(".ProseMirror em")).toHaveText("termo");
  await page.getByRole("tab", { name: /Histórico/ }).click();
  await expect(page.getByRole("list", { name: "Versões" })).toContainText("Antes da reimportação");
});

// Passo 8.7.2.
test("figura com a imagem, tabela e nota de rodapé voltam do .docx do AURA", async ({ page }) => {
  const aberto = tresSecoes();
  await abrirDocumento(page, aberto);
  const documento = tresSecoes();
  const conteudo: NoConteudo[] = [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Os dados" },
        { type: "nota_rodape", texto: "Coletados em 2025." },
        { type: "text", text: " mostram isto." },
      ],
    },
    {
      type: "figura",
      id: "f1",
      legenda: "Fluxo do processo",
      fonte: "Elaborado pela autora",
      imagem: "img1",
    },
    {
      type: "tabela",
      id: "t1",
      legenda: "Resultados por grupo",
      fonte: "Dados da pesquisa",
      linhas: [
        {
          celulas: [
            { cabecalho: true, content: [{ type: "text", text: "Grupo" }] },
            { cabecalho: true, content: [{ type: "text", text: "Total (%)" }] },
          ],
        },
        {
          celulas: [
            { cabecalho: false, content: [{ type: "text", text: "A" }] },
            { cabecalho: false, content: [{ type: "text", text: "40%" }] },
          ],
        },
      ],
    },
  ];
  documento.sections = [{ id: "s1", ordem: 0, nivel: 1, titulo: "Resultados", content: conteudo }];
  const imagem = {
    id: "img1",
    documentoId: documento.id,
    formato: "png" as const,
    largura: 1,
    altura: 1,
    bytes: PNG_1X1,
  };
  await importar(
    page,
    await Packer.toBuffer(fromDocumento(documento, new Map([["img1", imagem]]))),
  );

  const dialogo = page.getByRole("dialog", { name: "Importar do Word" });
  await dialogo.getByRole("radio", { name: /Substituir o conteúdo de/ }).check({ force: true });
  await expect(dialogo.getByRole("region", { name: "Seções" })).toContainText("Resultados");
  // Os avisos são os de sempre (capa, sumário e listas não entram); nenhum
  // fala de figura, tabela ou nota perdida.
  const avisos = dialogo.getByRole("region", { name: "Avisos da reimportação" });
  await expect(avisos).toContainText("Não foram importados: LISTA DE FIGURAS");
  for (const perda of ["figura", "tabela", "imagem", "nota de rodapé", "legenda"]) {
    await expect(avisos).not.toContainText(perda);
  }
  await dialogo.getByRole("button", { name: "Substituir" }).click();
  await expect(dialogo).toBeHidden();

  await expect
    .poll(async () =>
      (await documentoSalvo(page, aberto.id)).sections[0]?.content.map((no) => no.type),
    )
    .toEqual(["paragraph", "figura", "tabela"]);
  const [paragrafo, figura, tabela] = (await documentoSalvo(page, aberto.id)).sections[0].content;
  expect(paragrafo).toEqual(conteudo[0]);
  expect(figura).toMatchObject({ legenda: "Fluxo do processo", fonte: "Elaborado pela autora" });
  expect(figura.type === "figura" && figura.imagem).toBeTruthy();
  const original = conteudo[2] as Extract<NoConteudo, { type: "tabela" }>;
  expect(tabela).toMatchObject({
    legenda: original.legenda,
    fonte: original.fonte,
    linhas: original.linhas,
  });

  // A imagem foi gravada na loja de imagens: o editor a mostra.
  await expect(page.locator(".ProseMirror img")).toHaveCount(1);
});

// Passo 8.5.4: a mescla que o AURA grava (`gridSpan` e `vMerge`) volta pelo
// mammoth como `colspan` e `rowspan`, e entra mesclada, sem aviso.
test("a tabela com células mescladas volta mesclada do .docx do AURA", async ({ page }) => {
  const aberto = tresSecoes();
  await abrirDocumento(page, aberto);
  const documento = tresSecoes();
  const t = (texto: string, cabecalho = false) => ({
    cabecalho,
    content: [{ type: "text" as const, text: texto }],
  });
  const coberta = (cabecalho = false) => ({ cabecalho, coberta: true as const });
  const linhas = [
    {
      celulas: [
        { ...t("Região", true), rowspan: 2 },
        { ...t("Matrículas", true), colspan: 2 },
        coberta(true),
      ],
    },
    { celulas: [coberta(true), t("2020", true), t("2021", true)] },
    { celulas: [{ ...t("Sul"), rowspan: 2 }, t("120"), t("130")] },
    { celulas: [coberta(), t("80"), t("90")] },
    { celulas: [t("Norte"), { ...t("Sem dados"), colspan: 2 }, coberta()] },
  ];
  documento.sections = [
    {
      id: "s1",
      ordem: 0,
      nivel: 1,
      titulo: "Resultados",
      content: [
        { type: "tabela", id: "t1", legenda: "Por região", fonte: "Dados da pesquisa", linhas },
      ],
    },
  ];
  await importar(page, await Packer.toBuffer(fromDocumento(documento)));

  const dialogo = page.getByRole("dialog", { name: "Importar do Word" });
  await dialogo.getByRole("radio", { name: /Substituir o conteúdo de/ }).check({ force: true });
  await expect(dialogo.getByRole("region", { name: "Avisos da reimportação" })).not.toContainText(
    "mescla",
  );
  await dialogo.getByRole("button", { name: "Substituir" }).click();
  await expect(dialogo).toBeHidden();

  await expect
    .poll(async () => (await documentoSalvo(page, aberto.id)).sections[0]?.content[0]?.type)
    .toBe("tabela");
  const salvo = (await documentoSalvo(page, aberto.id)).sections[0].content[0];
  if (salvo.type !== "tabela") throw new Error("sem tabela");
  expect(salvo.linhas).toEqual(linhas);

  // E o editor desenha a mescla: a âncora com o vão, e as cobertas escondidas.
  await expect(page.locator(".doc-tabela [rowspan]")).toHaveCount(2);
  await expect(page.locator(".doc-tabela [colspan]")).toHaveCount(2);
  await expect(page.locator(".doc-tabela [data-coberta]")).toHaveCount(4);
});

test("TCC feito à mão no Word: o negrito sem estilo vira aviso, e o trabalho novo abre", async ({
  page,
}) => {
  const aberto = tresSecoes();
  await abrirDocumento(page, aberto);
  const negrito = (texto: string) =>
    new Paragraph({ children: [new TextRun({ text: texto, bold: true })] });
  const docx = new Document({
    sections: [
      {
        children: [
          negrito("UNIVERSIDADE DE TESTE"),
          new Paragraph("Fulana de Tal"),
          negrito("RESUMO"),
          new Paragraph("O resumo do aluno."),
          new Paragraph("Palavras-chave: leitura; escrita."),
          new Paragraph({ text: "1 INTRODUÇÃO", heading: HeadingLevel.HEADING_1 }),
          negrito("Contexto da pesquisa"),
          new Paragraph("Texto da introdução, com (Freire, 1987) citado à mão."),
          negrito("REFERÊNCIAS"),
          new Paragraph("FREIRE, Paulo. Pedagogia do oprimido. 1987."),
        ],
      },
    ],
  });
  await importar(page, await Packer.toBuffer(docx), "TCC do aluno.docx");

  const dialogo = page.getByRole("dialog", { name: "Importar do Word" });
  await dialogo.getByRole("radio", { name: /Criar um trabalho novo/ }).check({ force: true });
  const avisos = dialogo.getByRole("region", { name: "Avisos da reimportação" });
  await expect(avisos).toContainText("Possível título em “INTRODUÇÃO”: “Contexto da pesquisa”");
  await expect(avisos).toContainText("A lista de referências (1 parágrafo) não foi convertida");
  await expect(avisos).toContainText("Uma citação digitada");
  await expect(avisos).toContainText("2 parágrafos antes do primeiro título");
  await expect(dialogo.getByRole("region", { name: "Seções" })).toContainText("INTRODUÇÃO");
  await dialogo.getByRole("button", { name: "Criar trabalho" }).click();

  await page.waitForURL((url) => !url.pathname.endsWith(aberto.id));
  await expect(page.locator(".ProseMirror p")).toHaveText([
    "Contexto da pesquisa",
    "Texto da introdução, com (Freire, 1987) citado à mão.",
  ]);
  await expect(page.locator(".ProseMirror strong")).toHaveText("Contexto da pesquisa");
});

test("o .doc antigo é recusado, com o caminho para salvar como .docx", async ({ page }) => {
  await abrirDocumento(page, tresSecoes());
  // O `.doc` antigo, binário: a assinatura do formato OLE.
  const doc = new Uint8Array(64);
  doc.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await page.getByLabel("Arquivo .docx, .tex ou .zip").setInputFiles({
    name: "antigo.doc",
    mimeType: "application/msword",
    buffer: Buffer.from(doc),
  });
  await expect(page.getByRole("status").filter({ hasText: "Importação recusada" })).toContainText(
    "Salvar como → Documento do Word (.docx)",
  );
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator(".ProseMirror p").first()).toHaveText("Texto da introdução.");
});

// Fase 10, passo 10.2.5: as alíneas do .docx do AURA voltam como alíneas,
// pelos estilos Alinea e Subalinea, no navegador (mammoth e DOMParser).
test("as alíneas e subalíneas do .docx do AURA voltam como alíneas", async ({ page }) => {
  const aberto = tresSecoes();
  await abrirDocumento(page, aberto);
  const documento = tresSecoes();
  const alineas: NoConteudo = {
    type: "alineas",
    itens: [
      { content: [{ type: "text", text: "primeira;" }] },
      {
        content: [{ type: "text", text: "segunda:" }],
        subalineas: [
          { content: [{ type: "text", text: "sub um;" }] },
          { content: [{ type: "text", text: "sub dois;" }] },
        ],
      },
      { content: [{ type: "text", text: "terceira." }] },
    ],
  };
  documento.sections = [{ ...secao("s1", 0, "Objetivos", "Os objetivos:"), nivel: 1 }];
  documento.sections[0].content.push(alineas);
  await importar(page, await Packer.toBuffer(fromDocumento(documento, new Map())));

  const dialogo = page.getByRole("dialog", { name: "Importar do Word" });
  await dialogo.getByRole("radio", { name: /Substituir o conteúdo de/ }).check({ force: true });
  await expect(dialogo).not.toContainText("viraram um parágrafo por item");
  await dialogo.getByRole("button", { name: "Substituir" }).click();
  await expect(dialogo).toBeHidden();

  await expect
    .poll(async () => (await documentoSalvo(page, aberto.id)).sections[0]?.content.at(-1))
    .toEqual(alineas);
  await expect(page.locator(".ProseMirror ol.alineas > li")).toHaveText([
    "a) primeira;",
    "b) segunda:",
    "– sub um;",
    "– sub dois;",
    "c) terceira.",
  ]);
});
