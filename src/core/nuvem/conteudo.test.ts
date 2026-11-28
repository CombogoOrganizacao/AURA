import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { novoDocumento } from "../document/factory";
import type { Documento } from "../document/types";
import { documentoCompleto } from "../export/latex/__fixtures__/documento";
import {
  comprimirDocumento,
  dividirEmPartes,
  ErroConteudo,
  FORMATO_CONTEUDO,
  juntarPartes,
  lerDocumentoComprimido,
  MAXIMO_PARTES,
  TAMANHO_MAXIMO_CONTEUDO,
  TAMANHO_PARTE,
  type CodigoErroConteudo,
  type ConteudoComprimido,
  type ConteudoLido,
} from "./conteudo";

const lido = (c: ConteudoComprimido): ConteudoLido => ({
  formato: c.formato,
  quantas: c.partes.length,
  tamanho: c.tamanho,
  partes: c.partes,
});

async function codigoDe(acao: () => Promise<unknown> | unknown): Promise<CodigoErroConteudo> {
  try {
    await acao();
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroConteudo);
    return (erro as ErroConteudo).codigo;
  }
  throw new Error("devia ter falhado");
}

// Texto que o gzip não encolhe, para passar de uma parte. Determinístico.
function ruido(tamanho: number): string {
  let semente = 1;
  let texto = "";
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  for (let i = 0; i < tamanho; i++) {
    semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0;
    texto += alfabeto[semente >>> 26];
  }
  return texto;
}

function documentoGrande(caracteres: number): Documento {
  const documento = novoDocumento();
  documento.sections = [
    {
      id: "s1",
      ordem: 0,
      nivel: 1,
      titulo: "Grande",
      content: [{ type: "paragraph", content: [{ type: "text", text: ruido(caracteres) }] }],
    },
  ];
  return documento;
}

// Duas partes e um pouco. Gerado uma vez só: é lento.
const DE_VARIAS_PARTES = documentoGrande(2_700_000);

const TAMANHO_DO_JSON = (documento: Documento) =>
  new TextEncoder().encode(JSON.stringify(documento)).length;

function comprimidoDe(valor: unknown): ConteudoLido {
  const bytes = new Uint8Array(gzipSync(JSON.stringify(valor)));
  return { formato: FORMATO_CONTEUDO, quantas: 1, tamanho: bytes.length, partes: [bytes] };
}

describe("ida e volta", () => {
  it.each([
    ["vazio", novoDocumento()],
    ["com um de cada elemento", documentoCompleto()],
    ["de várias partes", DE_VARIAS_PARTES],
  ])("documento %s volta igual", async (_, documento) => {
    const conteudo = await comprimirDocumento(documento);
    expect(await lerDocumentoComprimido(documento.id, lido(conteudo))).toEqual(documento);
  });

  it("acentos, emoji e caractere fora do plano básico voltam iguais", async () => {
    const documento = novoDocumento();
    documento.metadados.titulo = "Ação, coração e 𝑥² ≤ ∞ 🎓 \u0000  ";
    const conteudo = await comprimirDocumento(documento);
    expect(await lerDocumentoComprimido(documento.id, lido(conteudo))).toEqual(documento);
  });

  it("encolhe o trabalho", async () => {
    const documento = documentoCompleto();
    const { tamanho } = await comprimirDocumento(documento);
    expect(tamanho).toBeLessThan(TAMANHO_DO_JSON(documento) / 2);
  });

  it("cada parte cabe no registro, e o tamanho é a soma delas", async () => {
    const { partes, tamanho } = await comprimirDocumento(DE_VARIAS_PARTES);
    expect(partes.length).toBeGreaterThan(1);
    for (const parte of partes) expect(parte.length).toBeLessThanOrEqual(TAMANHO_PARTE);
    expect(partes.reduce((soma, parte) => soma + parte.length, 0)).toBe(tamanho);
  });

  it("não mexe no documento recebido", async () => {
    const documento = documentoCompleto();
    const antes = structuredClone(documento);
    await comprimirDocumento(documento);
    expect(documento).toEqual(antes);
  });
});

describe("dividir e juntar", () => {
  const bytes = Uint8Array.from({ length: 10 }, (_, i) => i);
  const junta = (tamanhoParte: number) => {
    const partes = dividirEmPartes(bytes, tamanhoParte);
    return juntarPartes(partes, { quantas: partes.length, tamanho: bytes.length });
  };

  it.each([1, 3, 5, 9, 10, 11])("em partes de %i, volta igual", (tamanhoParte) => {
    expect(junta(tamanhoParte)).toEqual(bytes);
  });

  it("a última parte leva o que sobra", () => {
    expect(dividirEmPartes(bytes, 4).map((parte) => parte.length)).toEqual([4, 4, 2]);
    expect(dividirEmPartes(bytes, 5).map((parte) => parte.length)).toEqual([5, 5]);
  });

  it("a parte é uma cópia", () => {
    const original = bytes.slice();
    const [parte] = dividirEmPartes(original, 4);
    original[0] = 99;
    expect(parte[0]).toBe(0);
    expect(parte.buffer.byteLength).toBe(4);
  });

  it("parte sobrando, de uma gravação antiga maior, é ignorada", () => {
    const partes = [...dividirEmPartes(bytes, 5), Uint8Array.of(1, 2, 3)];
    expect(juntarPartes(partes, { quantas: 2, tamanho: 10 })).toEqual(bytes);
  });
});

describe("nunca devolve um trabalho pela metade", () => {
  const documento = DE_VARIAS_PARTES;

  it("parte que falta: no começo, no meio ou no fim", async () => {
    const conteudo = lido(await comprimirDocumento(documento));
    for (let falta = 0; falta < conteudo.quantas; falta++) {
      const partes = conteudo.partes.map((parte, i) => (i === falta ? undefined : parte));
      expect(
        await codigoDe(() => lerDocumentoComprimido(documento.id, { ...conteudo, partes })),
      ).toBe("parte-faltando");
    }
    expect(
      await codigoDe(() =>
        lerDocumentoComprimido(documento.id, { ...conteudo, partes: conteudo.partes.slice(0, -1) }),
      ),
    ).toBe("parte-faltando");
  });

  it("nenhuma parte", async () => {
    expect(
      await codigoDe(() =>
        lerDocumentoComprimido("d", {
          formato: FORMATO_CONTEUDO,
          quantas: 1,
          tamanho: 1,
          partes: [],
        }),
      ),
    ).toBe("parte-faltando");
    expect(
      await codigoDe(() =>
        lerDocumentoComprimido("d", {
          formato: FORMATO_CONTEUDO,
          quantas: 0,
          tamanho: 0,
          partes: [],
        }),
      ),
    ).toBe("corrompido");
  });

  it("parte cortada", async () => {
    const conteudo = lido(await comprimirDocumento(documento));
    const partes = conteudo.partes.map((parte, i) => (i === 0 ? parte!.slice(0, -1) : parte));
    expect(
      await codigoDe(() => lerDocumentoComprimido(documento.id, { ...conteudo, partes })),
    ).toBe("tamanho-diferente");
  });

  it("partes trocadas de lugar, do mesmo tamanho", async () => {
    const conteudo = lido(await comprimirDocumento(documento));
    const [a, b, ...resto] = conteudo.partes;
    expect(a!.length).toBe(b!.length);
    expect(
      await codigoDe(() =>
        lerDocumentoComprimido(documento.id, { ...conteudo, partes: [b, a, ...resto] }),
      ),
    ).toBe("corrompido");
  });

  it("um byte trocado, em qualquer trecho do arquivo", async () => {
    const pequeno = documentoCompleto();
    const conteudo = lido(await comprimirDocumento(pequeno));
    const [parte] = conteudo.partes;
    // O cabeçalho do gzip tem campos sem efeito (data e sistema, bytes 4 a 9).
    const posicoes = [0, 1, 2, 10, 50, Math.floor(parte!.length / 2), parte!.length - 1];
    for (const i of posicoes) {
      const outra = parte!.slice();
      outra[i] ^= 0xff;
      expect(
        await codigoDe(() => lerDocumentoComprimido(pequeno.id, { ...conteudo, partes: [outra] })),
        `byte ${i}`,
      ).toBe("corrompido");
    }
  });

  it("gzip válido de outra coisa", async () => {
    const inteiro = novoDocumento();
    const semSecoes = Object.fromEntries(
      Object.entries(inteiro).filter(([campo]) => campo !== "sections"),
    );
    for (const valor of [null, [], {}, "texto", 1, { id: inteiro.id }, semSecoes]) {
      expect(await codigoDe(() => lerDocumentoComprimido(inteiro.id, comprimidoDe(valor)))).toBe(
        "corrompido",
      );
    }
  });

  it("texto que não é UTF-8", async () => {
    const documento = novoDocumento();
    documento.metadados.titulo = "MARCA";
    const json = Buffer.from(JSON.stringify(documento));
    // Um byte solto de continuação dentro do título: JSON válido, texto não.
    json[json.indexOf("MARCA")] = 0x80;
    const bytes = new Uint8Array(gzipSync(json));
    expect(
      await codigoDe(() =>
        lerDocumentoComprimido(documento.id, {
          formato: FORMATO_CONTEUDO,
          quantas: 1,
          tamanho: bytes.length,
          partes: [bytes],
        }),
      ),
    ).toBe("corrompido");
  });

  it("o conteúdo de outro trabalho", async () => {
    const conteudo = lido(await comprimirDocumento(novoDocumento()));
    expect(await codigoDe(() => lerDocumentoComprimido("outro-id", conteudo))).toBe(
      "outro-trabalho",
    );
  });

  it("formato mais novo, de um AURA mais recente", async () => {
    const aberto = novoDocumento();
    const conteudo = lido(await comprimirDocumento(aberto));
    for (const formato of [0, FORMATO_CONTEUDO + 1]) {
      expect(
        await codigoDe(() => lerDocumentoComprimido(aberto.id, { ...conteudo, formato })),
      ).toBe("formato-desconhecido");
    }
  });

  // Pesado por natureza: monta 80 MiB e descomprime 64 MiB antes de recusar. Leva
  // menos de 1 s sozinho, mas passou dos 5 s padrão com a suíte inteira em
  // paralelo (26 e 28/11/2026).
  it("arquivo pequeno que se expande demais", { timeout: 30_000 }, async () => {
    const bomba = new Uint8Array(gzipSync(Buffer.alloc(80 * 1024 * 1024)));
    expect(bomba.length).toBeLessThan(TAMANHO_PARTE);
    expect(
      await codigoDe(() =>
        lerDocumentoComprimido("d", {
          formato: FORMATO_CONTEUDO,
          quantas: 1,
          tamanho: bomba.length,
          partes: [bomba],
        }),
      ),
    ).toBe("grande-demais");
  });
});

describe("limites", () => {
  // Com um limite menor: gerar 10 MiB que o gzip não encolhe leva segundos.
  it("trabalho que não cabe na nuvem é recusado, e não cortado", async () => {
    const documento = documentoGrande(20_000);
    const { tamanho } = await comprimirDocumento(documento);
    expect(await codigoDe(() => comprimirDocumento(documento, tamanho - 1))).toBe("grande-demais");
    expect((await comprimirDocumento(documento, tamanho)).tamanho).toBe(tamanho);
  });

  it("o limite, se nada for dito, é o da nuvem", () => {
    expect(TAMANHO_MAXIMO_CONTEUDO).toBe(11 * 900 * 1024);
  });

  // Quem mudar um lado só descobre aqui, e não quando a nuvem recusar.
  it("os tamanhos são os das regras do Firestore", () => {
    const regras = readFileSync(
      new URL("../../../firebase/firestore.rules", import.meta.url),
      "utf8",
    );
    expect(regras).toContain(`novo().bytes.size() <= ${TAMANHO_PARTE}`);
    expect(regras).toContain(`inteiro(novo().partes, 1, ${MAXIMO_PARTES})`);
    const teto = Number(/inteiro\(novo\(\)\.tamanho, 1, (\d+)\)/.exec(regras)![1]);
    expect(TAMANHO_MAXIMO_CONTEUDO).toBeLessThanOrEqual(teto);
  });

  it("a mensagem do erro é para o usuário, em português", () => {
    expect(new ErroConteudo("parte-faltando").message).toBe(
      "Falta uma parte do trabalho na nuvem.",
    );
  });
});
