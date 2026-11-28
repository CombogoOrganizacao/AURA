import type { Documento } from "../document/types";
import type { DocumentoDaNuvem, ResumoDaNuvem } from "../persistence/firestore";
import type {
  AdaptadorPersistencia,
  ImagemArmazenada,
  ResumoDocumento,
  ResumoVersao,
} from "../persistence/types";
import { maisRecentePrimeiro, registrarVersao, substituirDocumento } from "../persistence/versions";
import type { PresetInstituicao } from "../rules/types";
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
  // Excluído aqui; falta excluir na nuvem, se ela ainda estiver em `base`.
  excluido?: boolean;
  // Trazido de um trabalho sem conta deste navegador (passo 9.8): quando aquela
  // cópia foi gravada pela última vez antes de vir. Se ela mudou depois, não é
  // apagada (`podeApagarSemConta`).
  migradoEm?: number;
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
  listarDaNuvem(): Promise<ResumoDaNuvem[]>;
  excluirSobre(id: string, base: number): Promise<void>;
  salvarImagem(imagem: ImagemArmazenada): Promise<void>;
  carregarImagem(documentoId: string, id: string): Promise<ImagemArmazenada | null>;
  listarVersoes(documentoId: string): Promise<ResumoVersao[]>;
  carregarVersao(documentoId: string, versaoId: string): Promise<Documento | null>;
  salvarVersaoComo(documentoId: string, resumo: ResumoVersao, documento: Documento): Promise<void>;
  excluirVersao(documentoId: string, versaoId: string): Promise<void>;
  salvarPreset(preset: PresetInstituicao): Promise<void>;
  listarPresets(): Promise<PresetInstituicao[]>;
  excluirPreset(id: string): Promise<void>;
}

// O que falta levar à nuvem além do trabalho em si (passo 9.7.5). Imagens,
// versões nomeadas e presets mudam pouco e sobem logo, numa fila guardada no
// navegador: sem rede, esperam, e nada se perde ao fechar a página. As versões
// automáticas ficam só aqui: uma a cada 10 minutos de edição gastaria a cota.
export type Pendencia =
  | { tipo: "imagem"; documentoId: string; id: string }
  | { tipo: "versao"; documentoId: string; id: string }
  | { tipo: "excluir-versao"; documentoId: string; id: string }
  | { tipo: "preset"; id: string }
  | { tipo: "excluir-preset"; id: string };

export interface PendenciaGuardada {
  // Gravar e excluir a mesma coisa têm a mesma chave: vale a última.
  chave: string;
  ordem: number;
  pendencia: Pendencia;
}

export interface PendenciasNuvem {
  // Substitui a de mesma chave.
  adicionar(guardada: PendenciaGuardada): Promise<void>;
  listar(): Promise<PendenciaGuardada[]>;
  // Tira a pendência, se ainda for a mesma (`ordem`): uma mais nova, da mesma
  // chave, chegada enquanto esta subia, fica.
  concluir(guardada: PendenciaGuardada): Promise<void>;
}

export function chaveDaPendencia(pendencia: Pendencia): string {
  const assunto =
    pendencia.tipo === "excluir-versao"
      ? "versao"
      : pendencia.tipo === "excluir-preset"
        ? "preset"
        : pendencia.tipo;
  const documento = "documentoId" in pendencia ? pendencia.documentoId : "-";
  return `${assunto}:${documento}:${pendencia.id}`;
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
  // Sobe o que ficou pendente de outra vez que o AURA foi aberto, e termina as
  // exclusões que não chegaram à nuvem.
  retomar(): Promise<void>;
  // Conflito: fica o trabalho daqui. O de lá já está no histórico.
  manterEste(id: string): Promise<void>;
  // Conflito: fica o de lá. O daqui vai para o histórico. Devolve o trabalho
  // que passou a valer, para a tela o mostrar.
  usarOutro(id: string): Promise<Documento>;
  // Se a nuvem tem exatamente o que está aqui, relido dela agora: o trabalho, as
  // imagens e as versões nomeadas. É o que deixa apagar a cópia sem conta de um
  // trabalho trazido para a conta (passo 9.8).
  confirmarNaNuvem(id: string): Promise<boolean>;
  encerrar(): void;
}

// A cópia sem conta de um trabalho trazido para a conta só sai se ela não mudou
// depois de copiada (outra pessoa, sem conta, pode ter continuado nela).
export function podeApagarSemConta(
  estado: EstadoTrabalho | null,
  atualizadoEmSemConta: Date,
): boolean {
  return estado?.migradoEm !== undefined && atualizadoEmSemConta.getTime() <= estado.migradoEm;
}

interface OpcoesSincronia {
  local: AdaptadorPersistencia;
  estados: EstadosSincronia;
  pendencias: PendenciasNuvem;
  nuvem: NuvemDeTrabalhos;
}

const igual = (a: Documento, b: Documento) => JSON.stringify(a) === JSON.stringify(b);
const pendente = (estado: EstadoTrabalho) => !estado.excluido && estado.alterado > estado.subido;
const novo = (id: string): EstadoTrabalho => ({ id, base: 0, alterado: 0, subido: 0 });

function situacaoDoErro(erro: unknown): SituacaoNuvem {
  if (erro instanceof ErroNuvem) {
    if (erro.codigo === "sem-rede") return "sem-rede";
    if (erro.codigo === "cota") return "cota";
    if (erro.codigo === "sem-acesso") return "sem-acesso";
  }
  return "erro";
}

// Desiste de esperar a nuvem depois de `ms`, como se ela estivesse fora do ar.
function esperar<T>(promessa: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolver, recusar) => {
    const temporizador = setTimeout(() => recusar(new ErroNuvem("sem-rede")), ms);
    promessa.then(
      (valor) => {
        clearTimeout(temporizador);
        resolver(valor);
      },
      (erro: unknown) => {
        clearTimeout(temporizador);
        recusar(erro);
      },
    );
  });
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

export function criarSincronia({ local, estados, pendencias, nuvem }: OpcoesSincronia): Sincronia {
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
  let temporizadorPendencias: ReturnType<typeof setTimeout> | undefined;
  let ultimaOrdem = 0;

  function armarPendencias(atrasoMs: number) {
    if (encerrada) return;
    clearTimeout(temporizadorPendencias);
    temporizadorPendencias = setTimeout(() => {
      temporizadorPendencias = undefined;
      void esvaziarPendencias();
    }, atrasoMs);
  }

  async function anotar(pendencia: Pendencia) {
    ultimaOrdem = Math.max(Date.now(), ultimaOrdem + 1);
    await pendencias.adicionar({
      chave: chaveDaPendencia(pendencia),
      ordem: ultimaOrdem,
      pendencia,
    });
    armarPendencias(0);
  }

  // Leva uma pendência. O que deixou de existir aqui (o trabalho foi excluído, a
  // versão saiu) não sobe.
  async function executar(pendencia: Pendencia) {
    switch (pendencia.tipo) {
      case "imagem": {
        const imagem = await local.carregarImagem(pendencia.documentoId, pendencia.id);
        // Excluir o trabalho apaga as imagens dele aqui: a de um excluído não sobe.
        if (!imagem) return;
        await nuvem.salvarImagem(imagem);
        return;
      }
      case "versao": {
        const resumo = (await local.listarVersoes(pendencia.documentoId)).find(
          (versao) => versao.id === pendencia.id,
        );
        const documento =
          resumo && (await local.carregarVersao(pendencia.documentoId, pendencia.id));
        if (!resumo || !documento) return;
        await nuvem.salvarVersaoComo(pendencia.documentoId, resumo, documento);
        return;
      }
      case "excluir-versao":
        await nuvem.excluirVersao(pendencia.documentoId, pendencia.id);
        return;
      case "preset": {
        const preset = (await local.listarPresets()).find((item) => item.id === pendencia.id);
        if (preset) await nuvem.salvarPreset(preset);
        return;
      }
      case "excluir-preset":
        await nuvem.excluirPreset(pendencia.id);
    }
  }

  // Em ordem. Sem rede, cota ou acesso, para e tenta de novo depois; qualquer
  // outra recusa é definitiva (dado que a nuvem não aceita), e a pendência sai,
  // com o que ela levaria ainda guardado aqui.
  function esvaziarPendencias(documentoId?: string): Promise<void> {
    return naFilaDaNuvem("#pendencias", async () => {
      if (encerrada) return;
      const todas = (await pendencias.listar())
        .filter(
          ({ pendencia }) =>
            documentoId === undefined ||
            ("documentoId" in pendencia && pendencia.documentoId === documentoId),
        )
        .sort((a, b) => a.ordem - b.ordem);
      for (const guardada of todas) {
        try {
          await executar(guardada.pendencia);
        } catch (erro) {
          const situacao = situacaoDoErro(erro);
          if (situacao === "sem-rede" || situacao === "cota" || situacao === "sem-acesso") {
            armarPendencias(situacao === "cota" ? ESPERA_COTA_MS : INTERVALO_SUBIDA_MS);
            return;
          }
          console.error("A nuvem recusou; fica só no navegador:", guardada.pendencia, erro);
        }
        await pendencias.concluir(guardada);
      }
    });
  }

  // O que está para ser excluído na nuvem não aparece vindo de lá.
  async function excluidosPendentes(tipo: "excluir-versao" | "excluir-preset") {
    return new Set(
      (await pendencias.listar())
        .map(({ pendencia }) => pendencia)
        .filter((pendencia) => pendencia.tipo === tipo)
        .map(
          (pendencia) =>
            ("documentoId" in pendencia ? pendencia.documentoId : "-") + ":" + pendencia.id,
        ),
    );
  }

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
      // As imagens e versões deste trabalho antes dele: quem abrir lá já as acha.
      await esvaziarPendencias(id);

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
      if (!(await local.carregarDocumento(id))) {
        // Excluído aqui enquanto subia: a cópia que acabou de chegar à nuvem sai.
        await mexer(id, (atual) => ({ ...atual, base: revisao, excluido: true }));
        void excluirNaNuvem(id);
        return;
      }
      seguir(await mexer(id, (atual) => ({ ...atual, base: revisao, subido: estado.alterado })));
    });
  }

  // Termina uma exclusão feita aqui. Sem rede, fica marcada, e `retomar`, a
  // lista e a volta da rede tentam de novo.
  function excluirNaNuvem(id: string): Promise<void> {
    return naFilaDaNuvem(id, async () => {
      if (encerrada) return;
      const estado = await estados.ler(id);
      if (!estado?.excluido) return;
      try {
        await nuvem.excluirSobre(id, estado.base);
      } catch (erro) {
        // Mudou em outro computador depois: lá ele continua, e volta à lista
        // daqui como trabalho da nuvem. Excluir o que outro mudou seria perder.
        if (!ehConflito(erro)) return;
      }
      await naFilaDoEstado(id, async () => {
        if ((await estados.ler(id))?.excluido) await estados.excluir(id);
      });
    });
  }

  // Excluído em outro computador: a nuvem não o tem mais, e aqui ele não mudou
  // depois da última vez que esteve lá. Conferido de novo na fila, porque a
  // lista da nuvem pode ter chegado depois de uma gravação.
  function excluidoLa(id: string, base: number): Promise<boolean> {
    return naFilaDaNuvem(id, async () => {
      const estado = await estados.ler(id);
      if (!estado || estado.base !== base || pendente(estado) || estado.conflito !== undefined) {
        return false;
      }
      if (estado.excluido) return false;
      desarmar(id);
      await local.excluirDocumento(id);
      await naFilaDoEstado(id, () => estados.excluir(id));
      situacoes.delete(id);
      return true;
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
    // Excluído aqui: não volta da nuvem por ter sido aberto.
    if (estado?.excluido) return daqui;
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

    async salvarImagem(imagem) {
      await local.salvarImagem(imagem);
      await anotar({ tipo: "imagem", documentoId: imagem.documentoId, id: imagem.id });
    },

    // A daqui; senão, a de lá, que passa a ficar aqui. Só quando a figura aparece:
    // a transferência da nuvem gratuita é de 10 GiB por mês.
    async carregarImagem(documentoId, id) {
      const daqui = await local.carregarImagem(documentoId, id);
      if (daqui) return daqui;
      try {
        const dela = await esperar(nuvem.carregarImagem(documentoId, id), ESPERA_NUVEM_MS);
        if (dela) await local.salvarImagem(dela);
        return dela;
      } catch {
        return null;
      }
    },

    async salvarVersao(documento, nome) {
      const resumo = await local.salvarVersao(documento, nome);
      if (!resumo.automatica) {
        await anotar({ tipo: "versao", documentoId: documento.id, id: resumo.id });
      }
      return resumo;
    },

    // As daqui e as nomeadas de outros computadores.
    async listarVersoes(documentoId) {
      const daqui = await local.listarVersoes(documentoId);
      let dela: ResumoVersao[];
      try {
        dela = await esperar(nuvem.listarVersoes(documentoId), ESPERA_NUVEM_MS);
      } catch {
        return daqui;
      }
      const conhecidas = new Set(daqui.map((versao) => versao.id));
      const excluidas = await excluidosPendentes("excluir-versao");
      return maisRecentePrimeiro([
        ...daqui,
        ...dela.filter(
          (versao) => !conhecidas.has(versao.id) && !excluidas.has(`${documentoId}:${versao.id}`),
        ),
      ]);
    },

    async carregarVersao(documentoId, versaoId) {
      const daqui = await local.carregarVersao(documentoId, versaoId);
      if (daqui) return daqui;
      try {
        return await esperar(nuvem.carregarVersao(documentoId, versaoId), ESPERA_NUVEM_MS);
      } catch {
        return null;
      }
    },

    async excluirVersao(documentoId, versaoId) {
      const resumo = (await local.listarVersoes(documentoId)).find(
        (versao) => versao.id === versaoId,
      );
      await local.excluirVersao(documentoId, versaoId);
      // A automática nunca subiu: excluí-la lá seria uma escrita à toa.
      if (!resumo?.automatica) {
        await anotar({ tipo: "excluir-versao", documentoId, id: versaoId });
      }
    },

    async salvarPreset(preset) {
      await local.salvarPreset(preset);
      await anotar({ tipo: "preset", id: preset.id });
    },

    // Os daqui e os de outros computadores, que passam a ficar aqui.
    async listarPresets() {
      const daqui = await local.listarPresets();
      let dela: PresetInstituicao[];
      try {
        dela = await esperar(nuvem.listarPresets(), ESPERA_NUVEM_MS);
      } catch {
        return daqui;
      }
      const conhecidos = new Set(daqui.map((preset) => preset.id));
      const excluidos = await excluidosPendentes("excluir-preset");
      const novos = dela.filter(
        (preset) => !conhecidos.has(preset.id) && !excluidos.has(`-:${preset.id}`),
      );
      for (const preset of novos) await local.salvarPreset(preset);
      return [...daqui, ...novos];
    },

    async excluirPreset(id) {
      await local.excluirPreset(id);
      await anotar({ tipo: "excluir-preset", id });
    },

    async salvarDocumento(documento) {
      // O mesmo texto de novo não é mudança. O editor grava ao abrir um trabalho
      // sem ter mudado nada, e cada abertura viraria uma subida: escrita gasta
      // da cota, e um conflito falso com quem estiver escrevendo em outro lugar.
      const antes = await local.carregarDocumento(documento.id);
      await local.salvarDocumento(documento);
      if (antes && igual(antes, documento)) return;
      // Gravar o que tinha sido excluído (o editor aberto em outra aba) o traz
      // de volta: o texto vale mais que a exclusão.
      const estado = await mexer(documento.id, (atual) => ({
        ...atual,
        excluido: undefined,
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

    // Na nuvem também, mas sem esperar a rede: a lista daqui já não o mostra.
    async excluirDocumento(id) {
      desarmar(id);
      await local.excluirDocumento(id);
      const estado = await naFilaDoEstado(id, async () => {
        const atual = await estados.ler(id);
        if (!atual || atual.base === 0) {
          // Nunca esteve na nuvem. Se estiver subindo agora, `subir` o exclui lá.
          await estados.excluir(id);
          return null;
        }
        const excluido = { ...atual, excluido: true, conflito: undefined };
        await estados.gravar(excluido);
        return excluido;
      });
      situacoes.delete(id);
      if (estado) void excluirNaNuvem(id);
    },

    // Os daqui e os da nuvem juntos. Sem a nuvem, só os daqui.
    async listarDocumentos() {
      const daqui = await local.listarDocumentos();
      // Antes de perguntar à nuvem: ver "Excluído em outro computador".
      const conhecidos = new Map((await estados.listar()).map((estado) => [estado.id, estado]));
      for (const estado of conhecidos.values()) {
        if (estado.excluido) void excluirNaNuvem(estado.id);
      }

      let dela: ResumoDaNuvem[];
      try {
        dela = await esperar(nuvem.listarDaNuvem(), ESPERA_NUVEM_MS);
      } catch {
        return daqui;
      }
      const naNuvem = new Map(dela.map((resumo) => [resumo.id, resumo]));
      const lista: ResumoDocumento[] = [];

      for (const resumo of daqui) {
        const estado = conhecidos.get(resumo.id);
        const la = naNuvem.get(resumo.id);
        if (!estado) {
          // Gravado antes de a nuvem valer: sobe, sem precisar ser aberto.
          seguir(await mexer(resumo.id, (atual) => ({ ...atual, alterado: atual.alterado + 1 })));
          lista.push(resumo);
          continue;
        }
        if (!la && estado.base > 0 && (await excluidoLa(resumo.id, estado.base))) continue;
        if (estado.conflito !== undefined) mudar(resumo.id, "conflito");
        else if (pendente(estado)) seguir(estado);
        else if (la && la.revisao === estado.base) mudar(resumo.id, "em-dia");
        // A nuvem está à frente e o daqui não mudou: abrir trará o de lá.
        lista.push(
          la && !pendente(estado) && estado.conflito === undefined && la.revisao !== estado.base
            ? { id: la.id, titulo: la.titulo, atualizadoEm: la.atualizadoEm }
            : resumo,
        );
      }

      const aqui = new Set(daqui.map((resumo) => resumo.id));
      for (const la of dela) {
        if (aqui.has(la.id) || conhecidos.get(la.id)?.excluido) continue;
        lista.push({ id: la.id, titulo: la.titulo, atualizadoEm: la.atualizadoEm });
      }
      return lista;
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
      void estados.listar().then((todos) => {
        for (const estado of todos) if (estado.excluido) void excluirNaNuvem(estado.id);
      });
      void esvaziarPendencias();
    },

    async retomar() {
      for (const estado of await estados.listar()) {
        if (estado.excluido) void excluirNaNuvem(estado.id);
        else if (estado.conflito !== undefined) mudar(estado.id, "conflito");
        else if (pendente(estado)) seguir(estado);
      }
      void esvaziarPendencias();
    },

    async confirmarNaNuvem(id) {
      const estado = await estados.ler(id);
      if (
        !estado ||
        estado.base === 0 ||
        pendente(estado) ||
        estado.conflito !== undefined ||
        estado.excluido
      ) {
        return false;
      }
      const faltam = (await pendencias.listar()).some(
        ({ pendencia }) => "documentoId" in pendencia && pendencia.documentoId === id,
      );
      if (faltam) return false;
      const daqui = await local.carregarDocumento(id);
      try {
        const dela = await esperar(nuvem.carregarDaNuvem(id), ESPERA_NUVEM_MS);
        return !!daqui && !!dela && dela.revisao === estado.base && igual(dela.documento, daqui);
      } catch {
        return false;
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
      clearTimeout(temporizadorPendencias);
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
      if (!copia.excluido) delete copia.excluido;
      guardados.set(estado.id, copia);
    },
    excluir: async (id) => {
      guardados.delete(id);
    },
    listar: async () => [...guardados.values()].map((estado) => ({ ...estado })),
  };
}

export function criarPendenciasEmMemoria(): PendenciasNuvem {
  const guardadas = new Map<string, PendenciaGuardada>();
  return {
    adicionar: async (guardada) => {
      guardadas.set(guardada.chave, structuredClone(guardada));
    },
    listar: async () => [...guardadas.values()].map((guardada) => structuredClone(guardada)),
    concluir: async ({ chave, ordem }) => {
      if (guardadas.get(chave)?.ordem === ordem) guardadas.delete(chave);
    },
  };
}
