-- 2 Dec 2026: with the Asana/Clockify history (~30k tasks, ~60k comments, ~120k time entries)
-- the app no longer downloads everything at login:
--  * comments load when a task is opened; each task carries its comment count;
--  * old finished tasks and old time entries load on demand;
--  * the totals of what is not loaded come from archive_summary().

-- ---------------------------------------------------------------------------
-- Comment count on the task (the lists show it without loading the comments)
-- ---------------------------------------------------------------------------

alter table public.tasks add column if not exists comment_count integer not null default 0;

-- backfill without touching updated_at or firing the task history triggers
set session_replication_role = replica;
update public.tasks t set comment_count = c.n
from (select task_id, count(*)::int n from public.comments group by task_id) c
where c.task_id = t.id and t.comment_count is distinct from c.n;
set session_replication_role = origin;

create or replace function public.count_comments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.tasks set comment_count = comment_count + 1 where id = new.task_id;
  else
    update public.tasks set comment_count = greatest(comment_count - 1, 0) where id = old.task_id;
  end if;
  return null;
end;
$$;

revoke execute on function public.count_comments() from public, anon, authenticated;

drop trigger if exists comments_count on public.comments;
create trigger comments_count
  after insert or delete on public.comments
  for each row execute function public.count_comments();

-- ---------------------------------------------------------------------------
-- What is not loaded: totals only (respects the access rules of whoever asks)
-- ---------------------------------------------------------------------------

create or replace function public.archive_summary(entries_before timestamptz, tasks_before timestamptz)
returns json
language sql
stable
security invoker
set search_path = public
as $$
  select json_build_object(
    'hours', coalesce((
      select json_agg(x) from (
        select client_id, task_id, round(sum(extract(epoch from ended_at - started_at)) / 3600.0, 4) as hours
        from public.time_entries
        where ended_at is not null and started_at < entries_before
        group by client_id, task_id
      ) x), '[]'::json),
    'done', coalesce((
      select json_agg(y) from (
        select t.client_id, t.assignee_id, count(*)::int as n
        from public.tasks t join public.statuses s on s.id = t.status_id
        where s.is_done and t.parent_id is null and t.completed_at < tasks_before
        group by t.client_id, t.assignee_id
      ) y), '[]'::json)
  );
$$;

revoke execute on function public.archive_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.archive_summary(timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Indexes for the loading windows
-- ---------------------------------------------------------------------------

create index if not exists time_entries_started_idx on public.time_entries (started_at);
create index if not exists tasks_completed_idx on public.tasks (completed_at);
create index if not exists tasks_client_completed_idx on public.tasks (client_id, completed_at);
create index if not exists tasks_parent_idx on public.tasks (parent_id) where parent_id is not null;
create index if not exists tasks_assignee_idx on public.tasks (assignee_id);
create index if not exists comments_task_created_idx on public.comments (task_id, created_at);
