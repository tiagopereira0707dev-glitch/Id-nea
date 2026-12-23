import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import {
  AtSign,
  CalendarDays,
  CalendarRange,
  CalendarClock,
  Flame,
  Link2,
  Play,
  Send,
  Square,
  Trash2,
  X,
  Plus,
  Check,
  Clock3,
  AlertTriangle,
  Tag as TagIcon,
  CornerUpLeft,
  ListTree,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  MessageCircle,
  Paperclip,
  ArrowRightLeft,
  Copy,
} from "lucide-react";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useIsGuest, useMe, useRunning, useStore } from "@/store/useStore";
import { cn, entryHours, entrySeconds, fmtClock, fmtHM, isOverdue } from "@/lib/utils";
import { commentCount, rollup, taskPath } from "@/lib/tasks";
import { ensureDoneTasks, ensureTaskDetails, useArchivedHours, useEnsure } from "@/lib/sync";
import { AssigneePicker, changeStatus, DoneToggle, useTaskDone } from "./TaskBits";
import type { Client, Task } from "@/lib/types";
import { Avatar, Modal, Popover, SavedInput, StatusSelect, useNow } from "@/components/common";
import { EstimateBar } from "./EstimateBar";
import { PlanEditor } from "./PlanEditor";
import { directReference, reference, tagRefs } from "@/lib/planning";
import { AddEstimate, HoursInput } from "./HoursInput";
import { requestStart, requestStop } from "./TimerFlow";
import { RichTextEditor, RichTextView } from "./RichText";
import type { Editor } from "@tiptap/react";
import { Attachments } from "./Attachments";
import { Conversation, PendingFiles, useFilePicker } from "./TaskConversation";
import { TaskTagsCell } from "./TaskTable";
import { DateField } from "./DatePicker";
import { SearchList, norm } from "./TimerBar";

/** the address that opens a task directly (after login, when needed) */
export const taskLink = (id: string) => `${window.location.origin}/?tarefa=${id}`;

/**
 * Keeps the open task in the address bar (?tarefa=…), so the link can be copied and shared,
 * and opens the task from such an address.
 */
export function useTaskLink() {
  const openId = useStore((s) => s.openTaskId);
  // opening from the address, once the data is in
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("tarefa");
    if (id && /^[0-9a-f-]{36}$/i.test(id)) useStore.getState().openTask(id);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if ((url.searchParams.get("tarefa") ?? null) === openId) return;
    if (openId) url.searchParams.set("tarefa", openId);
    else url.searchParams.delete("tarefa");
    window.history.replaceState(window.history.state, "", url);
  }, [openId]);
}

/** "Tarefas anteriores": rows per page */
const PREV_PAGE = 20;

// copy of an unsent comment kept by the browser when the page closes mid-save
const draftKey = (userId: string, taskId: string) => `idonea-draft:${userId}:${taskId}`;
function readLocalDraft(userId: string, taskId: string): { body: string; at: string } | null {
  try {
    const raw = localStorage.getItem(draftKey(userId, taskId));
    const v = raw ? (JSON.parse(raw) as { body?: unknown; at?: unknown }) : null;
    return v && typeof v.body === "string" && typeof v.at === "string"
      ? { body: v.body, at: v.at }
      : null;
  } catch {
    return null;
  }
}
function writeLocalDraft(userId: string, taskId: string, body: string) {
  try {
    if (body)
      localStorage.setItem(
        draftKey(userId, taskId),
        JSON.stringify({ body, at: new Date().toISOString() }),
      );
    else localStorage.removeItem(draftKey(userId, taskId));
  } catch {
    /* private mode */
  }
}

function Field({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[130px_1fr] items-center gap-3 min-h-9">
      <span className="flex items-center gap-2 text-[13px] text-ink-3">
        {icon}
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function TaskDrawer() {
  const id = useStore((s) => s.openTaskId);
  const guest = useIsGuest();
  const close = () => useStore.getState().openTask(null);
  if (!id) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={close} />
      {guest ? (
        <GuestTaskPanel key={id} id={id} onClose={close} />
      ) : (
        <TaskPanel key={id} id={id} onClose={close} />
      )}
    </div>
  );
}

/** What a client's guest sees: the task, its steps and the files shared with them. Read-only. */
function GuestTaskPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useStore();
  const task = s.tasks.find((t) => t.id === id);
  if (!task) return null;
  const client = s.clients.find((c) => c.id === task.clientId);
  const parent = task.parentId ? s.tasks.find((t) => t.id === task.parentId) : undefined;
  const section = s.sections.find((x) => x.id === task.sectionId);
  const steps = s.tasks.filter((t) => t.parentId === task.id).sort((a, b) => a.order - b.order);
  const assignee = s.people.find((u) => u.id === task.assigneeId);
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  return (
    <div className="relative flex h-full w-full max-w-[640px] flex-col border-l border-line bg-surface shadow-pop animate-slide-in">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-5">
        <span className="chip bg-raised text-[11.5px] text-ink-3 ring-1 ring-inset ring-line">
          Somente leitura
        </span>
        <div className="flex-1" />
        <button className="icon-btn" onClick={onClose} aria-label="Fechar">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-6 pb-8 pt-5">
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
          <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: client?.color }} />
          {client?.name}
          <span>/</span>
          {parent ? (
            <button
              onClick={() => s.openTask(parent.id)}
              className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-2 py-0.5 font-medium text-brand hover:bg-brand/20"
            >
              <CornerUpLeft className="h-3.5 w-3.5" />
              Etapa de {parent.name}
            </button>
          ) : (
            <span>{section?.name}</span>
          )}
        </div>
        <h2 className="font-display text-[22px] font-semibold">{task.name}</h2>
        <div className="space-y-1.5">
          <Field label="Status">
            <StatusSelect value={task.statusId} onChange={() => {}} />
          </Field>
          <Field label="Responsável">
            <span className="flex items-center gap-2 text-[13px]">
              <Avatar user={assignee} size={24} />
              {assignee?.name ?? <span className="text-ink-3">Sem responsável</span>}
            </span>
          </Field>
          <Field label="Data de trabalho" icon={<CalendarDays className="h-3.5 w-3.5" />}>
            <DateField
              readOnly
              variant="field"
              value={{
                date: task.workDate,
                time: task.workTime ?? null,
                recurrence: task.recurrence ?? null,
              }}
              onChange={() => {}}
              className="border-transparent bg-transparent px-0"
            />
          </Field>
          <Field label="Prazo máx." icon={<CalendarClock className="h-3.5 w-3.5" />}>
            <DateField
              readOnly
              variant="field"
              value={{ date: task.dueDate, time: task.dueTime ?? null }}
              onChange={() => {}}
              className="border-transparent bg-transparent px-0"
            />
          </Field>
          {task.tema && (
            <Field label="Tema">
              <span className="text-[13px]">{task.tema}</span>
            </Field>
          )}
          {task.tagIds.length > 0 && (
            <Field label="Etiquetas" icon={<TagIcon className="h-3.5 w-3.5" />}>
              <TaskTagsCell task={task} />
            </Field>
          )}
        </div>
        {task.description && task.description !== "<p></p>" && (
          <div>
            <div className="label mb-2">Descrição</div>
            <RichTextView html={task.description} className="text-[13.5px] text-ink-2" />
          </div>
        )}
        <Attachments task={task} />
        {steps.length > 0 && (
          <div>
            <div className="label mb-2 flex items-center gap-1.5">
              <ListTree className="h-3.5 w-3.5" />
              Etapas · {steps.filter((x) => doneIds.has(x.statusId)).length}/{steps.length}{" "}
              concluídas
            </div>
            <div className="overflow-hidden rounded-xl border border-line">
              {steps.map((st) => (
                <div
                  key={st.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => s.openTask(st.id)}
                  onKeyDown={(e) => e.key === "Enter" && s.openTask(st.id)}
                  className="flex w-full cursor-pointer items-center gap-3 border-b border-line px-3 py-2 text-left text-[13px] last:border-b-0 hover:bg-hover/50"
                >
                  <DoneToggle task={st} />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      doneIds.has(st.statusId) && "text-ink-3 line-through",
                    )}
                  >
                    {st.name}
                  </span>
                  <span
                    className={cn(
                      "text-[12px] text-ink-3",
                      !doneIds.has(st.statusId) && isOverdue(st.workDate) && "text-danger",
                    )}
                  >
                    <DateField
                      readOnly
                      value={{ date: st.workDate, time: st.workTime ?? null }}
                      onChange={() => {}}
                      className="px-0"
                    />
                  </span>
                  <StatusSelect value={st.statusId} onChange={() => {}} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TaskPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useStore();
  const me = useMe();
  const running = useRunning();
  const now = useNow();
  const task = s.tasks.find((t) => t.id === id);
  // an unsent comment comes back when the task is opened again (also after reloading)
  const savedDraft = useRef<string>(null!);
  if (savedDraft.current === null) {
    const server = s.drafts.find((d) => d.userId === me.id && d.taskId === id);
    const local = readLocalDraft(me.id, id);
    // the page was closed before the last text reached the server: that text wins
    savedDraft.current =
      local && (!server || local.at > server.updatedAt) ? local.body : (server?.body ?? "");
  }
  const [comment, setComment] = useState(savedDraft.current);
  const [sending, setSending] = useState(false);
  const [, setDraftTick] = useState(0);
  const commentEditor = useRef<Editor | null>(null);
  const [newStep, setNewStep] = useState("");
  const [tab, setTab] = useState<"tudo" | "comentarios" | "atividade" | "horas" | "anteriores">(
    "tudo",
  );
  const [showAll, setShowAll] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const addFiles = (list: File[]) => setFiles((cur) => [...cur, ...list]);
  const picker = useFilePicker(addFiles);
  const [prevLimit, setPrevLimit] = useState(PREV_PAGE);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const focus = s.openTaskFocus;
  // comments and history load when the task opens (and the task itself, if it is an old one)
  const loadingDetails = useEnsure(id, () => ensureTaskDetails(id));
  const archived = useArchivedHours();
  const seriesKey =
    task && !task.parentId && (task.recurrence || task.seriesId)
      ? (task.seriesId ?? task.id)
      : null;
  const loadingSeries = useEnsure(seriesKey, () => ensureDoneTasks({ seriesId: seriesKey! }));

  const sendingRef = useRef(false);
  sendingRef.current = sending;
  // keep the draft while typing (per person and conversation)
  useEffect(() => {
    if (comment === savedDraft.current) return;
    const t = setTimeout(() => {
      // a comment on its way must never come back as a draft (it would be saved again
      // after the database cleared it, with a "não enviado" reminder later)
      if (sendingRef.current) return;
      savedDraft.current = comment;
      useStore.getState().saveDraft(id, comment);
      setDraftTick((n) => n + 1);
    }, 600);
    return () => clearTimeout(t);
  }, [comment, id]);

  // closing the task (or leaving the page) before the pause above still keeps the last text
  const latestComment = useRef(comment);
  latestComment.current = comment;
  useEffect(() => {
    const flush = () => {
      if (sendingRef.current || latestComment.current === savedDraft.current) return;
      savedDraft.current = latestComment.current;
      useStore.getState().saveDraft(id, latestComment.current);
    };
    // a reload may cut the request short, so the browser keeps a copy until the next opening
    const leave = () => {
      if (!sendingRef.current) writeLocalDraft(me.id, id, latestComment.current);
      flush();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      flush();
    };
  }, [id, me.id]);

  // once the task is open again, the server copy is current
  useEffect(() => {
    if (
      savedDraft.current !==
      (s.drafts.find((d) => d.userId === me.id && d.taskId === id)?.body ?? "")
    )
      useStore.getState().saveDraft(id, savedDraft.current);
    writeLocalDraft(me.id, id, "");
  }, [id, me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // opened from a notification: go to the comment, or back to the unsent text
  useEffect(() => {
    if (!focus) return;
    setTab((t) => (t === "comentarios" ? t : "tudo"));
    const t = setTimeout(() => {
      if (focus.commentId) {
        document
          .getElementById(`comment-${focus.commentId}`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
        setHighlight(focus.commentId);
        setTimeout(() => setHighlight(null), 2500);
      }
      if (focus.composer) commentEditor.current?.commands.focus("end");
      if (focus.comments) tabsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 150);
    return () => clearTimeout(t);
  }, [focus]);

  const entries = useMemo(() => s.entries.filter((e) => e.taskId === id), [s.entries, id]);
  if (!task)
    return (
      <div className="relative flex h-full w-full max-w-[640px] flex-col items-center justify-center gap-3 border-l border-line bg-surface p-10 text-center text-[13px] text-ink-3 shadow-pop">
        {loadingDetails ? (
          "Carregando tarefa…"
        ) : (
          <>
            <span>
              Tarefa não encontrada. Ela pode ter sido excluída, ou você não tem acesso a ela.
            </span>
            <button className="btn-outline h-8 text-[12.5px]" onClick={onClose}>
              Fechar
            </button>
          </>
        )}
      </div>
    );

  const client = s.clients.find((c) => c.id === task.clientId);
  const parent = task.parentId ? s.tasks.find((t) => t.id === task.parentId) : undefined;
  const sections = s.sections
    .filter((x) => x.clientId === task.clientId)
    .sort((a, b) => a.order - b.order);
  const members = s.users;
  const worked =
    (archived.byTask.get(id) ?? 0) + entries.reduce((a, e) => a + entryHours(e, now), 0);
  // a delivery shows its own figures plus every step's (each entry counted once)
  const workedById = new Map<string, number>(archived.byTask);
  s.entries.forEach(
    (e) =>
      e.taskId && workedById.set(e.taskId, (workedById.get(e.taskId) ?? 0) + entryHours(e, now)),
  );
  const total = rollup(task, s.tasks, workedById);
  const hasSteps = total.steps.length > 0;
  // realized per tag on this task, against the reference frozen at the tag's first entry
  const byTag = (() => {
    const m = new Map<string, number>();
    entries.forEach((e) =>
      (e.tagIds.length ? e.tagIds : ["_"]).forEach((k) =>
        m.set(k, (m.get(k) ?? 0) + entryHours(e, now)),
      ),
    );
    return [...m.entries()]
      .map(([key, hours]) => {
        const tag = s.tags.find((t) => t.id === key);
        return {
          key,
          name: tag?.name ?? "Sem etiqueta",
          color: tag?.color ?? "#8A94A6",
          worked: hours,
          planned: task.tagBaselines?.[key] ?? null,
        };
      })
      .sort((a, b) => b.worked - a.worked);
  })();
  const runningHere = running?.taskId === id;
  const late = task.workDate && task.dueDate && task.workDate > task.dueDate;
  const up = (patch: Parameters<typeof s.updateTask>[1]) => s.updateTask(id, patch);
  const comments = s.comments.filter((c) => c.taskId === id);
  // completed occurrences of the same recurring task, newest completion first
  const seriesRoot = task.seriesId ?? task.id;
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const isSeries = !task.parentId && (!!task.recurrence || !!task.seriesId);
  const previous = isSeries
    ? s.tasks
        .filter(
          (t) =>
            t.id !== task.id &&
            (t.id === seriesRoot || t.seriesId === seriesRoot) &&
            doneIds.has(t.statusId),
        )
        .map((t) => ({ t, at: t.completedAt ?? t.workDate ?? t.dueDate ?? t.createdAt }))
        .sort((a, b) => b.at.localeCompare(a.at))
    : [];
  const activity = s.activity.filter((a) => a.taskId === id);

  const sendComment = async () => {
    const text = comment;
    const sendingFiles = files;
    if ((!text.replace(/<[^>]*>/g, "").trim() && !sendingFiles.length) || sending) return;
    setSending(true);
    const ok = await s.addComment(id, text, sendingFiles);
    setSending(false);
    if (!ok) {
      // the text stays in the editor (and in the draft) to try again
      toast.error("Não foi possível enviar o comentário.", {
        description: "O texto continua no campo. Confira a conexão e envie de novo.",
      });
      return;
    }
    savedDraft.current = "";
    // and in case a draft save of this same text was still on its way, clear it after
    useStore.getState().clearSentDraft(id, text);
    setFiles((cur) => cur.filter((f) => !sendingFiles.includes(f)));
    setComment((cur) => (cur === text ? "" : cur));
    if (commentEditor.current?.getHTML() === text) commentEditor.current.commands.clearContent();
  };
  const isDone = !!s.statuses.find((x) => x.id === task.statusId)?.done;
  // reopening puts the task back in progress (or the first open status)
  const reopenStatus =
    s.statuses.find((x) => x.name.toLowerCase() === "em andamento")?.id ??
    [...s.statuses].filter((x) => !x.done).sort((a, b) => a.order - b.order)[0]?.id;

  return (
    <div className="relative flex h-full w-full max-w-[640px] flex-col border-l border-line bg-surface shadow-pop animate-slide-in">
      {/* toolbar */}
      <div className="flex items-center gap-2 border-b border-line px-4 sm:px-5 h-14 shrink-0">
        {isDone ? (
          <button
            onClick={() => reopenStatus && up({ statusId: reopenStatus })}
            className="btn h-8 bg-ok/15 text-[12.5px] text-ok ring-1 ring-inset ring-ok/30 hover:bg-ok/25"
            title="Tarefa concluída — clique para reabrir"
          >
            <Check className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Concluída ·</span>
            <RotateCcw className="h-3.5 w-3.5" />
            Reabrir
          </button>
        ) : (
          <button
            onClick={() => changeStatus(id, s.statuses.find((x) => x.done)?.id ?? task.statusId)}
            className="btn-outline h-8 text-[12.5px]"
          >
            <Check className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Concluir</span>
          </button>
        )}
        <button
          onClick={() => up({ urgent: !task.urgent })}
          className={cn(
            "btn h-8 text-[12.5px]",
            task.urgent ? "bg-danger text-white" : "border border-line text-ink-2 hover:bg-hover",
          )}
        >
          <Flame className="h-3.5 w-3.5" />
          {task.urgent ? "Urgente" : "Marcar urgente"}
        </button>
        <div className="flex-1" />
        {runningHere ? (
          <button onClick={requestStop} className="btn h-8 bg-danger text-white text-[12.5px]">
            <Square className="h-3 w-3 fill-current" />
            <span>
              Parar<span className="hidden sm:inline"> timer</span>
            </span>
          </button>
        ) : (
          <button
            onClick={() =>
              requestStart({
                description: task.name,
                clientId: task.clientId,
                taskId: id,
                tagIds: task.tagIds,
              })
            }
            className="btn-primary h-8 text-[12.5px]"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>
              <span className="hidden sm:inline">Iniciar </span>timer
            </span>
          </button>
        )}
        <button
          className="icon-btn"
          onClick={() => {
            void navigator.clipboard
              .writeText(taskLink(id))
              .then(() => toast.success("Link da tarefa copiado."))
              .catch(() => toast.info(taskLink(id)));
          }}
          aria-label="Copiar link da tarefa"
          title="Copiar link da tarefa"
        >
          <Link2 className="h-4 w-4" />
        </button>
        <button
          className="icon-btn"
          onClick={() => setDuplicating(true)}
          aria-label="Duplicar tarefa"
          title="Duplicar tarefa"
        >
          <Copy className="h-4 w-4" />
        </button>
        {duplicating && <DuplicateModal task={task} onClose={() => setDuplicating(false)} />}
        {me.role === "admin" && (
          <button
            className="icon-btn"
            onClick={() => {
              if (confirm("Excluir esta tarefa?")) s.deleteTask(id);
            }}
            aria-label="Excluir"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Fechar">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="px-6 pt-5 pb-6 space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
            {client && (
              <Link
                to="/clientes/$id"
                params={{ id: client.id }}
                onClick={onClose}
                className="inline-flex items-center gap-2 rounded-md hover:text-ink hover:underline"
                title={`Abrir a página de ${client.name}`}
              >
                <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: client.color }} />
                {client.name}
              </Link>
            )}
            {!parent && <TransferClient task={task} />}
            <span>/</span>
            {parent ? (
              <button
                onClick={() => s.openTask(parent.id)}
                className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-2 py-0.5 font-medium text-brand hover:bg-brand/20"
                title="Abrir a tarefa principal"
              >
                <CornerUpLeft className="h-3.5 w-3.5" />
                Etapa de {parent.name}
              </button>
            ) : (
              <select
                value={task.sectionId}
                onChange={(e) => s.moveTask(id, e.target.value, null)}
                className="cursor-pointer bg-transparent text-ink-2 outline-none hover:text-ink"
              >
                {sections.map((x) => (
                  <option key={x.id} value={x.id} className="bg-raised">
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <SavedInput
            value={task.name}
            onSave={(v) => up({ name: v })}
            aria-label="Nome da tarefa"
            className="w-full bg-transparent font-display text-[22px] font-semibold outline-none rounded-md -mx-1 px-1 hover:bg-hover focus:bg-hover"
          />

          <div className="space-y-1.5">
            <Field label="Status">
              <StatusSelect value={task.statusId} onChange={(v) => changeStatus(id, v)} />
            </Field>
            <Field label="Responsável">
              <Popover
                trigger={
                  <button className="flex items-center gap-2 rounded-lg px-1.5 h-8 hover:bg-hover text-[13px]">
                    <Avatar user={s.people.find((u) => u.id === task.assigneeId)} size={24} />
                    {s.people.find((u) => u.id === task.assigneeId)?.name ?? (
                      <span className="text-ink-3">Sem responsável</span>
                    )}
                  </button>
                }
              >
                {(c) => (
                  <div className="w-56 p-1">
                    {members.map((u) => (
                      <button
                        key={u.id}
                        onClick={() => {
                          up({ assigneeId: u.id });
                          c();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover"
                      >
                        <Avatar user={u} size={22} />
                        {u.name}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        up({ assigneeId: null });
                        c();
                      }}
                      className="w-full rounded-md px-2 py-1.5 text-left text-[13px] text-ink-3 hover:bg-hover"
                    >
                      Remover responsável
                    </button>
                  </div>
                )}
              </Popover>
            </Field>
            <Field label="Data de trabalho" icon={<CalendarDays className="h-3.5 w-3.5" />}>
              <DateField
                variant="field"
                allowRepeat
                ariaLabel="Data de trabalho"
                placeholder="Sem data"
                value={{
                  date: task.workDate,
                  time: task.workTime ?? null,
                  recurrence: task.recurrence ?? null,
                }}
                onChange={(v) =>
                  up({
                    workDate: v.date,
                    workTime: v.date ? v.time : null,
                    recurrence: v.date ? (v.recurrence ?? null) : null,
                  })
                }
              />
            </Field>
            <Field label="Prazo máx." icon={<CalendarClock className="h-3.5 w-3.5" />}>
              <div className="flex items-center gap-2">
                <DateField
                  variant="field"
                  ariaLabel="Prazo máximo"
                  placeholder="Sem prazo"
                  value={{ date: task.dueDate, time: task.dueTime ?? null }}
                  onChange={(v) => up({ dueDate: v.date, dueTime: v.date ? v.time : null })}
                  tone={late ? "late" : undefined}
                />
                {late && (
                  <span className="flex items-center gap-1 text-[12px] text-danger">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Data de trabalho após o prazo
                  </span>
                )}
              </div>
            </Field>
            <Field label="Tema">
              <SavedInput
                value={task.tema}
                onSave={(v) => up({ tema: v })}
                className="input h-8"
                aria-label="Tema"
              />
            </Field>
            <Field
              label={hasSteps ? "Previsão geral" : "Estimativa"}
              icon={<Clock3 className="h-3.5 w-3.5" />}
            >
              {!hasSteps && task.plan ? (
                <span className="text-[13px] text-ink-2 tnum">
                  {fmtHM(task.plan.originalTotal)} distribuídas (referência)
                </span>
              ) : (
                <div className="flex items-center gap-2">
                  <HoursInput
                    value={hasSteps ? total.estimate : task.estimateHours}
                    onChange={(v) => up({ estimateHours: v })}
                    className="input h-8 w-28 text-left"
                    title={
                      hasSteps
                        ? "Previsão geral da entrega: não ocupa a pauta e não soma com as etapas"
                        : "Corrigir a estimativa (substitui o valor)"
                    }
                  />
                  <AddEstimate
                    current={task.estimateHours}
                    onAdd={(extra, note) => s.addEstimate(id, extra, note)}
                  />
                </div>
              )}
            </Field>
            {hasSteps && (
              <Field label="Trabalho direto" icon={<Clock3 className="h-3.5 w-3.5" />}>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-[13px] text-ink-2">
                    <input
                      type="checkbox"
                      checked={task.directHours != null}
                      onChange={(e) =>
                        e.target.checked
                          ? up({ directHours: 0 })
                          : (task.plan && s.setPlan(id, null), up({ directHours: null }))
                      }
                    />
                    Trabalho direto nesta tarefa
                  </label>
                  {task.directHours != null && !task.plan && (
                    <HoursInput
                      value={task.directHours}
                      onChange={(v) => up({ directHours: v })}
                      className="input h-8 w-28 text-left"
                      title="Horas de trabalho na própria tarefa (coordenação, por exemplo): ocupam a pauta do responsável"
                    />
                  )}
                  {task.directHours != null && task.plan && (
                    <span className="text-[13px] text-ink-2 tnum">
                      {fmtHM(task.plan.originalTotal)} distribuídas
                    </span>
                  )}
                </div>
              </Field>
            )}
            {(!hasSteps || task.directHours != null) && (
              <Field label="Distribuição" icon={<CalendarRange className="h-3.5 w-3.5" />}>
                <PlanEditor task={task} hasSteps={hasSteps} />
              </Field>
            )}
            <Field label="Etiquetas" icon={<TagIcon className="h-3.5 w-3.5" />}>
              <div className="w-full max-w-[320px]">
                <TaskTagsCell task={task} />
              </div>
            </Field>
            <Field label="Depende de" icon={<Link2 className="h-3.5 w-3.5" />}>
              <div className="flex flex-wrap items-center gap-1.5">
                {task.dependsOn.map((d) => {
                  const dt = s.tasks.find((x) => x.id === d);
                  const done = s.statuses.find((x) => x.id === dt?.statusId)?.done;
                  return (
                    <span
                      key={d}
                      className={cn(
                        "chip bg-raised border border-line",
                        done ? "text-ok" : "text-ink-2",
                      )}
                    >
                      {done ? <Check className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
                      {/* opens the task this one waits for */}
                      <button
                        className="max-w-[260px] truncate hover:underline"
                        onClick={() => dt && s.openTask(dt.id)}
                        title={
                          dt
                            ? `${taskPath(dt, s.tasks, s.clients)}${done ? " · concluída" : " · em aberto"} — clique para abrir`
                            : undefined
                        }
                      >
                        {dt ? taskPath(dt, s.tasks, s.clients, false) : "Tarefa removida"}
                      </button>
                      <button
                        aria-label="Remover dependência"
                        onClick={() => up({ dependsOn: task.dependsOn.filter((x) => x !== d) })}
                        className="ml-0.5 text-ink-3 hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
                <Popover
                  trigger={
                    <button className="chip text-ink-3 hover:text-ink hover:bg-hover">
                      <Plus className="h-3 w-3" />
                      Adicionar
                    </button>
                  }
                >
                  {(c) => (
                    <DependencyPicker
                      task={task}
                      onPick={(x) => {
                        up({ dependsOn: [...task.dependsOn, x] });
                        c();
                      }}
                    />
                  )}
                </Popover>
              </div>
            </Field>
          </div>

          {/* planned vs worked */}
          <div className="rounded-xl border border-line bg-raised p-4">
            <div className="mb-2.5 flex items-baseline justify-between">
              <span className="label">
                {hasSteps ? "Previsto × realizado (tarefa e etapas)" : "Previsto × realizado"}
              </span>
              <span className="text-[13px] text-ink-2 tnum">
                <b className="text-ink">{fmtHM(total.worked)}</b> de {fmtHM(total.estimate)}
              </span>
            </div>
            <EstimateBar estimate={total.estimate} worked={total.worked} />
            {hasSteps && (
              <div className="mt-2 space-y-0.5 text-[12px] text-ink-3 tnum">
                <p>
                  Previsto: etapas {fmtHM(total.distributed - directReference(task))}
                  {task.directHours != null && ` · trabalho direto ${fmtHM(directReference(task))}`}
                  {(() => {
                    const gap = total.estimate - total.distributed;
                    if (Math.abs(gap) < 1 / 120) return " · tudo distribuído";
                    return gap > 0
                      ? ` · ${fmtHM(gap)} ainda sem etapa`
                      : ` · ${fmtHM(-gap)} acima da previsão geral`;
                  })()}
                </p>
                <p>
                  Realizado: etapas {fmtHM(total.worked - worked)}
                  {worked > 0 && ` · nesta tarefa ${fmtHM(worked)}`}. Cada registro é contado uma
                  vez.
                </p>
              </div>
            )}
            {!hasSteps && !task.plan && tagRefs(task).length > 0 && (
              <p className="mt-2 text-[12px] text-ink-3 tnum">
                Previsto = soma das previsões por etiqueta
                {(task.tagBaselines?.["+"] ?? 0) > 0 &&
                  ` + ${fmtHM(task.tagBaselines!["+"]!)} acrescentadas`}
                . Na pauta agora: {fmtHM(task.estimateHours)}.
              </p>
            )}
            {byTag.length > 0 && (
              <div className="mt-3 border-t border-line pt-2.5">
                <div className="mb-1 text-[12px] text-ink-3">
                  Por etiqueta{hasSteps ? " (registros nesta tarefa)" : ""} · previsão guardada no
                  primeiro play (clique na previsão para corrigir)
                </div>
                <ul className="space-y-1">
                  {byTag.map((r) => {
                    const over = r.planned != null && r.planned > 0 && r.worked > r.planned;
                    return (
                      <li key={r.key} className="flex items-center gap-2 text-[13px] tnum">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ background: r.color }}
                        />
                        <span className="min-w-0 flex-1 truncate">{r.name}</span>
                        <span className={cn(over ? "font-medium text-warn" : "text-ink-2")}>
                          {fmtHM(r.worked)} {r.planned != null && r.planned > 0 ? "de" : "·"}
                        </span>
                        {/* corrects a forecast saved with the wrong Horas; entries stay as they are */}
                        <HoursInput
                          value={r.planned ?? 0}
                          onChange={(h) => s.setTagBaseline(id, r.key, h)}
                          className={cn(
                            "w-20 text-right",
                            over ? "font-medium text-warn" : "text-ink-2",
                          )}
                          title="Clique para corrigir a previsão desta etiqueta (os registros não mudam)"
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          <div>
            <div className="label mb-2">Descrição</div>
            <RichTextEditor
              key={task.id}
              value={task.description}
              onBlur={(html) => html !== task.description && up({ description: html })}
              placeholder="Adicione detalhes, links do briefing, referências…"
              mentions
            />
          </div>

          <Attachments task={task} />

          {!parent && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="label flex items-center gap-1.5">
                  <ListTree className="h-3.5 w-3.5" />
                  Etapas (subtarefas)
                </span>
                {total.steps.length > 0 && (
                  <span className="text-[12px] text-ink-3 tnum">
                    {
                      total.steps.filter((x) => s.statuses.find((st) => st.id === x.statusId)?.done)
                        .length
                    }
                    /{total.steps.length} concluídas
                  </span>
                )}
              </div>
              <div className="overflow-hidden rounded-xl border border-line">
                {total.steps.map((st, i) => (
                  <StepRow
                    key={st.id}
                    step={st}
                    worked={workedById.get(st.id) ?? 0}
                    first={i === 0}
                    last={i === total.steps.length - 1}
                    onMove={(dir) => {
                      // swap positions with the neighbour; other deliveries and the template are untouched
                      const other = total.steps[i + dir];
                      if (!other) return;
                      s.updateTask(st.id, {
                        order: other.order === st.order ? st.order + dir : other.order,
                      });
                      s.updateTask(other.id, { order: st.order });
                    }}
                    onDelete={() => {
                      if (
                        confirm(
                          `Excluir a etapa "${st.name}"? As horas já registradas nela continuam no relatório.`,
                        )
                      )
                        s.deleteTask(st.id);
                    }}
                  />
                ))}
                <div className="flex h-10 items-center gap-2.5 px-3">
                  <Plus className="h-4 w-4 text-ink-3" />
                  <input
                    value={newStep}
                    onChange={(e) => setNewStep(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newStep.trim()) {
                        s.addSubtask(id, newStep.trim());
                        setNewStep("");
                      }
                    }}
                    placeholder="Adicionar etapa e pressionar Enter"
                    className="flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-ink-3"
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[12px] text-ink-3">
                Cada etapa tem responsável, datas, status e estimativa próprios e aparece na pauta
                de quem a executa.
              </p>
            </div>
          )}
        </div>

        {/* tabs */}
        <div ref={tabsRef} className="scroll-mt-2 border-t border-line bg-bg/40">
          <div className="flex flex-wrap gap-1 px-5 pt-3">
            {(
              [
                ["tudo", "Comentários + histórico"],
                [
                  "comentarios",
                  `Comentários (${loadingDetails ? (task.commentCount ?? 0) : comments.length})`,
                ],
                ["atividade", "Histórico"],
                ["horas", `Registros de horas (${entries.length})`],
                ...(isSeries
                  ? ([
                      [
                        "anteriores",
                        `Tarefas anteriores (${loadingSeries ? "…" : previous.length})`,
                      ],
                    ] as const)
                  : []),
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={cn(
                  "h-9 px-3 text-[13px] font-medium border-b-2 -mb-px",
                  tab === k
                    ? "border-brand text-ink"
                    : "border-transparent text-ink-3 hover:text-ink",
                )}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="px-6 py-4 space-y-4">
            {(tab === "tudo" || tab === "comentarios" || tab === "atividade") && (
              <Conversation
                mode={tab}
                comments={comments}
                activity={activity}
                files={task.attachments ?? []}
                highlight={highlight}
                loading={loadingDetails}
                showAll={showAll}
                onShowAll={() => setShowAll(true)}
              />
            )}
            {tab === "anteriores" && (
              <div className="rounded-xl border border-line">
                <ul className="divide-y divide-line">
                  {previous.slice(0, prevLimit).map(({ t, at }) => {
                    const count = commentCount(t, s.comments);
                    return (
                      <li key={t.id} className="flex items-center gap-2 px-3 py-2.5 text-[13px]">
                        <button
                          onClick={() => s.openTask(t.id)}
                          className="min-w-0 truncate text-left font-medium hover:text-brand hover:underline"
                        >
                          {t.name}
                        </button>
                        <span className="shrink-0 text-ink-3">
                          · Concluída em {format(parseISO(at), "dd/MM/yyyy")} ·
                        </span>
                        <button
                          onClick={() => s.openTask(t.id, { comments: true })}
                          className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-ink-2 hover:bg-hover hover:text-brand"
                          aria-label={`Abrir a conversa de ${t.name} (${count} comentários)`}
                          title="Abrir a conversa"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span className="tnum">({count})</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {!previous.length && (
                  <p className="p-3 text-[13px] text-ink-3">
                    Nenhuma tarefa anterior concluída nesta sequência ainda.
                  </p>
                )}
                {previous.length > prevLimit && (
                  <button
                    onClick={() => setPrevLimit((n) => n + PREV_PAGE)}
                    className="w-full border-t border-line py-2 text-[12.5px] font-medium text-brand hover:bg-hover"
                  >
                    Carregar mais
                  </button>
                )}
              </div>
            )}
            {tab === "horas" && (
              <div className="divide-y divide-line rounded-xl border border-line">
                {entries.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
                    <Avatar user={s.people.find((u) => u.id === e.userId)} size={22} />
                    <span className="flex-1 truncate">{e.description}</span>
                    <span className="text-ink-3">
                      {formatDistanceToNow(parseISO(e.start), { locale: ptBR, addSuffix: true })}
                    </span>
                    <span className="tnum font-medium w-14 text-right">
                      {e.end ? (
                        fmtClock(entrySeconds(e))
                      ) : (
                        <span className="text-danger">ativo</span>
                      )}
                    </span>
                  </div>
                ))}
                {!entries.length && (
                  <p className="p-3 text-ink-3 text-[13px]">
                    Nenhuma hora registrada nesta tarefa.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* comment composer */}
      <div
        className="border-t border-line p-4 flex items-end gap-2 shrink-0 bg-surface"
        onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          addFiles([...e.dataTransfer.files]);
        }}
      >
        <Avatar user={me} size={30} />
        <div className="min-w-0 flex-1">
          <div className="max-h-24 overflow-y-auto">
            <PendingFiles
              files={files}
              onRemove={(i) => setFiles((f) => f.filter((_, k) => k !== i))}
            />
          </div>
          {picker.input}
          <RichTextEditor
            value={comment}
            onChange={setComment}
            mentions
            minHeight={44}
            placeholder="Comente ou digite @ para mencionar alguém…"
            onSubmit={() => void sendComment()}
            editorRef={commentEditor}
            onFiles={addFiles}
            // grows with the text, then scrolls inside; on short screens it stays small enough
            // for the task above and the "Enviar" button below to remain on screen
            maxHeight="min(30dvh, 280px)"
          />
          <div className="flex items-center justify-between px-1 pt-1.5">
            <div className="flex items-center">
              <button
                className="icon-btn h-7 w-7"
                onClick={picker.open}
                aria-label="Anexar arquivos ao comentário"
                title="Anexar arquivos (ou arraste para a caixa de comentário)"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <Popover
                trigger={
                  <button
                    className="icon-btn h-7 w-7"
                    aria-label="Mencionar"
                    title="Mencionar (ou digite @)"
                  >
                    <AtSign className="h-4 w-4" />
                  </button>
                }
              >
                {(c) => (
                  <div className="w-52 p-1">
                    {s.users.map((u) => (
                      <button
                        key={u.id}
                        onClick={() => {
                          commentEditor.current
                            ?.chain()
                            .focus()
                            .insertContent([
                              { type: "mention", attrs: { id: u.id, label: u.name } },
                              { type: "text", text: " " },
                            ])
                            .run();
                          c();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover"
                      >
                        <Avatar user={u} size={20} />
                        {u.name}
                      </button>
                    ))}
                  </div>
                )}
              </Popover>
            </div>
            <span className="text-[11.5px] text-ink-3">
              {comment && comment === savedDraft.current && comment.replace(/<[^>]*>/g, "").trim()
                ? "Rascunho salvo · "
                : ""}
              Ctrl+Enter envia
            </span>
            <button
              onClick={() => void sendComment()}
              disabled={(!comment.replace(/<[^>]*>/g, "").trim() && !files.length) || sending}
              className="btn-primary h-7 px-3 text-[12px]"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? "Enviando…" : "Enviar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** One step of a delivery, editable in place; click the name to open it. */
function StepRow({
  step,
  worked,
  first,
  last,
  onMove,
  onDelete,
}: {
  step: Task;
  worked: number;
  first: boolean;
  last: boolean;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const updateTask = useStore((s) => s.updateTask);
  const openTask = useStore((s) => s.openTask);
  const done = useTaskDone(step);
  return (
    <div className="group flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-1.5 last:border-b-0 hover:bg-hover/50">
      <DoneToggle task={step} />
      <button
        onClick={() => openTask(step.id)}
        title={step.name}
        className={cn(
          // the name keeps its room (wrapping when long); the controls move to the next line
          "min-w-[160px] flex-1 basis-[200px] break-words text-left text-[13.5px] leading-snug hover:underline",
          done && "text-ink-3 line-through",
        )}
      >
        {step.name}
      </button>
      <AssigneePicker task={step} withName={false} />
      <DateField
        variant="compact"
        ariaLabel={`Data de trabalho de ${step.name}`}
        placeholder="Data de trabalho"
        value={{ date: step.workDate, time: step.workTime ?? null }}
        onChange={(v) =>
          updateTask(step.id, { workDate: v.date, workTime: v.date ? v.time : null })
        }
      />
      <StatusSelect value={step.statusId} onChange={(v) => changeStatus(step.id, v)} />
      <span
        className="w-[86px] text-right text-[12px] text-ink-3 tnum"
        title="Trabalhado / estimado"
      >
        {fmtHM(worked)} / {fmtHM(reference(step))}
      </span>
      <span className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <button
          disabled={first}
          onClick={() => onMove(-1)}
          className="icon-btn h-7 w-7 disabled:opacity-30"
          aria-label={`Subir ${step.name}`}
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          disabled={last}
          onClick={() => onMove(1)}
          className="icon-btn h-7 w-7 disabled:opacity-30"
          aria-label={`Descer ${step.name}`}
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onDelete}
          className="icon-btn h-7 w-7 hover:text-danger"
          aria-label={`Excluir ${step.name}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  );
}

/** sends a delivery (and its steps, comments, history and hours) to another client */
function TransferClient({ task }: { task: Task }) {
  const clients = useStore((s) => s.clients);
  const steps = useStore((s) => s.tasks.filter((t) => t.parentId === task.id).length);
  const moveTaskToClient = useStore((s) => s.moveTaskToClient);
  const others = clients
    .filter((c) => !c.archived && c.id !== task.clientId)
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Popover
      trigger={
        <button
          className="icon-btn h-6 w-6"
          aria-label="Transferir para outro cliente"
          title="Transferir para outro cliente"
        >
          <ArrowRightLeft className="h-3.5 w-3.5" />
        </button>
      }
    >
      {(close) => (
        <SearchList<Client>
          items={others}
          placeholder="Transferir para o cliente…"
          filter={(x, q) => norm(x.name).includes(q)}
          empty="Nenhum cliente encontrado."
          onPick={(x) => {
            close();
            const what = steps
              ? `as ${steps} etapa${steps > 1 ? "s" : ""}, os comentários, o histórico e as horas vão junto`
              : "os comentários, o histórico e as horas vão junto";
            if (
              confirm(
                `Transferir "${task.name}" para ${x.name}? A tarefa continua a mesma; ${what}.`,
              )
            )
              moveTaskToClient(task.id, x.id);
          }}
          render={(x) => (
            <>
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
                style={{ background: x.color }}
              />
              <span className="flex-1 truncate">{x.name}</span>
            </>
          )}
        />
      )}
    </Popover>
  );
}

/** "Duplicar tarefa": shows what is copied before creating the copy */
function DuplicateModal({ task, onClose }: { task: Task; onClose: () => void }) {
  const stepCount = useStore((s) => s.tasks.filter((t) => t.parentId === task.id).length);
  const assignee = useStore((s) => s.people.find((u) => u.id === task.assigneeId));
  const duplicateTask = useStore((s) => s.duplicateTask);
  const openTask = useStore((s) => s.openTask);
  const [name, setName] = useState(`${task.name} (cópia)`);
  const [steps, setSteps] = useState(false);
  const [withAssignee, setWithAssignee] = useState(false);
  const [dates, setDates] = useState(false);
  const hasDates = !!(task.workDate || task.dueDate);
  const fmt = (d: string | null) => (d ? format(parseISO(d), "dd/MM") : null);
  const when = [
    fmt(task.workDate) && `trabalho ${fmt(task.workDate)}`,
    fmt(task.dueDate) && `prazo ${fmt(task.dueDate)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const option = (
    on: boolean,
    set: (v: boolean) => void,
    label: string,
    hint: string,
    disabled = false,
  ) => (
    <label
      className={cn(
        "flex items-start gap-2.5 rounded-lg px-2 py-1.5",
        disabled ? "opacity-50" : "cursor-pointer hover:bg-hover",
      )}
    >
      <input
        type="checkbox"
        checked={on}
        disabled={disabled}
        onChange={(e) => set(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[rgb(var(--brand))]"
      />
      <span>
        <span className="block text-[13.5px]">{label}</span>
        <span className="block text-[12px] text-ink-3">{hint}</span>
      </span>
    </label>
  );
  const run = () => {
    const id = duplicateTask(task.id, { name, steps, assignee: withAssignee, dates });
    onClose();
    if (id) {
      toast.success("Tarefa duplicada.");
      openTask(id);
    }
  };
  return (
    <Modal open onClose={onClose} title="Duplicar tarefa" width={480}>
      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="label">Nome da cópia</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && run()}
            className="input"
          />
        </label>
        <div>
          <div className="label mb-1.5">Sempre copiados</div>
          <p className="px-2 text-[13px] text-ink-2">
            Título, descrição, etiquetas e estimativa de horas
          </p>
        </div>
        <div>
          <div className="label mb-1">Copiar também</div>
          {!task.parentId &&
            option(
              steps,
              setSteps,
              `Subtarefas${stepCount ? ` (${stepCount})` : ""}`,
              stepCount
                ? "Criadas como novas etapas da cópia, com status Pendente"
                : "Esta tarefa não tem subtarefas",
              !stepCount,
            )}
          {option(
            withAssignee,
            setWithAssignee,
            "Responsável",
            assignee ? assignee.name : "Sem responsável",
            !task.assigneeId,
          )}
          {option(dates, setDates, "Datas", hasDates ? when : "Sem datas", !hasDates)}
        </div>
        <p className="text-[12px] text-ink-3">
          A cópia começa como Pendente. Recorrência, comentários, histórico e registros de horas
          ficam na tarefa original.
        </p>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={run} disabled={!name.trim()}>
            Duplicar
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** picks the task this one waits for: searchable, with the step's main task and status */
function DependencyPicker({ task, onPick }: { task: Task; onPick: (id: string) => void }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const list = s.tasks
    .filter(
      (x) =>
        x.clientId === task.clientId &&
        x.id !== task.id &&
        x.parentId !== task.id &&
        !task.dependsOn.includes(x.id),
    )
    .filter((x) => !q || norm(taskPath(x, s.tasks, s.clients, false)).includes(norm(q)))
    .sort((a, b) => Number(doneIds.has(a.statusId)) - Number(doneIds.has(b.statusId)))
    .slice(0, 80);
  return (
    <div className="w-80 p-1">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar tarefa ou etapa"
        className="input mb-1 h-8 w-full text-[13px]"
      />
      <div className="max-h-64 overflow-y-auto">
        {list.map((x) => {
          const parent = x.parentId ? s.tasks.find((p) => p.id === x.parentId) : undefined;
          const status = s.statuses.find((st) => st.id === x.statusId);
          return (
            <button
              key={x.id}
              onClick={() => onPick(x.id)}
              className="w-full rounded-md px-2 py-1.5 text-left hover:bg-hover"
            >
              <div className="truncate text-[13px]">{x.name}</div>
              <div className="truncate text-[11.5px] text-ink-3">
                {parent ? `Etapa de ${parent.name}` : "Tarefa principal"}
                {status ? ` · ${status.name}` : ""}
              </div>
            </button>
          );
        })}
        {!list.length && <p className="px-2 py-2 text-[12.5px] text-ink-3">Nenhuma tarefa.</p>}
      </div>
    </div>
  );
}
