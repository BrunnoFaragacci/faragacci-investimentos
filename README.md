# Faragacci Investimentos

Ferramenta interna de trabalho do Brunno (assessor de investimentos), publicada no GitHub Pages em `brunnofaragacci.github.io/faragacci-investimentos/`. Não é página de captação. Prioridades: usabilidade para ele e segurança das informações dos clientes.

## Mapa do repositório

- `index.html` — página principal: login, painel de trabalho, busca rápida Ctrl+K, notícias/mercado e os botões que abrem cada ferramenta. Não contém mais documentos embutidos.
- `ferramentas/*.html` — cada ferramenta em arquivo próprio (28 no total), incluindo `consolidacao.html` (Consolidação de Carteira), `meus-clientes.html` e `analise-carteira.html`. São abertas em aba nova pela página principal, no mesmo domínio.
- `assets/comum.js` / `assets/comum.css` — código compartilhado: máscara de moeda, interceptador de autenticação das Edge Functions, `crEscHtml`, toasts (`crToast`) e base visual. Toda ferramenta carrega esses arquivos.
- `assets/cr-rel.js` — módulo compartilhado dos relatórios em PDF (`window.CR_REL`).
- `assets/cr-ind.js` — indicadores compartilhados (`window.CR_IND`), usados pela Consolidação e pela Análise de Carteira.
- `email.html` / `whatsapp.html` — telas de disparo; `resumo-lote.js` gera resumos em lote abrindo `ferramentas/consolidacao.html` em iframe oculto (modo somente leitura); `envio-fila.js` e `anexos-clientes.js` cuidam da fila de envios.
- `extensao-whatsapp/` — extensão do Chrome usada no disparo pelo WhatsApp Web.
- `supabase/functions/` — Edge Functions versionadas (inventário e autenticação em `supabase/functions/README.md`).
- `supabase/migrations/` — baseline de schema/RLS e migrations aplicadas (ver README da pasta; a baseline é documental, não aplicar em produção).
- `privacidade.html`, `termos.html`, `robots.txt` — páginas legais e bloqueio de indexação (todas as páginas têm `noindex`).

## Como editar (Muse e Claude)

O GitHub é a fonte da verdade: os dois podem editar os mesmos projetos, mas evitem edições simultâneas nos mesmos arquivos. Trabalhe em branch, abra PR com descrição em pt-BR, confira o diff e só então faça merge na `main` (o GitHub Pages publica automaticamente). Cada ferramenta é um arquivo isolado: "mexe na Consolidação" = `ferramentas/consolidacao.html`, um diff, um teste.

## Regras do projeto

- **Layout só com prévia aprovada**: qualquer mudança visual é apresentada antes ao Brunno e só aplicada depois da aprovação dele.
- **Nenhum domínio externo novo**: o site é usado no computador corporativo da XP, que bloqueia alguns domínios; `brunnofaragacci.github.io` é permitido. Não introduzir CDN/fonte/serviço novo sem necessidade e aviso.
- **Sem logout automático por inatividade** (decisão do Brunno).
- **Sem plano pago do Supabase** por enquanto: proteções que são recurso Pro ficam fora; o backup é a exportação semanal automática para o Google Drive do Brunno (domingo de madrugada, retenção de 12 semanas).
- Segurança: nunca colocar `service_role`, token pago ou segredo no frontend/repositório; Edge Functions exigem usuário autenticado (ou segredo de agendador); dados de clientes nunca vão na URL — passagem entre telas é por `localStorage` de uso único com prefixo `cr_`.
- Sessão: as ferramentas leem a sessão guardada no navegador (`auth.getSession()`); nenhum token embutido em HTML gerado.
