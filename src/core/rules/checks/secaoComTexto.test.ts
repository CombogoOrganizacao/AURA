import { describe, expect, it } from "vitest";

import { conferirCom } from "../__tests__/conferirCom";
import { secaoComTexto } from "./secaoComTexto";

// "Todas as seções devem conter um texto relacionado a elas" — NBR 6024, por
// fonte secundária (ver o cabeçalho de `secaoComTexto.ts`).
describe("secao-com-texto (NBR 6024, fonte secundária)", () => {
  it("conforme: nenhum achado", () => {
    expect(conferirCom(secaoComTexto)).toEqual([]);
  });

  it("a seção que só abre subseções: aviso, com o número e o título", () => {
    const achados = conferirCom(secaoComTexto, (d) => {
      const primeira = [...d.sections].sort((a, b) => a.ordem - b.ordem)[0];
      primeira.titulo = "Objetivos";
      primeira.content = [
        { type: "paragraph" },
        { type: "paragraph", content: [{ type: "text", text: "  " }] },
      ];
    });
    expect(achados).toHaveLength(1);
    expect(achados[0]).toMatchObject({
      regra: "secao-com-texto",
      gravidade: "aviso",
      item: "NBR 6024",
      local: { tipo: "bloco", onde: { tipo: "secao" } },
    });
    expect(achados[0].mensagem).toMatch(/^A seção 1 Objetivos não tem texto\./);
  });

  it("uma figura, uma tabela ou uma fórmula também contam como conteúdo", () => {
    const achados = conferirCom(secaoComTexto, (d) => {
      const primeira = [...d.sections].sort((a, b) => a.ordem - b.ordem)[0];
      primeira.content = [
        { type: "paragraph" },
        { type: "formula", texto: "E = mc^2" },
        { type: "paragraph" },
      ];
    });
    expect(achados).toEqual([]);
  });

  it("a seção sem título e sem nada (o documento novo) fica para corpo-presente", () => {
    const achados = conferirCom(secaoComTexto, (d) => {
      const primeira = [...d.sections].sort((a, b) => a.ordem - b.ordem)[0];
      primeira.titulo = "";
      primeira.content = [{ type: "paragraph" }];
    });
    expect(achados).toEqual([]);
  });
});
