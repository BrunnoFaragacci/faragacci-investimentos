import { createClient } from "jsr:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx@0.18.5";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Fase 2 (segurança): somente usuário com sessão válida (a chave anônima, que é
// pública, não basta) ou o agendamento interno com o segredo de cron.
// Chamadas internas entre funções usam a chave service_role do próprio projeto.
async function autorizado(req: Request): Promise<boolean> {
  const segredoCron = Deno.env.get("CRON_SECRET");
  if (segredoCron && req.headers.get("x-cron-secret") === segredoCron) return true;
  const aut = req.headers.get("authorization") || "";
  if (!aut) return false;
  if (aut === "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return true;
  const quem = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
    headers: { authorization: aut, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
  });
  return quem.ok;
}

// Página oficial da XP onde o link do Excel ("Baixar em Excel") muda toda
// semana (o nome do arquivo inclui a data da atualização). Por isso o link
// é sempre redescoberto via scraping da página, nunca fixado.
const PAGINA_XP = "https://conteudos.xpi.com.br/acoes/relatorios/tabela-de-multiplos-xp/";

const HEADERS_NAVEGADOR = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
  "Referer": "https://www.google.com/",
};

function extrairLinkExcel(html: string): string | null {
  const regex = /href="([^"]+\.xlsx)"/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    if (m[1].indexOf("wp-content/uploads") !== -1) return m[1];
  }
  return null;
}

function paraNumero(v: unknown): number | null {
  if (typeof v === "number" && !isNaN(v)) return v;
  return null;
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
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    // 1. Localizar o link do Excel vigente na página da XP
    const paginaResp = await fetch(PAGINA_XP, { headers: HEADERS_NAVEGADOR });
    if (!paginaResp.ok) {
      throw new Error("Falha ao acessar página da XP: HTTP " + paginaResp.status);
    }
    const html = await paginaResp.text();
    const linkExcel = extrairLinkExcel(html);
    if (!linkExcel) throw new Error('Link do Excel ("Baixar em Excel") não encontrado na página da XP.');

    // 2. Baixar o arquivo
    const arquivoResp = await fetch(linkExcel, {
      headers: { ...HEADERS_NAVEGADOR, "Referer": PAGINA_XP },
    });
    if (!arquivoResp.ok) throw new Error("Falha ao baixar Excel: HTTP " + arquivoResp.status);
    const buffer = await arquivoResp.arrayBuffer();

    // 3. Parsear a aba "Multiplos" (mesmo layout usado na importação manual do site:
    // dados começam na linha 8 da planilha — índice 7 — colunas fixas por posição)
    const pasta = XLSX.read(new Uint8Array(buffer), { type: "array" });
    const abaNome = pasta.SheetNames.indexOf("Multiplos") !== -1 ? "Multiplos" : pasta.SheetNames[0];
    const aba = pasta.Sheets[abaNome];
    if (!aba) throw new Error('Aba "Multiplos" não encontrada na planilha.');
    const linhas: unknown[][] = XLSX.utils.sheet_to_json(aba, { header: 1, raw: true }) as unknown[][];

    const atualizacoes: { ticker: string; alvo: number }[] = [];
    const todasAcoesXP: Record<string, unknown>[] = [];
    const agora = new Date().toISOString();

    for (let i = 7; i < linhas.length; i++) {
      const linha = linhas[i] || [];
      const ticker = String(linha[2] || "").trim().toUpperCase();
      if (!ticker) continue;
      const alvoNum = paraNumero(linha[6]);
      if (alvoNum !== null) atualizacoes.push({ ticker, alvo: alvoNum });
      const atualNum = paraNumero(linha[7]);
      const upsideBruto = paraNumero(linha[8]);
      const upsideNum = upsideBruto !== null ? upsideBruto * 100 : null;
      todasAcoesXP.push({
        ticker,
        empresa: String(linha[1] || "").trim(),
        setor: String(linha[3] || "").trim(),
        analista: String(linha[4] || "").trim(),
        recomendacao: String(linha[5] || "").trim(),
        preco_alvo: alvoNum,
        preco_atual: atualNum,
        upside: upsideNum,
        atualizado_em: agora,
      });
    }

    if (!todasAcoesXP.length) {
      throw new Error("Nenhuma linha válida encontrada na planilha da XP.");
    }

    // 4. Upsert em lote na xp_precos_alvo (mesma tabela usada pela importação manual)
    const LOTE = 50;
    let sincronizadas = 0;
    for (let i = 0; i < todasAcoesXP.length; i += LOTE) {
      const lote = todasAcoesXP.slice(i, i + LOTE);
      const { error } = await admin.from("xp_precos_alvo").upsert(lote, { onConflict: "ticker" });
      if (error) throw error;
      sincronizadas += lote.length;
    }

    // 5. Atualiza preco_teto na carteira_recomendada para os tickers já cadastrados lá
    let atualizadosCarteira = 0;
    for (let i = 0; i < atualizacoes.length; i += LOTE) {
      const lote = atualizacoes.slice(i, i + LOTE);
      await Promise.all(lote.map(async (item) => {
        const { data, error } = await admin
          .from("carteira_recomendada")
          .update({ preco_teto: item.alvo })
          .eq("ticker", item.ticker)
          .select("id");
        if (!error && data && data.length) atualizadosCarteira++;
      }));
    }

    return new Response(
      JSON.stringify({
        ok: true,
        linkExcel,
        acoesSincronizadas: sincronizadas,
        precosAlvoAtualizadosNaCarteira: atualizadosCarteira,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message || e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
