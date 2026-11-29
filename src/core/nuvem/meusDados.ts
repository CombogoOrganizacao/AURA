import JSZip from "jszip";

import type { Documento } from "../document/types";
import type { ImagemArmazenada, ResumoVersao } from "../persistence/types";
import type { PresetInstituicao } from "../rules/types";

// "Baixar meus dados" (passo 9.9): tudo o que o AURA guarda de uma conta, num
// `.zip` que se abre sem o AURA. Lógica pura: quem junta os dados é
// `src/lib/meusDados.ts`.

export interface TrabalhoParaBaixar {
  documento: Documento;
  versoes: { resumo: ResumoVersao; documento: Documento }[];
  imagens: ImagemArmazenada[];
}

export interface MeusDados {
  conta: {
    nome: string;
    email: string;
    emailConfirmado: boolean;
    // O aceite da política e dos termos (passo 9.9.4), se houver.
    aceite?: { versao: string; aceitoEm: Date | null };
  };
  trabalhos: TrabalhoParaBaixar[];
  presets: PresetInstituicao[];
  geradoEm: Date;
}

// Os ids das imagens que um trabalho usa, em qualquer parte dele (corpo,
// apêndices, anexos). Procura pela forma do nó, e não por campo conhecido: uma
// figura nova em outro lugar do documento não fica de fora.
export function idsDeImagensEmQualquerParte(documento: Documento): string[] {
  const ids = new Set<string>();
  const visitar = (valor: unknown) => {
    if (Array.isArray(valor)) {
      valor.forEach(visitar);
    } else if (typeof valor === "object" && valor !== null) {
      const no = valor as Record<string, unknown>;
      if (no.type === "figura" && typeof no.imagem === "string") ids.add(no.imagem);
      Object.values(no).forEach(visitar);
    }
  };
  visitar(documento);
  return [...ids];
}

const LEIA_ME = `Seus dados no AURA

Este arquivo tem tudo o que o AURA guarda da sua conta:

- conta.json: o nome e o e-mail da conta e, se houver, a versão da política de
  privacidade e dos termos de uso que você aceitou, com a data.
- trabalhos/<id>/trabalho.json: cada trabalho, como o AURA o guarda (o texto, os
  dados da capa, as referências).
- trabalhos/<id>/versoes/<id>.json: o histórico de versões do trabalho.
- trabalhos/<id>/imagens/: as imagens das figuras.
- presets.json: os presets de instituição.

Os arquivos .json se abrem em qualquer editor de texto. Para continuar a escrever
num trabalho, abra-o no AURA e exporte o .docx ou o projeto LaTeX.
`;

const json = (valor: unknown) => JSON.stringify(valor, null, 2);

export async function gerarZipDosDados(dados: MeusDados): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("LEIA-ME.txt", LEIA_ME);
  const { aceite, ...conta } = dados.conta;
  zip.file(
    "conta.json",
    json({
      ...conta,
      ...(aceite
        ? { aceite: { versao: aceite.versao, aceitoEm: aceite.aceitoEm?.toISOString() ?? null } }
        : {}),
      geradoEm: dados.geradoEm.toISOString(),
    }),
  );
  zip.file("presets.json", json(dados.presets));
  for (const { documento, versoes, imagens } of dados.trabalhos) {
    const pasta = zip.folder(`trabalhos/${documento.id}`)!;
    pasta.file("trabalho.json", json(documento));
    for (const { resumo, documento: daVersao } of versoes) {
      pasta.file(`versoes/${resumo.id}.json`, json({ ...resumo, documento: daVersao }));
    }
    for (const imagem of imagens) {
      pasta.file(`imagens/${imagem.id}.${imagem.formato}`, imagem.bytes);
    }
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
