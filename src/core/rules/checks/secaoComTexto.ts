import { numerarSecoes } from "../../document/numbering";
import { semVaziosNasPontas } from "../../document/vaziosNasPontas";
import type { Verificacao } from "../compliance";

// Toda seção com texto — NBR 6024 (numeração progressiva). **Sem o PDF da
// norma** (`docs/auditoria-abnt.md`): a regra vem de fontes secundárias que
// reproduzem o mesmo texto ("todas as seções devem conter um texto relacionado
// a elas"): os guias da Biblioteca Comunitária e da Biblioteca do campus
// Sorocaba da UFSCar, conferidos em 28/11/2026. Na norma é um "deve"; por não
// ter sido lida no original, entra como **aviso**, e nenhum item dela é citado
// por número (`CLAUDE.md`).
//
// O caso de sempre é a seção que só abre subseções: "4 OBJETIVOS" seguida
// direto de "4.1". "Em branco" é o critério da exportação (`semVaziosNasPontas`):
// o parágrafo vazio que o editor deixa para o cursor não conta como texto. A
// seção sem título e sem nada (a primeira de um documento novo) fica de fora:
// é o corpo vazio, que `corpo-presente` já aponta.
export const secaoComTexto: Verificacao = {
  regra: "secao-com-texto",
  verificar: ({ documento }) => {
    const numeros = numerarSecoes(documento.sections);
    return [...documento.sections]
      .sort((a, b) => a.ordem - b.ordem)
      .filter(
        (secao) => secao.titulo.trim() !== "" && semVaziosNasPontas(secao.content).length === 0,
      )
      .map((secao) => ({
        gravidade: "aviso" as const,
        item: "NBR 6024",
        mensagem: `A seção ${numeros.get(secao.id)} ${secao.titulo.trim()} não tem texto. A NBR 6024 pede um texto em toda seção, mesmo na que só abre subseções.`,
        local: { tipo: "bloco" as const, onde: { tipo: "secao" as const, id: secao.id } },
      }));
  },
};
