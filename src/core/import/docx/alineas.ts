import { alineasDasLinhas } from "../../document/elements/alineas";
import type { NoAlineas, NoInline, NoParagrafo } from "../../document/types";
import type { NoHtmlColado } from "../../editor/paste";
import type { BlocoLido } from "../latex/blocos";
import { CLASSE } from "./estilos";
import { paragrafosDe, type Notas } from "./texto";

// Alíneas na importação do `.docx` (Fase 10, passo 10.2.5). Dois caminhos:
//
// 1. **Pelo estilo.** O `.docx` do AURA marca a alínea com os estilos
//    `Alinea` e `Subalinea` (export/docx/styles.ts), e o mapa do mammoth os
//    transforma em `<ol class="aura-alineas">` com `<ul class="aura-subalineas">`
//    dentro do item (`estilos.ts`). Vale também para o item que o aluno
//    acrescentou no Word, que herda o estilo.
// 2. **Pelo texto**, no trabalho feito à mão: parágrafos seguidos começando
//    por "a) ", "b) "… (e, entre eles, por travessão) viram um bloco de
//    alíneas, e a marcação digitada sai. Só a partir de duas alíneas em
//    sequência, começando no "a)": um parágrafo solto que começa com "a)" não
//    é lista.
//
// Uma lista do Word sem esses estilos continua um parágrafo por item: o
// mammoth não diz se ela é de letras ou de números.

type Elemento = Extract<NoHtmlColado, { tipo: "elemento" }>;

const eItem = (no: NoHtmlColado): no is Elemento => no.tipo === "elemento" && no.tag === "li";

// `boolean`, e não `no is Elemento`: o predicado estreitaria o tipo também no
// ramo do "não", e quem chama perderia o elemento comum.
export function eBlocoDeAlineas(no: NoHtmlColado): boolean {
  return no.tipo === "elemento" && no.tag === "ol" && no.classe === CLASSE.alineas;
}

function inlineDe(no: Elemento, notas: Notas): NoInline[] {
  return paragrafosDe(no, notas).flatMap((paragrafo) => paragrafo.content ?? []);
}

export function alineasDoDocx(no: NoHtmlColado, notas: Notas): NoAlineas {
  if (no.tipo !== "elemento") return { type: "alineas", itens: [{}] };
  const linhas: { subalinea: boolean; content: NoInline[] | undefined }[] = [];
  for (const item of no.filhos.filter(eItem)) {
    const listasDeDentro = item.filhos.filter(
      (filho): filho is Elemento =>
        filho.tipo === "elemento" && (filho.tag === "ul" || filho.tag === "ol"),
    );
    const proprio = {
      ...item,
      filhos: item.filhos.filter((f) => !listasDeDentro.includes(f as Elemento)),
    };
    const content = inlineDe(proprio, notas);
    linhas.push({ subalinea: false, content: content.length > 0 ? content : undefined });
    for (const sub of listasDeDentro.flatMap((lista) => lista.filhos.filter(eItem))) {
      const conteudo = inlineDe(sub, notas);
      linhas.push({ subalinea: true, content: conteudo.length > 0 ? conteudo : undefined });
    }
  }
  return linhas.length > 0 ? alineasDasLinhas(linhas) : { type: "alineas", itens: [{}] };
}

// --- Digitadas à mão ---------------------------------------------------------

const ALINEA_DIGITADA = /^([a-z])\)\s+/;
const SUBALINEA_DIGITADA = /^[–—-]\s+/;

function textoInicial(paragrafo: NoParagrafo): string {
  const primeiro = paragrafo.content?.[0];
  return primeiro?.type === "text" ? primeiro.text : "";
}

// O parágrafo sem a marcação digitada no começo.
function semMarcacao(paragrafo: NoParagrafo, marcacao: RegExp): NoInline[] | undefined {
  const [primeiro, ...resto] = paragrafo.content ?? [];
  if (primeiro?.type !== "text") return paragrafo.content;
  const texto = primeiro.text.replace(marcacao, "");
  const content = texto ? [{ ...primeiro, text: texto }, ...resto] : resto;
  return content.length > 0 ? content : undefined;
}

// Troca, no conteúdo de uma seção ou de um apêndice, cada sequência de
// alíneas digitadas por um bloco de alíneas. Devolve quantos parágrafos
// viraram alínea ou subalínea, para o aviso.
export function alineasDigitadas(conteudo: BlocoLido[]): number {
  let convertidos = 0;
  for (let i = 0; i < conteudo.length; i++) {
    const linhas: { subalinea: boolean; content: NoInline[] | undefined }[] = [];
    let letra = 0;
    let j = i;
    for (; j < conteudo.length; j++) {
      const no = conteudo[j];
      if (no.type !== "paragraph") break;
      const texto = textoInicial(no);
      const alinea = ALINEA_DIGITADA.exec(texto);
      if (alinea && alinea[1] === String.fromCharCode(97 + letra)) {
        linhas.push({ subalinea: false, content: semMarcacao(no, ALINEA_DIGITADA) });
        letra++;
        continue;
      }
      if (letra > 0 && SUBALINEA_DIGITADA.test(texto)) {
        linhas.push({ subalinea: true, content: semMarcacao(no, SUBALINEA_DIGITADA) });
        continue;
      }
      break;
    }
    if (letra < 2) continue;
    conteudo.splice(i, j - i, alineasDasLinhas(linhas));
    convertidos += linhas.length;
  }
  return convertidos;
}
