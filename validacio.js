/* Validació: satèl·lit (Sentinel-2 i MODIS) contra el gruix de neu de les estacions XEMA. Dades a dades/validacio.json. */
(function () {
  var MESOS = { '11': 'nov.', '12': 'des.', '01': 'gen.', '02': 'febr.', '03': 'març', '04': 'abr.', '05': 'maig', '06': 'juny' };
  var ORDRE_MESOS = ['11', '12', '01', '02', '03', '04', '05', '06'];
  var CLASSES = ['sense neu', '2-10 cm', '10-30 cm', '30-100 cm', '>= 100 cm'];
  var grafics = {}, dades = null;

  function $(id) { return document.getElementById(id); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function num(x, d) { return x == null || isNaN(x) ? '–' : Number(x).toLocaleString('ca-ES', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); }
  function pct(x, d) { return x == null ? '–' : num(100 * x, d == null ? 1 : d) + ' %'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function colors() {
    var f = fosc();
    return { s2: f ? '#5aa2ff' : '#1f6feb', modis: f ? '#ffa94d' : '#e8590c', text: f ? '#dfe7f2' : '#1d2330',
             suau: f ? '#9aabc2' : '#5b6475', reixa: f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)', marca: f ? '#ff6b6b' : '#c92a2a' };
  }
  function opcions(extra) {
    var c = colors();
    var o = {
      locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: true, position: 'bottom', labels: { color: c.text, usePointStyle: true, boxWidth: 12 } } },
      scales: { x: { ticks: { color: c.suau, maxRotation: 0 }, grid: { color: c.reixa } },
                y: { ticks: { color: c.suau }, grid: { color: c.reixa } } }
    };
    return Chart.helpers.merge(o, extra || {});
  }
  function dibuixa(id, cfg) {
    if (grafics[id]) { grafics[id].destroy(); }
    grafics[id] = new Chart($(id), cfg);
  }
  function eixPct(min) {
    return { min: min, max: 100, ticks: { callback: function (v) { return v + ' %'; } } };
  }

  // ---------- resum
  function resum(d) {
    var g = d.s2.global, m = d.modis.global;
    $('x-oa').textContent = num(100 * g.exactitud, 1);
    $('x-kappa').textContent = num(g.kappa, 2);
    $('x-f1').textContent = num(g.f1, 2);
    $('x-n').textContent = num(g.n);
    $('x-est').textContent = num(d.n_estacions);
    var qualif = g.kappa >= 0.8 ? 'Acord molt bo.' : g.kappa >= 0.6 ? 'Acord bo.' : g.kappa >= 0.4 ? 'Acord moderat.' : 'Acord feble.';
    var biaix = g.biaix == null ? '' : g.biaix > 1.1 ? 'Té tendència a veure més neu de la que mesuren les estacions.' :
      g.biaix < 0.9 ? 'Té tendència a veure menys neu de la que mesuren les estacions.' : 'No té tendència ni a sobreestimar ni a subestimar la neu.';
    var peces = [
      ['b', 'Sentinel-2 encerta ' + pct(g.exactitud, 0) + ' dels dies'],
      ['span', '(' + num(g.n) + ' parelles amb ' + num(d.n_estacions) + ' estacions, temporades ' + d.temporades[0] + ' a ' + d.temporades[d.temporades.length - 1] + ').'],
      ['span', 'Kappa ' + num(g.kappa, 2) + ':'], ['span', qualif], ['span', biaix],
      ['span', d.comuns && d.comuns.n ? 'Els mateixos dies, MODIS (píxels de 500 m) encerta ' + pct(d.comuns.modis.exactitud, 0) + ' i Sentinel-2, ' + pct(d.comuns.s2.exactitud, 0) + '.' :
        'MODIS, amb píxels de 500 m, encerta ' + pct(m.exactitud, 0) + ' dels dies (kappa ' + num(m.kappa, 2) + ').'],
      ['a', 'Per què no diuen el mateix →']
    ];
    var v = $('v-veredicte'); v.textContent = '';
    peces.forEach(function (p, i) {
      if (!p[1]) { return; }
      if (i) { v.appendChild(document.createTextNode(' ')); }
      var el = document.createElement(p[0]); el.textContent = p[1]; if (p[0] === 'a') { el.href = '#s2-modis'; } v.appendChild(el);
    });
  }

  // ---------- matrius de confusió
  function matriu(id, titol, m) {
    var n = m.n || 1;
    function cel(v, ok) { return '<td class="cel ' + (ok ? 'encert' : 'error') + '">' + num(v) + '<small>' + pct(v / n) + '</small></td>'; }
    $(id).innerHTML = '<h4>' + titol + '</h4><table>' +
      '<tr><th></th><th>Estació: neu</th><th>Estació: sense neu</th></tr>' +
      '<tr><th>Satèl·lit: neu</th>' + cel(m.vp, true) + cel(m.fp, false) + '</tr>' +
      '<tr><th>Satèl·lit: sense neu</th>' + cel(m.fn, false) + cel(m.vn, true) + '</tr></table>';
  }
  function filaMetriques(nom, m) {
    var ic = m.ic95_exactitud ? pct(m.ic95_exactitud[0]) + ' – ' + pct(m.ic95_exactitud[1]) : '–';
    return '<tr><td>' + nom + '</td><td class="n">' + num(m.n) + '</td><td class="n">' + pct(m.exactitud) + '</td><td class="n">' + ic +
      '</td><td class="n">' + num(m.kappa, 2) + '</td><td class="n">' + num(m.f1, 2) + '</td><td class="n">' + pct(m.pod) +
      '</td><td class="n">' + pct(m.far) + '</td><td class="n">' + num(m.biaix, 2) + '</td></tr>';
  }
  function taulaMetriques(d) {
    var files = [
      filaMetriques('<b>Sentinel-2</b> (algorisme del web)', d.s2.global),
      filaMetriques('Sentinel-2, majoria en 3×3 píxels', d.s2.global_veinat),
      filaMetriques('Sentinel-2, estacions dins l\'àrea del web', d.s2.dins_area),
      filaMetriques('<b>MODIS Terra</b> (500 m)', d.modis.global),
      filaMetriques('Sentinel-2, mateixos dies que MODIS', d.comuns.s2),
      filaMetriques('MODIS, mateixos dies que Sentinel-2', d.comuns.modis)
    ];
    $('t-metriques').querySelector('tbody').innerHTML = files.join('');
  }

  // ---------- gràfics
  function grafAltitud(d) {
    var c = colors(), cl = Object.keys(d.s2.per_altitud);
    dibuixa('g-alt', { type: 'bar', data: { labels: cl, datasets: [
      { label: 'Exactitud', data: cl.map(function (k) { return 100 * d.s2.per_altitud[k].exactitud; }), backgroundColor: c.s2, yAxisID: 'y' },
      { label: 'Kappa', data: cl.map(function (k) { return d.s2.per_altitud[k].kappa; }), backgroundColor: c.modis, yAxisID: 'y2' }
    ] }, options: opcions({ scales: { y: eixPct(50), y2: { position: 'right', min: 0, max: 1, grid: { display: false }, ticks: { color: c.suau } } },
      plugins: { tooltip: { callbacks: { afterBody: function (it) { var k = cl[it[0].dataIndex]; return 'Parelles: ' + num(d.s2.per_altitud[k].n); } } } } }) });
  }
  function grafMes(d) {
    var c = colors(), mesos = ORDRE_MESOS.filter(function (m) { return d.s2.per_mes[m] || d.modis.per_mes[m]; });
    function val(o, m) { return o[m] && o[m].n >= 20 ? 100 * o[m].exactitud : null; }
    dibuixa('g-mes', { type: 'line', data: { labels: mesos.map(function (m) { return MESOS[m]; }), datasets: [
      { label: 'Sentinel-2', data: mesos.map(function (m) { return val(d.s2.per_mes, m); }), borderColor: c.s2, backgroundColor: c.s2, tension: .3 },
      { label: 'MODIS', data: mesos.map(function (m) { return val(d.modis.per_mes, m); }), borderColor: c.modis, backgroundColor: c.modis, tension: .3 }
    ] }, options: opcions({ scales: { y: eixPct(50) } }) });
  }
  function grafGruix(d) {
    var c = colors(), cl = CLASSES.filter(function (k) { return d.s2.per_gruix[k]; });
    dibuixa('g-gruix', { type: 'bar', data: { labels: cl, datasets: [
      { label: '% d\'encerts', data: cl.map(function (k) { return 100 * d.s2.per_gruix[k].fraccio; }), backgroundColor: c.s2 }
    ] }, options: opcions({ plugins: { legend: { display: false }, tooltip: { callbacks: { afterBody: function (it) { return 'Parelles: ' + num(d.s2.per_gruix[cl[it[0].dataIndex]].n); } } } },
      scales: { y: eixPct(0) } }) });
  }
  function grafLlindar(d) {
    var c = colors(), s = d.sensibilitat_gruix, l = s.map(function (x) { return num(x.llindar_cm, x.llindar_cm < 1 ? 1 : 0) + ' cm'; });
    var triat = s.map(function (x) { return x.llindar_cm === d.parametres.llindar_cm ? 6 : 2; });
    dibuixa('g-llindar', { type: 'line', data: { labels: l, datasets: [
      { label: 'Sentinel-2', data: s.map(function (x) { return x.s2.kappa; }), borderColor: c.s2, backgroundColor: c.s2, pointRadius: triat },
      { label: 'MODIS', data: s.map(function (x) { return x.modis.kappa; }), borderColor: c.modis, backgroundColor: c.modis, pointRadius: triat }
    ] }, options: opcions({ scales: { y: { min: 0, max: 1, title: { display: true, text: 'Kappa', color: c.suau } } } }) });
  }
  function grafNdsi(d) {
    var c = colors(), s = d.s2.sensibilitat_ndsi;
    var maxK = Math.max.apply(null, s.map(function (x) { return x.kappa || 0; }));
    var n = $('n-ndsi-extra');
    if (n) { n.textContent = d.s2.global.kappa > maxK ? 'La regla completa del web (que també compta la neu a l\'ombra i la barrejada amb roca) dona més acord que la regla general sola, amb qualsevol llindar.' : ''; }
    dibuixa('g-ndsi', { type: 'line', data: { labels: s.map(function (x) { return num(x.ndsi, 2); }), datasets: [
      { label: 'Kappa', data: s.map(function (x) { return x.kappa; }), borderColor: c.s2, backgroundColor: c.s2,
        pointRadius: s.map(function (x) { return Math.abs(x.ndsi - 0.5) < 1e-6 ? 6 : 2; }) },
      { label: 'Detecció', data: s.map(function (x) { return x.pod; }), borderColor: '#2f9e44', backgroundColor: '#2f9e44', borderDash: [4, 3], pointRadius: 0 },
      { label: 'Falsa alarma', data: s.map(function (x) { return x.far; }), borderColor: c.marca, backgroundColor: c.marca, borderDash: [4, 3], pointRadius: 0 }
    ] }, options: opcions({ scales: { y: { min: 0, max: 1 }, x: { title: { display: true, text: 'Llindar d\'NDSI', color: c.suau } } } }) });
  }
  function grafTemporada(d) {
    var c = colors(), t = Object.keys(d.s2.per_temporada).sort();
    dibuixa('g-temp', { type: 'bar', data: { labels: t, datasets: [
      { label: 'Sentinel-2', data: t.map(function (k) { return d.s2.per_temporada[k].kappa; }), backgroundColor: c.s2 },
      { label: 'MODIS', data: t.map(function (k) { return d.modis.per_temporada[k] ? d.modis.per_temporada[k].kappa : null; }), backgroundColor: c.modis }
    ] }, options: opcions({ scales: { y: { min: 0, max: 1, title: { display: true, text: 'Kappa', color: c.suau } } },
      plugins: { tooltip: { callbacks: { afterBody: function (it) { var k = t[it[0].dataIndex]; return 'Parelles Sentinel-2: ' + num(d.s2.per_temporada[k].n); } } } } }) });
  }

  // Per què Sentinel-2 i MODIS no diuen el mateix (1): mateixos dies (validacio.json)
  function s2ModisDies(d) {
    var c = d.comuns, a = c && c.acord_s2_modis;
    if (!c || !c.n) { return; }
    $('sm-dies').textContent = 'MODIS passa cada dia i Sentinel-2 cada 5, per això MODIS té ' + num(d.modis.global.n) + ' parelles i Sentinel-2, ' + num(d.s2.global.n) +
      '. Comparant només els ' + num(c.n) + ' dies i estacions que tots dos veuen clar, Sentinel-2 encerta el ' + pct(c.s2.exactitud) + ' (kappa ' + num(c.s2.kappa, 2) +
      ') i MODIS, el ' + pct(c.modis.exactitud) + ' (kappa ' + num(c.modis.kappa, 2) + '). Entre ells coincideixen el ' + pct(a.exactitud, 0) + ' dels dies.';
  }

  function nuvols(d) {
    var v = d.s2.visibilitat, vm = d.modis.visibilitat;
    var frases = [
      'Sentinel-2 hi veu clar el ' + pct(v.amb_neu.fraccio, 0) + ' dels dies amb neu a l\'estació i el ' + pct(v.sense_neu.fraccio, 0) + ' dels dies sense neu.',
      'MODIS, el ' + pct(vm.amb_neu.fraccio, 0) + ' i el ' + pct(vm.sense_neu.fraccio, 0) + '.'
    ];
    if (v.amb_neu.fraccio - v.sense_neu.fraccio < -0.1) {
      frases.push('Els dies amb neu es veuen menys, en part perquè a l\'hivern hi ha més núvols i en part perquè la màscara de núvols a vegades confon la neu brillant amb núvol (per això el web rescata els píxels amb signatura clara de neu).');
      frases.push('Vol dir que a ple hivern la superfície nevada es calcula amb menys dies, no que sigui menys exacta.');
    } else {
      frases.push('La diferència és petita: la màscara de núvols no amaga la neu de manera sistemàtica.');
    }
    var p = $('v-nuvols'); p.textContent = '';
    frases.forEach(function (f, i) { if (i) { p.appendChild(document.createTextNode(' ')); } var sp = document.createElement('span'); sp.textContent = f; p.appendChild(sp); });
  }

  function errors(d) {
    var e = d.s2.errors;
    if (!e) { $('v-errors').textContent = '–'; return; }
    var frases = [
      'Sentinel-2 diu que hi ha neu i l\'estació no ho confirma en ' + num(e.fp) + ' parelles (falses alarmes).',
      'En ' + num(e.fp_veinat_neu) + ' d\'aquestes el satèl·lit veia neu també als píxels del voltant: és més probable que el sensor sigui en un lloc on el vent s\'emporta la neu (o que falli) que no pas que s\'equivoqui el satèl·lit.',
      'En ' + num(e.fp_amb_traces) + ' el sensor marcava algun centímetre, per sota del llindar de 2 cm: sovint és una capa fina de neu nova, que el satèl·lit sí que veu.',
      'Al revés, el satèl·lit no veu la neu que mesura l\'estació en ' + num(e.fn) + ' parelles (omissions).',
      'En ' + num(e.fn_menys_10cm) + ' d\'aquestes el gruix era de menys de 10 cm: neu prima, a clapes o fonent-se, que al píxel de 20 m es barreja amb terra, herba o roca.'
    ];
    if (e.fn_ombra) {
      frases.push('En ' + num(e.fn_ombra) + ' omissions el píxel tenia un NDSI molt alt però era molt fosc: és neu a l\'ombra, en obagues i a ple hivern, que la regla encara no reconeix (vegeu Millora de l\'algorisme).');
    }
    var p = $('v-errors'); p.textContent = '';
    frases.forEach(function (f, i) { if (i) { p.appendChild(document.createTextNode(' ')); } var sp = document.createElement('span'); sp.textContent = f; p.appendChild(sp); });
  }

  function millora(d) {
    var m = d.millora, t = $('t-millora');
    if (!m) { t.closest('.taula-wrap').hidden = true; return; }
    t.querySelector('tbody').innerHTML = [
      filaMetriques('Ajust · regla anterior', m.ajust.abans),
      filaMetriques('Ajust · regla nova', m.ajust.despres),
      filaMetriques('Prova · regla anterior', m.prova.abans),
      filaMetriques('Prova · regla nova', m.prova.despres)
    ].join('');
    var c = m.canvis, est = Object.keys(c.per_estacio || {});
    var principal = est.length ? est[0] + ' (' + num(c.per_estacio[est[0]]) + ')' : '–';
    $('n-millora').textContent = 'La regla nova canvia ' + num(c.n) + ' parelles de les ' + num(m.tot.despres.n) + ' i n\'encerta ' + num(c.encerts) +
      '. Quasi totes són de ' + principal + '. A les estacions fora del bosc el resultat no canvia (kappa ' + num(m.sense_estacions_bosc.abans.kappa, 2) +
      ' abans i ' + num(m.sense_estacions_bosc.despres.kappa, 2) + ' després)' +
      (c.encerts === c.n ? ': la millora no ha afegit falses alarmes enlloc.' : '.');
  }

  function taulaEstacions(d) {
    $('t-estacions').querySelector('tbody').innerHTML = d.estacions.filter(function (e) { return e.s2.n || e.modis.n; }).map(function (e) {
      return '<tr><td><b>' + esc(e.nom) + '</b>' + (e.dins_area ? '' : ' *') + ' <span style="color:var(--suau);font-size:.8rem">' + esc(e.comarca || '') + '</span></td>' +
        '<td class="n">' + num(e.alt) + ' m</td><td class="n">' + num(e.s2.n) + '</td><td class="n">' + num(e.dies_neu) + '</td>' +
        '<td class="n">' + pct(e.s2.exactitud) + '</td><td class="n">' + (e.s2.n >= 30 ? num(e.s2.kappa, 2) : '–') + '</td>' +
        '<td class="n">' + pct(e.s2.pod) + '</td><td class="n">' + pct(e.s2.far) + '</td><td class="n">' + pct(e.modis.exactitud) + '</td></tr>';
    }).join('');
  }

  function tot() {
    if (!dades) { return; }
    resum(dades);
    s2ModisDies(dades);
    matriu('m-s2', 'Sentinel-2', dades.s2.global);
    matriu('m-modis', 'MODIS Terra', dades.modis.global);
    taulaMetriques(dades);
    grafAltitud(dades); grafMes(dades); grafGruix(dades); grafLlindar(dades); grafNdsi(dades); grafTemporada(dades);
    errors(dades);
    millora(dades);
    nuvols(dades);
    taulaEstacions(dades);
  }

  fetch('dades/validacio.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) { throw new Error('validacio.json'); } return r.json(); })
    .then(function (d) {
      if (!d.s2 || !d.s2.global || !d.s2.global.n) { throw new Error('buit'); }
      dades = d; tot();
    })
    .catch(function () {
      var a = $('v-avis');
      a.textContent = 'Encara no hi ha resultats de la validació: es calculen automàticament i sortiran aquí en acabar.';
      a.hidden = false;
      $('v-veredicte').textContent = '–';
      $('v-nuvols').textContent = '–';
      $('v-errors').textContent = '–';
    });

  // ---------- altres productes (dades/validacio_productes.json, qualitat/valida_productes.py)
  var BETA = '<a class="beta" href="com-funciona.html#estat-validacio" title="Estimació encara no validada. Mira l\'estat de validació de cada dada.">BETA</a>';
  // Per què Sentinel-2 i MODIS no diuen el mateix (2 i 3): gruix, desacords i relleu (validacio_productes.json)
  function s2ModisProductes(p) {
    var x = p.s2_modis;
    if (!x) { $('sm-clapes').textContent = ''; $('sm-relleu').textContent = ''; return; }
    var g = x.per_gruix || [], prim = g[0], gros = g[g.length - 1], mc = x.mcnemar, q = (x.nomes_s2 || {}).ndsi_modis_quartils;
    var f = [];
    if (prim && gros) {
      f.push('Els mateixos dies, amb menys de ' + prim.a_cm + ' cm de neu a l\'estació, Sentinel-2 la veu el ' + pct(prim.deteccio_s2, 0) + ' dels dies i MODIS, el ' + pct(prim.deteccio_modis, 0) +
        '; amb més de ' + gros.de_cm + ' cm, el ' + pct(gros.deteccio_s2, 0) + ' i el ' + pct(gros.deteccio_modis, 0) + '.');
    }
    if (mc) {
      f.push('Quan no coincideixen, gairebé sempre és Sentinel-2 qui veu neu (' + num(x.nomes_s2.n) + ' de ' + num(x.nomes_s2.n + x.nomes_modis.n) + ' dies), i l\'estació dona la raó a Sentinel-2 ' +
        num(mc.s2_encerta) + ' vegades i a MODIS, ' + num(mc.modis_encerta) + (mc.p < 0.05 ? ', una diferència estadísticament significativa (prova de McNemar).' : '.'));
    }
    if (q) { f.push('Aquests dies, l\'NDSI de MODIS és intermedi (la meitat dels dies, entre ' + num(q[0], 2) + ' i ' + num(q[2], 2) + ').'); }
    // Una frase per element: el traductor del navegador només fa servir textos curts
    var cl = $('sm-clapes'); cl.textContent = '';
    f.forEach(function (t, i) { if (i) { cl.appendChild(document.createTextNode(' ')); } var e = document.createElement('span'); e.textContent = t; cl.appendChild(e); });
    var r = x.desnivell_pixel_modis;
    $('sm-relleu').textContent = r ? 'Un píxel de MODIS fa 500 × 500 m (25 ha). A l\'alta muntanya de l\'àrea d\'estudi (per sobre de ' + num(r.alt_min) + ' m), dins d\'un quadrat d\'aquesta mida hi ha ' +
      num(r.mediana_m) + ' m de desnivell (mediana de ' + num(r.n_cel_les) + ' quadrats), i en el ' + pct(r.mes_de_100m, 0) + ' dels quadrats, més de 100 m. Per això la cota de neu per franges de 100 m i per orientació només es pot calcular amb Sentinel-2 (píxel de 20 m).' : '';
  }

  function productes(p) {
    s2ModisProductes(p);
    var f = [], ce = p.cota_estacions || {}, fi = ce.fiable, rb = ce.r2_baix, ini = ce.inici_20;
    var fu = p.fusio || {}, fm = fu.metode, fc = fu.creuada, ri = p.regla_isoterma, cp = p.cota_prevista, hab = (p.habitual || {})["Tota l'àrea"], er = p.erhin;
    function fila(prod, res, prova, conc, beta) {
      f.push('<tr><td class="ajusta">' + esc(prod) + (beta ? ' ' + BETA : '') + '</td><td><b>' + esc(res) + '</b></td><td class="ajusta">' + esc(prova) + '</td><td class="ajusta">' + esc(conc) + '</td></tr>');
    }
    if (fi) {
      fila('Cota de neu (50 %)', num(fi.encert) + ' % d\'encert',
        num(fi.n) + ' parelles estació–dia: l\'estació hauria de tenir neu si és per sobre de la cota de la seva zona i no tenir-ne si és per sota. Quan no passa, l\'estació és a ' + num(fi.mal_classificades_mediana_m) + ' m de la cota (mediana).',
        'Validada. És una cota regional (on la meitat del terreny és nevat): a les estacions, en llocs plans on la neu s\'acumula, la neu arriba uns ' + num(Math.abs(fi.neu_50pct_m)) + ' m més avall.');
    }
    if (rb && fi) {
      fila('Cota de neu: ajust mínim (R² ≥ 0,7)', num(rb.mal_classificades_mediana_m) + ' m',
        num(rb.n) + ' parelles amb R² inferior a 0,7: quan l\'estació no coincideix, és a ' + num(rb.mal_classificades_mediana_m) + ' m de la cota, davant de ' + num(fi.mal_classificades_mediana_m) + ' m quan l\'ajust és bo.',
        'Justifica no donar la cota quan l\'ajust és dolent. Poques parelles.');
    }
    if (ini) {
      fila('Cota on comença la neu (20 %)', num(ini.encert) + ' % d\'encert',
        num(ini.n) + ' parelles dels dies sense cota del 50 % fiable.', 'Serveix com a orientació quan el mantell és discontinu.');
    }
    if (fm) {
      fila('Quan es fondrà la neu: el mètode', num(Math.abs(fm.mediana)) + ' dies',
        num(fm.n) + ' casos (estació i temporada): el dia que l\'estació es queda sense neu, comparat amb el dia que la seva franja de 100 m baixa del 50 % nevat.',
        'A les estacions la neu dura més que a la franja (de mediana, ' + num(Math.abs(fm.mediana)) + ' dies): la data del web és quan la meitat del terreny ja no té neu.', true);
    }
    if (fc) {
      fila('Quan es fondrà la neu: la data típica', '±' + num(fc.eam) + ' dies',
        'Validació creuada: la data de cada temporada es compara amb la típica de les altres (' + num(fc.n) + ' casos).',
        'Només el ' + num(fc.dins_p20_p80) + ' % de les dates cau dins la franja que es mostra (hauria de ser el 60 %): és una orientació, no una previsió.', true);
    }
    if (ri && ri.n) {
      fila('Cota de neu prevista: isoterma − 300 m', num(Math.abs(ri.mediana)) + ' m ' + (ri.mediana < 0 ? 'per sobre' : 'per sota'),
        num(ri.n) + ' nevades: la cota que Sentinel-2 veu just després, comparada amb la isoterma de 0 °C observada (estacions XEMA) els dies de nevada.',
        'Al Pirineu no es confirma la regla dels 300 m: de mediana, la cota queda ' + num(Math.abs(ri.mediana)) + ' m ' + (ri.mediana < 0 ? 'per sobre' : 'per sota') + ' de la isoterma, i varia molt (±' + num(ri.eam) + ' m). Una part ve de la fusió entre la nevada i la imatge.', true);
    }
    if (cp && cp.n) {
      fila('Cota de neu prevista: la previsió', num(cp.eam) + ' m d\'error',
        num(cp.n) + ' nevades: la cota prevista (Open-Meteo, isoterma − 300 m) comparada amb la que Sentinel-2 veu després.',
        'L\'error és gran i la previsió sol donar la cota massa baixa (' + num(Math.abs(cp.mediana)) + ' m de mediana): només com a orientació.', true);
    }
    if (er && er.n) {
      fila('Aigua a la neu contra la CHE (ERHIN)', 'r = ' + num(er.r, 2),
        num(er.n) + ' setmanes des del 2022: el nostre volum a Aran, Ribagorçana, Pallaresa i Perafita (' + num(er.area_nostra_km2) + ' km²) comparat amb la reserva de neu del model ASTER de la CHE a les conques del Garona, la Noguera Ribagorçana, la Noguera Pallaresa i el Segre (' + num(er.area_che_km2) + ' km²).',
        'Segueix bé com puja i baixa la neu, però les xifres no coincideixen: en total la nostra és el ' + num(100 * er.mediana_ratio) + ' % de la de la CHE i, per km², el ' + num(100 * er.mediana_ratio_per_km2) + ' % (medianes), amb molta diferència d\'una setmana a l\'altra. Per això només en donem l\'ordre de magnitud.', true);
    }
    if (hab) {
      fila('% de l\'habitual: «dins del que és habitual»', num(hab.tercil_baix_pct) + '–' + num(hab.tercil_alt_pct) + ' %',
        'Terciles de les altres temporades Sentinel-2 a la mateixa data (mediana de la temporada, tota l\'àrea).',
        'Els llindars del web, 85 % i 115 %, hi són a prop.');
    }
    $('t-productes').querySelector('tbody').innerHTML = f.join('') || '<tr><td colspan="4">–</td></tr>';
  }
  fetch('dades/validacio_productes.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); })
    .then(productes).catch(function () { $('t-productes').querySelector('tbody').innerHTML = '<tr><td colspan="4">–</td></tr>'; });

  // Torna a dibuixar els gràfics si canvia el tema clar/fosc
  new MutationObserver(tot).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
})();
