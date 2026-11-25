import {
  lerCabecalhoImagem,
  tamanhoAoGuardar,
  type DadosImagem,
  type FormatoImagem,
} from "@/core/document/imagem";

// A imagem pronta para guardar (passo 9.3.1): reduzida, se for grande. A regra
// está em `core/document/imagem.ts` (`LADO_MAXIMO_IMAGEM`); aqui, só o
// redesenho, que precisa do navegador.
//
// Toda dúvida se resolve pela imagem original: se o navegador não a decodifica,
// ou se a reduzida sai maior em bytes, fica como veio.

const MIME: Record<FormatoImagem, string> = { png: "image/png", jpg: "image/jpeg" };
// Só do JPEG; o PNG não perde nada ao ser gravado.
const QUALIDADE_JPEG = 0.9;

export interface ImagemGuardavel extends DadosImagem {
  bytes: Uint8Array;
  larguraOriginal?: number;
  alturaOriginal?: number;
}

export async function prontaParaGuardar<T extends ImagemGuardavel>(imagem: T): Promise<T> {
  if (!tamanhoAoGuardar(imagem, imagem.bytes.length)) return imagem;
  try {
    return (await reduzir(imagem)) ?? imagem;
  } catch (erro) {
    console.error("Não foi possível reduzir a imagem; fica a original:", erro);
    return imagem;
  }
}

async function reduzir<T extends ImagemGuardavel>(imagem: T): Promise<T | null> {
  const tipo = MIME[imagem.formato];
  const bitmap = await createImageBitmap(
    new Blob([imagem.bytes as Uint8Array<ArrayBuffer>], { type: tipo }),
    // A foto de celular guarda a rotação num campo à parte (EXIF), que se perde
    // ao redesenhar: aplica-se aqui. É o padrão de hoje, mas não era.
    { imageOrientation: "from-image" },
  );
  try {
    // As medidas do bitmap, e não as do cabeçalho: já vêm giradas.
    const original = { largura: bitmap.width, altura: bitmap.height };
    const alvo = tamanhoAoGuardar(original, imagem.bytes.length);
    if (!alvo) return null;

    const tela = document.createElement("canvas");
    tela.width = alvo.largura;
    tela.height = alvo.altura;
    const contexto = tela.getContext("2d");
    if (!contexto) return null;
    contexto.imageSmoothingQuality = "high";
    contexto.drawImage(bitmap, 0, 0, alvo.largura, alvo.altura);

    const blob = await new Promise<Blob | null>((resolver) =>
      tela.toBlob(resolver, tipo, QUALIDADE_JPEG),
    );
    if (!blob) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const dados = lerCabecalhoImagem(bytes);
    if (!dados || dados.formato !== imagem.formato || bytes.length >= imagem.bytes.length) {
      return null;
    }
    return {
      ...imagem,
      ...dados,
      bytes,
      larguraOriginal: original.largura,
      alturaOriginal: original.altura,
    };
  } finally {
    bitmap.close();
  }
}

export function avisoDeReducao(imagem: ImagemGuardavel): string | null {
  if (imagem.larguraOriginal === undefined || imagem.alturaOriginal === undefined) return null;
  return (
    `Imagem reduzida de ${imagem.larguraOriginal} × ${imagem.alturaOriginal} para ` +
    `${imagem.largura} × ${imagem.altura} pixels, para ocupar menos espaço. ` +
    "O tamanho dela na folha não muda."
  );
}
