import type { ItemAlinea, NoAlineas, NoInline } from "../types";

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

// O bloco em linhas, na ordem de leitura: cada alínea seguida das suas
// subalíneas, com a marcação já derivada. É a forma que o editor guarda (um
// nó `alinea` por linha, ver `src/core/editor/nodes/alineas.ts`), e a que a
// prévia, os exportadores, a busca e as estatísticas percorrem.
export interface LinhaDeAlinea {
  marcador: string;
  subalinea: boolean;
  content: NoInline[] | undefined;
}

export function linhasDasAlineas(no: NoAlineas): LinhaDeAlinea[] {
  return no.itens.flatMap((item, indice) => [
    { marcador: marcadorDaAlinea(indice), subalinea: false, content: item.content },
    ...(item.subalineas ?? []).map((sub) => ({
      marcador: MARCADOR_SUBALINEA,
      subalinea: true,
      content: sub.content,
    })),
  ]);
}

// O caminho inverso: linhas com `subalinea` (a forma do editor) agrupadas sob
// a alínea anterior. Uma subalínea sem alínea antes dela (a primeira linha do
// bloco) vira alínea: a norma não prevê subalínea solta.
export function alineasDasLinhas(
  linhas: readonly { subalinea: boolean; content: NoInline[] | undefined }[],
): NoAlineas {
  const itens: ItemAlinea[] = [];
  for (const linha of linhas) {
    const conteudo = linha.content && linha.content.length > 0 ? { content: linha.content } : {};
    const anterior = itens.at(-1);
    if (linha.subalinea && anterior) {
      (anterior.subalineas ??= []).push(conteudo);
    } else {
      itens.push(conteudo);
    }
  }
  return { type: "alineas", itens };
}

// A marcação de cada linha a partir só de "é subalínea?", a forma do editor
// (um nó `alinea` por linha). Mesma regra de `alineasDasLinhas()`: subalínea na
// primeira linha conta como alínea. É o que a tela desenha
// (`marcadoresAlineas.ts`), da mesma fonte que a prévia e os exportadores.
export function marcadoresDasLinhas(subalineas: readonly boolean[]): string[] {
  let letra = 0;
  return subalineas.map((subalinea) =>
    subalinea && letra > 0 ? MARCADOR_SUBALINEA : marcadorDaAlinea(letra++),
  );
}
