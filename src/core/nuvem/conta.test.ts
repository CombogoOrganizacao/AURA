import { describe, expect, it } from "vitest";

import { conferirCadastro, emailPareceValido, mensagemDaConta, recuperacaoFalhou } from "./conta";

const CERTO = {
  nome: "Marina",
  email: "marina@unicap.br",
  senha: "12345678",
  confirmacao: "12345678",
};
const erro = (code: string) => Object.assign(new Error("x"), { code: `auth/${code}` });

describe("conferirCadastro", () => {
  it("dados certos não têm erro", () => {
    expect(conferirCadastro(CERTO)).toEqual({});
  });

  it("aponta cada campo", () => {
    expect(conferirCadastro({ ...CERTO, nome: "  " })).toHaveProperty("nome");
    expect(conferirCadastro({ ...CERTO, email: "marina" })).toHaveProperty("email");
    expect(conferirCadastro({ ...CERTO, senha: "1234567", confirmacao: "1234567" })).toEqual({
      senha: "Use ao menos 8 caracteres.",
    });
    expect(conferirCadastro({ ...CERTO, confirmacao: "12345679" })).toHaveProperty("confirmacao");
  });

  it("a senha não é aparada: espaço faz parte dela", () => {
    expect(conferirCadastro({ ...CERTO, senha: " 123456 ", confirmacao: " 123456 " })).toEqual({});
    expect(conferirCadastro({ ...CERTO, confirmacao: "12345678 " })).toHaveProperty("confirmacao");
  });

  it("forma do e-mail", () => {
    for (const bom of ["a@b.co", " a@b.co ", "nome.sobrenome+x@aluno.unicap.br"]) {
      expect(emailPareceValido(bom), bom).toBe(true);
    }
    for (const ruim of ["", "a", "a@b", "a@b.", "a b@c.co", "@b.co", "a@@b.co"]) {
      expect(emailPareceValido(ruim), ruim).toBe(false);
    }
  });
});

describe("nenhuma mensagem diz se o e-mail tem conta", () => {
  it("entrar: conta inexistente, senha errada e conta desativada são a mesma frase", () => {
    for (const codigo of [
      "user-not-found",
      "wrong-password",
      "invalid-credential",
      "invalid-login-credentials",
      "invalid-email",
      "user-disabled",
    ]) {
      expect(mensagemDaConta(erro(codigo), "entrar"), codigo).toBe("E-mail ou senha incorretos.");
    }
  });

  it("criar: e-mail já usado e e-mail recusado são a mesma frase", () => {
    const frase = mensagemDaConta(erro("email-already-in-use"), "criar");
    expect(frase).toContain("com esses dados");
    expect(mensagemDaConta(erro("invalid-email"), "criar")).toBe(frase);
  });

  it("recuperar: e-mail sem conta não é falha; rede e excesso são", () => {
    for (const codigo of ["user-not-found", "invalid-email", "user-disabled"]) {
      expect(recuperacaoFalhou(erro(codigo)), codigo).toBe(false);
    }
    expect(recuperacaoFalhou(erro("network-request-failed"))).toBe(true);
    expect(recuperacaoFalhou(erro("too-many-requests"))).toBe(true);
    expect(recuperacaoFalhou(new Error("outro"))).toBe(true);
  });
});

describe("as outras mensagens", () => {
  it("rede e excesso valem para toda ação", () => {
    for (const acao of ["entrar", "criar", "recuperar", "reenviar", "atualizar"] as const) {
      expect(mensagemDaConta(erro("network-request-failed"), acao)).toContain("Sem conexão");
      expect(mensagemDaConta(erro("too-many-requests"), acao)).toContain("Muitas tentativas");
      expect(mensagemDaConta(erro("quota-exceeded"), acao)).toContain("Muitas tentativas");
    }
  });

  it("senha fraca", () => {
    for (const codigo of ["weak-password", "password-does-not-meet-requirements"]) {
      expect(mensagemDaConta(erro(codigo), "criar")).toBe("Escolha uma senha mais longa.");
    }
  });

  it("o desconhecido não vaza o texto do SDK", () => {
    expect(mensagemDaConta(new Error("Firebase: segredo"), "entrar")).not.toContain("Firebase");
    for (const causa of [undefined, null, "texto", { code: 7 }]) {
      expect(mensagemDaConta(causa, "criar")).toContain("Tente de novo");
    }
  });
});
