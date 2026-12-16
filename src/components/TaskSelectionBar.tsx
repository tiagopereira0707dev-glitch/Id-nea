// Bottom bar shown while tasks are selected in a list (Ctrl/Shift + click):
// count, summed estimate and batch actions.
import { useEffect } from "react";
import { CalendarDays, FolderInput, Trash2, UserRound, X, CircleDot } from "lucide-react";
import { toast } from "sonner";
import { useMe, useStore } from "@/store/useStore";
import { fmtHM } from "@/lib/utils";
import { Avatar, Popover, StatusPill } from "./common";
import { DateField } from "./DatePicker";

export function TaskSelectionBar({
  ids,
  onClear,
  groups,
  onMove,
  movesSteps = false,
}: {
  ids: string[];
  /** lists that show steps as their own rows (Minhas tarefas, views) move them too */
  movesSteps?: boolean;
  onClear: () => void;
  /** where "Mover para" can send the tasks (the list's own groups) */
  groups?: { id: string; name: string }[] | undefined;
  onMove?: ((taskId: string, groupId: string, beforeId: string | null) => void) | undefined;
}) {
  const s = useStore();
  const me = useMe();
  const tasks = s.tasks.filter((t) => ids.includes(t.id));
  const estimate = tasks.reduce((a, t) => a + t.estimateHours, 0);
  const n = tasks.length;
  const label = n === 1 ? "1 tarefa" : `${n} tarefas`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClear();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClear]);

  if (!n) return null;
  const apply = (patch: Parameters<typeof s.updateTask>[1], msg: string) => {
    // completing deliveries that still have open steps (not selected too) asks once
    const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
    const chosen = new Set(tasks.map((t) => t.id));
    const withOpen =
      patch.statusId && doneIds.has(patch.statusId)
        ? tasks.filter(
            (t) =>
              !t.parentId &&
              !doneIds.has(t.statusId) &&
              s.tasks.some(
                (x) => x.parentId === t.id && !chosen.has(x.id) && !doneIds.has(x.statusId),
              ),
          )
        : [];
    if (withOpen.length) {
      const open = s.tasks.filter(
        (x) => withOpen.some((t) => t.id === x.parentId) && !doneIds.has(x.statusId),
      ).length;
      if (
        !confirm(
          `${withOpen.length === 1 ? "Uma das tarefas tem" : `${withOpen.length} tarefas têm`} ` +
            `${open} subtarefa${open > 1 ? "s abertas" : " aberta"}. Ao concluir, elas serão concluídas junto ` +
            "e timers ativos nelas serão encerrados e salvos. Concluir?",
        )
      )
        return;
    }
    tasks.forEach((t) =>
      withOpen.includes(t) ? s.completeWithSteps(t.id, patch.statusId!) : s.updateTask(t.id, patch),
    );
    toast.success(`${label}: ${msg}`);
  };
  const steps = tasks.filter((t) => !t.parentId && s.tasks.some((x) => x.parentId === t.id));

  return (
    <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-4 pointer-events-none">
      <div
        className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-raised px-3 py-2 shadow-pop animate-fade-in"
        role="toolbar"
        aria-label="Ações para as tarefas selecionadas"
      >
        <span className="px-1.5 text-[13px] font-semibold">{label}</span>
        <span className="px-1.5 text-[12.5px] text-ink-3 tnum" title="Soma das horas previstas">
          {fmtHM(estimate)} previstas
        </span>
        <span className="mx-1 h-5 w-px bg-line" />

        {onMove && groups && groups.length > 0 && (
          <Popover
            trigger={
              <button className="btn-ghost h-8 text-[12.5px]">
                <FolderInput className="h-3.5 w-3.5" />
                Mover para
              </button>
            }
          >
            {(close) => (
              <div className="max-h-72 w-56 overflow-y-auto p-1">
                {groups.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => {
                      // in client lists a step travels with its delivery, so only deliveries move
                      tasks
                        .filter((t) => movesSteps || !t.parentId)
                        .forEach((t) => onMove(t.id, g.id, null));
                      toast.success(`${label} movidas para ${g.name}.`);
                      close();
                    }}
                    className="w-full truncate rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover"
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            )}
          </Popover>
        )}

        <Popover
          trigger={
            <button className="btn-ghost h-8 text-[12.5px]">
              <UserRound className="h-3.5 w-3.5" />
              Responsável
            </button>
          }
        >
          {(close) => (
            <div className="max-h-72 w-56 overflow-y-auto p-1">
              {s.users.map((u) => (
                <button
                  key={u.id}
                  onClick={() => {
                    apply({ assigneeId: u.id }, `responsável ${u.name}.`);
                    close();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover"
                >
                  <Avatar user={u} size={20} />
                  {u.name}
                </button>
              ))}
              <button
                onClick={() => {
                  apply({ assigneeId: null }, "sem responsável.");
                  close();
                }}
                className="w-full rounded-md px-2 py-1.5 text-left text-[13px] text-ink-3 hover:bg-hover"
              >
                Remover responsável
              </button>
            </div>
          )}
        </Popover>

        <span className="inline-flex items-center gap-1 text-[12.5px]" title="Data de trabalho">
          <CalendarDays className="h-3.5 w-3.5 text-ink-2" />
          <DateField
            variant="cell"
            placeholder="Data"
            ariaLabel="Data de trabalho das tarefas selecionadas"
            value={{ date: null, time: null }}
            onChange={(v) =>
              apply(
                { workDate: v.date, workTime: v.date ? v.time : null },
                v.date ? "data de trabalho alterada." : "data removida.",
              )
            }
          />
        </span>

        <Popover
          trigger={
            <button className="btn-ghost h-8 text-[12.5px]">
              <CircleDot className="h-3.5 w-3.5" />
              Status
            </button>
          }
        >
          {(close) => (
            <div className="w-56 p-1">
              {[...s.statuses]
                .sort((a, b) => a.order - b.order)
                .map((st) => (
                  <button
                    key={st.id}
                    onClick={() => {
                      apply({ statusId: st.id }, `status ${st.name}.`);
                      close();
                    }}
                    className="flex w-full items-center rounded-md px-2 py-1.5 hover:bg-hover"
                  >
                    <StatusPill status={st} />
                  </button>
                ))}
            </div>
          )}
        </Popover>

        {me.role === "admin" && (
          <button
            className="btn-ghost h-8 text-[12.5px] text-danger hover:bg-danger/10"
            onClick={() => {
              const extra = steps.length
                ? ` As etapas de ${steps.length === 1 ? "1 delas" : `${steps.length} delas`} também serão excluídas.`
                : "";
              if (!confirm(`Excluir ${label}?${extra} Esta ação não pode ser desfeita.`)) return;
              tasks.forEach((t) => s.deleteTask(t.id));
              toast.success(`${label} excluída${n === 1 ? "" : "s"}.`);
              onClear();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        )}

        <span className="mx-1 h-5 w-px bg-line" />
        <button
          className="icon-btn h-8 w-8"
          onClick={onClear}
          aria-label="Limpar seleção"
          title="Limpar seleção (Esc)"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
