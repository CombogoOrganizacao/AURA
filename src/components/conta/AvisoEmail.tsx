"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { mensagemDaConta } from "@/core/nuvem/conta";
import { useSessao } from "@/lib/sessao-provider";

// Enquanto o e-mail não é confirmado (passo 9.5): a nuvem recusa quem não o
// confirmou (`firebase/firestore.rules`). Fixo, sem X: sem isto o trabalho não
// tem cópia fora deste navegador.
export function AvisoEmail() {
  const { sessao, reenviarConfirmacao, atualizar } = useSessao();
  const [ocupado, setOcupado] = useState<"reenviar" | "atualizar" | null>(null);
  const [retorno, setRetorno] = useState<string | null>(null);

  if (sessao.situacao !== "dentro" || sessao.usuario.emailVerificado) return null;

  async function fazer(acao: "reenviar" | "atualizar") {
    setOcupado(acao);
    setRetorno(null);
    try {
      if (acao === "reenviar") {
        await reenviarConfirmacao();
        setRetorno("Enviamos de novo. Confira também a caixa de spam.");
      } else if (!(await atualizar())) {
        setRetorno("O e-mail ainda não foi confirmado.");
      }
    } catch (erro) {
      setRetorno(mensagemDaConta(erro, acao));
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="px-4 pt-4 md:px-8">
      <Alert
        tone="warning"
        title="Confirme seu e-mail"
        action={
          <>
            <Button
              size="sm"
              variant="outline"
              loading={ocupado === "atualizar"}
              disabled={ocupado !== null}
              onClick={() => void fazer("atualizar")}
            >
              Já confirmei
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={ocupado === "reenviar"}
              disabled={ocupado !== null}
              onClick={() => void fazer("reenviar")}
            >
              Enviar de novo
            </Button>
          </>
        }
      >
        Mandamos uma mensagem para <strong>{sessao.usuario.email}</strong>. Abra o link dela; pode
        estar na caixa de spam. Até lá, seus trabalhos ficam salvos só neste navegador.
        {retorno && <span className="mt-1.5 block font-semibold">{retorno}</span>}
      </Alert>
    </div>
  );
}
