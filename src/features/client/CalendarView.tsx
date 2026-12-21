import { useState } from "react";
import { ChevronLeft, ChevronRight, Flame } from "lucide-react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { useStore } from "@/store/useStore";
import type { Task } from "@/lib/types";
import { cn, fmtHM } from "@/lib/utils";
import { taskPath } from "@/lib/tasks";
import { ownPautaHours } from "@/lib/planning";
import { Popover } from "@/components/common";

/** Month calendar by "data de trabalho". Drag a task onto a day to reschedule it. */
export function CalendarView({ tasks, showProject }: { tasks: Task[]; showProject?: boolean }) {
  const statuses = useStore((s) => s.statuses);
  const clients = useStore((s) => s.clients);
  const allTasks = useStore((s) => s.tasks);
  const updateTask = useStore((s) => s.updateTask);
  const openTask = useStore((s) => s.openTask);
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [over, setOver] = useState<string | null>(null);

  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
  });
  const unscheduled = tasks.filter((t) => !t.workDate && !t.plan?.days.length);
  // a distributed task shows on each of its days with the hours reserved there
  const blockOn = (t: Task, key: string) => t.plan?.days.find((d) => d.date === key);
  const title = format(month, "MMMM yyyy", { locale: ptBR });

  return (
    <div className="px-4 md:px-8 py-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-[18px] font-semibold capitalize w-48">{title}</h2>
        <div className="flex items-center gap-1">
          <button
            className="icon-btn"
            onClick={() => setMonth((m) => addMonths(m, -1))}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button className="btn-outline h-8" onClick={() => setMonth(startOfMonth(new Date()))}>
            Hoje
          </button>
          <button
            className="icon-btn"
            onClick={() => setMonth((m) => addMonths(m, 1))}
            aria-label="Próximo mês"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {unscheduled.length > 0 && (
          <span className="ml-auto text-[12.5px] text-ink-3">
            {unscheduled.length} tarefa(s) sem data
          </span>
        )}
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[760px] overflow-hidden rounded-2xl border border-line">
          <div className="grid grid-cols-7 border-b border-line bg-raised">
            {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => (
              <div
                key={d}
                className="px-3 py-2 text-[11.5px] font-semibold uppercase tracking-wider text-ink-3"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const key = format(d, "yyyy-MM-dd");
              const list = tasks.filter((t) =>
                t.plan?.days.length ? !!blockOn(t, key) : t.workDate === key,
              );
              return (
                <div
                  key={key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(key);
                  }}
                  onDragLeave={() => setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData("text/task");
                    if (id) updateTask(id, { workDate: key });
                    setOver(null);
                  }}
                  className={cn(
                    "min-h-[118px] border-b border-r border-line/70 p-1.5 [&:nth-child(7n)]:border-r-0 transition-colors",
                    !isSameMonth(d, month) && "bg-bg/60",
                    over === key && "bg-brand/10",
                  )}
                >
                  <div
                    className={cn(
                      "mb-1 ml-1 inline-grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12px] tnum",
                      isToday(d)
                        ? "bg-brand-strong text-white font-semibold"
                        : isSameMonth(d, month)
                          ? "text-ink-2"
                          : "text-ink-3/60",
                    )}
                  >
                    {format(d, "d")}
                  </div>
                  <div className="space-y-1">
                    {list.slice(0, 4).map((t) => {
                      const st = statuses.find((x) => x.id === t.statusId);
                      const block = blockOn(t, key);

                      return (
                        <button
                          key={t.id}
                          draggable={!block}
                          onDragStart={(e) => e.dataTransfer.setData("text/task", t.id)}
                          onClick={() => openTask(t.id)}
                          className={cn(
                            "flex w-full items-center gap-1.5 rounded-md border-l-[3px] bg-surface px-1.5 py-1 text-left text-[12px] hover:bg-hover shadow-sm",
                            st?.done && "opacity-60 line-through",
                          )}
                          style={{ borderLeftColor: st?.color }}
                          title={`${taskPath(t, allTasks, clients, !!showProject)} · ${st?.name}`}
                        >
                          {t.urgent && <Flame className="h-3 w-3 shrink-0 text-danger" />}
                          <span className="truncate">{t.name}</span>
                          {block && (
                            <span className="ml-auto shrink-0 text-[11px] text-ink-3 tnum">
                              {fmtHM(block.hours)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {list.length > 4 && (
                      // the day's full list, with the hours reserved there
                      <Popover
                        fill
                        trigger={
                          <button className="w-full rounded-md px-1.5 py-0.5 text-left text-[11.5px] font-medium text-brand hover:bg-hover">
                            +{list.length - 4} mais
                          </button>
                        }
                      >
                        {(close) => (
                          <div className="w-72 p-1">
                            <div className="px-2 pb-1 pt-0.5 text-[12px] font-semibold text-ink-2 first-letter:uppercase">
                              {format(d, "EEEE, d 'de' MMMM", { locale: ptBR })} · {list.length}{" "}
                              tarefas
                            </div>
                            <div className="max-h-72 overflow-y-auto">
                              {list.map((t) => {
                                const st = statuses.find((x) => x.id === t.statusId);
                                const block = blockOn(t, key);
                                const hasSteps = allTasks.some((x) => x.parentId === t.id);
                                const hours = block?.hours ?? ownPautaHours(t, hasSteps);
                                return (
                                  <button
                                    key={t.id}
                                    onClick={() => {
                                      close();
                                      openTask(t.id);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-hover"
                                    title={`${taskPath(t, allTasks, clients, !!showProject)} · ${st?.name}`}
                                  >
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ background: st?.color }}
                                    />
                                    <span
                                      className={cn(
                                        "min-w-0 flex-1 truncate",
                                        st?.done && "line-through opacity-60",
                                      )}
                                    >
                                      {t.name}
                                    </span>
                                    <span className="shrink-0 text-[11.5px] text-ink-3 tnum">
                                      {hours > 0 ? fmtHM(hours) : "—"}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </Popover>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
