// Política de privacidade e termos de uso (passo 9.9.4, preparado em 29/11/2026
// sem os textos). O AURA **não escreve** esses textos: quem escreve e aprova é
// decisão da mantenedora (9.9.2). Aqui só a forma em que eles entram, e quando
// o usuário precisa aceitá-los.
//
// Os textos são dados, não HTML nem Markdown: título e parágrafos, que a tela
// desenha como texto (`TextoLegalView`), sem `innerHTML` (`CLAUDE.md`,
// "Segurança"). Enquanto `TERMOS_VIGENTES` (termosVigentes.ts) for `null`, nada
// disso aparece: nem a caixa no cadastro, nem as páginas, nem o pedido de aceite.

export interface SecaoLegal {
  titulo: string;
  paragrafos: string[];
}

export interface TextoLegal {
  titulo: string;
  secoes: SecaoLegal[];
}

export interface TermosVigentes {
  // Muda a cada alteração do texto, e quem aceitou a anterior aceita de novo.
  // Só letras, números, ponto e hífen (é o que a regra do Firestore guarda).
  versao: string;
  // "AAAA-MM-DD", mostrado no topo das duas páginas.
  vigenteDesde: string;
  privacidade: TextoLegal;
  termos: TextoLegal;
}

export interface Aceite {
  versao: string;
  // A data do servidor; `null` logo depois de gravar, antes de ela voltar.
  aceitoEm: Date | null;
}

// Sem termos vigentes, nada a aceitar. Com eles, aceita quem nunca aceitou e
// quem aceitou outra versão.
export function precisaAceitar(vigentes: TermosVigentes | null, aceite: Aceite | null): boolean {
  if (!vigentes) return false;
  return aceite?.versao !== vigentes.versao;
}

export const VERSAO_VALIDA = /^[A-Za-z0-9.-]{1,64}$/;

// O que torna os textos impublicáveis: versão fora da forma, data fora da
// forma, texto sem título ou sem parágrafo. Conferido no teste de
// `termosVigentes.ts`, para um texto mal colado falhar no CI, não no site.
export function errosDosTermos(termos: TermosVigentes): string[] {
  const erros: string[] = [];
  if (!VERSAO_VALIDA.test(termos.versao)) erros.push(`versão inválida: "${termos.versao}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(termos.vigenteDesde)) {
    erros.push(`data inválida: "${termos.vigenteDesde}"`);
  }
  for (const [nome, texto] of [
    ["privacidade", termos.privacidade],
    ["termos", termos.termos],
  ] as const) {
    if (!texto.titulo.trim()) erros.push(`${nome}: sem título`);
    if (texto.secoes.length === 0) erros.push(`${nome}: sem seções`);
    texto.secoes.forEach((secao, indice) => {
      if (!secao.titulo.trim()) erros.push(`${nome}, seção ${indice + 1}: sem título`);
      if (!secao.paragrafos.some((paragrafo) => paragrafo.trim())) {
        erros.push(`${nome}, seção ${indice + 1}: sem texto`);
      }
    });
  }
  return erros;
}

// "29 de novembro de 2026", para o topo das páginas.
export function dataPorExtenso(iso: string): string {
  const [ano, mes, dia] = iso.split("-").map(Number);
  const meses = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
  ];
  return `${dia} de ${meses[mes - 1]} de ${ano}`;
}
