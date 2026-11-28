"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ReactNode } from "react";

import { EstadoCarregando } from "@/components/ui/Estados";
import { useSessao } from "@/lib/sessao-provider";

// Conta obrigatória para os trabalhos (passo 9.9.3; decisão da mantenedora em
// 25/11/2026): sem ninguém conectado, vai para "Entrar". Só vale com a nuvem
// configurada: sem ela, não há conta, e a sessão é `local`, nunca `fora`.
//
// Com conta e e-mail ainda não confirmado, entra: os trabalhos ficam só no
// navegador até a confirmação.
export function ExigeConta({ children }: { children: ReactNode }) {
  const { sessao } = useSessao();
  const router = useRouter();
  const fora = sessao.situacao === "fora";

  useEffect(() => {
    if (fora) router.replace("/entrar");
  }, [fora, router]);

  // Nada dos trabalhos sem conta aparece, nem por um instante.
  if (fora) return <EstadoCarregando texto="Indo para Entrar…" />;
  return children;
}
