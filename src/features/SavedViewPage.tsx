import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowDownUp,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  Flame,
  FolderKanban,
  Layers,
  Save,
  Search,
  Share2,
  Tag as TagIcon,
  Trash2,
  User as UserIcon,
  X,
  CircleDot,
} from "lucide-react";
import { useMe, useStore } from "@/store/useStore";
import type { DateFilter, SavedView, ViewFilters } from "@/lib/types";
import { emptyFilters } from "@/lib/seed";
import {
  countActiveFilters,
  DATE_MODES,
  filterTasks,
  GROUP_LABELS,
  groupTasks,
  SORT_LABELS,
  sortTasks,
} from "@/lib/views";
import { cn } from "@/lib/utils";
import { Avatar, Popover } from "@/components/common";
import { TaskTable } from "@/components/TaskTable";
import { useWorkedByTask } from "./ProjectPage";

type Draft = Pick<SavedView, "name" | "shared" | "filters" | "groupBy" | "sortBy">;

function FilterButton({
  icon,
  label,
  count,
  children,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <Popover
      trigger={
        <button
          className={cn(
            "btn h-8 border text-[12.5px]",
            count ? "border-brand bg-brand/10 text-brand" : "border-line text-ink-2 hover:bg-hover",
          )}
        >
          {icon}
          {label}
          {count > 0 && <span className="tnum">({count})</span>}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
      }
    >
      {() => <div className="max-h-80 w-64 overflow-y-auto p-1">{children}</div>}
    </Popover>
  );
}

function CheckRow({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-hover"
    >
      <span
        className={cn(
          "grid h-4 w-4 shrink-0 place-items-center rounded border",
          on ? "border-brand-strong bg-brand-strong" : "border-line",
        )}
      >
        {on && <Check className="h-3 w-3 text-white" />}
      </span>
      {children}
    </button>
  );
}

const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

function DateFilterPicker({
  value,
  onChange,
}: {
  value: DateFilter;
  onChange: (v: DateFilter) => void;
}) {
  return (
    <div className="space-y-0.5">
      {DATE_MODES.map((m) => (
        <CheckRow
          key={m.value}
          on={value.mode === m.value}
          onClick={() => onChange({ ...value, mode: m.value })}
        >
          {m.label}
        </CheckRow>
      ))}
      {value.mode === "range" && (
        <div className="grid grid-cols-2 gap-2 p-2">
          <input
            type="date"
            value={value.from ?? ""}
            onChange={(e) => onChange({ ...value, from: e.target.value || null })}
            className="input h-8 px-2"
            aria-label="De"
          />
          <input
            type="date"
            value={value.to ?? ""}
            onChange={(e) => onChange({ ...value, to: e.target.value || null })}
            className="input h-8 px-2"
            aria-label="Até"
          />
        </div>
      )}
    </div>
  );
}

function FiltersBar({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const s = useStore();
  const f = draft.filters;
  const setF = (patch: Partial<ViewFilters>) => setDraft({ ...draft, filters: { ...f, ...patch } });
  const dateCount = (d: DateFilter) => (d.mode === "any" ? 0 : 1);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterButton
        icon={<UserIcon className="h-3.5 w-3.5" />}
        label="Responsável"
        count={f.assigneeIds.length}
      >
        {s.users.map((u) => (
          <CheckRow
            key={u.id}
            on={f.assigneeIds.includes(u.id)}
            onClick={() => setF({ assigneeIds: toggle(f.assigneeIds, u.id) })}
          >
            <Avatar user={u} size={20} />
            {u.name}
          </CheckRow>
        ))}
      </FilterButton>
      <FilterButton
        icon={<FolderKanban className="h-3.5 w-3.5" />}
        label="Projeto / cliente"
        count={f.projectIds.length + f.clientIds.length}
      >
        <div className="label px-2.5 pb-1 pt-2">Clientes</div>
        {s.clients.map((c) => (
          <CheckRow
            key={c.id}
            on={f.clientIds.includes(c.id)}
            onClick={() => setF({ clientIds: toggle(f.clientIds, c.id) })}
          >
            {c.name}
          </CheckRow>
        ))}
        <div className="label px-2.5 pb-1 pt-3">Projetos</div>
        {s.projects.map((p) => (
          <CheckRow
            key={p.id}
            on={f.projectIds.includes(p.id)}
            onClick={() => setF({ projectIds: toggle(f.projectIds, p.id) })}
          >
            <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: p.color }} />
            {p.name}
          </CheckRow>
        ))}
      </FilterButton>
      <FilterButton
        icon={<CircleDot className="h-3.5 w-3.5" />}
        label="Status"
        count={f.statusIds.length}
      >
        {[...s.statuses]
          .sort((a, b) => a.order - b.order)
          .map((st) => (
            <CheckRow
              key={st.id}
              on={f.statusIds.includes(st.id)}
              onClick={() => setF({ statusIds: toggle(f.statusIds, st.id) })}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: st.color }} />
              {st.name}
            </CheckRow>
          ))}
      </FilterButton>
      <FilterButton
        icon={<CalendarDays className="h-3.5 w-3.5" />}
        label="Data de trabalho"
        count={dateCount(f.workDate)}
      >
        <DateFilterPicker value={f.workDate} onChange={(v) => setF({ workDate: v })} />
      </FilterButton>
      <FilterButton
        icon={<CalendarClock className="h-3.5 w-3.5" />}
        label="Prazo máx."
        count={dateCount(f.dueDate)}
      >
        <DateFilterPicker value={f.dueDate} onChange={(v) => setF({ dueDate: v })} />
      </FilterButton>
      <FilterButton
        icon={<TagIcon className="h-3.5 w-3.5" />}
        label="Etiquetas"
        count={f.tagIds.length}
      >
        {s.tags.map((t) => (
          <CheckRow
            key={t.id}
            on={f.tagIds.includes(t.id)}
            onClick={() => setF({ tagIds: toggle(f.tagIds, t.id) })}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
            {t.name}
          </CheckRow>
        ))}
      </FilterButton>
      <button
        onClick={() => setF({ urgentOnly: !f.urgentOnly })}
        className={cn(
          "btn h-8 border text-[12.5px]",
          f.urgentOnly
            ? "border-danger bg-danger/15 text-danger"
            : "border-line text-ink-2 hover:bg-hover",
        )}
      >
        <Flame className="h-3.5 w-3.5" />
        Urgentes
      </button>
      <label className="ml-1 flex items-center gap-2 text-[12.5px] text-ink-2">
        <input
          type="checkbox"
          checked={f.includeDone}
          onChange={(e) => setF({ includeDone: e.target.checked })}
          className="accent-[rgb(var(--brand))]"
        />
        Incluir concluídas
      </label>
      {countActiveFilters(f) > 0 && (
        <button
          onClick={() => setDraft({ ...draft, filters: emptyFilters() })}
          className="btn-ghost h-8 text-[12.5px]"
        >
          <X className="h-3.5 w-3.5" />
          Limpar
        </button>
      )}
    </div>
  );
}

export default function SavedViewPage({ id }: { id: string }) {
  const s = useStore();
  const me = useMe();
  const navigate = useNavigate();
  const worked = useWorkedByTask();
  const view = s.savedViews.find((v) => v.id === id);
  const [draft, setDraft] = useState<Draft | null>(null);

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

  const ctx = { projects: s.projects, clients: s.clients, users: s.users, statuses: s.statuses };
  const groups = useMemo(() => {
    if (!draft) return [];
    const list = sortTasks(filterTasks(s.tasks, draft.filters, ctx), draft.sortBy, ctx);
    return groupTasks(list, draft.groupBy, ctx);
  }, [draft, s.tasks, s.projects, s.clients, s.users, s.statuses]); // eslint-disable-line react-hooks/exhaustive-deps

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
        <FiltersBar draft={draft} setDraft={setDraft} />
      </div>

      <TaskTable
        storageKey={`visao-${view.id}`}
        defaultColumns={[
          "assignee",
          "workDate",
          "status",
          "project",
          "dueDate",
          "estimate",
          "tags",
        ]}
        groups={groups}
        worked={worked}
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
          </div>
        }
      />
    </div>
  );
}
