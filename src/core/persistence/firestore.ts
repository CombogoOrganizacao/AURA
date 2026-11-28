import {
  Bytes,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  runTransaction,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from "firebase/firestore";

import type { Documento } from "../document/types";
import {
  comprimirDocumento,
  dividirEmPartes,
  ErroConteudo,
  juntarPartes,
  lerDocumentoComprimido,
  MAXIMO_PARTES,
} from "../nuvem/conteudo";
import { erroDaNuvem, ErroNuvem } from "../nuvem/erros";
import type { PresetInstituicao } from "../rules/types";
import type {
  AdaptadorPersistencia,
  ImagemArmazenada,
  ResumoDocumento,
  ResumoVersao,
} from "./types";
import { maisRecentePrimeiro } from "./versions";

// Adaptador `AdaptadorPersistencia` sobre o Firestore (passo 9.4,
// docs/to-do-nuvem.md). Os caminhos e os campos são os de
// `firebase/firestore.rules`.
//
// **Sempre o servidor, nunca o cache.** Sem rede, `getDocs` responde uma lista
// vazia, e a tela diria que não há trabalhos; `setDoc` espera para sempre, e a
// tela ficaria em "salvando". Por isso as leituras são `...FromServer` e toda
// gravação é transação: as duas desistem em segundos, e a falha chega a quem
// chamou.
//
// **Tudo ou nada.** Um trabalho e as partes dele vão na mesma transação.

// O trabalho e de que revisão da nuvem ele é.
export interface DocumentoDaNuvem {
  documento: Documento;
  revisao: number;
}

export interface ResumoDaNuvem extends ResumoDocumento {
  revisao: number;
}

export interface AdaptadorFirestore extends AdaptadorPersistencia {
  carregarDaNuvem(id: string): Promise<DocumentoDaNuvem | null>;
  listarDaNuvem(): Promise<ResumoDaNuvem[]>;
  // Grava se a nuvem ainda está na revisão `base` (0: ainda não existe lá), e
  // devolve a nova. Senão, `ErroNuvem` de conflito, e nada é gravado.
  salvarSobre(documento: Documento, base: number): Promise<number>;
  // Exclui se a nuvem ainda está na revisão `base`: uma mudança feita em outro
  // computador depois disso não é apagada (conflito, e nada sai).
  excluirSobre(id: string, base: number): Promise<void>;
  // Grava a versão com o id e a data que ela tem no navegador (passo 9.7.5): os
  // dois computadores sabem que é a mesma. Se já está lá, não faz nada (as regras
  // não deixam regravar uma versão, e repetir depois de uma falha é normal).
  salvarVersaoComo(documentoId: string, resumo: ResumoVersao, documento: Documento): Promise<void>;
}

// O registro diz quantas partes tem; o número vem da rede e comanda quantas
// leituras fazer.
function quantasPartes(dados: DocumentData): number {
  const { partes } = dados;
  if (!Number.isInteger(partes) || partes < 1 || partes > MAXIMO_PARTES) {
    throw new ErroConteudo("corrompido");
  }
  return partes as number;
}

function bytesDe(dados: DocumentData | undefined): Uint8Array | undefined {
  return dados?.bytes instanceof Bytes ? dados.bytes.toUint8Array() : undefined;
}

export function criarAdaptadorFirestore(banco: Firestore, uid: string): AdaptadorFirestore {
  const raiz = `users/${uid}`;
  const documentos = () => collection(banco, `${raiz}/documents`);
  const refDocumento = (id: string) => doc(documentos(), id);
  const versoesDe = (id: string) => collection(refDocumento(id), "versions");
  const imagensDe = (id: string) => collection(refDocumento(id), "images");
  const presets = () => collection(banco, `${raiz}/presets`);
  const parte = (dono: DocumentReference, n: number) => doc(dono, "parts", String(n));

  // De que revisão é cada trabalho que este adaptador leu ou gravou. É a base
  // de `salvarDocumento`, que não a recebe: gravar sem ter lido o que está lá
  // é conflito, e não sobrescrita.
  const revisoes = new Map<string, number>();

  async function tentar<T>(acao: () => Promise<T>): Promise<T> {
    try {
      return await acao();
    } catch (causa) {
      throw erroDaNuvem(causa);
    }
  }

  const transacao = <T>(acao: (t: Transaction) => Promise<T>) =>
    tentar(() => runTransaction(banco, acao));

  function gravarPartes(
    t: Transaction,
    dono: DocumentReference,
    partes: readonly Uint8Array[],
    antes: number,
  ) {
    partes.forEach((bytes, n) => t.set(parte(dono, n), { bytes: Bytes.fromUint8Array(bytes) }));
    // O que sobrou de uma gravação anterior, maior.
    for (let n = partes.length; n < antes; n++) t.delete(parte(dono, n));
  }

  function apagarComPartes(t: Transaction, dono: DocumentReference, quantas: number) {
    for (let n = 0; n < quantas; n++) t.delete(parte(dono, n));
    t.delete(dono);
  }

  // Numa transação, para o registro e as partes serem da mesma gravação.
  async function lerPartes(t: Transaction, dono: DocumentReference, quantas: number) {
    const lidas = await Promise.all(
      Array.from({ length: quantas }, (_, n) => t.get(parte(dono, n))),
    );
    return lidas.map((lida) => bytesDe(lida.data()));
  }

  async function carregarDaNuvem(id: string): Promise<DocumentoDaNuvem | null> {
    const lido = await transacao(async (t) => {
      const registro = (await t.get(refDocumento(id))).data();
      if (!registro) return null;
      return { registro, partes: await lerPartes(t, refDocumento(id), quantasPartes(registro)) };
    });
    if (!lido) {
      revisoes.delete(id);
      return null;
    }

    const documento = await lerDocumentoComprimido(id, {
      formato: lido.registro.formato,
      quantas: lido.registro.partes,
      tamanho: lido.registro.tamanho,
      partes: lido.partes,
    });
    const revisao = lido.registro.revisao as number;
    revisoes.set(id, revisao);
    return { documento, revisao };
  }

  // Dois gravando no mesmo instante: a regra da revisão recusa o segundo antes
  // de o SDK notar a disputa, e a recusa chega como falta de acesso. Ler de novo
  // diz qual das duas foi.
  async function mudouNoMeio(ref: DocumentReference, base: number, erro: unknown) {
    if (!(erro instanceof ErroNuvem) || erro.codigo !== "sem-acesso") return false;
    try {
      return ((await getDocFromServer(ref)).data()?.revisao ?? 0) !== base;
    } catch {
      return false;
    }
  }

  async function salvarSobre(documento: Documento, base: number): Promise<number> {
    const { partes, ...conteudo } = await comprimirDocumento(documento);
    const ref = refDocumento(documento.id);
    const titulo = documento.metadados.titulo;

    const revisao = await transacao(async (t) => {
      const atual = (await t.get(ref)).data();
      // O SDK repete a transação se outro gravar no meio, e esta conferência
      // se repete com ela: o segundo a chegar não passa daqui.
      if ((atual?.revisao ?? 0) !== base) throw new ErroNuvem("conflito");

      const nova = base + 1;
      t.set(ref, {
        // O título serve só à lista; o de verdade está no conteúdo.
        titulo: titulo.slice(0, 1000),
        atualizadoEm: Timestamp.now(),
        revisao: nova,
        ...conteudo,
        partes: partes.length,
      });
      gravarPartes(t, ref, partes, atual ? quantasPartes(atual) : 0);
      return nova;
    }).catch(async (erro: unknown) => {
      throw (await mudouNoMeio(ref, base, erro))
        ? new ErroNuvem("conflito", { cause: erro })
        : erro;
    });
    revisoes.set(documento.id, revisao);
    return revisao;
  }

  async function listarDaNuvem(): Promise<ResumoDaNuvem[]> {
    const lidos = await tentar(() => getDocsFromServer(documentos()));
    return lidos.docs.map((lido) => {
      const { titulo, atualizadoEm, revisao } = lido.data();
      return {
        id: lido.id,
        titulo: String(titulo),
        atualizadoEm: (atualizadoEm as Timestamp).toDate(),
        revisao: revisao as number,
      };
    });
  }

  // Versões e imagens de um trabalho, uma a uma.
  async function apagarFilhos(id: string) {
    for (const filhos of [versoesDe(id), imagensDe(id)]) {
      const lidos = await tentar(() => getDocsFromServer(filhos));
      for (const filho of lidos.docs) {
        await transacao(async (t) => {
          apagarComPartes(t, filho.ref, quantasPartes(filho.data()));
        });
      }
    }
  }

  // O registro sai primeiro, conferido, e o resto depois. Interrompida, a lista
  // já não o mostra, e repetir termina a limpeza: sem o registro, só os filhos.
  // Se outro computador o gravou de novo no meio, o registro dele tem outra
  // revisão, e nada dele é apagado.
  async function excluirSobre(id: string, base: number) {
    const ref = refDocumento(id);
    await transacao(async (t) => {
      const registro = (await t.get(ref)).data();
      if (!registro) return;
      if (registro.revisao !== base) throw new ErroNuvem("conflito");
      apagarComPartes(t, ref, quantasPartes(registro));
    });
    revisoes.delete(id);
    await apagarFilhos(id);
  }

  async function salvarVersaoComo(documentoId: string, resumo: ResumoVersao, documento: Documento) {
    const { partes, ...conteudo } = await comprimirDocumento(documento);
    const ref = doc(versoesDe(documentoId), resumo.id);
    await transacao(async (t) => {
      if ((await t.get(ref)).exists()) return;
      t.set(ref, {
        criadoEm: Timestamp.fromDate(resumo.criadoEm),
        automatica: resumo.automatica,
        ...(resumo.nome === undefined ? {} : { nome: resumo.nome }),
        ...conteudo,
        partes: partes.length,
      });
      gravarPartes(t, ref, partes, 0);
    });
  }

  return {
    carregarDaNuvem,
    salvarSobre,
    listarDaNuvem,
    excluirSobre,
    salvarVersaoComo,

    async salvarDocumento(documento) {
      await salvarSobre(documento, revisoes.get(documento.id) ?? 0);
    },

    async carregarDocumento(id) {
      return (await carregarDaNuvem(id))?.documento ?? null;
    },

    async listarDocumentos(): Promise<ResumoDocumento[]> {
      return (await listarDaNuvem()).map(({ id, titulo, atualizadoEm }) => ({
        id,
        titulo,
        atualizadoEm,
      }));
    },

    async listarVersoes(documentoId) {
      const lidas = await tentar(() => getDocsFromServer(versoesDe(documentoId)));
      return maisRecentePrimeiro(
        lidas.docs.map((lida): ResumoVersao => {
          const { criadoEm, nome, automatica } = lida.data();
          return {
            id: lida.id,
            criadoEm: (criadoEm as Timestamp).toDate(),
            nome: nome as string | undefined,
            automatica: automatica as boolean,
          };
        }),
      );
    },

    async salvarVersao(documento, nome) {
      const resumo: ResumoVersao = {
        id: crypto.randomUUID(),
        criadoEm: new Date(),
        nome,
        automatica: nome === undefined,
      };
      await salvarVersaoComo(documento.id, resumo, documento);
      return resumo;
    },

    async carregarVersao(documentoId, versaoId) {
      const ref = doc(versoesDe(documentoId), versaoId);
      const lido = await transacao(async (t) => {
        const registro = (await t.get(ref)).data();
        if (!registro) return null;
        return { registro, partes: await lerPartes(t, ref, quantasPartes(registro)) };
      });
      if (!lido) return null;
      return lerDocumentoComprimido(documentoId, {
        formato: lido.registro.formato,
        quantas: lido.registro.partes,
        tamanho: lido.registro.tamanho,
        partes: lido.partes,
      });
    },

    async excluirVersao(documentoId, versaoId) {
      const ref = doc(versoesDe(documentoId), versaoId);
      await transacao(async (t) => {
        const registro = (await t.get(ref)).data();
        if (registro) apagarComPartes(t, ref, quantasPartes(registro));
      });
    },

    // Versões e imagens primeiro, uma a uma, e o trabalho por último: se parar
    // no meio, ele continua na lista, e excluir de novo termina o serviço. Ao
    // contrário, o resto ficaria ocupando espaço sem ninguém o alcançar.
    async excluirDocumento(id) {
      await apagarFilhos(id);
      const ref = refDocumento(id);
      await transacao(async (t) => {
        const registro = (await t.get(ref)).data();
        if (registro) apagarComPartes(t, ref, quantasPartes(registro));
      });
      revisoes.delete(id);
    },

    async salvarImagem(imagem) {
      const ref = doc(imagensDe(imagem.documentoId), imagem.id);
      const partes = dividirEmPartes(imagem.bytes);
      await transacao(async (t) => {
        const antes = (await t.get(ref)).data();
        t.set(ref, {
          formato: imagem.formato,
          largura: imagem.largura,
          altura: imagem.altura,
          ...(imagem.larguraOriginal === undefined
            ? {}
            : { larguraOriginal: imagem.larguraOriginal }),
          ...(imagem.alturaOriginal === undefined ? {} : { alturaOriginal: imagem.alturaOriginal }),
          partes: partes.length,
          tamanho: imagem.bytes.length,
        });
        gravarPartes(t, ref, partes, antes ? quantasPartes(antes) : 0);
      });
    },

    async carregarImagem(documentoId, id) {
      const ref = doc(imagensDe(documentoId), id);
      const lida = await transacao(async (t) => {
        const registro = (await t.get(ref)).data();
        if (!registro) return null;
        return { registro, partes: await lerPartes(t, ref, quantasPartes(registro)) };
      });
      if (!lida) return null;
      const { partes: quantas, tamanho, ...dados } = lida.registro;
      return {
        ...(dados as Omit<ImagemArmazenada, "id" | "documentoId" | "bytes">),
        id,
        documentoId,
        bytes: juntarPartes(lida.partes, { quantas, tamanho }),
      };
    },

    async salvarPreset(preset) {
      const ref = doc(presets(), preset.id);
      await transacao(async (t) => {
        t.set(ref, { nome: preset.nome, regras: JSON.stringify(preset.regras) });
      });
    },

    async listarPresets() {
      const lidos = await tentar(() => getDocsFromServer(presets()));
      return lidos.docs.map((lido): PresetInstituicao => {
        const { nome, regras } = lido.data();
        return {
          id: lido.id,
          nome: String(nome),
          regras: JSON.parse(String(regras)) as PresetInstituicao["regras"],
        };
      });
    },

    async excluirPreset(id) {
      await transacao(async (t) => {
        t.delete(doc(presets(), id));
      });
    },
  };
}
