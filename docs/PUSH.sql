-- Avisos de chuva no celular (Web Push) do ChuvaJF.
-- Tabela de inscrições: só o navegador (anon) insere; ninguém lê pelo site.
create table if not exists public.push_inscricoes (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  plataforma text,
  user_agent text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint push_endpoint_valido check (endpoint like 'https://%' and char_length(endpoint) between 20 and 900),
  constraint push_p256dh_valido check (char_length(p256dh) between 40 and 200),
  constraint push_auth_valido check (char_length(auth) between 8 and 80)
);

alter table public.push_inscricoes enable row level security;
revoke all on public.push_inscricoes from anon, authenticated;
grant insert on public.push_inscricoes to anon;
grant select, insert, update, delete on public.push_inscricoes to service_role;

drop policy if exists push_inscricoes_insert on public.push_inscricoes;
create policy push_inscricoes_insert on public.push_inscricoes
  for insert to anon with check (ativo);

create or replace function public.push_inscricoes_limite() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.push_inscricoes
       where criado_em > now() - interval '1 hour') > 400 then
    raise exception 'Limite de inscrições por hora atingido';
  end if;
  return new;
end $$;

drop trigger if exists push_inscricoes_limite on public.push_inscricoes;
create trigger push_inscricoes_limite before insert on public.push_inscricoes
  for each row execute function public.push_inscricoes_limite();

-- Chaves VAPID do envio (só service_role lê; a pública também vai no site).
create table if not exists public.push_config (
  id smallint primary key default 1,
  vapid_public text not null,
  vapid_private text not null,
  vapid_subject text not null default 'mailto:contatochuvajf@hotmail.com',
  atualizado_em timestamptz not null default now(),
  constraint push_config_unico check (id = 1)
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
grant select, insert, update on public.push_config to service_role;
