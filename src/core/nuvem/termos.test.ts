import { describe, expect, it } from "vitest";

import { dataPorExtenso, errosDosTermos, precisaAceitar } from "./termos";
import { TERMOS_DE_TESTE } from "./termosDeTeste";
import { TERMOS_VIGENTES } from "./termosVigentes";

// Passo 9.9.4, preparado sem os textos (29/11/2026).

describe("precisaAceitar", () => {
  it("sem termos vigentes, ninguém precisa aceitar", () => {
    expect(precisaAceitar(null, null)).toBe(false);
    expect(precisaAceitar(null, { versao: "antiga", aceitoEm: null })).toBe(false);
  });

  it("com termos: quem nunca aceitou e quem aceitou outra versão precisam", () => {
    expect(precisaAceitar(TERMOS_DE_TESTE, null)).toBe(true);
    expect(precisaAceitar(TERMOS_DE_TESTE, { versao: "teste-0", aceitoEm: new Date() })).toBe(true);
    expect(precisaAceitar(TERMOS_DE_TESTE, { versao: "teste-1", aceitoEm: new Date() })).toBe(
      false,
    );
  });
});

describe("errosDosTermos", () => {
  it("o texto de teste está na forma", () => {
    expect(errosDosTermos(TERMOS_DE_TESTE)).toEqual([]);
  });

  // O texto de verdade, quando entrar: um texto mal colado falha aqui, no CI,
  // e não no site.
  it.skipIf(TERMOS_VIGENTES === null)("os textos vigentes estão na forma", () => {
    expect(errosDosTermos(TERMOS_VIGENTES!)).toEqual([]);
  });

  it("aponta versão, data, título e seção vazia", () => {
    const ruim = structuredClone(TERMOS_DE_TESTE);
    ruim.versao = "com espaço";
    ruim.vigenteDesde = "29/11/2026";
    ruim.termos.titulo = " ";
    ruim.privacidade.secoes.push({ titulo: "Vazia", paragrafos: [" "] });
    expect(errosDosTermos(ruim)).toEqual([
      'versão inválida: "com espaço"',
      'data inválida: "29/11/2026"',
      "privacidade, seção 2: sem texto",
      "termos: sem título",
    ]);
  });
});

describe("dataPorExtenso", () => {
  it("dia, mês por extenso e ano", () => {
    expect(dataPorExtenso("2026-11-29")).toBe("29 de novembro de 2026");
    expect(dataPorExtenso("2027-03-01")).toBe("1 de março de 2027");
  });
});
