import type { Documento } from "../document/types";
import {
  chaveDaPendencia,
  type EstadosSincronia,
  type EstadoTrabalho,
  type Pendencia,
  type PendenciaGuardada,
  type PendenciasNuvem,
} from "../nuvem/sincronia";
import type { PresetInstituicao } from "../rules/types";
import type {
  AdaptadorPersistencia,
  ImagemArmazenada,
  ResumoDocumento,
  ResumoVersao,
} from "./types";
import { maisRecentePrimeiro } from "./versions";

const NOME_BANCO_PADRAO = "aura";
// 2 desde o passo 5.1.3 (loja `presets`), 3 desde o 6.1.2 (loja `imagens`), 4
// desde o 9.7.1 (loja `nuvem`), 5 desde o 9.7.5 (loja `pendencias`).
// `onupgradeneeded` cria só a loja que falta,
// então um banco antigo sobe sem perder documento nem versão — há teste para
// isso em `indexeddb.test.ts`.
const VERSAO_BANCO = 5;
const LOJA_DOCUMENTOS = "documentos";
const LOJA_VERSOES = "versoes";
const LOJA_PRESETS = "presets";
const LOJA_IMAGENS = "imagens";
// O que a sincronização sabe de cada trabalho (`nuvem/sincronia.ts`).
const LOJA_NUVEM = "nuvem";
// O que falta levar à nuvem além dos trabalhos (`nuvem/sincronia.ts`).
const LOJA_PENDENCIAS = "pendencias";
const INDICE_VERSOES_POR_DOCUMENTO = "documentoId";
const INDICE_IMAGENS_POR_DOCUMENTO = "documentoId";

interface RegistroDocumento {
  id: string;
  documento: Documento;
  atualizadoEm: Date;
}

interface RegistroVersao {
  id: string;
  documentoId: string;
  documento: Documento;
  criadoEm: Date;
  nome?: string;
  automatica: boolean;
}

function promisificar<T>(requisicao: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    requisicao.onsuccess = () => resolve(requisicao.result);
    requisicao.onerror = () => reject(requisicao.error as Error);
  });
}

function abrirBanco(nomeBanco: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const requisicao = indexedDB.open(nomeBanco, VERSAO_BANCO);
    requisicao.onupgradeneeded = () => {
      const banco = requisicao.result;
      if (!banco.objectStoreNames.contains(LOJA_DOCUMENTOS)) {
        banco.createObjectStore(LOJA_DOCUMENTOS, { keyPath: "id" });
      }
      if (!banco.objectStoreNames.contains(LOJA_VERSOES)) {
        const lojaVersoes = banco.createObjectStore(LOJA_VERSOES, { keyPath: "id" });
        lojaVersoes.createIndex(INDICE_VERSOES_POR_DOCUMENTO, "documentoId");
      }
      if (!banco.objectStoreNames.contains(LOJA_PRESETS)) {
        banco.createObjectStore(LOJA_PRESETS, { keyPath: "id" });
      }
      if (!banco.objectStoreNames.contains(LOJA_IMAGENS)) {
        const lojaImagens = banco.createObjectStore(LOJA_IMAGENS, { keyPath: "id" });
        lojaImagens.createIndex(INDICE_IMAGENS_POR_DOCUMENTO, "documentoId");
      }
      if (!banco.objectStoreNames.contains(LOJA_NUVEM)) {
        banco.createObjectStore(LOJA_NUVEM, { keyPath: "id" });
      }
      if (!banco.objectStoreNames.contains(LOJA_PENDENCIAS)) {
        banco.createObjectStore(LOJA_PENDENCIAS, { keyPath: "chave" });
      }
    };
    requisicao.onsuccess = () => {
      const banco = requisicao.result;
      // Outra conexão quer apagar o banco ou mudar a versão (excluir a conta,
      // passo 9.9; outra aba numa versão nova): esta sai da frente, em vez de
      // travar a outra para sempre.
      banco.onversionchange = () => banco.close();
      resolve(banco);
    };
    requisicao.onerror = () => reject(requisicao.error as Error);
  });
}

// Adaptador `AdaptadorPersistencia` sobre IndexedDB — o que faz "recarregar
// a página traz o documento de volta" (ver docs/aura-decisoes-e-pendencias.md
// §1.11). `nomeBanco` só existe para a suíte de contrato isolar um teste do
// outro sem colidir no mesmo banco; em produção usa sempre o nome padrão.
//
// Cada método abre a própria transação e não faz `await` no meio dela antes
// de terminar — misturar `await` com uma transação IndexedDB em aberto é o
// jeito clássico de ela fechar sozinha antes da hora.
export async function criarAdaptadorIndexedDB(
  nomeBanco: string = NOME_BANCO_PADRAO,
): Promise<AdaptadorPersistencia> {
  const banco = await abrirBanco(nomeBanco);

  function loja(nome: string, modo: IDBTransactionMode) {
    return banco.transaction(nome, modo).objectStore(nome);
  }

  return {
    async salvarDocumento(documento) {
      const registro: RegistroDocumento = {
        id: documento.id,
        documento,
        atualizadoEm: new Date(),
      };
      const destino = loja(LOJA_DOCUMENTOS, "readwrite");
      const gravacao = promisificar(destino.put(registro));
      // Sem esperar o navegador notar que não vem mais nada: ao sair da página,
      // ele derruba a transação ainda aberta, e a última edição com ela.
      destino.transaction.commit();
      await gravacao;
    },

    async carregarDocumento(id) {
      const registro = await promisificar<RegistroDocumento | undefined>(
        loja(LOJA_DOCUMENTOS, "readonly").get(id),
      );
      return registro?.documento ?? null;
    },

    async listarDocumentos(): Promise<ResumoDocumento[]> {
      const registros = await promisificar<RegistroDocumento[]>(
        loja(LOJA_DOCUMENTOS, "readonly").getAll(),
      );
      return registros.map((registro) => ({
        id: registro.id,
        titulo: registro.documento.metadados.titulo,
        atualizadoEm: registro.atualizadoEm,
      }));
    },

    async listarVersoes(documentoId): Promise<ResumoVersao[]> {
      const indice = loja(LOJA_VERSOES, "readonly").index(INDICE_VERSOES_POR_DOCUMENTO);
      const registros = await promisificar<RegistroVersao[]>(indice.getAll(documentoId));
      // O índice devolve na ordem da chave, que é um UUID: a ordem do
      // histórico vem de `criadoEm`.
      return maisRecentePrimeiro(registros.map(resumir));
    },

    async salvarVersao(documento, nome) {
      const registro: RegistroVersao = {
        id: crypto.randomUUID(),
        documentoId: documento.id,
        documento,
        criadoEm: new Date(),
        nome,
        automatica: nome === undefined,
      };
      await promisificar(loja(LOJA_VERSOES, "readwrite").add(registro));
      return resumir(registro);
    },

    async carregarVersao(documentoId, versaoId) {
      const registro = await promisificar<RegistroVersao | undefined>(
        loja(LOJA_VERSOES, "readonly").get(versaoId),
      );
      // A chave da loja é só o id da versão; conferir o dono mantém o
      // contrato igual ao do Firestore, onde a versão mora sob o documento.
      return registro?.documentoId === documentoId ? registro.documento : null;
    },

    async excluirVersao(documentoId, versaoId) {
      const registro = await promisificar<RegistroVersao | undefined>(
        loja(LOJA_VERSOES, "readonly").get(versaoId),
      );
      if (registro?.documentoId !== documentoId) return;
      await promisificar(loja(LOJA_VERSOES, "readwrite").delete(versaoId));
    },

    async excluirDocumento(id) {
      await promisificar(loja(LOJA_DOCUMENTOS, "readwrite").delete(id));

      // Sem chave estrangeira no IndexedDB — a cascata para as versões é
      // manual: acha as chaves pelo índice, depois apaga uma a uma.
      const indice = loja(LOJA_VERSOES, "readonly").index(INDICE_VERSOES_POR_DOCUMENTO);
      const chaves = await promisificar<IDBValidKey[]>(indice.getAllKeys(id));
      for (const chave of chaves) {
        await promisificar(loja(LOJA_VERSOES, "readwrite").delete(chave));
      }

      // A mesma cascata para as imagens (6.1.2).
      const indiceImagens = loja(LOJA_IMAGENS, "readonly").index(INDICE_IMAGENS_POR_DOCUMENTO);
      const chavesImagens = await promisificar<IDBValidKey[]>(indiceImagens.getAllKeys(id));
      for (const chave of chavesImagens) {
        await promisificar(loja(LOJA_IMAGENS, "readwrite").delete(chave));
      }
    },

    async salvarImagem(imagem) {
      await promisificar(loja(LOJA_IMAGENS, "readwrite").put(imagem));
    },

    async carregarImagem(documentoId, id) {
      const imagem = await promisificar<ImagemArmazenada | undefined>(
        loja(LOJA_IMAGENS, "readonly").get(id),
      );
      // A chave é só o id; conferir o dono mantém o contrato igual ao do
      // Firestore, onde a imagem mora sob o documento.
      return imagem?.documentoId === documentoId ? imagem : null;
    },

    async salvarPreset(preset) {
      await promisificar(loja(LOJA_PRESETS, "readwrite").put(preset));
    },

    async listarPresets() {
      return promisificar<PresetInstituicao[]>(loja(LOJA_PRESETS, "readonly").getAll());
    },

    async excluirPreset(id) {
      await promisificar(loja(LOJA_PRESETS, "readwrite").delete(id));
    },
  };
}

function resumir({ id, criadoEm, nome, automatica }: RegistroVersao): ResumoVersao {
  return { id, criadoEm, nome, automatica };
}

// O estado da sincronização de cada trabalho, no mesmo banco que ele (passo
// 9.7.1): uma conta, um banco (`nuvem/bancoLocal.ts`).
export async function criarEstadosIndexedDB(
  nomeBanco: string = NOME_BANCO_PADRAO,
): Promise<EstadosSincronia> {
  const banco = await abrirBanco(nomeBanco);
  const loja = (modo: IDBTransactionMode) =>
    banco.transaction(LOJA_NUVEM, modo).objectStore(LOJA_NUVEM);

  return {
    async ler(id) {
      return (await promisificar<EstadoTrabalho | undefined>(loja("readonly").get(id))) ?? null;
    },
    async gravar(estado) {
      const copia = { ...estado };
      if (copia.conflito === undefined) delete copia.conflito;
      if (!copia.excluido) delete copia.excluido;
      await promisificar(loja("readwrite").put(copia));
    },
    async excluir(id) {
      await promisificar(loja("readwrite").delete(id));
    },
    listar() {
      return promisificar<EstadoTrabalho[]>(loja("readonly").getAll());
    },
  };
}

// A fila do que falta levar à nuvem além dos trabalhos (passo 9.7.5).
export async function criarPendenciasIndexedDB(
  nomeBanco: string = NOME_BANCO_PADRAO,
): Promise<PendenciasNuvem> {
  const banco = await abrirBanco(nomeBanco);
  const loja = (modo: IDBTransactionMode) =>
    banco.transaction(LOJA_PENDENCIAS, modo).objectStore(LOJA_PENDENCIAS);

  return {
    async adicionar(guardada) {
      await promisificar(loja("readwrite").put(guardada));
    },
    listar() {
      return promisificar<PendenciaGuardada[]>(loja("readonly").getAll());
    },
    // Ler e tirar na mesma transação: nada entra no meio.
    concluir({ chave, ordem }) {
      return new Promise((resolve, reject) => {
        const destino = loja("readwrite");
        const leitura = destino.get(chave);
        leitura.onsuccess = () => {
          if ((leitura.result as PendenciaGuardada | undefined)?.ordem === ordem) {
            destino.delete(chave);
          }
        };
        destino.transaction.oncomplete = () => resolve();
        destino.transaction.onerror = () => reject(destino.transaction.error as Error);
      });
    },
  };
}

// Traz um trabalho de um banco do navegador para outro (passo 9.8: do sem conta
// para o da conta), com as versões e as imagens, nos mesmos ids e datas, e já
// marcado para subir: o trabalho pendente, e as imagens e versões nomeadas na
// fila. Uma transação só no destino: ou vem tudo, ou nada, e repetir é seguro.
// A origem não é tocada; ela só sai depois de conferida na nuvem.
//
// `prepararImagem`: a redução das imagens grandes (`src/lib/reduzirImagem.ts`),
// que precisa do navegador e por isso vem de fora.
export async function migrarTrabalho(
  origem: string,
  destino: string,
  id: string,
  prepararImagem: (imagem: ImagemArmazenada) => Promise<ImagemArmazenada> = async (imagem) =>
    imagem,
): Promise<boolean> {
  const de = await abrirBanco(origem);
  const ler = <T>(loja: string, consulta: (l: IDBObjectStore) => IDBRequest<T>) =>
    promisificar(consulta(de.transaction(loja, "readonly").objectStore(loja)));

  const registro = await ler<RegistroDocumento | undefined>(LOJA_DOCUMENTOS, (l) => l.get(id));
  if (!registro) return false;
  const versoes = await ler<RegistroVersao[]>(LOJA_VERSOES, (l) =>
    l.index(INDICE_VERSOES_POR_DOCUMENTO).getAll(id),
  );
  const imagens = await Promise.all(
    (
      await ler<ImagemArmazenada[]>(LOJA_IMAGENS, (l) =>
        l.index(INDICE_IMAGENS_POR_DOCUMENTO).getAll(id),
      )
    ).map(prepararImagem),
  );

  let ordem = Date.now();
  const fila: PendenciaGuardada[] = [
    ...imagens.map((imagem): Pendencia => ({ tipo: "imagem", documentoId: id, id: imagem.id })),
    ...versoes
      .filter((versao) => !versao.automatica)
      .map((versao): Pendencia => ({ tipo: "versao", documentoId: id, id: versao.id })),
  ].map((pendencia) => ({ chave: chaveDaPendencia(pendencia), ordem: ordem++, pendencia }));
  const estado: EstadoTrabalho = {
    id,
    base: 0,
    alterado: 1,
    subido: 0,
    migradoEm: registro.atualizadoEm.getTime(),
  };

  const para = await abrirBanco(destino);
  const lojas = [LOJA_VERSOES, LOJA_IMAGENS, LOJA_NUVEM, LOJA_PENDENCIAS, LOJA_DOCUMENTOS];
  await new Promise<void>((resolve, reject) => {
    const transacao = para.transaction(lojas, "readwrite");
    for (const versao of versoes) transacao.objectStore(LOJA_VERSOES).put(versao);
    for (const imagem of imagens) transacao.objectStore(LOJA_IMAGENS).put(imagem);
    for (const guardada of fila) transacao.objectStore(LOJA_PENDENCIAS).put(guardada);
    transacao.objectStore(LOJA_NUVEM).put(estado);
    transacao.objectStore(LOJA_DOCUMENTOS).put(registro);
    transacao.oncomplete = () => resolve();
    transacao.onerror = () => reject(transacao.error as Error);
    transacao.onabort = () => reject(transacao.error as Error);
  });
  de.close();
  para.close();
  return true;
}
