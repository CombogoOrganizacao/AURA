import { describe, expect, it } from "vitest";

import type { NoAlineas } from "../types";
import {
  MARCADOR_SUBALINEA,
  marcadorDaAlinea,
  marcadoresDasLinhas,
  validarAlineas,
} from "./alineas";

// Alíneas e subalíneas — NBR 6024 por fonte secundária (ver o cabeçalho de
// `alineas.ts`).
describe("marcadorDaAlinea", () => {
  it("letra minúscula e parêntese, na ordem: a), b), c)", () => {
    expect([0, 1, 2].map(marcadorDaAlinea)).toEqual(["a)", "b)", "c)"]);
  });

  it("depois do z), aa), ab)… sem repetir letra", () => {
    expect(marcadorDaAlinea(25)).toBe("z)");
    expect(marcadorDaAlinea(26)).toBe("aa)");
    expect(marcadorDaAlinea(27)).toBe("ab)");
    expect(marcadorDaAlinea(51)).toBe("az)");
    expect(marcadorDaAlinea(52)).toBe("ba)");
    const cem = Array.from({ length: 100 }, (_, indice) => marcadorDaAlinea(indice));
    expect(new Set(cem).size).toBe(100);
  });

  it("índice negativo ou fracionário é erro de quem chama", () => {
    expect(() => marcadorDaAlinea(-1)).toThrow(RangeError);
    expect(() => marcadorDaAlinea(1.5)).toThrow(RangeError);
  });
});

describe("MARCADOR_SUBALINEA", () => {
  it("é o travessão do abnTeX2 (meia-risca), não o hífen", () => {
    expect(MARCADOR_SUBALINEA).toBe("–");
  });
});

describe("validarAlineas", () => {
  const texto = (t: string) => [{ type: "text" as const, text: t }];

  it("conforme: itens com e sem subalíneas, e item ainda vazio", () => {
    const no: NoAlineas = {
      type: "alineas",
      itens: [
        { content: texto("primeira;") },
        { content: texto("segunda:"), subalineas: [{ content: texto("sub;") }, {}] },
        {},
      ],
    };
    expect(validarAlineas(no)).toEqual([]);
  });

  it("sem nenhum item: erro", () => {
    expect(validarAlineas({ type: "alineas", itens: [] })).toEqual([
      { caminho: "itens", mensagem: "alíneas sem nenhum item" },
    ]);
  });

  it("lista de subalíneas vazia: erro, com a letra da alínea", () => {
    const no: NoAlineas = {
      type: "alineas",
      itens: [{ content: texto("a;") }, { content: texto("b."), subalineas: [] }],
    };
    expect(validarAlineas(no)).toEqual([
      {
        caminho: "itens[1].subalineas",
        mensagem: "a alínea b) tem a lista de subalíneas vazia",
      },
    ]);
  });
});

describe("marcadoresDasLinhas", () => {
  it("a forma do editor: letra nas alíneas, travessão nas subalíneas", () => {
    expect(marcadoresDasLinhas([false, true, true, false])).toEqual(["a)", "–", "–", "b)"]);
  });

  it("subalínea na primeira linha conta como alínea", () => {
    expect(marcadoresDasLinhas([true, false])).toEqual(["a)", "b)"]);
  });
});
