import { expect, test } from "@playwright/test";

import { abrirDocumento, tresSecoes } from "./apoio";

// Abrir um trabalho não é editar: nada é gravado. O editor aplicava uma
// transação ao montar, sem mudar o texto, e o autosave regravava o trabalho; com
// a nuvem, cada abertura virava uma subida (achado no passo 9.7.3).
test("abrir um trabalho e não mexer não grava nada", async ({ page }) => {
  const documento = tresSecoes();
  await abrirDocumento(page, documento);
  const gravadoEm = () =>
    page.evaluate(
      (id) =>
        new Promise<number>((resolver, recusar) => {
          const pedido = indexedDB.open("aura");
          pedido.onerror = () => recusar(pedido.error);
          pedido.onsuccess = () => {
            const banco = pedido.result;
            const leitura = banco.transaction("documentos").objectStore("documentos").get(id);
            leitura.onsuccess = () => {
              banco.close();
              resolver((leitura.result.atualizadoEm as Date).getTime());
            };
          };
        }),
      documento.id,
    );
  const antes = await gravadoEm();
  // Mais que os 4 s do autosave.
  await page.waitForTimeout(5500);
  expect(await gravadoEm()).toBe(antes);
  await expect(page.getByRole("banner").getByRole("status")).toHaveText("Salvo");
});
