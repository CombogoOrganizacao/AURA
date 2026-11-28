// Conta do usuário (passo 9.5): o que a tela confere antes de chamar o Firebase e
// o que ela diz quando ele recusa. Lógica pura; quem chama é `src/lib/conta.ts`.

export const TAMANHO_MINIMO_SENHA = 8;

export interface DadosCadastro {
  nome: string;
  email: string;
  senha: string;
  confirmacao: string;
}

export type ErrosCadastro = Partial<Record<keyof DadosCadastro, string>>;

// Só a forma: se o endereço existe, quem diz é a mensagem de confirmação.
export function emailPareceValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(email.trim());
}

export function conferirCadastro(dados: DadosCadastro): ErrosCadastro {
  const erros: ErrosCadastro = {};
  if (dados.nome.trim() === "") erros.nome = "Escreva seu nome.";
  if (!emailPareceValido(dados.email)) erros.email = "Confira o e-mail.";
  // Sem regra de maiúscula e símbolo: o que protege é o comprimento.
  if (dados.senha.length < TAMANHO_MINIMO_SENHA) {
    erros.senha = `Use ao menos ${TAMANHO_MINIMO_SENHA} caracteres.`;
  } else if (dados.senha !== dados.confirmacao) {
    erros.confirmacao = "As senhas não são iguais.";
  }
  return erros;
}

export type AcaoDaConta =
  "entrar" | "criar" | "recuperar" | "reenviar" | "sair" | "atualizar" | "confirmar-senha";

const SEM_REDE = "Sem conexão. Confira a internet e tente de novo.";
const MUITAS = "Muitas tentativas. Espere alguns minutos e tente de novo.";
const GERAL = "Não foi possível agora. Tente de novo em instantes.";

const CREDENCIAL = new Set([
  "invalid-credential",
  "invalid-login-credentials",
  "user-not-found",
  "wrong-password",
  "invalid-email",
  "user-disabled",
]);

export function codigoDaConta(causa: unknown): string {
  const codigo =
    typeof causa === "object" && causa !== null && "code" in causa ? String(causa.code) : "";
  return codigo.replace(/^auth\//, "");
}

// **Nenhuma mensagem diz se um e-mail tem conta.** Senha errada e conta
// inexistente são a mesma frase, e o cadastro com e-mail já usado não o confirma.
export function mensagemDaConta(causa: unknown, acao: AcaoDaConta): string {
  const codigo = codigoDaConta(causa);
  if (codigo === "network-request-failed") return SEM_REDE;
  if (codigo === "too-many-requests" || codigo === "quota-exceeded") return MUITAS;
  if (acao === "entrar" && CREDENCIAL.has(codigo)) return "E-mail ou senha incorretos.";
  if (acao === "confirmar-senha" && CREDENCIAL.has(codigo)) return "Senha incorreta.";
  if (acao === "criar") {
    if (codigo === "weak-password" || codigo === "password-does-not-meet-requirements") {
      return "Escolha uma senha mais longa.";
    }
    if (codigo === "email-already-in-use" || codigo === "invalid-email") {
      return "Não foi possível criar a conta com esses dados. Se você já tem uma, entre ou recupere a senha.";
    }
  }
  return GERAL;
}

// Pedir a senha de um e-mail sem conta responde o mesmo que com conta.
export function recuperacaoFalhou(causa: unknown): boolean {
  return !["user-not-found", "invalid-email", "user-disabled"].includes(codigoDaConta(causa));
}
