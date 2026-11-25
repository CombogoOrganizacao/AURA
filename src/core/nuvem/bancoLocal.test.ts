import { describe, expect, it } from "vitest";

import { nomeDoBanco } from "./bancoLocal";

describe("nomeDoBanco", () => {
  it("sem conta, o banco da v1, com o que já estava salvo", () => {
    expect(nomeDoBanco(null)).toBe("aura");
  });

  it("uma conta nunca cai no banco de outra nem no comum", () => {
    expect(nomeDoBanco("a1")).toBe("aura-a1");
    expect(nomeDoBanco("A1")).not.toBe(nomeDoBanco("a1"));
    expect(() => nomeDoBanco("")).toThrow();
  });
});
