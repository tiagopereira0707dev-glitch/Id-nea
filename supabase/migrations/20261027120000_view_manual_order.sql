-- Review of 26 Oct 2026: "Ordem manual" in saved views.
-- The order belongs to the view; dragging never changes the tasks themselves.

alter table public.saved_views add column manual_order uuid[] not null default '{}';

alter table public.saved_views drop constraint saved_views_sort_by_check;
alter table public.saved_views
  add constraint saved_views_sort_by_check
  check (sort_by in ('workDate', 'dueDate', 'client', 'name', 'status', 'manual'));
