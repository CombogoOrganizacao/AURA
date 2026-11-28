import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { novoDocumento } from "../document/factory";
import { executarSuiteDeContrato } from "./__tests__/contract";
import {
  criarAdaptadorIndexedDB,
  criarEstadosIndexedDB,
  criarPendenciasIndexedDB,
  migrarTrabalho,
} from "./indexeddb";

// Cada chamada usa um nome de banco novo — a suíte de contrato roda vários
// `it()` no mesmo processo, e um nome fixo faria um teste ver o que o
// anterior gravou.
executarSuiteDeContrato("adaptador IndexedDB (fake-indexeddb)", () =>
  criarAdaptadorIndexedDB(`teste-contrato-${crypto.randomUUID()}`),
);

describe("adaptador IndexedDB — sobrevive a uma nova conexão", () => {
  it("uma segunda conexão ao mesmo banco enxerga o que a primeira salvou", async () => {
    // Aproxima, em nível de unidade, o que "recarregar a página" significa:
    // uma conexão nova, sem nada em memória compartilhado com a anterior,
    // lendo o mesmo banco. A conferência de verdade — recarregar o
    // navegador de fato — só existe a partir da tela do editor (1.3.x).
    const nomeBanco = `teste-reconexao-${crypto.randomUUID()}`;
    const documento = novoDocumento();
    documento.metadados.titulo = "Sobrevive à reconexão";

    const primeiraConexao = await criarAdaptadorIndexedDB(nomeBanco);
    await primeiraConexao.salvarDocumento(documento);

    const segundaConexao = await criarAdaptadorIndexedDB(nomeBanco);
    expect(await segundaConexao.carregarDocumento(documento.id)).toEqual(documento);
  });
});

describe("adaptador IndexedDB — migração da versão 2 para a 3 (passo 6.1.2)", () => {
  // O banco de quem já usava o AURA antes das imagens: documentos, versões e
  // presets, sem a loja `imagens`.
  it("cria a loja de imagens e mantém os documentos gravados na versão 2", async () => {
    const nomeBanco = `teste-migracao-v3-${crypto.randomUUID()}`;
    const documento = novoDocumento();
    documento.metadados.titulo = "Gravado na versão 2";

    await new Promise<void>((resolve, reject) => {
      const requisicao = indexedDB.open(nomeBanco, 2);
      requisicao.onupgradeneeded = () => {
        const banco = requisicao.result;
        banco.createObjectStore("documentos", { keyPath: "id" });
        banco
          .createObjectStore("versoes", { keyPath: "id" })
          .createIndex("documentoId", "documentoId");
        banco.createObjectStore("presets", { keyPath: "id" });
      };
      requisicao.onsuccess = () => {
        const banco = requisicao.result;
        const transacao = banco.transaction("documentos", "readwrite");
        transacao
          .objectStore("documentos")
          .put({ id: documento.id, documento, atualizadoEm: new Date() });
        transacao.oncomplete = () => {
          banco.close();
          resolve();
        };
        transacao.onerror = () => reject(transacao.error as Error);
      };
      requisicao.onerror = () => reject(requisicao.error as Error);
    });

    const adaptador = await criarAdaptadorIndexedDB(nomeBanco);

    expect(await adaptador.carregarDocumento(documento.id)).toEqual(documento);
    await adaptador.salvarImagem({
      id: "i1",
      documentoId: documento.id,
      formato: "png",
      largura: 1,
      altura: 1,
      bytes: new Uint8Array([1]),
    });
    expect(await adaptador.carregarImagem(documento.id, "i1")).not.toBeNull();
  });
});

describe("adaptador IndexedDB — migração da versão 1 para a 2 (passo 5.1.3)", () => {
  // Um banco criado antes do passo 5.1.3 tem só `documentos` e `versoes`. O
  // navegador de quem já usava o AURA está nesse estado: abrir na versão 2
  // tem de criar `presets` sem perder nada do que já estava gravado.
  it("cria a loja de presets e mantém os documentos gravados na versão 1", async () => {
    const nomeBanco = `teste-migracao-${crypto.randomUUID()}`;
    const documento = novoDocumento();
    documento.metadados.titulo = "Gravado na versão 1";

    await new Promise<void>((resolve, reject) => {
      const requisicao = indexedDB.open(nomeBanco, 1);
      requisicao.onupgradeneeded = () => {
        const banco = requisicao.result;
        banco.createObjectStore("documentos", { keyPath: "id" });
        banco
          .createObjectStore("versoes", { keyPath: "id" })
          .createIndex("documentoId", "documentoId");
      };
      requisicao.onsuccess = () => {
        const banco = requisicao.result;
        const transacao = banco.transaction("documentos", "readwrite");
        transacao
          .objectStore("documentos")
          .put({ id: documento.id, documento, atualizadoEm: new Date() });
        transacao.oncomplete = () => {
          banco.close();
          resolve();
        };
        transacao.onerror = () => reject(transacao.error as Error);
      };
      requisicao.onerror = () => reject(requisicao.error as Error);
    });

    const adaptador = await criarAdaptadorIndexedDB(nomeBanco);

    expect(await adaptador.carregarDocumento(documento.id)).toEqual(documento);
    expect(await adaptador.listarPresets()).toEqual([]);
    await adaptador.salvarPreset({ id: "p1", nome: "Universidade X", regras: {} });
    expect(await adaptador.listarPresets()).toHaveLength(1);
  });
});

describe("estados da sincronização no IndexedDB (passo 9.7.1)", () => {
  it("grava, lê, lista e exclui; sem conflito, o campo não fica", async () => {
    const estados = await criarEstadosIndexedDB(`teste-estados-${crypto.randomUUID()}`);
    expect(await estados.ler("a")).toBeNull();
    await estados.gravar({ id: "a", base: 1, alterado: 2, subido: 1, conflito: 3 });
    await estados.gravar({ id: "b", base: 0, alterado: 1, subido: 0, conflito: undefined });
    expect(await estados.ler("a")).toEqual({
      id: "a",
      base: 1,
      alterado: 2,
      subido: 1,
      conflito: 3,
    });
    expect(await estados.ler("b")).not.toHaveProperty("conflito");
    expect((await estados.listar()).map((estado) => estado.id).sort()).toEqual(["a", "b"]);
    await estados.excluir("a");
    expect(await estados.ler("a")).toBeNull();
  });

  it("o banco da versão 3 sobe para a 4 sem perder os documentos", async () => {
    const nomeBanco = `teste-migracao-v4-${crypto.randomUUID()}`;
    const documento = novoDocumento();
    await new Promise<void>((resolve, reject) => {
      const requisicao = indexedDB.open(nomeBanco, 3);
      requisicao.onupgradeneeded = () => {
        const banco = requisicao.result;
        banco.createObjectStore("documentos", { keyPath: "id" });
        banco
          .createObjectStore("versoes", { keyPath: "id" })
          .createIndex("documentoId", "documentoId");
        banco.createObjectStore("presets", { keyPath: "id" });
        banco
          .createObjectStore("imagens", { keyPath: "id" })
          .createIndex("documentoId", "documentoId");
      };
      requisicao.onsuccess = () => {
        const banco = requisicao.result;
        const transacao = banco.transaction("documentos", "readwrite");
        transacao
          .objectStore("documentos")
          .put({ id: documento.id, documento, atualizadoEm: new Date() });
        transacao.oncomplete = () => {
          banco.close();
          resolve();
        };
        transacao.onerror = () => reject(transacao.error as Error);
      };
      requisicao.onerror = () => reject(requisicao.error as Error);
    });

    const estados = await criarEstadosIndexedDB(nomeBanco);
    await estados.gravar({ id: documento.id, base: 0, alterado: 1, subido: 0 });
    const adaptador = await criarAdaptadorIndexedDB(nomeBanco);
    expect(await adaptador.carregarDocumento(documento.id)).toEqual(documento);
  });
});

describe("pendências da nuvem no IndexedDB (passo 9.7.5)", () => {
  const imagem = { tipo: "imagem" as const, documentoId: "d1", id: "i1" };

  it("a mesma chave substitui; concluir só tira se for a mesma", async () => {
    const pendencias = await criarPendenciasIndexedDB(`teste-pend-${crypto.randomUUID()}`);
    await pendencias.adicionar({ chave: "imagem:d1:i1", ordem: 1, pendencia: imagem });
    await pendencias.adicionar({ chave: "imagem:d1:i1", ordem: 2, pendencia: imagem });
    expect(await pendencias.listar()).toEqual([
      { chave: "imagem:d1:i1", ordem: 2, pendencia: imagem },
    ]);

    await pendencias.concluir({ chave: "imagem:d1:i1", ordem: 1, pendencia: imagem });
    expect(await pendencias.listar()).toHaveLength(1);
    await pendencias.concluir({ chave: "imagem:d1:i1", ordem: 2, pendencia: imagem });
    expect(await pendencias.listar()).toEqual([]);
  });

  it("o banco da versão 4 sobe para a 5 sem perder o estado da nuvem", async () => {
    const nomeBanco = `teste-migracao-v5-${crypto.randomUUID()}`;
    await new Promise<void>((resolve, reject) => {
      const requisicao = indexedDB.open(nomeBanco, 4);
      requisicao.onupgradeneeded = () => {
        const banco = requisicao.result;
        banco.createObjectStore("documentos", { keyPath: "id" });
        banco
          .createObjectStore("versoes", { keyPath: "id" })
          .createIndex("documentoId", "documentoId");
        banco.createObjectStore("presets", { keyPath: "id" });
        banco
          .createObjectStore("imagens", { keyPath: "id" })
          .createIndex("documentoId", "documentoId");
        banco.createObjectStore("nuvem", { keyPath: "id" });
      };
      requisicao.onsuccess = () => {
        const banco = requisicao.result;
        const transacao = banco.transaction("nuvem", "readwrite");
        transacao.objectStore("nuvem").put({ id: "d1", base: 3, alterado: 1, subido: 1 });
        transacao.oncomplete = () => {
          banco.close();
          resolve();
        };
        transacao.onerror = () => reject(transacao.error as Error);
      };
      requisicao.onerror = () => reject(requisicao.error as Error);
    });

    const pendencias = await criarPendenciasIndexedDB(nomeBanco);
    expect(await pendencias.listar()).toEqual([]);
    const estados = await criarEstadosIndexedDB(nomeBanco);
    expect(await estados.ler("d1")).toEqual({ id: "d1", base: 3, alterado: 1, subido: 1 });
  });
});

describe("migrarTrabalho: do banco sem conta para o da conta (passo 9.8)", () => {
  async function montar() {
    const origem = `teste-sem-conta-${crypto.randomUUID()}`;
    const destino = `teste-conta-${crypto.randomUUID()}`;
    const semConta = await criarAdaptadorIndexedDB(origem);
    const documento = novoDocumento();
    documento.metadados.titulo = "Meu TCC";
    await semConta.salvarDocumento(documento);
    const nomeada = await semConta.salvarVersao(documento, "Banca");
    const automatica = await semConta.salvarVersao(documento);
    await semConta.salvarImagem({
      id: "i1",
      documentoId: documento.id,
      formato: "png",
      largura: 4000,
      altura: 3000,
      bytes: new Uint8Array([1, 2, 3]),
    });
    return { origem, destino, semConta, documento, nomeada, automatica };
  }

  it("traz o trabalho, as versões (mesmos ids e datas) e as imagens, já marcados para subir", async () => {
    const { origem, destino, semConta, documento, nomeada, automatica } = await montar();
    const reduzir = async (imagem: { largura: number }) => ({ ...imagem, largura: 1900 });
    expect(await migrarTrabalho(origem, destino, documento.id, reduzir as never)).toBe(true);

    const conta = await criarAdaptadorIndexedDB(destino);
    expect(await conta.carregarDocumento(documento.id)).toEqual(documento);
    expect(await conta.listarVersoes(documento.id)).toEqual(
      await semConta.listarVersoes(documento.id),
    );
    expect((await conta.carregarImagem(documento.id, "i1"))?.largura).toBe(1900);

    const estado = await (await criarEstadosIndexedDB(destino)).ler(documento.id);
    expect(estado).toMatchObject({ base: 0, alterado: 1, subido: 0 });
    const [registro] = await semConta.listarDocumentos();
    expect(estado?.migradoEm).toBe(registro.atualizadoEm.getTime());

    const fila = (await (await criarPendenciasIndexedDB(destino)).listar()).map(
      ({ pendencia }) => `${pendencia.tipo}:${pendencia.id}`,
    );
    expect(fila.sort()).toEqual(["imagem:i1", `versao:${nomeada.id}`].sort());
    expect(fila).not.toContain(`versao:${automatica.id}`);

    // A origem fica como estava.
    expect(await semConta.carregarDocumento(documento.id)).toEqual(documento);
    expect((await semConta.carregarImagem(documento.id, "i1"))?.largura).toBe(4000);
  });

  it("repetir é seguro, e o que não existe na origem não é trazido", async () => {
    const { origem, destino, documento } = await montar();
    await migrarTrabalho(origem, destino, documento.id);
    await migrarTrabalho(origem, destino, documento.id);
    expect(await (await criarAdaptadorIndexedDB(destino)).listarDocumentos()).toHaveLength(1);
    expect(await migrarTrabalho(origem, destino, "nao-existe")).toBe(false);
  });

  it("falhou ao preparar uma imagem: nada é trazido", async () => {
    const { origem, destino, documento } = await montar();
    await expect(
      migrarTrabalho(origem, destino, documento.id, async () => {
        throw new Error("sem canvas");
      }),
    ).rejects.toThrow();
    expect(await (await criarAdaptadorIndexedDB(destino)).listarDocumentos()).toEqual([]);
    expect(await (await criarPendenciasIndexedDB(destino)).listar()).toEqual([]);
  });
});
