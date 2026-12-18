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
