import type { ReactNode } from "react";

import { ExigeConta } from "@/components/conta/ExigeConta";

// "Minha conta" pede conta quando a nuvem está configurada (passo 9.9.3).
export default function ContaLayout({ children }: { children: ReactNode }) {
  return <ExigeConta>{children}</ExigeConta>;
}
