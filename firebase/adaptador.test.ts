import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { initializeApp } from "firebase/app";
import {
  Bytes,
  collection,
  connectFirestoreEmulator,
  disableNetwork,
  doc,
  getDocs,
  getFirestore,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { novoDocumento } from "../src/core/document/factory";
import type { Documento } from "../src/core/document/types";
import { apagarAceite, gravarAceite, lerAceite } from "../src/core/nuvem/aceite";
import { documentoCompleto } from "../src/core/export/latex/__fixtures__/documento";
import { executarSuiteDeContrato } from "../src/core/persistence/__tests__/contract";
import {
  criarAdaptadorFirestore,
  type AdaptadorFirestore,
} from "../src/core/persistence/firestore";
import type { ImagemArmazenada } from "../src/core/persistence/types";
import { registrarVersao } from "../src/core/persistence/versions";

// O adaptador da nuvem no simulador, **sob as regras** (passo 9.4). Passa na
// mesma suíte de contrato da memória e do IndexedDB; o resto é o que só a nuvem
// tem: conflito, falta de rede, limites e limpeza.

let ambiente: RulesTestEnvironment;
let numero = 0;

beforeAll(async () => {
  ambiente = await initializeTestEnvironment({
    projectId: "demo-aura",
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules: readFileSync(fileURLToPath(new URL("./firestore.rules", import.meta.url)), "utf8"),
    },
  });
});
afterAll(() => ambiente.cleanup());
beforeEach(() => ambiente.clearFirestore());

// Cada chamada é um "computador": uma conexão à parte, com o mesmo usuário.
function banco(uid: string, emailVerificado = true): Firestore {
  return ambiente
    .authenticatedContext(uid, { email: `${uid}@unicap.br`, email_verified: emailVerificado })
    .firestore() as unknown as Firestore;
}
const computador = (uid = "ana") => criarAdaptadorFirestore(banco(uid), uid);

async function caminhosGravados(uid: string): Promise<string[]> {
  const caminhos: string[] = [];
  await ambiente.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore() as unknown as Firestore;
    const visitar = async (caminho: string, filhas: string[]) => {
      for (const nome of filhas) {
        for (const item of (await getDocs(collection(db, `${caminho}/${nome}`))).docs) {
          caminhos.push(item.ref.path);
          await visitar(item.ref.path, ["parts", "versions", "images"]);
        }
      }
    };
    await visitar(`users/${uid}`, ["documents", "presets"]);
    // Subcoleções de um trabalho que não existe mais não aparecem acima.
    for (const id of orfaosAProcurar) {
      for (const nome of ["parts", "versions", "images"]) {
        for (const item of (await getDocs(collection(db, `users/${uid}/documents/${id}/${nome}`)))
          .docs) {
          if (!caminhos.includes(item.ref.path)) caminhos.push(item.ref.path);
        }
      }
    }
  });
  return caminhos.sort();
}
let orfaosAProcurar: string[] = [];
beforeEach(() => {
  orfaosAProcurar = [];
});

function ruido(tamanho: number): string {
  let semente = 1;
  let texto = "";
  for (let i = 0; i < tamanho; i++) {
    semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0;
    texto += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[semente >>> 26];
  }
  return texto;
}

function comTexto(documento: Documento, texto: string): Documento {
  return {
    ...documento,
    sections: [
      {
        id: "s1",
        ordem: 0,
        nivel: 1,
        titulo: "S",
        content: [{ type: "paragraph", content: [{ type: "text", text: texto }] }],
      },
    ],
  };
}

function imagem(documentoId: string, tamanho: number, id = "i1"): ImagemArmazenada {
  return {
    id,
    documentoId,
    formato: "jpg",
    largura: 1900,
    altura: 1425,
    bytes: Uint8Array.from({ length: tamanho }, (_, i) => i % 251),
  };
}

executarSuiteDeContrato("Firestore, no simulador e sob as regras", () => {
  // Um usuário por teste: o contrato espera começar do vazio.
  const uid = `contrato-${numero++}`;
  return criarAdaptadorFirestore(banco(uid), uid);
});

describe("trabalhos de todo tamanho", () => {
  it("um de cada elemento volta igual em outro computador", async () => {
    const documento = documentoCompleto();
    await computador().salvarDocumento(documento);
    expect(await computador().carregarDocumento(documento.id)).toEqual(documento);
  });

  it("de várias partes, e ao encolher as que sobram são apagadas", async () => {
    const documento = novoDocumento();
    const grande = comTexto(documento, ruido(2_700_000));
    const pc = computador();
    await pc.salvarDocumento(grande);
    expect(await computador().carregarDocumento(documento.id)).toEqual(grande);
    const partes = async () => (await caminhosGravados("ana")).filter((c) => c.includes("/parts/"));
    expect((await partes()).length).toBeGreaterThan(1);

    const pequeno = comTexto(documento, "curto");
    await pc.salvarDocumento(pequeno);
    expect(await computador().carregarDocumento(documento.id)).toEqual(pequeno);
    expect(await partes()).toEqual([`users/ana/documents/${documento.id}/parts/0`]);
  });

  it("título longo demais para a lista não impede de salvar, e volta inteiro", async () => {
    const documento = novoDocumento();
    documento.metadados.titulo = "á".repeat(3000);
    const pc = computador();
    await pc.salvarDocumento(documento);
    expect((await pc.listarDocumentos())[0].titulo).toHaveLength(1000);
    expect((await pc.carregarDocumento(documento.id))!.metadados.titulo).toHaveLength(3000);
  });

  it("listar não traz conteúdo, só o resumo", async () => {
    const documento = novoDocumento();
    documento.metadados.titulo = "Meu TCC";
    const pc = computador();
    await pc.salvarDocumento(documento);
    expect(await pc.listarDaNuvem()).toEqual([
      { id: documento.id, titulo: "Meu TCC", atualizadoEm: expect.any(Date), revisao: 1 },
    ]);
  });
});

describe("dois computadores", () => {
  it("o segundo a gravar da mesma base é recusado, e o do primeiro fica", async () => {
    const documento = novoDocumento();
    const casa = computador();
    const lab = computador();
    await casa.salvarDocumento(documento);
    await lab.carregarDocumento(documento.id);

    const daCasa = comTexto(documento, "escrito em casa");
    await casa.salvarDocumento(daCasa);
    await expect(
      lab.salvarDocumento(comTexto(documento, "escrito no laboratório")),
    ).rejects.toMatchObject({ name: "ErroNuvem", codigo: "conflito" });
    expect(await computador().carregarDocumento(documento.id)).toEqual(daCasa);

    // Depois de ver o que está lá, o segundo grava.
    await lab.carregarDocumento(documento.id);
    const juntos = comTexto(documento, "os dois");
    await lab.salvarDocumento(juntos);
    expect(await casa.carregarDocumento(documento.id)).toEqual(juntos);
  });

  it("os dois ao mesmo tempo: um passa, o outro é conflito, e nada se mistura", async () => {
    const documento = novoDocumento();
    await computador().salvarDocumento(documento);
    const versoes = ["a", "b", "c", "d"].map((x) => comTexto(documento, x.repeat(50)));
    const pcs = versoes.map(() => computador());
    await Promise.all(pcs.map((pc) => pc.carregarDocumento(documento.id)));

    const resultados = await Promise.allSettled(pcs.map((pc, i) => pc.salvarDocumento(versoes[i])));
    const passaram = resultados.flatMap((r, i) => (r.status === "fulfilled" ? [i] : []));
    expect(passaram).toHaveLength(1);
    for (const r of resultados) {
      if (r.status === "rejected") expect(r.reason).toMatchObject({ codigo: "conflito" });
    }
    expect(await computador().carregarDocumento(documento.id)).toEqual(versoes[passaram[0]]);
  });

  it("gravar sem nunca ter lido o que já está na nuvem é conflito", async () => {
    const documento = novoDocumento();
    await computador().salvarDocumento(documento);
    await expect(computador().salvarDocumento(documento)).rejects.toMatchObject({
      codigo: "conflito",
    });
  });

  it("gravar um trabalho que o outro excluiu não o ressuscita calado", async () => {
    const documento = novoDocumento();
    const casa = computador();
    const lab = computador();
    await casa.salvarDocumento(documento);
    await lab.carregarDocumento(documento.id);
    await casa.excluirDocumento(documento.id);

    await expect(lab.salvarDocumento(documento)).rejects.toMatchObject({ codigo: "conflito" });
    expect(await casa.listarDocumentos()).toEqual([]);
  });

  it("salvarSobre devolve a revisão nova, e cobra a base", async () => {
    const documento = novoDocumento();
    const pc = computador();
    expect(await pc.salvarSobre(documento, 0)).toBe(1);
    expect(await pc.salvarSobre(documento, 1)).toBe(2);
    for (const base of [0, 1, 3]) {
      await expect(pc.salvarSobre(documento, base)).rejects.toMatchObject({ codigo: "conflito" });
    }
    expect((await pc.carregarDaNuvem(documento.id))!.revisao).toBe(2);
  });
});

describe("sem rede, desiste e avisa", () => {
  // Um servidor que não existe. `disableNetwork` não serve: não alcança as
  // transações.
  function semRede() {
    const app = initializeApp({ projectId: "demo-aura" }, `sem-rede-${numero++}`);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, "127.0.0.1", 9);
    return criarAdaptadorFirestore(db, "ana");
  }

  it.each<[string, (pc: AdaptadorFirestore) => Promise<unknown>]>([
    ["listarDocumentos", (pc) => pc.listarDocumentos()],
    ["carregarDocumento", (pc) => pc.carregarDocumento("d")],
    ["salvarDocumento", (pc) => pc.salvarDocumento(novoDocumento())],
    ["excluirDocumento", (pc) => pc.excluirDocumento("d")],
    ["listarVersoes", (pc) => pc.listarVersoes("d")],
    ["salvarVersao", (pc) => pc.salvarVersao(novoDocumento())],
    ["carregarVersao", (pc) => pc.carregarVersao("d", "v")],
    ["excluirVersao", (pc) => pc.excluirVersao("d", "v")],
    ["salvarImagem", (pc) => pc.salvarImagem(imagem("d", 10))],
    ["carregarImagem", (pc) => pc.carregarImagem("d", "i1")],
    ["listarPresets", (pc) => pc.listarPresets()],
    ["salvarPreset", (pc) => pc.salvarPreset({ id: "p1", nome: "X", regras: {} })],
    ["excluirPreset", (pc) => pc.excluirPreset("p1")],
  ])(
    "%s não responde vazio nem espera para sempre",
    async (nome, acao) => {
      const limite = new Promise((_, recusar) =>
        setTimeout(() => recusar(new Error(`${nome} ficou esperando`)), 30_000),
      );
      await expect(Promise.race([acao(semRede()), limite])).rejects.toMatchObject({
        name: "ErroNuvem",
        codigo: "sem-rede",
      });
    },
    40_000,
  );
});

describe("imagens", () => {
  it("de 5 MB, em seis partes, volta byte a byte; ao trocar por menor, o resto sai", async () => {
    const pc = computador();
    const grande = imagem("d1", 5 * 1024 * 1024);
    await pc.salvarImagem(grande);
    const lida = (await computador().carregarImagem("d1", "i1"))!;
    expect(Buffer.from(lida.bytes).equals(Buffer.from(grande.bytes))).toBe(true);

    orfaosAProcurar = ["d1"];
    const menor = imagem("d1", 20);
    await pc.salvarImagem(menor);
    expect(await computador().carregarImagem("d1", "i1")).toEqual(menor);
    await ambiente.withSecurityRulesDisabled(async (contexto) => {
      const db = contexto.firestore() as unknown as Firestore;
      expect((await getDocs(collection(db, "users/ana/documents/d1/images/i1/parts"))).size).toBe(
        1,
      );
    });
  });

  it("maior que 5 MB é recusada pelas regras", async () => {
    await expect(
      computador().salvarImagem(imagem("d1", 5 * 1024 * 1024 + 1)),
    ).rejects.toMatchObject({ codigo: "sem-acesso" });
  });
});

describe("excluir não deixa nada para trás", () => {
  it("trabalho grande, versões e imagens", async () => {
    const documento = comTexto(novoDocumento(), ruido(1_500_000));
    orfaosAProcurar = [documento.id];
    const pc = computador();
    await pc.salvarDocumento(documento);
    await pc.salvarVersao(documento);
    await pc.salvarVersao(documento, "Nomeada");
    await pc.salvarImagem(imagem(documento.id, 2_000_000));
    expect((await caminhosGravados("ana")).length).toBeGreaterThan(8);

    await pc.excluirDocumento(documento.id);
    expect(await caminhosGravados("ana")).toEqual([]);
  });

  it("o mesmo computador pode gravar de novo o que excluiu", async () => {
    const documento = novoDocumento();
    const pc = computador();
    await pc.salvarDocumento(documento);
    await pc.salvarDocumento(documento);
    await pc.excluirDocumento(documento.id);
    await pc.salvarDocumento(documento);
    expect(await pc.carregarDocumento(documento.id)).toEqual(documento);
  });

  it("interrompida no meio, o trabalho continua na lista, e repetir termina", async () => {
    const documento = novoDocumento();
    const db = banco("ana");
    const pc = criarAdaptadorFirestore(db, "ana");
    await pc.salvarDocumento(documento);
    await pc.salvarVersao(documento);
    await disableNetwork(db);
    await expect(pc.excluirDocumento(documento.id)).rejects.toMatchObject({ codigo: "sem-rede" });

    const outro = computador();
    expect(await outro.listarDocumentos()).toHaveLength(1);
    await outro.excluirDocumento(documento.id);
    expect(await caminhosGravados("ana")).toEqual([]);
  });

  it("excluirSobre: só na revisão conhecida, e não apaga a mudança de outro computador", async () => {
    const documento = novoDocumento();
    orfaosAProcurar = [documento.id];
    const aqui = computador();
    const base = await aqui.salvarSobre(documento, 0);
    await aqui.salvarVersao(documento);
    await aqui.salvarImagem(imagem(documento.id, 1000));

    const la = computador();
    await la.carregarDocumento(documento.id);
    await la.salvarDocumento(comTexto(documento, "mudou lá"));
    await expect(aqui.excluirSobre(documento.id, base)).rejects.toMatchObject({
      codigo: "conflito",
    });
    expect((await la.carregarDocumento(documento.id))?.sections[0].content).toBeTruthy();
    expect((await caminhosGravados("ana")).length).toBeGreaterThan(4);

    await aqui.excluirSobre(documento.id, base + 1);
    expect(await caminhosGravados("ana")).toEqual([]);
  });

  it("excluirSobre interrompido: a lista já não o mostra, e repetir termina", async () => {
    const documento = novoDocumento();
    orfaosAProcurar = [documento.id];
    const db = banco("ana");
    const aqui = criarAdaptadorFirestore(db, "ana");
    const base = await aqui.salvarSobre(documento, 0);
    await aqui.salvarVersao(documento);
    // Só o registro some; os filhos ficam, como se a rede caísse logo depois.
    await ambiente.withSecurityRulesDisabled(async (contexto) => {
      const semRegras = contexto.firestore() as unknown as Firestore;
      const { deleteDoc } = await import("firebase/firestore");
      await deleteDoc(doc(semRegras, `users/ana/documents/${documento.id}/parts/0`));
      await deleteDoc(doc(semRegras, `users/ana/documents/${documento.id}`));
    });
    expect(await computador().listarDocumentos()).toEqual([]);
    await aqui.excluirSobre(documento.id, base);
    expect(await caminhosGravados("ana")).toEqual([]);
  });

  it("salvarVersaoComo guarda o id e a data daqui, e repetir não faz nada", async () => {
    const documento = comTexto(novoDocumento(), "versão");
    const aqui = computador();
    const resumo = {
      id: "v-123",
      criadoEm: new Date("2026-11-20T10:00:00Z"),
      nome: "Enviada ao orientador",
      automatica: false,
    };
    await aqui.salvarVersaoComo(documento.id, resumo, documento);
    await aqui.salvarVersaoComo(documento.id, resumo, comTexto(documento, "outra"));
    const la = computador();
    expect(await la.listarVersoes(documento.id)).toEqual([resumo]);
    expect(await la.carregarVersao(documento.id, "v-123")).toEqual(documento);
  });

  it("a retenção de versões apaga também as partes", async () => {
    const documento = novoDocumento();
    const pc = computador();
    await pc.salvarDocumento(documento);
    for (let i = 0; i < 32; i++) await registrarVersao(pc, documento);

    const caminhos = await caminhosGravados("ana");
    const versoes = caminhos.filter((c) => /\/versions\/[^/]+$/.test(c));
    const partes = caminhos.filter((c) => /\/versions\/[^/]+\/parts\/0$/.test(c));
    expect(versoes).toHaveLength(30);
    expect(partes).toHaveLength(30);
  }, 60_000);
});

describe("o que está estragado na nuvem é erro, nunca trabalho vazio", () => {
  async function estragar(caminho: string, dados: object) {
    await ambiente.withSecurityRulesDisabled(async (contexto) => {
      const db = contexto.firestore() as unknown as Firestore;
      await setDoc(doc(db, caminho), dados, { merge: true });
    });
  }

  it.each([
    ["quantidade absurda de partes", { partes: 1_000_000 }, "corrompido"],
    ["partes que não é número", { partes: "1" }, "corrompido"],
    ["partes a mais", { partes: 2 }, "parte-faltando"],
    ["tamanho diferente", { tamanho: 3 }, "tamanho-diferente"],
    ["formato mais novo", { formato: 2 }, "formato-desconhecido"],
  ])("%s", async (_, dados, codigo) => {
    const documento = novoDocumento();
    await computador().salvarDocumento(documento);
    await estragar(`users/ana/documents/${documento.id}`, dados);
    await expect(computador().carregarDocumento(documento.id)).rejects.toMatchObject({
      name: "ErroConteudo",
      codigo,
    });
  });

  it("parte trocada", async () => {
    const documento = novoDocumento();
    await computador().salvarDocumento(documento);
    await estragar(`users/ana/documents/${documento.id}/parts/0`, {
      bytes: Bytes.fromUint8Array(new Uint8Array(10)),
    });
    await expect(computador().carregarDocumento(documento.id)).rejects.toMatchObject({
      codigo: "tamanho-diferente",
    });
  });

  it("depois de falhar a leitura, este computador não grava por cima", async () => {
    const documento = novoDocumento();
    await computador().salvarDocumento(documento);
    await estragar(`users/ana/documents/${documento.id}`, { formato: 2 });
    const pc = computador();
    await expect(pc.carregarDocumento(documento.id)).rejects.toThrow();
    await expect(pc.salvarDocumento(documento)).rejects.toMatchObject({ codigo: "conflito" });
  });
});

describe("acesso", () => {
  it("e-mail não confirmado e outro usuário: sem-acesso", async () => {
    const documento = novoDocumento();
    await computador().salvarDocumento(documento);
    for (const pc of [
      criarAdaptadorFirestore(banco("ana", false), "ana"),
      criarAdaptadorFirestore(banco("bia"), "ana"),
    ]) {
      await expect(pc.listarDocumentos()).rejects.toMatchObject({ codigo: "sem-acesso" });
      await expect(pc.carregarDocumento(documento.id)).rejects.toMatchObject({
        codigo: "sem-acesso",
      });
      await expect(pc.salvarDocumento(novoDocumento())).rejects.toMatchObject({
        codigo: "sem-acesso",
      });
    }
  });

  it("dois usuários com o mesmo id de trabalho não se encontram", async () => {
    const documento = novoDocumento();
    await computador("ana").salvarDocumento(comTexto(documento, "da ana"));
    await computador("bia").salvarDocumento(comTexto(documento, "da bia"));
    expect(await computador("ana").carregarDocumento(documento.id)).toEqual(
      comTexto(documento, "da ana"),
    );
  });
});

// Aceite da política e dos termos (passo 9.9.4), sob as regras.
describe("aceite dos termos", () => {
  it("grava no cadastro (e-mail ainda não confirmado), lê com a data do servidor e apaga", async () => {
    const db = banco("ana", false);
    expect(await lerAceite(db, "ana")).toBeNull();
    const antes = Date.now();
    await gravarAceite(db, "ana", "2026-12-01");
    const aceite = await lerAceite(banco("ana"), "ana");
    expect(aceite?.versao).toBe("2026-12-01");
    expect(aceite?.aceitoEm?.getTime()).toBeGreaterThan(antes - 60_000);
    await gravarAceite(db, "ana", "2027-01-10");
    expect((await lerAceite(db, "ana"))?.versao).toBe("2027-01-10");
    await apagarAceite(db, "ana");
    expect(await lerAceite(db, "ana")).toBeNull();
  });

  it("o aceite de um não é lido pelo outro", async () => {
    await gravarAceite(banco("ana"), "ana", "2026-12-01");
    await expect(lerAceite(banco("bia"), "ana")).rejects.toThrow();
  });
});
