-- Apelido do cliente, aprovado pelo Brunno em 23/12/2026.
--
-- Campo opcional no cadastro, usado pelo marcador de apelido nas
-- mensagens do WhatsApp e do e-mail. Vazio, o marcador usa o primeiro
-- nome. Coluna nova em vez de guardar dentro do nome, para não poluir
-- conta, busca e ordenação.
--
-- Idempotente e reversível: para reverter, basta
--   alter table public.clientes drop column if exists apelido;
-- A RLS da tabela já cobre a coluna nova, sem policy nova e sem
-- afrouxar nada: cada usuário só enxerga os próprios clientes.

alter table public.clientes
  add column if not exists apelido text;

comment on column public.clientes.apelido is
  'Apelido opcional do cliente, usado pelo marcador de apelido nas mensagens. Null ou vazio usa o primeiro nome.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'clientes_apelido_tamanho'
      and conrelid = 'public.clientes'::regclass
  ) then
    alter table public.clientes
      add constraint clientes_apelido_tamanho
      check (apelido is null or char_length(apelido) <= 60);
  end if;
end $$;
