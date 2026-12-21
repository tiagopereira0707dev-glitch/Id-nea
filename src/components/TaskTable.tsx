import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CalendarRange,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Columns3,
  CornerDownRight,
  GripVertical,
  Plus,
  RotateCcw,
  Tag as TagIcon,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { useIsGuest, useMe, useStore } from "@/store/useStore";
import type { Task } from "@/lib/types";
import { chipStyle, cn, dayLabel, fmtHM, isOverdue } from "@/lib/utils";
import { Popover, StatusSelect, UrgentTag } from "./common";
import { AssigneePicker, changeStatus, DoneToggle, TaskMeta, useTaskDone } from "./TaskBits";
import { HoursInput } from "./HoursInput";
import { DateField } from "./DatePicker";
import { childrenOf, rollup, taskById } from "@/lib/tasks";
import {
  directReference,
  effectiveWorkDate,
  hoursOnDay,
  planBlock,
  reference,
} from "@/lib/planning";
import { todayISO } from "@/lib/recurrence";
import { TaskSelectionBar } from "./TaskSelectionBar";

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

export type ColumnId =
  | "workDate"
  | "dueDate"
  | "client"
  | "status"
  | "assignee"
  | "tema"
  | "tags"
  | "estimate"
  | "worked";

const COLUMN_DEFS: Record<ColumnId, { label: string; width: number; align?: "right" }> = {
  workDate: { label: "Data de trabalho", width: 124 },
  dueDate: { label: "Prazo máx.", width: 112 },
  client: { label: "Cliente", width: 170 },
  status: { label: "Status", width: 180 },
  assignee: { label: "Responsável", width: 160 },
  tema: { label: "Tema", width: 200 },
  tags: { label: "Etiquetas", width: 150 },
  estimate: { label: "Horas", width: 104, align: "right" },
  worked: { label: "Trabalhado", width: 112, align: "right" },
};

const NAME_MIN = 220;

const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

/** the value a column is sorted by; empty values always go last */
function sortKey(
  t: Task,
  col: SortCol,
  ctx: {
    clientName: (id: string) => string;
    statusOrder: (id: string) => number;
    personName: (id: string | null) => string;
    worked: (id: string) => number;
  },
): string | number | null {
  switch (col) {
    case "name":
      return t.name || null;
    case "workDate":
      return t.workDate ? `${t.workDate} ${t.workTime ?? "99:99"}` : null;
    case "dueDate":
      return t.dueDate ? `${t.dueDate} ${t.dueTime ?? "99:99"}` : null;
    case "client":
      return ctx.clientName(t.clientId) || null;
    case "status":
      return ctx.statusOrder(t.statusId);
    case "assignee":
      return t.assigneeId ? ctx.personName(t.assigneeId) || null : null;
    case "tema":
      return t.tema || null;
    case "tags":
      return t.tagIds.length || null;
    case "estimate":
      return t.estimateHours;
    case "worked":
      return ctx.worked(t.id);
  }
}

function sortTasks(
  list: Task[],
  sort: { col: SortCol; dir: "asc" | "desc" },
  ctx: Parameters<typeof sortKey>[2],
) {
  const dir = sort.dir === "asc" ? 1 : -1;
  return list
    .map((t) => ({ t, k: sortKey(t, sort.col, ctx) }))
    .sort((a, b) => {
      if (a.k === null || b.k === null) return a.k === b.k ? 0 : a.k === null ? 1 : -1;
      const c =
        typeof a.k === "number" && typeof b.k === "number"
          ? a.k - b.k
          : collator.compare(String(a.k), String(b.k));
      return c * dir;
    })
    .map((x) => x.t);
}

type SortCol = ColumnId | "name";
type SelectFn = (id: string, e: { ctrl: boolean; shift: boolean; plain?: boolean }) => void;
interface ColumnPrefs {
  order: ColumnId[];
  hidden: ColumnId[];
  widths: Partial<Record<ColumnId | "name", number>>;
  /** click on a column title: ascending, then descending, then the list's own order */
  sort?: { col: SortCol; dir: "asc" | "desc" } | null;
}

/** Column choice, order and widths, saved per person and per screen. */
function useColumnPrefs(storageKey: string, defaults: ColumnId[]) {
  const me = useMe();
  const key = `idonea-cols:${storageKey}:${me.id}`;
  const fresh = useCallback(
    (): ColumnPrefs => ({
      order: [
        ...defaults,
        ...(Object.keys(COLUMN_DEFS) as ColumnId[]).filter((c) => !defaults.includes(c)),
      ],
      hidden: (Object.keys(COLUMN_DEFS) as ColumnId[]).filter((c) => !defaults.includes(c)),
      widths: {},
    }),
    [defaults],
  );
  const [prefs, setPrefs] = useState<ColumnPrefs>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const saved = JSON.parse(raw) as ColumnPrefs;
        const known = Object.keys(COLUMN_DEFS) as ColumnId[];
        const order = [
          ...saved.order.filter((c) => known.includes(c)),
          ...known.filter((c) => !saved.order.includes(c)),
        ];
        return { ...saved, order };
      }
    } catch {
      /* ignore */
    }
    return fresh();
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(prefs));
    } catch {
      /* private mode */
    }
  }, [key, prefs]);
  return { prefs, setPrefs, reset: () => setPrefs(fresh()) };
}

function ColumnsMenu({
  prefs,
  setPrefs,
  reset,
}: {
  prefs: ColumnPrefs;
  setPrefs: (p: ColumnPrefs) => void;
  reset: () => void;
}) {
  const move = (id: ColumnId, dir: -1 | 1) => {
    const order = [...prefs.order];
    const i = order.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j]!, order[i]!];
    setPrefs({ ...prefs, order });
  };
  return (
    <Popover
      align="right"
      trigger={
        <button className="btn-outline h-9">
          <Columns3 className="h-4 w-4" />
          Colunas
        </button>
      }
    >
      {() => (
        <div className="w-64 p-1.5">
          <div className="label px-2 pb-1.5 pt-1">Colunas visíveis</div>
          {prefs.order.map((id, i) => {
            const on = !prefs.hidden.includes(id);
            return (
              <div
                key={id}
                className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
              >
                <button
                  onClick={() =>
                    setPrefs({
                      ...prefs,
                      hidden: on ? [...prefs.hidden, id] : prefs.hidden.filter((h) => h !== id),
                    })
                  }
                  className="flex flex-1 items-center gap-2 text-left text-[13px]"
                >
                  <span
                    className={cn(
                      "grid h-4 w-4 place-items-center rounded border",
                      on ? "border-brand-strong bg-brand-strong" : "border-line",
                    )}
                  >
                    {on && <Check className="h-3 w-3 text-white" />}
                  </span>
                  {COLUMN_DEFS[id].label}
                </button>
                <button
                  disabled={i === 0}
                  onClick={() => move(id, -1)}
                  className="text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink disabled:opacity-0"
                  aria-label="Mover para cima"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  disabled={i === prefs.order.length - 1}
                  onClick={() => move(id, 1)}
                  className="text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink disabled:opacity-0"
                  aria-label="Mover para baixo"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
          <div className="mt-1 border-t border-line pt-1">
            <button
              onClick={reset}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-ink-2 hover:bg-hover"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar padrão
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}

// ---------------------------------------------------------------------------
// Editable cells
// ---------------------------------------------------------------------------

export function TaskTagsCell({ task }: { task: Task }) {
  const tags = useStore((s) => s.tags);
  const updateTask = useStore((s) => s.updateTask);
  const guest = useIsGuest();
  const current = task.tagIds ?? [];
  if (guest)
    return (
      <span className="flex h-7 w-full min-w-0 items-center gap-1 overflow-hidden px-1">
        {current.map((id) => {
          const t = tags.find((x) => x.id === id);
          return t ? (
            <span key={id} className="chip h-5 shrink-0 text-[11px]" style={chipStyle(t.color)}>
              {t.name}
            </span>
          ) : null;
        })}
      </span>
    );
  return (
    <Popover
      trigger={
        <button className="flex h-7 w-full min-w-0 items-center gap-1 overflow-hidden rounded-md px-1 hover:bg-hover">
          {current.length ? (
            current.map((id) => {
              const t = tags.find((x) => x.id === id);
              return t ? (
                <span key={id} className="chip h-5 shrink-0 text-[11px]" style={chipStyle(t.color)}>
                  {t.name}
                </span>
              ) : null;
            })
          ) : (
            <TagIcon className="h-3.5 w-3.5 text-ink-3 opacity-0 group-hover/row:opacity-100" />
          )}
        </button>
      }
    >
      {() => (
        <div className="w-52 p-1">
          {tags.map((t) => {
            const on = current.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() =>
                  updateTask(task.id, {
                    tagIds: on ? current.filter((x) => x !== t.id) : [...current, t.id],
                  })
                }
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

function Cell({
  task,
  col,
  worked,
  rolledEstimate,
}: {
  task: Task;
  col: ColumnId;
  worked: number;
  /** set for a delivery with steps: its overall forecast */
  rolledEstimate?: number | undefined;
}) {
  const updateTask = useStore((s) => s.updateTask);
  const hasSteps = useStore((s) => childrenOf(s.tasks, task.id).length > 0);
  const today = todayISO();
  const workDate = effectiveWorkDate(task, today);
  const client = useStore((s) => s.clients.find((c) => c.id === task.clientId));
  const done = useTaskDone(task);
  const guest = useIsGuest();
  switch (col) {
    case "workDate":
      return (
        <DateField
          readOnly={guest}
          allowRepeat
          ariaLabel={`Data de trabalho de ${task.name}`}
          value={{
            date: workDate,
            time: task.workTime ?? null,
            recurrence: task.recurrence ?? null,
          }}
          onChange={(v) =>
            updateTask(task.id, {
              workDate: v.date,
              workTime: v.date ? v.time : null,
              recurrence: v.date ? (v.recurrence ?? null) : null,
            })
          }
          tone={
            done
              ? undefined
              : dayLabel(workDate) === "Hoje"
                ? "today-ok"
                : isOverdue(workDate)
                  ? "late"
                  : undefined
          }
        />
      );
    case "dueDate": {
      const late =
        !done &&
        !!task.dueDate &&
        (isOverdue(task.dueDate) || (!!task.workDate && task.workDate > task.dueDate));
      return (
        <DateField
          readOnly={guest}
          ariaLabel={`Prazo máximo de ${task.name}`}
          value={{ date: task.dueDate, time: task.dueTime ?? null }}
          onChange={(v) =>
            updateTask(task.id, { dueDate: v.date, dueTime: v.date ? v.time : null })
          }
          tone={late ? "late" : undefined}
        />
      );
    }
    case "client":
      if (!client) return null;
      return (
        <Link
          to="/clientes/$id"
          params={{ id: client.id }}
          className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-[13px] hover:bg-hover hover:underline"
          title={`Abrir a página de ${client.name}`}
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
            style={{ background: client.color }}
          />
          <span className="truncate">{client.name}</span>
        </Link>
      );
    case "status":
      return <StatusSelect value={task.statusId} onChange={(v) => changeStatus(task.id, v)} />;
    case "assignee":
      return <AssigneePicker task={task} />;
    case "tema":
      return <span className="truncate px-1.5 text-[13px] text-ink-2">{task.tema}</span>;
    case "tags":
      return <TaskTagsCell task={task} />;
    case "estimate": {
      if (task.plan?.days.length) {
        const block = planBlock(task.plan, today)!;
        return (
          <span
            className="flex w-full items-center justify-end gap-1 truncate whitespace-nowrap px-1 text-right text-[13px] tnum"
            title={`Distribuído em ${task.plan.days.length} dia(s) útil(eis): ${fmtHM(block.hours)} em ${block.date.slice(8, 10)}/${block.date.slice(5, 7)} · referência ${fmtHM(task.plan.originalTotal)}`}
          >
            <CalendarRange className="h-3 w-3 shrink-0 text-ink-3" />
            {fmtHM(block.hours)}
          </span>
        );
      }
      // a delivery only takes its direct work to the pauta; the overall forecast lives in
      // the task panel ("Previsão geral") and is never added to the column again
      if (rolledEstimate !== undefined || hasSteps)
        return (
          <HoursInput
            value={task.directHours ?? 0}
            onChange={(v) => updateTask(task.id, { directHours: v > 0 ? v : null })}
            title={`Trabalho direto nesta tarefa (ocupa a pauta). Previsão geral da entrega: ${fmtHM(rolledEstimate ?? task.estimateHours)}`}
          />
        );
      return (
        <HoursInput
          value={task.estimateHours}
          onChange={(v) => updateTask(task.id, { estimateHours: v })}
        />
      );
    }
    case "worked": {
      const est = rolledEstimate ?? (hasSteps ? directReference(task) : reference(task));
      const over = est > 0 && worked > est;
      return (
        <span
          className={cn(
            "w-full truncate whitespace-nowrap px-1 text-right tnum text-[13px]",
            over ? "font-medium text-warn" : worked ? "text-ink" : "text-ink-3",
          )}
          title={over ? "Acima da estimativa" : undefined}
        >
          {worked ? fmtHM(worked) : "—"}
        </span>
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------

export interface TaskGroup {
  id: string;
  name: string;
  tasks: Task[];
  color?: string | undefined;
}

export function TaskTable({
  storageKey,
  defaultColumns,
  groups,
  worked,
  onMove,
  onAddTask,
  groupMenu,
  onRenameGroup,
  toolbar,
  emptyText = "Nenhuma tarefa.",
  nestSteps = false,
  totalLabel = "TOT",
  totalTitle,
}: {
  storageKey: string;
  defaultColumns: ColumnId[];
  groups: TaskGroup[];
  worked: Map<string, number>;
  /** enables drag and drop; beforeId null = end of group */
  onMove?: ((taskId: string, groupId: string, beforeId: string | null) => void) | undefined;
  /** quick create; resolving false keeps the typed text so it can be tried again */
  onAddTask?: ((groupId: string, name: string) => void | Promise<boolean>) | undefined;
  groupMenu?: ((group: TaskGroup, index: number) => ReactNode) | undefined;
  onRenameGroup?: ((groupId: string, name: string) => void) | undefined;
  toolbar?: ReactNode;
  emptyText?: string;
  /** client lists: steps are listed under their delivery, which shows the summed hours */
  nestSteps?: boolean;
  /** what the group total is (e.g. "Horas das tarefas") */
  totalLabel?: string;
  totalTitle?: string;
}) {
  const { prefs, setPrefs, reset } = useColumnPrefs(storageKey, defaultColumns);
  const guest = useIsGuest();
  const clients = useStore((s) => s.clients);
  const statuses = useStore((s) => s.statuses);
  const people = useStore((s) => s.people);
  const sort = prefs.sort ?? null;
  // sorted inside each group; the manual order (drag and drop) is back when sorting is off
  const shown = useMemo(() => {
    if (!sort) return groups;
    const ctx = {
      clientName: (id: string) => clients.find((c) => c.id === id)?.name ?? "",
      statusOrder: (id: string) => statuses.find((x) => x.id === id)?.order ?? 0,
      personName: (id: string | null) => people.find((u) => u.id === id)?.name ?? "",
      worked: (id: string) => worked.get(id) ?? 0,
    };
    return groups.map((g) => ({ ...g, tasks: sortTasks(g.tasks, sort, ctx) }));
  }, [groups, sort, clients, statuses, people, worked]);
  const resizedAt = useRef(0);
  const toggleSort = (col: SortCol) =>
    // the click that ends a width drag is not a sort
    Date.now() - resizedAt.current > 300 &&
    setPrefs({
      ...prefsRef.current,
      sort:
        sort?.col !== col ? { col, dir: "asc" } : sort.dir === "asc" ? { col, dir: "desc" } : null,
    });

  // selection, as in Asana: a click selects the row (and opens the task),
  // Ctrl/Cmd + click adds or removes tasks one by one, Shift + click a range
  const [selected, setSelected] = useState<string[]>([]);
  // a plain click selects one row without showing the batch bar
  const [single, setSingle] = useState(false);
  const anchor = useRef<string | null>(null);
  const rendered = useRef(new Map<string, string[]>());
  const clearSelection = useCallback(() => setSelected([]), []);
  const select = useCallback(
    (id: string, e: { ctrl: boolean; shift: boolean; plain?: boolean }) => {
      if (e.plain) {
        anchor.current = id;
        setSingle(true);
        setSelected([id]);
        return;
      }
      setSingle(false);
      if (e.shift && anchor.current) {
        const flat = [...rendered.current.values()].flat();
        const a = flat.indexOf(anchor.current);
        const b = flat.indexOf(id);
        if (a >= 0 && b >= 0) {
          const range = flat.slice(Math.min(a, b), Math.max(a, b) + 1);
          setSelected((cur) => (e.ctrl ? [...new Set([...cur, ...range])] : range));
          return;
        }
      }
      anchor.current = id;
      setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    },
    [],
  );
  const allTasks = useStore((s) => s.tasks);
  /** what a drag starting on this row carries: the whole selection (in screen order) or just the row */
  const dragSet = useCallback(
    (id: string) => {
      if (selected.length < 2 || !selected.includes(id)) return [id];
      const nested = (x: string) => nestSteps && !!allTasks.find((t) => t.id === x)?.parentId;
      return [...rendered.current.values()]
        .flat()
        .filter((x) => selected.includes(x) && !nested(x));
    },
    [selected, nestSteps, allTasks],
  );
  // tasks that left the list (filters, deleted) leave the selection too
  useEffect(() => {
    const visible = new Set(groups.flatMap((g) => g.tasks.map((t) => t.id)));
    setSelected((cur) => {
      const next = cur.filter(
        (id) => visible.has(id) || [...rendered.current.values()].some((l) => l.includes(id)),
      );
      return next.length === cur.length ? cur : next;
    });
  }, [groups]);
  // guests never see hours
  const cols = prefs.order.filter(
    (c) => !prefs.hidden.includes(c) && !(guest && (c === "estimate" || c === "worked")),
  );
  const width = (c: ColumnId | "name") =>
    prefs.widths[c] ?? (c === "name" ? 300 : COLUMN_DEFS[c].width);
  const template = [
    `minmax(${NAME_MIN}px, ${width("name")}px)`,
    ...cols.map((c) => `${width(c)}px`),
    "minmax(0,1fr)",
  ].join(" ");
  const minWidth = Math.max(NAME_MIN, width("name")) + cols.reduce((a, c) => a + width(c), 0) + 24;

  // column resize
  const drag = useRef<{ col: ColumnId | "name"; x: number; w: number } | null>(null);
  const startResize = (col: ColumnId | "name", e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    drag.current = { col, x: e.clientX, w: width(col) };
    const onMove = (ev: MouseEvent) => {
      const d = drag.current;
      if (!d) return;
      const w = Math.max(d.col === "name" ? NAME_MIN : 64, d.w + ev.clientX - d.x);
      setPrefs({ ...prefsRef.current, widths: { ...prefsRef.current.widths, [d.col]: w } });
    };
    const onUp = () => {
      drag.current = null;
      resizedAt.current = Date.now();
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [dragCol, setDragCol] = useState<ColumnId | null>(null);
  const [overCol, setOverCol] = useState<ColumnId | null>(null);

  const estimateIdx = cols.indexOf("estimate");
  const workedIdx = cols.indexOf("worked");
  // the "TOT" label sits in the column just before the first hours column
  const firstHours = [estimateIdx, workedIdx].filter((i) => i >= 0).sort((a, b) => a - b)[0];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
        {toolbar}
        <ColumnsMenu prefs={prefs} setPrefs={setPrefs} reset={reset} />
      </div>
      {/* scrolls on its own so the column titles stay on top, also when scrolling sideways */}
      <div className="max-h-[calc(100dvh-7.5rem)] overflow-auto rounded-xl border border-line bg-surface">
        <div style={{ minWidth }}>
          <div
            className="sticky top-0 z-20 grid h-10 items-center border-b border-line bg-raised text-[12px] font-medium text-ink-3"
            style={{ gridTemplateColumns: template }}
          >
            <HeaderCell
              label="Nome"
              className="pl-12"
              onResize={(e) => startResize("name", e)}
              sort={sort?.col === "name" ? sort.dir : null}
              onSort={() => toggleSort("name")}
            />
            {cols.map((c) => (
              <HeaderCell
                key={c}
                sort={sort?.col === c ? sort.dir : null}
                onSort={() => toggleSort(c)}
                label={COLUMN_DEFS[c].label}
                className={COLUMN_DEFS[c].align === "right" ? "justify-end text-right" : ""}
                onResize={(e) => startResize(c, e)}
                dragging={dragCol === c}
                dropTarget={overCol === c && dragCol !== c}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/column", c);
                  e.dataTransfer.effectAllowed = "move";
                  setDragCol(c);
                }}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes("text/column")) return;
                  e.preventDefault();
                  setOverCol(c);
                }}
                onDrop={(e) => {
                  const from = e.dataTransfer.getData("text/column") as ColumnId;
                  e.preventDefault();
                  setDragCol(null);
                  setOverCol(null);
                  if (!from || from === c) return;
                  // dropping on a column puts the dragged one in its place
                  const order = prefs.order.filter((x) => x !== from);
                  const at =
                    order.indexOf(c) + (prefs.order.indexOf(from) < prefs.order.indexOf(c) ? 1 : 0);
                  order.splice(at, 0, from);
                  setPrefs({ ...prefs, order });
                }}
                onDragEnd={() => {
                  setDragCol(null);
                  setOverCol(null);
                }}
              />
            ))}
            <div />
          </div>
          {shown.map((g, i) => (
            <Group
              key={g.id}
              group={g}
              index={i}
              cols={cols}
              template={template}
              worked={worked}
              onMove={onMove}
              sorted={!!sort}
              selected={selected}
              onSelect={guest ? undefined : select}
              dragSet={dragSet}
              rendered={rendered.current}
              onAddTask={onAddTask}
              menu={groupMenu?.(g, i)}
              onRename={onRenameGroup}
              totLabelIdx={firstHours === undefined ? -1 : firstHours}
              nestSteps={nestSteps}
              totalLabel={totalLabel}
              totalTitle={totalTitle}
            />
          ))}
          {!groups.some((g) => g.tasks.length) && !onAddTask && (
            <p className="px-5 py-10 text-center text-[13px] text-ink-3">{emptyText}</p>
          )}
        </div>
      </div>
      {sort && onMove && (
        <p className="mt-1.5 text-[12px] text-ink-3">
          Ordenado por {sort.col === "name" ? "Nome" : COLUMN_DEFS[sort.col].label} (
          {sort.dir === "asc" ? "crescente" : "decrescente"}). Arrastar para outra seção continua
          funcionando; para mudar a ordem dentro da seção,{" "}
          <button className="text-brand hover:underline" onClick={() => toggleSort(sort.col)}>
            {sort.dir === "asc" ? "inverta" : "remova"}
          </button>{" "}
          a ordenação{sort.dir === "asc" ? " e clique de novo para removê-la" : ""}.
        </p>
      )}
      <TaskSelectionBar
        ids={single ? [] : selected}
        onClear={clearSelection}
        groups={onMove ? groups.map((g) => ({ id: g.id, name: g.name })) : undefined}
        onMove={onMove}
        movesSteps={!nestSteps}
      />
    </div>
  );
}

function HeaderCell({
  label,
  className,
  onResize,
  sort,
  onSort,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  dragging,
  dropTarget,
}: {
  label: string;
  className?: string;
  onResize: (e: React.MouseEvent) => void;
  sort?: "asc" | "desc" | null;
  onSort?: () => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  dragging?: boolean;
  dropTarget?: boolean;
}) {
  return (
    <div
      draggable={!!onDragStart}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onClick={onSort}
      aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : undefined}
      title={
        onSort
          ? `Clique para ordenar${onDragStart ? " · arraste para mudar a posição da coluna" : ""}`
          : undefined
      }
      className={cn(
        "relative flex h-full items-center gap-1 truncate border-r border-line/60 px-2.5",
        onSort && "cursor-pointer select-none hover:text-ink",
        onDragStart && "active:cursor-grabbing",
        sort && "text-brand",
        dragging && "opacity-40",
        dropTarget && "bg-brand/15 shadow-[inset_2px_0_0_0_rgb(var(--brand))]",
        className,
      )}
    >
      <span className="truncate">{label}</span>
      {sort === "asc" && <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-label="crescente" />}
      {sort === "desc" && <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-label="decrescente" />}
      <span
        onClick={(e) => e.stopPropagation()}
        onMouseDown={onResize}
        className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize hover:bg-brand/40"
        title="Arraste para ajustar a largura"
      />
    </div>
  );
}

function Group({
  group,
  index,
  cols,
  template,
  worked,
  onMove,
  onAddTask,
  menu,
  onRename,
  totLabelIdx,
  nestSteps,
  totalLabel,
  totalTitle,
  selected,
  onSelect,
  dragSet,
  rendered,
  sorted,
}: {
  sorted: boolean;
  selected: string[];
  onSelect: SelectFn | undefined;
  dragSet: (id: string) => string[];
  rendered: Map<string, string[]>;
  group: TaskGroup;
  index: number;
  cols: ColumnId[];
  template: string;
  worked: Map<string, number>;
  onMove?: ((taskId: string, groupId: string, beforeId: string | null) => void) | undefined;
  onAddTask?: ((groupId: string, name: string) => void | Promise<boolean>) | undefined;
  menu: ReactNode;
  onRename?: ((groupId: string, name: string) => void) | undefined;
  totLabelIdx: number;
  nestSteps: boolean;
  totalLabel: string;
  totalTitle?: string | undefined;
}) {
  const me = useMe();
  const allTasks = useStore((s) => s.tasks);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const stepsOf = (id: string) => (nestSteps ? childrenOf(allTasks, id) : []);
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(group.name);
  const [adding, setAdding] = useState("");
  const [dropAt, setDropAtState] = useState<string | null | undefined>(undefined);
  // the drop handler reads the ref: dragover and drop can fire before React re-renders
  const dropRef = useRef<string | null | undefined>(undefined);
  const setDropAt = (v: string | null | undefined) => {
    dropRef.current = v;
    setDropAtState(v);
  };
  useEffect(() => setName(group.name), [group.name]);
  // the order on screen, for Shift + click ranges
  rendered.set(
    group.id,
    open
      ? group.tasks.flatMap((t) => [
          t.id,
          ...(collapsed.has(t.id) ? [] : stepsOf(t.id).map((st) => st.id)),
        ])
      : [],
  );
  useEffect(() => () => void rendered.delete(group.id), [rendered, group.id]);

  // a delivery already includes its steps, so each time entry is counted once
  const totals = useMemo(() => {
    const r = group.tasks.map((t) => (nestSteps ? rollup(t, allTasks, worked) : null));
    const today = todayISO();
    // the Horas total is the sum of what the column shows on each row (the pauta): a
    // delivery's direct work, a distributed task's block of the day, otherwise Horas; with
    // nested steps, theirs too (even when collapsed)
    const shown = (t: Task) => hoursOnDay(t, childrenOf(allTasks, t.id).length > 0, today);
    return {
      estimate: group.tasks.reduce(
        (a, t) => a + shown(t) + stepsOf(t.id).reduce((b, st) => b + shown(st), 0),
        0,
      ),
      worked: group.tasks.reduce((a, t, i) => a + (r[i]?.worked ?? worked.get(t.id) ?? 0), 0),
    };
  }, [group.tasks, worked, nestSteps, allTasks]);

  const drop = (e: React.DragEvent) => {
    if (!onMove) return;
    e.preventDefault();
    let ids: string[] = [];
    try {
      ids = JSON.parse(e.dataTransfer.getData("text/tasks") || "[]") as string[];
    } catch {
      /* not ours */
    }
    if (!ids.length) {
      const one = e.dataTransfer.getData("text/task");
      if (one) ids = [one];
    }
    // a sorted list only takes tasks from other sections (their order comes from the sort)
    if (sorted && ids.every((id) => group.tasks.some((t) => t.id === id))) {
      setDropAt(undefined);
      return;
    }
    // dropping on one of the dragged rows: the set lands before the next row that stays
    let before = sorted ? null : (dropRef.current ?? null);
    if (before && ids.includes(before)) {
      const list = group.tasks.map((t) => t.id);
      before = list.slice(list.indexOf(before)).find((x) => !ids.includes(x)) ?? null;
    }
    // each one goes in front of the same row, so the set keeps its order
    ids.forEach((id) => onMove(id, group.id, before));
    setDropAt(undefined);
  };

  return (
    <div
      onDragOver={(e) => onMove && e.preventDefault()}
      onDrop={drop}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(undefined);
      }}
    >
      <div
        className={cn("group flex items-center gap-2 px-2 pb-1.5", index === 0 ? "pt-4" : "pt-6")}
      >
        <button
          onClick={() => setOpen(!open)}
          className="icon-btn h-7 w-7"
          aria-label={open ? "Recolher" : "Expandir"}
        >
          <ChevronDown className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")} />
        </button>
        {group.color && (
          <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: group.color }} />
        )}
        {editing && onRename ? (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              onRename(group.id, name.trim() || group.name);
              setEditing(false);
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="input h-8 w-72 font-display text-[15px] font-semibold"
          />
        ) : (
          <h3
            onDoubleClick={() => onRename && setEditing(true)}
            className={cn("text-[15px] font-semibold", onRename && "cursor-text")}
          >
            {group.name}
          </h3>
        )}
        <span className="text-[12px] text-ink-3 tnum">{group.tasks.length}</span>
        {menu && (
          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100">{menu}</div>
        )}
      </div>

      {open && (
        <>
          {group.tasks.map((t) => {
            const steps = stepsOf(t.id);
            const r = steps.length ? rollup(t, allTasks, worked) : null;
            const expanded = !collapsed.has(t.id);
            return (
              <div key={t.id}>
                <Row
                  task={t}
                  cols={cols}
                  template={template}
                  worked={r?.worked ?? worked.get(t.id) ?? 0}
                  rolledEstimate={r?.estimate}
                  stepCount={steps.length}
                  expanded={expanded}
                  onToggle={() =>
                    setCollapsed((c) => {
                      const n = new Set(c);
                      if (n.has(t.id)) n.delete(t.id);
                      else n.add(t.id);
                      return n;
                    })
                  }
                  draggable={!!onMove}
                  dragSet={dragSet}
                  selected={selected.includes(t.id)}
                  onSelect={onSelect}
                  dropBefore={dropAt === t.id}
                  onDragOver={(e) => {
                    if (!onMove) return;
                    e.preventDefault();
                    e.stopPropagation();
                    // sorted: the whole section is the target, shown by the line at its end
                    setDropAt(sorted ? null : t.id);
                  }}
                />
                {expanded &&
                  steps.map((st) => (
                    <Row
                      key={st.id}
                      task={st}
                      cols={cols}
                      template={template}
                      worked={worked.get(st.id) ?? 0}
                      isStep
                      selected={selected.includes(st.id)}
                      onSelect={onSelect}
                      draggable={false}
                      dragSet={dragSet}
                      dropBefore={false}
                      onDragOver={() => {}}
                    />
                  ))}
              </div>
            );
          })}
          <div
            onDragOver={(e) => {
              if (!onMove) return;
              e.preventDefault();
              e.stopPropagation();
              setDropAt(null);
            }}
            className={cn(
              "relative grid h-10 items-center border-b border-line/60 text-[13px]",
              dropAt === null &&
                "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-brand",
            )}
            style={{ gridTemplateColumns: template }}
          >
            <div className="flex items-center gap-2 pl-12 pr-3">
              {onAddTask && (
                <>
                  <Plus className="h-4 w-4 shrink-0 text-ink-3" />
                  <input
                    value={adding}
                    onChange={(e) => setAdding(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || !adding.trim()) return;
                      const typed = adding.trim();
                      setAdding("");
                      const saved = onAddTask(group.id, typed);
                      if (!saved) return;
                      void saved.then((ok) => {
                        if (ok) return;
                        // keep what was typed (unless something new is already there)
                        setAdding((cur) => cur || typed);
                        toast.error(`Não foi possível salvar “${typed}”.`, {
                          description:
                            "O texto continua no campo. Confira a conexão e pressione Enter para tentar de novo.",
                        });
                      });
                    }}
                    placeholder="Adicionar uma tarefa"
                    className="w-full bg-transparent outline-none placeholder:text-ink-3"
                    aria-label={`Adicionar tarefa em ${group.name} (${me.name})`}
                  />
                </>
              )}
            </div>
            {cols.map((c, i) => (
              <div key={c} className="px-2.5 text-right">
                {c === "estimate" ? (
                  <span className="whitespace-nowrap font-semibold tnum">
                    {fmtHM(totals.estimate)}
                  </span>
                ) : c === "worked" ? (
                  <span className="whitespace-nowrap font-semibold tnum text-ink-2">
                    {fmtHM(totals.worked)}
                  </span>
                ) : i === totLabelIdx - 1 ? (
                  <span
                    className="whitespace-nowrap text-[11px] font-semibold tracking-wider text-ink-3"
                    title={totalTitle}
                  >
                    {totalLabel}
                  </span>
                ) : null}
              </div>
            ))}
            <div />
          </div>
        </>
      )}
    </div>
  );
}

function Row({
  task,
  cols,
  template,
  worked,
  draggable,
  dropBefore,
  onDragOver,
  rolledEstimate,
  stepCount = 0,
  expanded = false,
  onToggle,
  isStep = false,
  selected = false,
  onSelect,
  dragSet,
}: {
  selected?: boolean;
  onSelect?: SelectFn | undefined;
  dragSet: (id: string) => string[];
  task: Task;
  cols: ColumnId[];
  template: string;
  worked: number;
  draggable: boolean;
  dropBefore: boolean;
  onDragOver: (e: React.DragEvent) => void;
  rolledEstimate?: number | undefined;
  stepCount?: number;
  expanded?: boolean;
  onToggle?: () => void;
  isStep?: boolean;
}) {
  const openTask = useStore((s) => s.openTask);
  const done = useTaskDone(task);
  const rowRef = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={rowRef}
      onDragOver={onDragOver}
      // with Ctrl/Cmd or Shift a click only selects: nothing inside the row opens or completes
      onClickCapture={(e) => {
        if (!onSelect || !(e.ctrlKey || e.metaKey || e.shiftKey)) return;
        e.preventDefault();
        e.stopPropagation();
        window.getSelection()?.removeAllRanges();
        onSelect(task.id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
      }}
      // click and hold anywhere on the row drags it, except on the task name (pressing and
      // moving there selects the text to copy) and inside a field being typed in.
      // Set while the pointer moves over the row, before the press: Safari ignores a row
      // that only becomes draggable during the mousedown itself.
      onPointerOver={(e) => {
        const field = (e.target as HTMLElement).closest(
          "input, textarea, select, [contenteditable='true'], [data-selectable]",
        );
        const want = draggable && !field;
        if (rowRef.current && rowRef.current.draggable !== want) rowRef.current.draggable = want;
      }}
      onMouseDown={(e) => {
        if (e.shiftKey && onSelect) e.preventDefault();
      }}
      onDragStart={(e) => {
        // links inside the row (client name) start their own drag; it bubbles here and moves the row
        if (!draggable) return;
        const ids = dragSet(task.id);
        e.dataTransfer.setData("text/task", task.id);
        e.dataTransfer.setData("text/tasks", JSON.stringify(ids));
        e.dataTransfer.effectAllowed = "move";
        if (ids.length > 1) {
          // a small "3 tarefas" badge follows the pointer
          const ghost = document.createElement("div");
          ghost.textContent = `${ids.length} tarefas`;
          ghost.style.cssText =
            "position:fixed;top:-100px;left:0;padding:6px 12px;border-radius:8px;background:rgb(var(--brand-strong, var(--brand)));color:#fff;font:600 13px system-ui";
          document.body.appendChild(ghost);
          e.dataTransfer.setDragImage(ghost, 10, 10);
          setTimeout(() => ghost.remove(), 0);
        } else {
          e.dataTransfer.setDragImage(e.currentTarget, 20, 20);
        }
      }}
      onClick={() => {
        // selecting text to copy does not open the task
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && rowRef.current?.contains(sel.anchorNode)) return;
        onSelect?.(task.id, { ctrl: false, shift: false, plain: true });
        openTask(task.id);
      }}
      aria-selected={selected || undefined}
      className={cn(
        "group/row relative grid h-11 cursor-pointer items-center border-b border-line/60 text-[13.5px] hover:bg-hover/60",
        isStep && "bg-raised/40 text-[13px]",
        selected && "bg-brand/15 hover:bg-brand/20 shadow-[inset_3px_0_0_0_rgb(var(--brand))]",
        dropBefore &&
          "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-brand",
      )}
      style={{ gridTemplateColumns: template }}
    >
      <div className="flex h-full min-w-0 items-center gap-2 border-r border-line/60 pl-2 pr-3">
        {isStep ? (
          <CornerDownRight className="ml-6 h-3.5 w-3.5 shrink-0 text-ink-3" />
        ) : (
          <span
            onClick={(e) => draggable && e.stopPropagation()}
            title={draggable ? "Clique e segure a linha (fora do nome) para arrastar" : undefined}
            className={cn("shrink-0", draggable && "cursor-grab active:cursor-grabbing")}
          >
            <GripVertical
              className={cn(
                "h-4 w-4 text-ink-3 opacity-0",
                draggable && "group-hover/row:opacity-100",
              )}
            />
          </span>
        )}
        {stepCount > 0 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggle?.();
            }}
            className="-ml-1 grid h-5 w-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink"
            aria-label={expanded ? "Recolher etapas" : "Mostrar etapas"}
            title={expanded ? "Recolher etapas" : "Mostrar etapas"}
          >
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform", !expanded && "-rotate-90")}
            />
          </button>
        )}
        <DoneToggle task={task} />
        <span
          data-selectable=""
          className={cn("truncate select-text", done && "text-ink-3 line-through")}
        >
          {task.name}
        </span>
        {!isStep && <ParentLabel task={task} />}
        {task.urgent && <UrgentTag small />}
        <TaskMeta task={task} />
      </div>
      {cols.map((c) => (
        <div
          key={c}
          className="flex h-full min-w-0 items-center border-r border-line/60 px-1"
          onClick={(e) => c !== "tema" && c !== "worked" && e.stopPropagation()}
        >
          <Cell task={task} col={c} worked={worked} rolledEstimate={rolledEstimate} />
        </div>
      ))}
      <div />
    </div>
  );
}

/** For a step (subtask), the delivery it belongs to: "· Site institucional". */
function ParentLabel({ task }: { task: Task }) {
  const parent = useStore((s) => taskById(s.tasks, task.parentId));
  if (!parent) return null;
  return (
    <span
      className="flex min-w-0 shrink items-center gap-1 truncate text-[12.5px] text-ink-3"
      title={`Etapa de ${parent.name}`}
    >
      <CornerDownRight className="h-3 w-3 shrink-0" />
      <span className="truncate">{parent.name}</span>
    </span>
  );
}
