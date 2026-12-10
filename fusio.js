// A la muntanya: «Quan es fondrà la neu?» (#fusio) i la línia de fusió de la fitxa de cada lloc.
// Dades: dades/fusio.json (scripts/fusio.py, sense Earth Engine):
//   zones[zona][total|N|E|S|O].tipica[franja]  dia típic en què la franja deixa d'estar nevada (> 50 %),
//   comptat des de l'1 d'octubre; 'despres' = encara nevada a l'última imatge de la temporada (maig);
//   baixa/alta = percentils 20 i 80; anys[temporada][franja] = valor de cada any.
//   estimacio[zona] = desplaçament previst d'aquesta temporada (MODIS + ERA5-Land), només si r >= 0,4.
(function () {
  'use strict';
  var TOT = "Tota l'àrea";
  var ORDRE = ['N', 'E', 'S', 'O'];
  var COL = { N: '#1f6feb', E: '#2da44e', S: '#e8590c', O: '#8250df', total: '#6e7781' };
  var LANG = (document.documentElement.lang || 'ca').slice(0, 2);
  // Les frases es munten aquí en cada idioma (el traductor automàtic no pot amb frases fetes a trossos)
  var T = {
    ca: { loc: 'ca-ES', or: { total: 'totes les orientacions', N: 'nord', E: 'est', S: 'sud', O: 'oest' }, orCurt: { total: 'Totes', N: 'Nord', E: 'Est', S: 'Sud', O: 'Oest' },
      zonaTot: 'tot el Pirineu català', a: 'A {0} m, {1}, a {2}:', vessants: 'als vessants {0}', totes: 'en totes les orientacions',
      sol: 'la neu sol desaparèixer cap al <b>{0}</b>', entre: ' (la majoria d\'anys, entre el {0} i el {1})', anys: 'Calculat amb {0} temporades de Sentinel-2 (de la {1} a la {2}).',
      despres: 'la neu sol aguantar <b>més enllà de finals de maig</b>, quan s\'acaben les imatges de la temporada', despresAnys: ' (en {0} de {1} temporades)',
      cap: 'a aquesta altitud no hi sol haver un mantell continu de neu a l\'hivern (més de la meitat del terreny nevat).', poques: 'no hi ha prou temporades amb neu per donar una data típica.',
      estAviat: '<b>Massa aviat per estimar aquesta temporada.</b> Fins a març, la data de fusió depèn sobretot de la neu que encara ha de caure: ara la neu acumulada (ERA5-Land, {0}) gairebé no la prediu (r = {1}).',
      estOk: '<b>Aquesta temporada</b>, amb la neu acumulada fins al {0} (ERA5-Land), la fusió a la zona apunta a <b>{1}</b> (± {2} dies, r = {3}).',
      hora: '{0} dies abans del normal', tard: '{0} dies més tard del normal', normal: 'les dates normals', estNo: 'Encara no hi ha prou dades d\'aquesta temporada per fer cap estimació.',
      fitxa: 'Quan es fon? A la seva altitud i orientació, la neu sol desaparèixer cap al <b>{0}</b> (entre el {1} i el {2}).', fitxaDesp: 'Quan es fon? A la seva altitud i orientació la neu sol aguantar més enllà de finals de maig.',
      fitxaCap: 'Quan es fon? A la seva altitud la neu no sol fer un mantell continu: va i ve amb cada nevada.', fitxaMes: 'Més detall →', graf: 'Fi de la neu (data típica)', alt: 'Altitud', any: 'Temporada', mai: 'sense mantell', viu: 'encara nevat al maig', fran: 'Franja triada', beta: 'Estimació encara no validada. Mira l\'estat de validació de cada dada.' },
    es: { loc: 'es-ES', or: { total: 'todas las orientaciones', N: 'norte', E: 'este', S: 'sur', O: 'oeste' }, orCurt: { total: 'Todas', N: 'Norte', E: 'Este', S: 'Sur', O: 'Oeste' },
      zonaTot: 'todo el Pirineo catalán', a: 'A {0} m, {1}, en {2}:', vessants: 'en las vertientes {0}', totes: 'en todas las orientaciones',
      sol: 'la nieve suele desaparecer hacia el <b>{0}</b>', entre: ' (la mayoría de años, entre el {0} y el {1})', anys: 'Calculado con {0} temporadas de Sentinel-2 (de la {1} a la {2}).',
      despres: 'la nieve suele aguantar <b>más allá de finales de mayo</b>, cuando se acaban las imágenes de la temporada', despresAnys: ' (en {0} de {1} temporadas)',
      cap: 'a esta altitud no suele haber un manto continuo de nieve en invierno (más de la mitad del terreno nevado).', poques: 'no hay suficientes temporadas con nieve para dar una fecha típica.',
      estAviat: '<b>Demasiado pronto para estimar esta temporada.</b> Hasta marzo, la fecha de fusión depende sobre todo de la nieve que aún tiene que caer: ahora la nieve acumulada (ERA5-Land, {0}) casi no la predice (r = {1}).',
      estOk: '<b>Esta temporada</b>, con la nieve acumulada hasta el {0} (ERA5-Land), la fusión en la zona apunta a <b>{1}</b> (± {2} días, r = {3}).',
      hora: '{0} días antes de lo normal', tard: '{0} días más tarde de lo normal', normal: 'las fechas normales', estNo: 'Aún no hay suficientes datos de esta temporada para hacer una estimación.',
      fitxa: '¿Cuándo se funde? A su altitud y orientación, la nieve suele desaparecer hacia el <b>{0}</b> (entre el {1} y el {2}).', fitxaDesp: '¿Cuándo se funde? A su altitud y orientación la nieve suele aguantar más allá de finales de mayo.',
      fitxaCap: '¿Cuándo se funde? A su altitud la nieve no suele formar un manto continuo: va y viene con cada nevada.', fitxaMes: 'Más detalle →', graf: 'Fin de la nieve (fecha típica)', alt: 'Altitud', any: 'Temporada', mai: 'sin manto', viu: 'aún nevado en mayo', fran: 'Franja elegida', beta: 'Estimación aún no validada. Mira el estado de validación de cada dato.' },
    en: { loc: 'en-GB', or: { total: 'all aspects', N: 'north', E: 'east', S: 'south', O: 'west' }, orCurt: { total: 'All', N: 'North', E: 'East', S: 'South', O: 'West' },
      zonaTot: 'the whole Catalan Pyrenees', a: 'At {0} m, {1}, in {2}:', vessants: 'on {0}-facing slopes', totes: 'on all aspects',
      sol: 'snow usually disappears around <b>{0}</b>', entre: ' (in most years, between {0} and {1})', anys: 'Based on {0} Sentinel-2 seasons ({1} to {2}).',
      despres: 'snow usually lasts <b>beyond late May</b>, when the season\'s images end', despresAnys: ' (in {0} of {1} seasons)',
      cap: 'at this altitude there is usually no continuous winter snowpack (more than half the ground snow-covered).', poques: 'there are not enough snowy seasons to give a typical date.',
      estAviat: '<b>Too early to estimate this season.</b> Until March, the melt date depends mostly on snow that has yet to fall: the snow accumulated so far (ERA5-Land, {0}) barely predicts it (r = {1}).',
      estOk: '<b>This season</b>, with the snow accumulated up to {0} (ERA5-Land), melt in this zone points to <b>{1}</b> (± {2} days, r = {3}).',
      hora: '{0} days earlier than normal', tard: '{0} days later than normal', normal: 'normal dates', estNo: 'There is not enough data from this season yet to make an estimate.',
      fitxa: 'When does it melt? At its altitude and aspect, snow usually disappears around <b>{0}</b> (between {1} and {2}).', fitxaDesp: 'When does it melt? At its altitude and aspect snow usually lasts beyond late May.',
      fitxaCap: 'When does it melt? At its altitude snow does not usually form a continuous snowpack: it comes and goes with each snowfall.', fitxaMes: 'More details →', graf: 'End of snow (typical date)', alt: 'Altitude', any: 'Season', mai: 'no snowpack', viu: 'still snowy in May', fran: 'Selected band', beta: 'Estimate not yet validated. See the validation status of each figure.' }
  };
  var L = T[LANG] || T.ca;
  function f(t) { var a = arguments; return t.replace(/\{(\d)\}/g, function (m, k) { return a[Number(k) + 1]; }); }
  function $(id) { return document.getElementById(id); }
  function nf(x) { return Number(x).toLocaleString(L.loc, { maximumFractionDigits: 0 }); }
  function nf2(x) { return Number(x).toLocaleString(L.loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function estil() { var fo = fosc(); return { c: fo ? '#9aabc2' : '#5b6475', gr: fo ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)' }; }
  // dia comptat des de l'1 d'octubre -> «12 de maig» (any no de traspàs)
  function data(d, curt) {
    var x = new Date(Date.UTC(2021, 9, 1 + Math.round(d)));
    return x.toLocaleDateString(L.loc, curt ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'long', timeZone: 'UTC' });
  }
  function isoCurt(iso) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString(L.loc, { day: 'numeric', month: 'long', timeZone: 'UTC' }); }
  function nomZona(z) { return z === TOT ? L.zonaTot : (LANG === 'es' && z === 'Prepirineu' ? 'Prepirineo' : LANG === 'en' && z === 'Prepirineu' ? 'Pre-Pyrenees' : z); }
  function temporada(a) { return a + '–' + String(a + 1).slice(2); }

  // 1r de cada mes (dies des de l'1 d'octubre): gener ... juny
  var MESOS1 = [92, 123, 151, 182, 212, 243];
  function mes(d) { return new Date(Date.UTC(2021, 9, 1 + d)).toLocaleDateString(L.loc, { month: window.innerWidth < 600 ? 'short' : 'long', timeZone: 'UTC' }); }
  var prom = null;
  function dades() {
    if (!prom) { prom = fetch('dades/fusio.json').then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
    return prom;
  }
  // franja (índex) de l'altitud: '1000-1100' ...
  function franja(D, alt) {
    for (var i = 0; i < D.franges.length; i++) { var p = D.franges[i].split('-'); if (alt >= +p[0] && alt < +p[1]) { return i; } }
    return null;
  }

  // ---------- Línia a la fitxa d'un lloc (muntanya.js la crida) ----------
  window.fusioFitxa = function (alt, or, zona) {
    var el = $('f-fusio');
    if (!el) { return; }
    el.hidden = true;
    dades().then(function (D) {
      var z = D.zones[zona] || D.zones[TOT], o = or && z[or] ? or : 'total', i = franja(D, alt);
      if (i == null) { return; }
      var r = z[o], t = r.tipica[i], html;
      // als cims més alts hi ha massa pocs píxels per franja: es fa servir la franja més alta amb dades
      for (var k = 0; t == null && D.franges[i].slice(0, 4) >= 2500 && k < 4 && i > 0; k++) { i--; t = r.tipica[i]; }
      if (t === 'despres') { html = L.fitxaDesp; }
      else if (typeof t === 'number') { html = f(L.fitxa, data(t), data(r.baixa[i]), data(r.alta[i])); }
      else if (r.n[i] >= 4) { html = L.fitxaCap; }
      else { return; }
      el.innerHTML = '<span translate="no">' + html + '</span> <a class="beta" href="com-funciona.html#estat-validacio" title="' + esc(L.beta) + '">BETA</a> <a href="#fusio" data-fz="' + esc(D.zones[zona] ? zona : TOT) + '" data-fo="' + o + '" data-fa="' + i + '">' + L.fitxaMes + '</a>';
      el.querySelector('a').addEventListener('click', function () { tria(this.getAttribute('data-fz'), this.getAttribute('data-fo'), +this.getAttribute('data-fa')); });
      el.hidden = false;
    }).catch(function () {});
  };

  // ---------- Secció #fusio ----------
  var S = { zona: TOT, or: 'N', fr: 10 }, D = null, graf = null;
  function tria(zona, or, fr) {
    S.zona = zona; S.or = or; S.fr = fr;
    if (D) { $('fu-zona').value = zona; $('fu-or').value = or; $('fu-alt').value = fr; pinta(); }
  }

  function init() {
    dades().then(function (d) {
      D = d;
      var zs = Object.keys(D.zones).sort(function (a, b) { return a === TOT ? -1 : b === TOT ? 1 : 0; });
      $('fu-zona').innerHTML = zs.map(function (z) { return '<option value="' + esc(z) + '">' + esc(z === TOT ? (LANG === 'ca' ? z : L.zonaTot.charAt(0).toUpperCase() + L.zonaTot.slice(1)) : nomZona(z)) + '</option>'; }).join('');
      $('fu-or').innerHTML = ['N', 'E', 'S', 'O', 'total'].map(function (o) { return '<option value="' + o + '">' + L.orCurt[o] + '</option>'; }).join('');
      // només les franges on alguna zona té neu continuada
      $('fu-alt').innerHTML = D.franges.map(function (fr, i) {
        var p = fr.split('-');
        return D.zones[TOT].total.n[i] >= 4 || D.zones[TOT].N.tipica[i] != null ? '<option value="' + i + '">' + nf(+p[0]) + '–' + nf(+p[1]) + ' m</option>' : '';
      }).join('');
      ['fu-zona', 'fu-or', 'fu-alt'].forEach(function (id) { $(id).setAttribute('translate', 'no'); });
      $('fu-zona').value = S.zona; $('fu-or').value = S.or; $('fu-alt').value = S.fr;
      $('fu-zona').addEventListener('change', function () { S.zona = this.value; pinta(); });
      $('fu-or').addEventListener('change', function () { S.or = this.value; pinta(); });
      $('fu-alt').addEventListener('change', function () { S.fr = +this.value; pinta(); });
      pinta();
    }).catch(function () { $('fu-frase').innerHTML = '<span class="carregant">No s\'han pogut carregar les dades.</span>'; });
  }

  function pinta() {
    var z = D.zones[S.zona], r = z[S.or], i = S.fr, t = r.tipica[i], p = D.franges[i].split('-');
    var cap = f(L.a, nf(+p[0]) + '–' + nf(+p[1]), S.or === 'total' ? L.totes : f(L.vessants, L.or[S.or]), nomZona(S.zona));
    var cos;
    if (typeof t === 'number') { cos = f(L.sol, data(t)) + f(L.entre, data(r.baixa[i]), data(r.alta[i])) + '.'; }
    else if (t === 'despres') { cos = L.despres + f(L.despresAnys, r.despres[i], r.n[i]) + '.'; }
    else { cos = r.n[i] < 4 && r.n[i] > 0 ? L.poques : L.cap; }
    var ts = D.temporades;
    $('fu-frase').innerHTML = '<span translate="no">' + cap + ' ' + cos + ' <small>' + f(L.anys, ts.length, temporada(ts[0]), temporada(ts[ts.length - 1])) + '</small></span>';

    // Estimació d'aquesta temporada (per zona, MODIS + ERA5)
    var e = D.estimacio && D.estimacio[S.zona], est;
    if (!e) { est = L.estNo; }
    else if (!e.valida) { est = f(L.estAviat, isoCurt(e.data), nf2(e.r)); }
    else {
      var dsp = Math.abs(e.desplacament) < 4 ? L.normal : e.desplacament < 0 ? f(L.hora, -e.desplacament) : f(L.tard, e.desplacament);
      est = f(L.estOk, isoCurt(e.data), dsp, e.error, nf2(e.r));
    }
    $('fu-est').innerHTML = '<span translate="no">' + est + '</span>';
    $('fu-est').className = 'fu-est' + (e && e.valida ? ' ok' : '');

    // Any a any
    $('fu-anys').innerHTML = ts.map(function (a) {
      var v = (r.anys[String(a)] || [])[i];
      var txt = typeof v === 'number' ? data(v, true) : v === 'despres' ? L.viu : L.mai;
      return '<span class="fu-any' + (typeof v === 'number' ? '' : ' buit') + '"><b>' + temporada(a) + '</b>' + txt + '</span>';
    }).join('');
    $('fu-anys').setAttribute('translate', 'no');
    grafic(z);
  }

  function grafic(z) {
    var s = estil(), mid = D.franges.map(function (fr) { var p = fr.split('-'); return (+p[0] + +p[1]) / 2; });
    var sets = [];
    var sel = z[S.or];
    // franja de dates habituals de l'orientació triada: polígon dibuixat pel connector «ombra»
    var ombra = [];
    mid.forEach(function (m, i) { if (typeof sel.baixa[i] === 'number' && typeof sel.alta[i] === 'number') { ombra.push([sel.baixa[i], sel.alta[i], m]); } });
    ORDRE.concat(['total']).forEach(function (o) {
      var d = [];
      mid.forEach(function (m, i) { var v = z[o].tipica[i]; if (typeof v === 'number') { d.push({ x: v, y: m }); } });
      var es = o === S.or;
      sets.push({ label: L.orCurt[o], data: d, showLine: true, borderColor: COL[o], backgroundColor: COL[o], borderWidth: es ? 3 : 1.5, borderDash: o === 'total' && !es ? [5, 4] : [],
        pointRadius: es ? 1.5 : 0, tension: 0.25, order: es ? 0 : 1 });
    });
    var v = sel.tipica[S.fr];
    if (typeof v === 'number') { sets.push({ label: '_' + L.fran, data: [{ x: v, y: mid[S.fr] }], pointRadius: 7, pointBorderWidth: 2, borderColor: '#fff', backgroundColor: COL[S.or], showLine: false, order: -1 }); }
    var xmin = 250;
    sets.forEach(function (d) { d.data.forEach(function (q) { xmin = Math.min(xmin, q.x); }); });
    ombra.forEach(function (q) { xmin = Math.min(xmin, q[0]); });
    xmin = Math.max(60, Math.floor((xmin - 8) / 10) * 10);
    var opts = { maintainAspectRatio: false, animation: false, interaction: { mode: 'nearest', intersect: false, axis: 'y' },
      plugins: { legend: { labels: { color: s.c, boxWidth: 14, filter: function (it) { return it.text.charAt(0) !== '_'; } } },
        tooltip: { filter: function (c) { return c.dataset.label.charAt(0) !== '_' || c.dataset.label.length > 2; },
          callbacks: { title: function (it) { return nf(it[0].raw.y - 50) + '–' + nf(it[0].raw.y + 50) + ' m'; }, label: function (c) { return c.dataset.label.replace(/^_/, '') + ': ' + data(c.raw.x); } } } },
      scales: { x: { type: 'linear', min: xmin, max: 250, title: { display: true, text: L.graf, color: s.c }, afterBuildTicks: function (ax) { ax.ticks = MESOS1.filter(function (v) { return v >= ax.min; }).map(function (v) { return { value: v }; }); },
                    ticks: { color: s.c, maxRotation: 0, autoSkip: false, callback: function (x) { return mes(x); } }, grid: { color: s.gr } },
                y: { type: 'linear', min: 1000, max: 3200, title: { display: true, text: L.alt, color: s.c }, ticks: { color: s.c, stepSize: 200, callback: function (y) { return nf(y) + ' m'; } }, grid: { color: s.gr } } } };
    opts.plugins.ombra = { punts: ombra, color: COL[S.or] + '26' };
    if (graf) { graf.data.datasets = sets; graf.options = opts; graf.update(); return; }
    graf = new Chart($('fu-graf'), { type: 'scatter', data: { datasets: sets }, options: opts, plugins: [OMBRA] });
  }

  var OMBRA = { id: 'ombra', beforeDatasetsDraw: function (ch, a, o) {
    var p = o.punts, x = ch.scales.x, y = ch.scales.y, c = ch.ctx;
    if (!p || p.length < 2) { return; }
    c.save(); c.beginPath();
    c.rect(ch.chartArea.left, ch.chartArea.top, ch.chartArea.right - ch.chartArea.left, ch.chartArea.bottom - ch.chartArea.top); c.clip();
    c.beginPath();
    p.forEach(function (q, k) { c[k ? 'lineTo' : 'moveTo'](x.getPixelForValue(q[0]), y.getPixelForValue(q[2])); });
    p.slice().reverse().forEach(function (q) { c.lineTo(x.getPixelForValue(q[1]), y.getPixelForValue(q[2])); });
    c.closePath(); c.fillStyle = o.color; c.fill(); c.restore();
  } };

  function quanEsVegi(id, fn) {
    var el = $(id), fet = false;
    function go() { if (!fet) { fet = true; fn(); } }
    if (!('IntersectionObserver' in window) || location.hash === '#fusio') { go(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); go(); } }, { rootMargin: '400px 0px' });
    io.observe(el);
  }
  if ($('fusio')) { quanEsVegi('fusio', init); }
})();
