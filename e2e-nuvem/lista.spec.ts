import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { contaConfirmada, entrar, escrever, naNuvem, novoTrabalho, nuvem, uidDe } from "./apoio";

// Passo 9.7.3 — a lista junta os trabalhos do navegador e os da nuvem, e excluir
// vale nos dois computadores.

const linhas = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("link") });

async function renomear(page: Page, titulo: string) {
  await page.getByRole("button", { name: /^Renomear / }).click();
  const janela = page.getByRole("dialog");
  await janela.getByRole("textbox").fill(titulo);
  await janela.getByRole("button", { name: "Renomear" }).click();
  await expect(janela).toHaveCount(0);
}

test("o trabalho de um computador aparece no outro; excluído num, some do outro", async ({
  browser,
  page,
}) => {
  await page.clock.install();
  const email = await contaConfirmada(page);
  const uid = await uidDe(page);
  const id = await novoTrabalho(page);
  await escrever(page, "Escrito no primeiro computador.");
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  await renomear(page, "TCC de Marina");
  // Renomear é uma gravação como outra: sobe no minuto seguinte.
  await page.clock.fastForward("01:01");
  await expect.poll(async () => (await naNuvem(uid, id))?.titulo).toBe("TCC de Marina");

  // O segundo computador nunca o abriu: vem da nuvem.
  const outro = await browser.newContext();
  const segundo = await outro.newPage();
  await entrar(segundo, email);
  await expect(linhas(segundo)).toHaveCount(1);
  await expect(linhas(segundo)).toContainText("TCC de Marina");
  await segundo.getByRole("link", { name: /TCC de Marina/ }).click();
  await expect(segundo.locator(".ProseMirror")).toContainText("Escrito no primeiro computador.");
  await expect(nuvem(segundo)).toHaveAttribute("data-nuvem", "em-dia");
  // Só abrir não muda nada na nuvem (o editor grava ao abrir, sem mudar o texto).
  const revisao = (await naNuvem(uid, id))!.revisao;
  await segundo.getByRole("link", { name: "Voltar aos documentos" }).click();
  await segundo.waitForURL("/documentos");
  await segundo.waitForTimeout(1500);
  expect((await naNuvem(uid, id))!.revisao).toBe(revisao);

  // Excluído no primeiro: sai da nuvem, e a janela diz isso.
  await page.getByRole("button", { name: "Excluir TCC de Marina" }).click();
  const janela = page.getByRole("dialog", { name: "Excluir o trabalho?" });
  await expect(janela).toContainText("da nuvem e dos outros computadores");
  await janela.getByRole("button", { name: "Excluir" }).click();
  await expect(linhas(page)).toHaveCount(0);
  await expect.poll(() => naNuvem(uid, id)).toBeNull();

  // No segundo, que o tinha guardado, some ao abrir a lista de novo.
  await segundo.reload();
  await expect(segundo.getByText("Nenhum documento ainda.")).toBeVisible();
  await segundo.goto(`/documento/${id}`);
  await expect(segundo.locator(".ProseMirror")).not.toContainText("Escrito no primeiro");
  await outro.close();
});

test("cada linha diz onde o trabalho está", async ({ page }) => {
  await contaConfirmada(page);
  await novoTrabalho(page);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 20_000 });
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  const indicador = linhas(page).locator("[data-nuvem]");
  await expect(indicador).toHaveAttribute("data-nuvem", "em-dia");
  await expect(indicador).toHaveText("Na nuvem");
});
