import { TITULO_LISTA_ABREVIATURAS } from "../../document/elements/abreviaturas";
import { tituloComSubtitulo } from "../../document/elements/capa";
import { TITULO_LISTA_FIGURAS, TITULO_LISTA_TABELAS } from "../../document/elements/listas";
import { TITULO_SUMARIO } from "../../document/elements/sumario";
import type { FonteTrabalho, Metadados } from "../../document/types";
import { escaparLatex } from "./escape";
import { blocoDeMetadados } from "./markers";

// Preâmbulo do `.tex` (passo 6.2.1). Cada bloco corresponde a uma linha de
// docs/latex-abntex.md §4: a classe `abntex2` dá a estrutura, e o que ela faz
// diferente da NBR 14724:2024 (ou do que o `.docx` já decidiu onde a norma
// deixa escolha) é sobrescrito aqui. Mudar um valor daqui sem mudar o `.docx`
// faz o mesmo trabalho sair com duas aparências.
//
// Compilador: pdfLaTeX (§1.4), por isso `inputenc` e `fontenc`, que a classe
// não carrega sozinha (manual da abntex2, §4.1).

const OPCOES_DA_CLASSE = [
  "12pt",
  // Só anverso (doc de decisões §1.3): sem margem espelhada, sem página em
  // branco antes de capítulo. Cada seção primária começa em página nova
  // (14724 §5.2.2), que é o que `openany` faz.
  "oneside",
  "openany",
  "a4paper",
  // Caixa alta nos títulos de capítulo e dos pré e pós-textuais, como o
  // `heading1` e o `TituloPreTextual` do `.docx` (manual §4.2.5).
  "chapter=TITLE",
  // Inglês para a hifenização do abstract; `brazil` por último, porque a
  // última opção é o idioma padrão (manual §4.8.1).
  "english",
  "brazil",
];

// Fonte do texto, conforme `Metadados.fonte`. A norma não fixa família
// (14724 §5.1): é convenção, não conformidade. Arial vira Helvetica sem
// escala: a Arial tem a métrica da Helvetica, então 12 pt é 12 pt nas duas.
// A matemática fica com a newtxmath nos dois casos.
const FONTE_DO_TEXTO: Record<FonteTrabalho, string> = {
  times: String.raw`% Fonte tipo Times, como a Times New Roman do .docx. newtxmath traz os
% símbolos da AMS; por isso amssymb não entra (os dois definem os mesmos
% comandos).
\usepackage{newtxtext,newtxmath}`,
  arial: String.raw`% Fonte tipo Arial (Helvetica, mesma métrica), como a Arial do .docx.
% newtxtext fica carregada só para a matemática: sem ela, os algarismos das
% fórmulas saíam em Computer Modern (visto no PDF compilado em 04/10/2026).
% newtxmath traz os símbolos da AMS; por isso amssymb não entra.
\usepackage{newtxtext,newtxmath}
\usepackage{helvet}
\renewcommand{\familydefault}{\sfdefault}`,
};

const pacotes = (fonte: FonteTrabalho) => String.raw`\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{amsmath}
${FONTE_DO_TEXTO[fonte]}
% Recuo também no primeiro parágrafo de cada seção, como o .docx.
\usepackage{indentfirst}
% Um espaço só depois de ponto, como o .docx: sem isto o TeX alarga o
% espaço depois de "p.", "et al." e "fim." como se fosse fim de frase
% ("p.  46"). O babel com a opção brazil não liga o frenchspacing.
\frenchspacing
\usepackage{graphicx}
% Tabela IBGE com cabeçalho repetido na página seguinte: longtable, não
% \IBGEtab, que não funciona com ela (manual §6.5). multirow: célula
% mesclada em mais de uma linha.
\usepackage{longtable,booktabs,array,multirow}
% [H]: figura no lugar em que o aluno a pôs, não onde o LaTeX preferir
% (14724 §5.8, "o mais próximo possível do trecho").
\usepackage{float}`;

const SOBRESCRITAS = String.raw`% A classe já carrega o hyperref; carregar de novo quebra a compilação.
% Link sem cor: texto em preto (14724 §5.1).
\hypersetup{hidelinks}

% Títulos em 12 pt, com a gradação do .docx: nível 1 caixa alta e negrito,
% nível 2 negrito, nível 3 itálico, nível 4 sem destaque, nível 5 itálico com
% versalete (14724 §5.1 e §5.4). \normalfont, e não \rmfamily: segue a fonte
% escolhida (com Arial, \rmfamily voltaria à Times).
% Com Arial, o nível 5 sai em versalete reto: a Helvetica do pdfLaTeX não tem
% itálico com versalete (o LaTeX avisa "T1/phv/m/scit undefined" e usa o
% versalete). A gradação continua distinta dos níveis 3 e 4.
\renewcommand{\ABNTEXchapterfont}{\normalfont\bfseries}
\renewcommand{\ABNTEXchapterfontsize}{\normalsize}
\renewcommand{\ABNTEXsectionfont}{\normalfont\bfseries}
\renewcommand{\ABNTEXsectionfontsize}{\normalsize}
\renewcommand{\ABNTEXsubsectionfont}{\normalfont\mdseries\itshape}
\renewcommand{\ABNTEXsubsectionfontsize}{\normalsize}
\renewcommand{\ABNTEXsubsubsectionfont}{\normalfont\mdseries}
\renewcommand{\ABNTEXsubsubsectionfontsize}{\normalsize}
\renewcommand{\ABNTEXsubsubsubsectionfont}{\normalfont\mdseries\itshape\scshape}
\renewcommand{\ABNTEXsubsubsubsectionfontsize}{\normalsize}

% Sumário com o mesmo destaque do texto (14724 §5.4; 6027 §6.2).
\renewcommand{\cftchapterfont}{\normalfont\bfseries}
\renewcommand{\cftchapterpagefont}{\normalfont\bfseries}
\renewcommand{\cftsectionfont}{\normalfont\bfseries}
\renewcommand{\cftsectionpagefont}{\normalfont\bfseries}
\renewcommand{\cftsubsectionfont}{\normalfont\itshape}
\renewcommand{\cftsubsectionpagefont}{\normalfont\itshape}
% Níveis 4 e 5: a classe os põe em \small e \footnotesize no sumário.
\renewcommand{\cftsubsubsectionfont}{\normalfont}
\renewcommand{\cftsubsubsectionpagefont}{\normalfont}
\renewcommand{\cftparagraphfont}{\normalfont\itshape\scshape}
\renewcommand{\cftparagraphpagefont}{\normalfont\itshape\scshape}

% Espaço entre título e texto: 18 pt, a mesma medida do .docx
% (ABNT.espacoTitulo, 14724 §5.2.2). A classe descumpre de propósito
% (manual §6.1.3). Nada acima do título de capítulo: topo da mancha.
\setlength{\beforechapskip}{0pt}
\setlength{\afterchapskip}{18pt}
\setbeforesecskip{18pt}
\setaftersecskip{18pt}
\setbeforesubsecskip{18pt}
\setaftersubsecskip{18pt}
\setbeforesubsubsecskip{18pt}
\setaftersubsubsecskip{18pt}
\setbeforeparaskip{18pt}
\setafterparaskip{18pt}

% Parágrafo como o .docx: recuo de 1,25 cm (convenção) e nada entre eles.
\setlength{\parindent}{1.25cm}
\setlength{\parskip}{0pt}

% "Figura 1 — Título": travessão, como o .docx (14724 §5.8). Legenda em
% tamanho menor (§5.1), como o estilo Legenda. O espaço simples (§5.2) não
% cabe aqui (comando de espaçamento dentro da fonte da legenda quebra a
% compilação): a figura inteira sai em espaço simples (document.ts).
\renewcommand{\ABNTEXcaptiondelim}{~--- }
\captiondelim{\ABNTEXcaptiondelim}
\captionnamefont{\ABNTEXfontereduzida}
\captiontitlefont{\ABNTEXfontereduzida}

% Listas de figuras e de tabelas: "Figura 1 — Título", com o travessão da
% legenda (a classe usa meia-risca centralizada).
\renewcommand*{\cftfigureaftersnum}{~---}
\renewcommand*{\cfttableaftersnum}{~---}

% Sumário com a entrelinha uniforme do .docx: a classe põe espaço a mais antes
% de cada capítulo e antes da parte pós-textual (visto no Overleaf em
% 28/09/2026: 18 pt entre capítulos contra 6 entre seções, 29 antes de
% REFERÊNCIAS).
\setlength{\cftbeforechapterskip}{0pt}
\setlength{\cftbeforepartskip}{0pt}

% Sumário e listas sem pontilhado, como o .docx: a NBR 6027 não o pede, e o
% exemplo dela não tem.
\renewcommand*{\cftchapterdotsep}{\cftnodots}
\renewcommand*{\cftsectiondotsep}{\cftnodots}
\renewcommand*{\cftsubsectiondotsep}{\cftnodots}
\renewcommand*{\cftsubsubsectiondotsep}{\cftnodots}
\renewcommand*{\cftparagraphdotsep}{\cftnodots}
\renewcommand*{\cftfiguredotsep}{\cftnodots}
\renewcommand*{\cfttabledotsep}{\cftnodots}

% Alíneas e subalíneas (Fase 10) com os recuos do .docx (convenção do AURA):
% a letra no recuo de parágrafo (1,25 cm) e o texto a 2 cm; o travessão sob o
% texto da alínea e o texto da subalínea 0,5 cm adiante. A classe põe o texto
% logo depois da letra, a uma distância que muda com a largura dela.
% \setlist* acrescenta às opções da classe; \setlist as trocaria todas, e a
% lista perderia o rótulo "a)" ("Undefined label" no enumitem).
% Sem espaço entre os itens nem antes da lista, como o .docx: o parsep do
% enumitem punha um respiro a mais entre uma alínea e outra.
\setlist*[alineas,1]{labelindent=1.25cm,labelwidth=0.75cm,labelsep=0pt,leftmargin=2cm,align=left,parsep=0pt,partopsep=0pt}
\setlist*[subalineas,1]{labelindent=0pt,labelwidth=0.5cm,labelsep=0pt,leftmargin=0.5cm,align=left,parsep=0pt,partopsep=0pt}

% Cabeçalho só com o número da página, no alto à direita, sem o título da
% seção e sem traço (14724 §5.3). A classe põe os dois.
\makeoddhead{abntheadings}{}{}{\ABNTEXfontereduzida\thepage}
\makeevenhead{abntheadings}{}{}{\ABNTEXfontereduzida\thepage}
\makeheadrule{abntheadings}{0pt}{0pt}

% Filete da nota de rodapé com 5 cm a partir da margem (14724 §5.2.1).
\renewcommand{\footnoterule}{\kern-3pt\hrule width 5cm\kern 2.6pt}

% Atalhos que o KaTeX da tela aceita e o LaTeX não tem.
\providecommand{\R}{\mathbb{R}}
\providecommand{\N}{\mathbb{N}}
\providecommand{\Z}{\mathbb{Z}}
\providecommand{\Q}{\mathbb{Q}}`;

// Comandos do AURA. Imprimem o que o aluno vê; os argumentos a mais existem
// para a reimportação (docs/latex-abntex.md §1.5) e não aparecem no PDF.
const COMANDOS_AURA = String.raw`% Espaço simples sem espaço vertical a mais. O \SingleSpacing do memoir
% insere espaço onde é chamado: visto no Overleaf em 28/09/2026, 35 pt entre
% o título do capítulo e a legenda da figura e 34 entre o título da seção e a
% citação longa, contra ~21 e ~23 com este comando.
\newcommand{\auraespacosimples}{\linespread{1}\selectfont}
% \auracite[atributos]{refId}{trecho}{chamada}: citação ligada à
% referência. Imprime o trecho e a chamada; os atributos são para o AURA.
\newcommand{\auracite}[4][]{#3#4}
% \auracitenarrativa[atributos]{refId}{chamada}: autor dentro da frase
% (10520:2023 §6.1.4). Imprime a chamada; o resto é para o AURA.
\newcommand{\auracitenarrativa}[3][]{#3}
% Chamada de citação derivada: o AURA a recalcula na reimportação.
\newcommand{\aurachamada}[1]{#1}
% Citação direta com mais de três linhas (10520:2023 §7.1.1), sobre o
% ambiente citacao da classe: recuo de 4 cm, letra menor, sem aspas.
\newenvironment{auracitacaolonga}[2][]{\begin{citacao}\auraespacosimples}{\end{citacao}}
% "Fonte: ..." abaixo da figura ou da tabela: tamanho menor e espaço simples
% (14724 §5.1 e §5.2), centralizada como o estilo Legenda do .docx, com
% 12 pt abaixo, como ele. Os 6 pt entre imagem e fonte são da imagem
% (document.ts), como no .docx: a tabela não os tem.
\newcommand{\aurafonte}[1]{\par{\ABNTEXfontereduzida\auraespacosimples\centering #1\par}\vspace{12pt}}

% Espaços em volta de figura e tabela iguais aos do .docx, que não põe nada
% antes da legenda e 6 pt entre legenda e imagem. O LaTeX punha ~12 pt em
% volta de toda figura e 10 pt acima de toda legenda (visto no Overleaf em
% 28/09/2026: 49 pt entre o título do capítulo e a legenda da figura).
\setlength{\intextsep}{0pt}
\setlength{\abovecaptionskip}{0pt}
\setlength{\belowcaptionskip}{6pt}
\setlength{\LTpre}{0pt}
\setlength{\LTpost}{0pt}`;

function nomes(): string {
  return String.raw`\addto\captionsbrazil{%
  \renewcommand{\contentsname}{${escaparLatex(TITULO_SUMARIO)}}%
  \renewcommand{\listfigurename}{${escaparLatex(TITULO_LISTA_FIGURAS)}}%
  \renewcommand{\listtablename}{${escaparLatex(TITULO_LISTA_TABELAS)}}%
  \renewcommand{\listadesiglasname}{${escaparLatex(TITULO_LISTA_ABREVIATURAS)}}%
}`;
}

// Dados do trabalho para os metadados do PDF (título e autor na aba do
// leitor). A capa e a folha de rosto não usam estes comandos, e sim os do
// bloco `AURA-METADADOS` (`markers.ts`); estes não voltam na reimportação.
function dados(metadados: Metadados): string {
  return [
    `\\titulo{${escaparLatex(tituloComSubtitulo(metadados))}}`,
    `\\autor{${escaparLatex(metadados.autores.join("; "))}}`,
    `\\local{${escaparLatex(metadados.local)}}`,
    `\\data{${metadados.ano}}`,
  ].join("\n");
}

export function preambulo(metadados: Metadados): string {
  return [
    `\\documentclass[${OPCOES_DA_CLASSE.join(",")}]{abntex2}`,
    pacotes(metadados.fonte ?? "times"),
    SOBRESCRITAS,
    nomes(),
    COMANDOS_AURA,
    blocoDeMetadados(metadados),
    dados(metadados),
  ].join("\n\n");
}
