-- Review of 19 Oct 2026: task tags, personal sections in "Minhas tarefas",
-- saved filtered views, and admin edits that move an entry to another person.

-- ---------------------------------------------------------------------------
-- Task tags (same tag list used by time entries)
-- ---------------------------------------------------------------------------

alter table public.tasks add column tag_ids uuid[] not null default '{}';

-- ---------------------------------------------------------------------------
-- Minhas tarefas: each person organises their own list
-- ---------------------------------------------------------------------------

create table public.my_sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index my_sections_user_idx on public.my_sections (user_id, position);

create table public.my_task_places (
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  section_id uuid not null references public.my_sections (id) on delete cascade,
  position double precision not null default 0,
  primary key (user_id, task_id)
);

create index my_task_places_section_idx on public.my_task_places (section_id, position);

-- ---------------------------------------------------------------------------
-- Saved views (filters + grouping + sorting), private or shared with the team
-- ---------------------------------------------------------------------------

create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  name text not null,
  shared boolean not null default false,
  position integer not null default 0,
  filters jsonb not null default '{}'::jsonb,
  group_by text not null default 'none' check (group_by in ('none', 'project', 'client', 'assignee', 'status')),
  sort_by text not null default 'workDate' check (sort_by in ('workDate', 'dueDate', 'project', 'name', 'status')),
  created_at timestamptz not null default now()
);

alter table public.my_sections enable row level security;
alter table public.my_task_places enable row level security;
alter table public.saved_views enable row level security;

create policy "own sections" on public.my_sections for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own placements" on public.my_task_places for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "read own or shared views" on public.saved_views for select to authenticated
  using (owner_id = auth.uid() or shared);
create policy "create own views" on public.saved_views for insert to authenticated
  with check (owner_id = auth.uid());
create policy "edit own views or as admin" on public.saved_views for update to authenticated
  using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());
create policy "delete own views or as admin" on public.saved_views for delete to authenticated
  using (owner_id = auth.uid() or public.is_admin());

alter publication supabase_realtime add table public.my_sections, public.my_task_places, public.saved_views;

-- ---------------------------------------------------------------------------
-- Audit: admins can now reassign an entry to another person from the report
-- ---------------------------------------------------------------------------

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
      ('project_id', old.project_id::text, new.project_id::text),
      ('task_id', old.task_id::text, new.task_id::text),
      ('tag_ids', old.tag_ids::text, new.tag_ids::text),
      ('start', old.started_at::text, new.started_at::text),
      ('end', old.ended_at::text, new.ended_at::text)
  ) as f (field, before, after)
  where f.before is distinct from f.after;

  return new;
end;
$$;
