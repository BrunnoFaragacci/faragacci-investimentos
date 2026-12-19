// Faragacci Investimentos — indicadores compartilhados (window.CR_IND),
// usados pela Consolidação de Carteira via window.opener.CR_IND e pela
// Análise de Carteira. Extraído do index.html no fatiamento (lote 7) para
// a Análise poder sair da página principal sem quebrar a Consolidação.
'use strict';
var __CR_SB_URL = 'https://segeufywrjmstfmfscdi.supabase.co';
var __CR_SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNlZ2V1Znl3cmptc3RmbWZzY2RpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4MzY0OTgsImV4cCI6MjA5ODQxMjQ5OH0.TUrp35SEI2NXdU1ZY7IEcdRm8VLLfLwAVWUtqjafElI';
  function formatarNumero(valor, decimais) {
    return Number(valor).toLocaleString('pt-BR', {
      minimumFractionDigits: decimais,
      maximumFractionDigits: decimais
    });
  }

  function formatarCompacto(valor) {
    if (typeof valor !== 'number' || isNaN(valor)) return '—';
    var abs = Math.abs(valor);
    var sinal = valor < 0 ? '-' : '';
    if (abs >= 1e9) return sinal + 'R$ ' + formatarNumero(abs / 1e9, 2) + ' bi';
    if (abs >= 1e6) return sinal + 'R$ ' + formatarNumero(abs / 1e6, 2) + ' mi';
    if (abs >= 1e3) return sinal + 'R$ ' + formatarNumero(abs / 1e3, 2) + ' k';
    return sinal + 'R$ ' + formatarNumero(abs, 2);
  }

  function normalizar(texto) {
    return String(texto === undefined || texto === null ? '' : texto)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  }

  // ===================== Tabelas orden\u00e1veis/filtr\u00e1veis (gen\u00e9rico) =====================
  // Utilit\u00e1rio reaproveit\u00e1vel por qualquer tabela do site (n\u00e3o s\u00f3 a An\u00e1lise de
  // Carteira): clicar num cabe\u00e7alho ordena a tabela por aquela coluna
  // (crescente/decrescente, com seta indicando o sentido); um <input> opcional

  var _cetipadosBaseCache = null;

  function carregarCetipados() {
    if (_cetipadosBaseCache) return Promise.resolve(_cetipadosBaseCache);
    return fetch(__CR_SB_URL + '/rest/v1/fundos_cetipados?select=*', {
      headers: { 'apikey': __CR_SB_KEY, 'Authorization': 'Bearer ' + __CR_SB_KEY }
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      _cetipadosBaseCache = Array.isArray(data) ? data : [];
      return _cetipadosBaseCache;
    })
    .catch(function() { return []; });
  }

  /* ===================== UTILITÁRIOS ===================== */

  function parseUltimosEventos(bruto) {
    if (!bruto) return null;
    if (Array.isArray(bruto)) return bruto;
    try {
      var parsed = JSON.parse(bruto);
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  // Um item extraído da seção "Fundos de Investimento(s)"/"Fundos
  // Alternativos" da planilha só é de fato um Fundo Cetipado se estiver
  // cadastrado na base do site (fundos_cetipados) — a seção da planilha
  // sozinha não garante isso; pode ser qualquer fundo de investimento sem
  // cotação pública que o site não tem por que rastrear. Usada em todo
  // lugar que precisa saber "isso é realmente um Cetipado, ou só um fundo
  // de investimento qualquer que a planilha trouxe?".
  function encontrarFundoNoCadastro(nomeFundo, base) {
    var nomeNorm = normalizar(nomeFundo);
    return base.find(function(b) {
      var bNorm = normalizar(b.nome);
      return bNorm === nomeNorm || bNorm.indexOf(nomeNorm) !== -1 || nomeNorm.indexOf(bNorm) !== -1;
    }) || null;
  }

  function combinarComBaseCetipados(fundosExtraidos) {
    if (!fundosExtraidos.length) return Promise.resolve([]);
    return carregarCetipados().then(function(base) {
      return fundosExtraidos.map(function(fundo) {
        var match = encontrarFundoNoCadastro(fundo.nome, base);
        return {
          nome:              fundo.nome,
          ticker:            match ? match.ticker           : null,
          qtdCotas:          fundo.qtdCotas,
          valorCotaPlanilha: fundo.valorCotaPlanilha,
          valorCotaBase:     match ? (match.cota || match.valor_cota) : null,
          posicao:           fundo.posicao,
          valorLiquido:      fundo.valorLiquido,
          valorAplicado:     fundo.valorAplicado,
          // "Data da aplicação" não vem da planilha — usa a "Data de início"
          // cadastrada para o fundo (fundos_cetipados.data_inicio), já que
          // esses fundos costumam ser subscritos na oferta inicial.
          dataAplicacao:     match ? match.data_inicio : null,
          rentabilidadeLiquida: fundo.rentabilidadeLiquida,
          rentabilidadeBruta:   fundo.rentabilidadeBruta,
          diaPagamento:      match ? (match.diaPagamento || match.dia_pagamento) : null,
          tipo:              match ? match.tipo             : null,
          gestora:           match ? match.gestora          : null,
          estrategia:        match ? match.estrategia       : null,
          ativos:            match ? match.ativos           : null,
          tamanho_mm:        match ? match.tamanho_mm       : null,
          lamina_url:        match ? match.lamina_url       : null,
          // O nome da coluna no Supabase é "rentabilidade_alvo" (snake_case);
          // manter o fallback para "rentabilidadeAlvo" por segurança, mas o
          // valor real sempre vem do primeiro.
          rentabilidadeAlvo: match ? (match.rentabilidade_alvo || match.rentabilidadeAlvo) : null,
          ultimosEventos:    match ? parseUltimosEventos(match.ultimos_eventos) : null,
          encontradoNaBase:  !!match
        };
      })
      // Só entram na análise fundos que realmente existem no cadastro de
      // Fundos Cetipados (fundos_cetipados) — itens sem correspondência na
      // base (nome não encontrado) são descartados aqui, em vez de aparecer
      // na tabela com quase todos os campos como "Não disponível".
      .filter(function(f) { return f.encontradoNaBase; });
    });
  }

  // ---------- Previdência Privada, COE e Tesouro Direto (novo modelo) ----------
  // As três só existem no novo modelo de planilha (o modelo antigo não traz
  // essas categorias no extrato de posição consolidada), por isso não têm
  // uma versão "modelo antigo" a mesclar — encontrarMacroSecaoNovoFormato
  // simplesmente não encontra nada quando a planilha é do modelo antigo, e as
  // funções abaixo retornam array vazio nesse caso.

  var CREDITO_PRIVADO_EMISSORES = [
    { chaves: ['CSN MINERACAO','CSN MINERAÇÃO','CSNM'], cnpj8: '08902291' },
    { chaves: ['CSN'], cnpj8: '33042730' },
    { chaves: ['ORIGEM ENERGIA','ORIGEM'], cnpj8: '32021201' },
    { chaves: ['MINERVA'], cnpj8: '67620377' },
    { chaves: ['SIMPAR'], cnpj8: '07415333' },
    { chaves: ['MRV'], cnpj8: '08343492' },
    { chaves: ['JHSF'], cnpj8: '08294224' },
    { chaves: ['DIRECIONAL'], cnpj8: '16614075' },
    { chaves: ['TRISUL'], cnpj8: '08811643' },
    { chaves: ['KLABIN'], cnpj8: '89637490' },
    { chaves: ['VALE'], cnpj8: '33592510' },
    { chaves: ['USIMINAS','USIM'], cnpj8: '60894730' },
    { chaves: ['AEGEA'], cnpj8: '08827501' },
    { chaves: ['EQUATORIAL'], cnpj8: '03220438' },
    { chaves: ['JSL'], cnpj8: '52548435' },
    { chaves: ['MOVIDA'], cnpj8: '21314559' },
    { chaves: ['VAMOS'], cnpj8: '23373000' },
    { chaves: ['NATURA'], cnpj8: '71673990' },
    { chaves: ['CAMIL'], cnpj8: '64904295' },
    { chaves: ['JBS'], cnpj8: '02916265' },
    { chaves: ['BRASKEM'], cnpj8: '42150391' },
    { chaves: ['RAIZEN','RAÍZEN'], cnpj8: '33453598' },
    { chaves: ['CYRELA'], cnpj8: '73178600' },
    { chaves: ['EVEN'], cnpj8: '43470988' },
    { chaves: ['LOCALIZA'], cnpj8: '16670085' },
    { chaves: ['SABESP'], cnpj8: '43776517' },
    { chaves: ['CEMIG'], cnpj8: '17155730' },
    { chaves: ['COPEL'], cnpj8: '76483817' },
    { chaves: ['ENERGISA'], cnpj8: '00864214' },
    { chaves: ['ENGIE'], cnpj8: '02474103' },
    { chaves: ['MARFRIG','MBRF'], cnpj8: '03853896' },
    { chaves: ['MERCANTIL DO BRASIL','BMERC'], cnpj8: '17184037' },
    { chaves: ['J MACEDO','MACEDO'], cnpj8: '14998371' },
    { chaves: ['BRF'], cnpj8: '01838723' },
    { chaves: ['ASSAI','SENDAS'], cnpj8: '06057223' },
    { chaves: ['GPA','PAO DE ACUCAR'], cnpj8: '47508411' },
    { chaves: ['ZAMP'], cnpj8: '13574594' },
    { chaves: ['JALLES'], cnpj8: '02635522' },
    { chaves: ['SAO MARTINHO'], cnpj8: '51466860' },
    { chaves: ['BRK AMBIENTAL','BRK'], cnpj8: '24396489' },
    { chaves: ['CTEEP','ISA ENERGIA','ISA CTEEP'], cnpj8: '02998611' },
    { chaves: ['ENEVA'], cnpj8: '04423567' },
    { chaves: ['NEOENERGIA'], cnpj8: '01083200' },
    { chaves: ['IGUA SANEAMENTO','IGUA'], cnpj8: '08159965' },
    { chaves: ['RIO+ SANEAMENTO','RIO MAIS SANEAMENTO'], cnpj8: '42292007' },
    { chaves: ['AUREN'], cnpj8: '28594234' },
    { chaves: ['ELETROBRAS','AXIA ENERGIA','AXIA'], cnpj8: '00001180' },
    { chaves: ['CURY'], cnpj8: '08797760' },
    { chaves: ['IGUATEMI'], cnpj8: '60543816' },
    { chaves: ['MITRE'], cnpj8: '07882930' },
    { chaves: ['BRAVA ENERGIA','BRAVA','ENAUTA'], cnpj8: '12091809' },
    { chaves: ['VIA BRASIL BR 163','VIA BRASIL'], cnpj8: '44067725' },
    { chaves: ['PRIO'], cnpj8: '10629105' },
    { chaves: ['ANIMA'], cnpj8: '09288252' },
    { chaves: ['COGNA'], cnpj8: '02800026' },
    { chaves: ['DASA'], cnpj8: '61486650' },
    { chaves: ['ONCOCLINICAS'], cnpj8: '12104241' },
    { chaves: ["REDE D'OR",'REDE DOR','REDEDOR'], cnpj8: '06047087' },
    { chaves: ['HAPVIDA'], cnpj8: '05197443' },
    { chaves: ['INTERVIAS'], cnpj8: '03207703' },
    { chaves: ['LITORAL SUL','AUTOPISTA LITORAL SUL'], cnpj8: '09313969' },
    { chaves: ['METRORIO','METRO RIO'], cnpj8: '10324624' },
    { chaves: ['ROTA DAS BANDEIRAS'], cnpj8: '10647979' },
    { chaves: ['SANTOS BRASIL'], cnpj8: '02762121' },
    { chaves: ['VERO'], cnpj8: '31748174' },
    { chaves: ['PORTOBELLO','PBG'], cnpj8: '83475913' },
    { chaves: ['LIGHT'], cnpj8: '03378521' },
    { chaves: ['AMERICANAS'], cnpj8: '00776574' },
    { chaves: ['AGROGALAXY'], cnpj8: '21240146' },
    { chaves: ['RODOVIAS DO TIETE'], cnpj8: '10678505' },
    { chaves: ['SUZANO'], cnpj8: '16404287' },
    { chaves: ['GERDAU'], cnpj8: '33611500' },
    { chaves: ['COSAN'], cnpj8: '50746577' },
    { chaves: ['ULTRAPAR','ULTRA'], cnpj8: '33256439' },
    { chaves: ['ECORODOVIAS'], cnpj8: '04149454' },
    { chaves: ['HIDROVIAS'], cnpj8: '12648327' },
    { chaves: ['RUMO'], cnpj8: '02387241' },
    { chaves: ['VIBRA'], cnpj8: '34274233' },
    { chaves: ['AZUL'], cnpj8: '09305994' },
    { chaves: ['WEG'], cnpj8: '84429695' },
    { chaves: ['AMBEV'], cnpj8: '07526557' },
    { chaves: ['TIM'], cnpj8: '02421421' },
    { chaves: ['CPFL'], cnpj8: '02429144' },
    { chaves: ['ALUPAR'], cnpj8: '08364948' },
    { chaves: ['COPASA'], cnpj8: '17281106' },
    { chaves: ['PETROBRAS'], cnpj8: '33000167' },
    { chaves: ['ALLOS','BR MALLS','ALIANSCE'], cnpj8: '05878397' },
    { chaves: ['TAESA'], cnpj8: '07859971' },
    { chaves: ['BOA SAFRA'], cnpj8: '10807374' },
    { chaves: ['QUALICORP'], cnpj8: '11992680' },
    { chaves: ['PATRIMAR'], cnpj8: '23236821' },
    { chaves: ['MAESTRO LOCADORA','MAESTRO'], cnpj8: '08795211' },
    { chaves: ['MAGAZINE LUIZA','MAGALU'], cnpj8: '47960950' },
    { chaves: ['GRUPO MATEUS','MATEUS'], cnpj8: '24990777' },
    // Emissores sem registro de companhia aberta na CVM (sociedades
    // anônimas fechadas, dívida geralmente registrada por securitizadora)
    // — dados financeiros pesquisados manualmente em fonte pública
    // específica (ver credito_privado_indicadores, atualizado_em e
    // referencia registram a data da pesquisa/período), sem atualização
    // automática via CVM.
    { chaves: ['OLFAR'], cnpj8: '91830836' },
    { chaves: ['FS BIOENERGIA','FS BIO'], cnpj8: '20003699' },
    { chaves: ['FS FLORESTAL'], cnpj8: '47242860' },
    { chaves: ['CMAA'], cnpj8: '08493364' },
    { chaves: ['ZILOR','ACUCAREIRA QUATA','AÇUCAREIRA QUATÁ'], cnpj8: '60855574' },
    { chaves: ['COCAL'], cnpj8: '44373108' },
    { chaves: ['LAR COOPERATIVA','LAR COOP'], cnpj8: '77752293' },
    { chaves: ['ADUBOS ARAGUAIA','ARAGUAIA'], cnpj8: '03306578' },
    { chaves: ['BILD'], cnpj8: '29998522' }
  ];

  function cnpj8CreditoPrivado(emissor) {
    if (!emissor) return null;
    var txt = normalizar(emissor);
    for (var i = 0; i < CREDITO_PRIVADO_EMISSORES.length; i++) {
      var e = CREDITO_PRIVADO_EMISSORES[i];
      for (var k = 0; k < e.chaves.length; k++) {
        if (txt.indexOf(normalizar(e.chaves[k])) !== -1) return e.cnpj8;
      }
    }
    return null;
  }

  // Faixa de referência (ilustrativa) de Margem EBITDA considerada saudável
  // para empresas de cada segmento, com base em padrões históricos usuais
  // de mercado. Não substitui uma análise setorial específica; serve como
  // ponto de partida para o assessor avaliar se a margem da empresa está
  // dentro do esperado para o seu segmento de atuação.
  var EBITDA_SAUDAVEL_POR_SEGMENTO = {
    'açúcar e etanol': [25, 35],
    'agronegócio (sementes)': [15, 25],
    'alimentação (fast food)': [15, 20],
    'alimentos': [10, 15],
    'alimentos (proteína animal)': [8, 12],
    'bebidas': [20, 30],
    'bens industriais (máquinas e equipamentos)': [12, 18],
    'bens industriais (revestimentos cerâmicos)': [15, 22],
    'construção civil': [15, 25],
    'cosméticos e higiene': [15, 20],
    'distribuição de combustíveis': [3, 6],
    'educação': [25, 35],
    'energia (açúcar, etanol e combustíveis)': [20, 30],
    'energia (óleo e gás)': [30, 45],
    'energia e diversificado': [25, 35],
    'energia elétrica': [35, 45],
    'energia elétrica (transmissão)': [70, 85],
    'incorporação e shoppings': [40, 55],
    'infraestrutura (portos)': [40, 50],
    'infraestrutura (rodovias)': [55, 65],
    'infraestrutura (transporte urbano)': [25, 35],
    'locação de veículos': [40, 50],
    'locação de veículos e equipamentos': [40, 50],
    'logística (ferrovias)': [45, 55],
    'logística (hidrovias)': [35, 45],
    'logística e transporte': [15, 25],
    'mineração': [35, 50],
    'papel e celulose': [35, 45],
    'petroquímico': [10, 20],
    'saneamento': [40, 50],
    'saúde': [15, 25],
    'saúde (planos de saúde)': [8, 15],
    'shoppings (real estate)': [65, 75],
    'siderurgia': [15, 25],
    'telecomunicações': [35, 45],
    'transporte aéreo': [15, 25],
    'varejo': [6, 10],
    'varejo alimentar': [5, 9]
  };
  function faixaEbitdaSaudavel(segmento) {
    if (!segmento) return null;
    return EBITDA_SAUDAVEL_POR_SEGMENTO[String(segmento).toLowerCase().trim()] || null;
  }


  function formatarPeriodoBCB(am) {
    if (!am || String(am).length !== 6) return '';
    var s = String(am);
    return s.substring(4, 6) + '/' + s.substring(0, 4);
  }


  var BANCOS_BCB = [
    { chaves: ['BANCO DO BRASIL'], cnpj8: '00000000' },
    { chaves: ['BRADESCO FINANCIAMENTOS'], cnpj8: '07207996' },
    { chaves: ['BRADESCO BBI'], cnpj8: '06271464' },
    { chaves: ['BRADESCO'], cnpj8: '60746948' },
    { chaves: ['ITAU VEICULOS','ITAÚ VEICULOS'], cnpj8: '61190658' },
    { chaves: ['ITAUBANK'], cnpj8: '60394079' },
    { chaves: ['ITAUCARD'], cnpj8: '17192451' },
    { chaves: ['ITAU UNIBANCO','ITAÚ UNIBANCO','ITAU','ITAÚ'], cnpj8: '60701190' },
    { chaves: ['SANTANDER'], cnpj8: '90400888' },
    { chaves: ['CAIXA ECONOMICA','CAIXA ECONÔMICA'], cnpj8: '00360305' },
    { chaves: ['BTG PACTUAL','BTG'], cnpj8: '30306294' },
    { chaves: ['J SAFRA','J. SAFRA'], cnpj8: '03017677' },
    { chaves: ['SAFRA'], cnpj8: '58160789' },
    { chaves: ['BANCO INTER','INTER'], cnpj8: '00416968' },
    { chaves: ['ORIGINAL'], cnpj8: '92894922' },
    { chaves: ['BANCO PAN','PAN'], cnpj8: '59285411' },
    { chaves: ['BANCO C6','C6 CONSIGNADO'], cnpj8: '61348538' },
    { chaves: ['C6'], cnpj8: '31872495' },
    { chaves: ['BMG CONSIGNADO'], cnpj8: '50585090' },
    { chaves: ['BMG'], cnpj8: '61186680' },
    { chaves: ['DAYCOVAL'], cnpj8: '62232889' },
    { chaves: ['SOFISA'], cnpj8: '60889128' },
    { chaves: ['BANCO PINE','PINE'], cnpj8: '62144175' },
    { chaves: ['FIBRA'], cnpj8: '58616418' },
    { chaves: ['BANCO PAULISTA','PAULISTA'], cnpj8: '61820817' },
    { chaves: ['GENIAL'], cnpj8: '45246410' },
    { chaves: ['BANCO XP'], cnpj8: '33264668' },
    { chaves: ['SICREDI'], cnpj8: '01181521' },
    { chaves: ['SICOOB'], cnpj8: '02038232' },
    { chaves: ['BANRISUL'], cnpj8: '92702067' },
    { chaves: ['BANESTES'], cnpj8: '28127603' },
    { chaves: ['BRB','BANCO DE BRASILIA','BANCO DE BRASÍLIA'], cnpj8: '00000208' },
    { chaves: ['BANCO DO NORDESTE','BNB'], cnpj8: '07237373' },
    { chaves: ['BANCO DA AMAZONIA','BANCO DA AMAZÔNIA','BASA'], cnpj8: '04902979' },
    { chaves: ['MERCANTIL DO BRASIL','MERCANTIL'], cnpj8: '17184037' },
    { chaves: ['BANCO RENDIMENTO'], cnpj8: '68900810' },
    { chaves: ['BANCO BV','BV'], cnpj8: '01858774' },
    { chaves: ['VOTORANTIM'], cnpj8: '59588111' },
    { chaves: ['AGIBANK'], cnpj8: '10664513' },
    { chaves: ['SEMEAR'], cnpj8: '00795423' },
    { chaves: ['TOPAZIO','TOPÁZIO'], cnpj8: '07679404' },
    { chaves: ['TRIANGULO','TRIÂNGULO'], cnpj8: '17351180' },
    { chaves: ['TRICURY'], cnpj8: '57839805' },
    { chaves: ['PARANA BANCO','PARANÁ BANCO'], cnpj8: '14388334' },
    { chaves: ['BANCO ALFA','ALFA'], cnpj8: '03323840' },
    { chaves: ['INDUSTRIAL DO BRASIL'], cnpj8: '31895683' },
    { chaves: ['GUANABARA'], cnpj8: '31880826' },
    { chaves: ['CREFISA'], cnpj8: '61033106' },
    { chaves: ['BOCOM BBM'], cnpj8: '15114366' },
    { chaves: ['ABC BRASIL'], cnpj8: '28195667' },
    { chaves: ['BANCO FATOR','FATOR'], cnpj8: '33644196' },
    { chaves: ['DIGIMAIS'], cnpj8: '92874270' },
    { chaves: ['DIGIO'], cnpj8: '27098060' },
    { chaves: ['NUBANK','NU PAGAMENTOS'], cnpj8: '18236120' },
    { chaves: ['PICPAY'], cnpj8: '09516419' },
    { chaves: ['NEON'], cnpj8: '11285104' },
    { chaves: ['BANCO BARI','BARI'], cnpj8: '00556603' },
    { chaves: ['CEDULA','CÉDULA'], cnpj8: '33132044' },
    { chaves: ['FINAXIS'], cnpj8: '11758741' },
    { chaves: ['SENFF'], cnpj8: '11970623' },
    { chaves: ['OURIBANK','OURINVEST'], cnpj8: '78632767' },
    { chaves: ['KIRTON'], cnpj8: '01701201' },
    { chaves: ['LOSANGO'], cnpj8: '33254319' },
    { chaves: ['ANDBANK'], cnpj8: '48795256' },
    { chaves: ['CITIBANK'], cnpj8: '33479023' },
    { chaves: ['HSBC'], cnpj8: '53518684' },
    { chaves: ['BNDES','DESENVOLVIMENTO ECONOMICO E SOCIAL','DESENVOLVIMENTO ECONÔMICO E SOCIAL'], cnpj8: '33657248' },
    { chaves: ['FACTA'], cnpj8: '15581638' }
  ];
  // Usado pela Consolidação de Carteira (janela própria) para montar os mesmos indicadores fundamentalistas.
  window.CR_IND = {
    banco: function (emissor) {
      if (!emissor) return null;
      var txt = normalizar(emissor);
      for (var i = 0; i < BANCOS_BCB.length; i++) {
        for (var k = 0; k < BANCOS_BCB[i].chaves.length; k++) if (txt.indexOf(normalizar(BANCOS_BCB[i].chaves[k])) !== -1) return BANCOS_BCB[i].cnpj8;
      }
      return null;
    },
    credito: function (emissor) { return cnpj8CreditoPrivado(emissor); },
    faixaEbitda: function (segmento) { return faixaEbitdaSaudavel(segmento); },
    compacto: function (v) { return formatarCompacto(v); },
    periodoBCB: function (am) { return formatarPeriodoBCB(am); },
    // Fundos fechados (cadastro de Fundos Cetipados): devolve, para cada nome informado, os dados cadastrais
    // (data de início, valor da cota, dia de pagamento, últimos eventos, rentabilidade-alvo, lâmina); nulo se não constar.
    limparFundos: function () { _cetipadosBaseCache = null; },
    fundosFechados: function (nomes) {
      return carregarCetipados().then(function (base) {
        return (nomes || []).map(function (nome) {
          var m = encontrarFundoNoCadastro(nome, base);
          if (!m) { var semTicker = String(nome || '').replace(/^[A-Za-z0-9]{4}\d{1,2}\s*-\s*/, ''); if (semTicker !== nome) m = encontrarFundoNoCadastro(semTicker, base); }
          if (!m) return null;
          return {
            id: m.id, nome: m.nome, tipo: m.tipo || null, ticker: m.ticker || null, cota: (typeof (m.cota || m.valor_cota) === 'number' ? (m.cota || m.valor_cota) : (Number(m.cota || m.valor_cota) || null)),
            dataInicio: m.data_inicio || null, diaPagamento: m.diaPagamento || m.dia_pagamento || null,
            rentabilidadeAlvo: m.rentabilidade_alvo || m.rentabilidadeAlvo || null,
            ultimosEventos: parseUltimosEventos(m.ultimos_eventos), laminaUrl: m.lamina_url || null
          };
        });
      });
    }
  };
