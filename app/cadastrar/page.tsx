"use client";
// Passo 9.5. "Nível de estudo" da referência da skill não entrou: a v1 só oferece
// TCC (CLAUDE.md, "Escopo da v1").
//
// O aceite dos termos de uso e da política de privacidade saiu: os textos ainda
// não existem, e não se pede aceite do que não se pode ler. Volta no 9.9, com o
// texto da UNICAP, antes da abertura ao público.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { MolduraAutenticacao } from "@/components/auth/MolduraAutenticacao";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  conferirCadastro,
  mensagemDaConta,
  TAMANHO_MINIMO_SENHA,
  type DadosCadastro,
  type ErrosCadastro,
} from "@/core/nuvem/conta";
import { useSessao } from "@/lib/sessao-provider";

export default function CadastrarPage() {
  const router = useRouter();
  const { sessao, criar } = useSessao();
  const [dados, setDados] = useState<DadosCadastro>({
    nome: "",
    email: "",
    senha: "",
    confirmacao: "",
  });
  const [erros, setErros] = useState<ErrosCadastro>({});
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const local = sessao.situacao === "local";

  // Só depois de terminar de criar: o SDK avisa que entrou antes de o nome e a
  // mensagem de confirmação saírem.
  const pronto = sessao.situacao === "dentro" && !enviando;
  useEffect(() => {
    if (pronto) router.replace("/documentos");
  }, [pronto, router]);

  const campo = (nome: keyof DadosCadastro) => ({
    name: nome,
    value: dados[nome],
    error: erros[nome],
    "aria-invalid": erros[nome] ? true : undefined,
    onChange: (evento: { target: { value: string } }) => {
      const valor = evento.target.value;
      setDados((atual) => ({ ...atual, [nome]: valor }));
      setErros((atual) => ({ ...atual, [nome]: undefined }));
    },
    required: true,
  });

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (local || enviando) return;
    const achados = conferirCadastro(dados);
    setErros(achados);
    setFalha(null);
    if (Object.keys(achados).length > 0) return;

    setEnviando(true);
    try {
      await criar(dados.nome, dados.email, dados.senha);
    } catch (erro) {
      setFalha(mensagemDaConta(erro, "criar"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <MolduraAutenticacao
      titulo="Criar conta"
      subtitulo="Gratuita, sem limite de documentos e sem cartão de crédito."
      rodape={
        <>
          Já tem conta?{" "}
          <Link href="/entrar" className="text-bordo-700 underline hover:text-bordo-800">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="flex flex-col gap-4">
        <Input
          label="Nome completo"
          autoComplete="name"
          placeholder="Ex.: Marina Batista"
          {...campo("nome")}
        />
        <Input
          label="E-mail"
          type="email"
          autoComplete="username"
          placeholder="Ex.: marina.batista@unicap.br"
          hint="Você vai confirmar por uma mensagem enviada a ele."
          {...campo("email")}
        />
        <Input
          label="Senha"
          type="password"
          autoComplete="new-password"
          placeholder={`Mínimo de ${TAMANHO_MINIMO_SENHA} caracteres`}
          {...campo("senha")}
        />
        <Input
          label="Repita a senha"
          type="password"
          autoComplete="new-password"
          {...campo("confirmacao")}
        />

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
            aria-describedby={local ? "cadastrar-indisponivel" : undefined}
          >
            Criar conta
          </Button>
          {local && (
            <p id="cadastrar-indisponivel" className="text-center font-sans text-2xs text-subtle">
              O cadastro chega junto com a autenticação. Por enquanto, os trabalhos ficam salvos
              neste navegador.
            </p>
          )}
        </div>
      </form>
    </MolduraAutenticacao>
  );
}
