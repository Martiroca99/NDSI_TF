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
    var qualif = g.kappa >= 0.8 ? 'un acord molt bo' : g.kappa >= 0.6 ? 'un acord bo' : g.kappa >= 0.4 ? 'un acord moderat' : 'un acord feble';
    var biaix = g.biaix == null ? '' : g.biaix > 1.05 ? ' Té tendència a veure una mica més de neu de la que hi ha.' :
      g.biaix < 0.95 ? ' Té tendència a veure una mica menys de neu de la que hi ha, sobretot quan és prima.' : ' No té tendència ni a sobreestimar ni a subestimar la neu.';
    $('v-veredicte').innerHTML = '<b>Sentinel-2 encerta ' + pct(g.exactitud, 0) + ' dels dies</b> (' + num(g.n) + ' parelles amb ' + num(d.n_estacions) +
      ' estacions, temporades ' + esc(d.temporades[0]) + ' a ' + esc(d.temporades[d.temporades.length - 1]) + '), amb una kappa de ' + num(g.kappa, 2) +
      ': ' + qualif + '.' + biaix + ' MODIS, amb píxels de 500 m, encerta ' + pct(m.exactitud, 0) + ' dels dies (kappa ' + num(m.kappa, 2) + ').';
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

  function nuvols(d) {
    var v = d.s2.visibilitat, vm = d.modis.visibilitat;
    var txt = 'Sentinel-2 hi veu clar el ' + pct(v.amb_neu.fraccio, 0) + ' dels dies amb neu a l\'estació i el ' + pct(v.sense_neu.fraccio, 0) +
      ' dels dies sense neu. MODIS, el ' + pct(vm.amb_neu.fraccio, 0) + ' i el ' + pct(vm.sense_neu.fraccio, 0) + '.';
    var dif = v.amb_neu.fraccio - v.sense_neu.fraccio;
    if (dif < -0.1) {
      txt += ' Els dies amb neu es veuen menys, en part perquè a l\'hivern hi ha més núvols i en part perquè la màscara de núvols a vegades confon la neu brillant amb núvol: per això el web rescata els píxels amb signatura clara de neu. Aquesta diferència vol dir que la superfície nevada es calcula amb menys dies a ple hivern.';
    } else {
      txt += ' La diferència és petita: la màscara de núvols no amaga la neu de manera sistemàtica.';
    }
    $('v-nuvols').textContent = txt;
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
    matriu('m-s2', 'Sentinel-2', dades.s2.global);
    matriu('m-modis', 'MODIS Terra', dades.modis.global);
    taulaMetriques(dades);
    grafAltitud(dades); grafMes(dades); grafGruix(dades); grafLlindar(dades); grafNdsi(dades); grafTemporada(dades);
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
    });

  // Torna a dibuixar els gràfics si canvia el tema clar/fosc
  new MutationObserver(tot).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
})();
