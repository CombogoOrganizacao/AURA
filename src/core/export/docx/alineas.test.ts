import { Packer } from "docx";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { novoDocumento } from "../../document/factory";
import type { Documento, NoAlineas } from "../../document/types";
import { ABNT } from "./constants";
import { fromDocumento } from "./fromDocumento";

// Alíneas no `.docx` (Fase 10, passo 10.2.3). O XML prova a estrutura; a
// aparência (letra, travessão, recuo) é a conferência no Word e no
// LibreOffice do passo 🔍.

const BLOCO: NoAlineas = {
  type: "alineas",
  itens: [
    { content: [{ type: "text", text: "primeira;" }] },
    {
      content: [{ type: "text", text: "segunda:" }],
      subalineas: [{ content: [{ type: "text", text: "sub;" }] }],
    },
    { content: [{ type: "text", text: "terceira." }] },
  ],
};

function documento(): Documento {
  const d = novoDocumento();
  d.sections = [
    {
      id: "s1",
      ordem: 0,
      nivel: 1,
      titulo: "Introdução",
      content: [
        structuredClone(BLOCO),
        { type: "paragraph", content: [{ type: "text", text: "Entre os blocos." }] },
        structuredClone(BLOCO),
      ],
    },
  ];
  return d;
}

async function partes(d: Documento) {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(fromDocumento(d)));
  return {
    corpo: await zip.file("word/document.xml")!.async("string"),
    numeracao: await zip.file("word/numbering.xml")!.async("string"),
    estilos: await zip.file("word/styles.xml")!.async("string"),
  };
}

// O `<w:p>` que contém o texto.
function paragrafoCom(xml: string, texto: string, aPartir = 0): string {
  const fim = xml.indexOf(texto, aPartir);
  return xml.slice(xml.lastIndexOf("<w:p>", fim), fim);
}

describe("alíneas no .docx", () => {
  it("cada linha é um parágrafo com o estilo e o nível da numeração; a marcação não é texto", async () => {
    const { corpo } = await partes(documento());
    const primeira = paragrafoCom(corpo, "primeira;");
    expect(primeira).toContain('<w:pStyle w:val="Alinea"/>');
    expect(primeira).toContain('<w:ilvl w:val="0"/>');
    const sub = paragrafoCom(corpo, "sub;");
    expect(sub).toContain('<w:pStyle w:val="Subalinea"/>');
    expect(sub).toContain('<w:ilvl w:val="1"/>');
    expect(corpo).not.toContain("a) ");
    expect(corpo).not.toContain("– sub");
  });

  it("cada bloco recomeça em a): instâncias diferentes da numeração", async () => {
    const { corpo } = await partes(documento());
    const numId = (paragrafo: string) => paragrafo.match(/<w:numId w:val="(\d+)"\/>/)![1];
    const primeiroBloco = numId(paragrafoCom(corpo, "primeira;"));
    const mesmoBloco = numId(paragrafoCom(corpo, "terceira."));
    const segundoBloco = numId(paragrafoCom(corpo, "primeira;", corpo.indexOf("Entre os blocos.")));
    expect(mesmoBloco).toBe(primeiroBloco);
    expect(segundoBloco).not.toBe(primeiroBloco);
  });

  it("a numeração: letra com parêntese no nível 0, travessão no 1, com os recuos", async () => {
    const { numeracao } = await partes(documento());
    // A biblioteca `docx` põe na frente uma lista de marcadores dela, que não
    // é usada: a do AURA é a que tem o "%1)".
    const nossa = numeracao
      .match(/<w:abstractNum [^>]*>[\s\S]*?<\/w:abstractNum>/g)!
      .find((lista) => lista.includes('w:val="%1)"'))!;
    const nivel = (n: number) =>
      nossa.match(new RegExp(`<w:lvl w:ilvl="${n}"[^>]*>[\\s\\S]*?</w:lvl>`))![0];
    expect(nivel(0)).toContain('<w:numFmt w:val="lowerLetter"/>');
    expect(nivel(0)).toContain('<w:lvlText w:val="%1)"/>');
    expect(nivel(0)).toContain(
      `<w:ind w:left="${ABNT.recuoAlinea}" w:hanging="${ABNT.recuoAlinea - ABNT.recuoParagrafo}"/>`,
    );
    expect(nivel(1)).toContain('<w:numFmt w:val="bullet"/>');
    expect(nivel(1)).toContain('<w:lvlText w:val="–"/>');
    expect(nivel(1)).toContain(
      `<w:ind w:left="${ABNT.recuoSubalinea}" w:hanging="${ABNT.recuoSubalinea - ABNT.recuoAlinea}"/>`,
    );
  });

  it("os estilos Alinea e Subalinea: o corpo, com o recuo deslocado", async () => {
    const { estilos } = await partes(documento());
    const estilo = (id: string) =>
      estilos.match(new RegExp(`<w:style [^>]*w:styleId="${id}"[^>]*>[\\s\\S]*?</w:style>`))![0];
    expect(estilo("Alinea")).toContain('<w:basedOn w:val="Corpo"/>');
    expect(estilo("Alinea")).toContain(
      `<w:ind w:left="${ABNT.recuoAlinea}" w:hanging="${ABNT.recuoAlinea - ABNT.recuoParagrafo}"/>`,
    );
    expect(estilo("Subalinea")).toContain(
      `<w:ind w:left="${ABNT.recuoSubalinea}" w:hanging="${ABNT.recuoSubalinea - ABNT.recuoAlinea}"/>`,
    );
  });

  it("duas exportações do mesmo trabalho saem com a mesma numeração", async () => {
    const d = documento();
    expect((await partes(d)).corpo).toBe((await partes(d)).corpo);
  });
});
