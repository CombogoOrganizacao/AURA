import { expect, test } from "@playwright/test";

import { contaConfirmada, entrar, novoTrabalho, nuvem, SIMULADOR_BANCO, uidDe } from "./apoio";

// Passo 9.7.5 — a figura e a versão nomeada feitas num computador aparecem no
// outro. A versão automática fica só onde foi feita.

test("a imagem da figura e a versão nomeada chegam ao outro computador", async ({
  browser,
  page,
}) => {
  const email = await contaConfirmada(page);
  const uid = await uidDe(page);
  const png = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 320, height: 200 } });
  const id = await novoTrabalho(page);

  await page.locator(".ProseMirror p").first().click();
  await page.getByRole("button", { name: /^Figura/ }).click();
  const figura = page.locator(".ProseMirror figure");
  await figura.getByRole("textbox", { name: /Legenda/ }).fill("Tela do AURA");
  await figura
    .getByLabel(/Arquivo de imagem/)
    .setInputFiles({ name: "tela.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".ProseMirror img.doc-figura-imagem")).toHaveCount(1);

  await page.getByRole("tab", { name: /Histórico/ }).click();
  await page.getByRole("textbox", { name: "Nome da versão" }).fill("Enviada ao orientador");
  await page.getByRole("button", { name: "Salvar versão" }).click();
  await expect(page.getByRole("list", { name: "Versões" })).toContainText("Enviada ao orientador");
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");

  // Na nuvem: uma imagem e uma versão, a nomeada.
  const contar = async (colecao: string) => {
    const resposta = await fetch(
      `${SIMULADOR_BANCO}/v1/projects/demo-aura/databases/(default)/documents/users/${uid}/documents/${id}/${colecao}`,
      { headers: { Authorization: "Bearer owner" } },
    );
    const { documents = [] } = (await resposta.json()) as { documents?: unknown[] };
    return documents.length;
  };
  await expect.poll(() => contar("images")).toBe(1);
  await expect.poll(() => contar("versions")).toBe(1);

  const outro = await browser.newContext();
  const segundo = await outro.newPage();
  await entrar(segundo, email);
  await segundo.goto(`/documento/${id}`);
  const imagem = segundo.locator(".ProseMirror img.doc-figura-imagem");
  await expect(imagem).toHaveCount(1);
  await expect(imagem).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(imagem).toHaveAttribute("alt", "Tela do AURA");
  await expect(nuvem(segundo)).toHaveAttribute("data-nuvem", "em-dia");

  await segundo.getByRole("tab", { name: /Histórico/ }).click();
  await expect(segundo.getByRole("list", { name: "Versões" })).toContainText(
    "Enviada ao orientador",
  );
  await outro.close();
});
