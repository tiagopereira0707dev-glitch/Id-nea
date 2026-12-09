-- 4.1: estimates add up per stage of work. "Acrescentar" adds time to the estimate
-- (creation 30 min + review 5 min = 35 min) and the history says so; editing the value
-- directly stays a correction. Worked time keeps accumulating from time entries.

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
    -- add_estimate() marks additions, so a correction is never read as extra time
    if coalesce(current_setting('idonea.estimate_add', true), '') <> '' then
      insert into public.activity (task_id, user_id, text)
      values (new.id, auth.uid(), 'acrescentou ' || public.fmt_hours(new.estimate_hours - old.estimate_hours)
        || ' à estimativa' || coalesce(' (' || nullif(current_setting('idonea.estimate_note', true), '') || ')', '')
        || ': total ' || public.fmt_hours(new.estimate_hours));
    else
      insert into public.activity (task_id, user_id, text)
      values (new.id, auth.uid(), 'corrigiu a estimativa de ' || public.fmt_hours(old.estimate_hours)
        || ' para ' || public.fmt_hours(new.estimate_hours));
    end if;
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

create or replace function public.add_estimate(target uuid, extra numeric, note text default null)
returns numeric language plpgsql security invoker set search_path = public as $$
declare total numeric;
begin
  if extra is null or extra <= 0 or extra > 1000 then
    raise exception 'Tempo inválido.' using errcode = '22023';
  end if;
  perform set_config('idonea.estimate_add', '1', true);
  perform set_config('idonea.estimate_note', left(coalesce(trim(note), ''), 60), true);
  update public.tasks set estimate_hours = coalesce(estimate_hours, 0) + extra
   where id = target returning estimate_hours into total;
  perform set_config('idonea.estimate_add', '', true);
  perform set_config('idonea.estimate_note', '', true);
  if total is null then
    raise exception 'Tarefa não encontrada ou sem permissão.' using errcode = '42501';
  end if;
  return total;
end;
$$;
revoke all on function public.add_estimate(uuid, numeric, text) from public, anon;
grant execute on function public.add_estimate(uuid, numeric, text) to authenticated;
