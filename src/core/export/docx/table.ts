import {
  BorderStyle,
  HeightRule,
  type IBorderOptions,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  VerticalAlign,
  VerticalMergeType,
  WidthType,
} from "docx";

import {
  linhasDeCabecalho,
  mapaDeMesclas,
  mesclaEm,
  proporcoesDasColunas,
  textosDasCelulas,
  type Mescla,
} from "../../document/elements/tabela";
import { trechosDoInline } from "../../document/elements/trechos";
import type { CelulaTabela, NoTabela } from "../../document/types";
import type { Referencia } from "../../references/types";
import { ABNT } from "./constants";
import { runsDeTrechos } from "./trechos";

// Grade da tabela no `.docx` — passo 6.1.3, porte do `case "tabela"` de
// `poc/docx/gerar.js`. A NBR 14724:2024 §5.9 manda padronizar as tabelas
// "conforme as normas de apresentação tabular do IBGE"; o documento foi lido
// na fonte primária (IBGE, *Normas de apresentação tabular*, 3. ed., 1993).
// Os traços saem dele:
//
// - §4.3.1: "no mínimo, três traços horizontais paralelos. O primeiro para
//   separar o topo. O segundo para separar o espaço do cabeçalho. O terceiro
//   para separar o rodapé."
// - §4.3.3: "A moldura de uma tabela não deve ter traços verticais que a
//   delimitem à esquerda e à direita."
// - §4.3.2: traço vertical interno só "quando houver necessidade de se
//   destacar parte do cabeçalho ou parte dos dados" — opcional, e o editor
//   não tem como pedi-lo. Nenhum sai.
// - §8.3 a): tabela que passa de uma página repete o cabeçalho em cada uma.
//   É o `tableHeader` das linhas de cabeçalho, que o Word repete sozinho.
//
// **Espaço do cabeçalho = as primeiras linhas em que TODA célula é
// cabeçalho.** `cabecalho` é atributo da célula (docs/schema-tiptap.md §4.7),
// mas o Word só repete linha inteira, e só a partir da primeira. Célula de
// cabeçalho no meio do corpo sai em negrito, sem traço e sem repetir. Tabela
// sem nenhuma linha de cabeçalho sai só com os traços de cima e de baixo: o
// §4.4 exige cabeçalho, e apontar a falta é da conferência, não do
// exportador.
//
// **O traço do topo é da primeira linha, não só da tabela.** Na página em que
// a tabela continua, o Word repete as linhas de cabeçalho, e a borda de
// célula vai junto com elas; a borda da tabela, não. É o que dá "o conteúdo
// do topo e o cabeçalho" em cada página (§8.3 a). O traço de baixo é da
// tabela, que o Word desenha só depois da última linha — o §8.3 d) pede isso:
// o traço do rodapé "somente em cada página que contenha a última linha".
// As duas coisas dependem de como o Word pagina, e só valem conferidas nele.
//
// **O traço de baixo vai também nas células da última linha** (passo 8.8.1).
// Toda célula do corpo declara `bottom="none"`, e pelo ECMA-376 a borda da
// célula prevalece sobre a da tabela: o LibreOffice segue isso e apagava o
// fio de fechamento, enquanto o Word fica com o traço mais forte e o
// mostrava. Na última linha, a célula repete o traço. O §8.3 d) continua
// valendo: a última linha só existe na última página da tabela.
//
// **Limitação registrada:** "continua", "continuação" e "conclusão" no alto
// de cada página (§8.3 b) dependem de onde o Word quebra a página, e isso não
// se sabe na hora de exportar. Não saem.
//
// **Célula em 12 pt e entrelinha 1,5, como o corpo.** A PoC usava fonte menor
// e espaço simples, e a norma não sustenta: a 14724 §5.1 dá tamanho menor a
// "fontes e legendas das ilustrações e das tabelas", e a §5.2 dá espaço
// simples a "títulos das ilustrações e das tabelas, fontes e legendas". As
// duas listas de exceção são fechadas ("todo o texto [...] excetuando-se"), e
// o conteúdo da tabela não está em nenhuma. Quem formata é o estilo nomeado
// `CelulaTabela` (styles.ts).
//
// Cabeçalho em negrito é **convenção**, a mesma da tela: o IBGE não fala de
// destaque tipográfico no cabeçalho. **Toda célula centralizada**, cabeçalho
// e dados (estilo `CelulaTabela`): o IBGE não fixa o alinhamento, e os
// exemplos dele e os que a usuária trouxe centralizam; decisão dela em
// 13/10/2026. O mesmo na tela e no `.tex`.
//
// **Respiro acima da linha que vem logo depois de um traço.** Com entrelinha
// 1,5, o Word põe a meia linha a mais embaixo do texto. O cabeçalho ficava
// colado no traço de cima, e a primeira linha de dados no traço do
// cabeçalho, enquanto a última linha ficava longe do traço de baixo.
// `RESPIRO` devolve essa meia linha em cima, e o espaço fica igual dos dois
// lados de cada traço (a usuária pediu na conferência de 13/10/2026). Na
// tela não precisa: o navegador já divide a entrelinha meio a meio.
//
// - Na primeira linha do cabeçalho, como espaço antes do texto. Ela se
//   repete em cada página, e o espaço vai junto.
// - Abaixo do traço do cabeçalho, como uma **linha vazia de altura exata**,
//   também marcada para repetir (`linhaDeRespiro()`). O espaço não pode ir na
//   primeira linha de dados: o `.docx` não sabe onde o Word vai quebrar a
//   página, e na página seguinte a primeira linha de dados é outra, que
//   encostava no traço. Escolha da usuária, sabendo o custo: ao editar no
//   Word aparece essa linha fina, e o Verificador de Acessibilidade dele pode
//   apontar célula vazia usada para formatação.
// - Sem cabeçalho, nada se repete, e o espaço vai antes do texto da linha 0.
//
// Largura das colunas pelo texto das
// células (`proporcoesDasColunas`, document/elements/tabela.ts), a mesma do
// `.tex` e da tela; até 04/10/2026 eram iguais, como na PoC.
//
// **Células mescladas** (passo 8.5.4). A âncora sai com `w:gridSpan` (as
// colunas) e `w:vMerge` de início (as linhas); em cada linha de baixo da
// mescla sai uma célula de continuação (`w:vMerge` sem valor), com o mesmo
// `gridSpan`. As células cobertas da mesma linha não saem: o `gridSpan` já
// ocupa o lugar delas (ECMA-376, parte 1, §17.4.17 e §17.4.85). A biblioteca
// `docx` cria a continuação sozinha quando recebe `rowSpan`, mas copiando as
// bordas da âncora, e o traço de cima apareceria no meio da mescla; por isso
// a continuação é montada aqui. A mescla de várias linhas centraliza na
// vertical, como na tela e no `.tex`. O traço de baixo do cabeçalho vai na
// célula da última linha dele, seja a âncora ou a continuação.

const TRACO: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const SEM_TRACO: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "auto" };

// Meia linha simples de 12 pt, em twips: a linha da Times e da Arial mede
// ~13,8 pt (1,15 do corpo), e a entrelinha 1,5 soma metade disso, ~6,9 pt.
const RESPIRO = 140;

// Quantas linhas formam o cabeçalho: `document/elements/tabela.ts`, desde o
// passo 6.2.1, porque o `.tex` usa a mesma divisão.
export { linhasDeCabecalho };

function celulaDocx(
  celula: CelulaTabela,
  largura: number,
  bordas: { top: boolean; bottom: boolean },
  respiro: boolean,
  references: readonly Referencia[],
  mescla: Mescla | null,
): TableCell {
  const runs = runsDeTrechos(
    trechosDoInline(celula.content, references).map((trecho) =>
      celula.cabecalho ? { ...trecho, negrito: true } : trecho,
    ),
  );
  return new TableCell({
    width: { size: largura, type: WidthType.DXA },
    ...(mescla && mescla.colunas > 1 ? { columnSpan: mescla.colunas } : {}),
    ...(mescla && mescla.linhas > 1
      ? { verticalMerge: VerticalMergeType.RESTART, verticalAlign: VerticalAlign.CENTER }
      : {}),
    borders: {
      top: bordas.top ? TRACO : SEM_TRACO,
      bottom: bordas.bottom ? TRACO : SEM_TRACO,
      left: SEM_TRACO,
      right: SEM_TRACO,
    },
    // Célula vazia também leva um parágrafo: o OOXML não aceita `<w:tc>` sem
    // nenhum, e o Word acusa o arquivo como corrompido.
    children: [
      new Paragraph({
        children: runs,
        style: "CelulaTabela",
        ...(respiro ? { spacing: { before: RESPIRO } } : {}),
      }),
    ],
  });
}

// A continuação de uma mescla de várias linhas, numa linha de baixo dela.
function continuacaoDocx(
  mescla: Mescla,
  largura: number,
  bordas: { top: boolean; bottom: boolean },
): TableCell {
  return new TableCell({
    width: { size: largura, type: WidthType.DXA },
    ...(mescla.colunas > 1 ? { columnSpan: mescla.colunas } : {}),
    verticalMerge: VerticalMergeType.CONTINUE,
    verticalAlign: VerticalAlign.CENTER,
    borders: {
      top: bordas.top ? TRACO : SEM_TRACO,
      bottom: bordas.bottom ? TRACO : SEM_TRACO,
      left: SEM_TRACO,
      right: SEM_TRACO,
    },
    children: [new Paragraph({ style: "CelulaTabela" })],
  });
}

// A linha vazia abaixo do traço do cabeçalho (ver o cabeçalho deste arquivo).
// Altura exata: o parágrafo vazio de 12 pt não a estica.
function linhaDeRespiro(larguras: readonly number[]): TableRow {
  return new TableRow({
    tableHeader: true,
    height: { value: RESPIRO, rule: HeightRule.EXACT },
    children: larguras.map(
      (largura) =>
        new TableCell({
          width: { size: largura, type: WidthType.DXA },
          borders: { top: SEM_TRACO, bottom: SEM_TRACO, left: SEM_TRACO, right: SEM_TRACO },
          children: [new Paragraph({ style: "CelulaTabela" })],
        }),
    ),
  });
}

// `null` para tabela sem linha nenhuma: `<w:tbl>` sem `<w:tr>` é OOXML
// inválido. O schema do editor não a produz (`linha_tabela+`), mas o
// `Documento` pode chegar de outro caminho, e o arquivo não pode quebrar por
// isso. Sai legenda e fonte, sem grade.
export function tabelaDocx(no: NoTabela, references: readonly Referencia[]): Table | null {
  if (no.linhas.length === 0) return null;

  const larguras = proporcoesDasColunas(textosDasCelulas(no.linhas)).map((proporcao) =>
    Math.floor(ABNT.larguraUtil * proporcao),
  );
  const cabecalho = linhasDeCabecalho(no.linhas);
  const { mesclas } = mapaDeMesclas(no.linhas.map((linha) => linha.celulas));
  const larguraDe = (mescla: Mescla) =>
    larguras.slice(mescla.coluna, mescla.coluna + mescla.colunas).reduce((a, b) => a + b, 0);

  const ultima = no.linhas.length - 1;
  const rows = no.linhas.map((linha, indice) => {
    const bordas = { top: indice === 0, bottom: indice === cabecalho - 1 || indice === ultima };
    const celulas: TableCell[] = [];
    linha.celulas.forEach((celula, coluna) => {
      const mescla = mesclaEm(mesclas, indice, coluna);
      if (!mescla) {
        celulas.push(celulaDocx(celula, larguras[coluna], bordas, indice === 0, references, null));
        return;
      }
      // Só a primeira coluna da mescla escreve algo em cada linha dela.
      if (coluna !== mescla.coluna) return;
      if (indice === mescla.linha) {
        // Como no fim do cabeçalho, a âncora de uma mescla que desce até a
        // última linha também leva o traço de baixo (ver o teste de 8.5.4).
        const fimDaMescla = mescla.linha + mescla.linhas - 1;
        const fimDoCabecalho = fimDaMescla === cabecalho - 1;
        celulas.push(
          celulaDocx(
            celula,
            larguraDe(mescla),
            { top: bordas.top, bottom: bordas.bottom || fimDoCabecalho || fimDaMescla === ultima },
            // A primeira do cabeçalho, ou a primeira de todas sem cabeçalho.
            indice === 0,
            references,
            mescla,
          ),
        );
      } else {
        celulas.push(continuacaoDocx(mescla, larguraDe(mescla), bordas));
      }
    });
    return new TableRow({ tableHeader: indice < cabecalho, children: celulas });
  });
  // A linha de respiro não entra no meio de uma mescla que atravesse o fim do
  // cabeçalho (só uma tabela importada chega assim): ela cortaria a mescla.
  const cortaMescla = mesclas.some((m) => m.linha < cabecalho && m.linha + m.linhas > cabecalho);
  if (cabecalho > 0 && cabecalho < no.linhas.length && !cortaMescla) {
    rows.splice(cabecalho, 0, linhaDeRespiro(larguras));
  }

  return new Table({
    width: { size: larguras.reduce((total, largura) => total + largura, 0), type: WidthType.DXA },
    columnWidths: larguras,
    borders: {
      top: TRACO,
      bottom: TRACO,
      left: SEM_TRACO,
      right: SEM_TRACO,
      insideHorizontal: SEM_TRACO,
      insideVertical: SEM_TRACO,
    },
    rows,
  });
}
