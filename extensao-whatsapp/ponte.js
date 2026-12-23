// Repassa os pedidos da tela de disparo para a extensão e devolve a resposta.
// Fase 2B: só aceita comando da própria página de disparo (origem e caminho
// exatos) e valida o formato/tamanho do pedido antes de repassar. Scripts da
// própria página continuam podendo postar mensagens — por isso a validação
// de formato aqui e a conferência exata de URL no fundo.js.
window.addEventListener('message', function (e) {
  if (e.source !== window || e.origin !== location.origin) return;
  if (location.pathname !== '/faragacci-investimentos/whatsapp.html') return;
  if (!e.data || e.data.de !== 'fi-pagina') return;
  var pedido = e.data.pedido;
  if (!pedido || (pedido.tipo !== 'presente' && pedido.tipo !== 'enviar')) return;
  if (pedido.tipo === 'enviar') {
    if (!/^55\d{10,11}$/.test(pedido.telefone || '')) return;
    if (typeof pedido.texto !== 'string' || pedido.texto.length > 10000) return;
    if (!Array.isArray(pedido.arquivos) || pedido.arquivos.length > 10) return;
    for (var i = 0; i < pedido.arquivos.length; i++) {
      var a = pedido.arquivos[i];
      if (!a || typeof a.nome !== 'string' || a.nome.length > 200 || /[\\/]/.test(a.nome)) return;
      if (typeof a.dados !== 'string' || a.dados.length > 27000000) return;
      if (!/^data:(image\/(png|jpeg|webp)|application\/pdf|video\/(mp4|quicktime));base64,/.test(a.dados)) return;
    }
  }
  var id = e.data.id;
  function responder(r) { window.postMessage({ de: 'fi-extensao', id: id, r: r }, location.origin); }
  try {
    chrome.runtime.sendMessage(pedido, function (r) {
      responder(r || { ok: false, erro: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'A extensão não respondeu.' });
    });
  } catch (erro) {
    responder({ ok: false, erro: 'A extensão foi atualizada. Recarregue esta página.' });
  }
});
