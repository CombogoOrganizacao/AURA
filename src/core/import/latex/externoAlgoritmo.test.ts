import { describe, expect, it } from "vitest";

import type { NoInline } from "../../document/types";
import { lerTex, type TexLido } from "./lerTex";

// Passo 8.3.2 — algoritmo e fonte de tabela num `.tex` de fora. Os trechos
// seguem o formato de dois modelos públicos do Overleaf, lidos em 23/11/2026
// (o template de Robótica original não estava disponível): o de tese da UFPel
// (`texufpel`, pseudocódigo dentro de `figure` com `\caption*{Fonte: …}`) e
// o da RBIE 2026 (`algorithm` dentro de um item de lista). Os modelos não
// entram no repositório; os trechos aqui são reescritos.

function ler(tex: string, chaves: string[] = []): TexLido {
  const resultado = lerTex(tex, { chavesDeReferencia: new Set(chaves) });
  if (!resultado.ok) throw new Error(resultado.erro.mensagem);
  return resultado.tex;
}

const corpo = (...linhas: string[]) =>
  [
    "\\documentclass{article}",
    "\\begin{document}",
    "\\section{S}",
    ...linhas,
    "\\end{document}",
  ].join("\n");

// O texto de um parágrafo, com as fórmulas inline entre cifrões.
function texto(no: unknown): string {
  const bloco = no as { type: string; content?: NoInline[] };
  expect(bloco.type).toBe("paragraph");
  return (bloco.content ?? [])
    .map((parte) =>
      parte.type === "formula_inline"
        ? `$${parte.texto}$`
        : parte.type === "text"
          ? parte.text
          : "",
    )
    .join("");
}

const mensagens = (lido: TexLido) => lido.avisos.map((aviso) => aviso.mensagem);

describe("algoritmo num .tex de fora (8.3.2)", () => {
  it("algorithmic dentro da figura: a figura fica com legenda e fonte, e as linhas vêm depois", () => {
    const lido = ler(
      corpo(
        "\\begin{figure}[htbp]",
        "  \\caption{Pseudocódigo do algoritmo}",
        "  \\label{fig:alg}",
        "  \\begin{algorithmic}[1]",
        "    \\Require grafo $G$, origem $s$",
        "    \\ForAll{$v \\in V$}",
        "      \\State $d[v] \\gets \\infty$",
        "    \\EndFor",
        "    \\State $Q \\gets V$ \\Comment{fila de prioridade}",
        "    \\While{$Q \\neq \\emptyset$}",
        "      \\If{$d[v] > d[u]$}",
        "        \\State $d[v] \\gets d[u]$",
        "      \\Else",
        "        \\State nada",
        "      \\EndIf",
        "    \\EndWhile",
        "    \\State \\Return $d$",
        "  \\end{algorithmic}",
        "  \\caption*{Fonte: Adaptado de Cormen (2022).}",
        "\\end{figure}",
      ),
    );
    const [figura, ...linhas] = lido.secoes[0].content;
    expect(figura).toMatchObject({
      type: "figura",
      legenda: "Pseudocódigo do algoritmo",
      fonte: "Adaptado de Cormen (2022).",
    });
    expect(linhas.map(texto)).toEqual([
      "Require: grafo $G$, origem $s$",
      "for all $v \\in V$ do",
      "$d[v] \\gets \\infty$",
      "end for",
      "$Q \\gets V$ ▷ fila de prioridade",
      "while $Q \\neq \\emptyset$ do",
      "if $d[v] > d[u]$ then",
      "$d[v] \\gets d[u]$",
      "else",
      "nada",
      "end if",
      "end while",
      "return $d$",
    ]);
    expect(mensagens(lido)).toContainEqual(expect.stringMatching(/^Algoritmo não tem equivalente/));
    // Nada de `\State` cru nem de "conteúdo não reconhecido".
    expect(linhas.map(texto).join(" ")).not.toMatch(
      /\\(State|Require|ForAll|EndFor|While|If|Else|Comment|Return)(?![a-zA-Z])/,
    );
    expect(mensagens(lido)).not.toContainEqual(expect.stringMatching(/^Conteúdo não reconhecido/));
  });

  it("algorithm flutuante: a legenda em negrito, depois uma linha por comando", () => {
    const lido = ler(
      corpo(
        "\\begin{algorithm}",
        "  \\caption{Algoritmo de soma}",
        "  \\label{alg:soma}",
        "  \\begin{algorithmic}[1]",
        "    \\Function{Soma}{$a, b$}",
        "      \\State $s \\gets a + b$",
        "      \\State \\Return \\Call{Arredonda}{$s$}",
        "    \\EndFunction",
        "  \\end{algorithmic}",
        "\\end{algorithm}",
      ),
    );
    const [legenda, ...linhas] = lido.secoes[0].content;
    expect(legenda).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "Algoritmo de soma", marks: [{ type: "negrito" }] }],
    });
    expect(linhas.map(texto)).toEqual([
      "function Soma($a, b$)",
      "$s \\gets a + b$",
      "return Arredonda($s$)",
      "end function",
    ]);
  });

  it("o algorithmic antigo, em caixa alta", () => {
    const lido = ler(
      corpo(
        "\\begin{algorithmic}",
        "\\REQUIRE $n \\geq 0$",
        "\\IF{$n = 0$}",
        "\\STATE $y \\gets 1$",
        "\\ENDIF",
        "\\RETURN $y$",
        "\\end{algorithmic}",
      ),
    );
    expect(lido.secoes[0].content.map(texto)).toEqual([
      "Require: $n \\geq 0$",
      "if $n = 0$ then",
      "$y \\gets 1$",
      "end if",
      "return $y$",
    ]);
  });

  it("algorithm dentro de um item de lista sai em parágrafos próprios, sem cortar o item", () => {
    const lido = ler(
      corpo(
        "\\begin{enumerate}",
        "  \\item Pseudocódigo. O Algoritmo~\\ref{alg:soma} ilustra.",
        "\\begin{algorithm}",
        "    \\caption{Algoritmo de soma}",
        "    \\begin{algorithmic}[1]",
        "        \\State $s \\gets a + b$",
        "    \\end{algorithmic}",
        "\\end{algorithm}",
        "  \\item Legenda e referência.",
        "\\end{enumerate}",
      ),
    );
    const textos = lido.secoes[0].content.map(texto);
    expect(textos[0]).toMatch(/^1\. Pseudocódigo\. O Algoritmo/);
    expect(textos.slice(1)).toEqual([
      "Algoritmo de soma",
      "$s \\gets a + b$",
      "2. Legenda e referência.",
    ]);
    expect(mensagens(lido)).not.toContainEqual(expect.stringMatching(/^Comando \\(begin|State)/));
  });

  it("algorithm sem algorithmic (algorithm2e): o corpo fica como texto, nada se perde", () => {
    const lido = ler(
      corpo(
        "\\begin{algorithm}",
        "  \\caption{Busca}",
        "  \\KwIn{lista}",
        "  retorna o primeiro\\;",
        "\\end{algorithm}",
      ),
    );
    const [legenda, resto] = lido.secoes[0].content;
    expect(texto(legenda)).toBe("Busca");
    expect(texto(resto)).toContain("\\KwIn{lista}");
    expect(texto(resto)).toContain("retorna o primeiro");
  });
});

describe("fonte de tabela e figura num .tex de fora (8.3.2)", () => {
  const tabela = (...depois: string[]) =>
    corpo(
      "\\begin{table}",
      "\\caption{Resultados}",
      "\\begin{tabular}{ll}",
      "Grupo & Total \\\\",
      "A & 10 \\\\",
      "\\end{tabular}",
      ...depois,
    );

  it("\\caption*{Fonte: …} dentro da tabela vira a fonte, sem o comando", () => {
    const lido = ler(tabela("\\caption*{Fonte: Elaborada pela autora (2030).}", "\\end{table}"));
    expect(lido.secoes[0].content).toHaveLength(1);
    expect(lido.secoes[0].content[0]).toMatchObject({
      type: "tabela",
      legenda: "Resultados",
      fonte: "Elaborada pela autora (2030).",
    });
  });

  it("\\caption* que não é fonte vira a legenda, se não há outra", () => {
    const lido = ler(
      corpo(
        "\\begin{figure}",
        "\\includegraphics{a.png}",
        "\\caption*{Mapa da região}",
        "\\end{figure}",
      ),
    );
    expect(lido.secoes[0].content[0]).toMatchObject({
      type: "figura",
      legenda: "Mapa da região",
      fonte: "",
    });
  });

  // O defeito visto no template de Robótica em 16/10/2026: "Fonte: Dados da
  // Pesquisa." saía em negrito e recuado, como parágrafo do texto.
  it("parágrafo \\textbf{Fonte: …} logo depois do \\end{table} vira a fonte da tabela", () => {
    const lido = ler(
      tabela("\\end{table}", "\\textbf{Fonte: Dados da Pesquisa.}", "", "O texto continua aqui."),
    );
    const [lida, seguinte] = lido.secoes[0].content;
    expect(lida).toMatchObject({ type: "tabela", fonte: "Dados da Pesquisa." });
    expect(texto(seguinte)).toBe("O texto continua aqui.");
    expect(lido.secoes[0].content).toHaveLength(2);
    expect(mensagens(lido)).toContainEqual(expect.stringMatching(/foi para a fonte dela/));
  });

  it("a tabela que já tem fonte não toma o parágrafo seguinte", () => {
    const lido = ler(
      tabela("\\caption*{Fonte: IBGE (2020).}", "\\end{table}", "Fonte: outra coisa, no texto."),
    );
    const [lida, seguinte] = lido.secoes[0].content;
    expect(lida).toMatchObject({ type: "tabela", fonte: "IBGE (2020)." });
    expect(texto(seguinte)).toBe("Fonte: outra coisa, no texto.");
  });

  it("parágrafo com Fonte: que não vem logo depois da tabela continua parágrafo", () => {
    const lido = ler(
      tabela("\\end{table}", "Um parágrafo no meio.", "", "Fonte: não é da tabela."),
    );
    expect(lido.secoes[0].content[0]).toMatchObject({ type: "tabela", fonte: "" });
    expect(lido.secoes[0].content.slice(1).map(texto)).toEqual([
      "Um parágrafo no meio.",
      "Fonte: não é da tabela.",
    ]);
  });
});
