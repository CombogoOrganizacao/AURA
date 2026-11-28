import { describe, expect, it } from "vitest";

import { buscarNoDocumento, substituirTodas } from "../../language/findReplace";
import { paragrafosDoCorpo } from "../../language/stats";
import { montarPrevia } from "../../preview/previa";
import { listarCitacoes } from "../../references/citacoes";
import { novoDocumento } from "../factory";
import { fromDocumento, toDocumento } from "../serialize";
import type { Documento, NoAlineas, NoInline } from "../types";
import { alineasDasLinhas, linhasDasAlineas } from "./alineas";

// Fase 10, passo 10.2.2: o bloco de alíneas em cada parte que percorre o
// documento. O comportamento de cada uma com parágrafo já é testado no
// próprio arquivo; aqui, que a alínea não some de nenhuma.

const texto = (t: string): NoInline[] => [{ type: "text", text: t }];

const ALINEAS: NoAlineas = {
  type: "alineas",
  itens: [
    { content: texto("primeira alínea;") },
    {
      content: texto("segunda alínea:"),
      subalineas: [
        {
          content: [
            { type: "text", text: "subalínea com " },
            { type: "citacao_narrativa", refId: "r1", pagina: null },
            { type: "text", text: " citado;" },
          ],
        },
        { content: texto("outra subalínea.") },
      ],
    },
  ],
};

function documento(): Documento {
  const d = novoDocumento();
  d.sections = [
    {
      id: "s1",
      ordem: 0,
      nivel: 1,
      titulo: "Introdução",
      content: [{ type: "paragraph", content: texto("Antes:") }, structuredClone(ALINEAS)],
    },
  ];
  return d;
}

describe("linhas e itens", () => {
  it("linhasDasAlineas: cada item seguido das subalíneas, com a marcação", () => {
    expect(linhasDasAlineas(ALINEAS).map((l) => [l.marcador, l.subalinea])).toEqual([
      ["a)", false],
      ["b)", false],
      ["–", true],
      ["–", true],
    ]);
  });

  it("alineasDasLinhas desfaz linhasDasAlineas", () => {
    expect(alineasDasLinhas(linhasDasAlineas(ALINEAS))).toEqual(ALINEAS);
  });

  it("subalínea na primeira linha vira alínea; item vazio fica sem content", () => {
    expect(
      alineasDasLinhas([
        { subalinea: true, content: texto("solta") },
        { subalinea: false, content: undefined },
      ]),
    ).toEqual({ type: "alineas", itens: [{ content: texto("solta") }, {}] });
  });
});

describe("no documento", () => {
  it("serialização: o editor e o formato canônico vão e voltam iguais", () => {
    const secoes = documento().sections;
    const doEditor = fromDocumento(secoes);
    const linhas = doEditor.content![0].content![1].content!;
    expect(linhas.map((l) => [l.type, l.attrs?.subalinea])).toEqual([
      ["alinea", false],
      ["alinea", false],
      ["alinea", true],
      ["alinea", true],
    ]);
    expect(toDocumento(doEditor)).toEqual(secoes);
  });

  it("a citação dentro da subalínea é encontrada", () => {
    expect(listarCitacoes(documento()).map((c) => c.refId)).toEqual(["r1"]);
  });

  it("estatísticas: cada linha conta como um parágrafo, sem a marcação", () => {
    expect(paragrafosDoCorpo(documento())).toEqual([
      "Introdução",
      "Antes:",
      "primeira alínea;",
      "segunda alínea:",
      "subalínea com  citado;",
      "outra subalínea.",
    ]);
  });

  it("busca acha o termo na linha certa, e a substituição o troca lá", () => {
    const d = documento();
    const achadas = buscarNoDocumento(d, "subalínea");
    expect(achadas.map((o) => o.campo)).toEqual([
      { tipo: "alinea", no: 1, linha: 2 },
      { tipo: "alinea", no: 1, linha: 3 },
    ]);
    const { documento: trocado, substituidas } = substituirTodas(d, "subalínea", "SUB");
    expect(substituidas).toBe(2);
    const bloco = trocado.sections[0].content[1] as NoAlineas;
    expect(linhasDasAlineas(bloco).map((l) => l.content?.[0])).toEqual([
      { type: "text", text: "primeira alínea;" },
      { type: "text", text: "segunda alínea:" },
      { type: "text", text: "SUB com " },
      { type: "text", text: "outra SUB." },
    ]);
    // A citação no meio da linha continua lá.
    expect(linhasDasAlineas(bloco)[2].content?.[1]).toMatchObject({ type: "citacao_narrativa" });
  });

  it("prévia: um bloco de alíneas com as linhas e a marcação", () => {
    const blocos = montarPrevia(documento()).elementos.flatMap((e) => e.blocos);
    const alineas = blocos.find((b) => b.tipo === "alineas");
    expect(alineas).toBeDefined();
    if (alineas?.tipo !== "alineas") return;
    expect(alineas.linhas.map((l) => [l.marcador, l.subalinea])).toEqual([
      ["a)", false],
      ["b)", false],
      ["–", true],
      ["–", true],
    ]);
  });
});
