"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useSessao } from "@/lib/sessao-provider";
import { aceitarTermos } from "@/lib/termos";

import { CaixaAceite } from "./CaixaAceite";

// Tela de aceitar os termos (passo 9.9.4), no lugar dos trabalhos: para quem
// nunca aceitou (o aceite do cadastro não chegou à nuvem) e para quem aceitou
// uma versão anterior. Não há como continuar sem aceitar; sair é a outra porta.
export function AceitarTermos({
  uid,
  versao,
  mudaram,
  aoAceitar,
}: {
  uid: string;
  versao: string;
  // Já aceitou uma versão anterior.
  mudaram: boolean;
  aoAceitar: () => void;
}) {
  const { sair } = useSessao();
  const [marcado, setMarcado] = useState(false);
  const [erro, setErro] = useState<string | undefined>(undefined);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  async function aceitar() {
    if (!marcado) {
      setErro("Para continuar, aceite os termos e a política.");
      return;
    }
    setEnviando(true);
    setFalha(null);
    try {
      await aceitarTermos(uid, versao);
      aoAceitar();
    } catch {
      setFalha("Não foi possível agora. Confira a internet e tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center px-4 py-10">
      <main className="flex w-full max-w-[480px] flex-col gap-5 rounded-lg border border-[var(--border-subtle)] bg-card p-8 shadow-sm">
        <div>
          <h1 className="text-2xl">
            {mudaram ? "Os termos do AURA mudaram" : "Antes de continuar"}
          </h1>
          <p className="mt-2 font-sans text-sm text-muted">
            {mudaram
              ? "A política de privacidade ou os termos de uso foram atualizados. Leia e aceite para continuar a usar a conta."
              : "Para usar a conta, leia e aceite a política de privacidade e os termos de uso."}
          </p>
        </div>
        <CaixaAceite
          marcado={marcado}
          aoMudar={(valor) => {
            setMarcado(valor);
            if (valor) setErro(undefined);
          }}
          erro={erro}
        />
        {falha && <Alert tone="danger">{falha}</Alert>}
        <div className="flex flex-col gap-2">
          <Button size="lg" fullWidth loading={enviando} onClick={() => void aceitar()}>
            Aceitar e continuar
          </Button>
          <Button variant="ghost" fullWidth onClick={() => void sair()}>
            Sair da conta
          </Button>
        </div>
      </main>
    </div>
  );
}
