import { Paragraph } from "docx";

import { linhasDasAlineas } from "../../document/elements/alineas";
import { trechosDoInline } from "../../document/elements/trechos";
import type { NoAlineas } from "../../document/types";
import type { Referencia } from "../../references/types";
import type { NotasDeRodape } from "./notas";
import { runsDeTrechos } from "./trechos";

// Alíneas no `.docx` (Fase 10). **Provisório até o passo 10.2.3**: cada linha
// sai como parágrafo do corpo com a marcação escrita na frente ("a) …",
// "– …"), para nada se perder entre o editor ter alíneas (10.2.2) e o
// exportador ter a numeração e o recuo próprios do Word (10.2.3).
export function paragrafosAlineas(
  no: NoAlineas,
  references: readonly Referencia[],
  notas: NotasDeRodape,
): Paragraph[] {
  return linhasDasAlineas(no).map(
    (linha) =>
      new Paragraph({
        style: "Corpo",
        children: runsDeTrechos(
          trechosDoInline(
            [{ type: "text", text: `${linha.marcador} ` }, ...(linha.content ?? [])],
            references,
          ),
          notas,
        ),
      }),
  );
}
