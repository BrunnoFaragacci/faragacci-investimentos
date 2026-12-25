-- Usuarios e permissoes editaveis, aprovados pelo Brunno em 25/12/2026.
--
-- Modelo: outra pessoa com clientes proprios, isolados por dono no banco.
-- O master administra contas e permissoes sem enxergar clientes dos outros.
-- Permissao vale no banco, junto com o dono do registro: sem permissao, a
-- consulta volta vazia e a escrita e recusada mesmo chamando a API direto.
-- A tela apenas esconde o que o usuario nao pode usar.
--
-- Conjuntos: leitura, operacional e master, com ajuste fino por
-- interruptores gravados em profiles.permissoes. O campo role continua
-- existindo para compatibilidade com telas antigas e fica sincronizado:
-- quem tem gerenciar_usuarios e master, os demais sao comum.

alter table public.profiles
  add column if not exists permissoes jsonb,
  add column if not exists conjunto text,
  add column if not exists ativo boolean not null default true,
  add column if not exists convite_pendente boolean not null default false,
  add column if not exists troca_senha_obrigatoria boolean not null default false,
  add column if not exists troca_senha_solicitada_em timestamp with time zone;

comment on column public.profiles.permissoes is
  'Interruptores de permissao do usuario, conferidos no banco junto com o dono do registro.';
comment on column public.profiles.ativo is
  'Usuario desativado perde o acesso sem apagar dados nem historico.';

-- Conjuntos prontos. Operacional nao edita cadastros compartilhados nem
-- exclui definitivo, conforme a proposta aprovada.
create or replace function public.permissoes_conjunto(p_conjunto text)
returns jsonb
language sql
immutable
set search_path to 'public'
as $function$
  select case p_conjunto
    when 'leitura' then jsonb_build_object(
      'ver_clientes', true, 'editar_clientes', false, 'consolidacao', false,
      'disparo_whatsapp', false, 'email_massa', false,
      'analises_ferramentas', true, 'carteira_recomendada', false,
      'excluir_lixeira', false, 'gerenciar_usuarios', false)
    when 'master' then jsonb_build_object(
      'ver_clientes', true, 'editar_clientes', true, 'consolidacao', true,
      'disparo_whatsapp', true, 'email_massa', true,
      'analises_ferramentas', true, 'carteira_recomendada', true,
      'excluir_lixeira', true, 'gerenciar_usuarios', true)
    else jsonb_build_object(
      'ver_clientes', true, 'editar_clientes', true, 'consolidacao', true,
      'disparo_whatsapp', true, 'email_massa', true,
      'analises_ferramentas', true, 'carteira_recomendada', false,
      'excluir_lixeira', false, 'gerenciar_usuarios', false)
  end;
$function$;

-- Mantem so as chaves conhecidas, sempre booleanas. Editar pressupoe ver.
create or replace function public.normalizar_permissoes(p_permissoes jsonb)
returns jsonb
language sql
immutable
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'ver_clientes', coalesce((p_permissoes ->> 'ver_clientes')::boolean, false)
      or coalesce((p_permissoes ->> 'editar_clientes')::boolean, false),
    'editar_clientes', coalesce((p_permissoes ->> 'editar_clientes')::boolean, false),
    'consolidacao', coalesce((p_permissoes ->> 'consolidacao')::boolean, false),
    'disparo_whatsapp', coalesce((p_permissoes ->> 'disparo_whatsapp')::boolean, false),
    'email_massa', coalesce((p_permissoes ->> 'email_massa')::boolean, false),
    'analises_ferramentas', coalesce((p_permissoes ->> 'analises_ferramentas')::boolean, false),
    'carteira_recomendada', coalesce((p_permissoes ->> 'carteira_recomendada')::boolean, false),
    'excluir_lixeira', coalesce((p_permissoes ->> 'excluir_lixeira')::boolean, false),
    'gerenciar_usuarios', coalesce((p_permissoes ->> 'gerenciar_usuarios')::boolean, false)
  );
$function$;

create or replace function public.conjunto_das_permissoes(p_permissoes jsonb)
returns text
language sql
immutable
set search_path to 'public'
as $function$
  select case
    when public.normalizar_permissoes(p_permissoes) = public.permissoes_conjunto('master') then 'master'
    when public.normalizar_permissoes(p_permissoes) = public.permissoes_conjunto('operacional') then 'operacional'
    when public.normalizar_permissoes(p_permissoes) = public.permissoes_conjunto('leitura') then 'leitura'
    else 'personalizado'
  end;
$function$;

-- Migracao das contas atuais mantendo o acesso: master vira Master e
-- comum vira Operacional, so com os proprios clientes, como hoje.
update public.profiles
set permissoes = case when role = 'master'
      then public.permissoes_conjunto('master')
      else public.permissoes_conjunto('operacional') end,
    conjunto = case when role = 'master' then 'master' else 'operacional' end,
    ativo = coalesce(ativo, true)
where permissoes is null or conjunto is null;

alter table public.profiles
  alter column permissoes set default public.permissoes_conjunto('leitura'),
  alter column conjunto set default 'leitura';

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'profiles_conjunto_check'
                   and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles
      add constraint profiles_conjunto_check
      check (conjunto in ('leitura', 'operacional', 'master', 'personalizado'));
  end if;
end $$;

-- Conferencia central. Usuario desativado, com convite pendente ou com
-- troca de senha obrigatoria nao tem permissao nenhuma ate regularizar.
create or replace function public.tem_permissao(p_permissao text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.ativo
      and not p.convite_pendente
      and not p.troca_senha_obrigatoria
      and coalesce((p.permissoes ->> p_permissao)::boolean, false)
  );
$function$;

create or replace function public.tem_alguma_permissao(p_permissoes text[])
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.ativo
      and not p.convite_pendente
      and not p.troca_senha_obrigatoria
      and exists (
        select 1 from unnest(p_permissoes) as k
        where coalesce((p.permissoes ->> k)::boolean, false)
      )
  );
$function$;

create or replace function public.is_master()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.tem_permissao('gerenciar_usuarios');
$function$;

grant execute on function public.tem_permissao(text) to anon, authenticated;
grant execute on function public.tem_alguma_permissao(text[]) to anon, authenticated;
grant execute on function public.is_master() to anon, authenticated;

-- Auditoria de administracao de usuarios, visivel so para master.
create table if not exists public.auditoria_usuarios (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamp with time zone not null default now(),
  ator_id uuid,
  ator_email text,
  alvo_id uuid,
  alvo_email text,
  acao text not null,
  detalhes jsonb not null default '{}'::jsonb
);

alter table public.auditoria_usuarios enable row level security;

drop policy if exists "Master le auditoria de usuarios" on public.auditoria_usuarios;
create policy "Master le auditoria de usuarios" on public.auditoria_usuarios
  for select to authenticated
  using (public.is_master());

revoke all on public.auditoria_usuarios from anon, authenticated;
grant select on public.auditoria_usuarios to authenticated;
grant all on public.auditoria_usuarios to service_role;

create or replace function public.registrar_auditoria_usuario(
  p_acao text, p_alvo_id uuid, p_alvo_email text, p_detalhes jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_ator_email text;
begin
  select email into v_ator_email from auth.users where id = auth.uid();
  insert into public.auditoria_usuarios (ator_id, ator_email, alvo_id, alvo_email, acao, detalhes)
  values (auth.uid(), v_ator_email, p_alvo_id, p_alvo_email, p_acao, coalesce(p_detalhes, '{}'::jsonb));
end;
$function$;

revoke all on function public.registrar_auditoria_usuario(text, uuid, text, jsonb)
  from public, anon, authenticated;

-- Editar permissoes: so master, nunca as proprias, ultimo master protegido.
create or replace function public.definir_permissoes_usuario(
  p_alvo_id uuid, p_permissoes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_alvo public.profiles%rowtype;
  v_novas jsonb;
  v_conjunto text;
  v_masters_ativos integer;
begin
  if not public.is_master() then
    raise exception 'Apenas usuarios master podem editar permissoes.';
  end if;
  if p_alvo_id = auth.uid() then
    raise exception 'Voce nao pode alterar as proprias permissoes.';
  end if;

  perform pg_advisory_xact_lock(20261225);

  select * into v_alvo from public.profiles where id = p_alvo_id for update;
  if not found then
    raise exception 'Usuario nao encontrado.';
  end if;

  v_novas := public.normalizar_permissoes(coalesce(p_permissoes, '{}'::jsonb));
  v_conjunto := public.conjunto_das_permissoes(v_novas);

  if v_alvo.ativo
     and coalesce((v_alvo.permissoes ->> 'gerenciar_usuarios')::boolean, false)
     and not coalesce((v_novas ->> 'gerenciar_usuarios')::boolean, false) then
    select count(*) into v_masters_ativos
    from public.profiles
    where ativo and coalesce((permissoes ->> 'gerenciar_usuarios')::boolean, false);
    if v_masters_ativos <= 1 then
      raise exception 'Este e o ultimo master ativo e nao pode ser rebaixado. Crie outro master antes.';
    end if;
  end if;

  update public.profiles
  set permissoes = v_novas,
      conjunto = v_conjunto,
      role = case when coalesce((v_novas ->> 'gerenciar_usuarios')::boolean, false)
                  then 'master' else 'comum' end,
      updated_at = now()
  where id = p_alvo_id;

  perform public.registrar_auditoria_usuario(
    'permissoes_alteradas', v_alvo.id, v_alvo.email,
    jsonb_build_object('antes', v_alvo.permissoes, 'depois', v_novas, 'conjunto', v_conjunto));

  return jsonb_build_object('permissoes', v_novas, 'conjunto', v_conjunto);
end;
$function$;

grant execute on function public.definir_permissoes_usuario(uuid, jsonb) to authenticated;

-- Compatibilidade: a funcao antiga de papel passa a aplicar o conjunto
-- correspondente, com as mesmas travas novas.
create or replace function public.definir_papel_usuario(alvo_email text, novo_papel text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_alvo_id uuid;
begin
  if novo_papel not in ('comum', 'master') then
    raise exception 'Papel invalido: use "comum" ou "master".';
  end if;
  select id into v_alvo_id from public.profiles where lower(email) = lower(alvo_email);
  if v_alvo_id is null then
    raise exception 'Nenhum usuario encontrado com este e-mail.';
  end if;
  perform public.definir_permissoes_usuario(
    v_alvo_id,
    public.permissoes_conjunto(case when novo_papel = 'master' then 'master' else 'operacional' end));
end;
$function$;

create or replace function public.excluir_usuario(alvo_email text)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_alvo public.profiles%rowtype;
  v_masters_ativos integer;
begin
  if not public.is_master() then
    raise exception 'Apenas administradores podem excluir usuarios.';
  end if;

  perform pg_advisory_xact_lock(20261225);

  select * into v_alvo from public.profiles where lower(email) = lower(alvo_email) for update;
  if not found then
    raise exception 'Usuario nao encontrado.';
  end if;
  if v_alvo.id = auth.uid() then
    raise exception 'Nao e possivel excluir a propria conta por aqui.';
  end if;
  if v_alvo.ativo
     and coalesce((v_alvo.permissoes ->> 'gerenciar_usuarios')::boolean, false) then
    select count(*) into v_masters_ativos
    from public.profiles
    where ativo and coalesce((permissoes ->> 'gerenciar_usuarios')::boolean, false);
    if v_masters_ativos <= 1 then
      raise exception 'Este e o ultimo master ativo e nao pode ser excluido. Crie outro master antes.';
    end if;
  end if;

  perform public.registrar_auditoria_usuario(
    'usuario_excluido', v_alvo.id, v_alvo.email, '{}'::jsonb);
  delete from auth.users where id = v_alvo.id;
end;
$function$;

-- Usuario novo: permissoes vindas dos metadados definidos pela funcao de
-- servidor de administracao. Sem metadados, nasce somente leitura.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_permissoes jsonb;
  v_conjunto text;
begin
  if new.raw_user_meta_data ? 'permissoes' then
    v_permissoes := public.normalizar_permissoes(new.raw_user_meta_data -> 'permissoes');
  elsif new.raw_user_meta_data ? 'conjunto' then
    v_permissoes := public.permissoes_conjunto(new.raw_user_meta_data ->> 'conjunto');
  else
    v_permissoes := public.permissoes_conjunto('leitura');
  end if;
  v_conjunto := public.conjunto_das_permissoes(v_permissoes);

  insert into public.profiles (
    id, email, nome, role, permissoes, conjunto, ativo,
    convite_pendente, troca_senha_obrigatoria, troca_senha_solicitada_em)
  values (
    new.id, new.email, coalesce(new.raw_user_meta_data ->> 'nome', null),
    case when coalesce((v_permissoes ->> 'gerenciar_usuarios')::boolean, false)
         then 'master' else 'comum' end,
    v_permissoes, v_conjunto, true,
    coalesce((new.raw_user_meta_data ->> 'convite_pendente')::boolean, false),
    coalesce((new.raw_user_meta_data ->> 'troca_senha_obrigatoria')::boolean, false),
    case when coalesce((new.raw_user_meta_data ->> 'troca_senha_obrigatoria')::boolean, false)
         then now() else null end)
  on conflict (id) do update set
    email = excluded.email,
    nome = coalesce(excluded.nome, public.profiles.nome);
  return new;
end;
$function$;

-- Primeiro acesso regularizado pela propria pessoa.
create or replace function public.confirmar_acesso()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update public.profiles
  set convite_pendente = false, updated_at = now()
  where id = auth.uid();
end;
$function$;

grant execute on function public.confirmar_acesso() to authenticated;

-- Troca de senha obrigatoria so conclui se a senha mudou depois do pedido.
create or replace function public.concluir_troca_senha()
returns boolean
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_solicitada timestamptz;
  v_atualizada timestamptz;
begin
  select troca_senha_solicitada_em into v_solicitada
  from public.profiles where id = auth.uid();
  if v_solicitada is null then
    update public.profiles set troca_senha_obrigatoria = false, updated_at = now()
    where id = auth.uid();
    return true;
  end if;
  select updated_at into v_atualizada from auth.users where id = auth.uid();
  if v_atualizada is null or v_atualizada <= v_solicitada then
    return false;
  end if;
  update public.profiles
  set troca_senha_obrigatoria = false,
      troca_senha_solicitada_em = null,
      convite_pendente = false,
      updated_at = now()
  where id = auth.uid();
  return true;
end;
$function$;

grant execute on function public.concluir_troca_senha() to authenticated;

-- Conta de cliente continua separada. Dono do cliente so ve com permissao.
create or replace function public.pode_ver_cliente(p_cliente uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'auth'
as $function$
  select (exists (select 1 from public.clientes c
                  where c.id = p_cliente and c.user_id = auth.uid())
          and public.tem_permissao('ver_clientes'))
      or p_cliente in (select public.clientes_do_usuario());
$function$;

create or replace function public.liberar_acesso_cliente(p_cliente uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare v_uid uuid;
begin
  if not public.tem_permissao('editar_clientes') then
    return false;
  end if;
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

create or replace function public.situacao_acesso_clientes()
returns table(cliente_id uuid, tem_conta boolean, verificado boolean, liberado boolean, bloqueado boolean)
language sql
stable
security definer
set search_path to 'public', 'auth'
as $function$
  select c.id,
         u.id is not null,
         coalesce(u.email_confirmed_at is not null and u.confirmation_sent_at is not null, false),
         c.usuario_id is not null or coalesce(not c.acesso_bloqueado and u.email_confirmed_at is not null and u.confirmation_sent_at is not null, false),
         c.acesso_bloqueado
  from public.clientes c
  left join auth.users u on lower(u.email) = lower(c.email)
  where c.user_id = auth.uid()
    and public.tem_permissao('editar_clientes')
    and c.excluido_em is null
    and ((c.email is not null and c.email <> '') or c.usuario_id is not null)
$function$;

-- Fundos cetipados: cadastro compartilhado segue a permissao de carteira
-- recomendada. Sem ela, so o favorito pode mudar, como antes.
create or replace function public.restringir_update_fundos_cetipados()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  old_j jsonb := to_jsonb(old) - 'favorito';
  new_j jsonb := to_jsonb(new) - 'favorito';
begin
  if public.tem_permissao('carteira_recomendada') then
    return new;
  end if;
  if old_j is distinct from new_j then
    raise exception 'Apenas usuarios com permissao de carteira recomendada podem editar os dados do fundo.';
  end if;
  return new;
end;
$function$;

-- Lixeira exige a permissao propria, mesmo com editar clientes ligado.
create or replace function public.proteger_lixeira_clientes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null
     and new.excluido_em is distinct from old.excluido_em
     and not public.tem_permissao('excluir_lixeira') then
    raise exception 'Sem permissao para excluir e usar a lixeira.';
  end if;
  -- Quem so tem excluir_lixeira pode mover e restaurar, mas nao editar
  -- os demais campos do cadastro.
  if auth.uid() is not null
     and not public.tem_permissao('editar_clientes')
     and (to_jsonb(new) - 'excluido_em') is distinct from (to_jsonb(old) - 'excluido_em') then
    raise exception 'Sem permissao para editar clientes.';
  end if;
  return new;
end;
$function$;

drop trigger if exists proteger_lixeira_clientes on public.clientes;
create trigger proteger_lixeira_clientes
  before update on public.clientes
  for each row execute function public.proteger_lixeira_clientes();

-- Policies novas: dono do registro e permissao, sempre juntos.

drop policy if exists "Usuario le seus proprios clientes" on public.clientes;
create policy "Usuario le seus proprios clientes" on public.clientes
  for select to authenticated
  using (auth.uid() = user_id and public.tem_permissao('ver_clientes'));
drop policy if exists "Usuario insere seus proprios clientes" on public.clientes;
create policy "Usuario insere seus proprios clientes" on public.clientes
  for insert to authenticated
  with check (auth.uid() = user_id and public.tem_permissao('editar_clientes')
              and excluido_em is null);
drop policy if exists "Usuario atualiza seus proprios clientes" on public.clientes;
create policy "Usuario atualiza seus proprios clientes" on public.clientes
  for update to authenticated
  using (auth.uid() = user_id and public.tem_alguma_permissao(array['editar_clientes', 'excluir_lixeira']))
  with check (auth.uid() = user_id and public.tem_alguma_permissao(array['editar_clientes', 'excluir_lixeira']));
drop policy if exists "Usuario exclui seus proprios clientes" on public.clientes;
create policy "Usuario exclui seus proprios clientes" on public.clientes
  for delete to authenticated
  using (auth.uid() = user_id and public.tem_permissao('excluir_lixeira'));

-- Consolidacao: ver com ver_clientes, escrever com consolidacao,
-- excluir definitivo com excluir_lixeira.
do $$
declare
  t text;
begin
  foreach t in array array['consolidacao_atual', 'consolidacao_carteiras', 'consolidacao_perfis']
  loop
    execute format('drop policy if exists "Dono le sua consolidacao atual" on public.%I', t);
    execute format('drop policy if exists "Dono le suas carteiras consolidadas" on public.%I', t);
    execute format('drop policy if exists "Dono le seus perfis de consolidacao" on public.%I', t);
    execute format('drop policy if exists "Permissao le consolidacao" on public.%I', t);
    execute format(
      'create policy "Permissao le consolidacao" on public.%I for select to authenticated '
      || 'using (user_id = auth.uid() and public.tem_alguma_permissao(array[''ver_clientes'', ''consolidacao'']))', t);

    execute format('drop policy if exists "Dono insere sua consolidacao atual" on public.%I', t);
    execute format('drop policy if exists "Dono insere suas carteiras consolidadas" on public.%I', t);
    execute format('drop policy if exists "Dono insere seus perfis de consolidacao" on public.%I', t);
    execute format('drop policy if exists "Permissao insere consolidacao" on public.%I', t);
    execute format(
      'create policy "Permissao insere consolidacao" on public.%I for insert to authenticated '
      || 'with check (user_id = auth.uid() and public.tem_permissao(''consolidacao''))', t);

    execute format('drop policy if exists "Dono atualiza sua consolidacao atual" on public.%I', t);
    execute format('drop policy if exists "Dono atualiza suas carteiras consolidadas" on public.%I', t);
    execute format('drop policy if exists "Dono atualiza seus perfis de consolidacao" on public.%I', t);
    execute format('drop policy if exists "Permissao atualiza consolidacao" on public.%I', t);
    execute format(
      'create policy "Permissao atualiza consolidacao" on public.%I for update to authenticated '
      || 'using (user_id = auth.uid() and public.tem_permissao(''consolidacao'')) '
      || 'with check (user_id = auth.uid() and public.tem_permissao(''consolidacao''))', t);

    execute format('drop policy if exists "Dono exclui sua consolidacao atual" on public.%I', t);
    execute format('drop policy if exists "Dono exclui suas carteiras consolidadas" on public.%I', t);
    execute format('drop policy if exists "Dono exclui seus perfis de consolidacao" on public.%I', t);
    execute format('drop policy if exists "Permissao exclui consolidacao" on public.%I', t);
    execute format(
      'create policy "Permissao exclui consolidacao" on public.%I for delete to authenticated '
      || 'using (user_id = auth.uid() and public.tem_permissao(''excluir_lixeira''))', t);
  end loop;
end $$;

drop policy if exists "Usuario le suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario le suas proprias analises salvas" on public.analises_salvas
  for select to authenticated
  using (auth.uid() = user_id and public.tem_alguma_permissao(array['analises_ferramentas', 'ver_clientes']));
drop policy if exists "Usuario insere suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario insere suas proprias analises salvas" on public.analises_salvas
  for insert to authenticated
  with check (auth.uid() = user_id and public.tem_permissao('analises_ferramentas')
              and exists (select 1 from public.clientes c
                          where c.id = cliente_id and c.user_id = auth.uid()));
drop policy if exists "Usuario atualiza suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario atualiza suas proprias analises salvas" on public.analises_salvas
  for update to authenticated
  using (auth.uid() = user_id and public.tem_permissao('analises_ferramentas'))
  with check (auth.uid() = user_id and public.tem_permissao('analises_ferramentas'));
drop policy if exists "Usuario exclui suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario exclui suas proprias analises salvas" on public.analises_salvas
  for delete to authenticated
  using (auth.uid() = user_id and public.tem_permissao('analises_ferramentas'));

drop policy if exists "Dono do cliente pode ler" on public.precos_alvo;
create policy "Dono do cliente pode ler" on public.precos_alvo
  for select to authenticated
  using (exists (select 1 from public.clientes c
                 where c.id = precos_alvo.cliente_id and c.user_id = auth.uid())
         and public.tem_alguma_permissao(array['analises_ferramentas', 'ver_clientes']));
drop policy if exists "Dono do cliente pode inserir" on public.precos_alvo;
create policy "Dono do cliente pode inserir" on public.precos_alvo
  for insert to authenticated
  with check (exists (select 1 from public.clientes c
                      where c.id = precos_alvo.cliente_id and c.user_id = auth.uid())
              and public.tem_permissao('analises_ferramentas'));
drop policy if exists "Dono do cliente pode excluir" on public.precos_alvo;
create policy "Dono do cliente pode excluir" on public.precos_alvo
  for delete to authenticated
  using (exists (select 1 from public.clientes c
                 where c.id = precos_alvo.cliente_id and c.user_id = auth.uid())
         and public.tem_permissao('analises_ferramentas'));

drop policy if exists "ativos_interesse_ver" on public.ativos_interesse;
create policy "ativos_interesse_ver" on public.ativos_interesse
  for select to authenticated
  using (public.pode_ver_cliente(cliente_id));
drop policy if exists "ativos_interesse_incluir" on public.ativos_interesse;
create policy "ativos_interesse_incluir" on public.ativos_interesse
  for insert to authenticated
  with check (
    (exists (select 1 from public.clientes c
             where c.id = cliente_id and c.user_id = auth.uid())
     and public.tem_alguma_permissao(array['editar_clientes', 'analises_ferramentas']))
    or cliente_id in (select public.clientes_do_usuario()));
drop policy if exists "ativos_interesse_atualizar" on public.ativos_interesse;
create policy "ativos_interesse_atualizar" on public.ativos_interesse
  for update to authenticated
  using (
    (exists (select 1 from public.clientes c
             where c.id = ativos_interesse.cliente_id and c.user_id = auth.uid())
     and public.tem_alguma_permissao(array['editar_clientes', 'analises_ferramentas']))
    or cliente_id in (select public.clientes_do_usuario()))
  with check (public.pode_ver_cliente(cliente_id));
drop policy if exists "ativos_interesse_excluir" on public.ativos_interesse;
create policy "ativos_interesse_excluir" on public.ativos_interesse
  for delete to authenticated
  using (
    (exists (select 1 from public.clientes c
             where c.id = ativos_interesse.cliente_id and c.user_id = auth.uid())
     and public.tem_alguma_permissao(array['editar_clientes', 'analises_ferramentas']))
    or cliente_id in (select public.clientes_do_usuario()));

drop policy if exists "Usuario le seu historico de diversificacao" on public.diversificacao_historico;
create policy "Usuario le seu historico de diversificacao" on public.diversificacao_historico
  for select to authenticated
  using (auth.uid() = user_id and public.tem_alguma_permissao(array['ver_clientes', 'consolidacao']));
drop policy if exists "Usuario insere historico de diversificacao dos seus clientes" on public.diversificacao_historico;
create policy "Usuario insere historico de diversificacao dos seus clientes" on public.diversificacao_historico
  for insert to authenticated
  with check (auth.uid() = user_id and public.tem_permissao('consolidacao')
              and exists (select 1 from public.clientes c
                          where c.id = diversificacao_historico.cliente_id
                            and c.user_id = auth.uid()));
drop policy if exists "Usuario exclui seu historico de diversificacao" on public.diversificacao_historico;
create policy "Usuario exclui seu historico de diversificacao" on public.diversificacao_historico
  for delete to authenticated
  using (auth.uid() = user_id and public.tem_permissao('excluir_lixeira'));

-- Ferramentas pessoais do usuario: analises_ferramentas para tudo.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('acoes_favoritas', 'Usuario le suas acoes favoritas', 'select'),
      ('acoes_favoritas', 'Usuario insere suas acoes favoritas', 'insert'),
      ('acoes_favoritas', 'Usuario exclui suas acoes favoritas', 'delete'),
      ('ativos_interesse_modelos', 'aim_ver', 'select'),
      ('ativos_interesse_modelos', 'aim_incluir', 'insert'),
      ('ativos_interesse_modelos', 'aim_atualizar', 'update'),
      ('ativos_interesse_modelos', 'aim_excluir', 'delete'),
      ('opcoes_carteira', 'opcoes_carteira_ver', 'select'),
      ('opcoes_carteira', 'opcoes_carteira_incluir', 'insert'),
      ('opcoes_carteira', 'opcoes_carteira_atualizar', 'update'),
      ('opcoes_carteira', 'opcoes_carteira_excluir', 'delete'),
      ('opcoes_carteiras_cliente', 'opcoes_carteiras_cliente_ver', 'select'),
      ('opcoes_carteiras_cliente', 'opcoes_carteiras_cliente_incluir', 'insert'),
      ('opcoes_carteiras_cliente', 'opcoes_carteiras_cliente_atualizar', 'update'),
      ('opcoes_carteiras_cliente', 'opcoes_carteiras_cliente_excluir', 'delete'),
      ('opcoes_perfis', 'opcoes_perfis_ver', 'select'),
      ('opcoes_perfis', 'opcoes_perfis_incluir', 'insert'),
      ('opcoes_perfis', 'opcoes_perfis_atualizar', 'update'),
      ('opcoes_perfis', 'opcoes_perfis_excluir', 'delete')
    ) as v(tabela, politica, comando)
  loop
    execute format('drop policy if exists %I on public.%I', r.politica, r.tabela);
    if r.comando = 'insert' then
      execute format(
        'create policy %I on public.%I for insert to authenticated '
        || 'with check (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas''))',
        r.politica, r.tabela);
    elsif r.comando = 'update' then
      execute format(
        'create policy %I on public.%I for update to authenticated '
        || 'using (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas'')) '
        || 'with check (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas''))',
        r.politica, r.tabela);
    elsif r.comando = 'delete' then
      execute format(
        'create policy %I on public.%I for delete to authenticated '
        || 'using (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas''))',
        r.politica, r.tabela);
    else
      execute format(
        'create policy %I on public.%I for select to authenticated '
        || 'using (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas''))',
        r.politica, r.tabela);
    end if;
  end loop;
end $$;

-- Mapa mental continua restrito ao dono atual e pede analises.
do $$
declare
  r record;
begin
  for r in select * from (values
    ('mm_ver', 'select'), ('mm_incluir', 'insert'),
    ('mm_atualizar', 'update'), ('mm_excluir', 'delete')
  ) as v(politica, comando)
  loop
    execute format('drop policy if exists %I on public.mapa_mental', r.politica);
    if r.comando = 'insert' then
      execute format(
        'create policy %I on public.mapa_mental for insert to authenticated '
        || 'with check (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas'') '
        || 'and auth.uid() = ''7319b875-622f-4e7c-91bc-96d22ea484a8''::uuid)', r.politica);
    elsif r.comando = 'update' then
      execute format(
        'create policy %I on public.mapa_mental for update to authenticated '
        || 'using (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas'') '
        || 'and auth.uid() = ''7319b875-622f-4e7c-91bc-96d22ea484a8''::uuid) '
        || 'with check (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas'') '
        || 'and auth.uid() = ''7319b875-622f-4e7c-91bc-96d22ea484a8''::uuid)', r.politica);
    elsif r.comando = 'delete' then
      execute format(
        'create policy %I on public.mapa_mental for delete to authenticated '
        || 'using (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas'') '
        || 'and auth.uid() = ''7319b875-622f-4e7c-91bc-96d22ea484a8''::uuid)', r.politica);
    else
      execute format(
        'create policy %I on public.mapa_mental for select to authenticated '
        || 'using (user_id = auth.uid() and public.tem_permissao(''analises_ferramentas'') '
        || 'and auth.uid() = ''7319b875-622f-4e7c-91bc-96d22ea484a8''::uuid)', r.politica);
    end if;
  end loop;
end $$;

-- Cadastros compartilhados: leitura como hoje, escrita com a permissao
-- de carteira recomendada no lugar do papel master fixo.
do $$
declare
  t text;
begin
  foreach t in array array[
    'carteira_recomendada', 'carteira_recomendada_tipos', 'cartoes_comparacao',
    'fii_contratos_tipicos', 'xp_precos_alvo']
  loop
    execute format('drop policy if exists "Edicao requer master" on public.%I', t);
    execute format('drop policy if exists "Edicao requer permissao" on public.%I', t);
    execute format(
      'create policy "Edicao requer permissao" on public.%I for all to authenticated '
      || 'using (public.tem_permissao(''carteira_recomendada'')) '
      || 'with check (public.tem_permissao(''carteira_recomendada''))', t);
  end loop;
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('classificacao_ativos', 'Master insere a classificacao de ativos', 'insert'),
    ('classificacao_ativos', 'Master atualiza a classificacao de ativos', 'update'),
    ('classificacao_ativos', 'Master exclui a classificacao de ativos', 'delete'),
    ('criterios_credito', 'Master insere os criterios de credito', 'insert'),
    ('criterios_credito', 'Master atualiza os criterios de credito', 'update'),
    ('criterios_credito', 'Master exclui os criterios de credito', 'delete')
  ) as v(tabela, politica, comando)
  loop
    execute format('drop policy if exists %I on public.%I', r.politica, r.tabela);
    if r.comando = 'insert' then
      execute format(
        'create policy %I on public.%I for insert to authenticated '
        || 'with check (public.tem_permissao(''carteira_recomendada''))',
        r.politica, r.tabela);
    elsif r.comando = 'update' then
      execute format(
        'create policy %I on public.%I for update to authenticated '
        || 'using (public.tem_permissao(''carteira_recomendada'')) '
        || 'with check (public.tem_permissao(''carteira_recomendada''))',
        r.politica, r.tabela);
    else
      execute format(
        'create policy %I on public.%I for delete to authenticated '
        || 'using (public.tem_permissao(''carteira_recomendada''))',
        r.politica, r.tabela);
    end if;
  end loop;
end $$;

drop policy if exists "Insercao requer master" on public.fundos_cetipados;
create policy "Insercao requer permissao" on public.fundos_cetipados
  for insert to authenticated
  with check (public.tem_permissao('carteira_recomendada'));
drop policy if exists "Exclusao requer master" on public.fundos_cetipados;
create policy "Exclusao requer permissao" on public.fundos_cetipados
  for delete to authenticated
  using (public.tem_permissao('carteira_recomendada'));

-- Perfis: cada um le o proprio, master le todos para administrar.
drop policy if exists "Master le todos os perfis" on public.profiles;
create policy "Master le todos os perfis" on public.profiles
  for select to authenticated
  using (public.is_master());
drop policy if exists "Usuario le seu proprio perfil" on public.profiles;
create policy "Usuario le seu proprio perfil" on public.profiles
  for select to authenticated
  using (auth.uid() = id);

-- Arquivos da consolidacao e laminas.
drop policy if exists "consolidacao_arquivos_select_proprio" on storage.objects;
create policy "consolidacao_arquivos_select_proprio" on storage.objects
  for select to authenticated
  using (bucket_id = 'consolidacao-arquivos'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.tem_alguma_permissao(array['ver_clientes', 'consolidacao']));
drop policy if exists "consolidacao_arquivos_insert_proprio" on storage.objects;
create policy "consolidacao_arquivos_insert_proprio" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'consolidacao-arquivos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.tem_permissao('consolidacao'));
drop policy if exists "consolidacao_arquivos_update_proprio" on storage.objects;
create policy "consolidacao_arquivos_update_proprio" on storage.objects
  for update to authenticated
  using (bucket_id = 'consolidacao-arquivos'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.tem_permissao('consolidacao'))
  with check (bucket_id = 'consolidacao-arquivos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.tem_permissao('consolidacao'));
drop policy if exists "consolidacao_arquivos_delete_proprio" on storage.objects;
create policy "consolidacao_arquivos_delete_proprio" on storage.objects
  for delete to authenticated
  using (bucket_id = 'consolidacao-arquivos'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.tem_permissao('excluir_lixeira'));

drop policy if exists "laminas_envio_master" on storage.objects;
create policy "laminas_envio_permissao" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'laminas' and public.tem_permissao('carteira_recomendada'));
drop policy if exists "laminas_exclusao_master" on storage.objects;
create policy "laminas_exclusao_permissao" on storage.objects
  for delete to authenticated
  using (bucket_id = 'laminas' and public.tem_permissao('carteira_recomendada'));
