import { defineConfig } from "vitest/config";

// Testes das regras do Firestore (passo 9.2): `npm run test:regras`. À parte de
// `npm test` porque pedem o simulador, que roda em Docker.
export default defineConfig({
  test: {
    include: ["firebase/**/*.test.ts"],
    environment: "node",
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // Os arquivos dividem o mesmo simulador, e cada teste o esvazia.
    fileParallelism: false,
  },
});
