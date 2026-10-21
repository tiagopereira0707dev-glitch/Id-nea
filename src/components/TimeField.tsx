import { useState } from "react";
import { format, parseISO, set as setTime } from "date-fns";
import { cn } from "@/lib/utils";

export const hhmm = (iso: string) => format(parseISO(iso), "HH:mm");
export const withTime = (iso: string, hm: string) => {
  const [h = 0, m = 0] = hm.split(":").map(Number);
  return setTime(parseISO(iso), { hours: h, minutes: m, seconds: 0 }).toISOString();
};

/** 24h "HH:mm" field — native time inputs follow the OS locale and may show AM/PM. Accepts "930", "9:30", "09h30". */
export function TimeField({
  value,
  onCommit,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const digits = draft.replace(/\D/g, "");
    const d = (digits.length <= 2 ? digits.padStart(2, "0") + "00" : digits.slice(-4)).padStart(
      4,
      "0",
    );
    const h = Number(d.slice(0, 2)),
      m = Number(d.slice(2));
    const v = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    if (h < 24 && m < 60 && v !== value) onCommit(v);
    setDraft(null);
  };
  return (
    <input
      value={draft ?? value}
      onFocus={(e) => {
        setDraft(value);
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      inputMode="numeric"
      className={cn(
        "w-[52px] rounded-md bg-transparent px-1 py-1 text-center tnum outline-none hover:bg-hover focus:bg-raised focus:ring-1 focus:ring-brand",
        className,
      )}
    />
  );
}
