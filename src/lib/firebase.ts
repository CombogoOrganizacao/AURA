import type { FirebaseApp } from "firebase/app";

import { lerConfigFirebase, usaSimulador } from "@/core/nuvem/configFirebase";

// Ligação com o Firebase (passo 9.1). Só aqui se lê a configuração, e o SDK é
// importado sob demanda: sem as variáveis, nenhum código do Firebase chega ao
// navegador, e o app funciona só local.
//
// As variáveis são escritas por extenso porque o Next troca cada
// `process.env.NEXT_PUBLIC_*` pelo valor no build: `process.env[nome]` ficaria
// `undefined` no navegador.
const leitura = lerConfigFirebase({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
});

export const configNuvem = leitura.situacao;

export const nuvemNoSimulador = usaSimulador(leitura, process.env.NEXT_PUBLIC_FIREBASE_SIMULADOR);

// `null` sem configuração nenhuma. Configuração pela metade lança erro, em vez
// de cair no modo local sem avisar.
export async function obterFirebase(): Promise<FirebaseApp | null> {
  if (leitura.situacao === "ausente") return null;
  if (leitura.situacao === "incompleto") {
    throw new Error(`Configuração do Firebase incompleta. Faltam: ${leitura.faltam.join(", ")}.`);
  }
  const { getApps, initializeApp } = await import("firebase/app");
  return getApps()[0] ?? initializeApp(leitura.config);
}
