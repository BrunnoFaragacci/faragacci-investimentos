// Repassa os pedidos da tela de disparo para a extensão e devolve a resposta.
// Fase 2B: só aceita comando da própria página de disparo (origem e caminho
// exatos) e valida o formato/tamanho do pedido antes de repassar. Scripts da
// própria página continuam podendo postar mensagens, por isso a validação
// de formato aqui e a conferência exata de URL no fundo.js.
function arquivoValido(a) {
  return !!a && typeof a.nome === 'string' && a.nome.length <= 200 && !/[\\/]/.test(a.nome) &&
    typeof a.dados === 'string' && a.dados.length <= 27000000 &&
    /^data:(image\/(png|jpeg|webp)|application\/pdf|video\/(mp4|quicktime));base64,/.test(a.dados);
}
function mensagemValida(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.tipo === 'texto') return typeof m.texto === 'string' && m.texto.length > 0 && m.texto.length <= 10000;
  if (m.tipo === 'arquivo') return arquivoValido(m.arquivo) &&
    (m.legenda === undefined || (typeof m.legenda === 'string' && m.legenda.length <= 1024));
  return false;
}
window.addEventListener('message', function (e) {
  if (e.source !== window || e.origin !== location.origin) return;
  if (location.pathname !== '/faragacci-investimentos/whatsapp.html') return;
  if (!e.data || e.data.de !== 'fi-pagina') return;
  var pedido = e.data.pedido;
  if (!pedido || (pedido.tipo !== 'presente' && pedido.tipo !== 'enviar')) return;
  if (pedido.tipo === 'enviar') {
    if (!/^55\d{10,11}$/.test(pedido.telefone || '')) return;
    if (pedido.pausa !== undefined && [2, 4, 8].indexOf(pedido.pausa) === -1) return;
    if (Array.isArray(pedido.mensagens)) {
      // formato novo: lista ordenada de mensagens da sequência
      if (pedido.mensagens.length < 1 || pedido.mensagens.length > 16) return;
      if (!pedido.mensagens.every(mensagemValida)) return;
    } else {
      // formato antigo, aceito durante a transição
      if (typeof pedido.texto !== 'string' || pedido.texto.length > 10000) return;
      if (!Array.isArray(pedido.arquivos) || pedido.arquivos.length > 10) return;
      if (!pedido.arquivos.every(arquivoValido)) return;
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
