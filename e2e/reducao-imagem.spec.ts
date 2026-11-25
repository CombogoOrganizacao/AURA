import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import JSZip from "jszip";

// Passo 9.3.1 — a imagem grande é reduzida ao guardar. O Vitest prova a conta
// (`imagem.test.ts`); aqui, o redesenho, que é do navegador. As imagens são
// feitas na hora, sem fixture binária no repositório.

interface Guardada {
  formato: string;
  largura: number;
  altura: number;
  larguraOriginal?: number;
  alturaOriginal?: number;
  tamanho: number;
  sha256: string;
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// Uma "foto": blocos de cor, para o arquivo ter peso sem passar de 5 MB. O
// canto de cima à esquerda é vermelho, para se ver a rotação.
async function foto(
  page: Page,
  largura: number,
  altura: number,
  tipo: "image/jpeg" | "image/png",
  // Lado do bloco de cor: com 1, cada pixel é um sorteio.
  bloco = 6,
): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ largura, altura, tipo, bloco }) => {
      const tela = document.createElement("canvas");
      tela.width = largura;
      tela.height = altura;
      const c = tela.getContext("2d")!;
      let s = 7;
      const sorteio = (n: number) => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % n;
      for (let y = 0; y < altura; y += bloco) {
        for (let x = 0; x < largura; x += bloco) {
          c.fillStyle = `rgb(${sorteio(200)} ${sorteio(255)} ${sorteio(255)})`;
          c.fillRect(x, y, bloco, bloco);
        }
      }
      c.fillStyle = "rgb(255 0 0)";
      c.fillRect(0, 0, 300, 300);
      const blob = await new Promise<Blob>((ok) => tela.toBlob((b) => ok(b!), tipo, 0.8));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binario = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return btoa(binario);
    },
    { largura, altura, tipo, bloco },
  );
  return Buffer.from(base64, "base64");
}

// Põe no JPEG o campo de rotação do EXIF: 6 quer dizer "mostre girada 90° à
// direita", o que o celular grava na foto em pé.
function comOrientacao(jpeg: Buffer, orientacao: number): Buffer {
  const tiff = Buffer.from([
    ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08],
    ...[0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01],
    ...[0x00, orientacao, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  ]);
  const corpo = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const cabecalho = Buffer.from([0xff, 0xe1, 0, corpo.length + 2]);
  return Buffer.concat([jpeg.subarray(0, 2), cabecalho, corpo, jpeg.subarray(2)]);
}

async function figuraVazia(page: Page) {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  await page.locator(".ProseMirror p").first().click();
  await page.getByRole("button", { name: /^Figura/ }).click();
  return page.locator(".ProseMirror figure");
}

// A soma, e não os bytes: levar a imagem inteira para fora do navegador a cada
// consulta é lento demais.
async function guardadas(page: Page): Promise<Guardada[]> {
  return page.evaluate(async () => {
    const abrir = indexedDB.open("aura");
    const banco = await new Promise<IDBDatabase>((ok, erro) => {
      abrir.onsuccess = () => ok(abrir.result);
      abrir.onerror = () => erro(abrir.error);
    });
    const tudo = banco.transaction("imagens").objectStore("imagens").getAll();
    const imagens = await new Promise<Record<string, unknown>[]>((ok, erro) => {
      tudo.onsuccess = () => ok(tudo.result);
      tudo.onerror = () => erro(tudo.error);
    });
    banco.close();
    return Promise.all(
      imagens.map(async ({ bytes, ...resto }) => {
        const dados = bytes as Uint8Array<ArrayBuffer>;
        const soma = new Uint8Array(await crypto.subtle.digest("SHA-256", dados));
        const hex = Array.from(soma, (b) => b.toString(16).padStart(2, "0")).join("");
        return { ...resto, tamanho: dados.length, sha256: hex };
      }),
    ) as Promise<never>;
  });
}

test("foto grande entra reduzida, com aviso, e o aviso some ao remover", async ({ page }) => {
  const figura = await figuraVazia(page);
  const original = await foto(page, 3000, 2000, "image/jpeg");
  expect(original.length).toBeGreaterThan(300 * 1024);
  expect(original.length).toBeLessThan(5 * 1024 * 1024);
  await figura
    .getByLabel(/Arquivo de imagem/)
    .setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: original });

  await expect(figura.getByRole("status")).toHaveText(
    "Imagem reduzida de 3000 × 2000 para 1900 × 1267 pixels, para ocupar menos espaço. O tamanho dela na folha não muda.",
  );
  const [imagem, ...outras] = await guardadas(page);
  expect(outras).toHaveLength(0);
  expect(imagem).toMatchObject({
    formato: "jpg",
    largura: 1900,
    altura: 1267,
    larguraOriginal: 3000,
    alturaOriginal: 2000,
  });
  expect(imagem.tamanho).toBeLessThan(original.length);
  // O que está na tela é a reduzida.
  const tela = figura.locator("img");
  await expect(tela).toBeVisible();
  expect(await tela.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1900);

  await figura.getByRole("button", { name: "Remover imagem" }).click();
  await expect(figura.getByRole("status")).toHaveCount(0);
});

test("foto em pé do celular: a rotação do EXIF vai para a imagem", async ({ page }) => {
  const figura = await figuraVazia(page);
  const deitada = comOrientacao(await foto(page, 3600, 2600, "image/jpeg"), 6);
  await figura
    .getByLabel(/Arquivo de imagem/)
    .setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: deitada });

  await expect(figura.getByRole("status")).toContainText("de 2600 × 3600 para 1538 × 2130");
  const [imagem] = await guardadas(page);
  expect(imagem).toMatchObject({ largura: 1538, altura: 2130 });

  // Girada à direita, o canto vermelho vai para cima, à direita.
  const cantos = await figura.locator("img").evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const tela = document.createElement("canvas");
    tela.width = img.naturalWidth;
    tela.height = img.naturalHeight;
    const c = tela.getContext("2d")!;
    c.drawImage(img, 0, 0);
    const vermelho = (x: number, y: number) => {
      const [r, g, b] = c.getImageData(x, y, 1, 1).data;
      return r > 230 && g < 40 && b < 40;
    };
    return { direita: vermelho(tela.width - 60, 60), esquerda: vermelho(60, 60) };
  });
  expect(cantos).toEqual({ direita: true, esquerda: false });
});

test("PNG grande continua PNG", async ({ page }) => {
  const figura = await figuraVazia(page);
  const original = await foto(page, 2400, 500, "image/png", 1);
  expect(original.length).toBeGreaterThan(300 * 1024);
  expect(original.length).toBeLessThan(5 * 1024 * 1024);
  await figura
    .getByLabel(/Arquivo de imagem/)
    .setInputFiles({ name: "tela.png", mimeType: "image/png", buffer: original });

  await expect(figura.locator("img")).toBeVisible();
  const [imagem] = await guardadas(page);
  expect(imagem).toMatchObject({ formato: "png", largura: 1900, larguraOriginal: 2400 });
  expect(imagem.tamanho).toBeLessThan(original.length);
});

test("a pequena e a leve ficam byte a byte como vieram, sem aviso", async ({ page }) => {
  const figura = await figuraVazia(page);
  const pequena = await foto(page, 1900, 1400, "image/jpeg");
  // Muitos pixels e uma cor só: grande nas medidas, leve no arquivo.
  const leve = Buffer.from(
    await page.evaluate(async () => {
      const tela = document.createElement("canvas");
      tela.width = 4000;
      tela.height = 400;
      tela.getContext("2d")!.fillRect(0, 0, 4000, 400);
      const blob = await new Promise<Blob>((ok) => tela.toBlob((b) => ok(b!), "image/png"));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }),
  );
  expect(pequena.length).toBeGreaterThan(300 * 1024);
  expect(leve.length).toBeLessThan(300 * 1024);

  for (const [nome, mimeType, buffer] of [
    ["pequena.jpg", "image/jpeg", pequena],
    ["leve.png", "image/png", leve],
  ] as const) {
    const antes = (await guardadas(page)).length;
    await figura.getByLabel(/Arquivo de imagem/).setInputFiles({ name: nome, mimeType, buffer });
    await expect.poll(async () => (await guardadas(page)).length).toBe(antes + 1);
    await expect(figura.locator("img")).toBeVisible();
    await expect(figura.getByRole("status")).toHaveCount(0);
  }

  const todas = await guardadas(page);
  expect(todas.map((i) => i.sha256).sort()).toEqual([sha256(pequena), sha256(leve)].sort());
  for (const imagem of todas) expect(imagem.larguraOriginal).toBeUndefined();
});

test("a imagem que o navegador não abre fica como veio", async ({ page }) => {
  const figura = await figuraVazia(page);
  // Cabeçalho válido de 3000 × 2000 e o resto estragado.
  const estragada = await foto(page, 3000, 2000, "image/jpeg");
  const sof = estragada.indexOf(Buffer.from([0xff, 0xc0]));
  estragada.fill(0, sof + 12);
  await figura
    .getByLabel(/Arquivo de imagem/)
    .setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: estragada });

  await expect.poll(async () => (await guardadas(page)).length).toBe(1);
  const [imagem] = await guardadas(page);
  expect(imagem.sha256).toBe(sha256(estragada));
  await expect(figura.getByRole("status")).toHaveCount(0);
});

test("importar projeto com imagem grande avisa antes e a guarda reduzida", async ({ page }) => {
  await page.goto("/documentos");
  const grande = await foto(page, 3400, 2400, "image/jpeg");
  const zip = new JSZip();
  zip.file(
    "main.tex",
    [
      "\\documentclass{article}",
      "\\begin{document}",
      "\\section{Método}",
      "Texto.",
      "",
      "\\begin{figure}",
      "\\includegraphics{foto.jpg}",
      "\\caption{Campo}",
      "\\end{figure}",
      "\\end{document}",
    ].join("\n"),
  );
  zip.file("foto.jpg", grande);

  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  const antes = page.url();
  await page.getByLabel("Arquivo .docx, .tex ou .zip").setInputFiles({
    name: "projeto.zip",
    mimeType: "application/zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  });
  const dialogo = page.getByRole("dialog", { name: "Importar do LaTeX" });
  await dialogo.getByText("Criar um trabalho novo").click();
  await expect(dialogo).toContainText("Uma imagem grande pode ser reduzida");
  await dialogo.getByRole("button", { name: "Criar trabalho" }).click();
  await page.waitForURL((url) => url.href !== antes);

  await expect(page.locator(".ProseMirror figure img")).toBeVisible();
  const [imagem] = await guardadas(page);
  expect(imagem).toMatchObject({ largura: 1900, larguraOriginal: 3400, alturaOriginal: 2400 });
});
