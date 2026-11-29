import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { novaFigura, novaSecao, novoDocumento } from "../document/factory";
import type { Documento } from "../document/types";
import { gerarZipDosDados, idsDeImagensEmQualquerParte } from "./meusDados";

function comFiguras(): Documento {
  const documento = novoDocumento();
  const secao = novaSecao(0);
  secao.content = [{ ...novaFigura(), imagem: "no-corpo" }];
  const apendice = novaSecao(0);
  apendice.content = [{ ...novaFigura(), imagem: "no-apendice" }, { ...novaFigura() }];
  documento.sections = [secao];
  documento.apendices = [apendice];
  return documento;
}

describe("idsDeImagensEmQualquerParte", () => {
  it("acha as figuras do corpo e dos apêndices, e ignora a figura sem imagem", () => {
    expect(idsDeImagensEmQualquerParte(comFiguras()).sort()).toEqual(["no-apendice", "no-corpo"]);
  });
});

describe("gerarZipDosDados", () => {
  it("tem a conta, cada trabalho, as versões, as imagens e os presets", async () => {
    const documento = comFiguras();
    documento.metadados.titulo = "Meu TCC";
    const resumo = {
      id: "v1",
      criadoEm: new Date("2026-11-20T10:00:00Z"),
      nome: "Banca",
      automatica: false,
    };
    const bytes = await gerarZipDosDados({
      conta: {
        nome: "Marina",
        email: "marina@unicap.br",
        emailConfirmado: true,
        aceite: { versao: "2026-12-01", aceitoEm: new Date("2026-12-01T10:00:00Z") },
      },
      trabalhos: [
        {
          documento,
          versoes: [{ resumo, documento }],
          imagens: [
            {
              id: "no-corpo",
              documentoId: documento.id,
              formato: "png",
              largura: 1,
              altura: 1,
              bytes: new Uint8Array([7, 8, 9]),
            },
          ],
        },
      ],
      presets: [{ id: "p1", nome: "UNICAP", regras: {} }],
      geradoEm: new Date("2026-11-28T12:00:00Z"),
    });

    const zip = await JSZip.loadAsync(bytes);
    const texto = (caminho: string) => zip.file(caminho)!.async("string");
    expect(
      Object.keys(zip.files)
        .filter((nome) => !nome.endsWith("/"))
        .sort(),
    ).toEqual(
      [
        "LEIA-ME.txt",
        "conta.json",
        "presets.json",
        `trabalhos/${documento.id}/trabalho.json`,
        `trabalhos/${documento.id}/versoes/v1.json`,
        `trabalhos/${documento.id}/imagens/no-corpo.png`,
      ].sort(),
    );
    expect(JSON.parse(await texto("conta.json"))).toEqual({
      nome: "Marina",
      email: "marina@unicap.br",
      emailConfirmado: true,
      aceite: { versao: "2026-12-01", aceitoEm: "2026-12-01T10:00:00.000Z" },
      geradoEm: "2026-11-28T12:00:00.000Z",
    });
    expect(JSON.parse(await texto(`trabalhos/${documento.id}/trabalho.json`))).toEqual(documento);
    const versao = JSON.parse(await texto(`trabalhos/${documento.id}/versoes/v1.json`));
    expect(versao).toMatchObject({ id: "v1", nome: "Banca", criadoEm: "2026-11-20T10:00:00.000Z" });
    expect(versao.documento.metadados.titulo).toBe("Meu TCC");
    expect(
      await zip.file(`trabalhos/${documento.id}/imagens/no-corpo.png`)!.async("uint8array"),
    ).toEqual(new Uint8Array([7, 8, 9]));
    expect(JSON.parse(await texto("presets.json"))).toEqual([
      { id: "p1", nome: "UNICAP", regras: {} },
    ]);
    expect(await texto("LEIA-ME.txt")).toContain("trabalhos/<id>/trabalho.json");
  });
});
