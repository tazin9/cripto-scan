-- Testes de acesso. Dados fictícios; termina em rollback e não grava nada.
begin;
insert into public.administradores values ('admin@exemplo.com');
insert into public.carteiras (id, nome) values
  ('00000000-0000-0000-0000-00000000000a','A'), ('00000000-0000-0000-0000-00000000000b','B');
insert into public.membros values
  ('00000000-0000-0000-0000-00000000000a','a@exemplo.com'), ('00000000-0000-0000-0000-00000000000b','b@exemplo.com');
insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade,estado,enviado_por) values
  ('00000000-0000-0000-0000-00000000000a','APROVADA-A','2026-01-01 10:00','Depósito','BRL',100,'aprovada','x'),
  ('00000000-0000-0000-0000-00000000000b','APROVADA-B','2026-01-01 10:00','Depósito','BRL',100,'aprovada','x');
create temp table resultado (caso text, ok boolean);
grant insert, select on resultado to authenticated, anon;

create function pg_temp.entrar(email text, provedor text default 'google') returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('email', email, 'role','authenticated',
    'app_metadata', json_build_object('providers', json_build_array(provedor)))::text, true);
end $f$;
-- executa um comando e diz se foi recusado (erro) ou não afetou linha alguma
create function pg_temp.negado(cmd text) returns boolean language plpgsql as $f$
declare n int;
begin
  execute cmd; get diagnostics n = row_count; return n = 0;
exception when insufficient_privilege or check_violation or unique_violation then return true;
end $f$;
grant execute on function pg_temp.entrar(text,text), pg_temp.negado(text) to authenticated, anon;

set local role authenticated;
select pg_temp.entrar('a@exemplo.com');
insert into resultado select 'A vê só a própria transação', (select count(*) = 1 and min(num_ordem) = 'APROVADA-A' from public.transacoes);
insert into resultado select 'A vê só a própria carteira', (select count(*) = 1 from public.carteiras);
insert into resultado select 'A vê só o próprio vínculo', (select count(*) = 1 from public.membros);
insert into resultado select 'A não vê administradores', (select count(*) = 0 from public.administradores);
insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade) values ('00000000-0000-0000-0000-00000000000a','P-1','2026-01-02 10:00','Depósito','BRL',5);
insert into resultado select 'A envia em revisão com autor do token', (select estado = 'em_revisao' and enviado_por = 'a@exemplo.com' from public.transacoes where num_ordem = 'P-1');
insert into resultado select 'A não envia já aprovada', pg_temp.negado($c$insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade,estado) values ('00000000-0000-0000-0000-00000000000a','P-2','2026-01-02','Depósito','BRL',5,'aprovada')$c$);
insert into resultado select 'A não envia na carteira B', pg_temp.negado($c$insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade) values ('00000000-0000-0000-0000-00000000000b','P-3','2026-01-02','Depósito','BRL',5)$c$);
insert into resultado select 'A não forja o autor', pg_temp.negado($c$insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade,enviado_por) values ('00000000-0000-0000-0000-00000000000a','P-4','2026-01-02','Depósito','BRL',5,'b@exemplo.com')$c$);
insert into resultado select 'número repetido é recusado', pg_temp.negado($c$insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade) values ('00000000-0000-0000-0000-00000000000a','APROVADA-A','2026-01-02','Depósito','BRL',5)$c$);
insert into resultado select 'incompleta não conta nos totais', pg_temp.negado($c$insert into public.transacoes (carteira_id,num_ordem) values ('00000000-0000-0000-0000-00000000000a','P-5')$c$);
insert into resultado select 'A corrige a pendente', not pg_temp.negado($c$update public.transacoes set quantidade = 6 where num_ordem = 'P-1'$c$);
insert into resultado select 'A não aprova a própria', pg_temp.negado($c$update public.transacoes set estado = 'aprovada' where num_ordem = 'P-1'$c$);
insert into resultado select 'A não altera aprovada', pg_temp.negado($c$update public.transacoes set quantidade = 999 where num_ordem = 'APROVADA-A'$c$);
insert into resultado select 'A não muda de carteira', pg_temp.negado($c$update public.transacoes set carteira_id = '00000000-0000-0000-0000-00000000000b' where num_ordem = 'P-1'$c$);
insert into resultado select 'A não apaga', pg_temp.negado($c$delete from public.transacoes where num_ordem = 'P-1'$c$);
insert into resultado select 'A não se inclui na carteira B', pg_temp.negado($c$insert into public.membros values ('00000000-0000-0000-0000-00000000000b','a@exemplo.com')$c$);
insert into resultado select 'A não vira administrador', pg_temp.negado($c$insert into public.administradores values ('a@exemplo.com')$c$);
insert into resultado select 'A não cria carteira', pg_temp.negado($c$insert into public.carteiras (nome) values ('x')$c$);
insert into resultado select 'comprovante de outra carteira é recusado', pg_temp.negado($c$update public.transacoes set comprovante = '00000000-0000-0000-0000-00000000000b/x.jpg' where num_ordem = 'P-1'$c$);
insert into resultado select 'A envia arquivo na própria pasta', not pg_temp.negado($c$insert into storage.objects (bucket_id,name) values ('comprovantes','00000000-0000-0000-0000-00000000000a/x.jpg')$c$);
insert into resultado select 'A não envia arquivo na pasta de B', pg_temp.negado($c$insert into storage.objects (bucket_id,name) values ('comprovantes','00000000-0000-0000-0000-00000000000b/x.jpg')$c$);

select pg_temp.entrar('b@exemplo.com');
insert into resultado select 'B não vê arquivo de A', (select count(*) = 0 from storage.objects where bucket_id = 'comprovantes');
select pg_temp.entrar('estranho@exemplo.com');
insert into resultado select 'sem vínculo não vê nada', (select count(*) = 0 from public.transacoes) and (select count(*) = 0 from public.carteiras);
select pg_temp.entrar('a@exemplo.com','email');
insert into resultado select 'login que não é Google não vê nada', (select count(*) = 0 from public.transacoes);
select pg_temp.entrar('admin@exemplo.com');
insert into resultado select 'admin vê as duas carteiras', (select count(distinct carteira_id) = 2 from public.transacoes);
insert into resultado select 'admin não recusa sem motivo', pg_temp.negado($c$update public.transacoes set estado = 'recusada' where num_ordem = 'P-1'$c$);
insert into resultado select 'admin aprova', not pg_temp.negado($c$update public.transacoes set estado = 'aprovada' where num_ordem = 'P-1'$c$);
insert into resultado select 'admin recusa com motivo', not pg_temp.negado($c$update public.transacoes set estado = 'recusada', motivo = 'teste' where num_ordem = 'P-1'$c$);
insert into resultado select 'recusada libera o número', not pg_temp.negado($c$insert into public.transacoes (carteira_id,num_ordem,data_hora,tipo,par,quantidade) values ('00000000-0000-0000-0000-00000000000a','P-1','2026-01-03','Depósito','BRL',1)$c$);
insert into resultado select 'admin cria carteira', not pg_temp.negado($c$insert into public.carteiras (nome) values ('Nova')$c$);

reset role;
set local role anon;
insert into resultado select 'anônimo não lê', pg_temp.negado($c$select * from public.transacoes$c$);
reset role;
select count(*) as total, count(*) filter (where ok is true) as passaram,
  coalesce(string_agg(caso, '; ') filter (where ok is not true), '') as falhas from resultado;
rollback;
