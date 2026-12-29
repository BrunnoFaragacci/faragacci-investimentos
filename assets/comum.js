// Faragacci Investimentos — código compartilhado entre a página principal,
// os popups ainda embutidos e as ferramentas já extraídas para arquivos
// próprios (ferramentas/*.html). Extraído do index.html no fatiamento
// (etapas 1-2, piloto Medo & Ganância), sem mudança de comportamento.
// Carregado com <script src> clássico: expõe os globais crAplicarMoeda,
// crInstalarAuthFetch, crEscHtml e crToast, instala o interceptador de
// autenticação das Edge Functions e aplica a máscara de moeda no documento.
'use strict';

// Máscara de valores em reais (R$), aplicada a todo campo cujo rótulo indique "(R$)" ou que tenha o atributo
// data-moeda. O campo exibe sempre o valor formatado (ex.: R$ 300.000,00), mas o código existente continua a ler
// e gravar "value" normalmente: a leitura devolve o número puro (campos numéricos) ou no padrão brasileiro sem
// separador de milhar (campos de texto). Esta função é autônoma: é copiada para as janelas auxiliares.
function crAplicarMoeda(doc) {
  var DESC = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  var EXCLUI = /R\$\s*(mil|milh|MM)|R\$\s*1\b|cota/i;
  var EXCLUI_ID = { 'in-aporte': 1, 'in-cambio': 1 };
  function rotuloDe(el) {
    var lab = null;
    if (el.id) lab = doc.querySelector('label[for="' + el.id + '"]');
    if (!lab && el.closest) lab = el.closest('label');
    if (!lab && el.parentNode && el.parentNode.querySelector) lab = el.parentNode.querySelector('label');
    return lab ? lab.textContent : '';
  }
  function ehAlvo(el) {
    if (!el || el.tagName !== 'INPUT' || el.getAttribute('data-cr-moeda') || el.hasAttribute('data-sem-moeda')) return false;
    var t = (el.getAttribute('type') || 'text').toLowerCase();
    if (t !== 'number' && t !== 'text') return false;
    if (EXCLUI_ID[el.id]) return false;
    if (el.hasAttribute('data-moeda')) return true;
    var r = rotuloDe(el);
    return r.indexOf('R$') !== -1 && !EXCLUI.test(r);
  }
  function aplicar(el) {
    var modoBR = (el.getAttribute('type') || 'text').toLowerCase() !== 'number';
    el.setAttribute('data-cr-moeda', '1');
    var inicial = DESC.get.call(el);
    el.type = 'text';
    el.setAttribute('inputmode', 'decimal');
    el.setAttribute('autocomplete', 'off');
    function partes(txt) {
      var s = String(txt).replace(/[^0-9,]/g, ''), p = s.indexOf(',');
      var i = p === -1 ? s : s.slice(0, p);
      var d = p === -1 ? null : s.slice(p + 1).replace(/,/g, '').slice(0, 2);
      i = i.replace(/^0+(?=[0-9])/, '');
      return { i: i, d: d };
    }
    function exibir(pt, final) {
      var i = pt.i, d = pt.d;
      if (i === '' && d === null) return '';
      if (i === '') i = '0';
      if (final) d = (d || '').padEnd(2, '0');
      return 'R$ ' + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d !== null ? ',' + d : '');
    }
    function deExterno(v) {
      if (v === null || v === undefined || v === '') return '';
      var n;
      if (typeof v === 'number') n = v;
      else {
        var s = String(v).replace('R$', '').trim();
        if (s === '') return '';
        if (s.indexOf(',') !== -1) n = Number(s.split('.').join('').replace(',', '.'));
        else if (modoBR && /^\d{1,3}(\.\d{3})+$/.test(s)) n = Number(s.split('.').join(''));
        else n = Number(s);
      }
      if (isNaN(n)) return '';
      n = Math.abs(n);
      var f = n.toFixed(2).split('.');
      return exibir({ i: f[0], d: f[1] }, true);
    }
    function paraCodigo() {
      var pt = partes(DESC.get.call(el));
      if (pt.i === '' && pt.d === null) return '';
      var i = pt.i === '' ? '0' : pt.i;
      return i + (pt.d ? (modoBR ? ',' : '.') + pt.d : '');
    }
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: paraCodigo,
      set: function (v) { DESC.set.call(el, deExterno(v)); }
    });
    DESC.set.call(el, deExterno(inicial));
    el.addEventListener('input', function () {
      var antes = DESC.get.call(el), pos = el.selectionStart, sig = 0;
      if (pos === null) pos = antes.length;
      for (var k = 0; k < pos; k++) { if (/[0-9,]/.test(antes.charAt(k))) sig++; }
      var novo = exibir(partes(antes), false);
      DESC.set.call(el, novo);
      var cont = 0, np = novo.length;
      if (sig === 0) np = Math.min(novo.length, 3);
      else for (var m = 0; m < novo.length; m++) { if (/[0-9,]/.test(novo.charAt(m))) { cont++; if (cont === sig) { np = m + 1; break; } } }
      try { el.setSelectionRange(np, np); } catch (e) {}
    });
    el.addEventListener('blur', function () { DESC.set.call(el, exibir(partes(DESC.get.call(el)), true)); });
    el.addEventListener('focus', function () { try { el.select(); } catch (e) {} });
  }
  function varrer(raiz) {
    if (!raiz || raiz.nodeType !== 1) return;
    if (ehAlvo(raiz)) aplicar(raiz);
    var lista = raiz.querySelectorAll ? raiz.querySelectorAll('input') : [];
    for (var k = 0; k < lista.length; k++) if (ehAlvo(lista[k])) aplicar(lista[k]);
  }
  function iniciar() {
    if (!doc.body) return;
    varrer(doc.body);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { for (var k = 0; k < m.addedNodes.length; k++) varrer(m.addedNodes[k]); });
    }).observe(doc.body, { childList: true, subtree: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', iniciar); else iniciar();
}
crAplicarMoeda(document);

// Fase 2 (segurança): as Edge Functions passaram a exigir usuário com sessão
// válida (a chave anônima pública não basta). Este interceptador anexa o
// token da sessão atual a toda chamada para /functions/v1/, na página
// principal e nos popups (injetado por escreverConteudoJanela), sem precisar
// alterar cada chamada espalhada pelo código. Sem sessão, a chamada segue
// como antes e a função responde 401.
function crInstalarAuthFetch() {
  if (window.__crAuthFetch) return;
  window.__crAuthFetch = true;
  var fetchOriginal = window.fetch;
  window.fetch = function (entrada, opcoes) {
    try {
      var url = typeof entrada === 'string' ? entrada : (entrada && entrada.url) || '';
      if (url.indexOf('.supabase.co/functions/v1/') !== -1) {
        var token = null;
        try {
          var bruto = localStorage.getItem('sb-segeufywrjmstfmfscdi-auth-token');
          var sessao = bruto ? JSON.parse(bruto) : null;
          token = sessao && (sessao.access_token || (sessao.currentSession && sessao.currentSession.access_token));
        } catch (e) {}
        if (token) {
          opcoes = opcoes || {};
          var cabecalhos = new Headers(opcoes.headers || (typeof entrada !== 'string' && entrada ? entrada.headers : undefined));
          cabecalhos.set('Authorization', 'Bearer ' + token);
          opcoes.headers = cabecalhos;
        }
      }
    } catch (e) {}
    return fetchOriginal.call(this, entrada, opcoes);
  };
}
crInstalarAuthFetch();

// Fase 2B (segurança): escape de HTML para nome de cliente, ticker e demais
// dados externos inseridos via innerHTML, na página principal e nos popups
// (injetado por escreverConteudoJanela).
function crEscHtml(t) {
  return String(t === undefined || t === null ? '' : t)
    .split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;')
    .split('"').join('&quot;').split("'").join('&#39;');
}
window.crEscHtml = crEscHtml;

// Fase 3 (toasts, proposta aprovada): avisos no canto da tela que não travam
// o trabalho, no visual da prévia aprovada. Autossuficiente (injeta o próprio
// CSS) para ser injetado nos popups por escreverConteudoJanela, como o
// crEscHtml. Texto sempre via textContent (sem innerHTML de dado externo).
// Uso: crToast('ok'|'erro'|'info', titulo, detalhe, { acaoRotulo, aoAgir, duracao })
function crToast(tipo, titulo, detalhe, opcoes) {
  if (detalhe && typeof detalhe === 'object') { opcoes = detalhe; detalhe = ''; }
  opcoes = opcoes || {};
  tipo = (tipo === 'ok' || tipo === 'erro') ? tipo : 'info';
  var duracao = opcoes.duracao || (tipo === 'erro' ? 8000 : 6000);
  function montar() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', montar); return; }
    if (!document.getElementById('cr-toast-style')) {
      var st = document.createElement('style');
      st.id = 'cr-toast-style';
      st.textContent =
        '.cr-toast-wrap{position:fixed;right:20px;bottom:20px;z-index:99999;display:flex;flex-direction:column;gap:12px;width:min(380px,calc(100vw - 40px));font-family:Poppins,Inter,"Segoe UI",Arial,sans-serif;}' +
        '.cr-toast{display:flex;align-items:flex-start;gap:12px;background:#111;color:#fff;border-radius:14px;padding:15px 17px;box-shadow:0 26px 64px rgba(0,0,0,.16);font-size:13.5px;line-height:1.5;animation:crToastIn .25s ease;}' +
        '@keyframes crToastIn{from{opacity:0;transform:translateY(10px);}to{opacity:1;transform:none;}}' +
        '.cr-toast .cr-ic{flex-shrink:0;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;margin-top:1px;}' +
        '.cr-toast.ok .cr-ic{background:#16A34A;}.cr-toast.erro .cr-ic{background:#DC2626;}' +
        '.cr-toast.info .cr-ic{background:#3A3A3A;border:1px solid #555;}' +
        '.cr-toast small{display:block;color:#BDBDBD;font-size:12px;margin-top:1px;}' +
        '.cr-toast-corpo{flex:1;min-width:0;overflow-wrap:anywhere;}' +
        '.cr-toast-acao{margin-left:auto;flex-shrink:0;background:none;border:none;cursor:pointer;font-family:inherit;font-size:13px;font-weight:700;color:#E8C98A;padding:6px 4px;min-height:36px;}' +
        '.cr-toast-fechar{flex-shrink:0;background:none;border:none;cursor:pointer;color:#9A9A9A;font-size:15px;padding:6px 2px;min-height:36px;min-width:32px;line-height:1;}' +
        '.cr-toast-progresso{height:3px;border-radius:99px;background:rgba(255,255,255,.18);margin-top:10px;overflow:hidden;}' +
        '.cr-toast-progresso span{display:block;height:100%;width:100%;background:#B8863E;border-radius:99px;transition:width linear;}';
      document.head.appendChild(st);
    }
    var wrap = document.getElementById('cr-toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'cr-toast-wrap';
      wrap.className = 'cr-toast-wrap';
      wrap.setAttribute('aria-live', 'polite');
      document.body.appendChild(wrap);
    }
    while (wrap.children.length >= 4) wrap.removeChild(wrap.firstChild);
    var toast = document.createElement('div');
    toast.className = 'cr-toast ' + tipo;
    toast.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    var ic = document.createElement('span');
    ic.className = 'cr-ic';
    ic.innerHTML = tipo === 'ok'
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : (tipo === 'erro'
        ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"><path d="M12 5v9M12 18.5v.5"/></svg>'
        : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"><path d="M12 11v6M12 6.5v.5"/></svg>');
    var corpo = document.createElement('div');
    corpo.className = 'cr-toast-corpo';
    var forte = document.createElement('strong');
    forte.textContent = String(titulo === undefined || titulo === null ? '' : titulo);
    corpo.appendChild(forte);
    if (detalhe) {
      var sm = document.createElement('small');
      sm.textContent = String(detalhe);
      corpo.appendChild(sm);
    }
    var progresso = document.createElement('div');
    progresso.className = 'cr-toast-progresso';
    var barra = document.createElement('span');
    progresso.appendChild(barra);
    corpo.appendChild(progresso);
    toast.appendChild(ic);
    toast.appendChild(corpo);
    var timer = null;
    function fechar() {
      if (timer) clearTimeout(timer);
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }
    function agendar() {
      if (timer) clearTimeout(timer);
      barra.style.transitionDuration = duracao + 'ms';
      barra.style.width = '0%';
      timer = setTimeout(fechar, duracao);
    }
    toast.addEventListener('mouseenter', function () {
      if (timer) clearTimeout(timer);
      barra.style.transitionDuration = '0ms';
      barra.style.width = '100%';
    });
    toast.addEventListener('mouseleave', agendar);
    toast.addEventListener('focusin', function () { if (timer) clearTimeout(timer); });
    toast.addEventListener('focusout', agendar);
    if (opcoes.acaoRotulo && typeof opcoes.aoAgir === 'function') {
      var acao = document.createElement('button');
      acao.type = 'button';
      acao.className = 'cr-toast-acao';
      acao.textContent = opcoes.acaoRotulo;
      acao.addEventListener('click', function () { fechar(); opcoes.aoAgir(); });
      toast.appendChild(acao);
    }
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'cr-toast-fechar';
    x.textContent = '×';
    x.setAttribute('aria-label', 'Fechar aviso');
    x.addEventListener('click', fechar);
    toast.appendChild(x);
    wrap.appendChild(toast);
    requestAnimationFrame(function () { agendar(); });
    return fechar;
  }
  return montar();
}
window.crToast = crToast;

// Permissoes editaveis do usuario logado, aprovadas em 25/12/2026.
// A trava real fica no banco. Aqui a tela apenas esconde o que o usuario
// nao pode usar e mostra aviso claro quando abre uma tela sem permissao.
var CR_PERMISSOES_TODAS = [
  'ver_clientes', 'editar_clientes', 'consolidacao', 'disparo_whatsapp',
  'email_massa', 'analises_ferramentas', 'carteira_recomendada',
  'excluir_lixeira', 'gerenciar_usuarios'
];
function crNormalizarPermissoes(permissoes, role) {
  var saida = {};
  var temMapa = permissoes && typeof permissoes === 'object';
  CR_PERMISSOES_TODAS.forEach(function (k) {
    saida[k] = temMapa ? !!permissoes[k] : role === 'master';
  });
  if (!temMapa && role !== 'master') {
    // Antes da migration, comum usava o dia a dia sem cadastros compartilhados.
    ['ver_clientes', 'editar_clientes', 'consolidacao', 'disparo_whatsapp',
     'email_massa', 'analises_ferramentas'].forEach(function (k) { saida[k] = true; });
  }
  if (saida.editar_clientes) saida.ver_clientes = true;
  return saida;
}
function crCarregarPermissoes(sb) {
  if (!sb) return Promise.resolve(null);
  return sb.auth.getSession().then(function (r) {
    var sessao = r && r.data && r.data.session;
    if (!sessao) return null;
    return sb.from('profiles')
      .select('role,permissoes,conjunto,ativo,convite_pendente,troca_senha_obrigatoria,nome')
      .eq('id', sessao.user.id).single()
      .then(function (p) {
        if (!p.data) return null;
        var ativo = p.data.ativo !== false && !p.data.convite_pendente &&
          !p.data.troca_senha_obrigatoria;
        var permissoes = crNormalizarPermissoes(p.data.permissoes, p.data.role);
        if (!ativo) {
          CR_PERMISSOES_TODAS.forEach(function (k) { permissoes[k] = false; });
        }
        return {
          sessao: sessao,
          nome: p.data.nome || '',
          role: p.data.role,
          conjunto: p.data.conjunto || '',
          ativo: p.data.ativo !== false,
          convitePendente: !!p.data.convite_pendente,
          trocaSenhaObrigatoria: !!p.data.troca_senha_obrigatoria,
          permissoes: permissoes,
          tem: function (chave) { return !!permissoes[chave]; }
        };
      });
  }).catch(function () { return null; });
}
window.crNormalizarPermissoes = crNormalizarPermissoes;
window.crCarregarPermissoes = crCarregarPermissoes;

// Codigo proprio do cliente (aprovado em 29/12/2026): o codigo da
// conta mora na coluna clientes.codigo e o nome fica limpo. Registros
// antigos, como carteiras salvas com o nome no formato codigo, barra,
// nome, continuam legiveis pela reserva de leitura abaixo. Nome com
// barra no meio preserva o restante depois da primeira barra.
function crSepararCodigoNome(clienteOuNome) {
  var codigo = '';
  var nome = '';
  if (clienteOuNome && typeof clienteOuNome === 'object') {
    codigo = String(clienteOuNome.codigo || '').trim();
    nome = String(clienteOuNome.nome || '');
  } else {
    nome = String(clienteOuNome || '');
  }
  var m = /^\s*([0-9]+)\s*\|\s*([\s\S]*)$/.exec(nome);
  if (m && m[2].trim()) {
    if (!codigo) codigo = m[1];
    nome = m[2];
  }
  return { codigo: codigo, nome: nome.trim() };
}
function crNomeCliente(clienteOuNome) { return crSepararCodigoNome(clienteOuNome).nome; }
function crCodigoCliente(clienteOuNome) { return crSepararCodigoNome(clienteOuNome).codigo; }
function crRotuloCliente(clienteOuNome) {
  var s = crSepararCodigoNome(clienteOuNome);
  return s.nome + (s.codigo ? ' · código ' + s.codigo : ' · sem código');
}
// Vacancia fisica de FII (correcao aprovada em 29/12/2026): a fonte
// (Investidor10) preenche 0,00% para fundo de papel, FI-Infra e fundo de
// fundos, onde o indicador nao se aplica. A exibicao depende do tipo:
// tijolo mostra o valor, inclusive zero de ocupacao total; papel,
// FI-Infra e fundo de fundos mostram nao se aplica; hibrido, outro e
// tipo vazio ou desconhecido so mostram valor diferente de zero, porque
// zero ali pode ser campo preenchido. Sem valor da fonte, traco, salvo
// nos tipos em que nao se aplica. Retorna texto e marca de nao se aplica
// para a tela aplicar italico discreto.
function crVacanciaFII(tipoFundo, valor) {
  var tipo = String(tipoFundo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  var texto = valor === null || valor === undefined ? '' : String(valor).trim();
  var numero = texto ? Number(texto.replace(/[^0-9,.-]/g, '').replace(/\.(?=[0-9]{3}(?:[^0-9]|$))/g, '').replace(',', '.')) : NaN;
  var semValor = !texto || texto === '-' || texto === '\u2014' || isNaN(numero);
  var naoSeAplica = /papel|infra|fundo de fundos|fundos de fundos|\bfof\b/.test(tipo);
  if (naoSeAplica) return { texto: 'N\u00e3o se aplica', naoSeAplica: true };
  if (semValor) return { texto: '\u2014', naoSeAplica: false };
  if (/tijolo/.test(tipo)) return { texto: texto, naoSeAplica: false };
  if (numero === 0) return { texto: '\u2014', naoSeAplica: false };
  return { texto: texto, naoSeAplica: false };
}
window.crVacanciaFII = crVacanciaFII;
window.crSepararCodigoNome = crSepararCodigoNome;
window.crNomeCliente = crNomeCliente;
window.crCodigoCliente = crCodigoCliente;
window.crRotuloCliente = crRotuloCliente;

// No cálculo em todas as tabelas (aprovado em 29/12/2026, opção A no
// print). Controle único compartilhado: coluna No cálculo com
// interruptor, linha fora esmaecida com nome riscado e selo, botão
// Mostrar todos discreto só quando há linha fora. Fora do cálculo tira
// a linha só dos números da seção ou ferramenta. Print e impressão
// direta nunca mostram a coluna, o interruptor, o selo, o Mostrar
// todos nem a linha fora. Excel exportado sai sem interruptor, com a
// linha fora marcada na primeira coluna e o total seguindo a tela.
function crInstalarNoCalculo() {
  function escNC(t) {
    return String(t === undefined || t === null ? '' : t)
      .split('&').join('&amp;').split('"').join('&quot;')
      .split('<').join('&lt;').split('>').join('&gt;');
  }
  function normalizarNome(t) {
    return String(t === undefined || t === null ? '' : t)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function usuarioNC() {
    try {
      var bruto = localStorage.getItem('sb-segeufywrjmstfmfscdi-auth-token');
      var sessao = bruto ? JSON.parse(bruto) : null;
      var token = sessao && (sessao.access_token || (sessao.currentSession && sessao.currentSession.access_token));
      if (token) {
        var parte = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        var dados = JSON.parse(decodeURIComponent(escape(atob(parte))));
        if (dados && dados.sub) return String(dados.sub);
      }
    } catch (e) {}
    return 'sem-login';
  }
  if (typeof document !== 'undefined' && document.head && !document.getElementById('cr-nc-style')) {
    var st = document.createElement('style');
    st.id = 'cr-nc-style';
    st.textContent =
      '.cr-nc-toggle{display:inline-flex;align-items:center;gap:9px;background:none;border:0;padding:6px 2px;min-height:44px;min-width:44px;font-family:inherit;cursor:pointer;border-radius:10px;}' +
      '.cr-nc-toggle:disabled{cursor:default;}' +
      '.cr-nc-toggle:focus-visible{outline:2px solid #c9a227;outline-offset:2px;}' +
      '.cr-nc-switch{width:50px;height:28px;border-radius:999px;background:#0e7a4f;position:relative;transition:background .2s ease;flex:0 0 auto;display:inline-block;}' +
      '.cr-nc-switch::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .2s ease;}' +
      '.cr-nc-toggle[aria-checked="true"] .cr-nc-switch::after{transform:translateX(22px);}' +
      '.cr-nc-toggle[aria-checked="false"] .cr-nc-switch{background:#c9c9c4;}' +
      '.cr-nc-toggle-txt{font-size:13px;font-weight:700;color:#0b6b43;white-space:nowrap;}' +
      '.cr-nc-toggle[aria-checked="false"] .cr-nc-toggle-txt{color:#8a8a84;}' +
      'th.cr-nc-col{color:#e8c96a;}' +
      'tr.cr-nc-fora td:not(.cr-nc-col){opacity:.45;}' +
      'tr.cr-nc-fora td:first-child{text-decoration:line-through;text-decoration-thickness:1px;}' +
      '.cr-nc-selo{display:inline-block;margin-top:6px;font-size:11.5px;font-weight:700;color:#7a5c14;background:#f7ecd0;border:1px solid #e4d29a;border-radius:999px;padding:2px 9px;white-space:nowrap;text-decoration:none;}' +
      '.cr-nc-mostrar{background:transparent;border:1px solid #cfcabd;color:#4a4433;border-radius:999px;font-family:inherit;font-size:13px;font-weight:600;padding:8px 14px;min-height:38px;cursor:pointer;}' +
      '.cr-nc-mostrar:hover{border-color:#c9a227;color:#141414;}' +
      '.cr-nc-mostrar:disabled{opacity:.55;cursor:default;}' +
      '.cr-nc-mostrar:focus-visible{outline:2px solid #c9a227;outline-offset:2px;}' +
      '.cr-nc-mostrar[hidden]{display:none;}' +
      '@media (max-width:560px){.cr-nc-toggle-txt{display:none;}}' +
      '@media print{.cr-nc-col,.cr-nc-mostrar,.cr-nc-selo{display:none!important;}.cr-nc-fora{display:none!important;}}';
    document.head.appendChild(st);
  }
  function interruptor(op) {
    op = op || {};
    var fora = !!op.fora;
    var nome = String(op.nome || '');
    return '<button type="button" class="cr-nc-toggle" role="switch" aria-checked="' + (fora ? 'false' : 'true') + '"' +
      ' data-cr-nc-toggle="1" data-cr-nc-tabela="' + escNC(op.tabela || '') + '"' +
      ' data-cr-nc-chave="' + escNC(op.chave || '') + '" data-cr-nc-id="' + escNC(op.id || '') + '"' +
      ' data-cr-nc-nome="' + escNC(nome) + '"' +
      ' aria-label="' + escNC((fora ? 'Incluir ' : 'Ocultar ') + nome + (fora ? ' no cálculo' : ' do cálculo')) + '"' +
      (op.disabled ? ' disabled' : '') + '>' +
      '<span class="cr-nc-switch" aria-hidden="true"></span>' +
      '<span class="cr-nc-toggle-txt">' + (fora ? 'Oculto' : 'No cálculo') + '</span></button>';
  }
  function celula(op) { return '<td class="cr-nc-col">' + interruptor(op) + '</td>'; }
  function cabecalho() { return '<th class="cr-nc-col">No cálculo</th>'; }
  function selo() { return '<br><span class="cr-nc-selo">Fora do cálculo</span>'; }
  function mostrarTodos(tabela, quantidadeFora, disabled) {
    if (!quantidadeFora) return '';
    return '<button type="button" class="cr-nc-mostrar" data-cr-nc-mostrar="' + escNC(tabela || '') + '"' +
      (disabled ? ' disabled' : '') + '>Mostrar todos</button>';
  }
  // Print, opção A aprovada: sem coluna, sem interruptor, sem selo,
  // sem Mostrar todos e sem a linha fora. Vale para o caminho único
  // de captura. A impressão direta usa o CSS de print acima.
  function prepararPrintClone(raiz) {
    if (!raiz || !raiz.querySelectorAll) return raiz;
    raiz.querySelectorAll('.cr-nc-fora').forEach(function (x) { x.remove(); });
    raiz.querySelectorAll('.cr-nc-col,.cr-nc-mostrar,.cr-nc-selo').forEach(function (x) { x.remove(); });
    return raiz;
  }
  // Excel: sem interruptor nem coluna, linha fora marcada na primeira
  // coluna. O total já vem recalculado da tela.
  function limparCloneExcel(raiz) {
    if (!raiz || !raiz.querySelectorAll) return raiz;
    raiz.querySelectorAll('tr.cr-nc-fora').forEach(function (tr) {
      var primeira = tr.querySelector('td,th');
      tr.querySelectorAll('.cr-nc-selo').forEach(function (x) { x.remove(); });
      if (primeira && primeira.textContent.indexOf('fora do cálculo') === -1) {
        primeira.appendChild(document.createTextNode(' (fora do cálculo)'));
      }
      tr.classList.remove('cr-nc-fora');
      tr.removeAttribute('style');
    });
    raiz.querySelectorAll('.cr-nc-col,.cr-nc-mostrar,.cr-nc-selo').forEach(function (x) { x.remove(); });
    return raiz;
  }
  // Motor genérico para ferramentas com total: a tela marca a tabela
  // com data-cr-nc-tabela e, quando houver, os cards com
  // data-cr-nc-card="coluna" ou data-cr-nc-card="contagem". A escolha
  // fica no navegador, por tela e usuário. Linha fora sai do total do
  // rodapé, dos cards ligados e dos percentuais renormalizados.
  var tabelasAuto = {};
  function chaveEstadoAuto(id) {
    var tela = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    return 'cr_nc_v1:' + usuarioNC() + ':' + tela + ':' + id;
  }
  function lerForaAuto(id) {
    try {
      var v = JSON.parse(localStorage.getItem(chaveEstadoAuto(id)) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function gravarForaAuto(id, lista) {
    try { localStorage.setItem(chaveEstadoAuto(id), JSON.stringify(lista)); } catch (e) {}
  }
  function numeroCelula(texto) {
    var t = String(texto || '').replace(/\u00a0/g, ' ').trim();
    var m = /-?\(?\s*(?:R\$\s*)?-?[\d.]+(?:,\d+)?/.exec(t);
    if (!m) return null;
    var bruto = m[0].replace('R$', '').replace(/[()\s]/g, '');
    var neg = bruto.indexOf('-') !== -1 || t.indexOf('(') !== -1;
    bruto = bruto.replace('-', '');
    var n = Number(bruto.split('.').join('').replace(',', '.'));
    return isNaN(n) ? null : (neg ? -n : n);
  }
  function formatarComo(modelo, valor) {
    var t = String(modelo || '');
    var casas = 2;
    var m = /,(\d+)%?$/.exec(t.trim());
    if (m) casas = m[1].length;
    else if (/^\s*-?[\d.]+%?\s*$/.test(t)) casas = 0;
    var num = Math.abs(valor).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
    var sinal = valor < 0 ? '-' : (t.trim().charAt(0) === '+' && valor > 0 ? '+' : '');
    if (t.indexOf('R$') !== -1) return sinal + 'R$ ' + num;
    if (t.indexOf('%') !== -1) return sinal + num + '%';
    return sinal + num;
  }
  function chaveLinhaAuto(tr) {
    var bruto = tr.getAttribute('data-cr-nc-chave') || tr.getAttribute('data-id') || '';
    if (!bruto) {
      var primeira = tr.querySelector('td,th');
      var copia = primeira ? primeira.cloneNode(true) : null;
      if (copia) copia.querySelectorAll('.cr-nc-selo').forEach(function (x) { x.remove(); });
      bruto = copia ? copia.textContent : '';
    }
    return normalizarNome(bruto);
  }
  function somenteLeituraAuto() {
    return !!(window.crNoCalculoSomenteLeitura ||
      (document.documentElement && document.documentElement.hasAttribute('data-cr-nc-somente-leitura')));
  }
  function aplicarTabelaAuto(tab) {
    if (!tab || tab.getAttribute('data-cr-nc-aplicando')) return;
    var id = tab.getAttribute('data-cr-nc-tabela');
    if (!id) return;
    tab.setAttribute('data-cr-nc-aplicando', '1');
    try {
      var fora = lerForaAuto(id);
      var cab = tab.querySelector('thead tr');
      if (cab && !cab.querySelector('th.cr-nc-col')) {
        var th = document.createElement('th');
        th.className = 'cr-nc-col';
        th.textContent = 'No cálculo';
        cab.appendChild(th);
      }
      var linhas = Array.prototype.slice.call(tab.querySelectorAll('tbody tr')).filter(function (tr) {
        return !tr.classList.contains('total') && !tr.classList.contains('tot') &&
          tr.querySelector('td') && !/^\s*total/i.test(tr.querySelector('td').textContent || '');
      });
      var nFora = 0;
      linhas.forEach(function (tr) {
        var chave = chaveLinhaAuto(tr);
        var estaFora = fora.indexOf(chave) !== -1;
        if (estaFora) nFora++;
        tr.classList.toggle('cr-nc-fora', estaFora);
        var primeira = tr.querySelector('td');
        if (primeira) {
          var seloEl = primeira.querySelector('.cr-nc-selo');
          if (estaFora && !seloEl) primeira.insertAdjacentHTML('beforeend', selo());
          if (!estaFora && seloEl) seloEl.remove();
        }
        var cel = tr.querySelector('td.cr-nc-col');
        if (!cel) {
          cel = document.createElement('td');
          cel.className = 'cr-nc-col';
          tr.appendChild(cel);
        }
        var nome = primeira ? primeira.textContent.replace('Fora do cálculo', '').trim() : chave;
        var estadoCel = chave + '|' + (estaFora ? 'fora' : 'dentro') + '|' + (somenteLeituraAuto() ? 'leitura' : 'edita');
        if (cel.getAttribute('data-cr-nc-estado') !== estadoCel) {
          cel.setAttribute('data-cr-nc-estado', estadoCel);
          cel.innerHTML = interruptor({ tabela: id, chave: chave, nome: nome, fora: estaFora, disabled: somenteLeituraAuto() })
            .replace('data-cr-nc-toggle="1"', 'data-cr-nc-auto-toggle="1"');
        }
      });
      // Mostrar todos discreto, só quando há linha fora
      var alvo = tab.closest('.tabela-wrap,.tbl-wrap,.tb-wrap,.tabela-rolagem,.rolar,.calc-tabela-wrap') || tab;
      var btn = alvo.parentNode ? alvo.parentNode.querySelector(':scope > .cr-nc-mostrar[data-cr-nc-auto-mostrar="' + id + '"]') : null;
      if (nFora && !btn && alvo.parentNode) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cr-nc-mostrar';
        btn.setAttribute('data-cr-nc-auto-mostrar', id);
        btn.textContent = 'Mostrar todos';
        btn.style.margin = '0 0 10px';
        alvo.parentNode.insertBefore(btn, alvo);
      }
      if (btn) {
        btn.hidden = !nFora;
        btn.disabled = somenteLeituraAuto();
      }
      // Recalculo: rodapé, cards e percentuais
      var incluidas = linhas.filter(function (tr) { return !tr.classList.contains('cr-nc-fora'); });
      function somaColuna(col) {
        var total = 0, achou = false;
        incluidas.forEach(function (tr) {
          var cel = tr.children[col];
          var v = cel ? numeroCelula(cel.getAttribute('data-cr-nc-original') || cel.textContent) : null;
          if (v !== null) { total += v; achou = true; }
        });
        return achou ? total : null;
      }
      function mediaColuna(col) {
        var total = somaColuna(col);
        return total === null || !incluidas.length ? null : total / incluidas.length;
      }
      var totalCols = (tab.getAttribute('data-cr-nc-total-colunas') || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      var rodape = tab.querySelector('tfoot tr') ||
        Array.prototype.slice.call(tab.querySelectorAll('tbody tr')).filter(function (tr) {
          var td = tr.querySelector('td');
          return td && /^\s*total/i.test(td.textContent || '');
        })[0];
      if (rodape && totalCols.length) {
        if (!rodape.querySelector('td.cr-nc-col')) {
          var celR = document.createElement('td');
          celR.className = 'cr-nc-col';
          rodape.appendChild(celR);
        }
        totalCols.forEach(function (spec) {
          var partes = spec.split(':');
          var colSpec = partes[0].split('@');
          var col = Number(colSpec[0]);
          var cel = rodape.children[colSpec[1] === undefined ? col : Number(colSpec[1])];
          if (!cel) return;
          if (!cel.getAttribute('data-cr-nc-modelo')) cel.setAttribute('data-cr-nc-modelo', cel.textContent.trim());
          var valor = partes[1] === 'media' ? mediaColuna(col) : somaColuna(col);
          if (valor !== null) cel.textContent = formatarComo(cel.getAttribute('data-cr-nc-modelo'), valor);
        });
      }
      // Percentual renormalizado: data-cr-nc-pct="colPct:colValor"
      (tab.getAttribute('data-cr-nc-pct') || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (spec) {
        var partes = spec.split(':');
        var colPct = Number(partes[0]), colValor = Number(partes[1]);
        var base = somaColuna(colValor);
        linhas.forEach(function (tr) {
          var cel = tr.children[colPct];
          if (!cel) return;
          if (!cel.getAttribute('data-cr-nc-original')) cel.setAttribute('data-cr-nc-original', cel.textContent.trim());
          if (tr.classList.contains('cr-nc-fora')) { cel.textContent = cel.getAttribute('data-cr-nc-original'); return; }
          var v = numeroCelula(tr.children[colValor] ? tr.children[colValor].textContent : '');
          if (v !== null && base) cel.textContent = formatarComo(cel.getAttribute('data-cr-nc-original'), v / base * 100);
        });
      });
      document.querySelectorAll('[data-cr-nc-card]').forEach(function (el) {
        var spec = el.getAttribute('data-cr-nc-card') || '';
        var partes = spec.split(':');
        if (partes[0] !== id) return;
        if (!el.getAttribute('data-cr-nc-modelo')) el.setAttribute('data-cr-nc-modelo', el.textContent.trim() || '0');
        var valor = null;
        if (partes[1] === 'contagem') valor = incluidas.length;
        else if (partes[1] === 'contagem-texto') {
          var colT = Number(partes[2]), busca = normalizarNome(partes.slice(3).join(':'));
          valor = incluidas.filter(function (tr) {
            return tr.children[colT] && normalizarNome(tr.children[colT].textContent).indexOf(busca) !== -1;
          }).length;
        }
        else if (partes[2] === 'media') valor = mediaColuna(Number(partes[1]));
        else valor = somaColuna(Number(partes[1]));
        if (valor !== null) el.textContent = formatarComo(el.getAttribute('data-cr-nc-modelo'), valor);
      });
    } finally {
      tab.removeAttribute('data-cr-nc-aplicando');
    }
  }
  function varrerTabelasAuto() {
    document.querySelectorAll('table[data-cr-nc-tabela]').forEach(function (tab) {
      aplicarTabelaAuto(tab);
      var id = tab.getAttribute('data-cr-nc-tabela');
      if (!tabelasAuto[id]) {
        tabelasAuto[id] = true;
        var corpo = tab.querySelector('tbody');
        if (corpo) {
          var agendado = null;
          new MutationObserver(function (muts) {
            if (tab.getAttribute('data-cr-nc-aplicando') || agendado) return;
            var novaLinha = muts.some(function (m) {
              return Array.prototype.some.call(m.addedNodes, function (n) {
                return n.nodeType === 1 && (n.tagName === 'TR' || (n.querySelector && n.querySelector('tr')));
              });
            });
            if (!novaLinha) return;
            agendado = setTimeout(function () { agendado = null; aplicarTabelaAuto(tab); }, 60);
          }).observe(corpo, { childList: true });
        }
      }
    });
  }
  function ativarTabelasAuto() {
    if (!document.documentElement.hasAttribute('data-cr-no-calculo')) return;
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest || somenteLeituraAuto()) return;
      var mostrar = t.closest('[data-cr-nc-auto-mostrar]');
      if (mostrar) {
        var idM = mostrar.getAttribute('data-cr-nc-auto-mostrar');
        gravarForaAuto(idM, []);
        document.querySelectorAll('table[data-cr-nc-tabela="' + idM + '"]').forEach(aplicarTabelaAuto);
        return;
      }
      var b = t.closest('[data-cr-nc-auto-toggle]');
      if (!b) return;
      var id = b.getAttribute('data-cr-nc-tabela');
      var chave = b.getAttribute('data-cr-nc-chave');
      var fora = lerForaAuto(id);
      var i = fora.indexOf(chave);
      if (i === -1) fora.push(chave); else fora.splice(i, 1);
      gravarForaAuto(id, fora);
      document.querySelectorAll('table[data-cr-nc-tabela="' + id + '"]').forEach(aplicarTabelaAuto);
    });
    function iniciar() {
      varrerTabelasAuto();
      var agendado = null;
      new MutationObserver(function (muts) {
        var relevante = muts.some(function (m) {
          return Array.prototype.some.call(m.addedNodes, function (n) {
            return n.nodeType === 1 && !(n.classList && (n.classList.contains('cr-nc-mostrar') || n.classList.contains('cr-nc-col') || n.classList.contains('cr-nc-selo') || n.classList.contains('cr-nc-toggle'))) &&
              !(n.closest && n.closest('table[data-cr-nc-tabela]'));
          });
        });
        if (!relevante || agendado) return;
        agendado = setTimeout(function () { agendado = null; varrerTabelasAuto(); }, 120);
      }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  }
  window.crNoCalculo = {
    esc: escNC,
    normalizarNome: normalizarNome,
    usuario: usuarioNC,
    interruptor: interruptor,
    celula: celula,
    cabecalho: cabecalho,
    selo: selo,
    mostrarTodos: mostrarTodos,
    prepararPrintClone: prepararPrintClone,
    limparCloneExcel: limparCloneExcel,
    aplicarTabelaAuto: aplicarTabelaAuto,
    varrerTabelasAuto: varrerTabelasAuto,
    foraAuto: lerForaAuto
  };
  ativarTabelasAuto();
}
crInstalarNoCalculo();

// Ocultar e exibir tabelas e quadrantes (aprovado em 29/12/2026).
// Controle unico, ativado por tela com data-cr-ocultar no elemento html.
// Olho discreto oculta o quadrante de indicador, seta no titulo recolhe
// a tabela mantendo a contagem de linhas. A escolha fica no navegador,
// por tela e usuario, com padrao tudo visivel. Ocultar e so exibicao:
// calculo, salvamento e envio nao mudam, e card oculto continua
// contando nos totais. Print e impressao direta mostram apenas o que
// nao esta oculto, em todo o site. Documento gerado dos dados, como
// PDF, resumo em imagem e Excel, continua completo. Card de formulario ou de
// acao, tabela de documento e previa de e-mail ficam fora.
function crOcultarExibir() {
  if (!document.documentElement.hasAttribute('data-cr-ocultar')) return;
  var SELETOR_CARD = '.kpi,.calc-stat,.stat,.metric,.hero-stat,.fii-kpi-card,.ff-card,.res-card,.painel-card,.foco-stat,.tile,[data-cr-ocultar-card]';
  var FORA = '[data-sem-ocultar],.tab-dg,.suc-tab,.modal,.modal-pos,.overlay,#form-overlay,#login-overlay,dialog,[role="dialog"]';
  function usuario() {
    try {
      var bruto = localStorage.getItem('sb-segeufywrjmstfmfscdi-auth-token');
      var sessao = bruto ? JSON.parse(bruto) : null;
      var token = sessao && (sessao.access_token || (sessao.currentSession && sessao.currentSession.access_token));
      if (token) {
        var parte = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        var dados = JSON.parse(decodeURIComponent(escape(atob(parte))));
        if (dados && dados.sub) return String(dados.sub);
      }
    } catch (e) {}
    return 'sem-login';
  }
  var tela = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var chaveEstado = 'cr_ocultar_v1:' + usuario() + ':' + tela;
  var estado = { cards: [], tabelas: [] };
  try {
    var salvo = JSON.parse(localStorage.getItem(chaveEstado) || 'null');
    if (salvo && Array.isArray(salvo.cards) && Array.isArray(salvo.tabelas)) estado = salvo;
  } catch (e) {}
  function gravar() {
    try { localStorage.setItem(chaveEstado, JSON.stringify(estado)); } catch (e) {}
  }
  function normalizar(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }
  function texto(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function rotuloCard(el) {
    var r = el.querySelector('.kpi-rot,.calc-stat-label,.stat-label,.metric-label,.hero-stat-label,.fii-kpi-label,.ff-rot,.tile-tit,.card-titulo,h1,h2,h3,h4');
    var t = '';
    if (r) { var copia = r.cloneNode(true); copia.querySelectorAll('.tip-box,.tile-dica').forEach(function (x) { x.remove(); }); t = texto(copia); }
    if (!t) t = texto(el).split(' ').slice(0, 6).join(' ');
    return t || 'quadrante';
  }
  function tituloTabela(tab) {
    var cap = tab.querySelector('caption');
    if (texto(cap)) return texto(cap);
    var no = tab;
    for (var nivel = 0; nivel < 5 && no; nivel++) {
      var irmao = no.previousElementSibling;
      while (irmao) {
        if (/^(H1|H2|H3|H4)$/.test(irmao.tagName) && texto(irmao)) return texto(irmao);
        var tit = irmao.querySelector ? irmao.querySelector('.tile-tit,.card-titulo,h1,h2,h3,h4') : null;
        if (tit && texto(tit) && !irmao.querySelector('table')) return texto(tit);
        irmao = irmao.previousElementSibling;
      }
      no = no.parentElement;
      if (no) {
        var proprio = no.querySelector(':scope > .tile-tit,:scope > .card-titulo,:scope > h1,:scope > h2,:scope > h3,:scope > h4');
        if (proprio && texto(proprio)) return texto(proprio);
      }
    }
    var ths = tab.querySelectorAll('thead th');
    var nomes = [];
    for (var i = 0; i < Math.min(ths.length, 4); i++) nomes.push(texto(ths[i]));
    return nomes.join(' ') || 'Tabela';
  }
  function fora(el) { return !el || (el.closest && el.closest(FORA)); }
  function ehCard(el) {
    if (fora(el)) return false;
    if (el.querySelector('input,select,textarea,table,canvas')) return false;
    if (el.hasAttribute('data-cr-ocultar-card')) return true;
    var botoes = el.querySelectorAll('button,a[href]');
    for (var i = 0; i < botoes.length; i++) {
      if (!botoes[i].classList.contains('cr-oc-olho')) return false;
    }
    return true;
  }
  if (!document.getElementById('cr-oc-style')) {
    var st = document.createElement('style');
    st.id = 'cr-oc-style';
    st.textContent = '.cr-oc-card{position:relative;}.cr-oc-olho{position:absolute;top:6px;right:6px;z-index:5;width:30px;height:30px;border:none;border-radius:50%;background:transparent;color:#8A8A8A;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;opacity:.55;}.cr-oc-olho:hover,.cr-oc-olho:focus-visible{opacity:1;background:rgba(0,0,0,.06);color:#111;outline:2px solid #B8863E;outline-offset:1px;}.cr-oc-oculto{display:none!important;}.cr-oc-tab-barra{display:flex;align-items:center;gap:10px;width:100%;margin:14px 0 8px;padding:2px 0;}.cr-oc-tab-btn{display:inline-flex;align-items:center;gap:8px;background:none;border:none;cursor:pointer;font-family:inherit;font-size:13px;font-weight:700;color:inherit;padding:8px 6px;min-height:36px;text-align:left;max-width:100%;}.cr-oc-tab-btn:focus-visible{outline:2px solid #B8863E;outline-offset:2px;border-radius:8px;}.cr-oc-seta{display:inline-block;transition:transform .15s;font-size:11px;color:#B8863E;flex-shrink:0;}.cr-oc-tab-btn[aria-expanded="false"] .cr-oc-seta{transform:rotate(-90deg);}.cr-oc-tab-cont{font-size:12px;font-weight:500;color:#8A8A8A;white-space:nowrap;}.cr-oc-barra{position:fixed;left:16px;bottom:16px;z-index:9000;display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:calc(100vw - 32px);background:#111;color:#fff;border-radius:14px;padding:8px 10px;box-shadow:0 18px 44px rgba(0,0,0,.22);font-family:Poppins,Inter,"Segoe UI",Arial,sans-serif;font-size:12.5px;}.cr-oc-barra .cr-oc-rot{font-weight:700;color:#E8C98A;padding:0 4px;white-space:nowrap;}.cr-oc-barra button{background:#262626;color:#fff;border:1px solid #3A3A3A;border-radius:999px;cursor:pointer;font-family:inherit;font-size:12.5px;font-weight:600;padding:7px 12px;min-height:34px;}.cr-oc-barra button:hover{background:#333;}.cr-oc-barra button:focus-visible{outline:2px solid #E8C98A;outline-offset:2px;}.cr-oc-barra .cr-oc-ocultos{color:#E8C98A;font-weight:700;white-space:nowrap;padding:0 2px;}@media (max-width:640px){.cr-oc-barra{left:8px;bottom:8px;right:8px;max-width:none;}.cr-oc-barra .cr-oc-rot{display:none;}}@media print{.cr-oc-olho,.cr-oc-barra{display:none!important;}.cr-oc-tab-barra{display:none!important;}.cr-oc-tab-barra.cr-oc-recolhida{display:flex!important;}.cr-oc-tab-barra.cr-oc-recolhida .cr-oc-seta{display:none!important;}.cr-oc-tab-barra.cr-oc-recolhida .cr-oc-tab-btn{cursor:default;}}';
    (document.head || document.documentElement).appendChild(st);
  }
  var barra = null;
  function atualizarBarra() {
    var cards = document.querySelectorAll('[data-cr-oc-card]');
    var tabelas = document.querySelectorAll('[data-cr-oc-tabela]');
    if (!cards.length && !tabelas.length) {
      if (barra) barra.style.display = 'none';
      return;
    }
    if (!barra) {
      barra = document.createElement('div');
      barra.className = 'cr-oc-barra';
      barra.setAttribute('aria-label', 'Ocultar e exibir nesta tela');
      barra.innerHTML = '<span class="cr-oc-rot">Nesta tela</span>' +
        '<span class="cr-oc-ocultos" hidden></span>' +
        '<button type="button" data-cr-oc-acao="recolher">Recolher tabelas</button>' +
        '<button type="button" data-cr-oc-acao="expandir">Expandir tabelas</button>' +
        '<button type="button" data-cr-oc-acao="mostrar" hidden>Mostrar quadrantes ocultos</button>' +
        '<button type="button" data-cr-oc-acao="padrao">Voltar ao padrão</button>';
      barra.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-cr-oc-acao]') : null;
        if (!b) return;
        var acao = b.getAttribute('data-cr-oc-acao');
        if (acao === 'recolher' || acao === 'expandir') {
          estado.tabelas = acao === 'recolher'
            ? Array.prototype.map.call(document.querySelectorAll('[data-cr-oc-tabela]'), function (t) { return t.getAttribute('data-cr-oc-tabela'); })
            : [];
        } else if (acao === 'mostrar') {
          estado.cards = [];
        } else if (acao === 'padrao') {
          estado = { cards: [], tabelas: [] };
        }
        gravar();
        aplicar();
      });
      document.body.appendChild(barra);
    }
    barra.style.display = '';
    var ocultos = document.querySelectorAll('[data-cr-oc-card].cr-oc-oculto').length;
    var rot = barra.querySelector('.cr-oc-ocultos');
    rot.hidden = !ocultos;
    rot.textContent = ocultos ? ocultos + (ocultos === 1 ? ' quadrante oculto' : ' quadrantes ocultos') : '';
    barra.querySelector('[data-cr-oc-acao="mostrar"]').hidden = !ocultos;
    barra.querySelector('[data-cr-oc-acao="recolher"]').hidden = !tabelas.length;
    barra.querySelector('[data-cr-oc-acao="expandir"]').hidden = !tabelas.length;
  }
  function aplicar() {
    document.querySelectorAll('[data-cr-oc-card]').forEach(function (el) {
      el.classList.toggle('cr-oc-oculto', estado.cards.indexOf(el.getAttribute('data-cr-oc-card')) !== -1);
    });
    document.querySelectorAll('[data-cr-oc-tabela]').forEach(function (alvo) {
      var recolhida = estado.tabelas.indexOf(alvo.getAttribute('data-cr-oc-tabela')) !== -1;
      alvo.classList.toggle('cr-oc-oculto', recolhida);
      var barraTab = alvo.previousElementSibling && alvo.previousElementSibling.classList &&
        alvo.previousElementSibling.classList.contains('cr-oc-tab-barra') ? alvo.previousElementSibling : null;
      if (barraTab) barraTab.classList.toggle('cr-oc-recolhida', recolhida);
      var btn = barraTab ? barraTab.querySelector('.cr-oc-tab-btn') : null;
      if (btn) btn.setAttribute('aria-expanded', recolhida ? 'false' : 'true');
    });
    atualizarBarra();
  }
  function varrer() {
    if (!document.body) return;
    var contagem = {};
    document.querySelectorAll(SELETOR_CARD).forEach(function (el) {
      if (!ehCard(el)) return;
      if (el.parentElement && el.parentElement.closest('[data-cr-oc-card]')) return;
      var base = 'card:' + normalizar(rotuloCard(el));
      contagem[base] = (contagem[base] || 0) + 1;
      var chave = base + ':' + contagem[base];
      if (el.getAttribute('data-cr-oc-card') === chave && el.querySelector(':scope > .cr-oc-olho')) return;
      el.setAttribute('data-cr-oc-card', chave);
      el.classList.add('cr-oc-card');
      if (!el.querySelector(':scope > .cr-oc-olho')) {
        var olho = document.createElement('button');
        olho.type = 'button';
        olho.className = 'cr-oc-olho';
        olho.title = 'Ocultar este quadrante';
        olho.setAttribute('aria-label', 'Ocultar quadrante ' + rotuloCard(el));
        olho.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        olho.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var k = el.getAttribute('data-cr-oc-card');
          if (estado.cards.indexOf(k) === -1) estado.cards.push(k);
          gravar();
          aplicar();
        });
        el.appendChild(olho);
      }
    });
    var contTab = {};
    document.querySelectorAll('table').forEach(function (tab) {
      if (fora(tab)) return;
      var alvo = tab;
      var WRAPS = ['tabela-wrap','tbl-wrap','tb-wrap','cp-table-wrap','focus-table-wrap','basileia-table-wrap','td-table-wrap','calc-tabela-wrap','tabela-rolagem','rolar'];
      var anc = tab.parentElement;
      for (var w = 0; w < 3 && anc; w++) {
        if (WRAPS.some(function (c) { return anc.classList.contains(c); })) alvo = anc;
        anc = anc.parentElement;
      }
      if (fora(alvo)) return;
      var titulo = tituloTabela(tab);
      var base = 'tabela:' + normalizar(titulo);
      contTab[base] = (contTab[base] || 0) + 1;
      var chave = base + ':' + contTab[base];
      var linhas = tab.querySelectorAll('tbody tr').length || Math.max(tab.querySelectorAll('tr').length - 1, 0);
      var barraTab = alvo.previousElementSibling;
      if (!(barraTab && barraTab.classList.contains('cr-oc-tab-barra'))) {
        barraTab = document.createElement('div');
        barraTab.className = 'cr-oc-tab-barra';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cr-oc-tab-btn';
        btn.setAttribute('aria-expanded', 'true');
        btn.innerHTML = '<span class="cr-oc-seta" aria-hidden="true">▾</span><span class="cr-oc-tab-tit"></span><span class="cr-oc-tab-cont"></span>';
        btn.addEventListener('click', function () {
          var k = alvo.getAttribute('data-cr-oc-tabela');
          var i = estado.tabelas.indexOf(k);
          if (i === -1) estado.tabelas.push(k); else estado.tabelas.splice(i, 1);
          gravar();
          aplicar();
        });
        barraTab.appendChild(btn);
        alvo.parentNode.insertBefore(barraTab, alvo);
      }
      alvo.setAttribute('data-cr-oc-tabela', chave);
      var btn2 = barraTab.querySelector('.cr-oc-tab-btn');
      btn2.querySelector('.cr-oc-tab-tit').textContent = titulo;
      btn2.querySelector('.cr-oc-tab-cont').textContent = linhas + (linhas === 1 ? ' linha' : ' linhas');
      btn2.setAttribute('aria-label', 'Recolher ou expandir tabela ' + titulo);
    });
    aplicar();
  }
  var agendado = null;
  function agendar() {
    if (agendado) return;
    agendado = setTimeout(function () { agendado = null; varrer(); }, 120);
  }
  function iniciar() {
    varrer();
    new MutationObserver(function (muts) {
      var relevante = muts.some(function (m) {
        return Array.prototype.some.call(m.addedNodes, function (n) {
          return n.nodeType === 1 && !(n.classList && (n.classList.contains('cr-oc-barra') || n.classList.contains('cr-oc-tab-barra') || n.classList.contains('cr-oc-olho')));
        });
      });
      if (relevante) agendar();
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.crOcultarAplicar = aplicar;
  // Documento gerado a partir de clone da tela, como Excel exportado,
  // sai completo: remove controles e desfaz o oculto apenas no clone.
  window.crOcultarLimparClone = function (raiz) {
    if (!raiz || !raiz.querySelectorAll) return raiz;
    if (window.crMarcarCelula) crMarcarCelula.limparClone(raiz);
    if (window.crNoCalculo) crNoCalculo.limparCloneExcel(raiz);
    raiz.querySelectorAll('.cr-oc-olho,.cr-oc-tab-barra,.cr-oc-barra').forEach(function (x) { x.remove(); });
    if (raiz.classList) raiz.classList.remove('cr-oc-oculto');
    raiz.querySelectorAll('.cr-oc-oculto').forEach(function (x) { x.classList.remove('cr-oc-oculto'); });
    return raiz;
  };
  // Print de secao mostra apenas o que nao esta oculto, padrao do site
  // inteiro: quadrante oculto e tabela recolhida saem do clone, os
  // controles nunca aparecem e a tabela recolhida deixa so titulo e
  // contagem, como esta visivel na tela. Retorna null quando a raiz do
  // print e a propria tabela recolhida, para a tela avisar e nao gerar
  // imagem vazia.
  window.crOcultarPrepararPrintClone = function (raiz) {
    if (!raiz || !raiz.querySelectorAll) return raiz;
    if (raiz.classList && raiz.classList.contains('cr-oc-oculto')) return null;
    raiz.querySelectorAll('.cr-oc-olho,.cr-oc-barra').forEach(function (x) { x.remove(); });
    raiz.querySelectorAll('.cr-oc-tab-barra').forEach(function (barraTab) {
      var alvo = barraTab.nextElementSibling;
      var recolhida = barraTab.classList.contains('cr-oc-recolhida') ||
        (alvo && alvo.classList && alvo.classList.contains('cr-oc-oculto'));
      if (!recolhida) { barraTab.remove(); return; }
      var btn = barraTab.querySelector('.cr-oc-tab-btn');
      if (btn) {
        var titulo = document.createElement('div');
        titulo.className = 'cr-oc-tab-btn';
        titulo.style.cursor = 'default';
        btn.querySelectorAll('.cr-oc-tab-tit,.cr-oc-tab-cont').forEach(function (x) { titulo.appendChild(x); });
        btn.replaceWith(titulo);
      }
    });
    raiz.querySelectorAll('.cr-oc-oculto').forEach(function (x) { x.remove(); });
    if (window.crNoCalculo) crNoCalculo.prepararPrintClone(raiz);
    return raiz;
  };
  window.crOcultarVarrer = varrer;
}
crOcultarExibir();


// Marcar célula com botão direito (aprovado em 29/12/2026). Controle
// único compartilhado, ativo em toda tela que carrega este arquivo:
// botão direito marca e desmarca qualquer célula de tabela de tela,
// sem abrir o menu do navegador nela. Fora de tabela o menu continua
// normal. A marca é anotação temporária da sessão de leitura: não
// salva no banco nem no navegador, não persiste entre clientes,
// sessões ou aparelhos, e sobrevive a recolher tabela, ocultar
// quadrante e rerender da mesma tela pela chave de tabela, linha e
// coluna. Print de seção e impressão direta levam a marca, junto com
// print só com o não oculto e a coluna No cálculo fora. Documento
// gerado, como PDF e Excel, sai sem marca. Fora: documento, imagem
// gerada, diálogo e célula com campo de formulário. Celular sem
// toque longo nesta etapa, só mouse e teclado.
function crInstalarMarcarCelula() {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  var FORA_MC = '[data-sem-ocultar],.tab-dg,.suc-tab,.modal,.modal-pos,.overlay,#form-overlay,#login-overlay,dialog,[role="dialog"]';
  var marcadas = {};
  var barra = null;
  if (document.head && !document.getElementById('cr-mc-style')) {
    var st = document.createElement('style');
    st.id = 'cr-mc-style';
    st.textContent =
      'td.cr-mc-marcada,th.cr-mc-marcada{background:#f6dc8a!important;color:#241a02!important;font-weight:700;box-shadow:inset 0 0 0 2px #c9a227;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
      'td.cr-mc-marcada .pos,td.cr-mc-marcada .positivo,th.cr-mc-marcada .pos{color:#0b6b2f!important;}' +
      'td.cr-mc-marcada .neg,td.cr-mc-marcada .negativo,th.cr-mc-marcada .neg{color:#b42318!important;}' +
      'tr.cr-nc-fora td.cr-mc-marcada,tr.cr-nc-fora th.cr-mc-marcada{opacity:1;}' +
      'td[data-cr-mc-chave]:focus-visible,th[data-cr-mc-chave]:focus-visible{outline:2px solid #c9a227;outline-offset:-2px;}' +
      '.cr-mc-barra{position:fixed;right:16px;bottom:16px;z-index:9001;display:flex;align-items:center;gap:8px;background:#111;color:#fff;border-radius:14px;padding:8px 10px;box-shadow:0 18px 44px rgba(0,0,0,.22);font-family:Poppins,Inter,"Segoe UI",Arial,sans-serif;font-size:12.5px;}' +
      '.cr-mc-barra .cr-mc-cont{font-weight:700;color:#E8C98A;white-space:nowrap;padding:0 2px;}' +
      '.cr-mc-barra button{background:#262626;color:#fff;border:1px solid #3A3A3A;border-radius:999px;cursor:pointer;font-family:inherit;font-size:12.5px;font-weight:600;padding:7px 12px;min-height:34px;}' +
      '.cr-mc-barra button:hover{background:#333;}' +
      '.cr-mc-barra button:focus-visible{outline:2px solid #E8C98A;outline-offset:2px;}' +
      '@media (max-width:640px){.cr-mc-barra{right:8px;bottom:64px;}}' +
      '@media print{.cr-mc-barra{display:none!important;}}';
    document.head.appendChild(st);
  }
  function normalizar(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }
  function texto(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function contexto() {
    var sel = document.getElementById('sel-cliente');
    return sel ? String(sel.value || '') : '';
  }
  function elegivel(cel) {
    if (!cel || !cel.closest) return false;
    if (cel.classList && cel.classList.contains('cr-nc-col')) return false;
    if (cel.closest(FORA_MC)) return false;
    if (cel.querySelector && cel.querySelector('input,select,textarea,[contenteditable="true"]')) return false;
    var tab = cel.closest('table');
    return !!(tab && !tab.closest(FORA_MC));
  }
  function tituloTabela(tab) {
    var cap = tab.querySelector('caption');
    if (texto(cap)) return texto(cap);
    var no = tab;
    for (var nivel = 0; nivel < 5 && no; nivel++) {
      var irmao = no.previousElementSibling;
      while (irmao) {
        if (/^(H1|H2|H3|H4)$/.test(irmao.tagName) && texto(irmao) &&
            !irmao.classList.contains('cr-oc-tab-barra')) return texto(irmao);
        var tit = irmao.querySelector ? irmao.querySelector('.tile-tit,.card-titulo,h1,h2,h3,h4') : null;
        if (tit && texto(tit) && !irmao.querySelector('table')) return texto(tit);
        irmao = irmao.previousElementSibling;
      }
      no = no.parentElement;
      if (no) {
        var proprio = no.querySelector(':scope > .tile-tit,:scope > .card-titulo,:scope > h1,:scope > h2,:scope > h3,:scope > h4');
        if (proprio && texto(proprio)) return texto(proprio);
      }
    }
    var ths = tab.querySelectorAll('thead th');
    var nomes = [];
    for (var i = 0; i < Math.min(ths.length, 4); i++) nomes.push(texto(ths[i]));
    return nomes.join(' ') || 'Tabela';
  }
  function idTabela(tab, contagem) {
    var alvo = tab.closest ? tab.closest('[data-cr-oc-tabela]') : null;
    var base = (alvo && alvo.getAttribute('data-cr-oc-tabela')) ||
      tab.getAttribute('data-cr-nc-tabela') ||
      ('tabela:' + normalizar(tituloTabela(tab)));
    contagem[base] = (contagem[base] || 0) + 1;
    return base + '#' + contagem[base];
  }
  function idLinha(tr, contagem) {
    if (!tr) return 'linha';
    if (tr.closest && tr.closest('thead')) return 'cabecalho';
    var bruto = tr.getAttribute('data-id') || tr.getAttribute('data-cr-nc-chave') || '';
    if (!bruto) {
      var primeira = tr.querySelector('td,th');
      var copia = primeira ? primeira.cloneNode(true) : null;
      if (copia) copia.querySelectorAll('.cr-nc-selo,.cr-oc-olho').forEach(function (x) { x.remove(); });
      bruto = copia ? texto(copia) : '';
    }
    var base = normalizar(bruto) || 'linha';
    contagem[base] = (contagem[base] || 0) + 1;
    return base + '#' + contagem[base];
  }
  function idColuna(tab, cel) {
    var indice = cel.cellIndex || 0;
    var cab = tab.querySelectorAll('thead th')[indice];
    return indice + ':' + normalizar(cab ? texto(cab) : '');
  }
  function atualizarBarra() {
    var total = Object.keys(marcadas).length;
    if (!total) {
      if (barra) barra.style.display = 'none';
      return;
    }
    if (!barra) {
      barra = document.createElement('div');
      barra.className = 'cr-mc-barra';
      barra.setAttribute('aria-label', 'Células marcadas nesta tela');
      barra.innerHTML = '<span class="cr-mc-cont" aria-live="polite"></span>' +
        '<button type="button" data-cr-mc-limpar="1">Limpar marcas</button>';
      barra.addEventListener('click', function (ev) {
        if (ev.target.closest && ev.target.closest('[data-cr-mc-limpar]')) limpar();
      });
      document.body.appendChild(barra);
    }
    barra.style.display = '';
    barra.querySelector('.cr-mc-cont').textContent =
      total + (total === 1 ? ' célula marcada' : ' células marcadas');
  }
  function limpar() {
    marcadas = {};
    document.querySelectorAll('.cr-mc-marcada').forEach(function (x) {
      x.classList.remove('cr-mc-marcada');
    });
    atualizarBarra();
  }
  function alternar(chave) {
    if (marcadas[chave]) delete marcadas[chave];
    else marcadas[chave] = true;
    document.querySelectorAll('[data-cr-mc-chave="' + chave + '"]').forEach(function (cel) {
      cel.classList.toggle('cr-mc-marcada', !!marcadas[chave]);
    });
    atualizarBarra();
  }
  function varrer() {
    if (!document.body) return;
    var contTab = {};
    document.querySelectorAll('table').forEach(function (tab) {
      if (tab.closest && tab.closest(FORA_MC)) return;
      var idTab = idTabela(tab, contTab);
      var contLinha = {};
      tab.querySelectorAll('tr').forEach(function (tr) {
        var idLin = idLinha(tr, contLinha);
        Array.prototype.forEach.call(tr.children, function (cel) {
          if (cel.tagName !== 'TD' && cel.tagName !== 'TH') return;
          if (!elegivel(cel)) {
            cel.classList.remove('cr-mc-marcada');
            cel.removeAttribute('data-cr-mc-chave');
            return;
          }
          var chave = contexto() + '|' + idTab + '|' + idLin + '|' + idColuna(tab, cel);
          cel.setAttribute('data-cr-mc-chave', chave);
          if (!cel.hasAttribute('tabindex')) cel.setAttribute('tabindex', '-1');
          if (!cel.hasAttribute('title')) cel.title = 'Botão direito ou tecla M para marcar';
          cel.classList.toggle('cr-mc-marcada', !!marcadas[chave]);
        });
      });
    });
    atualizarBarra();
  }
  document.addEventListener('contextmenu', function (ev) {
    var cel = ev.target && ev.target.closest ? ev.target.closest('td,th') : null;
    if (!elegivel(cel)) return;
    ev.preventDefault();
    var chave = cel.getAttribute('data-cr-mc-chave');
    if (!chave) { varrer(); chave = cel.getAttribute('data-cr-mc-chave'); }
    if (chave) alternar(chave);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key !== 'm' && ev.key !== 'M') return;
    var cel = ev.target && ev.target.closest ? ev.target.closest('td,th') : null;
    if (!elegivel(cel)) return;
    ev.preventDefault();
    var chave = cel.getAttribute('data-cr-mc-chave');
    if (!chave) { varrer(); chave = cel.getAttribute('data-cr-mc-chave'); }
    if (chave) alternar(chave);
  });
  // Trocar de cliente limpa as marcas: marca de leitura não atravessa
  // de um cliente para outro.
  document.addEventListener('change', function (ev) {
    if (ev.target && ev.target.id === 'sel-cliente') limpar();
  });
  var agendado = null;
  function iniciar() {
    varrer();
    new MutationObserver(function (muts) {
      var relevante = muts.some(function (m) {
        return Array.prototype.some.call(m.addedNodes, function (n) {
          return n.nodeType === 1 && !(n.classList && n.classList.contains('cr-mc-barra'));
        });
      });
      if (!relevante || agendado) return;
      agendado = setTimeout(function () { agendado = null; varrer(); }, 120);
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
  window.crMarcarCelula = {
    limpar: limpar,
    varrer: varrer,
    total: function () { return Object.keys(marcadas).length; },
    // Documento gerado a partir de clone da tela, como Excel
    // exportado, sai sem marca. Print usa o caminho próprio e mantém.
    limparClone: function (raiz) {
      if (!raiz || !raiz.querySelectorAll) return raiz;
      if (raiz.classList) raiz.classList.remove('cr-mc-marcada');
      raiz.querySelectorAll('.cr-mc-marcada').forEach(function (x) {
        x.classList.remove('cr-mc-marcada');
      });
      raiz.querySelectorAll('.cr-mc-barra').forEach(function (x) { x.remove(); });
      return raiz;
    }
  };
}
crInstalarMarcarCelula();
