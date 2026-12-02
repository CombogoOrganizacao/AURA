import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import JSZip from "jszip";

import {
  cadastrar,
  contaConfirmada,
  escrever,
  naNuvem,
  novoEmail,
  novoTrabalho,
  SENHA,
  SIMULADOR_BANCO,
  uidDe,
} from "./apoio";

// Passo 9.9 — "Minha conta": baixar tudo o que o AURA guarda, e excluir tudo.

async function figuraEVersao(page: Page) {
  const png = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 200, height: 120 } });
  const id = await novoTrabalho(page);
  await escrever(page, "Texto do trabalho.");
  await page.locator(".ProseMirror p").first().click();
  await page.getByRole("button", { name: /^Figura/ }).click();
  await page
    .locator(".ProseMirror figure")
    .getByLabel(/Arquivo de imagem/)
    .setInputFiles({ name: "tela.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".ProseMirror img.doc-figura-imagem")).toHaveCount(1);
  await page.getByRole("tab", { name: /Histórico/ }).click();
  await page.getByRole("textbox", { name: "Nome da versão" }).fill("Banca");
  await page.getByRole("button", { name: "Salvar versão" }).click();
  await expect(page.getByRole("list", { name: "Versões" })).toContainText("Banca");
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  return id;
}

async function minhaConta(page: Page) {
  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Minha conta" }).click();
  await page.waitForURL("/conta");
}

// O que há sob `users/{uid}` (e sob cada trabalho), lido por fora das regras.
async function colecoes(caminho: string): Promise<string[]> {
  const resposta = await fetch(
    `${SIMULADOR_BANCO}/v1/projects/demo-aura/databases/(default)/documents/${caminho}:listCollectionIds`,
    { method: "POST", headers: { Authorization: "Bearer owner" }, body: "{}" },
  );
  const { collectionIds = [] } = (await resposta.json()) as { collectionIds?: string[] };
  return collectionIds;
}

test("baixar meus dados: o trabalho, a versão e a imagem, num .zip", async ({ page }) => {
  const email = await contaConfirmada(page);
  const id = await figuraEVersao(page);
  await minhaConta(page);
  await expect(page.getByText(email)).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(violations.map((violacao) => violacao.id)).toEqual([]);

  const baixando = page.waitForEvent("download");
  await page.getByRole("button", { name: "Baixar meus dados" }).click();
  const download = await baixando;
  expect(download.suggestedFilename()).toBe("meus-dados-aura.zip");
  const zip = await JSZip.loadAsync(
    await (await download.createReadStream()).toArray().then(Buffer.concat),
  );
  const nomes = Object.keys(zip.files).filter((nome) => !nome.endsWith("/"));
  expect(nomes).toContain("LEIA-ME.txt");
  const conta = JSON.parse(await zip.file("conta.json")!.async("string"));
  expect(conta.email).toBe(email);
  // O aceite vai com a data (a entrada já o leu, e a data não pode se perder).
  expect(conta.aceite.versao).toBe("teste-1");
  expect(conta.aceite.aceitoEm).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  const trabalho = await zip.file(`trabalhos/${id}/trabalho.json`)!.async("string");
  expect(trabalho).toContain("Texto do trabalho.");
  const versoes = nomes.filter((nome) => nome.startsWith(`trabalhos/${id}/versoes/`));
  expect(versoes).toHaveLength(1);
  expect(JSON.parse(await zip.file(versoes[0])!.async("string")).nome).toBe("Banca");
  expect(nomes.filter((nome) => nome.startsWith(`trabalhos/${id}/imagens/`))).toHaveLength(1);
});

test("excluir: senha errada não apaga nada; a certa apaga tudo, e a conta não entra mais", async ({
  page,
}) => {
  const email = await contaConfirmada(page);
  const uid = await uidDe(page);
  const id = await figuraEVersao(page);
  await expect
    .poll(() => colecoes(`users/${uid}/documents/${id}`))
    .toEqual(expect.arrayContaining(["images", "versions", "parts"]));

  await minhaConta(page);
  await page.getByRole("button", { name: "Excluir minha conta" }).click();
  const janela = page.getByRole("dialog", { name: "Excluir a conta?" });
  await janela.getByLabel("Sua senha").fill("senha-errada-1");
  await janela.getByRole("button", { name: "Excluir minha conta" }).click();
  await expect(janela.getByText("Senha incorreta.")).toBeVisible();
  expect(await naNuvem(uid, id)).not.toBeNull();

  await janela.getByLabel("Sua senha").fill(SENHA);
  await janela.getByRole("button", { name: "Excluir minha conta" }).click();
  await page.waitForURL("/entrar");
  await expect(page.getByText("Conta excluída")).toBeVisible();

  // Nada sob a conta, nem sob o trabalho; e o banco deste navegador sumiu.
  expect(await colecoes(`users/${uid}`)).toEqual([]);
  expect(await colecoes(`users/${uid}/documents/${id}`)).toEqual([]);
  const bancos = await page.evaluate(async () =>
    (await indexedDB.databases()).map((banco) => banco.name),
  );
  expect(bancos).not.toContain(`aura-${uid}`);

  // O aviso aparece uma vez só.
  await page.reload();
  await expect(page.getByText("Conta excluída")).toHaveCount(0);

  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();
});

test("sem e-mail confirmado também se exclui (só havia o navegador)", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  const uid = await uidDe(page);
  await novoTrabalho(page);
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  await minhaConta(page);
  await page.getByRole("button", { name: "Excluir minha conta" }).click();
  const janela = page.getByRole("dialog", { name: "Excluir a conta?" });
  await janela.getByLabel("Sua senha").fill(SENHA);
  await janela.getByRole("button", { name: "Excluir minha conta" }).click();
  await page.waitForURL("/entrar");
  await expect(page.getByText("Conta excluída")).toBeVisible();
  const bancos = await page.evaluate(async () =>
    (await indexedDB.databases()).map((banco) => banco.name),
  );
  expect(bancos).not.toContain(`aura-${uid}`);
});
