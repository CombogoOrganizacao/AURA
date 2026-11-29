import type { Node as NoPM, ResolvedPos } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";

import { MARCADOR_SUBALINEA, marcadoresDasLinhas } from "../document/elements/alineas";

// Comandos das alíneas no editor (Fase 10, passo 10.2.2). Funções puras sobre
// o estado do ProseMirror, sem React nem DOM, testadas com `EditorState`
// (`alineas.test.ts`), como `novaSecao.ts`.
//
// **O modelo do editor é plano**, como o das seções: o bloco `alineas` tem um
// nó `alinea` por linha, e a subalínea é uma linha com `subalinea: true`. Tab
// e Shift+Tab só trocam o atributo; quem agrupa as subalíneas sob a alínea é
// a serialização (`alineasDasLinhas()`, document/elements/alineas.ts). A
// letra e o travessão não estão no texto: vêm do CSS na tela e da posição na
// saída.

type Despachar = ((tr: Transaction) => void) | undefined;

interface NaAlinea {
  // Posição do bloco `alineas` e o próprio nó.
  posBloco: number;
  bloco: NoPM;
  // A linha do cursor e o índice dela no bloco.
  alinea: NoPM;
  indice: number;
}

function alineaEm($pos: ResolvedPos): NaAlinea | null {
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type.name === "alinea") {
      return {
        posBloco: $pos.before(d - 1),
        bloco: $pos.node(d - 1),
        alinea: $pos.node(d),
        indice: $pos.index(d - 1),
      };
    }
  }
  return null;
}

// O cursor (ou a seleção inteira) está numa linha de alínea.
export function naAlinea(state: EditorState): boolean {
  const { $from, $to } = state.selection;
  const de = alineaEm($from);
  return de !== null && $to.parent === $from.parent;
}

// Posição do começo da linha `indice` dentro do bloco que começa em `posBloco`.
function inicioDaLinha(bloco: NoPM, posBloco: number, indice: number): number {
  let pos = posBloco + 1;
  for (let i = 0; i < indice; i++) pos += bloco.child(i).nodeSize;
  return pos;
}

// --- O botão "Alíneas" ---------------------------------------------------------

// Dentro de alíneas: o bloco inteiro volta a parágrafos, um por linha, com o
// cursor na linha em que estava. Fora: os parágrafos da seleção (só
// parágrafos, vizinhos na mesma seção) viram um bloco de alíneas, um item por
// parágrafo. Com o cursor num parágrafo vazio, é um bloco de um item vazio.
export function alternarAlineas(state: EditorState, dispatch?: Despachar): boolean {
  const { schema } = state;
  const { $from, $to } = state.selection;

  const dentro = alineaEm($from);
  if (dentro) {
    const { posBloco, bloco, indice } = dentro;
    const paragrafos: NoPM[] = [];
    bloco.forEach((linha) => paragrafos.push(schema.nodes.paragraph.create(null, linha.content)));
    if (dispatch) {
      const deslocamento = $from.pos - inicioDaLinha(bloco, posBloco, indice);
      const tr = state.tr.replaceWith(posBloco, posBloco + bloco.nodeSize, paragrafos);
      let pos = posBloco;
      for (let i = 0; i < indice; i++) pos += paragrafos[i].nodeSize;
      tr.setSelection(TextSelection.create(tr.doc, pos + deslocamento));
      dispatch(tr.scrollIntoView());
    }
    return true;
  }

  // Os blocos da seleção, filhos do mesmo pai (a seção).
  if ($from.depth < 1 || $from.parent.type.name !== "paragraph") return false;
  const profundidade = $from.depth - 1;
  if ($to.depth - 1 !== profundidade || $to.node(profundidade) !== $from.node(profundidade)) {
    return false;
  }
  const pai = $from.node(profundidade);
  const primeiro = $from.index(profundidade);
  const ultimo = $to.index(profundidade);
  const linhas: NoPM[] = [];
  for (let i = primeiro; i <= ultimo; i++) {
    const filho = pai.child(i);
    if (filho.type.name !== "paragraph") return false;
    linhas.push(schema.nodes.alinea.create({ subalinea: false }, filho.content));
  }
  if (dispatch) {
    const inicio = $from.before($from.depth);
    const fim = $to.after($to.depth);
    const deslocamento = $from.parentOffset;
    const bloco = schema.nodes.alineas.create(null, linhas);
    const tr = state.tr.replaceWith(inicio, fim, bloco);
    // Dentro do bloco (+1) e da primeira linha (+1).
    tr.setSelection(TextSelection.create(tr.doc, inicio + 2 + deslocamento));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

// --- Teclado ---------------------------------------------------------------------

// Enter: com texto, parte a linha e cria a próxima, no mesmo nível (alínea ou
// subalínea). Numa subalínea vazia, ela volta a alínea; numa alínea vazia, sai
// das alíneas: a linha vira um parágrafo depois do bloco (ou no meio dele,
// partindo-o em dois).
export function enterNaAlinea(state: EditorState, dispatch?: Despachar): boolean {
  const { $from, empty } = state.selection;
  const dentro = alineaEm($from);
  if (!dentro) return false;
  const { alinea } = dentro;

  if (empty && alinea.content.size === 0) {
    if (alinea.attrs.subalinea) return mudarSubalinea(state, dispatch, false);
    return sairDasAlineas(state, dispatch, dentro);
  }

  if (dispatch) {
    const tr = state.tr;
    if (!empty) tr.deleteSelection();
    const pos = tr.selection.$from.pos;
    tr.split(pos, 1, [{ type: alinea.type, attrs: { subalinea: alinea.attrs.subalinea } }]);
    dispatch(tr.scrollIntoView());
  }
  return true;
}

function sairDasAlineas(state: EditorState, dispatch: Despachar, dentro: NaAlinea): boolean {
  const { posBloco, bloco, indice } = dentro;
  const { schema } = state;
  if (dispatch) {
    const antes: NoPM[] = [];
    const depois: NoPM[] = [];
    bloco.forEach((linha, _, i) => {
      if (i < indice) antes.push(linha);
      else if (i > indice) depois.push(linha);
    });
    const novos: NoPM[] = [];
    if (antes.length) novos.push(schema.nodes.alineas.create(null, antes));
    const paragrafo = schema.nodes.paragraph.create();
    novos.push(paragrafo);
    if (depois.length) novos.push(schema.nodes.alineas.create(null, depois));
    const tr = state.tr.replaceWith(posBloco, posBloco + bloco.nodeSize, novos);
    const posParagrafo = posBloco + (antes.length ? novos[0].nodeSize : 0);
    tr.setSelection(TextSelection.create(tr.doc, posParagrafo + 1));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

function mudarSubalinea(state: EditorState, dispatch: Despachar, valor: boolean): boolean {
  const dentro = alineaEm(state.selection.$from);
  if (!dentro) return false;
  if (dispatch) {
    const pos = inicioDaLinha(dentro.bloco, dentro.posBloco, dentro.indice);
    dispatch(state.tr.setNodeMarkup(pos, undefined, { ...dentro.alinea.attrs, subalinea: valor }));
  }
  return true;
}

// Tab: a alínea vira subalínea da anterior. A primeira linha não tem
// anterior, e a subalínea já está no último nível (a norma não prevê
// subalínea de subalínea): nada muda, mas a tecla é consumida, para o foco
// não sair do editor no meio da digitação.
export function tabNaAlinea(state: EditorState, dispatch?: Despachar): boolean {
  const dentro = alineaEm(state.selection.$from);
  if (!dentro) return false;
  if (dentro.indice === 0 || dentro.alinea.attrs.subalinea) return true;
  return mudarSubalinea(state, dispatch, true);
}

// Shift+Tab: a subalínea volta a alínea. Numa alínea, nada (e a tecla é
// consumida, pelo mesmo motivo do Tab).
export function shiftTabNaAlinea(state: EditorState, dispatch?: Despachar): boolean {
  const dentro = alineaEm(state.selection.$from);
  if (!dentro) return false;
  if (!dentro.alinea.attrs.subalinea) return true;
  return mudarSubalinea(state, dispatch, false);
}

// Backspace no começo da linha: a subalínea volta a alínea; a primeira linha
// do bloco sai dele como parágrafo, antes do bloco. Nas outras, o padrão do
// ProseMirror junta a linha com a anterior.
export function backspaceNaAlinea(state: EditorState, dispatch?: Despachar): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) return false;
  const dentro = alineaEm($from);
  if (!dentro) return false;
  if (dentro.alinea.attrs.subalinea) return mudarSubalinea(state, dispatch, false);
  if (dentro.indice !== 0) return false;

  const { posBloco, bloco, alinea } = dentro;
  if (dispatch) {
    const { schema } = state;
    const paragrafo = schema.nodes.paragraph.create(null, alinea.content);
    const resto: NoPM[] = [];
    bloco.forEach((linha, _, i) => {
      if (i > 0) resto.push(linha);
    });
    const novos = [paragrafo, ...(resto.length ? [schema.nodes.alineas.create(null, resto)] : [])];
    const tr = state.tr.replaceWith(posBloco, posBloco + bloco.nodeSize, novos);
    tr.setSelection(TextSelection.create(tr.doc, posBloco + 1));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

// --- Marcação na tela ----------------------------------------------------------

export interface MarcadorNaTela {
  // Onde o texto da linha começa: a marcação fica logo antes.
  posicao: number;
  marcador: string;
  subalinea: boolean;
}

// As marcações de todas as linhas de alínea do documento, para a tela as
// desenhar como texto (e o leitor de tela as ler: a letra feita por contador
// CSS não chega à árvore de acessibilidade do Chrome, visto em 29/11/2026).
// Só desce por onde pode haver alínea: não abre parágrafos, tabelas nem átomos.
export function marcadoresNaTela(doc: NoPM): MarcadorNaTela[] {
  const saida: MarcadorNaTela[] = [];
  doc.descendants((no, pos) => {
    if (no.type.name !== "alineas")
      return !no.isTextblock && !no.isAtom && no.type.name !== "tabela";
    const subalineas: boolean[] = [];
    no.forEach((linha) => subalineas.push(linha.attrs.subalinea === true));
    const marcadores = marcadoresDasLinhas(subalineas);
    no.forEach((_, deslocamento, indice) => {
      saida.push({
        // Dentro do bloco (+1), o começo da linha, e dentro dela (+1).
        posicao: pos + 1 + deslocamento + 1,
        marcador: marcadores[indice],
        subalinea: marcadores[indice] === MARCADOR_SUBALINEA,
      });
    });
    return false;
  });
  return saida;
}
