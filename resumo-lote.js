// Gera o resumo em imagem de vários clientes a partir das carteiras já salvas.
// A consolidação é aberta em segundo plano, em modo somente leitura: nada é regravado.
var ResumoLote = (function () {
  var motor = null;
  function esperar(condicao, segundos) {
    var fim = Date.now() + segundos * 1000;
    return new Promise(function (ok, falha) {
      (function tentar() {
        var v = null;
        try { v = condicao(); } catch (e) {}
        if (v) return ok(v);
        if (Date.now() > fim) return falha(new Error('A consolidação não abriu. Entre na sua conta na página inicial e tente novamente.'));
        setTimeout(tentar, 300);
      })();
    });
  }
  function abrir() {
    if (motor) return motor;
    var quadro = document.createElement('iframe');
    quadro.setAttribute('aria-hidden', 'true');
    quadro.style.cssText = 'position:fixed;left:-20000px;top:0;width:1300px;height:900px;border:0;';
    quadro.src = 'index.html?lote=1';
    document.body.appendChild(quadro);
    motor = esperar(function () { var w = quadro.contentWindow; return w.document.readyState === 'complete' && typeof w.abrirConsolidacaoCarteira === 'function' && w; }, 60).then(function (w) {
      var interno = w.document.createElement('iframe');
      interno.setAttribute('data-lote', '1');
      interno.style.cssText = 'width:1200px;height:800px;';
      w.document.body.appendChild(interno);
      w.abrirConsolidacaoCarteira(interno.contentWindow);
      return esperar(function () { return interno.contentWindow.LOTE_PRONTO && interno.contentWindow; }, 90);
    }).catch(function (e) { motor = null; quadro.remove(); throw e; });
    return motor;
  }
  // op: clientes, nomeDe(c), aviso(i, total, nome), parar()
  function gerar(op) {
    var r = { feitos: [], semCarteira: [], falhas: [] };
    return abrir().then(function (w) {
      return op.clientes.reduce(function (antes, c, i) {
        return antes.then(function () {
          if (op.parar && op.parar()) return;
          var nome = op.nomeDe(c);
          op.aviso(i + 1, op.clientes.length, nome);
          return w.gerarResumoDe(c.id, nome).then(function (dados) {
            if (!dados) { r.semCarteira.push(nome); return; }
            var arquivo = 'Resumo da carteira - ' + nome.replace(/[^0-9A-Za-zÀ-ÿ .'-]+/g, ' ') + '.png';
            return FilaEnvio.guardar({ cliente: c.id, tipo: 'Resumo da carteira', nome: arquivo, dados: dados }).then(function () { r.feitos.push(c.id); });
          }).catch(function () { r.falhas.push(nome); })
            // devolve o controle ao navegador, para a tela continuar respondendo
            .then(function () { return new Promise(function (ok) { setTimeout(ok, 30); }); });
        });
      }, Promise.resolve());
    }).then(function () { return r; });
  }
  // liga o botão da tela: usa os clientes marcados e anexa a cada um o próprio resumo
  function ligar(op) {
    var botao = document.getElementById('gerar-resumos'), parar = document.getElementById('parar-resumos'), msg = document.getElementById('msg-resumos'), pediu = false;
    parar.onclick = function () { pediu = true; parar.hidden = true; };
    botao.onclick = function () {
      var lista = op.marcados();
      if (!lista.length) { crToast('info', 'Marque ao menos um cliente.'); return; }
      pediu = false; botao.disabled = true; parar.hidden = false; op.ocupado(true);
      msg.textContent = 'Preparando...';
      gerar({ clientes: lista, nomeDe: op.nomeDe, parar: function () { return pediu; },
        aviso: function (i, n, nome) { msg.textContent = 'Gerando ' + i + ' de ' + n + ': ' + nome; } }).then(function (r) {
        return AnexosClientes.carregarFila().then(function () {
          msg.textContent = r.feitos.length + ' resumo(s) gerado(s) e anexado(s).' +
            (r.semCarteira.length ? ' Sem carteira salva (ficam de fora): ' + r.semCarteira.join(', ') + '.' : '') +
            (r.falhas.length ? ' Não foi possível gerar: ' + r.falhas.join(', ') + '.' : '');
        });
      }).catch(function (e) { msg.textContent = (e && e.message) || 'Não foi possível gerar os resumos.'; })
        .then(function () { botao.disabled = false; parar.hidden = true; op.ocupado(false); });
    };
  }
  return { gerar: gerar, ligar: ligar };
})();
