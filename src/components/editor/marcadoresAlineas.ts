import { Extension } from "@tiptap/core";
import type { Node as NoPM } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import { marcadoresNaTela } from "@/core/editor/alineas";

// "a)", "b)" e o travessão das alíneas na tela (Fase 10). Decorações, como as
// chamadas de citação (`chamadas.ts`): texto que se vê e que o leitor de tela
// lê, mas que não é do documento. O aluno não o digita nem o apaga, e ele não
// vai para o JSON gravado.
//
// Até 29/11/2026 a letra vinha de um contador CSS (`counter(alinea,
// lower-alpha)` no `::before`), e a árvore de acessibilidade do Chrome não a
// expunha: o leitor de tela lia "levantar os dados;" sem o "a)". Agora a
// marcação é texto, e vem de `marcadorDaAlinea()`, a mesma função da prévia e
// dos exportadores.
//
// Fica em `src/components/` porque cria elementos do DOM; onde vai cada
// marcação e qual é ela, decide `marcadoresNaTela()` (src/core/editor/alineas.ts).

const chave = new PluginKey<DecorationSet>("marcadoresAlineas");

export const MarcadoresAlineas = Extension.create({
  name: "marcadoresAlineas",

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: chave,
        state: {
          init: (_, estado) => decorar(estado.doc),
          apply: (tr, anterior) => (tr.docChanged ? decorar(tr.doc) : anterior),
        },
        props: {
          decorations: (estado) => chave.getState(estado),
        },
      }),
    ];
  },
});

function decorar(doc: NoPM): DecorationSet {
  return DecorationSet.create(
    doc,
    marcadoresNaTela(doc).map(({ posicao, marcador, subalinea }) =>
      Decoration.widget(
        posicao,
        () => {
          const elemento = document.createElement("span");
          elemento.className = subalinea
            ? "alinea-marcador alinea-marcador-sub"
            : "alinea-marcador";
          elemento.contentEditable = "false";
          // O espaço depois da marcação é para o leitor de tela e para quem
          // copia da tela: a posição na folha vem do CSS.
          elemento.textContent = `${marcador} `;
          return elemento;
        },
        // `side: -1`: o cursor no começo da linha fica depois da marcação.
        // `key` com o texto: o elemento é reaproveitado enquanto a letra não
        // muda.
        { side: -1, key: `alinea:${marcador}:${subalinea}`, ignoreSelection: true },
      ),
    ),
  );
}
