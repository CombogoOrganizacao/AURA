"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { EstadoCarregando } from "@/components/ui/Estados";
import { precisaAceitar } from "@/core/nuvem/termos";
import { useSessao } from "@/lib/sessao-provider";
import { lerAceiteDaConta, termosVigentes, versaoJaAceita } from "@/lib/termos";

import { AceitarTermos } from "./AceitarTermos";

// Conta obrigatória para os trabalhos (passo 9.9.3; decisão da mantenedora em
// 25/11/2026): sem ninguém conectado, vai para "Entrar". Só vale com a nuvem
// configurada: sem ela, não há conta, e a sessão é `local`, nunca `fora`.
//
// Com conta e e-mail ainda não confirmado, entra: os trabalhos ficam só no
// navegador até a confirmação.
//
// Termos (passo 9.9.4): com texto em vigor, quem não aceitou a versão atual vê
// a tela de aceite no lugar dos trabalhos. Se a nuvem não responder (sem
// internet), entra assim mesmo: o trabalho não fica preso a isso, e o pedido
// volta na próxima abertura com rede.
type EstadoAceite = { uid: string; situacao: "ok" | "precisa" | "mudaram" };

export function ExigeConta({ children }: { children: ReactNode }) {
  const { sessao } = useSessao();
  const router = useRouter();
  const fora = sessao.situacao === "fora";
  const uid = sessao.situacao === "dentro" ? sessao.usuario.uid : null;

  const [aceite, setAceite] = useState<EstadoAceite | null>(() =>
    uid && termosVigentes && versaoJaAceita(uid) === termosVigentes.versao
      ? { uid, situacao: "ok" }
      : null,
  );

  useEffect(() => {
    if (fora) router.replace("/entrar");
  }, [fora, router]);

  useEffect(() => {
    if (!uid || !termosVigentes || aceite?.uid === uid) return;
    const vigentes = termosVigentes;
    let ativo = true;
    lerAceiteDaConta(uid)
      .then((lido) => {
        if (!ativo) return;
        const situacao = !precisaAceitar(vigentes, lido) ? "ok" : lido ? "mudaram" : "precisa";
        setAceite({ uid, situacao });
      })
      .catch(() => {
        if (ativo) setAceite({ uid, situacao: "ok" });
      });
    return () => {
      ativo = false;
    };
  }, [uid, aceite?.uid]);

  // Nada dos trabalhos sem conta aparece, nem por um instante.
  if (fora) return <EstadoCarregando texto="Indo para Entrar…" />;
  if (uid && termosVigentes) {
    if (aceite?.uid !== uid) return <EstadoCarregando texto="Abrindo…" />;
    if (aceite.situacao !== "ok") {
      return (
        <AceitarTermos
          uid={uid}
          versao={termosVigentes.versao}
          mudaram={aceite.situacao === "mudaram"}
          aoAceitar={() => setAceite({ uid, situacao: "ok" })}
        />
      );
    }
  }
  return children;
}
