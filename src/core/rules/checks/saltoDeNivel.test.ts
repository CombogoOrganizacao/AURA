import { describe, expect, it } from "vitest";

import type { Documento, NivelSecao } from "../../document/types";
import { conferirCom } from "../__tests__/conferirCom";
import { saltoDeNivel } from "./saltoDeNivel";

// Seção que pula um nível — NBR 6024, por fonte secundária (ver o cabeçalho
// de `saltoDeNivel.ts`).

function comNiveis(...niveis: NivelSecao[]) {
  return (d: Documento) => {
    const modelo = [...d.sections].sort((a, b) => a.ordem - b.ordem)[0];
    d.sections = niveis.map((nivel, ordem) => ({
      ...structuredClone(modelo),
      id: `s${ordem}`,
      ordem,
      nivel,
      titulo: `Seção ${ordem}`,
    }));
  };
}

describe("salto-de-nivel (NBR 6024, fonte secundária)", () => {
  it("conforme: nenhum achado", () => {
    expect(conferirCom(saltoDeNivel)).toEqual([]);
  });

  it("descer um nível por vez e voltar vários de uma vez não é salto", () => {
    expect(conferirCom(saltoDeNivel, comNiveis(1, 2, 3, 4, 5, 1, 2))).toEqual([]);
  });

  it("do nível 1 para o 3: aviso na seção que pulou, com o número que saiu", () => {
    const achados = conferirCom(saltoDeNivel, comNiveis(1, 3, 2));
    expect(achados).toHaveLength(1);
    expect(achados[0]).toMatchObject({
      regra: "salto-de-nivel",
      gravidade: "aviso",
      item: "NBR 6024",
      local: { tipo: "bloco", onde: { tipo: "secao", id: "s1" } },
    });
    expect(achados[0].mensagem).toMatch(
      /^A seção 1\.0\.1 Seção 1 pula do nível 1 para o 3, .*mude o nível dela para 2/,
    );
  });

  it("primeira seção que não é primária", () => {
    const achados = conferirCom(saltoDeNivel, comNiveis(2, 3));
    expect(achados).toHaveLength(1);
    expect(achados[0].mensagem).toMatch(/^A primeira seção, 0\.1 Seção 0, é de nível 2/);
  });

  it("dois saltos, dois avisos", () => {
    const achados = conferirCom(saltoDeNivel, comNiveis(1, 3, 1, 4));
    expect(achados.map((a) => a.local)).toEqual([
      { tipo: "bloco", onde: { tipo: "secao", id: "s1" } },
      { tipo: "bloco", onde: { tipo: "secao", id: "s3" } },
    ]);
  });
});
