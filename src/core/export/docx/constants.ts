import { LineRuleType, convertMillimetersToTwip } from "docx";

import type { FonteTrabalho } from "../../document/types";

// Constantes ABNT (NBR 14724, seção 5) — porte 1:1 de `poc/docx/gerar.js`
// (ver docs/aura-poc-exportador-docx.md e docs/porte-poc.md para o que ficou
// de fora deste porte). Valores conferidos na PoC; não reajustar um número
// aqui sem reconferir no Word (ver CLAUDE.md, "Verificação").
//
// OOXML mede posição e espaçamento em twips (1/20 de ponto = 1/1440 de
// polegada) e tamanho de fonte em meio-pontos (`size: 24` = 12pt) — por isso
// a conversão de cm pra twips abaixo, e por isso `tamanhoCorpo`/`tamanhoMenor`
// já saem em meio-pontos, não em pontos.
const cm = (centimetros: number) => convertMillimetersToTwip(centimetros * 10);

// Entrelinha em múltiplos de linha, com a regra **explícita** (passo 8.2.1):
// `line` em 240ºs de linha (240 = simples, 360 = 1,5) e `lineRule="auto"`.
//
// O `lineRule` é opcional no OOXML, e o Word lê a falta dele como "auto". O
// LibreOffice 24.2 lê como entrelinha FIXA: uma imagem inline num parágrafo
// com `line="240"` era cortada à altura de uma linha de texto, sobrando uma
// faixa por cima da legenda (conferido no LibreOffice 24.2.3 em 16/10/2026,
// reproduzindo a captura de uma usuária; a 26.8 já lia como "auto"). Escrever
// a regra tira a dúvida dos dois. Texto não muda: em "auto" e em "fixa" ele
// ocupa a mesma altura; quem aparece é a imagem e a fórmula de bloco.
//
// **Todo `spacing.line` do exportador passa por aqui.** Um teste varre o
// `.docx` gerado atrás de `w:line` sem `w:lineRule` (`entrelinha.test.ts`).
export function entrelinha(multiplo: number) {
  return { line: multiplo, lineRule: LineRuleType.AUTO };
}

export const ABNT = {
  margem: { top: cm(3), left: cm(3), bottom: cm(2), right: cm(2) },
  // Número da página a 2 cm da borda (distância do cabeçalho até o topo).
  distanciaCabecalho: cm(2),
  fonte: "Times New Roman",
  tamanhoCorpo: 24, // meio-pontos -> 12pt
  tamanhoMenor: 20, // meio-pontos -> 10pt
  espacamento15: 360, // 240 = simples; 360 = 1,5 linhas
  espacamento1: 240,
  // Espaço entre título e texto (passo 6.1.5). A NBR 14724:2024 §5.2.2 separa
  // a seção primária do texto que a sucede, e a subseção do texto que a
  // precede e que a sucede, "por um espaço de 1,5 entre as linhas". Leitura
  // decidida em 28/09/2026: uma linha em branco em entrelinha 1,5
  // (docs/latex-abntex.md §1.4). **18 pt (12 × 1,5) é a medida do AURA**, não
  // da norma: a linha em branco de verdade depende da métrica da fonte, e um
  // número fixo sai igual no `.docx` e no `.tex`.
  espacoTitulo: 360, // twips -> 18pt
  recuoParagrafo: cm(1.25),
  recuoCitacao: cm(4),
  // Recuo deslocado da nota de rodapé (passo 6.1.3c). A NBR 14724:2024 §5.2.1
  // manda alinhar a segunda linha "abaixo da primeira letra da primeira
  // palavra, de forma a destacar o expoente", mas não dá a medida: **4 mm é
  // convenção do AURA**, o bastante para um expoente de até três algarismos
  // em 10 pt caber antes da tabulação.
  recuoNota: cm(0.4),
  // Alíneas e subalíneas (Fase 10, passo 10.2.3). Os guias da NBR 6024 pedem
  // a alínea recuada em relação à margem e a segunda linha sob a primeira
  // letra do texto, sem dar a medida: **convenção do AURA**, a mesma da tela
  // e da prévia. A letra no recuo de parágrafo (1,25 cm) e o texto a 2 cm; o
  // travessão da subalínea sob o texto da alínea (2 cm) e o texto dela a
  // 2,5 cm.
  recuoAlinea: cm(2),
  recuoSubalinea: cm(2.5),
  paginaA4: { width: cm(21), height: cm(29.7) },
  larguraUtil: cm(16), // 21 - 3 (margem esquerda) - 2 (margem direita)
  // Altura máxima da imagem de uma figura (passo 6.1.2). **Convenção do AURA,
  // não da norma**: a mancha útil da A4 tem 24,7 cm (29,7 - 3 - 2), e 18 cm
  // deixam lugar, na mesma página, para a legenda acima e a fonte abaixo.
  alturaMaximaFigura: cm(18),
  // A NBR 14724:2024 §5.2 manda espaço simples em citação longa, notas,
  // referências, legendas e natureza do trabalho — e **não** lista o resumo.
  // A NBR 6028:2021 §3.2 fecha a questão do outro lado: "a apresentação
  // gráfica deve seguir o padrão do documento no qual está inserido", ou seja,
  // o 1,5 do corpo. Era escolha explícita por omissão das normas até
  // 18/09/2026; agora tem base nas duas. O `false` continua certo — a
  // constante fica porque virá preset de instituição que peça o contrário.
  resumoEspacoSimples: false,
} as const;

// Nome da família no Word para cada escolha de `Metadados.fonte`. Ausente é
// Times, o `ABNT.fonte` de sempre.
export const FONTES_DOCX: Record<FonteTrabalho, string> = {
  times: "Times New Roman",
  arial: "Arial",
};

export function fonteDocx(fonte: FonteTrabalho | undefined): string {
  return FONTES_DOCX[fonte ?? "times"];
}
