"use client";

import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import type { ResumoDocumento } from "@/core/persistence/types";
import { concluirMigracoes, deixarAqui, levarParaConta, trabalhosSemConta } from "@/lib/migracao";
import { useNomeBanco, useSincronia } from "@/lib/persistence-provider";
import { useSessao } from "@/lib/sessao-provider";

// Em "Meus documentos", com a nuvem ativa (passo 9.8): os trabalhos feitos neste
// navegador sem conta. Cada um com uma caixa, nenhuma marcada: num computador
// compartilhado, podem ser de outra pessoa. Também termina, em silêncio, as
// migrações já feitas (apaga a cópia sem conta do que a nuvem já tem).
export function OfertaMigracao({ aoLevar }: { aoLevar: () => void }) {
  const sincronia = useSincronia();
  const nomeBanco = useNomeBanco();
  const { sessao } = useSessao();
  const uid = sessao.situacao === "dentro" ? sessao.usuario.uid : null;
  const [lista, setLista] = useState<ResumoDocumento[] | null>(null);
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => {
    if (!sincronia || !nomeBanco || !uid) return;
    let ativo = true;
    const concluir = (so?: string[]) =>
      concluirMigracoes(nomeBanco, sincronia, so).catch((erro: unknown) =>
        console.error("Falha ao concluir a migração:", erro),
      );
    void concluir();
    trabalhosSemConta(nomeBanco, uid).then(
      (encontrados) => {
        if (ativo) setLista(encontrados);
      },
      (erro: unknown) => console.error("Falha ao ler os trabalhos sem conta:", erro),
    );
    const parar = sincronia.observar((id, situacao) => {
      if (situacao === "em-dia") void concluir([id]);
    });
    return () => {
      ativo = false;
      parar();
    };
  }, [sincronia, nomeBanco, uid]);

  if (!sincronia || !nomeBanco || !uid || !lista || lista.length === 0) return null;

  function marcar(id: string, marcado: boolean) {
    setMarcados((atuais) => {
      const novos = new Set(atuais);
      if (marcado) novos.add(id);
      else novos.delete(id);
      return novos;
    });
  }

  async function levar() {
    if (!sincronia || !nomeBanco) return;
    setOcupado(true);
    setFalha(null);
    try {
      await levarParaConta(nomeBanco, [...marcados], sincronia);
      setLista((atual) => atual?.filter((resumo) => !marcados.has(resumo.id)) ?? null);
      setMarcados(new Set());
      aoLevar();
    } catch (erro) {
      console.error("Falha ao levar para a conta:", erro);
      setFalha("Não foi possível levar agora. Nada foi apagado; tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  function deixar() {
    if (!uid || !lista) return;
    deixarAqui(
      uid,
      lista.map((resumo) => resumo.id),
    );
    setLista([]);
  }

  return (
    <Alert
      tone="info"
      title="Há trabalhos neste navegador que não estão em nenhuma conta"
      action={
        <>
          <Button
            size="sm"
            loading={ocupado}
            disabled={marcados.size === 0 || ocupado}
            onClick={() => void levar()}
          >
            Levar para minha conta
          </Button>
          <Button size="sm" variant="ghost" disabled={ocupado} onClick={deixar}>
            Deixar aqui
          </Button>
        </>
      }
    >
      <p>
        Foram feitos aqui, sem entrar. Marque os que são seus para levá-los à sua conta: passam a
        ficar na nuvem, com as versões e as imagens (as grandes são reduzidas, como as novas). Se o
        computador é compartilhado, deixe aqui os de outras pessoas.
      </p>
      <ul aria-label="Trabalhos sem conta" className="mt-2 flex flex-col gap-1.5">
        {lista.map((resumo) => (
          <li key={resumo.id}>
            <Checkbox
              checked={marcados.has(resumo.id)}
              onChange={(evento) => marcar(resumo.id, evento.target.checked)}
              label={resumo.titulo || "Documento sem título"}
              description={`Última edição em ${resumo.atualizadoEm.toLocaleDateString("pt-BR")}`}
            />
          </li>
        ))}
      </ul>
      {falha && <span className="mt-1.5 block font-semibold">{falha}</span>}
    </Alert>
  );
}
