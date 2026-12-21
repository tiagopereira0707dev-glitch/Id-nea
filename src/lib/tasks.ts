import { distributed, overallForecast } from "./planning";
import type { Client, Task } from "./types";

// Lookups by id and by parent, built once per version of the task list (the store replaces
// the array on every change), so long lists don't scan every task for every row.
const byIdCache = new WeakMap<Task[], Map<string, Task>>();
const kidsCache = new WeakMap<Task[], Map<string, Task[]>>();

export function taskById(tasks: Task[], id: string | null | undefined): Task | undefined {
  if (!id) return undefined;
  let m = byIdCache.get(tasks);
  if (!m) {
    m = new Map(tasks.map((t) => [t.id, t]));
    byIdCache.set(tasks, m);
  }
  return m.get(id);
}

/** Steps of a delivery, in their own order. */
export function childrenOf(tasks: Task[], parentId: string): Task[] {
  let m = kidsCache.get(tasks);
  if (!m) {
    m = new Map();
    for (const t of tasks) if (t.parentId) m.set(t.parentId, [...(m.get(t.parentId) ?? []), t]);
    m.forEach((list) => list.sort((a, b) => a.order - b.order));
    kidsCache.set(tasks, m);
  }
  return m.get(parentId) ?? [];
}

/** comments of a task: the database keeps the count; demo mode counts what is in memory */
export const commentCount = (task: Task, comments: { taskId: string }[]) =>
  task.commentCount ?? comments.filter((c) => c.taskId === task.id).length;

/**
 * "SEO · Site institucional · Vitta Saúde" — used wherever a task must be told apart
 * from similarly named ones (timer search, pauta, reports).
 */
export function taskPath(task: Task, tasks: Task[], clients: Client[], withClient = true) {
  const parent = task.parentId ? taskById(tasks, task.parentId) : undefined;
  const client = withClient ? clients.find((c) => c.id === task.clientId)?.name : undefined;
  return [task.name, parent?.name, client].filter(Boolean).join(" · ");
}

/**
 * Totals for a delivery. Worked time counts every entry of the task and of its steps once
 * (each entry belongs to exactly one task). The estimate is the overall forecast: with
 * steps, the main task's Horas (the steps detail the same total and are not added to it).
 */
export function rollup(task: Task, tasks: Task[], worked: Map<string, number>) {
  const steps = childrenOf(tasks, task.id);
  return {
    steps,
    estimate: overallForecast(task, steps),
    distributed: distributed(task, steps),
    worked: (worked.get(task.id) ?? 0) + steps.reduce((a, s) => a + (worked.get(s.id) ?? 0), 0),
  };
}

/** tasks this one depends on that are not finished yet */
export function openDependencies(task: Task, tasks: Task[], doneIds: Set<string>) {
  return task.dependsOn
    .map((id) => taskById(tasks, id))
    .filter((d): d is Task => !!d && !doneIds.has(d.statusId));
}
