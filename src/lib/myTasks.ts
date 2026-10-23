import type { MyPlacement, MySection, Task } from "./types";

export const DEFAULT_MY_SECTIONS = ["Recém atribuídas", "Hoje", "Próxima semana", "Mais tarde"];

/**
 * Lays out someone's tasks in their personal sections. Tasks they never placed land in
 * the inbox section ("Recém atribuídas") — a fixed section, not "whichever comes first",
 * so reordering sections never moves a task.
 */
export function layoutMyTasks(
  tasks: Task[],
  sections: MySection[],
  placements: MyPlacement[],
  userId: string,
): { section: MySection; tasks: Task[] }[] {
  const mine = [...sections].filter((s) => s.userId === userId).sort((a, b) => a.order - b.order);
  if (!mine.length) return [];
  const sectionIds = new Set(mine.map((s) => s.id));
  const place = new Map(
    placements
      .filter((p) => p.userId === userId && sectionIds.has(p.sectionId))
      .map((p) => [p.taskId, p]),
  );
  const inbox = (
    mine.find((s) => s.inbox) ?? [...mine].sort((a, b) => a.id.localeCompare(b.id))[0]!
  ).id;
  const bySection = new Map<string, Task[]>(mine.map((s) => [s.id, []]));
  tasks.forEach((t) => bySection.get(place.get(t.id)?.sectionId ?? inbox)!.push(t));

  const rank = (t: Task) => place.get(t.id)?.order ?? Number.MAX_SAFE_INTEGER;
  return mine.map((section) => ({
    section,
    tasks: bySection
      .get(section.id)!
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (a.workDate ?? "9999").localeCompare(b.workDate ?? "9999") ||
          a.name.localeCompare(b.name),
      ),
  }));
}
