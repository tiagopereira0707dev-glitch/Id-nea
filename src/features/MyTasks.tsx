import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { useMe, useStore } from "@/store/useStore";
import type { Task } from "@/lib/types";
import { layoutMyTasks } from "@/lib/myTasks";
import { PageHeader, Popover, Segmented } from "@/components/common";
import { TaskTable, type TaskGroup } from "@/components/TaskTable";
import { useWorkedByTask } from "./ClientPage";
import { CalendarView } from "./client/CalendarView";
import { ensureDoneTasks, useEnsure } from "@/lib/sync";
import { effectiveWorkDate } from "@/lib/planning";
import { todayISO } from "@/lib/recurrence";

type Mode = "secoes" | "datas" | "calendario";

const DATE_GROUPS = [
  "Atrasadas",
  "Hoje",
  "Próximos 7 dias",
  "Mais tarde",
  "Sem data de trabalho",
] as const;

// "Atrasadas" here = work date already passed. The deadline (prazo máx.) has its own column.
// A distributed task sits on its next block.
const dateBucket = (t: Task) => {
  const wd = effectiveWorkDate(t, todayISO());
  if (!wd) return "Sem data de trabalho";
  const d = differenceInCalendarDays(parseISO(wd), new Date());
  if (d < 0) return "Atrasadas";
  if (d === 0) return "Hoje";
  if (d <= 7) return "Próximos 7 dias";
  return "Mais tarde";
};

export default function MyTasks() {
  const me = useMe();
  const s = useStore();
  const worked = useWorkedByTask();
  const [mode, setMode] = useState<Mode>(() => {
    try {
      return (localStorage.getItem("idonea-mytasks-mode") as Mode) || "secoes";
    } catch {
      return "secoes";
    }
  });
  const [showDone, setShowDone] = useState(false);
  useEnsure(showDone ? `mine:${me.id}` : null, () => ensureDoneTasks({ assigneeId: me.id }));
  const pick = (m: Mode) => {
    setMode(m);
    try {
      localStorage.setItem("idonea-mytasks-mode", m);
    } catch {
      /* private mode */
    }
  };

  useEffect(() => s.ensureMySections(), [me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const doneIds = useMemo(
    () => new Set(s.statuses.filter((x) => x.done).map((x) => x.id)),
    [s.statuses],
  );
  const mine = s.tasks.filter(
    (t) => t.assigneeId === me.id && (showDone || !doneIds.has(t.statusId)),
  );

  const groups: TaskGroup[] =
    mode === "secoes"
      ? layoutMyTasks(mine, s.mySections, s.myPlacements, me.id).map(({ section, tasks }) => ({
          id: section.id,
          name: section.name,
          tasks,
        }))
      : DATE_GROUPS.map((g) => ({
          id: g,
          name: g,
          tasks: mine
            .filter((t) => dateBucket(t) === g)
            .sort(
              (a, b) =>
                Number(b.urgent) - Number(a.urgent) ||
                (effectiveWorkDate(a, todayISO()) ?? "").localeCompare(
                  effectiveWorkDate(b, todayISO()) ?? "",
                ),
            ),
        })).filter((g) => g.tasks.length);

  const mySectionCount = s.mySections.filter((m) => m.userId === me.id).length;

  const sectionMenu = (g: TaskGroup, i: number) => (
    <Popover
      trigger={
        <button className="icon-btn h-7 w-7" aria-label="Opções da seção">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      }
    >
      {(close) => (
        <div className="w-48 p-1 text-[13px]">
          <button
            onClick={() => {
              const name = prompt("Nome da seção", g.name);
              if (name?.trim()) s.renameMySection(g.id, name.trim());
              close();
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
          >
            <Pencil className="h-3.5 w-3.5" />
            Renomear
          </button>
          {i > 0 && (
            <button
              onClick={() => {
                s.moveMySection(g.id, -1);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              Mover para cima
            </button>
          )}
          {i < mySectionCount - 1 && (
            <button
              onClick={() => {
                s.moveMySection(g.id, 1);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              Mover para baixo
            </button>
          )}
          {mySectionCount > 1 && !s.mySections.find((m) => m.id === g.id)?.inbox && (
            <button
              onClick={() => {
                if (
                  confirm(
                    `Excluir a seção "${g.name}"? As tarefas dela voltam para “${s.mySections.find((m) => m.userId === me.id && m.inbox)?.name ?? "Recém atribuídas"}”.`,
                  )
                )
                  s.deleteMySection(g.id);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-danger hover:bg-danger/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Excluir seção
            </button>
          )}
        </div>
      )}
    </Popover>
  );

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader title="Minhas tarefas" subtitle={`${mine.length} tarefas atribuídas a você`}>
        <label className="mr-2 flex items-center gap-2 text-[13px] text-ink-2">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
            className="accent-[rgb(var(--brand))]"
          />
          Mostrar concluídas
        </label>
        <Segmented
          value={mode}
          onChange={pick}
          options={[
            { value: "secoes", label: "Minhas seções", icon: <List className="h-4 w-4" /> },
            { value: "datas", label: "Por data" },
            {
              value: "calendario",
              label: "Calendário",
              icon: <CalendarDays className="h-4 w-4" />,
            },
          ]}
        />
      </PageHeader>

      {mode === "calendario" ? (
        <div className="-mx-4 md:-mx-8">
          <CalendarView tasks={mine} showProject />
        </div>
      ) : (
        <TaskTable
          storageKey="minhas-tarefas"
          defaultColumns={["workDate", "client", "status", "dueDate", "estimate", "worked"]}
          groups={groups}
          worked={worked}
          onMove={mode === "secoes" ? s.moveMyTask : undefined}
          groupMenu={mode === "secoes" ? sectionMenu : undefined}
          onRenameGroup={mode === "secoes" ? s.renameMySection : undefined}
          emptyText="Nenhuma tarefa atribuída a você."
          toolbar={
            mode === "secoes" ? (
              <button className="btn-outline h-9" onClick={() => s.addMySection("Nova seção")}>
                <Plus className="h-4 w-4" />
                Adicionar seção
              </button>
            ) : (
              <span className="mr-auto text-[12.5px] text-ink-3">
                Agrupado pela data de trabalho. O prazo máximo tem coluna própria.
              </span>
            )
          }
        />
      )}
    </div>
  );
}
