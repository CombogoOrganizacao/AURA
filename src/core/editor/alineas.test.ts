import { getSchema } from "@tiptap/core";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import type { Node as NoPM } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";

import {
  alternarAlineas,
  backspaceNaAlinea,
  enterNaAlinea,
  marcadoresNaTela,
  naAlinea,
  shiftTabNaAlinea,
  tabNaAlinea,
} from "./alineas";
import { Alinea, Alineas } from "./nodes/alineas";
import { Documento } from "./nodes/documento";
import { Secao } from "./nodes/section";

// Mesma técnica de novaSecao.test.ts: só `EditorState`, sem DOM.
const schema = getSchema([Documento, Paragraph, Text, Secao, Alineas, Alinea]);

const p = (texto = "") => schema.nodes.paragraph.create(null, texto ? schema.text(texto) : null);
const a = (texto = "", subalinea = false) =>
  schema.nodes.alinea.create({ subalinea }, texto ? schema.text(texto) : null);
const bloco = (...linhas: NoPM[]) => schema.nodes.alineas.create(null, linhas);

function estado(conteudo: NoPM[], textoDoCursor: string, deslocamento = 0) {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.secao.create({ id: "s1", nivel: 1, titulo: "" }, conteudo),
  ]);
  // O cursor vai para o bloco de texto cujo conteúdo é `textoDoCursor`
  // (vazio: o primeiro bloco de texto vazio).
  let pos = -1;
  doc.descendants((no, posicao) => {
    if (pos === -1 && no.isTextblock && no.textContent === textoDoCursor) pos = posicao + 1;
  });
  if (pos === -1) throw new Error(`sem bloco "${textoDoCursor}"`);
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, pos + deslocamento),
  });
}

type Comando = (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean;

function aplicar(antes: EditorState, comando: Comando) {
  let depois = antes;
  const tratou = comando(antes, (tr) => {
    depois = antes.apply(tr);
  });
  return { tratou, depois };
}

// A seção como texto legível: "p:Texto", "a:Item", "s:Sub", e "|" separa os
// blocos de alíneas.
function forma(state: EditorState): string[] {
  const saida: string[] = [];
  state.doc.child(0).forEach((no) => {
    if (no.type.name === "paragraph") saida.push(`p:${no.textContent}`);
    else {
      saida.push("[");
      no.forEach((linha) =>
        saida.push(`${linha.attrs.subalinea ? "s" : "a"}:${linha.textContent}`),
      );
      saida.push("]");
    }
  });
  return saida;
}

describe("alternarAlineas (botão Alíneas)", () => {
  it("parágrafo vazio vira um bloco de um item vazio, com o cursor nele", () => {
    const { tratou, depois } = aplicar(estado([p("Antes"), p()], ""), alternarAlineas);
    expect(tratou).toBe(true);
    expect(forma(depois)).toEqual(["p:Antes", "[", "a:", "]"]);
    expect(depois.selection.$from.parent.type.name).toBe("alinea");
  });

  it("parágrafos selecionados viram um item cada, no mesmo bloco", () => {
    const antes = estado([p("Um"), p("Dois"), p("Três")], "Um");
    // "Um" ocupa 4 posições (2 letras e as duas bordas): +5 cai dentro de "Dois".
    const fim = antes.doc.resolve(antes.selection.from + 5);
    const selecionado = antes.apply(
      antes.tr.setSelection(TextSelection.create(antes.doc, antes.selection.from, fim.pos)),
    );
    const { depois } = aplicar(selecionado, alternarAlineas);
    expect(forma(depois)).toEqual(["[", "a:Um", "a:Dois", "]", "p:Três"]);
  });

  it("dentro das alíneas, o bloco inteiro volta a parágrafos, com o cursor na mesma linha", () => {
    const antes = estado([bloco(a("Um"), a("Dois", true))], "Dois", 2);
    const { depois } = aplicar(antes, alternarAlineas);
    expect(forma(depois)).toEqual(["p:Um", "p:Dois"]);
    expect(depois.selection.$from.parent.textContent).toBe("Dois");
    expect(depois.selection.$from.parentOffset).toBe(2);
  });
});

describe("Enter", () => {
  it("com texto, cria a próxima linha no mesmo nível", () => {
    const fimDeSub = estado([bloco(a("Um"), a("Sub", true))], "Sub", 3);
    expect(forma(aplicar(fimDeSub, enterNaAlinea).depois)).toEqual([
      "[",
      "a:Um",
      "s:Sub",
      "s:",
      "]",
    ]);
    const meio = estado([bloco(a("Umdois"))], "Umdois", 2);
    expect(forma(aplicar(meio, enterNaAlinea).depois)).toEqual(["[", "a:Um", "a:dois", "]"]);
  });

  it("numa subalínea vazia, ela volta a alínea", () => {
    const antes = estado([bloco(a("Um"), a("", true))], "");
    expect(forma(aplicar(antes, enterNaAlinea).depois)).toEqual(["[", "a:Um", "a:", "]"]);
  });

  it("numa alínea vazia no fim, sai: a linha vira parágrafo depois do bloco", () => {
    const antes = estado([bloco(a("Um"), a())], "");
    const { depois } = aplicar(antes, enterNaAlinea);
    expect(forma(depois)).toEqual(["[", "a:Um", "]", "p:"]);
    expect(depois.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("numa alínea vazia no meio, o bloco se parte em dois com o parágrafo entre eles", () => {
    const antes = estado([bloco(a("Um"), a(), a("Três"))], "");
    expect(forma(aplicar(antes, enterNaAlinea).depois)).toEqual([
      "[",
      "a:Um",
      "]",
      "p:",
      "[",
      "a:Três",
      "]",
    ]);
  });

  it("fora das alíneas, não trata", () => {
    expect(aplicar(estado([p("Texto")], "Texto"), enterNaAlinea).tratou).toBe(false);
  });
});

describe("Tab e Shift+Tab", () => {
  it("Tab torna a alínea subalínea da anterior; Shift+Tab a devolve", () => {
    const antes = estado([bloco(a("Um"), a("Dois"))], "Dois");
    const sub = aplicar(antes, tabNaAlinea).depois;
    expect(forma(sub)).toEqual(["[", "a:Um", "s:Dois", "]"]);
    expect(forma(aplicar(sub, shiftTabNaAlinea).depois)).toEqual(["[", "a:Um", "a:Dois", "]"]);
  });

  it("na primeira linha e na subalínea, Tab não muda nada mas consome a tecla", () => {
    const primeira = estado([bloco(a("Um"))], "Um");
    const r1 = aplicar(primeira, tabNaAlinea);
    expect(r1.tratou).toBe(true);
    expect(forma(r1.depois)).toEqual(["[", "a:Um", "]"]);
    const sub = estado([bloco(a("Um"), a("Sub", true))], "Sub");
    expect(forma(aplicar(sub, tabNaAlinea).depois)).toEqual(["[", "a:Um", "s:Sub", "]"]);
  });

  it("fora das alíneas, não tratam (a tabela usa o Tab)", () => {
    const fora = estado([p("Texto")], "Texto");
    expect(tabNaAlinea(fora)).toBe(false);
    expect(shiftTabNaAlinea(fora)).toBe(false);
  });
});

describe("Backspace no começo da linha", () => {
  it("na subalínea, volta a alínea", () => {
    const antes = estado([bloco(a("Um"), a("Sub", true))], "Sub");
    expect(forma(aplicar(antes, backspaceNaAlinea).depois)).toEqual(["[", "a:Um", "a:Sub", "]"]);
  });

  it("na primeira linha, ela sai como parágrafo antes do bloco", () => {
    const antes = estado([bloco(a("Um"), a("Dois"))], "Um");
    expect(forma(aplicar(antes, backspaceNaAlinea).depois)).toEqual(["p:Um", "[", "a:Dois", "]"]);
  });

  it("nas outras alíneas e no meio do texto, fica com o padrão (juntar)", () => {
    expect(aplicar(estado([bloco(a("Um"), a("Dois"))], "Dois"), backspaceNaAlinea).tratou).toBe(
      false,
    );
    expect(aplicar(estado([bloco(a("Um"))], "Um", 1), backspaceNaAlinea).tratou).toBe(false);
  });
});

// A marcação que a tela desenha como texto (decoração), para o leitor de tela
// ler a letra (29/11/2026).
describe("marcadoresNaTela", () => {
  const estadoDe = (conteudo: NoPM[]) =>
    EditorState.create({
      schema,
      doc: schema.nodes.doc.create(null, [
        schema.nodes.secao.create({ id: "s1", nivel: 1, titulo: "" }, conteudo),
      ]),
    });

  it("letra nas alíneas, travessão nas subalíneas, logo no começo de cada linha", () => {
    const estado = estadoDe([
      p("Antes"),
      bloco(a("Um"), a("Sub", true), a("Dois")),
      p("Entre"),
      bloco(a("Outro")),
    ]);
    const marcas = marcadoresNaTela(estado.doc);
    expect(marcas.map((m) => [m.marcador, m.subalinea])).toEqual([
      ["a)", false],
      ["–", true],
      ["b)", false],
      ["a)", false],
    ]);
    // A posição é o começo do texto da linha.
    expect(marcas.map((m) => estado.doc.resolve(m.posicao).parent.textContent)).toEqual([
      "Um",
      "Sub",
      "Dois",
      "Outro",
    ]);
    expect(marcas.every((m) => estado.doc.resolve(m.posicao).parentOffset === 0)).toBe(true);
  });

  it("subalínea na primeira linha é marcada como alínea (como na serialização)", () => {
    const estado = estadoDe([bloco(a("Solta", true), a("Dois"))]);
    expect(marcadoresNaTela(estado.doc).map((m) => m.marcador)).toEqual(["a)", "b)"]);
  });
});

describe("naAlinea", () => {
  it("diz se o cursor está numa linha de alínea", () => {
    expect(naAlinea(estado([bloco(a("Um"))], "Um"))).toBe(true);
    expect(naAlinea(estado([p("Um")], "Um"))).toBe(false);
  });
});
