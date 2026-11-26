import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { novoDocumento } from "../document/factory";
import type { Documento } from "../document/types";
import { criarAdaptadorMemoria } from "../persistence/memory";
import type { AdaptadorPersistencia } from "../persistence/types";
import { ErroNuvem, type CodigoErroNuvem } from "./erros";
import {
  criarEstadosEmMemoria,
  criarSincronia,
  ESPERA_COTA_MS,
  ESPERA_NUVEM_MS,
  INTERVALO_SUBIDA_MS,
  JANELA_AO_SAIR_MS,
  NOME_COPIA_DE_OUTRO,
  NOME_COPIA_DESTE,
  type EstadosSincronia,
  type Sincronia,
  type SituacaoNuvem,
} from "./sincronia";

// A nuvem, como as regras do Firestore a deixam: grava só sobre a revisão
// atual (`firebase/firestore.rules`).
function criarNuvemFalsa() {
  const guardados = new Map<string, { documento: Documento; revisao: number }>();
  let falha: CodigoErroNuvem | null = null;
  let travada: Promise<void> | null = null;
  const chamadas = { salvar: 0, carregar: 0 };
  const copia = (documento: Documento) => structuredClone(documento);

  return {
    chamadas,
    falharCom(codigo: CodigoErroNuvem | null) {
      falha = codigo;
    },
    // A próxima chamada espera até `soltar`.
    travar() {
      let soltar!: () => void;
      travada = new Promise((resolver) => (soltar = resolver));
      return () => {
        travada = null;
        soltar();
      };
    },
    lido: (id: string) => guardados.get(id),
    deOutroComputador(documento: Documento) {
      const revisao = (guardados.get(documento.id)?.revisao ?? 0) + 1;
      guardados.set(documento.id, { documento: copia(documento), revisao });
    },
    apagar: (id: string) => guardados.delete(id),
    async carregarDaNuvem(id: string) {
      chamadas.carregar++;
      if (travada) await travada;
      if (falha) throw new ErroNuvem(falha);
      const guardado = guardados.get(id);
      return guardado ? { documento: copia(guardado.documento), revisao: guardado.revisao } : null;
    },
    async salvarSobre(documento: Documento, base: number) {
      chamadas.salvar++;
      if (travada) await travada;
      if (falha) throw new ErroNuvem(falha);
      const atual = guardados.get(documento.id)?.revisao ?? 0;
      if (atual !== base) throw new ErroNuvem("conflito");
      guardados.set(documento.id, { documento: copia(documento), revisao: base + 1 });
      return base + 1;
    },
  };
}

function trabalho(texto: string, id?: string): Documento {
  const documento = novoDocumento();
  if (id) documento.id = id;
  documento.metadados.titulo = texto;
  return documento;
}

const com = (documento: Documento, texto: string): Documento => ({
  ...documento,
  metadados: { ...documento.metadados, titulo: texto },
});

let local: AdaptadorPersistencia;
let estados: EstadosSincronia;
let nuvem: ReturnType<typeof criarNuvemFalsa>;
let sincronia: Sincronia;
let vistas: SituacaoNuvem[];

function iniciar() {
  sincronia = criarSincronia({ local, estados, nuvem });
  vistas = [];
  sincronia.observar((_, situacao) => vistas.push(situacao));
  return sincronia;
}

// Deixa correr o que já está marcado para agora. 1 ms, e não 0: o relógio falso
// trata o `setTimeout(…, 0)` criado durante um avanço como 1 ms.
const assentar = () => vi.advanceTimersByTimeAsync(1);
const tituloNaNuvem = (id: string) => nuvem.lido(id)?.documento.metadados.titulo;

beforeEach(() => {
  vi.useFakeTimers();
  local = criarAdaptadorMemoria();
  estados = criarEstadosEmMemoria();
  nuvem = criarNuvemFalsa();
  iniciar();
});

afterEach(() => {
  sincronia.encerrar();
  vi.useRealTimers();
});

describe("subir: local primeiro, no máximo uma vez por minuto", () => {
  it("a primeira gravação sobe já; as seguintes, uma por minuto, com o texto mais recente", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("v1");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");

    for (const texto of ["v2", "v3", "v4"]) {
      await sincronia.adaptador.salvarDocumento(com(documento, texto));
      await vi.advanceTimersByTimeAsync(4000);
    }
    expect(nuvem.chamadas.salvar).toBe(1);
    expect(sincronia.situacao(documento.id)).toBe("pendente");

    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(nuvem.chamadas.salvar).toBe(2);
    expect(tituloNaNuvem(documento.id)).toBe("v4");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("o navegador grava na hora, mesmo com a nuvem parada", async () => {
    nuvem.travar();
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    expect(await local.carregarDocumento(documento.id)).toEqual(documento);
  });

  it("uma gravação feita durante a subida não se perde: sobe na seguinte", async () => {
    const documento = trabalho("v1");
    const soltar = nuvem.travar();
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("enviando");

    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    soltar();
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("v1");
    expect(sincronia.situacao(documento.id)).toBe("pendente");

    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("v2");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("cada trabalho tem o seu minuto", async () => {
    await sincronia.adaptador.salvarDocumento(trabalho("a"));
    await sincronia.adaptador.salvarDocumento(trabalho("b"));
    await assentar();
    expect(nuvem.chamadas.salvar).toBe(2);
  });

  it("subirAgora não espera o minuto", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    await sincronia.subirAgora(documento.id);
    expect(tituloNaNuvem(documento.id)).toBe("v2");
    // E não sobe de novo sem mudança.
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 3);
    expect(nuvem.chamadas.salvar).toBe(2);
  });

  it("a gravação que chega logo depois de subirAgora também sobe já; mais tarde, não", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    await sincronia.subirAgora(documento.id);
    await vi.advanceTimersByTimeAsync(200);
    await sincronia.adaptador.salvarDocumento(com(documento, "última tecla"));
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("última tecla");

    await sincronia.subirAgora(documento.id);
    await vi.advanceTimersByTimeAsync(JANELA_AO_SAIR_MS);
    await sincronia.adaptador.salvarDocumento(com(documento, "depois"));
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("última tecla");
  });

  it("sem mudança, nada sobe", async () => {
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 5);
    expect(nuvem.chamadas.salvar).toBe(0);
  });

  it("encerrar desarma o que estava marcado", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    sincronia.encerrar();
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 2);
    expect(nuvem.chamadas.salvar).toBe(1);
  });
});

describe("quando a nuvem falha, nunca diz que está em dia", () => {
  it("sem rede: fica no navegador, e tenta de novo a cada minuto", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("sem-rede");
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(nuvem.chamadas.salvar).toBe(2);
    expect(vistas).not.toContain("em-dia");

    nuvem.falharCom(null);
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("v1");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("cota: espera mais, e tentarDeNovo não espera", async () => {
    nuvem.falharCom("cota");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("cota");
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 2);
    expect(nuvem.chamadas.salvar).toBe(1);
    // Escrever enquanto isso não traz a tentativa para antes.
    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 2);
    expect(nuvem.chamadas.salvar).toBe(1);
    await vi.advanceTimersByTimeAsync(ESPERA_COTA_MS);
    expect(nuvem.chamadas.salvar).toBe(2);

    nuvem.falharCom(null);
    sincronia.tentarDeNovo();
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("sem acesso: não insiste sozinho; a próxima mudança tenta", async () => {
    nuvem.falharCom("sem-acesso");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("sem-acesso");
    await vi.advanceTimersByTimeAsync(ESPERA_COTA_MS * 2);
    expect(nuvem.chamadas.salvar).toBe(1);

    nuvem.falharCom(null);
    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("v2");
  });

  it("retomar sobe o que ficou pendente de outra vez", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    sincronia.encerrar();

    nuvem.falharCom(null);
    iniciar();
    await sincronia.retomar();
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("v1");
  });
});

// Dois computadores: este, com a sincronia, e o outro, que grava direto na nuvem.
describe("conflito: nada é sobrescrito", () => {
  async function divergir() {
    const documento = trabalho("comum");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "de lá"));
    await sincronia.adaptador.salvarDocumento(com(documento, "daqui"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    return documento;
  }

  it("a cópia de lá vira versão no histórico daqui, e nada mais sobe", async () => {
    const documento = await divergir();
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect(tituloNaNuvem(documento.id)).toBe("de lá");
    expect((await local.carregarDocumento(documento.id))?.metadados.titulo).toBe("daqui");

    const [versao] = await local.listarVersoes(documento.id);
    expect(versao.nome).toBe(NOME_COPIA_DE_OUTRO);
    const copia = await local.carregarVersao(documento.id, versao.id);
    expect(copia?.metadados.titulo).toBe("de lá");

    const subidas = nuvem.chamadas.salvar;
    await sincronia.adaptador.salvarDocumento(com(documento, "daqui, de novo"));
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    await sincronia.subirAgora(documento.id);
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 3);
    expect(nuvem.chamadas.salvar).toBe(subidas);
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect(tituloNaNuvem(documento.id)).toBe("de lá");
  });

  it("o conflito sobrevive a fechar e abrir", async () => {
    const documento = await divergir();
    sincronia.encerrar();
    iniciar();
    await sincronia.retomar();
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect((await sincronia.adaptador.carregarDocumento(documento.id))?.metadados.titulo).toBe(
      "daqui",
    );
  });

  it("manterEste: a nuvem fica com o daqui", async () => {
    const documento = await divergir();
    await sincronia.manterEste(documento.id);
    expect(tituloNaNuvem(documento.id)).toBe("daqui");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");

    await sincronia.adaptador.salvarDocumento(com(documento, "segue"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("segue");
  });

  it("usarOutro: o daqui fica com o de lá, e o daqui vai para o histórico", async () => {
    const documento = await divergir();
    const usado = await sincronia.usarOutro(documento.id);
    expect(usado.metadados.titulo).toBe("de lá");
    expect((await local.carregarDocumento(documento.id))?.metadados.titulo).toBe("de lá");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");

    const nomes = (await local.listarVersoes(documento.id)).map((versao) => versao.nome);
    expect(nomes).toContain(NOME_COPIA_DESTE);
    const deste = (await local.listarVersoes(documento.id)).find(
      (versao) => versao.nome === NOME_COPIA_DESTE,
    )!;
    expect((await local.carregarVersao(documento.id, deste.id))?.metadados.titulo).toBe("daqui");

    await sincronia.adaptador.salvarDocumento(com(documento, "segue"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("segue");
  });

  it("manterEste com um terceiro gravando no meio pergunta de novo", async () => {
    const documento = await divergir();
    nuvem.deOutroComputador(com(documento, "do terceiro"));
    await sincronia.manterEste(documento.id);
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect(tituloNaNuvem(documento.id)).toBe("do terceiro");
    const nomes = (await local.listarVersoes(documento.id)).map((versao) => versao.nome);
    expect(nomes.filter((nome) => nome === NOME_COPIA_DE_OUTRO)).toHaveLength(2);
  });

  it("o mesmo texto dos dois lados não é conflito", async () => {
    const documento = trabalho("comum");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "igual"));
    await sincronia.adaptador.salvarDocumento(com(documento, "igual"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
    expect(await local.listarVersoes(documento.id)).toEqual([]);

    await sincronia.adaptador.salvarDocumento(com(documento, "depois"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("depois");
  });

  it("apagado na nuvem enquanto mudava aqui: sobe de novo, e nada se perde", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.apagar(documento.id);
    nuvem.deOutroComputador(com(documento, "recriado lá"));
    nuvem.apagar(documento.id);
    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("v2");
  });
});

describe("abrir um trabalho", () => {
  it("só a nuvem mudou: abre o de lá, e ele fica no navegador", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "de lá"));

    const aberto = await sincronia.adaptador.carregarDocumento(documento.id);
    expect(aberto?.metadados.titulo).toBe("de lá");
    expect((await local.carregarDocumento(documento.id))?.metadados.titulo).toBe("de lá");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");

    await sincronia.adaptador.salvarDocumento(com(documento, "segue"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("segue");
  });

  it("os dois mudaram: abre o daqui, e é conflito", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom(null);
    nuvem.deOutroComputador(com(documento, "de lá"));
    await sincronia.adaptador.salvarDocumento(com(documento, "daqui"));

    const aberto = await sincronia.adaptador.carregarDocumento(documento.id);
    expect(aberto?.metadados.titulo).toBe("daqui");
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect((await local.listarVersoes(documento.id))[0]?.nome).toBe(NOME_COPIA_DE_OUTRO);
  });

  it("só na nuvem: baixa", async () => {
    const documento = trabalho("de lá");
    nuvem.deOutroComputador(documento);
    expect((await sincronia.adaptador.carregarDocumento(documento.id))?.metadados.titulo).toBe(
      "de lá",
    );
    expect(await local.carregarDocumento(documento.id)).not.toBeNull();
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("em nenhum dos dois: null", async () => {
    expect(await sincronia.adaptador.carregarDocumento("nenhum")).toBeNull();
  });

  it("gravado antes de a nuvem valer: sobe ao abrir", async () => {
    const documento = trabalho("antes");
    await local.salvarDocumento(documento);
    expect((await sincronia.adaptador.carregarDocumento(documento.id))?.metadados.titulo).toBe(
      "antes",
    );
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("antes");
  });

  it("abrir o que está subindo não espera a subida", async () => {
    const documento = trabalho("novo");
    const soltar = nuvem.travar();
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("enviando");
    expect((await sincronia.adaptador.carregarDocumento(documento.id))?.metadados.titulo).toBe(
      "novo",
    );
    expect(nuvem.chamadas.carregar).toBe(0);
    soltar();
  });

  it("a nuvem demora: abre o daqui depois de esperar", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.travar();
    const abrindo = sincronia.adaptador.carregarDocumento(documento.id);
    await vi.advanceTimersByTimeAsync(ESPERA_NUVEM_MS);
    expect((await abrindo)?.metadados.titulo).toBe("v1");
  });

  it("sem rede, o daqui; e o que estava pendente continua pendente", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect((await sincronia.adaptador.carregarDocumento(documento.id))?.metadados.titulo).toBe(
      "v1",
    );
    expect(vistas).not.toContain("em-dia");
  });
});

describe("os casos menos comuns", () => {
  it("abrir o que está em dia não grava nada", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    const gravar = vi.spyOn(local, "salvarDocumento");
    expect((await sincronia.adaptador.carregarDocumento(documento.id))?.metadados.titulo).toBe(
      "v1",
    );
    expect(gravar).not.toHaveBeenCalled();
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 2);
    expect(nuvem.chamadas.salvar).toBe(1);
  });

  it("a nuvem responde depois de o editor abrir o daqui: nada é gravado por cima", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "de lá"));
    const soltar = nuvem.travar();
    const abrindo = sincronia.adaptador.carregarDocumento(documento.id);
    await vi.advanceTimersByTimeAsync(ESPERA_NUVEM_MS);
    expect((await abrindo)?.metadados.titulo).toBe("v1");

    soltar();
    await assentar();
    expect((await local.carregarDocumento(documento.id))?.metadados.titulo).toBe("v1");
    expect((await estados.ler(documento.id))?.base).toBe(1);
  });

  it("sem rede ao abrir o que estava em dia: diz sem rede", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.carregarDocumento(documento.id);
    expect(sincronia.situacao(documento.id)).toBe("sem-rede");
  });

  it("resposta inesperada da nuvem: erro, e não em dia", async () => {
    nuvem.falharCom("desconhecido");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    expect(sincronia.situacao(documento.id)).toBe("erro");
  });

  it("conflito sem conseguir ler a de lá: tenta de novo depois, sem perder nada", async () => {
    const documento = trabalho("comum");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "de lá"));
    const carregar = nuvem.carregarDaNuvem.bind(nuvem);
    nuvem.carregarDaNuvem = async () => {
      throw new ErroNuvem("sem-rede");
    };
    await sincronia.adaptador.salvarDocumento(com(documento, "daqui"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(sincronia.situacao(documento.id)).toBe("sem-rede");

    nuvem.carregarDaNuvem = carregar;
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect(tituloNaNuvem(documento.id)).toBe("de lá");
  });

  it("manterEste sem rede: segue em conflito, e avisa quem pediu", async () => {
    const documento = trabalho("comum");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "de lá"));
    await sincronia.adaptador.salvarDocumento(com(documento, "daqui"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    nuvem.falharCom("sem-rede");
    await expect(sincronia.manterEste(documento.id)).rejects.toThrow(ErroNuvem);
    expect(sincronia.situacao(documento.id)).toBe("conflito");
    expect((await estados.ler(documento.id))?.conflito).toBe(2);
  });

  it("usarOutro com a de lá apagada: fica a daqui, e ela sobe", async () => {
    const documento = trabalho("comum");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "de lá"));
    await sincronia.adaptador.salvarDocumento(com(documento, "daqui"));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    nuvem.apagar(documento.id);
    expect((await sincronia.usarOutro(documento.id)).metadados.titulo).toBe("daqui");
    expect(sincronia.situacao(documento.id)).toBe("pendente");
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    expect(tituloNaNuvem(documento.id)).toBe("daqui");
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("gravado antes de a nuvem valer e aberto sem rede: sobe quando a rede volta", async () => {
    const documento = trabalho("antes");
    await local.salvarDocumento(documento);
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.carregarDocumento(documento.id);
    sincronia.encerrar();

    nuvem.falharCom(null);
    iniciar();
    await sincronia.retomar();
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("antes");
  });

  it("duas gravações ao mesmo tempo contam as duas", async () => {
    const documento = trabalho("v1");
    nuvem.travar();
    await Promise.all([
      sincronia.adaptador.salvarDocumento(documento),
      sincronia.adaptador.salvarDocumento(com(documento, "v2")),
    ]);
    expect((await estados.ler(documento.id))?.alterado).toBe(2);
  });

  it("duas subidas pedidas juntas: uma vai, a outra não tem o que levar", async () => {
    const documento = trabalho("v1");
    const soltar = nuvem.travar();
    await sincronia.adaptador.salvarDocumento(documento);
    const subidas = Promise.all([
      sincronia.subirAgora(documento.id),
      sincronia.subirAgora(documento.id),
    ]);
    soltar();
    await subidas;
    await assentar();
    expect(nuvem.chamadas).toEqual({ salvar: 1, carregar: 0 });
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
  });

  it("parar de observar", async () => {
    const vistos: string[] = [];
    const parar = sincronia.observar((_, situacao) => vistos.push(situacao));
    parar();
    await sincronia.adaptador.salvarDocumento(trabalho("v1"));
    await assentar();
    expect(vistos).toEqual([]);
  });
});

it("excluir tira o trabalho e o que se sabia dele", async () => {
  const documento = trabalho("v1");
  await sincronia.adaptador.salvarDocumento(documento);
  await sincronia.adaptador.excluirDocumento(documento.id);
  await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
  expect(await local.carregarDocumento(documento.id)).toBeNull();
  expect(await estados.ler(documento.id)).toBeNull();
  expect(sincronia.situacao(documento.id)).toBeNull();
});
