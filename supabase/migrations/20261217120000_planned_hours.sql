-- Items 3, 4 and 5 (14/12): planned hours.
--
-- direct_hours   main task with subtasks: hours of work on the task itself (coordination...).
--                Only these occupy the main task's pauta; estimate_hours becomes the overall
--                forecast of the delivery and no longer adds up with the steps.
-- plan           hours distributed over business days: {mode, start, perDay, end,
--                originalTotal, createdAt, replannedAt, days: [{date, hours}]}. A replan
--                replaces future days; originalTotal (the reference) never changes.
-- tag_baselines  references frozen by the first time entry of each task + tag
--                ({"<tag id>": hours, "_": no tag, "*": the task as a whole}).

alter table public.tasks
  add column if not exists direct_hours numeric check (direct_hours is null or (direct_hours >= 0 and direct_hours <= 1000)),
  add column if not exists plan jsonb check (plan is null or jsonb_typeof(plan->'days') = 'array'),
  add column if not exists tag_baselines jsonb not null default '{}'::jsonb;

-- Existing deliveries keep the same numbers: the main task's own estimate was its direct
-- work, and the total shown was that plus the steps.
alter table public.tasks disable trigger tasks_track;
alter table public.tasks disable trigger tasks_touch;
update public.tasks p
   set direct_hours = p.estimate_hours,
       estimate_hours = p.estimate_hours + k.steps
  from (select parent_id, sum(estimate_hours) steps from public.tasks
         where parent_id is not null group by parent_id) k
 where k.parent_id = p.id and p.estimate_hours > 0 and p.direct_hours is null;
alter table public.tasks enable trigger tasks_touch;
alter table public.tasks enable trigger tasks_track;

-- References are written only by the database (first entry, "acrescentar"), and the
-- original total of a distribution survives every replan.
create or replace function public.guard_task_refs()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('idonea.baseline', true), '') <> '1' then
    if tg_op = 'INSERT' then
      new.tag_baselines := '{}'::jsonb;
    else
      new.tag_baselines := old.tag_baselines;
    end if;
  end if;
  if tg_op = 'UPDATE' and old.plan is not null and new.plan is not null then
    new.plan := jsonb_set(jsonb_set(new.plan, '{originalTotal}', old.plan->'originalTotal'),
                          '{createdAt}', coalesce(old.plan->'createdAt', 'null'::jsonb));
  end if;
  if new.plan is not null and jsonb_array_length(new.plan->'days') > 370 then
    raise exception 'Distribuição longa demais.' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_guard_refs on public.tasks;
create trigger tasks_guard_refs before insert or update on public.tasks
  for each row execute function public.guard_task_refs();

-- What the first entry of a tag freezes: a main task with subtasks uses its direct work; a
-- subtask's distribution is compared as a whole; a whole task's distribution never hands
-- its total to the first tag, only the block of that day; otherwise Horas.
create or replace function public.freeze_tag_baselines()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
  has_steps boolean;
  day date;
  ref numeric;
  b jsonb;
  k text;
begin
  if new.task_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.task_id is not distinct from old.task_id
     and new.tag_ids is not distinct from old.tag_ids then
    return new;
  end if;
  select * into t from public.tasks where id = new.task_id for update;
  if not found then return new; end if;
  has_steps := exists (select 1 from public.tasks c where c.parent_id = t.id);
  day := (new.started_at at time zone 'America/Sao_Paulo')::date;

  if has_steps then
    ref := coalesce(t.direct_hours, 0);
  elsif t.plan is not null and jsonb_array_length(t.plan->'days') > 0 then
    if t.parent_id is not null then
      ref := (t.plan->>'originalTotal')::numeric;
    else
      select (d->>'hours')::numeric into ref
        from jsonb_array_elements(t.plan->'days') d
       where (d->>'date')::date >= day order by (d->>'date') limit 1;
      if ref is null then
        select (d->>'hours')::numeric into ref
          from jsonb_array_elements(t.plan->'days') d order by (d->>'date') desc limit 1;
      end if;
    end if;
  else
    ref := t.estimate_hours;
  end if;

  b := coalesce(t.tag_baselines, '{}'::jsonb);
  foreach k in array (case when coalesce(cardinality(new.tag_ids), 0) = 0 then array['_']
                           else new.tag_ids::text[] end) loop
    if not b ? k then b := b || jsonb_build_object(k, coalesce(ref, 0)); end if;
  end loop;
  if not has_steps and not b ? '*' then
    b := b || jsonb_build_object('*', coalesce(
      case when t.plan is not null then (t.plan->>'originalTotal')::numeric else t.estimate_hours end, 0));
  end if;

  if b is distinct from t.tag_baselines then
    perform set_config('idonea.baseline', '1', true);
    update public.tasks set tag_baselines = b where id = t.id;
    perform set_config('idonea.baseline', '', true);
  end if;
  return new;
end;
$$;
drop trigger if exists time_entries_freeze_baselines on public.time_entries;
create trigger time_entries_freeze_baselines after insert or update of task_id, tag_ids on public.time_entries
  for each row execute function public.freeze_tag_baselines();

-- "Acrescentar" is planned work too: the task's frozen reference grows with it.
create or replace function public.add_estimate(target uuid, extra numeric, note text default null)
returns numeric language plpgsql security invoker set search_path = public as $$
declare total numeric;
begin
  if extra is null or extra <= 0 or extra > 1000 then
    raise exception 'Tempo inválido.' using errcode = '22023';
  end if;
  perform set_config('idonea.estimate_add', '1', true);
  perform set_config('idonea.estimate_note', left(coalesce(trim(note), ''), 60), true);
  perform set_config('idonea.baseline', '1', true);
  update public.tasks set estimate_hours = coalesce(estimate_hours, 0) + extra,
         tag_baselines = case when tag_baselines ? '*'
                              then jsonb_set(tag_baselines, '{*}', to_jsonb((tag_baselines->>'*')::numeric + extra))
                              else tag_baselines end
   where id = target returning estimate_hours into total;
  perform set_config('idonea.baseline', '', true);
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

-- history of the planning fields
create or replace function public.track_task_planning()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.direct_hours is distinct from old.direct_hours then
    insert into public.activity (task_id, user_id, text)
    values (new.id, auth.uid(), case
      when new.direct_hours is null then 'removeu o trabalho direto nesta tarefa'
      else 'definiu o trabalho direto nesta tarefa em ' || public.fmt_hours(new.direct_hours) end);
  end if;
  if new.plan is distinct from old.plan then
    n := coalesce(jsonb_array_length(new.plan->'days'), 0);
    insert into public.activity (task_id, user_id, text)
    values (new.id, auth.uid(), case
      when new.plan is null then 'removeu a distribuição de horas'
      when old.plan is null then 'distribuiu ' || public.fmt_hours((new.plan->>'originalTotal')::numeric)
        || ' em ' || n || ' dia(s) útil(eis)'
      else 'replanejou as horas: ' || public.fmt_hours(
          (select coalesce(sum((d->>'hours')::numeric), 0) from jsonb_array_elements(new.plan->'days') d))
        || ' em ' || n || ' dia(s) útil(eis) (referência '
        || public.fmt_hours((new.plan->>'originalTotal')::numeric) || ')' end);
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_track_planning on public.tasks;
create trigger tasks_track_planning after update of direct_hours, plan on public.tasks
  for each row execute function public.track_task_planning();
