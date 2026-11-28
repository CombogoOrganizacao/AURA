"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { baixar } from "@/components/editor/baixarArquivo";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { mensagemDaConta } from "@/core/nuvem/conta";
import { blobDoZip } from "@/lib/exportar";
import { excluirTudo, juntarMeusDados } from "@/lib/meusDados";
import { usePersistencia, useSincronia } from "@/lib/persistence-provider";
import { useSessao } from "@/lib/sessao-provider";

// "Minha conta" (passo 9.9): os dados da conta, baixar tudo e excluir tudo.
export default function ContaPage() {
  const router = useRouter();
  const { sessao, confirmarSenha } = useSessao();
  const persistencia = usePersistencia();
  const sincronia = useSincronia();
  const [baixando, setBaixando] = useState(false);
  const [falhaBaixar, setFalhaBaixar] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [janela, setJanela] = useState(false);
  const [senha, setSenha] = useState("");
  const [falhaExcluir, setFalhaExcluir] = useState<string | null>(null);

  const fora = sessao.situacao === "fora";
  useEffect(() => {
    if (fora && !excluindo) router.replace("/entrar");
  }, [fora, excluindo, router]);

  if (sessao.situacao !== "dentro") {
    return (
      <div className="mx-auto w-full max-w-[720px] p-8">
        <h1 className="text-2xl">Minha conta</h1>
        <p className="mt-3 font-sans text-sm text-muted">
          {sessao.situacao === "local"
            ? "Este AURA funciona sem conta: os trabalhos ficam salvos neste navegador."
            : "Entre para ver a sua conta."}
        </p>
      </div>
    );
  }
  const { usuario } = sessao;

  async function baixarDados() {
    if (!persistencia) return;
    setBaixando(true);
    setFalhaBaixar(null);
    try {
      const zip = await juntarMeusDados(persistencia, {
        nome: usuario.nome,
        email: usuario.email,
        emailConfirmado: usuario.emailVerificado,
      });
      baixar(blobDoZip(zip), "meus-dados-aura.zip");
    } catch (erro) {
      console.error("Falha ao juntar os dados:", erro);
      setFalhaBaixar("Não foi possível juntar os dados agora. Tente de novo.");
    } finally {
      setBaixando(false);
    }
  }

  async function excluir(evento: FormEvent) {
    evento.preventDefault();
    setExcluindo(true);
    setFalhaExcluir(null);
    try {
      await confirmarSenha(senha);
    } catch (erro) {
      setFalhaExcluir(mensagemDaConta(erro, "confirmar-senha"));
      setExcluindo(false);
      return;
    }
    try {
      // A sessão acaba com a conta, e a tela vai para "Entrar", que avisa.
      await excluirTudo(usuario.uid, usuario.emailVerificado, sincronia);
      router.replace("/entrar");
    } catch (erro) {
      console.error("Falha ao excluir a conta:", erro);
      setFalhaExcluir(
        "A exclusão parou no meio. A conta ainda existe: tente de novo para terminar.",
      );
      setExcluindo(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 p-8">
      <div>
        <h1 className="text-2xl">Minha conta</h1>
        <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 font-sans text-sm">
          <dt className="text-muted">Nome</dt>
          <dd>{usuario.nome || "—"}</dd>
          <dt className="text-muted">E-mail</dt>
          <dd>
            {usuario.email}
            {!usuario.emailVerificado && " (não confirmado)"}
          </dd>
        </dl>
      </div>

      <section aria-labelledby="titulo-baixar" className="flex flex-col gap-2">
        <h2 id="titulo-baixar" className="text-lg">
          Baixar meus dados
        </h2>
        <p className="font-sans text-sm text-body">
          Um arquivo .zip com tudo o que o AURA guarda da sua conta: os trabalhos, o histórico de
          versões, as imagens das figuras e os presets de instituição.
        </p>
        <div>
          <Button
            variant="outline"
            loading={baixando}
            disabled={!persistencia}
            onClick={baixarDados}
          >
            Baixar meus dados
          </Button>
        </div>
        {falhaBaixar && <Alert tone="danger">{falhaBaixar}</Alert>}
      </section>

      <section aria-labelledby="titulo-excluir" className="flex flex-col gap-2">
        <h2 id="titulo-excluir" className="text-lg">
          Excluir minha conta
        </h2>
        <p className="font-sans text-sm text-body">
          Apaga a conta e tudo o que é dela: os trabalhos, as versões e as imagens, na nuvem e neste
          navegador. Não dá para desfazer.
        </p>
        <div>
          <Button variant="danger" onClick={() => setJanela(true)}>
            Excluir minha conta
          </Button>
        </div>
      </section>

      {janela && (
        <Dialog
          open
          width={460}
          title="Excluir a conta?"
          subtitle={usuario.email}
          onClose={() => {
            if (!excluindo) setJanela(false);
          }}
          footer={
            <>
              <Button variant="ghost" disabled={excluindo} onClick={() => setJanela(false)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                type="submit"
                form="form-excluir-conta"
                loading={excluindo}
                disabled={senha === ""}
              >
                Excluir minha conta
              </Button>
            </>
          }
        >
          <form id="form-excluir-conta" onSubmit={excluir} className="flex flex-col gap-3">
            <p className="text-sm text-body">
              Os trabalhos, as versões, as imagens e a conta são apagados, na nuvem e neste
              navegador. Para guardar uma cópia, baixe os seus dados antes.
            </p>
            <Input
              label="Sua senha"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(evento) => setSenha(evento.target.value)}
              required
            />
            {falhaExcluir && <Alert tone="danger">{falhaExcluir}</Alert>}
          </form>
        </Dialog>
      )}
    </div>
  );
}
