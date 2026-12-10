// Gera o PDF do diagnóstico no próprio navegador e o entrega às telas de envio, sem download.
// A fila fica somente neste computador (IndexedDB) e expira em três dias.
var FilaEnvio = (function () {
  var VALIDADE = 3 * 24 * 60 * 60 * 1000;
  function banco() {
    return new Promise(function (ok, falha) {
      var p = indexedDB.open('fi_envio', 1);
      p.onupgradeneeded = function () { p.result.createObjectStore('fila', { keyPath: 'chave' }); };
      p.onsuccess = function () { ok(p.result); };
      p.onerror = function () { falha(p.error); };
    });
  }
  function operar(modo, acao) {
    return banco().then(function (db) {
      return new Promise(function (ok, falha) {
        var t = db.transaction('fila', modo), r = acao(t.objectStore('fila'));
        t.oncomplete = function () { db.close(); ok(r && r.result); };
        t.onerror = function () { db.close(); falha(t.error); };
      });
    });
  }
  // um arquivo por cliente e por tipo: gerar de novo substitui o anterior
  function guardar(item) {
    item.chave = item.cliente + '|' + item.tipo;
    item.quando = Date.now();
    return operar('readwrite', function (s) { s.put(item); });
  }
  function apagar(chave) { return operar('readwrite', function (s) { s.delete(chave); }); }
  function listar() {
    return operar('readonly', function (s) { return s.getAll(); }).then(function (todos) {
      var agora = Date.now();
      return (todos || []).filter(function (i) {
        if (agora - i.quando < VALIDADE) return true;
        apagar(i.chave); return false;
      });
    });
  }

  // ── PDF: cada página é desenhada pelo próprio navegador e gravada como imagem ──
  function desenhar(css, slide) {
    var L = slide.offsetWidth, A = slide.offsetHeight, ESCALA = 1.7;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + L * ESCALA + '" height="' + A * ESCALA + '" viewBox="0 0 ' + L + ' ' + A + '"><foreignObject width="' + L + '" height="' + A + '">' +
      '<body xmlns="http://www.w3.org/1999/xhtml" style="margin:0;background:#fff"><style><![CDATA[' + css + '.slide{margin:0!important;box-shadow:none!important}]]></style>' +
      new XMLSerializer().serializeToString(slide) + '</body></foreignObject></svg>';
    return new Promise(function (ok, falha) {
      var img = new Image();
      img.onload = function () {
        var cv = document.createElement('canvas');
        cv.width = Math.round(L * ESCALA); cv.height = Math.round(A * ESCALA);
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        ok({ w: cv.width, h: cv.height, jpg: atob(cv.toDataURL('image/jpeg', 0.9).split(',')[1]) });
      };
      img.onerror = function () { falha(new Error('Não foi possível desenhar uma página.')); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }
  function montarPdf(paginas) {
    var partes = ['%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'], posicao = partes[0].length, inicio = [];
    function objeto(n, corpo) {
      inicio[n] = posicao;
      var t = n + ' 0 obj\n' + corpo + '\nendobj\n';
      partes.push(t); posicao += t.length;
    }
    function fluxo(dicionario, dados) { return '<<' + dicionario + ' /Length ' + dados.length + '>>\nstream\n' + dados + '\nendstream'; }
    var filhos = paginas.map(function (p, i) { return (3 + i * 3) + ' 0 R'; });
    objeto(1, '<</Type /Catalog /Pages 2 0 R>>');
    objeto(2, '<</Type /Pages /Count ' + paginas.length + ' /Kids [' + filhos.join(' ') + ']>>');
    paginas.forEach(function (p, i) {
      var n = 3 + i * 3;
      // A4 em paisagem
      objeto(n, '<</Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources <</XObject <</I ' + (n + 2) + ' 0 R>>>> /Contents ' + (n + 1) + ' 0 R>>');
      objeto(n + 1, fluxo('', 'q 841.89 0 0 595.28 0 0 cm /I Do Q'));
      objeto(n + 2, fluxo('/Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', p.jpg));
    });
    var total = 3 + paginas.length * 3, tabela = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var i = 1; i < total; i++) tabela += String(inicio[i]).padStart(10, '0') + ' 00000 n \n';
    partes.push(tabela + 'trailer\n<</Size ' + total + ' /Root 1 0 R>>\nstartxref\n' + posicao + '\n%%EOF');
    var texto = partes.join(''), bytes = new Uint8Array(texto.length);
    for (var k = 0; k < texto.length; k++) bytes[k] = texto.charCodeAt(k) & 255;
    return new Blob([bytes], { type: 'application/pdf' });
  }
  // html: o mesmo documento da impressão; ajustar: reduz o conteúdo que passaria do rodapé
  function pdfDePaginas(html, ajustar, aviso) {
    var quadro = document.createElement('iframe');
    quadro.setAttribute('aria-hidden', 'true');
    quadro.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:900px;border:0;';
    document.body.appendChild(quadro);
    var doc = quadro.contentDocument;
    doc.open(); doc.write(html); doc.close();
    var css = Array.prototype.map.call(doc.querySelectorAll('style'), function (s) { return s.textContent; }).join('\n');
    var paginas = [];
    return (doc.fonts ? doc.fonts.ready : Promise.resolve()).then(function () {
      try { ajustar(doc); } catch (e) {}
      var slides = Array.prototype.slice.call(doc.querySelectorAll('.slide'));
      return slides.reduce(function (antes, s, i) {
        return antes.then(function () {
          if (aviso) aviso(i + 1, slides.length);
          return desenhar(css, s).then(function (p) { paginas.push(p); });
        });
      }, Promise.resolve());
    }).then(function () { quadro.remove(); return montarPdf(paginas); }, function (e) { quadro.remove(); throw e; });
  }
  function paraDataUrl(blob) {
    return new Promise(function (ok, falha) {
      var l = new FileReader();
      l.onload = function () { ok(l.result); };
      l.onerror = function () { falha(l.error); };
      l.readAsDataURL(blob);
    });
  }
  return { guardar: guardar, apagar: apagar, listar: listar, pdfDePaginas: pdfDePaginas, paraDataUrl: paraDataUrl };
})();
