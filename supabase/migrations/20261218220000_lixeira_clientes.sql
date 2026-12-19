-- Fase 3 (exclusão segura / lixeira de clientes), aprovada pelo Brunno.
--
-- Excluir um cliente passa a ser soft delete: a linha ganha `excluido_em`
-- e some das listas/buscas do site, mas todos os dados vinculados
-- (consolidação, carteiras, histórico, perfis, preços-alvo, análises,
-- arquivos no Storage) continuam intactos por 30 dias. Restaurar é voltar
-- `excluido_em` para null. A exclusão definitiva continua sendo o DELETE
-- de sempre (FKs em cascata), agora só a partir da tela da Lixeira e com
-- confirmação forte. Nada é expurgado automaticamente.
--
-- Idempotente e reversível: para reverter, basta
--   alter table public.clientes drop column if exists excluido_em;
-- (as funções abaixo voltam ao formato da baseline sem a coluna).
-- Não há unicidade em nome/e-mail, então recadastrar um cliente com o
-- mesmo nome/conta enquanto o antigo está na lixeira continua funcionando.

alter table public.clientes
  add column if not exists excluido_em timestamp with time zone;

comment on column public.clientes.excluido_em is
  'Soft delete (lixeira): quando preenchido, o cliente está excluído das listas/buscas e pode ser restaurado por 30 dias. Null = cliente ativo.';

create index if not exists clientes_lixeira_idx
  on public.clientes (user_id, excluido_em)
  where excluido_em is not null;

-- Conta de cliente não enxerga cliente na lixeira (nem a própria carteira).
create or replace function public.clientes_do_usuario()
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'public', 'auth'
as $function$
  select c.id from public.clientes c
  where c.usuario_id = auth.uid() and c.excluido_em is null
  union
  select c.id from public.clientes c
  join auth.users u on lower(u.email) = lower(c.email)
  where u.id = auth.uid() and c.email is not null and c.email <> '' and not c.acesso_bloqueado
    and c.excluido_em is null
    and u.email_confirmed_at is not null and u.confirmation_sent_at is not null
$function$;

-- Não liberar acesso de cliente que está na lixeira.
create or replace function public.liberar_acesso_cliente(p_cliente uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'auth'
as $function$
declare v_uid uuid;
begin
  select u.id into v_uid
  from public.clientes c
  join auth.users u on lower(u.email) = lower(c.email)
  where c.id = p_cliente and c.user_id = auth.uid() and c.excluido_em is null
    and c.email is not null and c.email <> '';
  update public.clientes set acesso_bloqueado = false, usuario_id = v_uid
  where id = p_cliente and user_id = auth.uid() and excluido_em is null;
  return true;
end;
$function$;

-- Situação de acesso só dos clientes ativos.
create or replace function public.situacao_acesso_clientes()
 returns table(cliente_id uuid, tem_conta boolean, verificado boolean, liberado boolean, bloqueado boolean)
 language sql
 stable security definer
 set search_path to 'public', 'auth'
as $function$
  select c.id,
         u.id is not null,
         coalesce(u.email_confirmed_at is not null and u.confirmation_sent_at is not null, false),
         c.usuario_id is not null or coalesce(not c.acesso_bloqueado and u.email_confirmed_at is not null and u.confirmation_sent_at is not null, false),
         c.acesso_bloqueado
  from public.clientes c
  left join auth.users u on lower(u.email) = lower(c.email)
  where c.user_id = auth.uid() and c.excluido_em is null
    and ((c.email is not null and c.email <> '') or c.usuario_id is not null)
$function$;
