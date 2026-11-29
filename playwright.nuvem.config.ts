import { defineConfig, devices } from "@playwright/test";

// Conta e nuvem contra o simulador (passo 9.5): `npm run e2e:nuvem`, com o Docker
// aberto. Porta própria, para não reaproveitar um `npm run dev` ligado ao Firebase
// de verdade; e `demo-aura`, que não existe fora do simulador.
export default defineConfig({
  testDir: "./e2e-nuvem",
  globalSetup: "./e2e-nuvem/aquecer.ts",
  // Cadastro, login e editor no mesmo teste, às vezes com duas contas: no
  // Firefox, com a suíte em paralelo, passam dos 30 s padrão.
  timeout: 90_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: "http://localhost:3100", trace: "on-first-retry" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: "npm run build && npx next start -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NEXT_PUBLIC_FIREBASE_API_KEY: "demo-chave",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-aura.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-aura",
      NEXT_PUBLIC_FIREBASE_APP_ID: "demo-app",
      NEXT_PUBLIC_FIREBASE_SIMULADOR: "1",
      // Os textos de teste da política e dos termos (passo 9.9.4): o cadastro
      // pede o aceite, como vai pedir com os textos de verdade. Só valem com o
      // simulador (`src/lib/termos.ts`).
      NEXT_PUBLIC_AURA_TERMOS_DE_TESTE: "1",
    },
  },
});
