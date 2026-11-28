import { describe, expect, it } from "vitest";

import type { Documento, NoAlineas, NoInline } from "../../document/types";
import { conferirCom } from "../__tests__/conferirCom";
import { alineasPontuacao } from "./alineasPontuacao";

// Pontuação das alíneas — NBR 6024, por fonte secundária (ver o cabeçalho de
// `alineasPontuacao.ts`). Um caso por aviso e o caso conforme.

const t = (texto: string): NoInline[] => [{ type: "text", text: texto }];

function comAlineas(antes: string, bloco: NoAlineas) {
  return (d: Documento) => {
    const primeira = [...d.sections].sort((a, b) => a.ordem - b.ordem)[0];
    primeira.content = [{ type: "paragraph", content: t(antes) }, bloco];
  };
}

const CONFORME: NoAlineas = {
  type: "alineas",
  itens: [
    { content: t("levantar os dados;") },
    {
      content: t("analisar os dados:"),
      subalineas: [{ content: t("por região;") }, { content: t("por ano;") }],
    },
    {
      content: [
        { type: "text", text: "publicar." },
        { type: "nota_rodape", texto: "Nota depois do ponto." },
      ],
    },
  ],
};

function mensagens(bloco: NoAlineas, antes = "Os objetivos são:") {
  return conferirCom(alineasPontuacao, comAlineas(antes, bloco)).map((a) => a.mensagem);
}

describe("alineas-pontuacao (NBR 6024, fonte secundária)", () => {
  it("documento sem alíneas: nenhum achado", () => {
    expect(conferirCom(alineasPontuacao)).toEqual([]);
  });

  it("conforme: dois-pontos antes, ; nas do meio, : antes das subalíneas, . na última", () => {
    expect(conferirCom(alineasPontuacao, comAlineas("Os objetivos são:", CONFORME))).toEqual([]);
  });

  it("aviso, no bloco: texto antes das alíneas sem dois-pontos", () => {
    const achados = conferirCom(alineasPontuacao, comAlineas("Os objetivos são.", CONFORME));
    expect(achados).toHaveLength(1);
    expect(achados[0]).toMatchObject({
      regra: "alineas-pontuacao",
      gravidade: "aviso",
      item: "NBR 6024",
      local: { tipo: "bloco", onde: { tipo: "secao" }, no: 1 },
    });
    expect(achados[0].mensagem).toMatch(/^O texto antes das alíneas na seção 1 .* dois-pontos/);
  });

  it("alínea começando com maiúscula; sigla não conta", () => {
    const bloco = structuredClone(CONFORME);
    bloco.itens[0].content = t("Levantar os dados;");
    bloco.itens[2].content = t("ABNT e publicar.");
    expect(mensagens(bloco)).toEqual([
      expect.stringMatching(/^A alínea a\) .* começa com maiúscula\./),
    ]);
  });

  it("alínea do meio sem ponto e vírgula", () => {
    const bloco = structuredClone(CONFORME);
    bloco.itens[0].content = t("levantar os dados");
    expect(mensagens(bloco)).toEqual([
      expect.stringMatching(/^A alínea a\) .* não termina em ";"\. .*ponto e vírgula\./),
    ]);
  });

  it("última sem ponto", () => {
    const bloco = structuredClone(CONFORME);
    bloco.itens[2].content = t("publicar;");
    expect(mensagens(bloco)).toEqual([
      expect.stringMatching(/^A alínea c\) .* não termina em "\."\. .*a última termina em ponto\./),
    ]);
  });

  it("alínea com subalíneas sem dois-pontos", () => {
    const bloco = structuredClone(CONFORME);
    bloco.itens[1].content = t("analisar os dados;");
    expect(mensagens(bloco)).toEqual([
      expect.stringMatching(/^A alínea b\) .* não termina em ":"\. .*dois-pontos\./),
    ]);
  });

  it("subalínea: maiúscula e pontuação, com o nome dela na mensagem", () => {
    const bloco = structuredClone(CONFORME);
    bloco.itens[1].subalineas![1].content = t("Por ano");
    expect(mensagens(bloco)).toEqual([
      expect.stringMatching(/^A subalínea 2 da alínea b\) .* começa com maiúscula/),
      expect.stringMatching(/^A subalínea 2 da alínea b\) .* não termina em ";"/),
    ]);
  });

  it("a subalínea que fecha o bloco termina em ponto", () => {
    const bloco: NoAlineas = {
      type: "alineas",
      itens: [
        { content: t("primeira;") },
        {
          content: t("segunda:"),
          subalineas: [{ content: t("sub um;") }, { content: t("sub dois.") }],
        },
      ],
    };
    expect(mensagens(bloco)).toEqual([]);
  });

  it("linha ainda vazia não é apontada", () => {
    const bloco = structuredClone(CONFORME);
    bloco.itens.push({});
    // A "publicar." deixa de ser a última, e é ela que se aponta, não a vazia.
    expect(mensagens(bloco)).toEqual([
      expect.stringMatching(/^A alínea c\) .* não termina em ";"/),
    ]);
  });
});
