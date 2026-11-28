import { Packer } from "docx";
import mammoth from "mammoth";
import { describe, expect, it } from "vitest";

import { novoDocumento } from "../../document/factory";
import type { NoAlineas } from "../../document/types";
import type { NoHtmlColado } from "../../editor/paste";
import { fromDocumento } from "../../export/docx/fromDocumento";
import { CLASSE, MAPA_DE_ESTILOS } from "./estilos";
import { lerDocx } from "./lerDocx";

// Alíneas na importação do `.docx` (Fase 10, passo 10.2.5). A árvore escrita à
// mão, como em `lerDocx.test.ts`; o mammoth de verdade no último teste.

function el(tag: string, filhos: (NoHtmlColado | string)[], classe?: string): NoHtmlColado {
  return {
    tipo: "elemento",
    tag,
    ...(classe ? { classe } : {}),
    filhos: filhos.map((f) => (typeof f === "string" ? { tipo: "texto", texto: f } : f)),
  };
}
const p = (texto: string) => el("p", [texto]);
const h1 = (texto: string) => el("h1", [texto]);

const alineasDe = (lido: ReturnType<typeof lerDocx>) =>
  lido.secoes[0].content.filter((no): no is NoAlineas => no.type === "alineas");

const textos = (bloco: NoAlineas) =>
  bloco.itens.map((item) => [
    item.content?.map((no) => (no.type === "text" ? no.text : "")).join(""),
    (item.subalineas ?? []).map((sub) =>
      sub.content?.map((no) => (no.type === "text" ? no.text : "")).join(""),
    ),
  ]);

describe("alíneas no .docx", () => {
  it("pelo estilo do AURA: a lista com as subalíneas dentro do item", () => {
    const lido = lerDocx([
      h1("Objetivos"),
      p("Os objetivos:"),
      el(
        "ol",
        [
          el("li", ["primeira;"]),
          el("li", ["segunda:", el("ul", [el("li", ["sub;"])], CLASSE.subalineas)]),
          el("li", ["terceira."]),
        ],
        CLASSE.alineas,
      ),
    ]);
    expect(textos(alineasDe(lido)[0])).toEqual([
      ["primeira;", []],
      ["segunda:", ["sub;"]],
      ["terceira.", []],
    ]);
    expect(lido.avisos.map((a) => a.mensagem).join("\n")).not.toMatch(/listas/);
  });

  it("digitadas à mão: a), b) e o travessão viram alíneas, sem a marcação", () => {
    const lido = lerDocx([
      h1("Objetivos"),
      p("Os objetivos:"),
      p("a) levantar os dados;"),
      p("b) analisar:"),
      p("– por região;"),
      p("- por ano;"),
      p("c) publicar."),
      p("Texto depois."),
    ]);
    const conteudo = lido.secoes[0].content;
    expect(conteudo.map((no) => no.type)).toEqual(["paragraph", "alineas", "paragraph"]);
    expect(textos(alineasDe(lido)[0])).toEqual([
      ["levantar os dados;", []],
      ["analisar:", ["por região;", "por ano;"]],
      ["publicar.", []],
    ]);
    expect(lido.avisos.map((a) => a.mensagem)).toContain(
      "5 parágrafos começados por “a)”, “b)”… (e por travessão, entre eles) viraram alíneas: a letra e o travessão agora são do AURA, e a marcação digitada saiu.",
    );
  });

  it("não é lista: um parágrafo só com a), letra fora de ordem, ou que não começa no a)", () => {
    for (const paragrafos of [
      ["a) sozinho."],
      ["a) um;", "c) pulou o b."],
      ["b) começa no b;", "c) e segue."],
    ]) {
      const lido = lerDocx([h1("Seção"), ...paragrafos.map(p)]);
      expect(alineasDe(lido)).toHaveLength(0);
    }
  });

  it("o .docx do AURA passa pelo mammoth como a lista de alíneas", async () => {
    const d = novoDocumento();
    d.sections = [
      {
        id: "s1",
        ordem: 0,
        nivel: 1,
        titulo: "Um",
        content: [
          {
            type: "alineas",
            itens: [
              { content: [{ type: "text", text: "primeira;" }] },
              {
                content: [{ type: "text", text: "segunda:" }],
                subalineas: [{ content: [{ type: "text", text: "sub." }] }],
              },
            ],
          },
        ],
      },
    ];
    const buffer = await Packer.toBuffer(fromDocumento(d));
    const { value } = await mammoth.convertToHtml({ buffer }, { styleMap: [...MAPA_DE_ESTILOS] });
    expect(value).toContain(
      '<ol class="aura-alineas"><li>primeira;</li><li>segunda:<ul class="aura-subalineas"><li>sub.</li></ul></li></ol>',
    );
  });
});
