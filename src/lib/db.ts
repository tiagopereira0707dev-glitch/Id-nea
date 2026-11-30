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
interface TaskRow {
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
  urgent: boolean;
  description: string;
  depends_on: string[];
  tag_ids: string[] | null;
  position: number;
  created_at: string;
}
interface AttachmentRow {
  id: string;
  task_id: string;
  name: string;
  size: number;
  path: string;
  uploaded_by: string;
  created_at: string;
  guest_visible: boolean | null;
}
interface EntryRow {
  id: string;
  user_id: string;
  description: string;
  client_id: string | null;
  task_id: string | null;
  tag_ids: string[];
  started_at: string;
  ended_at: string | null;
}
interface EditRow {
  entry_id: string;
  edited_by: string | null;
  field: string;
  before: string | null;
  after: string | null;
  edited_at: string;
}
interface CommentRow {
  id: string;
  task_id: string;
  user_id: string;
  body: string;
  created_at: string;
}
interface ActivityRow {
  id: string;
  task_id: string | null;
  user_id: string | null;
  text: string;
  created_at: string;
}
interface NotificationRow {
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

/** PostgREST caps responses at 1000 rows; page through everything. */
async function selectAll<T>(table: string, order: string): Promise<T[]> {
  const out: T[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await db()
      .from(table)
      .select("*")
      .order(order)
      .range(from, from + size - 1);
    if (error) throw error;
    out.push(...(data as T[]));
    if (!data || data.length < size) return out;
  }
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
}

export type TableName = keyof Omit<Snapshot, "logo" | "logoLight"> | "settings";

const groupBy = <T, K extends string>(rows: T[], key: (r: T) => K) => {
  const m = new Map<K, T[]>();
  rows.forEach((r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]));
  return m;
};

const toTask = (r: TaskRow, files: Attachment[]): Task => ({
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
  urgent: r.urgent,
  description: r.description,
  dependsOn: r.depends_on ?? [],
  tagIds: r.tag_ids ?? [],
  attachments: files,
  order: r.position,
  createdAt: r.created_at,
});

export const loaders = {
  /** everyone, including guests and removed people (their history stays readable) */
  async users() {
    return (await selectAll<ProfileRow>("profiles", "created_at")).map((r): User => ({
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
      selectAll<ClientRow>("clients", "name"),
      selectAll<MemberRow>("client_members", "client_id"),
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
    return (await selectAll<SectionRow>("sections", "position")).map((r): Section => ({
      id: r.id,
      clientId: r.client_id,
      name: r.name,
      order: r.position,
    }));
  },
  async statuses() {
    return (await selectAll<StatusRow>("statuses", "position")).map((r): Status => ({
      id: r.id,
      name: r.name,
      color: r.color,
      order: r.position,
      done: r.is_done,
    }));
  },
  async tags() {
    return (await selectAll<Tag>("tags", "name")).map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
    }));
  },
  async tasks() {
    const [rows, files] = await Promise.all([
      selectAll<TaskRow>("tasks", "position"),
      selectAll<AttachmentRow>("attachments", "created_at"),
    ]);
    const byTask = groupBy(files, (f) => f.task_id);
    return rows.map((r) =>
      toTask(
        r,
        (byTask.get(r.id) ?? []).map((f) => ({
          id: f.id,
          name: f.name,
          size: f.size,
          url: f.path,
          uploadedBy: f.uploaded_by,
          createdAt: f.created_at,
          guestVisible: !!f.guest_visible,
        })),
      ),
    );
  },
  async entries() {
    const [rows, edits] = await Promise.all([
      selectAll<EntryRow>("time_entries", "started_at"),
      selectAll<EditRow>("time_entry_edits", "edited_at"),
    ]);
    const byEntry = groupBy(edits, (e) => e.entry_id);
    return rows.map((r): TimeEntry => ({
      id: r.id,
      userId: r.user_id,
      description: r.description,
      clientId: r.client_id,
      taskId: r.task_id,
      tagIds: r.tag_ids ?? [],
      start: r.started_at,
      end: r.ended_at,
      edits: (byEntry.get(r.id) ?? []).map((e): TimeEntryEdit => ({
        at: e.edited_at,
        byId: e.edited_by ?? "",
        field: e.field,
        before: e.before ?? "",
        after: e.after ?? "",
      })),
    }));
  },
  async comments() {
    return (await selectAll<CommentRow>("comments", "created_at")).map((r): Comment => ({
      id: r.id,
      taskId: r.task_id,
      userId: r.user_id,
      text: r.body,
      createdAt: r.created_at,
    }));
  },
  async activity() {
    return (await selectAll<ActivityRow>("activity", "created_at"))
      .reverse()
      .map((r): Activity => ({
        id: r.id,
        taskId: r.task_id,
        userId: r.user_id ?? "",
        text: r.text,
        createdAt: r.created_at,
      }));
  },
  async notifications() {
    return (await selectAll<NotificationRow>("notifications", "created_at"))
      .reverse()
      .map((r): Notification => ({
        id: r.id,
        userId: r.user_id,
        kind: r.kind ?? (r.text.includes("mencionou") ? "mention" : "assignment"),
        commentId: r.comment_id,
        text: r.text,
        taskId: r.task_id,
        read: r.read,
        createdAt: r.created_at,
      }));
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
    return (await selectAll<MySectionRow>("my_sections", "position")).map((r): MySection => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      order: r.position,
      inbox: r.is_inbox,
    }));
  },
  async myPlacements() {
    return (await selectAll<PlacementRow>("my_task_places", "position")).map((r): MyPlacement => ({
      userId: r.user_id,
      taskId: r.task_id,
      sectionId: r.section_id,
      order: r.position,
    }));
  },
  async savedViews() {
    return (await selectAll<ViewRow>("saved_views", "position")).map((r): SavedView => ({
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
    return (await selectAll<TemplateRow>("task_templates", "position")).map((r): TaskTemplate => ({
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

export async function loadSnapshot(): Promise<Snapshot> {
  const [
    users,
    clients,
    sections,
    statuses,
    tags,
    tasks,
    entries,
    comments,
    activity,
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
  ] = await Promise.all([
    loaders.users(),
    loaders.clients(),
    loaders.sections(),
    loaders.statuses(),
    loaders.tags(),
    loaders.tasks(),
    loaders.entries(),
    loaders.comments(),
    loaders.activity(),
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
  ]);
  return {
    users,
    clients,
    sections,
    statuses,
    tags,
    tasks,
    entries,
    comments,
    activity,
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

  async uploadAttachment(taskId: string, file: File, id: string, userId: string) {
    const path = `${taskId}/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    // without a charset, browsers show accents in .txt/.csv previews as garbage
    const type = file.type || "application/octet-stream";
    const contentType =
      /^text\/|json|xml|csv/.test(type) && !/charset=/i.test(type) ? `${type};charset=utf-8` : type;
    await run(db().storage.from("attachments").upload(path, file, { contentType }));
    await run(
      db().from("attachments").insert({
        id,
        task_id: taskId,
        name: file.name,
        size: file.size,
        path,
        uploaded_by: userId,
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
