// A la muntanya: Cota de neu prevista (Open-Meteo, 7 dies) i Allaus i condicions (BPA + gruix XEMA). L'Atles és ara a atles.js (Clima i tendències) i Neu i aigua, a hidrologia.js.
// Cada secció es carrega només quan s'hi arriba fent scroll.
(function () {
  'use strict';
  var SOCRATA = 'https://analisi.transparenciacatalunya.cat/resource/';
  var BPA_API = 'https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values=';
  var ICGC = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/';
  var ATR_ICGC = '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>';
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var GRAUS = { 1: ['Feble', '#ccff66'], 2: ['Moderat', '#ffff00'], 3: ['Marcat', '#ff9900'], 4: ['Fort', '#ff0000'], 5: ['Molt fort', '#000000'] };
  var COLORS = ['#1f6feb', '#f97316', '#10b981', '#e11d48', '#8b5cf6', '#0ea5e9', '#eab308', '#64748b', '#14b8a6', '#d946ef'];

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function nf(x, d) { return Number(x).toLocaleString('ca-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function socrata(t, p) { return json(SOCRATA + t + '.json?' + Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&')); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
  function dataCat(iso) { var p = iso.slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1] + ' ' + p[0]; }
  function estil() { var f = fosc(); return { c: f ? '#9aabc2' : '#5b6475', gr: f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)' }; }
  function quanEsVegi(id, fn) {
    var el = $(id), fet = false;
    function go() { if (!fet) { fet = true; fn(); } }
    if (!('IntersectionObserver' in window)) { go(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); go(); } }, { rootMargin: '300px 0px' });
    io.observe(el);
  }

  // =================== ALLAUS ===================
  function initAllaus() {
    var avui = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    var mapa = L.map('al-mapa', { scrollWheelZoom: false, zoomSnap: 0.25 });
    L.tileLayer(ICGC + 'topografic-gris/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC }).addTo(mapa);
    Promise.all([json('dades/zones.geojson'), json(BPA_API + avui + ';1').catch(function () { return []; })]).then(function (r) {
      var bpa = r[1] || [], perClau = {};
      bpa.forEach(function (z) { perClau[norm(z.nom_zona).slice(0, 8)] = z; });
      if (bpa.length) { $('al-dates').textContent = 'Butlletí emès el ' + dataCat(bpa[0].databutlleti) + (bpa[0].datavalidesabutlleti ? ' · vàlid fins al ' + dataCat(bpa[0].datavalidesabutlleti) : '') + '.'; }
      var capa = L.geoJSON(r[0], {
        style: function (f) {
          var z = perClau[norm(f.properties.nom).slice(0, 8)], g = z ? Number(z.grau_perill_primari) || 0 : 0;
          return { color: '#fff', weight: 1.5, fillColor: g ? GRAUS[g][1] : '#cfd6e0', fillOpacity: 0.75 };
        },
        onEachFeature: function (f, l) {
          var z = perClau[norm(f.properties.nom).slice(0, 8)], g = z ? Number(z.grau_perill_primari) || 0 : 0;
          l.bindTooltip('<b>' + esc(f.properties.nom) + '</b><br>' + (g ? g + ' · ' + GRAUS[g][0] : 'Sense grau'), { sticky: true });
          l.on('click', function () { zonaBpa(f.properties.nom, z); });
        }
      }).addTo(mapa);
      mapa.fitBounds(capa.getBounds());
      // Per defecte, la zona amb més perill
      var pitjor = r[0].features.map(function (f) { var z = perClau[norm(f.properties.nom).slice(0, 8)]; return { nom: f.properties.nom, z: z, g: z ? Number(z.grau_perill_primari) || 0 : 0 }; })
        .sort(function (a, b) { return b.g - a.g; })[0];
      if (pitjor) { zonaBpa(pitjor.nom, pitjor.z); }
      if (!bpa.length) { $('al-zona').innerHTML = '<p class="carregant">No s\'ha pogut carregar el butlletí. <a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">Obre bpa.icgc.cat</a>.</p>'; }
    });
    gruixXema();
  }
  function zonaBpa(nom, z) {
    $('al-zona-t').textContent = nom;
    if (!z) { $('al-zona').innerHTML = '<p class="carregant">Sense dades del butlletí per a aquesta zona.</p><div class="rosa-nival" data-zona="' + esc(nom) + '"></div>'; rosaNival(nom); return; }
    var g = Number(z.grau_perill_primari) || 0, g2 = Number(z.grau_perill_secundari) || 0;
    var probs = (z.problems || []).slice().sort(function (a, b) { return (a.priority || 9) - (b.priority || 9); }).map(function (p) { return '<span>' + esc(p.tipus_situacio) + '</span>'; }).join('');
    var txt = [['Perill', z.perill_text], ['Estat del mantell', z.text_estat_mantell], ['Distribució', z.text_distribucio], ['Tendència', z.text_tendencia], ['', z.nota_text]]
      .filter(function (t) { return t[1] && String(t[1]).trim(); }).map(function (t) { return '<p>' + (t[0] ? '<b>' + t[0] + ':</b> ' : '') + esc(String(t[1]).trim()) + '</p>'; }).join('');
    $('al-zona').innerHTML = '<div class="bpa-grau">' + (g ? '<div class="num g' + g + '" style="' + (g < 5 ? 'background:' + GRAUS[g][1] : '') + '">' + g + '</div>' : '<div class="num g0">–</div>') +
      '<div class="nom">' + (g ? GRAUS[g][0] : 'Sense grau') + '<span class="sub">' + (g ? (g2 && g2 !== g ? 'Grau secundari: ' + g2 + ' (' + GRAUS[g2][0].toLowerCase() + ')' : '') : 'Nota informativa (poca neu)') + '</span></div></div>' +
      (probs ? '<div class="bpa-problemes">' + probs + '</div>' : '') + '<div class="rosa-nival" data-zona="' + esc(nom) + '"></div>' + (txt ? '<div class="m-bpa-text">' + txt + '</div>' : '') +
      '<p class="peu"><a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">Butlletí complet a bpa.icgc.cat →</a></p>';
    rosaNival(nom);
  }

  // Rosa nival: % de terreny nevat per orientació i franja d'altitud de l'última imatge Sentinel-2,
  // dibuixada com la rosa d'orientacions del butlletí d'allaus (a fora, el terreny baix; al centre, els cims).
  // Mateixes dades que la portada i la fitxa (dades/actual.json · perfil), sense Earth Engine.
  var RN_FRANGES = [[1500, 1800], [1800, 2100], [2100, 2400], [2400, 2700], [2700, 3200]];
  var RN_ORIENT = ['N', 'E', 'S', 'O'];
  var RN_LANG = (document.documentElement.lang || 'ca').slice(0, 2);
  var RN_T = {
    ca: { loc: 'ca-ES', lletra: { N: 'N', E: 'E', S: 'S', O: 'O' }, nom: { N: 'Nord', E: 'Est', S: 'Sud', O: 'Oest' }, titol: 'On hi ha neu, per orientació i altitud', nevat: '{0} % nevat', sense: 'sense terreny',
      peu: 'Sentinel-2, {0}. A fora, el terreny més baix ({1}); al centre, el més alt (més de {2} m). Com la rosa del butlletí d\'allaus, però amb la neu que veu el satèl·lit.', cota: 'Neu continuada (més de la meitat del terreny) a partir de:', nomes: 'no arriba al 50 %' },
    es: { loc: 'es-ES', lletra: { N: 'N', E: 'E', S: 'S', O: 'O' }, nom: { N: 'Norte', E: 'Este', S: 'Sur', O: 'Oeste' }, titol: 'Dónde hay nieve, por orientación y altitud', nevat: '{0} % nevado', sense: 'sin terreno',
      peu: 'Sentinel-2, {0}. Fuera, el terreno más bajo ({1}); en el centro, el más alto (más de {2} m). Como la rosa del boletín de aludes, pero con la nieve que ve el satélite.', cota: 'Nieve continua (más de la mitad del terreno) a partir de:', nomes: 'no llega al 50 %' },
    en: { loc: 'en-GB', lletra: { N: 'N', E: 'E', S: 'S', O: 'W' }, nom: { N: 'North', E: 'East', S: 'South', O: 'West' }, titol: 'Where the snow is, by aspect and elevation', nevat: '{0} % snow-covered', sense: 'no terrain',
      peu: 'Sentinel-2, {0}. Outside, the lowest terrain ({1}); in the centre, the highest (above {2} m). Like the avalanche bulletin rose, but with the snow the satellite sees.', cota: 'Continuous snow (more than half the ground) from:', nomes: 'below 50 %' }
  };
  var rnDades = null;
  function rnFw(t) { var a = arguments; return t.replace(/\{(\d)\}/g, function (m, i) { return a[Number(i) + 1]; }); }
  function rnData(iso, T) { var d = new Date(iso + 'T12:00:00'); return d.toLocaleDateString(T.loc, { day: 'numeric', month: 'short', year: 'numeric' }); }
  function rnMitjana(perfil, or, a, b) {
    var v = [];
    perfil.franges.forEach(function (f, i) { var lo = Number(f.split('-')[0]); if (lo >= a && lo < b && perfil[or] && perfil[or][i] != null) { v.push(perfil[or][i]); } });
    return v.length ? v.reduce(function (x, y) { return x + y; }, 0) / v.length : null;
  }
  function rnSector(cx, cy, r1, r2, a1, a2) {
    function p(r, a) { return (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1); }
    return 'M' + p(r2, a1) + 'A' + r2 + ' ' + r2 + ' 0 0 1 ' + p(r2, a2) + 'L' + p(r1, a2) + 'A' + r1 + ' ' + r1 + ' 0 0 0 ' + p(r1, a1) + 'Z';
  }
  function rosaNival(nom) {
    if (!rnDades) { rnDades = json('dades/actual.json').catch(function () { return null; }); }
    rnDades.then(function (act) {
      var el = document.querySelector('.rosa-nival[data-zona="' + nom.replace(/"/g, '\\"') + '"]');
      var z = act && act.zones && act.zones[nom];
      if (!el || !z || !z.perfil) { return; }
      var T = RN_T[RN_LANG] || RN_T.ca, cx = 110, cy = 110, r0 = 16, w = 17, svg = '';
      var nfl = function (x) { return Number(x).toLocaleString(T.loc); };
      RN_ORIENT.forEach(function (or, k) {
        var mig = -Math.PI / 2 + k * Math.PI / 2, a1 = mig - Math.PI / 4, a2 = mig + Math.PI / 4;
        RN_FRANGES.forEach(function (fr, j) {
          var v = rnMitjana(z.perfil, or, fr[0], fr[1]);
          var r2 = r0 + (RN_FRANGES.length - j) * w, r1 = r2 - w;
          var txt = T.nom[or] + ', ' + (j === RN_FRANGES.length - 1 ? '> ' + nfl(fr[0]) : nfl(fr[0]) + '–' + nfl(fr[1])) + ' m: ' + (v == null ? T.sense : rnFw(T.nevat, Math.round(v)));
          svg += '<path d="' + rnSector(cx, cy, r1, r2, a1, a2) + '" class="' + (v == null ? 'rn-buit' : 'rn-cel') + '"' + (v == null ? '' : ' style="fill-opacity:' + (0.06 + 0.94 * v / 100).toFixed(2) + '"') + '><title>' + esc(txt) + '</title></path>';
          if (v != null) { var rm = (r1 + r2) / 2; svg += '<text x="' + (cx + rm * Math.cos(mig)).toFixed(1) + '" y="' + (cy + rm * Math.sin(mig) + 3).toFixed(1) + '" class="rn-num' + (v >= 55 ? ' rn-clar' : '') + '">' + Math.round(v) + '</text>'; }
        });
        var rl = r0 + RN_FRANGES.length * w + 10;
        svg += '<text x="' + (cx + rl * Math.cos(mig)).toFixed(1) + '" y="' + (cy + rl * Math.sin(mig) + 4).toFixed(1) + '" class="rn-lletra">' + T.lletra[or] + '</text>';
      });
      var cotes = RN_ORIENT.map(function (or) { var c = z.orient && z.orient[or]; return '<span><b>' + T.lletra[or] + '</b> ' + (c && c.cota ? nfl(c.cota) + ' m' : T.nomes) + '</span>'; }).join('');
      var escala = '<div class="rn-escala"><span>0 %</span><i></i><span>100 %</span></div>';
      el.innerHTML = '<h4>' + T.titol + '</h4><div class="rn-cos"><svg viewBox="-6 -6 232 232" role="img" aria-label="' + esc(T.titol) + '">' + svg + '</svg>' +
        '<div class="rn-info"><p>' + T.cota + '</p><div class="rn-cotes">' + cotes + '</div>' + escala + '</div></div>' +
        '<p class="peu">' + rnFw(T.peu, rnData(act.data, T), '1.500–1.800 m'.replace(/\./g, T.loc === 'en-GB' ? ',' : '.'), nfl(2700)) + '</p>';
    });
  }
  function gruixXema() {
    var desde = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 19);
    socrata('nzvn-apee', { $select: 'codi_estacio, max(valor_lectura) as m', $where: "codi_variable='38' AND data_lectura > '" + desde + "'", $group: 'codi_estacio' })
      .then(function (r) {
        var codis = r.map(function (x) { return x.codi_estacio; });
        return Promise.all([
          socrata('yqwd-vj5e', { $where: "codi_estacio in ('" + codis.join("','") + "')", $limit: 500 }),
          socrata('nzvn-apee', { $select: 'codi_estacio, valor_lectura, data_lectura', $where: "codi_variable='38' AND data_lectura > '" + desde + "' AND codi_estacio in ('" + codis.join("','") + "')", $order: 'data_lectura', $limit: 50000 })
        ]);
      }).then(function (r) {
        var est = {};
        r[0].forEach(function (e) { if (Number(e.altitud) >= 1800) { est[e.codi_estacio] = { nom: String(e.nom_estacio).replace(/\s*\(.*\)\s*$/, ''), alt: Number(e.altitud), punts: [] }; } });
        r[1].forEach(function (l) { var e = est[l.codi_estacio]; if (e) { e.punts.push({ x: new Date(l.data_lectura.replace(/\.\d+$/, '') + 'Z').getTime(), y: Number(l.valor_lectura) }); } });
        var llista = Object.keys(est).map(function (k) { var e = est[k]; e.punts = netejaGruix(e.punts); return e; }).filter(function (e) { return e.punts.length; }).sort(function (a, b) { return b.alt - a.alt; });
        var s = estil();
        new Chart($('al-gruix'), {
          type: 'line',
          data: { datasets: llista.map(function (e, i) { return { label: e.nom + ' (' + nf(e.alt) + ' m)', data: e.punts, borderColor: COLORS[i % COLORS.length], backgroundColor: COLORS[i % COLORS.length], pointRadius: 0, borderWidth: 2, tension: 0.2 }; }) },
          options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'nearest', intersect: false }, parsing: false,
            plugins: { legend: { position: 'bottom', labels: { color: s.c, boxWidth: 12, font: { size: 11 } } },
              tooltip: { callbacks: { title: function (it) { var d = new Date(it[0].raw.x); return d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + d.toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' }); }, label: function (c) { return c.dataset.label + ': ' + nf(c.raw.y) + ' cm'; } } } },
            scales: { x: { type: 'time', time: { unit: 'day' }, ticks: { color: s.c, callback: function (v) { var d = new Date(v); return d.getDate() + ' ' + MESOS[d.getMonth()]; } }, grid: { color: s.gr } },
                      y: { min: 0, ticks: { color: s.c, callback: function (v) { return v + ' cm'; } }, grid: { color: s.gr } } } }
        });
      }).catch(function () { $('al-gruix').parentNode.innerHTML = '<p class="carregant">No s\'han pogut carregar les dades de la XEMA.</p>'; });
  }

  // =================== COTA DE NEU PREVISTA (7 dies, Open-Meteo) ===================
  // Un punt de muntanya representatiu per zona (mateixos noms que zones.geojson / actual.json).
  var CP_ZONES = [
    ['Aran - Franja Nord de la Pallaresa', 42.70, 0.95],
    ['Ribagorçana - Vall Fosca', 42.55, 0.90],
    ['Pallaresa', 42.60, 1.20],
    ['Perafita - Puigpedrós', 42.45, 1.72],
    ['Vessant Nord del Cadí - Moixeró', 42.31, 1.72],
    ['Ter - Freser', 42.38, 2.15],
    ['Prepirineu', 42.22, 1.75]
  ];
  var DIES = ['dg.', 'dl.', 'dt.', 'dc.', 'dj.', 'dv.', 'ds.'];
  var CP_MARGE = 300;          // cota de neu ≈ isoterma de 0 °C − 300 m
  var CP_PLUJA = 0.1;          // mm/h mínims per considerar que hi ha precipitació
  var cp = { zona: 0, alt: 2000, dades: null, graf: null, sat: {} };
  // cm de neu d'una hora a l'altitud alt: pluja per sota de la cota de neu (isoterma − 300 m),
  // neu del tot per sobre de la isoterma i barreja entremig
  function cpNeu(pr, iso, alt) {
    if (!pr || iso == null) { return 0; }
    var f = Math.max(0, Math.min(1, (alt - (iso - CP_MARGE)) / CP_MARGE));
    return pr * f;
  }
  function cpDies(z) {   // resum diari d'una zona
    var h = z.hourly, dies = {}, ordre = [];
    h.time.forEach(function (t, i) {
      var d = t.slice(0, 10), iso = h.freezing_level_height[i], pr = h.precipitation[i] || 0;
      if (!dies[d]) { dies[d] = { data: d, neu: 0, pr: 0, cotaMin: null, isoMin: null, isoMax: null }; ordre.push(d); }
      var o = dies[d];
      if (iso != null) { o.isoMin = o.isoMin == null ? iso : Math.min(o.isoMin, iso); o.isoMax = o.isoMax == null ? iso : Math.max(o.isoMax, iso); }
      o.pr += pr; o.neu += cpNeu(pr, iso, cp.alt);
      if (pr >= CP_PLUJA && iso != null) { var c = Math.max(0, iso - CP_MARGE); o.cotaMin = o.cotaMin == null ? c : Math.min(o.cotaMin, c); }
    });
    return ordre.slice(0, 7).map(function (d) { return dies[d]; });
  }
  function cpNomDia(d, k) {
    var dt = new Date(d + 'T12:00:00');
    return k === 0 ? 'Avui' : k === 1 ? 'Demà' : DIES[dt.getDay()] + ' ' + dt.getDate();
  }
  function cpArrod(v) { return nf(Math.round(v / 50) * 50); }
  function cpColor(cm) {
    if (cm < 0.5) { return ''; }
    var a = Math.min(0.85, 0.12 + cm / 40);
    return 'background:rgba(31,111,235,' + a.toFixed(2) + ');' + (a > 0.45 ? 'color:#fff;' : '');
  }
  function initCota() {
    CP_ZONES.forEach(function (z, i) { $('cp-zona').add(new Option(z[0], i)); });
    $('cp-zona').addEventListener('change', function () { cp.zona = Number(this.value); pintaCota(); });
    $('cp-alt').addEventListener('change', function () { cp.alt = Number(this.value); pintaCota(); });
    var u = 'https://api.open-meteo.com/v1/forecast?latitude=' + CP_ZONES.map(function (z) { return z[1]; }).join(',') +
      '&longitude=' + CP_ZONES.map(function (z) { return z[2]; }).join(',') +
      '&hourly=freezing_level_height,precipitation&timezone=Europe%2FMadrid&forecast_days=7';
    Promise.all([json(u), json('dades/actual.json').catch(function () { return null; })]).then(function (r) {
      cp.dades = Array.isArray(r[0]) ? r[0] : [r[0]];
      if (r[1] && r[1].zones) {
        CP_ZONES.forEach(function (z) { var a = r[1].zones[z[0]]; cp.sat[z[0]] = a && a.cota != null ? a.cota : null; });
        $('cp-data-sat').textContent = dataCat(r[1].data);
      }
      pintaCota();
      document.addEventListener('canvitema', pintaCota);
    }).catch(function (e) {
      if (window.console) { console.warn('cota prevista', e); }
      $('cp-dies').innerHTML = '<p class="carregant">No s\'ha pogut carregar la previsió.</p>';
      $('cp-taula').innerHTML = '';
    });
  }
  function pintaCota() {
    if (!cp.dades) { return; }
    var zona = CP_ZONES[cp.zona][0], dz = cp.dades[cp.zona], dies = cpDies(dz);
    // Targetes de la zona triada
    $('cp-dies').innerHTML = dies.map(function (o, k) {
      return '<div class="m-dia' + (o.neu >= 1 ? ' amb-neu' : '') + '"><span class="m-dia-nom">' + cpNomDia(o.data, k) + '</span>' +
        '<span class="m-neu-nova">' + (o.neu >= 0.5 ? nf(o.neu) + ' cm' : '—') + '</span><span class="m-et">neu nova</span>' +
        (o.cotaMin != null ? '<span class="m-linia"><b>Cota de neu ' + cpArrod(o.cotaMin) + ' m</b></span>' : '<span class="m-linia">Sense precipitació</span>') +
        (o.isoMin != null ? '<span class="m-linia">0 °C: ' + (cpArrod(o.isoMin) === cpArrod(o.isoMax) ? cpArrod(o.isoMin) : cpArrod(o.isoMin) + '–' + cpArrod(o.isoMax)) + ' m</span>' : '') +
        (o.cotaMin != null && o.neu >= 0.5 && $('simulador') ? '<a class="m-simula" href="#simulador" data-sim-zona="' + esc(zona) + '" data-sim-cota="' + Math.round(o.cotaMin / 10) * 10 + '">Simula-la al mapa ↓</a>' : '') + '</div>';
    }).join('');
    // Gràfic hora a hora
    var h = dz.hourly, s = estil(), f = fosc(), blau = f ? '#5aa2ff' : '#1f6feb';
    var cota = [], iso = [], neu = [], plou = [];
    h.time.forEach(function (t, i) {
      var x = new Date(t).getTime(), v = h.freezing_level_height[i], pr = h.precipitation[i] || 0;
      iso.push({ x: x, y: v });
      cota.push({ x: x, y: v == null ? null : Math.max(0, v - CP_MARGE) });
      plou.push(pr >= CP_PLUJA);
      neu.push({ x: x, y: Math.round(cpNeu(pr, v, cp.alt) * 10) / 10 });
    });
    var sat = cp.sat[zona], x0 = cota[0].x, x1 = cota[cota.length - 1].x;
    var dsets = [
      { type: 'line', label: 'Cota de neu', data: cota, borderColor: blau, backgroundColor: blau, borderWidth: 2.5, pointRadius: 0, tension: 0.25, yAxisID: 'y', order: 1,
        segment: { borderDash: function (c) { return plou[c.p0DataIndex] || plou[c.p1DataIndex] ? undefined : [2, 4]; } } },
      { type: 'line', label: 'Isoterma 0 °C', data: iso, borderColor: f ? 'rgba(154,171,194,.6)' : 'rgba(91,100,117,.45)', borderWidth: 1.2, pointRadius: 0, tension: 0.25, yAxisID: 'y', order: 2 },
      { type: 'bar', label: 'Neu nova a ' + nf(cp.alt) + ' m', data: neu, backgroundColor: f ? 'rgba(90,162,255,.45)' : 'rgba(31,111,235,.35)', yAxisID: 'y2', order: 3, barPercentage: 1, categoryPercentage: 1 }
    ];
    if (sat != null) {
      dsets.push({ type: 'line', label: 'Cota vista pel satèl·lit', data: [{ x: x0, y: sat }, { x: x1, y: sat }], borderColor: '#f97316', borderDash: [6, 5], borderWidth: 2, pointRadius: 0, yAxisID: 'y', order: 0 });
    }
    var vals = cota.concat(iso).map(function (p) { return p.y; }).filter(function (v) { return v != null; });
    if (sat != null) { vals.push(sat); }
    var ymin = Math.max(0, Math.floor((Math.min.apply(null, vals) - 200) / 500) * 500), ymax = Math.ceil((Math.max.apply(null, vals) + 200) / 500) * 500;
    var maxNeu = Math.max(2, Math.max.apply(null, neu.map(function (p) { return p.y; })));
    $('cp-t').textContent = 'Cota de neu prevista hora a hora · ' + zona;
    if (cp.graf) { cp.graf.destroy(); }
    cp.graf = new Chart($('cp-graf'), {
      data: { datasets: dsets },
      options: { maintainAspectRatio: false, animation: { duration: 300 }, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 14 } },
          tooltip: { filter: function (c) { return c.raw && c.raw.y != null && !(c.dataset.type === 'bar' && !c.raw.y); },
            callbacks: { title: function (it) { var d = new Date(it[0].raw.x); return DIES[d.getDay()] + ' ' + d.getDate() + ' ' + MESOS[d.getMonth()] + ', ' + d.getHours() + ' h'; },
              label: function (c) { return c.dataset.type === 'bar' ? c.dataset.label + ': ' + nf(c.raw.y, 1) + ' cm' : c.dataset.label + ': ' + cpArrod(c.raw.y) + ' m'; } } } },
        scales: { x: { type: 'time', min: x0, max: x1, time: { unit: 'day' }, ticks: { color: s.c, maxRotation: 0, autoSkip: true, callback: function (v) { var d = new Date(v); return DIES[d.getDay()] + ' ' + d.getDate(); } }, grid: { color: s.gr } },
                  y: { min: ymin, max: ymax, ticks: { color: s.c, callback: function (v) { return nf(v) + ' m'; } }, grid: { color: s.gr } },
                  y2: { position: 'right', min: 0, max: Math.ceil(maxNeu * 2.5), ticks: { color: s.c, callback: function (v) { return v + ' cm'; } }, grid: { display: false } } } }
    });
    // Taula de totes les zones
    var cap = '<thead><tr><th>Zona</th>' + dies.map(function (o, k) { return '<th>' + cpNomDia(o.data, k) + '</th>'; }).join('') + '<th>Total</th></tr></thead>';
    var files = cp.dades.map(function (d, i) {
      var dd = cpDies(d), tot = 0;
      var cel = dd.map(function (o) {
        tot += o.neu;
        return '<td style="' + cpColor(o.neu) + '"><b>' + (o.neu >= 0.5 ? nf(o.neu) + ' cm' : '—') + '</b><small>' + (o.cotaMin != null ? cpArrod(o.cotaMin) + ' m' : 'sec') + '</small></td>';
      }).join('');
      return '<tr' + (i === cp.zona ? ' class="actiu"' : '') + ' data-i="' + i + '" tabindex="0"><th>' + esc(CP_ZONES[i][0]) + '</th>' + cel + '<td class="tot"><b>' + (tot >= 0.5 ? nf(tot) + ' cm' : '—') + '</b></td></tr>';
    }).join('');
    $('cp-taula').innerHTML = cap + '<tbody>' + files + '</tbody>';
    Array.prototype.forEach.call($('cp-taula').querySelectorAll('tbody tr'), function (tr) {
      function tria() { cp.zona = Number(tr.getAttribute('data-i')); $('cp-zona').value = cp.zona; pintaCota(); $('cp-dies').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      tr.addEventListener('click', tria);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tria(); } });
    });
  }

  quanEsVegi('cota-prev', initCota);
  quanEsVegi('allaus', initAllaus);
})();
