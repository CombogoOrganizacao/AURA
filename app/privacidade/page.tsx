import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PaginaTextoLegal } from "@/components/conta/TextoLegal";
import { termosVigentes } from "@/lib/termos";

// Política de privacidade (passo 9.9.4). Sem o texto aprovado
// (`TERMOS_VIGENTES`, `src/core/nuvem/termosVigentes.ts`), a página não existe.
export const metadata: Metadata = { title: "Política de privacidade — AURA" };

export default function PrivacidadePage() {
  if (!termosVigentes) notFound();
  return (
    <PaginaTextoLegal
      texto={termosVigentes.privacidade}
      vigenteDesde={termosVigentes.vigenteDesde}
      outro={{ href: "/termos", rotulo: "Termos de uso" }}
    />
  );
}
