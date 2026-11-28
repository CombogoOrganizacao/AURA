import type { FonteTrabalho } from "@/core/document/types";

// Folha de estilo da prévia paginada (passo 8.6.1). Quem a lê é o Paged.js,
// que a reescreve (`@page`, margens, `float: footnote`) e a aplica às folhas.
// Os valores repetem os do `.docx` (`export/docx/constants.ts` e `styles.ts`):
// margens 3/2/3/2 cm, corpo em 12 pt e entrelinha 1,5, citação longa e
// legendas em 10 pt e espaço simples, recuo de 1,25 cm, citação a 4 cm. Se um
// deles mudar lá, mude aqui: a prévia só vale se a quebra de página sair
// perto da do Word.
//
// Tudo sob `.pv-`: o estilo global do app (Tailwind) alcança o mesmo DOM, e
// um nome de classe próprio é o que o mantém de fora.

const FAMILIAS: Record<FonteTrabalho, string> = {
  times: '"Times New Roman", Times, serif',
  arial: "Arial, Helvetica, sans-serif",
};

export function estilosDaPrevia(fonte: FonteTrabalho = "times"): string {
  const familia = FAMILIAS[fonte];
  return `
@page {
  size: 21cm 29.7cm;
  margin: 3cm 2cm 2cm 3cm;
  @top-right {
    content: counter(page);
    font-family: ${familia};
    font-size: 12pt;
    vertical-align: top;
    padding-top: 2cm;
  }
}

/* Numeração (NBR 14724:2024 §5.3): a capa fica fora da contagem; os
   pré-textuais contam a partir da folha de rosto, sem mostrar o número; o
   texto e o que vem depois contam e mostram, em sequência. As páginas
   nomeadas só trocam o número do canto; o resto herda o @page de cima. */
@page capa {
  @top-right { content: none; }
}
@page pre {
  @top-right { content: none; }
}
.pv-parte-capa { page: capa; }
.pv-parte-pre { page: pre; counter-reset: page 1; }
.pv-parte-texto { page: texto; }

/* Fonte e cor em todo elemento da prévia, e não só no .pv: o Paged.js, ao abrir
   uma folha nomeada nova, nem sempre leva o .pv junto, e o texto caía na
   fonte e na cor do app (visto na folha de rosto). Sem font-size de
   propósito: o tamanho de cada bloco é o dele. */
[class*="pv-"] {
  font-family: ${familia};
  color: #000;
}

/* "Espaço 1,5" do Word é 1,5 vez a altura NATURAL da linha da fonte, não 1,5
   vez o seu tamanho: em Times New Roman e em Arial a linha natural tem cerca
   de 1,15 em. Com 1,5 em, a prévia saía com cerca de 13% menos linhas que o
   .docx (medido contra o LibreOffice, 22/10/2026). */
:root {
  --pv-entrelinha-1: 1.15;
  --pv-entrelinha-15: 1.725;
}

.pv {
  font-family: ${familia};
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  color: #000;
  text-align: left;
}

.pv-elemento-novo { break-before: page; }

/* word-spacing: no texto justificado, o Word aperta um pouco os espaços para
   caber mais uma palavra na linha; o navegador só os alarga. Com o espaço um
   pouco menor, o navegador quebra como o Word, e a justificação devolve a
   largura. Medido parágrafo a parágrafo contra o Word em dois textos (um em
   Times e Arial): sem isto, 54/58, 229/242 e 234/242 parágrafos com o mesmo
   número de linhas; com isto, 56/58, 238/242 e 240/242 (8.8.6, 25/11/2026).
   Alinhado à esquerda, os dois já quebram igual: não é a fonte nem o kerning. */
/* Alíneas (Fase 10): os recuos do editor (app/globals.css). A marcação ocupa
   o vão do recuo deslocado: a letra a 1,25 cm, o texto a 2 cm; na subalínea,
   o travessão a 2 cm e o texto a 2,5 cm. */
.pv-alineas {
  margin: 0;
  padding: 0;
  list-style: none;
}
.pv-alinea {
  margin: 0;
  font-size: 12pt;
  padding-left: 2cm;
  text-indent: -0.75cm;
  text-align: justify;
  word-spacing: -0.048em;
  orphans: 2;
  widows: 2;
}
.pv-subalinea {
  padding-left: 2.5cm;
  text-indent: -0.5cm;
}
.pv-marcador {
  display: inline-block;
  width: 0.75cm;
  text-indent: 0;
}
.pv-subalinea .pv-marcador {
  width: 0.5cm;
}

.pv-paragrafo {
  margin: 0;
  font-size: 12pt;
  text-indent: 1.25cm;
  text-align: justify;
  word-spacing: -0.048em;
  orphans: 2;
  widows: 2;
}

.pv-titulo, .pv-titulo-centro {
  /* O estilo global do app dá cor e família aos títulos: aqui valem as do
     trabalho. */
  color: #000;
  font-family: inherit;
  letter-spacing: normal;
}

.pv-titulo {
  margin: 0 0 18pt;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  font-weight: 700;
  text-align: left;
  break-after: avoid;
}
.pv-titulo-1 { text-transform: uppercase; }
.pv-titulo-2, .pv-titulo-3, .pv-titulo-4, .pv-titulo-5 { margin-top: 18pt; }
.pv-titulo-3 { font-weight: 400; font-style: italic; }
.pv-titulo-4 { font-weight: 400; }
.pv-titulo-5 { font-weight: 400; font-style: italic; font-variant-caps: small-caps; }
.pv-titulo-abre { break-before: page; }

.pv-titulo-centro {
  margin: 0 0 18pt;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  font-weight: 700;
  text-align: center;
  break-after: avoid;
}

.pv-citacao {
  margin: 12pt 0 12pt 4cm;
  font-size: 10pt;
  line-height: var(--pv-entrelinha-1);
  text-align: justify;
}

.pv-figura, .pv-tabela-bloco { margin: 0; }
.pv-figura { break-inside: avoid; }
/* A tabela se divide entre as linhas, como no .docx, que não a prende numa
   folha só. Com break-inside: avoid, o Paged.js desenhava duas vezes a tabela
   que não cabia no resto da folha (8.8.5, 25/11/2026). */
.pv-legenda, .pv-fonte {
  margin: 0;
  font-size: 10pt;
  line-height: var(--pv-entrelinha-1);
  text-align: center;
}
.pv-legenda { break-after: avoid; padding-bottom: 6pt; }
.pv-fonte { padding-bottom: 12pt; }
/* Na figura, os 6 pt entre a legenda e o desenho são da imagem e da moldura,
   antes e depois, em espaço simples, como no .docx (media.ts e a moldura de
   fromDocumento.ts); a legenda da figura não tem espaço depois, só a da
   tabela (legenda.ts). Com os dois, a prévia somava 12 pt e a entrelinha de
   1,5 na moldura, e ficava atrás do Word a cada figura (8.6.1, 23/11/2026). */
.pv-figura .pv-legenda { padding-bottom: 0; }
.pv-imagem {
  display: block;
  margin: 6pt auto;
  max-width: 100%;
  max-height: 18cm;
}
.pv-moldura {
  margin: 0;
  font-style: italic;
  text-align: center;
  padding: 6pt 0;
  line-height: var(--pv-entrelinha-1);
}

.pv-tabela {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  border-top: 1px solid #000;
  border-bottom: 1px solid #000;
}
.pv-tabela th, .pv-tabela td {
  padding: 0 6pt;
  text-align: center;
  text-indent: 0;
  vertical-align: top;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  overflow-wrap: anywhere;
}
/* O respiro do .docx (RESPIRO, export/docx/table.ts): 7 pt só abaixo de um
   traço, no alto do cabeçalho e na primeira linha de dados. As outras linhas
   não têm espaço próprio: com 2 pt em cima e embaixo de cada célula, a tabela
   crescia ~4 pt por linha em relação ao Word (8.8.5). */
.pv-tabela thead tr:first-child > *, .pv-tabela tbody tr:first-child > * { padding-top: 7pt; }
.pv-tabela th { font-weight: 700; }
.pv-tabela .pv-fim-cabecalho { border-bottom: 1px solid #000; }
.pv-tabela [rowspan] { vertical-align: middle; }
.pv-tabela tr { break-inside: avoid; }

.pv-formula {
  margin: 6pt 0;
  text-align: center;
  line-height: var(--pv-entrelinha-15);
  break-inside: avoid;
}

/* A fórmula no tamanho do texto, como o Word desenha a equação do .docx
   (12 pt), e a de bloco sem margem própria: o espaço dela é o do .pv-formula,
   6 pt antes e depois, como em export/docx/formula.ts. O CSS do KaTeX aumenta
   a letra para 1,21 em e dá 1 em de margem ao modo de exibição; com isso, a
   prévia ganhava linhas em todo trecho com fórmula e, num trabalho real,
   ficava uma folha à frente do Word (passo 8.6.1, comparação de 23/11/2026). */
.pv-formula .katex, .pv-formula-inline .katex { font-size: 1em; }
.pv-formula .katex-display { margin: 0; }

.pv-referencia {
  margin: 0 0 12pt;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-1);
  text-align: left;
}

/* A nota sai do .pv e vai para a área de notas da folha: precisa levar a
   fonte consigo, ou cai na do app. */
.pv-nota {
  float: footnote;
  font-family: ${familia};
  font-size: 10pt;
  line-height: var(--pv-entrelinha-1);
  color: #000;
}
.pv-nota::footnote-call {
  content: counter(footnote);
  font-size: 70%;
  line-height: 0;
  vertical-align: super;
}
.pv-nota::footnote-marker {
  content: counter(footnote) " ";
  font-size: 70%;
  vertical-align: super;
}

.pv-aspas, .pv-chamada { font-style: normal; font-weight: 400; }

/* Capa, folha de rosto e de aprovação (convenção do AURA: a norma só
   enumera). Centralizado, com a ênfase por papel, como no .docx. */
.pv-linha { margin: 0; font-size: 12pt; line-height: var(--pv-entrelinha-15); text-align: center; }
.pv-linha-justificado { text-align: justify; }
.pv-linha-recuada-a-direita {
  margin-left: 8cm;
  text-align: justify;
}
.pv-papel-natureza { line-height: var(--pv-entrelinha-1); }
.pv-papel-instituicao { font-weight: 700; }
.pv-papel-autor { text-transform: uppercase; }
.pv-papel-tituloDoTrabalho { font-weight: 700; text-transform: uppercase; }

/* Dedicatória e epígrafe: no pé da página, da metade da mancha até a
   margem direita (NBR 14724:2024 §5.2.4). A altura é a da mancha menos uma
   folga, para não passar da folha. */
.pv-pe {
  height: 24.4cm;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-end;
}
.pv-pe-linha {
  width: 8cm;
  margin: 0;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  text-align: justify;
}

/* Resumo e abstract: parágrafo único, sem recuo (NBR 6028). */
.pv-resumo {
  margin: 0;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  text-align: justify;
  text-indent: 0;
}
.pv-termos { margin-top: 12pt; }

/* Sumário e listas de ilustrações. O número da página sai do Paged.js:
   target-counter lê a página do bloco para onde o href aponta, já com a
   contagem acima. Alinhado à esquerda (NBR 6027 §5.1), sem recuo por nível;
   o destaque de cada nível repete o do título (§6.2). */
.pv-indice {
  margin: 0;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  text-align: left;
  text-indent: 0;
}
.pv-indice a { color: inherit; text-decoration: none; }
/* Sem pontilhado: o .docx usa tabulação direita sem preenchimento (6027
   §5.4 não o pede), e o Paged.js 0.4.3 não implementa leader(). O número
   vai à margem direita por flex. */
.pv-indice a {
  display: flex;
  justify-content: space-between;
  gap: 1em;
}
.pv-indice a::after {
  content: target-counter(attr(href), page);
  flex: none;
  font-weight: 400;
  font-style: normal;
}
.pv-indice-1 { font-weight: 700; text-transform: uppercase; }
.pv-indice-2 { font-weight: 700; }
.pv-indice-3 { font-style: italic; }
.pv-indice-5 { font-style: italic; font-variant-caps: small-caps; }

/* Lista de abreviaturas e siglas: a sigla e o significado em duas colunas. */
.pv-sigla {
  display: flex;
  margin: 0;
  font-size: 12pt;
  line-height: var(--pv-entrelinha-15);
  text-align: left;
}
.pv-sigla-curta { flex: none; width: 2.67cm; }
`;
}
