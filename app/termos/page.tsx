import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PaginaTextoLegal } from "@/components/conta/TextoLegal";
import { termosVigentes } from "@/lib/termos";

// Termos de uso (passo 9.9.4). Sem o texto aprovado (`TERMOS_VIGENTES`,
// `src/core/nuvem/termosVigentes.ts`), a página não existe.
export const metadata: Metadata = { title: "Termos de uso — AURA" };

export default function TermosPage() {
  if (!termosVigentes) notFound();
  return (
    <PaginaTextoLegal
      texto={termosVigentes.termos}
      vigenteDesde={termosVigentes.vigenteDesde}
      outro={{ href: "/privacidade", rotulo: "Política de privacidade" }}
    />
  );
}
