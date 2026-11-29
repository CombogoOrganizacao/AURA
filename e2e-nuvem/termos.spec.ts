import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { cadastrar, novoEmail, SENHA, SIMULADOR_BANCO, uidDe } from "./apoio";

// Passo 9.9.4, preparado sem os textos (29/11/2026): o aceite da política e dos
// termos, com os textos de teste (`termosDeTeste.ts`, ligados só no simulador
// pela configuração destes testes).

const PROJETO = "demo-aura";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const violacoes = async (page: import("@playwright/test").Page) =>
  (await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations.map((v) => v.id);
const aceiteNaNuvem = (uid: string) =>
  `${SIMULADOR_BANCO}/v1/projects/${PROJETO}/databases/(default)/documents/users/${uid}/conta/aceite`;

async function versaoAceita(uid: string): Promise<string | null> {
  const resposta = await fetch(aceiteNaNuvem(uid), { headers: { Authorization: "Bearer owner" } });
  if (resposta.status === 404) return null;
  const { fields } = (await resposta.json()) as { fields: { versao: { stringValue: string } } };
  return fields.versao.stringValue;
}

test("cadastro: sem marcar a caixa não cria; marcando, cria e grava o aceite", async ({ page }) => {
  const email = novoEmail();
  await page.goto("/cadastrar");
  await page.getByLabel("Nome completo").fill("Marina Batista");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByLabel("Repita a senha").fill(SENHA);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText("Para criar a conta, aceite os termos e a política.")).toBeVisible();
  await expect(page).toHaveURL(/\/cadastrar$/);

  await page.getByRole("checkbox", { name: /Li e aceito/ }).press("Space");
  await expect(page.getByText("Para criar a conta, aceite os termos e a política.")).toHaveCount(0);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.waitForURL("/documentos");
  await expect(page.getByRole("heading", { name: "Antes de continuar" })).toHaveCount(0);
  expect(await versaoAceita(await uidDe(page))).toBe("teste-1");
});

test("os textos abrem em páginas próprias, a partir do cadastro", async ({ page, context }) => {
  await page.goto("/cadastrar");
  const [aba] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("link", { name: "Termos de uso" }).click(),
  ]);
  await expect(aba.getByRole("heading", { name: "Termos de uso (texto de teste)" })).toBeVisible();
  await expect(aba.getByText("Em vigor desde 29 de novembro de 2026.")).toBeVisible();
  expect(await violacoes(aba)).toEqual([]);
  await aba.getByRole("link", { name: "Política de privacidade" }).click();
  await expect(
    aba.getByRole("heading", { name: "Política de privacidade (texto de teste)" }),
  ).toBeVisible();
});

test("termos mudaram: a conta vê a tela de aceite e só segue depois de aceitar", async ({
  page,
}) => {
  await cadastrar(page, novoEmail());
  const uid = await uidDe(page);
  // Uma versão anterior, gravada por fora das regras (o simulador aceita `owner`).
  const resposta = await fetch(aceiteNaNuvem(uid), {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        versao: { stringValue: "teste-0" },
        aceitoEm: { timestampValue: "2026-11-01T10:00:00Z" },
      },
    }),
  });
  expect(resposta.ok).toBe(true);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Os termos do AURA mudaram" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Novo documento" })).toHaveCount(0);
  expect(await violacoes(page)).toEqual([]);

  await page.getByRole("button", { name: "Aceitar e continuar" }).click();
  await expect(page.getByText("Para continuar, aceite os termos e a política.")).toBeVisible();
  await page.getByRole("checkbox", { name: /Li e aceito/ }).press("Space");
  await page.getByRole("button", { name: "Aceitar e continuar" }).click();
  await expect(page.getByRole("button", { name: "Novo documento" })).toBeVisible();
  expect(await versaoAceita(uid)).toBe("teste-1");
});

test("sem o aceite na nuvem (a gravação do cadastro falhou), pede antes de mostrar os trabalhos", async ({
  page,
}) => {
  await cadastrar(page, novoEmail());
  const uid = await uidDe(page);
  await fetch(aceiteNaNuvem(uid), { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Antes de continuar" })).toBeVisible();
  await page.getByRole("button", { name: "Sair da conta" }).click();
  await page.waitForURL("/entrar");
});
