-- Aceita Google e e-mail. Depende de "Confirm email" LIGADO no Auth:
-- sem ele, qualquer um se cadastraria com o e-mail de outra pessoa.
create or replace function private.meu_email() returns text
language sql stable set search_path = ''
as $$
  select case when coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ?| array['google','email']
    then lower(auth.jwt() ->> 'email') end
$$;
