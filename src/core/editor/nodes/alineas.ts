import { mergeAttributes, Node } from "@tiptap/core";

import { backspaceNaAlinea, enterNaAlinea, shiftTabNaAlinea, tabNaAlinea } from "../alineas";

// Nós `alineas` e `alinea` do editor (Fase 10, passo 10.2.2) — ver
// docs/schema-tiptap.md §4.4. O bloco tem uma ou mais linhas; cada linha é
// texto (inline, como o parágrafo, com citação e nota) e diz se é subalínea.
//
// **Sem marcação no texto.** "a)" e o travessão são decorações
// (`components/editor/marcadoresAlineas.ts`), calculadas por
// `marcadorDaAlinea()`: o aluno não os digita, e inserir um item no meio
// reletra os seguintes. É um `<ol>`, para o leitor de tela anunciar
// a lista e o número de itens.
export const Alineas = Node.create({
  name: "alineas",

  group: "block",

  content: "alinea+",

  parseHTML() {
    return [{ tag: "ol[data-alineas]" }];
  },

  renderHTML({ HTMLAttributes }) {
    // `role="list"` explícito: com `list-style: none`, o Safari tira do `<ol>`
    // o papel de lista, e o VoiceOver deixa de anunciá-la.
    return [
      "ol",
      mergeAttributes(HTMLAttributes, { "data-alineas": "", class: "alineas", role: "list" }),
      0,
    ];
  },
});

export const Alinea = Node.create({
  name: "alinea",

  content: "inline*",

  // Colar ou partir a linha mantém o nó (e o nível), em vez de o trocar por
  // um parágrafo.
  defining: true,

  addAttributes() {
    return {
      subalinea: {
        default: false,
        parseHTML: (element) => element.hasAttribute("data-subalinea"),
        renderHTML: (attributes) => (attributes.subalinea ? { "data-subalinea": "" } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "li", context: "alineas/" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["li", mergeAttributes(HTMLAttributes), 0];
  },

  // Cada comando devolve `false` fora de uma alínea, e o atalho segue para o
  // próximo dono da tecla (a tabela usa o Tab para andar entre células).
  addKeyboardShortcuts() {
    const com = (comando: typeof enterNaAlinea) => () =>
      comando(this.editor.state, (tr) => this.editor.view.dispatch(tr));
    return {
      Enter: com(enterNaAlinea),
      Tab: com(tabNaAlinea),
      "Shift-Tab": com(shiftTabNaAlinea),
      Backspace: com(backspaceNaAlinea),
    };
  },
});
