"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { abrirConta, type Usuario } from "./conta";
import { configNuvem } from "./firebase";

// Quem está usando o AURA (passo 9.5).
//
// - `local`: a nuvem não está configurada neste AURA. Não há conta.
// - `abrindo`: ainda não se sabe.
// - `fora` / `dentro`: sem e com conta.
// - `indisponivel`: a nuvem devia funcionar e não abriu. Não é `fora`: quem tem
//   conta não pode ser tratado como quem não tem.
export type Sessao =
  | { situacao: "local" | "abrindo" | "fora" | "indisponivel" }
  | { situacao: "dentro"; usuario: Usuario };

export interface ContextoSessao {
  sessao: Sessao;
  entrar(email: string, senha: string, manterConectado: boolean): Promise<void>;
  // Devolve quem foi criado: o cadastro grava o aceite dos termos com o `uid`.
  criar(nome: string, email: string, senha: string): Promise<Usuario>;
  sair(): Promise<void>;
  recuperarSenha(email: string): Promise<void>;
  reenviarConfirmacao(): Promise<void>;
  // Devolve se o e-mail está confirmado.
  atualizar(): Promise<boolean>;
  // Confere a senha de novo (antes de excluir a conta).
  confirmarSenha(senha: string): Promise<void>;
}

const Contexto = createContext<ContextoSessao | null>(null);

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao>({
    situacao: configNuvem === "ausente" ? "local" : "abrindo",
  });

  const receber = useCallback((usuario: Usuario | null) => {
    setSessao(usuario ? { situacao: "dentro", usuario } : { situacao: "fora" });
  }, []);

  useEffect(() => {
    if (configNuvem === "ausente") return;
    let ativo = true;
    let parar: (() => void) | undefined;
    abrirConta().then(
      (conta) => {
        if (ativo) parar = conta.observar(receber);
      },
      (erro: unknown) => {
        console.error("A nuvem não abriu:", erro);
        if (ativo) setSessao({ situacao: "indisponivel" });
      },
    );
    return () => {
      ativo = false;
      parar?.();
    };
  }, [receber]);

  const valor = useMemo<ContextoSessao>(
    () => ({
      sessao,
      async entrar(email, senha, manterConectado) {
        receber(await (await abrirConta()).entrar(email, senha, manterConectado));
      },
      async criar(nome, email, senha) {
        // `receber` de novo: o aviso do SDK chega antes de o nome ser gravado.
        const usuario = await (await abrirConta()).criar(nome, email, senha);
        receber(usuario);
        return usuario;
      },
      async sair() {
        await (await abrirConta()).sair();
      },
      async recuperarSenha(email) {
        await (await abrirConta()).recuperarSenha(email);
      },
      async reenviarConfirmacao() {
        await (await abrirConta()).reenviarConfirmacao();
      },
      async atualizar() {
        const usuario = await (await abrirConta()).atualizar();
        receber(usuario);
        return usuario?.emailVerificado ?? false;
      },
      async confirmarSenha(senha) {
        await (await abrirConta()).confirmarSenha(senha);
      },
    }),
    [sessao, receber],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSessao(): ContextoSessao {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useSessao precisa ser usado dentro de <SessaoProvider>");
  return valor;
}
