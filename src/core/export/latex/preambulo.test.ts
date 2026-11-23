import { describe, expect, it } from "vitest";

import { novoDocumento } from "../../document/factory";
import { preambulo } from "./preambulo";

// Fonte escolhida pelo aluno no `.tex` — a mesma família do `.docx`.

// Passo 8.8.2. Sem o \frenchspacing, o TeX dava espaço de fim de frase
// depois de toda abreviatura da chamada: "(Olin, 2003, p.  21)",
// "Grilli et al.  (1991)". O .docx sempre teve um espaço só.
describe("preâmbulo do .tex, espaço depois de ponto", () => {
  it("liga o \\frenchspacing, nas duas fontes", () => {
    for (const fonte of ["times", "arial"] as const) {
      const tex = preambulo({ ...novoDocumento().metadados, fonte });
      expect(tex).toMatch(/^\\frenchspacing$/m);
    }
  });
});

describe("preâmbulo do .tex, fonte do trabalho", () => {
  it("sem escolha: Times (newtxtext), como antes da caixa existir", () => {
    const tex = preambulo(novoDocumento().metadados);
    expect(tex).toContain("\\usepackage{newtxtext,newtxmath}");
    expect(tex).not.toContain("helvet");
  });

  it("Arial: Helvetica como fonte padrão do texto, sem escala", () => {
    const metadados = { ...novoDocumento().metadados, fonte: "arial" as const };
    const tex = preambulo(metadados);
    expect(tex).toContain("\\usepackage{helvet}");
    expect(tex).toContain("\\renewcommand{\\familydefault}{\\sfdefault}");
    // A Helvetica vem depois da newtxtext, que fica só para a matemática.
    expect(tex.indexOf("\\usepackage{helvet}")).toBeGreaterThan(
      tex.indexOf("\\usepackage{newtxtext,newtxmath}"),
    );
  });

  it("títulos e sumário seguem a fonte do texto (\\normalfont), nunca \\rmfamily", () => {
    const linhasDeComando = preambulo(novoDocumento().metadados)
      .split("\n")
      .filter((linha) => !linha.trimStart().startsWith("%"));
    expect(linhasDeComando.filter((linha) => linha.includes("\\rmfamily"))).toEqual([]);
    expect(linhasDeComando).toContain("\\renewcommand{\\ABNTEXchapterfont}{\\normalfont\\bfseries}");
  });
});
