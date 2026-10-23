import type { Client, Task } from "./types";

/** Steps of a delivery, in their own order. */
export const childrenOf = (tasks: Task[], parentId: string) =>
  tasks.filter((t) => t.parentId === parentId).sort((a, b) => a.order - b.order);

/**
 * "SEO · Site institucional · Vitta Saúde" — used wherever a task must be told apart
 * from similarly named ones (timer search, pauta, reports).
 */
export function taskPath(task: Task, tasks: Task[], clients: Client[], withClient = true) {
  const parent = task.parentId ? tasks.find((t) => t.id === task.parentId) : undefined;
  const client = withClient ? clients.find((c) => c.id === task.clientId)?.name : undefined;
  return [task.name, parent?.name, client].filter(Boolean).join(" · ");
}

/**
 * Totals for a delivery: its own estimate/hours plus every step's. Each time entry belongs
 * to exactly one task, so summing this way never counts an entry twice.
 */
export function rollup(task: Task, tasks: Task[], worked: Map<string, number>) {
  const steps = childrenOf(tasks, task.id);
  return {
    steps,
    estimate: task.estimateHours + steps.reduce((a, s) => a + s.estimateHours, 0),
    worked: (worked.get(task.id) ?? 0) + steps.reduce((a, s) => a + (worked.get(s.id) ?? 0), 0),
  };
}
