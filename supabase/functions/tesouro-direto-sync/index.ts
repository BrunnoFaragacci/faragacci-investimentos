import { createClient } from "jsr:@supabase/supabase-js@2";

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

// Fonte oficial: Tesouro Transparente. O arquivo traz o histórico completo
// desde 2006 (centenas de MB), então processamos em streaming, linha a
// linha, guardando só a linha mais recente (maior Data Base) de cada título
// — a memória usada fica limitada ao número de títulos distintos, não ao
// total de linhas do arquivo.
const CSV_URL =
  "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv";

function paraNumeroBR(v: string): number | null {
  if (!v) return null;
  const n = Number(v.replace(/\./g, "").replace(",", "."));
  return isNaN(n) ? null : n;
}

function dataBRparaISO(v: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

type Registro = {
  tipo: string;
  vencimentoISO: string;
  dataBaseISO: string;
  taxaCompra: number | null;
  taxaVenda: number | null;
  puCompra: number | null;
  puVenda: number | null;
  puBase: number | null;
};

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

    const resp = await fetch(CSV_URL, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "text/csv,*/*",
      },
    });
    if (!resp.ok || !resp.body) {
      throw new Error("Falha ao baixar CSV do Tesouro Transparente: HTTP " + resp.status);
    }

    // Mapa "TipoTitulo|Vencimento" -> registro mais recente (maior Data Base)
    const maisRecentes = new Map<string, Registro>();

    const reader = resp.body.pipeThrough(new TextDecoderStream()).getReader();
    let sobra = "";
    let temCabecalho = false;
    let totalLinhas = 0;

    function processarLinha(linhaCrua: string) {
      const linha = linhaCrua.replace(/\r$/, "");
      if (!linha) return;
      if (!temCabecalho) {
        temCabecalho = true;
        return;
      }
      totalLinhas++;
      const cols = linha.split(";");
      if (cols.length < 8) return;
      const tipo = cols[0].trim();
      const vencimentoISO = dataBRparaISO(cols[1].trim());
      const dataBaseISO = dataBRparaISO(cols[2].trim());
      if (!tipo || !vencimentoISO || !dataBaseISO) return;
      const chave = tipo + "|" + vencimentoISO;
      const atual = maisRecentes.get(chave);
      if (!atual || dataBaseISO > atual.dataBaseISO) {
        maisRecentes.set(chave, {
          tipo,
          vencimentoISO,
          dataBaseISO,
          taxaCompra: paraNumeroBR(cols[3]),
          taxaVenda: paraNumeroBR(cols[4]),
          puCompra: paraNumeroBR(cols[5]),
          puVenda: paraNumeroBR(cols[6]),
          puBase: paraNumeroBR(cols[7]),
        });
      }
    }

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sobra += value;
      let idx: number;
      while ((idx = sobra.indexOf("\n")) !== -1) {
        processarLinha(sobra.slice(0, idx));
        sobra = sobra.slice(idx + 1);
      }
    }
    if (sobra) processarLinha(sobra);

    if (!maisRecentes.size) {
      throw new Error("Nenhum dado processado do CSV do Tesouro Direto.");
    }

    // A data-base mais recente entre TODOS os títulos = o último dia útil
    // com cotação disponível. Mantemos só os títulos vigentes nessa data,
    // para a tabela sempre refletir a "foto" mais atual (não um histórico).
    let dataMaisRecenteGeral = "";
    for (const v of maisRecentes.values()) {
      if (v.dataBaseISO > dataMaisRecenteGeral) dataMaisRecenteGeral = v.dataBaseISO;
    }

    const registros = Array.from(maisRecentes.values())
      .filter((v) => v.dataBaseISO === dataMaisRecenteGeral)
      .map((v) => ({
        tipo_titulo: v.tipo,
        data_vencimento: v.vencimentoISO,
        data_base: v.dataBaseISO,
        taxa_compra: v.taxaCompra,
        taxa_venda: v.taxaVenda,
        pu_compra: v.puCompra,
        pu_venda: v.puVenda,
        pu_base: v.puBase,
        atualizado_em: new Date().toISOString(),
      }));

    // Upsert em lote (chave única tipo_titulo+data_vencimento) e remoção dos
    // títulos que não apareceram mais na data mais recente (deixaram de ser
    // ofertados/atualizados).
    const LOTE = 100;
    let sincronizados = 0;
    for (let i = 0; i < registros.length; i += LOTE) {
      const lote = registros.slice(i, i + LOTE);
      const { error } = await admin
        .from("tesouro_titulos")
        .upsert(lote, { onConflict: "tipo_titulo,data_vencimento" });
      if (error) throw error;
      sincronizados += lote.length;
    }

    const chavesVigentes = registros.map((r) => `${r.tipo_titulo}|||${r.data_vencimento}`);
    const { data: existentes } = await admin.from("tesouro_titulos").select("tipo_titulo,data_vencimento");
    const paraRemover = (existentes || [])
      .filter((e: any) => !chavesVigentes.includes(`${e.tipo_titulo}|||${e.data_vencimento}`));
    for (const r of paraRemover) {
      await admin.from("tesouro_titulos").delete()
        .eq("tipo_titulo", r.tipo_titulo).eq("data_vencimento", r.data_vencimento);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        linhasProcessadas: totalLinhas,
        titulosDistintos: maisRecentes.size,
        dataBase: dataMaisRecenteGeral,
        sincronizados,
        removidos: paraRemover.length,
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
