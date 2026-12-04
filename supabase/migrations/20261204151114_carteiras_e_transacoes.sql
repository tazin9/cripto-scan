create schema if not exists private;

create table public.administradores (
  email text primary key check (email = lower(email))
);

create table public.carteiras (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 80),
  meta_btc numeric check (meta_btc > 0),
  criada_em timestamptz not null default now()
);

create table public.membros (
  carteira_id uuid not null references public.carteiras(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) <= 254),
  primary key (carteira_id, email)
);
create index membros_email on public.membros (email);

-- E-mail do token, somente para quem entrou com Google. security invoker.
create function private.meu_email() returns text
language sql stable set search_path = ''
as $$
  select case when coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
    then lower(auth.jwt() ->> 'email') end
$$;
revoke all on function private.meu_email() from public;
grant usage on schema private to authenticated;
grant execute on function private.meu_email() to authenticated;

create table public.transacoes (
  id uuid primary key default gen_random_uuid(),
  carteira_id uuid not null references public.carteiras(id),
  num_ordem text not null check (length(num_ordem) between 1 and 120),
  data_hora timestamp,
  conta text not null default '' check (length(conta) <= 80),
  tipo text check (tipo in ('Trade','Conversão','Depósito','Saque')),
  par text not null default '' check (length(par) <= 25),
  lado text not null default '' check (lado in ('','Compra','Venda')),
  preco numeric check (preco >= 0),
  quantidade numeric check (quantidade >= 0),
  total numeric check (total >= 0),
  taxa numeric not null default 0 check (taxa >= 0),
  moeda_taxa text not null default '' check (length(moeda_taxa) <= 10),
  comprovante text not null default '' check (length(comprovante) <= 300),
  obs text not null default '' check (length(obs) <= 1000),
  estado text not null default 'em_revisao' check (estado in ('aguardando_leitura','em_revisao','aprovada','recusada')),
  motivo text not null default '' check (length(motivo) <= 500),
  enviado_por text default private.meu_email(),
  criada_em timestamptz not null default now(),
  -- o que conta nos totais precisa estar completo
  constraint completa_quando_conta check (
    estado not in ('em_revisao','aprovada') or (
      tipo is not null and data_hora is not null and quantidade is not null and quantidade > 0 and par <> ''
      and (tipo in ('Depósito','Saque') or (total is not null and total > 0 and lado <> ''))
      and (taxa = 0 or moeda_taxa <> ''))),
  constraint comprovante_da_carteira check (comprovante = '' or starts_with(comprovante, carteira_id::text || '/')),
  constraint recusada_com_motivo check (estado <> 'recusada' or motivo <> '')
);
create unique index transacoes_num_ordem on public.transacoes (carteira_id, num_ordem) where estado <> 'recusada';
create index transacoes_carteira_data on public.transacoes (carteira_id, data_hora);

alter table public.administradores enable row level security;
alter table public.carteiras enable row level security;
alter table public.membros enable row level security;
alter table public.transacoes enable row level security;

revoke all on public.administradores, public.carteiras, public.membros, public.transacoes from anon, authenticated;
grant select on public.administradores to authenticated;
grant select, insert, update on public.carteiras to authenticated;
grant select, insert, delete on public.membros to authenticated;
grant select on public.transacoes to authenticated;
grant insert (carteira_id, num_ordem, data_hora, conta, tipo, par, lado, preco, quantidade, total, taxa, moeda_taxa, comprovante, obs, estado, motivo) on public.transacoes to authenticated;
grant update (num_ordem, data_hora, conta, tipo, par, lado, preco, quantidade, total, taxa, moeda_taxa, comprovante, obs, estado, motivo) on public.transacoes to authenticated;

create policy ver_proprio_admin on public.administradores for select to authenticated
  using (email = (select private.meu_email()));

create policy ver_membros on public.membros for select to authenticated
  using (email = (select private.meu_email()) or exists (select 1 from public.administradores));
create policy admin_inclui_membro on public.membros for insert to authenticated
  with check (exists (select 1 from public.administradores));
create policy admin_remove_membro on public.membros for delete to authenticated
  using (exists (select 1 from public.administradores));

create policy ver_carteiras on public.carteiras for select to authenticated
  using (exists (select 1 from public.administradores)
      or id in (select m.carteira_id from public.membros m where m.email = (select private.meu_email())));
create policy admin_cria_carteira on public.carteiras for insert to authenticated
  with check (exists (select 1 from public.administradores));
create policy admin_altera_carteira on public.carteiras for update to authenticated
  using (exists (select 1 from public.administradores))
  with check (exists (select 1 from public.administradores));

create policy ver_transacoes on public.transacoes for select to authenticated
  using (exists (select 1 from public.administradores)
      or carteira_id in (select m.carteira_id from public.membros m where m.email = (select private.meu_email())));

create policy membro_envia on public.transacoes for insert to authenticated
  with check (
    estado in ('em_revisao','aguardando_leitura') and motivo = ''
    and carteira_id in (select m.carteira_id from public.membros m where m.email = (select private.meu_email())));
create policy admin_envia on public.transacoes for insert to authenticated
  with check (exists (select 1 from public.administradores));

create policy membro_corrige_pendente on public.transacoes for update to authenticated
  using (
    estado in ('em_revisao','aguardando_leitura')
    and carteira_id in (select m.carteira_id from public.membros m where m.email = (select private.meu_email())))
  with check (
    estado in ('em_revisao','aguardando_leitura') and motivo = ''
    and carteira_id in (select m.carteira_id from public.membros m where m.email = (select private.meu_email())));
create policy admin_altera on public.transacoes for update to authenticated
  using (exists (select 1 from public.administradores))
  with check (exists (select 1 from public.administradores));

-- Comprovantes: arquivos privados, uma pasta por carteira.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 2097152, array['image/jpeg']);

create policy ver_comprovantes on storage.objects for select to authenticated
  using (bucket_id = 'comprovantes' and (
    exists (select 1 from public.administradores)
    or (storage.foldername(name))[1] in (select m.carteira_id::text from public.membros m where m.email = (select private.meu_email()))));
create policy enviar_comprovantes on storage.objects for insert to authenticated
  with check (bucket_id = 'comprovantes' and (
    exists (select 1 from public.administradores)
    or (storage.foldername(name))[1] in (select m.carteira_id::text from public.membros m where m.email = (select private.meu_email()))));
