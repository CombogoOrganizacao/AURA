import { expect, test } from "@playwright/test";

// Passo 9.9.4, preparado sem os textos (29/11/2026): enquanto não houver texto
// aprovado (`TERMOS_VIGENTES` é `null`), nada do aceite aparece. É o estado do
// site hoje. Com os textos de teste, o caminho inteiro está em
// `e2e-nuvem/termos.spec.ts`.
test("sem texto aprovado, as páginas não existem e o cadastro não pede aceite", async ({
  page,
}) => {
  for (const caminho of ["/termos", "/privacidade"]) {
    const resposta = await page.goto(caminho);
    expect(resposta?.status()).toBe(404);
  }
  await page.goto("/cadastrar");
  await expect(page.getByRole("heading", { name: "Criar conta" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Li e aceito/ })).toHaveCount(0);
});
