import type { Documento } from "../document/types";

// O trabalho como vai para a nuvem (passo 9.3, docs/to-do-nuvem.md): JSON em
// gzip, dividido em partes que cabem num registro do Firestore.
//
// **Ler nunca devolve um trabalho pela metade.** Parte que falta, conteúdo
// corrompido ou de outro trabalho é erro. Um documento vazio no lugar seria
// gravado por cima do bom no próximo autosave.
//
// `CompressionStream` existe no navegador e no Node: não é DOM.

// Muda quando a forma de guardar mudar. Versão mais nova que esta é recusada:
// um AURA antigo aberto numa aba não pode regravar o que não entende.
export const FORMATO_CONTEUDO = 1;

// Os três abaixo repetem `firebase/firestore.rules`. Mudar um é mudar os dois.
export const TAMANHO_PARTE = 900 * 1024;
export const MAXIMO_PARTES = 11;
export const TAMANHO_MAXIMO_CONTEUDO = MAXIMO_PARTES * TAMANHO_PARTE;

// Um gzip pequeno pode se expandir para gigabytes. Nenhum trabalho chega perto
// disto: a tese de 25 páginas medida tem 37 KiB.
export const TAMANHO_MAXIMO_EXPANDIDO = 64 * 1024 * 1024;

export interface ConteudoComprimido {
  formato: number;
  // Em bytes, a soma das partes.
  tamanho: number;
  partes: Uint8Array[];
}

export type CodigoErroConteudo =
  | "formato-desconhecido"
  | "parte-faltando"
  | "tamanho-diferente"
  | "corrompido"
  | "outro-trabalho"
  | "grande-demais";

const MENSAGENS: Record<CodigoErroConteudo, string> = {
  "formato-desconhecido":
    "Este trabalho foi salvo por uma versão mais nova do AURA. Recarregue a página para atualizar.",
  "parte-faltando": "Falta uma parte do trabalho na nuvem.",
  "tamanho-diferente": "O trabalho na nuvem está incompleto.",
  corrompido: "O trabalho na nuvem não pôde ser lido.",
  "outro-trabalho": "O conteúdo na nuvem é de outro trabalho.",
  "grande-demais": "O trabalho é grande demais para a nuvem.",
};

export class ErroConteudo extends Error {
  constructor(
    readonly codigo: CodigoErroConteudo,
    opcoes?: ErrorOptions,
  ) {
    super(MENSAGENS[codigo], opcoes);
    this.name = "ErroConteudo";
  }
}

export function dividirEmPartes(
  bytes: Uint8Array,
  tamanhoParte: number = TAMANHO_PARTE,
): Uint8Array[] {
  const partes: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += tamanhoParte) {
    // `slice`, e não `subarray`: a parte não pode prender o buffer inteiro nem
    // mudar junto com ele.
    partes.push(bytes.slice(i, i + tamanhoParte));
  }
  return partes;
}

// `partes` na ordem, com `undefined` no lugar da que não veio. `quantas` e
// `tamanho` vêm do registro principal, gravado junto com elas.
export function juntarPartes(
  partes: readonly (Uint8Array | undefined)[],
  { quantas, tamanho }: { quantas: number; tamanho: number },
): Uint8Array {
  const presentes = partes.slice(0, quantas);
  if (presentes.length < quantas) throw new ErroConteudo("parte-faltando");

  const inteiras = presentes.map((parte) => {
    if (parte === undefined) throw new ErroConteudo("parte-faltando");
    return parte;
  });
  if (inteiras.reduce((soma, parte) => soma + parte.length, 0) !== tamanho) {
    throw new ErroConteudo("tamanho-diferente");
  }

  const bytes = new Uint8Array(tamanho);
  let posicao = 0;
  for (const parte of inteiras) {
    bytes.set(parte, posicao);
    posicao += parte.length;
  }
  return bytes;
}

async function passarPor(
  bytes: Uint8Array,
  transformacao: CompressionStream | DecompressionStream,
  maximo: number,
): Promise<Uint8Array> {
  const escritor = transformacao.writable.getWriter();
  // O erro de escrita reaparece na leitura; aqui só não pode ficar solto.
  const escrita = escritor
    .write(bytes as Uint8Array<ArrayBuffer>)
    .then(() => escritor.close())
    .catch(() => undefined);

  const leitor = transformacao.readable.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.length;
    if (total > maximo) {
      await leitor.cancel().catch(() => undefined);
      throw new ErroConteudo("grande-demais");
    }
    pedacos.push(value);
  }
  await escrita;

  return juntarPartes(pedacos, { quantas: pedacos.length, tamanho: total });
}

export async function comprimirDocumento(
  documento: Documento,
  tamanhoMaximo: number = TAMANHO_MAXIMO_CONTEUDO,
): Promise<ConteudoComprimido> {
  const json = new TextEncoder().encode(JSON.stringify(documento));
  if (json.length > TAMANHO_MAXIMO_EXPANDIDO) throw new ErroConteudo("grande-demais");

  const bytes = await passarPor(json, new CompressionStream("gzip"), Number.POSITIVE_INFINITY);
  if (bytes.length > tamanhoMaximo) throw new ErroConteudo("grande-demais");

  return { formato: FORMATO_CONTEUDO, tamanho: bytes.length, partes: dividirEmPartes(bytes) };
}

export interface ConteudoLido {
  formato: number;
  quantas: number;
  tamanho: number;
  partes: readonly (Uint8Array | undefined)[];
}

function pareceDocumento(valor: unknown): valor is Documento {
  if (typeof valor !== "object" || valor === null) return false;
  const campos = valor as Record<string, unknown>;
  return (
    typeof campos.id === "string" &&
    typeof campos.metadados === "object" &&
    campos.metadados !== null &&
    ["sections", "references", "apendices", "anexos"].every((nome) => Array.isArray(campos[nome]))
  );
}

// `id`: o do registro de onde o conteúdo veio.
export async function lerDocumentoComprimido(
  id: string,
  conteudo: ConteudoLido,
): Promise<Documento> {
  if (conteudo.formato !== FORMATO_CONTEUDO) throw new ErroConteudo("formato-desconhecido");

  const bytes = juntarPartes(conteudo.partes, conteudo);
  let lido: unknown;
  try {
    // O gzip traz a soma de verificação (CRC-32): byte trocado não passa.
    const json = await passarPor(bytes, new DecompressionStream("gzip"), TAMANHO_MAXIMO_EXPANDIDO);
    lido = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
  } catch (causa) {
    if (causa instanceof ErroConteudo) throw causa;
    throw new ErroConteudo("corrompido", { cause: causa });
  }

  if (!pareceDocumento(lido)) throw new ErroConteudo("corrompido");
  if (lido.id !== id) throw new ErroConteudo("outro-trabalho");
  return lido;
}
