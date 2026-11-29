import { numerarSecoes } from "../../document/numbering";
import type { Verificacao } from "../compliance";

// Seção que pula um nível — NBR 6024 (numeração progressiva). **Sem o PDF da
// norma** (`docs/auditoria-abnt.md`): pelos guias da UFSCar conferidos em
// 28/11/2026, a seção secundária é o indicativo da primária seguido do número
// que lhe for atribuído, e assim por diante; não existe "1.0.1". Entra como
// **aviso**, e nenhum item da norma é citado por número (`CLAUDE.md`).
//
// O editor deixa mudar o nível de qualquer seção, e a importação do Word traz
// o nível do estilo (Título 1 seguido de Título 3): a numeração sai "1.0.1",
// porque `numerarSecoes()` não inventa a seção que falta. Esta regra a aponta.
// Decisão da mantenedora, 29/11/2026. A primeira seção de nível maior que 1
// também é salto: o trabalho começa por uma primária.
export const saltoDeNivel: Verificacao = {
  regra: "salto-de-nivel",
  verificar: ({ documento }) => {
    const numeros = numerarSecoes(documento.sections);
    const emOrdem = [...documento.sections].sort((a, b) => a.ordem - b.ordem);
    return emOrdem.flatMap((secao, indice) => {
      const anterior = indice === 0 ? 0 : emOrdem[indice - 1].nivel;
      if (secao.nivel <= anterior + 1) return [];
      const nome = `${numeros.get(secao.id)} ${secao.titulo.trim()}`.trimEnd();
      const mensagem =
        indice === 0
          ? `A primeira seção, ${nome}, é de nível ${secao.nivel}: o texto começa por uma seção primária, e a numeração saiu com zeros. Mude o nível dela para 1, ou crie antes a seção que falta.`
          : `A seção ${nome} pula do nível ${anterior} para o ${secao.nivel}, e a numeração saiu com zero. Na NBR 6024 cada nível vem do anterior (1, 1.1, 1.1.1): mude o nível dela para ${anterior + 1}, ou crie antes a seção que falta.`;
      return [
        {
          gravidade: "aviso" as const,
          item: "NBR 6024",
          mensagem,
          local: { tipo: "bloco" as const, onde: { tipo: "secao" as const, id: secao.id } },
        },
      ];
    });
  },
};
