-- Transferir uma tarefa para outro cliente (Workspace e GPT).
-- A tarefa continua a mesma (id, comentários, histórico, anexos); as etapas e os registros de
-- horas ligados a ela passam para o novo cliente, para que os relatórios por cliente fiquem certos.

-- the hours guard/audit let move_task_to_client() change only the client of entries
create or replace function public.guard_time_entry()
returns trigger language plpgsql set search_path = public as $$
declare
  today date := public.local_day(now());
begin
  if public.is_admin() then
    return coalesce(new, old);
  end if;

  -- a task moved to another client takes its hours along (nothing else changes)
  if tg_op = 'UPDATE' and coalesce(current_setting('idonea.task_move', true), '') <> ''
     and new.user_id = old.user_id
     and new.started_at = old.started_at
     and new.ended_at is not distinct from old.ended_at
     and new.description is not distinct from old.description
     and new.task_id is not distinct from old.task_id
     and new.tag_ids = old.tag_ids then
    return new;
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
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.ended_at is null then
    return new; -- timer being stopped, not an edit
  end if;
  -- the task changed client: recorded once in the task's history, not on every entry
  if coalesce(current_setting('idonea.task_move', true), '') <> '' then
    return new;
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

/**
 * Moves a task (with its steps and hours) to another client, into `new_section` or the
 * client's first section. Returns the section used.
 */
create or replace function public.move_task_to_client(target uuid, new_client uuid, new_section uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
  from_name text;
  to_name text;
  sec uuid := new_section;
  ids uuid[];
begin
  if not public.is_internal() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = target;
  if not found then
    raise exception 'Tarefa não encontrada.' using errcode = 'P0002';
  end if;
  if t.parent_id is not null then
    raise exception 'Esta é uma etapa: transfira a tarefa principal, e as etapas vão junto.' using errcode = '22023';
  end if;
  select name into to_name from public.clients where id = new_client;
  if to_name is null then
    raise exception 'Cliente não encontrado.' using errcode = 'P0002';
  end if;
  if t.client_id = new_client then
    return t.section_id;
  end if;
  select name into from_name from public.clients where id = t.client_id;

  if sec is not null and not exists (select 1 from public.sections where id = sec and client_id = new_client) then
    raise exception 'A seção escolhida não é desse cliente.' using errcode = '22023';
  end if;
  if sec is null then
    select id into sec from public.sections where client_id = new_client order by position, name limit 1;
  end if;
  if sec is null then
    insert into public.sections (client_id, name, position) values (new_client, 'Tarefas', 0) returning id into sec;
  end if;

  select array_agg(id) into ids from public.tasks where id = target or parent_id = target;

  perform set_config('idonea.task_move', '1', true);
  update public.tasks
     set client_id = new_client,
         section_id = sec,
         position = case when id = target
           then coalesce((select max(position) + 1 from public.tasks where section_id = sec and parent_id is null), 0)
           else position end
   where id = any(ids);
  update public.time_entries set client_id = new_client where task_id = any(ids);
  perform set_config('idonea.task_move', '', true);

  insert into public.activity (task_id, user_id, text)
  values (target, auth.uid(), 'transferiu do cliente ' || coalesce(from_name, '—') || ' para ' || to_name);
  return sec;
end;
$$;

revoke all on function public.move_task_to_client(uuid, uuid, uuid) from public, anon;
grant execute on function public.move_task_to_client(uuid, uuid, uuid) to authenticated;
