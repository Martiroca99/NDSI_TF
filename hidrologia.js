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
    if (s.swe > s.p90) { return 'Més alt que 9 anys de cada 10 (per sobre del P90)'; }
    if (s.swe < s.p10) { return 'Més baix que 9 anys de cada 10 (per sota del P10)'; }
    return 'Dins del que passa 8 anys de cada 10 (P10–P90)';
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
    $('c-th-max').textContent = 'Màxim ' + nomTemp(E.actual - 1) + ' (model)';
    return Promise.all([temporada(E.actual), temporada(E.actual - 1),
      json('dades/swe_alta.json').then(function (a) { E.alta = a && a.temporades && Object.keys(a.temporades).length ? a : null; }, function () {})]);
  }).then(function () {
    if (E.alta) { $('m-alta-p').hidden = false; document.querySelectorAll('.c-alta').forEach(function (x) { x.hidden = false; }); metodeAlta(); }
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
  function pintaTot() { pintaReserva(); pintaAlta(); pintaTemporada(); pintaConques(); pintaHistoric(); }
  function pintaTemporada() {
    Promise.all([temporada(E.temp), E.temp > E.r.temporades[0] ? temporada(E.temp - 1) : Promise.resolve(null)])
      .then(function (t) { pintaCorba(t[0], t[1]); pintaBalanc(t[0]); }, function () {});
  }

  // =================== RESERVA ===================
  // Xifra arrodonida a dues xifres significatives (no té més precisió)
  function fmtV(v) { return v >= 100 ? nf(Math.round(v / 10) * 10) : v >= 10 ? nf(v) : nf(v, 1); }
  // Embassament de capacitat més semblant a un volum (per fer-se'n una idea)
  function semblant(hm3) {
    var b = null;
    CAPACITATS.forEach(function (c) { var d = Math.abs(Math.log(Math.max(hm3, 0.01) / c[1])); if (!b || d < b.d) { b = { c: c, d: d }; } });
    return b.c;
  }
  function pintaReserva() {
    temporada(E.actual).then(function (t) {
      var s = estat(t, E.zona), a = ultimAlta(E.actual), hm3 = 0, dd;
      $('r-zona').textContent = nomZona(E.zona);
      // 1. Quanta aigua hi ha: millor estimació (Sentinel-2 + estacions); si no n'hi ha, el model
      if (a) {
        hm3 = a.mm * a.x.area / 1000; dd = new Date(a.d + 'T00:00:00');
        var lo = hm3 * E.alta.factor_baix, hi = hm3 * E.alta.factor_alt;
        $('k-alta').innerHTML = fmtV(hm3) + '<span class="unitat">hm³</span>';
        $('k-alta-d').textContent = 'Probablement entre ' + fmtV(lo) + ' i ' + fmtV(hi) + ' hm³ · ' + nf(a.mm, a.mm < 10 ? 1 : 0) + ' mm · satèl·lit + estacions';
        $('r-data').textContent = 'Estimació del ' + dd.getDate() + ' ' + MESOS[dd.getMonth()];
        $('r-quant').textContent = hm3 < 0.5 ? 'Pràcticament no hi ha neu.' : 'La neu guarda uns ' + fmtV(hm3) + ' hm³ d\'aigua, probablement entre ' + fmtV(lo) + ' i ' + fmtV(hi) + ' hm³.';
      } else if (s) {
        hm3 = s.swe * area() / 1000; dd = s.data;
        $('k-alta').innerHTML = fmtV(hm3) + '<span class="unitat">hm³</span>';
        $('k-alta-d').textContent = 'Model ERA5-Land, que sol quedar-se curt: encara no hi ha estimació amb satèl·lit';
        $('r-data').textContent = 'Model del ' + dd.getDate() + ' ' + MESOS[dd.getMonth()];
        $('r-quant').textContent = hm3 < 0.5 ? 'Pràcticament no hi ha neu.' : 'Segons el model ERA5-Land, la neu guarda unes ' + fmtV(hm3) + ' hm³ d\'aigua; probablement n\'hi ha més.';
      } else {
        $('k-alta').innerHTML = '0<span class="unitat">hm³</span>'; $('k-alta-d').textContent = ''; $('r-data').textContent = '';
        $('r-quant').textContent = 'Encara no hi ha neu.';
      }
      // 2. És molt o poc: model ERA5-Land, comparat amb el mateix dia del 2000–2025
      var c = '';
      if (s && s.mitjana >= MIN_MITJANA) {
        var pc = Math.round(100 * s.swe / s.mitjana);
        $('k-anom').textContent = pc + ' %';
        $('k-anom-d').textContent = posicio(s) + ' · model ERA5-Land, 2000–2025';
        c = s.max != null && s.swe > s.max ? 'És el valor més alt per a aquesta data des del 2000: un ' + pc + ' % del que és habitual.'
          : s.min != null && s.swe < s.min ? 'És el valor més baix per a aquesta data des del 2000: un ' + pc + ' % del que és habitual.'
          : s.swe > s.p90 ? 'És molta neu per a aquesta data: un ' + pc + ' % del que és habitual.'
          : s.swe < s.p10 ? 'És poca neu per a aquesta data: un ' + pc + ' % del que és habitual.'
          : pc < 80 ? 'És menys del que és habitual per a aquesta data (' + pc + ' %), però encara dins del que passa 8 anys de cada 10.'
          : pc > 120 ? 'És més del que és habitual per a aquesta data (' + pc + ' %), però dins del que passa 8 anys de cada 10.'
          : 'És a prop del que és habitual per a aquesta data (' + pc + ' %).';
      } else {
        $('k-anom').textContent = '–';
        $('k-anom-d').textContent = s && s.mitjana > 0.05 ? 'Massa aviat per comparar: en aquesta data normalment hi ha molt poca neu' : 'En aquesta data normalment encara no hi ha neu';
        c = s && s.mitjana > 0.05 ? 'Encara és aviat per dir si és molt o poc: en aquesta data normalment hi ha molt poca neu.' : '';
      }
      $('r-comp').textContent = c;
      // 3. Equivalència amb un embassament conegut
      if (hm3 >= 0.5) {
        var e = semblant(hm3), r = hm3 / e[1];
        $('k-equiv').textContent = r < 0.95 ? Math.round(100 * r) + ' %' : nf(r, 1) + ' ×';
        $('k-equiv-d').innerHTML = '<span>' + esc(r < 0.95 ? 'de l\'embassament de' : 'l\'embassament de') + '</span> <span>' + esc(e[0]) + '</span> <span>(' + nf(e[1]) + ' hm³)</span>';
      } else { $('k-equiv').textContent = '–'; $('k-equiv-d').textContent = ''; }
    });
  }

  // =================== MILLOR ESTIMACIÓ SETMANAL ===================
  function pintaAlta() {
    if (!E.alta) { return; }
    var dies = E.r.dies_clima, s = estil(), ds = [], anys = Object.keys(E.alta.temporades).map(Number).filter(function (a) { return a <= E.actual; }).sort();
    if (!anys.length) { return; }
    $('g-alta-g').hidden = false;
    function serie(a, f) {
      var x = alta(a), out = dies.map(function () { return null; });
      if (!x) { return out; }
      x.t.dies.forEach(function (d, i) { var k = idxDia(d); if (k >= 0 && x.s.mm[i] != null) { out[k] = x.conv(x.s.mm[i] * f); } });
      return out;
    }
    anys.forEach(function (a) {
      if (a === E.actual) { return; }
      ds.push({ label: nomTemp(a), data: serie(a, 1), borderColor: a === E.actual - 1 ? (fosc() ? 'rgba(154,171,194,.95)' : 'rgba(71,85,105,.85)') : (fosc() ? 'rgba(154,171,194,.4)' : 'rgba(91,100,117,.3)'), borderWidth: a === E.actual - 1 ? 1.8 : 1.2, pointRadius: 0, spanGaps: true, tension: 0.2 });
    });
    if (anys.indexOf(E.actual) >= 0) {
      ds.push({ label: 'Marge alt', data: serie(E.actual, E.alta.factor_alt), borderWidth: 0, pointRadius: 0, fill: false, spanGaps: true, tension: 0.2 });
      ds.push({ label: 'Marge d\'error (8 de cada 10)', data: serie(E.actual, E.alta.factor_baix), borderWidth: 0, pointRadius: 0, fill: '-1', spanGaps: true, tension: 0.2, backgroundColor: fosc() ? 'rgba(167,139,250,.25)' : 'rgba(124,58,237,.15)' });
      ds.push({ label: nomTemp(E.actual), data: serie(E.actual, 1), borderColor: LILA, backgroundColor: LILA, borderWidth: 2.5, pointRadius: 2.5, spanGaps: true, tension: 0.2 });
    }
    $('t-alta').textContent = 'Millor estimació setmanal (' + uTxt() + ') · ' + nomZona(E.zona);
    graf('g-alta', {
      type: 'line', data: { labels: dies.map(etDia), datasets: ds },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 12, filter: function (l) { return l.text !== 'Marge alt'; } } },
          tooltip: { filter: function (it) { return it.raw != null && it.dataset.label !== 'Marge alt'; }, callbacks: { label: function (x) { return x.dataset.label.replace('Marge d\'error (8 de cada 10)', 'Marge baix') + ': ' + nf(x.raw, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt(); } } } },
        scales: { x: { ticks: { color: s.c, autoSkip: false, maxRotation: 0, callback: function (v, i) { return dies[i].slice(3) === '01' ? MESOS[Number(dies[i].slice(0, 2)) - 1] : null; } }, grid: { color: s.gr } },
                  y: { min: 0, title: { display: true, text: uTxt(), color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } } } }
    });
    var u = ultimAlta(E.actual);
    $('n-alta').textContent = u ? 'Última estimació (' + etDia(u.d.slice(5)) + '): ' + fmtV(u.x.conv(u.mm)) + ' ' + uTxt() + ', probablement entre ' + fmtV(u.x.conv(u.mm * E.alta.factor_baix)) + ' i ' + fmtV(u.x.conv(u.mm * E.alta.factor_alt)) + ' ' + uTxt() + '. Les setmanes amb massa núvols no surten.' : 'Encara no hi ha cap estimació aquesta temporada.';
  }

  // =================== CORBA SWE ===================
  function pintaCorba(t, ant) {
    var c = E.r.clima[E.zona].swe, s = estil(), dies = E.r.dies_clima;
    function m(arr) { return arr.map(function (v) { return u(v); }); }
    var ds = [
      { label: 'Màxim', data: m(c.max), borderWidth: 0, pointRadius: 0, fill: false },
      { label: 'Mínim–màxim', data: m(c.min), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: fosc() ? 'rgba(90,162,255,.10)' : 'rgba(31,111,235,.07)' },
      { label: 'P90', data: m(c.p90), borderWidth: 0, pointRadius: 0, fill: false },
      { label: '8 de cada 10 anys (P10–P90)', data: m(c.p10), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: fosc() ? 'rgba(90,162,255,.22)' : 'rgba(31,111,235,.16)' },
      { label: 'Mitjana 2000–2025', data: m(c.mitjana), borderColor: s.c, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 }
    ];
    if (ant) { ds.push({ label: nomTemp(E.temp - 1), data: m(ant.era5[E.zona].swe), borderColor: '#94a3b8', borderWidth: 1.5, pointRadius: 0 }); }
    ds.push({ label: nomTemp(E.temp), data: m(t.era5[E.zona].swe), borderColor: '#e11d48', borderWidth: 2.5, pointRadius: 0 });
    ds.forEach(function (d) { d.tension = 0.2; d.spanGaps = false; });
    $('t-corba').textContent = 'Aigua a la neu segons el model ERA5-Land (' + uTxt() + ') · ' + nomZona(E.zona);
    graf('g-corba', {
      type: 'line', data: { labels: dies.map(etDia), datasets: ds },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 12, filter: function (l) { return l.text !== 'Màxim' && l.text !== 'P90'; } } },
          tooltip: { filter: function (it) { return it.raw != null; }, callbacks: { label: function (x) { return x.dataset.label.replace('Mínim–màxim', 'Mínim').replace('8 de cada 10 anys (P10–P90)', 'P10') + ': ' + nf(x.raw, E.unitat === 'mm' ? 1 : 0) + ' ' + uTxt(); } } } },
        scales: { x: { ticks: { color: s.c, autoSkip: false, maxRotation: 0, callback: function (v, i) { return dies[i].slice(3) === '01' ? MESOS[Number(dies[i].slice(0, 2)) - 1] : null; } }, grid: { color: s.gr } },
                  y: { min: 0, title: { display: true, text: uTxt(), color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } } } }
    });
    var st = estat(t, E.zona);
    $('n-corba').textContent = st ? 'Última dada (' + etDia(st.md) + '): ' + fmtU(st.swe) + (st.mitjana > 0.05 ? ', ' + Math.round(100 * st.swe / st.mitjana) + ' % de la mitjana. ' + posicio(st) + '.' : '.') : '';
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
      $('b-emm').textContent = fmtU(st.swe); $('b-emm-d').textContent = 'Diferència no explicada (sublimació, pluja sobre neu, model): ' + fmtU(res);
      $('b-taxa').textContent = st.taxa == null ? '–' : nf(st.taxa, 1) + ' mm/dia';
      $('b-taxa-d').textContent = st.taxa == null ? '' : '≈ ' + nf(st.taxa * area() / 1000, 1) + ' hm³/dia d\'aigua de fusió · ' + nf(st.taxa * area() / 86.4, 0) + ' m³/s';
    }
    $('t-balanc').textContent = 'Neu caiguda, fosa i que queda (' + uTxt() + ') · ' + nomZona(E.zona) + ' · ' + nomTemp(E.temp);
    graf('g-balanc', {
      type: 'line', data: { labels: dies.map(etDia), datasets: [
        { label: 'Neu caiguda', data: acu, borderColor: s.neu, backgroundColor: s.neu, borderWidth: 2, pointRadius: 0 },
        { label: 'Neu fosa', data: abl, borderColor: '#f97316', backgroundColor: '#f97316', borderWidth: 2, pointRadius: 0 },
        { label: 'Neu que queda', data: emm, borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,.2)', fill: 'origin', borderWidth: 2, pointRadius: 0 }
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
      var f = filesConques(t); E.files = f;
      f.forEach(function (r) { r.vb = r.alta != null ? r.alta : r.vol; });
      var tot = f.reduce(function (x, y) { return x + y.vb; }, 0);
      $('c-taula').querySelector('tbody').innerHTML = f.map(function (r) {
        return '<tr data-z="' + esc(r.z) + '"' + (r.z === E.zona ? ' class="triada"' : '') + '><td>' + esc(r.z) + '</td>' +
          // Primer la millor estimació (Sentinel-2 + estacions); després el model ERA5-Land, com a context
          (E.alta ? '<td class="n c-alta">' + (r.alta == null ? '–' : nf(r.alta, r.alta < 10 ? 1 : 0) + ' hm³') + '</td>' : '') +
          '<td class="n"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;background:' + colorAnom(r.pc) + '"></i>' + (r.pc == null ? '–' : r.pc + ' %') + '</td>' +
          '<td class="n">' + nf(r.swe, r.swe < 10 ? 1 : 0) + ' mm</td><td class="n">' + nf(r.vol, r.vol < 10 ? 1 : 0) + ' hm³</td><td class="n">' + (r.pic ? nf(r.pic) + ' hm³' : '–') + '</td>' +
          '<td class="n">' + nf(area(r.z)) + ' km²</td><td class="ajusta">' + esc(RIUS[r.z] ? RIUS[r.z][0] : '') + (RIUS[r.z] ? '<br><small>' + esc(RIUS[r.z][1]) + '</small>' : '') + '</td></tr>';
      }).join('');
      $('c-taula').querySelectorAll('tbody tr').forEach(function (tr) { tr.addEventListener('click', function () { triaZona(tr.getAttribute('data-z')); }); });
      var ord = f.slice().sort(function (a, b) { return b.vb - a.vb; }), max = ord.length ? Math.max(ord[0].vb, 0.001) : 1;
      $('c-barres').innerHTML = ord.map(function (r) {
        return '<div class="m-comp-fila' + (r.z === E.zona ? ' m-comp-neu' : '') + '"><span>' + esc(r.z) + '</span><span class="m-barra"><i style="width:' + (100 * r.vb / max) + '%;background:' + colorAnom(r.pc) + '"></i></span><b>' + nf(r.vb, r.vb < 10 ? 1 : 0) + ' hm³</b>' +
          '<small>' + (tot > 0 ? Math.round(100 * r.vb / tot) + ' % del total' : '') + '</small></div>';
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
    $('t-pic').textContent = 'Màxim d\'aigua a la neu de cada hivern (' + uTxt() + ') · ' + nomZona(z);
    graf('g-pic', {
      type: 'bar', data: { labels: anys.map(nomTemp), datasets: [
        { type: 'line', label: 'Mitjana de les temporades completes', data: anys.map(function () { return mitj; }), borderColor: s.c, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 },
        { label: 'Màxim de la temporada', data: pics, backgroundColor: anys.map(function (a, i) { return ind[i].complet ? s.neu : 'rgba(225,29,72,.55)'; }), borderRadius: 3 }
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
      // Millor estimació setmanal (Sentinel-2 + estacions) dels mateixos mesos: és la línia principal del gràfic
      var pa = [], t0 = punts.length ? punts[0].x : 0;
      [a - 1, a].forEach(function (any) {
        var x = alta(any, TOT);
        if (!x) { return; }
        x.t.dies.forEach(function (d, i) { var ms = new Date(d + 'T00:00:00').getTime(); if (x.s.mm[i] != null && ms >= t0) { pa.push({ x: ms, y: x.s.mm[i] * x.area / 1000 }); } });
      });
      E.neuAlta = pa;
      var hm3 = punts.length ? punts[punts.length - 1].y : 0, ant = E.r.indicadors[String(a - 1)] && E.r.indicadors[String(a - 1)][TOT];
      var ua = ultimAlta(a, TOT), xa = alta(a - 1, TOT);
      if (ua) { hm3 = ua.mm * ua.x.area / 1000; }
      var picAnt = xa ? Math.max.apply(null, xa.s.mm.map(function (v) { return v || 0; })) * xa.area / 1000 : ant && ant.swe_max_hm3;
      comparacio(hm3, picAnt);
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
    // fmtV: la mateixa xifra arrodonida que la targeta de dalt
    $('w-comp').innerHTML = '<div class="m-comp-fila m-comp-neu"><span>❄ Neu d\'ara</span><span class="m-barra"><i style="width:' + (100 * hm3 / max) + '%"></i></span><b>' + fmtV(hm3) + ' hm³</b></div>' +
      (maxAnt ? '<div class="m-comp-fila m-comp-neu2"><span>❄ Pic de la temporada passada</span><span class="m-barra"><i style="width:' + (100 * maxAnt / max) + '%"></i></span><b>' + fmtV(maxAnt) + ' hm³</b></div>' : '') +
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
      data: { datasets: (E.neuAlta && E.neuAlta.length ? [
        { label: 'Aigua a la neu, millor estimació (hm³)', data: E.neuAlta, yAxisID: 'y', borderColor: LILA, backgroundColor: 'rgba(124,58,237,.16)', fill: 'origin', pointRadius: 2, borderWidth: 2.4, tension: 0.2 },
        { label: 'Model ERA5-Land (es queda curt)', data: E.neu, yAxisID: 'y', borderColor: s.neu, borderDash: [5, 4], pointRadius: 0, borderWidth: 1.4, tension: 0.2 }
      ] : [
        { label: 'Aigua a la neu, model ERA5-Land (hm³)', data: E.neu, yAxisID: 'y', borderColor: s.neu, backgroundColor: 'rgba(31,111,235,.18)', fill: 'origin', pointRadius: 0, borderWidth: 2, tension: 0.2 }
      ]).concat([
        { label: 'Embassaments de capçalera (% ple)', data: E.emb, yAxisID: 'y2', borderColor: '#10b981', pointRadius: 0, borderWidth: 2, tension: 0.2 }
      ]) },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 14 } },
          tooltip: { callbacks: { title: function (it) { var d = new Date(it[0].raw.x); return d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + d.getFullYear(); }, label: function (c) { return c.dataset.label + ': ' + nf(c.raw.y); } } } },
        scales: { x: { type: 'time', time: { unit: 'month' }, ticks: { color: s.c, callback: function (v) { return MESOS[new Date(v).getMonth()]; } }, grid: { color: s.gr } },
                  y: { min: 0, position: 'left', title: { display: true, text: 'hm³ a la neu', color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } },
                  y2: { min: 0, max: 100, position: 'right', title: { display: true, text: '% embassaments', color: s.c }, ticks: { color: s.c, callback: function (v) { return v + ' %'; } }, grid: { display: false } } } }
    });
  }
})();
