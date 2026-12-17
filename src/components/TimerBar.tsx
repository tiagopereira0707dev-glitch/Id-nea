import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Building2,
  Check,
  CornerDownRight,
  ListTree,
  Play,
  Search,
  Square,
  Tag as TagIcon,
  X,
} from "lucide-react";
import { format } from "date-fns";
import { useMe, useRunning, useStore } from "@/store/useStore";
import type { Client, Task } from "@/lib/types";
import { chipStyle, cn, entrySeconds, fmtClock } from "@/lib/utils";
import { effectiveWorkDate } from "@/lib/planning";
import { taskPath } from "@/lib/tasks";
import { Popover, useClickOutside, useNow } from "@/components/common";
import { requestStart, requestStop } from "./TimerFlow";

/** accent- and case-insensitive text for searching ("reuniao" finds "Reunião") */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function SearchList<T>({
  items,
  placeholder,
  filter,
  render,
  onPick,
  empty,
  header,
}: {
  items: T[];
  placeholder: string;
  filter: (item: T, q: string) => boolean;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
  empty: string;
  header?: ReactNode;
}) {
  const [q, setQ] = useState("");
  const list = items.filter((i) => !q.trim() || filter(i, norm(q.trim())));
  return (
    <div className="w-72">
      <div className="relative border-b border-line p-2">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && list[0] && onPick(list[0])}
          placeholder={placeholder}
          className="input h-8 pl-7"
        />
      </div>
      <div className="max-h-72 overflow-y-auto p-1">
        {header}
        {list.map((i, k) => (
          <button
            key={k}
            onClick={() => onPick(i)}
            className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-hover"
          >
            {render(i)}
          </button>
        ))}
        {!list.length && <p className="px-3 py-2 text-[12.5px] text-ink-3">{empty}</p>}
      </div>
    </div>
  );
}

/** Client selector with type-to-search (there will be many clients). */
export function ClientPicker({
  value,
  onChange,
  compact,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  compact?: boolean;
}) {
  const clients = useStore((s) => s.clients);
  const c = clients.find((x) => x.id === value);
  const active = clients.filter((x) => !x.archived).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Popover
      trigger={
        <button
          className={cn(
            "inline-flex h-9 max-w-[200px] items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium hover:bg-hover",
            c ? "text-ink" : "text-brand",
          )}
          title="Cliente"
        >
          {c ? (
            <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ background: c.color }} />
          ) : (
            <Building2 className="h-4 w-4 shrink-0" />
          )}
          {!compact && <span className="truncate">{c ? c.name : "Cliente"}</span>}
        </button>
      }
    >
      {(close) => (
        <SearchList<Client>
          items={active}
          placeholder="Buscar cliente…"
          filter={(x, q) => norm(x.name).includes(q)}
          empty="Nenhum cliente encontrado."
          onPick={(x) => {
            onChange(x.id);
            close();
          }}
          header={
            value ? (
              <button
                onClick={() => {
                  onChange(null);
                  close();
                }}
                className="w-full rounded-md px-3 py-1.5 text-left text-[13px] text-ink-3 hover:bg-hover"
              >
                Sem cliente
              </button>
            ) : null
          }
          render={(x) => (
            <>
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
                style={{ background: x.color }}
              />
              <span className="flex-1 truncate">{x.name}</span>
              {x.id === value && <Check className="h-3.5 w-3.5 text-brand" />}
            </>
          )}
        />
      )}
    </Popover>
  );
}

/**
 * Tag selector that shows the chosen tags by name (tags are required to start the timer).
 * `compact` keeps the icon-only look for dense rows.
 */
export function TagPicker({
  value,
  onChange,
  compact = false,
  invalid = false,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  compact?: boolean;
  invalid?: boolean;
}) {
  const tags = useStore((s) => s.tags);
  const active = tags.filter((t) => value.includes(t.id));
  return (
    <Popover
      align="right"
      trigger={
        compact ? (
          <button
            className={cn("icon-btn h-9 w-auto gap-1 px-2", active.length && "text-brand")}
            aria-label="Etiquetas"
          >
            <TagIcon className="h-4 w-4" />
            {active.length > 0 && <span className="text-[12px] font-medium">{active.length}</span>}
          </button>
        ) : (
          <button
            className={cn(
              "inline-flex h-9 max-w-[260px] items-center gap-1.5 rounded-lg px-2 text-[13px] hover:bg-hover",
              invalid && !active.length && "text-danger ring-1 ring-danger/50",
              !invalid && !active.length && "text-brand",
            )}
            aria-label="Etiquetas"
            title="Etiquetas (obrigatório)"
          >
            <TagIcon className="h-4 w-4 shrink-0" />
            {active.length ? (
              <span className="flex min-w-0 gap-1 overflow-hidden">
                {active.map((t) => (
                  <span
                    key={t.id}
                    className="chip h-6 shrink-0 text-[11.5px]"
                    style={chipStyle(t.color)}
                  >
                    {t.name}
                  </span>
                ))}
              </span>
            ) : (
              <span className="font-medium">Etiqueta *</span>
            )}
          </button>
        )
      }
    >
      {() => (
        <div className="w-52 p-1">
          {tags.map((t) => {
            const on = value.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() => onChange(on ? value.filter((x) => x !== t.id) : [...value, t.id])}
                className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-hover"
              >
                <span
                  className={cn(
                    "grid h-4 w-4 place-items-center rounded border",
                    on ? "border-brand-strong bg-brand-strong" : "border-line",
                  )}
                >
                  {on && <Check className="h-3 w-3 text-white" />}
                </span>
                <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                {t.name}
              </button>
            );
          })}
        </div>
      )}
    </Popover>
  );
}

/** One line identifying a task: "SEO · Site institucional" + client dot/name. */
function TaskLabel({ task, tasks, clients }: { task: Task; tasks: Task[]; clients: Client[] }) {
  const parent = task.parentId ? tasks.find((t) => t.id === task.parentId) : undefined;
  const client = clients.find((c) => c.id === task.clientId);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      {parent && <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
      <span className="truncate">{task.name}</span>
      {parent && <span className="truncate text-ink-3">· {parent.name}</span>}
      {client && (
        <span
          className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-[12px]"
          style={{ color: client.color }}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: client.color }} />
          {client.name}
        </span>
      )}
    </span>
  );
}

/** Searchable task selector (entry rows, edit dialog). Limited to the client when one is set. */
export function TaskPicker({
  clientId,
  value,
  onChange,
}: {
  clientId: string | null;
  value: string | null;
  onChange: (task: Task | null) => void;
}) {
  const tasks = useStore((s) => s.tasks);
  const clients = useStore((s) => s.clients);
  const statuses = useStore((s) => s.statuses);
  const doneIds = new Set(statuses.filter((x) => x.done).map((x) => x.id));
  const cur = tasks.find((t) => t.id === value);
  const list = tasks.filter(
    (t) => (!clientId || t.clientId === clientId) && (!doneIds.has(t.statusId) || t.id === value),
  );
  return (
    <Popover
      trigger={
        <button
          className={cn(
            "inline-flex h-9 max-w-full items-center gap-1.5 rounded-lg px-2 text-[13px] hover:bg-hover",
            cur ? "text-ink" : "text-ink-3",
          )}
          title={cur ? taskPath(cur, tasks, clients) : "Vincular a uma tarefa"}
        >
          <ListTree className="h-4 w-4 shrink-0" />
          <span className="truncate">{cur ? taskPath(cur, tasks, clients, false) : "Tarefa"}</span>
        </button>
      }
    >
      {(close) => (
        <div className="w-[380px]">
          <SearchList<Task>
            items={list}
            placeholder="Buscar tarefa ou etapa…"
            filter={(t, q) => norm(taskPath(t, tasks, clients) + " " + t.tema).includes(q)}
            empty="Nenhuma tarefa encontrada."
            onPick={(t) => {
              onChange(t);
              close();
            }}
            header={
              value ? (
                <button
                  onClick={() => {
                    onChange(null);
                    close();
                  }}
                  className="w-full rounded-md px-3 py-1.5 text-left text-[13px] text-ink-3 hover:bg-hover"
                >
                  Sem tarefa (só descrição)
                </button>
              ) : null
            }
            render={(t) => <TaskLabel task={t} tasks={tasks} clients={clients} />}
          />
        </div>
      )}
    </Popover>
  );
}

interface Suggestion {
  key: string;
  task: Task | null;
  description: string;
  clientId: string | null;
  tagIds: string[];
}

/**
 * Main field of the timer ("Em que você está trabalhando?"): type to find a task or step —
 * shown as "SEO · Site institucional · Vitta Saúde" — or keep a free description such as
 * "Reunião de alinhamento" (no task is created for it).
 */
export function ActivityInput({
  description,
  taskId,
  onDescription,
  onPick,
  onSubmit,
  className,
}: {
  description: string;
  taskId: string | null;
  onDescription: (text: string) => void;
  onPick: (s: {
    description: string;
    task: Task | null;
    clientId: string | null;
    tagIds: string[];
  }) => void;
  onSubmit?: () => void;
  className?: string;
}) {
  const me = useMe();
  const tasks = useStore((s) => s.tasks);
  const clients = useStore((s) => s.clients);
  const statuses = useStore((s) => s.statuses);
  const entries = useStore((s) => s.entries);
  const tags = useStore((s) => s.tags);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useClickOutside(box, () => setOpen(false), open);

  const suggestions = useMemo((): Suggestion[] => {
    const doneIds = new Set(statuses.filter((x) => x.done).map((x) => x.id));
    const q = norm(description.trim());
    const open = tasks.filter((t) => !doneIds.has(t.statusId));
    const today = format(new Date(), "yyyy-MM-dd");
    const taskHits = (
      q
        ? open.filter((t) => norm(taskPath(t, tasks, clients) + " " + t.tema).includes(q))
        : open.filter((t) => {
            const wd = effectiveWorkDate(t, today);
            return t.assigneeId === me.id && !!wd && wd <= today;
          })
    )
      // my own tasks first, then by name
      .sort(
        (a, b) =>
          Number(b.assigneeId === me.id) - Number(a.assigneeId === me.id) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 8)
      .map((t) => ({
        key: t.id,
        task: t,
        description: t.name,
        clientId: t.clientId,
        tagIds: t.tagIds,
      }));
    // recent free-text activities, like Clockify ("Facebook Ads · cliente")
    const seen = new Set<string>();
    const recent = entries
      .filter((e) => e.userId === me.id && !e.taskId && e.description)
      .sort((a, b) => b.start.localeCompare(a.start))
      .filter((e) => {
        const k = norm(e.description) + "|" + e.clientId;
        if (
          seen.has(k) ||
          (q &&
            !norm(
              e.description + " " + (clients.find((c) => c.id === e.clientId)?.name ?? ""),
            ).includes(q))
        )
          return false;
        seen.add(k);
        return true;
      })
      .slice(0, 4)
      .map((e) => ({
        key: "r" + e.id,
        task: null,
        description: e.description,
        clientId: e.clientId,
        tagIds: e.tagIds,
      }));
    return [...taskHits, ...recent];
  }, [description, tasks, clients, statuses, entries, me.id]);

  const pick = (s: Suggestion) => {
    onPick({ description: s.description, task: s.task, clientId: s.clientId, tagIds: s.tagIds });
    setOpen(false);
  };
  const linked = tasks.find((t) => t.id === taskId);

  return (
    <div ref={box} className={cn("relative min-w-0 flex-1", className)}>
      <div className="flex items-center">
        <input
          value={description}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onDescription(e.target.value);
            setHi(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setHi((h) => Math.min(h + 1, suggestions.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHi((h) => Math.max(h - 1, 0));
            } else if (e.key === "Enter") {
              const s = open ? suggestions[hi] : undefined;
              if (s && description.trim() && norm(s.description).includes(norm(description.trim())))
                pick(s);
              else {
                setOpen(false);
                onSubmit?.();
              }
            } else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Em que você está trabalhando?"
          className="h-10 min-w-0 flex-1 bg-transparent px-3 text-[14px] outline-none placeholder:text-ink-3"
          aria-label="Em que você está trabalhando?"
          aria-autocomplete="list"
          aria-expanded={open}
        />
        {linked && (
          <span
            className="mr-1 inline-flex max-w-[220px] shrink-0 items-center gap-1 rounded-md bg-brand/10 px-2 py-1 text-[11.5px] text-brand"
            title={taskPath(linked, tasks, clients)}
          >
            <ListTree className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{taskPath(linked, tasks, clients, false)}</span>
            <button
              onClick={() =>
                onPick({ description, task: null, clientId: linked.clientId, tagIds: [] })
              }
              className="ml-0.5 shrink-0 hover:text-ink"
              aria-label="Desvincular tarefa"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>
      {open && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-[70] mt-2 overflow-hidden rounded-xl border border-line bg-raised shadow-pop animate-fade-in">
          <div className="px-3 pb-1 pt-2 label">
            {description.trim() ? "Tarefas e atividades" : "Para hoje e atividades recentes"}
          </div>
          <div className="max-h-80 overflow-y-auto p-1">
            {suggestions.map((s, i) => (
              <button
                key={s.key}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHi(i)}
                onClick={() => pick(s)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[13px]",
                  i === hi ? "bg-hover" : "",
                )}
              >
                {s.task ? (
                  <TaskLabel task={s.task} tasks={tasks} clients={clients} />
                ) : (
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate">{s.description}</span>
                    {(() => {
                      const c = clients.find((x) => x.id === s.clientId);
                      return c ? (
                        <span
                          className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-[12px]"
                          style={{ color: c.color }}
                        >
                          <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                          {c.name}
                        </span>
                      ) : null;
                    })()}
                  </span>
                )}
                {s.tagIds.slice(0, 2).map((id) => {
                  const t = tags.find((x) => x.id === id);
                  return t ? (
                    <span
                      key={id}
                      className="chip h-5 shrink-0 text-[10.5px]"
                      style={chipStyle(t.color)}
                    >
                      {t.name}
                    </span>
                  ) : null;
                })}
              </button>
            ))}
          </div>
          {description.trim() && (
            <div className="border-t border-line px-3 py-2 text-[11.5px] text-ink-3">
              Enter usa “{description.trim()}” como descrição livre (sem criar tarefa).
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Clockify-style quick bar. The description field is the main input: search a task or step,
 * or write a free activity and pick the client.
 */
export function TimerBar() {
  const running = useRunning();
  const tasks = useStore((s) => s.tasks);
  const clients = useStore((s) => s.clients);
  const now = useNow();
  const [desc, setDesc] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);

  const start = () => {
    const t = tasks.find((x) => x.id === taskId);
    // tags are required and a "Pendente" task may switch to "Em andamento" — handled by the flow
    requestStart({
      description: desc.trim() || t?.name || "Sem descrição",
      clientId,
      taskId,
      tagIds,
    });
    setDesc("");
    setClientId(null);
    setTaskId(null);
    setTagIds([]);
  };

  if (running) {
    const task = tasks.find((x) => x.id === running.taskId);
    const c = clients.find((x) => x.id === running.clientId);
    return (
      <div className="card flex flex-wrap items-center gap-3 p-2 pl-4 ring-1 ring-brand/40">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full rounded-full bg-danger animate-pulse2" />
          <span className="relative h-2.5 w-2.5 rounded-full bg-danger" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{running.description}</div>
          <div className="flex items-center gap-1.5 truncate text-[12px] text-ink-2">
            {c && (
              <span className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: c.color }} />
            )}
            {task ? taskPath(task, tasks, clients) : c?.name}
          </div>
        </div>
        <span className="px-2 font-display text-[22px] font-semibold tracking-tight tnum">
          {fmtClock(entrySeconds(running, now))}
        </span>
        <button
          onClick={requestStop}
          className="btn h-10 bg-danger px-5 text-white hover:brightness-110"
        >
          <Square className="h-4 w-4 fill-current" />
          Parar
        </button>
      </div>
    );
  }

  return (
    <div className="card flex flex-wrap items-center gap-1 p-2 sm:flex-nowrap">
      <ActivityInput
        className="basis-full sm:basis-auto"
        description={desc}
        taskId={taskId}
        onDescription={(text) => {
          setDesc(text);
          // editing the text after choosing a task turns it back into a free description
          const linked = tasks.find((t) => t.id === taskId);
          if (linked && text !== linked.name) setTaskId(null);
        }}
        onPick={({ description, task, clientId: cid, tagIds: tg }) => {
          setDesc(description);
          setTaskId(task?.id ?? null);
          setClientId(cid);
          setTagIds((cur) => [...new Set([...cur, ...tg])]);
        }}
        onSubmit={start}
      />
      <ClientPicker
        value={clientId}
        onChange={(id) => {
          setClientId(id);
          // never keep a task from another client
          const linked = tasks.find((t) => t.id === taskId);
          if (linked && linked.clientId !== id) setTaskId(null);
        }}
      />
      <TagPicker value={tagIds} onChange={setTagIds} />
      <span className="mx-2 hidden h-6 w-px bg-line sm:block" />
      <span className="px-2 font-display text-[18px] font-semibold text-ink-2 tnum">00:00:00</span>
      <button onClick={start} className="btn-primary ml-auto h-10 px-5 sm:ml-0">
        <Play className="h-4 w-4 fill-current" />
        Iniciar
      </button>
    </div>
  );
}

/** Compact running-timer indicator for the top bar. */
export function TimerChip() {
  const running = useRunning();
  const now = useNow();
  if (!running) {
    return (
      <Link to="/horas" className="btn-outline hidden h-9 sm:inline-flex">
        <Play className="h-3.5 w-3.5 fill-current text-brand" />
        Iniciar timer
      </Link>
    );
  }
  return (
    <div className="flex h-9 items-center gap-2 rounded-lg bg-brand/10 pl-3 pr-1 ring-1 ring-brand/30">
      <span className="h-2 w-2 rounded-full bg-danger animate-pulse2" />
      <span className="hidden max-w-[160px] truncate text-[12.5px] text-ink-2 md:block">
        {running.description}
      </span>
      <span className="font-display text-[14px] font-semibold tnum">
        {fmtClock(entrySeconds(running, now))}
      </span>
      <button
        onClick={requestStop}
        className="grid h-7 w-7 place-items-center rounded-md bg-danger text-white hover:brightness-110"
        aria-label="Parar timer"
      >
        <Square className="h-3 w-3 fill-current" />
      </button>
    </div>
  );
}
