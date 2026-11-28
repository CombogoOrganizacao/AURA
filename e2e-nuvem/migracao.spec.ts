import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  cadastrar,
  confirmarEmail,
  entrar,
  escrever,
  naNuvem,
  novoEmail,
  SIMULADOR_BANCO,
  uidDe,
} from "./apoio";

// Passo 9.8 — trabalhos feitos neste navegador sem conta. Nada vai para a conta
// sem ser marcado, e a cópia sem conta só sai depois de conferida na nuvem.

const oferta = (page: Page) =>
  page.getByRole("status").filter({ hasText: "não estão em nenhuma conta" });
const linhas = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("link") });

// Cria, sem conta, um trabalho com esse título e esse texto. Devolve o id.
async function semConta(page: Page, titulo: string, texto: string) {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  const id = new URL(page.url()).pathname.split("/").pop()!;
  await escrever(page, texto);
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  await page.getByRole("button", { name: /^Renomear Documento sem título/ }).click();
  const janela = page.getByRole("dialog");
  await janela.getByRole("textbox").fill(titulo);
  await janela.getByRole("button", { name: "Renomear" }).click();
  await expect(janela).toHaveCount(0);
  // A janela fecha antes de gravar; o nome aparece na lista quando a gravação
  // termina. Sair antes disso perderia o nome.
  await expect(linhas(page).filter({ hasText: titulo })).toHaveCount(1);
  return id;
}

// Os ids que estão no banco sem conta deste navegador.
function idsSemConta(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolver, recusar) => {
        const pedido = indexedDB.open("aura");
        pedido.onerror = () => recusar(pedido.error);
        pedido.onsuccess = () => {
          const banco = pedido.result;
          const leitura = banco.transaction("documentos").objectStore("documentos").getAllKeys();
          leitura.onsuccess = () => {
            banco.close();
            resolver((leitura.result as string[]).sort());
          };
        };
      }),
  );
}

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

  // Sem conta, o de outra pessoa continua lá, inteiro.
  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await page.waitForURL("/entrar");
  await page.goto("/documentos");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("De outra pessoa");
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

  // Alguém, sem conta, continua na cópia daqui.
  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await page.waitForURL("/entrar");
  await page.goto(`/documento/${meu}`);
  await escrever(page, " Continuado sem conta.");
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");

  // De volta à conta, a nuvem aceita; a cópia da conta sobe, e a sem conta fica.
  await page.unroute(recusar);
  await entrar(page, email);
  await expect
    .poll(async () => (await naNuvem(uid, meu))?.titulo, { timeout: 30_000 })
    .toBe("Meu TCC");
  await page.reload();
  await expect(linhas(page)).toContainText("Meu TCC");
  await page.waitForTimeout(3000);
  expect(await idsSemConta(page)).toEqual([meu]);
});
