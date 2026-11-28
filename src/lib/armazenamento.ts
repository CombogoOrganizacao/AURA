import { criarSincronia, type Sincronia } from "@/core/nuvem/sincronia";
import {
  criarAdaptadorIndexedDB,
  criarEstadosIndexedDB,
  criarPendenciasIndexedDB,
} from "@/core/persistence/indexeddb";
import type { AdaptadorPersistencia } from "@/core/persistence/types";

import { obterFirestore } from "./firebase";

export interface Armazenamento {
  adaptador: AdaptadorPersistencia;
  // `null`: só o navegador.
  sincronia: Sincronia | null;
}

// Onde os trabalhos de quem está ficam (passos 9.6 e 9.7.2). Sempre no banco do
// navegador da conta; com `uid` (conta com e-mail confirmado), também na nuvem,
// pela sincronização. O código do Firestore só é carregado nesse caso.
export async function abrirArmazenamento(
  nomeBanco: string,
  uid: string | null,
): Promise<Armazenamento> {
  const local = await criarAdaptadorIndexedDB(nomeBanco);
  if (uid === null) return { adaptador: local, sincronia: null };

  try {
    const [estados, pendencias, banco, { criarAdaptadorFirestore }] = await Promise.all([
      criarEstadosIndexedDB(nomeBanco),
      criarPendenciasIndexedDB(nomeBanco),
      obterFirestore(),
      import("@/core/persistence/firestore"),
    ]);
    const sincronia = criarSincronia({
      local,
      estados,
      pendencias,
      nuvem: criarAdaptadorFirestore(banco, uid),
    });
    void sincronia.retomar();
    return { adaptador: sincronia.adaptador, sincronia };
  } catch (erro) {
    // A nuvem não abriu: os trabalhos continuam no navegador, e a tela diz que
    // estão só nele (sem sincronia, o selo "Só neste navegador" volta).
    console.error("A nuvem não abriu; os trabalhos ficam só no navegador:", erro);
    return { adaptador: local, sincronia: null };
  }
}
