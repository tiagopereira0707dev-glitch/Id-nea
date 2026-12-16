import { useEffect, useState } from "react";
import { format, parseISO, startOfDay } from "date-fns";
import { useStore } from "@/store/useStore";
import type { TimeEntry } from "@/lib/types";
import { fmtClock } from "@/lib/utils";
import { Modal } from "./common";
import { ClientPicker, TagPicker, TaskPicker } from "./TimerBar";
import { hms, TimeField, withTime } from "./TimeField";

const day = (iso: string) => format(parseISO(iso), "yyyy-MM-dd");

/**
 * Full edit of a time entry (used by admins from the detailed report):
 * description, task, project, tags, collaborator, date, start and end.
 */
export function EntryEditModal({
  entry,
  onClose,
}: {
  entry: TimeEntry | null;
  onClose: () => void;
}) {
  const users = useStore((s) => s.users);
  const updateEntry = useStore((s) => s.updateEntry);
  const [draft, setDraft] = useState<TimeEntry | null>(entry);
  // start and end each have their own date: a timer left running overnight is fixed by
  // bringing the end back to the start day (records that really cross midnight still work)
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  useEffect(() => {
    setDraft(entry);
    if (entry) {
      setStartDate(day(entry.start));
      setEndDate(day(entry.end ?? new Date().toISOString()));
      setFrom(hms(entry.start));
      setTo(entry.end ? hms(entry.end) : hms(new Date().toISOString()));
    }
  }, [entry]);

  if (!entry || !draft) return null;

  // a field the user did not change keeps the original instant (seconds included), so editing
  // only the description never changes the duration
  const at = (original: string, date: string, time: string) =>
    !date || date === day(original)
      ? withTime(original, time)
      : withTime(startOfDay(parseISO(date)).toISOString(), time);
  const start = at(entry.start, startDate, from);
  const end = entry.end ? at(entry.end, endDate, to) : null;
  const seconds = end ? (parseISO(end).getTime() - parseISO(start).getTime()) / 1000 : 0;
  const valid = !end || seconds > 0;
  const crosses = !!end && day(start) !== day(end);

  const save = () => {
    const patch: Partial<TimeEntry> = {};
    if (draft.description !== entry.description) patch.description = draft.description;
    if (draft.taskId !== entry.taskId) patch.taskId = draft.taskId;
    if (draft.clientId !== entry.clientId) patch.clientId = draft.clientId;
    if (JSON.stringify(draft.tagIds) !== JSON.stringify(entry.tagIds)) patch.tagIds = draft.tagIds;
    if (draft.userId !== entry.userId) patch.userId = draft.userId;
    if (start !== entry.start) patch.start = start;
    if (end && end !== entry.end) patch.end = end;
    if (Object.keys(patch).length) updateEntry(entry.id, patch);
    onClose();
  };

  return (
    <Modal open={!!entry} onClose={onClose} title="Editar registro de horas" width={560}>
      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="label">Descrição</span>
          <input
            autoFocus
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            className="input"
          />
        </label>
        <div className="space-y-1.5">
          <span className="label">Tarefa · cliente · etiquetas</span>
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-raised px-1">
            <TaskPicker
              clientId={draft.clientId}
              value={draft.taskId}
              onChange={(t) =>
                setDraft({
                  ...draft,
                  taskId: t?.id ?? null,
                  ...(t ? { clientId: t.clientId } : {}),
                })
              }
            />
            <ClientPicker
              value={draft.clientId}
              onChange={(id) => {
                const task = useStore.getState().tasks.find((t) => t.id === draft.taskId);
                setDraft({
                  ...draft,
                  clientId: id,
                  ...(task && task.clientId !== id ? { taskId: null } : {}),
                });
              }}
            />
            <TagPicker
              value={draft.tagIds}
              onChange={(ids) => setDraft({ ...draft, tagIds: ids })}
            />
          </div>
        </div>
        <label className="block space-y-1.5">
          <span className="label">Colaborador</span>
          <select
            value={draft.userId}
            onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
            className="input"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="label">Data de início</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                const next = e.target.value;
                // a same-day record keeps start and end on the same day
                if (endDate === startDate) setEndDate(next);
                setStartDate(next);
              }}
              className="input"
            />
          </label>
          <label className="space-y-1.5">
            <span className="label">Início</span>
            <TimeField value={from} onCommit={setFrom} className="input w-full text-left" />
          </label>
          <label className="space-y-1.5">
            <span className="label">Data de término</span>
            {entry.end ? (
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="input"
              />
            ) : (
              <div className="input flex items-center text-ink-3">em andamento</div>
            )}
          </label>
          <label className="space-y-1.5">
            <span className="label">Fim</span>
            {entry.end ? (
              <TimeField value={to} onCommit={setTo} className="input w-full text-left" />
            ) : (
              <div className="input flex items-center text-ink-3">em andamento</div>
            )}
          </label>
        </div>
        {entry.end && (
          <div className="flex items-center justify-between rounded-lg bg-raised px-3 py-2.5 text-[13px]">
            <span className="text-ink-3">
              Duração
              {valid && crosses && (
                <span className={seconds > 12 * 3600 ? "text-danger" : ""}>
                  {" "}
                  · termina em outro dia
                  {seconds > 12 * 3600 ? ", confira a data de término" : ""}
                </span>
              )}
            </span>
            <span className={valid ? "font-display text-[16px] font-semibold tnum" : "text-danger"}>
              {valid ? fmtClock(seconds) : "O fim precisa ser depois do início"}
            </span>
          </div>
        )}
        <p className="text-[12px] text-ink-3">
          A alteração fica registrada no histórico do lançamento.
        </p>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={save} disabled={!valid}>
            Salvar alterações
          </button>
        </div>
      </div>
    </Modal>
  );
}
