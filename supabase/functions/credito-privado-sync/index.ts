import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { unzipSync } from "npm:fflate@0.8.2";

// Os CSVs da CVM são gravados em Latin-1/CP1252 (não UTF-8) — strFromU8 do
// fflate assume UTF-8 e corrompe qualquer acento, inclusive o valor da
// coluna ORDEM_EXERC ("ÚLTIMO"), fazendo o filtro de período falhar
// silenciosamente para todas as linhas. Por isso decodificamos manualmente.
const decodificadorLatin1 = new TextDecoder("windows-1252");

// ── credito-privado-sync ─────────────────────────────────────────────────
// Fonte gratuita e oficial para os indicadores financeiros básicos (Caixa,
// Receita Líquida, EBITDA, Dívida Bruta/Líquida, Dívida de Curto/Longo Prazo,
// Índice de Cobertura de Juros etc.) de empresas emissoras comuns em
// carteiras de renda fixa (debêntures, CRI, CRA) — usados na área "Análise
// de Crédito Privado" em Renda Fixa. A CVM exige que qualquer emissor de
// dívida pública se registre como "companhia aberta" e publique
// demonstrações financeiras padronizadas (DFP, anual) em dados.cvm.gov.br,
// mesmo quando a empresa não tem ação negociada em bolsa (ex.: Aegea
// Saneamento). Usamos o DFP (anual) em vez do ITR (trimestral) porque os
// valores já representam um ano cheio, tornando os índices de alavancagem
// (Dív.Líq./EBITDA) diretamente comparáveis sem precisar somar 4 trimestres.
//
// Não há fonte pública para Covenants nem para Rating de crédito (este
// último é pesquisado manualmente e gravado direto no banco — ver colunas
// rating/rating_agencia/rating_data, não preenchidas por esta função).
// Bancos que não emitem dívida pública registrada na CVM (ex.: Banco
// Master, C6 Bank) não aparecem no cadastro de companhias abertas e por
// isso não entram nesta lista — para esses, a fonte já usada no site é o
// BCB (ver bcb-sync, Índice de Basileia). Emissores estrangeiros (ex.:
// Pemex, Nissan, Aston Martin) também não têm registro na CVM brasileira, e
// algumas emissoras de agronegócio/imobiliário têm a dívida registrada pela
// securitizadora (sem CNPJ próprio de companhia aberta) — por isso também
// ficam de fora.

const corsHeaders: Record<string, string> = {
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

const EMPRESAS_ALVO: { nome: string; cnpj8: string }[] = [
  { nome: "Origem Energia", cnpj8: "32021201" },
  { nome: "Minerva", cnpj8: "67620377" },
  { nome: "Simpar", cnpj8: "07415333" },
  { nome: "MRV Engenharia", cnpj8: "08343492" },
  { nome: "JHSF Participações", cnpj8: "08294224" },
  { nome: "Direcional Engenharia", cnpj8: "16614075" },
  { nome: "Trisul", cnpj8: "08811643" },
  { nome: "Klabin", cnpj8: "89637490" },
  { nome: "Vale", cnpj8: "33592510" },
  { nome: "Usiminas", cnpj8: "60894730" },
  { nome: "Aegea Saneamento", cnpj8: "08827501" },
  { nome: "Equatorial Energia", cnpj8: "03220438" },
  { nome: "JSL", cnpj8: "52548435" },
  { nome: "Movida Participações", cnpj8: "21314559" },
  { nome: "Vamos Locação", cnpj8: "23373000" },
  { nome: "Natura", cnpj8: "71673990" },
  { nome: "Camil Alimentos", cnpj8: "64904295" },
  { nome: "JBS", cnpj8: "02916265" },
  { nome: "Braskem", cnpj8: "42150391" },
  { nome: "Raízen", cnpj8: "33453598" },
  { nome: "Cyrela Brazil Realty", cnpj8: "73178600" },
  { nome: "Even Construtora", cnpj8: "43470988" },
  { nome: "Localiza Rent a Car", cnpj8: "16670085" },
  { nome: "CSN — Companhia Siderúrgica Nacional", cnpj8: "33042730" },
  { nome: "Sabesp", cnpj8: "43776517" },
  { nome: "Cemig", cnpj8: "17155730" },
  { nome: "Copel", cnpj8: "76483817" },
  { nome: "Energisa", cnpj8: "00864214" },
  { nome: "Engie Brasil Energia", cnpj8: "02474103" },
  { nome: "Marfrig Global Foods", cnpj8: "03853896" },
  { nome: "Banco Mercantil do Brasil", cnpj8: "17184037" },
  // ── Ampliação 1: Guia de Análises de Renda Fixa (XP) ──
  { nome: "J. Macêdo", cnpj8: "14998371" },
  { nome: "BRF", cnpj8: "01838723" },
  { nome: "Assaí Atacadista (Sendas Distribuidora)", cnpj8: "06057223" },
  { nome: "GPA — Grupo Pão de Açúcar", cnpj8: "47508411" },
  { nome: "Zamp", cnpj8: "13574594" },
  { nome: "Jalles Machado", cnpj8: "02635522" },
  { nome: "São Martinho", cnpj8: "51466860" },
  { nome: "BRK Ambiental", cnpj8: "24396489" },
  { nome: "Isa Energia Brasil (CTEEP)", cnpj8: "02998611" },
  { nome: "Eneva", cnpj8: "04423567" },
  { nome: "Neoenergia", cnpj8: "01083200" },
  { nome: "Iguá Saneamento", cnpj8: "08159965" },
  { nome: "Rio+ Saneamento", cnpj8: "42292007" },
  { nome: "Auren Energia", cnpj8: "28594234" },
  { nome: "Axia Energia (Eletrobras)", cnpj8: "00001180" },
  { nome: "Cury Construtora", cnpj8: "08797760" },
  { nome: "Iguatemi", cnpj8: "60543816" },
  { nome: "Mitre Realty", cnpj8: "07882930" },
  { nome: "Brava Energia", cnpj8: "12091809" },
  { nome: "PRIO", cnpj8: "10629105" },
  { nome: "Ânima Holding", cnpj8: "09288252" },
  { nome: "Cogna Educação", cnpj8: "02800026" },
  { nome: "Dasa", cnpj8: "61486650" },
  { nome: "Oncoclínicas do Brasil", cnpj8: "12104241" },
  { nome: "Rede D'Or São Luiz", cnpj8: "06047087" },
  { nome: "Hapvida", cnpj8: "05197443" },
  { nome: "Intervias (Rodovias do Interior Paulista)", cnpj8: "03207703" },
  { nome: "Litoral Sul (Autopista Litoral Sul)", cnpj8: "09313969" },
  { nome: "MetrôRio", cnpj8: "10324624" },
  { nome: "Rota das Bandeiras", cnpj8: "10647979" },
  { nome: "Santos Brasil", cnpj8: "02762121" },
  { nome: "Vero", cnpj8: "31748174" },
  { nome: "Portobello (PBG)", cnpj8: "83475913" },
  { nome: "Light", cnpj8: "03378521" },
  { nome: "Americanas", cnpj8: "00776574" },
  { nome: "Agrogalaxy", cnpj8: "21240146" },
  { nome: "Rodovias do Tietê", cnpj8: "10678505" },
  // ── Ampliação 2: outras emissoras comuns fora do guia da XP ──
  { nome: "Suzano", cnpj8: "16404287" },
  { nome: "Gerdau", cnpj8: "33611500" },
  { nome: "Cosan", cnpj8: "50746577" },
  { nome: "Ultrapar", cnpj8: "33256439" },
  { nome: "Ecorodovias", cnpj8: "04149454" },
  { nome: "Hidrovias do Brasil", cnpj8: "12648327" },
  { nome: "Rumo", cnpj8: "02387241" },
  { nome: "Vibra Energia", cnpj8: "34274233" },
  { nome: "Azul", cnpj8: "09305994" },
  { nome: "WEG", cnpj8: "84429695" },
  { nome: "Ambev", cnpj8: "07526557" },
  { nome: "TIM", cnpj8: "02421421" },
  { nome: "CPFL Energia", cnpj8: "02429144" },
  { nome: "Alupar", cnpj8: "08364948" },
  { nome: "Copasa", cnpj8: "17281106" },
  { nome: "Petrobras", cnpj8: "33000167" },
  { nome: "Allos (BR Malls/Aliansce)", cnpj8: "05878397" },
  { nome: "Taesa", cnpj8: "07859971" },
  // ── Ampliação 3: emissores encontrados em carteira real de cliente ──
  { nome: "Boa Safra Sementes", cnpj8: "10807374" },
  { nome: "Qualicorp", cnpj8: "11992680" },
  { nome: "Patrimar Engenharia", cnpj8: "23236821" },
  { nome: "Maestro Locadora", cnpj8: "08795211" },
  { nome: "Magazine Luiza", cnpj8: "47960950" },
  { nome: "Grupo Mateus", cnpj8: "24990777" },
  { nome: "CSN Mineração", cnpj8: "08902291" },
  // ── Ampliação 4: emissores identificados em nova carteira real ──
  { nome: "Via Brasil BR 163 Concessionária de Rodovias", cnpj8: "44067725" },
];

function paraNumero(v: string | undefined): number {
  if (!v) return NaN;
  const n = Number(v);
  return isNaN(n) ? NaN : n;
}

function somenteDigitos(v: string | undefined): string {
  return (v || "").replace(/\D/g, "");
}

function normalizar(v: string | undefined): string {
  return (v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

type LinhaConta = { valor: number; dsConta: string; dtFim: string };
// cnpj8 -> cdConta -> LinhaConta (apenas ORDEM_EXERC === 'ÚLTIMO')
type MapaContasPorEmpresa = Map<string, Map<string, LinhaConta>>;

// Lê um CSV de contas padronizadas da CVM (BPA/BPP/DRE/DFC_MI, separador
// ";"), restrito às empresas-alvo e à coluna ORDEM_EXERC === "ÚLTIMO"
// (evita pegar o período comparativo "PENÚLTIMO").
function lerContasCSV(texto: string, cnpjsAlvo: Set<string>): MapaContasPorEmpresa {
  const resultado: MapaContasPorEmpresa = new Map();
  const linhas = texto.split(/\r?\n/);
  if (!linhas.length) return resultado;

  const header = linhas[0].split(";");
  const iCnpj = header.indexOf("CNPJ_CIA");
  const iOrdem = header.indexOf("ORDEM_EXERC");
  const iDtFim = header.indexOf("DT_FIM_EXERC");
  const iCdConta = header.indexOf("CD_CONTA");
  const iDsConta = header.indexOf("DS_CONTA");
  const iVlConta = header.indexOf("VL_CONTA");
  if ([iCnpj, iOrdem, iDtFim, iCdConta, iDsConta, iVlConta].some((i) => i === -1)) return resultado;

  for (let i = 1; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha) continue;
    const cols = linha.split(";");
    if (cols.length < header.length) continue;

    const cnpj8 = somenteDigitos(cols[iCnpj]).slice(0, 8);
    if (!cnpj8 || !cnpjsAlvo.has(cnpj8)) continue;
    if (normalizar(cols[iOrdem]) !== "ultimo") continue;

    const valor = paraNumero(cols[iVlConta]);
    if (isNaN(valor)) continue;

    if (!resultado.has(cnpj8)) resultado.set(cnpj8, new Map());
    resultado.get(cnpj8)!.set(cols[iCdConta], {
      valor,
      dsConta: cols[iDsConta],
      dtFim: cols[iDtFim],
    });
  }

  return resultado;
}

// Soma todas as linhas de um mapa de contas cujo DS_CONTA contenha
// "deprecia" ou "amortiz" — usado para achar Depreciação/Amortização na
// Demonstração do Fluxo de Caixa (Método Indireto), cuja numeração de
// subcontas varia de empresa para empresa (só os primeiros níveis são
// padronizados pela CVM).
function somarDepreciacaoAmortizacao(contas: Map<string, LinhaConta> | undefined): number | null {
  if (!contas) return null;
  let soma = 0;
  let achou = false;
  for (const linha of contas.values()) {
    const ds = normalizar(linha.dsConta);
    if (ds.includes("deprecia") || ds.includes("amortiz")) {
      soma += Math.abs(linha.valor);
      achou = true;
    }
  }
  return achou ? soma : null;
}

type FonteAno = {
  ano: number;
  tipo: "con" | "ind";
  bpa: MapaContasPorEmpresa;
  bpp: MapaContasPorEmpresa;
  dre: MapaContasPorEmpresa;
  dfc: MapaContasPorEmpresa;
};

async function lerFonteAno(ano: number, tipo: "con" | "ind"): Promise<FonteAno | null> {
  const url = `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${ano}.zip`;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const buf = new Uint8Array(await resp.arrayBuffer());

  const nomesNecessarios = [
    `dfp_cia_aberta_BPA_${tipo}_${ano}.csv`,
    `dfp_cia_aberta_BPP_${tipo}_${ano}.csv`,
    `dfp_cia_aberta_DRE_${tipo}_${ano}.csv`,
    `dfp_cia_aberta_DFC_MI_${tipo}_${ano}.csv`,
  ];
  const arquivos = unzipSync(buf, {
    filter: (f) => nomesNecessarios.includes(f.name),
  });

  const cnpjsAlvo = new Set(EMPRESAS_ALVO.map((e) => e.cnpj8));
  const pegar = (nome: string) => (arquivos[nome] ? lerContasCSV(decodificadorLatin1.decode(arquivos[nome]), cnpjsAlvo) : new Map());

  return {
    ano,
    tipo,
    bpa: pegar(nomesNecessarios[0]),
    bpp: pegar(nomesNecessarios[1]),
    dre: pegar(nomesNecessarios[2]),
    dfc: pegar(nomesNecessarios[3]),
  };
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

    const anoAtual = new Date().getUTCFullYear();
    const anos = [anoAtual, anoAtual - 1];

    const fontes: FonteAno[] = [];
    for (const ano of anos) {
      for (const tipo of ["con", "ind"] as const) {
        const fonte = await lerFonteAno(ano, tipo);
        if (fonte) fontes.push(fonte);
      }
    }

    if (!fontes.length) {
      throw new Error("Nenhum arquivo DFP da CVM pôde ser baixado (anos tentados: " + anos.join(", ") + ").");
    }

    const registros: Record<string, unknown>[] = [];
    const semDados: string[] = [];
    const agora = new Date().toISOString();

    for (const empresa of EMPRESAS_ALVO) {
      // Entre todas as fontes (ano × con/ind) em que a Receita Líquida
      // (3.01) está presente para esta empresa, usa a de DT_FIM_EXERC mais
      // recente — normalmente a consolidada (con) do ano corrente, mas cai
      // para individual (ind) ou para o ano anterior quando necessário.
      let melhor: { fonte: FonteAno; dtFim: string } | null = null;
      for (const fonte of fontes) {
        const receita = fonte.dre.get(empresa.cnpj8)?.get("3.01");
        if (!receita) continue;
        if (!melhor || receita.dtFim > melhor.dtFim) melhor = { fonte, dtFim: receita.dtFim };
      }

      if (!melhor) { semDados.push(empresa.nome); continue; }

      const { fonte } = melhor;
      const bpa = fonte.bpa.get(empresa.cnpj8);
      const bpp = fonte.bpp.get(empresa.cnpj8);
      const dre = fonte.dre.get(empresa.cnpj8);
      const dfc = fonte.dfc.get(empresa.cnpj8);

      const receitaLiquida = dre?.get("3.01")?.valor ?? null;
      const ebit = dre?.get("3.05")?.valor ?? null;
      const dea = somarDepreciacaoAmortizacao(dfc);
      const ebitda = (ebit !== null && dea !== null) ? ebit + dea : null;
      const margemEbitda = (ebitda !== null && receitaLiquida) ? ebitda / receitaLiquida : null;
      const lucroLiquido = dre?.get("3.11.01")?.valor ?? dre?.get("3.11")?.valor ?? null;
      const caixa = bpa?.get("1.01.01")?.valor ?? null;
      const dividaCP = bpp?.get("2.01.04")?.valor ?? null;
      const dividaLP = bpp?.get("2.02.01")?.valor ?? null;
      const dividaBruta = (dividaCP !== null || dividaLP !== null) ? (dividaCP ?? 0) + (dividaLP ?? 0) : null;
      const dividaLiquida = (dividaBruta !== null && caixa !== null) ? dividaBruta - caixa : null;
      const divLiqEbitda = (dividaLiquida !== null && ebitda) ? dividaLiquida / ebitda : null;
      const ativoCirc = bpa?.get("1.01")?.valor ?? null;
      const passivoCirc = bpp?.get("2.01")?.valor ?? null;
      const liquidezCorrente = (ativoCirc !== null && passivoCirc) ? ativoCirc / passivoCirc : null;
      const caixaDividaCp = (caixa !== null && dividaCP) ? caixa / dividaCP : null;
      // Índice de Cobertura de Juros = EBIT ÷ Despesas Financeiras — mede
      // quantas vezes o resultado operacional cobre o custo da dívida no
      // período. Despesas Financeiras (3.06.02) é um código de 2º nível já
      // padronizado pela CVM (mesmo nível de 3.05/3.01, ao contrário da
      // conta de D&A, que varia por empresa — ver somarDepreciacaoAmortizacao).
      // Valor da DFP normalmente negativo; usamos o módulo.
      const despesaFinanceira = dre?.get("3.06.02")?.valor ?? null;
      const indiceCoberturaJuros = (ebit !== null && despesaFinanceira) ? ebit / Math.abs(despesaFinanceira) : null;

      registros.push({
        cnpj8: empresa.cnpj8,
        nome: empresa.nome,
        referencia: melhor.dtFim,
        receita_liquida: receitaLiquida,
        ebit,
        ebitda,
        margem_ebitda: margemEbitda,
        lucro_liquido: lucroLiquido,
        caixa,
        divida_bruta: dividaBruta,
        divida_curto_prazo: dividaCP,
        divida_longo_prazo: dividaLP,
        divida_liquida: dividaLiquida,
        div_liq_ebitda: divLiqEbitda,
        indice_cobertura_juros: indiceCoberturaJuros,
        liquidez_corrente: liquidezCorrente,
        caixa_divida_cp: caixaDividaCp,
        atualizado_em: agora,
      });
    }

    if (registros.length) {
      const { error } = await admin.from("credito_privado_indicadores").upsert(registros, { onConflict: "cnpj8" });
      if (error) throw error;
    }

    return new Response(
      JSON.stringify({
        ok: true,
        fontesProcessadas: fontes.map((f) => `${f.ano}_${f.tipo}`),
        sincronizados: registros.length,
        semDados,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: String((e as Error)?.message || e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
