-- Review of 11 Nov 2026:
--  * every internal member can open every client (membership only fills pickers);
--  * guests ("convidado"): read-only access to one client, its tasks and the files marked for them;
--  * removing someone cuts access at once, keeps their history and can transfer open tasks;
--  * the last active administrator can never be removed or demoted;
--  * optional time on "Data de trabalho" / "Prazo máx." and task recurrence (incl. Nth business day);
--  * holiday calendar used by the business-day count.

-- ---------------------------------------------------------------------------
-- People: guests and removal
-- ---------------------------------------------------------------------------

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'membro', 'convidado')),
  add column guest_client_id uuid references public.clients (id) on delete set null,
  add column removed_at timestamptz;

alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites
  add constraint invites_role_check check (role in ('admin', 'membro', 'convidado')),
  add column client_id uuid references public.clients (id) on delete cascade,
  add constraint invites_guest_client check (role <> 'convidado' or client_id is not null);

-- internal team = active admins and members
create or replace function public.is_internal()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and active and role in ('admin', 'membro')
  );
$$;

-- the single client an active guest may see (null for everyone else)
create or replace function public.guest_client()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select guest_client_id from public.profiles where id = auth.uid() and active and role = 'convidado';
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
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

  insert into public.profiles (id, name, email, role, color, guest_client_id)
  values (
    new.id,
    coalesce(inv.name, new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    lower(new.email),
    case when is_first then 'admin' else inv.role end,
    palette[1 + (select count(*) from public.profiles) % array_length(palette, 1)],
    case when inv.role = 'convidado' then inv.client_id end
  );

  delete from public.invites where lower(email) = lower(new.email);
  return new;
end;
$$;

-- never leave the workspace without an active administrator
create or replace function public.keep_one_admin()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.role = 'admin' and old.active and not (new.role = 'admin' and new.active)
     and not exists (select 1 from public.profiles p where p.id <> old.id and p.role = 'admin' and p.active) then
    raise exception 'É preciso manter pelo menos um administrador ativo.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_keep_one_admin
  before update on public.profiles
  for each row execute function public.keep_one_admin();

-- Removing access: open tasks go to `transfer_to` (or lose their assignee), a running timer
-- is stopped, and the person leaves the client teams. Tasks, comments, files and hours stay.
create or replace function public.remove_member(target uuid, transfer_to uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem remover acessos.' using errcode = '42501';
  end if;
  if target = auth.uid() then
    raise exception 'Você não pode remover o seu próprio acesso.' using errcode = '42501';
  end if;
  if transfer_to is not null and not exists (
    select 1 from public.profiles where id = transfer_to and active and role in ('admin', 'membro')
  ) then
    raise exception 'Escolha uma pessoa ativa da equipe para receber as tarefas.' using errcode = '22023';
  end if;

  update public.tasks t
  set assignee_id = transfer_to
  from public.statuses s
  where s.id = t.status_id and not s.is_done and t.assignee_id = target;

  update public.time_entries set ended_at = greatest(now(), started_at + interval '1 second')
  where user_id = target and ended_at is null;

  delete from public.client_members where user_id = target;
  update public.profiles set active = false, removed_at = now() where id = target;
end;
$$;

create or replace function public.restore_member(target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem restaurar acessos.' using errcode = '42501';
  end if;
  update public.profiles set active = true, removed_at = null where id = target;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tasks: optional time and recurrence; files a guest may see
-- ---------------------------------------------------------------------------

alter table public.tasks
  add column work_time time, -- Idônea wall-clock time (America/Sao_Paulo)
  add column due_time time,
  add column recurrence jsonb; -- {freq, interval, weekdays?, monthly?, businessDaysOnly?}

alter table public.attachments add column guest_visible boolean not null default false;

-- ---------------------------------------------------------------------------
-- Holidays (business-day count skips them)
-- ---------------------------------------------------------------------------

create table public.holidays (
  date date primary key,
  name text not null
);

alter table public.holidays enable row level security;

insert into public.holidays (date, name) values
  ('2026-01-01', 'Confraternização Universal'),
  ('2026-02-16', 'Carnaval (ponto facultativo)'),
  ('2026-02-17', 'Carnaval (ponto facultativo)'),
  ('2026-04-03', 'Sexta-feira Santa'),
  ('2026-04-21', 'Tiradentes'),
  ('2026-05-01', 'Dia do Trabalho'),
  ('2026-06-04', 'Corpus Christi (ponto facultativo)'),
  ('2026-09-07', 'Independência do Brasil'),
  ('2026-10-12', 'Nossa Senhora Aparecida'),
  ('2026-11-02', 'Finados'),
  ('2026-11-15', 'Proclamação da República'),
  ('2026-11-20', 'Dia da Consciência Negra'),
  ('2026-12-25', 'Natal'),
  ('2027-01-01', 'Confraternização Universal'),
  ('2027-02-08', 'Carnaval (ponto facultativo)'),
  ('2027-02-09', 'Carnaval (ponto facultativo)'),
  ('2027-03-26', 'Sexta-feira Santa'),
  ('2027-04-21', 'Tiradentes'),
  ('2027-05-01', 'Dia do Trabalho'),
  ('2027-05-27', 'Corpus Christi (ponto facultativo)'),
  ('2027-09-07', 'Independência do Brasil'),
  ('2027-10-12', 'Nossa Senhora Aparecida'),
  ('2027-11-02', 'Finados'),
  ('2027-11-15', 'Proclamação da República'),
  ('2027-11-20', 'Dia da Consciência Negra'),
  ('2027-12-25', 'Natal')
on conflict (date) do nothing;

-- ---------------------------------------------------------------------------
-- Row level security, rewritten: internal team / guest of one client / nobody
-- (a removed person keeps a valid login but every policy below denies them at once)
-- ---------------------------------------------------------------------------

-- profiles
drop policy if exists "team reads profiles" on public.profiles;
create policy "team reads profiles" on public.profiles for select to authenticated
  using (public.is_internal());
create policy "read own profile" on public.profiles for select to authenticated
  using (id = auth.uid());
create policy "guest reads assignees" on public.profiles for select to authenticated
  using (
    public.guest_client() is not null
    and exists (select 1 from public.tasks t where t.client_id = public.guest_client() and t.assignee_id = profiles.id)
  );

-- clients & structure
drop policy if exists "team reads clients" on public.clients;
create policy "team reads clients" on public.clients for select to authenticated
  using (public.is_internal() or id = public.guest_client());

drop policy if exists "team reads client members" on public.client_members;
create policy "team reads client members" on public.client_members for select to authenticated
  using (public.is_internal());

drop policy if exists "team reads sections" on public.sections;
drop policy if exists "team creates sections" on public.sections;
drop policy if exists "team edits sections" on public.sections;
create policy "team reads sections" on public.sections for select to authenticated
  using (public.is_internal() or client_id = public.guest_client());
create policy "team creates sections" on public.sections for insert to authenticated
  with check (public.is_internal());
create policy "team edits sections" on public.sections for update to authenticated
  using (public.is_internal()) with check (public.is_internal());

drop policy if exists "team reads statuses" on public.statuses;
create policy "team reads statuses" on public.statuses for select to authenticated
  using (public.is_active_user());
drop policy if exists "team reads tags" on public.tags;
create policy "team reads tags" on public.tags for select to authenticated
  using (public.is_active_user());
drop policy if exists "team reads settings" on public.app_settings;
create policy "team reads settings" on public.app_settings for select to authenticated
  using (public.is_active_user());

create policy "team reads holidays" on public.holidays for select to authenticated
  using (public.is_internal());
create policy "admins manage holidays" on public.holidays for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "team reads templates" on public.task_templates;
create policy "team reads templates" on public.task_templates for select to authenticated
  using (public.is_internal());

-- tasks
drop policy if exists "team reads tasks" on public.tasks;
drop policy if exists "team creates tasks" on public.tasks;
drop policy if exists "team edits tasks" on public.tasks;
create policy "team reads tasks" on public.tasks for select to authenticated
  using (public.is_internal() or client_id = public.guest_client());
create policy "team creates tasks" on public.tasks for insert to authenticated
  with check (public.is_internal());
create policy "team edits tasks" on public.tasks for update to authenticated
  using (public.is_internal()) with check (public.is_internal());

-- attachments: guests only see the files marked for them, on their client's tasks
drop policy if exists "team reads attachments" on public.attachments;
drop policy if exists "team uploads attachments" on public.attachments;
create policy "team reads attachments" on public.attachments for select to authenticated
  using (
    public.is_internal()
    or (guest_visible and exists (
      select 1 from public.tasks t where t.id = task_id and t.client_id = public.guest_client()
    ))
  );
create policy "team uploads attachments" on public.attachments for insert to authenticated
  with check (public.is_internal() and uploaded_by = auth.uid());
create policy "team marks attachments" on public.attachments for update to authenticated
  using (public.is_internal()) with check (public.is_internal());

-- comments & history are internal
drop policy if exists "team reads comments" on public.comments;
drop policy if exists "team comments" on public.comments;
create policy "team reads comments" on public.comments for select to authenticated
  using (public.is_internal());
create policy "team comments" on public.comments for insert to authenticated
  with check (public.is_internal() and user_id = auth.uid());

drop policy if exists "team reads activity" on public.activity;
create policy "team reads activity" on public.activity for select to authenticated
  using (public.is_internal());

-- hours
drop policy if exists "read own or all as admin" on public.time_entries;
drop policy if exists "log own hours" on public.time_entries;
drop policy if exists "edit own or as admin" on public.time_entries;
drop policy if exists "delete own or as admin" on public.time_entries;
create policy "read own or all as admin" on public.time_entries for select to authenticated
  using (public.is_internal() and (user_id = auth.uid() or public.is_admin()));
create policy "log own hours" on public.time_entries for insert to authenticated
  with check (public.is_internal() and (user_id = auth.uid() or public.is_admin()));
create policy "edit own or as admin" on public.time_entries for update to authenticated
  using (public.is_internal() and (user_id = auth.uid() or public.is_admin()))
  with check (public.is_internal() and (user_id = auth.uid() or public.is_admin()));
create policy "delete own or as admin" on public.time_entries for delete to authenticated
  using (public.is_internal() and (user_id = auth.uid() or public.is_admin()));

drop policy if exists "read edit history" on public.time_entry_edits;
create policy "read edit history" on public.time_entry_edits for select to authenticated
  using (
    public.is_admin()
    or (public.is_internal() and exists (
      select 1 from public.time_entries e where e.id = entry_id and e.user_id = auth.uid()
    ))
  );

-- personal organisation
drop policy if exists "own sections" on public.my_sections;
create policy "own sections" on public.my_sections for all to authenticated
  using (public.is_internal() and user_id = auth.uid())
  with check (public.is_internal() and user_id = auth.uid());

drop policy if exists "own placements" on public.my_task_places;
create policy "own placements" on public.my_task_places for all to authenticated
  using (public.is_internal() and user_id = auth.uid())
  with check (public.is_internal() and user_id = auth.uid());

drop policy if exists "read own or shared views" on public.saved_views;
drop policy if exists "create own views" on public.saved_views;
drop policy if exists "edit own views or as admin" on public.saved_views;
drop policy if exists "delete own views or as admin" on public.saved_views;
create policy "read own or shared views" on public.saved_views for select to authenticated
  using (public.is_internal() and (owner_id = auth.uid() or shared));
create policy "create own views" on public.saved_views for insert to authenticated
  with check (public.is_internal() and owner_id = auth.uid());
create policy "edit own views or as admin" on public.saved_views for update to authenticated
  using (public.is_internal() and (owner_id = auth.uid() or public.is_admin()))
  with check (public.is_internal() and (owner_id = auth.uid() or public.is_admin()));
create policy "delete own views or as admin" on public.saved_views for delete to authenticated
  using (public.is_internal() and (owner_id = auth.uid() or public.is_admin()));

-- storage: same rule as the attachments table (also covers direct download links)
drop policy if exists "team reads attachment files" on storage.objects;
drop policy if exists "team uploads attachment files" on storage.objects;
create policy "team reads attachment files" on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments'
    and (
      public.is_internal()
      or exists (
        select 1
        from public.attachments a
        join public.tasks t on t.id = a.task_id
        where a.path = objects.name and a.guest_visible and t.client_id = public.guest_client()
      )
    )
  );
create policy "team uploads attachment files" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.is_internal());

alter publication supabase_realtime add table public.holidays;
