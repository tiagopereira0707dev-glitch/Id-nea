// Keeps the store in step with Supabase: initial load, realtime changes, on-demand history,
// error recovery.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { isCloud, supabase } from "@/integrations/supabase/client";
import {
  loadSnapshot,
  loaders,
  TABLE_TO_SLICE,
  toActivity,
  toAttachment,
  toComment,
  toEdit,
  toEntry,
  toNotification,
  toTask,
  type ActivityRow,
  type AttachmentRow,
  type CommentRow,
  type EditRow,
  type EntryRow,
  type NotificationRow,
  type TableName,
  type TaskRow,
} from "./db";
import { setRemoteErrorHandler, useStore } from "@/store/useStore";

const message = (e: unknown) => {
  if (e && typeof e === "object" && "message" in e)
    return String((e as { message: unknown }).message);
  return "Erro inesperado ao salvar.";
};

async function reloadSlice(slice: TableName) {
  const store = useStore.getState();
  if (slice === "settings") {
    const { logo, logoLight } = await loaders.settings();
    store.replaceSlice("logo", logo);
    return store.replaceSlice("logoLight", logoLight);
  }
  switch (slice) {
    case "users":
      return store.replaceSlice("users", await loaders.users());
    case "clients":
      return store.replaceSlice("clients", await loaders.clients());
    case "sections":
      return store.replaceSlice("sections", await loaders.sections());
    case "statuses":
      return store.replaceSlice("statuses", await loaders.statuses());
    case "tags":
      return store.replaceSlice("tags", await loaders.tags());
    case "notifications":
      return store.replaceSlice("notifications", await loaders.notifications());
    case "mySections":
      return store.replaceSlice("mySections", await loaders.mySections());
    case "myPlacements":
      return store.replaceSlice("myPlacements", await loaders.myPlacements());
    case "savedViews":
      return store.replaceSlice("savedViews", await loaders.savedViews());
    case "templates":
      return store.replaceSlice("templates", await loaders.templates());
    case "holidays":
      return store.replaceSlice("holidays", await loaders.holidays());
    default:
      return; // tasks, hours, comments and history arrive row by row
  }
}

export async function reloadAll(userId: string) {
  useStore.getState().hydrate(await loadSnapshot(), userId);
}

// ---------------------------------------------------------------------------
// Realtime: one row at a time
// ---------------------------------------------------------------------------

type Change = {
  table: string;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Record<string, unknown>;
  old: Record<string, unknown>;
};

/** applies a row change; returns false when the slice has to be reloaded instead */
function applyRow(c: Change): boolean {
  const s = useStore.getState();
  const gone = c.eventType === "DELETE";
  const oldId = c.old?.["id"] as string | undefined;
  switch (c.table) {
    case "tasks": {
      if (gone) return oldId ? (s.removeRows("tasks", [oldId]), true) : false;
      const row = c.new as unknown as TaskRow;
      const prev = s.tasks.find((t) => t.id === row.id);
      s.mergeRows("tasks", [toTask(row, prev?.attachments ?? [])]);
      return true;
    }
    case "attachments": {
      if (gone) {
        if (!oldId) return false;
        const owner = s.tasks.find((t) => t.attachments?.some((a) => a.id === oldId));
        if (owner)
          s.mergeRows("tasks", [
            { ...owner, attachments: owner.attachments!.filter((a) => a.id !== oldId) },
          ]);
        return true;
      }
      const row = c.new as unknown as AttachmentRow;
      const owner = s.tasks.find((t) => t.id === row.task_id);
      if (owner) {
        const file = toAttachment(row);
        const others = (owner.attachments ?? []).filter((a) => a.id !== file.id);
        s.mergeRows("tasks", [{ ...owner, attachments: [...others, file] }]);
      }
      return true;
    }
    case "time_entries": {
      if (gone) return oldId ? (s.removeRows("entries", [oldId]), true) : false;
      const row = c.new as unknown as EntryRow;
      const prev = s.entries.find((e) => e.id === row.id);
      s.mergeRows("entries", [toEntry(row, prev?.edits ?? [])]);
      return true;
    }
    case "time_entry_edits": {
      if (gone) return true;
      const row = c.new as unknown as EditRow;
      const entry = s.entries.find((e) => e.id === row.entry_id);
      if (entry) s.mergeRows("entries", [{ ...entry, edits: [...entry.edits, toEdit(row)] }]);
      return true;
    }
    case "comments": {
      if (gone) return oldId ? (s.removeRows("comments", [oldId]), true) : false;
      const row = c.new as unknown as CommentRow;
      // only conversations that are open; the lists use the task's comment count
      if (!isCloud || s.detailsLoaded.includes(row.task_id))
        s.mergeRows("comments", [toComment(row)]);
      return true;
    }
    case "activity": {
      if (gone) return oldId ? (s.removeRows("activity", [oldId]), true) : false;
      const row = c.new as unknown as ActivityRow;
      if (row.task_id && s.detailsLoaded.includes(row.task_id))
        s.mergeRows("activity", [toActivity(row)]);
      return true;
    }
    case "notifications": {
      if (gone) return oldId ? (s.removeRows("notifications", [oldId]), true) : false;
      s.mergeRows("notifications", [toNotification(c.new as unknown as NotificationRow)]);
      return true;
    }
    default:
      return false;
  }
}

/**
 * Starts realtime sync for a signed-in user. Rows of the big tables are applied one by one;
 * the small configuration tables are reloaded (a burst triggers one reload). Returns a cleanup.
 */
export function startSync(userId: string) {
  if (!supabase) return () => {};
  const client = supabase;

  setRemoteErrorHandler((e) => {
    toast.error(message(e));
    void reloadAll(userId); // undo the optimistic change
  });

  const pending = new Set<TableName>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    const slices = [...pending];
    pending.clear();
    slices.forEach((s) => void reloadSlice(s).catch((e: unknown) => console.error(e)));
  };

  const channel = client
    .channel("workspace")
    .on("postgres_changes", { event: "*", schema: "public" }, (payload) => {
      try {
        if (applyRow(payload as unknown as Change)) return;
      } catch (e) {
        console.error(e);
      }
      const slice = TABLE_TO_SLICE[payload.table];
      if (!slice) return;
      pending.add(slice);
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    })
    .subscribe();

  // catch up after the tab spent a while in the background (missed realtime events)
  let hiddenAt = 0;
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      return;
    }
    if (hiddenAt && Date.now() - hiddenAt > 5 * 60_000) void reloadAll(userId).catch(() => {});
    hiddenAt = 0;
  };
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    void client.removeChannel(channel);
  };
}

// ---------------------------------------------------------------------------
// History on demand
// ---------------------------------------------------------------------------

const inflight = new Map<string, Promise<void>>();
const once = (key: string, job: () => Promise<void>) => {
  const running = inflight.get(key);
  if (running) return running;
  const p = job()
    .catch((e: unknown) => {
      console.error(e);
      toast.error("Não foi possível carregar o histórico. Tente de novo.");
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
};

const doneIds = () =>
  useStore
    .getState()
    .statuses.filter((x) => x.done)
    .map((x) => x.id);

/** brings tasks referenced by id (a parent, a dependency, a notification) */
export function ensureTasks(ids: (string | null | undefined)[]) {
  if (!isCloud) return Promise.resolve();
  const have = new Set(useStore.getState().tasks.map((t) => t.id));
  const missing = [...new Set(ids.filter((x): x is string => !!x && !have.has(x)))];
  if (!missing.length) return Promise.resolve();
  return once("ids:" + missing.join(","), async () => {
    const rows = await loaders.tasksByIds(missing);
    const parents = rows.map((t) => t.parentId).filter((x) => x && !have.has(x));
    useStore.getState().mergeRows("tasks", rows);
    if (parents.length) await ensureTasks(parents);
  });
}

export type DoneScope = { clientId?: string; assigneeId?: string; seriesId?: string };
const scopeKey = (s: DoneScope) =>
  s.clientId
    ? `client:${s.clientId}`
    : s.assigneeId
      ? `assignee:${s.assigneeId}`
      : s.seriesId
        ? `series:${s.seriesId}`
        : "all";

export const isScopeLoaded = (loaded: string[], scope: DoneScope) =>
  !isCloud || loaded.includes("all") || loaded.includes(scopeKey(scope));

/** finished tasks older than the login window: of a client, a person, a series or all */
export function ensureDoneTasks(scope: DoneScope = {}) {
  const s = useStore.getState();
  if (!s.window || isScopeLoaded(s.loadedScopes, scope)) return Promise.resolve();
  const key = scopeKey(scope);
  return once(key, async () => {
    const rows = await loaders.doneTasks(s.window!, doneIds(), scope);
    const st = useStore.getState();
    st.mergeRows("tasks", rows);
    st.markLoaded({ scope: key });
    await ensureTasks(rows.flatMap((t) => [t.parentId, ...t.dependsOn]));
  });
}

/** hours started from `fromISO` (reports and timesheets of older periods) */
export function ensureEntriesFrom(fromISO: string) {
  const s = useStore.getState();
  if (!s.window || fromISO >= s.window.entriesFrom) return Promise.resolve();
  const to = s.window.entriesFrom;
  return once(`entries:${fromISO}`, async () => {
    const window = { ...s.window!, entriesFrom: fromISO };
    const [rows, archive] = await Promise.all([
      loaders.entriesBetween(fromISO, to),
      loaders.archive(window),
    ]);
    const st = useStore.getState();
    const known = new Set(st.entries.map((e) => e.id));
    // entries, window and totals change together so nothing is counted twice
    useStore.setState({
      entries: [...rows.filter((e) => !known.has(e.id)), ...st.entries],
      window,
      archive,
    });
    await ensureTasks(rows.map((e) => e.taskId));
  });
}

/** a task's comments and history (loaded when it opens) */
export function ensureTaskDetails(taskId: string) {
  const s = useStore.getState();
  if (!isCloud || s.detailsLoaded.includes(taskId)) return Promise.resolve();
  return once(`details:${taskId}`, async () => {
    const [comments, activity] = await Promise.all([
      loaders.comments(taskId),
      loaders.activity(taskId),
      ensureTasks([taskId]),
    ]);
    const st = useStore.getState();
    st.mergeRows("comments", comments);
    st.mergeRows("activity", activity);
    st.markLoaded({ details: taskId });
  });
}

/** runs a loader when its key changes; tells whether it is still loading */
export function useEnsure(key: string | null, job: () => Promise<void>) {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    setLoading(true);
    void job().finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return loading;
}

// ---------------------------------------------------------------------------
// Totals of what is not loaded
// ---------------------------------------------------------------------------

/** hours before the loaded window, by client / by task / by client without a task */
export function archivedHours() {
  const { archive } = useStore.getState();
  return summarize(archive.hours);
}
export function summarize(
  rows: { client_id: string | null; task_id: string | null; hours: number }[],
) {
  const byClient = new Map<string, number>();
  const byTask = new Map<string, number>();
  const freeByClient = new Map<string, number>();
  for (const r of rows) {
    const h = Number(r.hours) || 0;
    if (r.client_id) byClient.set(r.client_id, (byClient.get(r.client_id) ?? 0) + h);
    if (r.task_id) byTask.set(r.task_id, (byTask.get(r.task_id) ?? 0) + h);
    else if (r.client_id) freeByClient.set(r.client_id, (freeByClient.get(r.client_id) ?? 0) + h);
  }
  return { byClient, byTask, freeByClient };
}

/** finished tasks not loaded yet, per client and per person */
export function archivedDone(rows: { client_id: string; assignee_id: string | null; n: number }[]) {
  const byClient = new Map<string, number>();
  const byAssignee = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    total += r.n;
    byClient.set(r.client_id, (byClient.get(r.client_id) ?? 0) + r.n);
    if (r.assignee_id) byAssignee.set(r.assignee_id, (byAssignee.get(r.assignee_id) ?? 0) + r.n);
  }
  return { byClient, byAssignee, total };
}

/** hours before the loaded window (adds to what is in memory for all-time totals) */
export function useArchivedHours() {
  const rows = useStore((s) => s.archive.hours);
  return useMemo(() => summarize(rows), [rows]);
}

/** finished tasks older than the window that are not in memory */
export function useArchivedDone() {
  const rows = useStore((s) => s.archive.done);
  return useMemo(() => archivedDone(rows), [rows]);
}
