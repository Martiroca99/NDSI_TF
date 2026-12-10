// Hidrologia nival: equivalent en aigua de la neu (ERA5-Land) com a reserva hídrica, balanç de massa,
// distribució per conques, sèrie 2000–ara i comparació amb els embassaments (ACA).
(function () {
  'use strict';
  var SOCRATA = 'https://analisi.transparenciacatalunya.cat/resource/';
  var ICGC = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/';
  var ATR_ICGC = '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>';
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var TOT = "Tota l'àrea";
  // Per sota d'aquesta mitjana (mm d'aigua) el «% del normal» és soroll: es mostra «–»
  var MIN_MITJANA = 5;
  var RIUS = {
    'Aran - Franja Nord de la Pallaresa': ['Garona i capçalera de la Noguera Pallaresa', 'Atlàntic / Ebre'],
    'Ribagorçana - Vall Fosca': ['Noguera Ribagorçana i Flamisell', 'Ebre'],
    'Pallaresa': ['Noguera Pallaresa', 'Ebre'],
    'Perafita - Puigpedrós': ['Segre (Cerdanya) i Valira', 'Ebre'],
    'Vessant Nord del Cadí - Moixeró': ['Segre', 'Ebre'],
    'Ter - Freser': ['Ter i Freser', 'Conques internes'],
    'Prepirineu': ['Llobregat, Cardener i Segre', 'Ebre / conques internes']
  };
  // Escala d'anomalia (% de la mitjana del dia)
  var ESCALA = [[25, '#b45309', '< 25 %'], [50, '#f59e0b', '25–50 %'], [75, '#fcd34d', '50–75 %'], [125, '#e5e7eb', '75–125 %'], [175, '#60a5fa', '125–175 %'], [Infinity, '#1d4ed8', '> 175 %']];
  var EMB_ACA = ['Embassament de la Baells (Cercs)', 'Embassament de la Llosa del Cavall (Navès)', 'Embassament de Sant Ponç (Clariana de Cardener)', 'Embassament de Sau (Vilanova de Sau)', 'Embassament de Susqueda (Osor)'];
  var CAPACITATS = [['Canelles (Noguera Ribagorçana)', 679], ['Rialb (Segre)', 404], ['Santa Anna (Noguera Ribagorçana)', 237], ['Susqueda (Ter)', 233], ['Talarn (Noguera Pallaresa)', 205], ['Sau (Ter)', 165], ['Camarasa (Segre)', 163], ['Escales (Noguera Ribagorçana)', 152], ['La Baells (Llobregat)', 109], ['Oliana (Segre)', 101], ['La Llosa del Cavall (Cardener)', 80]];

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function nf(x, d) { return Number(x).toLocaleString('ca-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function socrata(t, p) { return json(SOCRATA + t + '.json?' + Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&')); }
  function dataCat(iso) { var p = iso.slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1] + ' ' + p[0]; }
  function nomTemp(a) { return a + '–' + String(a + 1).slice(2); }
  function nomZona(z) { return z === TOT ? 'Tot el Pirineu català' : z; }
  function estil() { var f = fosc(); return { c: f ? '#9aabc2' : '#5b6475', gr: f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)', neu: f ? '#5aa2ff' : '#1f6feb' }; }
  function colorAnom(p) { if (p == null) { return '#cfd6e0'; } for (var i = 0; i < ESCALA.length; i++) { if (p < ESCALA[i][0]) { return ESCALA[i][1]; } } return ESCALA[ESCALA.length - 1][1]; }
  function diaTemp(a, iso) { return Math.round((new Date(iso + 'T00:00:00') - new Date(a + '-10-01T00:00:00')) / 86400000); }
  function etDia(md) { var p = md.split('-'); return Number(p[1]) + ' ' + MESOS[Number(p[0]) - 1]; }
  function ultim(s) { for (var i = s.length - 1; i >= 0; i--) { if (s[i] != null) { return i; } } return -1; }

  var E = { zona: TOT, unitat: 'hm3', grafs: {}, temps: {} };

  // =================== ALTA RESOLUCIÓ (Sentinel-2 + ERA5-Land + XEMA) ===================
  var LILA = '#7c3aed';
  function alta(a, z) {
    var t = E.alta && E.alta.temporades[String(a)], s = t && t.zones[z || E.zona];
    if (!s) { return null; }
    var ar = E.alta.arees_km2[z || E.zona] || area(z);
    function conv(v) { return v == null ? null : (E.unitat === 'hm3' ? v * ar / 1000 : v); }
    return { t: t, s: s, area: ar, conv: conv };
  }
  function idxDia(iso) { return E.r.dies_clima.indexOf(iso.slice(5, 10) === '02-29' ? '02-28' : iso.slice(5, 10)); }
  function ultimAlta(a, z) {
    var x = alta(a, z);
    if (!x) { return null; }
    for (var i = x.t.dies.length - 1; i >= 0; i--) {
      if (x.s.mm[i] != null) { return { x: x, i: i, d: x.t.dies[i], mm: x.s.mm[i], era5: x.s.era5[i] }; }
    }
    return null;
  }
  function metodeAlta() {
    var v = E.alta.validacio, m = v.estacions.loso, e = v.era5.loso, md = v.estacions.mitjana_diaria;
    function pc(x) { return (x > 0 ? '+' : '') + Math.round(100 * x) + ' %'; }
    $('m-alta-v').hidden = false;
    $('m-alta-v').innerHTML = '<b>' + esc('Validació amb les estacions') + '.</b> ' + esc('Deixant fora cada estació i predint-la amb les altres') + ' (' + nf(m.n) + ' ' + esc('dies-estació amb neu') + ', ' + E.alta.n_estacions + ' ' + esc('estacions') + '): ' +
      esc('biaix del gruix') + ' ' + pc(m.biaix_rel) + ' (' + esc('ERA5-Land sol') + ': ' + pc(e.biaix_rel) + ') · ' +
      esc('error absolut mitjà') + ' ' + nf(m.mae_cm) + ' cm (' + esc('ERA5-Land sol') + ': ' + nf(e.mae_cm) + ' cm) · ' +
      esc('eficiència de Nash-Sutcliffe') + ' ' + nf(m.nse, 2) + ' (' + esc('ERA5-Land sol') + ': ' + nf(e.nse, 2) + '). ' +
      '<span> ' + esc('Un punt concret pot tenir molta més o molta menys neu (vent, ombra, relleu), però l\'error de la mitjana de totes les estacions d\'un dia és molt menor') + '.</span>' +
      '<span> ' + esc('Error de la mitjana diària') + ' (80 % ' + esc('dels dies') + '): ' + pc(Math.exp(-md.ln_q90) - 1) + ' / ' + pc(Math.exp(-md.ln_q10) - 1) + '.</span>';
  }
  function area(z) { return E.r.arees_km2[z || E.zona].total; }
  function u(mm, z) { return mm == null ? null : (E.unitat === 'hm3' ? mm * area(z) / 1000 : mm); }
  function uTxt() { return E.unitat === 'hm3' ? 'hm³' : 'mm'; }
  function fmtU(mm, z) { var v = u(mm, z); return v == null ? '–' : nf(v, E.unitat === 'mm' && v < 10 ? 1 : 0) + ' ' + uTxt(); }
  function temporada(a) { return E.temps[a] || (E.temps[a] = json('dades/clima/temporada_' + a + '.json')); }
  function graf(id, cfg) { if (E.grafs[id]) { E.grafs[id].destroy(); } E.grafs[id] = new Chart($(id), cfg); return E.grafs[id]; }

  // Estat actual (última dada) d'una temporada i zona
  function estat(t, z) {
    var e = t.era5[z], i = ultim(e.swe);
    if (i < 0) { return null; }
    var md = E.r.dies_clima[i], c = E.r.clima[z].swe;
    var acu = 0, abl = 0;
    for (var k = 0; k <= i; k++) { acu += e.neu[k] || 0; abl += e.fusio[k] || 0; }
    var f7 = e.fusio.slice(Math.max(0, i - 6), i + 1).filter(function (v) { return v != null; });
    return { i: i, md: md, data: new Date(new Date(t.inici + 'T00:00:00').getTime() + i * 86400000), swe: e.swe[i], mitjana: c.mitjana[i], p10: c.p10[i], p90: c.p90[i], min: c.min[i], max: c.max[i],
      acu: acu, abl: abl, taxa: f7.length ? f7.reduce(function (x, y) { return x + y; }, 0) / f7.length : null };
  }
  function posicio(s) {
    if (s.max != null && s.swe > s.max) { return 'Rècord: per sobre del màxim 2000–2025'; }
    if (s.min != null && s.swe < s.min) { return 'Per sota del mínim 2000–2025'; }
    if (s.swe > s.p90) { return 'Per sobre del percentil 90 (molt alt)'; }
    if (s.swe < s.p10) { return 'Per sota del percentil 10 (molt baix)'; }
    return 'Dins del rang habitual (P10–P90)';
  }

  // =================== INICI ===================
  json('dades/clima/resum.json').then(function (r) {
    E.r = r; E.actual = r.temporades[r.temporades.length - 1]; E.temp = E.actual;
    r.zones.forEach(function (z) { $('h-zona').add(new Option(nomZona(z), z)); });
    r.temporades.slice().reverse().forEach(function (a) { $('h-temp').add(new Option(nomTemp(a) + (a === E.actual ? ' (actual)' : ''), a)); });
    var h = decodeURIComponent(location.hash.slice(1));
    if (h.indexOf('zona=') === 0 && r.zones.indexOf(h.slice(5)) >= 0) { E.zona = h.slice(5); $('h-zona').value = E.zona; }
    $('h-zona').addEventListener('change', function () { triaZona(this.value); });
    $('h-temp').addEventListener('change', function () { E.temp = Number(this.value); pintaTemporada(); });
    $('h-unitat').addEventListener('change', function () { E.unitat = this.value; pintaTot(); });
    $('c-th-max').textContent = 'Pic ' + nomTemp(E.actual - 1);
    return Promise.all([temporada(E.actual), temporada(E.actual - 1),
      json('dades/swe_alta.json').then(function (a) { E.alta = a && a.temporades && Object.keys(a.temporades).length ? a : null; }, function () {})]);
  }).then(function () {
    if (E.alta) { $('k-alta-c').hidden = false; $('m-alta-p').hidden = false; document.querySelectorAll('.c-alta').forEach(function (x) { x.hidden = false; }); metodeAlta(); }
    pintaTot();
    mapaConques();
    initEmbassaments();
    document.addEventListener('canvitema', function () { pintaTot(); grafAigua(); });
  }).catch(function () {
    $('h-avis').hidden = false; $('h-avis').textContent = 'No s\'han pogut carregar les dades d\'ERA5-Land.';
  });

  function triaZona(z) {
    E.zona = z; $('h-zona').value = z;
    try { history.replaceState(null, '', z === TOT ? location.pathname : '#zona=' + encodeURIComponent(z)); } catch (e) {}
    pintaTot();
  }
  function pintaTot() { pintaReserva(); pintaTemporada(); pintaConques(); pintaHistoric(); }
  function pintaTemporada() {
    Promise.all([temporada(E.temp), E.temp > E.r.temporades[0] ? temporada(E.temp - 1) : Promise.resolve(null)])
      .then(function (t) { pintaCorba(t[0], t[1]); pintaBalanc(t[0]); }, function () {});
  }

  // =================== RESERVA ===================
  function pintaReserva() {
    temporada(E.actual).then(function (t) {
      var s = estat(t, E.zona);
      if (!s) { $('k-vol').textContent = '0 hm³'; $('k-vol-d').textContent = 'Encara no hi ha neu a ' + nomZona(E.zona); return; }
      var vol = s.swe * area() / 1000;
      $('k-vol').innerHTML = nf(vol) + '<span class="unitat">hm³</span>';
      $('k-vol-d').textContent = nomZona(E.zona) + ' · ' + s.data.getDate() + ' ' + MESOS[s.data.getMonth()] + ' ' + s.data.getFullYear();
      $('k-mm').innerHTML = nf(s.swe, s.swe < 10 ? 1 : 0) + '<span class="unitat">mm</span>';
      $('k-mm-d').textContent = 'Sobre ' + nf(area()) + ' km² per sobre de ' + nf(1000) + ' m · 1 mm = 1 l/m²';
      if (s.mitjana >= MIN_MITJANA) {
        var pc = Math.round(100 * s.swe / s.mitjana);
        $('k-anom').textContent = pc + ' %';
        $('k-anom-d').textContent = posicio(s) + ' · mitjana ' + nf(s.mitjana * area() / 1000) + ' hm³';
      } else { $('k-anom').textContent = '–'; $('k-anom-d').textContent = s.mitjana > 0.05 ? 'Massa aviat per comparar: en aquesta data normalment hi ha molt poca neu' : 'En aquesta data normalment encara no hi ha neu'; }
      var a = ultimAlta(E.actual);
      if (a) {
        var cv = a.x.conv, fb = E.alta.factor_baix, fa = E.alta.factor_alt, dd = new Date(a.d + 'T00:00:00'), d = E.unitat === 'mm' ? 1 : 0;
        $('k-alta').innerHTML = nf(cv(a.mm), d) + '<span class="unitat">' + uTxt() + '</span>';
        $('k-alta-d').textContent = 'Interval del 80 %: ' + nf(cv(a.mm * fb), d) + '–' + nf(cv(a.mm * fa), d) + ' ' + uTxt() + ' · ' +
          (a.era5 > 0.05 ? nf(a.mm / a.era5, 1) + ' vegades ERA5-Land · ' : '') + dd.getDate() + ' ' + MESOS[dd.getMonth()];
      } else if (E.alta) { $('k-alta').textContent = '–'; $('k-alta-d').textContent = 'Encara no hi ha cap estimació aquesta temporada'; }
    });
  }

  // =================== CORBA SWE ===================
  function pintaCorba(t, ant) {
    var c = E.r.clima[E.zona].swe, s = estil(), dies = E.r.dies_clima;
    function m(arr) { return arr.map(function (v) { return u(v); }); }
    var ds = [
      { label: 'Màxim', data: m(c.max), borderWidth: 0, pointRadius: 0, fill: false },
      { label: 'Mínim–màxim', data: m(c.min), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: fosc() ? 'rgba(90,162,255,.10)' : 'rgba(31,111,235,.07)' },
      { label: 'P90', data: m(c.p90), borderWidth: 0, pointRadius: 0, fill: false },
      { label: 'Percentils 10–90', data: m(c.p10), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: fosc() ? 'rgba(90,162,255,.22)' : 'rgba(31,111,235,.16)' },
      { label: 'Mitjana 2000–2025', data: m(c.mitjana), borderColor: s.c, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 }
    ];
    if (ant) { ds.push({ label: nomTemp(E.temp - 1), data: m(ant.era5[E.zona].swe), borderColor: '#94a3b8', borderWidth: 1.5, pointRadius: 0 }); }
    ds.push({ label: nomTemp(E.temp), data: m(t.era5[E.zona].swe), borderColor: '#e11d48', borderWidth: 2.5, pointRadius: 0 });
    ds.forEach(function (d) { d.tension = 0.2; d.spanGaps = false; });
    var x = alta(E.temp);
    if (x) {
      var lin = dies.map(function () { return null; }), baix = lin.slice(), alt = lin.slice();
      x.t.dies.forEach(function (d, i) {
        var k = idxDia(d);
        if (k < 0) { return; }
        if (x.s.mm[i] == null) { return; }
        lin[k] = x.conv(x.s.mm[i]); baix[k] = x.conv(x.s.mm[i] * E.alta.factor_baix); alt[k] = x.conv(x.s.mm[i] * E.alta.factor_alt);
      });
      ds.push({ label: 'Alta res. P90', data: alt, borderWidth: 0, pointRadius: 0, fill: false, spanGaps: true, tension: 0.2 });
      ds.push({ label: 'Interval 80 % (alta res.)', data: baix, borderWidth: 0, pointRadius: 0, fill: '-1', spanGaps: true, tension: 0.2, backgroundColor: fosc() ? 'rgba(167,139,250,.22)' : 'rgba(124,58,237,.13)' });
      ds.push({ label: 'Alta resolució (Sentinel-2 + estacions)', data: lin, borderColor: LILA, backgroundColor: LILA, borderWidth: 2, pointRadius: 2.5, spanGaps: true, tension: 0.2 });
    }
    $('t-corba').textContent = 'Equivalent en aigua de la neu (' + uTxt() + ') · ' + nomZona(E.zona);
    graf('g-corba', {
      type: 'line', data: { labels: dies.map(etDia), datasets: ds },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 12, filter: function (l) { return l.text !== 'Màxim' && l.text !== 'P90' && l.text !== 'Alta res. P90'; } } },
          tooltip: { filter: function (it) { return it.raw != null; }, callbacks: { label: function (x) { return x.dataset.label.replace('Mínim–màxim', 'Mínim').replace('Percentils 10–90', 'P10').replace('Interval 80 % (alta res.)', 'Alta res. P10') + ': ' + nf(x.raw, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt(); } } } },
        scales: { x: { ticks: { color: s.c, autoSkip: false, maxRotation: 0, callback: function (v, i) { return dies[i].slice(3) === '01' ? MESOS[Number(dies[i].slice(0, 2)) - 1] : null; } }, grid: { color: s.gr } },
                  y: { min: 0, title: { display: true, text: uTxt(), color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } } } }
    });
    var st = estat(t, E.zona);
    $('n-corba').textContent = st ? 'Última dada (' + etDia(st.md) + '): ' + fmtU(st.swe) + (st.mitjana > 0.05 ? ', ' + Math.round(100 * st.swe / st.mitjana) + ' % de la mitjana. ' + posicio(st) + '.' : '.') : '';
    var na = x ? 'En lila, l\'estimació setmanal d\'alta resolució (Sentinel-2 + estacions), que recupera la neu de les cotes altes.' : (E.alta && E.temp < 2021 ? 'L\'estimació d\'alta resolució comença la temporada 2021–22.' : '');
    if (na) { var sp = document.createElement('span'); sp.textContent = na; $('n-corba').appendChild(document.createTextNode(' ')); $('n-corba').appendChild(sp); }
  }

  // =================== BALANÇ ===================
  function pintaBalanc(t) {
    var e = t.era5[E.zona], s = estil(), i = ultim(e.swe), dies = E.r.dies_clima;
    var acu = [], abl = [], emm = [], a = 0, b = 0;
    for (var k = 0; k < dies.length; k++) {
      if (k > i) { acu.push(null); abl.push(null); emm.push(null); continue; }
      a += e.neu[k] || 0; b += e.fusio[k] || 0;
      acu.push(u(a)); abl.push(u(b)); emm.push(u(e.swe[k]));
    }
    var st = estat(t, E.zona);
    if (st) {
      var res = st.acu - st.abl - st.swe;
      $('b-acu').textContent = fmtU(st.acu); $('b-acu-d').textContent = nf(st.acu) + ' mm de neu (en aigua) des de l\'1 d\'octubre';
      $('b-abl').textContent = fmtU(st.abl); $('b-abl-d').textContent = st.acu > 0 ? (st.abl >= st.acu ? 'Ja s\'ha fos tot el que ha caigut' : Math.round(100 * st.abl / st.acu) + ' % del que ha caigut ja s\'ha fos') : '';
      $('b-emm').textContent = fmtU(st.swe); $('b-emm-d').textContent = 'Residu (sublimació, pluja, model): ' + fmtU(res);
      $('b-taxa').textContent = st.taxa == null ? '–' : nf(st.taxa, 1) + ' mm/dia';
      $('b-taxa-d').textContent = st.taxa == null ? '' : '≈ ' + nf(st.taxa * area() / 1000, 1) + ' hm³/dia d\'aigua de fusió · ' + nf(st.taxa * area() / 86.4, 0) + ' m³/s';
    }
    $('t-balanc').textContent = 'Acumulació, ablació i emmagatzematge (' + uTxt() + ') · ' + nomZona(E.zona) + ' · ' + nomTemp(E.temp);
    graf('g-balanc', {
      type: 'line', data: { labels: dies.map(etDia), datasets: [
        { label: 'Acumulació (neu caiguda)', data: acu, borderColor: s.neu, backgroundColor: s.neu, borderWidth: 2, pointRadius: 0 },
        { label: 'Ablació (fusió)', data: abl, borderColor: '#f97316', backgroundColor: '#f97316', borderWidth: 2, pointRadius: 0 },
        { label: 'Emmagatzemat (SWE)', data: emm, borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,.2)', fill: 'origin', borderWidth: 2, pointRadius: 0 }
      ] },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 12 } }, tooltip: { filter: function (it) { return it.raw != null; }, callbacks: { label: function (x) { return x.dataset.label + ': ' + nf(x.raw, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt(); } } } },
        scales: { x: { ticks: { color: s.c, autoSkip: false, maxRotation: 0, callback: function (v, j) { return dies[j].slice(3) === '01' ? MESOS[Number(dies[j].slice(0, 2)) - 1] : null; } }, grid: { color: s.gr } },
                  y: { min: 0, title: { display: true, text: uTxt() + ' acumulats', color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } } } }
    });
  }

  // =================== CONQUES ===================
  function filesConques(t) {
    return E.r.zones.filter(function (z) { return z !== TOT; }).map(function (z) {
      var s = estat(t, z), ind = E.r.indicadors[String(E.actual - 1)] && E.r.indicadors[String(E.actual - 1)][z];
      var swe = s ? s.swe : 0, mit = s ? s.mitjana : null;
      var a = ultimAlta(E.actual, z);
      return { z: z, swe: swe, vol: swe * area(z) / 1000, pc: mit >= MIN_MITJANA ? Math.round(100 * swe / mit) : null, pic: ind && ind.swe_max_hm3, alta: a ? a.mm * a.x.area / 1000 : null };
    });
  }
  function pintaConques() {
    temporada(E.actual).then(function (t) {
      var f = filesConques(t); E.files = f; var tot = f.reduce(function (x, y) { return x + y.vol; }, 0);
      $('c-taula').querySelector('tbody').innerHTML = f.map(function (r) {
        return '<tr data-z="' + esc(r.z) + '"' + (r.z === E.zona ? ' class="triada"' : '') + '><td>' + esc(r.z) + '</td>' +
          '<td class="n">' + nf(r.swe, r.swe < 10 ? 1 : 0) + ' mm</td><td class="n">' + nf(r.vol, r.vol < 10 ? 1 : 0) + ' hm³</td>' + (E.alta ? '<td class="n c-alta">' + (r.alta == null ? '–' : nf(r.alta, r.alta < 10 ? 1 : 0) + ' hm³') + '</td>' : '') +
          '<td class="n"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;background:' + colorAnom(r.pc) + '"></i>' + (r.pc == null ? '–' : r.pc + ' %') + '</td><td class="n">' + (r.pic ? nf(r.pic) + ' hm³' : '–') + '</td>' +
          '<td class="n">' + nf(area(r.z)) + ' km²</td><td class="ajusta">' + esc(RIUS[r.z] ? RIUS[r.z][0] : '') + '</td><td class="ajusta">' + esc(RIUS[r.z] ? RIUS[r.z][1] : '') + '</td></tr>';
      }).join('');
      $('c-taula').querySelectorAll('tbody tr').forEach(function (tr) { tr.addEventListener('click', function () { triaZona(tr.getAttribute('data-z')); }); });
      var ord = f.slice().sort(function (a, b) { return b.vol - a.vol; }), max = ord.length ? Math.max(ord[0].vol, 0.001) : 1;
      $('c-barres').innerHTML = ord.map(function (r) {
        return '<div class="m-comp-fila' + (r.z === E.zona ? ' m-comp-neu' : '') + '"><span>' + esc(r.z) + '</span><span class="m-barra"><i style="width:' + (100 * r.vol / max) + '%;background:' + colorAnom(r.pc) + '"></i></span><b>' + nf(r.vol, r.vol < 10 ? 1 : 0) + ' hm³</b>' +
          '<small>' + (tot > 0 ? Math.round(100 * r.vol / tot) + ' % del total' : '') + ' · ' + nf(r.vol * 1000 / area(r.z), 1) + ' mm' + '</small></div>';
      }).join('');
      $('c-escala').innerHTML = ESCALA.map(function (e) { return '<span><i style="background:' + e[1] + '"></i>' + e[2] + '</span>'; }).join('') + '<span><i style="background:#cfd6e0"></i>Sense referència</span>';
      if (E.capa) { E.capa.setStyle(estilZona); }
      pintaFranges();
    });
  }
  function pintaFranges() {
    // La temporada més recent que tingui el repartiment per cota (la en curs pot no tenir-ne encara)
    var anys = E.alta ? Object.keys(E.alta.temporades).sort().reverse() : [], t = null;
    var tAny = null;
    for (var i = 0; i < anys.length && !t; i++) { var x = E.alta.temporades[anys[i]]; if (x.franges) { t = x; tAny = anys[i]; } }
    if (!t) { return; }
    var cl = Object.keys(t.franges).sort(function (a, b) { return a - b; }), s = estil();
    var et = cl.map(function (c) { var c2 = Number(c) + 200; return c2 > 3000 ? '> ' + nf(Number(c)) + ' m' : nf(Number(c)) + '–' + nf(c2) + ' m'; });
    var fb = E.alta.factor_baix, fa = E.alta.factor_alt, dd = new Date(t.data_franges + 'T00:00:00');
    $('c-franges-g').hidden = false;
    $('t-franges').textContent = 'On és l\'aigua: volum per franja de cota · Tot el Pirineu català · ' + dd.getDate() + ' ' + MESOS[dd.getMonth()] + ' ' + dd.getFullYear();
    // Si encara no hi ha repartiment d'aquesta temporada, es diu clarament que és d'una altra
    var antiga = Number(tAny) !== E.actual, lloc = $('g-franges').parentNode;
    if (antiga) { $('t-franges').appendChild(document.createTextNode(' (temporada ' + nomTemp(Number(tAny)) + ')')); }
    // A principi de temporada no es mostra d'entrada un gràfic d'una altra temporada: es pot obrir amb un botó
    lloc.hidden = antiga && !E.frAntiga;
    if (lloc.hidden) {
      $('t-franges').textContent = 'On és l\'aigua: volum per franja de cota';
      $('n-franges').textContent = 'Aquesta temporada encara no hi ha cap estimació d\'alta resolució per franja de cota. ';
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'm-comparteix';
      b.textContent = 'Mostra la de la temporada ' + nomTemp(Number(tAny));
      b.addEventListener('click', function () { E.frAntiga = true; pintaFranges(); });
      $('n-franges').appendChild(b);
      return;
    }
    graf('g-franges', {
      type: 'bar', data: { labels: et, datasets: [
        { label: 'Alta resolució (Sentinel-2 + estacions)', data: cl.map(function (c) { return t.franges[c].hm3; }), backgroundColor: LILA, borderRadius: 3 },
        { label: 'ERA5-Land', data: cl.map(function (c) { return t.franges[c].era5_hm3; }), backgroundColor: s.neu, borderRadius: 3 }
      ] },
      options: { maintainAspectRatio: false, animation: false,
        plugins: { legend: { labels: { color: s.c, boxWidth: 12 } },
          tooltip: { callbacks: { label: function (x) { var f = t.franges[cl[x.dataIndex]]; return x.dataset.label + ': ' + nf(x.raw, x.raw < 10 ? 1 : 0) + ' hm³' + (x.datasetIndex === 0 ? ' · ' + nf(f.neu_km2) + ' km² nevats' + (f.gruix_cm != null ? ' · ' + nf(f.gruix_cm) + ' cm de gruix mitjà' : '') : ''); } } } },
        scales: { x: { ticks: { color: s.c, maxRotation: 0, autoSkip: true }, grid: { display: false } }, y: { min: 0, title: { display: true, text: 'hm³', color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } } } }
    });
    var tot = cl.reduce(function (a, c) { return a + (t.franges[c].hm3 || 0); }, 0), e5 = cl.reduce(function (a, c) { return a + (t.franges[c].era5_hm3 || 0); }, 0);
    var alts = cl.filter(function (c) { return Number(c) >= 2200; }).reduce(function (a, c) { return a + (t.franges[c].hm3 || 0); }, 0);
    $('n-franges').textContent = 'Total: ' + nf(tot) + ' hm³ (interval del 80 %: ' + nf(tot * fb) + '–' + nf(tot * fa) + ' hm³), davant de ' + nf(e5) + ' hm³ d\'ERA5-Land a la mateixa àrea. ' +
      (tot > 0 ? Math.round(100 * alts / tot) + ' % de l\'aigua és per sobre de ' + nf(2200) + ' m.' : '');
    // Frase a part (perquè es tradueixi sola): el gràfic és d'una temporada anterior
    if (antiga) { $('n-franges').insertBefore(document.createTextNode('Aquesta temporada encara no hi ha cap estimació d\'alta resolució: el gràfic mostra l\'última disponible, de la temporada ' + nomTemp(Number(tAny)) + '. '), $('n-franges').firstChild); }
  }
  function estilZona(f) {
    var r = (E.files || []).filter(function (x) { return x.z === f.properties.nom; })[0];
    return { color: f.properties.nom === E.zona ? '#e11d48' : '#fff', weight: f.properties.nom === E.zona ? 3 : 1.5, fillColor: colorAnom(r ? r.pc : null), fillOpacity: 0.75 };
  }
  function mapaConques() {
    var mapa = L.map('c-mapa', { scrollWheelZoom: false, zoomSnap: 0.25 });
    L.tileLayer(ICGC + 'topografic-gris/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC }).addTo(mapa);
    Promise.all([json('dades/zones.geojson'), temporada(E.actual)]).then(function (r) {
      E.files = filesConques(r[1]);
      E.capa = L.geoJSON(r[0], {
        style: estilZona,
        onEachFeature: function (f, l) {
          var x = E.files.filter(function (y) { return y.z === f.properties.nom; })[0];
          l.bindTooltip('<b>' + esc(f.properties.nom) + '</b><br>' + (x ? nf(x.vol, x.vol < 10 ? 1 : 0) + ' hm³ · ' + nf(x.swe, 1) + ' mm' + (x.pc != null ? ' · ' + x.pc + ' % del normal' : '') : ''), { sticky: true });
          l.on('click', function () { triaZona(f.properties.nom); });
        }
      }).addTo(mapa);
      mapa.fitBounds(E.capa.getBounds());
    });
  }

  // =================== SÈRIE HISTÒRICA ===================
  function pintaHistoric() {
    var r = E.r, s = estil(), anys = r.temporades, z = E.zona;
    var ind = anys.map(function (a) { return (r.indicadors[String(a)] || {})[z] || {}; });
    var pics = ind.map(function (x) { return x.swe_max_mm == null ? null : (E.unitat === 'hm3' ? (x.swe_max_hm3 != null ? x.swe_max_hm3 : x.swe_max_mm * area() / 1000) : x.swe_max_mm); });
    var compl = pics.filter(function (v, i) { return v != null && ind[i].complet; }), mitj = compl.length ? compl.reduce(function (a, b) { return a + b; }, 0) / compl.length : null;
    $('t-pic').textContent = 'Pic de SWE per temporada (' + uTxt() + ') · ' + nomZona(z);
    graf('g-pic', {
      type: 'bar', data: { labels: anys.map(nomTemp), datasets: [
        { type: 'line', label: 'Mitjana de les temporades completes', data: anys.map(function () { return mitj; }), borderColor: s.c, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 },
        { label: 'Pic de SWE', data: pics, backgroundColor: anys.map(function (a, i) { return ind[i].complet ? s.neu : 'rgba(225,29,72,.55)'; }), borderRadius: 3 }
      ] },
      options: { maintainAspectRatio: false, animation: false,
        plugins: { legend: { labels: { color: s.c, boxWidth: 12 } },
          tooltip: { callbacks: { label: function (x) { if (x.dataset.type === 'line') { return 'Mitjana: ' + nf(x.raw) + ' ' + uTxt(); } var d = ind[x.dataIndex]; return 'Pic: ' + nf(x.raw, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt() + (d.data_swe_max ? ' el ' + dataCat(d.data_swe_max) : '') + (d.complet ? '' : ' (temporada en curs)'); } } } },
        scales: { x: { ticks: { color: s.c, maxRotation: 60 }, grid: { display: false } }, y: { min: 0, title: { display: true, text: uTxt(), color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } } } }
    });
    $('n-pic').textContent = 'En vermell, la temporada en curs (pic provisional). Mitjana del pic: ' + (mitj == null ? '–' : nf(mitj, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt()) + '.';
    // Període de fusió (barres flotants en dies des de l'1 d'octubre)
    var fus = anys.map(function (a, i) { var d = ind[i]; return d.data_swe_max && d.fi_neu_swe ? [diaTemp(a, d.data_swe_max), diaTemp(a, d.fi_neu_swe)] : null; });
    function etDiaTemp(n) { var d = new Date(2001, 9, 1 + n); return d.getDate() + ' ' + MESOS[d.getMonth()]; }
    graf('g-fusio', {
      type: 'bar', data: { labels: anys.map(nomTemp), datasets: [{ label: 'Del pic a la fi de la neu', data: fus, backgroundColor: '#f97316', borderRadius: 3, borderSkipped: false }] },
      options: { maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false },
          tooltip: { callbacks: { label: function (x) { var d = ind[x.dataIndex]; return ['Pic: ' + dataCat(d.data_swe_max), 'Sense neu: ' + dataCat(d.fi_neu_swe), (x.raw[1] - x.raw[0]) + ' dies de fusió' + (d.fusio_mm_dia != null ? ' · ' + nf(d.fusio_mm_dia, 1) + ' mm/dia' : '')]; } } } },
        scales: { x: { ticks: { color: s.c, maxRotation: 60 }, grid: { display: false } },
                  y: { min: 30, max: 300, reverse: true, ticks: { color: s.c, stepSize: 30, callback: function (v) { return etDiaTemp(v); } }, grid: { color: s.gr } } } }
    });
    // Rècords
    var v = anys.map(function (a, i) { return { a: a, d: ind[i], p: pics[i] }; }).filter(function (x) { return x.d.complet && x.p != null; });
    if (!v.length) { $('h-records').innerHTML = ''; return; }
    var mx = v.slice().sort(function (a, b) { return b.p - a.p; })[0], mn = v.slice().sort(function (a, b) { return a.p - b.p; })[0];
    var ff = v.filter(function (x) { return x.d.fi_neu_swe; }).map(function (x) { return { a: x.a, n: diaTemp(x.a, x.d.fi_neu_swe), d: x.d.fi_neu_swe }; });
    var tard = ff.slice().sort(function (a, b) { return b.n - a.n; })[0], aviat = ff.slice().sort(function (a, b) { return a.n - b.n; })[0];
    function rec(ic, et, val, det) { return '<div class="record"><span class="ic">' + ic + '</span><span class="et">' + et + '</span><b>' + val + '</b><span class="det">' + det + '</span></div>'; }
    $('h-records').innerHTML = rec('💧', 'Reserva més gran', nf(mx.p, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt(), nomTemp(mx.a) + ' · ' + dataCat(mx.d.data_swe_max)) +
      rec('🏜️', 'Reserva més petita', nf(mn.p, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt(), nomTemp(mn.a)) +
      (tard ? rec('🗓️', 'Fusió més tardana', dataCat(tard.d), nomTemp(tard.a)) : '') +
      (aviat ? rec('🌡️', 'Fusió més primerenca', dataCat(aviat.d), nomTemp(aviat.a)) : '');
  }

  // =================== EMBASSAMENTS ===================
  function initEmbassaments() {
    var a = E.actual, ar = area(TOT);
    Promise.all([temporada(a - 1), temporada(a)]).then(function (t) {
      var punts = [];
      t.forEach(function (tt) {
        var d0 = new Date(tt.inici + 'T00:00:00');
        tt.era5[TOT].swe.forEach(function (v, i) { if (v != null) { punts.push({ x: d0.getTime() + i * 86400000, y: v * ar / 1000 }); } });
      });
      E.neu = punts; E.emb = [];
      var hm3 = punts.length ? punts[punts.length - 1].y : 0, ant = E.r.indicadors[String(a - 1)] && E.r.indicadors[String(a - 1)][TOT];
      comparacio(hm3, ant && ant.swe_max_hm3);
      grafAigua();
      var desde = new Date(punts[0].x).toISOString().slice(0, 19);
      return socrata('gn9e-3qhr', { $select: 'dia, estaci, volum_embassat, percentatge_volum_embassat', $where: "dia >= '" + desde + "' AND estaci in ('" + EMB_ACA.join("','") + "')", $order: 'dia', $limit: 5000 });
    }).then(function (r) {
      var cap = {}, perDia = {};
      r.forEach(function (l) {
        var v = Number(l.volum_embassat), p = Number(l.percentatge_volum_embassat);
        if (p > 0) { cap[l.estaci] = v / (p / 100); }
        (perDia[l.dia.slice(0, 10)] = perDia[l.dia.slice(0, 10)] || {})[l.estaci] = v;
      });
      var capTot = EMB_ACA.reduce(function (s, e) { return s + (cap[e] || 0); }, 0);
      E.emb = Object.keys(perDia).sort().filter(function (d) { return Object.keys(perDia[d]).length === EMB_ACA.length; })
        .map(function (d) { var v = 0; for (var e in perDia[d]) { v += perDia[d][e]; } return { x: new Date(d + 'T00:00:00').getTime(), y: 100 * v / capTot, v: v }; });
      var ult = E.emb[E.emb.length - 1];
      if (ult) {
        $('k-emb').textContent = nf(ult.y) + ' %';
        $('k-emb-d').textContent = nf(ult.v) + ' de ' + nf(capTot) + ' hm³ · ' + dataCat(new Date(ult.x).toISOString()) + ' · ACA';
      }
      grafAigua();
    }).catch(function () { $('k-emb-d').textContent = 'No s\'han pogut carregar les dades de l\'ACA'; });
  }
  function comparacio(hm3, maxAnt) {
    var max = Math.max.apply(null, CAPACITATS.map(function (c) { return c[1]; }).concat([hm3, maxAnt || 0]));
    function quant(v, cap, qui) { return v >= cap ? qui + ' l\'omple ' + nf(v / cap, 1) + ' cops' : qui + ' n\'ompliria el ' + Math.round(100 * v / cap) + ' %'; }
    $('w-comp').innerHTML = '<div class="m-comp-fila m-comp-neu"><span>❄ Neu d\'ara</span><span class="m-barra"><i style="width:' + (100 * hm3 / max) + '%"></i></span><b>' + nf(hm3) + ' hm³</b></div>' +
      (maxAnt ? '<div class="m-comp-fila m-comp-neu2"><span>❄ Pic de la temporada passada</span><span class="m-barra"><i style="width:' + (100 * maxAnt / max) + '%"></i></span><b>' + nf(maxAnt) + ' hm³</b></div>' : '') +
      CAPACITATS.map(function (c) {
        return '<div class="m-comp-fila"><span>' + esc(c[0]) + '</span><span class="m-barra"><i style="width:' + (100 * c[1] / max) + '%"></i></span><b>' + nf(c[1]) + ' hm³</b>' +
          '<small>' + quant(hm3, c[1], 'la neu d\'ara') + (maxAnt ? ' · ' + quant(maxAnt, c[1], 'el pic de l\'any passat') : '') + '</small></div>';
      }).join('');
  }
  function grafAigua() {
    if (!E.neu) { return; }
    var s = estil();
    graf('w-graf', {
      type: 'line',
      data: { datasets: [
        { label: 'Aigua a la neu (hm³)', data: E.neu, yAxisID: 'y', borderColor: s.neu, backgroundColor: 'rgba(31,111,235,.18)', fill: 'origin', pointRadius: 0, borderWidth: 2, tension: 0.2 },
        { label: 'Embassaments de capçalera (% ple)', data: E.emb, yAxisID: 'y2', borderColor: '#10b981', pointRadius: 0, borderWidth: 2, tension: 0.2 }
      ] },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 14 } },
          tooltip: { callbacks: { title: function (it) { var d = new Date(it[0].raw.x); return d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + d.getFullYear(); }, label: function (c) { return c.dataset.label + ': ' + nf(c.raw.y); } } } },
        scales: { x: { type: 'time', time: { unit: 'month' }, ticks: { color: s.c, callback: function (v) { return MESOS[new Date(v).getMonth()]; } }, grid: { color: s.gr } },
                  y: { min: 0, position: 'left', title: { display: true, text: 'hm³ a la neu', color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } },
                  y2: { min: 0, max: 100, position: 'right', title: { display: true, text: '% embassaments', color: s.c }, ticks: { color: s.c, callback: function (v) { return v + ' %'; } }, grid: { display: false } } } }
    });
  }
})();
