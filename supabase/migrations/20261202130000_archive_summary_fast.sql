-- archive_summary() as security invoker ran the RLS checks for every one of the
-- ~120k time entries (18 s for a member, over the 8 s API limit). Same rules,
-- checked once: admin sees everyone's hours, member only their own, guest only the
-- finished tasks of their client, revoked/removed sessions get nothing.

create or replace function public.archive_summary(entries_before timestamptz, tasks_before timestamptz)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  internal boolean := public.is_internal();
  admin boolean := internal and public.is_admin();
  guest uuid := case when internal then null else public.guest_client() end;
begin
  return json_build_object(
    'hours', case when not internal then '[]'::json else coalesce((
      select json_agg(x) from (
        select client_id, task_id, round(sum(extract(epoch from ended_at - started_at)) / 3600.0, 4) as hours
        from public.time_entries
        where ended_at is not null and started_at < entries_before
          and (admin or user_id = me)
        group by client_id, task_id
      ) x), '[]'::json) end,
    'done', case when not internal and guest is null then '[]'::json else coalesce((
      select json_agg(y) from (
        select t.client_id, t.assignee_id, count(*)::int as n
        from public.tasks t join public.statuses s on s.id = t.status_id
        where s.is_done and t.parent_id is null and t.completed_at < tasks_before
          and (internal or t.client_id = guest)
        group by t.client_id, t.assignee_id
      ) y), '[]'::json) end
  );
end;
$$;

revoke execute on function public.archive_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.archive_summary(timestamptz, timestamptz) to authenticated;
