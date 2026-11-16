-- Review of 13 Nov 2026:
--  * mentions: only people picked from the list (mention nodes) are notified, once per comment;
--    comments without @ no longer notify the assignee;
--  * notifications by kind (mention / assignment / update / draft) with per-person preferences;
--  * unsent comment drafts per person and conversation, with a single reminder after 1 h;
--  * "Meu perfil": name, photo, job title; e-mail follows the confirmed address;
--  * end every session of an account (self or admin), with an audit trail;
--  * any team member can rename / recolor a client; archiving stays with admins.

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column title text not null default '',
  add column avatar_url text,
  add column sessions_revoked_at timestamptz;

-- a token issued before "encerrar todas as sessões" no longer counts
create or replace function public.session_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.sessions_revoked_at is null
            or coalesce((auth.jwt() ->> 'iat')::bigint, 0) >= floor(extract(epoch from p.sessions_revoked_at))::bigint
     from public.profiles p where p.id = auth.uid()),
    false
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active)
     and public.session_ok();
$$;

create or replace function public.is_internal()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and active and role in ('admin', 'membro')
  ) and public.session_ok();
$$;

create or replace function public.guest_client()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select guest_client_id from public.profiles
  where id = auth.uid() and active and role = 'convidado' and public.session_ok();
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active) and public.session_ok();
$$;

-- everyone edits their own name, photo and job title; access fields stay with admins
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid() and public.is_active_user()) with check (id = auth.uid());

create or replace function public.protect_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- direct API calls run as "authenticated"; the definer functions below run as the owner
  if current_user = 'authenticated' and not public.is_admin() then
    new.role := old.role;
    new.active := old.active;
    new.guest_client_id := old.guest_client_id;
    new.removed_at := old.removed_at;
    new.email := old.email;
    new.sessions_revoked_at := old.sessions_revoked_at;
  end if;
  return new;
end;
$$;

create trigger profiles_protect
  before update on public.profiles
  for each row execute function public.protect_profile();

-- the profile e-mail changes only after the new address is confirmed in Supabase Auth
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- photos: public bucket, each person writes only in their own folder
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do nothing;

create policy "own avatar upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name like auth.uid()::text || '/%');
create policy "own avatar update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name like auth.uid()::text || '/%');
create policy "own avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name like auth.uid()::text || '/%');

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------

create table public.session_revocations (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  revoked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.session_revocations enable row level security;
create policy "read own or as admin" on public.session_revocations for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- signs the account out everywhere (including the current browser); admins may do it for anyone
create or replace function public.revoke_sessions(target uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  who uuid := coalesce(target, auth.uid());
begin
  if who is null then
    raise exception 'Sessão inválida.' using errcode = '42501';
  end if;
  if who <> auth.uid() and not public.is_admin() then
    raise exception 'Apenas administradores podem encerrar sessões de outra pessoa.' using errcode = '42501';
  end if;
  update public.profiles set sessions_revoked_at = now() where id = who;
  insert into public.session_revocations (user_id, revoked_by) values (who, auth.uid());
  -- refresh tokens die with the sessions; the check above already blocks current tokens
  begin
    delete from auth.sessions where user_id = who;
  exception when others then
    null;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications: kinds and preferences
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column kind text not null default 'assignment'
    check (kind in ('mention', 'assignment', 'update', 'draft')),
  add column comment_id uuid references public.comments (id) on delete cascade;

update public.notifications set kind = 'mention' where text like '%mencionou você%';

create table public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade default auth.uid(),
  mentions boolean not null default true,
  assignments boolean not null default true,
  updates boolean not null default false,
  drafts boolean not null default true
);

alter table public.notification_prefs enable row level security;
create policy "own preferences" on public.notification_prefs for all to authenticated
  using (user_id = auth.uid() and public.is_active_user())
  with check (user_id = auth.uid() and public.is_active_user());

create or replace function public.wants(target uuid, what text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select case what
              when 'mention' then mentions
              when 'assignment' then assignments
              when 'update' then updates
              when 'draft' then drafts
            end
     from public.notification_prefs where user_id = target),
    what <> 'update'  -- defaults: everything on except updates
  );
$$;

-- one notification, only for an active internal person who wants it, never for the author
create or replace function public.notify(target uuid, what text, msg text, task uuid, cmt uuid default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, kind, text, task_id, comment_id)
  select target, what, msg, task, cmt
  where target is not null
    and target is distinct from auth.uid()
    and exists (select 1 from public.profiles p where p.id = target and p.active and p.role in ('admin', 'membro'))
    and public.wants(target, what);
$$;

create or replace function public.fmt_when(d date, t time)
returns text
language sql
immutable
as $$
  select case when d is null then 'sem data'
              else to_char(d, 'DD/MM/YYYY') || coalesce(' ' || to_char(t, 'HH24:MI'), '') end;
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
    perform public.notify(new.assignee_id, 'assignment', 'Você foi atribuído a ' || new.name, new.id);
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
    perform public.notify(new.assignee_id, 'assignment', 'Você foi atribuído a ' || new.name, new.id);
  end if;
  if new.due_date is distinct from old.due_date then
    insert into public.activity (task_id, user_id, text) values (new.id, auth.uid(), 'alterou o prazo máximo');
  end if;

  -- updates for the assignee (when they did not just receive the task)
  if new.assignee_id is not null and new.assignee_id is not distinct from old.assignee_id then
    if new.due_date is distinct from old.due_date or new.due_time is distinct from old.due_time then
      perform public.notify(new.assignee_id, 'update',
        'O prazo de ' || new.name || ' mudou de ' || public.fmt_when(old.due_date, old.due_time)
          || ' para ' || public.fmt_when(new.due_date, new.due_time), new.id);
    end if;
    if new.work_date is distinct from old.work_date or new.work_time is distinct from old.work_time then
      perform public.notify(new.assignee_id, 'update',
        'A data de trabalho de ' || new.name || ' mudou de ' || public.fmt_when(old.work_date, old.work_time)
          || ' para ' || public.fmt_when(new.work_date, new.work_time), new.id);
    end if;
    if new.status_id is distinct from old.status_id then
      perform public.notify(new.assignee_id, 'update',
        'O status de ' || new.name || ' mudou de '
          || coalesce((select name from public.statuses where id = old.status_id), '—') || ' para '
          || coalesce((select name from public.statuses where id = new.status_id), '—'), new.id);
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Comment drafts and reminders
-- ---------------------------------------------------------------------------

create table public.comment_drafts (
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, task_id)
);

alter table public.comment_drafts enable row level security;
create policy "own drafts" on public.comment_drafts for all to authenticated
  using (user_id = auth.uid() and public.is_internal())
  with check (user_id = auth.uid() and public.is_internal());

-- a discarded draft takes its reminder with it
create or replace function public.drop_draft_reminder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications where user_id = old.user_id and task_id = old.task_id and kind = 'draft';
  return old;
end;
$$;

create trigger comment_drafts_drop_reminder
  after delete on public.comment_drafts
  for each row execute function public.drop_draft_reminder();

-- a single reminder per draft untouched for 1 h (only for people who want it)
create or replace function public.remind_drafts(only_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, kind, text, task_id)
  select d.user_id, 'draft', 'Você tem um comentário não enviado em ' || t.name, d.task_id
  from public.comment_drafts d
  join public.tasks t on t.id = d.task_id
  join public.profiles p on p.id = d.user_id and p.active and p.role in ('admin', 'membro')
  where d.updated_at < now() - interval '1 hour'
    and (only_user is null or d.user_id = only_user)
    and public.wants(d.user_id, 'draft')
    and not exists (
      select 1 from public.notifications n
      where n.user_id = d.user_id and n.task_id = d.task_id and n.kind = 'draft'
    );
$$;

revoke execute on function public.remind_drafts(uuid) from public, anon, authenticated;

-- the app calls this for the signed-in person (on load and every few minutes)
create or replace function public.remind_my_drafts()
returns void
language sql
security definer
set search_path = public
as $$
  select public.remind_drafts(auth.uid()) where public.is_internal();
$$;

-- also server-side every 5 minutes when pg_cron is available
do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('idonea-draft-reminders', '*/5 * * * *', 'select public.remind_drafts(null)');
exception when others then
  raise notice 'pg_cron indisponível: os lembretes são criados quando a pessoa abre o app.';
end
$cron$;

-- ---------------------------------------------------------------------------
-- Comments: mentions come from the people list; publishing clears the draft
-- ---------------------------------------------------------------------------

create or replace function public.track_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  m uuid;
begin
  select * into t from public.tasks where id = new.task_id;

  for m in
    select distinct coalesce(x[1], x[2])::uuid
    from regexp_matches(
      new.body,
      'data-type="mention"[^>]*?data-id="([0-9a-fA-F-]{36})"|data-id="([0-9a-fA-F-]{36})"[^>]*?data-type="mention"',
      'g'
    ) as x
  loop
    perform public.notify(m, 'mention', 'Você foi mencionado em ' || t.name, t.id, new.id);
  end loop;

  delete from public.comment_drafts where user_id = new.user_id and task_id = new.task_id;
  delete from public.notifications where user_id = new.user_id and task_id = new.task_id and kind = 'draft';
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Clients: everyone renames / recolors; archiving and the client team stay with admins
-- ---------------------------------------------------------------------------

create policy "team edits clients" on public.clients for update to authenticated
  using (public.is_internal()) with check (public.is_internal());

create or replace function public.protect_client()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user = 'authenticated' and not public.is_admin() then
    new.archived := old.archived;
  end if;
  return new;
end;
$$;

create trigger clients_protect
  before update on public.clients
  for each row execute function public.protect_client();
