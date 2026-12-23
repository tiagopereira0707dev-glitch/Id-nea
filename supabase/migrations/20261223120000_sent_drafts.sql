-- Comentário enviado voltava como rascunho: um salvamento automático do rascunho que chegava
-- depois do comentário recriava a cópia (com o lembrete "comentário não enviado" depois).

-- 1. o banco não aceita como rascunho o texto que a pessoa acabou de comentar na tarefa
create or replace function public.skip_sent_draft()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from public.comments c
     where c.user_id = new.user_id and c.task_id = new.task_id and c.body = new.body
       and c.created_at > now() - interval '1 hour'
  ) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists comment_drafts_skip_sent on public.comment_drafts;
create trigger comment_drafts_skip_sent before insert or update on public.comment_drafts
  for each row execute function public.skip_sent_draft();

-- 2. depois de enviar, o app apaga a cópia (se ainda for igual ao que foi enviado)
create or replace function public.delete_sent_draft(target uuid, sent text)
returns void language sql security invoker set search_path = public as $$
  delete from public.comment_drafts
   where user_id = auth.uid() and task_id = target and body = sent;
$$;
revoke all on function public.delete_sent_draft(uuid, text) from public, anon;
grant execute on function public.delete_sent_draft(uuid, text) to authenticated;

-- 3. limpa as cópias que já ficaram (rascunho idêntico a um comentário publicado); o
--    trigger existente também tira o lembrete correspondente
delete from public.comment_drafts d
 where exists (
   select 1 from public.comments c
    where c.user_id = d.user_id and c.task_id = d.task_id and c.body = d.body
 );
