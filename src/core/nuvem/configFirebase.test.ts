import { describe, expect, it } from "vitest";

import { lerConfigFirebase, usaSimulador } from "./configFirebase";

const COMPLETA = {
  apiKey: "chave",
  authDomain: "aura.firebaseapp.com",
  projectId: "aura",
  appId: "1:2:web:3",
};
const VAZIA = {
  apiKey: undefined,
  authDomain: undefined,
  projectId: undefined,
  appId: undefined,
};

describe("lerConfigFirebase", () => {
  it("com tudo, devolve a configuração", () => {
    expect(lerConfigFirebase(COMPLETA)).toEqual({ situacao: "configurado", config: COMPLETA });
  });

  it("apara espaços: colar o valor com espaço na Vercel é comum", () => {
    expect(lerConfigFirebase({ ...COMPLETA, apiKey: " chave\n" })).toEqual({
      situacao: "configurado",
      config: COMPLETA,
    });
  });

  it("sem nenhuma variável, o app roda só local", () => {
    expect(lerConfigFirebase(VAZIA)).toEqual({ situacao: "ausente" });
    expect(lerConfigFirebase({ apiKey: "", authDomain: " ", projectId: "", appId: "" })).toEqual({
      situacao: "ausente",
    });
  });

  it("pela metade é erro, e diz o que falta", () => {
    expect(lerConfigFirebase({ ...COMPLETA, projectId: undefined, appId: "  " })).toEqual({
      situacao: "incompleto",
      faltam: ["projectId", "appId"],
    });
  });
});

describe("usaSimulador", () => {
  const demo = lerConfigFirebase({ ...COMPLETA, projectId: "demo-aura" });

  it("só com a variável ligada e projeto fictício", () => {
    expect(usaSimulador(demo, "1")).toBe(true);
    expect(usaSimulador(demo, undefined)).toBe(false);
    expect(usaSimulador(demo, "0")).toBe(false);
  });

  it("nunca num projeto de verdade, nem sem configuração", () => {
    expect(usaSimulador(lerConfigFirebase(COMPLETA), "1")).toBe(false);
    expect(usaSimulador(lerConfigFirebase(VAZIA), "1")).toBe(false);
  });
});
