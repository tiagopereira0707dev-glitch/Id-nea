import { useCallback, useEffect, useState } from "react";
import { Bot, Copy, KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useMe, useStore } from "@/store/useStore";
import { supabase } from "@/integrations/supabase/client";
import { Modal } from "@/components/common";
import { cn } from "@/lib/utils";

type TokenRow = {
  id: string;
  user_id: string;
  name: string;
  hint: string;
  can_write: boolean;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "nunca";

const copy = (text: string, what: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} copiado.`),
    () => toast.error("Não foi possível copiar. Selecione e copie manualmente."),
  );

/**
 * ChatGPT connection: personal tokens for the Idônea GPT (Actions). The token is shown once;
 * only its hash is kept. ChatGPT works with this person's permissions and name.
 */
export function ChatGptCard() {
  const me = useMe();
  const people = useStore((s) => s.users);
  const [rows, setRows] = useState<TokenRow[]>([]);
  const [name, setName] = useState("ChatGPT");
  const [write, setWrite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<TokenRow | null>(null);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const schemaUrl = `${origin}/api/gpt/openapi.json`;

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from("api_tokens")
      .select("id,user_id,name,hint,can_write,created_at,last_used_at,revoked_at")
      .order("created_at", { ascending: false });
    if (!error) setRows((data ?? []) as TokenRow[]);
  }, []);
  useEffect(() => void load(), [load]);

  const create = async () => {
    if (!supabase) {
      toast.info("Disponível com o sistema conectado ao banco de dados.");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("create_api_token", {
      label: name.trim() || "ChatGPT",
      writable: write,
    });
    setBusy(false);
    if (error) return void toast.error(error.message);
    setFresh(data as string);
    void load();
  };
  const doRevoke = async () => {
    if (!supabase || !revoke) return;
    const { error } = await supabase.rpc("revoke_api_token", { target: revoke.id });
    if (error) return void toast.error(error.message);
    toast.success("Conexão revogada. O ChatGPT perde o acesso na hora.");
    setRevoke(null);
    void load();
  };

  const active = rows.filter((r) => !r.revoked_at);
  const owner = (id: string) => people.find((u) => u.id === id)?.name ?? "—";

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="mb-3 flex items-center gap-2">
          <Bot className="h-5 w-5 text-ink-3" />
          <div className="text-[14px] font-medium">Conectar ao ChatGPT da Idônea</div>
        </div>
        <p className="text-[13px] text-ink-2">
          O GPT da Idônea consulta clientes, tarefas, comentários e horas e, se você permitir, cria
          e atualiza tarefas. Tudo fica registrado em seu nome, com as suas permissões. Não há
          exclusão nem acesso direto ao banco.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-[12px] text-ink-3">Nome da conexão</span>
            <input
              className="input h-8 w-56"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex h-8 items-center gap-2 text-[13px]">
            <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />
            Pode criar e alterar tarefas e comentar
          </label>
          <button
            className="btn-primary h-8 text-[12.5px]"
            disabled={busy}
            onClick={() => void create()}
          >
            <KeyRound className="h-4 w-4" />
            Gerar token
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-line px-5 py-3 text-[13px] font-medium">
          Conexões ativas {active.length ? `(${active.length})` : ""}
        </div>
        {active.length === 0 && (
          <div className="px-5 py-4 text-[13px] text-ink-3">Nenhuma conexão ativa.</div>
        )}
        {active.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3 last:border-0"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium">
                {r.name} <span className="font-normal text-ink-3">· …{r.hint}</span>
              </div>
              <div className="text-[12px] text-ink-3">
                {r.user_id !== me.id && `${owner(r.user_id)} · `}
                {r.can_write ? "leitura e escrita" : "somente leitura"} · criada em{" "}
                {when(r.created_at)} · último uso: {when(r.last_used_at)}
              </div>
            </div>
            <button
              className="btn h-8 border border-danger/40 text-[12.5px] text-danger hover:bg-danger/10"
              onClick={() => setRevoke(r)}
            >
              <Trash2 className="h-4 w-4" />
              Revogar
            </button>
          </div>
        ))}
      </div>

      <div className="card p-5 text-[13px] text-ink-2">
        <div className="mb-2 font-medium text-ink">Configurar no ChatGPT (uma vez)</div>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>No ChatGPT: Explorar GPTs → Criar → Configurar → Criar nova ação.</li>
          <li>
            Em Esquema, clique em "Importar de URL" e cole:{" "}
            <button
              className="rounded bg-hover px-1.5 py-0.5 font-mono text-[12px] hover:text-ink"
              onClick={() => void copy(schemaUrl, "Endereço")}
              title="Copiar"
            >
              {schemaUrl} <Copy className="inline h-3 w-3" />
            </button>
          </li>
          <li>
            Em Autenticação: Chave de API → Bearer → cole o token gerado aqui. Deixe o GPT visível
            só para a Idônea (não publique na loja de GPTs).
          </li>
          <li>
            Para tirar o acesso, revogue a conexão nesta tela; "Encerrar sessões" também revoga os
            tokens criados antes.
          </li>
        </ol>
      </div>

      <Modal open={!!fresh} onClose={() => setFresh(null)} title="Token gerado">
        <p className="text-[13px] text-ink-2">
          Copie agora e cole na autenticação da ação do GPT. Por segurança, ele não será mostrado de
          novo.
        </p>
        <div
          className={cn(
            "mt-3 break-all rounded-lg border border-line bg-surface p-3 font-mono text-[12.5px]",
          )}
        >
          {fresh}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setFresh(null)}>
            Fechar
          </button>
          <button className="btn-primary" onClick={() => fresh && void copy(fresh, "Token")}>
            <Copy className="h-4 w-4" />
            Copiar token
          </button>
        </div>
      </Modal>

      <Modal open={!!revoke} onClose={() => setRevoke(null)} title="Revogar conexão?">
        <p className="text-[13.5px] text-ink-2">
          O ChatGPT que usa "{revoke?.name}" perde o acesso imediatamente. Para voltar a usar, gere
          um novo token.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setRevoke(null)}>
            Cancelar
          </button>
          <button
            className="btn bg-danger text-white hover:brightness-110"
            onClick={() => void doRevoke()}
          >
            Revogar
          </button>
        </div>
      </Modal>
    </div>
  );
}
