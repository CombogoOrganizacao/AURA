import type { TermosVigentes } from "./termos";

// **Os textos em vigor da política de privacidade e dos termos de uso.**
//
// `null` até haver o texto aprovado (9.9.2, decisão da mantenedora: quem
// escreve e quem aprova). Enquanto for `null`, o cadastro não pede aceite e as
// páginas /privacidade e /termos não existem.
//
// Para pôr no ar:
// 1. Preencher com o texto aprovado, seção por seção, em parágrafos (sem HTML).
// 2. `versao`: um nome novo a cada mudança do texto ("2026-12-01", por
//    exemplo). Quem aceitou a versão anterior vê a tela de aceitar de novo.
// 3. Rodar `npm test`: `termosVigentes.test.ts` confere a forma.
//
// O texto não é escrito pelo agente nem tirado de modelo: é o que a pessoa
// responsável aprovar.
export const TERMOS_VIGENTES: TermosVigentes | null = null;
