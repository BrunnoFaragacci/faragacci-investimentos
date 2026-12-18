import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

// Fase 2 (segurança): somente usuário com sessão válida (a chave anônima, que é
// pública, não basta).
// Chamadas internas entre funções usam a chave service_role do próprio projeto.
async function autorizado(req: Request): Promise<boolean> {
  const aut = req.headers.get("authorization") || "";
  if (!aut) return false;
  if (aut === "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return true;
  const quem = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
    headers: { authorization: aut, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
  });
  return quem.ok;
}

interface Noticia {
  titulo: string;
  link: string;
  fonte: string;
  publicadoEm: string | null;
  imagem: string | null;
}

interface Fonte {
  url: string;
  nome: string;
  categoriasRelevantes?: string[];
}

const FONTES: Fonte[] = [
  {
    url: "https://www.infomoney.com.br/feed/",
    nome: "InfoMoney",
    categoriasRelevantes: [
      "/mercados/", "/economia/", "/onde-investir/", "/negocios/",
      "/minhas-financas/", "/politica-economica/", "/estrategias-de-investimento/",
      "/mercado-imobiliario/", "/consumo/",
    ],
  },
  { url: "https://www.moneytimes.com.br/feed/", nome: "Money Times" },
  { url: "https://www.suno.com.br/noticias/feed/", nome: "Suno Notícias" },
  { url: "https://www.seudinheiro.com/feed/", nome: "SeuDinheiro" },
  { url: "https://www.investnews.com.br/feed/", nome: "InvestNews" },
];

const CATEGORIAS_BLOQUEADAS = [
  "variedades", "copa do mundo", "futebol", "trends", "musica", "lifestyle",
  "viagem", "moda", "famosos", "celebridades", "entretenimento", "esporte",
  "esportes", "cinema", "series", "games", "horoscopo", "receitas",
  "gastronomia", "saude", "the wall street journal", "off-work", "cultura",
];

function normalizarTermo(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

function decodeEntitiesBasicas(texto: string): string {
  return texto
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8211;/g, "-")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function extrairTagBruta(bloco: string, tag: string): string {
  const re = new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)<\\/" + tag + ">", "i");
  const m = bloco.match(re);
  if (!m) return "";
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

function extrairCategorias(bloco: string): string[] {
  const re = /<category>([\s\S]*?)<\/category>/gi;
  const cats: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(bloco)) !== null) {
    const c = m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
    cats.push(normalizarTermo(c));
  }
  return cats;
}

function limparTitulo(bruto: string): string {
  const semTags = bruto.replace(/<[^>]+>/g, "");
  return decodeEntitiesBasicas(semTags).trim();
}

function extrairImagem(bruto: string): string | null {
  const m = bruto.match(/<img[^>]+src="([^"]+)"/i);
  if (!m) return null;
  return decodeEntitiesBasicas(m[1]);
}

function parseRSS(xml: string, fonte: Fonte): Noticia[] {
  const itens: Noticia[] = [];
  const blocos = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const bloco of blocos) {
    const titulo = limparTitulo(extrairTagBruta(bloco, "title"));
    const link = limparTitulo(extrairTagBruta(bloco, "link"));
    const pubDateBruta = extrairTagBruta(bloco, "pubDate");
    const descricaoBruta = extrairTagBruta(bloco, "description") || extrairTagBruta(bloco, "content:encoded");
    const imagem = extrairImagem(descricaoBruta) || extrairImagem(extrairTagBruta(bloco, "content:encoded"));
    if (!titulo || !link) continue;
    if (fonte.categoriasRelevantes && !fonte.categoriasRelevantes.some((cat) => link.includes(cat))) continue;
    const categorias = extrairCategorias(bloco);
    if (categorias.some((c) => CATEGORIAS_BLOQUEADAS.includes(c))) continue;
    itens.push({
      titulo,
      link,
      fonte: fonte.nome,
      publicadoEm: pubDateBruta ? new Date(pubDateBruta).toISOString() : null,
      imagem,
    });
  }
  return itens;
}

async function buscarFonte(fonte: Fonte): Promise<Noticia[]> {
  try {
    const resp = await fetch(fonte.url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ClubeDoRendimentoBot/1.0)" },
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    return parseRSS(xml, fonte);
  } catch (_e) {
    return [];
  }
}

// Nem todo RSS embute a imagem de capa no corpo do item (Money Times, Suno,
// SeuDinheiro e InvestNews não embutem). Para esses casos, busca-se a página
// da matéria e extrai-se a tag <meta property="og:image"> do HTML, que quase
// todo site de notícias preenche para prévia em redes sociais.
async function buscarImagemOG(link: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(link, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ClubeDoRendimentoBot/1.0)" },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!resp.ok) return null;
    const html = await resp.text();
    const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if (!m) return null;
    return decodeEntitiesBasicas(m[1]);
  } catch (_e) {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (!(await autorizado(req))) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const resultados = await Promise.all(FONTES.map(buscarFonte));
    const todas: Noticia[] = ([] as Noticia[]).concat(...resultados);

    const vistos = new Set<string>();
    const unicas = todas.filter((n) => {
      if (vistos.has(n.link)) return false;
      vistos.add(n.link);
      return true;
    });

    unicas.sort((a, b) => {
      const da = a.publicadoEm ? new Date(a.publicadoEm).getTime() : 0;
      const db = b.publicadoEm ? new Date(b.publicadoEm).getTime() : 0;
      return db - da;
    });

    const noticias = unicas.slice(0, 36);

    // Completa a imagem via og:image apenas para quem ainda está sem, em paralelo.
    await Promise.all(
      noticias.map(async (n) => {
        if (!n.imagem) n.imagem = await buscarImagemOG(n.link);
      }),
    );

    return new Response(
      JSON.stringify({ noticias, atualizadoEm: new Date().toISOString() }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ erro: String(err instanceof Error ? err.message : err), noticias: [] }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
