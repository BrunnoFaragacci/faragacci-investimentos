-- ============================================================================
-- BASELINE DOCUMENTAL — estado do banco em 18/12/2026 (Fase 2B)
-- ============================================================================
-- Esta migration NÃO deve ser aplicada no projeto de produção: ela apenas
-- versiona no repositório o schema, as policies de RLS, funções, triggers,
-- índices, grants e buckets que já existem no Supabase, para o repo refletir
-- o banco (revisão, histórico e recuperação em um projeto novo).
-- Foi gerada por leitura (somente SELECT) das tabelas de catálogo do Postgres.
-- Não contém dados de clientes nem segredos.
-- Onde foi viável, os comandos são idempotentes (create ... if not exists,
-- drop policy if exists antes de criar, on conflict do nothing).
--
-- Observação (auditoria): a tabela public.consolidacao_backup tem RLS ligado
-- e NENHUMA policy — ninguém acessa via API (anon/authenticated). Provável
-- tabela morta; mantida como está, sem alteração, até decisão do Brunno.
-- ============================================================================

-- Extensões presentes no projeto (versões na data da baseline)
-- pg_cron 1.6.4
create extension if not exists pg_cron;
-- pg_net 0.20.3
create extension if not exists pg_net;
-- pg_stat_statements 1.11
create extension if not exists pg_stat_statements;
-- pgcrypto 1.3
create extension if not exists pgcrypto;
-- supabase_vault 0.3.1
create extension if not exists supabase_vault;
-- uuid-ossp 1.1
create extension if not exists "uuid-ossp";

-- Tabelas (schema public)
create table if not exists public.acoes_favoritas (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  ticker text not null,
  criado_em timestamp with time zone default now() not null,
  lista text default 'brasil'::text not null
);
create table if not exists public.analises_salvas (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  cliente_id uuid not null,
  dados jsonb not null,
  criado_em timestamp with time zone default now() not null,
  atualizado_em timestamp with time zone default now() not null,
  tipo text not null
);
create table if not exists public.ativos_interesse (
  id uuid default gen_random_uuid() not null,
  cliente_id uuid not null,
  ticker text not null,
  observacao text,
  origem text default 'assessor'::text not null,
  adicionado_por uuid default auth.uid() not null,
  criado_em timestamp with time zone default now() not null,
  classe text,
  percentual numeric
);
create table if not exists public.ativos_interesse_modelos (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  nome text not null,
  itens jsonb default '[]'::jsonb not null,
  updated_at timestamp with time zone default now() not null
);
create table if not exists public.bcb_dados_financeiros (
  cnpj8 text not null,
  nome_instituicao text not null,
  tipo_instituicao integer,
  periodo text,
  caixa numeric,
  captacoes numeric,
  lucro numeric,
  receita numeric,
  atualizado_em timestamp with time zone default now() not null,
  indice_basileia numeric
);
create table if not exists public.carteira_recomendada (
  id uuid default gen_random_uuid() not null,
  ticker text not null,
  nome text,
  classe text,
  setor text,
  peso_alvo numeric(5,2) default 0,
  preco_teto numeric(10,2),
  justificativa text,
  ordem integer default 0,
  ativo boolean default true,
  criado_em timestamp with time zone default now(),
  taxa_contratada text,
  tipo_id uuid not null
);
create table if not exists public.carteira_recomendada_tipos (
  id uuid default gen_random_uuid() not null,
  classe text not null,
  nome text not null,
  ordem integer default 0 not null,
  criado_em timestamp with time zone default now() not null
);
create table if not exists public.cartoes_comparacao (
  id uuid default gen_random_uuid() not null,
  nome text not null,
  anuidade text,
  pontos text,
  cashback_investback text,
  salas_vip text,
  acompanhantes_salas_vip text,
  adicionais text,
  iof text,
  diferenciais text,
  seguros text,
  ordem integer default 0 not null,
  ativo boolean default true not null,
  criado_em timestamp with time zone default now() not null,
  bandeira text,
  imagem_url text,
  pontos_por_real numeric,
  cashback_pct_calculo numeric,
  link_url text
);
create table if not exists public.classificacao_ativos (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid(),
  chave text not null,
  nome text,
  liq text not null,
  isento boolean default false not null,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.clientes (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  nome text not null,
  created_at timestamp with time zone default now() not null,
  meta_acoes numeric,
  meta_fiis numeric,
  meta_rf numeric,
  meta_fundos_alt numeric,
  email text,
  usuario_id uuid,
  acesso_bloqueado boolean default false not null,
  celular text,
  curva_relacionamento text,
  data_nascimento date,
  conjuge_nome text,
  conjuge_nascimento date,
  filhos jsonb default '[]'::jsonb not null,
  estado_civil text
);
create table if not exists public.consolidacao_atual (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  cliente_id uuid not null,
  dados jsonb default '{}'::jsonb not null,
  updated_at timestamp with time zone default now() not null
);
create table if not exists public.consolidacao_backup (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  cliente_id uuid not null,
  dados jsonb not null,
  motivo text,
  criado_em timestamp with time zone default now() not null
);
create table if not exists public.consolidacao_carteiras (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  cliente_id uuid,
  cliente_nome text,
  conta text,
  data_ref date,
  patrimonio numeric,
  patrimonio_outras numeric,
  rent_ano numeric,
  rent_12m numeric,
  dados jsonb not null,
  criado_em timestamp with time zone default now() not null
);
create table if not exists public.consolidacao_perfis (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  cliente_id uuid not null,
  dados jsonb default '{}'::jsonb not null,
  updated_at timestamp with time zone default now() not null
);
create table if not exists public.credito_privado_indicadores (
  cnpj8 text not null,
  nome text not null,
  referencia date,
  receita_liquida numeric,
  ebit numeric,
  ebitda numeric,
  margem_ebitda numeric,
  lucro_liquido numeric,
  caixa numeric,
  divida_bruta numeric,
  divida_liquida numeric,
  div_liq_ebitda numeric,
  liquidez_corrente numeric,
  caixa_divida_cp numeric,
  atualizado_em timestamp with time zone default now() not null,
  rating text,
  rating_agencia text,
  rating_data date,
  segmento text,
  divida_curto_prazo numeric,
  divida_longo_prazo numeric,
  indice_cobertura_juros numeric
);
create table if not exists public.criterios_credito (
  id uuid default gen_random_uuid() not null,
  categoria text not null,
  chave text not null,
  nome text not null,
  segmento text,
  aprovado boolean,
  valor jsonb,
  observacao text,
  atualizado_por uuid,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.diversificacao_historico (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  cliente_id uuid not null,
  criado_em timestamp with time zone default now() not null,
  patrimonio numeric,
  perfil_nome text,
  realocar_pct numeric,
  dados jsonb not null
);
create table if not exists public.fii_composicao_cvm (
  cnpj text not null,
  referencia date not null,
  caixa_renda_fixa numeric default 0 not null,
  imoveis numeric default 0 not null,
  cri_lci numeric default 0 not null,
  cotas_fii numeric default 0 not null,
  recebiveis numeric default 0 not null,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.fii_contratos_tipicos (
  ticker text not null,
  valor_tipico numeric,
  valor_atipico numeric,
  pct_tipico numeric,
  pct_atipico numeric,
  atualizado_em timestamp with time zone default now() not null,
  meta_rentabilidade text,
  estimado boolean default false not null
);
create table if not exists public.fundos_cetipados (
  id uuid default gen_random_uuid() not null,
  nome text not null,
  ticker text,
  cota numeric,
  dia_pagamento integer,
  created_at timestamp with time zone default now(),
  gestora text,
  estrategia text,
  ativos text,
  tamanho_mm numeric,
  lamina_url text,
  ultimos_eventos text,
  rentabilidade_alvo text,
  tipo text,
  data_inicio date,
  taxa_administracao numeric,
  dividend_yield_12m numeric,
  email_gestora text,
  favorito boolean default false not null,
  foco_do_mes boolean default false not null,
  foco_segmento text
);
create table if not exists public.fundos_rentabilidade (
  nome text not null,
  cnpj text not null,
  subclasse text default ''::text not null,
  nome_oficial text,
  data_ref date not null,
  r12 numeric,
  r24 numeric,
  cdi12 numeric not null,
  cdi24 numeric not null,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.mapa_calor_historico (
  ticker text not null,
  diario jsonb default '[]'::jsonb not null,
  mensal jsonb default '[]'::jsonb not null,
  primeiro jsonb,
  ultimo_pregao date,
  diario_em timestamp with time zone,
  mensal_em timestamp with time zone,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.mapa_mental (
  user_id uuid not null,
  dados jsonb default '{}'::jsonb not null,
  updated_at timestamp with time zone default now() not null
);
create table if not exists public.opcoes_carteira (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  codigo text not null,
  ativo text not null,
  tipo text not null,
  strike numeric not null,
  vencimento date,
  preco_entrada numeric,
  adicionado_em timestamp with time zone default now() not null,
  perfil text default 'Favoritos'::text not null
);
create table if not exists public.opcoes_carteiras_cliente (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  nome text not null,
  arquivo text,
  acoes jsonb default '[]'::jsonb not null,
  criado_em timestamp with time zone default now() not null,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.opcoes_perfis (
  id uuid default gen_random_uuid() not null,
  user_id uuid default auth.uid() not null,
  nome text not null,
  criado_em timestamp with time zone default now() not null
);
create table if not exists public.precos_alvo (
  id uuid default gen_random_uuid() not null,
  cliente_id uuid not null,
  ticker text not null,
  preco_alvo numeric not null,
  criado_em timestamp with time zone default now() not null
);
create table if not exists public.profiles (
  id uuid not null,
  email text,
  role text default 'comum'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  nome text
);
create table if not exists public.tesouro_titulos (
  id bigint generated always as identity not null,
  tipo_titulo text not null,
  data_vencimento date not null,
  data_base date not null,
  taxa_compra numeric,
  taxa_venda numeric,
  pu_compra numeric,
  pu_venda numeric,
  pu_base numeric,
  atualizado_em timestamp with time zone default now() not null
);
create table if not exists public.xp_precos_alvo (
  ticker text not null,
  empresa text,
  setor text,
  analista text,
  recomendacao text,
  preco_alvo numeric,
  preco_atual numeric,
  upside numeric,
  atualizado_em timestamp with time zone default now() not null
);

-- Constraints (PK, FK, unique, check) — bloco idempotente
do $$ begin alter table public.acoes_favoritas add constraint acoes_favoritas_lista_check CHECK ((lista = ANY (ARRAY['brasil'::text, 'eua'::text, 'etf'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.acoes_favoritas add constraint acoes_favoritas_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.acoes_favoritas add constraint acoes_favoritas_ticker_check CHECK (((ticker = upper(ticker)) AND ((char_length(ticker) >= 1) AND (char_length(ticker) <= 14)))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.acoes_favoritas add constraint acoes_favoritas_user_lista_ticker_key UNIQUE (user_id, lista, ticker); exception when duplicate_object then null; end $$;
do $$ begin alter table public.analises_salvas add constraint analises_salvas_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.analises_salvas add constraint analises_salvas_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.analises_salvas add constraint analises_salvas_user_id_cliente_id_tipo_key UNIQUE (user_id, cliente_id, tipo); exception when duplicate_object then null; end $$;
do $$ begin alter table public.analises_salvas add constraint analises_salvas_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.ativos_interesse add constraint ativos_interesse_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.ativos_interesse add constraint ativos_interesse_percentual_check CHECK (((percentual IS NULL) OR ((percentual >= (0)::numeric) AND (percentual <= (100)::numeric)))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.ativos_interesse add constraint ativos_interesse_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.ativos_interesse_modelos add constraint ativos_interesse_modelos_nome_check CHECK (((char_length(nome) >= 1) AND (char_length(nome) <= 80))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.ativos_interesse_modelos add constraint ativos_interesse_modelos_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.bcb_dados_financeiros add constraint bcb_dados_financeiros_pkey PRIMARY KEY (cnpj8); exception when duplicate_object then null; end $$;
do $$ begin alter table public.carteira_recomendada add constraint carteira_recomendada_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.carteira_recomendada add constraint carteira_recomendada_tipo_id_fkey FOREIGN KEY (tipo_id) REFERENCES carteira_recomendada_tipos(id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.carteira_recomendada_tipos add constraint carteira_recomendada_tipos_classe_nome_key UNIQUE (classe, nome); exception when duplicate_object then null; end $$;
do $$ begin alter table public.carteira_recomendada_tipos add constraint carteira_recomendada_tipos_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.cartoes_comparacao add constraint cartoes_comparacao_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.classificacao_ativos add constraint classificacao_ativos_chave_key UNIQUE (chave); exception when duplicate_object then null; end $$;
do $$ begin alter table public.classificacao_ativos add constraint classificacao_ativos_liq_check CHECK ((liq = ANY (ARRAY['d0'::text, 'd2'::text, 'd6'::text, 'sem'::text, 'prev'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.classificacao_ativos add constraint classificacao_ativos_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.clientes add constraint clientes_curva_relacionamento_check CHECK ((curva_relacionamento = ANY (ARRAY['A'::text, 'B'::text, 'C'::text, 'D'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.clientes add constraint clientes_estado_civil_check CHECK ((estado_civil = ANY (ARRAY['parcial'::text, 'universal'::text, 'uniao'::text, 'conv'::text, 'obrig'::text, 'aquestos'::text, 'casado'::text, 'solteiro'::text, 'divorciado'::text, 'viuvo'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.clientes add constraint clientes_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.clientes add constraint clientes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.clientes add constraint clientes_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE SET NULL; exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_atual add constraint consolidacao_atual_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_atual add constraint consolidacao_atual_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_atual add constraint consolidacao_atual_user_id_cliente_id_key UNIQUE (user_id, cliente_id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_backup add constraint consolidacao_backup_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_carteiras add constraint consolidacao_carteiras_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_carteiras add constraint consolidacao_carteiras_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_carteiras add constraint consolidacao_carteiras_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_perfis add constraint consolidacao_perfis_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_perfis add constraint consolidacao_perfis_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.consolidacao_perfis add constraint consolidacao_perfis_user_id_cliente_id_key UNIQUE (user_id, cliente_id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.credito_privado_indicadores add constraint credito_privado_indicadores_pkey PRIMARY KEY (cnpj8); exception when duplicate_object then null; end $$;
do $$ begin alter table public.criterios_credito add constraint criterios_credito_atualizado_por_fkey FOREIGN KEY (atualizado_por) REFERENCES auth.users(id) ON DELETE SET NULL; exception when duplicate_object then null; end $$;
do $$ begin alter table public.criterios_credito add constraint criterios_credito_categoria_chave_key UNIQUE (categoria, chave); exception when duplicate_object then null; end $$;
do $$ begin alter table public.criterios_credito add constraint criterios_credito_categoria_check CHECK ((categoria = ANY (ARRAY['banco'::text, 'credito_privado'::text, 'parametro'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.criterios_credito add constraint criterios_credito_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.criterios_credito add constraint criterios_credito_segmento_check CHECK ((segmento = ANY (ARRAY['S1'::text, 'S2'::text, 'S3'::text, 'S4'::text, 'S5'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.diversificacao_historico add constraint diversificacao_historico_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.diversificacao_historico add constraint diversificacao_historico_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.fii_composicao_cvm add constraint fii_composicao_cvm_pkey PRIMARY KEY (cnpj); exception when duplicate_object then null; end $$;
do $$ begin alter table public.fii_contratos_tipicos add constraint fii_contratos_tipicos_pkey PRIMARY KEY (ticker); exception when duplicate_object then null; end $$;
do $$ begin alter table public.fundos_cetipados add constraint fundos_cetipados_nome_key UNIQUE (nome); exception when duplicate_object then null; end $$;
do $$ begin alter table public.fundos_cetipados add constraint fundos_cetipados_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.fundos_rentabilidade add constraint fundos_rentabilidade_pkey PRIMARY KEY (nome); exception when duplicate_object then null; end $$;
do $$ begin alter table public.mapa_calor_historico add constraint mapa_calor_historico_pkey PRIMARY KEY (ticker); exception when duplicate_object then null; end $$;
do $$ begin alter table public.mapa_mental add constraint mapa_mental_pkey PRIMARY KEY (user_id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.mapa_mental add constraint mapa_mental_somente_dono CHECK ((user_id = '7319b875-622f-4e7c-91bc-96d22ea484a8'::uuid)); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteira add constraint opcoes_carteira_perfil_check CHECK (((char_length(perfil) >= 1) AND (char_length(perfil) <= 40))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteira add constraint opcoes_carteira_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteira add constraint opcoes_carteira_tipo_check CHECK ((tipo = ANY (ARRAY['call'::text, 'put'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteira add constraint opcoes_carteira_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteira add constraint opcoes_carteira_user_perfil_codigo_key UNIQUE (user_id, perfil, codigo); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteiras_cliente add constraint opcoes_carteiras_cliente_nome_check CHECK (((char_length(nome) >= 1) AND (char_length(nome) <= 60))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteiras_cliente add constraint opcoes_carteiras_cliente_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_carteiras_cliente add constraint opcoes_carteiras_cliente_user_id_nome_key UNIQUE (user_id, nome); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_perfis add constraint opcoes_perfis_nome_check CHECK (((char_length(nome) >= 1) AND (char_length(nome) <= 40))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_perfis add constraint opcoes_perfis_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_perfis add constraint opcoes_perfis_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.opcoes_perfis add constraint opcoes_perfis_user_id_nome_key UNIQUE (user_id, nome); exception when duplicate_object then null; end $$;
do $$ begin alter table public.precos_alvo add constraint precos_alvo_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.precos_alvo add constraint precos_alvo_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
do $$ begin alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.profiles add constraint profiles_role_check CHECK ((role = ANY (ARRAY['comum'::text, 'master'::text]))); exception when duplicate_object then null; end $$;
do $$ begin alter table public.tesouro_titulos add constraint tesouro_titulos_pkey PRIMARY KEY (id); exception when duplicate_object then null; end $$;
do $$ begin alter table public.tesouro_titulos add constraint tesouro_titulos_tipo_titulo_data_vencimento_key UNIQUE (tipo_titulo, data_vencimento); exception when duplicate_object then null; end $$;
do $$ begin alter table public.xp_precos_alvo add constraint xp_precos_alvo_pkey PRIMARY KEY (ticker); exception when duplicate_object then null; end $$;

-- Índices
create UNIQUE index if not exists acoes_favoritas_pkey ON public.acoes_favoritas USING btree (id);
create UNIQUE index if not exists acoes_favoritas_user_lista_ticker_key ON public.acoes_favoritas USING btree (user_id, lista, ticker);
create UNIQUE index if not exists analises_salvas_pkey ON public.analises_salvas USING btree (id);
create UNIQUE index if not exists analises_salvas_user_id_cliente_id_tipo_key ON public.analises_salvas USING btree (user_id, cliente_id, tipo);
create index if not exists ativos_interesse_cliente_idx ON public.ativos_interesse USING btree (cliente_id);
create UNIQUE index if not exists ativos_interesse_pkey ON public.ativos_interesse USING btree (id);
create UNIQUE index if not exists ativos_interesse_unico ON public.ativos_interesse USING btree (cliente_id, COALESCE(classe, ''::text), lower(ticker));
create UNIQUE index if not exists ativos_interesse_modelos_nome ON public.ativos_interesse_modelos USING btree (user_id, lower(nome));
create UNIQUE index if not exists ativos_interesse_modelos_pkey ON public.ativos_interesse_modelos USING btree (id);
create UNIQUE index if not exists bcb_dados_financeiros_pkey ON public.bcb_dados_financeiros USING btree (cnpj8);
create UNIQUE index if not exists carteira_recomendada_pkey ON public.carteira_recomendada USING btree (id);
create UNIQUE index if not exists carteira_recomendada_tipos_classe_nome_key ON public.carteira_recomendada_tipos USING btree (classe, nome);
create UNIQUE index if not exists carteira_recomendada_tipos_pkey ON public.carteira_recomendada_tipos USING btree (id);
create UNIQUE index if not exists cartoes_comparacao_pkey ON public.cartoes_comparacao USING btree (id);
create UNIQUE index if not exists classificacao_ativos_chave_key ON public.classificacao_ativos USING btree (chave);
create UNIQUE index if not exists classificacao_ativos_pkey ON public.classificacao_ativos USING btree (id);
create index if not exists clientes_email_lower_idx ON public.clientes USING btree (lower(email));
create UNIQUE index if not exists clientes_pkey ON public.clientes USING btree (id);
create index if not exists clientes_user_id_idx ON public.clientes USING btree (user_id);
create index if not exists clientes_usuario_id_idx ON public.clientes USING btree (usuario_id);
create UNIQUE index if not exists consolidacao_atual_pkey ON public.consolidacao_atual USING btree (id);
create UNIQUE index if not exists consolidacao_atual_user_id_cliente_id_key ON public.consolidacao_atual USING btree (user_id, cliente_id);
create UNIQUE index if not exists consolidacao_backup_pkey ON public.consolidacao_backup USING btree (id);
create UNIQUE index if not exists consolidacao_carteiras_pkey ON public.consolidacao_carteiras USING btree (id);
create index if not exists consolidacao_carteiras_user_idx ON public.consolidacao_carteiras USING btree (user_id, cliente_id, data_ref DESC);
create UNIQUE index if not exists consolidacao_perfis_pkey ON public.consolidacao_perfis USING btree (id);
create UNIQUE index if not exists consolidacao_perfis_user_id_cliente_id_key ON public.consolidacao_perfis USING btree (user_id, cliente_id);
create UNIQUE index if not exists credito_privado_indicadores_pkey ON public.credito_privado_indicadores USING btree (cnpj8);
create UNIQUE index if not exists criterios_credito_categoria_chave_key ON public.criterios_credito USING btree (categoria, chave);
create UNIQUE index if not exists criterios_credito_pkey ON public.criterios_credito USING btree (id);
create index if not exists diversificacao_historico_cliente_idx ON public.diversificacao_historico USING btree (cliente_id, criado_em DESC);
create UNIQUE index if not exists diversificacao_historico_pkey ON public.diversificacao_historico USING btree (id);
create UNIQUE index if not exists fii_composicao_cvm_pkey ON public.fii_composicao_cvm USING btree (cnpj);
create UNIQUE index if not exists fii_contratos_tipicos_pkey ON public.fii_contratos_tipicos USING btree (ticker);
create UNIQUE index if not exists fundos_cetipados_foco_unico ON public.fundos_cetipados USING btree (foco_do_mes) WHERE (foco_do_mes = true);
create UNIQUE index if not exists fundos_cetipados_nome_key ON public.fundos_cetipados USING btree (nome);
create UNIQUE index if not exists fundos_cetipados_pkey ON public.fundos_cetipados USING btree (id);
create UNIQUE index if not exists fundos_rentabilidade_pkey ON public.fundos_rentabilidade USING btree (nome);
create UNIQUE index if not exists mapa_calor_historico_pkey ON public.mapa_calor_historico USING btree (ticker);
create UNIQUE index if not exists mapa_mental_pkey ON public.mapa_mental USING btree (user_id);
create UNIQUE index if not exists opcoes_carteira_pkey ON public.opcoes_carteira USING btree (id);
create UNIQUE index if not exists opcoes_carteira_user_perfil_codigo_key ON public.opcoes_carteira USING btree (user_id, perfil, codigo);
create UNIQUE index if not exists opcoes_carteiras_cliente_pkey ON public.opcoes_carteiras_cliente USING btree (id);
create UNIQUE index if not exists opcoes_carteiras_cliente_user_id_nome_key ON public.opcoes_carteiras_cliente USING btree (user_id, nome);
create index if not exists opcoes_carteiras_cliente_user_idx ON public.opcoes_carteiras_cliente USING btree (user_id);
create UNIQUE index if not exists opcoes_perfis_pkey ON public.opcoes_perfis USING btree (id);
create UNIQUE index if not exists opcoes_perfis_user_id_nome_key ON public.opcoes_perfis USING btree (user_id, nome);
create index if not exists precos_alvo_cliente_id_idx ON public.precos_alvo USING btree (cliente_id);
create UNIQUE index if not exists precos_alvo_pkey ON public.precos_alvo USING btree (id);
create UNIQUE index if not exists profiles_pkey ON public.profiles USING btree (id);
create UNIQUE index if not exists tesouro_titulos_pkey ON public.tesouro_titulos USING btree (id);
create UNIQUE index if not exists tesouro_titulos_tipo_titulo_data_vencimento_key ON public.tesouro_titulos USING btree (tipo_titulo, data_vencimento);
create UNIQUE index if not exists xp_precos_alvo_pkey ON public.xp_precos_alvo USING btree (ticker);

-- Funções (schema public, fora de extensões)
CREATE OR REPLACE FUNCTION public.ativos_interesse_antes_inserir()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.ticker := btrim(new.ticker);
  if new.ticker ~ '^[A-Za-z0-9.-]{1,12}$' then new.ticker := upper(new.ticker); end if;
  if char_length(new.ticker) < 2 or char_length(new.ticker) > 80 then raise exception 'identificador do ativo inválido'; end if;
  new.adicionado_por := auth.uid();
  new.origem := case when exists (select 1 from public.clientes c where c.id = new.cliente_id and c.user_id = auth.uid()) then 'assessor' else 'cliente' end;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.clientes_do_usuario()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select c.id from public.clientes c where c.usuario_id = auth.uid()
  union
  select c.id from public.clientes c
  join auth.users u on lower(u.email) = lower(c.email)
  where u.id = auth.uid() and c.email is not null and c.email <> '' and not c.acesso_bloqueado
    and u.email_confirmed_at is not null and u.confirmation_sent_at is not null
$function$;

CREATE OR REPLACE FUNCTION public.definir_papel_usuario(alvo_email text, novo_papel text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_master() then
    raise exception 'Apenas usuarios master podem alterar o papel de outros usuarios.';
  end if;
  if novo_papel not in ('comum','master') then
    raise exception 'Papel invalido: use "comum" ou "master".';
  end if;
  update public.profiles set role = novo_papel, updated_at = now()
  where email = alvo_email;
  if not found then
    raise exception 'Nenhum usuario encontrado com este e-mail. A pessoa precisa ter criado uma conta no site antes de ser promovida.';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.excluir_usuario(alvo_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  alvo_id uuid;
begin
  if not is_master() then
    raise exception 'Apenas administradores podem excluir usuarios.';
  end if;

  select id into alvo_id from auth.users where email = alvo_email;

  if alvo_id is null then
    raise exception 'Usuario nao encontrado.';
  end if;

  if alvo_id = auth.uid() then
    raise exception 'Nao e possivel excluir a propria conta por aqui.';
  end if;

  delete from auth.users where id = alvo_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.profiles (id, email, nome, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nome', null), 'comum')
  on conflict (id) do update set
    email = excluded.email,
    nome = coalesce(excluded.nome, public.profiles.nome);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_master()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'master'
  );
$function$;

CREATE OR REPLACE FUNCTION public.liberar_acesso_cliente(p_cliente uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare v_uid uuid;
begin
  select u.id into v_uid
  from public.clientes c
  join auth.users u on lower(u.email) = lower(c.email)
  where c.id = p_cliente and c.user_id = auth.uid() and c.email is not null and c.email <> '';
  update public.clientes set acesso_bloqueado = false, usuario_id = v_uid where id = p_cliente and user_id = auth.uid();
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.minha_consolidacao()
 RETURNS TABLE(cliente_id uuid, cliente_nome text, dados jsonb, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select a.cliente_id, c.nome, a.dados - 'arquivos', a.updated_at
  from public.consolidacao_atual a
  join public.clientes c on c.id = a.cliente_id
  where a.cliente_id in (select public.clientes_do_usuario())
  order by a.updated_at desc
$function$;

CREATE OR REPLACE FUNCTION public.neutralizar_codigo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare antes text := to_jsonb(new)::text; depois text;
begin
  if antes !~* $re$<[a-z/!?]|(["' /]|\\[ntrf])on[a-z]+\s*=|javascript:$re$ then return new; end if;
  depois := regexp_replace(antes, $re$<(?=[a-z/!?])$re$, '‹', 'gi');
  depois := regexp_replace(depois, $re$(["' /]|\\[ntrf])(on[a-z]+)\s*=$re$, '\1\2＝', 'gi');
  depois := regexp_replace(depois, 'javascript:', 'javascript꞉', 'gi');
  return jsonb_populate_record(new, depois::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.pode_ver_cliente(p_cliente uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (select 1 from public.clientes c where c.id = p_cliente and c.user_id = auth.uid())
      or p_cliente in (select public.clientes_do_usuario())
$function$;

CREATE OR REPLACE FUNCTION public.restringir_update_fundos_cetipados()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  old_j jsonb := to_jsonb(old) - 'favorito';
  new_j jsonb := to_jsonb(new) - 'favorito';
begin
  if public.is_master() then
    return new;
  end if;
  if old_j is distinct from new_j then
    raise exception 'Apenas usuarios master podem editar os dados do fundo. Usuarios comuns podem apenas favoritar.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.situacao_acesso_clientes()
 RETURNS TABLE(cliente_id uuid, tem_conta boolean, verificado boolean, liberado boolean, bloqueado boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select c.id,
         u.id is not null,
         coalesce(u.email_confirmed_at is not null and u.confirmation_sent_at is not null, false),
         c.usuario_id is not null or coalesce(not c.acesso_bloqueado and u.email_confirmed_at is not null and u.confirmation_sent_at is not null, false),
         c.acesso_bloqueado
  from public.clientes c
  left join auth.users u on lower(u.email) = lower(c.email)
  where c.user_id = auth.uid() and ((c.email is not null and c.email <> '') or c.usuario_id is not null)
$function$;

-- Triggers
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.acoes_favoritas FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.analises_salvas FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER ativos_interesse_antes_inserir BEFORE INSERT ON public.ativos_interesse FOR EACH ROW EXECUTE FUNCTION ativos_interesse_antes_inserir();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.ativos_interesse FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.ativos_interesse_modelos FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.bcb_dados_financeiros FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.carteira_recomendada FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.carteira_recomendada_tipos FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.cartoes_comparacao FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.classificacao_ativos FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.consolidacao_atual FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.consolidacao_backup FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.consolidacao_carteiras FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.consolidacao_perfis FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.credito_privado_indicadores FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.criterios_credito FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.diversificacao_historico FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.fii_composicao_cvm FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.fii_contratos_tipicos FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.fundos_cetipados FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER trg_restringir_update_fundos_cetipados BEFORE UPDATE ON public.fundos_cetipados FOR EACH ROW EXECUTE FUNCTION restringir_update_fundos_cetipados();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.fundos_rentabilidade FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.mapa_calor_historico FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.mapa_mental FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.opcoes_carteira FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.opcoes_carteiras_cliente FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.opcoes_perfis FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.precos_alvo FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.tesouro_titulos FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();
-- (recriar exige drop trigger if exists antes, em projeto novo)
CREATE TRIGGER neutralizar_codigo BEFORE INSERT OR UPDATE ON public.xp_precos_alvo FOR EACH ROW EXECUTE FUNCTION neutralizar_codigo();

-- RLS ligado em todas as tabelas públicas
alter table public.acoes_favoritas enable row level security;
alter table public.analises_salvas enable row level security;
alter table public.ativos_interesse enable row level security;
alter table public.ativos_interesse_modelos enable row level security;
alter table public.bcb_dados_financeiros enable row level security;
alter table public.carteira_recomendada enable row level security;
alter table public.carteira_recomendada_tipos enable row level security;
alter table public.cartoes_comparacao enable row level security;
alter table public.classificacao_ativos enable row level security;
alter table public.clientes enable row level security;
alter table public.consolidacao_atual enable row level security;
alter table public.consolidacao_backup enable row level security;
alter table public.consolidacao_carteiras enable row level security;
alter table public.consolidacao_perfis enable row level security;
alter table public.credito_privado_indicadores enable row level security;
alter table public.criterios_credito enable row level security;
alter table public.diversificacao_historico enable row level security;
alter table public.fii_composicao_cvm enable row level security;
alter table public.fii_contratos_tipicos enable row level security;
alter table public.fundos_cetipados enable row level security;
alter table public.fundos_rentabilidade enable row level security;
alter table public.mapa_calor_historico enable row level security;
alter table public.mapa_mental enable row level security;
alter table public.opcoes_carteira enable row level security;
alter table public.opcoes_carteiras_cliente enable row level security;
alter table public.opcoes_perfis enable row level security;
alter table public.precos_alvo enable row level security;
alter table public.profiles enable row level security;
alter table public.tesouro_titulos enable row level security;
alter table public.xp_precos_alvo enable row level security;

-- Policies de RLS (public e storage)
drop policy if exists "Usuario exclui suas acoes favoritas" on public.acoes_favoritas;
create policy "Usuario exclui suas acoes favoritas" on public.acoes_favoritas for delete to public
  using ((auth.uid() = user_id));
drop policy if exists "Usuario insere suas acoes favoritas" on public.acoes_favoritas;
create policy "Usuario insere suas acoes favoritas" on public.acoes_favoritas for insert to public
  with check ((auth.uid() = user_id));
drop policy if exists "Usuario le suas acoes favoritas" on public.acoes_favoritas;
create policy "Usuario le suas acoes favoritas" on public.acoes_favoritas for select to public
  using ((auth.uid() = user_id));
drop policy if exists "Usuario atualiza suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario atualiza suas proprias analises salvas" on public.analises_salvas for update to public
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));
drop policy if exists "Usuario exclui suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario exclui suas proprias analises salvas" on public.analises_salvas for delete to public
  using ((auth.uid() = user_id));
drop policy if exists "Usuario insere suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario insere suas proprias analises salvas" on public.analises_salvas for insert to public
  with check ((auth.uid() = user_id));
drop policy if exists "Usuario le suas proprias analises salvas" on public.analises_salvas;
create policy "Usuario le suas proprias analises salvas" on public.analises_salvas for select to public
  using ((auth.uid() = user_id));
drop policy if exists "ativos_interesse_atualizar" on public.ativos_interesse;
create policy "ativos_interesse_atualizar" on public.ativos_interesse for update to authenticated
  using (((adicionado_por = auth.uid()) OR (EXISTS ( SELECT 1
   FROM clientes c
  WHERE ((c.id = ativos_interesse.cliente_id) AND (c.user_id = auth.uid()))))))
  with check (pode_ver_cliente(cliente_id));
drop policy if exists "ativos_interesse_excluir" on public.ativos_interesse;
create policy "ativos_interesse_excluir" on public.ativos_interesse for delete to authenticated
  using (((adicionado_por = auth.uid()) OR (EXISTS ( SELECT 1
   FROM clientes c
  WHERE ((c.id = ativos_interesse.cliente_id) AND (c.user_id = auth.uid()))))));
drop policy if exists "ativos_interesse_incluir" on public.ativos_interesse;
create policy "ativos_interesse_incluir" on public.ativos_interesse for insert to authenticated
  with check (pode_ver_cliente(cliente_id));
drop policy if exists "ativos_interesse_ver" on public.ativos_interesse;
create policy "ativos_interesse_ver" on public.ativos_interesse for select to authenticated
  using (pode_ver_cliente(cliente_id));
drop policy if exists "aim_atualizar" on public.ativos_interesse_modelos;
create policy "aim_atualizar" on public.ativos_interesse_modelos for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "aim_excluir" on public.ativos_interesse_modelos;
create policy "aim_excluir" on public.ativos_interesse_modelos for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "aim_incluir" on public.ativos_interesse_modelos;
create policy "aim_incluir" on public.ativos_interesse_modelos for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "aim_ver" on public.ativos_interesse_modelos;
create policy "aim_ver" on public.ativos_interesse_modelos for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Leitura publica" on public.bcb_dados_financeiros;
create policy "Leitura publica" on public.bcb_dados_financeiros for select to public
  using (true);
drop policy if exists "Edicao requer master" on public.carteira_recomendada;
create policy "Edicao requer master" on public.carteira_recomendada for all to public
  using (is_master())
  with check (is_master());
drop policy if exists "Leitura publica" on public.carteira_recomendada;
create policy "Leitura publica" on public.carteira_recomendada for select to public
  using (true);
drop policy if exists "Edicao requer master" on public.carteira_recomendada_tipos;
create policy "Edicao requer master" on public.carteira_recomendada_tipos for all to public
  using (is_master())
  with check (is_master());
drop policy if exists "Leitura publica" on public.carteira_recomendada_tipos;
create policy "Leitura publica" on public.carteira_recomendada_tipos for select to public
  using (true);
drop policy if exists "Edicao requer master" on public.cartoes_comparacao;
create policy "Edicao requer master" on public.cartoes_comparacao for all to public
  using (is_master())
  with check (is_master());
drop policy if exists "Leitura publica" on public.cartoes_comparacao;
create policy "Leitura publica" on public.cartoes_comparacao for select to public
  using (true);
drop policy if exists "Autenticados leem a classificacao de ativos" on public.classificacao_ativos;
create policy "Autenticados leem a classificacao de ativos" on public.classificacao_ativos for select to authenticated
  using (true);
drop policy if exists "Master atualiza a classificacao de ativos" on public.classificacao_ativos;
create policy "Master atualiza a classificacao de ativos" on public.classificacao_ativos for update to authenticated
  using (is_master())
  with check (is_master());
drop policy if exists "Master exclui a classificacao de ativos" on public.classificacao_ativos;
create policy "Master exclui a classificacao de ativos" on public.classificacao_ativos for delete to authenticated
  using (is_master());
drop policy if exists "Master insere a classificacao de ativos" on public.classificacao_ativos;
create policy "Master insere a classificacao de ativos" on public.classificacao_ativos for insert to authenticated
  with check (is_master());
drop policy if exists "Usuario atualiza seus proprios clientes" on public.clientes;
create policy "Usuario atualiza seus proprios clientes" on public.clientes for update to public
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));
drop policy if exists "Usuario exclui seus proprios clientes" on public.clientes;
create policy "Usuario exclui seus proprios clientes" on public.clientes for delete to public
  using ((auth.uid() = user_id));
drop policy if exists "Usuario insere seus proprios clientes" on public.clientes;
create policy "Usuario insere seus proprios clientes" on public.clientes for insert to public
  with check ((auth.uid() = user_id));
drop policy if exists "Usuario le seus proprios clientes" on public.clientes;
create policy "Usuario le seus proprios clientes" on public.clientes for select to public
  using ((auth.uid() = user_id));
drop policy if exists "Dono atualiza sua consolidacao atual" on public.consolidacao_atual;
create policy "Dono atualiza sua consolidacao atual" on public.consolidacao_atual for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "Dono exclui sua consolidacao atual" on public.consolidacao_atual;
create policy "Dono exclui sua consolidacao atual" on public.consolidacao_atual for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Dono insere sua consolidacao atual" on public.consolidacao_atual;
create policy "Dono insere sua consolidacao atual" on public.consolidacao_atual for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "Dono le sua consolidacao atual" on public.consolidacao_atual;
create policy "Dono le sua consolidacao atual" on public.consolidacao_atual for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Dono atualiza suas carteiras consolidadas" on public.consolidacao_carteiras;
create policy "Dono atualiza suas carteiras consolidadas" on public.consolidacao_carteiras for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "Dono exclui suas carteiras consolidadas" on public.consolidacao_carteiras;
create policy "Dono exclui suas carteiras consolidadas" on public.consolidacao_carteiras for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Dono insere suas carteiras consolidadas" on public.consolidacao_carteiras;
create policy "Dono insere suas carteiras consolidadas" on public.consolidacao_carteiras for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "Dono le suas carteiras consolidadas" on public.consolidacao_carteiras;
create policy "Dono le suas carteiras consolidadas" on public.consolidacao_carteiras for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Dono atualiza seus perfis de consolidacao" on public.consolidacao_perfis;
create policy "Dono atualiza seus perfis de consolidacao" on public.consolidacao_perfis for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "Dono exclui seus perfis de consolidacao" on public.consolidacao_perfis;
create policy "Dono exclui seus perfis de consolidacao" on public.consolidacao_perfis for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Dono insere seus perfis de consolidacao" on public.consolidacao_perfis;
create policy "Dono insere seus perfis de consolidacao" on public.consolidacao_perfis for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "Dono le seus perfis de consolidacao" on public.consolidacao_perfis;
create policy "Dono le seus perfis de consolidacao" on public.consolidacao_perfis for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Leitura pública de credito_privado_indicadores" on public.credito_privado_indicadores;
create policy "Leitura pública de credito_privado_indicadores" on public.credito_privado_indicadores for select to anon, authenticated
  using (true);
drop policy if exists "Autenticados leem os criterios de credito" on public.criterios_credito;
create policy "Autenticados leem os criterios de credito" on public.criterios_credito for select to authenticated
  using (true);
drop policy if exists "Master atualiza os criterios de credito" on public.criterios_credito;
create policy "Master atualiza os criterios de credito" on public.criterios_credito for update to authenticated
  using (is_master())
  with check (is_master());
drop policy if exists "Master exclui os criterios de credito" on public.criterios_credito;
create policy "Master exclui os criterios de credito" on public.criterios_credito for delete to authenticated
  using (is_master());
drop policy if exists "Master insere os criterios de credito" on public.criterios_credito;
create policy "Master insere os criterios de credito" on public.criterios_credito for insert to authenticated
  with check (is_master());
drop policy if exists "Usuario exclui seu historico de diversificacao" on public.diversificacao_historico;
create policy "Usuario exclui seu historico de diversificacao" on public.diversificacao_historico for delete to public
  using ((auth.uid() = user_id));
drop policy if exists "Usuario insere historico de diversificacao dos seus clientes" on public.diversificacao_historico;
create policy "Usuario insere historico de diversificacao dos seus clientes" on public.diversificacao_historico for insert to public
  with check (((auth.uid() = user_id) AND (EXISTS ( SELECT 1
   FROM clientes c
  WHERE ((c.id = diversificacao_historico.cliente_id) AND (c.user_id = auth.uid()))))));
drop policy if exists "Usuario le seu historico de diversificacao" on public.diversificacao_historico;
create policy "Usuario le seu historico de diversificacao" on public.diversificacao_historico for select to public
  using ((auth.uid() = user_id));
drop policy if exists "Leitura publica" on public.fii_composicao_cvm;
create policy "Leitura publica" on public.fii_composicao_cvm for select to public
  using (true);
drop policy if exists "Edicao requer master" on public.fii_contratos_tipicos;
create policy "Edicao requer master" on public.fii_contratos_tipicos for all to public
  using (is_master())
  with check (is_master());
drop policy if exists "Leitura publica" on public.fii_contratos_tipicos;
create policy "Leitura publica" on public.fii_contratos_tipicos for select to public
  using (true);
drop policy if exists "Atualizacao requer login" on public.fundos_cetipados;
create policy "Atualizacao requer login" on public.fundos_cetipados for update to public
  using ((auth.uid() IS NOT NULL))
  with check ((auth.uid() IS NOT NULL));
drop policy if exists "Exclusao requer master" on public.fundos_cetipados;
create policy "Exclusao requer master" on public.fundos_cetipados for delete to public
  using (is_master());
drop policy if exists "Insercao requer master" on public.fundos_cetipados;
create policy "Insercao requer master" on public.fundos_cetipados for insert to public
  with check (is_master());
drop policy if exists "Leitura publica" on public.fundos_cetipados;
create policy "Leitura publica" on public.fundos_cetipados for select to public
  using (true);
drop policy if exists "leitura publica da rentabilidade dos fundos" on public.fundos_rentabilidade;
create policy "leitura publica da rentabilidade dos fundos" on public.fundos_rentabilidade for select to anon, authenticated
  using (true);
drop policy if exists "Leitura publica do historico do mapa de calor" on public.mapa_calor_historico;
create policy "Leitura publica do historico do mapa de calor" on public.mapa_calor_historico for select to anon, authenticated
  using (true);
drop policy if exists "mm_atualizar" on public.mapa_mental;
create policy "mm_atualizar" on public.mapa_mental for update to authenticated
  using (((user_id = auth.uid()) AND (auth.uid() = '7319b875-622f-4e7c-91bc-96d22ea484a8'::uuid)))
  with check (((user_id = auth.uid()) AND (auth.uid() = '7319b875-622f-4e7c-91bc-96d22ea484a8'::uuid)));
drop policy if exists "mm_excluir" on public.mapa_mental;
create policy "mm_excluir" on public.mapa_mental for delete to authenticated
  using (((user_id = auth.uid()) AND (auth.uid() = '7319b875-622f-4e7c-91bc-96d22ea484a8'::uuid)));
drop policy if exists "mm_incluir" on public.mapa_mental;
create policy "mm_incluir" on public.mapa_mental for insert to authenticated
  with check (((user_id = auth.uid()) AND (auth.uid() = '7319b875-622f-4e7c-91bc-96d22ea484a8'::uuid)));
drop policy if exists "mm_ver" on public.mapa_mental;
create policy "mm_ver" on public.mapa_mental for select to authenticated
  using (((user_id = auth.uid()) AND (auth.uid() = '7319b875-622f-4e7c-91bc-96d22ea484a8'::uuid)));
drop policy if exists "opcoes_carteira_atualizar" on public.opcoes_carteira;
create policy "opcoes_carteira_atualizar" on public.opcoes_carteira for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "opcoes_carteira_excluir" on public.opcoes_carteira;
create policy "opcoes_carteira_excluir" on public.opcoes_carteira for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "opcoes_carteira_incluir" on public.opcoes_carteira;
create policy "opcoes_carteira_incluir" on public.opcoes_carteira for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "opcoes_carteira_ver" on public.opcoes_carteira;
create policy "opcoes_carteira_ver" on public.opcoes_carteira for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "opcoes_carteiras_cliente_atualizar" on public.opcoes_carteiras_cliente;
create policy "opcoes_carteiras_cliente_atualizar" on public.opcoes_carteiras_cliente for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "opcoes_carteiras_cliente_excluir" on public.opcoes_carteiras_cliente;
create policy "opcoes_carteiras_cliente_excluir" on public.opcoes_carteiras_cliente for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "opcoes_carteiras_cliente_incluir" on public.opcoes_carteiras_cliente;
create policy "opcoes_carteiras_cliente_incluir" on public.opcoes_carteiras_cliente for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "opcoes_carteiras_cliente_ver" on public.opcoes_carteiras_cliente;
create policy "opcoes_carteiras_cliente_ver" on public.opcoes_carteiras_cliente for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "opcoes_perfis_atualizar" on public.opcoes_perfis;
create policy "opcoes_perfis_atualizar" on public.opcoes_perfis for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
drop policy if exists "opcoes_perfis_excluir" on public.opcoes_perfis;
create policy "opcoes_perfis_excluir" on public.opcoes_perfis for delete to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "opcoes_perfis_incluir" on public.opcoes_perfis;
create policy "opcoes_perfis_incluir" on public.opcoes_perfis for insert to authenticated
  with check ((user_id = auth.uid()));
drop policy if exists "opcoes_perfis_ver" on public.opcoes_perfis;
create policy "opcoes_perfis_ver" on public.opcoes_perfis for select to authenticated
  using ((user_id = auth.uid()));
drop policy if exists "Dono do cliente pode excluir" on public.precos_alvo;
create policy "Dono do cliente pode excluir" on public.precos_alvo for delete to public
  using ((EXISTS ( SELECT 1
   FROM clientes c
  WHERE ((c.id = precos_alvo.cliente_id) AND (c.user_id = auth.uid())))));
drop policy if exists "Dono do cliente pode inserir" on public.precos_alvo;
create policy "Dono do cliente pode inserir" on public.precos_alvo for insert to public
  with check ((EXISTS ( SELECT 1
   FROM clientes c
  WHERE ((c.id = precos_alvo.cliente_id) AND (c.user_id = auth.uid())))));
drop policy if exists "Dono do cliente pode ler" on public.precos_alvo;
create policy "Dono do cliente pode ler" on public.precos_alvo for select to public
  using ((EXISTS ( SELECT 1
   FROM clientes c
  WHERE ((c.id = precos_alvo.cliente_id) AND (c.user_id = auth.uid())))));
drop policy if exists "Master le todos os perfis" on public.profiles;
create policy "Master le todos os perfis" on public.profiles for select to public
  using (is_master());
drop policy if exists "Usuario le seu proprio perfil" on public.profiles;
create policy "Usuario le seu proprio perfil" on public.profiles for select to public
  using ((auth.uid() = id));
drop policy if exists "Leitura pública de títulos do Tesouro Direto" on public.tesouro_titulos;
create policy "Leitura pública de títulos do Tesouro Direto" on public.tesouro_titulos for select to anon, authenticated
  using (true);
drop policy if exists "Edicao requer master" on public.xp_precos_alvo;
create policy "Edicao requer master" on public.xp_precos_alvo for all to public
  using (is_master())
  with check (is_master());
drop policy if exists "Leitura publica" on public.xp_precos_alvo;
create policy "Leitura publica" on public.xp_precos_alvo for select to public
  using (true);
drop policy if exists "Leitura publica laminas" on storage.objects;
create policy "Leitura publica laminas" on storage.objects for select to public
  using ((bucket_id = 'laminas'::text));
drop policy if exists "consolidacao_arquivos_delete_proprio" on storage.objects;
create policy "consolidacao_arquivos_delete_proprio" on storage.objects for delete to authenticated
  using (((bucket_id = 'consolidacao-arquivos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "consolidacao_arquivos_insert_proprio" on storage.objects;
create policy "consolidacao_arquivos_insert_proprio" on storage.objects for insert to authenticated
  with check (((bucket_id = 'consolidacao-arquivos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "consolidacao_arquivos_select_proprio" on storage.objects;
create policy "consolidacao_arquivos_select_proprio" on storage.objects for select to authenticated
  using (((bucket_id = 'consolidacao-arquivos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "consolidacao_arquivos_update_proprio" on storage.objects;
create policy "consolidacao_arquivos_update_proprio" on storage.objects for update to authenticated
  using (((bucket_id = 'consolidacao-arquivos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)))
  with check (((bucket_id = 'consolidacao-arquivos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
drop policy if exists "laminas_envio_master" on storage.objects;
create policy "laminas_envio_master" on storage.objects for insert to authenticated
  with check (((bucket_id = 'laminas'::text) AND is_master()));
drop policy if exists "laminas_exclusao_master" on storage.objects;
create policy "laminas_exclusao_master" on storage.objects for delete to authenticated
  using (((bucket_id = 'laminas'::text) AND is_master()));

-- Grants de tabela (anon/authenticated/service_role)
grant delete, insert, references, select, trigger, truncate, update on public.acoes_favoritas to anon;
grant delete, insert, references, select, trigger, truncate, update on public.acoes_favoritas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.acoes_favoritas to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.analises_salvas to anon;
grant delete, insert, references, select, trigger, truncate, update on public.analises_salvas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.analises_salvas to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.ativos_interesse to anon;
grant delete, insert, references, select, trigger, truncate, update on public.ativos_interesse to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.ativos_interesse to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.ativos_interesse_modelos to anon;
grant delete, insert, references, select, trigger, truncate, update on public.ativos_interesse_modelos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.ativos_interesse_modelos to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.bcb_dados_financeiros to anon;
grant delete, insert, references, select, trigger, truncate, update on public.bcb_dados_financeiros to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.bcb_dados_financeiros to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.carteira_recomendada to anon;
grant delete, insert, references, select, trigger, truncate, update on public.carteira_recomendada to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.carteira_recomendada to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.carteira_recomendada_tipos to anon;
grant delete, insert, references, select, trigger, truncate, update on public.carteira_recomendada_tipos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.carteira_recomendada_tipos to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.cartoes_comparacao to anon;
grant delete, insert, references, select, trigger, truncate, update on public.cartoes_comparacao to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cartoes_comparacao to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.classificacao_ativos to anon;
grant delete, insert, references, select, trigger, truncate, update on public.classificacao_ativos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.classificacao_ativos to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.clientes to anon;
grant delete, insert, references, select, trigger, truncate, update on public.clientes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.clientes to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_atual to anon;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_atual to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_atual to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_backup to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_carteiras to anon;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_carteiras to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_carteiras to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_perfis to anon;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_perfis to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.consolidacao_perfis to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.credito_privado_indicadores to anon;
grant delete, insert, references, select, trigger, truncate, update on public.credito_privado_indicadores to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.credito_privado_indicadores to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.criterios_credito to anon;
grant delete, insert, references, select, trigger, truncate, update on public.criterios_credito to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.criterios_credito to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.diversificacao_historico to anon;
grant delete, insert, references, select, trigger, truncate, update on public.diversificacao_historico to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.diversificacao_historico to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.fii_composicao_cvm to anon;
grant delete, insert, references, select, trigger, truncate, update on public.fii_composicao_cvm to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.fii_composicao_cvm to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.fii_contratos_tipicos to anon;
grant delete, insert, references, select, trigger, truncate, update on public.fii_contratos_tipicos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.fii_contratos_tipicos to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.fundos_cetipados to anon;
grant delete, insert, references, select, trigger, truncate, update on public.fundos_cetipados to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.fundos_cetipados to service_role;
grant references, select, trigger on public.fundos_rentabilidade to anon;
grant references, select, trigger on public.fundos_rentabilidade to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.fundos_rentabilidade to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.mapa_calor_historico to anon;
grant delete, insert, references, select, trigger, truncate, update on public.mapa_calor_historico to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.mapa_calor_historico to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.mapa_mental to anon;
grant delete, insert, references, select, trigger, truncate, update on public.mapa_mental to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.mapa_mental to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_carteira to anon;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_carteira to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_carteira to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_carteiras_cliente to anon;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_carteiras_cliente to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_carteiras_cliente to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_perfis to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.opcoes_perfis to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.precos_alvo to anon;
grant delete, insert, references, select, trigger, truncate, update on public.precos_alvo to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.precos_alvo to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to anon;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tesouro_titulos to anon;
grant delete, insert, references, select, trigger, truncate, update on public.tesouro_titulos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.tesouro_titulos to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.xp_precos_alvo to anon;
grant delete, insert, references, select, trigger, truncate, update on public.xp_precos_alvo to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.xp_precos_alvo to service_role;

-- Buckets do Storage
insert into storage.buckets (id, name, public) values ('consolidacao-arquivos', 'consolidacao-arquivos', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('laminas', 'laminas', true) on conflict (id) do nothing;

