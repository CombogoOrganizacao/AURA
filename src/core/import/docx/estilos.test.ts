import { Document, Packer, Paragraph } from "docx";
import mammoth from "mammoth";
import { expect, it } from "vitest";

import { novoDocumento } from "../../document/factory";
import type { NivelSecao } from "../../document/types";
import { fromDocumento } from "../../export/docx/fromDocumento";
import { MAPA_DE_ESTILOS } from "./estilos";

// Linha do mapa que o mammoth não entende não quebra nada: ela vira uma
// mensagem e é ignorada, e o estilo deixa de ser reconhecido em silêncio.
it("o mammoth aceita todas as linhas do mapa de estilos", async () => {
  const buffer = await Packer.toBuffer(
    new Document({ sections: [{ children: [new Paragraph("x")] }] }),
  );
  const resultado = await mammoth.convertToHtml({ buffer }, { styleMap: [...MAPA_DE_ESTILOS] });
  expect(resultado.messages).toEqual([]);
});

// Fase 10 (10.1.5): na volta do `.docx` do AURA, os títulos 4 e 5 chegam como
// `h4` e `h5`, que `lerDocx()` lê como os níveis 4 e 5 (`lerDocx.test.ts`).
it("o .docx do AURA com cinco níveis volta com h1 a h5", async () => {
  const documento = novoDocumento();
  documento.sections = ([1, 2, 3, 4, 5] as NivelSecao[]).map((nivel, ordem) => ({
    id: `s${nivel}`,
    ordem,
    nivel,
    titulo: `Nível ${nivel}`,
    content: [{ type: "paragraph", content: [{ type: "text", text: `Texto ${nivel}.` }] }],
  }));
  const buffer = await Packer.toBuffer(fromDocumento(documento));
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    { styleMap: [...MAPA_DE_ESTILOS] },
  );
  for (const nivel of [1, 2, 3, 4, 5]) {
    const numero = ["1", "1.1", "1.1.1", "1.1.1.1", "1.1.1.1.1"][nivel - 1];
    expect(html).toMatch(
      new RegExp(
        `<h${nivel}>(<a [^>]*></a>)*${numero.replace(/\./g, "\\.")} Nível ${nivel}</h${nivel}>`,
      ),
    );
  }
});

it("os nomes em português, Título 4 e Título 5, viram h4 e h5", async () => {
  const buffer = await Packer.toBuffer(
    new Document({
      styles: {
        paragraphStyles: [4, 5].map((n) => ({ id: `T${n}`, name: `Título ${n}`, run: {} })),
      },
      sections: [
        {
          children: [
            new Paragraph({ text: "Quatro", style: "T4" }),
            new Paragraph({ text: "Cinco", style: "T5" }),
          ],
        },
      ],
    }),
  );
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    { styleMap: [...MAPA_DE_ESTILOS] },
  );
  expect(html).toBe("<h4>Quatro</h4><h5>Cinco</h5>");
});
