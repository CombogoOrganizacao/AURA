"use client";

import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import type { Documento } from "@/core/document/types";
import { ErroNuvem } from "@/core/nuvem/erros";
import { NOME_COPIA_DE_OUTRO, NOME_COPIA_DESTE, type Sincronia } from "@/core/nuvem/sincronia";

// Conflito no editor (passo 9.7.4): o trabalho mudou aqui e em outro computador.
// Nada foi sobrescrito; a cópia de lá já está no Histórico. O usuário escolhe
// qual fica, e a outra continua no Histórico.
//
// Antes de escolher, a tela grava o que estava esperando o autosave
// (`salvarAgora`): as últimas teclas não podem voltar por cima da escolha.
export function AvisoConflito({
  sincronia,
  documentoId,
  salvarAgora,
  trocarNaTela,
  aoAparecer,
}: {
  sincronia: Sincronia;
  documentoId: string;
  salvarAgora: () => Promise<void>;
  // Mostra o trabalho de lá no lugar do daqui.
  trocarNaTela: (documento: Documento) => Promise<void>;
  // O conflito apareceu: a cópia de lá acabou de entrar no Histórico.
  aoAparecer: () => void;
}) {
  const [situacao, setSituacao] = useState(() => sincronia.situacao(documentoId));
  const [ocupado, setOcupado] = useState<"este" | "outro" | null>(null);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(
    () =>
      sincronia.observar((id, nova) => {
        if (id === documentoId) setSituacao(nova);
      }),
    [sincronia, documentoId],
  );

  const emConflito = situacao === "conflito";
  useEffect(() => {
    if (emConflito) aoAparecer();
  }, [emConflito, aoAparecer]);

  if (!emConflito && ocupado === null) return null;

  async function escolher(qual: "este" | "outro") {
    setOcupado(qual);
    setFalha(null);
    try {
      await salvarAgora();
      if (qual === "este") await sincronia.manterEste(documentoId);
      else await trocarNaTela(await sincronia.usarOutro(documentoId));
    } catch (erro) {
      setFalha(erro instanceof ErroNuvem ? erro.message : "Não foi possível agora. Tente de novo.");
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="border-b border-[var(--border-subtle)] bg-card px-4 py-3">
      <Alert
        tone="warning"
        title="Este trabalho foi alterado em outro computador"
        action={
          <>
            <Button
              size="sm"
              variant="outline"
              loading={ocupado === "este"}
              disabled={ocupado !== null}
              onClick={() => void escolher("este")}
            >
              Ficar com este
            </Button>
            <Button
              size="sm"
              variant="outline"
              loading={ocupado === "outro"}
              disabled={ocupado !== null}
              onClick={() => void escolher("outro")}
            >
              Usar o de lá
            </Button>
          </>
        }
      >
        Ele não sobe para a nuvem até você escolher. Nada se perde: o de lá está no Histórico como “
        {NOME_COPIA_DE_OUTRO}”; se usar o de lá, o daqui fica como “{NOME_COPIA_DESTE}”.
        {falha && <span className="mt-1.5 block font-semibold">{falha}</span>}
      </Alert>
    </div>
  );
}
