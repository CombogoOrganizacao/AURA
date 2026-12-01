import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Passo 9.9.4: com o texto em vigor (`src/core/nuvem/termosVigentes.ts`, desde
// 01/12/2026), a política de privacidade e os termos de uso têm páginas
// próprias, abertas a quem ainda não tem conta. O aceite no cadastro, com a
// nuvem, está em `e2e-nuvem/termos.spec.ts`.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

test("a política e os termos têm páginas próprias, ligadas uma à outra", async ({ page }) => {
  await page.goto("/privacidade");
  await expect(
    page.getByRole("heading", { level: 1, name: "Política de privacidade" }),
  ).toBeVisible();
  await expect(page.getByText(/^Em vigor desde \d+ de \w+ de \d{4}\.$/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Seus direitos" })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);

  await page.getByRole("link", { name: "Termos de uso" }).click();
  await expect(page).toHaveURL(/\/termos$/);
  await expect(page.getByRole("heading", { level: 1, name: "Termos de uso" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "O que é o AURA" })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
});
