import { useRef } from "react";
import { Eye, EyeOff, FileText, Paperclip, X } from "lucide-react";
import { useIsGuest, useMe, useStore } from "@/store/useStore";
import type { Task } from "@/lib/types";
import { cn } from "@/lib/utils";

const size = (b: number) =>
  b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`;

const isImage = (name: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(name);

export function Attachments({ task }: { task: Task }) {
  const me = useMe();
  const guest = useIsGuest();
  const addAttachments = useStore((s) => s.addAttachments);
  const removeAttachment = useStore((s) => s.removeAttachment);
  const openAttachment = useStore((s) => s.openAttachment);
  const setAttachmentGuest = useStore((s) => s.setAttachmentGuest);
  // the client has guests? then each file can be shared with them
  const hasGuests = useStore((s) =>
    s.people.some(
      (u) => u.role === "convidado" && u.active !== false && u.guestClientId === task.clientId,
    ),
  );
  const ref = useRef<HTMLInputElement>(null);
  // guests only ever receive the files marked for them (the database filters the same way)
  const list = (task.attachments ?? []).filter((a) => !guest || a.guestVisible);

  const add = (files: FileList | null) => {
    if (files?.length) addAttachments(task.id, [...files]);
  };

  if (guest && !list.length) return null;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="label">{guest ? "Arquivos" : "Anexos"}</span>
        {!guest && (
          <button onClick={() => ref.current?.click()} className="btn-ghost h-7 px-2 text-[12px]">
            <Paperclip className="h-3.5 w-3.5" />
            Anexar
          </button>
        )}
        {!guest && (
          <input
            ref={ref}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        )}
      </div>
      <div
        onDragOver={(e) => !guest && e.preventDefault()}
        onDrop={(e) => {
          if (guest) return;
          e.preventDefault();
          add(e.dataTransfer.files);
        }}
        className="flex flex-wrap gap-2"
      >
        {list.map((a) => (
          <div
            key={a.id}
            className="group flex items-center gap-2.5 rounded-xl border border-line bg-raised px-3 py-2"
          >
            {a.url.startsWith("data:image") ? (
              <img src={a.url} alt="" className="h-8 w-8 rounded object-cover" />
            ) : (
              <FileText className={isImage(a.name) ? "h-5 w-5 text-cyan" : "h-5 w-5 text-brand"} />
            )}
            <button
              onClick={() => openAttachment(a)}
              className="max-w-[180px] text-left leading-tight"
            >
              <span className="block truncate text-[12.5px] hover:underline">{a.name}</span>
              <span className="text-[11px] text-ink-3">
                {size(a.size)}
                {!guest && hasGuests && a.guestVisible && " · visível ao cliente"}
              </span>
            </button>
            {!guest && hasGuests && (
              <button
                onClick={() => setAttachmentGuest(task.id, a.id, !a.guestVisible)}
                className={cn(
                  "grid h-6 w-6 place-items-center rounded-md hover:bg-hover",
                  a.guestVisible ? "text-brand" : "text-ink-3",
                )}
                aria-label={
                  a.guestVisible
                    ? "Ocultar dos convidados do cliente"
                    : "Liberar para os convidados do cliente"
                }
                title={
                  a.guestVisible
                    ? "Visível aos convidados — clique para ocultar"
                    : "Liberar para os convidados do cliente"
                }
                aria-pressed={!!a.guestVisible}
              >
                {a.guestVisible ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {!guest && (a.uploadedBy === me.id || me.role === "admin") && (
              <button
                onClick={() => removeAttachment(task.id, a)}
                className="text-ink-3 opacity-0 group-hover:opacity-100 hover:text-danger"
                aria-label="Remover anexo"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {!list.length && (
          <button
            onClick={() => ref.current?.click()}
            className="w-full rounded-xl border border-dashed border-line py-3 text-[12.5px] text-ink-3 hover:border-brand hover:text-ink"
          >
            Arraste arquivos aqui ou clique para anexar
          </button>
        )}
      </div>
      {!guest && hasGuests && list.length > 0 && (
        <p className="mt-1.5 text-[11.5px] text-ink-3">
          <Eye className="mr-1 inline h-3 w-3" />
          Os convidados deste cliente só veem os arquivos liberados.
        </p>
      )}
    </div>
  );
}
