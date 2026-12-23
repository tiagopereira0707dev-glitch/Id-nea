// Supabase rows <-> domain types. Column names follow Postgres conventions (snake_case),
// the app keeps the camelCase model it already uses.
import { supabase } from "@/integrations/supabase/client";
import type {
  Activity,
  Attachment,
  Client,
  Comment,
  Draft,
  Holiday,
  Invite,
  MyPlacement,
  MySection,
  Notification,
  NotificationPrefs,
  SavedView,
  Section,
  Status,
  Tag,
  Task,
  TaskTemplate,
  TimeEntry,
  TimeEntryEdit,
  User,
} from "./types";
import { emptyFilters } from "./seed";

interface ProfileRow {
  id: string;
  name: string;
  email: string;
  role: User["role"];
  color: string;
  active: boolean;
  removed_at: string | null;
  guest_client_id: string | null;
  title: string | null;
  avatar_url: string | null;
  sessions_revoked_at: string | null;
}
interface ClientRow {
  id: string;
  name: string;
  color: string;
  archived: boolean;
}
interface MemberRow {
  client_id: string;
  user_id: string;
}
interface SectionRow {
  id: string;
  client_id: string;
  name: string;
  position: number;
}
interface StatusRow {
  id: string;
  name: string;
  color: string;
  position: number;
  is_done: boolean;
}
export interface TaskRow {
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
  recurrence: Task["recurrence"];
  series_id?: string | null;
  completed_at?: string | null;
  status_id: string;
  estimate_hours: number | string;
  direct_hours?: number | string | null;
  plan?: Task["plan"];
  tag_baselines?: Record<string, number | string> | null;
  urgent: boolean;
  description: string;
  depends_on: string[];
  tag_ids: string[] | null;
  position: number;
  created_at: string;
  comment_count?: number | null;
  attachments?: AttachmentRow[];
}
export interface AttachmentRow {
  id: string;
  task_id: string;
  name: string;
  size: number;
  path: string;
  uploaded_by: string;
  created_at: string;
  guest_visible: boolean | null;
  comment_id?: string | null;
}
export interface EntryRow {
  id: string;
  user_id: string;
  description: string;
  client_id: string | null;
  task_id: string | null;
  tag_ids: string[];
  started_at: string;
  ended_at: string | null;
  time_entry_edits?: EditRow[];
}
export interface EditRow {
  entry_id: string;
  edited_by: string | null;
  field: string;
  before: string | null;
  after: string | null;
  edited_at: string;
}
export interface CommentRow {
  id: string;
  task_id: string;
  user_id: string;
  body: string;
  created_at: string;
  edited_at?: string | null;
  pinned_at?: string | null;
  pinned_by?: string | null;
}
export interface ActivityRow {
  id: string;
  task_id: string | null;
  user_id: string | null;
  text: string;
  created_at: string;
}
export interface NotificationRow {
  id: string;
  user_id: string;
  kind: Notification["kind"] | null;
  comment_id: string | null;
  text: string;
  task_id: string | null;
  read: boolean;
  created_at: string;
}
interface InviteRow {
  email: string;
  name: string;
  role: User["role"];
  client_id: string | null;
  created_at: string;
}
interface MySectionRow {
  id: string;
  user_id: string;
  name: string;
  position: number;
  is_inbox: boolean;
}
interface PlacementRow {
  user_id: string;
  task_id: string;
  section_id: string;
  position: number;
}
interface ViewRow {
  id: string;
  owner_id: string;
  name: string;
  shared: boolean;
  position: number;
  filters: Partial<SavedView["filters"]>;
  group_by: SavedView["groupBy"];
  sort_by: SavedView["sortBy"];
  manual_order: string[] | null;
}
interface TemplateRow {
  id: string;
  name: string;
  description: string;
  estimate_hours: number | string;
  steps: TaskTemplate["steps"];
  position: number;
}

function db() {
  if (!supabase) throw new Error("Supabase não configurado");
  return supabase;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Filter = (q: any) => any;
const same: Filter = (q) => q;

/** runs `fn` over `items` with at most `limit` at a time, keeping the order */
async function mapLimit<I, O>(items: I[], limit: number, fn: (i: I) => Promise<O>): Promise<O[]> {
  const out: O[] = new Array<O>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

/**
 * PostgREST caps responses at 1000 rows: the first page also brings the total and the
 * rest comes in parallel. `orders` ends in a unique column so pages never skip or
 * repeat rows.
 */
async function selectAll<T>(
  table: string,
  orders: string[],
  filter: Filter = same,
  columns = "*",
): Promise<T[]> {
  const size = 1000;
  const page = (from: number, count: boolean) => {
    let q = filter(
      db()
        .from(table)
        .select(columns, count ? { count: "exact" } : {}),
    );
    for (const o of orders) q = q.order(o);
    return q.range(from, from + size - 1) as PromiseLike<{
      data: T[] | null;
      error: unknown;
      count?: number | null;
    }>;
  };
  const first = await page(0, true);
  if (first.error) throw first.error;
  const out = [...(first.data ?? [])];
  const total = first.count ?? out.length;
  if (out.length < size || total <= size) return out;
  const starts: number[] = [];
  for (let f = size; f < total; f += size) starts.push(f);
  const rest = await mapLimit(starts, 6, async (f) => {
    const r = await page(f, false);
    if (r.error) throw r.error;
    return r.data ?? [];
  });
  rest.forEach((rows) => out.push(...rows));
  return out;
}

export interface Snapshot {
  users: User[];
  clients: Client[];
  sections: Section[];
  statuses: Status[];
  tags: Tag[];
  tasks: Task[];
  entries: TimeEntry[];
  comments: Comment[];
  activity: Activity[];
  notifications: Notification[];
  invites: Invite[];
  mySections: MySection[];
  myPlacements: MyPlacement[];
  savedViews: SavedView[];
  templates: TaskTemplate[];
  holidays: Holiday[];
  prefs: NotificationPrefs | null;
  drafts: Draft[];
  logo: string | null;
  /** optional version for the light theme */
  logoLight: string | null;
  /** what was loaded at login (older items come on demand) */
  window: LoadWindow;
  /** totals of what is not loaded */
  archive: ArchiveSummary;
}

/** time entries started from `entriesFrom`; finished tasks completed from `tasksBefore` */
export interface LoadWindow {
  entriesFrom: string;
  tasksBefore: string;
}
export interface ArchiveSummary {
  hours: { client_id: string | null; task_id: string | null; hours: number }[];
  done: { client_id: string; assignee_id: string | null; n: number }[];
}
export const emptyArchive = (): ArchiveSummary => ({ hours: [], done: [] });

export type TableName =
  keyof Omit<Snapshot, "logo" | "logoLight" | "window" | "archive"> | "settings";

const groupBy = <T, K extends string>(rows: T[], key: (r: T) => K) => {
  const m = new Map<K, T[]>();
  rows.forEach((r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]));
  return m;
};

export const toAttachment = (f: AttachmentRow): Attachment => ({
  id: f.id,
  name: f.name,
  size: f.size,
  url: f.path,
  uploadedBy: f.uploaded_by,
  createdAt: f.created_at,
  guestVisible: !!f.guest_visible,
  commentId: f.comment_id ?? null,
});

export const toTask = (
  r: TaskRow,
  files: Attachment[] = (r.attachments ?? []).map(toAttachment),
): Task => ({
  id: r.id,
  clientId: r.client_id,
  sectionId: r.section_id,
  parentId: r.parent_id,
  name: r.name,
  tema: r.tema,
  assigneeId: r.assignee_id,
  workDate: r.work_date,
  workTime: r.work_time ? r.work_time.slice(0, 5) : null,
  dueDate: r.due_date,
  dueTime: r.due_time ? r.due_time.slice(0, 5) : null,
  recurrence: r.recurrence ?? null,
  seriesId: r.series_id ?? null,
  completedAt: r.completed_at ?? null,
  statusId: r.status_id,
  estimateHours: Number(r.estimate_hours),
  directHours: r.direct_hours == null ? null : Number(r.direct_hours),
  plan: r.plan ?? null,
  tagBaselines: Object.fromEntries(
    Object.entries(r.tag_baselines ?? {}).map(([k, v]) => [k, Number(v)]),
  ),
  urgent: r.urgent,
  description: r.description,
  dependsOn: r.depends_on ?? [],
  tagIds: r.tag_ids ?? [],
  attachments: files,
  order: r.position,
  createdAt: r.created_at,
  commentCount: r.comment_count ?? 0,
});

export const toEdit = (e: EditRow): TimeEntryEdit => ({
  at: e.edited_at,
  byId: e.edited_by ?? "",
  field: e.field,
  before: e.before ?? "",
  after: e.after ?? "",
});

export const toEntry = (
  r: EntryRow,
  edits: TimeEntryEdit[] = (r.time_entry_edits ?? []).map(toEdit),
): TimeEntry => ({
  id: r.id,
  userId: r.user_id,
  description: r.description,
  clientId: r.client_id,
  taskId: r.task_id,
  tagIds: r.tag_ids ?? [],
  start: r.started_at,
  end: r.ended_at,
  edits: [...edits].sort((a, b) => a.at.localeCompare(b.at)),
});

export const toComment = (r: CommentRow): Comment => ({
  id: r.id,
  taskId: r.task_id,
  userId: r.user_id,
  text: r.body,
  createdAt: r.created_at,
  editedAt: r.edited_at ?? null,
  pinnedAt: r.pinned_at ?? null,
  pinnedBy: r.pinned_by ?? null,
});

export const toActivity = (r: ActivityRow): Activity => ({
  id: r.id,
  taskId: r.task_id,
  userId: r.user_id ?? "",
  text: r.text,
  createdAt: r.created_at,
});

export const toNotification = (r: NotificationRow): Notification => ({
  id: r.id,
  userId: r.user_id,
  kind: r.kind ?? (r.text.includes("mencionou") ? "mention" : "assignment"),
  commentId: r.comment_id,
  text: r.text,
  taskId: r.task_id,
  read: r.read,
  createdAt: r.created_at,
});

const TASK_COLUMNS = "*, attachments(*)";
const ENTRY_COLUMNS = "*, time_entry_edits(*)";
const byPosition = ["position", "id"];

/** days of history loaded at login; older items come on demand */
export const ENTRY_DAYS = 120;
export const DONE_TASK_DAYS = 90;
export const makeWindow = (now = new Date()): LoadWindow => {
  const day = (n: number) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d.toISOString();
  };
  return { entriesFrom: day(ENTRY_DAYS), tasksBefore: day(DONE_TASK_DAYS) };
};

const taskRows = async (filter: Filter) =>
  (await selectAll<TaskRow>("tasks", byPosition, filter, TASK_COLUMNS)).map((r) => toTask(r));

export const loaders = {
  /** everyone, including guests and removed people (their history stays readable) */
  async users() {
    return (await selectAll<ProfileRow>("profiles", ["created_at", "id"])).map((r): User => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      color: r.color,
      active: r.active,
      removedAt: r.removed_at,
      guestClientId: r.guest_client_id,
      title: r.title ?? "",
      avatarUrl: r.avatar_url,
      sessionsRevokedAt: r.sessions_revoked_at,
    }));
  },
  async clients() {
    const [rows, members] = await Promise.all([
      selectAll<ClientRow>("clients", ["name", "id"]),
      selectAll<MemberRow>("client_members", ["client_id", "user_id"]),
    ]);
    const byClient = groupBy(members, (m) => m.client_id);
    return rows.map((r): Client => ({
      id: r.id,
      name: r.name,
      color: r.color,
      archived: r.archived,
      memberIds: (byClient.get(r.id) ?? []).map((m) => m.user_id),
    }));
  },
  async sections() {
    return (await selectAll<SectionRow>("sections", byPosition)).map((r): Section => ({
      id: r.id,
      clientId: r.client_id,
      name: r.name,
      order: r.position,
    }));
  },
  async statuses() {
    return (await selectAll<StatusRow>("statuses", byPosition)).map((r): Status => ({
      id: r.id,
      name: r.name,
      color: r.color,
      order: r.position,
      done: r.is_done,
    }));
  },
  async tags() {
    return (await selectAll<Tag>("tags", ["name", "id"])).map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
    }));
  },
  /** open tasks, every step, and tasks finished since `tasksBefore` (with attachments) */
  async tasks(window: LoadWindow = makeWindow(), doneIds: string[] = []) {
    return taskRows(
      doneIds.length
        ? (q) =>
            q.or(
              `status_id.not.in.(${doneIds.join(",")}),completed_at.is.null,completed_at.gte.${window.tasksBefore},parent_id.not.is.null`,
            )
        : same,
    );
  },
  /** older finished tasks: of a client, of a person, of a recurring series, or all */
  async doneTasks(
    window: LoadWindow,
    doneIds: string[],
    scope: { clientId?: string; assigneeId?: string; seriesId?: string },
  ) {
    if (!doneIds.length) return [];
    return taskRows((q) => {
      let x = q.in("status_id", doneIds).lt("completed_at", window.tasksBefore);
      if (scope.clientId) x = x.eq("client_id", scope.clientId);
      if (scope.assigneeId) x = x.eq("assignee_id", scope.assigneeId);
      if (scope.seriesId) x = x.or(`id.eq.${scope.seriesId},series_id.eq.${scope.seriesId}`);
      return x;
    });
  },
  async tasksByIds(ids: string[]) {
    const parts: string[][] = [];
    for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
    return (await mapLimit(parts, 4, (part) => taskRows((q) => q.in("id", part)))).flat();
  },
  /** entries started since `from`, plus any running timer */
  async entries(from: string = makeWindow().entriesFrom) {
    return (
      await selectAll<EntryRow>(
        "time_entries",
        ["started_at", "id"],
        (q) => q.or(`started_at.gte.${from},ended_at.is.null`),
        ENTRY_COLUMNS,
      )
    ).map((r) => toEntry(r));
  },
  /** finished entries started in [from, to) */
  async entriesBetween(from: string, to: string) {
    return (
      await selectAll<EntryRow>(
        "time_entries",
        ["started_at", "id"],
        (q) => q.gte("started_at", from).lt("started_at", to).not("ended_at", "is", null),
        ENTRY_COLUMNS,
      )
    ).map((r) => toEntry(r));
  },
  async archive(window: LoadWindow): Promise<ArchiveSummary> {
    const { data, error } = await db().rpc("archive_summary", {
      entries_before: window.entriesFrom,
      tasks_before: window.tasksBefore,
    });
    if (error || !data) return emptyArchive(); // before the 2 Dec migration
    const d = data as Partial<ArchiveSummary>;
    return {
      hours: (d.hours ?? []).map((h) => ({ ...h, hours: Number(h.hours) })),
      done: d.done ?? [],
    };
  },
  /** a task's conversation, loaded when the task is opened */
  async comments(taskId: string) {
    return (
      await selectAll<CommentRow>("comments", ["created_at", "id"], (q) => q.eq("task_id", taskId))
    ).map(toComment);
  },
  /** a task's history, loaded when the task is opened */
  async activity(taskId: string) {
    return (
      await selectAll<ActivityRow>("activity", ["created_at", "id"], (q) => q.eq("task_id", taskId))
    )
      .reverse()
      .map(toActivity);
  },
  async notifications() {
    return (await selectAll<NotificationRow>("notifications", ["created_at", "id"]))
      .reverse()
      .map(toNotification);
  },
  async invites() {
    const { data, error } = await db().from("invites").select("*").order("created_at");
    if (error) return []; // members can't read invites
    return (data as InviteRow[]).map((r): Invite => ({
      email: r.email,
      name: r.name,
      role: r.role,
      clientId: r.client_id,
      createdAt: r.created_at,
    }));
  },
  async mySections() {
    return (await selectAll<MySectionRow>("my_sections", byPosition)).map((r): MySection => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      order: r.position,
      inbox: r.is_inbox,
    }));
  },
  async myPlacements() {
    return (
      await selectAll<PlacementRow>("my_task_places", ["position", "task_id", "user_id"])
    ).map((r): MyPlacement => ({
      userId: r.user_id,
      taskId: r.task_id,
      sectionId: r.section_id,
      order: r.position,
    }));
  },
  async savedViews() {
    return (await selectAll<ViewRow>("saved_views", byPosition)).map((r): SavedView => ({
      id: r.id,
      ownerId: r.owner_id,
      name: r.name,
      shared: r.shared,
      order: r.position,
      filters: { ...emptyFilters(), ...r.filters },
      groupBy: r.group_by,
      sortBy: r.sort_by,
      manualOrder: r.manual_order ?? [],
    }));
  },
  async templates() {
    return (await selectAll<TemplateRow>("task_templates", byPosition)).map((r): TaskTemplate => ({
      id: r.id,
      name: r.name,
      description: r.description,
      estimateHours: Number(r.estimate_hours),
      steps: r.steps ?? [],
      order: r.position,
    }));
  },
  async holidays() {
    // tolerant: the app still opens if the 12 Nov migration has not been applied yet
    const { data, error } = await db().from("holidays").select("*").order("date");
    if (error) return [];
    return (data as Holiday[]).map((r) => ({ date: r.date, name: r.name }));
  },
  /** own notification preferences (null = defaults); tolerant before the 16 Nov migration */
  async prefs() {
    const { data, error } = await db().from("notification_prefs").select("*").maybeSingle();
    if (error || !data) return null;
    const r = data as NotificationPrefs;
    return {
      mentions: r.mentions,
      assignments: r.assignments,
      updates: r.updates,
      drafts: r.drafts,
    };
  },
  async drafts() {
    const { data, error } = await db().from("comment_drafts").select("*");
    if (error) return [];
    return (data as { user_id: string; task_id: string; body: string; updated_at: string }[]).map(
      (r): Draft => ({
        userId: r.user_id,
        taskId: r.task_id,
        body: r.body,
        updatedAt: r.updated_at,
      }),
    );
  },
  async settings() {
    const { data } = await db()
      .from("app_settings")
      .select("logo_url, logo_light_url")
      .eq("id", 1)
      .maybeSingle();
    return {
      logo: (data?.logo_url as string | null) ?? null,
      logoLight: (data?.logo_light_url as string | null) ?? null,
    };
  },
};

/**
 * What the app needs at login: everything small, plus open/recent tasks and recent hours.
 * Comments and history load per task; older tasks and hours on demand (see sync.ts).
 */
export async function loadSnapshot(): Promise<Snapshot> {
  const window = makeWindow();
  const statuses = await loaders.statuses();
  const doneIds = statuses.filter((s) => s.done).map((s) => s.id);
  const [
    users,
    clients,
    sections,
    tags,
    tasks,
    entries,
    notifications,
    invites,
    mySections,
    myPlacements,
    savedViews,
    templates,
    holidays,
    prefs,
    drafts,
    settings,
    archive,
  ] = await Promise.all([
    loaders.users(),
    loaders.clients(),
    loaders.sections(),
    loaders.tags(),
    loaders.tasks(window, doneIds),
    loaders.entries(window.entriesFrom),
    loaders.notifications(),
    loaders.invites(),
    loaders.mySections(),
    loaders.myPlacements(),
    loaders.savedViews(),
    loaders.templates(),
    loaders.holidays(),
    loaders.prefs(),
    loaders.drafts(),
    loaders.settings(),
    loaders.archive(window),
  ]);
  // a recent step or a dependency may point at an older finished task: bring those too
  const have = new Set(tasks.map((t) => t.id));
  const missing = [
    ...new Set(
      tasks
        .flatMap((t) => [t.parentId, ...t.dependsOn])
        .filter((x): x is string => !!x && !have.has(x)),
    ),
  ];
  if (missing.length) tasks.push(...(await loaders.tasksByIds(missing)));
  return {
    users,
    clients,
    sections,
    statuses,
    tags,
    tasks,
    entries,
    comments: [],
    activity: [],
    notifications,
    invites,
    mySections,
    myPlacements,
    savedViews,
    templates,
    holidays,
    prefs,
    drafts,
    ...settings,
    window,
    archive,
  };
}

/** Which slice of the snapshot a realtime change on a table refreshes. */
export const TABLE_TO_SLICE: Record<string, TableName> = {
  profiles: "users",
  clients: "clients",
  client_members: "clients",
  sections: "sections",
  statuses: "statuses",
  tags: "tags",
  tasks: "tasks",
  attachments: "tasks",
  time_entries: "entries",
  comments: "comments",
  activity: "activity",
  notifications: "notifications",
  app_settings: "settings",
  my_sections: "mySections",
  my_task_places: "myPlacements",
  saved_views: "savedViews",
  task_templates: "templates",
  holidays: "holidays",
};

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

async function run<T extends { error: unknown }>(p: PromiseLike<T>) {
  const res = await p;
  if (res.error) throw res.error;
  return res;
}

const taskRow = (t: Partial<Task>) => {
  const r: Record<string, unknown> = {};
  if (t.id !== undefined) r["id"] = t.id;
  if (t.clientId !== undefined) r["client_id"] = t.clientId;
  if (t.sectionId !== undefined) r["section_id"] = t.sectionId;
  if (t.parentId !== undefined) r["parent_id"] = t.parentId;
  if (t.name !== undefined) r["name"] = t.name;
  if (t.tema !== undefined) r["tema"] = t.tema;
  if (t.assigneeId !== undefined) r["assignee_id"] = t.assigneeId;
  if (t.workDate !== undefined) r["work_date"] = t.workDate;
  if (t.workTime !== undefined) r["work_time"] = t.workTime;
  if (t.dueDate !== undefined) r["due_date"] = t.dueDate;
  if (t.dueTime !== undefined) r["due_time"] = t.dueTime;
  if (t.recurrence !== undefined) r["recurrence"] = t.recurrence;
  if (t.seriesId) r["series_id"] = t.seriesId;
  if (t.statusId !== undefined) r["status_id"] = t.statusId;
  if (t.estimateHours !== undefined) r["estimate_hours"] = t.estimateHours;
  if (t.directHours !== undefined) r["direct_hours"] = t.directHours;
  if (t.plan !== undefined) r["plan"] = t.plan;
  if (t.urgent !== undefined) r["urgent"] = t.urgent;
  if (t.description !== undefined) r["description"] = t.description;
  if (t.dependsOn !== undefined) r["depends_on"] = t.dependsOn;
  if (t.tagIds !== undefined) r["tag_ids"] = t.tagIds;
  if (t.order !== undefined) r["position"] = t.order;
  return r;
};

const entryRow = (e: Partial<TimeEntry>) => {
  const r: Record<string, unknown> = {};
  if (e.id !== undefined) r["id"] = e.id;
  if (e.userId !== undefined) r["user_id"] = e.userId;
  if (e.description !== undefined) r["description"] = e.description;
  if (e.clientId !== undefined) r["client_id"] = e.clientId;
  if (e.taskId !== undefined) r["task_id"] = e.taskId;
  if (e.tagIds !== undefined) r["tag_ids"] = e.tagIds;
  if (e.start !== undefined) r["started_at"] = e.start;
  if (e.end !== undefined) r["ended_at"] = e.end;
  return r;
};

export const remote = {
  // clients
  async addClient(c: Client, section: Section) {
    await run(
      db()
        .from("clients")
        .insert({ id: c.id, name: c.name, color: c.color, archived: !!c.archived }),
    );
    if (c.memberIds.length)
      await run(
        db()
          .from("client_members")
          .insert(c.memberIds.map((u) => ({ client_id: c.id, user_id: u }))),
      );
    await run(
      db()
        .from("sections")
        .insert({ id: section.id, client_id: c.id, name: section.name, position: section.order }),
    );
  },
  async updateClient(id: string, patch: Partial<Client>) {
    const r: Record<string, unknown> = {};
    if (patch.name !== undefined) r["name"] = patch.name;
    if (patch.color !== undefined) r["color"] = patch.color;
    if (patch.archived !== undefined) r["archived"] = patch.archived;
    if (Object.keys(r).length) await run(db().from("clients").update(r).eq("id", id));
    if (patch.memberIds) {
      await run(db().from("client_members").delete().eq("client_id", id));
      if (patch.memberIds.length)
        await run(
          db()
            .from("client_members")
            .insert(patch.memberIds.map((u) => ({ client_id: id, user_id: u }))),
        );
    }
  },

  // sections
  addSection: (s: Section) =>
    run(
      db()
        .from("sections")
        .insert({ id: s.id, client_id: s.clientId, name: s.name, position: s.order }),
    ),
  renameSection: (id: string, name: string) =>
    run(db().from("sections").update({ name }).eq("id", id)),
  async reorderSections(list: Section[]) {
    await Promise.all(
      list.map((s) => run(db().from("sections").update({ position: s.order }).eq("id", s.id))),
    );
  },
  async deleteSection(id: string, moveTo: string) {
    await run(db().from("tasks").update({ section_id: moveTo }).eq("section_id", id));
    await run(db().from("sections").delete().eq("id", id));
  },

  // tasks
  addTask: (t: Task) => run(db().from("tasks").insert(taskRow(t))),
  updateTask: (id: string, patch: Partial<Task>) =>
    run(db().from("tasks").update(taskRow(patch)).eq("id", id)),
  deleteTask: (id: string) => run(db().from("tasks").delete().eq("id", id)),
  async reorderTasks(list: Pick<Task, "id" | "sectionId" | "order">[]) {
    await Promise.all(
      list.map((t) =>
        run(
          db().from("tasks").update({ section_id: t.sectionId, position: t.order }).eq("id", t.id),
        ),
      ),
    );
  },
  addComment: (c: Comment) =>
    run(
      db()
        .from("comments")
        .insert({ id: c.id, task_id: c.taskId, user_id: c.userId, body: c.text }),
    ),

  editComment: (id: string, body: string) =>
    run(db().from("comments").update({ body }).eq("id", id)),
  deleteComment: (id: string) => run(db().from("comments").delete().eq("id", id)),
  pinComment: (id: string, pinned: boolean) => run(db().rpc("pin_comment", { target: id, pinned })),
  addEstimate: (id: string, extra: number, note: string) =>
    run(db().rpc("add_estimate", { target: id, extra, note: note || null })),
  setTagBaseline: (id: string, tag: string, hours: number) =>
    run(db().rpc("set_tag_baseline", { target: id, tag, hours })),
  /** stops (and saves) the timers running on these tasks, whoever started them */
  stopTaskTimers: (taskIds: string[]) => run(db().rpc("stop_task_timers", { task_ids: taskIds })),
  /** the task, its steps and their hours go to another client (same task, same history) */
  moveTaskToClient: (id: string, clientId: string, sectionId: string | null) =>
    run(
      db().rpc("move_task_to_client", {
        target: id,
        new_client: clientId,
        new_section: sectionId,
      }),
    ),
  async clientUsage(id: string) {
    const { data, error } = await db().rpc("client_usage", { target: id });
    if (error) throw error;
    const r = ((data as unknown as Record<string, unknown>[] | null) ?? [])[0] ?? {};
    return {
      tasks: Number(r["tasks"] ?? 0),
      comments: Number(r["comments"] ?? 0),
      attachments: Number(r["attachments"] ?? 0),
      entries: Number(r["entries"] ?? 0),
      hours: Number(r["hours"] ?? 0),
    };
  },
  async deleteClient(id: string) {
    const { data, error } = await db().rpc("delete_client", { target: id });
    if (error) throw error;
    const paths = ((data as unknown as string[] | null) ?? []).filter(Boolean);
    // files go after the rows; a leftover file is harmless, a missing one is not
    for (let i = 0; i < paths.length; i += 100)
      await db()
        .storage.from("attachments")
        .remove(paths.slice(i, i + 100));
  },

  async uploadAttachment(
    taskId: string,
    file: File,
    id: string,
    userId: string,
    commentId: string | null = null,
  ) {
    const path = `${taskId}/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    // without a charset, browsers show accents in .txt/.csv previews as garbage
    const type = file.type || "application/octet-stream";
    const contentType =
      /^text\/|json|xml|csv/.test(type) && !/charset=/i.test(type) ? `${type};charset=utf-8` : type;
    await run(db().storage.from("attachments").upload(path, file, { contentType }));
    await run(
      db()
        .from("attachments")
        .insert({
          id,
          task_id: taskId,
          name: file.name,
          size: file.size,
          path,
          uploaded_by: userId,
          ...(commentId ? { comment_id: commentId } : {}),
        }),
    );
    return path;
  },
  setAttachmentGuest: (id: string, visible: boolean) =>
    run(db().from("attachments").update({ guest_visible: visible }).eq("id", id)),
  async removeAttachment(id: string, path: string) {
    await run(db().from("attachments").delete().eq("id", id));
    await db().storage.from("attachments").remove([path]);
  },
  async attachmentUrl(path: string) {
    const { data, error } = await db()
      .storage.from("attachments")
      .createSignedUrl(path, 60 * 10);
    if (error) throw error;
    return data.signedUrl;
  },

  // settings
  upsertStatus: (s: Status) =>
    run(
      db()
        .from("statuses")
        .upsert({ id: s.id, name: s.name, color: s.color, position: s.order, is_done: s.done }),
    ),
  async deleteStatus(id: string, fallback: string) {
    await run(db().from("tasks").update({ status_id: fallback }).eq("status_id", id));
    await run(db().from("statuses").delete().eq("id", id));
  },
  async reorderStatuses(list: Status[]) {
    await Promise.all(
      list.map((s) => run(db().from("statuses").update({ position: s.order }).eq("id", s.id))),
    );
  },
  upsertTag: (t: Tag) => run(db().from("tags").upsert({ id: t.id, name: t.name, color: t.color })),
  deleteTag: (id: string) => run(db().from("tags").delete().eq("id", id)),
  updateUser: (id: string, patch: Partial<User>) => {
    const r: Record<string, unknown> = {};
    if (patch.role !== undefined) r["role"] = patch.role;
    if (patch.name !== undefined) r["name"] = patch.name;
    if (patch.color !== undefined) r["color"] = patch.color;
    return run(db().from("profiles").update(r).eq("id", id));
  },
  invite: (i: Invite) =>
    run(
      db()
        .from("invites")
        .upsert({
          email: i.email.toLowerCase(),
          name: i.name,
          role: i.role,
          client_id: i.role === "convidado" ? (i.clientId ?? null) : null,
        }),
    ),
  /** cuts access at once; open tasks go to `transferTo` (null = no assignee) */
  removeMember: (id: string, transferTo: string | null) =>
    run(db().rpc("remove_member", { target: id, transfer_to: transferTo })),
  restoreMember: (id: string) => run(db().rpc("restore_member", { target: id })),
  upsertHoliday: (h: Holiday) => run(db().from("holidays").upsert(h)),
  deleteHoliday: (date: string) => run(db().from("holidays").delete().eq("date", date)),
  revokeInvite: (email: string) => run(db().from("invites").delete().eq("email", email)),
  async setLogo(file: File | null, light = false) {
    let url: string | null = null;
    if (file) {
      const path = `logo-${Date.now()}.${file.name.split(".").pop() ?? "png"}`;
      await run(db().storage.from("branding").upload(path, file, { upsert: true }));
      url = db().storage.from("branding").getPublicUrl(path).data.publicUrl;
    }
    await run(
      db()
        .from("app_settings")
        .update(light ? { logo_light_url: url } : { logo_url: url })
        .eq("id", 1),
    );
    return url;
  },
  upsertTemplate: (t: TaskTemplate) =>
    run(
      db().from("task_templates").upsert({
        id: t.id,
        name: t.name,
        description: t.description,
        estimate_hours: t.estimateHours,
        steps: t.steps,
        position: t.order,
      }),
    ),
  deleteTemplate: (id: string) => run(db().from("task_templates").delete().eq("id", id)),

  // time tracking
  async startEntry(e: TimeEntry) {
    // close any running timer first — the database allows only one per person
    await run(
      db()
        .from("time_entries")
        .update({ ended_at: e.start })
        .eq("user_id", e.userId)
        .is("ended_at", null),
    );
    await run(db().from("time_entries").insert(entryRow(e)));
  },
  stopEntries: (userId: string, at: string) =>
    run(
      db().from("time_entries").update({ ended_at: at }).eq("user_id", userId).is("ended_at", null),
    ),
  addEntry: (e: TimeEntry) => run(db().from("time_entries").insert(entryRow(e))),
  updateEntry: (id: string, patch: Partial<TimeEntry>) =>
    run(db().from("time_entries").update(entryRow(patch)).eq("id", id)),
  deleteEntry: (id: string) => run(db().from("time_entries").delete().eq("id", id)),

  // minhas tarefas
  upsertMySection: (m: MySection) =>
    run(
      db().from("my_sections").upsert({
        id: m.id,
        user_id: m.userId,
        name: m.name,
        position: m.order,
        is_inbox: m.inbox,
      }),
    ),
  deleteMySection: (id: string) => run(db().from("my_sections").delete().eq("id", id)),
  async reorderMySections(list: MySection[]) {
    await Promise.all(
      list.map((m) => run(db().from("my_sections").update({ position: m.order }).eq("id", m.id))),
    );
  },
  async placeMyTasks(list: MyPlacement[]) {
    if (!list.length) return;
    await run(
      db()
        .from("my_task_places")
        .upsert(
          list.map((p) => ({
            user_id: p.userId,
            task_id: p.taskId,
            section_id: p.sectionId,
            position: p.order,
          })),
        ),
    );
  },

  // saved views
  upsertView: (v: SavedView) =>
    run(
      db().from("saved_views").upsert({
        id: v.id,
        owner_id: v.ownerId,
        name: v.name,
        shared: v.shared,
        position: v.order,
        filters: v.filters,
        group_by: v.groupBy,
        sort_by: v.sortBy,
        manual_order: v.manualOrder,
      }),
    ),
  deleteView: (id: string) => run(db().from("saved_views").delete().eq("id", id)),

  markNotificationRead: (id: string) =>
    run(db().from("notifications").update({ read: true }).eq("id", id)),
  savePrefs: (userId: string, p: NotificationPrefs) =>
    run(
      db()
        .from("notification_prefs")
        .upsert({ user_id: userId, ...p }),
    ),
  upsertDraft: (d: Draft) =>
    run(
      db().from("comment_drafts").upsert({
        user_id: d.userId,
        task_id: d.taskId,
        body: d.body,
        updated_at: d.updatedAt,
      }),
    ),
  deleteDraft: (userId: string, taskId: string) =>
    run(db().from("comment_drafts").delete().eq("user_id", userId).eq("task_id", taskId)),
  remindMyDrafts: () => run(db().rpc("remind_my_drafts")),
  deleteSentDraft: (taskId: string, body: string) =>
    run(db().rpc("delete_sent_draft", { target: taskId, sent: body })),

  // profile & sessions
  updateProfile: (
    id: string,
    patch: { name?: string; title?: string; avatarUrl?: string | null },
  ) => {
    const r: Record<string, unknown> = {};
    if (patch.name !== undefined) r["name"] = patch.name;
    if (patch.title !== undefined) r["title"] = patch.title;
    if (patch.avatarUrl !== undefined) r["avatar_url"] = patch.avatarUrl;
    return run(db().from("profiles").update(r).eq("id", id));
  },
  async uploadAvatar(userId: string, file: File) {
    const ext = (file.name.split(".").pop() ?? "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${userId}/avatar-${Date.now()}.${ext || "png"}`;
    await run(db().storage.from("avatars").upload(path, file, { upsert: true }));
    return db().storage.from("avatars").getPublicUrl(path).data.publicUrl;
  },
  revokeSessions: (target: string | null) =>
    run(db().rpc("revoke_sessions", target ? { target } : {})),
  async revocations(userId: string) {
    const { data, error } = await db()
      .from("session_revocations")
      .select("revoked_by, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5);
    if (error) return [];
    return data as { revoked_by: string | null; created_at: string }[];
  },

  markNotificationsRead: (userId: string) =>
    run(db().from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false)),
};
