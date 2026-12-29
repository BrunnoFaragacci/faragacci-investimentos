-- Ticker na renda fixa (aprovado em 29/12/2026): cache compartilhado por
-- ticker do informe mensal de CRA e CRI da CVM em dados abertos.
-- A funcao cra-cri-cvm-sync sincroniza uma vez por semana e grava aqui
-- com a chave administrativa do servidor. A tela so le, com permissao
-- conferida nesta policy. Nenhum dado de cliente nesta tabela: e dado
-- publico do ativo, igual para todos os usuarios.
-- Rollback: drop table public.cra_cri_cvm_cache; e remover o job
-- cra-cri-cvm-sync-semanal do pg_cron.

create table if not exists public.cra_cri_cvm_cache (
  ticker text primary key,
  tipo text not null,
  emissora text,
  nome_emissao text,
  numero_emissao text,
  serie text,
  classe text,
  taxa_texto text,
  periodicidade text,
  data_emissao date,
  vencimento date,
  quantidade_certificados numeric,
  valor_integralizado numeric,
  valor_certificados numeric,
  situacao text,
  juros_pagos_unidade numeric not null default 0,
  amortizacao_paga_unidade numeric not null default 0,
  juros_estimado boolean not null default false,
  pagamentos jsonb not null default '[]'::jsonb,
  proximo_pagamento date,
  referencia date,
  atualizado_em timestamp with time zone not null default now()
);

alter table public.cra_cri_cvm_cache enable row level security;

drop policy if exists "Permissao le cache CRA CRI" on public.cra_cri_cvm_cache;
create policy "Permissao le cache CRA CRI" on public.cra_cri_cvm_cache
  for select to authenticated
  using (
    public.tem_alguma_permissao(array['ver_clientes', 'consolidacao'])
    or exists (
      select 1 from public.clientes c
      where c.usuario_id = auth.uid()
    )
  );

revoke all on public.cra_cri_cvm_cache from anon;
grant select on public.cra_cri_cvm_cache to authenticated;
grant all on public.cra_cri_cvm_cache to service_role;

-- Agendamento semanal, uma chamada para CRA e outra para CRI, porque os
-- dois juntos estouram o limite da funcao: copia o comando do job semanal
-- existente da CVM, trocando a funcao chamada e o corpo. O segredo de
-- cron continua apenas no banco e nunca entra neste repositorio.
do $$
declare
  comando text;
  comando_cri text := '';
  i int;
begin
  select replace(command, 'fii-composicao-cvm-sync', 'cra-cri-cvm-sync')
    into comando
    from cron.job
   where jobname = 'fii-composicao-cvm-sync-semanal';
  if comando is null then
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'cra-cri-cvm-sync-semanal') then
    perform cron.schedule('cra-cri-cvm-sync-semanal', '30 7 * * 1',
      replace(comando, '{}', '{"tipo":"cra"}'));
  end if;
  -- CRI e grande demais para uma chamada so: um ano por chamada, do mais
  -- antigo ao atual, mesclando com o cache existente na funcao.
  if not exists (select 1 from cron.job where jobname = 'cri-cvm-sync-semanal') then
    for i in reverse 4..0 loop
      comando_cri := comando_cri || replace(comando, '''{}''::jsonb',
        'jsonb_build_object(''tipo'', ''cri'', ''ano'', extract(year from now())::int - ' || i || ')');
    end loop;
    perform cron.schedule('cri-cvm-sync-semanal', '45 7 * * 1', comando_cri);
  end if;
end $$;
