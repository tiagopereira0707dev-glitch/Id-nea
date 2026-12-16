-- Concluir uma tarefa com subtarefas abertas: as etapas são concluídas junto e os timers que
-- estiverem rodando nelas (de qualquer pessoa) são encerrados e salvos.

create or replace function public.guard_time_entry()
returns trigger language plpgsql set search_path = public as $$
declare
  today date := public.local_day(now());
begin
  if public.is_admin() then
    return coalesce(new, old);
  end if;

  -- completing a task with its steps stops the timers running on them, whoever started them
  if tg_op = 'UPDATE' and coalesce(current_setting('idonea.stop_timers', true), '') <> ''
     and old.ended_at is null and new.ended_at is not null
     and new.user_id = old.user_id
     and new.started_at = old.started_at
     and new.description is not distinct from old.description
     and new.client_id is not distinct from old.client_id
     and new.task_id is not distinct from old.task_id
     and new.tag_ids = old.tag_ids then
    return new;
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

/** stops (and saves) the timers running on these tasks; returns how many were stopped */
create or replace function public.stop_task_timers(task_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_internal() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  perform set_config('idonea.stop_timers', '1', true);
  update public.time_entries set ended_at = date_trunc('second', now())
   where task_id = any(task_ids) and ended_at is null;
  get diagnostics n = row_count;
  perform set_config('idonea.stop_timers', '', true);
  return n;
end;
$$;

revoke all on function public.stop_task_timers(uuid[]) from public, anon;
grant execute on function public.stop_task_timers(uuid[]) to authenticated;
