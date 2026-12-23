// App state. Two modes:
//  - demo: no backend configured, data lives in localStorage (seeded sample data);
//  - cloud: Supabase is the source of truth. Actions update the UI optimistically and
//    write through to the database; realtime changes from other people refresh slices.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isSameDay, parseISO } from "date-fns";
import { DEFAULT_PREFS } from "@/lib/types";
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
  SavedView,
  Notification,
  NotificationKind,
  NotificationPrefs,
  Section,
  Status,
  Tag,
  Task,
  TaskTemplate,
  TimeEntry,
  User,
  TaskPlan,
} from "@/lib/types";
import * as seed from "@/lib/seed";
import {
  emptyArchive,
  remote,
  type ArchiveSummary,
  type LoadWindow,
  type Snapshot,
} from "@/lib/db";
import { isCloud } from "@/integrations/supabase/client";
import { canEditEntry, fmtHM, uid } from "@/lib/utils";
import { DEFAULT_MY_SECTIONS, layoutMyTasks } from "@/lib/myTasks";
import { holidaySet, nationalHolidays, nextOccurrence, todayISO } from "@/lib/recurrence";
import { dayOf, effectiveWorkDate, freezeBaselines, shiftPlan, sumDays } from "@/lib/planning";

type NewEntry = Pick<TimeEntry, "description" | "clientId" | "taskId" | "tagIds">;
type RowSlice = "tasks" | "entries" | "comments" | "activity" | "notifications";
/** newest first in these lists; comments read oldest first */
const NEWEST_FIRST: Partial<Record<RowSlice, true>> = { activity: true, notifications: true };

interface State {
  currentUserId: string;
  theme: "dark" | "light";
  logo: string | null; // admin-uploaded logo; null = built-in Idônea mark
  logoLight: string | null; // optional version for the light theme
  /** active internal team (admins + members): pickers, filters, capacity */
  users: User[];
  /** every profile, including guests and removed people (names in history, Team screen) */
  people: User[];
  holidays: Holiday[];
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
  /** notification preferences per person (in the cloud, only the signed-in person's) */
  prefsByUser: Record<string, NotificationPrefs>;
  /** unsent comments (in the cloud, only the signed-in person's) */
  drafts: Draft[];
  mySections: MySection[];
  myPlacements: MyPlacement[];
  savedViews: SavedView[];
  templates: TaskTemplate[];
  openTaskId: string | null;
  /** where to land when a task opens from a notification */
  openTaskFocus: {
    commentId?: string | undefined;
    composer?: boolean | undefined;
    /** jump straight to the conversation */
    comments?: boolean | undefined;
  } | null;

  /** cloud: what was loaded at login (null = everything is in memory, as in demo mode) */
  window: LoadWindow | null;
  /** cloud: totals of the hours and finished tasks that are not loaded */
  archive: ArchiveSummary;
  /** cloud: older finished tasks already fetched ("all", "client:<id>", "assignee:<id>", "series:<id>") */
  loadedScopes: string[];
  /** cloud: tasks whose comments and history were fetched */
  detailsLoaded: string[];

  // session / sync
  hydrate: (snapshot: Snapshot, userId: string) => void;
  replaceSlice: <K extends keyof Snapshot>(key: K, value: Snapshot[K]) => void;
  /** insert or replace single rows (realtime, on-demand loading) */
  mergeRows: <K extends RowSlice>(key: K, rows: State[K]) => void;
  removeRows: (key: RowSlice, ids: string[]) => void;
  markLoaded: (patch: {
    scope?: string;
    details?: string;
    window?: LoadWindow;
    archive?: ArchiveSummary;
  }) => void;

  // ui
  setTheme: (t: "dark" | "light") => void;
  setLogo: (file: File | null, light?: boolean) => void;
  setCurrentUser: (id: string) => void;
  openTask: (
    id: string | null,
    focus?: {
      commentId?: string | undefined;
      composer?: boolean | undefined;
      comments?: boolean | undefined;
    },
  ) => void;

  // clients & sections
  addClient: (c: Omit<Client, "id">) => string;
  updateClient: (id: string, patch: Partial<Client>) => void;
  /** admins: removes the client and everything in it (tasks, comments, files, hours) */
  deleteClient: (id: string) => Promise<boolean>;
  addSection: (clientId: string, name: string) => void;
  renameSection: (id: string, name: string) => void;
  /** tasks move to `moveTo` (default: the first other section) */
  deleteSection: (id: string, moveTo?: string) => void;
  moveSection: (id: string, dir: -1 | 1) => void;

  // tasks
  addTask: (t: Partial<Task> & Pick<Task, "clientId" | "sectionId" | "name">) => string;
  /**
   * Independent copy next to the original: name, description, tags and estimate always;
   * steps, assignee and dates when chosen. Starts "Pendente"; recurrence, comments, history
   * and hours stay with the original. Returns the new id.
   */
  duplicateTask: (
    id: string,
    opts: { name: string; steps: boolean; assignee: boolean; dates: boolean },
  ) => string;
  /** quick-create field: resolves false when the task could not be saved */
  quickAddTask: (
    t: Partial<Task> & Pick<Task, "clientId" | "sectionId" | "name">,
  ) => Promise<boolean>;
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
  /** Adds time to the estimate (review, change…), keeping what was already estimated. */
  addEstimate: (id: string, extra: number, note?: string) => void;
  /**
   * Distributes the task's hours over business days (null removes the distribution). A
   * replan keeps the blocks before its start and the original total.
   */
  setPlan: (id: string, plan: TaskPlan | null) => void;
  /** corrects the forecast saved at a tag's first play (the hours entered stay as they are) */
  setTagBaseline: (id: string, tag: string, hours: number) => void;
  /** completes a delivery with its open steps, stopping (and saving) timers running on them */
  completeWithSteps: (id: string, statusId: string) => void;
  /** transfers a delivery (with its steps and hours) to another client */
  moveTaskToClient: (id: string, clientId: string) => void;
  deleteTask: (id: string) => void;
  moveTask: (id: string, sectionId: string, beforeId: string | null) => void;
  /** resolves false when the comment could not be published (the text stays in the editor) */
  addComment: (taskId: string, text: string, files?: File[]) => Promise<boolean>;
  /** author only */
  editComment: (id: string, text: string) => Promise<boolean>;
  /** author only */
  deleteComment: (id: string) => void;
  /** anyone on the team */
  pinComment: (id: string, pinned: boolean) => void;
  saveDraft: (taskId: string, body: string) => void;
  /** after sending: drops a draft that is only a copy of the comment just sent */
  clearSentDraft: (taskId: string, body: string) => void;
  remindDrafts: () => void;
  addAttachments: (taskId: string, files: File[], commentId?: string | null) => void;
  removeAttachment: (taskId: string, attachment: Attachment) => void;
  setAttachmentGuest: (taskId: string, attachmentId: string, visible: boolean) => void;
  openAttachment: (attachment: Attachment) => void;

  // settings
  upsertStatus: (s: Partial<Status> & { name: string; color: string }) => void;
  deleteStatus: (id: string) => void;
  moveStatus: (id: string, dir: -1 | 1) => void;
  upsertTag: (t: Partial<Tag> & { name: string; color: string }) => void;
  deleteTag: (id: string) => void;
  upsertUser: (
    u: Partial<User> & { name: string; email: string; clientId?: string | null },
  ) => void;
  revokeInvite: (email: string) => void;
  /** cuts access at once; open tasks go to `transferTo` (null = no assignee) */
  removeUser: (id: string, transferTo: string | null) => Promise<boolean>;
  restoreUser: (id: string) => void;
  addHoliday: (h: Holiday) => void;
  deleteHoliday: (date: string) => void;
  addNationalHolidays: (year: number) => number;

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
  markNotificationRead: (id: string) => void;
  setPrefs: (patch: Partial<NotificationPrefs>) => void;
  updateProfile: (patch: { name?: string; title?: string; avatarUrl?: string | null }) => void;
  uploadAvatar: (file: File) => Promise<boolean>;
  /** signs the account out everywhere (null = myself) */
  revokeSessions: (userId: string | null) => Promise<boolean>;
  resetDemo: () => void;
}

const now = () => new Date().toISOString();
/** timer start/stop on a whole second, matching the times shown in the records */
const nowSec = () => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
const MAX_DEMO_FILE = 2 * 1024 * 1024;

/** internal = active admins and members */
export const isInternalUser = (u: User) => u.active !== false && u.role !== "convidado";
const splitPeople = (people: User[]) => ({ people, users: people.filter(isInternalUser) });

const demoData = () => ({
  ...splitPeople(seed.seedPeople),
  holidays: seed.seedHolidays,
  prefsByUser: {} as Record<string, NotificationPrefs>,
  drafts: [] as Draft[],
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
  people: [] as User[],
  holidays: [] as Holiday[],
  prefsByUser: {} as Record<string, NotificationPrefs>,
  drafts: [] as Draft[],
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

/**
 * Write-through, only when a backend is connected. Writes run one after the other, in the
 * order they were made: a task typed right after creating a client waits for the client's
 * section to exist (running them in parallel could lose the task). Resolves false on failure.
 */
let queue: Promise<unknown> = Promise.resolve();
const WRITE_TIMEOUT = 20_000;

/** a write that never answers (lost connection, stuck token refresh) must not hold the others */
const withTimeout = (p: PromiseLike<unknown>, ms: number) =>
  ms
    ? Promise.race([
        Promise.resolve(p),
        new Promise((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error("O servidor demorou para responder. Confira a conexão e tente de novo."),
              ),
            ms,
          ),
        ),
      ])
    : Promise.resolve(p);

const push = (
  op: () => PromiseLike<unknown>,
  opts: { quiet?: boolean; timeout?: number; parallel?: boolean } = {},
): Promise<boolean> => {
  if (!isCloud) return Promise.resolve(true);
  const exec = () => withTimeout(op(), opts.timeout ?? WRITE_TIMEOUT);
  const run = (opts.parallel ? exec() : queue.then(exec)).then(
    () => true,
    (e: unknown) => {
      if (!opts.quiet) onRemoteError(e);
      else console.error(e);
      return false;
    },
  );
  if (!opts.parallel) queue = run;
  return run;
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
      const me = () => get().people.find((u) => u.id === get().currentUserId)!;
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
      const prefsOf = (userId: string) => get().prefsByUser[userId] ?? DEFAULT_PREFS;
      const PREF_KEY: Record<NotificationKind, keyof NotificationPrefs> = {
        mention: "mentions",
        assignment: "assignments",
        update: "updates",
        draft: "drafts",
      };
      // demo mode only (the database does the same with its triggers): never for the author,
      // only for active team members, respecting their preferences
      const notify = (
        userId: string,
        kind: NotificationKind,
        text: string,
        taskId: string | null,
        commentId?: string,
      ) => {
        if (isCloud || userId === get().currentUserId) return;
        const target = get().people.find((u) => u.id === userId);
        if (!target || !isInternalUser(target) || !prefsOf(userId)[PREF_KEY[kind]]) return;
        set((s) => ({
          notifications: [
            {
              id: uid(),
              userId,
              kind,
              text,
              taskId,
              commentId: commentId ?? null,
              read: false,
              createdAt: now(),
            },
            ...s.notifications,
          ],
        }));
      };

      let lastAdd: Promise<boolean> = Promise.resolve(true);

      /** completing a recurring task creates the next occurrence (with its steps) */
      // the first entry of a task + tag freezes that tag's reference (the database does the
      // same in a trigger; this keeps the screen in step and covers demo mode)
      const freezeLocal = (e: TimeEntry) => {
        if (!e.taskId) return;
        const t = get().tasks.find((x) => x.id === e.taskId);
        if (!t) return;
        const hasSteps = get().tasks.some((x) => x.parentId === t.id);
        const next = freezeBaselines(t, hasSteps, e.tagIds, dayOf(e.start));
        if (next)
          set((s) => ({
            tasks: s.tasks.map((x) => (x.id === t.id ? { ...x, tagBaselines: next } : x)),
          }));
      };

      const spawnNext = (task: Task) => {
        const rule = task.recurrence;
        const anchor = task.workDate ?? task.dueDate;
        if (!rule || !anchor) return;
        const s = get();
        const next = nextOccurrence(rule, anchor, holidaySet(s.holidays));
        // the next occurrence starts over as "Pendente" (not the first status of the list,
        // and never the status the finished one had)
        const open = [...s.statuses].filter((x) => !x.done).sort((a, b) => a.order - b.order);
        const fresh =
          open.find((x) => x.name.trim().toLowerCase() === "pendente")?.id ??
          open[0]?.id ??
          s.statuses[0]?.id ??
          "";
        // the deadline keeps its distance from the work date
        const shift = (d: string | null) => {
          if (!d) return null;
          const delta = Math.round((Date.parse(d) - Date.parse(anchor)) / 86_400_000);
          return new Date(Date.parse(next) + delta * 86_400_000).toISOString().slice(0, 10);
        };
        const id = s.addTask({
          clientId: task.clientId,
          sectionId: task.sectionId,
          parentId: task.parentId,
          name: task.name,
          tema: task.tema,
          assigneeId: task.assigneeId,
          workDate: task.workDate ? next : null,
          workTime: task.workTime ?? null,
          dueDate: task.workDate ? shift(task.dueDate) : next,
          dueTime: task.dueTime ?? null,
          estimateHours: task.estimateHours,
          directHours: task.directHours ?? null,
          description: task.description,
          tagIds: task.tagIds,
          statusId: fresh,
          recurrence: rule,
          seriesId: task.seriesId ?? task.id,
          order: task.order + 0.001,
        });
        s.tasks
          .filter((x) => x.parentId === task.id)
          .sort((a, b) => a.order - b.order)
          .forEach((step) =>
            get().addTask({
              clientId: step.clientId,
              sectionId: step.sectionId,
              parentId: id,
              name: step.name,
              statusId: fresh,
              assigneeId: step.assigneeId,
              estimateHours: step.estimateHours,
              description: step.description,
              tagIds: step.tagIds,
              order: step.order,
            }),
          );
      };

      return {
        currentUserId: isCloud ? "" : "u-marcelo",
        theme: "dark",
        logo: null,
        logoLight: null,
        openTaskId: null,
        openTaskFocus: null,
        ...(isCloud ? emptyData() : demoData()),
        window: null,
        archive: emptyArchive(),
        loadedScopes: [],
        detailsLoaded: [],

        hydrate: ({ prefs, ...snapshot }, userId) =>
          set((s) => {
            // a reload (error recovery, back to the tab) keeps what was fetched on demand
            const same = s.currentUserId === userId && s.window;
            const fresh = new Set(snapshot.tasks.map((t) => t.id));
            const keptTasks = same
              ? s.tasks.filter(
                  (t) =>
                    !fresh.has(t.id) &&
                    !!t.completedAt &&
                    t.completedAt < snapshot.window.tasksBefore,
                )
              : [];
            const keptEntries = same
              ? s.entries.filter((e) => e.start < snapshot.window.entriesFrom && !!e.end)
              : [];
            const details = new Set(same ? s.detailsLoaded : []);
            return {
              ...snapshot,
              tasks: [...snapshot.tasks, ...keptTasks],
              entries: [...keptEntries, ...snapshot.entries],
              comments: same ? s.comments.filter((c) => details.has(c.taskId)) : [],
              activity: same ? s.activity.filter((a) => !!a.taskId && details.has(a.taskId)) : [],
              window:
                same && s.window!.entriesFrom < snapshot.window.entriesFrom
                  ? { ...snapshot.window, entriesFrom: s.window!.entriesFrom }
                  : snapshot.window,
              loadedScopes: same ? s.loadedScopes : [],
              detailsLoaded: [...details],
              ...splitPeople(snapshot.users),
              prefsByUser: prefs ? { [userId]: prefs } : {},
              currentUserId: userId,
            };
          }),
        mergeRows: (key, rows) =>
          set((s) => {
            const list = s[key] as { id: string }[];
            const incoming = new Map((rows as { id: string }[]).map((r) => [r.id, r]));
            const next = list.map((x) => incoming.get(x.id) ?? x);
            const known = new Set(list.map((x) => x.id));
            const added = [...incoming.values()].filter((r) => !known.has(r.id));
            const merged = NEWEST_FIRST[key] ? [...added, ...next] : [...next, ...added];
            if (NEWEST_FIRST[key] || key === "comments")
              (merged as unknown as { createdAt: string }[]).sort((a, b) =>
                NEWEST_FIRST[key]
                  ? b.createdAt.localeCompare(a.createdAt)
                  : a.createdAt.localeCompare(b.createdAt),
              );
            return { [key]: merged } as Partial<State>;
          }),
        removeRows: (key, ids) =>
          set((s) => {
            const gone = new Set(ids);
            return {
              [key]: (s[key] as { id: string }[]).filter((x) => !gone.has(x.id)),
            } as Partial<State>;
          }),
        markLoaded: ({ scope, details, window, archive }) =>
          set((s) => ({
            ...(scope && { loadedScopes: [...new Set([...s.loadedScopes, scope])] }),
            ...(details && { detailsLoaded: [...new Set([...s.detailsLoaded, details])] }),
            ...(window && { window }),
            ...(archive && { archive }),
          })),
        replaceSlice: (key, value) =>
          set(
            key === "users"
              ? splitPeople(value as User[])
              : key === "prefs"
                ? {
                    prefsByUser: value ? { [get().currentUserId]: value as NotificationPrefs } : {},
                  }
                : ({ [key]: value } as Partial<State>),
          ),

        setTheme: (theme) => {
          document.documentElement.classList.toggle("dark", theme === "dark");
          try {
            localStorage.setItem("idonea-theme", theme);
          } catch {
            /* private mode */
          }
          set({ theme });
        },
        setLogo: (file, light = false) => {
          const key = light ? "logoLight" : "logo";
          if (!isCloud) {
            if (!file) return set({ [key]: null });
            void readAsDataUrl(file).then((url) => set({ [key]: url }));
            return;
          }
          push(async () => set({ [key]: await remote.setLogo(file, light) }));
        },
        setCurrentUser: (currentUserId) => set({ currentUserId }),
        openTask: (openTaskId, focus) => set({ openTaskId, openTaskFocus: focus ?? null }),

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
        deleteClient: async (id) => {
          const ok = await push(() => remote.deleteClient(id), { timeout: 120_000 });
          if (!ok) return false;
          set((s) => {
            const taskIds = new Set(s.tasks.filter((t) => t.clientId === id).map((t) => t.id));
            return {
              clients: s.clients.filter((c) => c.id !== id),
              sections: s.sections.filter((x) => x.clientId !== id),
              tasks: s.tasks.filter((t) => !taskIds.has(t.id)),
              comments: s.comments.filter((c) => !taskIds.has(c.taskId)),
              entries: s.entries.filter((e) => e.clientId !== id),
              openTaskId: s.openTaskId && taskIds.has(s.openTaskId) ? null : s.openTaskId,
            };
          });
          return true;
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
            notify(task.assigneeId, "assignment", `Você foi atribuído a ${task.name}`, task.id);
          lastAdd = push(() => remote.addTask(task));
          return task.id;
        },
        duplicateTask: (id, opts) => {
          const s = get();
          const src = s.tasks.find((t) => t.id === id);
          if (!src) return "";
          const copy = (t: Task, extra: Partial<Task>) => ({
            clientId: t.clientId,
            sectionId: t.sectionId,
            name: t.name,
            description: t.description,
            tagIds: [...t.tagIds],
            estimateHours: t.estimateHours,
            directHours: t.directHours ?? null,
            ...(opts.assignee ? { assigneeId: t.assigneeId } : {}),
            ...(opts.dates
              ? {
                  workDate: t.workDate,
                  workTime: t.workTime ?? null,
                  dueDate: t.dueDate,
                  dueTime: t.dueTime ?? null,
                }
              : {}),
            ...extra,
          });
          const newId = get().addTask(
            copy(src, {
              name: opts.name.trim() || src.name,
              parentId: src.parentId,
              // right after the original in its section (or among its siblings)
              order: src.order + 0.001,
            }),
          );
          if (opts.steps && !src.parentId)
            s.tasks
              .filter((t) => t.parentId === id)
              .sort((a, b) => a.order - b.order)
              .forEach((step, order) => get().addTask(copy(step, { parentId: newId, order })));
          log(newId, `duplicou a partir de ${src.name}`);
          return newId;
        },
        quickAddTask: async (t) => {
          const id = get().addTask(t);
          const ok = await lastAdd;
          if (!ok) set((s) => ({ tasks: s.tasks.filter((x) => x.id !== id) }));
          return ok;
        },
        createTask: ({ clientId, sectionId, name, templateId, assigneeId }) => {
          const tpl = templateId ? get().templates.find((x) => x.id === templateId) : undefined;
          const id = get().addTask({
            clientId,
            sectionId,
            name,
            assigneeId,
            description: tpl?.description ?? "",
            // with steps, the template's own hours are direct work on the main task and the
            // task's Horas becomes the overall forecast (own hours + steps)
            ...(tpl?.steps.length
              ? {
                  estimateHours:
                    tpl.estimateHours + tpl.steps.reduce((a, st) => a + st.estimateHours, 0),
                  directHours: tpl.estimateHours > 0 ? tpl.estimateHours : null,
                }
              : { estimateHours: tpl?.estimateHours ?? 0 }),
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
        updateTask: (id, input) => {
          const before = get().tasks.find((t) => t.id === id);
          if (!before) return;
          const doneIds = new Set(
            get()
              .statuses.filter((x) => x.done)
              .map((x) => x.id),
          );
          const completing =
            !!input.statusId && doneIds.has(input.statusId) && !doneIds.has(before.statusId);
          // the rule moves to the new occurrence, so reopening and completing again never
          // creates a second copy
          const recurring =
            completing && !!before.recurrence && !!(before.workDate || before.dueDate);
          const patch: Partial<Task> = recurring ? { ...input, recurrence: null } : { ...input };
          // a distributed task whose work date moves takes its blocks still ahead along
          const today = todayISO();
          if (
            input.workDate &&
            input.plan === undefined &&
            before.plan?.days.length &&
            input.workDate !== effectiveWorkDate(before, today) &&
            before.plan.days.some((d) => d.date >= today)
          ) {
            const moved = shiftPlan(
              before.plan,
              input.workDate,
              holidaySet(get().holidays),
              new Date().toISOString(),
              today,
            );
            patch.plan = moved;
            patch.workDate = moved.days.find((d) => d.date >= today)?.date ?? input.workDate;
            if (!isCloud)
              log(
                id,
                `moveu a distribuição para começar em ${patch.workDate.slice(8, 10)}/${patch.workDate.slice(5, 7)}`,
              );
          }
          const reopening =
            !!input.statusId && !doneIds.has(input.statusId) && doneIds.has(before.statusId);
          // the database stamps the real moment; this keeps the screen in step meanwhile
          const local: Partial<Task> = completing
            ? { ...patch, completedAt: now() }
            : reopening
              ? { ...patch, completedAt: null }
              : patch;
          set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...local } : t)) }));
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
            notify(patch.assigneeId, "assignment", `Você foi atribuído a ${before.name}`, id);
          }
          if (patch.dueDate !== undefined && patch.dueDate !== before.dueDate)
            log(id, "alterou o prazo máximo");
          // updates for the assignee (when they did not just receive the task)
          if (
            before.assigneeId &&
            (patch.assigneeId === undefined || patch.assigneeId === before.assigneeId)
          ) {
            const fmt = (d: string | null | undefined, t: string | null | undefined) =>
              d
                ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}${t ? ` ${t}` : ""}`
                : "sem data";
            const after = { ...before, ...patch };
            if (
              after.dueDate !== before.dueDate ||
              (after.dueTime ?? null) !== (before.dueTime ?? null)
            )
              notify(
                before.assigneeId,
                "update",
                `O prazo de ${before.name} mudou de ${fmt(before.dueDate, before.dueTime)} para ${fmt(after.dueDate, after.dueTime)}`,
                id,
              );
            if (
              after.workDate !== before.workDate ||
              (after.workTime ?? null) !== (before.workTime ?? null)
            )
              notify(
                before.assigneeId,
                "update",
                `A data de trabalho de ${before.name} mudou de ${fmt(before.workDate, before.workTime)} para ${fmt(after.workDate, after.workTime)}`,
                id,
              );
            if (after.statusId !== before.statusId) {
              const name = (sid: string) => get().statuses.find((x) => x.id === sid)?.name ?? "—";
              notify(
                before.assigneeId,
                "update",
                `O status de ${before.name} mudou de ${name(before.statusId)} para ${name(after.statusId)}`,
                id,
              );
            }
          }
          push(() => remote.updateTask(id, patch));
          if (recurring) spawnNext({ ...before, ...input });
        },
        addEstimate: (id, extra, note = "") => {
          const before = get().tasks.find((t) => t.id === id);
          if (!before || !(extra > 0)) return;
          const total = before.estimateHours + extra;
          // an addition is planned work too: the frozen reference of the task grows with it
          const b = before.tagBaselines;
          const tagBaselines =
            b && "*" in b ? { ...b, "*": b["*"]! + extra, "+": (b["+"] ?? 0) + extra } : (b ?? {});
          set((s) => ({
            tasks: s.tasks.map((t) =>
              t.id === id ? { ...t, estimateHours: total, tagBaselines } : t,
            ),
          }));
          log(
            id,
            `acrescentou ${fmtHM(extra)} à estimativa${note.trim() ? ` (${note.trim()})` : ""}: total ${fmtHM(total)}`,
          );
          push(() => remote.addEstimate(id, extra, note.trim()));
        },
        setPlan: (id, plan) => {
          const before = get().tasks.find((t) => t.id === id);
          if (!before) return;
          const hasSteps = get().tasks.some((t) => t.parentId === id);
          const today = todayISO();
          const patch: Partial<Task> = { plan };
          if (plan?.days.length) {
            // the work date follows the next block; the planned total becomes the task's
            // hours the first time (a replan never touches the reference)
            patch.workDate = plan.days.find((d) => d.date >= today)?.date ?? plan.days[0]!.date;
            if (!before.plan) {
              if (hasSteps) patch.directHours = plan.originalTotal;
              else patch.estimateHours = plan.originalTotal;
            }
          }
          set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
          if (!isCloud)
            log(
              id,
              !plan
                ? "removeu a distribuição de horas"
                : before.plan
                  ? `replanejou as horas: ${fmtHM(sumDays(plan.days))} em ${plan.days.length} dia(s) útil(eis) (referência ${fmtHM(plan.originalTotal)})`
                  : `distribuiu ${fmtHM(plan.originalTotal)} em ${plan.days.length} dia(s) útil(eis)`,
            );
          push(() => remote.updateTask(id, patch));
        },
        setTagBaseline: (id, tag, hours) => {
          const before = get().tasks.find((t) => t.id === id);
          if (!before || !(hours >= 0)) return;
          const prev = before.tagBaselines?.[tag];
          if (prev === hours) return;
          const tagBaselines = { ...(before.tagBaselines ?? {}), [tag]: hours };
          set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, tagBaselines } : t)) }));
          if (!isCloud) {
            const name =
              tag === "_"
                ? "sem etiqueta"
                : (get().tags.find((x) => x.id === tag)?.name ?? "etiqueta");
            log(
              id,
              `corrigiu a previsão de ${name} de ${prev === undefined ? "sem previsão" : fmtHM(prev)} para ${fmtHM(hours)}`,
            );
          }
          push(() => remote.setTagBaseline(id, tag, hours));
        },
        completeWithSteps: (id, statusId) => {
          const s = get();
          const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
          const all = s.tasks.filter((t) => t.parentId === id);
          const ids = new Set([id, ...all.map((t) => t.id)]);
          const at = nowSec();
          const running = (e: TimeEntry) => !e.end && !!e.taskId && ids.has(e.taskId);
          if (s.entries.some(running)) {
            set((st) => ({ entries: st.entries.map((e) => (running(e) ? { ...e, end: at } : e)) }));
            push(() => remote.stopTaskTimers([...ids]));
          }
          all
            .filter((t) => !doneIds.has(t.statusId))
            .forEach((t) => get().updateTask(t.id, { statusId }));
          get().updateTask(id, { statusId });
        },
        moveTaskToClient: (id, clientId) => {
          const s = get();
          const task = s.tasks.find((t) => t.id === id);
          if (!task || task.parentId || task.clientId === clientId) return;
          const from = s.clients.find((c) => c.id === task.clientId)?.name ?? "—";
          const to = s.clients.find((c) => c.id === clientId)?.name ?? "—";
          // the database picks the same first section; it creates one when the client has none
          const section = s.sections
            .filter((x) => x.clientId === clientId)
            .sort((a, b) => a.order - b.order)[0];
          const ids = new Set(
            s.tasks.filter((t) => t.id === id || t.parentId === id).map((t) => t.id),
          );
          const last = s.tasks
            .filter((t) => section && t.sectionId === section.id && !t.parentId)
            .reduce((m, t) => Math.max(m, t.order), -1);
          set((st) => ({
            tasks: st.tasks.map((t) =>
              ids.has(t.id)
                ? {
                    ...t,
                    clientId,
                    sectionId: section?.id ?? t.sectionId,
                    order: t.id === id ? last + 1 : t.order,
                  }
                : t,
            ),
            entries: st.entries.map((e) =>
              e.taskId && ids.has(e.taskId) ? { ...e, clientId } : e,
            ),
          }));
          log(id, `transferiu do cliente ${from} para ${to}`);
          push(() => remote.moveTaskToClient(id, clientId, section?.id ?? null));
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
        addComment: async (taskId, text, files = []) => {
          const task = get().tasks.find((t) => t.id === taskId);
          const userId = get().currentUserId;
          const comment: Comment = {
            id: uid(),
            taskId,
            userId,
            text,
            createdAt: now(),
            pending: true,
          };
          set((s) => ({ comments: [...s.comments, comment] }));
          // the comment is only confirmed (and the draft cleared) once the database accepts it
          const ok = await push(() => remote.addComment({ ...comment, pending: false }), {
            quiet: true,
          });
          if (!ok) {
            set((s) => ({ comments: s.comments.filter((c) => c.id !== comment.id) }));
            return false;
          }
          if (files.length) get().addAttachments(taskId, files, comment.id);
          set((s) => ({
            comments: s.comments.map((c) => (c.id === comment.id ? { ...c, pending: false } : c)),
            drafts: s.drafts.filter((d) => !(d.userId === userId && d.taskId === taskId)),
            notifications: s.notifications.filter(
              (n) => !(n.userId === userId && n.taskId === taskId && n.kind === "draft"),
            ),
          }));
          // only people picked from the list (mention nodes) are notified, once each
          const ids = new Set(
            [...text.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]!).filter(Boolean),
          );
          ids.forEach((id) =>
            notify(
              id,
              "mention",
              `Você foi mencionado em ${task?.name ?? "uma tarefa"}`,
              taskId,
              comment.id,
            ),
          );
          return true;
        },
        editComment: async (id, text) => {
          const before = get().comments.find((c) => c.id === id);
          if (!before || before.userId !== get().currentUserId) return false;
          set((s) => ({
            comments: s.comments.map((c) => (c.id === id ? { ...c, text, editedAt: now() } : c)),
          }));
          const ok = await push(() => remote.editComment(id, text), { quiet: true });
          if (!ok) set((s) => ({ comments: s.comments.map((c) => (c.id === id ? before : c)) }));
          return ok;
        },
        deleteComment: (id) => {
          const c = get().comments.find((x) => x.id === id);
          if (!c || c.userId !== get().currentUserId) return;
          set((s) => ({
            comments: s.comments.filter((x) => x.id !== id),
            tasks: s.tasks.map((t) =>
              t.id === c.taskId
                ? {
                    ...t,
                    commentCount: Math.max(0, (t.commentCount ?? 1) - 1),
                    attachments: (t.attachments ?? []).filter((a) => a.commentId !== id),
                  }
                : t,
            ),
          }));
          push(() => remote.deleteComment(id));
        },
        pinComment: (id, pinned) => {
          set((s) => ({
            comments: s.comments.map((c) =>
              c.id === id
                ? {
                    ...c,
                    pinnedAt: pinned ? now() : null,
                    pinnedBy: pinned ? s.currentUserId : null,
                  }
                : c,
            ),
          }));
          push(() => remote.pinComment(id, pinned));
        },
        saveDraft: (taskId, body) => {
          const userId = get().currentUserId;
          const empty = !body
            .replace(/<[^>]*>/g, "")
            .replace(/&nbsp;/g, " ")
            .trim();
          if (empty) {
            if (!get().drafts.some((d) => d.userId === userId && d.taskId === taskId)) return;
            set((s) => ({
              drafts: s.drafts.filter((d) => !(d.userId === userId && d.taskId === taskId)),
              notifications: s.notifications.filter(
                (n) => !(n.userId === userId && n.taskId === taskId && n.kind === "draft"),
              ),
            }));
            push(() => remote.deleteDraft(userId, taskId), { quiet: true, parallel: true });
            return;
          }
          const draft: Draft = { userId, taskId, body, updatedAt: now() };
          set((s) => ({
            drafts: [
              ...s.drafts.filter((d) => !(d.userId === userId && d.taskId === taskId)),
              draft,
            ],
          }));
          push(() => remote.upsertDraft(draft), { quiet: true, parallel: true });
        },
        clearSentDraft: (taskId, body) => {
          const userId = get().currentUserId;
          const d = get().drafts.find((x) => x.userId === userId && x.taskId === taskId);
          if (d && d.body !== body) return; // something new was typed meanwhile
          set((s) => ({
            drafts: s.drafts.filter((x) => !(x.userId === userId && x.taskId === taskId)),
            notifications: s.notifications.filter(
              (n) => !(n.userId === userId && n.taskId === taskId && n.kind === "draft"),
            ),
          }));
          // in order after any pending draft save, so the copy cannot outlive the comment
          push(() => remote.deleteSentDraft(taskId, body), { quiet: true });
        },
        remindDrafts: () => {
          const s = get();
          const userId = s.currentUserId;
          if (!userId) return;
          if (isCloud) {
            push(() => remote.remindMyDrafts(), { quiet: true, parallel: true });
            return;
          }
          if (!prefsOf(userId).drafts) return;
          const hourAgo = Date.now() - 60 * 60 * 1000;
          const fresh = s.drafts.filter(
            (d) =>
              d.userId === userId &&
              Date.parse(d.updatedAt) < hourAgo &&
              !s.notifications.some(
                (n) => n.userId === userId && n.taskId === d.taskId && n.kind === "draft",
              ),
          );
          if (!fresh.length) return;
          set((st) => ({
            notifications: [
              ...fresh.map((d): Notification => ({
                id: uid(),
                userId,
                kind: "draft",
                text: `Você tem um comentário não enviado em ${st.tasks.find((t) => t.id === d.taskId)?.name ?? "uma tarefa"}`,
                taskId: d.taskId,
                read: false,
                createdAt: now(),
              })),
              ...st.notifications,
            ],
          }));
        },
        addAttachments: (taskId, files, commentId = null) => {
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
              commentId,
            };
            if (isCloud) {
              push(async () =>
                attach({
                  ...base,
                  url: await remote.uploadAttachment(
                    taskId,
                    file,
                    base.id,
                    base.uploadedBy,
                    commentId,
                  ),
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
        setAttachmentGuest: (taskId, attachmentId, visible) => {
          set((s) => ({
            tasks: s.tasks.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    attachments: (t.attachments ?? []).map((x) =>
                      x.id === attachmentId ? { ...x, guestVisible: visible } : x,
                    ),
                  }
                : t,
            ),
          }));
          push(() => remote.setAttachmentGuest(attachmentId, visible));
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
        upsertUser: ({ clientId, ...u }) => {
          if (u.id) {
            const id = u.id;
            const target = get().people.find((x) => x.id === id);
            const admins = get().users.filter((x) => x.role === "admin");
            if (target?.role === "admin" && u.role && u.role !== "admin" && admins.length <= 1) {
              onRemoteError(new Error("É preciso manter pelo menos um administrador ativo."));
              return;
            }
            set((s) => splitPeople(s.people.map((x) => (x.id === id ? { ...x, ...u } : x))));
            push(() => remote.updateUser(id, u));
            return;
          }
          // people join by invite: they sign up with this e-mail and get the role chosen here
          const invite: Invite = {
            email: u.email.trim().toLowerCase(),
            name: u.name,
            role: u.role ?? "membro",
            clientId: u.role === "convidado" ? (clientId ?? null) : null,
            createdAt: now(),
          };
          set((s) => ({
            invites: [...s.invites.filter((i) => i.email !== invite.email), invite],
          }));
          push(() => remote.invite(invite));
        },
        revokeInvite: (email) => {
          set((s) => ({ invites: s.invites.filter((i) => i.email !== email) }));
          push(() => remote.revokeInvite(email));
        },
        removeUser: async (id, transferTo) => {
          const s = get();
          const target = s.people.find((u) => u.id === id);
          if (!target || id === s.currentUserId) return false;
          if (target.role === "admin" && s.users.filter((u) => u.role === "admin").length <= 1) {
            onRemoteError(new Error("É preciso manter pelo menos um administrador ativo."));
            return false;
          }
          const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
          const open = s.tasks.filter((t) => t.assigneeId === id && !doneIds.has(t.statusId));
          const openIds = new Set(open.map((t) => t.id));
          const at = nowSec();
          set((st) => ({
            ...splitPeople(
              st.people.map((u) => (u.id === id ? { ...u, active: false, removedAt: now() } : u)),
            ),
            tasks: st.tasks.map((t) => (openIds.has(t.id) ? { ...t, assigneeId: transferTo } : t)),
            entries: st.entries.map((e) => (e.userId === id && !e.end ? { ...e, end: at } : e)),
            clients: st.clients.map((c) => ({
              ...c,
              memberIds: c.memberIds.filter((m) => m !== id),
            })),
          }));
          if (transferTo)
            open.forEach((t) =>
              notify(transferTo, "assignment", `Você foi atribuído a ${t.name}`, t.id),
            );
          return push(() => remote.removeMember(id, transferTo));
        },
        restoreUser: (id) => {
          set((s) =>
            splitPeople(
              s.people.map((u) => (u.id === id ? { ...u, active: true, removedAt: null } : u)),
            ),
          );
          push(() => remote.restoreMember(id));
        },
        addHoliday: (h) => {
          set((s) => ({
            holidays: [...s.holidays.filter((x) => x.date !== h.date), h].sort((a, b) =>
              a.date.localeCompare(b.date),
            ),
          }));
          push(() => remote.upsertHoliday(h));
        },
        deleteHoliday: (date) => {
          set((s) => ({ holidays: s.holidays.filter((x) => x.date !== date) }));
          push(() => remote.deleteHoliday(date));
        },
        addNationalHolidays: (year) => {
          const known = new Set(get().holidays.map((h) => h.date));
          const fresh = nationalHolidays(year).filter((h) => !known.has(h.date));
          fresh.forEach((h) => get().addHoliday(h));
          return fresh.length;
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
          freezeLocal(entry);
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
          freezeLocal(entry);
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

        markNotificationRead: (id) => {
          set((s) => ({
            notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
          }));
          push(() => remote.markNotificationRead(id), { quiet: true, parallel: true });
        },
        setPrefs: (patch) => {
          const userId = get().currentUserId;
          const next = { ...prefsOf(userId), ...patch };
          set((s) => ({ prefsByUser: { ...s.prefsByUser, [userId]: next } }));
          push(() => remote.savePrefs(userId, next));
        },
        updateProfile: (patch) => {
          const id = get().currentUserId;
          set((s) => splitPeople(s.people.map((u) => (u.id === id ? { ...u, ...patch } : u))));
          push(() => remote.updateProfile(id, patch));
        },
        uploadAvatar: async (file) => {
          if (!/^image\//.test(file.type)) {
            onRemoteError(new Error("Escolha uma imagem (PNG, JPG ou WebP)."));
            return false;
          }
          if (file.size > 2 * 1024 * 1024) {
            onRemoteError(new Error("A foto pode ter no máximo 2 MB."));
            return false;
          }
          const id = get().currentUserId;
          if (!isCloud) {
            const url = await readAsDataUrl(file);
            get().updateProfile({ avatarUrl: url });
            return true;
          }
          let url = "";
          const ok = await push(
            async () => {
              url = await remote.uploadAvatar(id, file);
            },
            { parallel: true, timeout: 60_000 },
          );
          if (ok) get().updateProfile({ avatarUrl: url });
          return ok;
        },
        revokeSessions: async (userId) => {
          const target = userId ?? get().currentUserId;
          const at = now();
          set((s) =>
            splitPeople(
              s.people.map((u) => (u.id === target ? { ...u, sessionsRevokedAt: at } : u)),
            ),
          );
          return push(() => remote.revokeSessions(userId), { parallel: true });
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
          if (!isCloud) set({ ...demoData(), openTaskId: null, openTaskFocus: null });
        },
      };
    },
    {
      // cloud data never touches localStorage — only the theme preference does
      name: isCloud ? "idonea-workspace-cloud" : "idonea-workspace",
      version: 5,
      // v3: Cliente → tarefa → subtarefas replaced projects. Older demo data is replaced by
      // the new sample data (only the theme is kept).
      // v4: every profile lives in `people` (guests, removed people); holidays.
      migrate: (persisted, version) => {
        let state = persisted as Partial<State>;
        if (version < 3) return { theme: state.theme ?? "dark" } as State;
        if (version < 4) {
          const people = [
            ...(state.users ?? []),
            ...seed.seedPeople.filter((p) => p.role === "convidado"),
          ];
          state = { ...state, ...splitPeople(people), holidays: seed.seedHolidays };
        }
        if (version < 5) {
          // v5: notification kinds, preferences and drafts
          state = {
            ...state,
            notifications: (state.notifications ?? []).map((n) => ({
              ...n,
              kind: n.kind ?? (n.text.includes("mencionou") ? "mention" : "assignment"),
            })),
            prefsByUser: {},
            drafts: [],
          };
        }
        return state as State;
      },
      partialize: (s) => {
        if (isCloud) return { theme: s.theme };
        const { openTaskId: _open, openTaskFocus: _focus, ...rest } = s;
        return rest;
      },
    },
  ),
);

/** Selectors */
export const useMe = () => useStore((s) => s.people.find((u) => u.id === s.currentUserId)!);
/** read-only guest of a single client */
export const useIsGuest = () =>
  useStore((s) => s.people.find((u) => u.id === s.currentUserId)?.role === "convidado");
/** a person's name/avatar, including removed people */
export const usePerson = (id: string | null | undefined) =>
  useStore((s) => (id ? s.people.find((u) => u.id === id) : undefined));
export const useRunning = () =>
  useStore((s) => s.entries.find((e) => e.userId === s.currentUserId && !e.end) ?? null);
export const isAdmin = (u: User) => u.role === "admin";
