import type { TermosVigentes } from "./termos";

// Textos **de teste**, para os e2e da conta exercitarem o aceite antes de os
// textos de verdade existirem. Só são usados com o simulador do Firebase e a
// variável `NEXT_PUBLIC_AURA_TERMOS_DE_TESTE` (`src/lib/termos.ts`): fora do
// simulador, nunca. Não são a política do AURA, e dizem isso.
export const TERMOS_DE_TESTE: TermosVigentes = {
  versao: "teste-1",
  vigenteDesde: "2026-11-29",
  privacidade: {
    titulo: "Política de privacidade (texto de teste)",
    secoes: [
      {
        titulo: "Aviso",
        paragrafos: [
          "Este é um texto de teste, usado só no simulador. Não é a política de privacidade do AURA.",
        ],
      },
    ],
  },
  termos: {
    titulo: "Termos de uso (texto de teste)",
    secoes: [
      {
        titulo: "Aviso",
        paragrafos: [
          "Este é um texto de teste, usado só no simulador. Não são os termos de uso do AURA.",
        ],
      },
    ],
  },
};
