-- Idônea Workspace — initial schema
-- Projects / sections / tasks (Asana-style) + native time tracking (Clockify-style).
-- Internal tool: every signed-in team member can read the workspace; writes are scoped by role.

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text not null unique,
  role text not null default 'membro' check (role in ('admin', 'membro')),
  color text not null default '#1E5EEB',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Sign-up is invite-only: an admin registers the e-mail first.
create table public.invites (
  email text primary key,
  name text not null,
  role text not null default 'membro' check (role in ('admin', 'membro')),
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites;
  is_first boolean;
  palette text[] := array['#1E5EEB', '#0B4294', '#0E8FBF', '#7A4FD6', '#2BB5A0', '#E8618C', '#C9A227', '#F06A6A'];
begin
  select not exists (select 1 from public.profiles) into is_first;
  select * into inv from public.invites where lower(email) = lower(new.email);

  -- the very first account bootstraps the workspace as admin
  if not is_first and inv.email is null then
    raise exception 'Acesso não autorizado: este e-mail não foi convidado.' using errcode = '42501';
  end if;

  insert into public.profiles (id, name, email, role, color)
  values (
    new.id,
    coalesce(inv.name, new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    lower(new.email),
    case when is_first then 'admin' else inv.role end,
    palette[1 + (select count(*) from public.profiles) % array_length(palette, 1)]
  );

  delete from public.invites where lower(email) = lower(new.email);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Workspace structure
-- ---------------------------------------------------------------------------

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  client_id uuid not null references public.clients (id) on delete restrict,
  color text not null default '#3B7BFF',
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (project_id, user_id)
);

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.statuses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null,
  position integer not null default 0,
  is_done boolean not null default false
);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null
);

create table public.app_settings (
  id smallint primary key default 1 check (id = 1),
  logo_url text
);

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  section_id uuid not null references public.sections (id) on delete restrict,
  name text not null,
  tema text not null default '',
  assignee_id uuid references public.profiles (id) on delete set null,
  work_date date, -- the day the team works on it (Asana's "due date")
  due_date date, -- hard deadline ("prazo máx.")
  status_id uuid not null references public.statuses (id) on delete restrict,
  estimate_hours numeric(6, 2) not null default 0 check (estimate_hours >= 0),
  urgent boolean not null default false,
  description text not null default '',
  subtasks jsonb not null default '[]'::jsonb,
  depends_on uuid[] not null default '{}',
  position double precision not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tasks_project_idx on public.tasks (project_id);
create index tasks_section_idx on public.tasks (section_id, position);
create index tasks_assignee_idx on public.tasks (assignee_id) where assignee_id is not null;

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  name text not null,
  size bigint not null,
  path text not null, -- object path inside the "attachments" bucket
  uploaded_by uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);

create index attachments_task_idx on public.attachments (task_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  body text not null,
  created_at timestamptz not null default now()
);

create index comments_task_idx on public.comments (task_id, created_at);

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  text text not null,
  created_at timestamptz not null default now()
);

create index activity_task_idx on public.activity (task_id, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  text text not null,
  task_id uuid references public.tasks (id) on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Time tracking
-- ---------------------------------------------------------------------------

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  description text not null default '',
  project_id uuid references public.projects (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  tag_ids uuid[] not null default '{}',
  started_at timestamptz not null default now(),
  ended_at timestamptz, -- null while the timer is running
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at)
);

-- at most one running timer per person
create unique index time_entries_one_running on public.time_entries (user_id) where ended_at is null;
create index time_entries_user_started_idx on public.time_entries (user_id, started_at desc);
create index time_entries_task_idx on public.time_entries (task_id) where task_id is not null;
create index time_entries_project_started_idx on public.time_entries (project_id, started_at);

create table public.time_entry_edits (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.time_entries (id) on delete cascade,
  edited_by uuid references public.profiles (id) on delete set null,
  field text not null,
  before text,
  after text,
  edited_at timestamptz not null default now()
);

create index time_entry_edits_entry_idx on public.time_entry_edits (entry_id);

-- The agency works on Brasília time; "same day" is evaluated there.
create or replace function public.local_day(ts timestamptz)
returns date
language sql
immutable
as $$
  select (ts at time zone 'America/Sao_Paulo')::date;
$$;

-- Members may create and change their own entries only on the day they happened.
-- Stopping a timer that crossed midnight is always allowed. Admins can change anything.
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
       and new.project_id is not distinct from old.project_id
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

create trigger time_entries_guard
  before insert or update or delete on public.time_entries
  for each row execute function public.guard_time_entry();

-- Audit trail: every change except a person's own same-day corrections and timer stops.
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
  if old.user_id = auth.uid() and public.local_day(old.started_at) = public.local_day(now()) then
    return new;
  end if;

  insert into public.time_entry_edits (entry_id, edited_by, field, before, after)
  select new.id, auth.uid(), f.field, f.before, f.after
  from (
    values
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

create trigger time_entries_audit
  after update on public.time_entries
  for each row execute function public.audit_time_entry();

-- ---------------------------------------------------------------------------
-- Task history & notifications (server-side, so every client gets them)
-- ---------------------------------------------------------------------------

create or replace function public.notify_user(target uuid, msg text, task uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, text, task_id)
  select target, msg, task
  where target is not null and target is distinct from auth.uid();
$$;

create or replace function public.track_task()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity (task_id, user_id, text) values (new.id, auth.uid(), 'criou a tarefa');
    perform public.notify_user(new.assignee_id, 'Você foi atribuído a ' || new.name, new.id);
    return new;
  end if;

  if new.status_id is distinct from old.status_id then
    insert into public.activity (task_id, user_id, text)
    select new.id, auth.uid(), 'mudou o status para ' || s.name from public.statuses s where s.id = new.status_id;
  end if;
  if new.urgent is distinct from old.urgent then
    insert into public.activity (task_id, user_id, text)
    values (new.id, auth.uid(), case when new.urgent then 'marcou como URGENTE' else 'removeu URGENTE' end);
  end if;
  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null then
    insert into public.activity (task_id, user_id, text)
    select new.id, auth.uid(), 'atribuiu a ' || p.name from public.profiles p where p.id = new.assignee_id;
    perform public.notify_user(new.assignee_id, 'Você foi atribuído a ' || new.name, new.id);
  end if;
  if new.due_date is distinct from old.due_date then
    insert into public.activity (task_id, user_id, text) values (new.id, auth.uid(), 'alterou o prazo máximo');
  end if;
  return new;
end;
$$;

create trigger tasks_track
  after insert or update on public.tasks
  for each row execute function public.track_task();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger tasks_touch
  before update on public.tasks
  for each row execute function public.touch_updated_at();

create or replace function public.track_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  author text;
begin
  select * into t from public.tasks where id = new.task_id;
  select name into author from public.profiles where id = new.user_id;

  perform public.notify_user(p.id, author || ' mencionou você em ' || t.name, t.id)
  from public.profiles p
  where position('@' || p.name in new.body) > 0;

  if t.assignee_id is not null and position('@' || (select name from public.profiles where id = t.assignee_id) in new.body) = 0 then
    perform public.notify_user(t.assignee_id, author || ' comentou em ' || t.name, t.id);
  end if;
  return new;
end;
$$;

create trigger comments_track
  after insert on public.comments
  for each row execute function public.track_comment();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.clients enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.sections enable row level security;
alter table public.statuses enable row level security;
alter table public.tags enable row level security;
alter table public.app_settings enable row level security;
alter table public.tasks enable row level security;
alter table public.attachments enable row level security;
alter table public.comments enable row level security;
alter table public.activity enable row level security;
alter table public.notifications enable row level security;
alter table public.time_entries enable row level security;
alter table public.time_entry_edits enable row level security;

-- read access for the whole team
create policy "team reads profiles" on public.profiles for select to authenticated using (true);
create policy "team reads clients" on public.clients for select to authenticated using (true);
create policy "team reads projects" on public.projects for select to authenticated using (true);
create policy "team reads members" on public.project_members for select to authenticated using (true);
create policy "team reads sections" on public.sections for select to authenticated using (true);
create policy "team reads statuses" on public.statuses for select to authenticated using (true);
create policy "team reads tags" on public.tags for select to authenticated using (true);
create policy "team reads settings" on public.app_settings for select to authenticated using (true);
create policy "team reads tasks" on public.tasks for select to authenticated using (true);
create policy "team reads attachments" on public.attachments for select to authenticated using (true);
create policy "team reads comments" on public.comments for select to authenticated using (true);
create policy "team reads activity" on public.activity for select to authenticated using (true);

-- admin-managed configuration
create policy "admins manage profiles" on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage invites" on public.invites for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage clients" on public.clients for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage projects" on public.projects for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage members" on public.project_members for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage statuses" on public.statuses for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage tags" on public.tags for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage settings" on public.app_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- day-to-day work: everyone organises sections and tasks; deleting is for admins
create policy "team creates sections" on public.sections for insert to authenticated with check (true);
create policy "team edits sections" on public.sections for update to authenticated using (true) with check (true);
create policy "admins delete sections" on public.sections for delete to authenticated using (public.is_admin());

create policy "team creates tasks" on public.tasks for insert to authenticated with check (true);
create policy "team edits tasks" on public.tasks for update to authenticated using (true) with check (true);
create policy "admins delete tasks" on public.tasks for delete to authenticated using (public.is_admin());

create policy "team uploads attachments" on public.attachments for insert to authenticated with check (uploaded_by = auth.uid());
create policy "owner or admin removes attachments" on public.attachments for delete to authenticated
  using (uploaded_by = auth.uid() or public.is_admin());

create policy "team comments" on public.comments for insert to authenticated with check (user_id = auth.uid());
create policy "owner or admin removes comments" on public.comments for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy "own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "mark own notifications" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- hours: members see and manage their own; admins see everyone (reports, capacity)
create policy "read own or all as admin" on public.time_entries for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "log own hours" on public.time_entries for insert to authenticated
  with check (user_id = auth.uid() or public.is_admin());
create policy "edit own or as admin" on public.time_entries for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
create policy "delete own or as admin" on public.time_entries for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy "read edit history" on public.time_entry_edits for select to authenticated
  using (public.is_admin() or exists (select 1 from public.time_entries e where e.id = entry_id and e.user_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('attachments', 'attachments', false), ('branding', 'branding', true)
on conflict (id) do nothing;

create policy "team reads attachment files" on storage.objects for select to authenticated
  using (bucket_id = 'attachments');
create policy "team uploads attachment files" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments');
create policy "owner or admin deletes attachment files" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (owner = auth.uid() or public.is_admin()));

create policy "admins manage branding" on storage.objects for all to authenticated
  using (bucket_id = 'branding' and public.is_admin())
  with check (bucket_id = 'branding' and public.is_admin());

-- ---------------------------------------------------------------------------
-- Realtime + defaults
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.profiles, public.clients, public.projects, public.project_members, public.sections,
  public.statuses, public.tags, public.app_settings, public.tasks, public.attachments,
  public.comments, public.activity, public.notifications, public.time_entries;

insert into public.app_settings (id) values (1);

insert into public.statuses (name, color, position, is_done) values
  ('Pendente', '#F06A6A', 0, false),
  ('Faltam informações', '#F1A33C', 1, false),
  ('Alteração', '#E8618C', 2, false),
  ('Em andamento', '#3B7BFF', 3, false),
  ('Revisão', '#9B6BF2', 4, false),
  ('Enviar para aprovação', '#00AEEF', 5, false),
  ('Publicar', '#2BB5A0', 6, false),
  ('Publicado/Finalizado', '#34C77B', 7, true),
  ('Cobrar', '#C9A227', 8, false);

insert into public.tags (name, color) values
  ('Atendimento', '#00AEEF'),
  ('Reunião', '#9B6BF2'),
  ('Design', '#E8618C'),
  ('Redação', '#F1A33C');
