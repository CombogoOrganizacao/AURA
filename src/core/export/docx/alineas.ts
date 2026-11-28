import { AlignmentType, LevelFormat, Paragraph } from "docx";

import { linhasDasAlineas, MARCADOR_SUBALINEA } from "../../document/elements/alineas";
import { trechosDoInline } from "../../document/elements/trechos";
import type { NoAlineas } from "../../document/types";
import type { Referencia } from "../../references/types";
import { ABNT } from "./constants";
import type { NotasDeRodape } from "./notas";
import { runsDeTrechos } from "./trechos";

// Alíneas e subalíneas no `.docx` (Fase 10, passo 10.2.3). **Numeração do
// Word, não texto**: o "a)" e o travessão são da lista (`<w:numPr>`), como a
// tela os desenha pelo CSS. O aluno que acrescenta um item no Word recebe a
// letra seguinte, e a importação não confunde a letra com o texto.
//
// Recuos em `ABNT.recuoAlinea`/`recuoSubalinea` (convenção do AURA, ver
// constants.ts): a letra no recuo de parágrafo e o texto a 2 cm, com as
// linhas seguintes sob ele (recuo deslocado); o travessão a 2 cm e o texto
// da subalínea a 2,5 cm. A marcação vai até o texto por tabulação, que o
// Word põe no recuo deslocado.

export const REFERENCIA_ALINEAS = "aura-alineas";

export const NUMERACAO_ALINEAS = {
  reference: REFERENCIA_ALINEAS,
  levels: [
    {
      level: 0,
      // "a)", "b)"… e, depois do "z)", "aa)" (o `lowerLetter` do Word repete
      // a letra: "aa", "bb"; uma alínea com mais de 26 itens não é de TCC).
      format: LevelFormat.LOWER_LETTER,
      text: "%1)",
      alignment: AlignmentType.LEFT,
      style: {
        paragraph: {
          indent: {
            left: ABNT.recuoAlinea,
            hanging: ABNT.recuoAlinea - ABNT.recuoParagrafo,
          },
        },
      },
    },
    {
      level: 1,
      format: LevelFormat.BULLET,
      text: MARCADOR_SUBALINEA,
      alignment: AlignmentType.LEFT,
      style: {
        paragraph: {
          indent: {
            left: ABNT.recuoSubalinea,
            hanging: ABNT.recuoSubalinea - ABNT.recuoAlinea,
          },
        },
      },
    },
  ],
};

// Cada bloco de alíneas recomeça em "a)": no Word, isso é uma instância
// própria da numeração. O número da instância só precisa ser diferente dentro
// de uma exportação; o coletor de notas (`NotasDeRodape`) é o objeto que vive
// uma exportação inteira e passa pelo corpo e pelos apêndices, e por isso é a
// chave do contador. Sem estado global: duas exportações seguidas do mesmo
// trabalho saem iguais.
const instancias = new WeakMap<NotasDeRodape, number>();

function proximaInstancia(notas: NotasDeRodape): number {
  const proxima = (instancias.get(notas) ?? 0) + 1;
  instancias.set(notas, proxima);
  return proxima;
}

export function paragrafosAlineas(
  no: NoAlineas,
  references: readonly Referencia[],
  notas: NotasDeRodape,
): Paragraph[] {
  const instance = proximaInstancia(notas);
  return linhasDasAlineas(no).map(
    (linha) =>
      new Paragraph({
        style: linha.subalinea ? "Subalinea" : "Alinea",
        numbering: { reference: REFERENCIA_ALINEAS, level: linha.subalinea ? 1 : 0, instance },
        children: runsDeTrechos(trechosDoInline(linha.content, references), notas),
      }),
  );
}
