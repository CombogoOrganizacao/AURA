"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
import { LinkButton } from "@/components/ui/LinkButton";

import { Brand } from "./Brand";
import { UserChip } from "./UserChip";

export type AppTopBarMode = "guest" | "app" | "editor";

interface AppTopBarProps {
  mode: AppTopBarMode;
  /** Modo `editor`: título do documento, ao lado do botão de voltar. */
  docTitle?: string;
  /** Modo `editor`: status do autosave ("Salvo", "Salvando…"...), já pronto. */
  statusAutosave?: ReactNode;
  /** Modo `editor`: aviso fixo depois do status (o de dados locais, 6.4.2). */
  aviso?: ReactNode;
  /** Modo `editor`: slot de ações — o botão "Exportar .docx" existente. */
  acoes?: ReactNode;
}

const NAV_APP = [
  { href: "/documentos", label: "Meus documentos" },
  { href: "/editais", label: "Central de editais" },
] as const;

// Uma barra, três modos — `guest` na landing, `app` nas telas internas,
// `editor` sobre o documento. Altura fixa `--topbar-h`. A marca aparece
// nos três modos (mesmo lockup, mesmo destino de clique); o modo `editor`
// soma um botão de voltar contextual — redundante com a marca em destino,
// mas é o padrão do próprio UI kit de referência (Overleaf-like: logo
// sempre no canto, voltar contextual dentro da barra de trabalho).
export function AppTopBar({ mode, docTitle, statusAutosave, aviso, acoes }: AppTopBarProps) {
  const caminho = usePathname();

  return (
    <header
      className={[
        "flex h-[var(--topbar-h)] shrink-0 items-center border-b border-[var(--border-subtle)] bg-card",
        // No celular a barra aperta (6.4.4).
        mode === "editor" ? "gap-2" : "gap-3",
        "px-3 md:gap-6 md:px-6",
      ].join(" ")}
    >
      {/* No editor em tela estreita, a seta de voltar já leva a "Meus
          documentos", o mesmo destino da marca: ela sai para caber o resto. */}
      {mode === "editor" ? (
        <span className="hidden md:flex">
          <Brand href="/documentos" />
        </span>
      ) : (
        <Brand href={mode === "guest" ? "/" : "/documentos"} />
      )}

      {mode === "guest" && (
        <>
          {/* No celular os dois atalhos da própria página não cabem, e quem
              rola chega a eles. */}
          <nav className="hidden flex-1 items-center justify-center gap-6 md:flex">
            <Link
              href="/#recursos"
              className="font-sans text-sm text-body no-underline hover:text-bordo-700"
            >
              Recursos
            </Link>
            <Link
              href="/#normas"
              className="flex items-center gap-1.5 font-sans text-sm text-body no-underline hover:text-bordo-700"
            >
              <Icon name="ruler" size={15} />
              Como funcionam as normas ABNT
            </Link>
          </nav>
          <Link
            href="/entrar"
            className="ml-auto font-sans text-sm text-body no-underline hover:text-bordo-700 md:ml-0"
          >
            Entrar
          </Link>
          <LinkButton href="/documentos" size="md">
            Comece grátis
          </LinkButton>
        </>
      )}

      {mode === "app" && (
        <>
          <nav className="flex min-w-0 flex-1 items-stretch gap-3 self-stretch md:gap-5">
            {NAV_APP.map((item) => {
              const ativo = caminho === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={ativo ? "page" : undefined}
                  className={[
                    "-mb-px flex items-center border-b-2 px-0.5 font-sans text-xs leading-tight no-underline md:text-sm",
                    "transition-[color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-standard)]",
                    ativo
                      ? "border-bordo-700 font-semibold text-bordo-700"
                      : "border-transparent text-muted hover:text-body",
                  ].join(" ")}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <UserChip />
        </>
      )}

      {mode === "editor" && (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Link
              href="/documentos"
              aria-label="Voltar aos documentos"
              className="flex shrink-0 text-muted hover:text-body"
            >
              <Icon name="arrow-left" size={17} />
            </Link>
            {/* No celular o título não cabe ao lado das ações e sai; o status
                do autosave fica, porque é ele que diz se o trabalho salvou.
                Largura máxima: título de TCC passa fácil de cem caracteres,
                e inteiro ele empurrava o status e o selo contra o
                "Importar". O título completo fica no `title`. */}
            <span
              title={docTitle || undefined}
              className="hidden min-w-0 truncate font-serif text-md text-body md:block md:max-w-[28rem]"
            >
              {docTitle || "Documento sem título"}
            </span>
            {statusAutosave && (
              <span
                role="status"
                className="min-w-0 truncate font-sans text-2xs text-subtle md:flex md:shrink-0 md:items-center md:gap-1"
              >
                {statusAutosave}
              </span>
            )}
            {/* Fora do `role="status"`: é fixo, não muda, e não deve ser
                anunciado de novo a cada mudança do autosave. O invólucro não
                encolhe: o do `Tooltip` encolhia até a última palavra, e o
                texto transbordava por cima do "Importar". */}
            {aviso && <span className="flex shrink-0">{aviso}</span>}
          </div>
          {acoes}
          <UserChip />
        </>
      )}
    </header>
  );
}
