// App state. Two modes:
//  - demo: no backend configured, data lives in localStorage (seeded sample data);
//  - cloud: Supabase is the source of truth. Actions update the UI optimistically and
//    write through to the database; realtime changes from other people refresh slices.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isSameDay, parseISO } from "date-fns";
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
  Section,
  Status,
  Tag,
  Task,
  TaskTemplate,
  TimeEntry,
  User,
} from "@/lib/types";
import * as seed from "@/lib/seed";
import { remote, type Snapshot } from "@/lib/db";
import { isCloud } from "@/integrations/supabase/client";
import { canEditEntry, uid } from "@/lib/utils";
import { DEFAULT_MY_SECTIONS, layoutMyTasks } from "@/lib/myTasks";

type NewEntry = Pick<TimeEntry, "description" | "clientId" | "taskId" | "tagIds">;

interface State {
  currentUserId: string;
  theme: "dark" | "light";
  logo: string | null; // admin-uploaded logo; null = built-in Idônea mark
  users: User[];
  invites: Invite[];
  clients: Client[];
  sections: Section[];
  statuses: Status[];
  tags: Tag[];
  tasks: Task[];
  entries: TimeEntry[];
  comments: Comment[];
  activity: Activity[];
  notifications: Notification[];
  mySections: MySection[];
  myPlacements: MyPlacement[];
  savedViews: SavedView[];
  templates: TaskTemplate[];
  openTaskId: string | null;

  // session / sync
  hydrate: (snapshot: Snapshot, userId: string) => void;
  replaceSlice: <K extends keyof Snapshot>(key: K, value: Snapshot[K]) => void;

  // ui
  setTheme: (t: "dark" | "light") => void;
  setLogo: (file: File | null) => void;
  setCurrentUser: (id: string) => void;
  openTask: (id: string | null) => void;

  // clients & sections
  addClient: (c: Omit<Client, "id">) => string;
  updateClient: (id: string, patch: Partial<Client>) => void;
  addSection: (clientId: string, name: string) => void;
  renameSection: (id: string, name: string) => void;
  /** tasks move to `moveTo` (default: the first other section) */
  deleteSection: (id: string, moveTo?: string) => void;
  moveSection: (id: string, dir: -1 | 1) => void;

  // tasks
  addTask: (t: Partial<Task> & Pick<Task, "clientId" | "sectionId" | "name">) => string;
  /** creates the task and, when a template is given, one subtask per step (a copy) */
  createTask: (args: {
    clientId: string;
    sectionId: string;
    name: string;
    templateId: string | null;
    assigneeId: string | null;
  }) => string;
  addSubtask: (parentId: string, name: string) => string;
  updateTask: (id: string, patch: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  moveTask: (id: string, sectionId: string, beforeId: string | null) => void;
  addComment: (taskId: string, text: string) => void;
  addAttachments: (taskId: string, files: File[]) => void;
  removeAttachment: (taskId: string, attachment: Attachment) => void;
  openAttachment: (attachment: Attachment) => void;

  // settings
  upsertStatus: (s: Partial<Status> & { name: string; color: string }) => void;
  deleteStatus: (id: string) => void;
  moveStatus: (id: string, dir: -1 | 1) => void;
  upsertTag: (t: Partial<Tag> & { name: string; color: string }) => void;
  deleteTag: (id: string) => void;
  upsertUser: (u: Partial<User> & { name: string; email: string }) => void;
  revokeInvite: (email: string) => void;

  // time tracking
  startTimer: (e: NewEntry) => void;
  stopTimer: () => void;
  addEntry: (e: NewEntry & { start: string; end: string }) => void;
  updateEntry: (id: string, patch: Partial<TimeEntry>) => boolean;
  deleteEntry: (id: string) => boolean;

  // minhas tarefas
  ensureMySections: () => void;
  addMySection: (name: string) => void;
  renameMySection: (id: string, name: string) => void;
  deleteMySection: (id: string) => void;
  moveMySection: (id: string, dir: -1 | 1) => void;
  moveMyTask: (taskId: string, sectionId: string, beforeId: string | null) => void;

  // templates (admins)
  upsertTemplate: (t: Omit<TaskTemplate, "id" | "order"> & { id?: string }) => string;
  deleteTemplate: (id: string) => void;

  // saved views
  saveView: (
    v: Omit<SavedView, "id" | "ownerId" | "order" | "manualOrder"> & { id?: string },
  ) => string;
  /** manual order of a view (drag and drop); never touches the tasks themselves */
  setViewOrder: (id: string, taskIds: string[]) => void;
  deleteView: (id: string) => void;

  markNotificationsRead: () => void;
  resetDemo: () => void;
}

const now = () => new Date().toISOString();
/** timer start/stop on a whole second, matching the times shown in the records */
const nowSec = () => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
const MAX_DEMO_FILE = 2 * 1024 * 1024;

const demoData = () => ({
  users: seed.seedUsers,
  invites: [] as Invite[],
  clients: seed.seedClients,
  sections: seed.seedSections,
  statuses: seed.seedStatuses,
  tags: seed.seedTags,
  tasks: seed.seedTasks,
  entries: seed.seedTimeEntries,
  comments: seed.seedComments,
  activity: seed.seedActivity,
  notifications: seed.seedNotifications,
  mySections: seed.seedMySections,
  myPlacements: seed.seedMyPlacements,
  savedViews: seed.seedSavedViews,
  templates: seed.seedTemplates,
});

const emptyData = () => ({
  users: [] as User[],
  invites: [] as Invite[],
  clients: [] as Client[],
  sections: [] as Section[],
  statuses: [] as Status[],
  tags: [] as Tag[],
  tasks: [] as Task[],
  entries: [] as TimeEntry[],
  comments: [] as Comment[],
  activity: [] as Activity[],
  notifications: [] as Notification[],
  mySections: [] as MySection[],
  myPlacements: [] as MyPlacement[],
  savedViews: [] as SavedView[],
  templates: [] as TaskTemplate[],
});

/** Error handler for failed writes; installed by the sync layer (toast + reload). */
let onRemoteError: (error: unknown) => void = (e) => console.error(e);
export const setRemoteErrorHandler = (fn: (error: unknown) => void) => {
  onRemoteError = fn;
};

/** Fire-and-forget write-through, only when a backend is connected. */
const push = (op: () => PromiseLike<unknown>) => {
  if (!isCloud) return;
  Promise.resolve()
    .then(op)
    .then(undefined, (e: unknown) => onRemoteError(e));
};

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const me = () => get().users.find((u) => u.id === get().currentUserId)!;
      // In cloud mode history and notifications are produced by database triggers.
      const log = (taskId: string | null, text: string) => {
        if (isCloud) return;
        set((s) => ({
          activity: [
            { id: uid(), taskId, userId: s.currentUserId, text, createdAt: now() },
            ...s.activity,
          ],
        }));
      };
      const notify = (userId: string, text: string, taskId: string | null) => {
        if (isCloud || userId === get().currentUserId) return;
        set((s) => ({
          notifications: [
            { id: uid(), userId, text, taskId, read: false, createdAt: now() },
            ...s.notifications,
          ],
        }));
      };

      return {
        currentUserId: isCloud ? "" : "u-marcelo",
        theme: "dark",
        logo: null,
        openTaskId: null,
        ...(isCloud ? emptyData() : demoData()),

        hydrate: (snapshot, userId) => set({ ...snapshot, currentUserId: userId }),
        replaceSlice: (key, value) => set({ [key]: value } as Partial<State>),

        setTheme: (theme) => {
          document.documentElement.classList.toggle("dark", theme === "dark");
          try {
            localStorage.setItem("idonea-theme", theme);
          } catch {
            /* private mode */
          }
          set({ theme });
        },
        setLogo: (file) => {
          if (!isCloud) {
            if (!file) return set({ logo: null });
            void readAsDataUrl(file).then((logo) => set({ logo }));
            return;
          }
          push(async () => set({ logo: await remote.setLogo(file) }));
        },
        setCurrentUser: (currentUserId) => set({ currentUserId }),
        openTask: (openTaskId) => set({ openTaskId }),

        addClient: (c) => {
          const client: Client = { ...c, id: uid() };
          const section: Section = { id: uid(), clientId: client.id, name: "Tarefas", order: 0 };
          set((s) => ({ clients: [...s.clients, client], sections: [...s.sections, section] }));
          push(() => remote.addClient(client, section));
          return client.id;
        },
        updateClient: (id, patch) => {
          set((s) => ({ clients: s.clients.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
          push(() => remote.updateClient(id, patch));
        },
        addSection: (clientId, name) => {
          const section: Section = {
            id: uid(),
            clientId,
            name,
            order: get().sections.filter((x) => x.clientId === clientId).length,
          };
          set((s) => ({ sections: [...s.sections, section] }));
          push(() => remote.addSection(section));
        },
        renameSection: (id, name) => {
          set((s) => ({ sections: s.sections.map((x) => (x.id === id ? { ...x, name } : x)) }));
          push(() => remote.renameSection(id, name));
        },
        deleteSection: (id, moveTo) => {
          const s = get();
          const sec = s.sections.find((x) => x.id === id);
          if (!sec) return;
          const siblings = s.sections
            .filter((x) => x.clientId === sec.clientId && x.id !== id)
            .sort((a, b) => a.order - b.order);
          const target = siblings.find((x) => x.id === moveTo) ?? siblings[0];
          if (!target) return; // a client always keeps one section
          set({
            sections: s.sections.filter((x) => x.id !== id),
            tasks: s.tasks.map((t) => (t.sectionId === id ? { ...t, sectionId: target.id } : t)),
          });
          push(() => remote.deleteSection(id, target.id));
        },
        moveSection: (id, dir) => {
          const s = get();
          const sec = s.sections.find((x) => x.id === id);
          if (!sec) return;
          const list = s.sections
            .filter((x) => x.clientId === sec.clientId)
            .sort((a, b) => a.order - b.order);
          const i = list.findIndex((x) => x.id === id);
          const j = i + dir;
          if (j < 0 || j >= list.length) return;
          [list[i], list[j]] = [list[j]!, list[i]!];
          const reordered = list.map((x, k) => ({ ...x, order: k }));
          const byId = new Map(reordered.map((x) => [x.id, x]));
          set({ sections: s.sections.map((x) => byId.get(x.id) ?? x) });
          push(() => remote.reorderSections(reordered));
        },

        addTask: (t) => {
          const statuses = [...get().statuses].sort((a, b) => a.order - b.order);
          const task: Task = {
            id: uid(),
            parentId: null,
            tema: "",
            assigneeId: null,
            workDate: null,
            dueDate: null,
            statusId: statuses[0]?.id ?? "",
            estimateHours: 0,
            urgent: false,
            description: "",
            dependsOn: [],
            tagIds: [],
            attachments: [],
            order: Date.now(),
            createdAt: now(),
            ...t,
          };
          set((s) => ({ tasks: [...s.tasks, task] }));
          log(task.id, "criou a tarefa");
          if (task.assigneeId)
            notify(task.assigneeId, `Você foi atribuído a ${task.name}`, task.id);
          push(() => remote.addTask(task));
          return task.id;
        },
        createTask: ({ clientId, sectionId, name, templateId, assigneeId }) => {
          const tpl = templateId ? get().templates.find((x) => x.id === templateId) : undefined;
          const id = get().addTask({
            clientId,
            sectionId,
            name,
            assigneeId,
            description: tpl?.description ?? "",
            estimateHours: tpl?.estimateHours ?? 0,
          });
          // steps are copied: editing the template later never changes this task
          tpl?.steps.forEach((step, order) =>
            get().addTask({
              clientId,
              sectionId,
              parentId: id,
              name: step.name,
              description: step.description,
              estimateHours: step.estimateHours,
              order,
            }),
          );
          return id;
        },
        addSubtask: (parentId, name) => {
          const parent = get().tasks.find((t) => t.id === parentId);
          if (!parent) return "";
          const siblings = get().tasks.filter((t) => t.parentId === parentId);
          return get().addTask({
            clientId: parent.clientId,
            sectionId: parent.sectionId,
            parentId,
            name,
            order: siblings.length,
          });
        },
        updateTask: (id, patch) => {
          const before = get().tasks.find((t) => t.id === id);
          if (!before) return;
          set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
          if (patch.statusId && patch.statusId !== before.statusId) {
            log(
              id,
              `mudou o status para ${get().statuses.find((x) => x.id === patch.statusId)?.name}`,
            );
          }
          if (patch.urgent !== undefined && patch.urgent !== before.urgent) {
            log(id, patch.urgent ? "marcou como URGENTE" : "removeu URGENTE");
          }
          if (patch.assigneeId && patch.assigneeId !== before.assigneeId) {
            log(id, `atribuiu a ${get().users.find((u) => u.id === patch.assigneeId)?.name}`);
            notify(patch.assigneeId, `Você foi atribuído a ${before.name}`, id);
          }
          if (patch.dueDate !== undefined && patch.dueDate !== before.dueDate)
            log(id, "alterou o prazo máximo");
          push(() => remote.updateTask(id, patch));
        },
        deleteTask: (id) => {
          // deleting a delivery deletes its steps (the database cascades the same way)
          set((s) => ({
            tasks: s.tasks.filter((t) => t.id !== id && t.parentId !== id),
            openTaskId: s.openTaskId === id ? null : s.openTaskId,
          }));
          push(() => remote.deleteTask(id));
        },
        moveTask: (id, sectionId, beforeId) => {
          const s = get();
          const task = s.tasks.find((t) => t.id === id);
          if (!task) return;
          // only deliveries are ordered in a section; their steps travel with them
          const col = s.tasks
            .filter((t) => t.sectionId === sectionId && !t.parentId && t.id !== id)
            .sort((a, b) => a.order - b.order);
          const idx = beforeId ? col.findIndex((t) => t.id === beforeId) : col.length;
          col.splice(idx < 0 ? col.length : idx, 0, { ...task, sectionId });
          const moved = [
            ...col.map((t, k) => ({ id: t.id, sectionId, order: k })),
            ...s.tasks
              .filter((t) => t.parentId === id)
              .map((t) => ({ id: t.id, sectionId, order: t.order })),
          ];
          const byId = new Map(moved.map((t) => [t.id, t]));
          set({ tasks: s.tasks.map((t) => (byId.has(t.id) ? { ...t, ...byId.get(t.id)! } : t)) });
          push(() => remote.reorderTasks(moved));
        },
        addComment: (taskId, text) => {
          const task = get().tasks.find((t) => t.id === taskId);
          const comment: Comment = {
            id: uid(),
            taskId,
            userId: get().currentUserId,
            text,
            createdAt: now(),
          };
          set((s) => ({ comments: [...s.comments, comment] }));
          get().users.forEach((u) => {
            if (text.includes(`@${u.name}`))
              notify(u.id, `${me().name} mencionou você em ${task?.name}`, taskId);
          });
          if (task?.assigneeId)
            notify(task.assigneeId, `${me().name} comentou em ${task.name}`, taskId);
          push(() => remote.addComment(comment));
        },
        addAttachments: (taskId, files) => {
          const attach = (a: Attachment) =>
            set((s) => ({
              tasks: s.tasks.map((t) =>
                t.id === taskId ? { ...t, attachments: [...(t.attachments ?? []), a] } : t,
              ),
            }));
          files.forEach((file) => {
            const base = {
              id: uid(),
              name: file.name,
              size: file.size,
              uploadedBy: get().currentUserId,
              createdAt: now(),
            };
            if (isCloud) {
              push(async () =>
                attach({
                  ...base,
                  url: await remote.uploadAttachment(taskId, file, base.id, base.uploadedBy),
                }),
              );
            } else if (file.size > MAX_DEMO_FILE) {
              onRemoteError(new Error(`${file.name}: limite de 2 MB no modo demonstração.`));
            } else {
              void readAsDataUrl(file).then((url) => attach({ ...base, url }));
            }
          });
        },
        removeAttachment: (taskId, a) => {
          set((s) => ({
            tasks: s.tasks.map((t) =>
              t.id === taskId
                ? { ...t, attachments: (t.attachments ?? []).filter((x) => x.id !== a.id) }
                : t,
            ),
          }));
          push(() => remote.removeAttachment(a.id, a.url));
        },
        openAttachment: (a) => {
          if (!isCloud) {
            const link = document.createElement("a");
            link.href = a.url;
            link.download = a.name;
            link.click();
            return;
          }
          // open the tab synchronously (popup blockers), then point it at the signed URL
          const tab = window.open("about:blank", "_blank");
          push(async () => {
            const url = await remote.attachmentUrl(a.url);
            if (tab) tab.location.href = url;
            else window.location.assign(url);
          });
        },

        upsertStatus: (st) => {
          const existing = st.id ? get().statuses.find((x) => x.id === st.id) : undefined;
          const status: Status = existing
            ? { ...existing, ...st }
            : { id: uid(), order: get().statuses.length, done: false, ...st };
          set((s) => ({
            statuses: existing
              ? s.statuses.map((x) => (x.id === status.id ? status : x))
              : [...s.statuses, status],
          }));
          push(() => remote.upsertStatus(status));
        },
        deleteStatus: (id) => {
          const s = get();
          if (s.statuses.length <= 1) return;
          const fallback = s.statuses
            .filter((x) => x.id !== id)
            .sort((a, b) => a.order - b.order)[0]!.id;
          set({
            statuses: s.statuses.filter((x) => x.id !== id),
            tasks: s.tasks.map((t) => (t.statusId === id ? { ...t, statusId: fallback } : t)),
          });
          push(() => remote.deleteStatus(id, fallback));
        },
        moveStatus: (id, dir) => {
          const list = [...get().statuses].sort((a, b) => a.order - b.order);
          const i = list.findIndex((x) => x.id === id);
          const j = i + dir;
          if (j < 0 || j >= list.length) return;
          [list[i], list[j]] = [list[j]!, list[i]!];
          const statuses = list.map((x, k) => ({ ...x, order: k }));
          set({ statuses });
          push(() => remote.reorderStatuses(statuses));
        },
        upsertTag: (tg) => {
          const existing = tg.id ? get().tags.find((x) => x.id === tg.id) : undefined;
          const tag: Tag = existing ? { ...existing, ...tg } : { id: uid(), ...tg };
          set((s) => ({
            tags: existing ? s.tags.map((x) => (x.id === tag.id ? tag : x)) : [...s.tags, tag],
          }));
          push(() => remote.upsertTag(tag));
        },
        deleteTag: (id) => {
          set((s) => ({
            tags: s.tags.filter((x) => x.id !== id),
            entries: s.entries.map((e) => ({ ...e, tagIds: e.tagIds.filter((t) => t !== id) })),
          }));
          push(() => remote.deleteTag(id));
        },
        upsertUser: (u) => {
          if (u.id) {
            const id = u.id;
            set((s) => ({ users: s.users.map((x) => (x.id === id ? { ...x, ...u } : x)) }));
            push(() => remote.updateUser(id, u));
            return;
          }
          if (isCloud) {
            // people join by invite: they sign up with this e-mail and get the role chosen here
            const invite: Invite = {
              email: u.email.trim().toLowerCase(),
              name: u.name,
              role: u.role ?? "membro",
            };
            set((s) => ({
              invites: [...s.invites.filter((i) => i.email !== invite.email), invite],
            }));
            push(() => remote.invite(invite));
            return;
          }
          set((s) => ({
            users: [...s.users, { id: uid(), role: "membro", color: "#1E5EEB", ...u }],
          }));
        },
        revokeInvite: (email) => {
          set((s) => ({ invites: s.invites.filter((i) => i.email !== email) }));
          push(() => remote.revokeInvite(email));
        },

        // One running timer per person: starting a new one closes the previous one.
        // Elapsed time is always computed from `start`, so closing the browser loses nothing.
        startTimer: (e) => {
          if (!e.tagIds.length)
            return onRemoteError(
              new Error("Escolha pelo menos uma etiqueta para iniciar o timer."),
            );
          const entry: TimeEntry = {
            id: uid(),
            userId: get().currentUserId,
            ...e,
            start: nowSec(),
            end: null,
            edits: [],
          };
          set((s) => ({
            entries: [
              entry,
              ...s.entries.map((x) =>
                x.userId === s.currentUserId && !x.end ? { ...x, end: entry.start } : x,
              ),
            ],
          }));
          push(() => remote.startEntry(entry));
        },
        stopTimer: () => {
          const at = nowSec();
          const userId = get().currentUserId;
          set((s) => ({
            entries: s.entries.map((x) => (x.userId === userId && !x.end ? { ...x, end: at } : x)),
          }));
          push(() => remote.stopEntries(userId, at));
        },
        addEntry: (e) => {
          if (!e.tagIds.length)
            return onRemoteError(
              new Error("Escolha pelo menos uma etiqueta para salvar o registro."),
            );
          const entry: TimeEntry = { id: uid(), userId: get().currentUserId, edits: [], ...e };
          set((s) => ({ entries: [entry, ...s.entries] }));
          push(() => remote.addEntry(entry));
        },
        updateEntry: (id, patch) => {
          const entry = get().entries.find((x) => x.id === id);
          if (!entry || !canEditEntry(entry, me())) return false;
          // same-day self edits are routine; anything else goes to the audit trail
          // (in cloud mode the database writes the audit rows)
          const audited =
            !isCloud &&
            !(entry.userId === get().currentUserId && isSameDay(parseISO(entry.start), new Date()));
          const edits = audited
            ? (Object.keys(patch) as (keyof TimeEntry)[])
                .filter(
                  (k) => k !== "edits" && JSON.stringify(entry[k]) !== JSON.stringify(patch[k]),
                )
                .map((k) => ({
                  at: now(),
                  byId: get().currentUserId,
                  field: k,
                  before: String(entry[k] ?? ""),
                  after: String(patch[k] ?? ""),
                }))
            : [];
          set((s) => ({
            entries: s.entries.map((x) =>
              x.id === id ? { ...x, ...patch, edits: [...x.edits, ...edits] } : x,
            ),
          }));
          push(() => remote.updateEntry(id, patch));
          return true;
        },
        deleteEntry: (id) => {
          const entry = get().entries.find((x) => x.id === id);
          if (!entry || !canEditEntry(entry, me())) return false;
          set((s) => ({ entries: s.entries.filter((x) => x.id !== id) }));
          push(() => remote.deleteEntry(id));
          return true;
        },

        ensureMySections: () => {
          const userId = get().currentUserId;
          if (!userId || get().mySections.some((m) => m.userId === userId)) return;
          const created = DEFAULT_MY_SECTIONS.map((name, order) => ({
            id: uid(),
            userId,
            name,
            order,
            inbox: order === 0,
          }));
          set((s) => ({ mySections: [...s.mySections, ...created] }));
          created.forEach((m) => push(() => remote.upsertMySection(m)));
        },
        addMySection: (name) => {
          const userId = get().currentUserId;
          const section: MySection = {
            id: uid(),
            userId,
            name,
            order: get().mySections.filter((m) => m.userId === userId).length,
            inbox: false,
          };
          set((s) => ({ mySections: [...s.mySections, section] }));
          push(() => remote.upsertMySection(section));
        },
        renameMySection: (id, name) => {
          const section = get().mySections.find((m) => m.id === id);
          if (!section) return;
          const next = { ...section, name };
          set((s) => ({ mySections: s.mySections.map((m) => (m.id === id ? next : m)) }));
          push(() => remote.upsertMySection(next));
        },
        deleteMySection: (id) => {
          const userId = get().currentUserId;
          const section = get().mySections.find((m) => m.id === id);
          // the inbox receives new assignments, so it can be renamed or moved but not deleted
          if (!section || section.inbox) return;
          if (get().mySections.filter((m) => m.userId === userId).length <= 1) return;
          // its tasks go back to the inbox (tasks without a placement live there)
          set((s) => ({
            mySections: s.mySections.filter((m) => m.id !== id),
            myPlacements: s.myPlacements.filter((p) => p.sectionId !== id),
          }));
          push(() => remote.deleteMySection(id));
        },
        moveMySection: (id, dir) => {
          const userId = get().currentUserId;
          const list = get()
            .mySections.filter((m) => m.userId === userId)
            .sort((a, b) => a.order - b.order);
          const i = list.findIndex((m) => m.id === id);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= list.length) return;
          [list[i], list[j]] = [list[j]!, list[i]!];
          const reordered = list.map((m, k) => ({ ...m, order: k }));
          const byId = new Map(reordered.map((m) => [m.id, m]));
          set((s) => ({ mySections: s.mySections.map((m) => byId.get(m.id) ?? m) }));
          push(() => remote.reorderMySections(reordered));
        },
        moveMyTask: (taskId, sectionId, beforeId) => {
          const s = get();
          const userId = s.currentUserId;
          const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
          const mine = s.tasks.filter((t) => t.assigneeId === userId && !doneIds.has(t.statusId));
          const layout = layoutMyTasks(mine, s.mySections, s.myPlacements, userId);
          const target = layout.find((g) => g.section.id === sectionId);
          if (!target) return;
          const col = target.tasks.filter((t) => t.id !== taskId).map((t) => t.id);
          const idx = beforeId ? col.indexOf(beforeId) : col.length;
          col.splice(idx < 0 ? col.length : idx, 0, taskId);
          const placed: MyPlacement[] = col.map((id, order) => ({
            userId,
            taskId: id,
            sectionId,
            order,
          }));
          const ids = new Set(col);
          set((st) => ({
            myPlacements: [
              ...st.myPlacements.filter((p) => !(p.userId === userId && ids.has(p.taskId))),
              ...placed,
            ],
          }));
          push(() => remote.placeMyTasks(placed));
        },

        upsertTemplate: (tpl) => {
          const existing = tpl.id ? get().templates.find((x) => x.id === tpl.id) : undefined;
          const template: TaskTemplate = existing
            ? { ...existing, ...tpl, id: existing.id }
            : { ...tpl, id: uid(), order: get().templates.length };
          set((s) => ({
            templates: existing
              ? s.templates.map((x) => (x.id === template.id ? template : x))
              : [...s.templates, template],
          }));
          push(() => remote.upsertTemplate(template));
          return template.id;
        },
        deleteTemplate: (id) => {
          set((s) => ({ templates: s.templates.filter((x) => x.id !== id) }));
          push(() => remote.deleteTemplate(id));
        },

        saveView: (v) => {
          const existing = v.id ? get().savedViews.find((x) => x.id === v.id) : undefined;
          const view: SavedView = existing
            ? { ...existing, ...v, id: existing.id }
            : {
                ...v,
                id: uid(),
                ownerId: get().currentUserId,
                order: get().savedViews.length,
                manualOrder: [],
              };
          set((s) => ({
            savedViews: existing
              ? s.savedViews.map((x) => (x.id === view.id ? view : x))
              : [...s.savedViews, view],
          }));
          push(() => remote.upsertView(view));
          return view.id;
        },
        setViewOrder: (id, taskIds) => {
          const view = get().savedViews.find((x) => x.id === id);
          if (!view) return;
          const next = { ...view, manualOrder: taskIds };
          set((s) => ({ savedViews: s.savedViews.map((x) => (x.id === id ? next : x)) }));
          push(() => remote.upsertView(next));
        },
        deleteView: (id) => {
          set((s) => ({ savedViews: s.savedViews.filter((x) => x.id !== id) }));
          push(() => remote.deleteView(id));
        },

        markNotificationsRead: () => {
          const userId = get().currentUserId;
          set((s) => ({
            notifications: s.notifications.map((n) =>
              n.userId === userId ? { ...n, read: true } : n,
            ),
          }));
          push(() => remote.markNotificationsRead(userId));
        },
        resetDemo: () => {
          if (!isCloud) set({ ...demoData(), openTaskId: null });
        },
      };
    },
    {
      // cloud data never touches localStorage — only the theme preference does
      name: isCloud ? "idonea-workspace-cloud" : "idonea-workspace",
      version: 3,
      // v3: Cliente → tarefa → subtarefas replaced projects. Older demo data is replaced by
      // the new sample data (only the theme is kept).
      migrate: (persisted, version) => {
        const state = persisted as Partial<State>;
        if (version < 3) return { theme: state.theme ?? "dark" } as State;
        return state as State;
      },
      partialize: (s) => {
        if (isCloud) return { theme: s.theme };
        const { openTaskId: _open, ...rest } = s;
        return rest;
      },
    },
  ),
);

/** Selectors */
export const useMe = () => useStore((s) => s.users.find((u) => u.id === s.currentUserId)!);
export const useRunning = () =>
  useStore((s) => s.entries.find((e) => e.userId === s.currentUserId && !e.end) ?? null);
export const isAdmin = (u: User) => u.role === "admin";
