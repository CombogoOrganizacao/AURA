"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { mensagemDaConta } from "@/core/nuvem/conta";
import { useSessao } from "@/lib/sessao-provider";

const CLASSE_ITEM =
  "flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-left font-sans text-sm text-body no-underline hover:bg-sunken focus-visible:outline-none focus-visible:shadow-focus-ring";

// Conta de quem está usando (passo 9.5). Com conta, o nome, o e-mail e "Sair";
// sem, "Entrar" e "Criar conta". Num AURA sem a nuvem configurada, "Sair" fica
// desabilitado com a explicação: nada aqui finge sessão ativa. O avatar é um ícone
// genérico, e não iniciais de um nome inventado.
export function UserChip() {
  const { sessao, sair } = useSessao();
  const router = useRouter();
  const [falha, setFalha] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);

  async function aoSair() {
    setFalha(null);
    try {
      await sair();
      setAberto(false);
      router.push("/entrar");
    } catch (erro) {
      setFalha(mensagemDaConta(erro, "sair"));
    }
  }
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;

    function aoClicarFora(evento: MouseEvent) {
      if (!containerRef.current?.contains(evento.target as Node)) setAberto(false);
    }
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === "Escape") setAberto(false);
    }

    document.addEventListener("pointerdown", aoClicarFora);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("pointerdown", aoClicarFora);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [aberto]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={aberto}
        // Só ícones dentro: sem isto o botão não tem nome (axe, 6.6.4).
        aria-label="Conta"
        className="flex items-center gap-2 rounded-sm border border-transparent bg-transparent p-1 transition-colors hover:bg-sunken focus-visible:outline-none focus-visible:shadow-focus-ring"
      >
        <span
          aria-hidden="true"
          className="flex size-[30px] items-center justify-center rounded-full bg-creme-300 text-bordo-800"
        >
          <Icon name="user" size={16} />
        </span>
        <Icon name="chevron-down" size={14} className="text-muted" />
      </button>

      {aberto && (
        <div
          role="menu"
          className="absolute right-0 top-[42px] z-10 flex w-56 flex-col gap-0.5 rounded-md border border-[var(--border-subtle)] bg-card p-1.5 shadow-lg"
        >
          {sessao.situacao === "dentro" && (
            <>
              <div className="px-2.5 py-1.5 font-sans">
                <p className="truncate text-sm font-semibold text-title">
                  {sessao.usuario.nome || "Sua conta"}
                </p>
                <p className="truncate text-2xs text-subtle">{sessao.usuario.email}</p>
              </div>
              <Link
                href="/conta"
                role="menuitem"
                onClick={() => setAberto(false)}
                className={CLASSE_ITEM}
              >
                <Icon name="user" size={15} />
                Minha conta
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => void aoSair()}
                className={CLASSE_ITEM}
              >
                <Icon name="log-out" size={15} />
                Sair
              </button>
              {falha && (
                <p role="alert" className="px-2.5 pb-1 font-sans text-2xs text-danger">
                  {falha}
                </p>
              )}
            </>
          )}
          {sessao.situacao === "fora" && (
            <>
              <Link href="/entrar" role="menuitem" className={CLASSE_ITEM}>
                Entrar
              </Link>
              <Link href="/cadastrar" role="menuitem" className={CLASSE_ITEM}>
                Criar conta
              </Link>
            </>
          )}
          {sessao.situacao === "abrindo" && (
            <p className="px-2.5 py-1.5 font-sans text-2xs text-subtle">Verificando a conta…</p>
          )}
          {sessao.situacao === "indisponivel" && (
            <p className="px-2.5 py-1.5 font-sans text-2xs text-danger">
              A nuvem não abriu. Recarregue a página para tentar de novo.
            </p>
          )}
          {sessao.situacao === "local" && (
            <>
              <button
                type="button"
                role="menuitem"
                disabled
                className="flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-left font-sans text-sm text-disabled disabled:cursor-not-allowed"
              >
                <Icon name="log-out" size={15} />
                Sair
              </button>
              <p className="px-2.5 pb-1 font-sans text-2xs text-subtle">
                Disponível quando a autenticação existir.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
