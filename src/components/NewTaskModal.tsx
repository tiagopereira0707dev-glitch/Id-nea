import { useEffect, useState } from "react";
import { FileStack, ListTree } from "lucide-react";
import { useMe, useStore } from "@/store/useStore";
import { cn, fmtHM } from "@/lib/utils";
import { Avatar, Modal } from "./common";
import { ClientPicker } from "./TimerBar";

/**
 * New task: pick the client and a template (or start from scratch). A template creates
 * the task and one subtask per step — a copy that can be customised freely afterwards.
 */
export function NewTaskModal({
  open,
  onClose,
  clientId: fixedClient,
  sectionId: fixedSection,
}: {
  open: boolean;
  onClose: () => void;
  clientId?: string | undefined;
  sectionId?: string | undefined;
}) {
  const s = useStore();
  const me = useMe();
  const [clientId, setClientId] = useState<string | null>(fixedClient ?? null);
  const [sectionId, setSectionId] = useState<string>("");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(me.id);

  const sections = s.sections
    .filter((x) => x.clientId === clientId)
    .sort((a, b) => a.order - b.order);
  const template = s.templates.find((t) => t.id === templateId);
  const client = s.clients.find((c) => c.id === clientId);
  const members = s.users.filter((u) => client?.memberIds.includes(u.id));

  useEffect(() => {
    if (!open) return;
    setClientId(fixedClient ?? null);
    setTemplateId(null);
    setName("");
    setAssigneeId(me.id);
  }, [open, fixedClient, me.id]);
  useEffect(() => {
    setSectionId(
      fixedSection && sections.some((x) => x.id === fixedSection)
        ? fixedSection
        : (sections[0]?.id ?? ""),
    );
  }, [clientId, fixedSection]); // eslint-disable-line react-hooks/exhaustive-deps

  const valid = !!clientId && !!sectionId && !!name.trim();
  const create = () => {
    if (!valid) return;
    const id = s.createTask({
      clientId: clientId!,
      sectionId,
      name: name.trim(),
      templateId,
      assigneeId,
    });
    onClose();
    s.openTask(id);
  };

  return (
    <Modal open={open} onClose={onClose} title="Nova tarefa" width={560}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="label">Cliente</span>
            <div className="rounded-lg border border-line bg-raised px-1">
              <ClientPicker value={clientId} onChange={setClientId} />
            </div>
          </div>
          <label className="space-y-1.5">
            <span className="label">Seção</span>
            <select
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              className="input h-[38px]"
              disabled={!sections.length}
            >
              {sections.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="label">Modelo</span>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              onClick={() => setTemplateId(null)}
              className={cn(
                "rounded-xl border p-3 text-left text-[13px]",
                !templateId ? "border-brand bg-brand/10" : "border-line hover:bg-hover",
              )}
            >
              <div className="font-medium">Começar do zero</div>
              <div className="text-[12px] text-ink-3">
                Tarefa simples; etapas podem ser adicionadas depois.
              </div>
            </button>
            {s.templates
              .slice()
              .sort((a, b) => a.order - b.order)
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setTemplateId(t.id);
                    if (!name.trim()) setName(t.name);
                  }}
                  className={cn(
                    "rounded-xl border p-3 text-left text-[13px]",
                    templateId === t.id ? "border-brand bg-brand/10" : "border-line hover:bg-hover",
                  )}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    <FileStack className="h-3.5 w-3.5 text-brand" />
                    {t.name}
                  </div>
                  <div className="text-[12px] text-ink-3">
                    {t.steps.length} etapas ·{" "}
                    {fmtHM(t.estimateHours + t.steps.reduce((a, x) => a + x.estimateHours, 0))}
                  </div>
                </button>
              ))}
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="label">Nome da tarefa</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
            placeholder="Ex.: Site institucional"
            className="input"
          />
        </label>

        <div className="space-y-1.5">
          <span className="label">Responsável pela tarefa {template && "(coordenação)"}</span>
          <div className="flex flex-wrap gap-1.5">
            {members.map((u) => (
              <button
                key={u.id}
                onClick={() => setAssigneeId(assigneeId === u.id ? null : u.id)}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-full border pl-0.5 pr-3 text-[12.5px]",
                  assigneeId === u.id ? "border-brand bg-brand/10" : "border-line text-ink-2",
                )}
              >
                <Avatar user={u} size={24} />
                {u.name.split(" ")[0]}
              </button>
            ))}
          </div>
        </div>

        {template && (
          <div className="rounded-xl border border-line bg-raised p-3">
            <div className="mb-2 flex items-center gap-1.5 label">
              <ListTree className="h-3.5 w-3.5" />
              Etapas que serão criadas
            </div>
            <ol className="space-y-1 text-[13px]">
              {template.steps.map((st, i) => (
                <li key={st.id} className="flex justify-between gap-3">
                  <span>
                    {i + 1}. {st.name}
                  </span>
                  <span className="text-ink-3 tnum">
                    {st.estimateHours ? fmtHM(st.estimateHours) : ""}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[12px] text-ink-3">
              Depois de criar, ajuste responsáveis, datas e etapas desta entrega. O modelo original
              não muda.
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!valid} onClick={create}>
            Criar tarefa
          </button>
        </div>
      </div>
    </Modal>
  );
}
