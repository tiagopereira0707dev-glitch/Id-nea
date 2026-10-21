import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
  addMonths,
  addYears,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subWeeks,
  subYears,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Popover } from "./common";

export interface DateRange {
  from: Date;
  to: Date; // inclusive day
}

const week = (d: Date) => ({
  from: startOfWeek(d, { weekStartsOn: 1 }),
  to: endOfWeek(d, { weekStartsOn: 1 }),
});

export const RANGE_PRESETS: { label: string; get: () => DateRange }[] = [
  { label: "Hoje", get: () => ({ from: startOfDay(new Date()), to: startOfDay(new Date()) }) },
  {
    label: "Ontem",
    get: () => ({
      from: subDays(startOfDay(new Date()), 1),
      to: subDays(startOfDay(new Date()), 1),
    }),
  },
  { label: "Esta semana", get: () => week(new Date()) },
  { label: "Semana anterior", get: () => week(subWeeks(new Date(), 1)) },
  {
    label: "Últimas duas semanas",
    get: () => ({ from: week(subWeeks(new Date(), 1)).from, to: week(new Date()).to }),
  },
  {
    label: "Este mês",
    get: () => ({ from: startOfMonth(new Date()), to: endOfMonth(new Date()) }),
  },
  {
    label: "Último mês",
    get: () => ({
      from: startOfMonth(subMonths(new Date(), 1)),
      to: endOfMonth(subMonths(new Date(), 1)),
    }),
  },
  { label: "Este ano", get: () => ({ from: startOfYear(new Date()), to: endOfYear(new Date()) }) },
  {
    label: "Ano passado",
    get: () => ({
      from: startOfYear(subYears(new Date(), 1)),
      to: endOfYear(subYears(new Date(), 1)),
    }),
  },
];

const sameRange = (a: DateRange, b: DateRange) =>
  isSameDay(a.from, b.from) && isSameDay(a.to, b.to);

/** Moves a range by its own length: whole months/years stay whole, weeks move by 7 days. */
export function shiftRange(r: DateRange, dir: -1 | 1): DateRange {
  const isWholeYear = isSameDay(r.from, startOfYear(r.from)) && isSameDay(r.to, endOfYear(r.from));
  if (isWholeYear) return { from: addYears(r.from, dir), to: endOfYear(addYears(r.from, dir)) };
  const isWholeMonth =
    isSameDay(r.from, startOfMonth(r.from)) && isSameDay(r.to, endOfMonth(r.from));
  if (isWholeMonth) {
    const m = addMonths(r.from, dir);
    return { from: startOfMonth(m), to: endOfMonth(m) };
  }
  const days = differenceInCalendarDays(r.to, r.from) + 1;
  return { from: addDays(r.from, dir * days), to: addDays(r.to, dir * days) };
}

function Month({
  month,
  range,
  pending,
  hover,
  onPick,
  onHover,
}: {
  month: Date;
  range: DateRange;
  pending: Date | null;
  hover: Date | null;
  onPick: (d: Date) => void;
  onHover: (d: Date | null) => void;
}) {
  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });
  // while choosing the end date, preview the range under the cursor
  const lo = pending ? (hover && hover < pending ? hover : pending) : range.from;
  const hi = pending ? (hover && hover > pending ? hover : pending) : range.to;
  return (
    <div className="w-[238px]">
      <div className="mb-2 text-center text-[13px] font-semibold capitalize">
        {format(month, "MMM yyyy", { locale: ptBR })}
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-ink-3">
        {["2ª", "3ª", "4ª", "5ª", "6ª", "Sá", "Do"].map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7" onMouseLeave={() => onHover(null)}>
        {days.map((d) => {
          const out = !isSameMonth(d, month);
          const edge = isSameDay(d, lo) || isSameDay(d, hi);
          const inside = d > lo && d < hi;
          return (
            <button
              key={d.toISOString()}
              onClick={() => onPick(d)}
              onMouseEnter={() => onHover(d)}
              className={cn(
                "h-8 text-[12.5px] tnum transition-colors",
                out ? "text-ink-3/50" : "text-ink",
                inside && "bg-brand/15",
                edge && "rounded-md bg-brand-strong font-semibold text-white",
                !edge && "hover:rounded-md hover:bg-hover",
                isToday(d) && !edge && "font-bold text-brand",
              )}
            >
              {format(d, "d")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Clockify-style period picker: shortcuts, two-month calendar and previous/next arrows. */
export function DateRangePicker({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
}) {
  const [view, setView] = useState(() => startOfMonth(value.from));
  const [pending, setPending] = useState<Date | null>(null);
  const [hover, setHover] = useState<Date | null>(null);
  const label = `${format(value.from, "dd/MM/yyyy")} – ${format(value.to, "dd/MM/yyyy")}`;
  const preset = RANGE_PRESETS.find((p) => sameRange(p.get(), value))?.label;

  return (
    <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-line bg-raised">
      <Popover
        trigger={
          <button
            className="flex h-9 items-center gap-2 px-3 text-[13px] hover:bg-hover"
            title="Escolher período"
          >
            <CalendarDays className="h-4 w-4 text-ink-3" />
            <span className="tnum">{label}</span>
            {preset && <span className="hidden text-ink-3 sm:inline">· {preset}</span>}
          </button>
        }
      >
        {(close) => (
          <div className="flex flex-col sm:flex-row">
            <div className="flex flex-row flex-wrap gap-0.5 border-b border-line p-1.5 sm:w-44 sm:flex-col sm:border-b-0 sm:border-r">
              {RANGE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => {
                    const r = p.get();
                    onChange(r);
                    setView(startOfMonth(r.from));
                    setPending(null);
                    close();
                  }}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-left text-[13px]",
                    preset === p.label ? "bg-brand-strong text-white" : "hover:bg-hover",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="p-3">
              <div className="relative flex gap-5">
                <button
                  className="icon-btn absolute -top-1 left-0 h-7 w-7"
                  onClick={() => setView((v) => subMonths(v, 1))}
                  aria-label="Mês anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  className="icon-btn absolute -top-1 right-0 h-7 w-7"
                  onClick={() => setView((v) => addMonths(v, 1))}
                  aria-label="Próximo mês"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                {[view, addMonths(view, 1)].map((m, i) => (
                  <div key={m.toISOString()} className={cn(i === 1 && "hidden md:block")}>
                    <Month
                      month={m}
                      range={value}
                      pending={pending}
                      hover={hover}
                      onHover={setHover}
                      onPick={(d) => {
                        if (!pending) return setPending(d);
                        const [from, to] = d < pending ? [d, pending] : [pending, d];
                        onChange({ from, to });
                        setPending(null);
                        close();
                      }}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11.5px] text-ink-3">
                {pending
                  ? "Agora escolha a data final."
                  : "Clique na data inicial e depois na final."}
              </p>
            </div>
          </div>
        )}
      </Popover>
      <button
        className="grid w-9 place-items-center border-l border-line text-ink-2 hover:bg-hover hover:text-ink"
        onClick={() => onChange(shiftRange(value, -1))}
        aria-label="Período anterior"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        className="grid w-9 place-items-center border-l border-line text-ink-2 hover:bg-hover hover:text-ink"
        onClick={() => onChange(shiftRange(value, 1))}
        aria-label="Próximo período"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
