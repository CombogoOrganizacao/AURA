"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { nomeDoBanco } from "@/core/nuvem/bancoLocal";
import type { Sincronia } from "@/core/nuvem/sincronia";
import type { AdaptadorPersistencia } from "@/core/persistence/types";

import { abrirArmazenamento } from "./armazenamento";
import { useSessao, type Sessao } from "./sessao-provider";

// Quem decide o adaptador é `abrirArmazenamento` (src/lib/armazenamento.ts):
// o do navegador, ou ele com a sincronização por cima (passo 9.7.2). Nenhum
// componente importa `indexeddb.ts` nem `firestore.ts` direto; todos passam
// por `usePersistencia()`.

// `undefined` = usado fora do provider (erro de uso). `null` = provider
// montado, adaptador ainda abrindo (IndexedDB é assíncrono). Distinguir os
// dois é o que permite `usePersistencia` reclamar alto de um provider
// esquecido sem confundir isso com o estado normal de carregamento.
const PersistenciaContext = createContext<AdaptadorPersistencia | null | undefined>(undefined);
const NomeBancoContext = createContext<string | null>(null);
const SincroniaContext = createContext<Sincronia | null>(null);

// `null` enquanto não se sabe quem está: nenhum banco serve (passo 9.6).
function bancoDaSessao(sessao: Sessao): string | null {
  if (sessao.situacao === "dentro") return nomeDoBanco(sessao.usuario.uid);
  if (sessao.situacao === "fora" || sessao.situacao === "local") return nomeDoBanco(null);
  return null;
}

export function PersistenciaProvider({ children }: { children: ReactNode }) {
  const { sessao } = useSessao();
  const nome = bancoDaSessao(sessao);
  // A nuvem só com o e-mail confirmado: sem ele, as regras recusam tudo.
  const uid =
    sessao.situacao === "dentro" && sessao.usuario.emailVerificado ? sessao.usuario.uid : null;
  const chave = nome === null ? null : `${nome}|${uid ?? ""}`;
  const [aberto, setAberto] = useState<{
    chave: string;
    adaptador: AdaptadorPersistencia;
    sincronia: Sincronia | null;
  } | null>(null);

  useEffect(() => {
    if (nome === null || chave === null) return;
    let cancelado = false;
    let sincronia: Sincronia | null = null;

    abrirArmazenamento(nome, uid).then((armazenamento) => {
      if (cancelado) {
        armazenamento.sincronia?.encerrar();
        return;
      }
      sincronia = armazenamento.sincronia;
      setAberto({ chave, ...armazenamento });
    });

    // A rede voltou: o que parou por ela tenta de novo.
    const aoVoltarARede = () => sincronia?.tentarDeNovo();
    window.addEventListener("online", aoVoltarARede);

    return () => {
      cancelado = true;
      window.removeEventListener("online", aoVoltarARede);
      // O que ficou pendente continua marcado no navegador e sobe da próxima vez.
      sincronia?.encerrar();
    };
  }, [nome, uid, chave]);

  // O de outra conta não serve nem enquanto o desta abre.
  const atual = aberto !== null && aberto.chave === chave ? aberto : null;
  return (
    <NomeBancoContext.Provider value={nome}>
      <SincroniaContext.Provider value={atual?.sincronia ?? null}>
        <PersistenciaContext.Provider value={atual?.adaptador ?? null}>
          {children}
        </PersistenciaContext.Provider>
      </SincroniaContext.Provider>
    </NomeBancoContext.Provider>
  );
}

// A sincronização com a nuvem, ou `null` quando os trabalhos ficam só no
// navegador (sem conta, sem e-mail confirmado, ou a nuvem não abriu).
export function useSincronia(): Sincronia | null {
  return useContext(SincroniaContext);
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
