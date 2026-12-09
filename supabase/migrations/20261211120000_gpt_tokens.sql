-- 4.2: ChatGPT (GPT personalizado com Actions). Each team member creates a personal token in
-- Configurações; the Workspace API (/api/gpt) checks it and then works AS that person, so
-- RLS, history, authorship and notifications are the same as in the app. Only a hash of the
-- token is stored; it is shown once. No SQL and no admin key ever reach ChatGPT.

create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  hint text not null,
  can_write boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists api_tokens_user_idx on public.api_tokens (user_id);

alter table public.api_tokens enable row level security;
drop policy if exists "own tokens or admin" on public.api_tokens;
create policy "own tokens or admin" on public.api_tokens for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
-- no insert/update/delete policies: only the functions below change tokens
revoke insert, update, delete on public.api_tokens from authenticated, anon;
grant select on public.api_tokens to authenticated;

create or replace function public.create_api_token(label text, writable boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  tok text := 'idn_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null or not public.is_internal() then
    raise exception 'Apenas a equipe pode conectar o ChatGPT.' using errcode = '42501';
  end if;
  if coalesce(trim(label), '') = '' then
    raise exception 'Dê um nome à conexão.' using errcode = '22023';
  end if;
  if (select count(*) from public.api_tokens where user_id = auth.uid() and revoked_at is null) >= 5 then
    raise exception 'Limite de 5 conexões ativas. Revogue uma antes de criar outra.' using errcode = '22023';
  end if;
  insert into public.api_tokens (user_id, name, token_hash, hint, can_write)
  values (auth.uid(), left(trim(label), 60), encode(sha256(convert_to(tok, 'UTF8')), 'hex'),
          right(tok, 4), coalesce(writable, false));
  return tok;
end;
$$;
revoke all on function public.create_api_token(text, boolean) from public, anon;
grant execute on function public.create_api_token(text, boolean) to authenticated;

create or replace function public.revoke_api_token(target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.api_tokens set revoked_at = now()
   where id = target and revoked_at is null
     and (user_id = auth.uid() or public.is_admin());
  if not found then
    raise exception 'Conexão não encontrada ou sem permissão.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.revoke_api_token(uuid) from public, anon;
grant execute on function public.revoke_api_token(uuid) to authenticated;

-- used only by the Workspace server (service role): who owns this token, if it still counts
create or replace function public.resolve_api_token(hash text)
returns table (token_id uuid, user_id uuid, can_write boolean)
language plpgsql security definer set search_path = public as $$
begin
  return query
    update public.api_tokens t set last_used_at = now()
      from public.profiles p
     where t.token_hash = hash and t.revoked_at is null
       and p.id = t.user_id and p.active and p.role in ('admin', 'membro')
       and (p.sessions_revoked_at is null or t.created_at > p.sessions_revoked_at)
    returning t.id, t.user_id, t.can_write;
end;
$$;
revoke all on function public.resolve_api_token(text) from public, anon, authenticated;
grant execute on function public.resolve_api_token(text) to service_role;
