import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowDownUp, Layers, Save, Search, Share2, Trash2 } from "lucide-react";
import { useMe, useStore } from "@/store/useStore";
import type { SavedView } from "@/lib/types";
import { filterTasks, GROUP_LABELS, groupTasks, SORT_LABELS, sortTasks } from "@/lib/views";
import { cn } from "@/lib/utils";
import { TaskTable } from "@/components/TaskTable";
import { FiltersBar } from "@/components/FiltersBar";
import { useWorkedByTask } from "./ClientPage";
import { ensureDoneTasks, useEnsure } from "@/lib/sync";

type Draft = Pick<SavedView, "name" | "shared" | "filters" | "groupBy" | "sortBy">;

export default function SavedViewPage({ id }: { id: string }) {
  const s = useStore();
  const me = useMe();
  const navigate = useNavigate();
  const worked = useWorkedByTask();
  const view = s.savedViews.find((v) => v.id === id);
  const [draft, setDraft] = useState<Draft | null>(null);
  useEnsure(draft?.filters.includeDone ? "all" : null, () => ensureDoneTasks());

  useEffect(() => {
    if (view)
      setDraft({
        name: view.name,
        shared: view.shared,
        filters: view.filters,
        groupBy: view.groupBy,
        sortBy: view.sortBy,
      });
  }, [view?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = { clients: s.clients, users: s.users, statuses: s.statuses };
  const groups = useMemo(() => {
    if (!draft) return [];
    const list = sortTasks(
      filterTasks(s.tasks, draft.filters, ctx),
      draft.sortBy,
      ctx,
      view?.manualOrder ?? [],
    );
    return groupTasks(list, draft.groupBy, ctx);
  }, [draft, s.tasks, s.clients, s.users, s.statuses, view?.manualOrder]); // eslint-disable-line react-hooks/exhaustive-deps
  // several tasks dragged together are moved one after the other before the list re-renders
  const lastOrder = useRef<{ groups: typeof groups; flat: string[] } | null>(null);

  if (!view || !draft) {
    return (
      <div className="grid h-full place-items-center p-10 text-center text-ink-3">
        <div>
          <Search className="mx-auto mb-3 h-8 w-8" />
          Esta visão não existe mais.
        </div>
      </div>
    );
  }

  const canEdit = view.ownerId === me.id || me.role === "admin";
  const dirty =
    JSON.stringify({ ...draft }) !==
    JSON.stringify({
      name: view.name,
      shared: view.shared,
      filters: view.filters,
      groupBy: view.groupBy,
      sortBy: view.sortBy,
    });
  const total = groups.reduce((a, g) => a + g.tasks.length, 0);
  const manual = draft.sortBy === "manual";
  // manual order: drag within a group; the new position is saved for this view only
  const moveInView =
    manual && canEdit
      ? (taskId: string, groupId: string, beforeId: string | null) => {
          const group = groups.find((g) => g.id === groupId);
          if (!group?.tasks.some((t) => t.id === taskId)) return; // other groups are defined by the task's fields
          const base =
            lastOrder.current?.groups === groups
              ? lastOrder.current.flat
              : groups.flatMap((g) => g.tasks.map((t) => t.id));
          const inGroup = new Set(group.tasks.map((t) => t.id));
          const flat = base.filter((x) => x !== taskId);
          const groupIds = flat.filter((x) => inGroup.has(x));
          const anchor = beforeId && beforeId !== taskId ? beforeId : null;
          const at = anchor
            ? flat.indexOf(anchor)
            : flat.indexOf(groupIds[groupIds.length - 1] ?? "") + 1;
          flat.splice(at < 0 ? flat.length : at, 0, taskId);
          lastOrder.current = { groups, flat };
          s.setViewOrder(view.id, flat);
        }
      : undefined;

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/15 text-brand">
          <Search className="h-5 w-5" />
        </span>
        <input
          value={draft.name}
          readOnly={!canEdit}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 font-display text-[22px] font-semibold outline-none hover:bg-hover focus:bg-hover"
          aria-label="Nome da visão"
        />
        <span className="text-[13px] text-ink-3 tnum">
          {total} {total === 1 ? "tarefa" : "tarefas"}
        </span>
        {canEdit && (
          <>
            <button
              onClick={() => setDraft({ ...draft, shared: !draft.shared })}
              className={cn(
                "btn h-9 border",
                draft.shared
                  ? "border-brand bg-brand/10 text-brand"
                  : "border-line text-ink-2 hover:bg-hover",
              )}
              title="Visões compartilhadas aparecem na barra lateral de toda a equipe"
            >
              <Share2 className="h-4 w-4" />
              {draft.shared ? "Compartilhada" : "Só para mim"}
            </button>
            <button
              className="btn-primary"
              disabled={!dirty || !draft.name.trim()}
              onClick={() => s.saveView({ id: view.id, ...draft, name: draft.name.trim() })}
            >
              <Save className="h-4 w-4" />
              Salvar visão
            </button>
            <button
              className="icon-btn hover:text-danger"
              aria-label="Excluir visão"
              onClick={() => {
                if (!confirm(`Excluir a visão "${view.name}"?`)) return;
                s.deleteView(view.id);
                void navigate({ to: "/" });
              }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      <div className="card mb-5 flex flex-wrap items-center gap-3 p-3">
        <FiltersBar
          filters={draft.filters}
          onChange={(filters) => setDraft({ ...draft, filters })}
        />
      </div>

      <TaskTable
        storageKey={`visao-${view.id}`}
        defaultColumns={["assignee", "workDate", "status", "client", "dueDate", "estimate"]}
        groups={groups}
        worked={worked}
        onMove={moveInView}
        emptyText="Nenhuma tarefa com estes filtros."
        toolbar={
          <div className="mr-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
              <Layers className="h-4 w-4" />
              Agrupar
              <select
                value={draft.groupBy}
                onChange={(e) =>
                  setDraft({ ...draft, groupBy: e.target.value as SavedView["groupBy"] })
                }
                className="input h-8 w-auto"
              >
                {Object.entries(GROUP_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
              <ArrowDownUp className="h-4 w-4" />
              Ordenar
              <select
                value={draft.sortBy}
                onChange={(e) =>
                  setDraft({ ...draft, sortBy: e.target.value as SavedView["sortBy"] })
                }
                className="input h-8 w-auto"
              >
                {Object.entries(SORT_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-[12px] text-ink-3">
              {manual
                ? canEdit
                  ? "Arraste as tarefas para cima ou para baixo. A ordem vale só para esta visão."
                  : "Ordem manual definida por quem criou a visão."
                : `A ordenação por “${SORT_LABELS[draft.sortBy]}” controla a posição. Escolha “Ordem manual” para arrastar.`}
            </span>
          </div>
        }
      />
    </div>
  );
}
