// Supabase rows <-> domain types. Column names follow Postgres conventions (snake_case),
// the app keeps the camelCase model it already uses.
import { supabase } from "@/integrations/supabase/client";
import type {
  Activity,
  Attachment,
  Client,
  Comment,
  Invite,
  MyPlacement,
  MySection,
  SavedView,
  Notification,
  Project,
  Section,
  Status,
  Tag,
  Task,
  TimeEntry,
  TimeEntryEdit,
  User,
} from "./types";

interface ProfileRow {
  id: string;
  name: string;
  email: string;
  role: User["role"];
  color: string;
  active: boolean;
}
interface ProjectRow {
  id: string;
  name: string;
  client_id: string;
  color: string;
  archived: boolean;
}
interface MemberRow {
  project_id: string;
  user_id: string;
}
interface SectionRow {
  id: string;
  project_id: string;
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
  project_id: string;
  section_id: string;
  name: string;
  tema: string;
  assignee_id: string | null;
  work_date: string | null;
  due_date: string | null;
  status_id: string;
  estimate_hours: number | string;
  urgent: boolean;
  description: string;
  subtasks: Task["subtasks"];
  depends_on: string[];
  tag_ids: string[] | null;
  position: number;
  created_at: string;
}
interface MySectionRow {
  id: string;
  user_id: string;
  name: string;
  position: number;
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
  filters: SavedView["filters"];
  group_by: SavedView["groupBy"];
  sort_by: SavedView["sortBy"];
}
interface AttachmentRow {
  id: string;
  task_id: string;
  name: string;
  size: number;
  path: string;
  uploaded_by: string;
  created_at: string;
}
interface EntryRow {
  id: string;
  user_id: string;
  description: string;
  project_id: string | null;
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
  text: string;
  task_id: string | null;
  read: boolean;
  created_at: string;
}
interface InviteRow {
  email: string;
  name: string;
  role: User["role"];
  created_at: string;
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
  projects: Project[];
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
  logo: string | null;
}

export type TableName = keyof Omit<Snapshot, "logo"> | "settings";

const toUser = (r: ProfileRow): User => ({
  id: r.id,
  name: r.name,
  email: r.email,
  role: r.role,
  color: r.color,
});
const toStatus = (r: StatusRow): Status => ({
  id: r.id,
  name: r.name,
  color: r.color,
  order: r.position,
  done: r.is_done,
});
const toSection = (r: SectionRow): Section => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  order: r.position,
});
const toTask = (r: TaskRow, files: Attachment[]): Task => ({
  id: r.id,
  projectId: r.project_id,
  sectionId: r.section_id,
  name: r.name,
  tema: r.tema,
  assigneeId: r.assignee_id,
  workDate: r.work_date,
  dueDate: r.due_date,
  statusId: r.status_id,
  estimateHours: Number(r.estimate_hours),
  urgent: r.urgent,
  description: r.description,
  subtasks: r.subtasks ?? [],
  dependsOn: r.depends_on ?? [],
  tagIds: r.tag_ids ?? [],
  attachments: files,
  order: r.position,
  createdAt: r.created_at,
});
const toEntry = (r: EntryRow, edits: TimeEntryEdit[]): TimeEntry => ({
  id: r.id,
  userId: r.user_id,
  description: r.description,
  projectId: r.project_id,
  taskId: r.task_id,
  tagIds: r.tag_ids ?? [],
  start: r.started_at,
  end: r.ended_at,
  edits,
});
const toAttachment = (r: AttachmentRow): Attachment => ({
  id: r.id,
  name: r.name,
  size: r.size,
  url: r.path,
  uploadedBy: r.uploaded_by,
  createdAt: r.created_at,
});

const groupBy = <T, K extends string>(rows: T[], key: (r: T) => K) => {
  const m = new Map<K, T[]>();
  rows.forEach((r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]));
  return m;
};

export const loaders = {
  async users() {
    return (await selectAll<ProfileRow>("profiles", "created_at"))
      .filter((r) => r.active)
      .map(toUser);
  },
  async clients() {
    return (await selectAll<Client>("clients", "name")).map((r) => ({ id: r.id, name: r.name }));
  },
  async projects() {
    const [rows, members] = await Promise.all([
      selectAll<ProjectRow>("projects", "created_at"),
      selectAll<MemberRow>("project_members", "project_id"),
    ]);
    const byProject = groupBy(members, (m) => m.project_id);
    return rows.map((r): Project => ({
      id: r.id,
      name: r.name,
      clientId: r.client_id,
      color: r.color,
      archived: r.archived,
      memberIds: (byProject.get(r.id) ?? []).map((m) => m.user_id),
    }));
  },
  async sections() {
    return (await selectAll<SectionRow>("sections", "position")).map(toSection);
  },
  async statuses() {
    return (await selectAll<StatusRow>("statuses", "position")).map(toStatus);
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
    return rows.map((r) => toTask(r, (byTask.get(r.id) ?? []).map(toAttachment)));
  },
  async entries() {
    const [rows, edits] = await Promise.all([
      selectAll<EntryRow>("time_entries", "started_at"),
      selectAll<EditRow>("time_entry_edits", "edited_at"),
    ]);
    const byEntry = groupBy(edits, (e) => e.entry_id);
    return rows.map((r) =>
      toEntry(
        r,
        (byEntry.get(r.id) ?? []).map((e) => ({
          at: e.edited_at,
          byId: e.edited_by ?? "",
          field: e.field,
          before: e.before ?? "",
          after: e.after ?? "",
        })),
      ),
    );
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
    }));
  },
  async mySections() {
    return (await selectAll<MySectionRow>("my_sections", "position")).map((r): MySection => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      order: r.position,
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
      filters: r.filters,
      groupBy: r.group_by,
      sortBy: r.sort_by,
    }));
  },
  async settings() {
    const { data } = await db().from("app_settings").select("logo_url").eq("id", 1).maybeSingle();
    return (data?.logo_url as string | null) ?? null;
  },
};

export async function loadSnapshot(): Promise<Snapshot> {
  const [
    users,
    clients,
    projects,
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
    logo,
  ] = await Promise.all([
    loaders.users(),
    loaders.clients(),
    loaders.projects(),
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
    loaders.settings(),
  ]);
  return {
    users,
    clients,
    projects,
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
    logo,
  };
}

/** Which slice of the snapshot a realtime change on a table refreshes. */
export const TABLE_TO_SLICE: Record<string, TableName> = {
  profiles: "users",
  clients: "clients",
  projects: "projects",
  project_members: "projects",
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
  if (t.projectId !== undefined) r["project_id"] = t.projectId;
  if (t.sectionId !== undefined) r["section_id"] = t.sectionId;
  if (t.name !== undefined) r["name"] = t.name;
  if (t.tema !== undefined) r["tema"] = t.tema;
  if (t.assigneeId !== undefined) r["assignee_id"] = t.assigneeId;
  if (t.workDate !== undefined) r["work_date"] = t.workDate;
  if (t.dueDate !== undefined) r["due_date"] = t.dueDate;
  if (t.statusId !== undefined) r["status_id"] = t.statusId;
  if (t.estimateHours !== undefined) r["estimate_hours"] = t.estimateHours;
  if (t.urgent !== undefined) r["urgent"] = t.urgent;
  if (t.description !== undefined) r["description"] = t.description;
  if (t.subtasks !== undefined) r["subtasks"] = t.subtasks;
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
  if (e.projectId !== undefined) r["project_id"] = e.projectId;
  if (e.taskId !== undefined) r["task_id"] = e.taskId;
  if (e.tagIds !== undefined) r["tag_ids"] = e.tagIds;
  if (e.start !== undefined) r["started_at"] = e.start;
  if (e.end !== undefined) r["ended_at"] = e.end;
  return r;
};

export const remote = {
  // projects
  addClient: (c: Client) => run(db().from("clients").insert({ id: c.id, name: c.name })),
  async addProject(p: Project, section: Section) {
    await run(
      db()
        .from("projects")
        .insert({ id: p.id, name: p.name, client_id: p.clientId, color: p.color }),
    );
    if (p.memberIds.length)
      await run(
        db()
          .from("project_members")
          .insert(p.memberIds.map((u) => ({ project_id: p.id, user_id: u }))),
      );
    await run(
      db()
        .from("sections")
        .insert({ id: section.id, project_id: p.id, name: section.name, position: section.order }),
    );
  },
  async updateProject(id: string, patch: Partial<Project>) {
    const r: Record<string, unknown> = {};
    if (patch.name !== undefined) r["name"] = patch.name;
    if (patch.color !== undefined) r["color"] = patch.color;
    if (patch.clientId !== undefined) r["client_id"] = patch.clientId;
    if (patch.archived !== undefined) r["archived"] = patch.archived;
    if (Object.keys(r).length) await run(db().from("projects").update(r).eq("id", id));
    if (patch.memberIds) {
      await run(db().from("project_members").delete().eq("project_id", id));
      if (patch.memberIds.length)
        await run(
          db()
            .from("project_members")
            .insert(patch.memberIds.map((u) => ({ project_id: id, user_id: u }))),
        );
    }
  },

  // sections
  addSection: (s: Section) =>
    run(
      db()
        .from("sections")
        .insert({ id: s.id, project_id: s.projectId, name: s.name, position: s.order }),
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
    await run(db().storage.from("attachments").upload(path, file));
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
    run(db().from("invites").upsert({ email: i.email.toLowerCase(), name: i.name, role: i.role })),
  revokeInvite: (email: string) => run(db().from("invites").delete().eq("email", email)),
  async setLogo(file: File | null) {
    let url: string | null = null;
    if (file) {
      const path = `logo-${Date.now()}.${file.name.split(".").pop() ?? "png"}`;
      await run(db().storage.from("branding").upload(path, file, { upsert: true }));
      url = db().storage.from("branding").getPublicUrl(path).data.publicUrl;
    }
    await run(db().from("app_settings").update({ logo_url: url }).eq("id", 1));
    return url;
  },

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
      db()
        .from("my_sections")
        .upsert({ id: m.id, user_id: m.userId, name: m.name, position: m.order }),
    ),
  async deleteMySection(id: string) {
    await run(db().from("my_sections").delete().eq("id", id));
  },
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
      }),
    ),
  deleteView: (id: string) => run(db().from("saved_views").delete().eq("id", id)),

  markNotificationsRead: (userId: string) =>
    run(db().from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false)),
};
