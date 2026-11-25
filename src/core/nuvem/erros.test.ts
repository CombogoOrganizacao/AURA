import { describe, expect, it } from "vitest";

import { ErroConteudo } from "./conteudo";
import { erroDaNuvem, ErroNuvem, type CodigoErroNuvem } from "./erros";

describe("erroDaNuvem", () => {
  it.each<[string, CodigoErroNuvem]>([
    ["unavailable", "sem-rede"],
    ["resource-exhausted", "cota"],
    ["permission-denied", "sem-acesso"],
    ["unauthenticated", "sem-acesso"],
    ["aborted", "conflito"],
    ["firestore/unavailable", "sem-rede"],
    ["internal", "desconhecido"],
  ])("%s vira %s", (code, codigo) => {
    const causa = Object.assign(new Error("do SDK"), { code });
    const erro = erroDaNuvem(causa);
    expect(erro).toBeInstanceOf(ErroNuvem);
    expect(erro).toMatchObject({ codigo, cause: causa });
  });

  it("o que já é erro do AURA passa como está", () => {
    for (const erro of [
      new ErroNuvem("conflito"),
      new ErroConteudo("corrompido"),
      new Error("bug nosso"),
    ]) {
      expect(erroDaNuvem(erro)).toBe(erro);
    }
  });

  it("o que nem erro é não some", () => {
    for (const causa of ["texto", undefined, null, 3]) {
      expect(erroDaNuvem(causa)).toMatchObject({ codigo: "desconhecido" });
    }
  });

  it("toda mensagem de falha passageira diz que o trabalho continua salvo", () => {
    for (const codigo of ["sem-rede", "cota", "desconhecido"] as const) {
      expect(new ErroNuvem(codigo).message).toContain("continua salvo neste navegador");
    }
  });
});
