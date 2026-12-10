// Arquivos individuais (diagnóstico ou resumo), preparados para um cliente definido e guardados na fila de envio.
var AnexosClientes = (function () {
  var itens = [], op = null, travado = false;
  function criar(tag, texto) { var e = document.createElement(tag); if (texto !== undefined) e.textContent = texto; return e; }
  function botao(texto, aoClicar) {
    var b = criar('button', texto);
    b.type = 'button'; b.className = 'btn claro'; b.disabled = travado; b.onclick = aoClicar;
    return b;
  }
  function desenhar() {
    var cx = op.lista, clientes = op.clientes();
    cx.textContent = '';
    cx.style.cssText = 'max-height:280px;overflow:auto;';
    if (itens.length > 1) cx.appendChild(botao('Remover todos os ' + itens.length + ' arquivos', function () {
      itens.forEach(function (x) { FilaEnvio.apagar(x.chave); });
      itens = []; desenhar(); op.aoMudar([]);
    }));
    itens.forEach(function (a, i) {
      var linha = criar('div');
      linha.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--line);';
      var nome = criar('span', a.nome);
      nome.style.cssText = 'flex:1;min-width:200px;overflow-wrap:anywhere;';
      var dono = clientes.filter(function (c) { return c.id === a.cliente; })[0];
      linha.appendChild(nome);
      linha.appendChild(criar('small', dono ? op.contaENome(dono).nome : ''));
      linha.appendChild(botao('Remover', function () { FilaEnvio.apagar(a.chave); itens.splice(i, 1); desenhar(); op.aoMudar([]); }));
      cx.appendChild(linha);
    });
  }
  return {
    iniciar: function (opcoes) { op = opcoes; },
    carregarFila: function () {
      return FilaEnvio.listar().then(function (fila) {
        var conhecidos = {}, ids = [];
        op.clientes().forEach(function (c) { conhecidos[c.id] = true; });
        itens = fila.filter(function (f) { return conhecidos[f.cliente]; }).map(function (f) {
          ids.push(f.cliente);
          return { chave: f.chave, nome: f.nome, tipo: f.dados.slice(5, f.dados.indexOf(';')), tamanho: Math.round(f.dados.length * 0.75), dados: f.dados, cliente: f.cliente };
        });
        desenhar(); op.aoMudar(ids);
      }).catch(function () {});
    },
    // depois de enviado, o arquivo sai da fila
    concluir: function (id) { itens.forEach(function (a) { if (a.cliente === id) FilaEnvio.apagar(a.chave); }); },
    de: function (id) { return itens.filter(function (a) { return a.cliente === id; }); },
    ativo: function () { return itens.length > 0; },
    travar: function (sim) { travado = sim; if (op) desenhar(); }
  };
})();
