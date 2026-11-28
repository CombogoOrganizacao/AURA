// Formato canônico do documento AURA — ver docs/aura-decisoes-e-pendencias.md
// §1.4. É a fonte de verdade que o editor, a persistência e os exportadores
// compartilham; nenhum deles guarda sua própria cópia da estrutura.
//
// Invariantes (ver CLAUDE.md, "Formato e dados"):
// - a numeração de seção é DERIVADA de `ordem` e `nivel`, nunca um campo;
// - referências são objetos CSL-JSON, nunca texto já formatado numa norma;
// - elementos pré-textuais são campos de `Metadados`, não nós do editor.

import type { CSLDate, CSLName, Referencia } from "../references/types";

export type NivelSecao = 1 | 2 | 3 | 4 | 5;

// Lista fechada de marcas (docs/schema-tiptap.md §5) — cresce um membro de
// cada vez, só quando a marca ganha código próprio em
// src/core/editor/marks/. `negrito`/`italico` desde o passo 2.5, `citacao`
// desde o 4.8, `sugestao` desde o 6.5.1.
export type TipoMarca = "negrito" | "italico" | "citacao" | "sugestao";

// Citação no texto ligada a uma referência (NBR 10520, docs/schema-tiptap.md
// §5.2) — passo 4.8. O trecho marcado é o texto DO ALUNO: o excerto citado
// (direta) ou a paráfrase (indireta). A chamada "(Silva, 2019, p. 45)" nunca
// é digitada nem guardada: é sintetizada destes atributos mais os dados da
// referência (4.9), e por isso muda sozinha quando a referência é corrigida.
//
// **Guarda `refId`, nunca o texto formatado.** Com a chamada gravada, corrigir
// o ano da referência deixaria o texto dizendo o ano velho, e excluir a
// referência não teria como ser percebido.
//
// **Órfã é estado DERIVADO, não campo.** Uma citação é órfã quando o `refId`
// não está mais em `Documento.references` (`citacoesOrfas()`,
// src/core/references/citacoes.ts). Excluir uma referência não toca no texto
// nem na marca — o texto do aluno fica exatamente como estava, e o "Desfazer"
// do painel reata a ligação sem código nenhum, porque ela nunca foi desfeita.
export type ModoCitacao = "direta_curta" | "indireta";

// Citação de citação (10520 §7.3): o aluno leu Freire citado por Silva. Só a
// fonte CONSULTADA (Silva) entra na lista de referências — é ela o `refId`. A
// obra original não é uma `Referencia` e por isso não tem id: os dados que a
// chamada precisa ("autoria, data, página, apud...") ficam aqui, em campos,
// pelo mesmo motivo de a referência ser CSL-JSON e não string. Declarado no
// 4.8, antes da interface que o cria (4.10), para a marca não mudar de forma
// depois e exigir migração dos documentos já salvos.
export interface FonteOriginal {
  author: CSLName[];
  issued?: CSLDate;
  pagina: string | null;
}

// O que o aluno fez com o trecho transcrito, e que a chamada declara como
// último elemento (NBR 10520:2023): destacou parte dele (§7.1.5, "grifo
// nosso") ou o traduziu (§7.1.6, "tradução nossa"). Só existe na citação
// direta, curta ou longa: na indireta não há trecho transcrito.
//
// **Opcionais no tipo**, como os campos novos de `Metadados`: citação gravada
// antes deles não os tem, e ausente significa "não". Sem migração. Quando
// presentes, valem `true`: `lerAtributosCitacao()` não guarda `false`, para a
// mesma citação não ter duas formas no dado.
export interface AcrescimosCitacao {
  grifoNosso?: true;
  traducaoNossa?: true;
}

export interface AtributosCitacao extends AcrescimosCitacao {
  refId: string;
  modo: ModoCitacao;
  // Na citação direta, a página entra "se houver" (10520:2023 §6.1.3 e
  // §6.1.4; o Exemplo 2 do §6.1.3 cita sem página uma fonte não paginada).
  // Este comentário dizia "obrigatória" até o passo 5.2.2, que releu o PDF.
  // A falta é aviso da conferência (`rules/checks/citacoes.ts`), não recusa do
  // tipo: citação em edição passa por "sem página ainda".
  pagina: string | null;
  apud: FonteOriginal | null;
}

// Sugestão de alteração sobre o texto (docs/schema-tiptap.md §5.3) — passo
// 6.5.1, preparação para a IA, que fica fora da v1 (§1.2). Declarada agora
// para que o documento salvo não precise de migração quando a IA entrar.
//
// **Decidir não é aplicar.** Aceitar ou rejeitar muda só `estado`; o texto
// marcado continua no documento, e o que vale na versão final é DERIVADO
// (`naVersaoFinal()`, src/core/editor/marks/suggestion.ts): a inserção entra
// só se aceita, a remoção sai só se aceita. É o fluxo de §1.1: revisar cada
// sugestão e, depois, decidir a versão final. Enquanto não há decisão, o
// texto do aluno vale e o da sugestão não.
//
// Uma substituição é um par, uma remoção e uma inserção com o mesmo `id`, e
// as duas são aceitas ou rejeitadas juntas.
export type TipoSugestao = "insercao" | "remocao";
export type EstadoSugestao = "pendente" | "aceita" | "rejeitada";

export interface AtributosSugestao {
  id: string;
  tipo: TipoSugestao;
  estado: EstadoSugestao;
}

export type Marca =
  | { type: "negrito" }
  | { type: "italico" }
  | { type: "citacao"; attrs: AtributosCitacao }
  | { type: "sugestao"; attrs: AtributosSugestao };

// Texto inline dentro de um parágrafo.
export interface NoTexto {
  type: "text";
  text: string;
  marks?: Marca[];
}

// Nota de rodapé (docs/schema-tiptap.md §4.9) — passo 6.1.3c. Inline e
// atômica: fica no meio do texto do parágrafo, onde a chamada (o expoente)
// aparece, e o conteúdo dela é um campo só, texto simples.
//
// **Sem campo de número.** "¹, ², ³" vem da ordem das notas no documento,
// como "Figura 3" vem da ordem das figuras: um número gravado ficaria errado
// no instante em que alguém inserisse uma nota antes dela. A NBR 10520:2023
// §8 pede números arábicos sequenciais; no `.docx` quem numera é o próprio
// Word.
//
// **Conta zero caracteres no texto do parágrafo.** A busca, a conferência e
// as estatísticas leem "palavra¹ continua" como "palavra continua"; quem
// precisa da posição no editor, onde a nota ocupa uma posição, converte com
// `posicaoNoBloco()` (src/core/editor/localizar.ts).
export interface NoNotaRodape {
  type: "nota_rodape";
  texto: string;
}

// O que cabe no fluxo de um parágrafo ou de uma citação longa. A célula de
// tabela fica só com `NoTexto`: a tabela tem rodapé próprio (fonte, nota
// geral e nota específica, IBGE §3.2.3), e nota de rodapé da página dentro
// da grade não é o que as normas de apresentação tabular preveem.
export type NoInline = NoTexto | NoNotaRodape | NoFormulaInline | NoCitacaoNarrativa;

// Citação com o autor dentro da frase (NBR 10520:2023 §6.1.4): "Oliveira e
// Leonardos (1943, p. 146) dizem que...". A "indicação de responsabilidade,
// quando incluída na sentença, deve ter a data indicada entre parênteses" e,
// na citação direta, a página depois da data.
//
// **Um elemento, não texto.** O que o leitor vê ("Oliveira e Leonardos (1943,
// p. 146)") é sintetizado da referência, como a chamada entre parênteses
// (`AtributosCitacao`): corrigir o ano da referência corrige a frase, e a
// forma do nome é sempre a da norma — "e" antes do último autor, `et al.` a
// partir de quatro (§6.1.2). O aluno escreve o resto da frase, e as aspas da
// transcrição, se houver.
//
// Inline e atômico, como a nota de rodapé, e pela mesma regra **conta zero
// caracteres no texto do parágrafo** (`soTexto()`): a chamada entre
// parênteses também não entra no texto, porque não é escrita pelo aluno.
//
// Sem apud: a citação de citação continua sendo a chamada entre parênteses
// (§7.3). Os acréscimos valem: "Souto (1916, p. 46, grifo nosso)".
export interface NoCitacaoNarrativa extends AcrescimosCitacao {
  type: "citacao_narrativa";
  refId: string;
  // "Se houver" (§6.1.4), como na chamada entre parênteses.
  pagina: string | null;
}

// Fórmula no meio da frase (passo 6.2.11), ao lado da fórmula em bloco
// (`NoFormula`): o mesmo LaTeX em `texto`, desenhado na linha. Inline e
// atômica, como a nota de rodapé, e pela mesma regra **conta zero caracteres
// no texto do parágrafo** (`soTexto()`, ./inline.ts): a busca, a conferência
// e as estatísticas leem a frase sem ela. No `.docx`, equação nativa do Word
// dentro do parágrafo (OMML), como a de bloco.
export interface NoFormulaInline {
  type: "formula_inline";
  texto: string;
}

// `paragraph` e não `parágrafo`: o nó ainda é o `Paragraph` de fábrica do
// TipTap (src/components/editor/Editor.tsx), sem nó customizado próprio no
// plano — o `type` aqui espelha o que o editor produz de verdade, não o
// nome em prosa de docs/schema-tiptap.md §4.2.
export interface NoParagrafo {
  type: "paragraph";
  content?: NoInline[];
}

// Citação longa (NBR 10520, docs/schema-tiptap.md §4.3) — passo 3.4.1.
// `refId`/`pagina` espelham os atributos do nó `citacao_longa`
// (src/core/editor/nodes/longQuote.ts), mas sem UI que os preencha ainda:
// não existe lista de referências editável (`Documento.references` fica
// sempre `[]` na prática), então `refId: null`/`pagina: ""` é o estado real
// de todo bloco criado hoje — ligar de verdade é trabalho da Fase 4.
//
// `AcrescimosCitacao`: a citação longa também é direta (§7.1.1), e o exemplo
// da "tradução nossa" no §7.1.6 é justamente uma longa.
export interface NoCitacaoLonga extends AcrescimosCitacao {
  type: "citacao_longa";
  refId: string | null;
  pagina: string;
  content?: NoInline[];
}

// Figura (docs/schema-tiptap.md §4.6) — passo 3.6.3. Atômico: não há texto
// editável dentro do nó, só atributos.
//
// **Sem campo de número.** "Figura 3" é DERIVADO da posição do nó no
// documento (`numerarFiguras()`, src/core/document/numbering.ts), pelo mesmo
// motivo que `Secao` não guarda "2.1": um número gravado fica errado no
// instante em que alguém insere uma figura antes dele (docs/schema-tiptap.md
// §2, e CLAUDE.md "Formato e dados").
export interface NoFigura {
  type: "figura";
  // Existe para a numeração derivada ter por onde indexar a figura, e para
  // a lista de ilustrações (passo 3.6.4) apontar de volta pra ela — mesmo
  // papel de `Secao.id`.
  id: string;
  legenda: string;
  fonte: string;
  // Id da imagem guardada na persistência (`salvarImagem`, passo 6.1.2), ou
  // `null` sem imagem. Os bytes não moram no documento: cada autosave e cada
  // versão do histórico os copiaria (ver `ImagemArmazenada`).
  imagem: string | null;
}

// Célula de tabela (docs/schema-tiptap.md §4.7). `cabecalho` é atributo da
// célula, não da linha, porque é assim que o nó `celula_tabela` do editor o
// declara — e é o que permite uma linha de cabeçalho repetida quando a
// tabela quebra página (padrão do exportador da PoC).
export interface CelulaTabela {
  cabecalho: boolean;
  // Mesma forma inline de `NoParagrafo`: texto com `negrito`/`italico`.
  content?: NoTexto[];
  // Célula mesclada (passo 8.5.4). **A grade continua retangular:** a célula
  // de cima à esquerda da mescla (a âncora) diz quantas colunas e linhas ela
  // ocupa, e as outras continuam na grade, vazias e marcadas `coberta`. Os
  // comandos de linha e coluna seguem contando por índice, e o que é mescla
  // válida mora num lugar só (`mapaDeMesclas()`, elements/tabela.ts).
  //
  // Opcionais, como os campos novos de `Metadados`: tabela gravada antes do
  // passo não os tem, e ausente quer dizer 1 e "não coberta". Sem migração.
  colspan?: number;
  rowspan?: number;
  coberta?: true;
}

export interface LinhaTabela {
  celulas: CelulaTabela[];
}

// Tabela (docs/schema-tiptap.md §4.7) — passo 3.6.3. Sem campo de número,
// pelo mesmo motivo de `NoFigura`.
export interface NoTabela {
  type: "tabela";
  id: string;
  legenda: string;
  fonte: string;
  linhas: LinhaTabela[];
}

// O que figura e tabela têm em comum: uma legenda cujo número vem da ordem
// de aparição, não de um campo. É o que `numerarFiguras()`/`numerarTabelas()`
// consomem e o que a lista de ilustrações (3.6.4) vai percorrer.
export type NoNumeravel = NoFigura | NoTabela;

// Fórmula (docs/schema-tiptap.md §4.8) — passo 3.6.5. Atômico: um campo só.
//
// **`texto` é a fonte em LaTeX, nunca a renderização.** O que fica gravado é
// `E = mc^2`; o desenho na tela vem do KaTeX no node view
// (`src/components/editor/nodes/FormulaView.tsx`), refeito a cada render e
// jogado fora. É o mesmo princípio de `Secao` não guardar "2.1": guarda-se o
// dado do qual tudo o mais deriva. Converter para OMML no `.docx` (passo
// 6.1.4) é reler `texto`, não desfazer HTML gravado.
//
// **Sem `id` e sem número**, ao contrário de `NoFigura`/`NoTabela`: a
// fórmula não é numerada (a NBR 14724 numera equação só "se necessário", e a
// v1 não numera nenhuma) nem entra em lista automática — não há quem indexe
// um id nem quem leia um número. Ver o cabeçalho de
// `src/core/editor/nodes/formula.ts`.
export interface NoFormula {
  type: "formula";
  texto: string;
}

// Alíneas e subalíneas (NBR 6024, por fonte secundária; Fase 10, passo
// 10.2.1). Um bloco com itens; cada item com o texto e, se houver, as
// subalíneas, um nível só, como a norma.
//
// **Sem marcação gravada.** "a)", "b)" e o travessão da subalínea são
// derivados da posição (`marcadorDaAlinea()`, `MARCADOR_SUBALINEA`, em
// elements/alineas.ts), pelo mesmo motivo de `Secao` não guardar "2.1": o
// aluno não digita "a)", e inserir um item no meio reletra os seguintes.
//
// Não são "listas" genéricas (o `lista` de docs/schema-tiptap.md §4.4, nunca
// implementado): a NBR 6024 só prevê alínea e subalínea.
export interface Subalinea {
  content?: NoInline[];
}

export interface ItemAlinea {
  content?: NoInline[];
  // Ausente quando o item não tem subalíneas; nunca vazio.
  subalineas?: Subalinea[];
}

export interface NoAlineas {
  type: "alineas";
  itens: ItemAlinea[];
}

// Lista fechada de conteúdo de `Secao`/`ElementoPosTextual`. Cresce um membro
// de cada vez, só quando o nó correspondente ganha código em
// src/core/editor/nodes/ (ver docs/schema-tiptap.md §7) — por ora cobre
// parágrafo, citação longa, figura, tabela e fórmula. `lista` entra quando
// for implementada.
export type NoConteudo = NoParagrafo | NoCitacaoLonga | NoFigura | NoTabela | NoFormula | NoAlineas;

export interface Secao {
  id: string;
  ordem: number;
  nivel: NivelSecao;
  titulo: string;
  content: NoConteudo[];
}

// Apêndice ou anexo (NBR 14724) — passo 3.7.1. Mesma forma de conteúdo de uma
// seção, mas identificado por letra, não por nível/ordem numérica.
//
// **Sem campo de letra**, pelo mesmo motivo que `Secao` não guarda "2.1" e
// `NoFigura` não guarda "Figura 3" (docs/schema-tiptap.md §2, e CLAUDE.md
// "Formato e dados"): "APÊNDICE B" é DERIVADO da posição na lista
// (`letrarPorOrdem()`, ./numbering.ts). Uma letra gravada fica errada no
// instante em que alguém insere um apêndice antes dele — e um apêndice
// trocado de letra é uma referência cruzada quebrada no meio do texto.
//
// **Sem campo `ordem`**, ao contrário de `Secao`: a ordem é a posição no
// array, e um segundo campo só existiria para poder divergir dela (ver o
// cabeçalho da seção de apêndices em ./numbering.ts).
export interface ElementoPosTextual {
  id: string;
  titulo: string;
  content: NoConteudo[];
}

// --- Referências -------------------------------------------------------------
// Os tipos moraram aqui até o passo 4.1, quando a Fase 4 lhes deu módulo
// próprio (`src/core/references/types.ts`): seis formas de documento, cada uma
// com os seus campos, é assunto grande demais para viver de carona no formato
// do documento. O reexport mantém `Documento.references` legível de um lugar
// só — e continua valendo a invariante: campos separados, nunca string já
// formatada numa norma (CLAUDE.md, "Formato e dados").

export type {
  CSLDate,
  CSLName,
  CSLType,
  Referencia,
  ReferenciaArtigo,
  ReferenciaCapitulo,
  ReferenciaEvento,
  ReferenciaLivro,
  ReferenciaSite,
  ReferenciaTese,
} from "../references/types";

// --- Metadados ---------------------------------------------------------------
// Elementos pré-textuais (capa, folha de rosto, resumo/abstract) vêm daqui,
// nunca de nós do editor — é o que os mantém fora do corpo editável e do
// sumário (NBR 6027).

// Elemento pré-textual opcional e sem norma de conteúdo: dedicatória,
// agradecimentos e epígrafe (NBR 14724 §4.2.1, passo 3.5.3). `ativo` é
// separado de `texto` de propósito — desligar o elemento no painel de
// composição **não** apaga o que a pessoa escreveu, então religar devolve o
// texto intacto. É o que justifica o liga/desliga existir, em vez de "campo
// vazio = desligado" (que é como o abstract funciona, em 3.5.2).
export interface ElementoOpcional {
  ativo: boolean;
  texto: string;
}

// Abreviatura ou sigla usada no texto (NBR 14724) — passo 3.6.4. É campo de
// `Metadados`, e não nó do editor, pela invariante do CLAUDE.md: elemento
// pré-textual é metadado. O que a pessoa cadastra é o PAR (sigla e o que ela
// significa); a lista em si — quem entra, em que ordem — é derivada.
export interface Abreviatura {
  // Chave estável da linha no painel: `sigla` não serve, porque muda
  // enquanto se digita.
  id: string;
  sigla: string;
  significado: string;
}

export interface Metadados {
  // A v1 atende só TCC em ABNT; os campos existem para não ter que migrar o
  // formato quando outra norma ou tipo de trabalho entrar.
  tipo: "tcc";
  norma: "abnt";

  titulo: string;
  subtitulo?: string;
  autores: string[];
  instituicao: string;
  curso: string;
  orientador: string;
  local: string;
  ano: number;
  naturezaTrabalho: string;

  resumo: string;
  palavrasChave: string[];
  abstract: string;
  keywords: string[];

  // Opcionais (NBR 14724 §4.2.1) — passo 3.5.3. **Opcionais no tipo, não só
  // na norma**: documento gravado antes deste passo não tem estes campos no
  // IndexedDB, e o `?` é o que diz a verdade sobre o que pode vir de lá. É
  // por isso que não existe migração nem valor padrão em `novoDocumento()`:
  // ausente e `ativo: false` significam a mesma coisa — desligado —, então
  // não há estado a corrigir, só `?.` na leitura.
  dedicatoria?: ElementoOpcional;
  agradecimentos?: ElementoOpcional;
  epigrafe?: ElementoOpcional;

  // Lista de abreviaturas e siglas (passo 3.6.4) — opcional no tipo pelo
  // mesmo motivo dos três acima: documento gravado antes deste passo não tem
  // o campo no IndexedDB, e ausente significa "nenhuma cadastrada". Sem
  // migração nem valor padrão em `novoDocumento()`, só `?? []` na leitura.
  abreviaturas?: Abreviatura[];

  // Banca examinadora da folha de aprovação (NBR 14724:2024 §4.2.1.3) —
  // passo 4B.3. Opcional no tipo pelo mesmo motivo dos campos acima:
  // documento gravado antes do passo não tem o campo, e ausente significa
  // "nenhum membro cadastrado". Sem migração, só `?? []` na leitura.
  //
  // Sem data de aprovação e sem assinatura: a norma manda que as duas
  // "sejam colocadas após a aprovação do trabalho", então a folha sai com as
  // duas em branco, e o AURA não guarda nenhuma delas.
  bancaExaminadora?: MembroBanca[];

  // Fonte do trabalho inteiro — Times New Roman ou Arial. A NBR 14724 fixa o
  // tamanho, não a família: as duas são convenção aceita, e a escolha é do
  // aluno (caixa na barra do editor). Opcional pelo mesmo motivo dos campos
  // acima: ausente é Times, a fonte que o AURA usava antes da caixa existir.
  fonte?: FonteTrabalho;
}

export type FonteTrabalho = "times" | "arial";

// Um membro da banca: "nome, titulação e assinatura dos componentes da banca
// examinadora e instituições a que pertencem" (§4.2.1.3). A assinatura é à
// mão, depois da defesa. `id` para a lista da tela editar e remover sem
// depender da posição.
export interface MembroBanca {
  id: string;
  nome: string;
  titulacao: string;
  instituicao: string;
}

export interface Documento {
  id: string;
  metadados: Metadados;
  sections: Secao[];
  references: Referencia[];
  apendices: ElementoPosTextual[];
  anexos: ElementoPosTextual[];
}
