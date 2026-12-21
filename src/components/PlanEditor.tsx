import { useMemo, useState } from "react";
import { CalendarRange, RotateCcw, Trash2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useStore } from "@/store/useStore";
import type { Task, TaskPlan } from "@/lib/types";
import { cn, fmtHM } from "@/lib/utils";
import { holidaySet, todayISO } from "@/lib/recurrence";
import {
  buildPlan,
  futureHours,
  nextBusinessDay,
  ownPautaHours,
  spreadPerDay,
  spreadUntil,
  sumDays,
} from "@/lib/planning";
import { Segmented } from "./common";
import { HoursInput } from "./HoursInput";

const dm = (d: string) => format(parseISO(d), "dd/MM");
const weekday = (d: string) => format(parseISO(d), "EEE, dd/MM", { locale: ptBR });

/**
 * "Distribuir em dias úteis": by hours per day (the end date is computed) or by end date
 * (the hours per day are computed). Replanning reorganizes the blocks from today on;
 * the original total stays as the reference.
 */
export function PlanEditor({
  task,
  hasSteps,
  readOnly,
}: {
  task: Task;
  hasSteps: boolean;
  readOnly?: boolean;
}) {
  const holidays = useStore((s) => s.holidays);
  const setPlan = useStore((s) => s.setPlan);
  const hol = useMemo(() => holidaySet(holidays), [holidays]);
  const plan = task.plan ?? null;
  const today = todayISO();
  const [form, setForm] = useState<null | {
    mode: TaskPlan["mode"];
    total: number;
    start: string;
    perDay: number;
    end: string;
  }>(null);

  const openForm = () => {
    const start = nextBusinessDay(
      plan ? today : task.workDate && task.workDate > today ? task.workDate : today,
      hol,
    );
    // a replan reorganizes what is still ahead (today included), wherever it starts now
    const total = plan ? futureHours(plan, today) : ownPautaHours(task, hasSteps);
    setForm({
      mode: plan?.mode ?? "perDay",
      total,
      start,
      perDay: plan?.perDay ?? Math.min(2, total || 2),
      end: plan?.end && plan.end >= start ? plan.end : start,
    });
  };

  const ahead = futureHours(plan, today);
  const preview = form
    ? form.mode === "perDay"
      ? spreadPerDay(form.total, form.perDay, form.start, hol)
      : spreadUntil(form.total, form.start, form.end, hol)
    : [];

  const save = () => {
    if (!form || !preview.length) return;
    setPlan(
      task.id,
      buildPlan(
        {
          mode: form.mode,
          total: form.total,
          start: form.start,
          perDay: form.perDay,
          end: form.end,
        },
        hol,
        plan,
        new Date().toISOString(),
      ),
    );
    setForm(null);
  };

  if (form)
    return (
      <div className="space-y-3 rounded-xl border border-line bg-raised p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={form.mode}
            onChange={(mode) => setForm({ ...form, mode })}
            options={[
              { value: "perDay", label: "Horas por dia" },
              { value: "until", label: "Data de conclusão" },
            ]}
          />
        </div>
        <div className="grid grid-cols-[150px_1fr] items-center gap-x-3 gap-y-2 text-[13px]">
          <span className="text-ink-3">{plan ? "Horas a replanejar" : "Horas a distribuir"}</span>
          <HoursInput
            value={form.total}
            onChange={(total) => setForm({ ...form, total })}
            className="input h-8 w-28 text-left"
          />
          <span className="text-ink-3">{plan ? "Replanejar a partir de" : "Data inicial"}</span>
          <input
            type="date"
            className="input h-8 w-40"
            value={form.start}
            min={today}
            onChange={(e) => e.target.value && setForm({ ...form, start: e.target.value })}
            aria-label="Data inicial"
          />
          {form.mode === "perDay" ? (
            <>
              <span className="text-ink-3">Horas por dia útil</span>
              <HoursInput
                value={form.perDay}
                onChange={(perDay) => setForm({ ...form, perDay })}
                className="input h-8 w-28 text-left"
              />
            </>
          ) : (
            <>
              <span className="text-ink-3">Concluir até</span>
              <input
                type="date"
                className="input h-8 w-40"
                value={form.end}
                min={form.start}
                onChange={(e) => e.target.value && setForm({ ...form, end: e.target.value })}
                aria-label="Data de conclusão"
              />
            </>
          )}
        </div>
        <p className="text-[12.5px] text-ink-2">
          {!preview.length
            ? "Informe as horas e as datas para calcular a distribuição."
            : form.mode === "perDay"
              ? `Previsão de término: ${weekday(preview[preview.length - 1]!.date)} · ${preview.length} dia(s) útil(eis)`
              : `${fmtHM(preview[0]!.hours)} por dia útil · ${preview.length} dia(s) útil(eis)`}
        </p>
        {preview.length > 0 && <DayChips days={preview} today={today} />}
        {plan && (
          <p className="text-[12px] text-ink-3">
            Reorganiza as {fmtHM(ahead)} que ainda estão pela frente. Os dias antes de hoje ficam
            como estavam e a referência original ({fmtHM(plan.originalTotal)}) não muda.
          </p>
        )}
        {plan && Math.abs(form.total - ahead) > 1 / 120 && (
          <p className="text-[12px] font-medium text-warn">
            Atenção: o planejado a partir de hoje passa de {fmtHM(ahead)} para {fmtHM(form.total)}.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost h-8" onClick={() => setForm(null)}>
            Cancelar
          </button>
          <button className="btn-primary h-8" disabled={!preview.length} onClick={save}>
            {plan ? "Replanejar" : "Distribuir"}
          </button>
        </div>
      </div>
    );

  if (!plan)
    return readOnly ? (
      <span className="text-[13px] text-ink-3">Sem distribuição</span>
    ) : (
      <button className="chip text-ink-3 hover:text-ink hover:bg-hover" onClick={openForm}>
        <CalendarRange className="h-3.5 w-3.5" />
        Distribuir em dias úteis
      </button>
    );

  const planned = sumDays(plan.days);
  const first = plan.days[0]?.date;
  const last = plan.days[plan.days.length - 1]?.date;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span className="font-medium">
          {plan.mode === "perDay" && plan.perDay
            ? `${fmtHM(plan.perDay)} por dia`
            : `até ${last ? dm(last) : "—"}`}
          {first && last && ` · ${dm(first)} → ${dm(last)}`}
        </span>
        <span className="text-ink-3 tnum">
          Referência original {fmtHM(plan.originalTotal)}
          {Math.abs(planned - plan.originalTotal) > 1 / 120 &&
            ` · planejado agora ${fmtHM(planned)}`}
          {plan.replannedAt && ` · replanejado em ${dm(plan.replannedAt.slice(0, 10))}`}
        </span>
        {!readOnly && (
          <span className="ml-auto flex gap-1">
            <button className="chip text-ink-3 hover:text-ink hover:bg-hover" onClick={openForm}>
              <RotateCcw className="h-3.5 w-3.5" />
              Replanejar
            </button>
            <button
              className="chip text-ink-3 hover:text-danger hover:bg-hover"
              onClick={() => setPlan(task.id, null)}
              aria-label="Remover distribuição"
              title="Remover distribuição"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
      </div>
      <DayChips days={plan.days} today={today} />
    </div>
  );
}

function DayChips({ days, today }: { days: { date: string; hours: number }[]; today: string }) {
  return (
    <div className="flex flex-wrap gap-1">
      {days.map((d) => (
        <span
          key={d.date}
          className={cn(
            "rounded-md border border-line px-1.5 py-0.5 text-[11.5px] tnum",
            d.date < today && "text-ink-3 opacity-70",
            d.date === today && "border-brand bg-brand/10 font-medium",
          )}
          title={weekday(d.date)}
        >
          {dm(d.date)} · {fmtHM(d.hours)}
        </span>
      ))}
    </div>
  );
}
