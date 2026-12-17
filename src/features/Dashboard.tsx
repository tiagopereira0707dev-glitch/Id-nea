import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Flame,
  Gauge,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  addDays,
  addWeeks,
  endOfDay,
  format,
  isSameDay,
  isToday,
  isWithinInterval,
  parseISO,
  startOfDay,
  startOfWeek,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { useMe, useStore } from "@/store/useStore";
import { cn, entryHours, fmtHM, isOverdue } from "@/lib/utils";
import { Avatar, AvatarStack, Segmented, StatusPill, UrgentTag, useNow } from "@/components/common";
import { TimerBar } from "@/components/TimerBar";
import { BarChart, HBarList } from "@/components/Charts";
import { DoneToggle, WorkDate } from "@/components/TaskBits";
import { useWorkedByTask } from "./ClientPage";
import { useArchivedHours } from "@/lib/sync";
import { childrenOf } from "@/lib/tasks";
import {
  directReference,
  effectiveWorkDate,
  pautaAhead,
  pautaHours,
  reference,
} from "@/lib/planning";
import { todayISO } from "@/lib/recurrence";
import type { Task } from "@/lib/types";

const DAY_CAPACITY = 8;
const WORK_DAYS = 5;

type PeriodKind = "dia" | "semana";
interface Period {
  kind: PeriodKind;
  start: Date;
  end: Date; // inclusive
  capacity: number;
  label: string;
}

function makePeriod(kind: PeriodKind, anchor: Date): Period {
  if (kind === "dia") {
    const start = startOfDay(anchor);
    const label = isToday(start) ? "Hoje" : format(start, "EEEE, d 'de' MMM", { locale: ptBR });
    return { kind, start, end: endOfDay(start), capacity: DAY_CAPACITY, label };
  }
  const start = startOfWeek(anchor, { weekStartsOn: 1 });
  const end = endOfDay(addDays(start, 6));
  const label = isWithinInterval(new Date(), { start, end })
    ? "Esta semana"
    : `${format(start, "d MMM", { locale: ptBR })} – ${format(end, "d MMM", { locale: ptBR })}`;
  return { kind, start, end, capacity: DAY_CAPACITY * WORK_DAYS, label };
}

/** Dia / Semana switch with previous / next navigation (used by "my hours" and team capacity). */
function PeriodSwitch({
  period,
  onKind,
  onShift,
  onToday,
}: {
  period: Period;
  onKind: (k: PeriodKind) => void;
  onShift: (dir: -1 | 1) => void;
  onToday: () => void;
}) {
  const current = isWithinInterval(new Date(), { start: period.start, end: period.end });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        value={period.kind}
        onChange={onKind}
        options={[
          { value: "dia", label: "Dia" },
          { value: "semana", label: "Semana" },
        ]}
      />
      <div className="flex items-center">
        <button className="icon-btn" onClick={() => onShift(-1)} aria-label="Período anterior">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="min-w-[120px] text-center text-[12.5px] font-medium first-letter:uppercase">
          {period.label}
        </span>
        <button className="icon-btn" onClick={() => onShift(1)} aria-label="Próximo período">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      {!current && (
        <button className="btn-ghost h-8 px-2 text-[12px]" onClick={onToday}>
          Voltar para hoje
        </button>
      )}
    </div>
  );
}

function usePeriod() {
  const [kind, setKind] = useState<PeriodKind>("semana");
  const [anchor, setAnchor] = useState(() => new Date());
  const period = makePeriod(kind, anchor);
  const switcher = (
    <PeriodSwitch
      period={period}
      onKind={setKind}
      onShift={(dir) => setAnchor((a) => (kind === "dia" ? addDays(a, dir) : addWeeks(a, dir)))}
      onToday={() => setAnchor(new Date())}
    />
  );
  return { period, switcher };
}

function Stat({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: "danger" | "brand" | "warn";
}) {
  return (
    <div className="card p-4 md:p-5">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "grid h-9 w-9 place-items-center rounded-xl",
            tone === "danger"
              ? "bg-danger/15 text-danger"
              : tone === "warn"
                ? "bg-warn/15 text-warn"
                : "bg-brand/15 text-brand",
          )}
        >
          {icon}
        </span>
        <span className="text-[13px] text-ink-2">{label}</span>
      </div>
      <div className="mt-3 font-display text-[28px] font-semibold leading-none tnum">{value}</div>
      {hint && <div className="mt-1.5 text-[12px] text-ink-3">{hint}</div>}
    </div>
  );
}

function CapacityBar({
  label,
  value,
  capacity,
  tone,
}: {
  label: string;
  value: number;
  capacity: number;
  tone: "brand" | "warn" | "neutral";
}) {
  return (
    <div className="grid grid-cols-[76px_1fr_92px] items-center gap-2 text-[12px]">
      <span className="text-ink-3">{label}</span>
      <div className="h-2 rounded-full bg-line/70">
        <div
          className={cn(
            "h-full rounded-full",
            tone === "brand" ? "bg-brand" : tone === "warn" ? "bg-warn" : "bg-ink-3",
          )}
          style={{ width: `${Math.min(100, (value / capacity) * 100)}%` }}
        />
      </div>
      <span className="text-right tnum">
        <b>{fmtHM(value)}</b>
        <span className="text-ink-3"> / {fmtHM(capacity)}</span>
      </span>
    </div>
  );
}

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export default function Dashboard() {
  const me = useMe();
  const s = useStore();
  const now = useNow(30000);
  const worked = useWorkedByTask();
  const archived = useArchivedHours();
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const mine = usePeriod();
  const teamPeriod = usePeriod();
  const within = (p: Period) => (iso: string) =>
    isWithinInterval(parseISO(iso), { start: p.start, end: p.end });

  // ---- KPI cards: personal, same rules as "Minhas tarefas" -------------------
  // atrasada = data de trabalho já passou; prazo vencido = prazo máx. já passou
  const myEntries = s.entries.filter((e) => e.userId === me.id);
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const weekHours = myEntries
    .filter((e) => parseISO(e.start) >= weekStart)
    .reduce((a, e) => a + entryHours(e, now), 0);
  const todayHours = myEntries
    .filter((e) => isToday(parseISO(e.start)))
    .reduce((a, e) => a + entryHours(e, now), 0);

  const myOpen = s.tasks.filter((t) => t.assigneeId === me.id && !doneIds.has(t.statusId));
  const day = todayISO();
  const wd = (t: Task) => effectiveWorkDate(t, day);
  const todayTasks = myOpen
    .filter((t) => {
      const d = wd(t);
      return d && (isToday(parseISO(d)) || isOverdue(d));
    })
    .sort((a, b) => Number(b.urgent) - Number(a.urgent));
  const myOverdue = myOpen.filter((t) => isOverdue(wd(t)));
  const myPastDeadline = myOpen.filter((t) => isOverdue(t.dueDate));
  const myUrgent = myOpen.filter((t) => t.urgent);
  const teamUrgent = s.tasks.filter((t) => t.urgent && !doneIds.has(t.statusId));

  // ---- my hours in the selected period ----------------------------------------
  const inMine = within(mine.period);
  const periodEntries = myEntries.filter((e) => inMine(e.start));
  const periodHours = periodEntries.reduce((a, e) => a + entryHours(e, now), 0);
  const periodDays = Array.from({ length: 7 }, (_, i) => addDays(mine.period.start, i));
  const byClient = (() => {
    const m = new Map<string, number>();
    periodEntries.forEach((e) =>
      m.set(e.clientId ?? "none", (m.get(e.clientId ?? "none") ?? 0) + entryHours(e, now)),
    );
    return [...m.entries()]
      .map(([id, value]) => {
        const c = s.clients.find((x) => x.id === id);
        return { id, label: c?.name ?? "Sem cliente", value, color: c?.color ?? "#8A94A6" };
      })
      .sort((a, b) => b.value - a.value);
  })();

  // ---- risk radar (rules; the AI layer comes later) ----------------------------
  const scope = me.role === "admin" ? s.tasks : myOpen;
  const risks = useMemo(() => {
    const r: {
      id: string;
      text: string;
      taskId: string;
      kind: "prazo" | "estimativa" | "dependencia";
    }[] = [];
    scope.forEach((t) => {
      if (doneIds.has(t.statusId)) return;
      if (t.workDate && t.dueDate && t.workDate > t.dueDate)
        r.push({
          id: t.id + "p",
          taskId: t.id,
          kind: "prazo",
          text: `${t.name} está agendada para depois do prazo máximo.`,
        });
      const w = worked.get(t.id) ?? 0;
      const ref = childrenOf(s.tasks, t.id).length ? directReference(t) : reference(t);
      if (ref && w > ref)
        r.push({
          id: t.id + "e",
          taskId: t.id,
          kind: "estimativa",
          text: `${t.name} já usou ${fmtHM(w)} de ${fmtHM(ref)} previstas.`,
        });
      const blocked = t.dependsOn.some((d) => {
        const dt = s.tasks.find((x) => x.id === d);
        return dt && !doneIds.has(dt.statusId);
      });
      if (
        blocked &&
        t.workDate &&
        isOverdue(format(addDays(parseISO(t.workDate), -2), "yyyy-MM-dd"))
      )
        r.push({
          id: t.id + "d",
          taskId: t.id,
          kind: "dependencia",
          text: `${t.name} depende de tarefa ainda não concluída.`,
        });
    });
    return r.slice(0, 5);
  }, [scope, worked, s.tasks]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- team capacity -----------------------------------------------------------
  // planned = hours each open task reserves in the period (its Horas on the work date, or
  // its distributed blocks). A main task with subtasks only counts its direct work: the
  // steps sit on their own assignees' pautas. All open work ahead is reported separately.
  const tp = teamPeriod.period;
  const inTeam = within(tp);
  const team = s.users.map((u) => {
    const logged = s.entries
      .filter((e) => e.userId === u.id && inTeam(e.start))
      .reduce((a, e) => a + entryHours(e, now), 0);
    const open = s.tasks.filter((t) => t.assigneeId === u.id && !doneIds.has(t.statusId));
    const steps = (t: Task) => childrenOf(s.tasks, t.id).length > 0;
    const planned = open.reduce(
      (a, t) => a + pautaHours(t, steps(t), ymd(tp.start), ymd(tp.end)),
      0,
    );
    return {
      u,
      logged,
      planned,
      openCount: open.length,
      openEst: open.reduce((a, t) => a + pautaAhead(t, steps(t), todayISO()), 0),
    };
  });

  const greeting =
    now.getHours() < 12 ? "Bom dia" : now.getHours() < 18 ? "Boa tarde" : "Boa noite";

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-ink-3 first-letter:uppercase">
            {format(now, "EEEE, d 'de' MMMM", { locale: ptBR })}
          </p>
          <h1 className="text-[26px] font-semibold">
            {greeting}, {me.name.split(" ")[0]}
          </h1>
        </div>
      </div>

      <TimerBar />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          icon={<Clock3 className="h-[18px] w-[18px]" />}
          label="Minhas horas na semana"
          value={fmtHM(weekHours)}
          hint={`Hoje: ${fmtHM(todayHours)}`}
        />
        <Stat
          icon={<CalendarCheck2 className="h-[18px] w-[18px]" />}
          label="Minhas tarefas hoje"
          value={String(todayTasks.length)}
          hint={`${myOpen.length} abertas no total`}
        />
        <Stat
          icon={<AlertTriangle className="h-[18px] w-[18px]" />}
          label="Minhas atrasadas"
          value={String(myOverdue.length)}
          hint={`Data de trabalho já passou · ${myPastDeadline.length} com prazo máx. vencido`}
          tone="warn"
        />
        <Stat
          icon={<Flame className="h-[18px] w-[18px]" />}
          label="Minhas urgentes"
          value={String(myUrgent.length)}
          hint={
            me.role === "admin"
              ? `${teamUrgent.length} ${teamUrgent.length === 1 ? "urgente" : "urgentes"} na equipe`
              : "Só as atribuídas a você"
          }
          tone="danger"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <div className="card p-5">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold">Suas horas</h2>
              <p className="text-[12.5px] text-ink-3 tnum">
                Total {fmtHM(periodHours)} de {fmtHM(mine.period.capacity)} ·{" "}
                <Link to="/horas" className="text-brand hover:underline">
                  ver registros
                </Link>
              </p>
            </div>
            {mine.switcher}
          </div>
          {mine.period.kind === "semana" ? (
            <BarChart
              target={DAY_CAPACITY}
              data={periodDays.map((d) => ({
                label: format(d, "EEE", { locale: ptBR }).replace(".", ""),
                sub: format(d, "EEEE, d MMM", { locale: ptBR }),
                value: periodEntries
                  .filter((e) => isSameDay(parseISO(e.start), d))
                  .reduce((a, e) => a + entryHours(e, now), 0),
                highlight: isToday(d),
              }))}
            />
          ) : (
            <div className="min-h-[228px]">
              <div className="mb-3 text-[12.5px] text-ink-3">Horas do dia por cliente</div>
              <HBarList rows={byClient} />
            </div>
          )}
        </div>

        <div className="card flex flex-col p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[16px] font-semibold">Para hoje</h2>
            <Link to="/minhas-tarefas" className="text-[12.5px] text-brand hover:underline">
              Minhas tarefas
            </Link>
          </div>
          <div className="-mx-2 flex-1 space-y-0.5">
            {todayTasks.slice(0, 6).map((t) => {
              const p = s.clients.find((x) => x.id === t.clientId);
              const parent = t.parentId ? s.tasks.find((x) => x.id === t.parentId) : undefined;
              return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => s.openTask(t.id)}
                  onKeyDown={(e) => e.key === "Enter" && s.openTask(t.id)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-hover"
                >
                  <DoneToggle task={t} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13.5px]">{t.name}</span>
                      {t.urgent && <UrgentTag small />}
                    </span>
                    <span className="flex items-center gap-1.5 text-[12px] text-ink-3">
                      <span className="h-2 w-2 rounded-[3px]" style={{ background: p?.color }} />
                      {parent ? `${parent.name} · ` : ""}
                      {p?.name} · <WorkDate task={t} />
                    </span>
                  </span>
                  <StatusPill status={s.statuses.find((x) => x.id === t.statusId)} />
                </div>
              );
            })}
            {!todayTasks.length && (
              <p className="px-2 py-6 text-center text-[13px] text-ink-3">
                Nada pendente para hoje. 🎉
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[16px] font-semibold">Clientes</h2>
            <Link to="/clientes" className="text-[12.5px] text-brand hover:underline">
              Ver todos
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {s.clients
              .filter((c) => !c.archived)
              .map((c) => {
                const deliveries = s.tasks.filter((t) => t.clientId === c.id && !t.parentId);
                const done = deliveries.filter((t) => doneIds.has(t.statusId)).length;
                const pct = deliveries.length ? Math.round((done / deliveries.length) * 100) : 0;
                const hours =
                  (archived.byClient.get(c.id) ?? 0) +
                  s.entries
                    .filter((e) => e.clientId === c.id)
                    .reduce((a, e) => a + entryHours(e, now), 0);
                return (
                  <Link
                    key={c.id}
                    to="/clientes/$id"
                    params={{ id: c.id }}
                    className="group rounded-xl border border-line bg-raised/50 p-4 transition-colors hover:border-brand/50 hover:bg-raised"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="grid h-8 w-8 place-items-center rounded-lg text-[13px] font-bold text-white"
                        style={{ background: c.color }}
                      >
                        {c.name[0]}
                      </span>
                      <div className="min-w-0 truncate text-[13.5px] font-semibold">{c.name}</div>
                    </div>
                    <div className="mt-4 flex justify-between text-[12px] text-ink-3 tnum">
                      <span>
                        {done}/{deliveries.length} tarefas concluídas
                      </span>
                      <span className="font-medium text-ink">{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-line/70">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-3.5 flex items-center justify-between">
                      <AvatarStack
                        users={s.users.filter((u) =>
                          deliveries.some((t) => t.assigneeId === u.id && !doneIds.has(t.statusId)),
                        )}
                        size={24}
                        max={3}
                      />
                      <span className="inline-flex items-center gap-1 text-[12px] text-ink-3 tnum">
                        <Clock3 className="h-3.5 w-3.5" />
                        {fmtHM(hours)}
                      </span>
                    </div>
                  </Link>
                );
              })}
          </div>
        </div>

        <div className="card relative overflow-hidden p-5">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-cyan/15 blur-3xl" />
          <div className="mb-1 flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-linear-to-br from-cyan to-brand-strong text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            <h2 className="text-[16px] font-semibold">Radar de riscos</h2>
            <span className="chip ml-auto bg-brand/15 text-[11px] text-brand">IA · beta</span>
          </div>
          <p className="mb-4 text-[12.5px] text-ink-3">
            Tarefas que podem atrasar, com base em prazo, estimativa e dependências.
          </p>
          <div className="space-y-2">
            {risks.map((r) => (
              <button
                key={r.id}
                onClick={() => s.openTask(r.taskId)}
                className="flex w-full items-start gap-3 rounded-xl border border-line bg-raised/50 p-3 text-left hover:border-brand/40"
              >
                <span
                  className={cn(
                    "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md",
                    r.kind === "prazo"
                      ? "bg-danger/15 text-danger"
                      : r.kind === "estimativa"
                        ? "bg-warn/15 text-warn"
                        : "bg-brand/15 text-brand",
                  )}
                >
                  {r.kind === "prazo" ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : r.kind === "estimativa" ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : (
                    <Gauge className="h-3.5 w-3.5" />
                  )}
                </span>
                <span className="text-[13px] leading-snug">{r.text}</span>
              </button>
            ))}
            {!risks.length && (
              <p className="py-6 text-center text-[13px] text-ink-3">
                Nenhum risco identificado agora.
              </p>
            )}
          </div>
        </div>
      </div>

      {me.role === "admin" && (
        <div className="card p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold">Capacidade da equipe</h2>
              <p className="text-[12.5px] text-ink-3">
                Planejado = horas reservadas na pauta no período (tarefas, etapas e trabalho direto
                nas principais, dia a dia quando distribuídas) · capacidade de {fmtHM(tp.capacity)}
              </p>
            </div>
            {teamPeriod.switcher}
          </div>
          <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
            {team.map(({ u, logged, planned, openCount, openEst }) => {
              const free = tp.capacity - planned;
              const over = free < 0;
              return (
                <div key={u.id} className="flex items-start gap-3">
                  <Avatar user={u} size={34} />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13.5px] font-medium">{u.name}</span>
                      <span
                        className={cn(
                          "text-[12px] font-medium tnum",
                          over ? "text-warn" : "text-ok",
                        )}
                      >
                        {over ? `${fmtHM(-free)} acima da capacidade` : `${fmtHM(free)} livres`}
                      </span>
                    </div>
                    <CapacityBar
                      label="Planejado"
                      value={planned}
                      capacity={tp.capacity}
                      tone={over ? "warn" : "brand"}
                    />
                    <CapacityBar
                      label="Registrado"
                      value={logged}
                      capacity={tp.capacity}
                      tone="neutral"
                    />
                    <div className="text-[11.5px] text-ink-3 tnum">
                      Todas as tarefas abertas: {openCount} · {fmtHM(openEst)} na pauta
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
