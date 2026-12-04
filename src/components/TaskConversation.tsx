// The task's conversation: comments (edit, pin, delete, attached files) and the history,
// shown together in one timeline or separately.
import { useMemo, useRef, useState } from "react";
import { formatDistanceToNow, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  ChevronUp,
  FileText,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useMe, useStore } from "@/store/useStore";
import type { Activity, Attachment, Comment } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Avatar, Popover } from "./common";
import { RichTextEditor, RichTextView } from "./RichText";

/** how many entries a long conversation shows before "Mostrar comentários anteriores" */
export const RECENT_ITEMS = 8;

const ago = (iso: string) => formatDistanceToNow(parseISO(iso), { locale: ptBR, addSuffix: true });
const exact = (iso: string) => format(parseISO(iso), "dd/MM/yyyy 'às' HH:mm");
const fileSize = (b: number) =>
  b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.ceil(b / 1024))} KB`;

/** files sent with a comment */
export function CommentFiles({ files }: { files: Attachment[] }) {
  const openAttachment = useStore((s) => s.openAttachment);
  if (!files.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {files.map((a) => (
        <button
          key={a.id}
          onClick={() => openAttachment(a)}
          className="flex max-w-[240px] items-center gap-2 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-left text-[12.5px] hover:border-brand/50"
          title={`Abrir ${a.name}`}
        >
          <FileText className="h-4 w-4 shrink-0 text-brand" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{a.name}</span>
            <span className="block text-[11px] text-ink-3">{fileSize(a.size)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function CommentItem({
  comment: c,
  files,
  highlight,
}: {
  comment: Comment;
  files: Attachment[];
  highlight?: boolean;
}) {
  const me = useMe();
  const author = useStore((s) => s.people.find((x) => x.id === c.userId));
  const pinner = useStore((s) => (c.pinnedBy ? s.people.find((x) => x.id === c.pinnedBy) : null));
  const editComment = useStore((s) => s.editComment);
  const deleteComment = useStore((s) => s.deleteComment);
  const pinComment = useStore((s) => s.pinComment);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.text);
  const [saving, setSaving] = useState(false);
  const mine = c.userId === me.id;

  const save = async () => {
    if (!draft.replace(/<[^>]*>/g, "").trim() && !files.length) return;
    if (draft === c.text) return setEditing(false);
    setSaving(true);
    const ok = await editComment(c.id, draft);
    setSaving(false);
    if (ok) setEditing(false);
    else toast.error("Não foi possível salvar a edição. O texto continua no campo.");
  };

  return (
    <div
      id={`comment-${c.id}`}
      className={cn(
        "group/comment -mx-2 flex gap-3 rounded-lg px-2 py-1 transition-colors duration-700",
        highlight && "bg-brand/15",
        c.pending && "opacity-60",
      )}
    >
      <Avatar user={author} size={30} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[13px]">
          <b className="font-semibold">{author?.name}</b>
          <span
            className="text-[12px] text-ink-3"
            title={c.pending ? undefined : exact(c.createdAt)}
          >
            · {c.pending ? "enviando…" : ago(c.createdAt)}
            {c.editedAt && <span title={`Editado em ${exact(c.editedAt)}`}> · editado</span>}
          </span>
          {c.pinnedAt && (
            <span
              className="ml-1 inline-flex items-center gap-1 rounded-md bg-brand/10 px-1.5 py-0.5 text-[11px] font-medium text-brand"
              title={pinner ? `Fixado por ${pinner.name}` : "Fixado"}
            >
              <Pin className="h-3 w-3" />
              Fixado
            </span>
          )}
          {!c.pending && !editing && (
            <Popover
              align="right"
              trigger={
                <button
                  className="icon-btn ml-auto h-7 w-7 opacity-0 transition-opacity focus:opacity-100 group-hover/comment:opacity-100"
                  aria-label="Ações do comentário"
                  title="Ações do comentário"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              }
            >
              {(close) => (
                <div className="w-48 p-1 text-[13px]">
                  {mine && (
                    <button
                      onClick={() => {
                        setDraft(c.text);
                        setEditing(true);
                        close();
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </button>
                  )}
                  <button
                    onClick={() => {
                      pinComment(c.id, !c.pinnedAt);
                      close();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
                  >
                    {c.pinnedAt ? (
                      <PinOff className="h-3.5 w-3.5" />
                    ) : (
                      <Pin className="h-3.5 w-3.5" />
                    )}
                    {c.pinnedAt ? "Desafixar" : "Fixar no topo"}
                  </button>
                  {mine && (
                    <button
                      onClick={() => {
                        close();
                        if (
                          confirm(
                            files.length
                              ? "Excluir este comentário e os arquivos enviados com ele?"
                              : "Excluir este comentário?",
                          )
                        )
                          deleteComment(c.id);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir
                    </button>
                  )}
                </div>
              )}
            </Popover>
          )}
        </div>
        {editing ? (
          <div className="mt-1 space-y-1.5">
            <RichTextEditor
              value={draft}
              onChange={setDraft}
              mentions
              autoFocus
              minHeight={44}
              maxHeight="40vh"
              onSubmit={() => void save()}
            />
            <div className="flex justify-end gap-2">
              <button className="btn-ghost h-7 px-3 text-[12px]" onClick={() => setEditing(false)}>
                Cancelar
              </button>
              <button
                className="btn-primary h-7 px-3 text-[12px]"
                disabled={saving}
                onClick={() => void save()}
              >
                {saving ? "Salvando…" : "Salvar"}
              </button>
            </div>
          </div>
        ) : (
          c.text && <RichTextView html={c.text} className="mt-0.5 text-ink-2" />
        )}
        <CommentFiles files={files} />
      </div>
    </div>
  );
}

function ActivityItem({ a }: { a: Activity }) {
  const user = useStore((s) => s.people.find((u) => u.id === a.userId));
  return (
    <div className="flex items-start gap-3 py-0.5 pl-[11px] text-[12.5px] text-ink-3">
      <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-line ring-4 ring-bg/40" />
      <span className="min-w-0">
        <b className="font-medium text-ink-2">{user?.name ?? "Sistema"}</b> {a.text}
        <span title={exact(a.createdAt)}> · {ago(a.createdAt)}</span>
      </span>
    </div>
  );
}

type Item = { kind: "comment"; c: Comment } | { kind: "activity"; a: Activity };

/**
 * Comments, history, or both in chronological order. Pinned comments are repeated at the top;
 * long conversations open on the latest entries.
 */
export function Conversation({
  mode,
  comments,
  activity,
  files,
  highlight,
  loading,
  showAll,
  onShowAll,
}: {
  mode: "tudo" | "comentarios" | "atividade";
  comments: Comment[];
  activity: Activity[];
  files: Attachment[];
  highlight: string | null;
  loading: boolean;
  showAll: boolean;
  onShowAll: () => void;
}) {
  const filesOf = useMemo(() => {
    const m = new Map<string, Attachment[]>();
    files.forEach((a) => a.commentId && m.set(a.commentId, [...(m.get(a.commentId) ?? []), a]));
    return m;
  }, [files]);
  const items: Item[] = useMemo(() => {
    const list: Item[] = [
      ...(mode !== "atividade" ? comments.map((c) => ({ kind: "comment" as const, c })) : []),
      ...(mode !== "comentarios" ? activity.map((a) => ({ kind: "activity" as const, a })) : []),
    ];
    const at = (x: Item) => (x.kind === "comment" ? x.c.createdAt : x.a.createdAt);
    return list.sort((x, y) => at(x).localeCompare(at(y)));
  }, [mode, comments, activity]);
  const pinned = mode === "atividade" ? [] : comments.filter((c) => c.pinnedAt);
  // a comment the person came to see (notification) is never hidden
  const focusIdx = highlight
    ? items.findIndex((x) => x.kind === "comment" && x.c.id === highlight)
    : -1;
  const cut = showAll ? 0 : Math.max(0, items.length - RECENT_ITEMS);
  const from = focusIdx >= 0 ? Math.min(cut, focusIdx) : cut;
  const hidden = items.slice(0, from);
  const hiddenComments = hidden.filter((x) => x.kind === "comment").length;

  if (loading && !items.length)
    return (
      <p className="text-[13px] text-ink-3">
        {mode === "atividade" ? "Carregando histórico…" : "Carregando comentários…"}
      </p>
    );
  return (
    <div className="space-y-2">
      {pinned.length > 0 && (
        <div className="rounded-xl border border-brand/25 bg-brand/5 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-brand">
            <Pin className="h-3 w-3" />
            Fixados
          </div>
          {pinned.map((c) => (
            <CommentItem key={`pin-${c.id}`} comment={c} files={filesOf.get(c.id) ?? []} />
          ))}
        </div>
      )}
      {hidden.length > 0 && (
        <button
          onClick={onShowAll}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line py-2 text-[12.5px] font-medium text-brand hover:bg-hover"
        >
          <ChevronUp className="h-3.5 w-3.5" />
          {mode === "atividade"
            ? `Mostrar histórico anterior (${hidden.length})`
            : `Mostrar comentários anteriores (${hiddenComments}${
                mode === "tudo" && hidden.length > hiddenComments
                  ? ` + ${hidden.length - hiddenComments} do histórico`
                  : ""
              })`}
        </button>
      )}
      {items
        .slice(from)
        .map((x) =>
          x.kind === "comment" ? (
            <CommentItem
              key={x.c.id}
              comment={x.c}
              files={filesOf.get(x.c.id) ?? []}
              highlight={highlight === x.c.id}
            />
          ) : (
            <ActivityItem key={x.a.id} a={x.a} />
          ),
        )}
      {!items.length && (
        <p className="text-[13px] text-ink-3">
          {mode === "atividade"
            ? "Sem histórico ainda."
            : mode === "comentarios"
              ? "Nenhum comentário ainda."
              : "Nenhum comentário ou alteração ainda."}
        </p>
      )}
    </div>
  );
}

/** files waiting to be sent with the comment */
export function PendingFiles({
  files,
  onRemove,
}: {
  files: File[];
  onRemove: (i: number) => void;
}) {
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 px-1 pb-1.5">
      {files.map((f, i) => (
        <span
          key={`${f.name}-${i}`}
          className="flex max-w-[220px] items-center gap-1.5 rounded-lg border border-line bg-raised px-2 py-1 text-[12px]"
        >
          <Paperclip className="h-3.5 w-3.5 shrink-0 text-ink-3" />
          <span className="truncate">{f.name}</span>
          <button
            onClick={() => onRemove(i)}
            className="text-ink-3 hover:text-danger"
            aria-label={`Remover ${f.name}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

/** a hidden file input opened by a button */
export function useFilePicker(onPick: (files: File[]) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      multiple
      className="hidden"
      onChange={(e) => {
        if (e.target.files?.length) onPick([...e.target.files]);
        e.target.value = "";
      }}
    />
  );
  return { open: () => ref.current?.click(), input };
}
