import type { Aceite, TermosVigentes } from "@/core/nuvem/termos";
import { TERMOS_DE_TESTE } from "@/core/nuvem/termosDeTeste";
import { TERMOS_VIGENTES } from "@/core/nuvem/termosVigentes";

import { nuvemNoSimulador, obterFirestore } from "./firebase";

// Os termos em vigor e o aceite de cada conta (passo 9.9.4).
//
// Os textos de teste só valem no simulador **e** com a variável de teste
// (`playwright.nuvem.config.ts`): o site de verdade nunca os mostra. A
// variável é escrita por extenso pelo mesmo motivo de `firebase.ts`.
export const termosVigentes: TermosVigentes | null =
  nuvemNoSimulador && process.env.NEXT_PUBLIC_AURA_TERMOS_DE_TESTE === "1"
    ? TERMOS_DE_TESTE
    : TERMOS_VIGENTES;

// O SDK do Firestore só é baixado quando há termos e alguém conectado.
const modulo = () => import("@/core/nuvem/aceite");

// A versão que cada conta já aceitou nesta página, para não perguntar à
// nuvem a cada troca de tela.
const aceitas = new Map<string, string>();

// O que já se sabe nesta página, sem ir à nuvem: evita a tela de espera a
// cada troca de tela.
export function versaoJaAceita(uid: string): string | null {
  return aceitas.get(uid) ?? null;
}

// Para a entrada: só a versão importa, e a que já se sabe vem sem a data.
export async function lerAceiteDaConta(uid: string): Promise<Aceite | null> {
  const conhecida = aceitas.get(uid);
  if (conhecida) return { versao: conhecida, aceitoEm: null };
  return lerAceiteNaNuvem(uid);
}

// Sempre da nuvem, com a data: "Baixar meus dados" precisa dela, e a entrada
// já leu o aceite antes (o que deixava a data de fora do arquivo).
export async function lerAceiteNaNuvem(uid: string): Promise<Aceite | null> {
  const [banco, { lerAceite }] = await Promise.all([obterFirestore(), modulo()]);
  const aceite = await lerAceite(banco, uid);
  if (aceite) aceitas.set(uid, aceite.versao);
  return aceite;
}

export async function aceitarTermos(uid: string, versao: string): Promise<void> {
  const [banco, { gravarAceite }] = await Promise.all([obterFirestore(), modulo()]);
  await gravarAceite(banco, uid, versao);
  aceitas.set(uid, versao);
}

// Para "Excluir minha conta": o aceite sai junto com o resto.
export async function apagarAceiteDaConta(uid: string): Promise<void> {
  const [banco, { apagarAceite }] = await Promise.all([obterFirestore(), modulo()]);
  await apagarAceite(banco, uid);
  aceitas.delete(uid);
}
