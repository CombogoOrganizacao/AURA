import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// CSP estática (sem nonce): o app é gerado estaticamente (SSG) nesta fase, e
// nonce por requisição exigiria tirar toda página de force-dynamic — troca de
// arquitetura maior que um passo de headers. 'unsafe-inline' em script-src é
// necessário porque o próprio Next injeta um <script> inline com o payload do
// RSC para hidratar a página; testado sem isso, a hidratação quebra (React
// #412). A defesa contra script injetado no conteúdo do usuário é a
// sanitização do editor, não a CSP — ver invariante em CLAUDE.md. SRI (abaixo)
// ainda cobre a integridade dos bundles carregados por src.
//
// `connect-src` libera o login (Identity Toolkit e renovação da sessão) e o
// banco do Firebase, e nada mais (passo 9.1). Sem curinga: `*.googleapis.com`
// abriria o Gemini direto do navegador, que o CLAUDE.md proíbe. O login é só
// por e-mail e senha, então script e quadro de fora continuam bloqueados.
//
// `form-action` libera uma origem de fora, e só uma: o POST do "Abrir no
// Overleaf" (passo 6.3.1, `components/editor/BotaoOverleaf.tsx`), que leva
// o projeto dentro do formulário, sem gerar URL do trabalho.
// Só nos testes de conta e nuvem (`npm run e2e:nuvem`): o simulador atende em
// http, na própria máquina. Vale o projeto fictício, como em `src/lib/firebase.ts`.
const simulador =
  process.env.NEXT_PUBLIC_FIREBASE_SIMULADOR === "1" &&
  (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "").startsWith("demo-");
const origensDaNuvem = simulador
  ? "http://127.0.0.1:9099 http://127.0.0.1:8080"
  : "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com";

const cspHeader = `
  default-src 'self';
  script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""};
  style-src 'self' 'unsafe-inline';
  img-src 'self' data:;
  font-src 'self';
  connect-src 'self' ${origensDaNuvem};
  object-src 'none';
  base-uri 'self';
  form-action 'self' https://www.overleaf.com;
  frame-ancestors 'none';
  ${simulador ? "" : "upgrade-insecure-requests;"}
`
  .replace(/\s{2,}/g, " ")
  .trim();

const nextConfig: NextConfig = {
  /* config options here */
  // `next dev` reescreve CLAUDE.md a cada execução, injetando um bloco
  // "nextjs-agent-rules". CLAUDE.md é o arquivo de instruções do projeto —
  // o framework não deve tocá-lo.
  agentRules: false,

  // O Paged.js (prévia paginada, passo 8.6.1) depende de `es5-ext`, cujos
  // caminhos têm `#` (`es5-ext/string/#/contains`); o Turbopack os resolve
  // errado ao compilar o código-fonte do pacote, e a prévia quebra com
  // "contains.call is not a function". O pacote traz o mesmo código já
  // empacotado, sem esses caminhos: é ele que entra.
  turbopack: {
    resolveAlias: {
      pagedjs: "./node_modules/pagedjs/dist/paged.esm.js",
    },
  },

  experimental: {
    sri: {
      algorithm: "sha256",
    },
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: cspHeader },
        ],
      },
    ];
  },
};

export default nextConfig;
