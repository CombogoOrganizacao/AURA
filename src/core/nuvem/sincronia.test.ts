import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { novoDocumento } from "../document/factory";
import type { Documento } from "../document/types";
import { criarAdaptadorMemoria } from "../persistence/memory";
import type { AdaptadorPersistencia, ImagemArmazenada, ResumoVersao } from "../persistence/types";
import { registrarVersao } from "../persistence/versions";
import type { PresetInstituicao } from "../rules/types";
import { ErroNuvem, type CodigoErroNuvem } from "./erros";
import {
  criarEstadosEmMemoria,
  criarPendenciasEmMemoria,
  chaveDaPendencia,
  criarSincronia,
  ESPERA_COTA_MS,
  ESPERA_NUVEM_MS,
  INTERVALO_SUBIDA_MS,
  JANELA_AO_SAIR_MS,
  NOME_COPIA_DE_OUTRO,
  NOME_COPIA_DESTE,
  podeApagarSemConta,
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
  const chamadas = {
    salvar: 0,
    carregar: 0,
    listar: 0,
    excluir: 0,
    imagem: 0,
    versao: 0,
    preset: 0,
  };
  const imagens = new Map<string, ImagemArmazenada>();
  const versoes = new Map<string, Map<string, { resumo: ResumoVersao; documento: Documento }>>();
  const presets = new Map<string, PresetInstituicao>();
  async function porta() {
    if (travada) await travada;
    if (falha) throw new ErroNuvem(falha);
  }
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
    imagens,
    versoes,
    presets,
    async salvarImagem(imagem: ImagemArmazenada) {
      chamadas.imagem++;
      await porta();
      imagens.set(`${imagem.documentoId}:${imagem.id}`, structuredClone(imagem));
    },
    async carregarImagem(documentoId: string, id: string) {
      await porta();
      const imagem = imagens.get(`${documentoId}:${id}`);
      return imagem ? structuredClone(imagem) : null;
    },
    async listarVersoes(documentoId: string) {
      await porta();
      return [...(versoes.get(documentoId)?.values() ?? [])].map(({ resumo }) => ({ ...resumo }));
    },
    async carregarVersao(documentoId: string, versaoId: string) {
      await porta();
      const versao = versoes.get(documentoId)?.get(versaoId);
      return versao ? structuredClone(versao.documento) : null;
    },
    async salvarVersaoComo(documentoId: string, resumo: ResumoVersao, documento: Documento) {
      chamadas.versao++;
      await porta();
      const doTrabalho = versoes.get(documentoId) ?? new Map();
      if (!doTrabalho.has(resumo.id)) {
        doTrabalho.set(resumo.id, { resumo: { ...resumo }, documento: structuredClone(documento) });
      }
      versoes.set(documentoId, doTrabalho);
    },
    async excluirVersao(documentoId: string, versaoId: string) {
      await porta();
      versoes.get(documentoId)?.delete(versaoId);
    },
    async salvarPreset(preset: PresetInstituicao) {
      chamadas.preset++;
      await porta();
      presets.set(preset.id, structuredClone(preset));
    },
    async listarPresets() {
      await porta();
      return [...presets.values()].map((preset) => structuredClone(preset));
    },
    async excluirPreset(id: string) {
      await porta();
      presets.delete(id);
    },
    async listarDaNuvem() {
      chamadas.listar++;
      if (travada) await travada;
      if (falha) throw new ErroNuvem(falha);
      return [...guardados.entries()].map(([id, { documento, revisao }]) => ({
        id,
        titulo: documento.metadados.titulo,
        atualizadoEm: new Date(),
        revisao,
      }));
    },
    async excluirSobre(id: string, base: number) {
      chamadas.excluir++;
      if (travada) await travada;
      if (falha) throw new ErroNuvem(falha);
      const guardado = guardados.get(id);
      if (!guardado) return;
      if (guardado.revisao !== base) throw new ErroNuvem("conflito");
      guardados.delete(id);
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
let pendencias: ReturnType<typeof criarPendenciasEmMemoria>;
let nuvem: ReturnType<typeof criarNuvemFalsa>;
let sincronia: Sincronia;
let vistas: SituacaoNuvem[];

function iniciar() {
  sincronia = criarSincronia({ local, estados, pendencias, nuvem });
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
  pendencias = criarPendenciasEmMemoria();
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

  it("gravar o mesmo texto de novo (o editor, ao abrir) não sobe", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    await sincronia.adaptador.salvarDocumento(structuredClone(documento));
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 2);
    expect(nuvem.chamadas.salvar).toBe(1);
    expect(sincronia.situacao(documento.id)).toBe("em-dia");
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
    expect(nuvem.chamadas).toMatchObject({ salvar: 1, carregar: 0 });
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

const titulos = async () =>
  (await sincronia.adaptador.listarDocumentos()).map((resumo) => resumo.titulo).sort();

describe("a lista junta os daqui e os da nuvem", () => {
  it("o de outro computador aparece, e abrir o baixa", async () => {
    await sincronia.adaptador.salvarDocumento(trabalho("daqui"));
    await assentar();
    const deLa = trabalho("de lá");
    nuvem.deOutroComputador(deLa);
    expect(await titulos()).toEqual(["daqui", "de lá"]);
    expect(await local.carregarDocumento(deLa.id)).toBeNull();
    expect((await sincronia.adaptador.carregarDocumento(deLa.id))?.metadados.titulo).toBe("de lá");
  });

  it("sem a nuvem, os daqui", async () => {
    await sincronia.adaptador.salvarDocumento(trabalho("daqui"));
    await assentar();
    nuvem.deOutroComputador(trabalho("de lá"));
    nuvem.falharCom("sem-rede");
    expect(await titulos()).toEqual(["daqui"]);
  });

  it("a nuvem à frente e o daqui parado: a lista mostra o título de lá", async () => {
    const documento = trabalho("antigo");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "renomeado lá"));
    expect(await titulos()).toEqual(["renomeado lá"]);
  });

  it("gravado antes de a nuvem valer: listar já o faz subir", async () => {
    await local.salvarDocumento(trabalho("antes"));
    expect(await titulos()).toEqual(["antes"]);
    await assentar();
    expect(nuvem.chamadas.salvar).toBe(1);
  });
});

describe("excluir vale nos dois", () => {
  it("excluído aqui sai da nuvem, e o que se sabia dele também", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    expect(nuvem.lido(documento.id)).toBeUndefined();
    expect(await local.carregarDocumento(documento.id)).toBeNull();
    expect(await estados.ler(documento.id)).toBeNull();
    expect(sincronia.situacao(documento.id)).toBeNull();
    expect(await titulos()).toEqual([]);
  });

  it("nunca subiu: só sai daqui, sem perguntar à nuvem", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom(null);
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    expect(nuvem.chamadas.excluir).toBe(0);
    expect(await estados.ler(documento.id)).toBeNull();
  });

  it("sem rede: fica marcado, some da lista, não volta ao abrir, e termina depois", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    expect((await estados.ler(documento.id))?.excluido).toBe(true);
    expect(nuvem.lido(documento.id)).toBeDefined();

    nuvem.falharCom(null);
    expect(await sincronia.adaptador.carregarDocumento(documento.id)).toBeNull();
    expect(await local.carregarDocumento(documento.id)).toBeNull();
    // A lista não o mostra, mesmo com a nuvem ainda o tendo.
    nuvem.falharCom(null);
    const listar = nuvem.listarDaNuvem.bind(nuvem);
    const excluir = nuvem.excluirSobre.bind(nuvem);
    nuvem.excluirSobre = async () => {
      throw new ErroNuvem("sem-rede");
    };
    expect((await listar()).map((resumo) => resumo.id)).toContain(documento.id);
    expect(await titulos()).toEqual([]);
    nuvem.excluirSobre = excluir;
  });

  it("sem rede: retomar termina a exclusão", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    sincronia.encerrar();

    nuvem.falharCom(null);
    iniciar();
    await sincronia.retomar();
    await assentar();
    expect(nuvem.lido(documento.id)).toBeUndefined();
    expect(await estados.ler(documento.id)).toBeNull();
  });

  it("sem rede: tentarDeNovo termina a exclusão", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    nuvem.falharCom(null);
    sincronia.tentarDeNovo();
    await assentar();
    expect(nuvem.lido(documento.id)).toBeUndefined();
  });

  it("sem rede: abrir a lista, com a rede de volta, termina a exclusão", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    nuvem.falharCom(null);
    await titulos();
    await assentar();
    expect(nuvem.lido(documento.id)).toBeUndefined();
  });

  it("trazido de volta enquanto a exclusão esperava a fila: a nuvem não o apaga", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    const soltar = nuvem.travar();
    await sincronia.adaptador.salvarDocumento(com(documento, "v2"));
    const subindo = sincronia.subirAgora(documento.id);
    await assentar();
    await sincronia.adaptador.excluirDocumento(documento.id);
    await sincronia.adaptador.salvarDocumento(com(documento, "de volta"));
    soltar();
    await subindo;
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    await assentar();
    expect(nuvem.chamadas.excluir).toBe(0);
    expect(tituloNaNuvem(documento.id)).toBe("de volta");
  });

  it("excluído aqui, mas mudado lá depois: lá continua, e volta à lista daqui", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.deOutroComputador(com(documento, "mudou lá"));
    await sincronia.adaptador.excluirDocumento(documento.id);
    await assentar();
    expect(nuvem.lido(documento.id)?.documento.metadados.titulo).toBe("mudou lá");
    expect(await estados.ler(documento.id)).toBeNull();
    expect(await titulos()).toEqual(["mudou lá"]);
  });

  it("excluído lá: sai daqui ao listar", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.apagar(documento.id);
    expect(await titulos()).toEqual([]);
    expect(await local.carregarDocumento(documento.id)).toBeNull();
    expect(await estados.ler(documento.id)).toBeNull();
  });

  it("excluído lá, mas mudado aqui: fica, e sobe de novo", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.apagar(documento.id);
    await sincronia.adaptador.salvarDocumento(com(documento, "mudou aqui"));
    expect(await titulos()).toEqual(["mudou aqui"]);
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("mudou aqui");
  });

  it("excluído aqui enquanto subia pela primeira vez: a cópia que chegou sai", async () => {
    const documento = trabalho("novo");
    const soltar = nuvem.travar();
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    await sincronia.adaptador.excluirDocumento(documento.id);
    soltar();
    await assentar();
    await assentar();
    expect(nuvem.lido(documento.id)).toBeUndefined();
    expect(await estados.ler(documento.id)).toBeNull();
  });

  it("gravar o que foi excluído (o editor aberto em outra aba) o traz de volta", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await assentar();
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.excluirDocumento(documento.id);
    await sincronia.adaptador.salvarDocumento(com(documento, "ainda escrevendo"));
    nuvem.falharCom(null);
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS);
    await assentar();
    expect(tituloNaNuvem(documento.id)).toBe("ainda escrevendo");
    expect(await titulos()).toEqual(["ainda escrevendo"]);
  });
});

// Outro computador: outro navegador, a mesma nuvem.
function outroComputador() {
  const deLa = criarSincronia({
    local: criarAdaptadorMemoria(),
    estados: criarEstadosEmMemoria(),
    pendencias: criarPendenciasEmMemoria(),
    nuvem,
  });
  return deLa;
}

const imagemDe = (documentoId: string, id = "i1"): ImagemArmazenada => ({
  id,
  documentoId,
  formato: "png",
  largura: 10,
  altura: 10,
  bytes: new Uint8Array([1, 2, 3]),
});

const preset = (id: string, nome: string): PresetInstituicao => ({ id, nome, regras: {} });

describe("imagens, versões nomeadas e presets também vão (9.7.5)", () => {
  it("a imagem sobe antes do trabalho, e o outro computador a baixa quando a figura aparece", async () => {
    const documento = trabalho("com figura");
    await sincronia.adaptador.salvarDocumento(documento);
    await sincronia.adaptador.salvarImagem(imagemDe(documento.id));
    await assentar();
    expect(nuvem.imagens.has(`${documento.id}:i1`)).toBe(true);

    const la = outroComputador();
    const baixada = await la.adaptador.carregarImagem(documento.id, "i1");
    expect(baixada?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    // Fica lá: a segunda vez não vai à nuvem.
    nuvem.falharCom("sem-rede");
    expect(await la.adaptador.carregarImagem(documento.id, "i1")).not.toBeNull();
    la.encerrar();
  });

  it("a imagem de um trabalho que sobe vai antes dele", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    await sincronia.adaptador.salvarImagem(imagemDe(documento.id));
    await assentar();
    nuvem.falharCom(null);
    const ordem: string[] = [];
    const salvarImagem = nuvem.salvarImagem.bind(nuvem);
    const salvarSobre = nuvem.salvarSobre.bind(nuvem);
    nuvem.salvarImagem = async (imagem) => {
      ordem.push("imagem");
      await salvarImagem(imagem);
    };
    nuvem.salvarSobre = async (doc, base) => {
      ordem.push("trabalho");
      return salvarSobre(doc, base);
    };
    await sincronia.subirAgora(documento.id);
    expect(ordem).toEqual(["imagem", "trabalho"]);
  });

  it("sem rede, a imagem espera; com a rede, sobe", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await local.salvarDocumento(documento);
    await sincronia.adaptador.salvarImagem(imagemDe(documento.id));
    await assentar();
    expect(nuvem.imagens.size).toBe(0);
    nuvem.falharCom(null);
    sincronia.tentarDeNovo();
    await assentar();
    expect(nuvem.imagens.size).toBe(1);
    expect(await pendencias.listar()).toEqual([]);
  });

  it("sem rede ao fechar: sobe na próxima vez que o AURA abre", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await local.salvarDocumento(documento);
    await sincronia.adaptador.salvarImagem(imagemDe(documento.id));
    await assentar();
    sincronia.encerrar();
    nuvem.falharCom(null);
    iniciar();
    await sincronia.retomar();
    await assentar();
    expect(nuvem.imagens.size).toBe(1);
  });

  it("trabalho excluído antes de a imagem subir: ela não sobe", async () => {
    nuvem.falharCom("sem-rede");
    const documento = trabalho("v1");
    await local.salvarDocumento(documento);
    await sincronia.adaptador.salvarImagem(imagemDe(documento.id));
    await sincronia.adaptador.excluirDocumento(documento.id);
    nuvem.falharCom(null);
    sincronia.tentarDeNovo();
    await assentar();
    expect(nuvem.chamadas.imagem).toBe(0);
    expect(nuvem.imagens.size).toBe(0);
    expect(await pendencias.listar()).toEqual([]);
  });

  it("a versão nomeada sobe com o id e a data daqui; a automática fica aqui", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    const nomeada = await registrarVersao(sincronia.adaptador, documento, "Enviada ao orientador");
    await registrarVersao(sincronia.adaptador, com(documento, "v2"));
    await assentar();
    expect(nuvem.chamadas.versao).toBe(1);
    expect([...(nuvem.versoes.get(documento.id)?.values() ?? [])].map((v) => v.resumo)).toEqual([
      nomeada,
    ]);
  });

  it("o outro computador vê e abre a versão nomeada; excluída, sai de lá", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    const nomeada = await registrarVersao(sincronia.adaptador, documento, "Banca");
    await assentar();

    const la = outroComputador();
    expect((await la.adaptador.listarVersoes(documento.id)).map((v) => v.nome)).toEqual(["Banca"]);
    expect((await la.adaptador.carregarVersao(documento.id, nomeada.id))?.metadados.titulo).toBe(
      "v1",
    );
    la.encerrar();

    await sincronia.adaptador.excluirVersao(documento.id, nomeada.id);
    await assentar();
    expect(nuvem.versoes.get(documento.id)?.size).toBe(0);
  });

  it("excluída sem rede não volta na lista vindo de lá", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    const nomeada = await registrarVersao(sincronia.adaptador, documento, "Banca");
    await assentar();
    const excluir = nuvem.excluirVersao.bind(nuvem);
    nuvem.excluirVersao = async () => {
      throw new ErroNuvem("sem-rede");
    };
    await sincronia.adaptador.excluirVersao(documento.id, nomeada.id);
    await assentar();
    expect(nuvem.versoes.get(documento.id)?.size).toBe(1);
    expect(await sincronia.adaptador.listarVersoes(documento.id)).toEqual([]);
    nuvem.excluirVersao = excluir;
  });

  it("excluir a automática não gasta escrita na nuvem", async () => {
    const documento = trabalho("v1");
    await sincronia.adaptador.salvarDocumento(documento);
    const automatica = await sincronia.adaptador.salvarVersao(documento);
    await sincronia.adaptador.excluirVersao(documento.id, automatica.id);
    expect(await pendencias.listar()).toEqual([]);
  });

  it("presets: sobem, aparecem no outro computador e ficam lá; excluídos, saem", async () => {
    await sincronia.adaptador.salvarPreset(preset("p1", "UNICAP"));
    await assentar();
    const la = outroComputador();
    expect((await la.adaptador.listarPresets()).map((p) => p.nome)).toEqual(["UNICAP"]);
    nuvem.falharCom("sem-rede");
    expect((await la.adaptador.listarPresets()).map((p) => p.nome)).toEqual(["UNICAP"]);
    nuvem.falharCom(null);
    la.encerrar();

    await sincronia.adaptador.excluirPreset("p1");
    await assentar();
    expect(nuvem.presets.size).toBe(0);
  });

  it("salvo e excluído antes de subir: vale só a exclusão", async () => {
    nuvem.falharCom("sem-rede");
    await sincronia.adaptador.salvarPreset(preset("p1", "UNICAP"));
    await sincronia.adaptador.excluirPreset("p1");
    // Uma só na fila: a exclusão tomou o lugar da gravação.
    expect((await pendencias.listar()).map(({ pendencia }) => pendencia.tipo)).toEqual([
      "excluir-preset",
    ]);
    nuvem.falharCom(null);
    sincronia.tentarDeNovo();
    await assentar();
    expect(nuvem.chamadas.preset).toBe(0);
    expect(nuvem.presets.size).toBe(0);
    expect(await pendencias.listar()).toEqual([]);
  });

  it("mudado de novo enquanto subia: a mudança nova não se perde", async () => {
    const soltar = nuvem.travar();
    await sincronia.adaptador.salvarPreset(preset("p1", "Primeiro nome"));
    await assentar();
    await sincronia.adaptador.salvarPreset(preset("p1", "Segundo nome"));
    soltar();
    await assentar();
    await assentar();
    expect(nuvem.presets.get("p1")?.nome).toBe("Segundo nome");
    expect(await pendencias.listar()).toEqual([]);
  });

  it("recusa definitiva: sai da fila, e o resto segue", async () => {
    const salvarPreset = nuvem.salvarPreset.bind(nuvem);
    nuvem.salvarPreset = async (p) => {
      if (p.id === "ruim") throw new ErroNuvem("desconhecido");
      await salvarPreset(p);
    };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await sincronia.adaptador.salvarPreset(preset("ruim", "X"));
    await sincronia.adaptador.salvarPreset(preset("bom", "Y"));
    await assentar();
    expect([...nuvem.presets.keys()]).toEqual(["bom"]);
    expect(await pendencias.listar()).toEqual([]);
    expect(await local.listarPresets()).toHaveLength(2);
  });

  it("cota: espera mais, sem perder a fila", async () => {
    nuvem.falharCom("cota");
    await sincronia.adaptador.salvarPreset(preset("p1", "UNICAP"));
    await assentar();
    nuvem.falharCom(null);
    await vi.advanceTimersByTimeAsync(INTERVALO_SUBIDA_MS * 2);
    expect(nuvem.presets.size).toBe(0);
    await vi.advanceTimersByTimeAsync(ESPERA_COTA_MS);
    expect(nuvem.presets.size).toBe(1);
  });
});

describe("trazido de sem conta: conferir na nuvem antes de apagar a cópia (9.8)", () => {
  // O que `migrarTrabalho` deixa: o trabalho aqui, pendente, e a fila.
  async function trazido() {
    const documento = trabalho("Meu TCC");
    await local.salvarDocumento(documento);
    await local.salvarImagem(imagemDe(documento.id));
    const nomeada = await local.salvarVersao(documento, "Banca");
    await estados.gravar({ id: documento.id, base: 0, alterado: 1, subido: 0, migradoEm: 1000 });
    let ordem = 1;
    for (const pendencia of [
      { tipo: "imagem" as const, documentoId: documento.id, id: "i1" },
      { tipo: "versao" as const, documentoId: documento.id, id: nomeada.id },
    ]) {
      await pendencias.adicionar({ chave: chaveDaPendencia(pendencia), ordem: ordem++, pendencia });
    }
    return documento;
  }

  it("antes de subir, não; depois de subir tudo e reler, sim", async () => {
    const documento = await trazido();
    expect(await sincronia.confirmarNaNuvem(documento.id)).toBe(false);
    await sincronia.retomar();
    await assentar();
    expect(nuvem.imagens.size).toBe(1);
    expect(nuvem.versoes.get(documento.id)?.size).toBe(1);
    const leituras = nuvem.chamadas.carregar;
    expect(await sincronia.confirmarNaNuvem(documento.id)).toBe(true);
    expect(nuvem.chamadas.carregar).toBe(leituras + 1);
  });

  it("com a imagem ainda na fila, não", async () => {
    const documento = await trazido();
    const salvarImagem = nuvem.salvarImagem.bind(nuvem);
    nuvem.salvarImagem = async () => {
      throw new ErroNuvem("sem-rede");
    };
    await sincronia.retomar();
    await assentar();
    expect(await sincronia.confirmarNaNuvem(documento.id)).toBe(false);
    nuvem.salvarImagem = salvarImagem;
  });

  it("se a nuvem tem outra coisa, ou não responde, não", async () => {
    const documento = await trazido();
    await sincronia.retomar();
    await assentar();
    nuvem.falharCom("sem-rede");
    expect(await sincronia.confirmarNaNuvem(documento.id)).toBe(false);
    nuvem.falharCom(null);
    nuvem.deOutroComputador(com(documento, "mudou lá"));
    expect(await sincronia.confirmarNaNuvem(documento.id)).toBe(false);
  });

  it("mudado aqui depois de subir: não", async () => {
    const documento = await trazido();
    await sincronia.retomar();
    await assentar();
    await sincronia.adaptador.salvarDocumento(com(documento, "segue"));
    expect(await sincronia.confirmarNaNuvem(documento.id)).toBe(false);
  });

  it("podeApagarSemConta: só o trazido, e só se a cópia sem conta não mudou depois", () => {
    const estado = { id: "d", base: 1, alterado: 1, subido: 1, migradoEm: 1000 };
    expect(podeApagarSemConta(estado, new Date(1000))).toBe(true);
    expect(podeApagarSemConta(estado, new Date(999))).toBe(true);
    expect(podeApagarSemConta(estado, new Date(1001))).toBe(false);
    expect(podeApagarSemConta({ ...estado, migradoEm: undefined }, new Date(0))).toBe(false);
    expect(podeApagarSemConta(null, new Date(0))).toBe(false);
  });
});
