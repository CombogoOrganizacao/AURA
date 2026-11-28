import { linhasDasAlineas } from "../../document/elements/alineas";
import { numerarSecoes } from "../../document/numbering";
import type { Verificacao } from "../compliance";
import { blocosEmOrdem, localDoNo, textoInline } from "./percorrer";

// Pontuação das alíneas e subalíneas — NBR 6024 (Fase 10, passo 10.2.6).
// **Sem o PDF da norma** (`docs/auditoria-abnt.md`): as regras vêm dos guias
// das bibliotecas da UFSCar, conferidos em 28/11/2026, e entram como
// **aviso**; nenhum item da norma é citado por número (`CLAUDE.md`):
//
// - o trecho anterior às alíneas termina em dois-pontos;
// - o texto de cada alínea começa por letra minúscula e termina em
//   ponto e vírgula, e o da última em ponto;
// - a alínea que abre subalíneas termina em dois-pontos;
// - a subalínea, como a alínea: minúscula no começo, ponto e vírgula no fim
//   (ponto, se for a última linha do bloco).
//
// A conferência não corrige nada: aponta a linha, e o aluno decide. A
// maiúscula no começo pode ser nome próprio ou sigla: a sigla (a primeira
// palavra toda em maiúsculas) não é apontada, e a mensagem lembra do nome
// próprio. A nota de rodapé conta zero caracteres (`textoInline`), então
// "termina em ;" vale mesmo com a nota depois do sinal.

const PRIMEIRA_PALAVRA = /^[\s"“'‘(]*([\p{L}\p{N}]+)/u;

function comecaComMaiuscula(texto: string): boolean {
  const palavra = PRIMEIRA_PALAVRA.exec(texto)?.[1];
  if (!palavra) return false;
  const primeira = palavra[0];
  if (primeira === primeira.toLocaleLowerCase("pt-BR")) return false;
  // Sigla (ABNT, UFSCar): começa em maiúscula e tem outra maiúscula.
  return !/\p{Lu}/u.test(palavra.slice(1));
}

export const alineasPontuacao: Verificacao = {
  regra: "alineas-pontuacao",
  verificar: ({ documento }) => {
    const numeros = numerarSecoes(documento.sections);
    const achados: ReturnType<Verificacao["verificar"]> = [];
    for (const bloco of blocosEmOrdem(documento)) {
      const ondeLegivel =
        bloco.onde.tipo === "secao"
          ? `na seção ${numeros.get(bloco.onde.id) ?? ""} ${bloco.titulo.trim()}`.trimEnd()
          : `em ${bloco.titulo.trim() || "um apêndice ou anexo"}`;
      bloco.content.forEach((no, indice) => {
        if (no.type !== "alineas") return;
        const aviso = (mensagem: string) =>
          achados.push({
            gravidade: "aviso",
            item: "NBR 6024",
            mensagem,
            local: localDoNo(bloco.onde, indice),
          });

        const anterior = bloco.content[indice - 1];
        if (anterior?.type === "paragraph") {
          const texto = textoInline(anterior.content).trimEnd();
          if (texto && !texto.endsWith(":")) {
            aviso(
              `O texto antes das alíneas ${ondeLegivel} não termina em dois-pontos. A NBR 6024 pede dois-pontos no trecho que as anuncia.`,
            );
          }
        }

        const linhas = linhasDasAlineas(no);
        let alineaAtual = "";
        let subalinea = 0;
        linhas.forEach((linha, posicao) => {
          if (linha.subalinea) subalinea++;
          else {
            alineaAtual = linha.marcador;
            subalinea = 0;
          }
          const texto = textoInline(linha.content).trim();
          if (!texto) return;
          const nome = linha.subalinea
            ? `A subalínea ${subalinea} da alínea ${alineaAtual}`
            : `A alínea ${linha.marcador}`;
          const abreSubalineas = !linha.subalinea && linhas[posicao + 1]?.subalinea === true;
          const ultima = posicao === linhas.length - 1;
          const esperado = abreSubalineas ? ":" : ultima ? "." : ";";

          if (comecaComMaiuscula(texto)) {
            aviso(
              `${nome} ${ondeLegivel} começa com maiúscula. Na NBR 6024 o texto da alínea começa por minúscula, a não ser que seja nome próprio.`,
            );
          }
          if (!texto.endsWith(esperado)) {
            const motivo = abreSubalineas
              ? "a alínea que abre subalíneas termina em dois-pontos"
              : ultima
                ? "a última termina em ponto"
                : "cada uma termina em ponto e vírgula";
            aviso(`${nome} ${ondeLegivel} não termina em "${esperado}". Na NBR 6024, ${motivo}.`);
          }
        });
      });
    }
    return achados;
  },
};
