// Domain model. Mirrors the Supabase tables
// (profiles, clients, sections, tasks, statuses, tags, time_entries, comments, activity, ...).
//
// Work is organised as Cliente → tarefa → subtarefas (optional). Each client has its own
// list with editable sections; a subtask is a full task with `parentId` set.

export type Role = "admin" | "membro";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  color: string; // avatar background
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
  dueDate: string | null; // "Prazo máx."
  statusId: string;
  estimateHours: number;
  urgent: boolean;
  description: string;
  dependsOn: string[];
  tagIds: string[];
  attachments?: Attachment[];
  order: number;
  createdAt: string;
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
}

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
}

export interface Notification {
  id: string;
  userId: string;
  text: string;
  taskId: string | null;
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
