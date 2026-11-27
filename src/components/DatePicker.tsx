// One date picker for "Data de trabalho" and "Prazo máx." (list cells, task details, steps):
// pick / type / clear the date, an optional time ("Hoje, 14:00", Idônea time) and, for the work
// date, how the task repeats. Opens with a single click anywhere on the trigger.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  addMonths,
  format,
  getDaysInMonth,
  parse,
  parseISO,
  startOfMonth,
  isValid,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Repeat,
  X,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import type { Recurrence, RecurrenceFreq } from "@/lib/types";
import { cn, dateTimeLabel } from "@/lib/utils";
import { describeRecurrence, holidaySet, nextOccurrence, todayISO } from "@/lib/recurrence";
import { Popover } from "./common";

export interface DateValue {
  date: string | null;
  time: string | null;
  recurrence?: Recurrence | null;
}

const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];
const WEEK_LONG = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "14", "1400", "14:00", "9h", "9h30" -> "14:00" / "09:30" (null if invalid) */
export function parseClock(text: string): string | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace("h", ":")
    .replace(/[^\d:]/g, "");
  if (!t) return null;
  let h: number, m: number;
  if (t.includes(":")) {
    const [a = "", b = ""] = t.split(":");
    h = Number(a);
    m = b ? Number(b) : 0;
  } else if (t.length <= 2) {
    h = Number(t);
    m = 0;
  } else {
    h = Number(t.slice(0, t.length - 2));
    m = Number(t.slice(-2));
  }
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "25/12/2026", "25/12/26", "25/12", "25122026" -> "2026-12-25" (null if invalid) */
export function parseDay(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const digits = t.replace(/\D/g, "");
  const year = new Date().getFullYear();
  const tries =
    t.includes("/") || t.includes("-") || t.includes(".")
      ? [t.replace(/[-.]/g, "/")]
      : digits.length === 8
        ? [`${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`]
        : digits.length === 6
          ? [`${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`]
          : digits.length === 4
            ? [`${digits.slice(0, 2)}/${digits.slice(2)}`]
            : [];
  for (const s of tries) {
    const parts = s.split("/");
    const fmt = parts.length === 2 ? "dd/MM" : parts[2]!.length === 2 ? "dd/MM/yy" : "dd/MM/yyyy";
    const d = parse(parts.length === 2 ? `${s}` : s, fmt, new Date(year, 0, 1));
    if (isValid(d)) return format(d, "yyyy-MM-dd");
  }
  return null;
}

const toBR = (iso: string | null) => (iso ? format(parseISO(iso), "dd/MM/yyyy") : "");

function RepeatEditor({
  value,
  onChange,
}: {
  value: Recurrence | null;
  onChange: (r: Recurrence | null) => void;
}) {
  const freq = value?.freq ?? "none";
  const set = (patch: Partial<Recurrence>) => value && onChange({ ...value, ...patch });
  const pick = (f: RecurrenceFreq | "none") => {
    if (f === "none") return onChange(null);
    const base: Recurrence = { freq: f, interval: value?.interval ?? 1 };
    if (f === "weekly") base.weekdays = [1];
    if (f === "monthly") base.monthly = { mode: "businessDay", n: 1 };
    onChange(base);
  };
  const unit = freq === "daily" ? "dia(s)" : freq === "weekly" ? "semana(s)" : "mês(es)";
  return (
    <div className="space-y-2.5 border-t border-line px-3 pb-3 pt-2.5 text-[12.5px]">
      <div className="flex items-center gap-2">
        <Repeat className="h-3.5 w-3.5 text-ink-3" />
        <span className="text-ink-2">Repetir</span>
        <select
          value={freq}
          onChange={(e) => pick(e.target.value as RecurrenceFreq | "none")}
          className="input ml-auto h-7 w-[150px] px-2 text-[12.5px]"
          aria-label="Frequência"
        >
          <option value="none">Não repete</option>
          <option value="daily">Diariamente</option>
          <option value="weekly">Semanalmente</option>
          <option value="monthly">Mensalmente</option>
        </select>
      </div>
      {value && (
        <>
          <label className="flex items-center gap-2 text-ink-2">
            A cada
            <input
              type="number"
              min={1}
              max={12}
              value={value.interval}
              onChange={(e) => set({ interval: Math.max(1, Number(e.target.value) || 1) })}
              className="input h-7 w-14 px-2 text-center text-[12.5px]"
              aria-label="Intervalo"
            />
            {unit}
          </label>
          {value.freq === "daily" && (
            <label className="flex items-center gap-2 text-ink-2">
              <input
                type="checkbox"
                checked={!!value.businessDaysOnly}
                onChange={(e) => set({ businessDaysOnly: e.target.checked })}
              />
              Só em dias úteis
            </label>
          )}
          {value.freq === "weekly" && (
            <div className="flex gap-1">
              {WEEK_LONG.map((d, i) => {
                const on = value.weekdays?.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const cur = value.weekdays ?? [];
                      const next = on ? cur.filter((x) => x !== i) : [...cur, i];
                      if (next.length) set({ weekdays: next.sort() });
                    }}
                    className={cn(
                      "h-7 flex-1 rounded-md border text-[11.5px]",
                      on
                        ? "border-brand-strong bg-brand-strong text-white"
                        : "border-line text-ink-2 hover:bg-hover",
                    )}
                    aria-pressed={on}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          )}
          {value.freq === "monthly" && (
            <div className="space-y-1.5 text-ink-2">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={value.monthly?.mode === "day"}
                  onChange={() => set({ monthly: { mode: "day", day: 1 } })}
                />
                No dia
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={value.monthly?.mode === "day" ? value.monthly.day : 1}
                  onChange={(e) =>
                    set({
                      monthly: {
                        mode: "day",
                        day: Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                      },
                    })
                  }
                  className="input h-7 w-14 px-2 text-center text-[12.5px]"
                  aria-label="Dia do mês"
                />
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={value.monthly?.mode === "businessDay"}
                  onChange={() => set({ monthly: { mode: "businessDay", n: 1 } })}
                />
                No
                <select
                  value={value.monthly?.mode === "businessDay" ? value.monthly.n : 1}
                  onChange={(e) =>
                    set({ monthly: { mode: "businessDay", n: Number(e.target.value) } })
                  }
                  className="input h-7 w-[92px] px-2 text-[12.5px]"
                  aria-label="Dia útil"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}º
                    </option>
                  ))}
                  <option value={-1}>último</option>
                </select>
                dia útil
              </label>
            </div>
          )}
          <p className="rounded-md bg-brand/10 px-2 py-1.5 text-[12px] text-brand">
            {describeRecurrence(value)}
          </p>
          {(value.businessDaysOnly || value.monthly?.mode === "businessDay") && (
            <p className="text-[11.5px] leading-snug text-ink-3">
              Dias úteis: segunda a sexta, sem os feriados cadastrados em Configurações → Feriados.
            </p>
          )}
          <p className="text-[11.5px] leading-snug text-ink-3">
            Ao concluir a tarefa, a próxima é criada com a nova data
            {value && " e o mesmo horário"}.
          </p>
        </>
      )}
    </div>
  );
}

export function DatePickerPanel({
  value,
  onChange,
  allowRepeat = false,
  close,
}: {
  value: DateValue;
  onChange: (v: DateValue) => void;
  allowRepeat?: boolean;
  close: () => void;
}) {
  const holidays = useStore((s) => s.holidays);
  const hol = useMemo(() => holidaySet(holidays), [holidays]);
  const holidayName = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays]);
  const today = todayISO();
  const [month, setMonth] = useState(() => startOfMonth(parseISO(value.date ?? today)));
  const [text, setText] = useState(toBR(value.date));
  const [timeOpen, setTimeOpen] = useState(!!value.time);
  const [timeText, setTimeText] = useState(value.time ?? "");
  const [repeatOpen, setRepeatOpen] = useState(!!value.recurrence);
  const [bad, setBad] = useState(false);
  useEffect(() => setText(toBR(value.date)), [value.date]);

  const commit = (patch: Partial<DateValue>) => onChange({ ...value, ...patch });
  const pickDay = (iso: string) => {
    commit({ date: iso });
    setMonth(startOfMonth(parseISO(iso)));
    // quick path: just a date -> done; with time or repetition open, keep editing
    if (!timeOpen && !repeatOpen) close();
  };
  const commitText = () => {
    if (!text.trim()) return commit({ date: null, time: null });
    const iso = parseDay(text);
    if (!iso) return setBad(true);
    setBad(false);
    commit({ date: iso });
    setMonth(startOfMonth(parseISO(iso)));
  };
  const commitTime = () => {
    if (!timeText.trim()) return commit({ time: null });
    const t = parseClock(timeText);
    if (t) {
      setTimeText(t);
      commit({ time: t, date: value.date ?? today });
    } else setTimeText(value.time ?? "");
  };

  const first = month.getDay();
  const days = getDaysInMonth(month);
  const cells: (string | null)[] = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: days }, (_, i) =>
      format(new Date(month.getFullYear(), month.getMonth(), i + 1), "yyyy-MM-dd"),
    ),
  ];

  return (
    <div className="w-[284px]">
      <div className="space-y-2 p-3 pb-2">
        <div className="relative">
          <CalendarDays className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setBad(false);
            }}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitText();
                if (parseDay(text) || !text.trim()) close();
              }
            }}
            placeholder="dd/mm/aaaa"
            className={cn("input h-8 pl-8 pr-8 text-[13px]", bad && "border-danger")}
            aria-label="Data (dd/mm/aaaa)"
          />
          {value.date && (
            <button
              type="button"
              onClick={() => {
                commit({ date: null, time: null, recurrence: null });
                setTimeText("");
              }}
              className="icon-btn absolute right-1 top-1/2 h-6 w-6 -translate-y-1/2"
              aria-label="Limpar data"
              title="Limpar data"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {bad && <p className="text-[11.5px] text-danger">Use o formato dd/mm/aaaa.</p>}
        {timeOpen && (
          <div className="relative">
            <Clock3 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
            <input
              autoFocus={!value.time}
              value={timeText}
              onChange={(e) => setTimeText(e.target.value)}
              onBlur={commitTime}
              onKeyDown={(e) => e.key === "Enter" && commitTime()}
              placeholder="Horário (ex.: 14:00)"
              className="input h-8 pl-8 pr-8 text-[13px]"
              aria-label="Horário"
            />
            <button
              type="button"
              onClick={() => {
                setTimeText("");
                setTimeOpen(false);
                commit({ time: null });
              }}
              className="icon-btn absolute right-1 top-1/2 h-6 w-6 -translate-y-1/2"
              aria-label="Remover horário"
              title="Remover horário"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="px-3">
        <div className="flex items-center justify-between pb-1">
          <button
            type="button"
            className="icon-btn h-7 w-7"
            onClick={() => setMonth((m) => addMonths(m, -1))}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-[13px] font-medium">
            {(() => {
              const label = format(month, "MMMM 'de' yyyy", { locale: ptBR });
              return label.charAt(0).toUpperCase() + label.slice(1);
            })()}
          </span>
          <button
            type="button"
            className="icon-btn h-7 w-7"
            onClick={() => setMonth((m) => addMonths(m, 1))}
            aria-label="Próximo mês"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] text-ink-3">
          {WEEK.map((d, i) => (
            <span key={i} className="py-1">
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5 text-center text-[12.5px]">
          {cells.map((iso, i) => {
            if (!iso) return <span key={`e${i}`} />;
            const d = parseISO(iso);
            const weekend = d.getDay() === 0 || d.getDay() === 6;
            const holiday = holidayName.get(iso);
            const selected = iso === value.date;
            return (
              <button
                key={iso}
                type="button"
                onClick={() => pickDay(iso)}
                title={holiday}
                className={cn(
                  "relative mx-auto grid h-8 w-8 place-items-center rounded-full tnum transition-colors",
                  selected
                    ? "bg-brand-strong font-semibold text-white"
                    : iso === today
                      ? "font-semibold text-brand ring-1 ring-inset ring-brand"
                      : weekend || holiday
                        ? "text-ink-3 hover:bg-hover"
                        : "hover:bg-hover",
                )}
                aria-label={
                  format(d, "d 'de' MMMM", { locale: ptBR }) + (holiday ? ` (${holiday})` : "")
                }
                aria-pressed={selected}
              >
                {d.getDate()}
                {holiday && !selected && (
                  <span className="absolute bottom-1 h-1 w-1 rounded-full bg-warn" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-1 flex items-center gap-1 px-2 py-2">
        <button
          type="button"
          onClick={() => {
            setTimeOpen((o) => !o);
            if (timeOpen) commit({ time: null });
          }}
          className={cn("icon-btn h-8 w-8", timeOpen && "bg-brand/15 text-brand")}
          aria-label={timeOpen ? "Remover horário" : "Adicionar horário"}
          title={timeOpen ? "Remover horário" : "Adicionar horário"}
          aria-pressed={timeOpen}
        >
          <Clock3 className="h-4 w-4" />
        </button>
        {allowRepeat && (
          <button
            type="button"
            onClick={() => setRepeatOpen((o) => !o)}
            className={cn(
              "icon-btn h-8 w-8",
              (repeatOpen || value.recurrence) && "bg-brand/15 text-brand",
            )}
            aria-label="Repetir"
            title="Repetir"
            aria-pressed={repeatOpen}
          >
            <Repeat className="h-4 w-4" />
          </button>
        )}
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => {
            commit({ date: null, time: null, recurrence: null });
            setTimeText("");
            close();
          }}
          className="btn-ghost h-8 px-2.5 text-[12.5px]"
        >
          Limpar
        </button>
        <button
          type="button"
          onClick={() => pickDay(today)}
          className="btn-ghost h-8 px-2.5 text-[12.5px] text-brand"
        >
          Hoje
        </button>
      </div>

      {allowRepeat && repeatOpen && (
        <RepeatEditor
          value={value.recurrence ?? null}
          onChange={(rule) => {
            if (!rule) return commit({ recurrence: null });
            // the task keeps the chosen date; the rule only decides the next occurrence,
            // created when this one is completed
            commit({ recurrence: rule, date: value.date ?? today });
          }}
        />
      )}
      {allowRepeat && repeatOpen && value.recurrence && value.date && (
        <p className="border-t border-line px-3 py-2 text-[12px] text-ink-3">
          Ao concluir, a próxima será criada para{" "}
          <b className="font-medium text-ink-2">
            {toBR(nextOccurrence(value.recurrence, value.date, hol))}
          </b>
          .
        </p>
      )}
    </div>
  );
}

/** The trigger: shows "Hoje, 14:00" (+ repeat icon) and opens the picker with one click. */
export function DateField({
  value,
  onChange,
  allowRepeat = false,
  variant = "cell",
  tone,
  placeholder = "Definir",
  ariaLabel,
  className,
  readOnly = false,
}: {
  value: DateValue;
  onChange: (v: DateValue) => void;
  allowRepeat?: boolean;
  variant?: "cell" | "field" | "compact";
  tone?: "today-ok" | "late" | undefined;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  readOnly?: boolean;
}) {
  const label = dateTimeLabel(value.date, value.time);
  const content: ReactNode = (
    <>
      {variant !== "cell" && <CalendarDays className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
      {tone === "late" && label && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{label || (readOnly ? "" : placeholder)}</span>
      {value.recurrence && (
        <Repeat
          className="h-3.5 w-3.5 shrink-0 text-brand"
          aria-label={describeRecurrence(value.recurrence)}
        />
      )}
    </>
  );
  const cls = cn(
    "flex min-w-0 items-center gap-1.5 text-left text-[13px]",
    variant === "cell" && "h-full w-full truncate rounded-md px-1.5 hover:bg-hover",
    variant === "cell" && !label && "text-ink-3/0 hover:text-ink-3 focus-visible:text-ink-3",
    variant === "field" && "input h-8 w-52",
    variant === "compact" && "input h-7 w-[150px] px-2 text-[12px]",
    variant !== "cell" && !label && "text-ink-3",
    tone === "today-ok" && "font-medium text-ok",
    tone === "late" && "text-danger",
    variant !== "cell" && tone === "late" && "border-danger",
    className,
  );
  if (readOnly) return <span className={cn(cls, "hover:bg-transparent")}>{content}</span>;
  return (
    <Popover
      fill={variant === "cell"}
      trigger={
        <button
          type="button"
          className={cls}
          aria-label={ariaLabel}
          title={value.recurrence ? describeRecurrence(value.recurrence) : undefined}
        >
          {content}
        </button>
      }
    >
      {(close) => (
        <DatePickerPanel
          value={value}
          onChange={onChange}
          allowRepeat={allowRepeat}
          close={close}
        />
      )}
    </Popover>
  );
}
