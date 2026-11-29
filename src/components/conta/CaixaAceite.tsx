"use client";

import Link from "next/link";

import { Checkbox } from "@/components/ui/Checkbox";

// A caixa "Li e aceito" (passo 9.9.4), no cadastro e na tela de aceitar de
// novo. Os links abrem em outra aba, para quem lê não perder o que preencheu.
export function CaixaAceite({
  marcado,
  aoMudar,
  erro,
}: {
  marcado: boolean;
  aoMudar: (marcado: boolean) => void;
  erro?: string;
}) {
  const link = (href: string, rotulo: string) => (
    <Link
      href={href}
      target="_blank"
      rel="noopener"
      className="text-bordo-700 underline hover:text-bordo-800"
    >
      {rotulo}
      <span className="sr-only"> (abre em outra aba)</span>
    </Link>
  );
  return (
    <div className="flex flex-col gap-1">
      <Checkbox
        name="aceite"
        checked={marcado}
        onChange={(evento) => aoMudar(evento.target.checked)}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? "aceite-erro" : undefined}
        label={
          <>
            Li e aceito os {link("/termos", "Termos de uso")} e a{" "}
            {link("/privacidade", "Política de privacidade")}.
          </>
        }
      />
      {erro && (
        <p id="aceite-erro" className="font-sans text-2xs text-danger">
          {erro}
        </p>
      )}
    </div>
  );
}
