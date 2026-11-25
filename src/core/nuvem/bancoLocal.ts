// O banco do navegador de cada conta (passo 9.6). Em computador de laboratório,
// um aluno não vê o trabalho do outro.
//
// Sem conta, `aura`: o banco da v1, com o que já estava salvo. Ele não é de
// ninguém até a migração (9.8).
export function nomeDoBanco(uid: string | null): string {
  if (uid === null) return "aura";
  if (uid === "") throw new Error("Conta sem identificador.");
  return `aura-${uid}`;
}
