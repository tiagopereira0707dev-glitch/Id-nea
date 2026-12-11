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
  title = "Clique para informar horas e minutos",
}: {
  value: number;
  onChange: (v: number) => void;
  className?: string;
  title?: string;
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
    // only whole non-negative numbers; anything else ("-5", "1,5") keeps the current value
    if (!/^\s*\d*\s*$/.test(draft.h) || !/^\s*\d*\s*$/.test(draft.m)) {
      setDraft(null);
      return;
    }
    const h = Number(draft.h.trim() || 0);
    const m = Number(draft.m.trim() || 0);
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
        title={title}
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

/**
 * "Acrescentar estimativa": adds time for a new stage (review, change…) on top of what
 * was already estimated. Editing the value itself stays a correction.
 */
export function AddEstimate({
  current,
  onAdd,
}: {
  current: number;
  onAdd: (extra: number, note: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [h, setH] = useState("0");
  const [m, setM] = useState("");
  const [note, setNote] = useState("");
  const box = useRef<HTMLDivElement>(null);
  // only whole positive numbers: "-5" is refused, never read as 5 (lowering is "corrigir")
  const bad = !/^\s*\d*\s*$/.test(h) || !/^\s*\d*\s*$/.test(m);
  const mins = bad ? 0 : Number(h.trim() || 0) * 60 + Number(m.trim() || 0);

  const show = () => {
    setH("0");
    setM("");
    setNote("");
    setOpen(true);
    requestAnimationFrame(() => box.current?.querySelectorAll("input")[1]?.focus());
  };
  const save = () => {
    if (bad || mins <= 0) return;
    onAdd(mins / 60, note.trim());
    setOpen(false);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") save();
    if (e.key === "Escape") setOpen(false);
  };
  const field =
    "w-10 rounded-md border border-line bg-surface px-1 py-0.5 text-right tnum outline-none focus:border-brand";

  return (
    <div className="relative">
      <button
        type="button"
        onClick={show}
        className="chip text-ink-3 hover:bg-hover hover:text-ink"
        title="Somar o tempo de uma nova etapa (revisão, alteração) à estimativa atual"
      >
        + Acrescentar
      </button>
      {open && (
        <div
          ref={box}
          className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-lg border border-line bg-raised p-2.5 text-[13px] shadow-lg"
          onBlur={(e) => !box.current?.contains(e.relatedTarget as Node | null) && setOpen(false)}
        >
          <div className="flex items-center gap-1">
            <input
              inputMode="numeric"
              aria-label="Horas a acrescentar"
              value={h}
              onChange={(e) => setH(e.target.value)}
              onKeyDown={keys}
              onFocus={(e) => e.target.select()}
              className={field}
            />
            <span className="text-ink-3">h</span>
            <input
              inputMode="numeric"
              aria-label="Minutos a acrescentar"
              value={m}
              onChange={(e) => setM(e.target.value)}
              onKeyDown={keys}
              onFocus={(e) => e.target.select()}
              className={field}
            />
            <span className="text-ink-3">min</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {["Revisão", "Alteração"].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setNote(note === r ? "" : r)}
                className={cn("chip", note === r ? "bg-brand text-white" : "hover:bg-hover")}
              >
                {r}
              </button>
            ))}
          </div>
          <input
            aria-label="Motivo"
            placeholder="Motivo (opcional)"
            value={note}
            maxLength={60}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={keys}
            className="input h-7 w-full"
          />
          <div className="flex items-center justify-between gap-2">
            <span className={cn("text-[12px] tnum", bad ? "text-danger" : "text-ink-3")}>
              {bad
                ? "Use só números positivos. Para diminuir, clique no valor e corrija."
                : mins > 0
                  ? `Total passa a ${fmtHM(current + mins / 60)}`
                  : "Informe o tempo"}
            </span>
            <button
              type="button"
              onClick={save}
              disabled={mins <= 0}
              className="btn-primary h-7 px-2.5 text-[12px] disabled:opacity-50"
            >
              Acrescentar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
