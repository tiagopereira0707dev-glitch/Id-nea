// Search: the same matching for the quick suggestions (top bar) and the results page.
import type { Client, DateFilter, Status, Task, User, ViewFilters } from "./types";
import { emptyFilters } from "./seed";
import { countActiveFilters, filterTasks } from "./views";
import { taskPath } from "./tasks";

/** lower case, no accents */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

interface Ctx {
  tasks: Task[];
  clients: Client[];
  statuses: Status[];
  users: User[];
}

/** a search does something when there is a term or at least one filter */
export const hasQuery = (q: string, f: ViewFilters) =>
  !!q.trim() || countActiveFilters(f) > 0 || f.includeDone;

/** tasks and steps whose name, delivery, client or theme contain the term */
export function searchTasks(q: string, f: ViewFilters, ctx: Ctx): Task[] {
  const term = norm(q.trim());
  const base = filterTasks(ctx.tasks, f, ctx);
  if (!term) return base;
  return base.filter((t) =>
    norm(`${taskPath(t, ctx.tasks, ctx.clients)} ${t.tema}`).includes(term),
  );
}

/** clients whose name contains the term (and that pass the client filter) */
export function searchClients(q: string, f: ViewFilters, clients: Client[]): Client[] {
  const term = norm(q.trim());
  if (!term && !f.clientIds.length) return [];
  return clients
    .filter((c) => !f.clientIds.length || f.clientIds.includes(c.id))
    .filter((c) => !term || norm(c.name).includes(term))
    .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// URL: /busca?q=google%20ads&f={...}
// ---------------------------------------------------------------------------

const ids = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

const MODES: DateFilter["mode"][] = [
  "any",
  "overdue",
  "today",
  "this_week",
  "next_7",
  "none",
  "range",
];

const dateFilter = (v: unknown): DateFilter => {
  const d = (v ?? {}) as Partial<DateFilter>;
  return {
    mode: MODES.includes(d.mode as DateFilter["mode"]) ? (d.mode as DateFilter["mode"]) : "any",
    from: typeof d.from === "string" ? d.from : null,
    to: typeof d.to === "string" ? d.to : null,
  };
};

/** whatever comes in the address becomes valid filters */
export function parseFilters(raw: unknown): ViewFilters {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = null;
    }
  }
  if (!v || typeof v !== "object") return emptyFilters();
  const o = v as Record<string, unknown>;
  return {
    assigneeIds: ids(o["assigneeIds"]),
    clientIds: ids(o["clientIds"]),
    statusIds: ids(o["statusIds"]),
    tagIds: ids(o["tagIds"]),
    workDate: dateFilter(o["workDate"]),
    dueDate: dateFilter(o["dueDate"]),
    urgentOnly: o["urgentOnly"] === true,
    includeDone: o["includeDone"] === true,
  };
}

export interface SearchParams {
  q?: string;
  f?: ViewFilters;
}

/** keeps the address short: empty term and filters are left out */
export function searchParams(q: string, f: ViewFilters): SearchParams {
  const out: SearchParams = {};
  if (q.trim()) out.q = q;
  if (countActiveFilters(f) > 0 || f.includeDone) out.f = f;
  return out;
}
