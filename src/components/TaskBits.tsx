import { Check, MessageSquare, ListChecks, Link2, X } from "lucide-react";
import { useIsGuest, useStore } from "@/store/useStore";
import type { Task } from "@/lib/types";
import { childrenOf, commentCount, openDependencies, taskPath } from "@/lib/tasks";
import { cn, dateTimeLabel, dayLabel, isOverdue } from "@/lib/utils";
import { Avatar, Popover } from "@/components/common";

/**
 * Every status change made by a person goes through here: completing a delivery that still has
 * open steps asks first, then completes them together (and stops timers running on them).
 * Returns false when the person cancels.
 */
export function changeStatus(taskId: string, statusId: string) {
  const s = useStore.getState();
  const task = s.tasks.find((t) => t.id === taskId);
  if (!task) return false;
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const completing = doneIds.has(statusId) && !doneIds.has(task.statusId);
  // finishing a task that waits for another one still open is a decision, never silent
  const deps = completing ? openDependencies(task, s.tasks, doneIds) : [];
  if (
    deps.length &&
    !confirm(
      `"${task.name}" depende de ${deps.length > 1 ? "tarefas ainda abertas" : "uma tarefa ainda aberta"}:\n` +
        deps.map((d) => `• ${taskPath(d, s.tasks, s.clients)}`).join("\n") +
        "\n\nConcluir mesmo assim?",
    )
  )
    return false;
  const open = task.parentId
    ? []
    : s.tasks.filter((t) => t.parentId === taskId && !doneIds.has(t.statusId));
  if (!completing || !open.length) {
    s.updateTask(taskId, { statusId });
    return true;
  }
  const timers = s.entries.filter(
    (e) => !e.end && !!e.taskId && (e.taskId === taskId || open.some((t) => t.id === e.taskId)),
  ).length;
  const n = open.length;
  const ok = confirm(
    `"${task.name}" tem ${n} subtarefa${n > 1 ? "s abertas" : " aberta"}. ` +
      `Ao concluir, ${n > 1 ? `as ${n} serão concluídas` : "ela será concluída"} junto` +
      (timers
        ? ` e ${timers > 1 ? `os ${timers} timers ativos serão encerrados e salvos` : "o timer ativo será encerrado e salvo"}`
        : "") +
      ". O histórico é mantido. Concluir?",
  );
  if (ok) s.completeWithSteps(taskId, statusId);
  return ok;
}

export function DoneToggle({ task, size = 18 }: { task: Task; size?: number }) {
  const statuses = useStore((s) => s.statuses);
  const done = statuses.find((x) => x.id === task.statusId)?.done;
  const doneId = statuses.find((x) => x.done)?.id;
  const firstId = [...statuses].sort((a, b) => a.order - b.order)[0]?.id;
  const guest = useIsGuest();
  return (
    <button
      disabled={guest}
      onClick={(e) => {
        e.stopPropagation();
        changeStatus(task.id, (done ? firstId : doneId) ?? task.statusId);
      }}
      className={cn(
        "grid shrink-0 place-items-center rounded-full border transition-colors",
        done
          ? "bg-ok border-ok text-white"
          : "border-ink-3 text-transparent hover:border-ok hover:text-ok",
        guest && "cursor-default hover:border-ink-3 hover:text-transparent",
      )}
      style={{ width: size, height: size }}
      aria-label={done ? "Reabrir tarefa" : "Concluir tarefa"}
    >
      <Check className="h-3 w-3" strokeWidth={3} />
    </button>
  );
}

export function useTaskDone(task: Task) {
  return useStore((s) => s.statuses.find((x) => x.id === task.statusId)?.done ?? false);
}

/** Work date, Asana-style: green "Hoje", red when overdue and not finished. */
export function WorkDate({ task }: { task: Task }) {
  const done = useTaskDone(task);
  const label = dateTimeLabel(task.workDate, task.workTime);
  if (!label) return <span className="text-ink-3">—</span>;
  return (
    <span
      className={cn(
        "text-[13px]",
        !done && dayLabel(task.workDate) === "Hoje" && "text-ok font-medium",
        !done && isOverdue(task.workDate) && "text-danger",
      )}
    >
      {label}
    </span>
  );
}

export function AssigneePicker({ task, withName = true }: { task: Task; withName?: boolean }) {
  const users = useStore((s) => s.users);
  const client = useStore((s) => s.clients.find((c) => c.id === task.clientId));
  const updateTask = useStore((s) => s.updateTask);
  const u = useStore((s) => s.people.find((x) => x.id === task.assigneeId));
  const guest = useIsGuest();
  if (guest)
    return (
      <span className="flex min-w-0 items-center gap-2 px-1 h-7">
        <Avatar user={u} size={22} />
        {withName && <span className="truncate text-[13px]">{u?.name ?? ""}</span>}
      </span>
    );
  return (
    <Popover
      trigger={
        <button className="flex min-w-0 items-center gap-2 rounded-md px-1 h-7 hover:bg-hover">
          <Avatar user={u} size={22} />
          {withName && <span className="truncate text-[13px]">{u?.name ?? ""}</span>}
        </button>
      }
    >
      {(close) => (
        <div className="w-56 p-1">
          {users.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                updateTask(task.id, { assigneeId: x.id });
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover"
            >
              <Avatar user={x} size={22} />
              {x.name}
              {x.id === task.assigneeId && <Check className="ml-auto h-3.5 w-3.5 text-brand" />}
            </button>
          ))}
          {task.assigneeId && (
            <button
              onClick={() => {
                updateTask(task.id, { assigneeId: null });
                close();
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-md border-t border-line px-2 py-1.5 text-[13px] text-ink-2 hover:bg-hover"
            >
              <X className="h-4 w-4" />
              Sem responsável
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}

export function TaskMeta({ task }: { task: Task }) {
  const comments = useStore((s) => commentCount(task, s.comments));
  // steps of a delivery: done / total
  const steps = useStore((s) => {
    const kids = childrenOf(s.tasks, task.id);
    if (!kids.length) return null;
    const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
    return `${kids.filter((t) => doneIds.has(t.statusId)).length}/${kids.length}`;
  });
  return (
    <span className="inline-flex items-center gap-2.5 text-[12px] text-ink-3">
      {steps && (
        <span className="inline-flex items-center gap-1" title="Etapas concluídas">
          <ListChecks className="h-3.5 w-3.5" />
          {steps}
        </span>
      )}
      {comments > 0 && (
        <span className="inline-flex items-center gap-1">
          <MessageSquare className="h-3.5 w-3.5" />
          {comments}
        </span>
      )}
      {task.dependsOn.length > 0 && (
        <span className="inline-flex items-center gap-1" title="Possui dependências">
          <Link2 className="h-3.5 w-3.5" />
          {task.dependsOn.length}
        </span>
      )}
    </span>
  );
}
