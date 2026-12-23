// Fase 2B: conferência exata de origem + caminho (antes era prefixo de URL,
// que aceitaria por exemplo whatsapp.html.evil ou parâmetros disfarçados)
function paginaAutorizada(url) {
  try {
    const u = new URL(url);
    return u.origin === 'https://brunnofaragacci.github.io' &&
      u.pathname === '/faragacci-investimentos/whatsapp.html';
  } catch (e) { return false; }
}
// Extensão estável 2.0.0 (aprovada em 23/12/2026): protocolo congelado,
// separado da versão. A tela negocia capacidades em vez de comparar versão,
// para recurso novo entrar só pelo site, sem atualização manual.
const TIPOS_ARQUIVO = /^data:(image\/(png|jpeg|webp|gif)|application\/pdf|video\/(mp4|quicktime)|audio\/(mpeg|ogg|mp4|x-m4a)|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document));base64,/;
const TETO_ARQUIVO = 27000000;
const TETO_PEDIDO = 81000000;
function arquivoValido(a) {
  return !!a && typeof a.nome === 'string' && a.nome.length <= 200 &&
    !/[\\/]/.test(a.nome) && typeof a.dados === 'string' && a.dados.length <= TETO_ARQUIVO &&
    TIPOS_ARQUIVO.test(a.dados);
}
function mensagemValida(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.tipo === 'texto') return typeof m.texto === 'string' && m.texto.length > 0 && m.texto.length <= 10000;
  if (m.tipo === 'arquivo') return arquivoValido(m.arquivo) &&
    (m.legenda === undefined || (typeof m.legenda === 'string' && m.legenda.length <= 1024));
  return false;
}
function tamanhoPedido(p) {
  let total = 0;
  const somar = (a) => { total += (a && a.dados && a.dados.length) || 0; };
  if (Array.isArray(p.mensagens)) p.mensagens.forEach((m) => { if (m && m.tipo === 'arquivo') somar(m.arquivo); });
  if (Array.isArray(p.arquivos)) p.arquivos.forEach(somar);
  return total;
}
function faixa(v, min, max) { return v === undefined || (typeof v === 'number' && isFinite(v) && v >= min && v <= max); }
// número internacional (2.0.2): só dígitos com código do país, de 9 a 15.
// Brasileiro continua 55 seguido de DDD e número, 12 ou 13 dígitos.
function telefoneValido(t) {
  if (typeof t !== 'string' || !/^[1-9]\d{8,14}$/.test(t)) return false;
  if (t.indexOf('55') === 0) return t.length === 12 || t.length === 13;
  return true;
}
function pedidoValido(p) {
  if (!p || (p.tipo !== 'presente' && p.tipo !== 'enviar' && p.tipo !== 'verificar')) return false;
  if (p.tipo === 'presente' || p.tipo === 'verificar') return true;
  if (!telefoneValido(p.telefone)) return false;
  if (!faixa(p.pausa, 0, 30) || !faixa(p.espera, 0, 120)) return false;
  if (tamanhoPedido(p) > TETO_PEDIDO) return false;
  // formato da sequência: lista ordenada de mensagens
  if (Array.isArray(p.mensagens)) {
    return p.mensagens.length >= 1 && p.mensagens.length <= 16 && p.mensagens.every(mensagemValida);
  }
  // formato antigo, aceito durante a transição: texto vira legenda do primeiro arquivo
  if (typeof p.texto !== 'string' || p.texto.length > 10000) return false;
  if (!Array.isArray(p.arquivos) || p.arquivos.length > 10) return false;
  return p.arquivos.every(arquivoValido);
}
const CAPACIDADES = ['texto', 'imagem', 'pdf', 'video', 'audio', 'gif', 'planilha', 'documento', 'legenda', 'sequencia', 'verificar', 'envio-robusto', 'internacional'];
let enviandoAgora = false;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

chrome.runtime.onMessage.addListener((pedido, remetente, responder) => {
  if (!paginaAutorizada(remetente.url)) return;
  if (!pedidoValido(pedido)) {
    responder({ ok: false, codigo: 'pedido-invalido', erro: 'Pedido fora do formato aceito pela extensão.' });
    return;
  }
  if (pedido.tipo === 'presente') {
    responder({
      ok: true,
      versao: chrome.runtime.getManifest().version,
      protocolo: 1,
      capacidades: CAPACIDADES,
      limites: { texto: 10000, legenda: 1024, mensagens: 16, pausaMaxima: 30, esperaMaxima: 120 }
    });
    return;
  }
  // trava de um envio por vez: pedido concorrente é recusado com erro claro
  if (enviandoAgora) {
    responder({ ok: false, codigo: 'ocupado', erro: 'Já existe um envio em andamento. Aguarde ele terminar.' });
    return;
  }
  enviandoAgora = true;
  // impede que o Chrome suspenda a extensão no meio de um envio
  const ativo = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  const trabalho = pedido.tipo === 'verificar' ? verificar() : enviar(pedido);
  trabalho
    .catch((e) => ({ ok: false, codigo: 'falha-interna', erro: String((e && e.message) || e) }))
    .then((r) => { clearInterval(ativo); enviandoAgora = false; responder(r); });
  return true;
});

// diagnóstico sem conteúdo: só confere se os elementos do WhatsApp Web
// estão legíveis, sem ler nenhuma conversa
async function verificar() {
  const aba = await abrir('https://web.whatsapp.com/');
  const [r] = await chrome.scripting.executeScript({
    target: { tabId: aba }, world: 'MAIN',
    func: () => ({
      lista: !!document.querySelector('#side'),
      conversa: !!document.querySelector('#main footer div[contenteditable="true"]'),
      aplicativo: !!document.querySelector('#app')
    })
  });
  const el = (r && r.result) || {};
  const legivel = !!(el.lista || el.conversa);
  return {
    ok: true, legivel: legivel, elementos: el,
    codigo: legivel ? 'whatsapp-legivel' : 'whatsapp-nao-legivel',
    erro: legivel ? '' : 'O WhatsApp Web não mostrou os elementos esperados. Confirme se ele está conectado.'
  };
}

// formato antigo: o texto vira a legenda do primeiro arquivo, como antes
function converterAntigo(p) {
  const arquivos = p.arquivos || [];
  if (!arquivos.length) return p.texto ? [{ tipo: 'texto', texto: p.texto }] : [];
  return arquivos.map((a, i) => ({ tipo: 'arquivo', arquivo: a, legenda: i === 0 ? (p.texto || '') : '' }));
}

async function enviar(p) {
  if (!telefoneValido(p.telefone)) return { ok: false, semConta: true, codigo: 'numero-invalido', erro: 'Número de celular inválido.' };
  await dormir(Math.min(Math.max(p.espera || 0, 0), 120) * 1000);
  const mensagens = Array.isArray(p.mensagens) ? p.mensagens : converterAntigo(p);
  const pausa = faixa(p.pausa, 0, 30) && p.pausa !== undefined ? p.pausa : 4;
  const url = 'https://web.whatsapp.com/send?phone=' + p.telefone;
  const aba = await abrir(url);
  const [r] = await chrome.scripting.executeScript({ target: { tabId: aba }, world: 'MAIN', func: enviarNaPagina, args: [mensagens, pausa] });
  return (r && r.result) || { ok: false, codigo: 'sem-resposta', erro: 'O WhatsApp Web não respondeu.' };
}

// reaproveita a aba do WhatsApp, porque o WhatsApp Web só funciona em uma por vez
async function abrir(url) {
  const abas = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
  let id = abas.length ? abas[0].id : null;
  if (id === null) id = (await chrome.windows.create({ url: 'about:blank', focused: true })).tabs[0].id;
  await new Promise((ok, falha) => {
    let iniciou = false;
    const prazo = setTimeout(() => { chrome.tabs.onUpdated.removeListener(ouvir); falha(new Error('O WhatsApp Web demorou a carregar.')); }, 60000);
    function ouvir(aba, mudou) {
      if (aba !== id) return;
      if (mudou.status === 'loading') iniciou = true;
      if (mudou.status === 'complete' && iniciou) { clearTimeout(prazo); chrome.tabs.onUpdated.removeListener(ouvir); ok(); }
    }
    chrome.tabs.onUpdated.addListener(ouvir);
    // o WhatsApp só monta a tela da imagem com a janela à vista
    chrome.tabs.update(id, { url: url, active: true }).then((t) => chrome.windows.update(t.windowId, { focused: true })).catch(falha);
  });
  return id;
}

// executada dentro da página do WhatsApp Web: precisa ser autossuficiente
async function enviarNaPagina(mensagens, pausa) {
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  async function esperar(condicao, segundos) {
    const fim = Date.now() + segundos * 1000;
    while (Date.now() < fim) { const v = condicao(); if (v) return v; await dormir(400); }
    return null;
  }
  const caixa = () => document.querySelector('#main footer div[contenteditable="true"]');
  const invalido = () => Array.from(document.querySelectorAll('div[role="dialog"]')).some((d) => /inv[aá]lid/i.test(d.textContent));
  // diálogo de erro ao anexar (formato não suportado, arquivo grande demais)
  const erroAnexo = () => {
    const d = Array.from(document.querySelectorAll('div[role="dialog"]'))
      .find((e) => /n[aã]o suportad|unsupported|muito grande|too large|formato|format/i.test(e.textContent));
    return d ? 'O WhatsApp recusou o arquivo: formato não suportado ou arquivo grande demais. Confira o vídeo e tente de novo.' : null;
  };
  // os ícones do WhatsApp aparecem ora como data-icon, ora como título do desenho,
  // ora no próprio botão, ora num elemento filho. O rótulo varia: "Enviar",
  // "Enviar mensagem", "Enviar 1 item selecionado", "Send", "Send message".
  const icones = (e) => [e].concat(Array.from(e.querySelectorAll('svg title, [data-icon]')))
    .map((i) => i.getAttribute && (i.getAttribute('data-icon') || i.textContent))
    .filter(Boolean).map((n) => String(n).trim().toLowerCase());
  const rotulos = (e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('data-testid')]
    .filter(Boolean).map((n) => String(n).trim().toLowerCase());
  const ehIconeEnviar = (n) => /(^|[-_])send($|[-_])/.test(n);
  const ehRotuloEnviar = (n) => /^(enviar|send)(\s+(mensagem|message|item|itens|arquivo|file|m[ií]dia|media|\d+.*))?$/.test(n) ||
    /(^|[-_])send($|[-_])/.test(n);
  const clicavel = (e) => e.closest('button, [role="button"]') || e;
  const utilizavel = (e) => e && e.isConnected && !e.closest('#side') && e.getClientRects().length &&
    !e.disabled && e.getAttribute('aria-disabled') !== 'true';
  function botaoEnviar(arquivo) {
    const candidatos = Array.from(document.querySelectorAll(
      'button, [role="button"], [data-testid*="send" i], [data-icon*="send" i]'))
      .map(clicavel).filter(utilizavel);
    const unicos = candidatos.filter((e, i) => candidatos.indexOf(e) === i);
    const achados = unicos.filter((e) => rotulos(e).some(ehRotuloEnviar) || icones(e).some(ehIconeEnviar));
    if (achados.length) {
      // texto: o botão fica no rodapé da conversa. Mídia: fica na tela de legenda, fora do rodapé.
      return arquivo
        ? (achados.find((e) => !e.closest('footer')) || achados[0])
        : (achados.find((e) => e.closest('footer')) || achados[0]);
    }
    // reserva estrutural, só para texto: botão visível à direita da caixa,
    // na mesma faixa do rodapé, que não seja emoji, anexo ou microfone
    if (!arquivo && caixa()) {
      const r = caixa().getBoundingClientRect();
      const vizinhos = unicos.filter((e) => {
        if (!e.closest('footer')) return false;
        const b = e.getBoundingClientRect();
        const texto = rotulos(e).join(' ') + ' ' + icones(e).join(' ');
        return b.left >= r.right - 4 && b.top < r.bottom && b.bottom > r.top &&
          !/emoji|anex|attach|mic|áudio|audio|voz|voice|sticker|figurinha|gif/.test(texto);
      });
      if (vizinhos.length === 1) return vizinhos[0];
      if (vizinhos.length > 1) return vizinhos[vizinhos.length - 1];
    }
    return null;
  }
  // reserva segura: Enter na caixa envia no WhatsApp Web e preserva as
  // quebras de linha já escritas. Só é usado se o botão não aparecer ou
  // o clique não confirmar, e nunca com a caixa vazia.
  function tentarEnter(alvo) {
    if (!alvo || !alvo.isConnected || !alvo.textContent.trim()) return false;
    alvo.focus();
    try {
      const selecao = window.getSelection();
      const faixaSel = document.createRange();
      faixaSel.selectNodeContents(alvo);
      faixaSel.collapse(false);
      selecao.removeAllRanges();
      selecao.addRange(faixaSel);
    } catch (e) { /* sem seleção, o foco já basta */ }
    ['keydown', 'keypress', 'keyup'].forEach((tipo) => {
      alvo.dispatchEvent(new KeyboardEvent(tipo, {
        key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
      }));
    });
    return true;
  }
  function colar(alvo, dados) {
    alvo.focus();
    alvo.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dados, bubbles: true, cancelable: true }));
  }

  if (!(await esperar(() => caixa() || invalido(), 90))) return { ok: false, codigo: 'conversa-nao-abriu', erro: 'A conversa não abriu. Confirme se o WhatsApp Web está conectado.' };
  if (invalido()) return { ok: false, semConta: true, codigo: 'sem-whatsapp', erro: 'Número sem WhatsApp.' };
  await dormir(1500);

  const pendente = () => Array.from(document.querySelectorAll('#main [data-icon], #main svg title'))
    .some((i) => (i.getAttribute('data-icon') || i.textContent) === 'msg-time');

  // uma mensagem por vez, na ordem da sequência, com pausa entre elas
  for (let n = 0; n < mensagens.length; n++) {
    if (n) await dormir(pausa * 1000);
    const msg = mensagens[n];
    const arquivo = msg.tipo === 'arquivo' ? msg.arquivo : null;
    const texto = msg.tipo === 'texto' ? msg.texto : (msg.legenda || '');
    const falhar = (erro, incerto, codigo) => ({
      ok: false,
      codigo: codigo || 'falha-envio',
      incerto: !!incerto || n > 0,
      enviadas: n,
      erro: n > 0
        ? 'Falha na mensagem ' + (n + 1) + ' de ' + mensagens.length + '. As ' + n + ' anteriores podem ter sido enviadas: confira a conversa antes de reenviar. Detalhe: ' + erro
        : erro
    });
    let legenda = null;
    if (arquivo) {
      const partes = arquivo.dados.split(',');
      const tipo = partes[0].slice(5, partes[0].indexOf(';'));
      const bytes = Uint8Array.from(atob(partes[1]), (c) => c.charCodeAt(0));
      const dados = new DataTransfer();
      dados.items.add(new File([bytes], arquivo.nome, { type: tipo }));
      // o campo de legenda só existe quando a tela do arquivo abre
      const campoLegenda = () => Array.from(document.querySelectorAll('div[contenteditable="true"]'))
        .find((e) => !e.closest('footer') && !e.closest('#side') && e.getClientRects().length);
      const ehVideo = tipo.indexOf('video/') === 0;
      colar(caixa(), dados);
      legenda = await esperar(() => campoLegenda() || (erroAnexo() ? 'erro' : null), ehVideo ? 60 : 12);
      if (legenda === 'erro') return falhar(erroAnexo(), false, 'arquivo-recusado');
      if (!legenda && !ehVideo && caixa()) { colar(caixa(), dados); legenda = await esperar(campoLegenda, 25); }
      if (!legenda) return falhar(ehVideo ? 'O vídeo não foi anexado. Confira o formato (MP4 ou MOV) e o tamanho.' : 'O arquivo não foi anexado.', false, 'anexo-nao-confirmado');
      await dormir(1500);
      if (texto && !legenda.textContent.trim()) {
        const t = new DataTransfer();
        t.setData('text/plain', texto);
        colar(legenda, t);
        await dormir(700);
        if (!legenda.textContent.trim()) return falhar('Não foi possível escrever a legenda.', false, 'legenda-nao-escrita');
      }
    } else {
      // mensagem de texto: cola na caixa da conversa
      if (caixa().textContent.trim()) return falhar('A caixa de conversa não estava vazia: confira a conversa antes de reenviar.', true, 'caixa-ocupada');
      const t = new DataTransfer();
      t.setData('text/plain', texto);
      colar(caixa(), t);
      await dormir(700);
      if (!caixa().textContent.trim()) return falhar('Não foi possível escrever a mensagem.', false, 'texto-nao-escrito');
    }

    const ehVideo = arquivo && arquivo.dados.indexOf('data:video/') === 0;
    const alvo = arquivo ? legenda : caixa();
    const etapa = arquivo ? 'midia' : 'texto';
    const confirmarSaiu = (segundos) => esperar(() => {
      if (arquivo) return !legenda.isConnected || !legenda.getClientRects().length;
      return caixa() && !caixa().textContent.trim();
    }, segundos);
    // o botão de enviar só troca o microfone depois que o WhatsApp registra
    // o texto ou abre a tela de legenda: foca, espera e procura de novo
    if (alvo) alvo.focus();
    let botao = await esperar(() => botaoEnviar(arquivo), ehVideo ? 60 : 12);
    if (!botao && alvo) {
      alvo.focus();
      alvo.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      botao = await esperar(() => botaoEnviar(arquivo), ehVideo ? 30 : 12);
    }
    let saiu = null;
    if (botao) {
      botao.click();
      saiu = await confirmarSaiu(ehVideo ? 60 : 15);
    }
    if (!saiu && tentarEnter(arquivo ? legenda : caixa())) {
      saiu = await confirmarSaiu(ehVideo ? 60 : 15);
    }
    if (!saiu && !botao) {
      return falhar('O botão de enviar não foi encontrado na etapa de ' + (arquivo ? 'mídia' : 'texto') +
        '. A mensagem ficou escrita na conversa: confira o WhatsApp Web e tente de novo.',
        true, 'botao-nao-encontrado-' + etapa);
    }
    if (!saiu) return falhar('Envio não confirmado na etapa de ' + (arquivo ? 'mídia' : 'texto') + ': confira a conversa.', true, 'envio-nao-confirmado-' + etapa);
    // aguarda o relógio de "enviando" sumir antes de seguir
    await dormir(arquivo ? 6000 : 2000);
    if (!(await esperar(() => !pendente(), ehVideo ? 180 : 60))) return falhar('A mensagem ficou pendente: confira a conexão.', true, 'mensagem-pendente');
  }
  return { ok: true };
}
