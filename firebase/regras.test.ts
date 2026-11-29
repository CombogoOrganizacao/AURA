import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  Bytes,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Regras do Firestore no simulador (passo 9.2). `npm run test:regras`.

const KIB = 1024;
let ambiente: RulesTestEnvironment;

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

function banco(uid: string | null, emailVerificado = true): Firestore {
  const contexto =
    uid === null
      ? ambiente.unauthenticatedContext()
      : ambiente.authenticatedContext(uid, {
          email: `${uid}@unicap.br`,
          email_verified: emailVerificado,
        });
  return contexto.firestore() as unknown as Firestore;
}

const bytes = (tamanho: number) => Bytes.fromUint8Array(new Uint8Array(tamanho).fill(7));

const DOCUMENTO = {
  titulo: "Meu TCC",
  atualizadoEm: Timestamp.fromMillis(1_700_000_000_000),
  revisao: 1,
  formato: 1,
  partes: 1,
  tamanho: 10,
};
const VERSAO = {
  criadoEm: Timestamp.fromMillis(1_700_000_000_000),
  automatica: true,
  formato: 1,
  partes: 1,
  tamanho: 10,
};
const IMAGEM = { formato: "png", largura: 800, altura: 600, partes: 1, tamanho: 10 };
const PRESET = { nome: "UNICAP", regras: "{}" };
const PARTE = { bytes: bytes(10) };

// Um de cada lugar em que se grava.
const LUGARES: [string, object][] = [
  ["documents/d1", DOCUMENTO],
  ["documents/d1/parts/0", PARTE],
  ["documents/d1/versions/v1", VERSAO],
  ["documents/d1/versions/v1/parts/0", PARTE],
  ["documents/d1/images/i1", IMAGEM],
  ["documents/d1/images/i1/parts/0", PARTE],
  ["presets/p1", PRESET],
];

// Grava sem passar pelas regras, para preparar o cenário.
async function preparar(uid: string, lugares = LUGARES) {
  await ambiente.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore() as unknown as Firestore;
    for (const [caminho, dados] of lugares) await setDoc(doc(db, `users/${uid}/${caminho}`), dados);
  });
}

describe.each(LUGARES)("quem alcança users/{uid}/%s", (caminho, dados) => {
  it("o dono cria, lê e apaga", async () => {
    const alvo = doc(banco("ana"), `users/ana/${caminho}`);
    await assertSucceeds(setDoc(alvo, dados));
    await assertSucceeds(getDoc(alvo));
    await assertSucceeds(deleteDoc(alvo));
  });

  it.each([
    ["outro usuário", () => banco("bia")],
    ["sem login", () => banco(null)],
    ["o próprio, com e-mail não verificado", () => banco("ana", false)],
  ])("%s não cria, não lê, não altera e não apaga", async (_, abrir) => {
    await assertFails(setDoc(doc(abrir(), `users/ana/${caminho}`), dados));
    await preparar("ana");
    const alvo = doc(abrir(), `users/ana/${caminho}`);
    await assertFails(getDoc(alvo));
    await assertFails(setDoc(alvo, dados));
    await assertFails(deleteDoc(alvo));
  });

  it("nenhum campo a mais, nem chave de IA", async () => {
    const alvo = doc(banco("ana"), `users/ana/${caminho}`);
    await assertFails(setDoc(alvo, { ...dados, geminiKey: "AIza" }));
    await assertFails(setDoc(alvo, { ...dados, admin: true }));
  });

  it("nenhum campo a menos", async () => {
    for (const campo of Object.keys(dados)) {
      const incompleto = Object.fromEntries(Object.entries(dados).filter(([c]) => c !== campo));
      await assertFails(setDoc(doc(banco("ana"), `users/ana/${caminho}`), incompleto));
    }
  });

  it("tipo trocado é recusado", async () => {
    for (const campo of Object.keys(dados)) {
      await assertFails(
        setDoc(doc(banco("ana"), `users/ana/${caminho}`), { ...dados, [campo]: { x: 1 } }),
      );
    }
  });
});

describe("listar", () => {
  beforeEach(() => preparar("ana"));

  it("o dono lista os próprios trabalhos, versões e presets", async () => {
    const db = banco("ana");
    expect((await getDocs(collection(db, "users/ana/documents"))).size).toBe(1);
    expect((await getDocs(collection(db, "users/ana/documents/d1/versions"))).size).toBe(1);
    expect((await getDocs(collection(db, "users/ana/presets"))).size).toBe(1);
  });

  it("ninguém lista os dos outros, nem todos de uma vez", async () => {
    await assertFails(getDocs(collection(banco("bia"), "users/ana/documents")));
    await assertFails(getDocs(collection(banco(null), "users/ana/documents")));
    for (const grupo of ["documents", "parts", "versions", "images", "presets"]) {
      await assertFails(getDocs(collectionGroup(banco("ana"), grupo)));
    }
    await assertFails(getDocs(collection(banco("ana"), "users")));
  });
});

describe("fora do previsto, tudo é negado", () => {
  it.each(["users/ana", "users/ana/outra/x", "config/x", "users/ana/documents/d1/outra/x"])(
    "%s",
    async (caminho) => {
      const alvo = doc(banco("ana"), caminho);
      await assertFails(setDoc(alvo, { a: 1 }));
      await assertFails(getDoc(alvo));
    },
  );
});

describe("revisão: ninguém grava por cima de uma cópia mais nova", () => {
  const alvo = () => doc(banco("ana"), "users/ana/documents/d1");

  it("o trabalho começa na revisão 1", async () => {
    await assertFails(setDoc(alvo(), { ...DOCUMENTO, revisao: 2 }));
    await assertFails(setDoc(alvo(), { ...DOCUMENTO, revisao: 0 }));
    await assertSucceeds(setDoc(alvo(), DOCUMENTO));
  });

  it("e só anda de um em um", async () => {
    await preparar("ana");
    await assertFails(setDoc(alvo(), DOCUMENTO));
    await assertFails(setDoc(alvo(), { ...DOCUMENTO, revisao: 3 }));
    await assertFails(updateDoc(alvo(), { titulo: "Sem subir a revisão" }));
    await assertSucceeds(setDoc(alvo(), { ...DOCUMENTO, revisao: 2 }));
  });

  it("dois computadores da mesma base: o segundo é recusado inteiro, com as partes", async () => {
    await preparar("ana");
    const gravar = (marca: number) => {
      const db = banco("ana");
      const lote = writeBatch(db);
      lote.set(doc(db, "users/ana/documents/d1"), { ...DOCUMENTO, revisao: 2 });
      lote.set(doc(db, "users/ana/documents/d1/parts/0"), {
        bytes: Bytes.fromUint8Array(new Uint8Array([marca])),
      });
      return lote.commit();
    };
    await assertSucceeds(gravar(1));
    await assertFails(gravar(2));

    const parte = await getDoc(doc(banco("ana"), "users/ana/documents/d1/parts/0"));
    expect((parte.data()!.bytes as Bytes).toUint8Array()).toEqual(new Uint8Array([1]));
  });
});

describe("limites", () => {
  it("parte: até 900 KiB, e nunca vazia", async () => {
    const alvo = doc(banco("ana"), "users/ana/documents/d1/parts/0");
    await assertSucceeds(setDoc(alvo, { bytes: bytes(900 * KIB) }));
    await assertFails(setDoc(alvo, { bytes: bytes(900 * KIB + 1) }));
    await assertFails(setDoc(alvo, { bytes: bytes(0) }));
    await assertFails(setDoc(alvo, { bytes: "texto" }));
  });

  it("parte: só os números de 0 a 10", async () => {
    const parte = (n: string) => doc(banco("ana"), `users/ana/documents/d1/parts/${n}`);
    await assertSucceeds(setDoc(parte("10"), PARTE));
    for (const n of ["11", "00", "-1", "a"]) await assertFails(setDoc(parte(n), PARTE));
  });

  it("trabalho: título, partes e tamanho", async () => {
    const alvo = doc(banco("ana"), "users/ana/documents/d1");
    for (const troca of [
      { titulo: "a".repeat(1001) },
      { partes: 0 },
      { partes: 12 },
      { tamanho: 10 * KIB * KIB + 1 },
      { tamanho: 0 },
      { formato: 0 },
    ]) {
      await assertFails(setDoc(alvo, { ...DOCUMENTO, ...troca }));
    }
    await assertSucceeds(
      setDoc(alvo, { ...DOCUMENTO, titulo: "", partes: 11, tamanho: 10 * KIB * KIB }),
    );
  });

  it("um trabalho de 10 partes cabe numa gravação só", async () => {
    const db = banco("ana");
    const lote = writeBatch(db);
    lote.set(doc(db, "users/ana/documents/d1"), {
      ...DOCUMENTO,
      partes: 10,
      tamanho: 9000 * KIB,
    });
    for (let n = 0; n < 10; n++) {
      lote.set(doc(db, `users/ana/documents/d1/parts/${n}`), { bytes: bytes(900 * KIB) });
    }
    await assertSucceeds(lote.commit());
  });

  it("imagem: PNG ou JPEG, até 5 MiB, com ou sem o tamanho original", async () => {
    const alvo = doc(banco("ana"), "users/ana/documents/d1/images/i1");
    await assertFails(setDoc(alvo, { ...IMAGEM, formato: "svg" }));
    await assertFails(setDoc(alvo, { ...IMAGEM, tamanho: 5 * KIB * KIB + 1 }));
    await assertFails(setDoc(alvo, { ...IMAGEM, largura: 0 }));
    await assertFails(setDoc(alvo, { ...IMAGEM, larguraOriginal: "4000" }));
    await assertFails(setDoc(alvo, { ...IMAGEM, alturaOriginal: "3000" }));
    await assertSucceeds(
      setDoc(alvo, {
        ...IMAGEM,
        formato: "jpg",
        tamanho: 5 * KIB * KIB,
        partes: 6,
        larguraOriginal: 4000,
        alturaOriginal: 3000,
      }),
    );
  });

  it("identificador: curto e sem caractere estranho", async () => {
    for (const id of ["a".repeat(65), "com espaço", "a.b", "é"]) {
      await assertFails(setDoc(doc(banco("ana"), "users/ana/documents", id), DOCUMENTO));
    }
    await assertSucceeds(
      setDoc(
        doc(banco("ana"), "users/ana/documents/3f2b8c1e-7a4d-4e0b-9c55-0d1a2b3c4d5e"),
        DOCUMENTO,
      ),
    );
  });

  it("preset: regras de até 64 KiB", async () => {
    const alvo = doc(banco("ana"), "users/ana/presets/p1");
    await assertSucceeds(setDoc(alvo, { ...PRESET, regras: "a".repeat(64 * KIB) }));
    await assertFails(setDoc(alvo, { ...PRESET, regras: "a".repeat(64 * KIB + 1) }));
  });
});

describe("versões do histórico", () => {
  it("com nome, criada pelo aluno", async () => {
    const alvo = doc(banco("ana"), "users/ana/documents/d1/versions/v1");
    await assertFails(setDoc(alvo, { ...VERSAO, automatica: false, nome: 1 }));
    await assertFails(setDoc(alvo, { ...VERSAO, automatica: false, nome: "a".repeat(1001) }));
    await assertSucceeds(setDoc(alvo, { ...VERSAO, automatica: false, nome: "Antes da banca" }));
  });

  it("um snapshot não se altera, nem as partes dele", async () => {
    await preparar("ana");
    const db = banco("ana");
    await assertFails(
      setDoc(doc(db, "users/ana/documents/d1/versions/v1"), { ...VERSAO, tamanho: 11 }),
    );
    await assertFails(
      setDoc(doc(db, "users/ana/documents/d1/versions/v1/parts/0"), { bytes: bytes(11) }),
    );
  });
});

// Aceite da política e dos termos (passo 9.9.4): grava-se no cadastro, antes
// de o e-mail ser confirmado, e por isso não exige a verificação.
describe("aceite dos termos (users/{uid}/conta/aceite)", () => {
  const ACEITE = () => ({ versao: "2026-12-01", aceitoEm: serverTimestamp() });

  it("o dono grava, lê, troca e apaga, mesmo sem e-mail verificado", async () => {
    for (const verificado of [true, false]) {
      const alvo = doc(banco("ana", verificado), "users/ana/conta/aceite");
      await assertSucceeds(setDoc(alvo, ACEITE()));
      await assertSucceeds(getDoc(alvo));
      await assertSucceeds(setDoc(alvo, { ...ACEITE(), versao: "2027-01-10" }));
      await assertSucceeds(deleteDoc(alvo));
    }
  });

  it("outro usuário e quem não entrou não alcançam", async () => {
    await assertFails(setDoc(doc(banco("bia"), "users/ana/conta/aceite"), ACEITE()));
    await assertFails(setDoc(doc(banco(null), "users/ana/conta/aceite"), ACEITE()));
    await assertSucceeds(setDoc(doc(banco("ana"), "users/ana/conta/aceite"), ACEITE()));
    await assertFails(getDoc(doc(banco("bia"), "users/ana/conta/aceite")));
    await assertFails(deleteDoc(doc(banco("bia"), "users/ana/conta/aceite")));
  });

  it("a data é a do servidor: não se aceita com data escolhida", async () => {
    await assertFails(
      setDoc(doc(banco("ana"), "users/ana/conta/aceite"), {
        versao: "2026-12-01",
        aceitoEm: Timestamp.fromMillis(1_000),
      }),
    );
  });

  it("só os dois campos, e a versão na forma", async () => {
    const alvo = doc(banco("ana"), "users/ana/conta/aceite");
    await assertFails(setDoc(alvo, { ...ACEITE(), extra: 1 }));
    await assertFails(setDoc(alvo, { versao: "2026-12-01" }));
    await assertFails(setDoc(alvo, { ...ACEITE(), versao: "com espaço" }));
    await assertFails(setDoc(alvo, { ...ACEITE(), versao: "x".repeat(65) }));
    await assertFails(setDoc(alvo, { ...ACEITE(), versao: 1 }));
  });

  it("outros documentos em conta/ continuam negados", async () => {
    await assertFails(setDoc(doc(banco("ana"), "users/ana/conta/outro"), ACEITE()));
  });
});
