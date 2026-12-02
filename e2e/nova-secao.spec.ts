import { expect, test } from "@playwright/test";

// Criar seção pela interface (passo 6.2.7). Antes não havia comando nenhum:
// os botões de nível só mudavam o nível da seção do cursor, e o documento
// nunca passava de "1".

test("cria seção pelo painel e subseção pela barra, digitando em cada uma", async ({ page }) => {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);

  await page.getByLabel("1 Título da seção").fill("Introdução");
  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.type("Texto da introdução.");

  // Painel: "Nova seção" cria a 2 e põe o foco no título dela.
  await page.getByRole("button", { name: "Nova seção", exact: true }).click();
  const titulo2 = page.getByLabel("2 Título da seção");
  await expect(titulo2).toBeFocused();
  await page.keyboard.type("Método");
  // Enter no título leva ao texto da seção.
  await page.keyboard.press("Enter");
  await page.keyboard.type("Texto do método.");

  // Barra: "Nova subseção" cria a 2.1.
  await page.getByRole("button", { name: /^Nova subseção/ }).click();
  await expect(page.getByLabel("2.1 Título da seção")).toBeFocused();
  await page.keyboard.type("Amostra");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Texto da amostra.");

  const painel = page.getByRole("navigation", { name: "Seções do documento" });
  await expect(painel).toContainText("1");
  await expect(painel).toContainText("Introdução");
  await expect(painel).toContainText("Método");
  await expect(painel).toContainText("2.1");
  await expect(painel).toContainText("Amostra");

  await expect(page.locator('section[data-nivel="2"] p')).toHaveText("Texto da amostra.");
  await expect(page.locator(".ProseMirror p", { hasText: "Texto do método." })).toHaveCount(1);
});

// Fase 10 (10.1.2): a NBR 6024 vai até a seção quinária. "Nova subseção"
// desce um nível por vez até o 5 e para ali; os botões e o atalho de nível
// rebaixam e promovem; o destaque do nível 5 (itálico com versalete) aparece
// na tela e na prévia.
test("cria até a seção quinária, rebaixa e promove", async ({ page }) => {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);

  await page.getByLabel("1 Título da seção", { exact: true }).fill("Primária");
  const subsecao = page.getByRole("button", { name: /^Nova subseção/ });
  for (const [numero, titulo] of [
    ["1.1", "Secundária"],
    ["1.1.1", "Terciária"],
    ["1.1.1.1", "Quaternária"],
    ["1.1.1.1.1", "Quinária"],
    // A sexta tentativa fica no nível 5: vira a irmã da quinária.
    ["1.1.1.1.2", "Outra quinária"],
  ]) {
    await subsecao.click();
    await expect(page.getByLabel(`${numero} Título da seção`, { exact: true })).toBeFocused();
    await page.keyboard.type(titulo);
    await page.keyboard.press("Enter");
    await page.keyboard.type(`Texto da ${titulo.toLowerCase()}.`);
  }

  await expect(page.locator('section[data-nivel="5"]')).toHaveCount(2);
  const quinaria = page.getByLabel("1.1.1.1.1 Título da seção", { exact: true });
  await expect(quinaria).toHaveCSS("font-style", "italic");
  await expect(quinaria).toHaveCSS("font-variant-caps", "small-caps");
  await expect(page.getByLabel("1.1.1.1 Título da seção", { exact: true })).toHaveCSS(
    "font-weight",
    "400",
  );

  const painel = page.getByRole("navigation", { name: "Seções do documento" });
  await expect(painel).toContainText("1.1.1.1.2");

  // Promove a última (cursor nela) ao nível 4 pela barra: vira 1.1.1.2.
  const nivel4 = page.getByRole("button", { name: /^Mudar a seção para o nível 4/ });
  await nivel4.click();
  await expect(nivel4).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("1.1.1.2 Título da seção", { exact: true })).toHaveValue(
    "Outra quinária",
  );

  // Rebaixa de volta pelo atalho: 1.1.1.1.2 de novo.
  await page.locator(".ProseMirror p", { hasText: "Texto da outra quinária." }).click();
  await page.keyboard.press("Control+Shift+5");
  await expect(page.getByLabel("1.1.1.1.2 Título da seção", { exact: true })).toHaveValue(
    "Outra quinária",
  );

  await page.getByRole("button", { name: "Prévia", exact: true }).click();
  const tela = page.getByRole("dialog", { name: "Prévia do trabalho" });
  await expect(tela.getByRole("status")).toHaveText(/\d+ páginas?/, { timeout: 30_000 });
  const tituloNaPrevia = page.locator(".pagedjs_page h5.pv-titulo", {
    hasText: "1.1.1.1.1 Quinária",
  });
  await expect(tituloNaPrevia).toHaveCount(1);
  await expect(tituloNaPrevia).toHaveCSS("font-variant-caps", "small-caps");
  await expect(
    page.locator(".pagedjs_page h4.pv-titulo", { hasText: "1.1.1.1 Quaternária" }),
  ).toHaveCSS("font-weight", "400");
});
