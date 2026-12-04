import { useState } from "react";
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useIsGuest, useMe, useStore } from "@/store/useStore";
import type { Section } from "@/lib/types";
import { Modal, Popover } from "@/components/common";
import { TaskTable, type TaskGroup } from "@/components/TaskTable";
import { applyFilters, useWorkedByTask, userFilterCount, type Filters } from "../ClientPage";
import { childrenOf } from "@/lib/tasks";

/** Asks where the section's tasks go before deleting it. */
function DeleteSectionModal({
  section,
  onClose,
}: {
  section: Section | null;
  onClose: () => void;
}) {
  const s = useStore();
  const siblings = section
    ? s.sections
        .filter((x) => x.clientId === section.clientId && x.id !== section.id)
        .sort((a, b) => a.order - b.order)
    : [];
  const [target, setTarget] = useState<string>("");
  const count = section
    ? s.tasks.filter((t) => t.sectionId === section.id && !t.parentId).length
    : 0;
  const dest = target || siblings[0]?.id || "";
  if (!section) return null;
  return (
    <Modal open onClose={onClose} title={`Excluir a seção "${section.name}"`}>
      <div className="space-y-4">
        {count > 0 ? (
          <>
            <p className="text-[13.5px]">
              Esta seção tem <b>{count}</b> {count === 1 ? "tarefa" : "tarefas"} (com suas etapas).
              Para onde elas vão?
            </p>
            <select
              value={dest}
              onChange={(e) => setTarget(e.target.value)}
              className="input"
              aria-label="Seção de destino"
            >
              {siblings.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <p className="text-[13.5px]">A seção está vazia.</p>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn h-9 bg-danger px-4 text-white hover:brightness-110"
            onClick={() => {
              s.deleteSection(section.id, dest);
              onClose();
            }}
          >
            <Trash2 className="h-4 w-4" />
            {count ? "Mover e excluir" : "Excluir seção"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Client list: same table as "Minhas tarefas" and "Visões" (column width, order and visibility,
 * drag the header), with each delivery's steps nested under it.
 */
export function ListView({ clientId, filters }: { clientId: string; filters: Filters }) {
  const s = useStore();
  const me = useMe();
  const guest = useIsGuest();
  const worked = useWorkedByTask();
  const [deleting, setDeleting] = useState<Section | null>(null);
  const sections = s.sections
    .filter((x) => x.clientId === clientId)
    .sort((a, b) => a.order - b.order);
  const tasks = s.tasks.filter((t) => t.clientId === clientId);
  // a delivery is listed when it, or any of its steps, matches the filters
  const matched = new Set(applyFilters(tasks, filters).map((t) => t.id));
  const filtered = tasks.filter(
    (t) =>
      !t.parentId && (matched.has(t.id) || childrenOf(tasks, t.id).some((c) => matched.has(c.id))),
  );
  // quick create only on the plain list (a new task is open, so it would vanish when filtered)
  const isFiltered = userFilterCount(filters) > 0;

  const groups: TaskGroup[] = sections.map((sec) => ({
    id: sec.id,
    name: sec.name,
    tasks: filtered.filter((t) => t.sectionId === sec.id).sort((a, b) => a.order - b.order),
  }));

  const sectionMenu = (g: TaskGroup, i: number) => {
    const sec = sections.find((x) => x.id === g.id)!;
    return (
      <Popover
        trigger={
          <button className="icon-btn h-7 w-7" aria-label="Opções da seção">
            <MoreHorizontal className="h-4 w-4" />
          </button>
        }
      >
        {(close) => (
          <div className="w-48 p-1 text-[13px]">
            <button
              onClick={() => {
                const name = prompt("Nome da seção", g.name);
                if (name?.trim()) s.renameSection(g.id, name.trim());
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
            >
              <Pencil className="h-3.5 w-3.5" />
              Renomear seção
            </button>
            {i > 0 && (
              <button
                onClick={() => {
                  s.moveSection(g.id, -1);
                  close();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                Mover para cima
              </button>
            )}
            {i < sections.length - 1 && (
              <button
                onClick={() => {
                  s.moveSection(g.id, 1);
                  close();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                Mover para baixo
              </button>
            )}
            {me.role === "admin" && sections.length > 1 && (
              <button
                onClick={() => {
                  setDeleting(sec);
                  close();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-danger hover:bg-danger/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir seção
              </button>
            )}
          </div>
        )}
      </Popover>
    );
  };

  return (
    <div className="px-4 pb-16 pt-4 md:px-8">
      <TaskTable
        storageKey="cliente"
        defaultColumns={["tema", "assignee", "workDate", "status", "estimate", "worked", "dueDate"]}
        groups={groups}
        worked={worked}
        nestSteps
        totalLabel="Horas das tarefas"
        totalTitle="Soma das tarefas e etapas desta seção. Atividades livres do cliente (sem tarefa) não entram aqui."
        onMove={
          guest ? undefined : (id, sectionId, beforeId) => s.moveTask(id, sectionId, beforeId)
        }
        onAddTask={
          isFiltered || guest
            ? undefined
            : (sectionId, name) => s.quickAddTask({ clientId, sectionId, name, assigneeId: me.id })
        }
        groupMenu={guest ? undefined : sectionMenu}
        onRenameGroup={guest ? undefined : s.renameSection}
        emptyText="Nenhuma tarefa por aqui ainda."
        toolbar={
          guest ? undefined : (
            <button
              onClick={() => s.addSection(clientId, "Nova seção")}
              className="btn-outline mr-auto h-9"
            >
              <Plus className="h-4 w-4" />
              Adicionar seção
            </button>
          )
        }
      />
      <DeleteSectionModal
        key={deleting?.id ?? "none"}
        section={deleting}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
