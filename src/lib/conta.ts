import type { Auth, User } from "firebase/auth";

import { nuvemNoSimulador, obterFirebase } from "./firebase";

// O Firebase Auth atrás de uma interface (passo 9.5): a tela não conhece o SDK.
// Importado sob demanda, como o resto dele.

export interface Usuario {
  uid: string;
  nome: string;
  email: string;
  emailVerificado: boolean;
}

export interface ServicoConta {
  // Chama na hora em que se sabe quem está (ou que não há ninguém), e a cada
  // entrada e saída. Devolve como parar.
  observar(avisar: (usuario: Usuario | null) => void): () => void;
  entrar(email: string, senha: string, manterConectado: boolean): Promise<Usuario>;
  criar(nome: string, email: string, senha: string): Promise<Usuario>;
  sair(): Promise<void>;
  recuperarSenha(email: string): Promise<void>;
  reenviarConfirmacao(): Promise<void>;
  // Pergunta de novo ao servidor: o e-mail pode ter sido confirmado em outra
  // aba, ou no celular.
  atualizar(): Promise<Usuario | null>;
  // Confere a senha de novo: excluir a conta pede uma entrada recente.
  confirmarSenha(senha: string): Promise<void>;
  // Exclui a conta (passo 9.9). Os dados dela, quem chama já apagou.
  excluirUsuario(): Promise<void>;
}

function usuarioDe(user: User): Usuario {
  return {
    uid: user.uid,
    nome: user.displayName ?? "",
    email: user.email ?? "",
    emailVerificado: user.emailVerified,
  };
}

let aberto: Promise<ServicoConta> | null = null;

// Uma vez só por página. Uma falha ao abrir não fica guardada.
export function abrirConta(): Promise<ServicoConta> {
  aberto ??= montar().catch((erro: unknown) => {
    aberto = null;
    throw erro;
  });
  return aberto;
}

async function montar(): Promise<ServicoConta> {
  const app = await obterFirebase();
  if (!app) throw new Error("O Firebase não está configurado.");
  const sdk = await import("firebase/auth");

  // `initializeAuth`, e não `getAuth`: este traz o login por janela (Google), que
  // carrega script e quadro de fora, e a CSP os bloqueia.
  const auth: Auth = sdk.initializeAuth(app, {
    persistence: [sdk.indexedDBLocalPersistence, sdk.browserSessionPersistence],
  });
  auth.languageCode = "pt-BR";
  if (nuvemNoSimulador) {
    sdk.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  }

  const destino = () => ({ url: `${window.location.origin}/documentos` });

  return {
    observar: (avisar) =>
      sdk.onAuthStateChanged(auth, async (user) => {
        if (user?.emailVerified) await tokenComEmailConfirmado(user);
        avisar(user ? usuarioDe(user) : null);
      }),

    async entrar(email, senha, manterConectado) {
      // Desmarcado, a sessão acaba ao fechar o navegador: computador de
      // laboratório.
      await sdk.setPersistence(
        auth,
        manterConectado ? sdk.indexedDBLocalPersistence : sdk.browserSessionPersistence,
      );
      return usuarioDe((await sdk.signInWithEmailAndPassword(auth, email.trim(), senha)).user);
    },

    async criar(nome, email, senha) {
      await sdk.setPersistence(auth, sdk.indexedDBLocalPersistence);
      const { user } = await sdk.createUserWithEmailAndPassword(auth, email.trim(), senha);
      // A conta já existe: uma falha daqui em diante não pode dizer que não. O
      // nome se edita depois, e a confirmação se reenvia.
      await sdk.updateProfile(user, { displayName: nome.trim() }).catch(avisarNoConsole);
      await sdk.sendEmailVerification(user, destino()).catch(avisarNoConsole);
      return usuarioDe(user);
    },

    sair: () => sdk.signOut(auth),

    recuperarSenha: (email) => sdk.sendPasswordResetEmail(auth, email.trim(), destino()),

    async reenviarConfirmacao() {
      if (auth.currentUser) await sdk.sendEmailVerification(auth.currentUser, destino());
    },

    async atualizar() {
      const user = auth.currentUser;
      if (!user) return null;
      await user.reload();
      // As regras do Firestore leem o e-mail confirmado no token, que sem isto só
      // se renova de hora em hora.
      if (user.emailVerified) await user.getIdToken(true);
      return usuarioDe(user);
    },

    async confirmarSenha(senha) {
      const user = auth.currentUser;
      if (!user?.email) throw new Error("Ninguém conectado.");
      await sdk.reauthenticateWithCredential(
        user,
        sdk.EmailAuthProvider.credential(user.email, senha),
      );
    },

    async excluirUsuario() {
      if (auth.currentUser) await sdk.deleteUser(auth.currentUser);
    },
  };
}

// O e-mail foi confirmado em outro lugar (no celular) e a página recarregou: o
// SDK já sabe, mas o token guardado ainda diz que não, e as regras do Firestore
// leem o token. Sem renovar, a nuvem recusaria tudo por até uma hora.
async function tokenComEmailConfirmado(user: User) {
  try {
    const { claims } = await user.getIdTokenResult();
    if (claims.email_verified !== true) await user.getIdToken(true);
  } catch (erro) {
    // Sem rede: a sincronização diz "sem conexão", e tenta de novo depois.
    console.error("Não foi possível renovar a sessão:", erro);
  }
}

function avisarNoConsole(erro: unknown) {
  console.error("A conta foi criada, mas um passo depois dela falhou:", erro);
}
