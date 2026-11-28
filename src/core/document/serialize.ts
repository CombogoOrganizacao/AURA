import type { JSONContent } from "@tiptap/core";

import { lerAcrescimos, lerAtributosCitacao } from "../editor/marks/citation";
import { atributosNoEditor } from "../editor/nodes/citacaoNarrativa";
import { lerAtributosSugestao } from "../editor/marks/suggestion";
import { alineasDasLinhas, linhasDasAlineas } from "./elements/alineas";
import { normalizarMesclas } from "./elements/tabela";
import type {
  CelulaTabela,
  LinhaTabela,
  Marca,
  NivelSecao,
  NoConteudo,
  NoInline,
  NoTexto,
  Secao,
  TipoMarca,
} from "./types";

const TIPOS_MARCA: readonly TipoMarca[] = ["negrito", "italico", "citacao", "sugestao"];

function ehTipoMarca(valor: string): valor is TipoMarca {
  return (TIPOS_MARCA as readonly string[]).includes(valor);
}

// Costura entre a árvore do editor (TipTap/ProseMirror, aninhada — uma
// subseção é um nó `secao` dentro do conteúdo da seção-mãe, ver
// docs/aura-decisoes-e-pendencias.md §1.5) e o formato canônico (`Secao[]`
// plano, hierarquia expressa só por `nivel`, ver src/core/document/types.ts).
// É a emenda que docs/aura-decisoes-e-pendencias.md §1.15 chama de "maior
// risco remanescente" — por isso a Fase 1 existe para provar o round-trip.
//
// Escopo: só `sections` (o corpo). Metadados nunca passam por aqui — são
// campos de formulário, não nós do editor (docs/schema-tiptap.md §1).
// Apêndices e anexos (`ElementoPosTextual`) usam a mesma forma de conteúdo,
// mas são identificados por letra derivada da posição (passo 3.7.1), não por
// nível/ordem; ficam para quando a UI que os edita existir, não fazem parte
// deste passo.

// --- TipTap → canônico -------------------------------------------------------

// Achata a árvore aninhada de `secao` num array plano e ordenado, mantendo a
// hierarquia só em `nivel` — a mesma convenção que `validarDocumento()` já
// impõe sobre `Secao[]`. Uma subseção é um nó `secao` filho de outro `secao`;
// ao encontrá-la, ela vira o próximo item do array (nunca fica aninhada
// dentro de `content`), e qualquer conteúdo do pai que venha depois dela
// continua pertencendo ao pai — é o mesmo nó ProseMirror, só apareceu depois
// na ordem de leitura.
export function toDocumento(doc: JSONContent): Secao[] {
  const secoes: Secao[] = [];

  function processar(no: JSONContent): void {
    if (no.type !== "secao") {
      throw new Error(`Nó inesperado no topo do documento: "${no.type}" (esperava "secao")`);
    }

    const { id, nivel, titulo } = (no.attrs ?? {}) as {
      id?: string | null;
      nivel?: NivelSecao;
      titulo?: string;
    };
    if (!id) {
      throw new Error("Seção sem id — todo nó secao precisa de id ao ser criado");
    }

    const conteudo: NoConteudo[] = [];
    // Registrado já aqui, na posição correta do array (pré-ordem): o `push`
    // acontece antes de descer para os filhos, então uma subseção encontrada
    // no meio do laço abaixo entra logo em seguida, na ordem de leitura.
    secoes.push({
      id,
      ordem: secoes.length,
      nivel: nivel ?? 1,
      titulo: titulo ?? "",
      content: conteudo,
    });

    for (const filho of no.content ?? []) {
      if (filho.type === "secao") {
        processar(filho);
      } else {
        conteudo.push(paraNoConteudo(filho));
      }
    }
  }

  for (const no of doc.content ?? []) {
    processar(no);
  }

  return secoes;
}

function paraNoConteudo(no: JSONContent): NoConteudo {
  if (no.type === "paragraph") {
    const conteudo = (no.content ?? []).map(paraNoInline);
    return conteudo.length > 0 ? { type: "paragraph", content: conteudo } : { type: "paragraph" };
  }
  if (no.type === "citacao_longa") {
    const conteudo = (no.content ?? []).map(paraNoInline);
    const { refId, pagina } = (no.attrs ?? {}) as { refId?: string | null; pagina?: string };
    // Mesma regra da marca `citacao`: `true` fica no dado, `false` não, e
    // outro valor lança em vez de virar "não" em silêncio.
    const acrescimos = lerAcrescimos(no.attrs ?? {});
    if (!acrescimos) throw new Error("Citação longa com grifo ou tradução inválidos");
    return {
      type: "citacao_longa",
      refId: refId ?? null,
      pagina: pagina ?? "",
      ...acrescimos,
      ...(conteudo.length > 0 ? { content: conteudo } : {}),
    };
  }
  if (no.type === "figura") {
    const { id, legenda, fonte, imagem } = (no.attrs ?? {}) as {
      id?: string | null;
      legenda?: string;
      fonte?: string;
      imagem?: string | null;
    };
    // Mesma exigência que `secao` já faz: sem id não há como numerar a
    // figura nem apontar pra ela na lista de ilustrações (3.6.4). Quem cria
    // gera o id (`novaFigura()`), nunca o schema.
    if (!id) {
      throw new Error("Figura sem id — todo nó figura precisa de id ao ser criado");
    }
    return {
      type: "figura",
      id,
      legenda: legenda ?? "",
      fonte: fonte ?? "",
      imagem: imagem ?? null,
    };
  }
  if (no.type === "tabela") {
    const { id, legenda, fonte } = (no.attrs ?? {}) as {
      id?: string | null;
      legenda?: string;
      fonte?: string;
    };
    if (!id) {
      throw new Error("Tabela sem id — todo nó tabela precisa de id ao ser criado");
    }
    return {
      type: "tabela",
      id,
      legenda: legenda ?? "",
      fonte: fonte ?? "",
      // As mesclas saem coerentes mesmo se o editor deixou passar algo
      // (passo 8.5.4): a grade gravada é a que os exportadores leem.
      linhas: normalizarMesclas((no.content ?? []).map(paraLinhaTabela)),
    };
  }
  if (no.type === "formula") {
    // Sem exigir id, ao contrário de figura/tabela: a fórmula não é numerada
    // nem listada, então não há por que indexá-la (ver o cabeçalho de
    // `src/core/editor/nodes/formula.ts`). Fórmula sem `texto` é um nó
    // legítimo — é o estado de toda fórmula recém-inserida, antes de a
    // pessoa digitar o LaTeX.
    const { texto } = (no.attrs ?? {}) as { texto?: string };
    return { type: "formula", texto: texto ?? "" };
  }
  if (no.type === "alineas") {
    // Fase 10: no editor, uma linha por nó `alinea`, com `subalinea` no
    // atributo; no formato canônico, as subalíneas dentro do item
    // (`alineasDasLinhas()`). Bloco sem linha nenhuma não existe no schema
    // (`alinea+`); se chegar, é dado corrompido.
    const linhas = (no.content ?? []).map((filho) => {
      if (filho.type !== "alinea") {
        throw new Error(`Nó inesperado dentro de alíneas: "${filho.type}" (esperava "alinea")`);
      }
      const conteudo = (filho.content ?? []).map(paraNoInline);
      return {
        subalinea: (filho.attrs as { subalinea?: boolean } | undefined)?.subalinea === true,
        content: conteudo.length > 0 ? conteudo : undefined,
      };
    });
    if (linhas.length === 0) throw new Error("Alíneas sem nenhum item");
    return alineasDasLinhas(linhas);
  }
  throw new Error(`Nó de conteúdo ainda não suportado: "${no.type}"`);
}

// `linha_tabela`/`celula_tabela` (docs/schema-tiptap.md §4.7) não são membros
// de `NoConteudo`: existem só dentro de uma tabela, então viram campos
// aninhados de `NoTabela` em vez de blocos que uma seção poderia conter.
function paraLinhaTabela(no: JSONContent): LinhaTabela {
  if (no.type !== "linha_tabela") {
    throw new Error(`Nó inesperado dentro de tabela: "${no.type}" (esperava "linha_tabela")`);
  }
  return { celulas: (no.content ?? []).map(paraCelulaTabela) };
}

function paraCelulaTabela(no: JSONContent): CelulaTabela {
  if (no.type !== "celula_tabela") {
    throw new Error(`Nó inesperado dentro de linha: "${no.type}" (esperava "celula_tabela")`);
  }
  const { cabecalho, colspan, rowspan, coberta } = (no.attrs ?? {}) as {
    cabecalho?: boolean;
    colspan?: number;
    rowspan?: number;
    coberta?: boolean;
  };
  const conteudo = (no.content ?? []).map(paraNoTexto);
  // A mescla (passo 8.5.4) só vai para o dado quando existe: 1 e "não
  // coberta" são o padrão, e a tabela sem mescla continua com a forma de
  // antes.
  return {
    cabecalho: cabecalho === true,
    ...(conteudo.length > 0 ? { content: conteudo } : {}),
    ...(colspan && colspan > 1 ? { colspan } : {}),
    ...(rowspan && rowspan > 1 ? { rowspan } : {}),
    ...(coberta ? { coberta: true as const } : {}),
  };
}

// Parágrafo e citação longa aceitam nota de rodapé (passo 6.1.3c); a célula
// de tabela, não (ver `NoInline` em types.ts), e por isso chama
// `paraNoTexto()` direto, que recusa a nota como recusa qualquer nó fora da
// lista.
function paraNoInline(no: JSONContent): NoInline {
  if (no.type === "nota_rodape" || no.type === "formula_inline") {
    const { texto } = (no.attrs ?? {}) as { texto?: unknown };
    return { type: no.type, texto: typeof texto === "string" ? texto : "" };
  }
  if (no.type === "citacao_narrativa") {
    // Mesma política da marca `citacao`: sem `refId`, ou com atributo fora
    // de forma, lança, em vez de ligar a frase a uma referência adivinhada.
    const attrs = no.attrs ?? {};
    const { refId, pagina } = attrs as { refId?: unknown; pagina?: unknown };
    const acrescimos = lerAcrescimos(attrs);
    const paginaValida = pagina === null || pagina === undefined || typeof pagina === "string";
    if (typeof refId !== "string" || refId === "" || !paginaValida || !acrescimos) {
      throw new Error("Citação com o autor na frase com atributos inválidos");
    }
    return {
      type: "citacao_narrativa",
      refId,
      pagina: typeof pagina === "string" ? pagina : null,
      ...acrescimos,
    };
  }
  return paraNoTexto(no);
}

function paraNoTexto(no: JSONContent): NoTexto {
  if (no.type !== "text" || typeof no.text !== "string") {
    throw new Error(`Nó inline ainda não suportado dentro de parágrafo: "${no.type}"`);
  }
  const marks = paraMarcas(no.marks);
  return marks.length > 0
    ? { type: "text", text: no.text, marks }
    : { type: "text", text: no.text };
}

function paraMarcas(marks: JSONContent["marks"]): Marca[] {
  return (marks ?? []).map((marca) => {
    if (!ehTipoMarca(marca.type)) {
      throw new Error(`Marca ainda não suportada: "${marca.type}"`);
    }
    if (marca.type === "sugestao") {
      // Mesma política da citação: um estado consertado em silêncio poderia
      // dar por aceita uma sugestão que o aluno nunca aceitou.
      const attrs = lerAtributosSugestao(marca.attrs);
      if (!attrs) throw new Error("Marca de sugestão com atributos inválidos");
      return { type: "sugestao", attrs };
    }
    if (marca.type !== "citacao") return { type: marca.type };

    // Citação com atributo fora de forma lança em vez de cair para um
    // padrão — mesma política da união fechada: uma ligação consertada em
    // silêncio apontaria para a referência errada com cara de certa.
    const attrs = lerAtributosCitacao(marca.attrs);
    if (!attrs) throw new Error("Marca de citação com atributos inválidos");
    return { type: "citacao", attrs };
  });
}

// --- Canônico → TipTap -------------------------------------------------------

// Reconstrói a árvore aninhada a partir do array plano, empilhando o último
// nó aberto de cada nível — o mesmo algoritmo de "lista com nível vira
// árvore" usado por qualquer sumário. `sections` precisa já respeitar as
// regras de `validarDocumento()` (primeira seção nível 1, sem pular nível);
// esta função não valida de novo, só monta.
export function fromDocumento(sections: Secao[]): JSONContent {
  const raiz: JSONContent = { type: "doc", content: [] };
  const pilha: { nivel: NivelSecao; no: JSONContent }[] = [];

  for (const secao of sections) {
    const no: JSONContent = {
      type: "secao",
      attrs: { id: secao.id, nivel: secao.nivel, titulo: secao.titulo },
      content: secao.content.map(deNoConteudo),
    };

    while (pilha.length > 0 && pilha[pilha.length - 1].nivel >= secao.nivel) {
      pilha.pop();
    }

    const pai = pilha.length > 0 ? pilha[pilha.length - 1].no : undefined;
    (pai ?? raiz).content!.push(no);

    pilha.push({ nivel: secao.nivel, no });
  }

  return raiz;
}

// Texto+marca compartilhado por todo `NoConteudo` que carrega inline
// diretamente (`paragrafo`, `citacao_longa`) — extraído aqui pra
// `deNoConteudo` não repetir o mesmo mapeamento de marca por tipo de bloco.
function deConteudoInline(content: NoInline[] | undefined): JSONContent[] | undefined {
  if (!content || content.length === 0) return undefined;
  return content.map((texto) => {
    if (texto.type === "text") return deNoTexto(texto);
    if (texto.type === "citacao_narrativa") {
      return { type: texto.type, attrs: { ...atributosNoEditor(texto) } };
    }
    return { type: texto.type, attrs: { texto: texto.texto } };
  });
}

function deNoTexto(texto: NoTexto): JSONContent {
  return {
    type: "text",
    text: texto.text,
    ...(texto.marks && texto.marks.length > 0
      ? {
          marks: texto.marks.map((marca) =>
            "attrs" in marca
              ? { type: marca.type, attrs: { ...marca.attrs } }
              : { type: marca.type },
          ),
        }
      : {}),
  };
}

// Exportada (passo 3.6.3) para a toolbar inserir uma figura/tabela/fórmula
// nova sem escrever um segundo literal com a forma do nó: `novaFigura()`
// produz o nó canônico, esta função o converte pro JSON do TipTap, e é a
// MESMA conversão que o round-trip usa — uma divergência entre as duas seria
// impossível.
export function deNoConteudo(no: NoConteudo): JSONContent {
  if (no.type === "figura") {
    // Atômico — `content` nenhum, nem vazio: o nó do editor é `atom: true`
    // (src/core/editor/nodes/figure.ts) e tudo o que ele carrega é atributo.
    return {
      type: "figura",
      attrs: { id: no.id, legenda: no.legenda, fonte: no.fonte, imagem: no.imagem },
    };
  }

  if (no.type === "tabela") {
    return {
      type: "tabela",
      attrs: { id: no.id, legenda: no.legenda, fonte: no.fonte },
      content: normalizarMesclas(no.linhas).map(deLinhaTabela),
    };
  }

  if (no.type === "formula") {
    // Atômico como `figura`: um atributo só, nenhum `content`.
    return { type: "formula", attrs: { texto: no.texto } };
  }

  if (no.type === "alineas") {
    return {
      type: "alineas",
      content: linhasDasAlineas(no).map((linha) => {
        const inline = deConteudoInline(linha.content);
        return {
          type: "alinea",
          attrs: { subalinea: linha.subalinea },
          ...(inline ? { content: inline } : {}),
        };
      }),
    };
  }

  const conteudo = deConteudoInline(no.content);

  if (no.type === "citacao_longa") {
    return {
      type: "citacao_longa",
      attrs: {
        refId: no.refId,
        pagina: no.pagina,
        grifoNosso: no.grifoNosso === true,
        traducaoNossa: no.traducaoNossa === true,
      },
      ...(conteudo ? { content: conteudo } : {}),
    };
  }

  return conteudo ? { type: "paragraph", content: conteudo } : { type: "paragraph" };
}

function deLinhaTabela(linha: LinhaTabela): JSONContent {
  return { type: "linha_tabela", content: linha.celulas.map(deCelulaTabela) };
}

function deCelulaTabela(celula: CelulaTabela): JSONContent {
  const conteudo = deConteudoInline(celula.content);
  return {
    type: "celula_tabela",
    // Só o que difere do padrão do nó (1, 1, não coberta).
    attrs: {
      cabecalho: celula.cabecalho,
      ...(celula.colspan ? { colspan: celula.colspan } : {}),
      ...(celula.rowspan ? { rowspan: celula.rowspan } : {}),
      ...(celula.coberta ? { coberta: true } : {}),
    },
    ...(conteudo ? { content: conteudo } : {}),
  };
}
