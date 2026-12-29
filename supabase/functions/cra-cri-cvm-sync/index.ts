import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { unzipSync } from "npm:fflate@0.8.2";

// ── cra-cri-cvm-sync ────────────────────────────────────────────────────
// Ticker na renda fixa (aprovado em 29/12/2026). Sincroniza o informe
// mensal de CRA e CRI da CVM em dados abertos, gratuito e sem login,
// atualizado semanalmente na origem, e guarda cache compartilhado por
// ticker em cra_cri_cvm_cache: caracteristicas, rendimentos distribuidos
// e amortizacoes realizadas, separados, por unidade.
//
// Honestidade da fonte, conferida no teste de 29/12/2026 com o
// CRA024002S3: em emissao com varias series, a securitizadora as vezes
// informa o rendimento total da emissao numa serie so e zero nas outras,
// e o primeiro cupom pode nao aparecer em nenhum arquivo. Por isso:
// 1. rendimento informado por serie vale como esta;
// 2. se o fluxo de caixa da emissao mostra juros pagos no mes e alguma
//    serie com cupom esperado ficou zerada, o total da emissao e rateado
//    entre as series pelo peso estimado de cada cupom, marcado estimado;
// 3. cupom esperado pela agenda, ate o mes do informe mais recente, sem
//    nenhum registro de pagamento, entra estimado pela taxa do ativo,
//    marcado estimado.
// O total exibido e desde a emissao, nao desde a compra do cliente.
// Codigo do ativo: CRA tem 11 caracteres com prefixo CRA; CRI usa o
// codigo CETIP de 10 caracteres, comecando por digito, conferido no
// arquivo de 2026. A tela aceita os dois formatos.
// Sem promessa de tempo real nem de PU: a fonte e mensal.

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Somente usuario com sessao valida, agendamento interno com o segredo
// de cron ou chamada interna com a chave administrativa do projeto.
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

function num(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(String(v).replace(/\s/g, ""));
  return isNaN(n) ? 0 : n;
}

function semAcento(s: string): string {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Percentual no texto da taxa, no formato brasileiro: "12,157 %" vira 12.157.
function pctTaxa(texto: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(String(texto || ""));
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return isNaN(n) ? null : n;
}

// Taxa anual estimada so para peso de rateio e cupom estimado.
// CDI e IPCA entram por aproximacao de longo prazo, rotulada estimada.
function taxaAnualEstimada(texto: string): number | null {
  const t = semAcento(texto).toUpperCase();
  const p = pctTaxa(texto);
  if (p === null) return null;
  if (/CDI/.test(t)) {
    if (/CDI\s*\+/.test(t)) {
      // Spread acima de 8 pontos costuma ser prefixado informado com o
      // rotulo trocado na fonte, como no CRA024002S3 do teste.
      if (p > 8) return p / 100;
      return 1.1365 * (1 + p / 100) - 1;
    }
    return 0.1365 * (p / 100);
  }
  if (/IPCA/.test(t)) {
    if (/IPCA\s*\+/.test(t)) return 1.05 * (1 + p / 100) - 1;
    return 0.05 * (p / 100);
  }
  if (/SELIC/.test(t)) return 0.1375 * (p / 100 > 2 ? 1 : p / 100);
  return p / 100;
}

function periodosAno(periodicidade: string): number {
  const t = semAcento(periodicidade);
  if (/mensal/.test(t)) return 12;
  if (/trimestral/.test(t)) return 4;
  if (/semestral/.test(t)) return 2;
  if (/anual/.test(t)) return 1;
  return 0; // so no vencimento ou desconhecida
}

type Pagamento = { referencia: string; juros: number; amort: number; estimado: boolean };
type Ativo = {
  ticker: string;
  tipo: string;
  emissao: string;
  serie: string;
  classe: string;
  taxa: string;
  periodicidade: string;
  vencimento: string;
  situacao: string;
  quantidade: number;
  integralizado: number;
  valorCertificados: number;
  referencia: string;
  pagamentos: Map<string, Pagamento>;
};

// Datas esperadas de cupom, ancoradas no vencimento e andando para tras
// pela periodicidade, depois da emissao. Sem emissao conhecida, limita a
// dez anos de agenda para nao inventar passado infinito.
function datasEsperadas(vencimento: string, emissao: string, per: number): string[] {
  if (!per || !/^\d{4}-\d{2}-\d{2}$/.test(vencimento)) return [];
  const passo = 12 / per;
  const datas: string[] = [];
  let [a, m, d] = vencimento.split("-").map(Number);
  const limite = /^\d{4}-\d{2}-\d{2}$/.test(emissao)
    ? emissao
    : String(a - 10) + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  for (let i = 0; i < 240; i++) {
    const iso = String(a) + "-" + String(m).padStart(2, "0") + "-" + String(Math.min(d, 28)).padStart(2, "0");
    if (iso <= limite) break;
    datas.push(iso);
    m -= passo;
    while (m <= 0) { m += 12; a -= 1; }
  }
  return datas.reverse();
}

// Le so as colunas pedidas, linha a linha, sem montar objeto por linha:
// os arquivos de CRI sao grandes e a funcao tem limite de memoria.
function lerCsv(buf: Uint8Array, colunas: string[]): string[][] {
  const texto = new TextDecoder("iso-8859-1").decode(buf);
  const linhas = texto.split(/\r?\n/);
  if (!linhas.length) return [];
  const header = linhas[0].split(";");
  const idx = colunas.map((c) => header.indexOf(c));
  const saida: string[][] = [];
  for (let i = 1; i < linhas.length; i++) {
    if (!linhas[i]) continue;
    const cols = linhas[i].split(";");
    if (cols.length < header.length) continue;
    saida.push(idx.map((j) => j >= 0 ? cols[j] : ""));
  }
  return saida;
}

// Fluxo de caixa: soma as colunas de juros e amortizacao por classe.
function lerFluxo(buf: Uint8Array): { cod: string; ref: string; versao: number; juros: number; amort: number }[] {
  const texto = new TextDecoder("iso-8859-1").decode(buf);
  const linhas = texto.split(/\r?\n/);
  if (!linhas.length) return [];
  const header = linhas[0].split(";");
  const iCod = header.indexOf("Codigo_Identificacao_Certificado");
  const iRef = header.indexOf("Data_Referencia");
  const iVer = header.indexOf("Versao");
  const iJuros: number[] = [], iAmort: number[] = [];
  header.forEach((h, j) => {
    if (/^Pagamentos_Classe_.*_Juros$/.test(h)) iJuros.push(j);
    if (/^Pagamentos_Classe_.*_Amortizacao_Principal$/.test(h)) iAmort.push(j);
  });
  const saida: { cod: string; ref: string; versao: number; juros: number; amort: number }[] = [];
  for (let i = 1; i < linhas.length; i++) {
    if (!linhas[i]) continue;
    const cols = linhas[i].split(";");
    if (cols.length < header.length) continue;
    let juros = 0, amort = 0;
    for (const j of iJuros) juros += num(cols[j]);
    for (const j of iAmort) amort += num(cols[j]);
    saida.push({ cod: cols[iCod] || "", ref: (cols[iRef] || "").slice(0, 7), versao: num(cols[iVer]), juros, amort });
  }
  return saida;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await autorizado(req))) {
    return new Response(JSON.stringify({ error: "Entre na sua conta para usar este recurso." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    // Uma chamada por tipo: CRA e CRI juntos estouram o limite da funcao.
    // O agendamento semanal chama os dois, um de cada vez.
    let tipoPedido = "", anoPedido = 0;
    try {
      const corpo = await req.json();
      tipoPedido = String(corpo?.tipo || "").toLowerCase();
      anoPedido = Number(corpo?.ano) || 0;
    } catch { tipoPedido = ""; }
    const tipos = tipoPedido === "cri" ? ["cri"] : ["cra"];
    const anoAtual = new Date().getUTCFullYear();
    // CRI e grande demais para uma chamada so: o agendamento chama um ano
    // por vez e o resultado e mesclado com o cache existente.
    const anos: number[] = [];
    if (anoPedido >= anoAtual - 4 && anoPedido <= anoAtual) anos.push(anoPedido);
    else for (let a = anoAtual - 4; a <= anoAtual; a++) anos.push(a);

    const ativos = new Map<string, Ativo>();
    const geral = new Map<string, { emissora: string; nome: string; numero: string; emissao: string; referencia: string }>();
    const fluxo = new Map<string, { juros: number; amort: number }>();
    const seriesMes = new Map<string, Set<string>>();
    const anosProcessados: string[] = [];

    for (const tipo of tipos) {
      for (const ano of anos) {
        const url = "https://dados.cvm.gov.br/dados/SECURIT/DOC/INF_MENSAL_" + tipo.toUpperCase() +
          "/DADOS/inf_mensal_" + tipo + "_" + ano + ".zip";
        const resp = await fetch(url);
        if (!resp.ok) continue;
        const buf = new Uint8Array(await resp.arrayBuffer());
        let processou = false;

        // Um arquivo de cada vez, para nao segurar todos na memoria.
        for (const categoria of ["geral", "fluxo_caixa", "classe"]) {
          const arquivos = unzipSync(buf, {
            filter: (f) => f.name.includes("_" + categoria + "_"),
          });
          for (const nomeArq of Object.keys(arquivos)) {
            processou = true;
            if (categoria === "geral") {
              const linhas = lerCsv(arquivos[nomeArq], [
                "Codigo_Identificacao_Certificado", "Data_Referencia",
                "Companhia_Emissora", "Nome_Emissao", "Numero_Emissao", "Data_Emissao",
              ]);
              for (const r of linhas) {
                const cod = r[0] || "";
                const ref = (r[1] || "").slice(0, 10);
                if (!cod || !ref) continue;
                const atual = geral.get(cod);
                if (atual && atual.referencia >= ref) continue;
                geral.set(cod, {
                  emissora: r[2] || "", nome: r[3] || "", numero: r[4] || "",
                  emissao: (r[5] || "").slice(0, 10), referencia: ref,
                });
              }
            } else if (categoria === "fluxo_caixa") {
              const melhor = new Map<string, { versao: number; juros: number; amort: number }>();
              for (const r of lerFluxo(arquivos[nomeArq])) {
                if (!r.cod || !r.ref) continue;
                const chave = r.cod + "|" + r.ref;
                const atual = melhor.get(chave);
                if (!atual || r.versao >= atual.versao) melhor.set(chave, r);
              }
              for (const [chave, v] of melhor) fluxo.set(chave, { juros: v.juros, amort: v.amort });
            } else {
              const linhas = lerCsv(arquivos[nomeArq], [
                "Codigo_CETIP", "Data_Referencia", "Versao",
                "Codigo_Identificacao_Certificado", "Quantidade_Certificados",
                "Rendimentos", "Amortizacoes", "Numero_Serie", "Classe",
                "Taxa_Juros", "Pagamento_Periodicidade", "Data_Vencimento",
                "Situacao", "Valor_Total_Integralizado", "Valor_Certificados", "Total_Integralizado",
              ]);
              const melhor = new Map<string, string[]>();
              for (const r of linhas) {
                const ticker = String(r[0] || "").trim().toUpperCase();
                const ref = (r[1] || "").slice(0, 7);
                if (!/^([A-Z]{3}[A-Z0-9]{8}|[0-9][A-Z0-9]{9})$/.test(ticker) || !ref) continue;
                const chave = ticker + "|" + ref;
                const atual = melhor.get(chave);
                if (!atual || num(r[2]) >= num(atual[2])) melhor.set(chave, r);
              }
              for (const r of melhor.values()) {
                const ticker = String(r[0]).trim().toUpperCase();
                const refMes = (r[1] || "").slice(0, 7);
                const emissao = r[3] || "";
                let a = ativos.get(ticker);
                if (!a) {
                  a = {
                    ticker, tipo: tipo.toUpperCase(), emissao,
                    serie: "", classe: "", taxa: "", periodicidade: "",
                    vencimento: "", situacao: "", quantidade: 0,
                    integralizado: 0, valorCertificados: 0, referencia: "",
                    pagamentos: new Map(),
                  };
                  ativos.set(ticker, a);
                }
                const qtd = num(r[4]);
                const rend = num(r[5]);
                const amort = num(r[6]);
                if (rend !== 0 || amort !== 0) {
                  const base = qtd > 0 ? qtd : (a.quantidade > 0 ? a.quantidade : 1);
                  a.pagamentos.set(refMes, {
                    referencia: refMes,
                    juros: rend / base,
                    amort: amort / base,
                    estimado: false,
                  });
                }
                const chaveSerie = emissao + "|" + refMes;
                if (!seriesMes.has(chaveSerie)) seriesMes.set(chaveSerie, new Set());
                seriesMes.get(chaveSerie)!.add(ticker);
                if ((r[1] || "") >= a.referencia) {
                  a.referencia = (r[1] || "").slice(0, 10);
                  a.emissao = emissao || a.emissao;
                  a.serie = r[7] || a.serie;
                  a.classe = r[8] || a.classe;
                  a.taxa = r[9] || a.taxa;
                  a.periodicidade = r[10] || a.periodicidade;
                  a.vencimento = (r[11] || "").slice(0, 10) || a.vencimento;
                  a.situacao = r[12] || a.situacao;
                  if (qtd > 0) a.quantidade = qtd;
                  a.integralizado = num(r[13]) || num(r[15]) || a.integralizado;
                  a.valorCertificados = num(r[14]) || a.valorCertificados;
                }
              }
            }
          }
        }
        if (processou) anosProcessados.push(tipo + " " + ano);
      }
    }

    if (!ativos.size) throw new Error("Nenhum ativo processado dos arquivos da CVM.");

    // Rateio do fluxo da emissao quando a serie ficou zerada no informe.
    for (const [chave, f] of fluxo) {
      if (f.juros <= 0 && f.amort <= 0) continue;
      const [emissao, refMes] = chave.split("|");
      const tickers = Array.from(seriesMes.get(chave) || []);
      if (!tickers.length) continue;
      const series = tickers.map((t) => ativos.get(t)!).filter(Boolean);
      const esperado = (a: Ativo) => {
        const per = periodosAno(a.periodicidade);
        if (!per) return refMes === a.vencimento.slice(0, 7);
        const g = geral.get(a.emissao);
        return datasEsperadas(a.vencimento, g ? g.emissao : "", per)
          .some((d) => d.slice(0, 7) === refMes);
      };
      const pesoJuros = (a: Ativo) => {
        const taxa = taxaAnualEstimada(a.taxa);
        const per = periodosAno(a.periodicidade) || 1;
        const fator = taxa === null ? 0.06 : Math.pow(1 + taxa, 1 / per) - 1;
        return Math.max(a.integralizado, 0) * Math.max(fator, 0.001);
      };

      if (f.juros > 0) {
        const comCupom = series.filter(esperado);
        const zeradas = comCupom.filter((a) => !(a.pagamentos.get(refMes)?.juros > 0));
        if (comCupom.length && zeradas.length) {
          const pesos = comCupom.map(pesoJuros);
          const somaPesos = pesos.reduce((s, v) => s + v, 0);
          if (somaPesos > 0) {
            comCupom.forEach((a, i) => {
              const totalSerie = f.juros * pesos[i] / somaPesos;
              const qtd = a.quantidade > 0 ? a.quantidade : 1;
              const atual = a.pagamentos.get(refMes);
              a.pagamentos.set(refMes, {
                referencia: refMes,
                juros: totalSerie / qtd,
                amort: atual ? atual.amort : 0,
                estimado: comCupom.length > 1,
              });
            });
          }
        }
      }
      if (f.amort > 0) {
        const reportado = series.reduce((s, a) => s + (a.pagamentos.get(refMes)?.amort || 0) * (a.quantidade || 0), 0);
        if (reportado <= 0) {
          const somaInt = series.reduce((s, a) => s + Math.max(a.integralizado, 0), 0);
          if (somaInt > 0) {
            for (const a of series) {
              const qtd = a.quantidade > 0 ? a.quantidade : 1;
              const atual = a.pagamentos.get(refMes);
              a.pagamentos.set(refMes, {
                referencia: refMes,
                juros: atual ? atual.juros : 0,
                amort: (f.amort * Math.max(a.integralizado, 0) / somaInt) / qtd,
                estimado: series.length > 1 || !!(atual && atual.estimado),
              });
            }
          }
        }
      }
    }

    const hoje = new Date().toISOString().slice(0, 10);
    const agora = new Date().toISOString();
    let estimados = 0;
    const registros = Array.from(ativos.values()).map((a) => {
      const g = geral.get(a.emissao);
      const emissaoData = g ? g.emissao : "";
      const per = periodosAno(a.periodicidade);
      const taxa = taxaAnualEstimada(a.taxa);
      const nominal = a.quantidade > 0 && a.integralizado > 0
        ? a.integralizado / a.quantidade
        : 1000;
      const agenda = datasEsperadas(a.vencimento, emissaoData, per);
      const ultimoMesInforme = a.referencia.slice(0, 7);

      // Cupom esperado sem nenhum registro ate o informe mais recente:
      // estima pela taxa, marcado estimado, sem inventar amortizacao.
      if (per && taxa !== null) {
        const cupom = nominal * (Math.pow(1 + taxa, 1 / per) - 1);
        for (const data of agenda) {
          const mes = data.slice(0, 7);
          if (mes > ultimoMesInforme) break;
          if (anoPedido && Number(mes.slice(0, 4)) !== anoPedido) continue;
          const atual = a.pagamentos.get(mes);
          if (!atual || !(atual.juros > 0)) {
            a.pagamentos.set(mes, {
              referencia: mes,
              juros: cupom,
              amort: atual ? atual.amort : 0,
              estimado: true,
            });
          }
        }
      }

      const pagamentos = Array.from(a.pagamentos.values())
        .filter((p) => p.juros !== 0 || p.amort !== 0)
        .sort((x, y) => x.referencia < y.referencia ? -1 : 1)
        .map((p) => ({
          referencia: p.referencia,
          juros_unidade: Math.round(p.juros * 10000) / 10000,
          amort_unidade: Math.round(p.amort * 10000) / 10000,
          estimado: p.estimado,
        }));
      const jurosTotal = pagamentos.reduce((s, p) => s + p.juros_unidade, 0);
      const amortTotal = pagamentos.reduce((s, p) => s + p.amort_unidade, 0);
      const estimado = pagamentos.some((p) => p.estimado);
      if (estimado) estimados++;
      const proximo = agenda.find((d) => d > hoje) ||
        (!per && a.vencimento > hoje ? a.vencimento : null);

      return {
        ticker: a.ticker,
        tipo: a.tipo,
        emissora: g ? g.emissora : null,
        nome_emissao: g ? g.nome : null,
        numero_emissao: g ? g.numero : null,
        serie: a.serie || null,
        classe: a.classe || null,
        taxa_texto: a.taxa || null,
        periodicidade: a.periodicidade || null,
        data_emissao: emissaoData || null,
        vencimento: a.vencimento || null,
        quantidade_certificados: a.quantidade || null,
        valor_integralizado: a.integralizado || null,
        valor_certificados: a.valorCertificados || null,
        situacao: a.situacao || null,
        juros_pagos_unidade: Math.round(jurosTotal * 10000) / 10000,
        amortizacao_paga_unidade: Math.round(amortTotal * 10000) / 10000,
        juros_estimado: estimado,
        pagamentos,
        proximo_pagamento: proximo,
        referencia: a.referencia || null,
        atualizado_em: agora,
      };
    });

    // Mescla com o cache existente: pagamentos de outros anos ficam,
    // caracteristica mais recente vence, total recalculado da uniao.
    if (anoPedido) {
      const porTicker = new Map(registros.map((r) => [r.ticker, r]));
      const tickers = Array.from(porTicker.keys());
      for (let i = 0; i < tickers.length; i += 200) {
        const { data: existentes } = await admin
          .from("cra_cri_cvm_cache")
          .select("*")
          .in("ticker", tickers.slice(i, i + 200));
        for (const ex of existentes || []) {
          const novo = porTicker.get(ex.ticker);
          if (!novo) continue;
          const mapa = new Map<string, any>();
          for (const pg of (ex.pagamentos || [])) mapa.set(pg.referencia, pg);
          for (const pg of novo.pagamentos) mapa.set(pg.referencia, pg);
          novo.pagamentos = Array.from(mapa.values())
            .sort((x: any, y: any) => x.referencia < y.referencia ? -1 : 1);
          novo.juros_pagos_unidade = Math.round(novo.pagamentos.reduce((sm: number, pg: any) => sm + Number(pg.juros_unidade || 0), 0) * 10000) / 10000;
          novo.amortizacao_paga_unidade = Math.round(novo.pagamentos.reduce((sm: number, pg: any) => sm + Number(pg.amort_unidade || 0), 0) * 10000) / 10000;
          novo.juros_estimado = novo.pagamentos.some((pg: any) => pg.estimado);
          if (ex.referencia && (!novo.referencia || ex.referencia > novo.referencia)) {
            for (const campo of ["emissora", "nome_emissao", "numero_emissao", "serie", "classe", "taxa_texto", "periodicidade", "data_emissao", "vencimento", "quantidade_certificados", "valor_integralizado", "valor_certificados", "situacao", "proximo_pagamento", "referencia"] as const) {
              (novo as any)[campo] = ex[campo];
            }
          }
        }
      }
    }

    const LOTE = 200;
    let sincronizados = 0;
    for (let i = 0; i < registros.length; i += LOTE) {
      const lote = registros.slice(i, i + LOTE);
      const { error } = await admin.from("cra_cri_cvm_cache").upsert(lote, { onConflict: "ticker" });
      if (error) throw error;
      sincronizados += lote.length;
    }

    return new Response(JSON.stringify({
      ok: true,
      anosProcessados,
      tickers: registros.length,
      comJurosEstimado: estimados,
      sincronizados,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message || e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
