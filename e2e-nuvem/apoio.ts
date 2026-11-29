import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { novoDocumento } from "../src/core/document/factory";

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
  // O aceite da política e dos termos de teste (passo 9.9.4). Pelo teclado: o
  // `<input>` do `Checkbox` é `sr-only` (ver `e2e/referencias.spec.ts`).
  await page.getByRole("checkbox", { name: /Li e aceito/ }).press("Space");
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

// Com a conta obrigatória (9.9.3), não se cria mais trabalho sem conta pela
// tela. Os de antes dela (de quem usava o AURA sem conta) ficam no banco `aura`
// do navegador, e é assim que o teste os põe lá. Devolve o id.
export async function semearSemConta(page: Page, titulo: string, texto: string) {
  const documento = novoDocumento();
  documento.metadados.titulo = titulo;
  documento.sections = [
    {
      id: "s1",
      ordem: 0,
      nivel: 1,
      titulo: "",
      content: [{ type: "paragraph", content: [{ type: "text", text: texto }] }],
    },
  ];
  // A página inicial abre o banco sem conta, na versão certa.
  await page.goto("/");
  await page.evaluate(
    (doc) =>
      new Promise<void>((resolver, recusar) => {
        const tentar = () => {
          const pedido = indexedDB.open("aura");
          pedido.onerror = () => recusar(pedido.error);
          pedido.onsuccess = () => {
            const banco = pedido.result;
            if (!banco.objectStoreNames.contains("documentos")) {
              banco.close();
              setTimeout(tentar, 100);
              return;
            }
            const transacao = banco.transaction("documentos", "readwrite");
            transacao
              .objectStore("documentos")
              .put({ id: doc.id, documento: doc, atualizadoEm: new Date() });
            transacao.oncomplete = () => {
              banco.close();
              resolver();
            };
            transacao.onerror = () => recusar(transacao.error);
          };
        };
        tentar();
      }),
    documento,
  );
  return documento.id;
}

// Alguém, sem conta, mudou a cópia daqui (o AURA de antes da conta obrigatória).
export function mudarSemConta(page: Page, id: string, titulo: string) {
  return page.evaluate(
    ({ idDoc, novoTitulo }) =>
      new Promise<void>((resolver, recusar) => {
        const pedido = indexedDB.open("aura");
        pedido.onerror = () => recusar(pedido.error);
        pedido.onsuccess = () => {
          const banco = pedido.result;
          const transacao = banco.transaction("documentos", "readwrite");
          const loja = transacao.objectStore("documentos");
          const leitura = loja.get(idDoc);
          leitura.onsuccess = () => {
            const registro = leitura.result;
            registro.documento.metadados.titulo = novoTitulo;
            registro.atualizadoEm = new Date(Date.now() + 60_000);
            loja.put(registro);
          };
          transacao.oncomplete = () => {
            banco.close();
            resolver();
          };
          transacao.onerror = () => recusar(transacao.error);
        };
      }),
    { idDoc: id, novoTitulo: titulo },
  );
}

// Os ids que estão no banco sem conta deste navegador.
export function idsSemConta(page: Page): Promise<string[]> {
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
