import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { idsSemConta, semearSemConta } from "./apoio";

// Passo 9.6 — um banco local por conta: computador de laboratório, o mesmo
// navegador, um aluno depois do outro.

const SENHA = "senha-de-teste-1";
let contador = 0;
const novoEmail = () => `banco-${Date.now()}-${process.pid}-${contador++}@unicap.br`;

async function cadastrar(page: Page, email: string) {
  await page.goto("/cadastrar");
  await page.getByLabel("Nome completo").fill("Marina Batista");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByLabel("Repita a senha").fill(SENHA);
  // O aceite dos termos de teste (passo 9.9.4), pelo teclado (ver `apoio.ts`).
  await page.getByRole("checkbox", { name: /Li e aceito/ }).press("Space");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.waitForURL("/documentos");
}

async function entrar(page: Page, email: string) {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("/documentos");
}

async function sair(page: Page) {
  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await page.waitForURL("/entrar");
}

// Cria um trabalho e escreve nele; devolve o endereço.
async function escrever(page: Page, texto: string) {
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.type(texto);
  await expect(page.getByRole("banner").getByRole("status")).toContainText("não salvas");
  return new URL(page.url()).pathname;
}

const linhas = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("link") });

test("um aluno não vê o trabalho do outro, nem pelo endereço, e o de cada um volta", async ({
  page,
}) => {
  const [marina, joao] = [novoEmail(), novoEmail()];
  await cadastrar(page, marina);
  // Sai em seguida, antes do autosave: a última frase é da conta que saiu.
  const endereco = await escrever(page, "Texto de Marina.");
  await sair(page);

  await cadastrar(page, joao);
  await expect(page.getByText("Nenhum documento ainda.")).toBeVisible();
  await page.goto(endereco);
  await expect(page.locator(".ProseMirror")).toBeVisible();
  await expect(page.getByText("Texto de Marina.")).toHaveCount(0);
  await escrever(page, "Texto de João.");
  await sair(page);

  await entrar(page, marina);
  await expect(linhas(page)).toHaveCount(1);
  await page.goto(endereco);
  await expect(page.locator(".ProseMirror")).toContainText("Texto de Marina.");
  await expect(page.getByText("Texto de João.")).toHaveCount(0);
});

test("o que estava no navegador sem conta não aparece na conta, e não se perde", async ({
  page,
}) => {
  const id = await semearSemConta(page, "Sem conta", "Escrito sem conta.");
  await cadastrar(page, novoEmail());
  await expect(page.getByText("Nenhum documento ainda.")).toBeVisible();
  await sair(page);
  expect(await idsSemConta(page)).toEqual([id]);
});

test("conta obrigatória: sem ninguém, os trabalhos levam a Entrar", async ({ page }) => {
  const id = await semearSemConta(page, "Sem conta", "Escrito sem conta.");
  for (const rota of ["/documentos", `/documento/${id}`, "/conta"]) {
    await page.goto(rota);
    await page.waitForURL("/entrar");
    await expect(page.getByText("Escrito sem conta.")).toHaveCount(0);
  }
  // A página inicial e a Central de editais continuam abertas.
  for (const rota of ["/", "/editais"]) {
    await page.goto(rota);
    await expect(page).toHaveURL(rota);
  }
});

test("ao recarregar com conta, o trabalho de antes não aparece nem por um instante", async ({
  page,
}) => {
  await semearSemConta(page, "Sem conta", "Escrito sem conta.");
  await cadastrar(page, novoEmail());
  await page.addInitScript(() => {
    const visto: number[] = ((window as unknown as { visto: number[] }).visto = []);
    new MutationObserver(() => {
      visto.push(document.querySelectorAll("tbody tr").length);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(page.getByText("Nenhum documento ainda.")).toBeVisible();
  const visto = await page.evaluate(() => (window as unknown as { visto: number[] }).visto);
  expect(visto.length).toBeGreaterThan(0);
  expect(Math.max(...visto)).toBe(0);
});

test("sair em outra aba tira o trabalho da tela e guarda a última edição", async ({ context }) => {
  const email = novoEmail();
  const a = await context.newPage();
  await cadastrar(a, email);
  const endereco = await escrever(a, "Antes de sair.");

  const b = await context.newPage();
  await b.goto("/documentos");
  await expect(b.getByRole("button", { name: "Novo documento" })).toBeEnabled();
  await sair(b);

  await a.waitForURL("/entrar");
  await expect(a.getByText("Antes de sair.")).toHaveCount(0);

  await entrar(a, email);
  await a.goto(endereco);
  await expect(a.locator(".ProseMirror")).toContainText("Antes de sair.");
});

test("sair em outra aba: a lista some junto, mesmo com o outro banco demorando", async ({
  context,
}) => {
  const a = await context.newPage();
  await cadastrar(a, novoEmail());
  await escrever(a, "Da conta.");
  // O banco sem conta abre devagar, e cada mudança da tela é anotada: quantas
  // linhas havia depois que o "Sair" sumiu do menu (a conta saiu).
  await a.addInitScript(() => {
    const abrir = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (nome: string, versao?: number) {
      const pedido = abrir.call(this, nome, versao);
      if (nome === "aura") {
        Object.defineProperty(pedido, "onsuccess", {
          set: (f: () => void) => pedido.addEventListener("success", () => setTimeout(f, 1500)),
        });
      }
      return pedido;
    };
    const visto: number[] = ((window as unknown as { visto: number[] }).visto = []);
    let armado = false;
    new MutationObserver(() => {
      const itens = [...document.querySelectorAll("[role=menuitem]")];
      if (itens.some((item) => item.textContent?.includes("Sair"))) armado = true;
      else if (armado) visto.push(document.querySelectorAll("tbody tr").length);
    }).observe(document, { childList: true, subtree: true });
  });
  await a.goto("/documentos");
  await expect(linhas(a)).toHaveCount(1);
  await a.getByRole("button", { name: "Conta" }).click();
  await expect(a.getByRole("menuitem", { name: "Sair" })).toBeVisible();

  const b = await context.newPage();
  await b.goto("/documentos");
  await sair(b);

  // A conta é obrigatória (9.9.3): a outra aba vai para Entrar.
  await a.waitForURL("/entrar");
  const visto = await a.evaluate(() => (window as unknown as { visto: number[] }).visto);
  expect(visto.length).toBeGreaterThan(0);
  expect(Math.max(...visto)).toBe(0);
});

test("sem saber quem está, nenhum trabalho abre", async ({ page }) => {
  const endereco = `/documento/${await semearSemConta(page, "Sem conta", "Escrito sem conta.")}`;
  await page.waitForLoadState("networkidle");
  await page.route("**/_next/static/chunks/**", async (rota) => {
    const resposta = await rota.fetch();
    if ((await resposta.text()).includes("identitytoolkit.googleapis.com")) await rota.abort();
    else await rota.fulfill({ response: resposta });
  });
  for (const rota of ["/documentos", endereco]) {
    await page.goto(rota);
    // 20 s, e não os 5 do padrão: a rota acima lê o texto de cada arquivo que
    // a página baixa, e com a suíte inteira no Firefox a mensagem passou dos
    // 5 s duas vezes (28 e 29/11/2026; isolado, 70 de 70). Esperar mais não
    // abre trabalho nenhum: é o que as duas linhas seguintes conferem.
    await expect(page.getByText("Não foi possível verificar a sua conta.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator(".ProseMirror")).toHaveCount(0);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
  }
});
