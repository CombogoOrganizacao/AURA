import { describe, expect, it } from "vitest";

import type { NoAlineas } from "../../document/types";
import { documentoComAlineas, IMAGENS } from "../../export/latex/__fixtures__/documento";
import { gerarTex } from "../../export/latex/document";
import { lerTex, type TexLido } from "./lerTex";
import { montarReimportacao } from "./reimport";

// Alíneas na volta do `.tex` (Fase 10, passo 10.2.5).

function ler(tex: string): TexLido {
  const resultado = lerTex(tex, { chavesDeReferencia: new Set() });
  if (!resultado.ok) throw new Error(resultado.erro.mensagem);
  return resultado.tex;
}

const deFora = (...corpo: string[]) =>
  ler(
    [
      "\\documentclass{abntex2}",
      "\\begin{document}",
      "\\chapter{Objetivos}",
      "Os objetivos:",
      ...corpo,
      "\\end{document}",
    ].join("\n"),
  );

const alineasDe = (lido: TexLido) =>
  lido.secoes[0].content.filter((no): no is NoAlineas => no.type === "alineas");

const textos = (bloco: NoAlineas) =>
  bloco.itens.map((item) => [
    item.content?.map((no) => (no.type === "text" ? no.text : no.type)).join(""),
    (item.subalineas ?? []).map((sub) =>
      sub.content?.map((no) => (no.type === "text" ? no.text : no.type)).join(""),
    ),
  ]);

describe("alíneas no .tex", () => {
  it("o ciclo do AURA: exportar e importar devolve o mesmo documento, sem aviso", () => {
    const original = documentoComAlineas();
    const lido = ler(gerarTex(original, IMAGENS));
    const { documento, relatorio } = montarReimportacao(original, lido, {
      gerarId: () => "novo",
    });
    expect(relatorio.semMudancas).toBe(true);
    expect(relatorio.avisos).toEqual([]);
    expect(documento).toEqual(original);
  });

  it("de fora: alineas com subalineas, e o alineas aninhado (o 2.º nível do abnTeX2)", () => {
    const lido = deFora(
      "\\begin{alineas}",
      "  \\item primeira;",
      "  \\item segunda:",
      "  \\begin{subalineas}",
      "    \\item sub um;",
      "    \\item sub dois;",
      "  \\end{subalineas}",
      "  \\item terceira:",
      "  \\begin{alineas}",
      "    \\item aninhada.",
      "  \\end{alineas}",
      "\\end{alineas}",
    );
    const [bloco] = alineasDe(lido);
    expect(textos(bloco)).toEqual([
      ["primeira;", []],
      ["segunda:", ["sub um;", "sub dois;"]],
      ["terceira:", ["aninhada."]],
    ]);
    expect(lido.avisos).toEqual([]);
  });

  it("enumerate com letra vira alíneas, com aviso; o numérico continua parágrafos", () => {
    const comLetra = deFora(
      "\\begin{enumerate}[label=\\alph*)]",
      "  \\item um;",
      "  \\item dois.",
      "\\end{enumerate}",
    );
    expect(textos(alineasDe(comLetra)[0])).toEqual([
      ["um;", []],
      ["dois.", []],
    ]);
    expect(comLetra.avisos.map((a) => a.mensagem)).toContain(
      "Lista numerada por letras (enumerate) virou alíneas: a letra e o parêntese agora são do AURA.",
    );

    const curto = deFora("\\begin{enumerate}[a)]", "  \\item um.", "\\end{enumerate}");
    expect(alineasDe(curto)).toHaveLength(1);

    const numerico = deFora("\\begin{enumerate}", "  \\item um.", "\\end{enumerate}");
    expect(alineasDe(numerico)).toHaveLength(0);
  });

  it("rótulo próprio e texto depois das subalíneas: avisos, sem perder texto", () => {
    const lido = deFora(
      "\\begin{alineas}",
      "  \\item[x)] com rótulo:",
      "  \\begin{subalineas}",
      "    \\item sub;",
      "  \\end{subalineas}",
      "  e mais texto.",
      "\\end{alineas}",
    );
    expect(textos(alineasDe(lido)[0])).toEqual([["com rótulo:", ["sub; e mais texto."]]]);
    const mensagens = lido.avisos.map((a) => a.mensagem);
    expect(mensagens).toContain(
      "O rótulo próprio de um item (\\item[x)]) foi trocado pela letra da alínea.",
    );
    expect(mensagens).toContain(
      "Texto depois das subalíneas, no mesmo item: entrou no fim da última.",
    );
  });
});
