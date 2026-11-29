# src/lib/

Camada de integração com o navegador e o React: o provider que escolhe o
adaptador de persistência (`persistence-provider.tsx`; a interface e o
adaptador IndexedDB ficam em `src/core/persistence/`), os hooks de
autosave, conferência, versão automática e tela estreita, e `exportar.ts`,
que carrega as imagens e chama os exportadores de `src/core/export/` para
gerar o arquivo de download. O cliente de `/api/ai` entra aqui quando a IA
entrar.

Conta e nuvem (Fase 9), tudo só com o Firebase configurado: `firebase.ts`
(configuração e o banco da nuvem, carregados sob demanda), `conta.ts` (o
Firebase Auth atrás de uma interface), `sessao-provider.tsx` (`useSessao()`:
quem está usando), `armazenamento.ts` (o banco do navegador da conta, com a
sincronização por cima quando o e-mail está confirmado), `migracao.ts`
(trabalhos sem conta levados para a conta), `meusDados.ts` ("Baixar meus
dados" e "Excluir minha conta"), `termos.ts` (os termos em vigor e o aceite
de cada conta, passo 9.9.4; sem texto aprovado, nada aparece) e
`reduzirImagem.ts` (imagens grandes reduzidas ao entrar).

**Entra:** código que toca `window`, `localStorage`, IndexedDB, `fetch` ou
qualquer biblioteca de navegador, sempre atrás de uma interface que `src/core/`
e `src/components/` conhecem.
**Não entra:** regra de negócio (`src/core/`) ou JSX (`src/components/`).
