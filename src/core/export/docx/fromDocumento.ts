import {
  AlignmentType,
  HeadingLevel,
  type Document,
  type FileChild,
  PageBreak,
  Paragraph,
  TextRun,
} from "docx";

import { gerarListaDeAbreviaturas } from "../../document/elements/abreviaturas";
import { gerarAnexos } from "../../document/elements/anexos";
import { gerarApendices } from "../../document/elements/apendices";
import { gerarListaDeFiguras, gerarListaDeTabelas } from "../../document/elements/listas";
import { gerarListaReferencias } from "../../document/elements/referencias";
import {
  gerarSumarioCompleto,
  textoItemSumario,
  type ItemSumario,
} from "../../document/elements/sumario";
import { trechosDaCitacaoLonga, trechosDoInline } from "../../document/elements/trechos";
import { numerarFiguras, numerarSecoes, numerarTabelas } from "../../document/numbering";
import { semVaziosNasPontas } from "../../document/vaziosNasPontas";
import {
  elementosDaParte,
  type ElementoDocumento,
  type ParteDocumento,
} from "../../document/order";
import type {
  Documento,
  FonteTrabalho,
  NoCitacaoLonga,
  NoNumeravel,
  NoParagrafo,
  Secao,
} from "../../document/types";
import type { Referencia } from "../../references/types";
import { paragrafosAlineas } from "./alineas";
import { ABNT, entrelinha, fonteDocx } from "./constants";
import { paragrafoImagem, type ImagensDoDocumento } from "./media";
import { paragrafoFonte, paragrafoLegenda } from "./legenda";
import { criarNotasDeRodape, type NotasDeRodape } from "./notas";
import { paragrafoFormula } from "./formula";
import { runsDeTrechos } from "./trechos";
import { montarDocumento } from "./index";
import { blocoListaDeAbreviaturas, blocoListaDeFiguras, blocoListaDeTabelas } from "./listas";
import { blocosDeAnexos, blocosDeApendices, blocosDeReferencias } from "./posTextuais";
import {
  comQuebrasEntreBlocos,
  montarCapa,
  montarFolhaDeAprovacao,
  montarFolhaDeRosto,
  paragrafosAbstract,
  paragrafosAgradecimentos,
  paragrafosDedicatoria,
  paragrafosEpigrafe,
  paragrafosResumo,
} from "./preTextuais";
import { tabelaDocx } from "./table";
import { blocoSumario } from "./toc";

// Liga o exportador ao `Documento` canônico de verdade (passo 1.4.2) — não
// mais ao JSON de teste da PoC. Corpo desde 1.4.2, resumo/abstract desde
// 3.5.2 (`preTextuais.ts`). Capa ainda é placeholder em `sections.ts` (ver
// comentário lá e docs/porte-poc.md): depende de layout próprio que ainda
// não foi ligado.
//
// `NoConteudo` cobre `paragraph` (desde 1.3.3), `citacao_longa` (desde
// 3.4.1, estilo nomeado `CitacaoLonga` desde 3.4.2), `figura`/`tabela`
// (desde 3.6.3) e `formula` (desde 3.6.5) — ver src/core/document/types.ts e
// docx/styles.ts. Lista entra aqui na mesma hora em que ganha nó no editor
// (docs/schema-tiptap.md §7) — não antes.
//
// **Figura com imagem desde o passo 6.1.2** (`media.ts`): as imagens chegam
// já carregadas em `imagens`, e a figura sem imagem, ou cuja imagem não
// chegou, sai com o espaço reservado. **Tabela com a grade desde o 6.1.3**
// (`table.ts`, traços pelas normas de apresentação tabular do IBGE). A
// legenda numerada (campo `SEQ`, `legenda.ts`) é porte da PoC.
//
// **Negrito, itálico e citações desde o passo 4B.2.** O inline passa por
// `trechosDoInline()`/`trechosDaCitacaoLonga()` (`document/elements/
// trechos.ts`), que devolvem o texto com as marcas do aluno, as aspas da
// citação direta e a chamada autor-data, pela mesma função que a tela usa.
// Antes disso este arquivo juntava o texto e descartava toda marca.
//
// Devolve o `Document` (docx), não empacotado — mesmo motivo de
// `montarDocumento()` em `index.ts`: quem chama escolhe `Packer.toBuffer()`
// (Node) ou `Packer.toBlob()` (navegador, passo 1.4.4).

const NIVEL_PARA_HEADING = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
] as const;

// O indicativo numérico é DERIVADO, nunca digitado (§2 de
// docs/schema-tiptap.md): `Secao.titulo` guarda "Metodologia", e "2.1
// Metodologia" só existe na saída. Quem deriva é `numerarSecoes()` (3.2.1),
// a mesma função do painel de seções e do sumário — e quem monta a string é
// `textoItemSumario()` (3.6.1), pelo mesmo motivo.
//
// **A grafia daqui é a grafia do sumário.** O campo `TOC` (`toc.ts`, passo
// 3.6.2) não remonta título nenhum: o Word copia o texto destes parágrafos
// para dentro da entrada. Se o indicativo faltar aqui, falta lá — e a NBR
// 6027 pede que o sumário reproduza os títulos como aparecem no texto. Era
// o que `docs/porte-poc.md` registrava como pendente ("até lá, títulos de
// seção no exportador continuam sem indicativo numérico").
//
// **NBR 14724:2024 §5.2.2 (passo 6.1.5).** Duas regras do mesmo item moram no
// parágrafo, não no estilo:
//
// - A seção primária "deve começar em nova página" (trabalho só no anverso).
//   `pageBreakBefore` em toda seção de nível 1, menos a primeira, que já abre a
//   seção OOXML numa página nova. É o que `poc/docx/gerar.js` fazia e o porte
//   tinha perdido.
// - Título de mais de uma linha: "a partir da segunda linha, alinhados abaixo
//   da primeira letra da primeira palavra do título". Recuo deslocado com a
//   largura do indicativo e do espaço que o separa, que muda de título para
//   título ("1 " ou "2.3.1 ").
function paragrafoTitulo(
  secao: Secao,
  numero: string | null,
  abrePagina: boolean,
  fonte: FonteTrabalho | undefined,
): Paragraph {
  const recuo = numero === null ? 0 : larguraIndicativo(numero, fonte);
  return new Paragraph({
    text: textoItemSumario({ numero, titulo: secao.titulo }),
    heading: NIVEL_PARA_HEADING[secao.nivel - 1],
    pageBreakBefore: abrePagina,
    ...(recuo > 0 ? { indent: { left: recuo, hanging: recuo } } : {}),
  });
}

// Largura, em twips, do indicativo mais o espaço que o separa do título
// ("2.3.1 "). O indicativo só tem algarismos e pontos (`numerarSecoes()`). A
// caixa alta do nível 1 não muda algarismo nem ponto, e nas duas fontes as
// larguras são as mesmas em normal, negrito e itálico. Em milésimos de eme,
// das tabelas de métrica das fontes:
// - Times New Roman: algarismo 500, ponto e espaço 250 (120 e 60 twips em 12 pt);
// - Arial: algarismo 556, ponto e espaço 278.
const METRICA_INDICATIVO: Record<FonteTrabalho, { algarismo: number; ponto: number }> = {
  times: { algarismo: 500, ponto: 250 },
  arial: { algarismo: 556, ponto: 278 },
};

export function larguraIndicativo(numero: string, fonte: FonteTrabalho = "times"): number {
  const eme = ABNT.tamanhoCorpo * 10; // meio-pontos -> twips
  const { algarismo, ponto } = METRICA_INDICATIVO[fonte];
  const larguraDe = (milesimos: number) => (eme * milesimos) / 1000;
  let largura = larguraDe(ponto); // o espaço separador, da largura do ponto
  for (const caractere of numero) largura += larguraDe(caractere === "." ? ponto : algarismo);
  return Math.round(largura);
}

// Placeholder honesto da figura sem imagem, igual ao de `poc/docx/gerar.js`.
// `keepNext` prende a moldura à linha de fonte que vem logo abaixo.
function molduraFigura(): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text: "[ espaço reservado para a imagem ]", italics: true })],
    alignment: AlignmentType.CENTER,
    spacing: { ...entrelinha(ABNT.espacamento1), before: 120, after: 120 },
    keepNext: true,
  });
}

// Fórmula: equação nativa do Word (OMML) desde o passo 6.1.4, em
// `docx/formula.ts`, que também registra o que a equação do Word não recebe.

// Legenda ACIMA do objeto e "Fonte:" abaixo, tanto em figura quanto em
// tabela — literal na NBR 14724:2024 §5.8 ("deve ser PRECEDIDO por sua palavra
// designativa... IMEDIATAMENTE APÓS a ilustração, deve ser indicada a fonte
// consultada"). Era convenção não conferida até 18/09/2026; ver o cabeçalho de
// `src/core/document/elements/legenda.ts`.
//
// `numero` vem de `numerarFiguras()`/`numerarTabelas()` (3.6.3) — a mesma
// dupla que a tela usa. Ele não é escrito como texto: entra como resultado em
// cache do campo `SEQ` (ver `docx/legenda.ts`), que é o que faz a lista de
// figuras/tabelas sair com o número na primeira atualização de campos do
// Word.
function blocosNumeravel(
  no: NoNumeravel,
  numero: number,
  imagens: ImagensDoDocumento,
  references: readonly Referencia[],
): FileChild[] {
  let objeto: FileChild[];
  if (no.type === "tabela") {
    const tabela = tabelaDocx(no, references);
    objeto = tabela ? [tabela] : [];
  } else {
    const imagem = no.imagem ? imagens.get(no.imagem) : undefined;
    objeto = [imagem ? paragrafoImagem(imagem, no) : molduraFigura()];
  }
  return [paragrafoLegenda(no, numero), ...objeto, ...paragrafoFonte(no)];
}

// Recebe só os blocos que carregam inline direto. Figura e tabela ficam de
// fora pelo tipo, não por um `if` aqui dentro: elas não têm `content`, e
// tratá-las neste mesmo caminho seria exportá-las como parágrafo vazio.
function paragrafoCorpo(
  no: NoParagrafo | NoCitacaoLonga,
  references: readonly Referencia[],
  notas: NotasDeRodape,
): Paragraph {
  if (no.type === "citacao_longa") {
    // Estilo nomeado carrega recuo/fonte/espaçamento sozinho (styles.ts) —
    // nada repetido aqui. O parágrafo comum abaixo, idem, com `Corpo`
    // (6.1.1).
    return new Paragraph({
      children: runsDeTrechos(trechosDaCitacaoLonga(no, references), notas),
      style: "CitacaoLonga",
    });
  }

  return new Paragraph({
    children: runsDeTrechos(trechosDoInline(no.content, references), notas),
    style: "Corpo",
  });
}

// Um gerador por elemento da ordem canônica (src/core/document/order.ts).
// **A ordem do `.docx` sai da constante, não daqui**: este `Record` diz COMO
// montar cada elemento, nunca QUANDO — quem percorre é `blocosDaParte()`,
// seguindo `ORDEM_CANONICA`. Trocar duas linhas de lugar aqui não muda o
// arquivo gerado; trocar em `order.ts` muda.
//
// Cada gerador devolve blocos (`FileChild[][]`), não um array achatado: é
// quem compõe a parte que decide a quebra de página entre um bloco e o
// seguinte. Bloco vazio significa "este elemento não sai" — a decisão fica
// com o gerador do elemento (resumo sem texto, dedicatória desligada,
// nenhum apêndice cadastrado), nunca duplicada aqui.
// O corpo: títulos numerados e o conteúdo de cada seção, na ordem de
// `Secao.ordem`. Era o miolo de `fromDocumento()` até este passo; virou função
// própria para entrar no `Record` abaixo como mais um elemento da ordem
// canônica, em vez de ser o caso especial que todos os outros contornam.
function paragrafosDoCorpo(
  documento: Documento,
  imagens: ImagensDoDocumento,
  notas: NotasDeRodape,
): FileChild[] {
  const secoesEmOrdem = [...documento.sections].sort((a, b) => a.ordem - b.ordem);
  const numeracao = numerarSecoes(documento.sections);

  // Contagem contínua no documento inteiro, derivada da ordem de leitura —
  // as MESMAS funções que o editor usa na tela (3.6.3), para o número da
  // legenda no `.docx` não poder divergir do que a pessoa viu ao escrever.
  const figuras = numerarFiguras(documento.sections);
  const tabelas = numerarTabelas(documento.sections);

  const corpo: FileChild[] = [];
  for (const secao of secoesEmOrdem) {
    // `?? null` pelo mesmo motivo de `gerarSumario()`: o `Map` é indexado
    // por `id`, e uma seção ausente dele sai sem indicativo em vez de com
    // `undefined` no meio do título.
    const abrePagina = secao.nivel === 1 && secao !== secoesEmOrdem[0];
    corpo.push(
      paragrafoTitulo(
        secao,
        numeracao.get(secao.id) ?? null,
        abrePagina,
        documento.metadados.fonte,
      ),
    );
    // Sem o parágrafo vazio que o editor deixa em toda seção: exportado, ele
    // dobrava o espaço entre um título e o subtítulo logo abaixo.
    for (const no of semVaziosNasPontas(secao.content)) {
      if (no.type === "figura" || no.type === "tabela") {
        // `?? 0` nunca acontece com um documento consistente: os dois `Map`
        // são construídos percorrendo estas mesmas seções. Um nó ausente
        // deles significaria id repetido — e o número sai errado, não
        // `undefined` no meio da legenda.
        const numero = (no.type === "figura" ? figuras : tabelas).get(no.id) ?? 0;
        corpo.push(...blocosNumeravel(no, numero, imagens, documento.references));
      } else if (no.type === "formula") {
        corpo.push(paragrafoFormula(no));
      } else if (no.type === "alineas") {
        corpo.push(...paragrafosAlineas(no, documento.references, notas));
      } else {
        corpo.push(paragrafoCorpo(no, documento.references, notas));
      }
    }
  }

  return corpo;
}

// `notas` recolhe as notas de rodapé de quem tem texto corrido (corpo,
// apêndices, anexos) para o `Document` as receber no fim (passo 6.1.3c).
type GeradorDeBlocos = (
  documento: Documento,
  imagens: ImagensDoDocumento,
  notas: NotasDeRodape,
) => FileChild[][];

function blocoUnico(paragrafos: FileChild[]): FileChild[][] {
  return paragrafos.length > 0 ? [paragrafos] : [];
}

// As entradas do sumário (6027 §5.2): as seções e, depois delas, os
// pós-textuais que o `.docx` de fato escreve. `temReferencias` segue a regra
// de `blocosDeReferencias()`: sem referência nenhuma, não há "REFERÊNCIAS".
function entradasDoSumario(documento: Documento): ItemSumario[] {
  return gerarSumarioCompleto(documento.sections, {
    temReferencias: gerarListaReferencias(documento.references) !== null,
    apendices: gerarApendices(documento.apendices),
    anexos: gerarAnexos(documento.anexos),
  });
}

const GERADORES: Record<ElementoDocumento, GeradorDeBlocos> = {
  capa: (documento) => blocoUnico(montarCapa(documento.metadados)),
  folhaDeRosto: (documento) => blocoUnico(montarFolhaDeRosto(documento.metadados)),
  folhaDeAprovacao: (documento) => blocoUnico(montarFolhaDeAprovacao(documento.metadados)),
  dedicatoria: (documento) => blocoUnico(paragrafosDedicatoria(documento.metadados)),
  agradecimentos: (documento) => blocoUnico(paragrafosAgradecimentos(documento.metadados)),
  epigrafe: (documento) => blocoUnico(paragrafosEpigrafe(documento.metadados)),
  resumo: (documento) => blocoUnico(paragrafosResumo(documento.metadados)),
  abstract: (documento) => blocoUnico(paragrafosAbstract(documento.metadados)),
  listaDeFiguras: (documento) =>
    blocoUnico(blocoListaDeFiguras(gerarListaDeFiguras(documento.sections))),
  listaDeTabelas: (documento) =>
    blocoUnico(blocoListaDeTabelas(gerarListaDeTabelas(documento.sections))),
  listaDeAbreviaturas: (documento) =>
    blocoUnico(
      blocoListaDeAbreviaturas(gerarListaDeAbreviaturas(documento.metadados, documento.sections)),
    ),
  sumario: (documento) => blocoUnico(blocoSumario(entradasDoSumario(documento))),
  corpo: (documento, imagens, notas) => blocoUnico(paragrafosDoCorpo(documento, imagens, notas)),
  referencias: blocosDeReferencias,
  apendices: (documento, _imagens, notas) => blocosDeApendices(documento, notas),
  anexos: (documento, _imagens, notas) => blocosDeAnexos(documento, notas),
};

function blocosDaParte(
  documento: Documento,
  parte: ParteDocumento,
  imagens: ImagensDoDocumento,
  notas: NotasDeRodape,
): FileChild[][] {
  return elementosDaParte(parte).flatMap((elemento) =>
    GERADORES[elemento](documento, imagens, notas),
  );
}

// `imagens`: as imagens das figuras, já carregadas por quem exporta
// (`carregarImagensDoDocumento`, `media.ts`). Sem elas, as figuras saem com
// o espaço reservado.
export function fromDocumento(
  documento: Documento,
  imagens: ImagensDoDocumento = new Map(),
): Document {
  const notas = criarNotasDeRodape();

  // Capa: um elemento só, numa seção OOXML só — sem quebra a compor.
  const capa = blocosDaParte(documento, "capa", imagens, notas).flat();

  // Pré-textuais: cada elemento em página própria (NBR 14724), com a quebra
  // ENTRE os blocos e nunca antes do primeiro — a seção OOXML já começa numa
  // página nova.
  const preTextuais = comQuebrasEntreBlocos(blocosDaParte(documento, "preTextual", imagens, notas));

  // Textual e pós-textual dividem a mesma seção OOXML (mesma paginação,
  // contínua e exibida), mas o pós-textual começa em página nova: a quebra vem
  // ANTES de cada bloco, inclusive do primeiro, porque ele segue o corpo
  // dentro da mesma seção em vez de abrir uma.
  const posTextuais = blocosDaParte(documento, "posTextual", imagens, notas).flatMap((bloco) => [
    new Paragraph({ children: [new PageBreak()] }),
    ...bloco,
  ]);

  const corpo = [...blocosDaParte(documento, "textual", imagens, notas).flat(), ...posTextuais];

  return montarDocumento({
    capa,
    corpo,
    preTextuais,
    notas: notas.conteudo,
    fonte: fonteDocx(documento.metadados.fonte),
  });
}
