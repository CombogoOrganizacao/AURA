import type { Documento } from "../document/types";
import type { DocumentoDaNuvem } from "../persistence/firestore";
import type { AdaptadorPersistencia } from "../persistence/types";
import { registrarVersao, substituirDocumento } from "../persistence/versions";
import { ErroNuvem } from "./erros";

// Sincronização, local primeiro (passo 9.7, docs/to-do-nuvem.md).
//
// A tela continua gravando no navegador, como sempre: o autosave a cada pausa,
// **sem nunca esperar a rede**. A nuvem recebe uma cópia no máximo uma vez por
// minuto por trabalho, mais as que a tela pedir (ao sair do editor). A cota
// gratuita é de 20 mil escritas por dia, somando todos os alunos, e o autosave
// na nuvem a gastaria em horas.
//
// **Nada é sobrescrito.** Cada trabalho guarda de que revisão da nuvem ele
// partiu (`base`). Se outro computador gravou depois, a nuvem recusa
// (`ErroNuvem("conflito")`); a cópia de lá vira uma versão nomeada no histórico
// daqui, e o trabalho para de subir até o usuário escolher qual fica.
//
// Só `setTimeout`, como `versaoAutomatica.ts`: por isso fica em `src/core` e é
// testado com timers falsos.

export const INTERVALO_SUBIDA_MS = 60_000;
// A cota volta no dia seguinte, mas não se sabe a hora: tenta de tempos em
// tempos, sem gastar o que sobrar da cota dos outros.
export const ESPERA_COTA_MS = 15 * 60_000;
// Abrir um trabalho espera a nuvem até isto; depois, abre o do navegador.
export const ESPERA_NUVEM_MS = 8_000;
// Ao sair do editor, a última gravação chega logo depois do pedido de subir
// (`useAutosave` grava o que esperava ao desmontar): ela também sobe já.
export const JANELA_AO_SAIR_MS = 3_000;

export const NOME_COPIA_DE_OUTRO = "Cópia de outro computador";
export const NOME_COPIA_DESTE = "Cópia deste computador";

// O que se sabe de cada trabalho em relação à nuvem. Fica no navegador, ao lado
// do trabalho, e sobrevive a fechar a página.
export interface EstadoTrabalho {
  id: string;
  // A revisão da nuvem de que o trabalho daqui descende. 0: nunca subiu.
  base: number;
  // Contam as gravações locais. Pendente enquanto `alterado > subido`: uma
  // gravação feita durante a subida não se perde.
  alterado: number;
  subido: number;
  // A revisão da nuvem que divergiu, à espera da escolha do usuário.
  conflito?: number;
}

export interface EstadosSincronia {
  ler(id: string): Promise<EstadoTrabalho | null>;
  gravar(estado: EstadoTrabalho): Promise<void>;
  excluir(id: string): Promise<void>;
  listar(): Promise<EstadoTrabalho[]>;
}

// O que a sincronização usa do adaptador Firestore (`persistence/firestore.ts`).
export interface NuvemDeTrabalhos {
  carregarDaNuvem(id: string): Promise<DocumentoDaNuvem | null>;
  salvarSobre(documento: Documento, base: number): Promise<number>;
}

// O que a tela mostra de um trabalho.
export type SituacaoNuvem =
  // A nuvem tem o que está aqui.
  | "em-dia"
  // Mudou aqui, e sobe em até um minuto.
  | "pendente"
  | "enviando"
  // Os dois abaixo: o trabalho continua salvo no navegador, e sobe depois.
  | "sem-rede"
  | "cota"
  // Sessão vencida ou e-mail não confirmado. Tenta de novo na próxima mudança.
  | "sem-acesso"
  // Outro computador gravou depois: o usuário escolhe.
  | "conflito"
  // Grande demais, ou a nuvem respondeu o que não devia.
  | "erro";

export interface Sincronia {
  // O que a tela usa no lugar do adaptador do navegador.
  adaptador: AdaptadorPersistencia;
  situacao(id: string): SituacaoNuvem | null;
  // Avisado a cada mudança de situação. Devolve como parar.
  observar(avisar: (id: string, situacao: SituacaoNuvem) => void): () => void;
  // Sobe já, sem esperar o minuto: ao sair do editor. A gravação que chegar
  // logo em seguida também sobe já.
  subirAgora(id: string): Promise<void>;
  // A rede voltou: tenta de novo o que parou por ela ou pela cota.
  tentarDeNovo(): void;
  // Sobe o que ficou pendente de outra vez que o AURA foi aberto.
  retomar(): Promise<void>;
  // Conflito: fica o trabalho daqui. O de lá já está no histórico.
  manterEste(id: string): Promise<void>;
  // Conflito: fica o de lá. O daqui vai para o histórico. Devolve o trabalho
  // que passou a valer, para a tela o mostrar.
  usarOutro(id: string): Promise<Documento>;
  encerrar(): void;
}

interface OpcoesSincronia {
  local: AdaptadorPersistencia;
  estados: EstadosSincronia;
  nuvem: NuvemDeTrabalhos;
}

const igual = (a: Documento, b: Documento) => JSON.stringify(a) === JSON.stringify(b);
const pendente = (estado: EstadoTrabalho) => estado.alterado > estado.subido;
const novo = (id: string): EstadoTrabalho => ({ id, base: 0, alterado: 0, subido: 0 });

function situacaoDoErro(erro: unknown): SituacaoNuvem {
  if (erro instanceof ErroNuvem) {
    if (erro.codigo === "sem-rede") return "sem-rede";
    if (erro.codigo === "cota") return "cota";
    if (erro.codigo === "sem-acesso") return "sem-acesso";
  }
  return "erro";
}

const ehConflito = (erro: unknown) => erro instanceof ErroNuvem && erro.codigo === "conflito";

// Uma fila por chave: o que entra espera o anterior da mesma chave.
function criarFilas() {
  const filas = new Map<string, Promise<unknown>>();
  return <T>(id: string, acao: () => Promise<T>): Promise<T> => {
    const esta = (filas.get(id) ?? Promise.resolve()).then(acao, acao);
    filas.set(
      id,
      esta.catch(() => undefined),
    );
    return esta;
  };
}

export function criarSincronia({ local, estados, nuvem }: OpcoesSincronia): Sincronia {
  const situacoes = new Map<string, SituacaoNuvem>();
  const observadores = new Set<(id: string, situacao: SituacaoNuvem) => void>();
  const temporizadores = new Map<string, ReturnType<typeof setTimeout>>();
  const ultimaSubida = new Map<string, number>();
  const pedidosAoSair = new Map<string, number>();
  // Os que estão subindo agora. Abrir um deles não espera a subida: o que sobe
  // é o que está no navegador.
  const subindo = new Set<string>();
  // Duas filas por trabalho. A da nuvem: duas subidas juntas partiriam da mesma
  // base, e a segunda seria um conflito consigo mesma. A do estado: ler, mudar
  // e gravar sem perder uma mudança no meio. A do estado nunca espera a rede, e
  // por isso gravar no navegador nunca espera.
  const naFilaDaNuvem = criarFilas();
  const naFilaDoEstado = criarFilas();
  let encerrada = false;

  function mudar(id: string, situacao: SituacaoNuvem) {
    if (encerrada || situacoes.get(id) === situacao) return;
    situacoes.set(id, situacao);
    for (const avisar of observadores) avisar(id, situacao);
  }

  function mexer(id: string, mudanca: (estado: EstadoTrabalho) => EstadoTrabalho) {
    return naFilaDoEstado(id, async () => {
      const antes = (await estados.ler(id)) ?? novo(id);
      const depois = mudanca(antes);
      await estados.gravar(depois);
      return depois;
    });
  }

  function desarmar(id: string) {
    clearTimeout(temporizadores.get(id));
    temporizadores.delete(id);
  }

  function armar(id: string, atrasoMs: number) {
    if (encerrada) return;
    desarmar(id);
    temporizadores.set(
      id,
      setTimeout(() => {
        temporizadores.delete(id);
        void subir(id);
      }, atrasoMs),
    );
  }

  // Na primeira mudança, já; depois, no máximo uma por minuto.
  function agendar(id: string) {
    if (temporizadores.has(id)) return;
    const ultima = ultimaSubida.get(id);
    armar(id, ultima === undefined ? 0 : Math.max(0, ultima + INTERVALO_SUBIDA_MS - Date.now()));
  }

  // Depois de alcançar a nuvem: em dia, ou ainda há o que subir.
  function seguir(estado: EstadoTrabalho) {
    if (pendente(estado)) {
      mudar(estado.id, "pendente");
      agendar(estado.id);
    } else {
      mudar(estado.id, "em-dia");
    }
  }

  function subir(id: string): Promise<void> {
    return naFilaDaNuvem(id, async () => {
      if (encerrada) return;
      const estado = await estados.ler(id);
      if (!estado || estado.conflito !== undefined || !pendente(estado)) return;
      const documento = await local.carregarDocumento(id);
      if (!documento) return;

      ultimaSubida.set(id, Date.now());
      mudar(id, "enviando");
      let revisao: number;
      subindo.add(id);
      try {
        revisao = await nuvem.salvarSobre(documento, estado.base);
      } catch (erro) {
        subindo.delete(id);
        if (ehConflito(erro)) return divergiu(id, documento, estado.alterado);
        const situacao = situacaoDoErro(erro);
        mudar(id, situacao);
        if (situacao === "sem-rede") armar(id, INTERVALO_SUBIDA_MS);
        else if (situacao === "cota") armar(id, ESPERA_COTA_MS);
        return;
      }
      subindo.delete(id);
      seguir(await mexer(id, (atual) => ({ ...atual, base: revisao, subido: estado.alterado })));
    });
  }

  // A nuvem recusou: tem outra coisa lá. `alterado`: até que gravação daqui
  // `daqui` vai.
  async function divergiu(id: string, daqui: Documento, alterado: number) {
    let dela: DocumentoDaNuvem | null;
    try {
      dela = await nuvem.carregarDaNuvem(id);
    } catch (erro) {
      // Sem ler a de lá, não se sabe se ela é diferente: tenta de novo depois.
      mudar(id, situacaoDoErro(erro));
      armar(id, INTERVALO_SUBIDA_MS);
      return;
    }
    if (!dela) {
      // Apagado na nuvem: o daqui sobe de novo, como novo. Perder o trabalho
      // seria pior que tê-lo de volta na lista.
      await mexer(id, (atual) => ({ ...atual, base: 0 }));
      mudar(id, "pendente");
      armar(id, 0);
      return;
    }
    await alcancar(id, dela, daqui, alterado);
  }

  // A nuvem está em `dela`, e o daqui (até a gravação `alterado`) é `daqui`.
  async function alcancar(id: string, dela: DocumentoDaNuvem, daqui: Documento, alterado: number) {
    if (igual(dela.documento, daqui)) {
      // Os dois chegaram ao mesmo texto (outra aba, por exemplo).
      seguir(await mexer(id, (atual) => ({ ...atual, base: dela.revisao, subido: alterado })));
      return;
    }
    await registrarVersao(local, dela.documento, NOME_COPIA_DE_OUTRO);
    await mexer(id, (atual) => ({ ...atual, conflito: dela.revisao }));
    mudar(id, "conflito");
  }

  // Abrir: o daqui, a menos que a nuvem tenha um mais novo. `desistiu`: quem
  // abriu já seguiu com o daqui, e nada mais pode ser gravado.
  async function abrir(
    id: string,
    daqui: Documento | null,
    desistiu: () => boolean,
  ): Promise<Documento | null> {
    let estado = await estados.ler(id);
    if (!estado) {
      // Gravado antes de a nuvem valer (e-mail ainda não confirmado, por
      // exemplo): é pendente, como novo.
      estado = daqui ? await mexer(id, (atual) => ({ ...atual, alterado: 1 })) : novo(id);
    }
    if (estado.conflito !== undefined) {
      mudar(id, "conflito");
      return daqui;
    }

    let dela: DocumentoDaNuvem | null;
    try {
      dela = await nuvem.carregarDaNuvem(id);
    } catch (erro) {
      if (pendente(estado)) seguir(estado);
      else mudar(id, situacaoDoErro(erro));
      return daqui;
    }
    if (desistiu()) return daqui;

    if (!dela) {
      if (!daqui) return null;
      // Nunca subiu, ou foi apagado lá: sobe como novo.
      seguir(
        await mexer(id, (atual) => ({
          ...atual,
          base: 0,
          alterado: pendente(atual) ? atual.alterado : atual.alterado + 1,
        })),
      );
      return daqui;
    }
    if (daqui && dela.revisao === estado.base) {
      seguir(estado);
      return daqui;
    }
    if (!daqui || !pendente(estado)) {
      // Só a nuvem mudou: o daqui passa a ser o de lá.
      await local.salvarDocumento(dela.documento);
      seguir(
        await mexer(id, (atual) => ({ ...atual, base: dela.revisao, subido: atual.alterado })),
      );
      return dela.documento;
    }
    // Os dois mudaram.
    await alcancar(id, dela, daqui, estado.alterado);
    return daqui;
  }

  const adaptador: AdaptadorPersistencia = {
    ...local,

    async salvarDocumento(documento) {
      await local.salvarDocumento(documento);
      const estado = await mexer(documento.id, (atual) => ({
        ...atual,
        alterado: atual.alterado + 1,
      }));
      if (estado.conflito !== undefined) return;
      mudar(documento.id, "pendente");
      const pedido = pedidosAoSair.get(documento.id);
      if (pedido !== undefined && Date.now() - pedido < JANELA_AO_SAIR_MS) {
        pedidosAoSair.delete(documento.id);
        armar(documento.id, 0);
      } else {
        agendar(documento.id);
      }
    },

    async carregarDocumento(id) {
      const daqui = await local.carregarDocumento(id);
      if (daqui && subindo.has(id)) return daqui;
      let desistiu = false;
      const aberto = naFilaDaNuvem(id, () => abrir(id, daqui, () => desistiu));
      return new Promise((resolver) => {
        const temporizador = setTimeout(() => {
          desistiu = true;
          resolver(daqui);
        }, ESPERA_NUVEM_MS);
        aberto.then(
          (documento) => {
            clearTimeout(temporizador);
            resolver(documento);
          },
          (erro: unknown) => {
            clearTimeout(temporizador);
            console.error("Falha ao conferir o trabalho na nuvem:", erro);
            mudar(id, "erro");
            resolver(daqui);
          },
        );
      });
    },

    async excluirDocumento(id) {
      desarmar(id);
      await local.excluirDocumento(id);
      await naFilaDoEstado(id, () => estados.excluir(id));
      situacoes.delete(id);
    },
  };

  return {
    adaptador,
    situacao: (id) => situacoes.get(id) ?? null,

    observar(avisar) {
      observadores.add(avisar);
      return () => observadores.delete(avisar);
    },

    async subirAgora(id) {
      pedidosAoSair.set(id, Date.now());
      desarmar(id);
      await subir(id);
    },

    tentarDeNovo() {
      for (const [id, situacao] of situacoes) {
        if (situacao === "sem-rede" || situacao === "cota") armar(id, 0);
      }
    },

    async retomar() {
      for (const estado of await estados.listar()) {
        if (estado.conflito !== undefined) mudar(estado.id, "conflito");
        else if (pendente(estado)) seguir(estado);
      }
    },

    manterEste(id) {
      return naFilaDaNuvem(id, async () => {
        const estado = await estados.ler(id);
        if (estado?.conflito === undefined) return;
        const daqui = await local.carregarDocumento(id);
        if (!daqui) return;
        mudar(id, "enviando");
        try {
          const revisao = await nuvem.salvarSobre(daqui, estado.conflito);
          ultimaSubida.set(id, Date.now());
          seguir(
            await mexer(id, (atual) => ({
              id,
              base: revisao,
              alterado: atual.alterado,
              subido: estado.alterado,
            })),
          );
        } catch (erro) {
          if (ehConflito(erro)) {
            // Um terceiro gravou no meio. A escolha valia contra o segundo, não
            // contra ele: pergunta de novo.
            await mexer(id, (atual) => ({ ...atual, conflito: undefined }));
            await divergiu(id, daqui, estado.alterado);
            return;
          }
          mudar(id, "conflito");
          throw erro;
        }
      });
    },

    usarOutro(id) {
      return naFilaDaNuvem(id, async () => {
        const dela = await nuvem.carregarDaNuvem(id);
        const daqui = await local.carregarDocumento(id);
        if (!dela) {
          // A de lá foi apagada no meio: não há o que usar, e fica a daqui.
          if (!daqui) throw new Error("O trabalho não existe mais.");
          seguir(
            await mexer(id, (atual) => ({
              id,
              base: 0,
              alterado: atual.alterado + 1,
              subido: atual.subido,
            })),
          );
          return daqui;
        }
        if (daqui) await substituirDocumento(local, daqui, dela.documento, NOME_COPIA_DESTE);
        else await local.salvarDocumento(dela.documento);
        await mexer(id, (atual) => ({
          id,
          base: dela.revisao,
          alterado: atual.alterado,
          subido: atual.alterado,
        }));
        mudar(id, "em-dia");
        return dela.documento;
      });
    },

    encerrar() {
      encerrada = true;
      for (const id of [...temporizadores.keys()]) desarmar(id);
      observadores.clear();
    },
  };
}

export function criarEstadosEmMemoria(): EstadosSincronia {
  const guardados = new Map<string, EstadoTrabalho>();
  return {
    ler: async (id) => {
      const estado = guardados.get(id);
      return estado ? { ...estado } : null;
    },
    gravar: async (estado) => {
      const copia = { ...estado };
      if (copia.conflito === undefined) delete copia.conflito;
      guardados.set(estado.id, copia);
    },
    excluir: async (id) => {
      guardados.delete(id);
    },
    listar: async () => [...guardados.values()].map((estado) => ({ ...estado })),
  };
}
