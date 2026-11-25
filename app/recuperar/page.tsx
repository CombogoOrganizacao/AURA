"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";

import { MolduraAutenticacao } from "@/components/auth/MolduraAutenticacao";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { emailPareceValido, mensagemDaConta, recuperacaoFalhou } from "@/core/nuvem/conta";
import { useSessao } from "@/lib/sessao-provider";

// Passo 9.5. A resposta é a mesma com e sem conta no e-mail.
export default function RecuperarPage() {
  const { sessao, recuperarSenha } = useSessao();
  const [email, setEmail] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviada, setEnviada] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const local = sessao.situacao === "local";

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (local || enviando) return;
    setFalha(null);
    setEnviada(false);
    if (!emailPareceValido(email)) {
      setFalha("Confira o e-mail.");
      return;
    }
    setEnviando(true);
    try {
      await recuperarSenha(email);
      setEnviada(true);
    } catch (erro) {
      if (recuperacaoFalhou(erro)) setFalha(mensagemDaConta(erro, "recuperar"));
      else setEnviada(true);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <MolduraAutenticacao
      titulo="Recuperar a senha"
      subtitulo="Enviamos um link para você escolher outra."
      rodape={
        <Link href="/entrar" className="text-bordo-700 underline hover:text-bordo-800">
          Voltar para Entrar
        </Link>
      }
    >
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="flex flex-col gap-4">
        <Input
          label="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          placeholder="Ex.: marina.batista@unicap.br"
          value={email}
          onChange={(evento) => setEmail(evento.target.value)}
          required
        />
        {falha && <Alert tone="danger">{falha}</Alert>}
        {enviada && (
          <Alert tone="success">
            Se houver uma conta com esse e-mail, a mensagem chega em alguns minutos. Confira também
            a caixa de spam.
          </Alert>
        )}
        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={enviando}
            disabled={local || sessao.situacao === "indisponivel"}
            aria-describedby={local ? "recuperar-indisponivel" : undefined}
          >
            Enviar o link
          </Button>
          {local && (
            <p id="recuperar-indisponivel" className="text-center font-sans text-2xs text-subtle">
              O acesso por conta chega junto com a autenticação.
            </p>
          )}
        </div>
      </form>
    </MolduraAutenticacao>
  );
}
