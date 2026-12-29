# Edge Functions — inventário e autenticação

Todas as funções deployadas no projeto Supabase "Faragacci Investimentos"
estão versionadas nesta pasta (Fase 2 de segurança, 18/12/2026 — antes, 15
das 17 existiam só no Supabase). O código aqui é a fonte da verdade: alterou
aqui, faça o deploy da função correspondente.

## Regras de autenticação (Fase 2)

- **Navegador (usuário logado):** a função valida a sessão chamando
  `/auth/v1/user` com o `Authorization` recebido. A chave anônima pública
  **não** basta — sem sessão válida, a resposta é `401`. O site anexa o token
  da sessão automaticamente a toda chamada para `/functions/v1/`
  (interceptador `crInstalarAuthFetch` no `index.html`, também injetado nos
  popups por `escreverConteudoJanela`).
- **Sincronizações agendadas:** aceitam, além de usuário logado, o cabeçalho
  `x-cron-secret` com o segredo `CRON_SECRET` do projeto. Os jobs do
  `pg_cron` enviam esse cabeçalho. Não coloque o valor do segredo neste
  repositório.
- **Chamadas internas entre funções** usam a chave `service_role` do próprio
  projeto (ex.: `mapa-calor-historico` chamando `brapi-proxy`).
- **CORS:** restrito à origem do site (`https://brunnofaragacci.github.io`).
- `verify_jwt` foi mantido como estava em cada função: a validação de
  usuário é feita dentro do código, porque `verify_jwt=true` sozinho aceita
  a chave anônima (é um JWT válido, só não é de um usuário).

## Segredos usados (valores só no Supabase, nunca no repo)

- `BRAPI_TOKEN` — token pago da Brapi, usado pela `brapi-proxy`. Até a
  Fase 2 ele ficava embutido no código da função; foi migrado para segredo
  do projeto. Recomenda-se rotacionar o token na Brapi e atualizar o segredo.
- `CRON_SECRET` — segredo compartilhado dos jobs agendados.
- `ANTHROPIC_API_KEY` — usado por `portfolio-insights` e
  `extrair-lamina-fundo`.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` —
  injetados automaticamente pelo Supabase.

## Inventário

| Função | Quem chama | Autenticação | verify_jwt |
|---|---|---|---|
| `brapi-proxy` | Site (cotações/fundamentos Brapi) e `mapa-calor-historico` | Usuário logado ou `service_role` interna | false |
| `cotacoes-yahoo` | Site (Mapa de Calor, ativos fora da B3) | Usuário logado | false |
| `noticias-mercado` | Site (notícias da home) | Usuário logado | false |
| `focus-boletim` | Site (Boletim Focus) | Usuário logado | false |
| `resultados-calendario` | Site (calendário de resultados) | Usuário logado | false |
| `acoes-dados-extra` | Site (fallback Investidor10) | Usuário logado | false |
| `fii-dados-extra` | Site (fallback Investidor10) | Usuário logado | true |
| `opcoes-cadeia` | Site (tela Opções) | Usuário logado | false |
| `valuation-historico` | Site (tela Valuation) | Usuário logado | false |
| `portfolio-insights` | Site (insights com IA) | Usuário logado (já exigia) | true |
| `extrair-lamina-fundo` | Site (extração de lâmina com IA) | Usuário master (já exigia) | true |
| `bcb-sync` | Site (cache sob demanda) e pg_cron mensal (`bcb-sync-mensal`, dia 5, 06:00 UTC) | Usuário logado ou `x-cron-secret` | true |
| `mapa-calor-historico` | Site e pg_cron a cada 3 min (`mapa-calor-historico`) | Usuário logado ou `x-cron-secret` | false |
| `tesouro-direto-sync` | pg_cron dias úteis 21:00 UTC (`tesouro-direto-sync-diario`) | `x-cron-secret` (ou usuário logado) | false |
| `fii-composicao-cvm-sync` | pg_cron segundas 07:00 UTC (`fii-composicao-cvm-sync-semanal`) | `x-cron-secret` (ou usuário logado) | false |
| `cra-cri-cvm-sync` | pg_cron segundas 07:30 UTC para CRA (`cra-cri-cvm-sync-semanal`) e 07:45 UTC para CRI (`cri-cvm-sync-semanal`); site chama uma vez quando o ticker ainda não está no cache | `x-cron-secret` (ou usuário logado) | false |
| `credito-privado-sync` | Sem chamador conhecido (não está no site nem no pg_cron; provavelmente disparo manual) | `x-cron-secret` ou usuário logado | false |
| `xp-multiplos-sync` | Sem chamador conhecido (não está no site nem no pg_cron; provavelmente disparo manual) | `x-cron-secret` ou usuário logado | true |
| `admin-usuarios` | Site (Gerenciar usuários, só master) | Usuário logado com permissão `gerenciar_usuarios`, conferida no banco via `is_master()` | true |

## Observações

- `credito-privado-sync` e `xp-multiplos-sync`: confirmar como são disparadas
  hoje. Se houver um agendador externo, ele precisa passar a enviar o
  cabeçalho `x-cron-secret` (ou um JWT de usuário), senão receberá `401`.
- Para disparar uma sincronização manualmente pelo dashboard do Supabase,
  a chamada precisa de um JWT de usuário ou do cabeçalho `x-cron-secret`.

## Administração de usuários (25/12/2026)

`admin-usuarios` cria usuário por convite por e-mail ou senha temporária
mostrada uma única vez, desativa, reativa e pede redefinição de senha por
link. A chave administrativa do projeto só existe dentro da função, no
servidor. Convite e redefinição dependem do serviço de e-mail do Supabase:
sem servidor de e-mail próprio configurado no projeto, o envio pode ser
recusado para destinatários fora da equipe do projeto, e nesse caso o
caminho que funciona é a senha temporária.
