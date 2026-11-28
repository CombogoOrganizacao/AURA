import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// Apoio dos testes de conta e nuvem, contra o simulador (`npm run e2e:nuvem`).

export const SENHA = "senha-de-teste-1";
export const SIMULADOR_CONTA = "http://127.0.0.1:9099";
export const SIMULADOR_BANCO = "http://127.0.0.1:8080";
const PROJETO = "demo-aura";

let contador = 0;
// Cada teste com um e-mail seu: rodam ao mesmo tempo, no mesmo simulador.
export const novoEmail = (nome = "aluno") =>
  `${nome}-${Date.now()}-${process.pid}-${contador++}@unicap.br`;

export async function cadastrar(page: Page, email: string, nome = "Marina Batista") {
  await page.goto("/cadastrar");
  await page.getByLabel("Nome completo").fill(nome);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByLabel("Repita a senha").fill(SENHA);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.waitForURL("/documentos");
}

export async function entrar(page: Page, email: string) {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("/documentos");
}

// Abre o link da mensagem, como no celular, e avisa a tela.
export async function confirmarEmail(page: Page, email: string) {
  const resposta = await fetch(`${SIMULADOR_CONTA}/emulator/v1/projects/${PROJETO}/oobCodes`);
  const { oobCodes } = (await resposta.json()) as {
    oobCodes: { email: string; requestType: string; oobLink: string }[];
  };
  const [mensagem] = oobCodes.filter(
    (codigo) => codigo.email === email && codigo.requestType === "VERIFY_EMAIL",
  );
  expect((await fetch(mensagem.oobLink)).ok).toBe(true);
  // Se a página acabou de abrir, ela mesma pode já ter visto a confirmação.
  const botao = page.getByRole("button", { name: "Já confirmei" });
  if (await botao.isVisible()) await botao.click();
  await expect(page.getByText("Confirme seu e-mail")).toHaveCount(0);
}

export async function contaConfirmada(page: Page, email = novoEmail()) {
  await cadastrar(page, email);
  await confirmarEmail(page, email);
  return email;
}

// O `uid` de quem está na página, do que o Firebase guardou no navegador.
export function uidDe(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolver, recusar) => {
        const pedido = indexedDB.open("firebaseLocalStorageDb");
        pedido.onerror = () => recusar(pedido.error);
        pedido.onsuccess = () => {
          const banco = pedido.result;
          const leitura = banco
            .transaction("firebaseLocalStorage")
            .objectStore("firebaseLocalStorage")
            .getAll();
          leitura.onsuccess = () => {
            banco.close();
            // Pode haver outros registros (o tipo de persistência, por exemplo):
            // o do usuário é o que tem `uid`.
            const usuario = (leitura.result as { value?: { uid?: string } }[]).find(
              (registro) => typeof registro.value?.uid === "string",
            );
            if (usuario) resolver(usuario.value!.uid!);
            else recusar(new Error("Ninguém conectado nesta página."));
          };
          leitura.onerror = () => recusar(leitura.error);
        };
      }),
  );
}

// O registro do trabalho na nuvem, lido por fora das regras (o simulador aceita
// `owner`): só os campos que a lista usa, sem o conteúdo.
export async function naNuvem(uid: string, id: string) {
  const resposta = await fetch(
    `${SIMULADOR_BANCO}/v1/projects/${PROJETO}/databases/(default)/documents/users/${uid}/documents/${id}`,
    { headers: { Authorization: "Bearer owner" } },
  );
  if (resposta.status === 404) return null;
  const { fields } = (await resposta.json()) as {
    fields: { revisao: { integerValue: string }; titulo: { stringValue: string } };
  };
  return { revisao: Number(fields.revisao.integerValue), titulo: fields.titulo.stringValue };
}

export async function novoTrabalho(page: Page, { navegar = true } = {}) {
  if (navegar) await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  await expect(page.locator(".ProseMirror")).toBeVisible();
  return new URL(page.url()).pathname.split("/").pop()!;
}

export async function escrever(page: Page, texto: string) {
  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(texto);
}

export const nuvem = (page: Page) => page.getByRole("banner").locator("[data-nuvem]");
