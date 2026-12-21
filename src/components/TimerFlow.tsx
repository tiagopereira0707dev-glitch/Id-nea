import { useEffect, useState } from "react";
import { create } from "zustand";
import { Check, MessageSquarePlus, Play, Square, Tag as TagIcon } from "lucide-react";
import { useRunning, useStore } from "@/store/useStore";
import type { TimeEntry } from "@/lib/types";
import { cn, entrySeconds, fmtClock } from "@/lib/utils";
import { openDependencies, taskPath } from "@/lib/tasks";
import { Modal, useNow } from "./common";
import { RichTextEditor } from "./RichText";

type Draft = Pick<TimeEntry, "description" | "clientId" | "taskId" | "tagIds">;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

interface Flow {
  start: { draft: Draft; step: "tags" | "status" } | null;
  stopOpen: boolean;
  set: (patch: Partial<Pick<Flow, "start" | "stopOpen">>) => void;
}
const useFlow = create<Flow>((set) => ({
  start: null,
  stopOpen: false,
  set: (patch) => set(patch),
}));

function statusIds() {
  const { statuses } = useStore.getState();
  const pending = statuses.find((s) => norm(s.name) === "pendente");
  const doing = statuses.find((s) => norm(s.name) === "em andamento");
  return { pending: pending?.id, doing: doing?.id };
}

function needsStatusPrompt(draft: Draft) {
  const task = useStore.getState().tasks.find((t) => t.id === draft.taskId);
  const { pending, doing } = statusIds();
  return !!task && !!pending && !!doing && task.statusId === pending;
}

function begin(draft: Draft, toDoing = false) {
  const s = useStore.getState();
  s.startTimer(draft);
  if (toDoing && draft.taskId) {
    const { doing } = statusIds();
    if (doing) s.updateTask(draft.taskId, { statusId: doing });
  }
  useFlow.getState().set({ start: null });
}

/**
 * A finished task never gets new hours silently: it has to be reopened first. A task that
 * waits for another one still open asks before starting. False = cancelled.
 */
function checkTask(draft: Draft) {
  const s = useStore.getState();
  const task = draft.taskId ? s.tasks.find((t) => t.id === draft.taskId) : undefined;
  if (!task) return true;
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  if (doneIds.has(task.statusId)) {
    const status = s.statuses.find((x) => x.id === task.statusId)?.name ?? "concluída";
    const ok = confirm(
      `"${task.name}" está como ${status}. Para lançar horas, ela precisa ser reaberta.\n\n` +
        "Reabrir e iniciar o timer?",
    );
    if (!ok) return false;
    const { doing, pending } = statusIds();
    const reopen =
      doing ??
      pending ??
      [...s.statuses].sort((a, b) => a.order - b.order).find((x) => !x.done)?.id;
    if (reopen) s.updateTask(task.id, { statusId: reopen });
  }
  const deps = openDependencies(task, s.tasks, doneIds);
  if (
    deps.length &&
    !confirm(
      `"${task.name}" depende de ${deps.length > 1 ? "tarefas ainda abertas" : "uma tarefa ainda aberta"}:\n` +
        deps.map((d) => `• ${taskPath(d, s.tasks, s.clients)}`).join("\n") +
        "\n\nIniciar o timer mesmo assim?",
    )
  )
    return false;
  return true;
}

/**
 * Every way of starting the timer goes through here (timer bar, task detail, "continuar"):
 *  0. a finished task must be reopened; an open dependency asks before starting;
 *  1. at least one tag is required — ask for it when missing;
 *  2. a task still "Pendente" may be switched to "Em andamento".
 */
export function requestStart(draft: Draft) {
  if (!checkTask(draft)) return;
  const flow = useFlow.getState();
  if (!draft.tagIds.length) return flow.set({ start: { draft, step: "tags" } });
  if (needsStatusPrompt(draft)) return flow.set({ start: { draft, step: "status" } });
  begin(draft);
}

/**
 * Stopping a timer linked to a task asks (optionally) what was done; free activities stop
 * right away. The timer keeps running while the comment is written.
 */
export function requestStop() {
  const s = useStore.getState();
  const running = s.entries.find((e) => e.userId === s.currentUserId && !e.end);
  if (!running) return;
  if (!running.taskId) return s.stopTimer();
  useFlow.getState().set({ stopOpen: true });
}

function TagsStep({ draft }: { draft: Draft }) {
  const tags = useStore((s) => s.tags);
  const [chosen, setChosen] = useState<string[]>(draft.tagIds);
  const next = { ...draft, tagIds: chosen };
  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2.5 text-[13px] text-warn">
        <TagIcon className="mt-0.5 h-4 w-4 shrink-0" />
        Escolha pelo menos uma etiqueta para iniciar o timer.
      </p>
      <div className="flex flex-wrap gap-2">
        {tags.map((t) => {
          const on = chosen.includes(t.id);
          return (
            <button
              key={t.id}
              onClick={() => setChosen(on ? chosen.filter((x) => x !== t.id) : [...chosen, t.id])}
              className={cn(
                "chip h-8 border px-3 text-[13px]",
                on ? "border-transparent text-white" : "border-line text-ink-2 hover:bg-hover",
              )}
              style={on ? { background: t.color } : undefined}
            >
              {on && <Check className="h-3.5 w-3.5" />}
              {t.name}
            </button>
          );
        })}
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={() => useFlow.getState().set({ start: null })}>
          Cancelar
        </button>
        <button
          className="btn-primary"
          disabled={!chosen.length}
          onClick={() =>
            needsStatusPrompt(next)
              ? useFlow.getState().set({ start: { draft: next, step: "status" } })
              : begin(next)
          }
        >
          <Play className="h-4 w-4 fill-current" />
          Iniciar timer
        </button>
      </div>
    </div>
  );
}

function StatusStep({ draft }: { draft: Draft }) {
  const task = useStore((s) => s.tasks.find((t) => t.id === draft.taskId));
  return (
    <div className="space-y-4">
      <p className="text-[13.5px]">
        <b>{task?.name}</b> está como <b>Pendente</b>. Você começou a execução? Podemos mudar o
        status para <b>Em andamento</b>.
      </p>
      {task?.parentId && (
        <p className="text-[12.5px] text-ink-3">
          Só esta etapa muda; as outras etapas continuam como estão.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button className="btn-outline" onClick={() => begin(draft, false)}>
          Manter “Pendente”
        </button>
        <button className="btn-primary" onClick={() => begin(draft, true)}>
          Sim, mudar para Em andamento
        </button>
      </div>
    </div>
  );
}

function StopDialog() {
  const s = useStore();
  const running = useRunning();
  const now = useNow();
  const [html, setHtml] = useState("");
  const [reminded, setReminded] = useState(false);
  const task = s.tasks.find((t) => t.id === running?.taskId);
  const close = () => useFlow.getState().set({ stopOpen: false });

  useEffect(() => {
    if (!running) close(); // stopped elsewhere
  }, [running]);
  if (!running || !task) return null;

  const finish = (withComment: boolean) => {
    s.stopTimer(); // counts everything up to this moment, including the time spent writing
    if (withComment && html) s.addComment(task.id, html);
    setHtml("");
    setReminded(false);
    close();
  };

  return (
    <Modal open onClose={close} title="Parar timer" width={560}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-raised px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium">{running.description}</div>
            <div className="truncate text-[12px] text-ink-3">
              {taskPath(task, s.tasks, s.clients)}
            </div>
          </div>
          <span className="flex items-center gap-2 font-display text-[20px] font-semibold tnum">
            <span className="h-2 w-2 rounded-full bg-danger animate-pulse2" />
            {fmtClock(entrySeconds(running, now))}
          </span>
        </div>
        <div className="space-y-1.5">
          <span className="label">O que foi feito na tarefa? (opcional)</span>
          <RichTextEditor
            value={html}
            onChange={(v) => {
              setHtml(v);
              if (v) setReminded(false);
            }}
            mentions
            autoFocus
            maxHeight="min(38vh, 320px)"
            placeholder="Ex.: Ajustei os títulos das páginas e enviei para revisão. Use @ para mencionar."
            onSubmit={() => (html ? finish(true) : setReminded(true))}
          />
          <p className="text-[12px] text-ink-3">O timer continua contando enquanto você escreve.</p>
        </div>
        {reminded && !html ? (
          <div className="space-y-3 rounded-xl border border-warn/30 bg-warn/10 p-3">
            <p className="flex items-center gap-2 text-[13px] text-warn">
              <MessageSquarePlus className="h-4 w-4" />
              Que tal registrar o que foi feito? Ajuda quem acompanha a tarefa.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-outline" onClick={() => setReminded(false)}>
                Adicionar comentário
              </button>
              <button
                className="btn h-9 bg-danger px-4 text-white hover:brightness-110"
                onClick={() => finish(false)}
              >
                Continuar sem comentar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" onClick={close}>
              Voltar (timer continua)
            </button>
            <button
              className="btn h-9 bg-danger px-4 text-white hover:brightness-110"
              onClick={() => (html ? finish(true) : setReminded(true))}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              {html ? "Comentar e parar" : "Parar timer"}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Mounted once in the app shell. */
export function TimerFlowDialogs() {
  const start = useFlow((f) => f.start);
  const stopOpen = useFlow((f) => f.stopOpen);
  return (
    <>
      {start && (
        <Modal
          open
          onClose={() => useFlow.getState().set({ start: null })}
          title={start.step === "tags" ? "Etiqueta obrigatória" : "Começar a tarefa?"}
        >
          {start.step === "tags" ? (
            <TagsStep draft={start.draft} />
          ) : (
            <StatusStep draft={start.draft} />
          )}
        </Modal>
      )}
      {stopOpen && <StopDialog />}
    </>
  );
}
