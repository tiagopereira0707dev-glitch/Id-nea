-- Ajustes do teste de 21/12:
-- * "+" em tag_baselines guarda o que foi acrescentado (+ Acrescentar) depois do primeiro
--   play, para o previsto geral da tarefa simples ser a soma das etiquetas + acréscimos.
-- * set_tag_baseline corrige a previsão guardada de uma etiqueta (erro no primeiro play),
--   sem mexer nos registros de horas, e deixa a correção no histórico.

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
                              then tag_baselines
                                   || jsonb_build_object('*', (tag_baselines->>'*')::numeric + extra,
                                                         '+', coalesce((tag_baselines->>'+')::numeric, 0) + extra)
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

create or replace function public.set_tag_baseline(target uuid, tag text, hours numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b jsonb;
  before numeric;
  label text;
begin
  if not public.is_internal() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if tag is null or tag in ('*', '+') or length(tag) > 64 then
    raise exception 'Etiqueta inválida.' using errcode = '22023';
  end if;
  if hours is null or hours < 0 or hours > 1000 then
    raise exception 'Tempo inválido.' using errcode = '22023';
  end if;
  select tag_baselines into b from public.tasks where id = target for update;
  if not found then
    raise exception 'Tarefa não encontrada.' using errcode = '42501';
  end if;
  b := coalesce(b, '{}'::jsonb);
  before := (b->>tag)::numeric;
  if before is not distinct from hours then return b; end if;
  b := b || jsonb_build_object(tag, hours);
  perform set_config('idonea.baseline', '1', true);
  update public.tasks set tag_baselines = b where id = target;
  perform set_config('idonea.baseline', '', true);
  label := case when tag = '_' then 'sem etiqueta'
                else coalesce((select name from public.tags where id::text = tag), 'etiqueta') end;
  insert into public.activity (task_id, user_id, text)
  values (target, auth.uid(), 'corrigiu a previsão de ' || label || ' de '
          || case when before is null then 'sem previsão' else public.fmt_hours(before) end || ' para ' || public.fmt_hours(hours));
  return b;
end;
$$;
revoke all on function public.set_tag_baseline(uuid, text, numeric) from public, anon;
grant execute on function public.set_tag_baseline(uuid, text, numeric) to authenticated;
