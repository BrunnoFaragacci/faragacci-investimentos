// Repassa os pedidos da tela de disparo para a extensão e devolve a resposta.
window.addEventListener('message', function (e) {
  if (e.source !== window || !e.data || e.data.de !== 'fi-pagina') return;
  var id = e.data.id;
  function responder(r) { window.postMessage({ de: 'fi-extensao', id: id, r: r }, location.origin); }
  try {
    chrome.runtime.sendMessage(e.data.pedido, function (r) {
      responder(r || { ok: false, erro: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'A extensão não respondeu.' });
    });
  } catch (erro) {
    responder({ ok: false, erro: 'A extensão foi atualizada. Recarregue esta página.' });
  }
});
