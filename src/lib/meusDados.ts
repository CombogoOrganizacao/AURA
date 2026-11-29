import { nomeDoBanco } from "@/core/nuvem/bancoLocal";
import {
  gerarZipDosDados,
  idsDeImagensEmQualquerParte,
  type MeusDados,
  type TrabalhoParaBaixar,
} from "@/core/nuvem/meusDados";
import type { Sincronia } from "@/core/nuvem/sincronia";
import type { AdaptadorPersistencia, ImagemArmazenada } from "@/core/persistence/types";

import { abrirConta } from "./conta";
import { obterFirestore } from "./firebase";
import { apagarAceiteDaConta, lerAceiteDaConta } from "./termos";

// "Baixar meus dados" e "Excluir minha conta" (passo 9.9).

// Tudo o que a conta tem, deste navegador e da nuvem: `adaptador` é o da conta
// (com a sincronização, a lista já junta os dois, e abrir baixa o que só está lá).
export async function juntarMeusDados(
  adaptador: AdaptadorPersistencia,
  conta: MeusDados["conta"],
  uid: string,
): Promise<Uint8Array> {
  // O aceite dos termos (passo 9.9.4) vem da nuvem, onde fica. Sem rede, o
  // arquivo sai sem ele, em vez de não sair.
  const aceite = await lerAceiteDaConta(uid).catch(() => null);
  const trabalhos: TrabalhoParaBaixar[] = [];
  for (const resumo of await adaptador.listarDocumentos()) {
    const documento = await adaptador.carregarDocumento(resumo.id);
    if (!documento) continue;
    const versoes: TrabalhoParaBaixar["versoes"] = [];
    for (const versao of await adaptador.listarVersoes(resumo.id)) {
      const daVersao = await adaptador.carregarVersao(resumo.id, versao.id);
      if (daVersao) versoes.push({ resumo: versao, documento: daVersao });
    }
    const ids = new Set(
      [documento, ...versoes.map((versao) => versao.documento)].flatMap(
        idsDeImagensEmQualquerParte,
      ),
    );
    const imagens = (
      await Promise.all([...ids].map((id) => adaptador.carregarImagem(resumo.id, id)))
    ).filter((imagem): imagem is ImagemArmazenada => imagem !== null);
    trabalhos.push({ documento, versoes, imagens });
  }
  return gerarZipDosDados({
    conta: aceite ? { ...conta, aceite } : conta,
    trabalhos,
    presets: await adaptador.listarPresets(),
    geradoEm: new Date(),
  });
}

function apagarBanco(nome: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const pedido = indexedDB.deleteDatabase(nome);
    pedido.onsuccess = () => resolve();
    pedido.onerror = () => reject(pedido.error as Error);
  });
}

// Apaga tudo, nesta ordem: a nuvem, o banco deste navegador, e a conta por
// último. Se parar no meio, a conta ainda existe, e repetir termina. A senha é
// conferida antes (`confirmarSenha`), por quem chama.
export async function excluirTudo(
  uid: string,
  emailConfirmado: boolean,
  sincronia: Sincronia | null,
) {
  // Nada mais sobe enquanto se apaga.
  sincronia?.encerrar();
  if (emailConfirmado) {
    const [banco, { criarAdaptadorFirestore }] = await Promise.all([
      obterFirestore(),
      import("@/core/persistence/firestore"),
    ]);
    const nuvem = criarAdaptadorFirestore(banco, uid);
    // De novo, até não sobrar nada: uma subida já em curso pode ter chegado depois.
    for (let volta = 0; volta < 3; volta++) {
      const trabalhos = await nuvem.listarDaNuvem();
      const presets = await nuvem.listarPresets();
      if (trabalhos.length === 0 && presets.length === 0) break;
      for (const trabalho of trabalhos) await nuvem.excluirDocumento(trabalho.id);
      for (const preset of presets) await nuvem.excluirPreset(preset.id);
    }
  }
  await apagarBanco(nomeDoBanco(uid));
  try {
    for (const chave of Object.keys(localStorage)) {
      if (chave.endsWith(`:${uid}`)) localStorage.removeItem(chave);
    }
  } catch {
    // Sem armazenamento, não há o que apagar.
  }
  // Antes de a conta sair: a tela de entrar, para onde a pessoa vai, diz que deu
  // certo (`contaFoiExcluida`).
  // O aceite dos termos (passo 9.9.4) sai antes da conta: depois dela, a regra
  // não deixaria mais apagá-lo.
  await apagarAceiteDaConta(uid);
  marcar(true);
  try {
    await (await abrirConta()).excluirUsuario();
  } catch (erro) {
    marcar(false);
    throw erro;
  }
}

const MARCA_EXCLUIDA = "aura:conta-excluida";

function marcar(excluida: boolean) {
  try {
    if (excluida) sessionStorage.setItem(MARCA_EXCLUIDA, "1");
    else sessionStorage.removeItem(MARCA_EXCLUIDA);
  } catch {
    // Sem armazenamento, só não há o aviso.
  }
}

export function contaFoiExcluida(): boolean {
  try {
    return sessionStorage.getItem(MARCA_EXCLUIDA) === "1";
  } catch {
    return false;
  }
}

// Depois de mostrar: o aviso aparece uma vez.
export function esquecerContaExcluida() {
  marcar(false);
}
