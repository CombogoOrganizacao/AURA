import { nomeDoBanco } from "@/core/nuvem/bancoLocal";
import { podeApagarSemConta, type Sincronia } from "@/core/nuvem/sincronia";
import {
  criarAdaptadorIndexedDB,
  criarEstadosIndexedDB,
  migrarTrabalho,
} from "@/core/persistence/indexeddb";
import type { ResumoDocumento } from "@/core/persistence/types";

import { prontaParaGuardar } from "./reduzirImagem";

// Trabalhos feitos neste navegador sem conta, levados para a conta (passo 9.8).
// **Nada vai sem o usuário marcar**: num computador de laboratório, os trabalhos
// sem conta podem ser de outra pessoa (decisão da mantenedora, 28/11/2026).

const SEM_CONTA = nomeDoBanco(null);
const chaveDeixados = (uid: string) => `aura:sem-conta-deixados:${uid}`;

// Os que esta conta disse que ficam aqui. Preferência da tela, não dado do
// trabalho: se sumir, o aviso só volta a perguntar.
function deixados(uid: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(chaveDeixados(uid)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function deixarAqui(uid: string, ids: readonly string[]) {
  try {
    localStorage.setItem(chaveDeixados(uid), JSON.stringify([...deixados(uid), ...ids]));
  } catch {
    // Sem armazenamento: o aviso volta da próxima vez, e só isso.
  }
}

// Os sem conta que esta conta ainda não trouxe nem deixou.
export async function trabalhosSemConta(
  nomeConta: string,
  uid: string,
): Promise<ResumoDocumento[]> {
  const [semConta, conta] = await Promise.all([
    criarAdaptadorIndexedDB(SEM_CONTA),
    criarAdaptadorIndexedDB(nomeConta),
  ]);
  const naConta = new Set((await conta.listarDocumentos()).map((resumo) => resumo.id));
  const fora = deixados(uid);
  return (await semConta.listarDocumentos()).filter(
    (resumo) => !naConta.has(resumo.id) && !fora.has(resumo.id),
  );
}

// Copia para a conta, já marcados para subir. A cópia sem conta fica até a nuvem
// os ter (`concluirMigracoes`).
export async function levarParaConta(
  nomeConta: string,
  ids: readonly string[],
  sincronia: Sincronia,
) {
  for (const id of ids) await migrarTrabalho(SEM_CONTA, nomeConta, id, prontaParaGuardar);
  await sincronia.retomar();
}

// Apaga a cópia sem conta dos que a nuvem já tem, relidos dela agora. A que
// mudou depois de copiada (outra pessoa, sem conta) fica.
export async function concluirMigracoes(
  nomeConta: string,
  sincronia: Sincronia,
  so?: readonly string[],
) {
  const [semConta, conta, estados] = await Promise.all([
    criarAdaptadorIndexedDB(SEM_CONTA),
    criarAdaptadorIndexedDB(nomeConta),
    criarEstadosIndexedDB(nomeConta),
  ]);
  const naConta = new Set((await conta.listarDocumentos()).map((resumo) => resumo.id));
  for (const resumo of await semConta.listarDocumentos()) {
    if (!naConta.has(resumo.id) || (so && !so.includes(resumo.id))) continue;
    const estado = await estados.ler(resumo.id);
    if (!podeApagarSemConta(estado, resumo.atualizadoEm)) continue;
    if (!(await sincronia.confirmarNaNuvem(resumo.id))) continue;
    await semConta.excluirDocumento(resumo.id);
  }
}
