import { expect, test } from "@playwright/test";

import {
  cadastrar,
  confirmarEmail,
  contaConfirmada,
  entrar,
  escrever,
  naNuvem,
  novoEmail,
  novoTrabalho,
  nuvem,
  SIMULADOR_BANCO,
  uidDe,
} from "./apoio";

// Passo 9.7.2 — a sincronização ligada no app, contra o simulador: o Firestore,
// a compressão e as regras rodando no navegador de verdade.

test("sobe, e o outro computador abre o trabalho", async ({ browser, page }) => {
  const email = await contaConfirmada(page);
  const uid = await uidDe(page);
  const id = await novoTrabalho(page);
  await escrever(page, "Texto que vai para a nuvem.");
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 20_000 });
  await expect.poll(async () => (await naNuvem(uid, id))?.revisao).toBeGreaterThanOrEqual(1);
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  // Com a nuvem, a faixa "só neste navegador" deixaria de ser verdade.
  await expect(page.getByText("só neste navegador")).toHaveCount(0);

  const outro = await browser.newContext();
  const pagina = await outro.newPage();
  await entrar(pagina, email);
  await pagina.goto(`/documento/${id}`);
  await expect(pagina.locator(".ProseMirror")).toContainText("Texto que vai para a nuvem.");
  await expect(nuvem(pagina)).toHaveAttribute("data-nuvem", "em-dia");
  await outro.close();
});

test("uma subida por minuto; ao sair do editor, sobe já, com a última tecla", async ({ page }) => {
  await contaConfirmada(page);
  const uid = await uidDe(page);
  const id = await novoTrabalho(page);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 20_000 });
  const primeira = (await naNuvem(uid, id))!.revisao;

  await escrever(page, " Segunda frase.");
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Salvo", {
    timeout: 10_000,
  });
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "pendente");
  expect((await naNuvem(uid, id))!.revisao).toBe(primeira);

  await escrever(page, " Última tecla.");
  await page.getByRole("link", { name: "Voltar aos documentos" }).click();
  await page.waitForURL("/documentos");
  await expect.poll(async () => (await naNuvem(uid, id))!.revisao).toBeGreaterThan(primeira);

  // Aberto de novo, em dia, com a última tecla: o que está na nuvem é isto.
  await page.goto(`/documento/${id}`);
  await expect(page.locator(".ProseMirror")).toContainText("Última tecla.");
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia");
});

test("sem rede: diz que está só no navegador, e sobe quando a rede volta", async ({
  context,
  page,
}) => {
  // O relógio da página anda sozinho, e o teste o adianta para não esperar o
  // minuto entre uma subida e outra.
  await page.clock.install();
  await contaConfirmada(page);
  const uid = await uidDe(page);
  // Aberto com rede: sem ela, nem a página do editor chega (o AURA não tem
  // service worker, de propósito).
  const id = await novoTrabalho(page);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 20_000 });
  const antes = (await naNuvem(uid, id))!.revisao;

  let vistos: string[] = [];
  await page.exposeFunction("anotar", (valor: string) => vistos.push(valor));
  await page.evaluate(() => {
    new MutationObserver(() => {
      const valor = document.querySelector("[data-nuvem]")?.getAttribute("data-nuvem");
      if (valor) (window as unknown as { anotar: (v: string) => void }).anotar(valor);
    }).observe(document.body, { attributes: true, subtree: true, childList: true });
  });
  await context.setOffline(true);
  await escrever(page, " Escrito sem rede.");
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Salvo", {
    timeout: 10_000,
  });
  // Daqui em diante, nada de "em dia" até a rede voltar.
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "pendente");
  vistos = [];
  await page.clock.fastForward("01:05");
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "sem-rede", { timeout: 60_000 });
  expect(vistos).not.toContain("em-dia");
  expect((await naNuvem(uid, id))!.revisao).toBe(antes);

  await context.setOffline(false);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 30_000 });
  expect((await naNuvem(uid, id))!.revisao).toBeGreaterThan(antes);
});

test("o que ficou sem subir sobe quando o AURA é aberto de novo, sem abrir o trabalho", async ({
  context,
  page,
}) => {
  await contaConfirmada(page);
  const uid = await uidDe(page);
  const id = await novoTrabalho(page);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 20_000 });
  const antes = (await naNuvem(uid, id))!.revisao;

  // Sem rede ao sair: a última frase fica só no navegador, marcada para subir.
  await context.setOffline(true);
  await escrever(page, " Ficou para depois.");
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Salvo", {
    timeout: 10_000,
  });
  await page.close();

  await context.setOffline(false);
  const outra = await context.newPage();
  await outra.goto("/documentos");
  await expect
    .poll(async () => (await naNuvem(uid, id))!.revisao, { timeout: 30_000 })
    .toBeGreaterThan(antes);
});

test("cota esgotada: aparece na tela, e nunca vira em dia", async ({ page }) => {
  await contaConfirmada(page);
  const uid = await uidDe(page);
  // O simulador não tem cota: a recusa é a do Firestore de verdade, imitada.
  await page.route(`${SIMULADOR_BANCO}/**:commit*`, (rota) =>
    // A consulta prévia do navegador (CORS) passa; só a gravação é recusada.
    rota.request().method() === "OPTIONS"
      ? rota.continue()
      : rota.fulfill({
          status: 429,
          // Com credenciais, o navegador exige a origem exata, e não `*`.
          headers: {
            "access-control-allow-origin": rota.request().headers().origin ?? "",
            "access-control-allow-credentials": "true",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            error: { code: 429, message: "Quota exceeded.", status: "RESOURCE_EXHAUSTED" },
          }),
        }),
  );
  const id = await novoTrabalho(page);
  await escrever(page, "Escrito sem cota.");
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "cota", { timeout: 60_000 });
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Salvo");
  expect(await naNuvem(uid, id)).toBeNull();
});

test("sem e-mail confirmado, nada vai à nuvem; confirmado, o que estava sobe", async ({ page }) => {
  const email = novoEmail();
  await cadastrar(page, email);
  const uid = await uidDe(page);
  // O cadastro já gravou o aceite dos termos (passo 9.9.4), e o SDK do
  // Firestore deixa abertos os canais (`/Listen/`, e o de gravação esperando
  // resposta), sem dado de trabalho. O que não pode haver é pedido que leve
  // um trabalho: toda gravação ou leitura dele cita `users/{uid}/documents`.
  const pedidos: string[] = [];
  page.on("request", (pedido) => {
    const url = pedido.url();
    if (!url.startsWith(SIMULADOR_BANCO)) return;
    // Todo caminho do Firestore começa por `.../documents/`: o dos trabalhos é
    // `users/{uid}/documents`.
    const corpo = decodeURIComponent(`${url} ${pedido.postData() ?? ""}`);
    if (corpo.includes(`users/${uid}/documents`)) {
      pedidos.push(url);
    }
  });
  const id = await novoTrabalho(page);
  await escrever(page, "Antes de confirmar.");
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Salvo", {
    timeout: 10_000,
  });
  await expect(page.getByRole("banner").getByText("Só neste navegador")).toBeVisible();
  expect(pedidos).toEqual([]);

  // Confirmado no celular, e a página recarregada depois: o token guardado ainda
  // diz "não confirmado", e as regras o leem. Precisa ser renovado sozinho.
  await confirmarEmail(page, email);
  await page.goto(`/documento/${id}`);
  await expect(nuvem(page)).toHaveAttribute("data-nuvem", "em-dia", { timeout: 20_000 });
  expect(await naNuvem(uid, id)).not.toBeNull();
  // A prova de que o filtro acima enxerga uma subida: depois de confirmar, ela
  // aparece nele.
  expect(pedidos.length).toBeGreaterThan(0);
});
