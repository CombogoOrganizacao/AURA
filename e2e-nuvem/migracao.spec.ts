import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  cadastrar,
  confirmarEmail,
  entrar,
  idsSemConta,
  mudarSemConta,
  naNuvem,
  novoEmail,
  semearSemConta,
  SIMULADOR_BANCO,
  uidDe,
} from "./apoio";

// Passo 9.8 — trabalhos feitos neste navegador sem conta. Nada vai para a conta
// sem ser marcado, e a cópia sem conta só sai depois de conferida na nuvem.

const oferta = (page: Page) =>
  page.getByRole("status").filter({ hasText: "não estão em nenhuma conta" });
const linhas = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("link") });

// Os trabalhos sem conta são de antes da conta obrigatória (9.9.3): o teste os
// põe direto no banco do navegador.
const semConta = semearSemConta;

async function entrarConfirmado(page: Page) {
  const email = novoEmail();
  await cadastrar(page, email);
  await confirmarEmail(page, email);
  await page.goto("/documentos");
  return email;
}

test("leva só o marcado; a cópia sem conta sai depois de conferida na nuvem", async ({ page }) => {
  const meu = await semConta(page, "Meu TCC", "Texto do meu TCC.");
  const deOutro = await semConta(page, "De outra pessoa", "Texto de outra pessoa.");
  await entrarConfirmado(page);
  const uid = await uidDe(page);

  await expect(oferta(page)).toBeVisible();
  const lista = page.getByRole("list", { name: "Trabalhos sem conta" });
  await expect(lista.getByRole("listitem")).toHaveCount(2);
  // Nada marcado de início: levar fica desabilitado.
  await expect(oferta(page).getByRole("button", { name: "Levar para minha conta" })).toBeDisabled();
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(violations.map((violacao) => violacao.id)).toEqual([]);
  await lista.getByText("Meu TCC").click();
  await oferta(page).getByRole("button", { name: "Levar para minha conta" }).click();

  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("Meu TCC");
  await expect(lista.getByRole("listitem")).toHaveCount(1);
  await expect(lista).toContainText("De outra pessoa");

  // Sobe, é relido, e só então a cópia sem conta sai. A de outra pessoa fica.
  await expect.poll(async () => (await naNuvem(uid, meu))?.titulo).toBe("Meu TCC");
  await expect.poll(() => idsSemConta(page), { timeout: 30_000 }).toEqual([deOutro]);
  await page.goto(`/documento/${meu}`);
  await expect(page.locator(".ProseMirror")).toContainText("Texto do meu TCC.");

  // Deixar aqui: some, e não volta.
  await page.goto("/documentos");
  await oferta(page).getByRole("button", { name: "Deixar aqui" }).click();
  await expect(oferta(page)).toHaveCount(0);
  await page.reload();
  await expect(linhas(page)).toHaveCount(1);
  await expect(oferta(page)).toHaveCount(0);

  // O de outra pessoa continua no navegador, sem conta.
  expect(await idsSemConta(page)).toEqual([deOutro]);
});

test("sem rede, nada sem conta é apagado; com a rede, termina", async ({ context, page }) => {
  const meu = await semConta(page, "Meu TCC", "Escrito sem conta.");
  await entrarConfirmado(page);
  const uid = await uidDe(page);
  await expect(oferta(page)).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("list", { name: "Trabalhos sem conta" }).getByText("Meu TCC").click();
  await oferta(page).getByRole("button", { name: "Levar para minha conta" }).click();
  await expect(linhas(page)).toContainText("Meu TCC");
  await page.waitForTimeout(3000);
  expect(await idsSemConta(page)).toEqual([meu]);
  expect(await naNuvem(uid, meu)).toBeNull();

  await context.setOffline(false);
  await expect
    .poll(async () => (await naNuvem(uid, meu))?.titulo, { timeout: 30_000 })
    .toBe("Meu TCC");
  await expect.poll(() => idsSemConta(page), { timeout: 30_000 }).toEqual([]);
});

test("com a nuvem recusando, recarregar a lista não apaga a cópia sem conta", async ({ page }) => {
  const meu = await semConta(page, "Meu TCC", "Escrito sem conta.");
  await entrarConfirmado(page);
  const uid = await uidDe(page);
  // As páginas carregam; só a gravação na nuvem falha.
  const recusar = `${SIMULADOR_BANCO}/**:commit*`;
  await page.route(recusar, (rota) =>
    rota.request().method() === "OPTIONS" ? rota.continue() : rota.abort(),
  );
  await page.getByRole("list", { name: "Trabalhos sem conta" }).getByText("Meu TCC").click();
  await oferta(page).getByRole("button", { name: "Levar para minha conta" }).click();
  await expect(linhas(page)).toContainText("Meu TCC");

  // Abrir a lista de novo tenta concluir; sem a nuvem confirmar, nada sai.
  await page.reload();
  await expect(linhas(page)).toContainText("Meu TCC");
  await page.waitForTimeout(3000);
  expect(await idsSemConta(page)).toEqual([meu]);
  expect(await naNuvem(uid, meu)).toBeNull();

  await page.unroute(recusar);
  await page.reload();
  await expect.poll(() => idsSemConta(page), { timeout: 30_000 }).toEqual([]);
  expect((await naNuvem(uid, meu))?.titulo).toBe("Meu TCC");
});

test("a cópia sem conta que mudou depois de levada fica", async ({ page }) => {
  const meu = await semConta(page, "Meu TCC", "Escrito sem conta.");
  const email = await entrarConfirmado(page);
  const uid = await uidDe(page);
  const recusar = `${SIMULADOR_BANCO}/**:commit*`;
  await page.route(recusar, (rota) =>
    rota.request().method() === "OPTIONS" ? rota.continue() : rota.abort(),
  );
  await page.getByRole("list", { name: "Trabalhos sem conta" }).getByText("Meu TCC").click();
  await oferta(page).getByRole("button", { name: "Levar para minha conta" }).click();
  await expect(linhas(page)).toContainText("Meu TCC");

  // A cópia sem conta muda depois de levada (alguém no AURA de antes).
  await mudarSemConta(page, meu, "Continuado sem conta");

  // A nuvem aceita; a cópia da conta sobe, e a sem conta fica.
  await page.unroute(recusar);
  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await page.waitForURL("/entrar");
  await entrar(page, email);
  await expect
    .poll(async () => (await naNuvem(uid, meu))?.titulo, { timeout: 30_000 })
    .toBe("Meu TCC");
  await page.reload();
  await expect(linhas(page)).toContainText("Meu TCC");
  await page.waitForTimeout(3000);
  expect(await idsSemConta(page)).toEqual([meu]);
});
