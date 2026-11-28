"use client";
// Passo 9.5. Sem a nuvem configurada, o formulário continua como na v1: campos
// reais e envio desabilitado, com o motivo escrito. Sem "Continuar com o Google":
// o login é só por e-mail e senha (docs/to-do-nuvem.md).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { MolduraAutenticacao } from "@/components/auth/MolduraAutenticacao";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Input } from "@/components/ui/Input";
import { mensagemDaConta } from "@/core/nuvem/conta";
import { contaFoiExcluida, esquecerContaExcluida } from "@/lib/meusDados";
import { useSessao } from "@/lib/sessao-provider";

export default function EntrarPage() {
  const router = useRouter();
  const { sessao, entrar } = useSessao();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [manterConectado, setManterConectado] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const local = sessao.situacao === "local";
  // A tela vem de "Excluir minha conta" (passo 9.9): diz que deu certo, uma vez.
  const [excluida] = useState(() => typeof window !== "undefined" && contaFoiExcluida());
  useEffect(() => esquecerContaExcluida(), []);

  const dentro = sessao.situacao === "dentro";
  useEffect(() => {
    if (dentro) router.replace("/documentos");
  }, [dentro, router]);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (local || enviando) return;
    setEnviando(true);
    setFalha(null);
    try {
      await entrar(email, senha, manterConectado);
    } catch (erro) {
      setFalha(mensagemDaConta(erro, "entrar"));
      setEnviando(false);
    }
  }

  return (
    <MolduraAutenticacao
      titulo="Entrar"
      subtitulo="Acesse seus trabalhos de qualquer computador."
      rodape={
        <>
          Ainda não tem conta?{" "}
          <Link href="/cadastrar" className="text-bordo-700 underline hover:text-bordo-800">
            Criar conta gratuita
          </Link>
        </>
      }
    >
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4">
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
        <Input
          label="Senha"
          type="password"
          name="senha"
          autoComplete="current-password"
          placeholder="Sua senha"
          value={senha}
          onChange={(evento) => setSenha(evento.target.value)}
          required
        />

        <Checkbox
          checked={manterConectado}
          onChange={(evento) => setManterConectado(evento.target.checked)}
          label="Manter conectado"
          description="Desmarque em computador compartilhado."
        />

        {excluida && (
          <Alert tone="success" title="Conta excluída">
            A conta e os trabalhos dela foram apagados, da nuvem e deste navegador.
          </Alert>
        )}
        {falha && <Alert tone="danger">{falha}</Alert>}
        {sessao.situacao === "indisponivel" && (
          <Alert tone="danger">A nuvem não abriu. Recarregue a página para tentar de novo.</Alert>
        )}

        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={enviando}
            disabled={local || sessao.situacao === "indisponivel"}
            aria-describedby={local ? "entrar-indisponivel" : undefined}
          >
            Entrar
          </Button>
          {local ? (
            <p id="entrar-indisponivel" className="text-center font-sans text-2xs text-subtle">
              O acesso por conta chega junto com a autenticação. Por enquanto, os trabalhos ficam
              salvos neste navegador.
            </p>
          ) : (
            <Link
              href="/recuperar"
              className="text-center font-sans text-xs text-bordo-700 underline hover:text-bordo-800"
            >
              Esqueci a senha
            </Link>
          )}
        </div>
      </form>
    </MolduraAutenticacao>
  );
}
