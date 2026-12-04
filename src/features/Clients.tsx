// Clientes: one row per client (name with its color, situation). Opens on "Ativos";
// "Inativos" lists archived clients, whose history stays available.
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  History,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useMe, useStore } from "@/store/useStore";
import { remote } from "@/lib/db";
import { isCloud } from "@/integrations/supabase/client";
import type { Client } from "@/lib/types";
import { cn, entryHours, fmtHM, isOverdue } from "@/lib/utils";
import { norm } from "@/components/TimerBar";
import { AvatarStack, Modal, PageHeader } from "@/components/common";
import { NewClientModal, swatchRing } from "@/components/NewClientModal";
import { useArchivedHours } from "@/lib/sync";

type Tab = "ativos" | "inativos";

export function ArchiveModal({ client, onClose }: { client: Client | null; onClose: () => void }) {
  const s = useStore();
  if (!client) return null;
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const open = s.tasks.filter((t) => t.clientId === client.id && !doneIds.has(t.statusId));
  return (
    <Modal open onClose={onClose} title={`Arquivar ${client.name}`}>
      <div className="space-y-4 text-[13.5px]">
        {open.length > 0 ? (
          <p className="flex gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2.5 text-warn">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Este cliente tem <b>{open.length}</b>{" "}
              {open.length === 1 ? "tarefa em aberto" : "tarefas em aberto"} (incluindo etapas).
            </span>
          </p>
        ) : (
          <p className="text-ink-2">Este cliente não tem tarefas em aberto.</p>
        )}
        <p className="text-ink-2">
          O cliente sai da barra lateral e passa para “Inativos”. Tarefas, comentários, anexos e
          horas ficam preservados, e ele pode ser reativado a qualquer momento.
        </p>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              s.updateClient(client.id, { archived: true });
              toast.success(`${client.name} arquivado.`);
              onClose();
            }}
          >
            <Archive className="h-4 w-4" />
            Arquivar cliente
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** admins: removes a client and everything in it, after showing what will go */
export function DeleteClientModal({
  client,
  onClose,
  onDeleted,
}: {
  client: Client | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const deleteClient = useStore((s) => s.deleteClient);
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof remote.clientUsage>> | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setUsage(null);
    setTyped("");
    if (!client) return;
    if (!isCloud) {
      const st = useStore.getState();
      const ids = new Set(st.tasks.filter((t) => t.clientId === client.id).map((t) => t.id));
      setUsage({
        tasks: ids.size,
        comments: st.comments.filter((c) => ids.has(c.taskId)).length,
        attachments: st.tasks
          .filter((t) => ids.has(t.id))
          .reduce((a, t) => a + (t.attachments?.length ?? 0), 0),
        entries: st.entries.filter((e) => e.clientId === client.id).length,
        hours: st.entries
          .filter((e) => e.clientId === client.id)
          .reduce((a, e) => a + entryHours(e), 0),
      });
      return;
    }
    void remote
      .clientUsage(client.id)
      .then(setUsage)
      .catch(() => toast.error("Não foi possível conferir o que este cliente contém."));
  }, [client]);
  if (!client) return null;
  const empty = usage && !usage.tasks && !usage.entries;
  // with history, the name has to be typed to confirm
  const ok = !!usage && (empty || typed.trim() === client.name.trim());
  const lines = usage
    ? [
        [usage.tasks, "tarefa", "tarefas", " (com as etapas)"],
        [usage.comments, "comentário", "comentários", ""],
        [usage.attachments, "anexo", "anexos", ""],
        [usage.entries, "registro de horas", "registros de horas", ` (${fmtHM(usage.hours)})`],
      ].filter(([n]) => Number(n) > 0)
    : [];
  return (
    <Modal open onClose={onClose} title={`Excluir ${client.name}`}>
      <div className="space-y-4 text-[13.5px]">
        {!usage ? (
          <p className="text-ink-3">Conferindo o que este cliente contém…</p>
        ) : empty ? (
          <p className="text-ink-2">
            Este cliente não tem tarefas nem horas registradas. O cadastro será removido.
          </p>
        ) : (
          <div className="space-y-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-danger">
            <p className="flex gap-2 font-medium">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Também serão excluídos definitivamente:
            </p>
            <ul className="ml-6 list-disc space-y-0.5">
              {lines.map(([n, one, many, extra]) => (
                <li key={String(one)}>
                  <b>{String(n)}</b> {Number(n) === 1 ? one : many}
                  {extra}
                </li>
              ))}
            </ul>
            <p className="text-ink-2">
              Para manter esse histórico, use <b>Arquivar</b> em vez de excluir.
            </p>
          </div>
        )}
        {usage && !empty && (
          <label className="block space-y-1.5">
            <span className="text-ink-2">
              Digite <b>{client.name}</b> para confirmar:
            </span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} className="input" />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn h-9 bg-danger px-4 text-white hover:brightness-110 disabled:opacity-50"
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true);
              const done = await deleteClient(client.id);
              setBusy(false);
              if (!done) return;
              toast.success(`${client.name} excluído.`);
              onClose();
              onDeleted?.();
            }}
          >
            <Trash2 className="h-4 w-4" />
            {busy ? "Excluindo…" : "Excluir cliente"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function Clients() {
  const s = useStore();
  const archived = useArchivedHours();
  const me = useMe();
  const admin = me.role === "admin";
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [archiving, setArchiving] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState<Client | null>(null);
  const [tab, setTab] = useState<Tab>("ativos");
  const [q, setQ] = useState("");
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const counts = {
    ativos: s.clients.filter((c) => !c.archived).length,
    inativos: s.clients.filter((c) => c.archived).length,
  };
  const visible = s.clients
    .filter((c) => (tab === "ativos" ? !c.archived : !!c.archived))
    .filter((c) => !q.trim() || norm(c.name).includes(norm(q.trim())))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        title="Clientes"
        subtitle={`${counts.ativos} ativos · ${counts.inativos} inativos`}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar cliente…"
            className="input w-56 pl-9"
            aria-label="Buscar cliente"
          />
        </div>
        {admin && (
          <button className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Novo cliente
          </button>
        )}
      </PageHeader>

      <div className="mb-4 flex gap-1" role="tablist">
        {(["ativos", "inativos"] as Tab[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "h-8 rounded-lg px-3 text-[13px] font-medium",
              tab === k ? "bg-brand/15 text-brand" : "text-ink-3 hover:bg-hover hover:text-ink",
            )}
          >
            {k === "ativos" ? "Ativos" : "Inativos"}
            <span className="ml-1.5 text-[11.5px] opacity-70 tnum">{counts[k]}</span>
          </button>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="hidden grid-cols-[minmax(0,1.6fr)_110px_120px_120px_120px_230px] gap-3 border-b border-line bg-raised/50 px-5 py-2 text-[12px] font-medium text-ink-3 md:grid">
          <span>Nome</span>
          <span>Situação</span>
          <span className="text-right">Em aberto</span>
          <span className="text-right">Horas</span>
          <span>Responsáveis</span>
          <span />
        </div>
        {visible.map((c) => {
          const tasks = s.tasks.filter((t) => t.clientId === c.id);
          const open = tasks.filter((t) => !doneIds.has(t.statusId));
          const late = open.filter((t) => isOverdue(t.dueDate) || isOverdue(t.workDate)).length;
          const hours =
            (archived.byClient.get(c.id) ?? 0) +
            s.entries.filter((e) => e.clientId === c.id).reduce((a, e) => a + entryHours(e), 0);
          return (
            <div
              key={c.id}
              className="grid grid-cols-1 items-center gap-x-3 gap-y-1.5 border-b border-line px-5 py-3 last:border-b-0 md:grid-cols-[minmax(0,1.6fr)_110px_120px_120px_120px_230px]"
            >
              <Link
                to="/clientes/$id"
                params={{ id: c.id }}
                className="flex min-w-0 items-center gap-3 hover:underline"
              >
                <span
                  className={cn("h-3.5 w-3.5 shrink-0 rounded-[5px]", swatchRing(c.color))}
                  style={{ background: c.color }}
                />
                <span className="truncate text-[14px] font-medium">{c.name}</span>
              </Link>
              <span>
                {c.archived ? (
                  <span className="chip h-6 bg-raised text-[12px] text-ink-3 ring-1 ring-inset ring-line">
                    Inativo
                  </span>
                ) : (
                  <span className="chip h-6 bg-ok/15 text-[12px] text-ok">Ativo</span>
                )}
              </span>
              <span className="text-[13px] tnum md:text-right">
                {open.length}
                {late > 0 && (
                  <span className="ml-1.5 text-[12px] text-danger" title="Atrasadas">
                    ({late} atrasada{late > 1 && "s"})
                  </span>
                )}
              </span>
              <span className="text-[13px] text-ink-2 tnum md:text-right">{fmtHM(hours)}</span>
              <AvatarStack
                users={s.users.filter((u) => open.some((t) => t.assigneeId === u.id))}
                size={24}
              />
              <div className="flex flex-wrap gap-1 md:justify-end">
                {!c.archived && (
                  <button
                    className="icon-btn h-8 w-8"
                    onClick={() => setEditing(c)}
                    aria-label={`Editar ${c.name}`}
                    title="Editar cliente"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {admin && !c.archived && (
                  <button className="btn-ghost h-8 text-[12.5px]" onClick={() => setArchiving(c)}>
                    <Archive className="h-3.5 w-3.5" />
                    Arquivar
                  </button>
                )}
                {c.archived && (
                  <Link
                    to="/clientes/$id"
                    params={{ id: c.id }}
                    className="btn-ghost h-8 text-[12.5px]"
                  >
                    <History className="h-3.5 w-3.5" />
                    Histórico
                  </Link>
                )}
                {admin && c.archived && (
                  <button
                    className="btn-ghost h-8 text-[12.5px]"
                    onClick={() => {
                      s.updateClient(c.id, { archived: false });
                      toast.success(`${c.name} reativado.`);
                    }}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    Reativar
                  </button>
                )}
                {admin && (
                  <button
                    className="icon-btn h-8 w-8 hover:text-danger"
                    onClick={() => setDeleting(c)}
                    aria-label={`Excluir ${c.name}`}
                    title="Excluir cliente"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {!visible.length && (
          <p className="px-5 py-10 text-center text-[13px] text-ink-3">
            {q.trim()
              ? "Nenhum cliente encontrado."
              : tab === "ativos"
                ? "Nenhum cliente ativo."
                : "Nenhum cliente arquivado."}
          </p>
        )}
      </div>
      <NewClientModal open={creating} onClose={() => setCreating(false)} />
      <NewClientModal
        open={!!editing}
        onClose={() => setEditing(null)}
        client={editing ?? undefined}
      />
      <ArchiveModal client={archiving} onClose={() => setArchiving(null)} />
      <DeleteClientModal client={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}
