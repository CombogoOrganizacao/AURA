import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Passo 9.1. A CSP abriu o `connect-src` para o login e o banco do Firebase, e
// só para eles. Nenhum pedido sai: o Playwright responde no lugar do servidor,
// e a CSP decide antes disso.

const LIBERADAS = [
  "https://identitytoolkit.googleapis.com/v1/teste",
  "https://securetoken.googleapis.com/v1/teste",
  "https://firestore.googleapis.com/teste",
];
const BLOQUEADAS = [
  "https://example.com/teste",
  "https://generativelanguage.googleapis.com/v1/teste",
  "https://firebasestorage.googleapis.com/teste",
  "https://www.google-analytics.com/teste",
];

async function conecta(page: Page, url: string): Promise<boolean> {
  return page.evaluate(
    (alvo) =>
      fetch(alvo).then(
        () => true,
        () => false,
      ),
    url,
  );
}

test("connect-src: só o próprio site, o login e o banco do Firebase", async ({ page }) => {
  await page.route(/^https:\/\//, (rota) =>
    rota.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "ok" }),
  );
  await page.goto("/documentos");

  for (const url of LIBERADAS) expect(await conecta(page, url), url).toBe(true);
  // Gemini direto do navegador (CLAUDE.md, Segurança), Cloud Storage e
  // Analytics ficam bloqueados de propósito.
  for (const url of BLOQUEADAS) expect(await conecta(page, url), url).toBe(false);
});

test("cabeçalhos de segurança nas páginas", async ({ request }) => {
  const cabecalhos = (await request.get("/documentos")).headers();

  expect(cabecalhos["x-frame-options"]).toBe("DENY");
  expect(cabecalhos["x-content-type-options"]).toBe("nosniff");
  const csp = cabecalhos["content-security-policy"];
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  // Script e quadro de fora continuam proibidos: o login é só e-mail e senha.
  expect(csp).toMatch(/script-src 'self' 'unsafe-inline'( 'unsafe-eval')?;/);
  expect(csp).not.toContain("frame-src");
});
