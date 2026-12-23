// Fase 2B: conferência exata de origem + caminho (antes era prefixo de URL,
// que aceitaria por exemplo whatsapp.html.evil ou parâmetros disfarçados)
function paginaAutorizada(url) {
  try {
    const u = new URL(url);
    return u.origin === 'https://brunnofaragacci.github.io' &&
      u.pathname === '/faragacci-investimentos/whatsapp.html';
  } catch (e) { return false; }
}
function pedidoValido(p) {
  if (!p || (p.tipo !== 'presente' && p.tipo !== 'enviar')) return false;
  if (p.tipo === 'presente') return true;
  if (!/^55\d{10,11}$/.test(p.telefone || '')) return false;
  if (typeof p.texto !== 'string' || p.texto.length > 10000) return false;
  if (!Array.isArray(p.arquivos) || p.arquivos.length > 10) return false;
  return p.arquivos.every((a) => a && typeof a.nome === 'string' && a.nome.length <= 200 &&
    !/[\\/]/.test(a.nome) && typeof a.dados === 'string' && a.dados.length <= 27000000 &&
    /^data:(image\/(png|jpeg|webp)|application\/pdf|video\/(mp4|quicktime));base64,/.test(a.dados));
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

chrome.runtime.onMessage.addListener((pedido, remetente, responder) => {
  if (!paginaAutorizada(remetente.url) || !pedidoValido(pedido)) return;
  if (pedido.tipo === 'presente') { responder({ ok: true, versao: chrome.runtime.getManifest().version }); return; }
  if (pedido.tipo !== 'enviar') return;
  // impede que o Chrome suspenda a extensão no meio de um envio
  const ativo = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  enviar(pedido)
    .catch((e) => ({ ok: false, erro: String((e && e.message) || e) }))
    .then((r) => { clearInterval(ativo); responder(r); });
  return true;
});

async function enviar(p) {
  if (!/^55\d{10,11}$/.test(p.telefone)) return { ok: false, semConta: true, erro: 'Número de celular inválido.' };
  await dormir(Math.min(Math.max(p.espera || 0, 0), 120) * 1000);
  const url = 'https://web.whatsapp.com/send?phone=' + p.telefone + '&text=' + encodeURIComponent(p.texto || '');
  const aba = await abrir(url);
  const [r] = await chrome.scripting.executeScript({ target: { tabId: aba }, world: 'MAIN', func: enviarNaPagina, args: [p.arquivos || [], p.texto || ''] });
  return (r && r.result) || { ok: false, erro: 'O WhatsApp Web não respondeu.' };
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
async function enviarNaPagina(arquivos, texto) {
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
  // os ícones do WhatsApp aparecem ora como data-icon, ora como título do desenho
  const icones = (e) => Array.from(e.querySelectorAll('svg title, [data-icon]')).map((i) => i.getAttribute('data-icon') || i.textContent);
  function botaoEnviar() {
    const visiveis = Array.from(document.querySelectorAll('button, [role="button"]')).filter((e) => !e.closest('#side') && e.getClientRects().length);
    // na tela de imagem o rótulo é "Enviar 1 item selecionado"
    const achados = visiveis.filter((e) => /^(enviar|send)( \d+ .*)?$/i.test((e.getAttribute('aria-label') || '').trim()) ||
      icones(e).some((n) => /^(wds-)?(ic-)?send(-filled)?$/.test(n)));
    return achados.find((e) => !e.closest('footer')) || achados[0] || null;
  }
  function colar(alvo, dados) {
    alvo.focus();
    alvo.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dados, bubbles: true, cancelable: true }));
  }

  if (!(await esperar(() => caixa() || invalido(), 90))) return { ok: false, erro: 'A conversa não abriu. Confirme se o WhatsApp Web está conectado.' };
  if (invalido()) return { ok: false, semConta: true, erro: 'Número sem WhatsApp.' };
  // o texto do endereço entra na caixa quando a conversa termina de carregar
  if (texto) await esperar(() => caixa() && caixa().textContent.trim(), 15);
  await dormir(1500);

  const pendente = () => Array.from(document.querySelectorAll('#main [data-icon], #main svg title'))
    .some((i) => (i.getAttribute('data-icon') || i.textContent) === 'msg-time');

  // um envio para cada arquivo (vídeo, imagem ou PDF), com o texto como legenda do primeiro; sem arquivo, só o texto
  const total = Math.max(arquivos.length, 1);
  for (let n = 0; n < total; n++) {
    const arquivo = arquivos[n] || null;
    const falhar = (erro, incerto) => (n
      ? { ok: false, incerto: true, erro: 'Somente parte dos arquivos foi enviada: confira a conversa.' }
      : { ok: false, incerto: incerto, erro: erro });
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
      if (legenda === 'erro') return falhar(erroAnexo());
      if (!legenda && !ehVideo && caixa()) { colar(caixa(), dados); legenda = await esperar(campoLegenda, 25); }
      if (!legenda) return falhar(ehVideo ? 'O vídeo não foi anexado. Confira o formato (MP4 ou MOV) e o tamanho.' : 'O arquivo não foi anexado.');
      await dormir(1500);
      if (!n && texto && !legenda.textContent.trim()) {
        const t = new DataTransfer();
        t.setData('text/plain', texto);
        colar(legenda, t);
        await dormir(700);
        if (!legenda.textContent.trim()) return falhar('Não foi possível escrever a legenda.');
      }
    }

    const botao = await esperar(botaoEnviar, arquivo && arquivo.dados.indexOf('data:video/') === 0 ? 60 : 20);
    if (!botao) return falhar('O botão de enviar não foi encontrado.');
    botao.click();

    const saiu = await esperar(() => {
      if (arquivo) return !legenda.isConnected || !legenda.getClientRects().length;
      return caixa() && !caixa().textContent.trim();
    }, arquivo && arquivo.dados.indexOf('data:video/') === 0 ? 60 : 30);
    if (!saiu) return falhar('Envio não confirmado: confira a conversa.', true);
    // aguarda o relógio de "enviando" sumir antes de seguir
    await dormir(arquivo ? 6000 : 2000);
    if (!(await esperar(() => !pendente(), arquivo && arquivo.dados.indexOf('data:video/') === 0 ? 180 : 60))) return falhar('A mensagem ficou pendente: confira a conexão.', true);
  }
  return { ok: true };
}
