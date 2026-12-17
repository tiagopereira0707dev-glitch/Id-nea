// Workspace API for the Idônea GPT (ChatGPT → GPT personalizado → Actions).
//
// The GPT sends a personal token (created in Configurações → ChatGPT). The server checks it
// and then talks to the database AS that person, with a 5-minute signed session: row-level
// security, history, authorship and notifications are exactly the ones the app gets.
// Only the operations below exist: no deletes, no SQL, no admin key outside this server.
import { createHash, createHmac } from "node:crypto";
import { htmlToText, textToHtml } from "@/lib/plainText";
import { holidaySet, nextOccurrence, todayISO } from "@/lib/recurrence";
import type { Recurrence } from "@/lib/types";

const env = (k: string) => (typeof process !== "undefined" ? process.env[k] : undefined);
const BASE = () =>
  (env("SUPABASE_INTERNAL_URL") || (import.meta.env["VITE_SUPABASE_URL"] as string) || "").replace(
    /\/$/,
    "",
  );
const ANON = () =>
  env("SUPABASE_ANON_KEY") || (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string) || "";

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- sessions
const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function sign(claims: Record<string, unknown>) {
  const secret = env("GPT_JWT_SECRET");
  if (!secret) throw new ApiError(503, "Integração com o ChatGPT não configurada no servidor.");
  const iat = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify({ iss: "idonea-gpt", iat, exp: iat + 300, ...claims }));
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

type Who = { userId: string; canWrite: boolean; jwt: string };

async function rest<T = unknown>(
  jwt: string,
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<T> {
  const res = await fetch(`${BASE()}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: ANON(),
      authorization: `Bearer ${jwt}`,
      "content-type": "application/json",
      ...(init.prefer ? { prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? null : JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message ?? res.statusText;
    throw new ApiError(res.status === 401 || res.status === 403 ? 403 : 400, msg);
  }
  return data as T;
}

// simple per-token limit: 120 calls a minute is far above what a conversation needs
const hits = new Map<string, { at: number; n: number }>();
function limit(key: string) {
  const t = Date.now();
  const h = hits.get(key);
  if (!h || t - h.at > 60_000) hits.set(key, { at: t, n: 1 });
  else if (++h.n > 120) throw new ApiError(429, "Muitas chamadas seguidas. Aguarde um minuto.");
}

async function authenticate(req: Request): Promise<Who> {
  const raw = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!/^idn_[0-9a-f]{64}$/.test(raw)) throw new ApiError(401, "Token ausente ou inválido.");
  const hash = createHash("sha256").update(raw).digest("hex");
  limit(hash);
  const rows = await rest<{ token_id: string; user_id: string; can_write: boolean }[]>(
    sign({ role: "service_role" }),
    "rpc/resolve_api_token",
    { method: "POST", body: { hash } },
  );
  const row = rows[0];
  if (!row)
    throw new ApiError(401, "Token revogado ou inválido. Gere um novo em Meu perfil → ChatGPT.");
  return {
    userId: row.user_id,
    canWrite: row.can_write,
    jwt: sign({ sub: row.user_id, role: "authenticated", aud: "authenticated" }),
  };
}

// ---------------------------------------------------------------- helpers
const enc = encodeURIComponent;
const isUuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const hm = (hours: number) => {
  const m = Math.round(hours * 60);
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
function date(v: unknown, field: string): string | null {
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !DATE.test(v) || isNaN(Date.parse(v)))
    throw new ApiError(400, `${field}: use o formato AAAA-MM-DD.`);
  return v;
}
function time(v: unknown, field: string): string | null {
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !TIME.test(v)) throw new ApiError(400, `${field}: use HH:MM.`);
  return v;
}
function hours(v: unknown, field: string): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!isFinite(n) || n < 0 || n > 1000)
    throw new ApiError(400, `${field}: informe horas (ex.: 1.5).`);
  return Math.round(n * 60) / 60;
}

type Status = { id: string; name: string; position: number; is_done: boolean };
type Person = { id: string; name: string; email: string; role: string; active: boolean };
type Client = { id: string; name: string; archived: boolean };
type TaskRow = {
  id: string;
  client_id: string;
  section_id: string;
  parent_id: string | null;
  name: string;
  tema: string;
  assignee_id: string | null;
  work_date: string | null;
  work_time: string | null;
  due_date: string | null;
  due_time: string | null;
  recurrence: Recurrence | null;
  series_id: string | null;
  status_id: string;
  estimate_hours: number | string;
  direct_hours: number | string | null;
  plan: { originalTotal: number; days: { date: string; hours: number }[] } | null;
  urgent: boolean;
  description: string;
  tag_ids: string[] | null;
  position: number;
  completed_at: string | null;
  created_at: string;
};

const TASK_COLS =
  "id,client_id,section_id,parent_id,name,tema,assignee_id,work_date,work_time,due_date,due_time,recurrence,series_id,status_id,estimate_hours,direct_hours,plan,urgent,description,tag_ids,position,completed_at,created_at";

/** names the GPT can show; ids it can send back */
async function lookups(jwt: string) {
  const [statuses, people, clients] = await Promise.all([
    rest<Status[]>(jwt, "statuses?select=id,name,position,is_done&order=position"),
    rest<Person[]>(jwt, "profiles?select=id,name,email,role,active&order=name"),
    rest<Client[]>(jwt, "clients?select=id,name,archived&order=name"),
  ]);
  return { statuses, people, clients };
}
type Lookups = Awaited<ReturnType<typeof lookups>>;

function pick<T extends { id: string; name: string }>(
  list: T[],
  v: unknown,
  what: string,
  extra?: (x: T) => string[],
): T {
  if (typeof v !== "string" || !v.trim()) throw new ApiError(400, `Informe ${what}.`);
  if (isUuid(v)) {
    const hit = list.find((x) => x.id === v);
    if (hit) return hit;
    throw new ApiError(404, `${what} não encontrado(a).`);
  }
  const q = plain(v);
  const keys = (x: T) => [x.name, ...(extra?.(x) ?? [])].map(plain);
  const exact = list.filter((x) => keys(x).includes(q));
  if (exact.length === 1) return exact[0]!;
  const part = exact.length ? exact : list.filter((x) => keys(x).some((k) => k.includes(q)));
  if (part.length === 1) return part[0]!;
  if (!part.length) throw new ApiError(404, `${what} "${v}" não encontrado(a).`);
  throw new ApiError(
    409,
    `Mais de um(a) ${what} corresponde a "${v}": ${part
      .slice(0, 8)
      .map((x) => x.name)
      .join(", ")}. Informe o nome completo ou o id.`,
  );
}
const team = (p: Person) => p.active && (p.role === "admin" || p.role === "membro");
const personOf = (L: Lookups, v: unknown, me: string) =>
  v === "me" || v === "eu"
    ? L.people.find((p) => p.id === me)!
    : pick(L.people.filter(team), v, "responsável", (p) => [p.email, p.name.split(" ")[0] ?? ""]);

function view(t: TaskRow, L: Lookups) {
  const st = L.statuses.find((s) => s.id === t.status_id);
  return {
    id: t.id,
    name: t.name,
    client: L.clients.find((c) => c.id === t.client_id)?.name ?? null,
    clientId: t.client_id,
    parentId: t.parent_id,
    status: st?.name ?? null,
    done: !!st?.is_done,
    assignee: L.people.find((p) => p.id === t.assignee_id)?.name ?? null,
    workDate: t.work_date,
    workTime: t.work_time,
    dueDate: t.due_date,
    dueTime: t.due_time,
    estimate: hm(Number(t.estimate_hours)),
    estimateHours: Number(t.estimate_hours),
    // with steps: hours of work on the main task itself (they occupy the pauta)
    directWork: t.direct_hours == null ? null : hm(Number(t.direct_hours)),
    // hours distributed over business days (originalTotal is the reference)
    plan: t.plan
      ? {
          reference: hm(t.plan.originalTotal),
          days: t.plan.days.map((d) => ({ date: d.date, hours: hm(d.hours) })),
        }
      : null,
    urgent: t.urgent,
    recurring: !!t.recurrence,
    tema: t.tema || null,
    link: `${env("PUBLIC_APP_URL") ?? "https://sistemaidonea.com.br"}/?tarefa=${t.id}`,
  };
}

// ---------------------------------------------------------------- reads
async function me(w: Who) {
  const [p] = await rest<Person[]>(w.jwt, `profiles?select=id,name,email,role&id=eq.${w.userId}`);
  return { ...p, canWrite: w.canWrite, today: todayISO(), timeZone: "America/Sao_Paulo" };
}

async function meta(w: Who) {
  const L = await lookups(w.jwt);
  const tags = await rest<{ id: string; name: string }[]>(w.jwt, "tags?select=id,name&order=name");
  return {
    today: todayISO(),
    statuses: L.statuses.map((s) => ({ id: s.id, name: s.name, done: s.is_done })),
    people: L.people.filter(team).map((p) => ({ id: p.id, name: p.name, email: p.email })),
    tags,
  };
}

async function clients(w: Who, q: URLSearchParams) {
  const L = await lookups(w.jwt);
  const term = plain(q.get("q") ?? "");
  const list = L.clients.filter(
    (c) => (q.get("archived") === "true" || !c.archived) && (!term || plain(c.name).includes(term)),
  );
  const ids = list.map((c) => c.id);
  const sections = ids.length
    ? await rest<{ id: string; name: string; client_id: string }[]>(
        w.jwt,
        `sections?select=id,name,client_id&client_id=in.(${ids.join(",")})&order=position`,
      )
    : [];
  return list.slice(0, 50).map((c) => ({
    id: c.id,
    name: c.name,
    archived: c.archived,
    sections: sections.filter((s) => s.client_id === c.id).map((s) => ({ id: s.id, name: s.name })),
  }));
}

async function tasks(w: Who, q: URLSearchParams) {
  const L = await lookups(w.jwt);
  const f: string[] = [`select=${TASK_COLS}`];
  if (q.get("client")) f.push(`client_id=eq.${pick(L.clients, q.get("client"), "cliente").id}`);
  if (q.get("assignee")) f.push(`assignee_id=eq.${personOf(L, q.get("assignee"), w.userId).id}`);
  if (q.get("status")) f.push(`status_id=eq.${pick(L.statuses, q.get("status"), "status").id}`);
  const open = q.get("open") ?? "true";
  const doneIds = L.statuses.filter((s) => s.is_done).map((s) => s.id);
  if (open === "true" && doneIds.length) f.push(`status_id=not.in.(${doneIds.join(",")})`);
  if (open === "false" && doneIds.length) f.push(`status_id=in.(${doneIds.join(",")})`);
  for (const [k, col, op] of [
    ["workFrom", "work_date", "gte"],
    ["workTo", "work_date", "lte"],
    ["dueFrom", "due_date", "gte"],
    ["dueTo", "due_date", "lte"],
  ] as const) {
    const v = q.get(k);
    if (v) f.push(`${col}=${op}.${date(v, k)}`);
  }
  if (q.get("urgent") === "true") f.push("urgent=is.true");
  const parent = q.get("parent");
  if (parent) {
    if (!isUuid(parent)) throw new ApiError(400, "parent: id inválido.");
    f.push(`parent_id=eq.${parent}`);
  }
  const term = (q.get("q") ?? "").trim();
  if (term) f.push(`name=ilike.*${enc(term.replace(/[*,()]/g, " "))}*`);
  const max = Math.min(Math.max(Number(q.get("limit")) || 50, 1), 200);
  f.push(`order=work_date.asc.nullslast,due_date.asc.nullslast`, `limit=${max}`);
  const rows = await rest<TaskRow[]>(w.jwt, `tasks?${f.join("&")}`);
  const parents = [...new Set(rows.map((r) => r.parent_id).filter(isUuid))];
  const names = parents.length
    ? await rest<{ id: string; name: string }[]>(
        w.jwt,
        `tasks?select=id,name&id=in.(${parents.join(",")})`,
      )
    : [];
  return {
    count: rows.length,
    tasks: rows.map((r) => ({
      ...view(r, L),
      parent: names.find((n) => n.id === r.parent_id)?.name ?? null,
    })),
  };
}

async function workedByTask(jwt: string, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const entries = await rest<{ task_id: string; started_at: string; ended_at: string | null }[]>(
    jwt,
    `time_entries?select=task_id,started_at,ended_at&task_id=in.(${ids.join(",")})`,
  );
  const m = new Map<string, number>();
  for (const e of entries) {
    const h =
      ((e.ended_at ? Date.parse(e.ended_at) : Date.now()) - Date.parse(e.started_at)) / 3.6e6;
    m.set(e.task_id, (m.get(e.task_id) ?? 0) + Math.max(0, h));
  }
  return m;
}

async function task(w: Who, id: string) {
  if (!isUuid(id)) throw new ApiError(400, "Id de tarefa inválido.");
  const L = await lookups(w.jwt);
  const [row] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}&id=eq.${id}`);
  if (!row) throw new ApiError(404, "Tarefa não encontrada.");
  const [steps, comments, history, parent] = await Promise.all([
    rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}&parent_id=eq.${id}&order=position`),
    rest<{ user_id: string; body: string; created_at: string; pinned_at: string | null }[]>(
      w.jwt,
      `comments?select=user_id,body,created_at,pinned_at&task_id=eq.${id}&order=created_at.desc&limit=30`,
    ),
    rest<{ user_id: string | null; text: string; created_at: string }[]>(
      w.jwt,
      `activity?select=user_id,text,created_at&task_id=eq.${id}&order=created_at.desc&limit=20`,
    ),
    row.parent_id
      ? rest<{ id: string; name: string }[]>(w.jwt, `tasks?select=id,name&id=eq.${row.parent_id}`)
      : Promise.resolve([]),
  ]);
  const worked = await workedByTask(w.jwt, [id, ...steps.map((s) => s.id)]);
  const who = (u: string | null) => L.people.find((p) => p.id === u)?.name ?? "Sistema";
  const own = worked.get(id) ?? 0;
  const stepsWorked = steps.reduce((a, s) => a + (worked.get(s.id) ?? 0), 0);
  // with steps, Horas of the main task is the overall forecast (the steps detail it)
  const ref = (t: TaskRow) => (t.plan ? t.plan.originalTotal : Number(t.estimate_hours));
  const stepsEst = steps.reduce((a, s) => a + ref(s), 0);
  const direct = row.plan ? row.plan.originalTotal : Number(row.direct_hours ?? 0);
  const overall = !steps.length
    ? ref(row)
    : Number(row.estimate_hours) > 0
      ? Number(row.estimate_hours)
      : direct + stepsEst;
  return {
    ...view(row, L),
    parent: parent[0]?.name ?? null,
    description: htmlToText(row.description),
    worked: hm(own),
    totals: {
      estimate: hm(overall),
      worked: hm(own + stepsWorked),
    },
    steps: steps.map((s) => ({ ...view(s, L), worked: hm(worked.get(s.id) ?? 0) })),
    comments: comments.reverse().map((c) => ({
      author: who(c.user_id),
      at: c.created_at,
      pinned: !!c.pinned_at,
      text: htmlToText(c.body).slice(0, 4000),
    })),
    history: history.map((h) => ({ who: who(h.user_id), what: h.text, at: h.created_at })),
  };
}

async function hoursReport(w: Who, q: URLSearchParams) {
  const L = await lookups(w.jwt);
  const from = date(q.get("from") ?? todayISO(), "from")!;
  const to = date(q.get("to") ?? from, "to")!;
  const f = [
    "select=id,user_id,description,task_id,client_id,tag_ids,started_at,ended_at",
    `started_at=gte.${from}T00:00:00-03:00`,
    `started_at=lte.${to}T23:59:59-03:00`,
    "order=started_at",
    "limit=2000",
  ];
  if (q.get("person")) f.push(`user_id=eq.${personOf(L, q.get("person"), w.userId).id}`);
  if (q.get("client")) f.push(`client_id=eq.${pick(L.clients, q.get("client"), "cliente").id}`);
  const tk = q.get("task");
  if (tk) {
    if (!isUuid(tk)) throw new ApiError(400, "task: id inválido.");
    f.push(`task_id=eq.${tk}`);
  }
  const tags = await rest<{ id: string; name: string }[]>(w.jwt, "tags?select=id,name&order=name");
  if (q.get("tag")) f.push(`tag_ids=cs.{${pick(tags, q.get("tag"), "etiqueta").id}}`);
  const rows = await rest<
    {
      id: string;
      tag_ids: string[] | null;
      user_id: string;
      description: string;
      task_id: string | null;
      client_id: string | null;
      started_at: string;
      ended_at: string | null;
    }[]
  >(w.jwt, `time_entries?${f.join("&")}`);
  const taskIds = [...new Set(rows.map((r) => r.task_id).filter(isUuid))];
  const names = taskIds.length
    ? await rest<{ id: string; name: string; parent_id: string | null }[]>(
        w.jwt,
        `tasks?select=id,name,parent_id&id=in.(${taskIds.join(",")})`,
      )
    : [];
  const tagsOf = (r: (typeof rows)[number]) =>
    (r.tag_ids ?? []).map((id) => ({ id, name: tags.find((t) => t.id === id)?.name ?? "—" }));
  const dur = (r: (typeof rows)[number]) =>
    Math.max(
      0,
      ((r.ended_at ? Date.parse(r.ended_at) : Date.now()) - Date.parse(r.started_at)) / 3.6e6,
    );
  const sum = (key: (r: (typeof rows)[number]) => string) => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(key(r), (m.get(key(r)) ?? 0) + dur(r)));
    return [...m].sort((a, b) => b[1] - a[1]).map(([name, h]) => ({ name, total: hm(h) }));
  };
  const person = (r: (typeof rows)[number]) =>
    L.people.find((p) => p.id === r.user_id)?.name ?? "—";
  const client = (r: (typeof rows)[number]) =>
    L.clients.find((c) => c.id === r.client_id)?.name ?? "Sem cliente";
  return {
    from,
    to,
    total: hm(rows.reduce((a, r) => a + dur(r), 0)),
    byPerson: sum(person),
    byClient: sum(client),
    // an entry with two labels counts for both, so these totals can add up to more than `total`
    byTag: (() => {
      const m = new Map<string, number>();
      rows.forEach((r) => {
        const list = tagsOf(r);
        (list.length ? list.map((t) => t.name) : ["Sem etiqueta"]).forEach((n) =>
          m.set(n, (m.get(n) ?? 0) + dur(r)),
        );
      });
      return [...m].sort((a, b) => b[1] - a[1]).map(([name, h]) => ({ name, total: hm(h) }));
    })(),
    entries: rows.slice(0, 300).map((r) => ({
      id: r.id,
      person: person(r),
      client: client(r),
      taskId: r.task_id,
      task: names.find((n) => n.id === r.task_id)?.name ?? null,
      parentTaskId: names.find((n) => n.id === r.task_id)?.parent_id ?? null,
      tags: tagsOf(r),
      description: r.description,
      start: r.started_at,
      end: r.ended_at,
      duration: hm(dur(r)),
      running: !r.ended_at,
    })),
  };
}

// ---------------------------------------------------------------- writes
const freshStatus = (L: Lookups) => {
  const open = L.statuses.filter((s) => !s.is_done);
  return (open.find((s) => plain(s.name) === "pendente") ?? open[0] ?? L.statuses[0])!.id;
};

type Body = Record<string, unknown>;
const str = (v: unknown, field: string, max: number) => {
  if (typeof v !== "string") throw new ApiError(400, `${field}: texto esperado.`);
  const t = v.trim();
  if (!t) throw new ApiError(400, `${field} não pode ficar vazio.`);
  return t.slice(0, max);
};

async function createTask(w: Who, b: Body) {
  const L = await lookups(w.jwt);
  let clientId: string;
  let sectionId: string;
  let parentId: string | null = null;
  if (b["parentId"]) {
    if (!isUuid(b["parentId"])) throw new ApiError(400, "parentId inválido.");
    const [p] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}&id=eq.${b["parentId"]}`);
    if (!p) throw new ApiError(404, "Tarefa principal não encontrada.");
    if (p.parent_id) throw new ApiError(400, "Etapas não têm etapas; use a tarefa principal.");
    clientId = p.client_id;
    sectionId = p.section_id;
    parentId = p.id;
  } else {
    clientId = pick(
      L.clients.filter((c) => !c.archived),
      b["client"],
      "cliente",
    ).id;
    const sections = await rest<{ id: string; name: string }[]>(
      w.jwt,
      `sections?select=id,name&client_id=eq.${clientId}&order=position`,
    );
    if (!sections.length) throw new ApiError(400, "Este cliente ainda não tem seções.");
    sectionId = b["section"] ? pick(sections, b["section"], "seção").id : sections[0]!.id;
  }
  const row: Record<string, unknown> = {
    client_id: clientId,
    section_id: sectionId,
    parent_id: parentId,
    name: str(b["name"], "Nome", 300),
    status_id: b["status"] ? pick(L.statuses, b["status"], "status").id : freshStatus(L),
    assignee_id: b["assignee"] ? personOf(L, b["assignee"], w.userId).id : null,
    work_date: date(b["workDate"] ?? null, "workDate"),
    work_time: time(b["workTime"] ?? null, "workTime"),
    due_date: date(b["dueDate"] ?? null, "dueDate"),
    due_time: time(b["dueTime"] ?? null, "dueTime"),
    estimate_hours:
      b["estimateHours"] !== undefined ? hours(b["estimateHours"], "estimateHours") : 0,
    urgent: b["urgent"] === true,
    tema: typeof b["tema"] === "string" ? b["tema"].trim().slice(0, 200) : "",
    description: typeof b["description"] === "string" ? textToHtml(b["description"]) : "",
    depends_on: [],
    tag_ids: [],
    position: Date.now(),
  };
  const [made] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}`, {
    method: "POST",
    body: row,
    prefer: "return=representation",
  });
  return { created: view(made!, L) };
}

/** the same rule as the app: finishing a recurring task opens the next one as "Pendente" */
async function spawnNext(w: Who, L: Lookups, t: TaskRow) {
  const rule = t.recurrence;
  const anchor = t.work_date ?? t.due_date;
  if (!rule || !anchor) return null;
  const hol = await rest<{ date: string; name: string }[]>(w.jwt, "holidays?select=date,name");
  const next = nextOccurrence(rule, anchor, holidaySet(hol));
  const shift = (d: string | null) => {
    if (!d) return null;
    const delta = Math.round((Date.parse(d) - Date.parse(anchor)) / 86_400_000);
    return new Date(Date.parse(next) + delta * 86_400_000).toISOString().slice(0, 10);
  };
  const fresh = freshStatus(L);
  const [made] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}`, {
    method: "POST",
    prefer: "return=representation",
    body: {
      client_id: t.client_id,
      section_id: t.section_id,
      parent_id: t.parent_id,
      name: t.name,
      tema: t.tema,
      assignee_id: t.assignee_id,
      work_date: t.work_date ? next : null,
      work_time: t.work_time,
      due_date: t.work_date ? shift(t.due_date) : next,
      due_time: t.due_time,
      estimate_hours: Number(t.estimate_hours),
      direct_hours: t.direct_hours == null ? null : Number(t.direct_hours),
      description: t.description,
      tag_ids: t.tag_ids ?? [],
      depends_on: [],
      status_id: fresh,
      recurrence: rule,
      series_id: t.series_id ?? t.id,
      position: t.position + 0.001,
      urgent: false,
    },
  });
  const steps = await rest<TaskRow[]>(
    w.jwt,
    `tasks?select=${TASK_COLS}&parent_id=eq.${t.id}&order=position`,
  );
  if (steps.length && made)
    await rest(w.jwt, "tasks", {
      method: "POST",
      body: steps.map((s) => ({
        client_id: s.client_id,
        section_id: s.section_id,
        parent_id: made.id,
        name: s.name,
        status_id: fresh,
        assignee_id: s.assignee_id,
        estimate_hours: Number(s.estimate_hours),
        description: s.description,
        tag_ids: s.tag_ids ?? [],
        depends_on: [],
        position: s.position,
        tema: "",
        urgent: false,
      })),
    });
  return made ? view(made, L) : null;
}

async function updateTask(w: Who, id: string, b: Body) {
  if (!isUuid(id)) throw new ApiError(400, "Id de tarefa inválido.");
  const L = await lookups(w.jwt);
  const [before] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}&id=eq.${id}`);
  if (!before) throw new ApiError(404, "Tarefa não encontrada.");
  const p: Record<string, unknown> = {};
  if (b["name"] !== undefined) p["name"] = str(b["name"], "Nome", 300);
  if (b["status"] !== undefined) p["status_id"] = pick(L.statuses, b["status"], "status").id;
  if (b["assignee"] !== undefined)
    p["assignee_id"] = b["assignee"] === null ? null : personOf(L, b["assignee"], w.userId).id;
  if (b["workDate"] !== undefined) p["work_date"] = date(b["workDate"], "workDate");
  if (b["workTime"] !== undefined) p["work_time"] = time(b["workTime"], "workTime");
  if (b["dueDate"] !== undefined) p["due_date"] = date(b["dueDate"], "dueDate");
  if (b["dueTime"] !== undefined) p["due_time"] = time(b["dueTime"], "dueTime");
  if (b["urgent"] !== undefined) p["urgent"] = b["urgent"] === true;
  if (b["tema"] !== undefined)
    p["tema"] = String(b["tema"] ?? "")
      .trim()
      .slice(0, 200);
  if (b["description"] !== undefined) p["description"] = textToHtml(String(b["description"] ?? ""));
  if (b["estimateHours"] !== undefined)
    p["estimate_hours"] = hours(b["estimateHours"], "estimateHours");
  if (b["directHours"] !== undefined)
    p["direct_hours"] = b["directHours"] === null ? null : hours(b["directHours"], "directHours");
  const add = b["addEstimate"] as { hours?: unknown; note?: unknown } | undefined;
  if (add && p["estimate_hours"] !== undefined)
    throw new ApiError(
      400,
      "Use estimateHours (corrigir) ou addEstimate (acrescentar), não os dois.",
    );
  // another client: same task (comments, history, steps and hours go along)
  let move: { client: string; section: string | null } | null = null;
  if (b["client"] !== undefined) {
    if (before.parent_id)
      throw new ApiError(
        400,
        "Esta é uma etapa: transfira a tarefa principal, e as etapas vão junto.",
      );
    const to = pick(
      L.clients.filter((c) => !c.archived),
      b["client"],
      "cliente",
    );
    let section: string | null = null;
    if (b["section"] !== undefined && b["section"] !== null) {
      const sections = await rest<{ id: string; name: string }[]>(
        w.jwt,
        `sections?select=id,name&client_id=eq.${to.id}&order=position`,
      );
      section = pick(sections, b["section"], "seção").id;
    }
    if (to.id !== before.client_id) move = { client: to.id, section };
  }
  if (!Object.keys(p).length && !add && !move)
    throw new ApiError(
      400,
      b["client"] !== undefined ? "A tarefa já é desse cliente." : "Nada para alterar.",
    );

  const isDone = (sid: string) => !!L.statuses.find((s) => s.id === sid)?.is_done;
  const completing =
    typeof p["status_id"] === "string" && isDone(p["status_id"]) && !isDone(before.status_id);
  const recurring = completing && !!before.recurrence && !!(before.work_date || before.due_date);
  // completing a delivery with open steps: they are completed together, once confirmed
  const openSteps =
    completing && !before.parent_id
      ? (
          await rest<{ id: string; name: string; status_id: string }[]>(
            w.jwt,
            `tasks?select=id,name,status_id&parent_id=eq.${id}`,
          )
        ).filter((x) => !isDone(x.status_id))
      : [];
  if (openSteps.length && b["completeSteps"] !== true)
    throw new ApiError(
      409,
      `A tarefa tem ${openSteps.length} subtarefa(s) aberta(s): ${openSteps
        .slice(0, 10)
        .map((x) => x.name)
        .join(
          ", ",
        )}. Confirme com o usuário e envie completeSteps: true para concluir todas juntas (timers ativos nelas são encerrados e salvos).`,
    );
  // the rule moves to the new occurrence, as in the app
  if (recurring) p["recurrence"] = null;

  if (openSteps.length) {
    const ids = [id, ...openSteps.map((x) => x.id)];
    await rest(w.jwt, "rpc/stop_task_timers", { method: "POST", body: { task_ids: ids } });
    await rest(w.jwt, `tasks?id=in.(${openSteps.map((x) => x.id).join(",")})`, {
      method: "PATCH",
      body: { status_id: p["status_id"] },
    });
  }
  let row: TaskRow | undefined = before;
  if (Object.keys(p).length) {
    [row] = await rest<TaskRow[]>(w.jwt, `tasks?id=eq.${id}&select=${TASK_COLS}`, {
      method: "PATCH",
      body: p,
      prefer: "return=representation",
    });
    if (!row) throw new ApiError(403, "Sem permissão para alterar esta tarefa.");
  }
  if (move) {
    await rest(w.jwt, "rpc/move_task_to_client", {
      method: "POST",
      body: { target: id, new_client: move.client, new_section: move.section },
    });
    [row] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}&id=eq.${id}`);
  }
  if (add) {
    await rest(w.jwt, "rpc/add_estimate", {
      method: "POST",
      body: {
        target: id,
        extra: hours(add.hours, "addEstimate.hours"),
        note: typeof add.note === "string" ? add.note.slice(0, 60) : null,
      },
    });
    [row] = await rest<TaskRow[]>(w.jwt, `tasks?select=${TASK_COLS}&id=eq.${id}`);
  }
  const next = recurring
    ? await spawnNext(w, L, { ...before, ...row!, recurrence: before.recurrence })
    : null;
  return { updated: view(row!, L), ...(next ? { nextOccurrence: next } : {}) };
}

async function comment(w: Who, id: string, b: Body) {
  if (!isUuid(id)) throw new ApiError(400, "Id de tarefa inválido.");
  const text = str(b["text"], "Comentário", 8000);
  const [made] = await rest<{ id: string; created_at: string }[]>(
    w.jwt,
    "comments?select=id,created_at",
    {
      method: "POST",
      body: { task_id: id, user_id: w.userId, body: textToHtml(text) },
      prefer: "return=representation",
    },
  );
  return { commented: true, id: made?.id, at: made?.created_at };
}

// ---------------------------------------------------------------- router
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export async function handleGpt(req: Request, splat: string): Promise<Response> {
  const parts = splat.split("/").filter(Boolean);
  const method = req.method.toUpperCase();
  try {
    if (method === "GET" && parts[0] === "openapi.json") return json(openapi());
    const w = await authenticate(req);
    const q = new URL(req.url).searchParams;
    const body = async () => {
      if (!w.canWrite)
        throw new ApiError(
          403,
          "Este token é somente leitura. Crie um com permissão de escrita em Meu perfil → ChatGPT.",
        );
      const b = (await req.json().catch(() => null)) as Body | null;
      if (!b || typeof b !== "object") throw new ApiError(400, "Corpo JSON esperado.");
      return b;
    };
    const [a, id, sub] = parts;
    if (method === "GET" && a === "me") return json(await me(w));
    if (method === "GET" && a === "meta") return json(await meta(w));
    if (method === "GET" && a === "clients") return json(await clients(w, q));
    if (method === "GET" && a === "tasks" && !id) return json(await tasks(w, q));
    if (method === "GET" && a === "tasks" && id && !sub) return json(await task(w, id));
    if (method === "GET" && a === "hours") return json(await hoursReport(w, q));
    if (method === "POST" && a === "tasks" && !id)
      return json(await createTask(w, await body()), 201);
    if (method === "PATCH" && a === "tasks" && id && !sub)
      return json(await updateTask(w, id, await body()));
    if (method === "POST" && a === "tasks" && id && sub === "comments")
      return json(await comment(w, id, await body()), 201);
    return json({ error: "Operação não disponível." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    console.error("[gpt]", e);
    return json({ error: "Erro interno. Tente de novo em instantes." }, 500);
  }
}

// ---------------------------------------------------------------- schema for the GPT
export function openapi() {
  const origin = env("PUBLIC_APP_URL") ?? "https://sistemaidonea.com.br";
  const s = (description: string, type = "string", extra: Record<string, unknown> = {}) => ({
    type,
    description,
    ...extra,
  });
  const qp = (name: string, description: string, extra: Record<string, unknown> = {}) => ({
    name,
    in: "query",
    required: false,
    schema: { type: "string", ...extra },
    description,
  });
  const idParam = { name: "id", in: "path", required: true, schema: { type: "string" } };
  const ok = { "200": { description: "OK" } };
  const taskFields = {
    name: s("Nome da tarefa"),
    status: s("Nome ou id do status (ex.: Pendente, Em andamento, Revisão)"),
    assignee: s('Nome, e-mail ou id do responsável; "me" para quem fala'),
    workDate: s("Data de trabalho AAAA-MM-DD"),
    workTime: s("Hora de trabalho HH:MM"),
    dueDate: s("Prazo máximo AAAA-MM-DD"),
    dueTime: s("Hora do prazo HH:MM"),
    urgent: s("Urgente", "boolean"),
    tema: s("Tema"),
    description: s(
      "Descrição. Formatação aceita: uma linha por parágrafo, linha em branco para separar blocos, **negrito**, *itálico*, listas com '- ', títulos com '# ', '## ' ou '### ' e links [texto](https://...). Não envie HTML. Ao alterar, envie o texto completo (substitui a descrição).",
    ),
  };
  return {
    openapi: "3.1.0",
    info: {
      title: "Idônea Workspace",
      version: "1.0.0",
      description:
        "Consulta e atualização de clientes, tarefas, comentários e horas do Idônea Workspace. Datas no fuso America/Sao_Paulo.",
    },
    servers: [{ url: `${origin}/api/gpt` }],
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer" } },
      schemas: {},
    },
    security: [{ token: [] }],
    paths: {
      "/me": {
        get: {
          operationId: "quemSouEu",
          summary: "Usuário do token, data de hoje e se pode gravar",
          responses: ok,
        },
      },
      "/meta": {
        get: {
          operationId: "listarStatusEquipe",
          summary: "Status, equipe e etiquetas",
          responses: ok,
        },
      },
      "/clients": {
        get: {
          operationId: "buscarClientes",
          summary: "Lista clientes com suas seções",
          parameters: [qp("q", "Parte do nome"), qp("archived", "true para incluir arquivados")],
          responses: ok,
        },
      },
      "/tasks": {
        get: {
          operationId: "buscarTarefas",
          summary: "Busca tarefas e etapas. Por padrão só as abertas.",
          parameters: [
            qp("q", "Parte do nome da tarefa"),
            qp("client", "Nome ou id do cliente"),
            qp("assignee", 'Nome, e-mail ou id; "me" para quem fala'),
            qp("status", "Nome ou id do status"),
            qp("open", "true (padrão) abertas, false concluídas, all todas"),
            qp("workFrom", "Data de trabalho a partir de AAAA-MM-DD"),
            qp("workTo", "Data de trabalho até AAAA-MM-DD"),
            qp("dueFrom", "Prazo a partir de AAAA-MM-DD"),
            qp("dueTo", "Prazo até AAAA-MM-DD"),
            qp("urgent", "true para só urgentes"),
            qp("parent", "Id da tarefa principal para listar suas etapas"),
            qp("limit", "Máximo de resultados (padrão 50, até 200)"),
          ],
          responses: ok,
        },
        post: {
          operationId: "criarTarefa",
          summary: "Cria uma tarefa (ou etapa, com parentId). Status padrão: Pendente.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name"],
                  properties: {
                    client: s("Nome ou id do cliente (obrigatório sem parentId)"),
                    section: s("Nome ou id da seção do cliente (padrão: a primeira)"),
                    parentId: s("Id da tarefa principal, para criar uma etapa"),
                    estimateHours: s("Estimativa em horas (ex.: 0.5)", "number"),
                    ...taskFields,
                  },
                },
              },
            },
          },
          responses: { "201": { description: "Criada" } },
        },
      },
      "/tasks/{id}": {
        get: {
          operationId: "verTarefa",
          summary: "Detalhes: etapas, comentários, histórico, estimativa e horas trabalhadas",
          parameters: [idParam],
          responses: ok,
        },
        patch: {
          operationId: "atualizarTarefa",
          summary:
            "Atualiza campos. Concluir uma tarefa recorrente cria a próxima ocorrência, como no app.",
          parameters: [idParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ...taskFields,
                    completeSteps: s(
                      "Ao concluir uma tarefa principal com subtarefas abertas: true conclui todas juntas (só depois de o usuário confirmar)",
                      "boolean",
                    ),
                    client: s(
                      "Transfere a tarefa principal para outro cliente (nome ou id). A tarefa continua a mesma: etapas, comentários, histórico e horas vão junto.",
                    ),
                    section: s(
                      "Com client: nome ou id da seção no novo cliente (padrão: a primeira)",
                    ),
                    assignee: s('Nome, e-mail ou id; "me"; null remove o responsável', "string", {
                      nullable: true,
                    }),
                    estimateHours: s(
                      "CORRIGE a estimativa (substitui o valor), em horas. Com etapas, é a previsão geral da entrega",
                      "number",
                    ),
                    directHours: s(
                      "Com etapas: horas de trabalho direto na tarefa principal (coordenação), que ocupam a pauta do responsável; null = sem trabalho direto",
                      "number",
                      { nullable: true },
                    ),
                    addEstimate: {
                      type: "object",
                      description:
                        "ACRESCENTA tempo à estimativa atual (revisão, alteração), preservando o anterior",
                      properties: {
                        hours: s("Horas a acrescentar (ex.: 0.25 = 15 min)", "number"),
                        note: s("Motivo curto, ex.: Revisão"),
                      },
                      required: ["hours"],
                    },
                  },
                },
              },
            },
          },
          responses: ok,
        },
      },
      "/tasks/{id}/comments": {
        post: {
          operationId: "comentarTarefa",
          summary: "Adiciona um comentário em nome de quem fala",
          parameters: [idParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["text"],
                  properties: {
                    text: s(
                      "Texto. Aceita a mesma formatação da descrição (**negrito**, listas, linhas em branco).",
                    ),
                  },
                },
              },
            },
          },
          responses: { "201": { description: "Criado" } },
        },
      },
      "/hours": {
        get: {
          operationId: "consultarHoras",
          summary:
            "Horas registradas no período, com totais por pessoa, cliente e etiqueta. Cada lançamento traz a etiqueta (id e nome), o id da tarefa e, se for etapa, o id da tarefa principal.",
          parameters: [
            qp("from", "Início AAAA-MM-DD (padrão: hoje)"),
            qp("to", "Fim AAAA-MM-DD (padrão: igual ao início)"),
            qp("person", 'Nome, e-mail ou id; "me"'),
            qp("client", "Nome ou id do cliente"),
            qp("task", "Id da tarefa"),
            qp("tag", "Nome ou id da etiqueta do timer (ex.: Criação, Revisão)"),
          ],
          responses: ok,
        },
      },
    },
  };
}
