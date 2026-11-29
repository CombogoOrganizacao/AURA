import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Firestore,
} from "firebase/firestore";

import { erroDaNuvem } from "./erros";
import type { Aceite } from "./termos";

// O aceite da política e dos termos na nuvem (passo 9.9.4): um documento,
// `users/{uid}/conta/aceite`, com a versão e a data do servidor. A regra
// (`firebase/firestore.rules`) aceita a gravação antes de o e-mail ser
// confirmado, porque o aceite acontece no cadastro.

const caminho = (uid: string) => `users/${uid}/conta/aceite`;

export async function lerAceite(banco: Firestore, uid: string): Promise<Aceite | null> {
  try {
    const registro = await getDoc(doc(banco, caminho(uid)));
    if (!registro.exists()) return null;
    const dados = registro.data() as { versao?: unknown; aceitoEm?: unknown };
    if (typeof dados.versao !== "string") return null;
    return {
      versao: dados.versao,
      aceitoEm: dados.aceitoEm instanceof Timestamp ? dados.aceitoEm.toDate() : null,
    };
  } catch (erro) {
    throw erroDaNuvem(erro);
  }
}

export async function gravarAceite(banco: Firestore, uid: string, versao: string): Promise<void> {
  try {
    await setDoc(doc(banco, caminho(uid)), { versao, aceitoEm: serverTimestamp() });
  } catch (erro) {
    throw erroDaNuvem(erro);
  }
}

export async function apagarAceite(banco: Firestore, uid: string): Promise<void> {
  try {
    await deleteDoc(doc(banco, caminho(uid)));
  } catch (erro) {
    throw erroDaNuvem(erro);
  }
}
