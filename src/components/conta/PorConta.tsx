"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { EstadoCarregando, EstadoErro } from "@/components/ui/Estados";
import { useNomeBanco } from "@/lib/persistence-provider";
import { useSessao } from "@/lib/sessao-provider";

// Envolve o que mostra trabalhos (passo 9.6). Trocou a conta, a tela nasce de
// novo: nada da conta anterior fica nela.
export function PorConta({
  sairAoTrocar = false,
  children,
}: {
  /** O trabalho aberto é da conta que saiu: a tela dele não serve à outra. */
  sairAoTrocar?: boolean;
  children: ReactNode;
}) {
  const { sessao } = useSessao();
  const nomeBanco = useNomeBanco();
  const router = useRouter();
  const [primeiro, setPrimeiro] = useState(nomeBanco);
  if (primeiro === null && nomeBanco !== null) setPrimeiro(nomeBanco);

  const trocou = sairAoTrocar && primeiro !== null && nomeBanco !== null && nomeBanco !== primeiro;
  const destino = sessao.situacao === "dentro" ? "/documentos" : "/entrar";
  useEffect(() => {
    if (trocou) router.replace(destino);
  }, [trocou, destino, router]);

  // Sem saber quem está, nenhum banco serve: abrir o comum esconderia os
  // trabalhos do usuário e guardaria os novos no lugar errado.
  if (sessao.situacao === "indisponivel") {
    return (
      <EstadoErro
        titulo="Não foi possível verificar a sua conta."
        descricao="Seus trabalhos continuam salvos. Recarregue a página para tentar de novo."
        action={
          <Button variant="outline" onClick={() => window.location.reload()}>
            Recarregar
          </Button>
        }
      />
    );
  }
  if (trocou) return <EstadoCarregando />;
  return <Fragment key={nomeBanco}>{children}</Fragment>;
}
