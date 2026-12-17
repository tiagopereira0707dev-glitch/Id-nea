// Domain model. Mirrors the Supabase tables
// (profiles, clients, sections, tasks, statuses, tags, time_entries, comments, activity, ...).
//
// Work is organised as Cliente → tarefa → subtarefas (optional). Each client has its own
// list with editable sections; a subtask is a full task with `parentId` set.

/** admin / membro = internal team; convidado = read-only access to one client */
export type Role = "admin" | "membro" | "convidado";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  color: string; // avatar background
  /** false once an admin removes the access (history is kept) */
  active?: boolean;
  removedAt?: string | null;
  /** the only client a guest can see */
  guestClientId?: string | null;
  /** "Meu perfil" */
  title?: string;
  avatarUrl?: string | null;
  /** tokens issued before this moment are no longer accepted ("encerrar todas as sessões") */
  sessionsRevokedAt?: string | null;
}

export interface Client {
  id: string;
  name: string;
  color: string;
  memberIds: string[];
  archived?: boolean;
}

export interface Section {
  id: string;
  clientId: string;
  name: string;
  order: number;
}

export interface Status {
  id: string;
  name: string;
  color: string;
  order: number;
  done: boolean; // counts as finished for progress / overdue
}

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface Attachment {
  id: string;
  name: string;
  size: number;
  url: string; // Storage path in production; data URL in the demo
  uploadedBy: string;
  createdAt: string;
  /** shown to the client's guests */
  guestVisible?: boolean;
  /** sent together with this comment */
  commentId?: string | null;
}

export interface Task {
  id: string;
  clientId: string;
  sectionId: string;
  /** set when this is a subtask (an "etapa" of a larger delivery) */
  parentId: string | null;
  name: string;
  tema: string;
  assigneeId: string | null;
  workDate: string | null; // "Data de conclusão" in Asana = day the team works on it
  /** optional "HH:mm", Idônea wall-clock time (America/Sao_Paulo) */
  workTime?: string | null;
  dueDate: string | null; // "Prazo máx."
  dueTime?: string | null;
  /** repeats from the work date; completing it creates the next occurrence */
  recurrence?: Recurrence | null;
  /** occurrences of the same recurring task share the first one's id (survives renames) */
  seriesId?: string | null;
  /** set by the database when the task moves to a "done" status */
  completedAt?: string | null;
  statusId: string;
  /**
   * "Horas". With subtasks it is the overall forecast of the delivery (it does not occupy
   * the pauta and does not add up with the steps' estimates).
   */
  estimateHours: number;
  /** with subtasks: hours of work done directly on this task (coordination...), on the pauta */
  directHours?: number | null;
  /** hours spread over business days (whole task, a subtask, or the direct work) */
  plan?: TaskPlan | null;
  /**
   * references frozen by the first time entry: per tag id ("_" = no tag) and "*" for the
   * task as a whole. Later changes to Horas never move them.
   */
  tagBaselines?: Record<string, number>;
  urgent: boolean;
  description: string;
  dependsOn: string[];
  tagIds: string[];
  attachments?: Attachment[];
  order: number;
  createdAt: string;
  /** kept by the database; comments themselves load when the task is opened */
  commentCount?: number;
}

export interface PlanDay {
  date: string; // yyyy-MM-dd, a business day
  hours: number;
}

/** Hours distributed over business days. `originalTotal` is the reference and never changes. */
export interface TaskPlan {
  mode: "perDay" | "until";
  start: string;
  perDay?: number | null;
  end?: string | null;
  originalTotal: number;
  createdAt: string;
  replannedAt?: string | null;
  days: PlanDay[];
}

export type RecurrenceFreq = "daily" | "weekly" | "monthly";

export interface Recurrence {
  freq: RecurrenceFreq;
  /** every N days / weeks / months */
  interval: number;
  /** daily: skip weekends and holidays */
  businessDaysOnly?: boolean;
  /** weekly: 0 = domingo … 6 = sábado */
  weekdays?: number[];
  /** monthly: a fixed day, or the Nth business day (-1 = last) */
  monthly?: { mode: "day"; day: number } | { mode: "businessDay"; n: number };
}

export interface Holiday {
  date: string; // yyyy-MM-dd
  name: string;
}

export interface TemplateStep {
  id: string;
  name: string;
  description: string;
  estimateHours: number;
}

/** Reusable delivery (post, site, e-mail...) with its default steps. Applying copies it. */
export interface TaskTemplate {
  id: string;
  name: string;
  description: string;
  estimateHours: number;
  steps: TemplateStep[];
  order: number;
}

export interface TimeEntryEdit {
  at: string;
  byId: string;
  field: string;
  before: string;
  after: string;
}

export interface TimeEntry {
  id: string;
  userId: string;
  description: string;
  clientId: string | null;
  taskId: string | null;
  tagIds: string[];
  start: string; // ISO
  end: string | null; // null = running
  edits: TimeEntryEdit[];
}

export interface Comment {
  id: string;
  taskId: string;
  userId: string;
  text: string;
  createdAt: string;
  /** set when the author changed the text */
  editedAt?: string | null;
  /** pinned to the top of the conversation */
  pinnedAt?: string | null;
  pinnedBy?: string | null;
  /** local only: still being saved */
  pending?: boolean;
}

/** an unsent comment, per person and conversation */
export interface Draft {
  userId: string;
  taskId: string;
  body: string;
  updatedAt: string;
}

export type NotificationKind = "mention" | "assignment" | "update" | "draft";

export interface NotificationPrefs {
  mentions: boolean;
  assignments: boolean;
  updates: boolean;
  drafts: boolean;
}

export const DEFAULT_PREFS: NotificationPrefs = {
  mentions: true,
  assignments: true,
  updates: false,
  drafts: true,
};

export interface Activity {
  id: string;
  taskId: string | null;
  userId: string;
  text: string;
  createdAt: string;
}

export interface Invite {
  email: string;
  name: string;
  role: Role;
  /** guests: the client they will see */
  clientId?: string | null;
  createdAt?: string;
}

export interface Notification {
  id: string;
  userId: string;
  kind: NotificationKind;
  text: string;
  taskId: string | null;
  /** mentions open straight at the comment */
  commentId?: string | null;
  read: boolean;
  createdAt: string;
}

/** A personal section in "Minhas tarefas" (each person organises their own list). */
export interface MySection {
  id: string;
  userId: string;
  name: string;
  order: number;
  /** where newly assigned tasks land ("Recém atribuídas"); independent of the order */
  inbox: boolean;
}

/** Where a task sits in someone's "Minhas tarefas" list. */
export interface MyPlacement {
  userId: string;
  taskId: string;
  sectionId: string;
  order: number;
}

export type DateFilterMode =
  "any" | "overdue" | "today" | "this_week" | "next_7" | "none" | "range";

export interface DateFilter {
  mode: DateFilterMode;
  from: string | null;
  to: string | null;
}

export interface ViewFilters {
  assigneeIds: string[];
  clientIds: string[];
  statusIds: string[];
  tagIds: string[];
  workDate: DateFilter;
  dueDate: DateFilter;
  urgentOnly: boolean;
  includeDone: boolean;
}

export type ViewGroup = "none" | "client" | "assignee" | "status";
export type ViewSort = "workDate" | "dueDate" | "client" | "name" | "status" | "manual";

/** Saved task query (Asana-style "filtered view"), reachable from the sidebar. */
export interface SavedView {
  id: string;
  ownerId: string;
  name: string;
  shared: boolean;
  order: number;
  filters: ViewFilters;
  groupBy: ViewGroup;
  sortBy: ViewSort;
  /** task ids in the order chosen by dragging ("Ordem manual"); belongs to this view only */
  manualOrder: string[];
}
