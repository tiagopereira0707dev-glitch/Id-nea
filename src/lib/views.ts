import { addDays, endOfWeek, format, startOfWeek } from "date-fns";
import type {
  Client,
  DateFilter,
  Project,
  SavedView,
  Status,
  Task,
  User,
  ViewFilters,
} from "./types";

export const DATE_MODES: { value: DateFilter["mode"]; label: string }[] = [
  { value: "any", label: "Qualquer data" },
  { value: "overdue", label: "Atrasadas (antes de hoje)" },
  { value: "today", label: "Hoje" },
  { value: "this_week", label: "Esta semana" },
  { value: "next_7", label: "Próximos 7 dias" },
  { value: "none", label: "Sem data" },
  { value: "range", label: "Período…" },
];

export const GROUP_LABELS: Record<SavedView["groupBy"], string> = {
  none: "Sem agrupamento",
  project: "Projeto",
  client: "Cliente",
  assignee: "Responsável",
  status: "Status",
};

export const SORT_LABELS: Record<SavedView["sortBy"], string> = {
  workDate: "Data de trabalho",
  dueDate: "Prazo máx.",
  project: "Projeto",
  name: "Nome",
  status: "Status",
};

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export function matchDate(value: string | null, f: DateFilter, today = new Date()): boolean {
  const t = ymd(today);
  switch (f.mode) {
    case "any":
      return true;
    case "none":
      return !value;
    case "overdue":
      return !!value && value < t;
    case "today":
      return value === t;
    case "this_week":
      return (
        !!value &&
        value >= ymd(startOfWeek(today, { weekStartsOn: 1 })) &&
        value <= ymd(endOfWeek(today, { weekStartsOn: 1 }))
      );
    case "next_7":
      return !!value && value >= t && value <= ymd(addDays(today, 7));
    case "range":
      return !!value && (!f.from || value >= f.from) && (!f.to || value <= f.to);
  }
}

export function countActiveFilters(f: ViewFilters) {
  return (
    (f.assigneeIds.length ? 1 : 0) +
    (f.projectIds.length ? 1 : 0) +
    (f.clientIds.length ? 1 : 0) +
    (f.statusIds.length ? 1 : 0) +
    (f.tagIds.length ? 1 : 0) +
    (f.workDate.mode !== "any" ? 1 : 0) +
    (f.dueDate.mode !== "any" ? 1 : 0) +
    (f.urgentOnly ? 1 : 0)
  );
}

interface Ctx {
  projects: Project[];
  clients: Client[];
  users: User[];
  statuses: Status[];
}

export function filterTasks(tasks: Task[], f: ViewFilters, ctx: Ctx) {
  const doneIds = new Set(ctx.statuses.filter((s) => s.done).map((s) => s.id));
  const clientOf = new Map(ctx.projects.map((p) => [p.id, p.clientId]));
  return tasks.filter(
    (t) =>
      (f.includeDone || !doneIds.has(t.statusId)) &&
      (!f.assigneeIds.length || (t.assigneeId !== null && f.assigneeIds.includes(t.assigneeId))) &&
      (!f.projectIds.length || f.projectIds.includes(t.projectId)) &&
      (!f.clientIds.length || f.clientIds.includes(clientOf.get(t.projectId) ?? "")) &&
      (!f.statusIds.length || f.statusIds.includes(t.statusId)) &&
      (!f.tagIds.length || (t.tagIds ?? []).some((id) => f.tagIds.includes(id))) &&
      (!f.urgentOnly || t.urgent) &&
      matchDate(t.workDate, f.workDate) &&
      matchDate(t.dueDate, f.dueDate),
  );
}

export function sortTasks(tasks: Task[], by: SavedView["sortBy"], ctx: Ctx) {
  const project = new Map(ctx.projects.map((p) => [p.id, p.name]));
  const status = new Map(ctx.statuses.map((s) => [s.id, s.order]));
  const dateKey = (d: string | null) => d ?? "9999-12-31"; // tasks without date go last
  return [...tasks].sort((a, b) => {
    switch (by) {
      case "workDate":
        return (
          dateKey(a.workDate).localeCompare(dateKey(b.workDate)) || a.name.localeCompare(b.name)
        );
      case "dueDate":
        return dateKey(a.dueDate).localeCompare(dateKey(b.dueDate)) || a.name.localeCompare(b.name);
      case "project":
        return (
          (project.get(a.projectId) ?? "").localeCompare(project.get(b.projectId) ?? "") ||
          dateKey(a.workDate).localeCompare(dateKey(b.workDate))
        );
      case "status":
        return (status.get(a.statusId) ?? 0) - (status.get(b.statusId) ?? 0);
      case "name":
        return a.name.localeCompare(b.name);
    }
  });
}

/** Groups already-sorted tasks; group order follows the natural order of the key. */
export function groupTasks(tasks: Task[], by: SavedView["groupBy"], ctx: Ctx) {
  if (by === "none")
    return [{ id: "all", name: "Tarefas", tasks, color: undefined as string | undefined }];
  const projects = new Map(ctx.projects.map((p) => [p.id, p]));
  const clients = new Map(ctx.clients.map((c) => [c.id, c]));
  const users = new Map(ctx.users.map((u) => [u.id, u]));
  const statuses = new Map(ctx.statuses.map((s) => [s.id, s]));
  const keyOf = (t: Task) => {
    switch (by) {
      case "project":
        return t.projectId;
      case "client":
        return projects.get(t.projectId)?.clientId ?? "none";
      case "assignee":
        return t.assigneeId ?? "none";
      case "status":
        return t.statusId;
    }
  };
  const info = (k: string): { name: string; color?: string | undefined; rank: string } => {
    switch (by) {
      case "project": {
        const p = projects.get(k);
        return { name: p?.name ?? "Sem projeto", color: p?.color, rank: p?.name ?? "~" };
      }
      case "client":
        return { name: clients.get(k)?.name ?? "Sem cliente", rank: clients.get(k)?.name ?? "~" };
      case "assignee":
        return { name: users.get(k)?.name ?? "Sem responsável", rank: users.get(k)?.name ?? "~" };
      case "status": {
        const s = statuses.get(k);
        return {
          name: s?.name ?? "—",
          color: s?.color,
          rank: String(s?.order ?? 99).padStart(3, "0"),
        };
      }
    }
  };
  const map = new Map<string, Task[]>();
  tasks.forEach((t) => map.set(keyOf(t), [...(map.get(keyOf(t)) ?? []), t]));
  return [...map.entries()]
    .map(([k, list]) => ({ id: k, ...info(k), tasks: list }))
    .sort((a, b) => a.rank.localeCompare(b.rank))
    .map(({ rank: _rank, ...g }) => g);
}
