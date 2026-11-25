"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { nomeDoBanco } from "@/core/nuvem/bancoLocal";
import { criarAdaptadorIndexedDB } from "@/core/persistence/indexeddb";
import type { AdaptadorPersistencia } from "@/core/persistence/types";

import { useSessao, type Sessao } from "./sessao-provider";

// Única linha que decide qual adaptador está ativo. Trocar para o adaptador
// Firestore (quando entrar, ver docs/aura-decisoes-e-pendencias.md §1.11) é
// mudar esta linha — nenhum componente importa `indexeddb.ts` nem, depois,
// `firestore.ts` direto; todos passam por `usePersistencia()`.
const criarAdaptadorAtivo = criarAdaptadorIndexedDB;

// `undefined` = usado fora do provider (erro de uso). `null` = provider
// montado, adaptador ainda abrindo (IndexedDB é assíncrono). Distinguir os
// dois é o que permite `usePersistencia` reclamar alto de um provider
// esquecido sem confundir isso com o estado normal de carregamento.
const PersistenciaContext = createContext<AdaptadorPersistencia | null | undefined>(undefined);
const NomeBancoContext = createContext<string | null>(null);

// `null` enquanto não se sabe quem está: nenhum banco serve (passo 9.6).
function bancoDaSessao(sessao: Sessao): string | null {
  if (sessao.situacao === "dentro") return nomeDoBanco(sessao.usuario.uid);
  if (sessao.situacao === "fora" || sessao.situacao === "local") return nomeDoBanco(null);
  return null;
}

export function PersistenciaProvider({ children }: { children: ReactNode }) {
  const { sessao } = useSessao();
  const nome = bancoDaSessao(sessao);
  const [aberto, setAberto] = useState<{ nome: string; adaptador: AdaptadorPersistencia } | null>(
    null,
  );

  useEffect(() => {
    if (nome === null) return;
    let cancelado = false;

    criarAdaptadorAtivo(nome).then((adaptador) => {
      if (!cancelado) setAberto({ nome, adaptador });
    });

    return () => {
      cancelado = true;
    };
  }, [nome]);

  // O de outra conta não serve nem enquanto o desta abre.
  const adaptador = aberto !== null && aberto.nome === nome ? aberto.adaptador : null;
  return (
    <NomeBancoContext.Provider value={nome}>
      <PersistenciaContext.Provider value={adaptador}>{children}</PersistenciaContext.Provider>
    </NomeBancoContext.Provider>
  );
}

// De quem são os trabalhos da tela. Muda quando a conta muda (`PorConta.tsx`).
export function useNomeBanco(): string | null {
  return useContext(NomeBancoContext);
}

// Devolve `null` enquanto o adaptador ainda não abriu — quem consome decide
// como tratar a espera (nenhuma UI de carregamento é imposta aqui).
export function usePersistencia(): AdaptadorPersistencia | null {
  const valor = useContext(PersistenciaContext);
  if (valor === undefined) {
    throw new Error("usePersistencia precisa ser usado dentro de <PersistenciaProvider>");
  }
  return valor;
}
