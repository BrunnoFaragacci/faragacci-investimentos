-- Codigo proprio do cliente, fase 2, aprovado pelo Brunno em 29/12/2026.
--
-- Aplicar somente depois que o site novo estiver publicado lendo a
-- coluna codigo criada na fase 1. Esta fase limpa o nome: sai o
-- codigo colado com barra e fica so o nome, preservando o restante
-- depois da primeira barra quando o nome tem barra no meio. Cliente
-- sem codigo nao muda. As carteiras salvas, que guardam o nome na
-- propria linha, tambem ficam so com o nome, e a conta delas ja mora
-- na coluna conta do registro.
--
-- A funcao de sincronizacao passa a normalizar gravacao no formato
-- antigo: se alguem gravar codigo, barra, nome, o codigo vai para a
-- coluna e o nome fica limpo. Gravacao nova, nome limpo e codigo na
-- coluna, passa sem mudanca.
--
-- Rollback desta fase, reconstruindo o formato antigo:
--   update public.clientes set nome = codigo || '|' || nome
--     where codigo is not null and nome !~ '^[0-9]+[[:space:]]*\|';
--   update public.consolidacao_carteiras
--     set cliente_nome = conta || '|' || cliente_nome
--     where conta is not null and conta <> ''
--       and cliente_nome is not null
--       and cliente_nome !~ '^[0-9]+[[:space:]]*\|';
-- e restaurar a funcao da fase 1, que so sincroniza o codigo sem
-- limpar o nome. O backup semanal cobre as tabelas, mas o rollback
-- acima nao depende dele.

update public.clientes
set codigo = coalesce(codigo, trim(split_part(nome, '|', 1))),
    nome = trim(substring(nome from position('|' in nome) + 1))
where nome ~ '^[0-9]+[[:space:]]*\|'
  and trim(substring(nome from position('|' in nome) + 1)) <> '';

update public.consolidacao_carteiras
set cliente_nome = trim(substring(cliente_nome from position('|' in cliente_nome) + 1))
where cliente_nome ~ '^[0-9]+[[:space:]]*\|'
  and trim(substring(cliente_nome from position('|' in cliente_nome) + 1)) <> '';

create or replace function public.clientes_sincronizar_codigo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.nome ~ '^[0-9]+[[:space:]]*\|'
     and trim(substring(new.nome from position('|' in new.nome) + 1)) <> '' then
    new.codigo := trim(split_part(new.nome, '|', 1));
    new.nome := trim(substring(new.nome from position('|' in new.nome) + 1));
  end if;
  if new.codigo is not null then
    new.codigo := nullif(trim(new.codigo), '');
  end if;
  return new;
end;
$$;
