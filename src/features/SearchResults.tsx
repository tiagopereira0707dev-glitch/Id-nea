// Search results (Enter in the top bar, or "Ver todos os resultados"). The term and the filters
// live in the address, so opening a task or a client and coming back keeps the same search.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { ViewFilters } from "@/lib/types";
import { hasQuery, searchClients, searchParams, searchTasks } from "@/lib/search";
import { sortTasks } from "@/lib/views";
import { swatchRing } from "@/components/NewClientModal";
import { FiltersBar } from "@/components/FiltersBar";
import { TaskTable } from "@/components/TaskTable";
import { cn } from "@/lib/utils";
import { useWorkedByTask } from "./ClientPage";
import { ensureDoneTasks, useEnsure } from "@/lib/sync";

export default function SearchResults({ q, filters }: { q: string; filters: ViewFilters }) {
  const navigate = useNavigate();
  const tasks = useStore((s) => s.tasks);
  const clients = useStore((s) => s.clients);
  const statuses = useStore((s) => s.statuses);
  const users = useStore((s) => s.users);
  const worked = useWorkedByTask();
  // "Incluir concluídas" also searches the finished tasks older than the login window
  const loadingDone = useEnsure(filters.includeDone ? "all" : null, () => ensureDoneTasks());
  const [text, setText] = useState(q);

  // a new search from the top bar replaces the term shown here
  useEffect(() => setText(q), [q]);

  const go = (nq: string, nf: ViewFilters) =>
    void navigate({ to: "/busca", search: searchParams(nq, nf), replace: true });

  // typing here updates the address (and the results) after a short pause
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => go(text, filters), 250);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = { tasks, clients, statuses, users };
  const foundTasks = useMemo(
    () => sortTasks(searchTasks(q, filters, ctx), "workDate", ctx),
    [q, filters, tasks, clients, statuses, users], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const foundClients = useMemo(() => searchClients(q, filters, clients), [q, filters, clients]);
  const active = hasQuery(q, filters);
  const doneIds = new Set(statuses.filter((x) => x.done).map((x) => x.id));

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
          <Search className="h-5 w-5" />
        </span>
        <div className="relative min-w-0 flex-1">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && go(text, filters)}
            placeholder="O que você procura?"
            className="w-full rounded-md bg-transparent px-1 pr-9 font-display text-[22px] font-semibold outline-none hover:bg-hover focus:bg-hover"
            aria-label="Termo pesquisado"
          />
          {text && (
            <button
              onClick={() => {
                setText("");
                go("", filters);
              }}
              className="icon-btn absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
              aria-label="Limpar termo"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {active && (
          <span className="text-[13px] text-ink-3 tnum">
            {foundTasks.length + foundClients.length}{" "}
            {foundTasks.length + foundClients.length === 1 ? "resultado" : "resultados"}
          </span>
        )}
      </div>

      <div className="card mb-6 flex flex-wrap items-center gap-3 p-3">
        <FiltersBar filters={filters} onChange={(f) => go(text, f)} />
      </div>

      {!active ? (
        <p className="py-16 text-center text-[13.5px] text-ink-3">
          Digite um termo ou escolha um filtro para pesquisar.
        </p>
      ) : (
        <div className="space-y-8">
          <section aria-label="Tarefas e etapas">
            <TaskTable
              storageKey="busca"
              defaultColumns={["assignee", "workDate", "status", "client", "dueDate"]}
              groups={[
                {
                  id: "tarefas",
                  name: `Tarefas e etapas (${foundTasks.length}${loadingDone ? " · carregando concluídas antigas…" : ""})`,
                  tasks: foundTasks,
                },
              ]}
              worked={worked}
              emptyText={
                filters.includeDone
                  ? "Nenhuma tarefa encontrada."
                  : "Nenhuma tarefa em aberto encontrada. Experimente incluir as concluídas."
              }
            />
          </section>

          <section aria-label="Clientes">
            <h2 className="mb-2 px-1 text-[14px] font-semibold">
              Clientes <span className="font-normal text-ink-3">({foundClients.length})</span>
            </h2>
            <div className="card overflow-hidden">
              {foundClients.map((c) => {
                const open = tasks.filter(
                  (t) => t.clientId === c.id && !doneIds.has(t.statusId),
                ).length;
                return (
                  <Link
                    key={c.id}
                    to="/clientes/$id"
                    params={{ id: c.id }}
                    className="flex items-center gap-3 border-b border-line px-5 py-3 last:border-b-0 hover:bg-hover"
                  >
                    <span
                      className={cn("h-3.5 w-3.5 shrink-0 rounded-[5px]", swatchRing(c.color))}
                      style={{ background: c.color }}
                    />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                      {c.name}
                    </span>
                    {c.archived && (
                      <span className="chip h-6 bg-raised text-[12px] text-ink-3 ring-1 ring-inset ring-line">
                        Inativo
                      </span>
                    )}
                    <span className="w-28 text-right text-[12.5px] text-ink-3 tnum">
                      {open} em aberto
                    </span>
                  </Link>
                );
              })}
              {!foundClients.length && (
                <p className="px-5 py-6 text-center text-[13px] text-ink-3">
                  Nenhum cliente encontrado.
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
