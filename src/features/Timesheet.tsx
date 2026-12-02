import { useState } from "react";
import {
  Lock,
  MoreVertical,
  Play,
  Plus,
  Trash2,
  History,
  Check,
  Tag as TagIcon,
  CalendarRange,
  List as ListIcon,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  addDays,
  addWeeks,
  format,
  isSameDay,
  isToday,
  isYesterday,
  parseISO,
  set as setTime,
  startOfDay,
  startOfWeek,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { useMe, useRunning, useStore } from "@/store/useStore";
import type { TimeEntry } from "@/lib/types";
import {
  canEditEntry,
  chipStyle,
  cn,
  entryHours,
  fmtClock,
  fmtHM,
  entrySeconds,
} from "@/lib/utils";
import { Avatar, Modal, PageHeader, Popover, Segmented, useNow } from "@/components/common";
import {
  ActivityInput,
  ClientPicker,
  TagPicker,
  TaskPicker,
  TimerBar,
} from "@/components/TimerBar";
import { taskPath } from "@/lib/tasks";
import { requestStart } from "@/components/TimerFlow";
import { hms, TimeField, withTime } from "@/components/TimeField";
import { ensureEntriesFrom, useEnsure } from "@/lib/sync";

/** Clockify-style columns: every field keeps its position, even when empty. */
export const ENTRY_COLS =
  "md:grid-cols-[minmax(170px,1.4fr)_minmax(150px,1.1fr)_minmax(130px,0.9fr)_minmax(104px,0.8fr)_156px_92px_72px]";
/** below this width the day blocks scroll sideways together, so columns stay aligned */
const TABLE_MIN = "md:min-w-[940px]";

function EntryHeader() {
  return (
    <div
      className={cn(
        "hidden h-9 items-center gap-x-3 border-b border-line px-4 text-[11.5px] font-medium uppercase tracking-wider text-ink-3 md:grid",
        ENTRY_COLS,
      )}
    >
      <span>Descrição</span>
      <span>Tarefa</span>
      <span>Cliente</span>
      <span>Etiquetas</span>
      <span>Início – fim</span>
      <span className="text-right">Duração</span>
      <span />
    </div>
  );
}

function EntryTags({ e, editable }: { e: TimeEntry; editable: boolean }) {
  const tags = useStore((s) => s.tags);
  const up = useStore((s) => s.updateEntry);
  const chips = e.tagIds.map((id) => {
    const t = tags.find((x) => x.id === id);
    return t ? (
      <span key={id} className="chip h-5 shrink-0 text-[11px]" style={chipStyle(t.color)}>
        {t.name}
      </span>
    ) : null;
  });
  if (!editable) return <div className="flex min-w-0 flex-wrap gap-1">{chips}</div>;
  return (
    <Popover
      trigger={
        <button className="flex h-8 min-w-0 max-w-full items-center gap-1 overflow-hidden rounded-md px-1 hover:bg-hover">
          {e.tagIds.length ? chips : <TagIcon className="h-4 w-4 text-ink-3" />}
        </button>
      }
    >
      {() => (
        <div className="w-52 p-1">
          {tags.map((t) => {
            const on = e.tagIds.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() =>
                  up(e.id, {
                    tagIds: on ? e.tagIds.filter((x) => x !== t.id) : [...e.tagIds, t.id],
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

/** Field names of the audit trail, in the team's language. */
const FIELD_LABELS: Record<string, string> = {
  start: "o horário de início",
  end: "o horário de término",
  description: "a descrição",
  client_id: "o cliente",
  clientId: "o cliente",
  task_id: "a tarefa",
  taskId: "a tarefa",
  tag_ids: "as etiquetas",
  tagIds: "as etiquetas",
  user_id: "o colaborador",
  userId: "o colaborador",
};

export function EditHistory({ e }: { e: TimeEntry }) {
  const users = useStore((s) => s.people);
  const clients = useStore((s) => s.clients);
  const tasks = useStore((s) => s.tasks);
  const tags = useStore((s) => s.tags);
  if (!e.edits.length) return null;
  const show = (field: string, v: string) => {
    if (!v) return "—";
    if (field === "start" || field === "end") return format(parseISO(v), "dd/MM HH:mm");
    if (field === "tag_ids" || field === "tagIds") {
      // stored as "{id,id}" (database) or "id,id" (demo)
      const ids = v.replace(/[{}"]/g, "").split(",").filter(Boolean);
      return ids.map((id) => tags.find((t) => t.id === id)?.name ?? id).join(", ") || "—";
    }
    if (field === "user_id" || field === "userId") return users.find((u) => u.id === v)?.name ?? v;
    if (field === "client_id" || field === "clientId")
      return clients.find((c) => c.id === v)?.name ?? v;
    if (field === "task_id" || field === "taskId") return tasks.find((t) => t.id === v)?.name ?? v;
    return v;
  };
  return (
    <Popover
      trigger={
        <button
          className="chip h-5 shrink-0 bg-warn/15 px-1.5 text-[10.5px] text-warn"
          title="Registro alterado"
        >
          <History className="h-3 w-3" />
          editado
        </button>
      }
    >
      {() => (
        <div className="w-72 space-y-2 p-3 text-[12.5px]">
          <div className="label">Histórico de alterações</div>
          {e.edits.map((x, i) => (
            <div key={i} className="rounded-lg bg-surface p-2">
              <b>{users.find((u) => u.id === x.byId)?.name}</b> alterou{" "}
              {FIELD_LABELS[x.field] ?? x.field}
              <div className="text-ink-3">{format(parseISO(x.at), "dd/MM HH:mm")}</div>
              <div className="mt-1 tnum">
                <span className="text-danger line-through">{show(x.field, x.before)}</span> →{" "}
                <span className="text-ok">{show(x.field, x.after)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Popover>
  );
}

function EntryRow({ e }: { e: TimeEntry }) {
  const s = useStore();
  const me = useMe();
  const now = useNow();
  const editable = canEditEntry(e, me);
  const running = !e.end;
  const owner = s.people.find((u) => u.id === e.userId);
  const client = s.clients.find((x) => x.id === e.clientId);
  const task = s.tasks.find((x) => x.id === e.taskId);
  const up = (patch: Partial<TimeEntry>) => s.updateEntry(e.id, patch);

  return (
    <div
      className={cn(
        "group grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 border-t border-line px-4 py-3 first:border-t-0 md:py-1.5",
        ENTRY_COLS,
      )}
    >
      {/* descrição */}
      <div className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
        {e.userId !== me.id && <Avatar user={owner} size={22} />}
        {editable ? (
          <input
            defaultValue={e.description}
            onBlur={(ev) =>
              ev.target.value !== e.description && up({ description: ev.target.value })
            }
            placeholder="Adicionar descrição"
            className="h-8 min-w-0 flex-1 truncate rounded-md bg-transparent px-1.5 text-[13.5px] outline-none placeholder:text-ink-3 hover:bg-hover focus:bg-raised focus:ring-1 focus:ring-brand"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate px-1.5 text-[13.5px]">{e.description}</span>
        )}
        <EditHistory e={e} />
      </div>

      {/* tarefa */}
      <div className="min-w-0">
        {editable ? (
          <TaskPicker
            clientId={e.clientId}
            value={e.taskId}
            onChange={(t) => up({ taskId: t?.id ?? null, ...(t ? { clientId: t.clientId } : {}) })}
          />
        ) : (
          <span className="block truncate px-1.5 text-[13px] text-ink-2">
            {task ? taskPath(task, s.tasks, s.clients, false) : ""}
          </span>
        )}
      </div>

      {/* cliente */}
      <div className="min-w-0">
        {editable ? (
          <ClientPicker
            value={e.clientId}
            onChange={(id) =>
              up({ clientId: id, ...(task && task.clientId !== id ? { taskId: null } : {}) })
            }
          />
        ) : client ? (
          <span className="flex items-center gap-2 px-1.5 text-[13px] text-ink-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
              style={{ background: client.color }}
            />
            <span className="truncate">{client.name}</span>
          </span>
        ) : null}
      </div>

      {/* etiquetas */}
      <div className="min-w-0">
        <EntryTags e={e} editable={editable} />
      </div>

      {/* início – fim */}
      <div className="flex items-center gap-1 text-[13px] text-ink-2 tnum">
        {editable && !running ? (
          <>
            <TimeField value={hms(e.start)} onCommit={(v) => up({ start: withTime(e.start, v) })} />
            <span>–</span>
            <TimeField value={hms(e.end!)} onCommit={(v) => up({ end: withTime(e.end!, v) })} />
          </>
        ) : (
          <span className="px-1">
            {hms(e.start)} – {running ? "agora" : hms(e.end!)}
          </span>
        )}
      </div>

      {/* duração */}
      <span
        className={cn(
          "text-right font-display text-[14px] font-semibold tnum",
          running && "text-danger",
        )}
      >
        {fmtClock(entrySeconds(e, now))}
      </span>

      {/* ações */}
      <div className="flex items-center justify-end">
        {e.userId === me.id && !running && (
          <button
            className="icon-btn"
            title="Continuar este registro"
            aria-label="Continuar"
            onClick={() =>
              requestStart({
                description: e.description,
                clientId: e.clientId,
                taskId: e.taskId,
                tagIds: e.tagIds,
              })
            }
          >
            <Play className="h-4 w-4" />
          </button>
        )}
        {editable ? (
          <Popover
            align="right"
            trigger={
              <button className="icon-btn" aria-label="Mais ações">
                <MoreVertical className="h-4 w-4" />
              </button>
            }
          >
            {(close) => (
              <div className="w-48 p-1 text-[13px]">
                <button
                  onClick={() => {
                    if (confirm("Excluir este registro?")) s.deleteEntry(e.id);
                    close();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-danger hover:bg-danger/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </button>
              </div>
            )}
          </Popover>
        ) : (
          <span
            className="grid h-8 w-8 place-items-center text-ink-3"
            title="Somente administradores alteram registros de dias anteriores"
          >
            <Lock className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
    </div>
  );
}

function ManualEntryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const addEntry = useStore((s) => s.addEntry);
  const tasks = useStore((s) => s.tasks);
  const [desc, setDesc] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [from, setFrom] = useState("09:00:00");
  const [to, setTo] = useState("10:00:00");
  const [tried, setTried] = useState(false);
  const isAdmin = me.role === "admin";
  const today = format(new Date(), "yyyy-MM-dd");

  // every rule has a message next to its field; the button stays clickable and explains what is missing
  const errors = {
    desc: !desc.trim() && !taskId ? "Escreva o que foi feito ou escolha uma tarefa." : null,
    tags: !tagIds.length ? "Escolha pelo menos uma etiqueta." : null,
    date: !date
      ? "Informe a data."
      : !isAdmin && date !== today
        ? "Membros lançam horas apenas no dia atual."
        : date > today
          ? "A data não pode ser futura."
          : null,
    time: from >= to ? "O horário de fim precisa ser depois do início." : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const show = (k: keyof typeof errors) => (tried ? errors[k] : null);

  const reset = () => {
    setDesc("");
    setClientId(null);
    setTaskId(null);
    setTagIds([]);
    setTried(false);
  };
  const save = () => {
    setTried(true);
    if (hasErrors) return;
    const base = startOfDay(parseISO(date)).toISOString();
    addEntry({
      description: desc.trim() || tasks.find((t) => t.id === taskId)?.name || "",
      clientId,
      taskId,
      tagIds,
      start: withTime(base, from),
      end: withTime(base, to),
    });
    reset();
    onClose();
  };
  const Err = ({ k }: { k: keyof typeof errors }) =>
    show(k) ? (
      <p className="mt-1 text-[12px] text-danger" role="alert">
        {show(k)}
      </p>
    ) : null;

  return (
    <Modal open={open} onClose={onClose} title="Adicionar horas manualmente">
      <div className="space-y-4">
        <div>
          <div
            className={cn(
              "flex flex-wrap items-center gap-1 rounded-lg border bg-raised px-1",
              show("desc") || show("tags") ? "border-danger/60" : "border-line",
            )}
          >
            <ActivityInput
              className="basis-full"
              description={desc}
              taskId={taskId}
              onDescription={(text) => {
                setDesc(text);
                const linked = tasks.find((t) => t.id === taskId);
                if (linked && text !== linked.name) setTaskId(null);
              }}
              onPick={({ description, task, clientId: cid, tagIds: tg }) => {
                setDesc(description);
                setTaskId(task?.id ?? null);
                setClientId(cid);
                setTagIds((cur) => [...new Set([...cur, ...tg])]);
              }}
            />
            <ClientPicker
              value={clientId}
              onChange={(id) => {
                setClientId(id);
                const linked = tasks.find((t) => t.id === taskId);
                if (linked && linked.clientId !== id) setTaskId(null);
              }}
            />
            <TagPicker value={tagIds} onChange={setTagIds} invalid={!!show("tags")} />
          </div>
          <Err k="desc" />
          <Err k="tags" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <label className="space-y-1.5">
            <span className="label">Data</span>
            <input
              type="date"
              value={date}
              max={today}
              min={isAdmin ? undefined : today}
              onChange={(e) => setDate(e.target.value)}
              className={cn("input", show("date") && "border-danger")}
            />
          </label>
          <label className="space-y-1.5">
            <span className="label">Início</span>
            <TimeField
              value={from}
              onCommit={setFrom}
              className={cn("input w-full text-left", show("time") && "border-danger")}
            />
          </label>
          <label className="space-y-1.5">
            <span className="label">Fim</span>
            <TimeField
              value={to}
              onCommit={setTo}
              className={cn("input w-full text-left", show("time") && "border-danger")}
            />
          </label>
        </div>
        <Err k="date" />
        <Err k="time" />
        {!isAdmin && (
          <p className="flex items-center gap-2 text-[12.5px] text-ink-3">
            <Lock className="h-3.5 w-3.5" />
            Membros lançam e editam horas apenas no dia atual.
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          {tried && hasErrors && (
            <span className="mr-auto text-[12.5px] text-danger">Corrija os campos destacados.</span>
          )}
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={save}>
            Salvar registro
          </button>
        </div>
      </div>
    </Modal>
  );
}

function WeekGrid({ entries }: { entries: TimeEntry[] }) {
  const clients = useStore((s) => s.clients);
  const [week, setWeek] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  // weeks before the login window: fetch their hours
  useEnsure(week.toISOString(), () => ensureEntriesFrom(week.toISOString()));
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const inWeek = entries.filter((e) => {
    const d = parseISO(e.start);
    return d >= week && d < addDays(week, 7);
  });
  const rows = [...new Set(inWeek.map((e) => e.clientId ?? "none"))].map((pid) => ({
    p: clients.find((x) => x.id === pid),
    cells: days.map((d) =>
      inWeek
        .filter((e) => (e.clientId ?? "none") === pid && isSameDay(parseISO(e.start), d))
        .reduce((a, e) => a + entryHours(e), 0),
    ),
  }));
  const colTotals = days.map((_, i) => rows.reduce((a, r) => a + r.cells[i]!, 0));

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <button
          className="icon-btn"
          onClick={() => setWeek((w) => addWeeks(w, -1))}
          aria-label="Semana anterior"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-[13.5px] font-medium">
          {format(week, "d MMM", { locale: ptBR })} –{" "}
          {format(addDays(week, 6), "d MMM yyyy", { locale: ptBR })}
        </span>
        <button
          className="icon-btn"
          onClick={() => setWeek((w) => addWeeks(w, 1))}
          aria-label="Próxima semana"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead>
            <tr className="text-ink-3 text-[12px]">
              <th className="px-4 py-2.5 text-left font-medium">Cliente</th>
              {days.map((d) => (
                <th
                  key={d.toISOString()}
                  className={cn(
                    "px-2 py-2.5 text-right font-medium first-letter:uppercase",
                    isToday(d) && "text-brand",
                  )}
                >
                  {format(d, "EEE d", { locale: ptBR }).replace(".", "")}
                </th>
              ))}
              <th className="px-4 py-2.5 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-[4px]"
                      style={{ background: r.p?.color ?? "#8A94A6" }}
                    />
                    {r.p?.name ?? "Sem cliente"}
                  </span>
                </td>
                {r.cells.map((c, j) => (
                  <td key={j} className={cn("px-2 py-2.5 text-right tnum", !c && "text-ink-3/50")}>
                    {c ? fmtHM(c) : "—"}
                  </td>
                ))}
                <td className="px-4 py-2.5 text-right font-semibold tnum">
                  {fmtHM(r.cells.reduce((a, b) => a + b, 0))}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-ink-3">
                  Sem registros nesta semana.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-line bg-raised/60 font-semibold">
              <td className="px-4 py-2.5">Total</td>
              {colTotals.map((c, j) => (
                <td key={j} className="px-2 py-2.5 text-right tnum">
                  {c ? fmtHM(c) : "—"}
                </td>
              ))}
              <td className="px-4 py-2.5 text-right tnum text-brand">
                {fmtHM(colTotals.reduce((a, b) => a + b, 0))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

export default function Timesheet() {
  const me = useMe();
  const s = useStore();
  // day and week totals count the running timer second by second
  const running = useRunning();
  const now = useNow(running ? 1000 : 30000);
  const [view, setView] = useState<"lista" | "semana">("lista");
  const [userFilter, setUserFilter] = useState<string>(me.id);
  const [manual, setManual] = useState(false);
  // the list shows the most recent days; older ones come in pages
  const [dayLimit, setDayLimit] = useState(14);
  const [loadingMore, setLoadingMore] = useState(false);

  const entries = s.entries
    .filter((e) =>
      me.role === "admin" ? userFilter === "all" || e.userId === userFilter : e.userId === me.id,
    )
    .sort((a, b) => b.start.localeCompare(a.start));
  const byDay = new Map<string, TimeEntry[]>();
  entries.forEach((e) => {
    const k = format(parseISO(e.start), "yyyy-MM-dd");
    byDay.set(k, [...(byDay.get(k) ?? []), e]);
  });
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const weekSeconds = entries
    .filter((e) => parseISO(e.start) >= weekStart)
    .reduce((a, e) => a + entrySeconds(e, now), 0);

  const dayTitle = (k: string) => {
    const d = parseISO(k);
    if (isToday(d)) return "Hoje";
    if (isYesterday(d)) return "Ontem";
    return format(d, "EEE, d 'de' MMM", { locale: ptBR });
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 md:px-8 py-6 md:py-8">
      <PageHeader
        title="Controle de horas"
        subtitle="Cronômetro, lançamentos rápidos e registros da equipe"
      >
        {me.role === "admin" && (
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="input h-9 w-48"
          >
            <option value="all">Toda a equipe</option>
            {s.people
              .filter((u) => u.role !== "convidado")
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.active === false ? " (removido)" : ""}
                </option>
              ))}
          </select>
        )}
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: "lista", label: "Registros", icon: <ListIcon className="h-4 w-4" /> },
            { value: "semana", label: "Semana", icon: <CalendarRange className="h-4 w-4" /> },
          ]}
        />
        <button className="btn-outline" onClick={() => setManual(true)}>
          <Plus className="h-4 w-4" />
          Lançar manualmente
        </button>
      </PageHeader>

      <TimerBar />

      <div className="mt-6 mb-3 flex items-center justify-between">
        <span className="text-[13px] text-ink-2">Esta semana</span>
        <span className="text-[13px] text-ink-2">
          Total da semana:{" "}
          <b className="font-display text-[18px] text-ink tnum">{fmtClock(weekSeconds)}</b>
        </span>
      </div>

      {view === "semana" ? (
        <WeekGrid entries={entries} />
      ) : (
        <div className="-mx-1 overflow-x-auto px-1 pb-2">
          <div className={cn("space-y-4", TABLE_MIN)}>
            {[...byDay.entries()].slice(0, dayLimit).map(([k, list]) => (
              <div key={k} className="card overflow-hidden">
                <div className="flex items-center justify-between bg-raised/60 px-4 py-2.5">
                  <span className="text-[13px] font-semibold first-letter:uppercase">
                    {dayTitle(k)}
                  </span>
                  <span className="text-[12.5px] text-ink-3">
                    Total:{" "}
                    <b className="text-ink tnum">
                      {fmtClock(list.reduce((a, e) => a + entrySeconds(e, now), 0))}
                    </b>
                  </span>
                </div>
                <EntryHeader />
                {list.map((e) => (
                  <EntryRow key={e.id} e={e} />
                ))}
              </div>
            ))}
            {(byDay.size > dayLimit || !!s.window) && entries.length > 0 && (
              <div className="text-center">
                <button
                  className="btn-outline"
                  disabled={loadingMore}
                  onClick={async () => {
                    if (byDay.size <= dayLimit + 14 && s.window) {
                      // reached what is in memory: bring the previous 60 days
                      setLoadingMore(true);
                      const from = new Date(s.window.entriesFrom);
                      from.setDate(from.getDate() - 60);
                      await ensureEntriesFrom(from.toISOString());
                      setLoadingMore(false);
                    }
                    setDayLimit((n) => n + 14);
                  }}
                >
                  {loadingMore ? "Carregando…" : "Carregar dias anteriores"}
                </button>
              </div>
            )}
            {!entries.length && (
              <div className="card p-10 text-center text-ink-3">
                Nenhum registro ainda. Inicie o cronômetro acima.
              </div>
            )}
          </div>
        </div>
      )}
      <ManualEntryModal open={manual} onClose={() => setManual(false)} />
    </div>
  );
}
