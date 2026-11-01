import { useRef, useState } from "react";
import { cn, fmtHM } from "@/lib/utils";

/**
 * Estimate in hours and minutes ("1 h 30 min") — no decimals to convert. Click to edit two
 * small fields, hours and minutes; minutes over 59 roll into hours (90 min → 1 h 30 min).
 */
export function HoursInput({
  value,
  onChange,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  className?: string;
}) {
  const total = Math.round(value * 60);
  const [draft, setDraft] = useState<{ h: string; m: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const open = () => {
    setDraft({ h: String(Math.floor(total / 60)), m: String(total % 60) });
    requestAnimationFrame(() => box.current?.querySelector("input")?.select());
  };
  const commit = () => {
    if (!draft) return;
    const h = Number(draft.h.replace(/\D/g, "") || 0);
    const m = Number(draft.m.replace(/\D/g, "") || 0);
    const mins = h * 60 + m;
    if (mins !== total) onChange(mins / 60);
    setDraft(null);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setDraft(null);
  };
  const field =
    "w-10 rounded-md border border-line bg-surface px-1 py-0.5 text-right tnum outline-none focus:border-brand";

  return (
    <div className={cn("relative", className ?? "w-full text-right")}>
      <button
        type="button"
        onClick={open}
        className={cn(
          "w-full truncate rounded px-1 tnum hover:bg-hover",
          className ? "text-inherit" : "text-right text-[13px]",
          !total && "text-ink-3",
        )}
        aria-label="Horas estimadas"
        title="Clique para informar horas e minutos"
      >
        {total ? fmtHM(value) : "—"}
      </button>
      {draft && (
        <div
          ref={box}
          className="absolute right-0 top-1/2 z-30 flex -translate-y-1/2 items-center gap-1 rounded-lg border border-line bg-raised p-1 text-[13px] shadow-lg"
          onBlur={(e) => !box.current?.contains(e.relatedTarget as Node | null) && commit()}
        >
          <input
            inputMode="numeric"
            aria-label="Horas"
            value={draft.h}
            onChange={(e) => setDraft({ ...draft, h: e.target.value })}
            onKeyDown={keys}
            onFocus={(e) => e.target.select()}
            className={field}
          />
          <span className="text-ink-3">h</span>
          <input
            inputMode="numeric"
            aria-label="Minutos"
            value={draft.m}
            onChange={(e) => setDraft({ ...draft, m: e.target.value })}
            onKeyDown={keys}
            onFocus={(e) => e.target.select()}
            className={field}
          />
          <span className="pr-1 text-ink-3">min</span>
        </div>
      )}
    </div>
  );
}
