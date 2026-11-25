import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Passo 9.5 — a conta, no simulador do Firebase. Cada teste usa um e-mail seu: os
// testes rodam ao mesmo tempo, no mesmo simulador.

const SENHA = "senha-de-teste-1";
const SIMULADOR = "http://127.0.0.1:9099";
let contador = 0;
const novoEmail = (nome = "aluno") =>
  `${nome}-${Date.now()}-${process.pid}-${contador++}@unicap.br`;

// O mesmo recorte de `e2e/acessibilidade.spec.ts`, e a mesma espera.
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
async function semTransicaoEmCurso(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((animacao) => animacao.effect?.getTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0);
}

// O que o token guardado no navegador diz do e-mail: é o que as regras do
// Firestore leem.
async function emailConfirmadoNoToken(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      new Promise<boolean>((resolver, recusar) => {
        const pedido = indexedDB.open("firebaseLocalStorageDb");
        pedido.onerror = () => recusar(pedido.error);
        pedido.onsuccess = () => {
          const banco = pedido.result;
          const leitura = banco
            .transaction("firebaseLocalStorage")
            .objectStore("firebaseLocalStorage")
            .getAll();
          leitura.onerror = () => recusar(leitura.error);
          leitura.onsuccess = () => {
            banco.close();
            const token = leitura.result[0].value.stsTokenManager.accessToken as string;
            const corpo = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
            resolver(JSON.parse(atob(corpo)).email_verified === true);
          };
        };
      }),
  );
}

async function cadastrar(page: Page, email: string, nome = "Marina Batista") {
  await page.goto("/cadastrar");
  await page.getByLabel("Nome completo").fill(nome);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByLabel("Repita a senha").fill(SENHA);
  await page.getByRole("button", { name: "Criar conta" }).click();
}

async function entrar(page: Page, email: string, senha = SENHA) {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: false }).first().fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
}

async function sair(page: Page) {
  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await page.waitForURL("/entrar");
}

// O que o Firebase mandaria por e-mail. A mensagem mais recente do tipo.
async function linkDoEmail(email: string, tipo: "VERIFY_EMAIL" | "PASSWORD_RESET") {
  const resposta = await fetch(`${SIMULADOR}/emulator/v1/projects/demo-aura/oobCodes`);
  const { oobCodes } = (await resposta.json()) as {
    oobCodes: { email: string; requestType: string; oobLink: string }[];
  };
  return oobCodes.filter((c) => c.email === email && c.requestType === tipo);
}

test("criar conta, confirmar o e-mail, sair e entrar de novo", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");

  const aviso = page.getByRole("status").filter({ hasText: "Confirme seu e-mail" });
  await expect(aviso).toContainText(email);
  // O nome aparece já na primeira tela, e não só depois de recarregar.
  await page.getByRole("button", { name: "Conta" }).click();
  await expect(page.getByRole("menu")).toContainText("Marina Batista");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Já confirmei" }).click();
  await expect(aviso).toContainText("O e-mail ainda não foi confirmado.");
  expect(await emailConfirmadoNoToken(page)).toBe(false);

  const [mensagem, ...outras] = await linkDoEmail(email, "VERIFY_EMAIL");
  expect(outras).toHaveLength(0);
  // Aberto em outro lugar, como no celular.
  expect((await fetch(mensagem.oobLink)).ok).toBe(true);
  await page.getByRole("button", { name: "Já confirmei" }).click();
  await expect(aviso).toHaveCount(0);
  await expect.poll(() => emailConfirmadoNoToken(page)).toBe(true);

  await page.getByRole("button", { name: "Conta" }).click();
  await expect(page.getByRole("menu")).toContainText("Marina Batista");
  await expect(page.getByRole("menu")).toContainText(email);
  await page.keyboard.press("Escape");

  await page.reload();
  await page.getByRole("button", { name: "Conta" }).click();
  await expect(page.getByRole("menu")).toContainText(email);
  await page.keyboard.press("Escape");

  await sair(page);
  await entrar(page, email);
  await page.waitForURL("/documentos");
  await expect(aviso).toHaveCount(0);
});

test("reenviar a confirmação manda outra mensagem", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");
  await page.getByRole("button", { name: "Enviar de novo" }).click();
  await expect(page.getByText("Enviamos de novo.")).toBeVisible();
  expect(await linkDoEmail(email, "VERIFY_EMAIL")).toHaveLength(2);
});

test("senha errada e conta que não existe dão a mesma resposta", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");
  await sair(page);

  const respostas: string[] = [];
  for (const [quem, senha] of [
    [email, "senha-errada-1"],
    [novoEmail("ninguem"), SENHA],
  ]) {
    await entrar(page, quem, senha);
    const falha = page.getByRole("status").filter({ hasText: "incorretos" });
    await expect(falha).toBeVisible();
    respostas.push((await falha.textContent())!);
    await expect(page).toHaveURL(/\/entrar$/);
  }
  expect(respostas).toEqual(["E-mail ou senha incorretos.", "E-mail ou senha incorretos."]);
});

test("cadastro com e-mail já usado não entra na conta nem diz que ela existe", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");
  await sair(page);

  await cadastrar(page, email, "Outra Pessoa");
  await expect(page.getByText(/Não foi possível criar a conta com esses dados/)).toBeVisible();
  await expect(page).toHaveURL(/\/cadastrar$/);
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Conta" }).click();
  await expect(page.getByRole("menuitem", { name: "Entrar" })).toBeVisible();
});

test("o cadastro aponta o que falta, e nada é enviado", async ({ page }) => {
  let pedidos = 0;
  page.on("request", (r) => {
    if (r.url().startsWith(SIMULADOR)) pedidos++;
  });
  await page.goto("/cadastrar");
  await page.getByLabel("E-mail").fill("marina");
  await page.getByLabel("Senha", { exact: false }).first().fill("curta");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText("Escreva seu nome.")).toBeVisible();
  await expect(page.getByText("Confira o e-mail.")).toBeVisible();
  await expect(page.getByText("Use ao menos 8 caracteres.")).toBeVisible();

  await page.getByLabel("Nome completo").fill("Marina");
  await page.getByLabel("E-mail").fill(novoEmail());
  await page.getByLabel("Senha", { exact: false }).first().fill(SENHA);
  await page.getByLabel("Repita a senha").fill("outra-senha-1");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText("As senhas não são iguais.")).toBeVisible();
  expect(pedidos).toBe(0);
});

test("recuperar a senha: a mesma resposta com e sem conta, e a nova senha vale", async ({
  page,
}) => {
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");
  await sair(page);

  for (const quem of [novoEmail("ninguem"), email]) {
    await page.goto("/entrar");
    await page.getByRole("link", { name: "Esqueci a senha" }).click();
    await page.waitForURL("/recuperar");
    await page.getByLabel("E-mail").fill(quem);
    await page.getByRole("button", { name: "Enviar o link" }).click();
    await expect(page.getByText("Se houver uma conta com esse e-mail")).toBeVisible();
  }

  const [mensagem] = await linkDoEmail(email, "PASSWORD_RESET");
  const nova = "outra-senha-2";
  expect((await fetch(`${mensagem.oobLink}&newPassword=${nova}`)).ok).toBe(true);
  await entrar(page, email, SENHA);
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();
  await entrar(page, email, nova);
  await page.waitForURL("/documentos");
});

test("sem rede: avisa e deixa tentar de novo", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");
  await sair(page);

  await page.route(`${SIMULADOR}/**`, (rota) => rota.abort());
  await entrar(page, email);
  await expect(page.getByText("Sem conexão.")).toBeVisible();
  await page.unroute(`${SIMULADOR}/**`);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("/documentos");
});

test("manter conectado: marcado, fica; desmarcado, acaba com o navegador", async ({ browser }) => {
  const email = novoEmail();
  const primeiro = await browser.newContext();
  const pagina = await primeiro.newPage();
  await cadastrar(pagina, email);
  await pagina.waitForURL("/documentos");
  await sair(pagina);

  for (const manter of [true, false]) {
    await pagina.goto("/entrar");
    const caixa = pagina.getByRole("checkbox", { name: /Manter conectado/ });
    if ((await caixa.isChecked()) !== manter) await pagina.getByText("Manter conectado").click();
    await pagina.getByLabel("E-mail").fill(email);
    await pagina.getByLabel("Senha", { exact: false }).first().fill(SENHA);
    await pagina.getByRole("button", { name: "Entrar" }).click();
    await pagina.waitForURL("/documentos");

    // Fechar e abrir: uma aba nova não herda o `sessionStorage`.
    const outra = await primeiro.newPage();
    await outra.goto("/documentos");
    await outra.getByRole("button", { name: "Conta" }).click();
    await expect(outra.getByRole("menuitem", { name: manter ? "Sair" : "Entrar" })).toBeVisible();
    await outra.close();
    await sair(pagina);
  }
  await primeiro.close();
});

test("quem já entrou não vê de novo Entrar nem Criar conta", async ({ page }) => {
  await cadastrar(page, novoEmail());
  await page.waitForURL("/documentos");
  for (const rota of ["/entrar", "/cadastrar"]) {
    await page.goto(rota);
    await page.waitForURL("/documentos");
  }
});

test("sair numa aba vale para as outras", async ({ context }) => {
  const a = await context.newPage();
  await cadastrar(a, novoEmail());
  await a.waitForURL("/documentos");
  const b = await context.newPage();
  await b.goto("/documentos");
  await b.getByRole("button", { name: "Conta" }).click();
  await expect(b.getByRole("menuitem", { name: "Sair" })).toBeVisible();

  await sair(a);
  await expect(b.getByRole("menuitem", { name: "Entrar" })).toBeVisible({ timeout: 15_000 });
});

test("a senha e o e-mail não vão para o endereço nem para o console", async ({ page }) => {
  const registros: string[] = [];
  page.on("console", (mensagem) => registros.push(mensagem.text()));
  page.on("framenavigated", (quadro) => registros.push(quadro.url()));
  const email = novoEmail();
  await cadastrar(page, email);
  await page.waitForURL("/documentos");
  await sair(page);
  await entrar(page, email, "senha-errada-9");
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();

  expect(registros.filter((r) => r.includes(SENHA) || r.includes("senha-errada-9"))).toEqual([]);
  expect(registros.filter((r) => r.includes(encodeURIComponent(email)))).toEqual([]);
});

test("acessibilidade das telas de conta", async ({ page }) => {
  for (const rota of ["/entrar", "/cadastrar", "/recuperar"]) {
    await page.goto(rota);
    await expect(page.getByRole("button", { name: /Entrar|Criar conta|Enviar/ })).toBeEnabled();
    await semTransicaoEmCurso(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
      violations.map((v) => v.id),
      rota,
    ).toEqual([]);
  }
  await cadastrar(page, novoEmail());
  await page.waitForURL("/documentos");
  await expect(page.getByText("Confirme seu e-mail")).toBeVisible();
  await page.getByRole("button", { name: "Conta" }).click();
  await semTransicaoEmCurso(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test("só o simulador é chamado: nada vai para o Firebase de verdade", async ({ page }) => {
  const fora: string[] = [];
  page.on("request", (r) => {
    const { hostname } = new URL(r.url());
    if (!["localhost", "127.0.0.1", ""].includes(hostname)) fora.push(r.url());
  });
  await cadastrar(page, novoEmail());
  await page.waitForURL("/documentos");
  await sair(page);
  expect(fora).toEqual([]);
});

test("a nuvem não abriu: avisa, e o AURA local continua", async ({ page }) => {
  // O pedaço do SDK não chega.
  await page.route("**/_next/static/chunks/**", async (rota) => {
    const resposta = await rota.fetch();
    if ((await resposta.text()).includes("identitytoolkit.googleapis.com")) await rota.abort();
    else await rota.fulfill({ response: resposta });
  });
  await page.goto("/entrar");
  await expect(page.getByText("A nuvem não abriu.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar" })).toBeDisabled();

  // Com a página parada: um pedaço a caminho, ao trocar de página, perde a resposta.
  await page.waitForLoadState("networkidle");
  await page.goto("/documentos");
  await page.getByRole("button", { name: "Novo documento" }).click();
  await page.waitForURL(/\/documento\//);
  await expect(page.locator(".ProseMirror")).toBeVisible();
});
