import { describe, expect, it } from "vitest";

import type { Documento } from "../../document/types";
import {
  documentoComCincoNiveis,
  documentoCompleto,
  IMAGENS,
} from "../../export/latex/__fixtures__/documento";
import { gerarTex } from "../../export/latex/document";
import { lerTex } from "./lerTex";
import { montarReimportacao } from "./reimport";

// Relatório e documento da reimportação (passo 6.2.4): exportar, editar o
// `.tex` por fora e ver cada edição no lugar certo, e só ela
// (docs/latex-abntex.md §1.5).

function reimportar(atual: Documento | null, tex: string) {
  const lido = lerTex(tex, { chavesDeReferencia: new Set(["freire"]) });
  if (!lido.ok) throw new Error(lido.erro.mensagem);
  let proximo = 0;
  return montarReimportacao(atual, lido.tex, { gerarId: () => `novo-${++proximo}` });
}

describe("montarReimportacao", () => {
  const original = documentoCompleto();
  const tex = gerarTex(original, IMAGENS);

  it("arquivo sem edição: nada muda, e o documento é o mesmo", () => {
    const { documento, relatorio } = reimportar(original, tex);
    expect(relatorio.semMudancas).toBe(true);
    expect(relatorio.avisos).toEqual([]);
    expect(documento).toEqual(original);
    // O conteúdo salvo é mantido, não trocado por uma cópia lida.
    documento.sections.forEach((secao, indice) =>
      expect(secao.content).toBe(original.sections[indice].content),
    );
  });

  // Fase 10 (10.1.5): o ciclo com a quaternária e a quinária.
  it("com os cinco níveis, exportar e importar devolve o mesmo documento", () => {
    const cinco = documentoComCincoNiveis();
    const { documento, relatorio } = reimportar(cinco, gerarTex(cinco, IMAGENS));
    expect(relatorio.semMudancas).toBe(true);
    expect(relatorio.avisos).toEqual([]);
    expect(documento).toEqual(cinco);
  });

  it("o que o LaTeX perde sem ser edição não conta como mudança", () => {
    const comEspacos = documentoCompleto();
    comEspacos.sections[0].content.push({ type: "paragraph" });
    comEspacos.apendices[0].content = [
      { type: "paragraph", content: [{ type: "text", text: "Perguntas  aplicadas. " }] },
    ];
    const { relatorio, documento } = reimportar(comEspacos, gerarTex(comEspacos, IMAGENS));
    expect(relatorio.semMudancas).toBe(true);
    expect(documento).toEqual(comEspacos);
  });

  it("a edição de um parágrafo volta na seção certa, e só ela muda", () => {
    const editado = tex.replace("Perguntas aplicadas.", "Perguntas aplicadas e revisadas.");
    const { documento, relatorio } = reimportar(original, editado);
    expect(relatorio.apendices.alteradas).toEqual([
      { id: "ap1", titulo: "Questionário", mudancas: ["texto"] },
    ]);
    expect(relatorio.secoes).toEqual({ novas: [], removidas: [], alteradas: [] });
    expect(documento.apendices[0].content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Perguntas aplicadas e revisadas." }] },
    ]);
    documento.sections.forEach((secao, indice) =>
      expect(secao.content).toBe(original.sections[indice].content),
    );
  });

  it("figura e tabela de uma seção editada mantêm o id", () => {
    const editado = tex.replace("\\caption{Fluxo do processo}", "\\caption{Fluxo revisado}");
    const { documento, relatorio } = reimportar(original, editado);
    expect(relatorio.secoes.alteradas).toEqual([
      { id: "s-dev", titulo: "Desenvolvimento", mudancas: ["texto"] },
    ]);
    expect(documento.sections[2].content.map((no) => ("id" in no ? no.id : null))).toEqual([
      "f1",
      "f2",
      "t1",
    ]);
    expect(documento.sections[2].content[0]).toMatchObject({
      legenda: "Fluxo revisado",
      imagem: "img1",
    });
  });

  it("cada \\auracite volta como citação ligada à referência", () => {
    const editado = tex.replace("A educação é prática da liberdade", "A educação é libertadora");
    const { documento } = reimportar(original, editado);
    const citacoes = documento.sections[0].content.flatMap((no) =>
      no.type === "paragraph"
        ? (no.content ?? []).flatMap((item) =>
            item.type === "text"
              ? (item.marks ?? []).filter((marca) => marca.type === "citacao")
              : [],
          )
        : [],
    );
    expect(citacoes).toEqual([
      {
        type: "citacao",
        attrs: { refId: "freire", modo: "direta_curta", pagina: "35", apud: null },
      },
      { type: "citacao", attrs: { refId: "freire", modo: "indireta", pagina: null, apud: null } },
    ]);
  });

  // NBR 10520:2023 §7.1.5 e §7.1.6: o acréscimo vai no argumento opcional
  // (`grifo={nosso}`, `traducao={nossa}`) e volta igual, na marca e na longa.
  it("grifo nosso e tradução nossa vão ao .tex e voltam sem mudança", () => {
    const comAcrescimos = documentoCompleto();
    const paragrafo = comAcrescimos.sections[0].content[0];
    if (paragrafo.type !== "paragraph") throw new Error("fixture mudou");
    for (const no of paragrafo.content ?? []) {
      if (no.type !== "text") continue;
      for (const marca of no.marks ?? []) {
        if (marca.type === "citacao" && marca.attrs.modo === "direta_curta") {
          marca.attrs.grifoNosso = true;
        }
      }
    }
    const longa = comAcrescimos.sections[1].content[0];
    if (longa.type !== "citacao_longa") throw new Error("fixture mudou");
    longa.traducaoNossa = true;

    const exportado = gerarTex(comAcrescimos, IMAGENS);
    expect(exportado).toContain("modo={direta_curta}, pagina={35}, grifo={nosso}]");
    expect(exportado).toContain("(Freire, 1987, p. 35, grifo nosso)");
    expect(exportado).toContain("[pagina={181}, traducao={nossa}]");
    expect(exportado).toContain("(Freire, 1987, p. 181, tradução nossa)");

    const { documento, relatorio } = reimportar(comAcrescimos, exportado);
    expect(relatorio.semMudancas).toBe(true);
    expect(relatorio.avisos).toEqual([]);
    expect(documento).toEqual(comAcrescimos);

    // Apagar a chave no Overleaf tira o acréscimo.
    const semGrifo = reimportar(comAcrescimos, exportado.replace(", grifo={nosso}", ""));
    expect(semGrifo.relatorio.secoes.alteradas.map((secao) => secao.id)).toEqual(["s-intro"]);
  });

  // NBR 10520:2023 §6.1.4: `\auracitenarrativa` leva a ligação e imprime a
  // chamada; a reimportação reconstrói o nó, e a chamada editada à mão avisa.
  it("o autor na frase vai ao .tex e volta como o mesmo nó", () => {
    const comNarrativa = documentoCompleto();
    const paragrafo = comNarrativa.sections[0].content[0];
    if (paragrafo.type !== "paragraph") throw new Error("fixture mudou");
    paragrafo.content = [
      { type: "citacao_narrativa", refId: "freire", pagina: "68", grifoNosso: true },
      { type: "text", text: " afirma que ensinar exige risco." },
    ];

    const exportado = gerarTex(comNarrativa, IMAGENS);
    expect(exportado).toContain(
      "\\auracitenarrativa[pagina={68}, grifo={nosso}]{freire}{Freire (1987, p. 68, grifo nosso)}",
    );

    const { documento, relatorio } = reimportar(comNarrativa, exportado);
    expect(relatorio.semMudancas).toBe(true);
    expect(relatorio.avisos).toEqual([]);
    expect(documento).toEqual(comNarrativa);

    const editado = exportado.replace("{Freire (1987, p. 68, grifo nosso)}", "{Freire (1988)}");
    const { relatorio: comAviso } = reimportar(comNarrativa, editado);
    expect(comAviso.avisos.map((aviso) => aviso.mensagem)).toEqual([
      expect.stringContaining("“Freire (1987, p. 68, grifo nosso)”"),
    ]);
  });

  it("seção nova, removida, renomeada e movida vão para o relatório", () => {
    const inicioObj = tex.indexOf("% AURA-SECTION: s-obj");
    const inicioDev = tex.indexOf("% AURA-SECTION: s-dev");
    const fimDev = tex.indexOf("\\postextual");
    const secaoObj = tex.slice(inicioObj, inicioDev);
    const secaoDev = tex.slice(inicioDev, fimDev);
    // Tira s-intro, põe s-dev antes de s-obj, renomeia s-obj e cria uma nova.
    const editado =
      tex.slice(0, tex.indexOf("% AURA-SECTION: s-intro")) +
      secaoDev +
      secaoObj.replace("\\section{Objetivos \\& métodos}", "\\section{Objetivos}") +
      "\\section{Conclusão}\n\nTexto novo.\n\n" +
      tex.slice(fimDev);
    const { documento, relatorio } = reimportar(original, editado);
    expect(relatorio.secoes).toEqual({
      novas: [{ id: "novo-1", titulo: "Conclusão" }],
      removidas: [{ id: "s-intro", titulo: "Introdução" }],
      alteradas: [
        { id: "s-dev", titulo: "Desenvolvimento", mudancas: ["posicao"] },
        {
          id: "s-obj",
          titulo: "Objetivos",
          mudancas: ["titulo", "posicao"],
          tituloAntes: "Objetivos & métodos",
        },
      ],
    });
    expect(documento.sections.map((secao) => [secao.id, secao.ordem])).toEqual([
      ["s-dev", 0],
      ["s-obj", 1],
      ["novo-1", 2],
    ]);
  });

  it("metadado editado no bloco volta e entra no relatório", () => {
    const editado = tex
      .replace(
        "\\newcommand{\\auraresumo}{Resumo do trabalho, em um parágrafo só, sobre a ABNT e o LaTeX.}",
        "\\newcommand{\\auraresumo}{Resumo novo.}",
      )
      .replace(
        "\\newcommand{\\aurapalavraschave}{formatação; normas técnicas; LaTeX}",
        "\\newcommand{\\aurapalavraschave}{formatação; ABNT}",
      );
    const { documento, relatorio } = reimportar(original, editado);
    expect(relatorio.metadados).toEqual([
      {
        campo: "resumo",
        antes: "Resumo do trabalho, em um parágrafo só, sobre a ABNT e o LaTeX.",
        depois: "Resumo novo.",
      },
      {
        campo: "palavrasChave",
        antes: "formatação; normas técnicas; LaTeX",
        depois: "formatação; ABNT",
      },
    ]);
    expect(documento.metadados.resumo).toBe("Resumo novo.");
    expect(documento.metadados.palavrasChave).toEqual(["formatação", "ABNT"]);
    // O que não está no bloco continua: banca, abreviaturas, curso.
    expect(documento.metadados.bancaExaminadora).toEqual(original.metadados.bancaExaminadora);
    expect(documento.metadados.curso).toBe(original.metadados.curso);
  });

  it("opcional esvaziado no arquivo desliga sem apagar o texto guardado", () => {
    const editado = tex.replace(
      "\\newcommand{\\auradedicatoria}{A quem ensina.}",
      "\\newcommand{\\auradedicatoria}{}",
    );
    const { documento, relatorio } = reimportar(original, editado);
    expect(documento.metadados.dedicatoria).toEqual({ ativo: false, texto: "A quem ensina." });
    expect(relatorio.metadados).toEqual([
      { campo: "dedicatoria", antes: "A quem ensina.", depois: "" },
    ]);
  });

  it("figura de apêndice, que o .tex não exporta, volta como estava", () => {
    const comFigura = documentoCompleto();
    comFigura.apendices[0].content.push({
      type: "figura",
      id: "fa",
      legenda: "X",
      fonte: "Y",
      imagem: "img9",
    });
    const texComFigura = gerarTex(comFigura, IMAGENS);
    expect(reimportar(comFigura, texComFigura).relatorio.semMudancas).toBe(true);

    const editado = texComFigura.replace("Perguntas aplicadas.", "Perguntas novas.");
    const { documento } = reimportar(comFigura, editado);
    expect(documento.apendices[0].content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Perguntas novas." }] },
      { type: "figura", id: "fa", legenda: "X", fonte: "Y", imagem: "img9" },
    ]);
  });

  it("chamada editada à mão avisa que não tem efeito", () => {
    const { relatorio, documento } = reimportar(
      original,
      tex.replace("{ (Freire, 1987)}", "{ (FREIRE, 1987)}"),
    );
    expect(relatorio.avisos.map((aviso) => aviso.mensagem)).toEqual([
      "A chamada “(FREIRE, 1987)” no arquivo não é a que o AURA calcula (“(Freire, 1987)”). A chamada vem da referência: editá-la no arquivo não tem efeito.",
    ]);
    expect(relatorio.semMudancas).toBe(true);
    expect(documento).toEqual(original);
  });

  it("\\cite do aluno com chave conhecida muda a seção e avisa", () => {
    const editado = tex.replace("Perguntas aplicadas.", "O diálogo importa \\cite{freire}.");
    const { relatorio } = reimportar(original, editado);
    expect(relatorio.apendices.alteradas).toEqual([
      { id: "ap1", titulo: "Questionário", mudancas: ["texto"] },
    ]);
    expect(relatorio.avisos[0].mensagem).toMatch(/virou citação indireta/);
  });

  it("id desconhecido cria documento novo, com o id do arquivo", () => {
    const { documento, relatorio } = reimportar(null, tex);
    expect(relatorio.documentoNovo).toBe(true);
    expect(relatorio.semMudancas).toBe(false);
    expect(documento.id).toBe(original.id);
    expect(documento.sections.map((secao) => secao.id)).toEqual(["s-intro", "s-obj", "s-dev"]);
    expect(relatorio.secoes.novas.map((secao) => secao.id)).toEqual(["s-intro", "s-obj", "s-dev"]);
    expect(documento.metadados.titulo).toBe(original.metadados.titulo);
    // O .tex avulso não traz as referências: as citações ficam órfãs, e a
    // conferência aponta.
    expect(documento.references).toEqual([]);
  });

  it("seção que volta sem nenhum bloco ganha um parágrafo vazio", () => {
    const editado = tex.replace("Perguntas aplicadas.", "");
    const { documento } = reimportar(original, editado);
    expect(documento.apendices[0].content).toEqual([{ type: "paragraph" }]);
  });
});

describe("montarReimportacao de um .tex de fora (§1.6)", () => {
  const externo = [
    "\\documentclass{abntex2}",
    "\\titulo{Trabalho de fora}",
    "\\begin{document}",
    "\\textual",
    "\\chapter{Um}",
    "Texto.",
    "\\begin{figure}\\caption{Foto}\\includegraphics{img/foto.jpg}\\end{figure}",
    "\\end{document}",
  ].join("\n");

  it("sem destino, vira documento novo com id novo", () => {
    const { documento, relatorio } = reimportar(null, externo);
    expect(relatorio.documentoNovo).toBe(true);
    expect(documento.id).toBe("novo-1");
    expect(documento.metadados.titulo).toBe("Trabalho de fora");
    expect(documento.sections.map((secao) => secao.titulo)).toEqual(["Um"]);
  });

  it("sobre o trabalho aberto, tudo o que ele tinha sai e o do arquivo entra", () => {
    const { relatorio } = reimportar(documentoCompleto(), externo);
    expect(relatorio.secoes.removidas.map((secao) => secao.id)).toEqual([
      "s-intro",
      "s-obj",
      "s-dev",
    ]);
    expect(relatorio.secoes.novas.map((secao) => secao.titulo)).toEqual(["Um"]);
  });

  it("o resumo achado no meio do texto aparece no relatório, nos campos Resumo e Palavras-chave", () => {
    const comResumoNoCorpo = [
      "\\documentclass{article}",
      "\\usepackage[brazil]{babel}",
      "\\begin{document}",
      "\\section{Equipe}",
      "\\begin{abstract}",
      "Um sistema de monitoramento noturno.",
      "\\\\\\textbf{\\keyword{Palavras-chave:}} Visão Computacional; YOLO.",
      "\\end{abstract}",
      "\\end{document}",
    ].join("\n");
    const { documento, relatorio } = reimportar(null, comResumoNoCorpo);
    expect(documento.metadados.resumo).toBe("Um sistema de monitoramento noturno.");
    expect(documento.metadados.palavrasChave).toEqual(["Visão Computacional", "YOLO"]);
    expect(relatorio.metadados).toEqual([
      { campo: "resumo", antes: "", depois: "Um sistema de monitoramento noturno." },
      { campo: "palavrasChave", antes: "", depois: "Visão Computacional; YOLO" },
    ]);
    expect(relatorio.avisos.map((aviso) => aviso.mensagem)).toContain(
      "\\begin{abstract} no meio do texto: foi para os campos Resumo e Palavras-chave.",
    );
  });

  it("figura com imagem fora do .tex avulso entra sem imagem, com aviso", () => {
    const { documento, relatorio } = reimportar(null, externo);
    expect(documento.sections[0].content[1]).toMatchObject({
      type: "figura",
      legenda: "Foto",
      imagem: null,
    });
    expect(documento.sections[0].content[1]).not.toHaveProperty("caminho");
    expect(relatorio.avisos.map((aviso) => aviso.mensagem)).toContain(
      "A figura “Foto” entrou sem imagem: img/foto.jpg não vem no .tex avulso. Importe o .zip do projeto para trazê-la.",
    );
  });
});
