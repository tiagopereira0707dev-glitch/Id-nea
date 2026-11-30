-- Review of 30 Nov 2026:
--  * revoke_sessions rejects calls without a signed-in person (F1);
--  * functions are no longer callable without login; internal ones (notify, notify_user,
--    wants, remind_drafts, fmt_when) only run from inside the database (F2);
--  * a revoked session loses its notifications and the other "own row" data too (F3);
--  * optional logo for the light theme;
--  * fixed search_path on the remaining functions.

-- ---------------------------------------------------------------------------
-- F1: ending sessions
-- ---------------------------------------------------------------------------

create or replace function public.revoke_sessions(target uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  who uuid := coalesce(target, auth.uid());
begin
  -- no login (or a session already ended) can never end anybody's sessions
  if me is null or not public.is_active_user() then
    raise exception 'Sessão inválida.' using errcode = '42501';
  end if;
  if who is distinct from me and not public.is_admin() then
    raise exception 'Apenas administradores podem encerrar sessões de outra pessoa.' using errcode = '42501';
  end if;
  update public.profiles set sessions_revoked_at = now() where id = who;
  insert into public.session_revocations (user_id, revoked_by) values (who, me);
  -- refresh tokens die with the sessions; the check in the rules already blocks current tokens
  begin
    delete from auth.sessions where user_id = who;
  exception when others then
    null;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- F2: who may call which function
-- ---------------------------------------------------------------------------

-- nothing in public is callable without login
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end
$$;

-- signed-in people: the helpers the access rules use, and the actions the app calls
grant execute on function
  public.session_ok(),
  public.is_admin(),
  public.is_internal(),
  public.is_active_user(),
  public.guest_client(),
  public.local_day(timestamptz),
  public.remove_member(uuid, uuid),
  public.restore_member(uuid),
  public.remind_my_drafts(),
  public.revoke_sessions(uuid)
to authenticated;

-- internal: only the database triggers (which run as the owner) use these
revoke execute on function
  public.notify(uuid, text, text, uuid, uuid),
  public.notify_user(uuid, text, uuid),
  public.wants(uuid, text),
  public.remind_drafts(uuid),
  public.fmt_when(date, time)
from authenticated;

-- trigger functions cannot be called through the API anyway; keep them out of reach too
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from authenticated', f);
  end loop;
end
$$;

-- maintenance (cron, SQL editor) keeps working
do $$
begin
  execute 'grant execute on all functions in schema public to service_role';
exception when undefined_object then
  null;
end
$$;

-- ---------------------------------------------------------------------------
-- F3: rules that only looked at the owner now also require a valid session
-- ---------------------------------------------------------------------------

drop policy if exists "own notifications" on public.notifications;
create policy "own notifications" on public.notifications for select to authenticated
  using (user_id = auth.uid() and public.is_active_user());
drop policy if exists "mark own notifications" on public.notifications;
create policy "mark own notifications" on public.notifications for update to authenticated
  using (user_id = auth.uid() and public.is_active_user())
  with check (user_id = auth.uid() and public.is_active_user());

drop policy if exists "read own or as admin" on public.session_revocations;
create policy "read own or as admin" on public.session_revocations for select to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.is_admin());

drop policy if exists "owner or admin removes attachments" on public.attachments;
create policy "owner or admin removes attachments" on public.attachments for delete to authenticated
  using ((uploaded_by = auth.uid() and public.is_internal()) or public.is_admin());

drop policy if exists "owner or admin removes comments" on public.comments;
create policy "owner or admin removes comments" on public.comments for delete to authenticated
  using ((user_id = auth.uid() and public.is_internal()) or public.is_admin());

drop policy if exists "owner or admin deletes attachment files" on storage.objects;
create policy "owner or admin deletes attachment files" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and ((owner = auth.uid() and public.is_internal()) or public.is_admin()));

drop policy if exists "own avatar upload" on storage.objects;
create policy "own avatar upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name like auth.uid()::text || '/%' and public.is_active_user());
drop policy if exists "own avatar update" on storage.objects;
create policy "own avatar update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name like auth.uid()::text || '/%' and public.is_active_user());
drop policy if exists "own avatar delete" on storage.objects;
create policy "own avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name like auth.uid()::text || '/%' and public.is_active_user());

-- "read own profile" stays without the session check on purpose: it is how the app
-- learns that the session was ended and signs the browser out. It shows only the
-- person's own name, e-mail and role, and the token expires within the hour.

-- ---------------------------------------------------------------------------
-- Light-theme logo
-- ---------------------------------------------------------------------------

alter table public.app_settings add column if not exists logo_light_url text;

-- ---------------------------------------------------------------------------
-- Fixed search_path on the functions that still lacked it
-- ---------------------------------------------------------------------------

alter function public.local_day(timestamptz) set search_path = public;
alter function public.fmt_when(date, time) set search_path = public;
alter function public.touch_updated_at() set search_path = public;
