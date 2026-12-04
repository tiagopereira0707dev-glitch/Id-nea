-- Ajustes de 04/12/2026: excluir clientes, ações nos comentários (editar, fixar, excluir),
-- anexos nos comentários e histórico mais completo para a linha do tempo da tarefa.

-- ---------------------------------------------------------------- clients: usage and delete
-- what a client holds, counted on the server (the screen only has part of the history)
create or replace function public.client_usage(target uuid)
returns table (tasks bigint, comments bigint, attachments bigint, entries bigint, hours numeric)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from public.tasks t where t.client_id = target),
    (select count(*) from public.comments c join public.tasks t on t.id = c.task_id where t.client_id = target),
    (select count(*) from public.attachments a join public.tasks t on t.id = a.task_id where t.client_id = target),
    (select count(*) from public.time_entries e where e.client_id = target),
    (select coalesce(round(sum(extract(epoch from e.ended_at - e.started_at)) / 3600.0, 2), 0)
       from public.time_entries e where e.client_id = target and e.ended_at is not null)
  where public.is_admin();
$$;
revoke all on function public.client_usage(uuid) from public, anon;
grant execute on function public.client_usage(uuid) to authenticated;

-- admins only: removes the client with its sections, tasks, steps, comments, attachments and hours.
-- Returns the storage paths of the attachments so the app can delete the files.
create or replace function public.delete_client(target uuid)
returns setof text
language plpgsql security definer set search_path = public as $$
declare paths text[];
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Apenas administradores podem excluir clientes.' using errcode = '42501';
  end if;
  select coalesce(array_agg(a.path), '{}') into paths
    from public.attachments a join public.tasks t on t.id = a.task_id where t.client_id = target;
  -- hours would otherwise stay as "sem cliente"; the time-entry guard only lets admins touch old ones
  delete from public.time_entries where client_id = target;
  delete from public.notifications where task_id in (select id from public.tasks where client_id = target);
  delete from public.clients where id = target;
  return query select unnest(paths);
end;
$$;
revoke all on function public.delete_client(uuid) from public, anon;
grant execute on function public.delete_client(uuid) to authenticated;

-- ---------------------------------------------------------------- comments: edit, pin, delete
alter table public.comments
  add column if not exists edited_at timestamptz,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references public.profiles (id) on delete set null;

-- only the author edits the text (and only the text); pinning goes through pin_comment
revoke update on public.comments from authenticated;
grant update (body, edited_at) on public.comments to authenticated;
drop policy if exists "author edits comments" on public.comments;
create policy "author edits comments" on public.comments for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_internal()))
  with check (user_id = (select auth.uid()));

create or replace function public.stamp_comment_edit()
returns trigger language plpgsql as $$
begin
  if new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists comments_edit on public.comments;
create trigger comments_edit before update on public.comments
  for each row execute function public.stamp_comment_edit();

-- only the author deletes
drop policy if exists "owner or admin removes comments" on public.comments;
create policy "author removes comments" on public.comments for delete to authenticated
  using (user_id = (select auth.uid()) and (select public.is_internal()));

-- anyone on the team pins and unpins
create or replace function public.pin_comment(target uuid, pinned boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_internal() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.comments
     set pinned_at = case when pinned then now() end,
         pinned_by = case when pinned then auth.uid() end
   where id = target;
end;
$$;
revoke all on function public.pin_comment(uuid, boolean) from public, anon;
grant execute on function public.pin_comment(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- attachments inside comments
alter table public.attachments
  add column if not exists comment_id uuid references public.comments (id) on delete cascade;
create index if not exists attachments_comment_idx on public.attachments (comment_id) where comment_id is not null;

-- ---------------------------------------------------------------- history for the timeline
create or replace function public.fmt_hours(h numeric)
returns text language sql immutable as $$
  select case when h is null or h = 0 then '0h'
    else floor(h)::int || 'h' || case when round((h - floor(h)) * 60) > 0
      then lpad(round((h - floor(h)) * 60)::int::text, 2, '0') else '' end end;
$$;

create or replace function public.track_task()
returns trigger
language plpgsql security definer set search_path = public as $$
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
  if new.assignee_id is distinct from old.assignee_id then
    if new.assignee_id is not null then
      insert into public.activity (task_id, user_id, text)
      select new.id, auth.uid(), 'atribuiu a ' || p.name from public.profiles p where p.id = new.assignee_id;
      perform public.notify(new.assignee_id, 'assignment', 'Você foi atribuído a ' || new.name, new.id);
    else
      insert into public.activity (task_id, user_id, text) values (new.id, auth.uid(), 'removeu o responsável');
    end if;
  end if;
  if new.work_date is distinct from old.work_date or new.work_time is distinct from old.work_time then
    insert into public.activity (task_id, user_id, text)
    values (new.id, auth.uid(), 'alterou a data de trabalho de ' || public.fmt_when(old.work_date, old.work_time)
      || ' para ' || public.fmt_when(new.work_date, new.work_time));
  end if;
  if new.due_date is distinct from old.due_date or new.due_time is distinct from old.due_time then
    insert into public.activity (task_id, user_id, text)
    values (new.id, auth.uid(), 'alterou o prazo máximo de ' || public.fmt_when(old.due_date, old.due_time)
      || ' para ' || public.fmt_when(new.due_date, new.due_time));
  end if;
  if new.estimate_hours is distinct from old.estimate_hours then
    insert into public.activity (task_id, user_id, text)
    values (new.id, auth.uid(), 'alterou a estimativa de ' || public.fmt_hours(old.estimate_hours)
      || ' para ' || public.fmt_hours(new.estimate_hours));
  end if;
  if new.section_id is distinct from old.section_id and new.parent_id is null then
    insert into public.activity (task_id, user_id, text)
    select new.id, auth.uid(), 'moveu para a seção ' || s.name from public.sections s where s.id = new.section_id;
  end if;
  if new.name is distinct from old.name then
    -- typing saves in pieces: one line per person while they keep renaming
    update public.activity set text = 'renomeou a tarefa para ' || new.name, created_at = now()
     where id = (select id from public.activity
                  where task_id = new.id and user_id is not distinct from auth.uid()
                    and text like 'renomeou a tarefa para %' and created_at > now() - interval '5 minutes'
                  order by created_at desc limit 1);
    if not found then
      insert into public.activity (task_id, user_id, text) values (new.id, auth.uid(), 'renomeou a tarefa para ' || new.name);
    end if;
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
