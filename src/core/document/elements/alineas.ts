import type { NoAlineas } from "../types";

// Alíneas e subalíneas (Fase 10, passo 10.2.1). **Sem o PDF da NBR 6024**
// (`docs/auditoria-abnt.md`): as regras vêm dos guias das bibliotecas da
// UFSCar, conferidos em 28/11/2026. Nada aqui cita item da norma por número
// (`CLAUDE.md`).
//
// A marcação é derivada da posição, nunca gravada nem digitada: é a única
// fonte dela para a tela, a prévia, o `.docx` e o `.tex`.

// Alínea: letra minúscula seguida de parêntese, na ordem do alfabeto. Depois
// do "z)", "aa)", "ab)"… (numeração bijetiva de base 26, como a das colunas
// de planilha): uma alínea com mais de 26 itens não é de TCC, mas não pode
// repetir letra.
export function marcadorDaAlinea(indice: number): string {
  if (!Number.isInteger(indice) || indice < 0) {
    throw new RangeError(`índice de alínea inválido: ${indice}`);
  }
  let letras = "";
  let resto = indice + 1;
  while (resto > 0) {
    const posicao = (resto - 1) % 26;
    letras = String.fromCharCode(97 + posicao) + letras;
    resto = Math.floor((resto - 1) / 26);
  }
  return `${letras})`;
}

// Subalínea: travessão seguido de espaço. O caractere é o "–" (meia-risca),
// o mesmo do ambiente `subalineas` do abnTeX2 (`label={--}` no
// `abntex2.cls`). **Conferir no PDF da NBR 6024 quando ele chegar**: os guias
// dizem "travessão", que em português costuma ser o "—".
export const MARCADOR_SUBALINEA = "–";

export interface ErroAlineas {
  caminho: string;
  mensagem: string;
}

// O que torna o bloco impossível de exibir: nenhum item, ou uma lista de
// subalíneas vazia (que deveria estar ausente). Texto vazio num item não é
// erro de estrutura: é o item que o aluno acabou de criar.
export function validarAlineas(no: NoAlineas): ErroAlineas[] {
  const erros: ErroAlineas[] = [];
  if (!Array.isArray(no.itens) || no.itens.length === 0) {
    erros.push({ caminho: "itens", mensagem: "alíneas sem nenhum item" });
    return erros;
  }
  no.itens.forEach((item, indice) => {
    if (item.subalineas !== undefined && item.subalineas.length === 0) {
      erros.push({
        caminho: `itens[${indice}].subalineas`,
        mensagem: `a alínea ${marcadorDaAlinea(indice)} tem a lista de subalíneas vazia`,
      });
    }
  });
  return erros;
}
