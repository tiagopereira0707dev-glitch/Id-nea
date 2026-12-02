-- RLS performance with the full history: policies called is_internal(), is_admin(),
-- auth.uid()... once per row (13 s for a page of time entries). Wrapping each call in
-- "(select ...)" makes Postgres evaluate it once per query (initPlan), as recommended
-- by Supabase. The rules themselves do not change.

do $rls$
declare
  r record;
  fix constant text := '\m(auth\.uid|is_internal|is_admin|is_active_user|guest_client|session_ok)\(\)';
  q text;
  c text;
  stmt text;
begin
  perform set_config('search_path', 'public', true);
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') ~ fix or coalesce(with_check, '') ~ fix)
      -- already wrapped (migration re-run): Postgres shows it as "( SELECT is_admin() AS is_admin)"
      and coalesce(qual, '') || coalesce(with_check, '') !~* '\(\s*select\s+(auth\.)?(uid|is_internal|is_admin|is_active_user|guest_client|session_ok)\(\)'
  loop
    q := regexp_replace(r.qual, fix, '(select \1())', 'g');
    c := regexp_replace(r.with_check, fix, '(select \1())', 'g');
    stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if q is not null then stmt := stmt || ' using (' || q || ')'; end if;
    if c is not null then stmt := stmt || ' with check (' || c || ')'; end if;
    execute stmt;
  end loop;
end
$rls$;
