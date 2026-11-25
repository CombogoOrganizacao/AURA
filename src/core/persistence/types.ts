import type { FormatoImagem } from "../document/imagem";
import type { Documento } from "../document/types";
import type { PresetInstituicao } from "../rules/types";

// Interface de persistência que o editor programa contra — sem menção a
// IndexedDB nem a Firestore. O adaptador local (passo 1.2.3) implementa
// isto primeiro; o adaptador Firestore substitui depois sem tocar no editor
// (ver docs/aura-decisoes-e-pendencias.md §1.11). Trocar de adaptador é
// trocar qual implementação de `AdaptadorPersistencia` o provider (1.2.4)
// expõe, nunca uma mudança no código que chama esta interface.

// Resumo para a tela "Meus Trabalhos" (lista simples, sem pastas): só o que
// a lista mostra — título e última modificação. O documento inteiro só é
// carregado ao abrir um item.
export interface ResumoDocumento {
  id: string;
  titulo: string;
  atualizadoEm: Date;
}

// Resumo de uma entrada do histórico de versões. `nome` presente marca um
// snapshot manual (nomeado pela pessoa); ausente, é automático.
//
// O resumo e o snapshot andam separados de propósito: listar o histórico não
// carrega nenhum documento inteiro. No Firestore, o resumo é um registro
// pequeno na subcoleção de versões, e o snapshot vai comprimido, em partes,
// abaixo dele (docs/to-do-nuvem.md).
export interface ResumoVersao {
  id: string;
  criadoEm: Date;
  nome?: string;
  automatica: boolean;
}

// Imagem de uma figura (passo 6.1.2). O documento guarda só o `id`
// (`NoFigura.imagem`); os bytes ficam aqui, fora dele. Dentro do documento,
// cada autosave regravaria as imagens, cada versão do histórico guardaria
// uma cópia, e no Firestore o documento passaria do limite de 1 MB. Na nuvem,
// os bytes vão em partes, num registro à parte (docs/to-do-nuvem.md).
//
// Uma imagem nunca é apagada sozinha, nem ao ser trocada na figura: uma
// versão do histórico pode apontar para ela. Sai só com o documento.
export interface ImagemArmazenada {
  id: string;
  documentoId: string;
  formato: FormatoImagem;
  // Em pixels.
  largura: number;
  altura: number;
  // Só nas que o AURA reduziu ao guardar (passo 9.3.1): como eram antes. É o
  // que diz quais precisariam ser inseridas de novo se a redução acabar.
  larguraOriginal?: number;
  alturaOriginal?: number;
  bytes: Uint8Array;
}

export interface AdaptadorPersistencia {
  salvarDocumento(documento: Documento): Promise<void>;
  carregarDocumento(id: string): Promise<Documento | null>;
  listarDocumentos(): Promise<ResumoDocumento[]>;

  // Histórico de versões (passo 5.3.1). A retenção não mora no adaptador:
  // é `registrarVersao()` (versions.ts), escrita sobre estes métodos, para
  // o adaptador Firestore herdar a mesma política sem reescrevê-la.
  //
  // Os métodos de uma versão pedem também o id do documento: no Firestore a
  // versão só é endereçável pelo caminho do documento dono dela.

  // Da mais recente para a mais antiga.
  listarVersoes(documentoId: string): Promise<ResumoVersao[]>;
  // Grava um snapshot do documento inteiro, não um diff (§1.11).
  salvarVersao(documento: Documento, nome?: string): Promise<ResumoVersao>;
  // O documento como estava na versão, ou `null` se ela não existe.
  carregarVersao(documentoId: string, versaoId: string): Promise<Documento | null>;
  excluirVersao(documentoId: string, versaoId: string): Promise<void>;

  // Apaga também todas as versões e imagens do documento.
  excluirDocumento(id: string): Promise<void>;

  // Imagens das figuras (passo 6.1.2). Salvar com um id existente substitui.
  salvarImagem(imagem: ImagemArmazenada): Promise<void>;
  // `null` se não existe ou é de outro documento, como `carregarVersao`.
  carregarImagem(documentoId: string, id: string): Promise<ImagemArmazenada | null>;

  // Presets de instituição (passo 5.1.3, `rules/presets.ts`). Não pertencem
  // a um documento: um preset serve a todos os trabalhos da mesma
  // instituição. Salvar com um id existente substitui.
  salvarPreset(preset: PresetInstituicao): Promise<void>;
  listarPresets(): Promise<PresetInstituicao[]>;
  excluirPreset(id: string): Promise<void>;
}
