import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { contaConfirmada, entrar, escrever, naNuvem, novoTrabalho, nuvem, uidDe } from "./apoio";

// Passo 9.7.4 — o mesmo trabalho mudou em dois computadores. Nada é sobrescrito:
// a cópia de lá vai para o Histórico, e o aluno escolhe qual fica.

// O console da página vai junto com o relatório quando o teste falha: estes
// testes já falharam esperando a nuvem sem motivo visível (9.7.4 e 9.9).
let consoleDaPagina: string[] = [];
test.beforeEach(({ page }) => {
  consoleDaPagina = [];
  const inicio = Date.now();
  page.on("console", (mensagem) =>
    consoleDaPagina.push(`${Date.now() - inicio} ms ${mensagem.type()}: ${mensagem.text()}`),
  );
  page.on("requestfailed", (pedido) =>
    consoleDaPagina.push(`${Date.now() - inicio} ms falhou: ${pedido.url().split("?")[0]}`),
  );
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) {
    await info.attach("console", { body: consoleDaPagina.join("\n"), contentType: "text/plain" });
    console.log(`CONSOLE DA PÁGINA:\n${consoleDaPagina.slice(-40).join("\n")}`);
  }
});

const aviso = (page: Page) =>
  page.getByRole("status").filter({ hasText: "alterado em outro computador" });

async function voltar(page: Page) {
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
}

async function historico(page: Page) {
  await page.getByRole("tab", { name: /Histórico/ }).click();
  return page.getByRole("list", { name: "Versões" });
}

// O primeiro computador (`page`) e o segundo mudam o mesmo trabalho, cada um a
// partir da mesma revisão. Devolve o segundo, já fora do trabalho.
async function divergir(browser: Browser, page: Page) {
  await page.clock.install();
  const email = await contaConfirmada(page);
  const uid = await uidDe(page);
  const id = await novoTrabalho(page);
  await escrever(page, "Comum.");
  await voltar(page);
  await expect.poll(async () => (await naNuvem(uid, id))?.revisao).toBe(2);
  await page.goto(`/documento/${id}`);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia");

  const outro = await browser.newContext();
  const segundo = await outro.newPage();
  await entrar(segundo, email);
  await segundo.goto(`/documento/${id}`);
  await expect(segundo.locator(".ProseMirror")).toContainText("Comum.");
  await escrever(segundo, " Escrito lá.");
  await voltar(segundo);
  await expect.poll(async () => (await naNuvem(uid, id))?.revisao).toBe(3);

  await escrever(page, " Escrito aqui.");
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Salvo", {
    timeout: 10_000,
  });
  await page.clock.fastForward("01:05");
  await expect(aviso(page)).toBeVisible({ timeout: 20_000 });
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "conflito");
  // Nada subiu por cima do que veio de lá.
  expect((await naNuvem(uid, id))?.revisao).toBe(3);
  // A cópia de lá já está no Histórico, como o aviso diz.
  await expect(await historico(page)).toContainText("Cópia de outro computador");
  return { segundo, id, uid };
}

test("ficar com este: a nuvem fica com o daqui, e o de lá continua no Histórico", async ({
  browser,
  page,
}) => {
  const { segundo, id, uid } = await divergir(browser, page);
  const { violations } = await new AxeBuilder({ page })
    .include("[role=status]")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await aviso(page).getByRole("button", { name: "Ficar com este" }).click();
  await expect(aviso(page)).toHaveCount(0);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia");
  expect((await naNuvem(uid, id))?.revisao).toBe(4);

  await segundo.goto(`/documento/${id}`);
  await expect(segundo.locator(".ProseMirror")).toContainText("Escrito aqui.");
  await expect(segundo.locator(".ProseMirror")).not.toContainText("Escrito lá.");
});

test("usar o de lá: o editor mostra o de lá, e o daqui vai para o Histórico", async ({
  browser,
  page,
}) => {
  const { id, uid } = await divergir(browser, page);
  // A última tecla antes de escolher vai junto para a cópia daqui.
  await escrever(page, " Última tecla.");
  await aviso(page).getByRole("button", { name: "Usar o de lá" }).click();
  await expect(aviso(page)).toHaveCount(0);
  await expect(page.locator(".ProseMirror")).toContainText("Escrito lá.");
  await expect(page.locator(".ProseMirror")).not.toContainText("Escrito aqui.");
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia");
  await expect(await historico(page)).toContainText("Cópia deste computador");

  // A cópia daqui tem a última tecla: restaurada, volta tudo.
  await page.getByRole("button", { name: "Restaurar Cópia deste computador" }).click();
  await page
    .getByRole("dialog", { name: "Restaurar esta versão?" })
    .getByRole("button", { name: "Restaurar" })
    .click();
  await expect(page.locator(".ProseMirror")).toContainText("Última tecla.");

  // E segue subindo normalmente, sem conflito.
  await page.clock.fastForward("01:05");
  await expect.poll(async () => (await naNuvem(uid, id))?.revisao).toBeGreaterThan(3);
  await expect(aviso(page)).toHaveCount(0);
});
