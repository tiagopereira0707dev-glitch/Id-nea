-- Idônea Workspace — recurring task history
--  * tasks.series_id: every occurrence of a recurring task points to the first one, so the
--    "Tarefas anteriores" tab finds them even after a rename;
--  * tasks.completed_at: stamped when the task moves to a "done" status, cleared when reopened.

alter table public.tasks
  add column if not exists series_id uuid,
  add column if not exists completed_at timestamptz;

create index if not exists tasks_series_idx on public.tasks (series_id) where series_id is not null;

-- tasks completed before this update: the last status change in the history
update public.tasks t
set completed_at = coalesce(
  (select max(a.created_at) from public.activity a
    where a.task_id = t.id and a.text like 'mudou o status para %'),
  t.updated_at)
where t.completed_at is null
  and exists (select 1 from public.statuses s where s.id = t.status_id and s.is_done);

-- occurrences created before this update: same client, section, parent and name as the
-- task that still carries the rule
update public.tasks t
set series_id = r.id
from public.tasks r
where r.recurrence is not null
  and t.id <> r.id
  and t.series_id is null
  and t.recurrence is null
  and t.client_id = r.client_id
  and t.section_id = r.section_id
  and t.parent_id is not distinct from r.parent_id
  and t.name = r.name
  and exists (select 1 from public.statuses s where s.id = t.status_id and s.is_done);

-- from now on the database keeps the completion moment (the app never sends it);
-- created after the backfill above so it does not undo it
create or replace function public.stamp_completion()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  now_done boolean := exists (select 1 from public.statuses where id = new.status_id and is_done);
begin
  if tg_op = 'INSERT' then
    new.completed_at := case when now_done then now() end;
  elsif new.status_id is distinct from old.status_id then
    new.completed_at := case when now_done then now() end;
  else
    new.completed_at := old.completed_at;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_stamp_completion on public.tasks;
create trigger tasks_stamp_completion
  before insert or update on public.tasks
  for each row execute function public.stamp_completion();
