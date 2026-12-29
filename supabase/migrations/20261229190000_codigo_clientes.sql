-- Codigo proprio do cliente, fase 1, aprovado pelo Brunno em 29/12/2026.
--
-- Antes, o codigo da conta morava colado no nome, no formato
-- codigo, barra vertical, nome. Esta fase cria a coluna codigo e
-- preenche a partir do trecho numerico antes da primeira barra, sem
-- mexer no nome. Assim o site que ja esta no ar continua funcionando
-- igual durante a transicao: seletor, busca, atualizacao em massa e
-- painel de venda seguem lendo o formato antigo ate o site novo sair.
--
-- A limpeza do nome fica na fase 2, aplicada so depois que o site novo
-- estiver publicado lendo a coluna codigo.
--
-- Cliente sem codigo continua sem codigo. Nome com barra depois do
-- codigo preserva o restante como nome na fase 2. Sem unicidade: a
-- tela avisa codigo repetido e pede confirmacao, como aprovado, em
-- vez de bloquear o cadastro no banco.
--
-- Rollback desta fase, sem perda, porque o nome nao foi tocado:
--   drop trigger if exists clientes_sincronizar_codigo on public.clientes;
--   drop function if exists public.clientes_sincronizar_codigo();
--   drop index if exists public.clientes_user_codigo_idx;
--   alter table public.clientes drop column if exists codigo;
--
-- A RLS da tabela ja cobre a coluna nova, sem policy nova e sem
-- afrouxar nada: cada usuario so enxerga os proprios clientes.

alter table public.clientes
  add column if not exists codigo text;

comment on column public.clientes.codigo is
  'Codigo da conta do cliente, so numeros, opcional. Separado do nome desde 29/12/2026.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'clientes_codigo_formato'
      and conrelid = 'public.clientes'::regclass
  ) then
    alter table public.clientes
      add constraint clientes_codigo_formato
      check (codigo is null or codigo ~ '^[0-9]+$');
  end if;
end $$;

create index if not exists clientes_user_codigo_idx
  on public.clientes (user_id, codigo)
  where codigo is not null;

-- Preenchimento a partir do formato antigo, sem tocar no nome.
update public.clientes
set codigo = trim(split_part(nome, '|', 1))
where codigo is null
  and nome ~ '^[0-9]+[[:space:]]*\|';

-- Durante a transicao, quem gravar no formato antigo mantem a coluna
-- em dia: o codigo sai do nome. O nome em si nao muda nesta fase.
create or replace function public.clientes_sincronizar_codigo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.nome ~ '^[0-9]+[[:space:]]*\|' then
    new.codigo := trim(split_part(new.nome, '|', 1));
  end if;
  if new.codigo is not null then
    new.codigo := nullif(trim(new.codigo), '');
  end if;
  return new;
end;
$$;

drop trigger if exists clientes_sincronizar_codigo on public.clientes;
create trigger clientes_sincronizar_codigo
  before insert or update of nome, codigo on public.clientes
  for each row execute function public.clientes_sincronizar_codigo();
