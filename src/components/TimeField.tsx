import { useState } from "react";
import { format, parseISO, set as setTime } from "date-fns";
import { cn } from "@/lib/utils";

/** "HH:mm:ss" — entries keep their seconds, so the fields show them too */
export const hms = (iso: string) => format(parseISO(iso), "HH:mm:ss");
export const withTime = (iso: string, time: string) => {
  // same time as before: keep the original instant (milliseconds included)
  if (hms(iso) === time) return iso;
  const [h = 0, m = 0, s = 0] = time.split(":").map(Number);
  return setTime(parseISO(iso), {
    hours: h,
    minutes: m,
    seconds: s,
    milliseconds: 0,
  }).toISOString();
};

/** "930" -> 09:30:00, "9:30" -> 09:30:00, "09h30" -> 09:30:00, "93015" / "9:30:15" -> 09:30:15 */
export const parseTime = (text: string): string | null => {
  const parts = text
    .trim()
    .split(/[^\d]+/)
    .filter(Boolean);
  let h: number, m: number, s: number;
  if (parts.length > 1) {
    [h = 0, m = 0, s = 0] = parts.map(Number);
  } else {
    const d = parts[0] ?? "";
    if (!d || d.length > 6) return null;
    if (d.length <= 2) [h, m, s] = [Number(d), 0, 0];
    else if (d.length <= 4) [h, m, s] = [Number(d.slice(0, -2)), Number(d.slice(-2)), 0];
    else [h, m, s] = [Number(d.slice(0, -4)), Number(d.slice(-4, -2)), Number(d.slice(-2))];
  }
  if (h > 23 || m > 59 || s > 59) return null;
  return [h, m, s].map((x) => String(x).padStart(2, "0")).join(":");
};

/** 24h "HH:mm:ss" field — native time inputs follow the OS locale and may show AM/PM. Seconds are optional when typing. */
export function TimeField({
  value,
  onCommit,
  className,
  ariaLabel,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = parseTime(draft);
    if (v && v !== value) onCommit(v);
    setDraft(null);
  };
  return (
    <input
      value={draft ?? value}
      aria-label={ariaLabel}
      onFocus={(e) => {
        setDraft(value);
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      inputMode="numeric"
      className={cn(
        "w-[68px] rounded-md bg-transparent px-1 py-1 text-center tnum outline-none hover:bg-hover focus:bg-raised focus:ring-1 focus:ring-brand",
        className,
      )}
    />
  );
}
