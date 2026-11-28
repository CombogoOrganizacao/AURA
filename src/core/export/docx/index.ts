import { Document, type FileChild, type Paragraph } from "docx";

import { NUMERACAO_ALINEAS } from "./alineas";
import { montarSecoes } from "./sections";
import { estilosDocumento } from "./styles";

// Porte de poc/docx/gerar.js (passo 1.4.1) — o que ficou de fora deste porte
// está registrado em docs/porte-poc.md, pra ninguém supor que ele cobre mais
// do que cobre.
//
// A montagem das três seções OOXML (capa fora da contagem; pré-textuais com
// contagem reiniciada e número oculto; corpo com contagem contínua e número
// exibido) está em `sections.ts` (passo 1.4.3); os estilos nomeados estão em
// `styles.ts` (fatorado daqui no passo 3.2.5, cresce nos passos seguintes) —
// aqui fica só a montagem do `Document` como um todo. Os estilos são os
// mesmos que `poc/docx/gerar.js` já tem verificados como OOXML válido.
//
// Corpo real desde o passo 1.4.2 (`fromDocumento.ts` converte `Documento`
// canônico pra `ConteudoExportacao`). Resumo/abstract reais desde o passo
// 3.5.2 (`preTextuais`, ver `docx/preTextuais.ts`); sumário como campo `TOC`
// desde o 3.6.2 (`docx/toc.ts`); capa, folha de rosto e pós-textuais desde o
// 3.7.2, com a ordem inteira vinda de `src/core/document/order.ts`. Os
// geradores dos demais blocos (lista, figura, tabela, fórmula), referências
// e notas chegam um de cada vez, nos passos da Fase 3/4 que os implementam
// de verdade no editor primeiro.

export interface ConteudoExportacao {
  // Corpo já convertido para nós do `docx` — quem faz essa conversão a
  // partir do `Documento` canônico é `fromDocumento.ts` (passo 1.4.2). Desde
  // o 3.7.2 traz também os pós-textuais (referências, apêndices, anexos), que
  // dividem a seção OOXML do corpo por terem a mesma paginação.
  corpo: FileChild[];
  // Capa (3.7.2). Opcional porque quem só testa o corpo (`index.test.ts`) não
  // precisa passar nada aqui — sem ela, a seção da capa sai com uma folha em
  // branco, que é o que um documento sem metadado nenhum produz de qualquer
  // forma.
  capa?: FileChild[];
  // Pré-textuais já convertidos: resumo/abstract e opcionais (3.5.2/3.5.3,
  // `docx/preTextuais.ts`) mais as listas de figuras, tabelas e abreviaturas
  // (3.6.4, `docx/listas.ts`) — `fromDocumento.ts` compõe os dois na ordem
  // canônica. `FileChild` e não `Paragraph` porque as listas de figuras e
  // tabelas são campos `TableOfContents`, que não são parágrafo. Opcional
  // porque a capa continua sem gerador próprio: quem só testa o corpo
  // (`index.test.ts`) não precisa passar nada aqui.
  preTextuais?: FileChild[];
  // Conteúdo das notas de rodapé, por id (passo 6.1.3c, `docx/notas.ts`). As
  // referências já estão no corpo; aqui fica o que o Word põe no pé da
  // página. Opcional pelo mesmo motivo da capa.
  notas?: Record<number, { children: Paragraph[] }>;
  // Família da fonte no Word (`fonteDocx()`, constants.ts). Ausente é Times.
  fonte?: string;
}

// Só monta o `Document` (docx) — não empacota. Quem chama escolhe o
// `Packer` certo pro ambiente: `Packer.toBuffer()` no Node (testes, um
// futuro servidor), `Packer.toBlob()` no navegador (download real —
// `BotaoExportar.tsx`, passo 1.4.4). `toBuffer()` depende do `Buffer` do
// Node, que não existe no navegador sem polyfill — mesmo cuidado que já
// vale pra `fs.readFileSync` (docs/porte-poc.md).
export function montarDocumento({
  corpo,
  capa = [],
  preTextuais = [],
  notas = {},
  fonte,
}: ConteudoExportacao): Document {
  return new Document({
    // `<w:updateFields/>` em `word/settings.xml` — porte do mesmo `features`
    // de `poc/docx/gerar.js` (passo 3.6.2), que só passou a ter efeito agora
    // que existe campo no documento. Faz o Word oferecer atualizar os campos
    // ao abrir, e é o que enche o sumário (`toc.ts`) com os números de página
    // sem a pessoa precisar achar "Atualizar sumário" sozinha. O campo já vai
    // marcado `w:dirty="true"`; isto é o outro lado do mesmo par.
    features: { updateFields: true },
    footnotes: notas,
    styles: estilosDocumento(fonte),
    numbering: { config: [NUMERACAO_ALINEAS] },
    sections: montarSecoes(corpo, preTextuais, capa),
  });
}
