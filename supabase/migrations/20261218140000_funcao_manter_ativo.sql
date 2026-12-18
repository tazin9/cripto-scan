-- Consulta mínima e pública para a rotina "Manter o banco ativo".
-- Não lê nenhuma tabela: só faz o Postgres responder, para contar como uso do banco.
create or replace function public.manter_ativo()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$ select 1 $$;

revoke all on function public.manter_ativo() from public;
grant execute on function public.manter_ativo() to anon, authenticated;
