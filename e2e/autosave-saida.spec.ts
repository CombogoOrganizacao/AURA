import { expect, test } from "@playwright/test";

import { abrirDocumento, documentoSalvo, tresSecoes } from "./apoio";

// O autosave espera 4 s depois da última tecla. Sair do editor antes disso
// descartava a gravação que esperava, e a última edição se perdia.
// Menos que os 4 s: um temporizador esquecido não pode passar por gravação.
const ANTES_DO_ATRASO = { timeout: 2500 };

test.describe("sair do editor antes do autosave não perde a última edição", () => {
  for (const [como, sair] of [
    ["seta de voltar", (page) => page.getByRole("link", { name: "Voltar aos documentos" }).click()],
    ["voltar do navegador", (page) => page.goBack()],
    ["recarregar", (page) => page.reload()],
    ["fechar e abrir outra página", (page) => page.goto("/editais")],
  ] as [string, (page: import("@playwright/test").Page) => Promise<unknown>][]) {
    test(como, async ({ page }) => {
      const documento = tresSecoes();
      await abrirDocumento(page, documento);
      await page.locator(".ProseMirror p").first().click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Última frase.");
      await expect(page.getByRole("banner").getByRole("status")).toContainText("não salvas");
      await sair(page);
      await expect
        .poll(async () => JSON.stringify(await documentoSalvo(page, documento.id)), ANTES_DO_ATRASO)
        .toContain("Última frase.");
    });
  }
});

test("fechar a aba antes do autosave não perde a última edição", async ({ context }) => {
  const page = await context.newPage();
  const documento = tresSecoes();
  await abrirDocumento(page, documento);
  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Última frase.");
  await expect(page.getByRole("banner").getByRole("status")).toContainText("não salvas");
  await page.close({ runBeforeUnload: true });

  const outra = await context.newPage();
  await outra.goto("/documentos");
  await expect
    .poll(async () => JSON.stringify(await documentoSalvo(outra, documento.id)), ANTES_DO_ATRASO)
    .toContain("Última frase.");
});
