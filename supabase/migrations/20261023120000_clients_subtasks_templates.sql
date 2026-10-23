-- Review of 22 Oct 2026: work is organised as Cliente → tarefa → subtarefas.
--  * clients replace projects as the container (color, members, archived move to clients);
--  * subtasks are real tasks (parent_id), with their own assignee, dates, status and estimate;
--  * task templates maintained by admins;
--  * "Minhas tarefas" keeps a fixed inbox section, so reordering sections never moves tasks.
-- Existing data is converted in place.

-- ---------------------------------------------------------------------------
-- Clients absorb projects
-- ---------------------------------------------------------------------------

alter table public.clients
  add column color text not null default '#3B7BFF',
  add column archived boolean not null default false;

create table public.client_members (
  client_id uuid not null references public.clients (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (client_id, user_id)
);

update public.clients c
set color = p.color
from (select distinct on (client_id) client_id, color from public.projects order by client_id, created_at) p
where p.client_id = c.id;

insert into public.client_members (client_id, user_id)
select distinct p.client_id, pm.user_id
from public.project_members pm
join public.projects p on p.id = pm.project_id
on conflict do nothing;

-- sections
alter table public.sections add column client_id uuid references public.clients (id) on delete cascade;
update public.sections s set client_id = p.client_id from public.projects p where p.id = s.project_id;
alter table public.sections alter column client_id set not null;
alter table public.sections drop column project_id;
create index sections_client_idx on public.sections (client_id, position);

-- tasks
alter table public.tasks
  add column client_id uuid references public.clients (id) on delete cascade,
  add column parent_id uuid references public.tasks (id) on delete cascade;
update public.tasks t set client_id = p.client_id from public.projects p where p.id = t.project_id;
alter table public.tasks alter column client_id set not null;

-- the old checklist items become real subtasks
-- (project_id is still required at this point; the column is dropped right below)
insert into public.tasks (project_id, client_id, section_id, parent_id, name, status_id, position, created_by)
select
  t.project_id,
  t.client_id,
  t.section_id,
  t.id,
  coalesce(nullif(item.value ->> 'title', ''), 'Etapa'),
  case
    when (item.value ->> 'done')::boolean
      then coalesce((select s.id from public.statuses s where s.is_done order by s.position limit 1), t.status_id)
    else (select s.id from public.statuses s order by s.position limit 1)
  end,
  item.ordinality - 1,
  t.created_by
from public.tasks t
cross join lateral jsonb_array_elements(t.subtasks) with ordinality as item (value, ordinality)
where t.parent_id is null and jsonb_typeof(t.subtasks) = 'array';

alter table public.tasks drop column subtasks;
drop index if exists public.tasks_project_idx;
alter table public.tasks drop column project_id;
create index tasks_client_idx on public.tasks (client_id);
create index tasks_parent_idx on public.tasks (parent_id, position) where parent_id is not null;

-- time entries
alter table public.time_entries add column client_id uuid references public.clients (id) on delete set null;
update public.time_entries e set client_id = p.client_id from public.projects p where p.id = e.project_id;
-- an entry linked to a task always belongs to that task's client
update public.time_entries e set client_id = t.client_id from public.tasks t where t.id = e.task_id;
drop index if exists public.time_entries_project_started_idx;
alter table public.time_entries drop column project_id;
create index time_entries_client_started_idx on public.time_entries (client_id, started_at);

drop table public.project_members;
drop table public.projects;

alter table public.client_members enable row level security;
create policy "team reads client members" on public.client_members for select to authenticated using (true);
create policy "admins manage client members" on public.client_members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- the time-entry guard and audit compared project_id; they now use client_id
create or replace function public.guard_time_entry()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  today date := public.local_day(now());
begin
  if public.is_admin() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.user_id <> auth.uid() then
      raise exception 'Você só pode lançar as suas próprias horas.' using errcode = '42501';
    end if;
    if public.local_day(new.started_at) <> today then
      raise exception 'Membros lançam horas apenas no dia atual.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.user_id <> auth.uid() then
    raise exception 'Sem permissão para alterar este registro.' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id then
      raise exception 'Não é possível transferir um registro.' using errcode = '42501';
    end if;
    -- stopping a running timer: only ended_at changes
    if old.ended_at is null and new.ended_at is not null
       and new.started_at = old.started_at
       and new.description is not distinct from old.description
       and new.client_id is not distinct from old.client_id
       and new.task_id is not distinct from old.task_id
       and new.tag_ids = old.tag_ids then
      return new;
    end if;
  end if;

  if public.local_day(old.started_at) <> today
     or (tg_op = 'UPDATE' and public.local_day(new.started_at) <> today) then
    raise exception 'Registros de dias anteriores só podem ser alterados por um administrador.' using errcode = '42501';
  end if;

  return coalesce(new, old);
end;
$$;

create or replace function public.audit_time_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.ended_at is null then
    return new; -- timer being stopped, not an edit
  end if;
  if old.user_id = auth.uid() and new.user_id = old.user_id
     and public.local_day(old.started_at) = public.local_day(now()) then
    return new;
  end if;

  insert into public.time_entry_edits (entry_id, edited_by, field, before, after)
  select new.id, auth.uid(), f.field, f.before, f.after
  from (
    values
      ('user_id', old.user_id::text, new.user_id::text),
      ('description', old.description, new.description),
      ('client_id', old.client_id::text, new.client_id::text),
      ('task_id', old.task_id::text, new.task_id::text),
      ('tag_ids', old.tag_ids::text, new.tag_ids::text),
      ('start', old.started_at::text, new.started_at::text),
      ('end', old.ended_at::text, new.ended_at::text)
  ) as f (field, before, after)
  where f.before is distinct from f.after;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Task templates (admins maintain them; applying copies the steps)
-- ---------------------------------------------------------------------------

create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  estimate_hours numeric(6, 2) not null default 0 check (estimate_hours >= 0),
  steps jsonb not null default '[]'::jsonb, -- [{id, name, description, estimateHours}]
  position integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.task_templates enable row level security;
create policy "team reads templates" on public.task_templates for select to authenticated using (true);
create policy "admins manage templates" on public.task_templates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Minhas tarefas: one fixed inbox per person
-- ---------------------------------------------------------------------------

alter table public.my_sections add column is_inbox boolean not null default false;
update public.my_sections m
set is_inbox = true
where m.id in (select distinct on (user_id) id from public.my_sections order by user_id, position, created_at);
create unique index my_sections_one_inbox on public.my_sections (user_id) where is_inbox;

-- ---------------------------------------------------------------------------
-- Saved views: "project" grouping/sorting becomes "client"
-- ---------------------------------------------------------------------------

alter table public.saved_views drop constraint saved_views_group_by_check;
alter table public.saved_views drop constraint saved_views_sort_by_check;
update public.saved_views set group_by = 'client' where group_by = 'project';
update public.saved_views set sort_by = 'client' where sort_by = 'project';
update public.saved_views set filters = filters - 'projectIds';
alter table public.saved_views
  add constraint saved_views_group_by_check check (group_by in ('none', 'client', 'assignee', 'status')),
  add constraint saved_views_sort_by_check check (sort_by in ('workDate', 'dueDate', 'client', 'name', 'status'));

alter publication supabase_realtime add table public.client_members, public.task_templates;
