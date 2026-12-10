// Arquivos individuais (diagnóstico ou resumo): cada arquivo pertence a um único cliente.
// A associação automática exige a conta ou o nome completo no nome do arquivo; na dúvida, fica para escolha manual.
var AnexosClientes = (function () {
  var itens = [], op = null;
  var PREFIXO = /^(diagnostico( de carteira)?|resumo( de renda variavel| da carteira)?) /;
  function norm(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function casar(arquivo, clientes) {
    var base = norm(String(arquivo).replace(/\.[a-z0-9]+$/i, '').replace(/ \(\d+\)$/, ''));
    var contas = clientes.filter(function (c) {
      var n = op.contaENome(c).conta.replace(/\D/g, '');
      return n.length >= 5 && (' ' + base + ' ').indexOf(' ' + n + ' ') > -1;
    });
    if (contas.length) return contas.length === 1 ? contas[0].id : '';
    var nome = base.replace(PREFIXO, '');
    var iguais = clientes.filter(function (c) { return norm(op.contaENome(c).nome) === nome; });
    return iguais.length === 1 ? iguais[0].id : '';
  }
  function criar(tag, texto) { var e = document.createElement(tag); if (texto !== undefined) e.textContent = texto; return e; }
  function desenhar() {
    var cx = op.lista;
    cx.textContent = '';
    cx.style.cssText = 'max-height:280px;overflow:auto;';
    var clientes = op.clientes();
    if (itens.length > 1) {
      var todos = criar('button', 'Remover todos os ' + itens.length + ' arquivos');
      todos.type = 'button'; todos.className = 'btn claro'; todos.disabled = travado;
      todos.onclick = function () { itens.forEach(function (x) { if (x.chave) FilaEnvio.apagar(x.chave); }); itens = []; desenhar(); op.aoMudar([]); };
      cx.appendChild(todos);
    }
    itens.forEach(function (a, i) {
      var linha = criar('div');
      linha.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--line);';
      var nome = criar('span', a.nome);
      nome.style.cssText = 'flex:1;min-width:200px;overflow-wrap:anywhere;';
      var sel;
      if (a.chave) {
        // gerado para um cliente definido: não há o que escolher
        var dono = clientes.filter(function (c) { return c.id === a.cliente; })[0];
        sel = criar('small', dono ? op.contaENome(dono).nome : '');
      } else {
        sel = criar('select');
        sel.appendChild(new Option('Escolha o cliente', ''));
        clientes.forEach(function (c) {
          var x = op.contaENome(c);
          sel.appendChild(new Option(x.nome + (x.conta ? ' (' + x.conta + ')' : ''), c.id));
        });
        sel.value = a.cliente;
        if (!a.cliente) sel.style.borderColor = '#b00020';
        sel.disabled = travado;
        sel.onchange = function () { a.cliente = sel.value; desenhar(); op.aoMudar(a.cliente); };
      }
      var b = criar('button', 'Remover');
      b.type = 'button'; b.className = 'btn claro'; b.disabled = travado;
      b.onclick = function () { if (a.chave) FilaEnvio.apagar(a.chave); itens.splice(i, 1); desenhar(); op.aoMudar(''); };
      linha.appendChild(nome); linha.appendChild(sel); linha.appendChild(b);
      cx.appendChild(linha);
    });
  }
  var travado = false;
  function receber(arquivos) {
    arquivos.forEach(function (f) {
      var tipo = /\.pdf$/i.test(f.name) ? 'application/pdf' : /\.png$/i.test(f.name) ? 'image/png' : /\.jpe?g$/i.test(f.name) ? 'image/jpeg' : '';
      if (!tipo) { alert(f.name + ': use arquivos PDF, PNG ou JPG.'); return; }
      if (f.size > 15 * 1048576) { alert(f.name + ': o arquivo passa de 15 MB.'); return; }
      var leitor = new FileReader();
      leitor.onload = function () {
        var dados = 'data:' + tipo + ';base64,' + (String(leitor.result).split(',')[1] || '');
        itens = itens.filter(function (x) { return x.nome !== f.name; });
        var cliente = casar(f.name, op.clientes());
        itens.push({ nome: f.name, tipo: tipo, tamanho: f.size, dados: dados, cliente: cliente });
        desenhar(); op.aoMudar(cliente);
      };
      leitor.readAsDataURL(f);
    });
  }
  return {
    iniciar: function (opcoes) {
      op = opcoes;
      op.entrada.onchange = function () { receber(Array.prototype.slice.call(this.files)); this.value = ''; };
    },
    // arquivos preparados na consolidação, já com o cliente definido
    carregarFila: function () {
      return FilaEnvio.listar().then(function (fila) {
        var conhecidos = {};
        op.clientes().forEach(function (c) { conhecidos[c.id] = true; });
        var ids = [];
        itens = itens.filter(function (a) { return !a.chave; });
        fila.filter(function (f) { return conhecidos[f.cliente]; }).forEach(function (f) {
          var tipo = f.dados.slice(5, f.dados.indexOf(';'));
          itens.push({ chave: f.chave, nome: f.nome, tipo: tipo, tamanho: Math.round(f.dados.length * 0.75), dados: f.dados, cliente: f.cliente });
          ids.push(f.cliente);
        });
        desenhar(); op.aoMudar(ids);
      }).catch(function () {});
    },
    // depois de enviado, o arquivo sai da fila
    concluir: function (id) { itens.forEach(function (a) { if (a.cliente === id && a.chave) FilaEnvio.apagar(a.chave); }); },
    de: function (id) { return itens.filter(function (a) { return a.cliente === id; }); },
    ativo: function () { return itens.length > 0; },
    semCliente: function () { return itens.filter(function (a) { return !a.cliente; }).length; },
    travar: function (sim) { travado = sim; if (op) { op.entrada.disabled = sim; desenhar(); } },
    casar: casar
  };
})();
