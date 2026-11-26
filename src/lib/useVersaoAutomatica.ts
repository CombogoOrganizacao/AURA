"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { Documento } from "@/core/document/types";
import type { AdaptadorPersistencia, ResumoVersao } from "@/core/persistence/types";
import {
  criarAgendadorDeVersao,
  type AgendadorDeVersao,
} from "@/core/persistence/versaoAutomatica";
import { registrarVersao, restaurarVersao, substituirDocumento } from "@/core/persistence/versions";

export interface EstadoHistorico {
  // Da mais recente para a mais antiga; `null` enquanto carrega.
  versoes: ResumoVersao[] | null;
  // A última versão automática não foi gravada.
  falhouAutomatica: boolean;
  salvarNomeada: (nome: string) => Promise<void>;
  // Restaura a versão (passo 5.3.3); o texto de agora vira a versão
  // `nomeDoAnterior`. Quem troca o documento na tela é `aoRestaurar`.
  restaurar: (versaoId: string, nomeDoAnterior: string) => Promise<void>;
  // Troca o documento aberto por `novo` (reimportação do `.tex`, passo
  // 6.2.4), com o texto de agora guardado como a versão `nomeDoAnterior`.
  substituir: (novo: Documento, nomeDoAnterior: string) => Promise<void>;
  // Mostra `novo`, já gravado por quem chama (o conflito da nuvem, 9.7.4).
  trocarNaTela: (novo: Documento) => Promise<void>;
  // Lê de novo a lista: uma versão foi gravada por fora da tela (a cópia de
  // outro computador, no conflito da nuvem).
  recarregar: () => Promise<void>;
}

// Histórico de versões do documento aberto (passo 5.3.2). A regra de quando
// gravar é `criarAgendadorDeVersao` (src/core/persistence/versaoAutomatica.ts,
// testada com timers falsos); a retenção é `registrarVersao`. Este hook só
// liga os dois ao ciclo de vida do React e mantém a lista que o painel mostra.
//
// O agendador nasce com o documento como foi aberto. As mudanças chegam por
// efeito, e a primeira execução é pulada, como no `useAutosave`: abrir o
// documento não é uma edição.
export function useVersaoAutomatica(
  documento: Documento,
  persistencia: AdaptadorPersistencia,
  aoRestaurar: (restaurado: Documento) => void,
): EstadoHistorico {
  const [versoes, setVersoes] = useState<ResumoVersao[] | null>(null);
  const [falhouAutomatica, setFalhouAutomatica] = useState(false);

  const documentoRef = useRef(documento);
  useEffect(() => {
    documentoRef.current = documento;
  });

  const aoRestaurarRef = useRef(aoRestaurar);
  useEffect(() => {
    aoRestaurarRef.current = aoRestaurar;
  });

  const agendadorRef = useRef<AgendadorDeVersao | null>(null);
  const documentoId = documento.id;
  useEffect(() => {
    let ativo = true;
    // Relista depois de cada versão: a retenção pode ter tirado as antigas.
    const recarregar = () =>
      persistencia.listarVersoes(documentoId).then((lista) => {
        if (ativo) setVersoes(lista);
      });

    const agendador = criarAgendadorDeVersao({
      documentoInicial: documentoRef.current,
      registrar: (atual, nome) => registrarVersao(persistencia, atual, nome),
      aoRegistrar: (versao) => {
        if (!ativo) return;
        if (versao.automatica) setFalhouAutomatica(false);
        void recarregar();
      },
      aoFalhar: () => {
        if (ativo) setFalhouAutomatica(true);
      },
    });
    agendadorRef.current = agendador;
    void recarregar();

    return () => {
      ativo = false;
      agendador.encerrar();
      agendadorRef.current = null;
    };
  }, [persistencia, documentoId]);

  const primeiraExecucao = useRef(true);
  useEffect(() => {
    if (primeiraExecucao.current) {
      primeiraExecucao.current = false;
      return;
    }
    agendadorRef.current?.mudou(documento);
  }, [documento]);

  const salvarNomeada = useCallback(async (nome: string) => {
    await agendadorRef.current?.salvarNomeada(documentoRef.current, nome);
  }, []);

  // Depois de gravado: a tela passa a mostrar o documento novo.
  const trocarNaTela = useCallback(
    async (novo: Documento) => {
      // Antes de a tela trocar o documento: a troca chega ao agendador como
      // uma mudança, e ele precisa já saber que é a base.
      agendadorRef.current?.definirBase(novo);
      aoRestaurarRef.current(novo);
      setVersoes(await persistencia.listarVersoes(novo.id));
    },
    [persistencia],
  );

  const restaurar = useCallback(
    async (versaoId: string, nomeDoAnterior: string) => {
      const { documento: restaurado } = await restaurarVersao(
        persistencia,
        documentoRef.current,
        versaoId,
        nomeDoAnterior,
      );
      await trocarNaTela(restaurado);
    },
    [persistencia, trocarNaTela],
  );

  const substituir = useCallback(
    async (novo: Documento, nomeDoAnterior: string) => {
      await substituirDocumento(persistencia, documentoRef.current, novo, nomeDoAnterior);
      await trocarNaTela(novo);
    },
    [persistencia, trocarNaTela],
  );

  const recarregar = useCallback(async () => {
    setVersoes(await persistencia.listarVersoes(documentoId));
  }, [persistencia, documentoId]);

  return {
    versoes,
    falhouAutomatica,
    salvarNomeada,
    restaurar,
    substituir,
    trocarNaTela,
    recarregar,
  };
}
