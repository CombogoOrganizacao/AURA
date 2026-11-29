import Link from "next/link";

import { Brand } from "@/components/app/Brand";
import { Icon } from "@/components/ui/Icon";
import { dataPorExtenso, type TextoLegal } from "@/core/nuvem/termos";

// Página da política de privacidade ou dos termos de uso (passo 9.9.4). O
// texto é dado (título e parágrafos), desenhado como texto: nada de HTML vindo
// de fora (`CLAUDE.md`, "Segurança").
export function PaginaTextoLegal({
  texto,
  vigenteDesde,
  outro,
}: {
  texto: TextoLegal;
  vigenteDesde: string;
  // O link para o outro texto, no rodapé.
  outro: { href: string; rotulo: string };
}) {
  return (
    <div className="flex flex-1 flex-col items-center overflow-auto px-4 py-10">
      <div className="flex w-full max-w-[720px] flex-col gap-6">
        <div className="flex items-center justify-between">
          <Brand size={34} />
          <Link
            href="/"
            className="flex items-center gap-1.5 font-sans text-sm text-muted no-underline hover:text-body"
          >
            <Icon name="arrow-left" size={15} />
            Voltar
          </Link>
        </div>
        <main className="flex flex-col gap-5 rounded-lg border border-[var(--border-subtle)] bg-card p-8 shadow-sm">
          <div>
            <h1 className="text-2xl">{texto.titulo}</h1>
            <p className="mt-1 font-sans text-sm text-muted">
              Em vigor desde {dataPorExtenso(vigenteDesde)}.
            </p>
          </div>
          {texto.secoes.map((secao, indice) => (
            <section key={indice} className="flex flex-col gap-2">
              <h2 className="text-lg">{secao.titulo}</h2>
              {secao.paragrafos.map((paragrafo, i) => (
                <p key={i} className="font-sans text-sm leading-relaxed text-body">
                  {paragrafo}
                </p>
              ))}
            </section>
          ))}
          <p className="border-t border-[var(--border-subtle)] pt-4 font-sans text-sm">
            <Link href={outro.href} className="text-bordo-700 underline hover:text-bordo-800">
              {outro.rotulo}
            </Link>
          </p>
        </main>
      </div>
    </div>
  );
}
