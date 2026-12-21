// Planned hours: the pauta (hours reserved per day), the distribution over business days and
// the references the timer is compared with.
//
// - A task without subtasks occupies its assignee's pauta with "Horas" on its work date, or
//   with each block of its distribution.
// - With subtasks, "Horas" is the overall forecast of the delivery: the steps occupy their own
//   assignees' pautas and the main task only occupies the hours of direct work (if any).
// - The first time entry of each task + tag freezes the reference for that tag; later changes
//   to Horas (the next day's pauta) never move it. A distribution keeps its original total.
import { addDays, format, parseISO } from "date-fns";
import { IDONEA_TZ, isBusinessDay, type HolidaySet } from "./recurrence";
import type { PlanDay, Task, TaskPlan } from "./types";

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/** calendar day (yyyy-MM-dd, Idônea's time zone) of an ISO moment */
export const dayOf = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: IDONEA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
const toMin = (h: number) => Math.round(h * 60);
const fromMin = (m: number) => m / 60;
const MAX_DAYS = 370;

/** business days from `start` to `end`, both included */
export function businessDaysBetween(start: string, end: string, hol: HolidaySet): string[] {
  const out: string[] = [];
  let d = parseISO(start);
  for (let i = 0; i < MAX_DAYS && ymd(d) <= end; i++, d = addDays(d, 1))
    if (isBusinessDay(d, hol)) out.push(ymd(d));
  return out;
}

/** first business day on or after `date` */
export function nextBusinessDay(date: string, hol: HolidaySet): string {
  let d = parseISO(date);
  for (let i = 0; i < MAX_DAYS && !isBusinessDay(d, hol); i++) d = addDays(d, 1);
  return ymd(d);
}

/** "Por horas por dia": a block per business day from `start` until the total is used */
export function spreadPerDay(
  total: number,
  perDay: number,
  start: string,
  hol: HolidaySet,
): PlanDay[] {
  let left = toMin(total);
  const per = toMin(perDay);
  if (left <= 0 || per <= 0) return [];
  const out: PlanDay[] = [];
  let d = parseISO(start);
  for (let i = 0; left > 0 && i < MAX_DAYS; i++, d = addDays(d, 1)) {
    if (!isBusinessDay(d, hol)) continue;
    const m = Math.min(per, left);
    out.push({ date: ymd(d), hours: fromMin(m) });
    left -= m;
  }
  return out;
}

/** "Por data de conclusão": the total split evenly (to the minute) over the business days */
export function spreadUntil(total: number, start: string, end: string, hol: HolidaySet): PlanDay[] {
  const days = businessDaysBetween(start, end, hol);
  const min = toMin(total);
  if (!days.length || min <= 0) return [];
  const base = Math.floor(min / days.length);
  const extra = min - base * days.length;
  return days
    .map((date, i) => ({ date, hours: fromMin(base + (i < extra ? 1 : 0)) }))
    .filter((d) => d.hours > 0);
}

export const sumDays = (days: PlanDay[]) => fromMin(days.reduce((a, d) => a + toMin(d.hours), 0));

/** hours per business day when the total is spread up to `end` (for the form's preview) */
export const perDayUntil = (total: number, start: string, end: string, hol: HolidaySet) =>
  spreadUntil(total, start, end, hol)[0]?.hours ?? 0;

/** hours still ahead in a plan (today included): what a replan reorganizes */
export const futureHours = (plan: TaskPlan | null | undefined, today: string) =>
  plan ? sumDays(plan.days.filter((d) => d.date >= today)) : 0;

/**
 * New plan, or a replan: blocks before today stay as they were (they already happened),
 * everything from today on is replaced by the new spread, so replanning reorganizes the same
 * load instead of adding a copy. The original total and creation date never change.
 */
export function buildPlan(
  input: { mode: TaskPlan["mode"]; total: number; start: string; perDay?: number; end?: string },
  hol: HolidaySet,
  previous: TaskPlan | null | undefined,
  nowISO: string,
  today: string = dayOf(nowISO),
): TaskPlan {
  const start = input.start < today ? today : input.start;
  const fresh =
    input.mode === "perDay"
      ? spreadPerDay(input.total, input.perDay ?? 0, start, hol)
      : spreadUntil(input.total, start, input.end ?? start, hol);
  const kept = previous ? previous.days.filter((d) => d.date < today) : [];
  const days = [...kept, ...fresh];
  return {
    mode: input.mode,
    start,
    perDay: input.mode === "perDay" ? (input.perDay ?? null) : null,
    end: input.mode === "until" ? (input.end ?? null) : null,
    originalTotal: previous ? previous.originalTotal : sumDays(days),
    createdAt: previous ? previous.createdAt : nowISO,
    replannedAt: previous ? nowISO : null,
    days,
  };
}

/**
 * The work date of a distributed task moved: the blocks still ahead keep their hours and move,
 * in order, to the business days from `newStart` on. Past blocks and the reference stay.
 */
export function shiftPlan(
  plan: TaskPlan,
  newStart: string,
  hol: HolidaySet,
  nowISO: string,
  today: string = dayOf(nowISO),
): TaskPlan {
  const kept = plan.days.filter((d) => d.date < today);
  const ahead = plan.days.filter((d) => d.date >= today);
  let d = parseISO(nextBusinessDay(newStart < today ? today : newStart, hol));
  const moved: PlanDay[] = [];
  for (let i = 0; moved.length < ahead.length && i < MAX_DAYS * 2; i++, d = addDays(d, 1))
    if (isBusinessDay(d, hol)) moved.push({ date: ymd(d), hours: ahead[moved.length]!.hours });
  const days = [...kept, ...moved];
  return {
    ...plan,
    start: moved[0]?.date ?? plan.start,
    end:
      plan.mode === "until"
        ? (moved[moved.length - 1]?.date ?? plan.end ?? null)
        : (plan.end ?? null),
    replannedAt: nowISO,
    days,
  };
}

/** block of the day, or the next one, or (when the plan is over) the last one */
export function planBlock(plan: TaskPlan, today: string): PlanDay | null {
  const days = plan.days;
  if (!days.length) return null;
  return days.find((d) => d.date >= today) ?? days[days.length - 1]!;
}

/** where the task sits on a day list: its next block when it has a distribution */
export function effectiveWorkDate(t: Task, today: string): string | null {
  if (t.plan?.days.length) return planBlock(t.plan, today)!.date;
  return t.workDate;
}

/** hours on the pauta when nothing is distributed */
export const ownPautaHours = (t: Task, hasSteps: boolean) =>
  hasSteps ? (t.directHours ?? 0) : t.estimateHours;

/** hours this task reserves on its assignee's pauta between `from` and `to` (inclusive) */
export function pautaHours(t: Task, hasSteps: boolean, from: string, to: string): number {
  if (t.plan?.days.length)
    return sumDays(t.plan.days.filter((d) => d.date >= from && d.date <= to));
  if (!t.workDate || t.workDate < from || t.workDate > to) return 0;
  return ownPautaHours(t, hasSteps);
}

/** hours still reserved from `today` on (open work, any date) */
export function pautaAhead(t: Task, hasSteps: boolean, today: string): number {
  if (t.plan?.days.length) return sumDays(t.plan.days.filter((d) => d.date >= today));
  return ownPautaHours(t, hasSteps);
}

/** reserved hours shown in the Horas column on `day` (or the next block) */
export function hoursOnDay(t: Task, hasSteps: boolean, day: string): number {
  if (t.plan?.days.length) return planBlock(t.plan, day)!.hours;
  return ownPautaHours(t, hasSteps);
}

/** keys of tag_baselines that are not a tag: "*" (whole task) and "+" (additions) */
const META = new Set(["*", "+"]);

/** the saved forecast of each tag (no meta keys) */
export const tagRefs = (t: Task): [string, number][] =>
  Object.entries(t.tagBaselines ?? {}).filter(([k]) => !META.has(k));

/**
 * Reference of a task without subtasks (or of a step) for the whole of its time entries:
 * the original total of the distribution; else the sum of the forecasts saved at the first
 * play of each tag (plus what was added later with + Acrescentar); else Horas.
 */
export function reference(t: Task): number {
  if (t.plan) return t.plan.originalTotal;
  const refs = tagRefs(t);
  if (refs.length) return refs.reduce((a, [, h]) => a + h, 0) + (t.tagBaselines?.["+"] ?? 0);
  return t.tagBaselines?.["*"] ?? t.estimateHours;
}

/**
 * Previsão geral of a delivery. With subtasks it is the main task's Horas; when that is
 * empty, the sum of what is distributed (direct work + steps).
 */
export function overallForecast(t: Task, steps: Task[]): number {
  if (!steps.length) return reference(t);
  if (t.estimateHours > 0) return t.estimateHours;
  return distributed(t, steps);
}

/** direct work + the steps' references: how much of the overall forecast is assigned */
export const distributed = (t: Task, steps: Task[]) =>
  directReference(t) + steps.reduce((a, s) => a + reference(s), 0);

/** reference of the direct work on a main task with subtasks */
export const directReference = (t: Task) => (t.plan ? t.plan.originalTotal : (t.directHours ?? 0));

/** what the first time entry with a tag freezes as that tag's reference */
export function baselineFor(t: Task, hasSteps: boolean, entryDay: string): number {
  if (hasSteps) return t.directHours ?? 0;
  if (t.plan?.days.length) {
    // a step's plan is compared as a whole; a whole task's plan never hands its total to
    // the first tag, only the block reserved for that day
    if (t.parentId) return t.plan.originalTotal;
    return planBlock(t.plan, entryDay)!.hours;
  }
  return t.estimateHours;
}

/** the task's references after an entry with these tags (null when nothing changes) */
export function freezeBaselines(
  t: Task,
  hasSteps: boolean,
  tagIds: string[],
  entryDay: string,
): Record<string, number> | null {
  const cur = t.tagBaselines ?? {};
  const next = { ...cur };
  const ref = baselineFor(t, hasSteps, entryDay);
  for (const k of tagIds.length ? tagIds : ["_"]) if (!(k in next)) next[k] = ref;
  if (!hasSteps && !("*" in next)) next["*"] = t.plan ? t.plan.originalTotal : t.estimateHours;
  return Object.keys(next).length === Object.keys(cur).length ? null : next;
}
