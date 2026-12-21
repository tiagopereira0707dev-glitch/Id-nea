import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  Columns3,
  Flame,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useIsGuest, useMe, useStore } from "@/store/useStore";
import { NewTaskModal } from "@/components/NewTaskModal";
import { NewClientModal, swatchRing } from "@/components/NewClientModal";
import type { Task } from "@/lib/types";
import { cn, entryHours, fmtHM } from "@/lib/utils";
import { format, parseISO } from "date-fns";
import { Avatar, AvatarStack, Popover, Segmented, onColor } from "@/components/common";
import { ListView } from "./client/ListView";
import { ArchiveModal, DeleteClientModal } from "./Clients";
import { BoardView } from "./client/BoardView";
import { CalendarView } from "./client/CalendarView";
import {
  ensureDoneTasks,
  isScopeLoaded,
  useArchivedDone,
  useArchivedHours,
  useEnsure,
} from "@/lib/sync";

type View = "lista" | "quadro" | "calendario";

export interface Filters {
  assignee: string | null;
  statuses: string[];
  urgentOnly: boolean;
  /** open tasks by default; finished ones can be filtered by when they were completed */
  scope: "abertas" | "concluidas" | "todas";
  doneFrom: string | null;
  doneTo: string | null;
}

export const NO_FILTERS: Filters = {
  assignee: null,
  statuses: [],
  urgentOnly: false,
  scope: "abertas",
  doneFrom: null,
  doneTo: null,
};

/** filters the person chose (the default "Em aberto" does not count) */
export const userFilterCount = (f: Filters) =>
  (f.assignee ? 1 : 0) +
  f.statuses.length +
  (f.urgentOnly ? 1 : 0) +
  (f.scope !== "abertas" ? 1 : 0) +
  (f.doneFrom || f.doneTo ? 1 : 0);

/** hours actually tracked per task (all users) */
export function useWorkedByTask() {
  const entries = useStore((s) => s.entries);
  const archived = useArchivedHours();
  // a running timer keeps the Trabalhado column moving, at the same pace as the timer bar
  const running = entries.some((e) => !e.end);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, [running]);
  return useMemo(() => {
    const now = new Date();
    const m = new Map(archived.byTask);
    entries.forEach(
      (e) => e.taskId && m.set(e.taskId, (m.get(e.taskId) ?? 0) + entryHours(e, now)),
    );
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, archived, tick]);
}

export function applyFilters(tasks: Task[], f: Filters) {
  const doneIds = new Set(
    useStore
      .getState()
      .statuses.filter((x) => x.done)
      .map((x) => x.id),
  );
  // completion period: local days, inclusive
  const inPeriod = (t: Task) => {
    if (!f.doneFrom && !f.doneTo) return true;
    const day = t.completedAt ? format(parseISO(t.completedAt), "yyyy-MM-dd") : null;
    if (!day) return false;
    return (!f.doneFrom || day >= f.doneFrom) && (!f.doneTo || day <= f.doneTo);
  };
  return tasks.filter((t) => {
    const done = doneIds.has(t.statusId);
    if (f.scope === "abertas" && done) return false;
    if (f.scope === "concluidas" && !done) return false;
    if (done && f.scope !== "abertas" && !inPeriod(t)) return false;
    return (
      (!f.assignee || t.assigneeId === f.assignee) &&
      (!f.statuses.length || f.statuses.includes(t.statusId)) &&
      (!f.urgentOnly || t.urgent)
    );
  });
}

/**
 * The filters of a client page, kept for the browser session: they stay as chosen
 * (also after opening tasks, switching views or coming back to the client) until changed or cleared.
 */
function useClientFilters(clientId: string) {
  const key = `idonea-client-filters:${clientId}`;
  const read = (): Filters => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) return { ...NO_FILTERS, ...(JSON.parse(raw) as Partial<Filters>) };
    } catch {
      /* ignore */
    }
    return NO_FILTERS;
  };
  const [state, setState] = useState(() => ({ key, filters: read() }));
  // another client: its own filters
  const current = state.key === key ? state.filters : read();
  if (state.key !== key) setState({ key, filters: current });
  useEffect(() => {
    try {
      sessionStorage.setItem(state.key, JSON.stringify(state.filters));
    } catch {
      /* private mode */
    }
  }, [state]);
  const setFilters = (next: Filters | ((f: Filters) => Filters)) =>
    setState((st) => ({
      key: st.key,
      filters: typeof next === "function" ? next(st.filters) : next,
    }));
  return [current, setFilters] as const;
}

export default function ClientPage({ id }: { id: string }) {
  const me = useMe();
  const guest = useIsGuest();
  const client = useStore((s) => s.clients.find((c) => c.id === id));
  const [newTask, setNewTask] = useState(false);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const users = useStore((s) => s.users);
  const statuses = useStore((s) => s.statuses);
  const allTasks = useStore((s) => s.tasks);
  const [savedView, setView] = useState<View>(
    () => (localStorage.getItem("idonea-view") as View) || "lista",
  );
  // guests follow the list (read-only); board and calendar are for the team
  const view: View = guest ? "lista" : savedView;
  const [filters, setFilters] = useClientFilters(id);

  if (!client) return <Navigate to="/clientes" replace />;
  const tasks = allTasks.filter((t) => t.clientId === client.id);
  // the whole team works on every client; the header shows who has open work here
  const members = users;
  const working = users.filter((u) =>
    tasks.some((t) => t.assigneeId === u.id && !statuses.find((x) => x.id === t.statusId)?.done),
  );
  const urgentCount = tasks.filter((t) => t.urgent).length;
  const activeFilters =
    (filters.assignee ? 1 : 0) + filters.statuses.length + (filters.urgentOnly ? 1 : 0);
  const anyFilter = userFilterCount(filters) > 0;
  const pickView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem("idonea-view", v);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      {/* client header */}
      <div className="border-b border-line px-4 md:px-8 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={cn(
                "grid h-11 w-11 shrink-0 place-items-center rounded-xl font-display font-bold text-[18px] shadow-pop",
                swatchRing(client.color),
              )}
              style={{ background: client.color, color: onColor(client.color) }}
            >
              {client.name[0]}
            </div>
            <div className="min-w-0">
              <div className="text-[12px] text-ink-3">Cliente</div>
              <h1 className="truncate text-[22px] font-semibold leading-tight">{client.name}</h1>
              {guest ? (
                <div className="mt-0.5 text-[12.5px] text-ink-3">
                  Acompanhamento das entregas · somente leitura
                </div>
              ) : (
                <ClientHours clientId={client.id} />
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <AvatarStack users={working} size={30} />
            {!guest && !client.archived && (
              <button
                className="icon-btn"
                onClick={() => setEditing(true)}
                aria-label="Editar cliente"
                title="Editar cliente"
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
            {me.role === "admin" && (
              <Popover
                align="right"
                trigger={
                  <button
                    className="icon-btn"
                    aria-label="Mais opções do cliente"
                    title="Mais opções"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                }
              >
                {(close) => (
                  <div className="w-52 p-1 text-[13px]">
                    {client.archived ? (
                      <button
                        onClick={() => {
                          useStore.getState().updateClient(client.id, { archived: false });
                          toast.success(`${client.name} reativado.`);
                          close();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Reativar cliente
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setArchiving(true);
                          close();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Arquivar cliente
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setDeleting(true);
                        close();
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir cliente
                    </button>
                  </div>
                )}
              </Popover>
            )}
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pb-3">
          {guest ? (
            <span />
          ) : (
            <Segmented
              value={view}
              onChange={pickView}
              options={[
                { value: "lista", label: "Lista", icon: <List className="h-4 w-4" /> },
                { value: "quadro", label: "Quadro", icon: <Columns3 className="h-4 w-4" /> },
                {
                  value: "calendario",
                  label: "Calendário",
                  icon: <CalendarDays className="h-4 w-4" />,
                },
              ]}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={filters.scope}
              onChange={(scope) =>
                setFilters((f) => ({
                  ...f,
                  scope,
                  ...(scope === "abertas" ? { doneFrom: null, doneTo: null } : {}),
                }))
              }
              options={[
                { value: "abertas", label: "Em aberto" },
                { value: "concluidas", label: "Concluídas" },
                { value: "todas", label: "Todas" },
              ]}
            />
            {filters.scope !== "abertas" && (
              <DonePeriod
                from={filters.doneFrom}
                to={filters.doneTo}
                onChange={(doneFrom, doneTo) => setFilters((f) => ({ ...f, doneFrom, doneTo }))}
              />
            )}
            <button
              onClick={() => setFilters((f) => ({ ...f, urgentOnly: !f.urgentOnly }))}
              className={cn(
                "btn h-9 border",
                filters.urgentOnly
                  ? "border-danger bg-danger/15 text-danger"
                  : "border-line text-ink-2 hover:bg-hover",
              )}
            >
              <Flame className="h-4 w-4" />
              Urgentes{urgentCount > 0 && <span className="tnum">({urgentCount})</span>}
            </button>
            <Popover
              align="right"
              trigger={
                <button
                  className={cn(
                    "btn h-9 border",
                    activeFilters
                      ? "border-brand bg-brand/10 text-brand"
                      : "border-line text-ink-2 hover:bg-hover",
                  )}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Filtros{activeFilters > 0 && `: ${activeFilters}`}
                </button>
              }
            >
              {() => (
                <div className="w-72 p-3 space-y-3">
                  <div>
                    <div className="label mb-1.5">Responsável</div>
                    <div className="flex flex-wrap gap-1.5">
                      {members.map((u) => (
                        <button
                          key={u.id}
                          onClick={() =>
                            setFilters((f) => ({
                              ...f,
                              assignee: f.assignee === u.id ? null : u.id,
                            }))
                          }
                          className={cn(
                            "flex items-center gap-1.5 rounded-full border pl-0.5 pr-2.5 h-7 text-[12px]",
                            filters.assignee === u.id ? "border-brand bg-brand/10" : "border-line",
                          )}
                        >
                          <Avatar user={u} size={22} />
                          {u.name.split(" ")[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="label mb-1.5">Status</div>
                    <div className="flex flex-wrap gap-1.5">
                      {[...statuses]
                        .sort((a, b) => a.order - b.order)
                        .map((s) => {
                          const on = filters.statuses.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              onClick={() =>
                                setFilters((f) => ({
                                  ...f,
                                  statuses: on
                                    ? f.statuses.filter((x) => x !== s.id)
                                    : [...f.statuses, s.id],
                                }))
                              }
                              className={cn(
                                "chip border",
                                on ? "border-brand bg-brand/10 text-ink" : "border-line text-ink-2",
                              )}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ background: s.color }}
                              />
                              {s.name}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                  {activeFilters > 0 && (
                    <button
                      onClick={() =>
                        setFilters((f) => ({
                          ...f,
                          assignee: null,
                          statuses: [],
                          urgentOnly: false,
                        }))
                      }
                      className="btn-ghost h-8 w-full"
                    >
                      <X className="h-3.5 w-3.5" />
                      Limpar filtros
                    </button>
                  )}
                </div>
              )}
            </Popover>
            {!guest && (
              <button className="btn-primary" onClick={() => setNewTask(true)}>
                <Plus className="h-4 w-4" />
                Adicionar tarefa
              </button>
            )}
          </div>
        </div>
      </div>

      {client.archived && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-raised/60 px-4 py-2.5 text-[13px] md:px-8">
          <Archive className="h-4 w-4 text-ink-3" />
          <span className="flex-1 text-ink-2">
            Cliente inativo. O histórico de tarefas, comentários, anexos e horas continua disponível
            para consulta.
          </span>
          {me.role === "admin" && (
            <button
              className="btn-outline h-8 text-[12.5px]"
              onClick={() => useStore.getState().updateClient(client.id, { archived: false })}
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
              Reativar cliente
            </button>
          )}
        </div>
      )}
      {anyFilter && <ActiveFilters filters={filters} onChange={setFilters} />}
      {filters.scope !== "abertas" && <OlderDone clientId={client.id} />}
      <div className="flex-1 min-h-0">
        {view === "lista" && <ListView clientId={client.id} filters={filters} />}
        {view === "quadro" && <BoardView clientId={client.id} filters={filters} />}
        {view === "calendario" && <CalendarView tasks={applyFilters(tasks, filters)} />}
      </div>
      <NewTaskModal open={newTask} onClose={() => setNewTask(false)} clientId={client.id} />
      <NewClientModal open={editing} onClose={() => setEditing(false)} client={client} />
      <ArchiveModal client={archiving ? client : null} onClose={() => setArchiving(false)} />
      <DeleteClientModal
        client={deleting ? client : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => void navigate({ to: "/clientes" })}
      />
    </div>
  );
}

/** completion period of the finished tasks (any dates, including old ones) */
function DonePeriod({
  from,
  to,
  onChange,
}: {
  from: string | null;
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
}) {
  return (
    <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-[12.5px] text-ink-2">
      <CalendarDays className="h-4 w-4 text-ink-3" />
      Concluídas de
      <DayInput
        value={from}
        max={to}
        onChange={(v) => onChange(v, to)}
        label="Concluídas a partir de"
      />
      até
      <DayInput value={to} min={from} onChange={(v) => onChange(from, v)} label="Concluídas até" />
    </span>
  );
}

/**
 * A date field that only reports complete dates: while a date is being typed the field
 * keeps what was typed instead of being cleared, and emptying it clears the filter.
 */
function DayInput({
  value,
  min,
  max,
  onChange,
  label,
}: {
  value: string | null;
  min?: string | null;
  max?: string | null;
  onChange: (v: string | null) => void;
  label: string;
}) {
  const [text, setText] = useState(value ?? "");
  // changed from outside (a chip removed, "Limpar filtros")
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value ?? "");
  }
  return (
    <input
      type="date"
      value={text}
      min={min ?? undefined}
      max={max ?? undefined}
      onChange={(e) => {
        const v = e.target.value;
        setText(v);
        // incomplete while typing: keep the filter as it is
        if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v.slice(0, 4) >= "2000") {
          setSeen(v);
          onChange(v);
        } else if (!v && !e.target.validity.badInput) {
          setSeen(null);
          onChange(null);
        }
      }}
      className="bg-transparent text-ink outline-none"
      aria-label={label}
    />
  );
}

/** what is filtered right now, each one removable, and one button to clear everything */
function ActiveFilters({
  filters: f,
  onChange,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
}) {
  const people = useStore((s) => s.people);
  const statuses = useStore((s) => s.statuses);
  const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const chips: { label: string; clear: Partial<Filters> }[] = [
    ...(f.scope !== "abertas"
      ? [
          {
            label: f.scope === "concluidas" ? "Somente concluídas" : "Em aberto e concluídas",
            clear: { scope: "abertas" as const, doneFrom: null, doneTo: null },
          },
        ]
      : []),
    ...(f.doneFrom || f.doneTo
      ? [
          {
            label: `Concluídas ${f.doneFrom ? `de ${br(f.doneFrom)} ` : ""}${f.doneTo ? `até ${br(f.doneTo)}` : "em diante"}`,
            clear: { doneFrom: null, doneTo: null },
          },
        ]
      : []),
    ...(f.assignee
      ? [
          {
            label: `Responsável: ${people.find((u) => u.id === f.assignee)?.name ?? "—"}`,
            clear: { assignee: null },
          },
        ]
      : []),
    ...f.statuses.map((id) => ({
      label: `Status: ${statuses.find((x) => x.id === id)?.name ?? "—"}`,
      clear: { statuses: f.statuses.filter((x) => x !== id) },
    })),
    ...(f.urgentOnly ? [{ label: "Somente urgentes", clear: { urgentOnly: false } }] : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-brand/5 px-4 py-2 text-[12.5px] md:px-8">
      <span className="mr-1 text-ink-3">Filtros aplicados:</span>
      {chips.map((c) => (
        <span
          key={c.label}
          className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand/10 py-0.5 pl-2.5 pr-1 text-ink"
        >
          {c.label}
          <button
            onClick={() => onChange({ ...f, ...c.clear })}
            className="grid h-4 w-4 place-items-center rounded-full text-ink-3 hover:bg-brand/20 hover:text-ink"
            aria-label={`Remover filtro ${c.label}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <button
        onClick={() => onChange(NO_FILTERS)}
        className="ml-1 font-medium text-brand hover:underline"
      >
        Limpar filtros
      </button>
    </div>
  );
}

/** finished tasks older than the login window come only when asked for */
function OlderDone({ clientId }: { clientId: string }) {
  const loaded = useStore((s) => isScopeLoaded(s.loadedScopes, { clientId }));
  const count = useArchivedDone().byClient.get(clientId) ?? 0;
  // looking at finished tasks brings the older ones too
  const [asked, setAsked] = useState(true);
  const loading = useEnsure(asked ? clientId : null, () => ensureDoneTasks({ clientId }));
  if (loaded || !count) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line bg-raised/40 px-4 py-2 text-[13px] text-ink-2 md:px-8">
      <span className="flex-1">
        {loading
          ? "Carregando as concluídas mais antigas…"
          : "Mostrando as concluídas dos últimos 3 meses."}
      </span>
      <button
        className="btn-outline h-8 text-[12.5px]"
        disabled={loading}
        onClick={() => setAsked(true)}
      >
        {loading ? "Carregando…" : `Mostrar ${count} concluídas mais antigas`}
      </button>
    </div>
  );
}

/**
 * Client total = hours on tasks/steps + free activities (entries without a task).
 * The list's "Horas das tarefas" only counts the first part, so both are shown here.
 */
function ClientHours({ clientId }: { clientId: string }) {
  const entries = useStore((s) => s.entries);
  const users = useStore((s) => s.people);
  const archived = useArchivedHours();
  const mine = entries.filter((e) => e.clientId === clientId);
  const oldFree = archived.freeByClient.get(clientId) ?? 0;
  const oldOnTasks = (archived.byClient.get(clientId) ?? 0) - oldFree;
  const onTasks = oldOnTasks + mine.filter((e) => e.taskId).reduce((a, e) => a + entryHours(e), 0);
  const free = mine.filter((e) => !e.taskId).sort((a, b) => b.start.localeCompare(a.start));
  const freeHours = oldFree + free.reduce((a, e) => a + entryHours(e), 0);
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-3 tnum">
      <span>
        Total do cliente <b className="text-ink">{fmtHM(onTasks + freeHours)}</b>
      </span>
      <span>= tarefas {fmtHM(onTasks)}</span>
      <span>+ atividades livres {fmtHM(freeHours)}</span>
      <Popover
        trigger={
          <button className="text-brand hover:underline" disabled={!free.length}>
            {free.length
              ? `ver ${free.length} ${free.length === 1 ? "apontamento livre" : "apontamentos livres"}`
              : ""}
          </button>
        }
      >
        {() => (
          <div className="w-[420px] p-2">
            <div className="label px-2 pb-1.5 pt-1">Atividades livres (sem tarefa)</div>
            <div className="max-h-72 overflow-y-auto">
              {free.map((e) => (
                <div
                  key={e.id}
                  className="flex items-center gap-3 rounded-md px-2 py-1.5 text-[12.5px] hover:bg-hover"
                >
                  <span className="w-12 shrink-0 text-ink-3 tnum">
                    {format(parseISO(e.start), "dd/MM")}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{e.description}</span>
                  <span className="shrink-0 text-ink-3">
                    {users.find((u) => u.id === e.userId)?.name.split(" ")[0]}
                  </span>
                  <span className="w-14 shrink-0 text-right font-medium tnum">
                    {fmtHM(entryHours(e))}
                  </span>
                </div>
              ))}
            </div>
            <p className="px-2 pt-2 text-[11.5px] text-ink-3">
              Entram no total do cliente e nos relatórios, mas não no “Horas das tarefas” da lista.
            </p>
          </div>
        )}
      </Popover>
    </div>
  );
}
