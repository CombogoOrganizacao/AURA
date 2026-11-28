import type { ReactNode } from "react";

import { ExigeConta } from "@/components/conta/ExigeConta";

// "Meus documentos" pede conta quando a nuvem está configurada (passo 9.9.3).
export default function DocumentosLayout({ children }: { children: ReactNode }) {
  return <ExigeConta>{children}</ExigeConta>;
}
