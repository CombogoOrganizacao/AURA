import { Packer } from "docx";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { novoDocumento } from "../../document/factory";
import type { Documento } from "../../document/types";
import { fromDocumento } from "./fromDocumento";
import { semCamposDeIndice } from "./xmlDeTeste";

// O que dá para provar aqui é a ESTRUTURA do campo: que existe um `TOC` no
// lugar certo, pedindo os níveis certos, e que o documento manda o Word
// atualizar os campos ao abrir. O número de página em si é calculado pelo
// Word — **nenhum teste deste arquivo prova que ele sai correto**, e é por
// isso que o passo 3.6.2 é 🔍 (CLAUDE.md, "Verificação"): inspecionar o XML
// não substitui abrir o `.docx` e usar "Atualizar sumário".

async function xmlDe(documento: Documento, parte = "word/document.xml"): Promise<string> {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(fromDocumento(documento)));
  return zip.file(parte)!.async("string");
}

function documentoComCincoNiveis(): Documento {
  const documento = novoDocumento();
  documento.sections = [
    { id: "s1", ordem: 0, nivel: 1, titulo: "Introdução", content: [] },
    { id: "s2", ordem: 1, nivel: 1, titulo: "Referencial teórico", content: [] },
    { id: "s3", ordem: 2, nivel: 2, titulo: "Metodologia", content: [] },
    { id: "s4", ordem: 3, nivel: 3, titulo: "Instrumentos", content: [] },
    { id: "s5", ordem: 4, nivel: 4, titulo: "Questionário", content: [] },
    { id: "s6", ordem: 5, nivel: 5, titulo: "Pré-teste", content: [] },
  ];
  return documento;
}

describe("sumário no .docx como campo TOC (passo 3.6.2)", () => {
  it("é um campo TOC, não uma lista de entradas escritas pelo exportador", async () => {
    const xml = await xmlDe(documentoComCincoNiveis());

    expect(xml).toContain('<w:fldChar w:fldCharType="begin" w:dirty="true"/>');
    expect(xml).toMatch(/<w:instrText[^>]*>TOC [^<]*<\/w:instrText>/);
    expect(xml).toContain('<w:fldChar w:fldCharType="end"/>');
  });

  it("pede os níveis 1-5, ligando o campo aos estilos Heading1-Heading5", async () => {
    const instrucao = (await xmlDe(documentoComCincoNiveis())).match(
      /<w:instrText[^>]*>(TOC [^<]*)<\/w:instrText>/,
    )![1];

    // `\o "1-5"` é a ligação com os estilos nomeados de `styles.ts`; `\h`
    // faz cada entrada virar link para o título no corpo.
    expect(instrucao).toContain("\\o &quot;1-5&quot;");
    expect(instrucao).toContain("\\h");
  });

  // NBR 6027 §5.2 contra §6.3: pós-textual entra no sumário, pré-textual não.
  // Quem separa os dois é o nível de estrutura do estilo, que o `\o` recolhe:
  // `TituloPosTextual` tem nível 1, `TituloPreTextual` não tem nenhum.
  it("recolhe os pós-textuais pelo nível de estrutura do estilo, sem arrastar os pré-textuais", async () => {
    const estilos = await xmlDe(documentoComCincoNiveis(), "word/styles.xml");
    const estilo = (id: string) =>
      estilos.match(new RegExp(`<w:style [^>]*w:styleId="${id}"[^>]*>.*?</w:style>`, "s"))![0];

    expect(estilo("TituloPosTextual")).toContain('<w:outlineLvl w:val="0"/>');
    expect(estilo("TituloPreTextual")).not.toContain("<w:outlineLvl");
  });

  // `\t "Estilo,1"` depende do separador de lista do Windows (`;` em pt-BR):
  // no Word em português o sumário saía sem REFERÊNCIAS. Ver `toc.ts`.
  it("o campo não usa \\t, que quebra conforme o idioma do Windows", async () => {
    const instrucao = (await xmlDe(documentoComCincoNiveis())).match(
      /<w:instrText[^>]*>(TOC [^<]*)<\/w:instrText>/,
    )![1];

    expect(instrucao).not.toContain("\\t");
  });

  it("os títulos pós-textuais usam TituloPosTextual, o estilo com nível de estrutura", async () => {
    const documento = documentoComCincoNiveis();
    documento.apendices = [{ id: "ap1", titulo: "Questionário aplicado", content: [] }];
    documento.anexos = [{ id: "an1", titulo: "Parecer do comitê", content: [] }];

    // Sem o sumário: a entrada "APÊNDICE A" do campo vem antes do título.
    const xml = semCamposDeIndice(await xmlDe(documento));

    for (const titulo of ["APÊNDICE A", "ANEXO A"]) {
      const posicao = xml.indexOf(titulo);
      expect(posicao).toBeGreaterThan(-1);
      const paragrafo = xml.slice(xml.lastIndexOf("<w:p>", posicao), posicao);
      expect(paragrafo).toContain('<w:pStyle w:val="TituloPosTextual"/>');
    }
  });

  // Caixa alta no texto, e não no estilo: o campo `TOC` copia o texto, e o
  // sumário precisa sair com a mesma grafia do título (14724 §4.2.3.3 e
  // §4.2.3.4, exemplos).
  it("título de apêndice e anexo sai em caixa alta no texto do parágrafo", async () => {
    const documento = documentoComCincoNiveis();
    documento.apendices = [{ id: "ap1", titulo: "Questionário aplicado", content: [] }];
    documento.anexos = [{ id: "an1", titulo: "Parecer do comitê", content: [] }];

    const xml = await xmlDe(documento);

    expect(xml).toContain("APÊNDICE A — QUESTIONÁRIO APLICADO");
    expect(xml).toContain("ANEXO A — PARECER DO COMITÊ");
    expect(xml).not.toContain("Questionário aplicado");
  });

  it("word/settings.xml traz <w:updateFields/>, para o Word preencher as páginas ao abrir", async () => {
    expect(await xmlDe(documentoComCincoNiveis(), "word/settings.xml")).toContain(
      "<w:updateFields/>",
    );
  });

  it("o título SUMÁRIO usa TituloPreTextual, e não um estilo de título — o sumário não se lista", async () => {
    const xml = await xmlDe(documentoComCincoNiveis());

    const posTitulo = xml.indexOf("SUMÁRIO");
    const paragrafo = xml.slice(xml.lastIndexOf("<w:p>", posTitulo), posTitulo);

    expect(paragrafo).toContain('<w:pStyle w:val="TituloPreTextual"/>');
    expect(paragrafo).not.toMatch(/<w:pStyle w:val="Heading\d"\/>/);
  });

  it("o campo fica no fim dos pré-textuais, depois do resumo e antes do corpo (NBR 6027)", async () => {
    const documento = documentoComCincoNiveis();
    documento.metadados.resumo = "Este trabalho investiga X.";

    const xml = await xmlDe(documento);

    expect(xml.indexOf("RESUMO")).toBeLessThan(xml.indexOf("SUMÁRIO"));
    expect(xml.indexOf("SUMÁRIO")).toBeLessThan(xml.indexOf("Introdução"));
  });

  // O campo copia o texto do parágrafo de título do corpo — então a grafia
  // da entrada do sumário É a grafia do corpo. Sem indicativo aqui, o
  // sumário sai sem indicativo (NBR 6024/6027).
  it("os títulos do corpo saem com o indicativo numérico derivado", async () => {
    const xml = await xmlDe(documentoComCincoNiveis());

    expect(xml).toContain("1 Introdução");
    expect(xml).toContain("2 Referencial teórico");
    expect(xml).toContain("2.1 Metodologia");
    expect(xml).toContain("2.1.1 Instrumentos");
    expect(xml).toContain("2.1.1.1 Questionário");
    expect(xml).toContain("2.1.1.1.1 Pré-teste");
  });

  it("o indicativo não é gravado em `Secao.titulo` — só existe na saída", async () => {
    const documento = documentoComCincoNiveis();
    await xmlDe(documento);

    expect(documento.sections.map((secao) => secao.titulo)).toEqual([
      "Introdução",
      "Referencial teórico",
      "Metodologia",
      "Instrumentos",
      "Questionário",
      "Pré-teste",
    ]);
  });
});

// Passo 8.2.2. O Word refaz o sumário ao abrir e não lê o que está guardado no
// campo; o LibreOffice não atualiza campo ao abrir, e mostrava o SUMÁRIO sem
// uma linha. As entradas são só o resultado guardado: a instrução do campo e o
// `updateFields` não mudam. **Não provam o que o LibreOffice mostra**: isso é a
// conferência humana (e foi conferido abrindo a amostra no LibreOffice, ver
// docs/to-do-correcoes.md).
describe("entradas guardadas no campo do sumário (passo 8.2.2)", () => {
  async function campoDoSumario(documento: Documento): Promise<string> {
    const xml = await xmlDe(documento);
    return xml.match(/<w:sdt><w:sdtPr><w:alias w:val="SUMÁRIO"\/>[\s\S]*?<\/w:sdt>/)![0];
  }

  // Texto de cada parágrafo do campo, com o estilo dele.
  function entradas(campo: string): { estilo: string | null; texto: string }[] {
    return [...campo.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)]
      .map((m) => ({
        estilo: m[1].match(/<w:pStyle w:val="([^"]+)"\/>/)?.[1] ?? null,
        texto: [...m[1].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(""),
      }))
      .filter((entrada) => entrada.texto !== "");
  }

  it("cada seção vira uma entrada, com o indicativo e o estilo TOC do nível", async () => {
    const campo = await campoDoSumario(documentoComCincoNiveis());

    expect(entradas(campo)).toEqual([
      { estilo: "TOC1", texto: "1 Introdução" },
      { estilo: "TOC1", texto: "2 Referencial teórico" },
      { estilo: "TOC2", texto: "2.1 Metodologia" },
      { estilo: "TOC3", texto: "2.1.1 Instrumentos" },
      { estilo: "TOC4", texto: "2.1.1.1 Questionário" },
      { estilo: "TOC5", texto: "2.1.1.1.1 Pré-teste" },
    ]);
  });

  it("a instrução do campo e o updateFields continuam como eram", async () => {
    const campo = await campoDoSumario(documentoComCincoNiveis());

    expect(campo).toContain('<w:fldChar w:fldCharType="begin" w:dirty="true"/>');
    expect(campo).toContain("TOC \\h \\o &quot;1-5&quot;");
    expect(campo).toContain('<w:fldChar w:fldCharType="separate"/>');
    expect(campo).toContain('<w:fldChar w:fldCharType="end"/>');
  });

  // Quem sabe a página é o editor de texto: escrever um número aqui seria
  // inventar dado (`toc.ts`).
  it("as entradas não levam número de página nem tabulação", async () => {
    const campo = await campoDoSumario(documentoComCincoNiveis());

    // Os textos, conferidos no primeiro teste, não têm número no fim; aqui
    // fica a garantia de que nenhuma tabulação (onde o número iria) é escrita.
    expect(campo).not.toContain("<w:tab/>");
  });

  it("referências, apêndices e anexos entram sem indicativo e em caixa alta, como no corpo", async () => {
    const documento = documentoComCincoNiveis();
    documento.references = [{ id: "r1", type: "book", title: "Um livro qualquer" }];
    documento.apendices = [{ id: "ap1", titulo: "Questionário aplicado", content: [] }];
    documento.anexos = [{ id: "an1", titulo: "Parecer do comitê", content: [] }];

    const textos = entradas(await campoDoSumario(documento)).map((entrada) => entrada.texto);

    expect(textos.slice(-3)).toEqual([
      "REFERÊNCIAS",
      "APÊNDICE A — QUESTIONÁRIO APLICADO",
      "ANEXO A — PARECER DO COMITÊ",
    ]);
  });

  it("sem referência cadastrada, o sumário não tem a linha REFERÊNCIAS", async () => {
    const textos = entradas(await campoDoSumario(documentoComCincoNiveis())).map((e) => e.texto);

    expect(textos).not.toContain("REFERÊNCIAS");
  });

  it("a entrada tem a mesma grafia do título no corpo", async () => {
    const documento = documentoComCincoNiveis();
    const corpo = semCamposDeIndice(await xmlDe(documento));
    const textos = entradas(await campoDoSumario(documento)).map((entrada) => entrada.texto);

    for (const texto of textos) expect(corpo).toContain(texto);
  });
});
