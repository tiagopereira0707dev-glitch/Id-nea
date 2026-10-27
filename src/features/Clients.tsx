import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Clock3, Plus, Search } from "lucide-react";
import { useMe, useStore } from "@/store/useStore";
import { entryHours, fmtHM, isOverdue } from "@/lib/utils";
import { norm } from "@/components/TimerBar";
import { AvatarStack, PageHeader } from "@/components/common";
import { NewClientModal } from "@/components/NewClientModal";

export default function Clients() {
  const s = useStore();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const visible = s.clients
    .filter((c) => !c.archived && (me.role === "admin" || c.memberIds.includes(me.id)))
    .filter((c) => !q.trim() || norm(c.name).includes(norm(q.trim())))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="mx-auto max-w-[1300px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader title="Clientes" subtitle={`${visible.length} clientes ativos`}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar cliente…"
            className="input w-56 pl-9"
          />
        </div>
        {me.role === "admin" && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Novo cliente
          </button>
        )}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map((c) => {
          const tasks = s.tasks.filter((t) => t.clientId === c.id);
          const deliveries = tasks.filter((t) => !t.parentId);
          const done = deliveries.filter((t) => doneIds.has(t.statusId)).length;
          const late = tasks.filter(
            (t) => !doneIds.has(t.statusId) && (isOverdue(t.dueDate) || isOverdue(t.workDate)),
          ).length;
          const est = tasks.reduce((a, t) => a + t.estimateHours, 0);
          const hours = s.entries
            .filter((e) => e.clientId === c.id)
            .reduce((a, e) => a + entryHours(e), 0);
          const freeHours = s.entries
            .filter((e) => e.clientId === c.id && !e.taskId)
            .reduce((a, e) => a + entryHours(e), 0);
          const pct = deliveries.length ? Math.round((done / deliveries.length) * 100) : 0;
          return (
            <Link
              key={c.id}
              to="/clientes/$id"
              params={{ id: c.id }}
              className="card group p-5 transition-all hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-pop"
            >
              <div className="flex items-start gap-3">
                <span
                  className="grid h-11 w-11 place-items-center rounded-xl font-display text-[18px] font-bold text-white"
                  style={{ background: c.color }}
                >
                  {c.name[0]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold">{c.name}</div>
                  <div className="text-[12.5px] text-ink-3">
                    {deliveries.length} tarefas · {tasks.length - deliveries.length} etapas
                  </div>
                </div>
                {late > 0 && (
                  <span className="chip bg-danger/15 text-[11px] text-danger">
                    <AlertTriangle className="h-3 w-3" />
                    {late} atrasada{late > 1 && "s"}
                  </span>
                )}
              </div>
              <div className="mt-5 flex justify-between text-[12px] text-ink-3 tnum">
                <span>Tarefas concluídas</span>
                <span className="font-medium text-ink">{pct}%</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-line/70">
                <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-4 flex items-center justify-between">
                <AvatarStack users={s.users.filter((u) => c.memberIds.includes(u.id))} size={26} />
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2 tnum">
                  <Clock3 className="h-3.5 w-3.5" />
                  <span title={`Inclui ${fmtHM(freeHours)} de atividades livres (sem tarefa)`}>
                    {fmtHM(hours)}
                  </span>
                  <span className="text-ink-3">/ {fmtHM(est)} est.</span>
                </span>
              </div>
            </Link>
          );
        })}
        {!visible.length && (
          <p className="col-span-full py-10 text-center text-ink-3">Nenhum cliente encontrado.</p>
        )}
      </div>
      <NewClientModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
