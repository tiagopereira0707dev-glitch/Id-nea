// The filter row shared by "Nova visão" and the search (responsável, cliente, status, datas,
// etiquetas, urgentes, concluídas).
import type { ReactNode } from "react";
import {
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  CircleDot,
  Flame,
  Tag as TagIcon,
  User as UserIcon,
  X,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import type { DateFilter, ViewFilters } from "@/lib/types";
import { emptyFilters } from "@/lib/seed";
import { countActiveFilters, DATE_MODES } from "@/lib/views";
import { cn } from "@/lib/utils";
import { Avatar, Popover } from "@/components/common";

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

export function FiltersBar({
  filters: f,
  onChange,
}: {
  filters: ViewFilters;
  onChange: (f: ViewFilters) => void;
}) {
  const s = useStore();
  const setF = (patch: Partial<ViewFilters>) => onChange({ ...f, ...patch });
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
        icon={<Building2 className="h-3.5 w-3.5" />}
        label="Cliente"
        count={f.clientIds.length}
      >
        {s.clients
          .filter((c) => !c.archived)
          .map((c) => (
            <CheckRow
              key={c.id}
              on={f.clientIds.includes(c.id)}
              onClick={() => setF({ clientIds: toggle(f.clientIds, c.id) })}
            >
              <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: c.color }} />
              {c.name}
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
        <button onClick={() => onChange(emptyFilters())} className="btn-ghost h-8 text-[12.5px]">
          <X className="h-3.5 w-3.5" />
          Limpar
        </button>
      )}
    </div>
  );
}
