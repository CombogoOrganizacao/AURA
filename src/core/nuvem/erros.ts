// Falhas da nuvem, com o que a tela precisa saber (passo 9.4). Nenhuma delas é
// "salvo": quem chama mantém o trabalho local e tenta de novo, ou pergunta.

export type CodigoErroNuvem =
  // Sem rede, ou o serviço não respondeu. Tentar depois resolve.
  | "sem-rede"
  // A cota gratuita do dia acabou. Volta no dia seguinte.
  | "cota"
  // Sessão vencida, e-mail não confirmado ou dado recusado pelas regras.
  | "sem-acesso"
  // Outro computador gravou depois da cópia de que este partiu.
  | "conflito"
  | "desconhecido";

const MENSAGENS: Record<CodigoErroNuvem, string> = {
  "sem-rede": "Sem conexão com a nuvem. O trabalho continua salvo neste navegador.",
  cota: "A nuvem atingiu o limite de hoje. O trabalho continua salvo neste navegador.",
  "sem-acesso": "A nuvem recusou o acesso. Entre de novo e confira se o e-mail foi confirmado.",
  conflito: "Este trabalho foi alterado em outro computador.",
  desconhecido: "A nuvem não respondeu como devia. O trabalho continua salvo neste navegador.",
};

export class ErroNuvem extends Error {
  constructor(
    readonly codigo: CodigoErroNuvem,
    opcoes?: ErrorOptions,
  ) {
    super(MENSAGENS[codigo], opcoes);
    this.name = "ErroNuvem";
  }
}

const CODIGOS: Record<string, CodigoErroNuvem> = {
  unavailable: "sem-rede",
  "deadline-exceeded": "sem-rede",
  cancelled: "sem-rede",
  "resource-exhausted": "cota",
  "permission-denied": "sem-acesso",
  unauthenticated: "sem-acesso",
  // Duas gravações disputando o mesmo registro além das tentativas do SDK.
  aborted: "conflito",
  "failed-precondition": "conflito",
};

// O SDK lança `FirebaseError`, com `code`. Lido pela forma, e não pela classe:
// cópias diferentes do SDK têm classes diferentes.
export function erroDaNuvem(causa: unknown): Error {
  if (causa instanceof Error && !("code" in causa)) return causa;
  const codigo =
    typeof causa === "object" && causa !== null && "code" in causa ? String(causa.code) : "";
  return new ErroNuvem(CODIGOS[codigo.replace(/^firestore\//, "")] ?? "desconhecido", {
    cause: causa,
  });
}
