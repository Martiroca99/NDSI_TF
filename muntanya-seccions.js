// A la muntanya: Atles de la neu (MODIS 2000–ara) i Allaus i condicions (BPA + gruix XEMA). Neu i aigua és ara a hidrologia.js.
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
  var resumP = null;
  function resum() { return resumP || (resumP = json('dades/clima/resum.json')); }
  function temporada(a) { return json('dades/clima/temporada_' + a + '.json'); }

  // =================== ATLES ===================
  var atles = { dades: {}, zona: "Tota l'àrea", or: 'total' };
  function initAtles() {
    resum().then(function (r) {
      atles.r = r;
      r.zones.forEach(function (z) { $('a-zona').add(new Option(z === "Tota l'àrea" ? 'Tot el Pirineu català' : z, z)); });
      $('a-zona').addEventListener('change', function () { atles.zona = this.value; pintaAtles(); });
      $('a-or').addEventListener('change', function () { atles.or = this.value; pintaAtles(); });
      return Promise.all(r.temporades.map(function (a) { return temporada(a).then(function (t) { atles.dades[a] = t; }, function () {}); }));
    }).then(function () {
      pintaAtles();
      window.addEventListener('resize', function () { clearTimeout(atles.t); atles.t = setTimeout(pintaAtles, 200); });
      new MutationObserver(pintaAtles).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
      var cv = $('a-mapa');
      cv.addEventListener('mousemove', infoAtles);
      cv.addEventListener('click', infoAtles);
      cv.addEventListener('mouseleave', function () { $('a-tip').hidden = true; atles.hov = null; dibuixaAtles(); });
    }).catch(function () { $('a-setmanes').innerHTML = '<p class="carregant">No s\'han pogut carregar les dades de l\'atles.</p>'; });
  }
  // Rampa seqüencial: sense neu (terra clar) → blau cel → blau fosc. Satura al 80 % de superfície nevada.
  var RAMPA = [[0, [241, 235, 225]], [0.06, [221, 232, 242]], [0.2, [160, 200, 232]], [0.4, [86, 152, 214]], [0.65, [30, 94, 186]], [1, [10, 45, 120]]];
  var RAMPA_F = [[0, [32, 44, 62]], [0.06, [38, 62, 96]], [0.2, [42, 92, 150]], [0.4, [62, 134, 210]], [0.65, [128, 190, 250]], [1, [226, 242, 255]]];
  var SAT = 80;
  function colorNeu(v) {
    if (v == null) { return null; }
    var t = Math.min(1, Math.max(0, v / SAT)), R = fosc() ? RAMPA_F : RAMPA, k = 1;
    while (k < R.length - 1 && t > R[k][0]) { k++; }
    var a = R[k - 1], b = R[k], f = (t - a[0]) / (b[0] - a[0] || 1);
    return 'rgb(' + [0, 1, 2].map(function (j) { return Math.round(a[1][j] + (b[1][j] - a[1][j]) * f); }).join(',') + ')';
  }
  function gradientCss() {
    var R = fosc() ? RAMPA_F : RAMPA;
    return 'linear-gradient(to right,' + R.map(function (s) { return 'rgb(' + s[1].join(',') + ') ' + Math.round(s[0] * 100) + '%'; }).join(',') + ')';
  }
  function serieAtles(a) {
    var t = atles.dades[a]; if (!t) { return null; }
    var z = t.modis.zones[atles.zona]; return z ? z[atles.or] : null;
  }
  function pintaAtles() {
    var cv = $('a-mapa'), anys = atles.r.temporades, dpr = Math.min(window.devicePixelRatio || 1, 2), f = fosc();
    var w = cv.clientWidth, mobil = w < 560, et = mobil ? 50 : 60, eixY = 20;
    var fila = Math.max(11, Math.min(16, Math.floor(430 / anys.length))), h = fila * anys.length + eixY;
    var dies = atles.r.dies_clima.length, cw = (w - et) / dies;
    // Pinta la base en un canvas fora de pantalla; el ressaltat del cursor s'hi posa a sobre
    var base = atles.base || (atles.base = document.createElement('canvas'));
    base.width = w * dpr; base.height = h * dpr;
    var cx = base.getContext('2d'); cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, w, h);
    var col = estil().c, buit = f ? 'rgba(154,171,194,.10)' : 'rgba(91,100,117,.07)';
    cx.font = (mobil ? 10 : 11) + 'px system-ui, sans-serif'; cx.textBaseline = 'middle';
    var ultim = anys[anys.length - 1], enCurs = atles.dades[ultim] && !atles.dades[ultim].complet;
    anys.forEach(function (a, i) {
      var s = serieAtles(a), y = i * fila, actual = enCurs && a === ultim;
      cx.fillStyle = col; cx.font = (actual ? '700 ' : '') + (mobil ? 10 : 11) + 'px system-ui, sans-serif';
      if (actual || i % 2 === 0 || fila >= 12) { cx.fillText(a + '–' + String(a + 1).slice(2), 0, y + fila / 2); }
      cx.fillStyle = buit; cx.fillRect(et, y, w - et, fila - 1);
      var n = s ? s.length : 0;
      for (var d = 0; d < Math.min(n, dies); d++) {
        var c = colorNeu(s[d]); if (!c) { continue; }
        cx.fillStyle = c; cx.fillRect(et + d * cw, y, Math.ceil(cw), fila - 1);
      }
      if (actual && n > 0 && n < dies) {   // marca on arriben les dades de la temporada en curs
        cx.fillStyle = f ? '#ffb454' : '#d9480f'; cx.fillRect(et + n * cw, y - 1, 2, fila + 1);
      }
    });
    // Línies i noms de mes, alineats amb el dia 1 de cada mes
    var inicis = [];
    atles.r.dies_clima.forEach(function (md, d) { if (md.slice(3) === '01') { inicis.push([d, Number(md.slice(0, 2))]); } });
    var hm = fila * anys.length;
    cx.font = (mobil ? 10 : 11) + 'px system-ui, sans-serif'; cx.textAlign = 'center';
    inicis.forEach(function (m, k) {
      var x = et + m[0] * cw, x2 = k + 1 < inicis.length ? et + inicis[k + 1][0] * cw : w;
      if (k > 0) { cx.fillStyle = f ? 'rgba(10,22,40,.55)' : 'rgba(255,255,255,.7)'; cx.fillRect(Math.round(x), 0, 1, hm - 1); }
      cx.fillStyle = col; cx.fillRect(Math.round(x), hm, 1, 4);
      cx.fillText(MESOS[m[1] - 1], (x + x2) / 2, hm + 11);
    });
    cx.textAlign = 'left';
    cv.style.height = h + 'px'; cv.width = w * dpr; cv.height = h * dpr;
    atles.geo = { et: et, cw: cw, fila: fila, anys: anys, w: w, h: h, dpr: dpr, hm: hm };
    var g = $('a-grad'); if (g) { g.style.background = gradientCss(); }
    dibuixaAtles();
    // Calendari típic: probabilitat setmanal (temporades completes)
    var compl = anys.filter(function (a) { return atles.dades[a] && atles.dades[a].complet; });
    var setm = [];
    for (var k = 0; k * 7 < dies; k++) {
      var si = 0, n = 0;
      compl.forEach(function (a) {
        var s = serieAtles(a); if (!s) { return; }
        var tr = s.slice(k * 7, k * 7 + 7).filter(function (v) { return v != null; });
        if (!tr.length) { return; }
        n++; if (tr.reduce(function (x, y) { return x + y; }, 0) / tr.length > 25) { si++; }
      });
      var d0 = new Date(2001, 9, 1 + k * 7);
      setm.push({ p: n ? Math.round(100 * si / n) : null, d: d0 });
    }
    $('a-setmanes').innerHTML = setm.map(function (s) {
      var p = s.p == null ? 0 : s.p;
      return '<div class="m-setm" title="Setmana del ' + s.d.getDate() + ' ' + MESOS[s.d.getMonth()] + ': ' + (s.p == null ? 'sense dades' : s.p + ' % de les temporades') + '">' +
        '<i style="height:' + Math.max(2, p) + '%;background:' + colorNeu(Math.max(6, p) * 0.55) + '"></i>' +
        (s.d.getDate() <= 7 ? '<span>' + MESOS[s.d.getMonth()] + '</span>' : '') + '</div>';
    }).join('');
  }
  function dibuixaAtles() {
    var g = atles.geo, cv = $('a-mapa'); if (!g) { return; }
    var cx = cv.getContext('2d'); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cv.width, cv.height);
    cx.drawImage(atles.base, 0, 0);
    var hv = atles.hov; if (!hv) { return; }
    cx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    var f = fosc(), x = g.et + hv.d * g.cw;
    cx.strokeStyle = f ? '#ffffff' : '#0f172a'; cx.lineWidth = 1.5;
    cx.strokeRect(g.et + 0.75, hv.i * g.fila - 0.25, g.w - g.et - 1.5, g.fila - 0.5);
    cx.fillStyle = f ? 'rgba(255,255,255,.85)' : 'rgba(15,23,42,.8)';
    cx.fillRect(x + g.cw / 2 - 0.75, 0, 1.5, g.hm - 1);
  }
  function infoAtles(e) {
    var g = atles.geo; if (!g) { return; }
    var r = $('a-mapa').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    var i = Math.floor(y / g.fila), d = Math.floor((x - g.et) / g.cw), tip = $('a-tip');
    if (i < 0 || i >= g.anys.length || d < 0 || d >= atles.r.dies_clima.length) { tip.hidden = true; atles.hov = null; dibuixaAtles(); return; }
    var a = g.anys[i], s = serieAtles(a), v = s && d < s.length ? s[d] : null, md = atles.r.dies_clima[d].split('-');
    var any = Number(md[0]) >= 10 ? a : a + 1;
    atles.hov = { i: i, d: d }; dibuixaAtles();
    var c = colorNeu(v);
    tip.innerHTML = '<b>' + Number(md[1]) + ' ' + MESOS[Number(md[0]) - 1] + ' ' + any + '</b><br>' +
      (v == null ? 'sense dades' : '<i style="background:' + c + '"></i>' + nf(v, 1) + ' % de superfície nevada');
    tip.hidden = false;
    var tw = tip.offsetWidth, th = tip.offsetHeight, px = x + 14, py = y - th - 10;
    if (px + tw > g.w) { px = x - tw - 14; }
    if (py < 0) { py = y + 16; }
    tip.style.left = Math.max(0, px) + 'px'; tip.style.top = py + 'px';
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
    if (!z) { $('al-zona').innerHTML = '<p class="carregant">Sense dades del butlletí per a aquesta zona.</p>'; return; }
    var g = Number(z.grau_perill_primari) || 0, g2 = Number(z.grau_perill_secundari) || 0;
    var probs = (z.problems || []).slice().sort(function (a, b) { return (a.priority || 9) - (b.priority || 9); }).map(function (p) { return '<span>' + esc(p.tipus_situacio) + '</span>'; }).join('');
    var txt = [['Perill', z.perill_text], ['Estat del mantell', z.text_estat_mantell], ['Distribució', z.text_distribucio], ['Tendència', z.text_tendencia], ['', z.nota_text]]
      .filter(function (t) { return t[1] && String(t[1]).trim(); }).map(function (t) { return '<p>' + (t[0] ? '<b>' + t[0] + ':</b> ' : '') + esc(String(t[1]).trim()) + '</p>'; }).join('');
    $('al-zona').innerHTML = '<div class="bpa-grau">' + (g ? '<div class="num g' + g + '" style="' + (g < 5 ? 'background:' + GRAUS[g][1] : '') + '">' + g + '</div>' : '<div class="num g0">–</div>') +
      '<div class="nom">' + (g ? GRAUS[g][0] : 'Sense grau') + '<span class="sub">' + (g ? (g2 && g2 !== g ? 'Grau secundari: ' + g2 + ' (' + GRAUS[g2][0].toLowerCase() + ')' : '') : 'Nota informativa (poca neu)') + '</span></div></div>' +
      (probs ? '<div class="bpa-problemes">' + probs + '</div>' : '') + (txt ? '<div class="m-bpa-text">' + txt + '</div>' : '') +
      '<p class="peu"><a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">Butlletí complet a bpa.icgc.cat →</a></p>';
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
        var llista = Object.keys(est).map(function (k) { return est[k]; }).filter(function (e) { return e.punts.length; }).sort(function (a, b) { return b.alt - a.alt; });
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

  quanEsVegi('atles', initAtles);
  quanEsVegi('allaus', initAllaus);
})();
