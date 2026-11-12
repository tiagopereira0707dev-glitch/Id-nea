import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, isSameDay, parseISO, differenceInCalendarDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { TimeEntry, User } from "./types";
import { todayISO } from "./recurrence";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** UUID v4 — ids are generated client-side so optimistic updates match the database rows. */
export const uid = () => crypto.randomUUID();

export const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");

/** seconds -> "01:05:09" */
export const fmtClock = (secs: number) => {
  // round away float noise first (20399.9999 s must read 05:40:00, not 05:39:59)
  const s = Math.max(0, Math.floor(Math.round(secs * 1000) / 1000));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return [h, m, r].map((x) => String(x).padStart(2, "0")).join(":");
};

/** hours -> "1 h 30 min", "30 min", "1 h" (no decimal hours anywhere) */
export const fmtHM = (hours: number) => {
  const sign = hours < 0 ? "−" : "";
  const mins = Math.round(Math.abs(hours) * 60);
  if (!mins) return hours ? `${sign}< 1 min` : "0 min";
  const h = Math.floor(mins / 60),
    m = mins % 60;
  if (!h) return `${sign}${m} min`;
  return m ? `${sign}${h} h ${m} min` : `${sign}${h} h`;
};

/** whole seconds since epoch — the times on screen show whole seconds, so durations use them too */
const wholeSec = (ms: number) => Math.floor(ms / 1000);

/**
 * Duration of an entry in whole seconds, always equal to "end − start" as displayed
 * (09:15:46 → 09:16:18 = 32 s, whatever the milliseconds were).
 */
export const entrySeconds = (e: TimeEntry, now = new Date()) => {
  const start = wholeSec(parseISO(e.start).getTime());
  if (e.end) return wholeSec(parseISO(e.end).getTime()) - start;
  // `now` comes from a ticking clock and can be older than a timer started a moment ago;
  // a running entry is never negative, or starting it would pull the totals back
  return Math.max(0, wholeSec(Math.max(now.getTime(), Date.now())) - start);
};

export const entryHours = (e: TimeEntry, now = new Date()) => entrySeconds(e, now) / 3600;

/** Asana-style relative day label on Idônea's calendar: "Hoje", "Amanhã", "Segunda-feira", "4 nov" */
export const dayLabel = (iso: string | null) => {
  if (!iso) return "";
  const d = parseISO(iso);
  const diff = differenceInCalendarDays(d, parseISO(todayISO()));
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Amanhã";
  if (diff === -1) return "Ontem";
  if (diff > 0 && diff < 7) {
    const w = format(d, "EEEE", { locale: ptBR });
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return format(d, "d MMM", { locale: ptBR }).replace(".", "");
};

/** "Hoje, 14:00" when a time is set, otherwise just the day */
export const dateTimeLabel = (iso: string | null, time?: string | null) => {
  const day = dayLabel(iso);
  return day && time ? `${day}, ${time}` : day;
};

export const isOverdue = (iso: string | null) =>
  !!iso && differenceInCalendarDays(parseISO(iso), parseISO(todayISO())) < 0;

/**
 * Edit rule agreed with the client: members may edit their own entries only on the
 * same day they were recorded; afterwards only admins can change them (and every
 * change is logged with before/after).
 */
export const canEditEntry = (e: TimeEntry, user: User) =>
  user.role === "admin" || (e.userId === user.id && isSameDay(parseISO(e.start), new Date()));

export const fmtDate = (iso: string, pattern = "d MMM yyyy") =>
  format(parseISO(iso), pattern, { locale: ptBR });

/** readable text color for a colored chip background */
export const chipStyle = (hex: string) => ({
  backgroundColor: `${hex}26`,
  color: hex,
  boxShadow: `inset 0 0 0 1px ${hex}40`,
});
