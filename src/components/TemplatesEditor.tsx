import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, FileStack, Plus, Save, Trash2, X } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { TaskTemplate, TemplateStep } from "@/lib/types";
import { cn, fmtHM, uid } from "@/lib/utils";
import { HoursInput } from "./HoursInput";
import { RichTextEditor } from "./RichText";

type Draft = Omit<TaskTemplate, "id" | "order">;

const blank = (): Draft => ({ name: "", description: "", estimateHours: 0, steps: [] });

/**
 * Admins maintain the templates (posts, sites, e-mails...). Editing a template only affects
 * the next time it is applied — tasks already created keep their own copy.
 */
export function TemplatesEditor() {
  const templates = useStore((s) => s.templates);
  const upsertTemplate = useStore((s) => s.upsertTemplate);
  const deleteTemplate = useStore((s) => s.deleteTemplate);
  const sorted = [...templates].sort((a, b) => a.order - b.order);
  const [selected, setSelected] = useState<string | "new" | null>(sorted[0]?.id ?? null);
  const current = templates.find((t) => t.id === selected);
  const [draft, setDraft] = useState<Draft>(blank());

  useEffect(() => {
    if (selected === "new") setDraft(blank());
    else if (current)
      setDraft({
        name: current.name,
        description: current.description,
        estimateHours: current.estimateHours,
        steps: current.steps,
      });
  }, [selected, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty =
    selected === "new" ||
    (!!current &&
      JSON.stringify(draft) !==
        JSON.stringify({
          name: current.name,
          description: current.description,
          estimateHours: current.estimateHours,
          steps: current.steps,
        }));
  const setStep = (id: string, patch: Partial<TemplateStep>) =>
    setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const moveStep = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      const steps = [...d.steps];
      const j = i + dir;
      if (j < 0 || j >= steps.length) return d;
      [steps[i], steps[j]] = [steps[j]!, steps[i]!];
      return { ...d, steps };
    });
  const save = () => {
    if (!draft.name.trim()) return;
    const id = upsertTemplate({
      ...(selected !== "new" && selected ? { id: selected } : {}),
      ...draft,
      name: draft.name.trim(),
      steps: draft.steps.filter((s) => s.name.trim()).map((s) => ({ ...s, name: s.name.trim() })),
    });
    setSelected(id);
  };
  const total = draft.estimateHours + draft.steps.reduce((a, s) => a + s.estimateHours, 0);

  return (
    <div className="grid gap-5 md:grid-cols-[240px_1fr]">
      <div className="card h-fit overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h3 className="text-[14px] font-semibold">Modelos</h3>
          <p className="text-[12px] text-ink-3">Usados em “Nova tarefa”.</p>
        </div>
        <div className="p-1.5">
          {sorted.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelected(t.id)}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px]",
                selected === t.id
                  ? "bg-brand/10 font-medium text-ink"
                  : "text-ink-2 hover:bg-hover",
              )}
            >
              <FileStack className="h-4 w-4 shrink-0 text-brand" />
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              <span className="text-[11.5px] text-ink-3 tnum">{t.steps.length}</span>
            </button>
          ))}
          <button
            onClick={() => setSelected("new")}
            className={cn(
              "mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-brand hover:bg-hover",
              selected === "new" && "bg-brand/10",
            )}
          >
            <Plus className="h-4 w-4" />
            Novo modelo
          </button>
        </div>
      </div>

      {selected ? (
        <div className="card p-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <label className="space-y-1.5">
              <span className="label">Nome da entrega</span>
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Ex.: Site institucional"
                className="input"
                autoFocus={selected === "new"}
              />
            </label>
            <label className="space-y-1.5">
              <span className="label">Estimativa da coordenação</span>
              <HoursInput
                value={draft.estimateHours}
                onChange={(v) => setDraft({ ...draft, estimateHours: v })}
                className="input text-left"
              />
            </label>
          </div>
          <div className="mt-4 space-y-1.5">
            <span className="label">Orientações</span>
            <RichTextEditor
              key={`desc-${selected}`}
              value={draft.description}
              onChange={(html) => setDraft((d) => ({ ...d, description: html }))}
              placeholder="O que esta entrega inclui, links de referência…"
              minHeight={56}
            />
          </div>

          <div className="mt-5 flex items-baseline justify-between">
            <span className="label">Etapas (viram subtarefas)</span>
            <span className="text-[12px] text-ink-3 tnum">Total estimado {fmtHM(total)}</span>
          </div>
          <div className="mt-2 space-y-2">
            {draft.steps.map((st, i) => (
              <div key={st.id} className="rounded-xl border border-line bg-raised/50 p-3">
                <div className="flex items-center gap-2">
                  <span className="w-5 text-right text-[12px] text-ink-3 tnum">{i + 1}.</span>
                  <input
                    value={st.name}
                    onChange={(e) => setStep(st.id, { name: e.target.value })}
                    placeholder="Nome da etapa"
                    className="input h-8 flex-1"
                  />
                  <HoursInput
                    value={st.estimateHours}
                    onChange={(v) => setStep(st.id, { estimateHours: v })}
                    className="input h-8 w-20 text-right"
                  />
                  <button
                    disabled={i === 0}
                    onClick={() => moveStep(i, -1)}
                    className="icon-btn h-7 w-7 disabled:opacity-30"
                    aria-label="Subir etapa"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    disabled={i === draft.steps.length - 1}
                    onClick={() => moveStep(i, 1)}
                    className="icon-btn h-7 w-7 disabled:opacity-30"
                    aria-label="Descer etapa"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      setDraft({ ...draft, steps: draft.steps.filter((x) => x.id !== st.id) })
                    }
                    className="icon-btn h-7 w-7 hover:text-danger"
                    aria-label="Remover etapa"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <RichTextEditor
                  key={`step-${selected}-${st.id}`}
                  className="mt-2"
                  value={st.description}
                  onChange={(html) => setStep(st.id, { description: html })}
                  placeholder="Orientações da etapa (opcional)"
                  minHeight={40}
                />
              </div>
            ))}
            <button
              onClick={() =>
                setDraft({
                  ...draft,
                  steps: [
                    ...draft.steps,
                    { id: uid(), name: "", description: "", estimateHours: 0 },
                  ],
                })
              }
              className="btn-outline h-9 w-full border-dashed"
            >
              <Plus className="h-4 w-4" />
              Adicionar etapa
            </button>
          </div>

          <p className="mt-4 text-[12px] text-ink-3">
            Alterar um modelo vale para as próximas aplicações; as tarefas já criadas não mudam.
          </p>
          <div className="mt-4 flex items-center gap-2">
            {selected !== "new" && current && (
              <button
                className="btn-ghost text-danger"
                onClick={() => {
                  if (
                    !confirm(
                      `Excluir o modelo "${current.name}"? Tarefas já criadas não são afetadas.`,
                    )
                  )
                    return;
                  deleteTemplate(current.id);
                  setSelected(sorted.find((t) => t.id !== current.id)?.id ?? null);
                }}
              >
                <Trash2 className="h-4 w-4" />
                Excluir modelo
              </button>
            )}
            <div className="flex-1" />
            <button className="btn-primary" onClick={save} disabled={!dirty || !draft.name.trim()}>
              <Save className="h-4 w-4" />
              {selected === "new" ? "Criar modelo" : "Salvar modelo"}
            </button>
          </div>
        </div>
      ) : (
        <div className="card grid place-items-center p-10 text-[13px] text-ink-3">
          Crie o primeiro modelo.
        </div>
      )}
    </div>
  );
}
