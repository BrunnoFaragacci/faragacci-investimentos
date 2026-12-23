// Repassa os pedidos da tela de disparo para a extensão e devolve a resposta.
// Fase 2B: só aceita comando da própria página de disparo (origem e caminho
// exatos) e valida o formato/tamanho do pedido antes de repassar. Scripts da
// própria página continuam podendo postar mensagens, por isso a validação
// de formato aqui e a conferência exata de URL no fundo.js.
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
window.addEventListener('message', function (e) {
  if (e.source !== window || e.origin !== location.origin) return;
  if (location.pathname !== '/faragacci-investimentos/whatsapp.html') return;
  if (!e.data || e.data.de !== 'fi-pagina') return;
  var pedido = e.data.pedido;
  var id = e.data.id;
  function responder(r) { window.postMessage({ de: 'fi-extensao', id: id, r: r }, location.origin); }
  function recusar(erro) { responder({ ok: false, codigo: 'pedido-invalido', erro: erro }); }
  if (!pedido || (pedido.tipo !== 'presente' && pedido.tipo !== 'enviar' && pedido.tipo !== 'verificar')) return recusar('Pedido não reconhecido pela extensão.');
  if (pedido.tipo === 'enviar') {
    if (!telefoneValido(pedido.telefone)) return recusar('Número de celular inválido.');
    if (!faixa(pedido.pausa, 0, 30) || !faixa(pedido.espera, 0, 120)) return recusar('Pausa ou espera fora da faixa aceita.');
    if (tamanhoPedido(pedido) > TETO_PEDIDO) return recusar('Pedido grande demais. Reduza os arquivos da sequência.');
    if (Array.isArray(pedido.mensagens)) {
      // formato novo: lista ordenada de mensagens da sequência
      if (pedido.mensagens.length < 1 || pedido.mensagens.length > 16) return recusar('Quantidade de mensagens fora do limite.');
      if (!pedido.mensagens.every(mensagemValida)) return recusar('Mensagem ou arquivo fora do formato aceito.');
    } else {
      // formato antigo, aceito durante a transição
      if (typeof pedido.texto !== 'string' || pedido.texto.length > 10000) return recusar('Texto fora do limite.');
      if (!Array.isArray(pedido.arquivos) || pedido.arquivos.length > 10) return recusar('Quantidade de arquivos fora do limite.');
      if (!pedido.arquivos.every(arquivoValido)) return recusar('Arquivo fora do formato aceito.');
    }
  }
  try {
    chrome.runtime.sendMessage(pedido, function (r) {
      responder(r || { ok: false, erro: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'A extensão não respondeu.' });
    });
  } catch (erro) {
    responder({ ok: false, erro: 'A extensão foi atualizada. Recarregue esta página.' });
  }
});
