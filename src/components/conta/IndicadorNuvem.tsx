"use client";

import { useEffect, useState } from "react";

import { Icon, type NomeIcone } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import type { Sincronia, SituacaoNuvem } from "@/core/nuvem/sincronia";

// Onde o trabalho está, no editor (passo 9.7.2), no lugar do selo "Só neste
// navegador". **Nunca diz "Na nuvem" sem que a nuvem tenha o que está aqui**: o
// autosave do lado já diz se o navegador gravou.
const TEXTOS: Record<
  SituacaoNuvem,
  { texto: string; dica: string; icone: NomeIcone; tom: string }
> = {
  "em-dia": {
    texto: "Na nuvem",
    dica: "A nuvem tem o que está aqui: o trabalho abre em outro computador.",
    icone: "cloud-check",
    tom: "text-success",
  },
  pendente: {
    texto: "Na nuvem em instantes",
    dica: "Salvo neste navegador. Sobe para a nuvem em até um minuto, e ao sair do trabalho.",
    icone: "cloud-upload",
    tom: "text-subtle",
  },
  enviando: {
    texto: "Enviando à nuvem…",
    dica: "Salvo neste navegador, e subindo para a nuvem.",
    icone: "cloud-upload",
    tom: "text-subtle",
  },
  "sem-rede": {
    texto: "Sem conexão",
    dica: "Salvo neste navegador. Sobe para a nuvem quando a conexão voltar.",
    icone: "cloud-off",
    tom: "text-warning",
  },
  cota: {
    texto: "Nuvem no limite de hoje",
    dica: "Salvo neste navegador. A nuvem gratuita atingiu o limite do dia, e o trabalho sobe quando ele voltar.",
    icone: "cloud-off",
    tom: "text-warning",
  },
  "sem-acesso": {
    texto: "Nuvem recusou",
    dica: "Salvo neste navegador. Saia e entre de novo; se o e-mail não foi confirmado, confirme.",
    icone: "cloud-alert",
    tom: "text-danger",
  },
  conflito: {
    texto: "Alterado em outro computador",
    dica: "Salvo neste navegador, mas não na nuvem: lá há uma versão feita em outro computador. Ela está no Histórico.",
    icone: "cloud-alert",
    tom: "text-danger",
  },
  erro: {
    texto: "Nuvem com problema",
    dica: "Salvo neste navegador, mas não na nuvem. Exporte uma cópia por garantia.",
    icone: "cloud-alert",
    tom: "text-danger",
  },
};

export function IndicadorNuvem({
  sincronia,
  documentoId,
  compacto = false,
}: {
  sincronia: Sincronia;
  documentoId: string;
  /** Só o ícone, com o texto para o leitor de tela: uma linha da lista. */
  compacto?: boolean;
}) {
  const [situacao, setSituacao] = useState(() => sincronia.situacao(documentoId));

  useEffect(
    () =>
      sincronia.observar((id, nova) => {
        if (id === documentoId) setSituacao(nova);
      }),
    [sincronia, documentoId],
  );

  if (!situacao) return null;
  const { texto, dica, icone, tom } = TEXTOS[situacao];
  return (
    <Tooltip content={dica}>
      <span
        tabIndex={0}
        data-nuvem={situacao}
        aria-live="polite"
        className={`flex shrink-0 items-center gap-1 rounded-xs font-sans text-2xs ${tom} focus-visible:outline-none focus-visible:shadow-focus-ring`}
      >
        <Icon name={icone} size={13} />
        {/* Abaixo de 1024 px só o ícone, como o selo que este substitui. */}
        <span className={compacto ? "sr-only" : "sr-only lg:not-sr-only"}>{texto}</span>
      </span>
    </Tooltip>
  );
}
