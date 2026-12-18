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

const BCB_BASE = "https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata/";
const BCB_INSTITUICOES_BASE = "https://olinda.bcb.gov.br/olinda/servico/Instituicoes_em_funcionamento/versao/v1/odata/";
const BCB_INSTITUICOES_CONJUNTOS = ["SedesBancoComMultCE", "SedesSociedades", "SedesCooperativas", "SedesConsorcios"];
const STOPWORDS_BCB = [
  "banco", "bank", "sa", "s.a", "financeira", "credito", "financiamentos",
  "consignado", "digital", "ltd", "ltda", "brasil", "do", "de", "da", "e", "em", "the",
  "investimento", "investimentos", "corretora", "cooperativa", "pactual", "cartao",
  "pagamentos", "servicos", "solucoes", "participacoes", "holding", "multibank",
];
const TIPOS_INSTITUICAO: (number | undefined)[] = [1, 2, 3, 4, undefined];

function normalizar(t: unknown): string {
  return String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function anoMesCandidatosBCB(): string[] {
  const vistos: Record<string, boolean> = {};
  const candidatos: string[] = [];
  const d = new Date();
  function add(ano: number, mesZeroIndex: number) {
    let ajAno = ano, ajMes = mesZeroIndex;
    while (ajMes < 0) { ajMes += 12; ajAno -= 1; }
    while (ajMes > 11) { ajMes -= 12; ajAno += 1; }
    const s = "" + ajAno + String(ajMes + 1).padStart(2, "0");
    if (!vistos[s]) { vistos[s] = true; candidatos.push(s); }
  }
  for (let m = 3; m <= 14; m++) add(d.getFullYear(), d.getMonth() - m);
  const mesTrimAtual = Math.floor((d.getMonth() + 1) / 3) * 3 - 1;
  for (let q = 0; q <= 8; q++) add(d.getFullYear(), mesTrimAtual - q * 3);
  return candidatos;
}

// Subconjunto apenas com fechamentos de trimestre (mar/jun/set/dez) — usado para o
// relatório de Informações de Capital (Basileia), que é sempre trimestral.
function periodosTrimestrais(): string[] {
  return anoMesCandidatosBCB().filter((am) => {
    const mes = am.slice(4, 6);
    return mes === "03" || mes === "06" || mes === "09" || mes === "12";
  });
}

// O IF.data (Olinda) já devolve o campo Saldo em reais, com centavos — não
// multiplicar por mil (a versão anterior multiplicava e inflava caixa,
// captações, lucro e receita em mil vezes).
function saldoPorColuna(linhas: any[], termo: string): number | null {
  const termoNorm = normalizar(termo);
  const l = linhas.find((x) =>
    normalizar(String(x.NomeColuna || "").replace(/\n/g, " ")).indexOf(termoNorm) !== -1
  );
  return l && l.Saldo !== undefined && l.Saldo !== null ? Number(l.Saldo) : null;
}

function razaoPorColuna(linhas: any[], termo: string): number | null {
  const termoNorm = normalizar(termo);
  const l = linhas.find((x) =>
    normalizar(String(x.NomeColuna || "").replace(/\n/g, " ")).indexOf(termoNorm) !== -1
  );
  return l && l.Saldo !== undefined && l.Saldo !== null ? Number(l.Saldo) : null;
}

async function fetchRelatorio(codInst: string, am: string, relatorio: string, tipoInst?: number): Promise<any[]> {
  const parTI = tipoInst !== undefined ? `,TipoInstituicao=${tipoInst}` : "";
  const filtro = encodeURIComponent(`CodInst eq '${codInst}'`);
  const url = `${BCB_BASE}IfDataValores(AnoMes=${am}${parTI},Relatorio='${relatorio}')?$filter=${filtro}&$format=json`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    return d.value || [];
  } catch (_e) {
    return [];
  }
}

async function fetchRelatorioComFallbackTI(codInst: string, am: string, relatorio: string): Promise<any[]> {
  for (const ti of TIPOS_INSTITUICAO) {
    const rows = await fetchRelatorio(codInst, am, relatorio, ti);
    if (rows.length > 0) return rows;
  }
  return [];
}

interface DadosBCB {
  caixa: number | null;
  captacoes: number | null;
  lucro: number | null;
  receita: number | null;
  basileia: number | null;
  periodo: string;
}

async function buscarDadosBCB(codInst: string): Promise<DadosBCB | null> {
  const periodos = anoMesCandidatosBCB();
  for (const am of periodos) {
    const [dre, bpAtivo, bpPassivo] = await Promise.all([
      fetchRelatorioComFallbackTI(codInst, am, "4"),
      fetchRelatorioComFallbackTI(codInst, am, "2"),
      fetchRelatorioComFallbackTI(codInst, am, "3"),
    ]);
    if (dre.length || bpAtivo.length || bpPassivo.length) {
      const bpTodo = bpAtivo.concat(bpPassivo);
      let lucro = saldoPorColuna(dre, "lucro liquido");
      let receita = saldoPorColuna(dre, "resultado de intermediacao financeira");
      if (receita === null) receita = saldoPorColuna(dre, "resultado operacional");
      if (receita === null) receita = saldoPorColuna(dre, "receita");
      let caixa = saldoPorColuna(bpTodo, "disponibilidades");
      if (caixa === null) caixa = saldoPorColuna(bpTodo, "caixa");
      let captacoes = saldoPorColuna(bpTodo, "captacoes");
      if (captacoes === null) captacoes = saldoPorColuna(bpTodo, "depositos");

      // O Índice de Basileia não é buscado aqui: ao contrário de Resumo/Ativo/
      // Passivo/DRE, o relatório 5 (Informações de Capital) não tem dado
      // nenhum publicado no CNPJ individual da instituição — ver buscarBasileia.
      return { caixa, captacoes, lucro, receita, basileia: null, periodo: am };
    }
  }
  return null;
}

// Resolve o Código do Conglomerado Prudencial de uma instituição via
// IfDataCadastro.
async function buscarConglomeradoPrudencial(cnpj8: string): Promise<string | null> {
  const periodos = anoMesCandidatosBCB();
  for (const am of periodos) {
    try {
      const filtro = encodeURIComponent(`CodInst eq '${cnpj8}'`);
      const url = `${BCB_BASE}IfDataCadastro(AnoMes=${am})?$filter=${filtro}&$format=json`;
      const r = await fetch(url);
      if (!r.ok) continue;
      const d = await r.json();
      const row = (d.value || [])[0];
      if (row && row.CodConglomeradoPrudencial) return row.CodConglomeradoPrudencial;
    } catch (_e) {
      // tenta o próximo período
    }
  }
  return null;
}

// O Índice de Basileia (relatório 5, "Informações de Capital") é publicado
// pelo BCB no nível do CONGLOMERADO PRUDENCIAL da instituição, não no CNPJ
// do banco individual. Por isso resolve o CodConglomeradoPrudencial primeiro
// e consulta o relatório 5 com esse código; instituições sem conglomerado
// (raras) caem de volta no próprio CNPJ como última tentativa.
async function buscarBasileia(cnpj8: string): Promise<number | null> {
  const conglomerado = await buscarConglomeradoPrudencial(cnpj8);
  const alvo = conglomerado || cnpj8;
  const trimestres = periodosTrimestrais();

  for (const am of trimestres.slice(0, 6)) {
    const rows = await fetchRelatorio(alvo, am, "5", 1);
    if (rows.length) {
      const v = razaoPorColuna(rows, "indice de basileia");
      if (v !== null) return v;
    }
  }
  for (const am of trimestres.slice(0, 3)) {
    const rows = await fetchRelatorioComFallbackTI(alvo, am, "5");
    if (rows.length) {
      const v = razaoPorColuna(rows, "indice de basileia");
      if (v !== null) return v;
    }
  }
  return null;
}

// Busca uma instituição financeira pelo nome no serviço "Instituições em
// Funcionamento" do BCB. Roda no servidor porque a API do BCB não libera
// CORS para chamadas diretas do navegador.
async function buscarInstituicaoPorNome(emissor: string): Promise<{ cnpj8: string; nome: string } | null> {
  const palavras = normalizar(emissor)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 2 && STOPWORDS_BCB.indexOf(p) === -1)
    .sort((a, b) => b.length - a.length);
  if (!palavras.length) return null;

  const nomeEmissorNorm = normalizar(emissor);

  async function tentarConjunto(termo: string): Promise<{ cnpj8: string; nome: string } | null> {
    for (const conjunto of BCB_INSTITUICOES_CONJUNTOS) {
      const filtro = encodeURIComponent(`contains(NOME_INSTITUICAO,'${termo.toUpperCase()}')`);
      const url = `${BCB_INSTITUICOES_BASE}${conjunto}?$filter=${filtro}&$format=json&$top=20`;
      try {
        const r = await fetch(url);
        if (!r.ok) continue;
        const d = await r.json();
        const lista: any[] = d.value || [];
        if (!lista.length) continue;
        const exato = lista.find((i) => {
          const nome = normalizar(i.NOME_INSTITUICAO || "");
          return nome.indexOf(nomeEmissorNorm) !== -1 || nomeEmissorNorm.indexOf(nome) !== -1;
        });
        if (exato) return { cnpj8: String(exato.CNPJ).padStart(8, "0"), nome: exato.NOME_INSTITUICAO };
        if (termo.length >= 4) {
          return { cnpj8: String(lista[0].CNPJ).padStart(8, "0"), nome: lista[0].NOME_INSTITUICAO };
        }
      } catch (_e) {
        // tenta o próximo conjunto
      }
    }
    return null;
  }

  for (const termo of palavras) {
    const achado = await tentarConjunto(termo);
    if (achado) return achado;
  }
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

    let body: any = {};
    try { body = await req.json(); } catch (_e) { body = {}; }

    const modo = body.modo || (body.cnpj8 ? "upsert" : "refresh_all");

    if (modo === "buscar_por_nome") {
      const nome = String(body.nome || "").trim();
      if (!nome) {
        return new Response(JSON.stringify({ error: "Parâmetro 'nome' é obrigatório." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const instituicao = await buscarInstituicaoPorNome(nome);
      if (!instituicao) {
        return new Response(JSON.stringify({ ok: true, encontrado: false }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const dados = await buscarDadosBCB(instituicao.cnpj8);
      if (!dados) {
        return new Response(JSON.stringify({
          ok: true,
          encontrado: true,
          cnpj8: instituicao.cnpj8,
          nome_instituicao: instituicao.nome,
          dados: null,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      let basileia = dados.basileia;
      if (basileia === null) basileia = await buscarBasileia(instituicao.cnpj8);

      const { error } = await admin.from("bcb_dados_financeiros").upsert({
        cnpj8: instituicao.cnpj8,
        nome_instituicao: instituicao.nome,
        tipo_instituicao: null,
        periodo: dados.periodo,
        caixa: dados.caixa,
        captacoes: dados.captacoes,
        lucro: dados.lucro,
        receita: dados.receita,
        indice_basileia: basileia,
        atualizado_em: new Date().toISOString(),
      });
      if (error) throw error;

      return new Response(JSON.stringify({
        ok: true,
        encontrado: true,
        cnpj8: instituicao.cnpj8,
        nome_instituicao: instituicao.nome,
        dados: { ...dados, basileia },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (modo === "upsert") {
      const cnpj8 = String(body.cnpj8 || "").replace(/\D/g, "").slice(0, 8);
      if (cnpj8.length !== 8) {
        return new Response(JSON.stringify({ error: "cnpj8 invalido" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const nome = String(body.nome_instituicao || "").slice(0, 200);
      const tipoInstituicao = body.tipo_instituicao ?? null;
      const dados = await buscarDadosBCB(cnpj8);
      if (!dados) {
        return new Response(JSON.stringify({ ok: false, motivo: "sem_dados" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      let basileia = dados.basileia;
      if (basileia === null) basileia = await buscarBasileia(cnpj8);

      const { error } = await admin.from("bcb_dados_financeiros").upsert({
        cnpj8,
        nome_instituicao: nome || cnpj8,
        tipo_instituicao: tipoInstituicao,
        periodo: dados.periodo,
        caixa: dados.caixa,
        captacoes: dados.captacoes,
        lucro: dados.lucro,
        receita: dados.receita,
        indice_basileia: basileia,
        atualizado_em: new Date().toISOString(),
      });
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true, dados: { ...dados, basileia } }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: existentes, error: errSel } = await admin
      .from("bcb_dados_financeiros")
      .select("cnpj8, nome_instituicao, tipo_instituicao");
    if (errSel) throw errSel;

    const resultados: any[] = [];
    for (const inst of existentes || []) {
      const dados = await buscarDadosBCB(inst.cnpj8);
      if (dados) {
        let basileia = dados.basileia;
        if (basileia === null) basileia = await buscarBasileia(inst.cnpj8);
        const { error } = await admin
          .from("bcb_dados_financeiros")
          .update({
            periodo: dados.periodo,
            caixa: dados.caixa,
            captacoes: dados.captacoes,
            lucro: dados.lucro,
            receita: dados.receita,
            indice_basileia: basileia,
            atualizado_em: new Date().toISOString(),
          })
          .eq("cnpj8", inst.cnpj8);
        resultados.push({ cnpj8: inst.cnpj8, ok: !error, periodo: dados.periodo, basileia });
      } else {
        resultados.push({ cnpj8: inst.cnpj8, ok: false, motivo: "sem_dados" });
      }
    }

    return new Response(
      JSON.stringify({ ok: true, total: (existentes || []).length, resultados }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message || e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
