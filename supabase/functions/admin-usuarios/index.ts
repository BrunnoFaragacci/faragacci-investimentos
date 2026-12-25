import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// admin-usuarios: administracao de contas do Faragacci Investimentos.
// Somente master, conferido no servidor a cada chamada. A chave
// administrativa fica so aqui, nunca no navegador, em log ou em resposta,
// fora a senha temporaria gerada, devolvida uma unica vez a quem criou.
// Acoes: criar (convite ou senha temporaria), desativar, reativar e
// redefinir senha por link enviado ao e-mail da pessoa.

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://brunnofaragacci.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SITE = "https://brunnofaragacci.github.io/faragacci-investimentos/";
const CHAVES = [
  "ver_clientes", "editar_clientes", "consolidacao", "disparo_whatsapp",
  "email_massa", "analises_ferramentas", "carteira_recomendada",
  "excluir_lixeira", "gerenciar_usuarios",
];

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function permissoesConjunto(conjunto: string): Record<string, boolean> {
  const base: Record<string, boolean> = {};
  for (const k of CHAVES) base[k] = false;
  if (conjunto === "master") {
    for (const k of CHAVES) base[k] = true;
  } else if (conjunto === "operacional") {
    for (const k of ["ver_clientes", "editar_clientes", "consolidacao",
      "disparo_whatsapp", "email_massa", "analises_ferramentas"]) base[k] = true;
  } else {
    base["ver_clientes"] = true;
    base["analises_ferramentas"] = true;
  }
  return base;
}

function normalizar(entrada: unknown, conjunto: string): Record<string, boolean> {
  const saida = permissoesConjunto(conjunto);
  if (entrada && typeof entrada === "object") {
    const obj = entrada as Record<string, unknown>;
    for (const k of CHAVES) {
      if (typeof obj[k] === "boolean") saida[k] = obj[k] as boolean;
    }
  }
  if (saida["editar_clientes"]) saida["ver_clientes"] = true;
  return saida;
}

function conjuntoDas(permissoes: Record<string, boolean>): string {
  for (const nome of ["master", "operacional", "leitura"]) {
    const modelo = permissoesConjunto(nome);
    if (CHAVES.every((k) => permissoes[k] === modelo[k])) return nome;
  }
  return "personalizado";
}

function gerarSenhaTemporaria(): string {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  let senha = "";
  for (const b of bytes) senha += alfabeto[b % alfabeto.length];
  return senha + "!7";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Metodo nao permitido." }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const autorizacao = req.headers.get("authorization") || "";

  // Quem chama precisa estar logado e ser master, conferido no banco.
  const quemRes = await fetch(url + "/auth/v1/user", {
    headers: { authorization: autorizacao, apikey: anon },
  });
  if (!quemRes.ok) return json({ error: "Faca login para continuar." }, 401);
  const quem = await quemRes.json();

  const masterRes = await fetch(url + "/rest/v1/rpc/is_master", {
    method: "POST",
    headers: { authorization: autorizacao, apikey: anon, "content-type": "application/json" },
    body: "{}",
  });
  if (!masterRes.ok || (await masterRes.json()) !== true) {
    return json({ error: "Apenas usuarios master podem administrar contas." }, 403);
  }

  const cabServico = {
    apikey: servico,
    authorization: "Bearer " + servico,
    "content-type": "application/json",
  };

  async function auditar(acao: string, alvoId: string | null, alvoEmail: string, detalhes: unknown) {
    await fetch(url + "/rest/v1/auditoria_usuarios", {
      method: "POST",
      headers: { ...cabServico, Prefer: "return=minimal" },
      body: JSON.stringify({
        ator_id: quem.id, ator_email: quem.email,
        alvo_id: alvoId, alvo_email: alvoEmail, acao, detalhes,
      }),
    });
  }

  async function perfilPorId(id: string) {
    const r = await fetch(
      url + "/rest/v1/profiles?id=eq." + encodeURIComponent(id) + "&select=*",
      { headers: cabServico },
    );
    if (!r.ok) return null;
    const lista = await r.json();
    return Array.isArray(lista) && lista.length ? lista[0] : null;
  }

  async function perfilPorEmail(email: string) {
    const r = await fetch(
      url + "/rest/v1/profiles?email=ilike." + encodeURIComponent(email) + "&select=*",
      { headers: cabServico },
    );
    if (!r.ok) return null;
    const lista = await r.json();
    return Array.isArray(lista) && lista.length ? lista[0] : null;
  }

  async function mastersAtivos(): Promise<number> {
    const r = await fetch(url + "/rest/v1/profiles?ativo=eq.true&select=permissoes", {
      headers: cabServico,
    });
    if (!r.ok) return 99;
    const lista = await r.json();
    return (lista || []).filter((p: any) => p.permissoes && p.permissoes.gerenciar_usuarios).length;
  }

  let corpo: any;
  try {
    corpo = await req.json();
  } catch {
    return json({ error: "Pedido invalido." }, 400);
  }
  const acao = String(corpo?.acao || "");

  try {
    if (acao === "criar") {
      const nome = String(corpo?.nome || "").trim().slice(0, 120);
      const email = String(corpo?.email || "").trim().toLowerCase();
      const conjunto = ["leitura", "operacional", "master"].includes(corpo?.conjunto)
        ? corpo.conjunto : "operacional";
      const forma = corpo?.forma === "senha" ? "senha" : "convite";
      if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return json({ error: "Preencha o nome e um e-mail valido." }, 400);
      }
      if (await perfilPorEmail(email)) {
        return json({ error: "Ja existe um usuario com esse e-mail." }, 409);
      }
      const permissoes = normalizar(corpo?.permissoes, conjunto);
      const conjuntoFinal = conjuntoDas(permissoes);
      const metadados: Record<string, unknown> = {
        nome, conjunto: conjuntoFinal, permissoes,
        convite_pendente: forma === "convite",
        troca_senha_obrigatoria: forma === "senha",
      };

      let novoId: string | null = null;
      let senhaTemporaria: string | null = null;
      if (forma === "convite") {
        const r = await fetch(
          url + "/auth/v1/invite?redirect_to=" + encodeURIComponent(SITE),
          {
            method: "POST",
            headers: cabServico,
            body: JSON.stringify({ email, data: metadados }),
          },
        );
        const dados = await r.json().catch(() => ({}));
        if (!r.ok) {
          return json({
            error: "Nao foi possivel enviar o convite. Confira o e-mail e, se persistir, " +
              "use a senha temporaria ou configure um servidor de e-mail proprio no Supabase.",
          }, 502);
        }
        novoId = dados?.id || null;
      } else {
        senhaTemporaria = gerarSenhaTemporaria();
        const r = await fetch(url + "/auth/v1/admin/users", {
          method: "POST",
          headers: cabServico,
          body: JSON.stringify({
            email, password: senhaTemporaria, email_confirm: true,
            user_metadata: metadados,
          }),
        });
        const dados = await r.json().catch(() => ({}));
        if (!r.ok) {
          return json({ error: "Nao foi possivel criar o usuario. Confira o e-mail e tente de novo." }, 502);
        }
        novoId = dados?.id || null;
      }

      // O gatilho de novo usuario ja grava o perfil a partir dos metadados.
      // Esta gravacao confirma permissoes e flags mesmo se algo divergir.
      if (novoId) {
        await fetch(url + "/rest/v1/profiles?id=eq." + encodeURIComponent(novoId), {
          method: "PATCH",
          headers: { ...cabServico, Prefer: "return=minimal" },
          body: JSON.stringify({
            nome, permissoes, conjunto: conjuntoFinal,
            role: permissoes.gerenciar_usuarios ? "master" : "comum",
            ativo: true,
            convite_pendente: forma === "convite",
            troca_senha_obrigatoria: forma === "senha",
            troca_senha_solicitada_em: forma === "senha" ? new Date().toISOString() : null,
          }),
        });
      }
      await auditar("usuario_criado", novoId, email, { conjunto: conjuntoFinal, forma });
      return json({
        ok: true, id: novoId, email, conjunto: conjuntoFinal,
        ...(senhaTemporaria ? { senha_temporaria: senhaTemporaria } : {}),
      });
    }

    if (acao === "desativar" || acao === "reativar" || acao === "redefinir_senha") {
      const alvoId = String(corpo?.alvo_id || "");
      if (!alvoId) return json({ error: "Usuario nao informado." }, 400);
      if (alvoId === quem.id && acao !== "redefinir_senha") {
        return json({ error: "Voce nao pode desativar a propria conta." }, 400);
      }
      const alvo = await perfilPorId(alvoId);
      if (!alvo) return json({ error: "Usuario nao encontrado." }, 404);

      if (acao === "redefinir_senha") {
        const r = await fetch(
          url + "/auth/v1/recover?redirect_to=" + encodeURIComponent(SITE),
          {
            method: "POST",
            headers: { apikey: anon, "content-type": "application/json" },
            body: JSON.stringify({ email: alvo.email }),
          },
        );
        if (!r.ok) {
          return json({
            error: "Nao foi possivel enviar o link de redefinicao. " +
              "Se persistir, configure um servidor de e-mail proprio no Supabase.",
          }, 502);
        }
        await auditar("senha_redefinicao_solicitada", alvo.id, alvo.email, {});
        return json({ ok: true });
      }

      const desativar = acao === "desativar";
      if (desativar && alvo.ativo && alvo.permissoes?.gerenciar_usuarios) {
        if ((await mastersAtivos()) <= 1) {
          return json({
            error: "Este e o ultimo master ativo e nao pode ser desativado. Crie outro master antes.",
          }, 400);
        }
      }
      // Perfil primeiro: as permissoes caem na hora, mesmo com sessao aberta.
      const rp = await fetch(url + "/rest/v1/profiles?id=eq." + encodeURIComponent(alvoId), {
        method: "PATCH",
        headers: { ...cabServico, Prefer: "return=minimal" },
        body: JSON.stringify({ ativo: !desativar, updated_at: new Date().toISOString() }),
      });
      if (!rp.ok) return json({ error: "Nao foi possivel atualizar o usuario." }, 502);
      // Depois o bloqueio no login: desativado nao entra nem renova sessao.
      const rb = await fetch(url + "/auth/v1/admin/users/" + encodeURIComponent(alvoId), {
        method: "PUT",
        headers: cabServico,
        body: JSON.stringify({ ban_duration: desativar ? "876000h" : "none" }),
      });
      if (!rb.ok) {
        await fetch(url + "/rest/v1/profiles?id=eq." + encodeURIComponent(alvoId), {
          method: "PATCH",
          headers: { ...cabServico, Prefer: "return=minimal" },
          body: JSON.stringify({ ativo: desativar, updated_at: new Date().toISOString() }),
        });
        return json({ error: "Nao foi possivel concluir. Nada foi alterado." }, 502);
      }
      await auditar(desativar ? "usuario_desativado" : "usuario_reativado", alvo.id, alvo.email, {});
      return json({ ok: true });
    }

    return json({ error: "Acao desconhecida." }, 400);
  } catch (_e) {
    return json({ error: "Erro interno ao administrar usuarios. Tente de novo." }, 500);
  }
});
