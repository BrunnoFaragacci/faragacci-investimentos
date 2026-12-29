# Migrations

## Baseline de 18/12/2026

`20261218210000_baseline_schema_rls.sql` é uma **baseline documental**: ela
versiona neste repositório o estado que o banco já tinha no Supabase em
18/12/2026 — 30 tabelas do schema `public`, RLS ligado em todas, 90 policies
(public + storage), funções, triggers, índices, constraints, grants e os
buckets `consolidacao-arquivos` (privado) e `laminas` (público para leitura).

- **Não aplicar no projeto de produção.** O objetivo é o repositório refletir
  o banco, para revisão, histórico e eventual recuperação em um projeto novo.
- Foi gerada somente com consultas de leitura ao catálogo do Postgres.
  Não contém dados de clientes nem segredos.
- Mudanças futuras de schema devem entrar como migrations novas, com
  timestamp posterior, e serem aplicadas no Supabase de forma controlada.

## Tabela `consolidacao_backup`

Na auditoria de 18/12/2026, `public.consolidacao_backup` estava com RLS
ligado e **nenhuma policy**: ninguém acessa via API (`anon`/`authenticated`),
o que é seguro, mas indica tabela provavelmente morta. Ela foi mantida como
está na baseline, sem alteração, até o Brunno decidir manter ou remover.

## Lixeira de clientes (18/12/2026)

`20261218220000_lixeira_clientes.sql` adiciona `clientes.excluido_em`
(soft delete): excluir move o cliente para a lixeira por 30 dias, com
restaurar e exclusão definitiva manual a partir da tela da Lixeira.
Também faz `clientes_do_usuario()`, `liberar_acesso_cliente()` e
`situacao_acesso_clientes()` ignorarem clientes na lixeira. Aplicada no
Supabase em 18/12/2026, exatamente como versionada aqui. Reversível com
`alter table public.clientes drop column if exists excluido_em;`.

## Apelido do cliente (23/12/2026)

`20261223180000_apelido_clientes.sql` adiciona `clientes.apelido`, opcional,
usado pelo marcador `<<apelido>>` no WhatsApp e no e-mail, com reserva para
o primeiro nome quando vazio. Aplicada no Supabase em 23/12/2026.

## Usuários e permissões editáveis (25/12/2026)

`20261225120000_usuarios_permissoes.sql` adiciona permissões por área ao
perfil (`profiles.permissoes`, conjunto, ativo, convite pendente e troca de
senha obrigatória), a função `tem_permissao()`, policies novas combinando
dono e permissão, auditoria de alterações de usuário visível só para
master e proteção do último master ativo. Contas atuais mantêm o acesso:
master vira conjunto Master, comum vira Operacional só com os próprios
clientes. Ninguém foi marcado como protegido sem confirmação de quem são
as contas atuais. Aplicada no Supabase em 25/12/2026, exatamente como
versionada aqui, depois de teste completo em transação com rollback.

## Código próprio do cliente (29/12/2026)

`20261229190000_codigo_clientes.sql` cria `clientes.codigo`, preenche a
partir do trecho numérico antes da primeira barra do nome e mantém o
nome intacto, para o site que já estava no ar seguir funcionando na
transição. Índice por dono e código, sem unicidade: a tela avisa
código repetido e pede confirmação, como aprovado. Gatilho mantém a
coluna em dia para gravação no formato antigo.

`20261229191000_codigo_clientes_limpar_nome.sql` só entra depois que o
site novo estiver publicado lendo a coluna: limpa o nome dos clientes
e das carteiras salvas, preservando o restante depois da primeira
barra, e o gatilho passa a normalizar gravação no formato antigo.
Rollback das duas fases descrito no topo de cada arquivo.
