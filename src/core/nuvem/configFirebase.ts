// Configuração do Firebase (passo 9.1, docs/to-do-nuvem.md). Lógica pura: quem
// lê o ambiente é `src/lib/firebase.ts`.
//
// Os quatro valores identificam o projeto e vão para o navegador: não são
// segredo, e o que protege os dados são as regras do Firestore. Ficam no
// ambiente, e não no código, para testes e produção poderem usar projetos
// diferentes. O `measurementId` (Analytics) fica de fora: o AURA não o usa.

export interface ConfigFirebase {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export type VariaveisFirebase = { [campo in keyof ConfigFirebase]: string | undefined };

export type LeituraConfigFirebase =
  | { situacao: "configurado"; config: ConfigFirebase }
  // Nenhuma variável: o app roda só local.
  | { situacao: "ausente" }
  // Algumas sim, outras não. É erro de configuração: seguir em silêncio no
  // modo local faria o usuário achar que o trabalho está na nuvem.
  | { situacao: "incompleto"; faltam: (keyof ConfigFirebase)[] };

// O simulador só com projeto fictício (`demo-`, que o próprio Firebase reserva
// para isso): a variável esquecida em produção não desvia os dados de ninguém.
export function usaSimulador(leitura: LeituraConfigFirebase, variavel: string | undefined) {
  return (
    variavel === "1" &&
    leitura.situacao === "configurado" &&
    leitura.config.projectId.startsWith("demo-")
  );
}

const CAMPOS = ["apiKey", "authDomain", "projectId", "appId"] as const;

export function lerConfigFirebase(variaveis: VariaveisFirebase): LeituraConfigFirebase {
  const valores = CAMPOS.map((campo) => [campo, variaveis[campo]?.trim() ?? ""] as const);
  const faltam = valores.filter(([, valor]) => valor === "").map(([campo]) => campo);

  if (faltam.length === CAMPOS.length) return { situacao: "ausente" };
  if (faltam.length > 0) return { situacao: "incompleto", faltam };
  return {
    situacao: "configurado",
    config: Object.fromEntries(valores) as unknown as ConfigFirebase,
  };
}
