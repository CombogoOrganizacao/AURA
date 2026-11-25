// Debounce genérico — atrasa a chamada de `fn` até se passarem `atrasoMs`
// sem nenhuma chamada nova. Cada chamada reinicia a contagem, então uma
// rajada de chamadas produz uma só, com os argumentos da última — é o
// mecanismo por trás do autosave (src/lib/useAutosave.ts): dez teclas
// digitadas em um segundo geram uma escrita só.
//
// Só `setTimeout`/`clearTimeout`, sem `window` — existem em Node também,
// por isso este arquivo pode ficar em `src/core` (ver CLAUDE.md).
export interface Debounced<Args extends unknown[]> {
  (...args: Args): void;
  // Descarta uma chamada pendente sem executar `fn`.
  cancelar(): void;
  // Executa já a chamada pendente, com os argumentos da última. Sem pendente,
  // não faz nada.
  descarregar(): void;
}

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  atrasoMs: number,
): Debounced<Args> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  let ultimos: Args | undefined;

  function executar() {
    const args = ultimos;
    temporizador = undefined;
    ultimos = undefined;
    if (args) fn(...args);
  }

  const chamada = ((...args: Args) => {
    if (temporizador !== undefined) {
      clearTimeout(temporizador);
    }
    ultimos = args;
    temporizador = setTimeout(executar, atrasoMs);
  }) as Debounced<Args>;

  chamada.cancelar = () => {
    if (temporizador !== undefined) {
      clearTimeout(temporizador);
      temporizador = undefined;
      ultimos = undefined;
    }
  };

  chamada.descarregar = () => {
    if (temporizador === undefined) return;
    clearTimeout(temporizador);
    executar();
  };

  return chamada;
}
