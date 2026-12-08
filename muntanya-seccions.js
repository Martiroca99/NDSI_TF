// A la muntanya: Atles de la neu (MODIS 2000–ara), Allaus i condicions (BPA + gruix XEMA) i Neu i aigua (ERA5-Land + ACA).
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
      var cv = $('a-mapa');
      cv.addEventListener('mousemove', function (e) { infoAtles(e); });
      cv.addEventListener('click', function (e) { infoAtles(e); });
    }).catch(function () { $('a-setmanes').innerHTML = '<p class="carregant">No s\'han pogut carregar les dades de l\'atles.</p>'; });
  }
  function colorNeu(v) {   // 0–100 % → terra/gris a blau neu
    if (v == null) { return fosc() ? '#1b2a40' : '#eef2f7'; }
    var t = Math.min(1, Math.max(0, v / 70));
    var a = fosc() ? [27, 42, 64] : [236, 226, 212], b = fosc() ? [120, 190, 255] : [16, 70, 190];
    var m = [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
    return 'rgb(' + m.join(',') + ')';
  }
  function serieAtles(a) {
    var t = atles.dades[a]; if (!t) { return null; }
    var z = t.modis.zones[atles.zona]; return z ? z[atles.or] : null;
  }
  function pintaAtles() {
    var cv = $('a-mapa'), anys = atles.r.temporades, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = cv.clientWidth, et = 58, fila = Math.max(9, Math.min(14, Math.floor(380 / anys.length))), h = fila * anys.length;
    cv.style.height = h + 'px'; cv.width = w * dpr; cv.height = h * dpr;
    var cx = cv.getContext('2d'); cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, w, h);
    var dies = atles.r.dies_clima.length, cw = (w - et) / dies;
    cx.font = '11px system-ui, sans-serif'; cx.fillStyle = estil().c; cx.textBaseline = 'middle';
    anys.forEach(function (a, i) {
      var s = serieAtles(a);
      if (i % 2 === 0 || fila >= 12) { cx.fillText(a + '–' + String(a + 1).slice(2), 0, i * fila + fila / 2); }
      for (var d = 0; d < dies; d++) {
        cx.fillStyle = colorNeu(s && d < s.length ? s[d] : null);
        cx.fillRect(et + d * cw, i * fila, Math.ceil(cw), fila - 1);
      }
      cx.fillStyle = estil().c;
    });
    atles.geo = { et: et, cw: cw, fila: fila, anys: anys };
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
        '<i style="height:' + Math.max(2, p) + '%;background:' + colorNeu(p * 0.7) + '"></i>' +
        (s.d.getDate() <= 7 ? '<span>' + MESOS[s.d.getMonth()] + '</span>' : '') + '</div>';
    }).join('');
  }
  function infoAtles(e) {
    var g = atles.geo; if (!g) { return; }
    var r = $('a-mapa').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    var i = Math.floor(y / g.fila), d = Math.floor((x - g.et) / g.cw);
    if (i < 0 || i >= g.anys.length || d < 0 || d >= atles.r.dies_clima.length) { return; }
    var a = g.anys[i], s = serieAtles(a), v = s && d < s.length ? s[d] : null, md = atles.r.dies_clima[d].split('-');
    var any = Number(md[0]) >= 10 ? a : a + 1;
    $('a-info').innerHTML = '<b>' + Number(md[1]) + ' ' + MESOS[Number(md[0]) - 1] + ' ' + any + '</b>: ' + (v == null ? 'sense dades' : nf(v, 1) + ' % de superfície nevada');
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

  // =================== NEU I AIGUA ===================
  var EMB_ACA = ['Embassament de la Baells (Cercs)', 'Embassament de la Llosa del Cavall (Navès)', 'Embassament de Sant Ponç (Clariana de Cardener)', 'Embassament de Sau (Vilanova de Sau)', 'Embassament de Susqueda (Osor)'];
  var CAPACITATS = [['Canelles (Noguera Ribagorçana)', 679], ['Rialb (Segre)', 404], ['Santa Anna (Noguera Ribagorçana)', 237], ['Susqueda (Ter)', 233], ['Talarn (Noguera Pallaresa)', 205], ['Sau (Ter)', 165], ['Camarasa (Segre)', 163], ['Escales (Noguera Ribagorçana)', 152], ['La Baells (Llobregat)', 109], ['Oliana (Segre)', 101], ['La Llosa del Cavallé (Cardener)', 80]];
  function initAigua() {
    resum().then(function (r) {
      var a = r.temporades[r.temporades.length - 1], zona = "Tota l'àrea", area = r.arees_km2[zona].total;
      return Promise.all([temporada(a - 1), temporada(a)]).then(function (t) {
        var punts = [];
        t.forEach(function (tt) {
          var s = tt.era5[zona].swe, d0 = new Date(tt.inici + 'T00:00:00');
          s.forEach(function (v, i) { if (v != null) { punts.push({ x: d0.getTime() + i * 86400000, y: v * area / 1000 }); } });
        });
        var ult = punts[punts.length - 1], hm3 = ult ? ult.y : 0;
        var dia = new Date(ult.x), md = String(dia.getMonth() + 1).padStart(2, '0') + '-' + String(dia.getDate()).padStart(2, '0');
        var idx = r.dies_clima.indexOf(md), normal = idx >= 0 ? r.clima[zona].swe.mitjana[idx] * area / 1000 : null;
        $('w-ara').innerHTML = nf(hm3) + '<span class="unitat">hm³</span>';
        $('w-ara-d').textContent = 'Pirineu català per sobre de 1.000 m · ' + dia.getDate() + ' ' + MESOS[dia.getMonth()];
        if (normal) {
          var pc = Math.round(100 * hm3 / normal);
          $('w-norm').textContent = pc + ' %';
          $('w-norm-d').textContent = 'Mitjana 2000–2025 per a aquest dia: ' + nf(normal) + ' hm³';
        }
        var ant = r.indicadors[String(a - 1)] && r.indicadors[String(a - 1)][zona];
        if (ant && ant.swe_max_hm3) { $('w-max').innerHTML = nf(ant.swe_max_hm3) + '<span class="unitat">hm³</span>'; $('w-max-d').textContent = 'El ' + dataCat(ant.data_swe_max) + ' (temporada ' + (a - 1) + '–' + String(a).slice(2) + ')'; }
        comparacio(hm3, ant && ant.swe_max_hm3);
        return embassaments(punts);
      });
    }).catch(function () { $('w-comp').innerHTML = '<p class="carregant">No s\'han pogut carregar les dades.</p>'; });
  }
  function comparacio(hm3, maxAnt) {
    var max = Math.max.apply(null, CAPACITATS.map(function (c) { return c[1]; }).concat([hm3, maxAnt || 0]));
    $('w-comp').innerHTML = '<div class="m-comp-fila m-comp-neu"><span>❄ Neu d\'ara</span><span class="m-barra"><i style="width:' + (100 * hm3 / max) + '%"></i></span><b>' + nf(hm3) + ' hm³</b></div>' +
      (maxAnt ? '<div class="m-comp-fila m-comp-neu2"><span>❄ Màxim de l\'any passat</span><span class="m-barra"><i style="width:' + (100 * maxAnt / max) + '%"></i></span><b>' + nf(maxAnt) + ' hm³</b></div>' : '') +
      CAPACITATS.map(function (c) {
        var pc = Math.round(100 * hm3 / c[1]);
        return '<div class="m-comp-fila"><span>' + esc(c[0]) + '</span><span class="m-barra"><i style="width:' + (100 * c[1] / max) + '%"></i></span><b>' + nf(c[1]) + ' hm³</b>' +
          '<small>' + quant(hm3, c[1], 'la neu d\'ara') + (maxAnt ? ' · ' + quant(maxAnt, c[1], 'el màxim de l\'any passat') : '') + '</small></div>';
      }).join('');
  }
  function quant(v, cap, qui) {
    return v >= cap ? qui + ' l\'omple ' + nf(v / cap, 1) + ' cops' : qui + ' n\'ompliria el ' + Math.round(100 * v / cap) + ' %';
  }
  function embassaments(neu) {
    var desde = new Date(neu[0].x).toISOString().slice(0, 19);
    return socrata('gn9e-3qhr', { $select: 'dia, estaci, volum_embassat, percentatge_volum_embassat', $where: "dia >= '" + desde + "' AND estaci in ('" + EMB_ACA.join("','") + "')", $order: 'dia', $limit: 5000 })
      .then(function (r) {
        var cap = {}, perDia = {};
        r.forEach(function (l) {
          var v = Number(l.volum_embassat), p = Number(l.percentatge_volum_embassat);
          if (p > 0) { cap[l.estaci] = v / (p / 100); }
          (perDia[l.dia.slice(0, 10)] = perDia[l.dia.slice(0, 10)] || {})[l.estaci] = v;
        });
        var capTot = EMB_ACA.reduce(function (s, e) { return s + (cap[e] || 0); }, 0);
        var punts = Object.keys(perDia).sort().filter(function (d) { return Object.keys(perDia[d]).length === EMB_ACA.length; })
          .map(function (d) { var v = 0; for (var e in perDia[d]) { v += perDia[d][e]; } return { x: new Date(d + 'T00:00:00').getTime(), y: 100 * v / capTot, v: v }; });
        var ult = punts[punts.length - 1];
        if (ult) { $('w-emb').textContent = nf(ult.y) + ' %'; $('w-emb-d').textContent = nf(ult.v) + ' de ' + nf(capTot) + ' hm³ · Baells, Llosa, Sant Ponç, Sau i Susqueda'; }
        grafAigua(neu, punts);
      }).catch(function () { grafAigua(neu, []); });
  }
  function grafAigua(neu, emb) {
    var s = estil();
    new Chart($('w-graf'), {
      type: 'line',
      data: { datasets: [
        { label: 'Aigua a la neu (hm³)', data: neu, yAxisID: 'y', borderColor: fosc() ? '#5aa2ff' : '#1f6feb', backgroundColor: 'rgba(31,111,235,.18)', fill: 'origin', pointRadius: 0, borderWidth: 2, tension: 0.2 },
        { label: 'Embassaments de capçalera (% ple)', data: emb, yAxisID: 'y2', borderColor: '#10b981', pointRadius: 0, borderWidth: 2, tension: 0.2 }
      ] },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 14 } },
          tooltip: { callbacks: { title: function (it) { var d = new Date(it[0].raw.x); return d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + d.getFullYear(); }, label: function (c) { return c.dataset.label + ': ' + nf(c.raw.y); } } } },
        scales: { x: { type: 'time', time: { unit: 'month' }, ticks: { color: s.c, callback: function (v) { return MESOS[new Date(v).getMonth()]; } }, grid: { color: s.gr } },
                  y: { min: 0, position: 'left', title: { display: true, text: 'hm³ a la neu', color: s.c }, ticks: { color: s.c }, grid: { color: s.gr } },
                  y2: { min: 0, max: 100, position: 'right', title: { display: true, text: '% embassaments', color: s.c }, ticks: { color: s.c, callback: function (v) { return v + ' %'; } }, grid: { display: false } } } }
    });
  }

  quanEsVegi('atles', initAtles);
  quanEsVegi('allaus', initAllaus);
  quanEsVegi('aigua', initAigua);
})();
