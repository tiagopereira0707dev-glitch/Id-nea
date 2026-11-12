// Task recurrence and business days. Dates are "yyyy-MM-dd" strings on Idônea's calendar
// (America/Sao_Paulo); weekends and the registered holidays are not business days.
import {
  addDays,
  addMonths,
  differenceInCalendarWeeks,
  format,
  getDaysInMonth,
  parseISO,
  startOfMonth,
} from "date-fns";
import type { Holiday, Recurrence } from "./types";

export const IDONEA_TZ = "America/Sao_Paulo";

/** today on Idônea's calendar, whatever the device time zone */
export const todayISO = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: IDONEA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export type HolidaySet = Set<string>;
export const holidaySet = (list: Holiday[]): HolidaySet => new Set(list.map((h) => h.date));

export const isBusinessDay = (d: Date, hol: HolidaySet) =>
  d.getDay() !== 0 && d.getDay() !== 6 && !hol.has(ymd(d));

/** Nth business day of a month (n = -1: the last one) */
export function nthBusinessDay(year: number, month: number, n: number, hol: HolidaySet): Date {
  const first = new Date(year, month, 1);
  const days = getDaysInMonth(first);
  const list: Date[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(first, i);
    if (isBusinessDay(d, hol)) list.push(d);
  }
  if (!list.length) return first;
  if (n < 0) return list[list.length - 1]!;
  return list[Math.min(n, list.length) - 1]!;
}

const monthlyDate = (rule: Recurrence, monthStart: Date, hol: HolidaySet) => {
  const m = rule.monthly ?? { mode: "day" as const, day: 1 };
  if (m.mode === "businessDay")
    return nthBusinessDay(monthStart.getFullYear(), monthStart.getMonth(), m.n, hol);
  return new Date(
    monthStart.getFullYear(),
    monthStart.getMonth(),
    Math.min(m.day, getDaysInMonth(monthStart)),
  );
};

/** first date after `fromISO` that matches the rule */
export function nextOccurrence(rule: Recurrence, fromISO: string, hol: HolidaySet): string {
  const from = parseISO(fromISO);
  const every = Math.max(1, Math.floor(rule.interval || 1));
  if (rule.freq === "daily") {
    if (!rule.businessDaysOnly) return ymd(addDays(from, every));
    let d = from;
    for (let k = 0; k < every;) {
      d = addDays(d, 1);
      if (isBusinessDay(d, hol)) k++;
    }
    return ymd(d);
  }
  if (rule.freq === "weekly") {
    const days = rule.weekdays?.length ? rule.weekdays : [from.getDay()];
    for (let i = 1; i <= 7 * every + 7; i++) {
      const d = addDays(from, i);
      const week = differenceInCalendarWeeks(d, from);
      if (week % every === 0 && days.includes(d.getDay())) return ymd(d);
    }
    return ymd(addDays(from, 7 * every));
  }
  // monthly: this month's date if it is still ahead, otherwise N months later
  const here = monthlyDate(rule, startOfMonth(from), hol);
  if (here > from) return ymd(here);
  return ymd(monthlyDate(rule, addMonths(startOfMonth(from), every), hol));
}

/** first date on or after `fromISO` that matches the rule (used when the rule is chosen) */
export function alignStart(rule: Recurrence, fromISO: string, hol: HolidaySet): string {
  return nextOccurrence(rule, ymd(addDays(parseISO(fromISO), -1)), hol);
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const ORDINAL = (n: number) => (n < 0 ? "último" : `${n}º`);

/** "Todo mês no 2º dia útil", "A cada 2 semanas: seg, qua" */
export function describeRecurrence(rule: Recurrence): string {
  const every = Math.max(1, rule.interval || 1);
  if (rule.freq === "daily") {
    const base = every === 1 ? "Todo dia" : `A cada ${every} dias`;
    return rule.businessDaysOnly ? `${base} útil` : base;
  }
  if (rule.freq === "weekly") {
    const base = every === 1 ? "Toda semana" : `A cada ${every} semanas`;
    const days = (rule.weekdays ?? [])
      .slice()
      .sort()
      .map((d) => WEEKDAYS[d]);
    return days.length ? `${base}: ${days.join(", ")}` : base;
  }
  const base = every === 1 ? "Todo mês" : `A cada ${every} meses`;
  const m = rule.monthly;
  if (m?.mode === "businessDay") return `${base} no ${ORDINAL(m.n)} dia útil`;
  return `${base} no dia ${m?.day ?? 1}`;
}

// ---------------------------------------------------------------------------
// National holidays (Brazil) — offered as a one-click fill in Configurações → Feriados
// ---------------------------------------------------------------------------

/** Easter Sunday (Meeus/Jones/Butcher) */
function easter(year: number) {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    month = Math.floor((h + l - 7 * m + 114) / 31),
    day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

export function nationalHolidays(year: number): Holiday[] {
  const e = easter(year);
  const fixed: [string, string][] = [
    ["01-01", "Confraternização Universal"],
    ["04-21", "Tiradentes"],
    ["05-01", "Dia do Trabalho"],
    ["09-07", "Independência do Brasil"],
    ["10-12", "Nossa Senhora Aparecida"],
    ["11-02", "Finados"],
    ["11-15", "Proclamação da República"],
    ["11-20", "Dia da Consciência Negra"],
    ["12-25", "Natal"],
  ];
  return [
    ...fixed.map(([md, name]) => ({ date: `${year}-${md}`, name })),
    { date: ymd(addDays(e, -48)), name: "Carnaval (ponto facultativo)" },
    { date: ymd(addDays(e, -47)), name: "Carnaval (ponto facultativo)" },
    { date: ymd(addDays(e, -2)), name: "Sexta-feira Santa" },
    { date: ymd(addDays(e, 60)), name: "Corpus Christi (ponto facultativo)" },
  ].sort((a, b) => a.date.localeCompare(b.date));
}
