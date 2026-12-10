// A la muntanya: Planifica la sortida. Puges un GPX (o dibuixes la ruta al mapa) i et diu
// quants km van per neu, on et calçaràs els esquís o els grampons, el desnivell i quins trams
// passen per terreny de 30° o més, amb el perill d'allaus del BPA de cada zona.
// Tot es calcula al navegador:
//   dades/relleu/index.json + r_FILA_COL.webp  relleu Copernicus GLO-30 (~30 m), altitud = R*256 + G
//   capa de neu del mapa (actual.json -> mapa.capes.neu_parts, 20 m, Web Mercator)
//   zones.geojson i el BPA de l'ICGC (perill d'avui per zona)
(function () {
  'use strict';
  var ICGC = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/';
  var ATR_ICGC = '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>';
  var BPA_API = 'https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values=';
  var GRAUS = { 1: ['Feble', '#ccff66'], 2: ['Moderat', '#ffff00'], 3: ['Marcat', '#ff9900'], 4: ['Fort', '#ff0000'], 5: ['Molt fort', '#000000'] };
  var ORIENT = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  var PAS = 25;            // m entre mostres de la ruta
  var RADI_PENDENT = 2;    // píxels (~60 m) al voltant de la ruta on es mira el pendent màxim
  var COLORS = { neu: '#1f6feb', clapes: '#7fb5ff', sense: '#b08560', nuvol: '#e0b84a', fora: '#8a94a6' };
  var NOMS = { neu: 'neu', clapes: 'clapes de neu', sense: 'sense neu', nuvol: 'núvol (no se sap)', fora: 'fora de l\'àrea' };

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(x, d) { return Number(x).toLocaleString('ca-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
  function km(m) { return m >= 10000 ? nf(m / 1000, 1) : nf(m / 1000, 2).replace(/0$/, ''); }
  function dist(a, b) {
    var r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
    return Math.sqrt(x * x + y * y) * 6371000;
  }
  function carregaImatge(u) {
    return new Promise(function (ok, ko) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = ko; im.src = u; });
  }
  function pixelsDe(im) {
    var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    var cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
    return { w: c.width, h: c.height, d: cx.getImageData(0, 0, c.width, c.height).data };
  }
  function quanEsVegi(id, fn) {
    var el = $(id), fet = false;
    function go() { if (!fet) { fet = true; fn(); } }
    if (!el) { return; }
    if (!('IntersectionObserver' in window)) { go(); return; }
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); go(); } }, { rootMargin: '400px 0px' });
    io.observe(el);
  }

  // =================== RELLEU (peces de 512 x 512, ~30 m) ===================
  var R = { idx: null, peces: {}, pendents: {} };
  function peca(k) {
    if (R.peces[k] !== undefined) { return Promise.resolve(R.peces[k]); }
    if (R.pendents[k]) { return R.pendents[k]; }
    if (R.idx.peces.indexOf(k) < 0) { R.peces[k] = null; return Promise.resolve(null); }
    return (R.pendents[k] = carregaImatge('dades/relleu/r_' + k + '.webp').then(function (im) {
      var p = pixelsDe(im), alt = new Int16Array(p.w * p.h);
      for (var i = 0; i < alt.length; i++) { alt[i] = p.d[i * 4] * 256 + p.d[i * 4 + 1]; }
      return (R.peces[k] = { w: p.w, h: p.h, alt: alt });
    }, function () { return (R.peces[k] = null); }));
  }
  function ix(lon) { return (lon - R.idx.oest) / R.idx.pas_lon; }
  function iy(lat) { return (R.idx.nord - lat) / R.idx.pas_lat; }
  function clauDe(x, y) { return Math.floor(y / R.idx.peca) + '_' + Math.floor(x / R.idx.peca); }
  function altPix(x, y) {
    if (x < 0 || y < 0 || x >= R.idx.ample || y >= R.idx.alt) { return null; }
    var p = R.peces[clauDe(x, y)]; if (!p) { return null; }
    var v = p.alt[(y % R.idx.peca) * p.w + (x % R.idx.peca)];
    return v > 0 ? v : null;
  }
  // Carrega totes les peces que toca un rectangle (en píxels, amb marge)
  function carregaZona(x0, y0, x1, y1) {
    var P = R.idx.peca, cl = [];
    for (var fy = Math.floor(Math.max(0, y0) / P); fy <= Math.floor(Math.min(R.idx.alt - 1, y1) / P); fy++) {
      for (var cx = Math.floor(Math.max(0, x0) / P); cx <= Math.floor(Math.min(R.idx.ample - 1, x1) / P); cx++) { cl.push(peca(fy + '_' + cx)); }
    }
    return Promise.all(cl);
  }
  function altitud(lat, lon) {   // bilineal
    var x = ix(lon) - 0.5, y = iy(lat) - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    var a = altPix(x0, y0), b = altPix(x0 + 1, y0), c = altPix(x0, y0 + 1), d = altPix(x0 + 1, y0 + 1);
    if (a == null || b == null || c == null || d == null) { return a; }
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  }
  // Pendent (graus) i orientació (0 = N, cap on mira el vessant) amb el mètode de Horn
  function pendentPix(x, y, lat) {
    var z = [];
    for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { var v = altPix(x + i, y + j); if (v == null) { return null; } z.push(v); } }
    var dx = R.idx.pas_lon * 111320 * Math.cos(lat * Math.PI / 180), dy = R.idx.pas_lat * 110574;
    var gx = ((z[2] + 2 * z[5] + z[8]) - (z[0] + 2 * z[3] + z[6])) / (8 * dx);   // cap a l'est
    var gn = ((z[0] + 2 * z[1] + z[2]) - (z[6] + 2 * z[7] + z[8])) / (8 * dy);   // cap al nord
    return { p: Math.atan(Math.sqrt(gx * gx + gn * gn)) * 180 / Math.PI, o: (Math.atan2(-gx, -gn) * 180 / Math.PI + 360) % 360 };
  }

  // =================== NEU (capa del mapa, Web Mercator) ===================
  var N = { peces: [], data: null };
  function mercY(lat) { var r = lat * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + r / 2)); }
  function carregaNeu(actual) {
    var m = actual && actual.mapa;
    if (!m || !m.capes) { return Promise.resolve(); }
    N.data = m.data;
    var v = '?v=' + encodeURIComponent(m.data);
    var parts = (m.capes.neu_parts && m.capes.neu_parts.length) ? m.capes.neu_parts : [{ fitxer: m.capes.neu, limits: m.limits }];
    N.peces = parts.map(function (p) { return { lim: p.limits, url: p.fitxer + v, px: null }; });
    return Promise.resolve();
  }
  function pecaNeu(lat, lon) {
    for (var i = 0; i < N.peces.length; i++) {
      var l = N.peces[i].lim;
      if (lat >= l[0][0] && lat <= l[1][0] && lon >= l[0][1] && lon <= l[1][1]) { return N.peces[i]; }
    }
    return null;
  }
  function carregaPecesNeu(punts) {
    var cal = [];
    punts.forEach(function (p) { var q = pecaNeu(p.lat, p.lon); if (q && !q.px && cal.indexOf(q) < 0) { cal.push(q); } });
    return Promise.all(cal.map(function (q) {
      return carregaImatge(q.url).then(function (im) { q.px = pixelsDe(im); }, function () { q.px = false; });
    }));
  }
  // Estat de la neu en un punt: mira una finestra de 3 x 3 píxels (~60 m)
  function neuA(lat, lon) {
    var q = pecaNeu(lat, lon); if (!q || !q.px) { return null; }
    var l = q.lim, x = (lon - l[0][1]) / (l[1][1] - l[0][1]) * q.px.w;
    var y = (mercY(l[1][0]) - mercY(lat)) / (mercY(l[1][0]) - mercY(l[0][0])) * q.px.h;
    var neu = 0, clapes = 0, nuvol = 0, tot = 0;
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        var X = Math.floor(x) + i, Y = Math.floor(y) + j; if (X < 0 || Y < 0 || X >= q.px.w || Y >= q.px.h) { continue; }
        var k = (Y * q.px.w + X) * 4, r = q.px.d[k], g = q.px.d[k + 1], b = q.px.d[k + 2], a = q.px.d[k + 3];
        tot++;
        if (a > 40) {
          if (b > r + 40) { if (r < 100) { neu++; } else { clapes++; } }
          else if (r > 150 && g > 120 && b < 140) { nuvol++; }
        }
      }
    }
    if (!tot) { return null; }
    if (neu / tot >= 0.45) { return 'neu'; }
    if ((neu + clapes) / tot >= 0.3) { return 'clapes'; }
    if (nuvol / tot >= 0.45) { return 'nuvol'; }
    return 'sense';
  }

  // =================== ZONES ===================
  var zones = null;
  function dinsAnell(x, y, a) {
    var dins = false;
    for (var i = 0, j = a.length - 1; i < a.length; j = i++) {
      if (((a[i][1] > y) !== (a[j][1] > y)) && (x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0])) { dins = !dins; }
    }
    return dins;
  }
  function zonaDe(lat, lon) {
    if (!zones) { return null; }
    for (var k = 0; k < zones.features.length; k++) {
      var f = zones.features[k], pols = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (var m = 0; m < pols.length; m++) { if (dinsAnell(lon, lat, pols[m][0])) { return f.properties.nom; } }
    }
    return null;
  }

  // =================== LECTURA DE LA RUTA ===================
  function llegeixGpx(text) {
    var doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) { throw new Error('El fitxer no és un GPX vàlid.'); }
    var nom = '', n = doc.querySelector('trk > name, rte > name, metadata > name');
    if (n) { nom = n.textContent.trim(); }
    var pts = Array.prototype.slice.call(doc.querySelectorAll('trkpt'));
    if (!pts.length) { pts = Array.prototype.slice.call(doc.querySelectorAll('rtept')); }
    if (!pts.length) { pts = Array.prototype.slice.call(doc.querySelectorAll('wpt')); }
    var l = pts.map(function (p) { return { lat: Number(p.getAttribute('lat')), lon: Number(p.getAttribute('lon')) }; })
      .filter(function (p) { return isFinite(p.lat) && isFinite(p.lon); });
    // KML (per si de cas): <coordinates>lon,lat,alt ...</coordinates>
    if (!l.length) {
      var c = doc.getElementsByTagName('coordinates');
      Array.prototype.forEach.call(c, function (e) {
        e.textContent.trim().split(/\s+/).forEach(function (t) { var v = t.split(',').map(Number); if (v.length >= 2 && isFinite(v[0]) && isFinite(v[1])) { l.push({ lat: v[1], lon: v[0] }); } });
      });
    }
    if (l.length < 2) { throw new Error('No hi he trobat cap traça (calen almenys dos punts).'); }
    return { nom: nom, punts: l };
  }
  // Punts cada PAS metres al llarg de la ruta
  function remostreja(l) {
    var out = [{ lat: l[0].lat, lon: l[0].lon, d: 0 }], acum = 0, seg = 0;
    for (var i = 1; i < l.length; i++) {
      var a = l[i - 1], b = l[i], dd = dist(a, b); if (!dd) { continue; }
      var t = PAS - seg;
      while (t <= dd) {
        var f = t / dd; out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, d: acum + t });
        t += PAS;
      }
      seg = dd - (t - PAS); acum += dd;
    }
    var u = l[l.length - 1]; if (acum - out[out.length - 1].d > 1) { out.push({ lat: u.lat, lon: u.lon, d: acum }); }
    return out;
  }

  // =================== ANÀLISI ===================
  function analitza(l) {
    var mostres = remostreja(l);
    var xs = mostres.map(function (p) { return ix(p.lon); }), ys = mostres.map(function (p) { return iy(p.lat); });
    var marge = RADI_PENDENT + 2;
    return Promise.all([
      carregaZona(Math.min.apply(null, xs) - marge, Math.min.apply(null, ys) - marge, Math.max.apply(null, xs) + marge, Math.max.apply(null, ys) + marge),
      carregaPecesNeu(mostres)
    ]).then(function () {
      mostres.forEach(function (p) {
        p.alt = altitud(p.lat, p.lon);
        var X = Math.floor(ix(p.lon)), Y = Math.floor(iy(p.lat)), pmax = 0, omax = null;
        var aqui = pendentPix(X, Y, p.lat);
        for (var j = -RADI_PENDENT; j <= RADI_PENDENT; j++) {
          for (var i = -RADI_PENDENT; i <= RADI_PENDENT; i++) {
            if (i * i + j * j > RADI_PENDENT * RADI_PENDENT + 1) { continue; }
            var s = pendentPix(X + i, Y + j, p.lat); if (s && s.p > pmax) { pmax = s.p; omax = s.o; }
          }
        }
        p.pend = aqui ? aqui.p : null; p.or = aqui ? aqui.o : null;
        p.pmax = pmax; p.omax = omax;
        p.zona = zonaDe(p.lat, p.lon);
        p.neu = p.zona ? (neuA(p.lat, p.lon) || 'fora') : 'fora';
      });
      return resumeix(mostres);
    });
  }
  function sectorDe(o) { return o == null ? null : ORIENT[Math.round(o / 45) % 8]; }
  function resumeix(m) {
    var R0 = { m: m, dist: m[m.length - 1].d, puja: 0, baixa: 0, max: -1, min: 1e9, neu: 0, clapes: 0, sense: 0, nuvol: 0, fora: 0, dret: 0, dretNeu: 0 };
    var suau = m.map(function (p, i) {   // altitud suavitzada (5 mostres) per al desnivell
      var s = 0, n = 0; for (var k = Math.max(0, i - 2); k <= Math.min(m.length - 1, i + 2); k++) { if (m[k].alt != null) { s += m[k].alt; n++; } }
      return n ? s / n : null;
    });
    for (var i = 0; i < m.length; i++) {
      var p = m[i], dd = i ? p.d - m[i - 1].d : 0;
      if (p.alt != null) { R0.max = Math.max(R0.max, p.alt); R0.min = Math.min(R0.min, p.alt); }
      if (i && suau[i] != null && suau[i - 1] != null) { var dz = suau[i] - suau[i - 1]; if (dz > 0) { R0.puja += dz; } else { R0.baixa -= dz; } }
      if (i) {
        R0[p.neu] += dd;
        if (p.pmax >= 30) { R0.dret += dd; if (p.neu === 'neu' || p.neu === 'clapes') { R0.dretNeu += dd; } }
      }
    }
    // On es troba la neu de manera continuada: primer punt des del qual almenys el 70 % dels 400 m següents són neu
    var finestra = Math.round(400 / PAS);
    R0.calca = null;
    for (var a = 0; a < m.length - 1; a++) {
      if (m[a].neu !== 'neu') { continue; }
      var n = 0, t = 0;
      for (var b = a; b < Math.min(m.length, a + finestra); b++) { t++; if (m[b].neu === 'neu' || m[b].neu === 'clapes') { n++; } }
      if (t >= Math.min(finestra, m.length - a) && n / t >= 0.7) { R0.calca = m[a]; break; }
    }
    // Trams on la ruta passa per terreny de 30° o més (dins o a tocar), agrupats
    var trams = [], cur = null;
    m.forEach(function (p, i) {
      var dret = p.pmax >= 30;
      if (dret) {
        if (!cur || p.d - cur.fi.d > 100) { cur = { ini: p, fi: p, pmax: p.pmax, ors: {}, neu: 0, n: 0, altMin: p.alt, altMax: p.alt, i0: i, i1: i }; trams.push(cur); }
        cur.fi = p; cur.i1 = i; cur.n++;
        if (p.pmax > cur.pmax) { cur.pmax = p.pmax; }
        var s = sectorDe(p.omax); if (s) { cur.ors[s] = (cur.ors[s] || 0) + 1; }
        if (p.neu === 'neu' || p.neu === 'clapes') { cur.neu++; }
        if (p.alt != null) { cur.altMin = Math.min(cur.altMin, p.alt); cur.altMax = Math.max(cur.altMax, p.alt); }
      }
    });
    R0.trams = trams.filter(function (t) { return t.fi.d - t.ini.d >= 40 || t.pmax >= 35; }).map(function (t) {
      t.or = Object.keys(t.ors).sort(function (a, b) { return t.ors[b] - t.ors[a]; }).slice(0, 2);
      t.ambNeu = t.neu / t.n >= 0.4;
      return t;
    });
    var zs = {};
    m.forEach(function (p) { if (p.zona) { zs[p.zona] = true; } });
    R0.zones = Object.keys(zs);
    return R0;
  }

  // =================== PINTAR ===================
  var mapa, capaRuta, capaPend, capaNeuMapa, grafic, ruta = null, dibuix = { actiu: false, punts: [] }, bpa = null, actual = null;

  function colorPend(p) {
    if (p < 30) { return null; }
    return p < 35 ? [234, 200, 30] : p < 40 ? [245, 140, 20] : p < 45 ? [225, 40, 40] : [140, 60, 200];
  }
  // Capa de pendents de 30° o més al voltant de la ruta (es dibuixa en un canvas a 30 m)
  function capaPendents(m) {
    var xs = m.map(function (p) { return ix(p.lon); }), ys = m.map(function (p) { return iy(p.lat); });
    var mg = 40, x0 = Math.max(1, Math.floor(Math.min.apply(null, xs)) - mg), x1 = Math.min(R.idx.ample - 2, Math.ceil(Math.max.apply(null, xs)) + mg);
    var y0 = Math.max(1, Math.floor(Math.min.apply(null, ys)) - mg), y1 = Math.min(R.idx.alt - 2, Math.ceil(Math.max.apply(null, ys)) + mg);
    return carregaZona(x0 - 1, y0 - 1, x1 + 1, y1 + 1).then(function () {
      var w = x1 - x0 + 1, h = y1 - y0 + 1, c = document.createElement('canvas'); c.width = w; c.height = h;
      var cx = c.getContext('2d'), im = cx.createImageData(w, h), latMig = R.idx.nord - (y0 + y1) / 2 * R.idx.pas_lat;
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var s = pendentPix(x0 + x, y0 + y, latMig), col = s && colorPend(s.p);
          if (col) { var k = (y * w + x) * 4; im.data[k] = col[0]; im.data[k + 1] = col[1]; im.data[k + 2] = col[2]; im.data[k + 3] = 150; }
        }
      }
      cx.putImageData(im, 0, 0);
      var lim = [[R.idx.nord - (y1 + 1) * R.idx.pas_lat, R.idx.oest + x0 * R.idx.pas_lon], [R.idx.nord - y0 * R.idx.pas_lat, R.idx.oest + (x1 + 1) * R.idx.pas_lon]];
      return L.imageOverlay(c.toDataURL(), lim, { opacity: 0.8, className: 'ruta-pendents', interactive: false });
    });
  }

  function creaMapa() {
    mapa = L.map('ruta-mapa', { scrollWheelZoom: false, zoomSnap: 0.25 });
    var topo = L.tileLayer(ICGC + 'topografic/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC }).addTo(mapa);
    var orto = L.tileLayer(ICGC + 'orto/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC });
    mapa.fitBounds([[42.3, 0.7], [42.85, 2.35]]);
    mapa.capes = L.control.layers({ 'Topogràfic': topo, 'Ortofoto': orto }, {}, { collapsed: true }).addTo(mapa);
    if (actual && actual.mapa && actual.mapa.capes && window.capaNeu) {
      capaNeuMapa = window.capaNeu(actual.mapa, { opacity: 0.55, className: 'capa-neu', attribution: 'Neu: Sentinel-2 © Copernicus' });
      mapa.capes.addOverlay(capaNeuMapa, 'Neu detectada (' + dataCurta(actual.mapa.data) + ')');
    }
    capaRuta = L.layerGroup().addTo(mapa);
    if (window.Punt) { window.Punt.activa(mapa, { quan: function () { return !dibuix.actiu; } }); }
    mapa.on('click', function (e) {
      if (!dibuix.actiu) { return; }
      dibuix.punts.push({ lat: e.latlng.lat, lon: e.latlng.lng });
      pintaDibuix();
    });
  }
  function dataCurta(iso) { var M = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'], p = iso.split('-'); return Number(p[2]) + ' ' + M[Number(p[1]) - 1]; }
  function pintaDibuix() {
    capaRuta.clearLayers();
    var ll = dibuix.punts.map(function (p) { return [p.lat, p.lon]; });
    if (ll.length > 1) { L.polyline(ll, { color: '#f97316', weight: 3, dashArray: '6 6' }).addTo(capaRuta); }
    ll.forEach(function (p) { L.circleMarker(p, { radius: 4, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1 }).addTo(capaRuta); });
    $('ruta-calcula').disabled = dibuix.punts.length < 2;
    $('ruta-desfes').disabled = !dibuix.punts.length;
  }
  function modeDibuix(on) {
    dibuix.actiu = on;
    $('ruta-dibuixa').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('ruta-dibuix-barra').hidden = !on;
    $('ruta-mapa').classList.toggle('dibuixant', on);
    if (on) { dibuix.punts = []; pintaDibuix(); $('ruta-res').hidden = true; if (capaPend) { mapa.removeLayer(capaPend); capaPend = null; } }
  }

  window.rutaMuntanya = function () { return ruta; };   // per desar-la (sortida.js)
  function estat(t) { $('ruta-estat').textContent = t || ''; $('ruta-estat').hidden = !t; }

  function processa(nom, punts) {
    estat('Calculant la ruta…');
    modeDibuix(false);
    if (punts.length > 20000) { punts = punts.filter(function (p, i) { return i % Math.ceil(punts.length / 20000) === 0; }); }
    var fora = punts.filter(function (p) { var x = ix(p.lon), y = iy(p.lat); return x < 0 || y < 0 || x >= R.idx.ample || y >= R.idx.alt; }).length;
    if (fora === punts.length) { estat('Aquesta ruta queda fora del Pirineu català que cobreix la web.'); return; }
    analitza(punts).then(function (r) {
      ruta = r; r.nom = nom;
      estat('');
      pinta(r);
    }).catch(function (e) {
      if (window.console) { console.warn('ruta', e); }
      estat('No s\'ha pogut analitzar la ruta.');
    });
  }

  function pinta(r) {
    $('ruta-res').hidden = false;
    $('ruta-nom').textContent = r.nom || 'La teva ruta';
    // Mapa: ruta pintada per trams segons la neu
    capaRuta.clearLayers();
    var m = r.m, ini = 0;
    for (var i = 1; i <= m.length; i++) {
      if (i === m.length || m[i].neu !== m[ini].neu) {
        var tram = m.slice(ini, Math.min(i + 1, m.length)).map(function (p) { return [p.lat, p.lon]; });
        L.polyline(tram, { color: '#fff', weight: 8, opacity: 0.9 }).addTo(capaRuta);
        L.polyline(tram, { color: COLORS[m[ini].neu], weight: 5 }).bindTooltip(NOMS[m[ini].neu]).addTo(capaRuta);
        ini = i;
      }
    }
    r.trams.forEach(function (t, k) {
      L.circleMarker([t.ini.lat, t.ini.lon], { radius: 9, color: '#fff', weight: 2, fillColor: t.ambNeu ? '#e11d48' : '#f59e0b', fillOpacity: 1 })
        .bindTooltip('Tram ' + (k + 1) + ': ' + Math.round(t.pmax) + '° · ' + t.or.join('/'), { permanent: false }).addTo(capaRuta);
    });
    L.circleMarker([m[0].lat, m[0].lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).bindTooltip('Inici').addTo(capaRuta);
    L.circleMarker([m[m.length - 1].lat, m[m.length - 1].lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#0f172a', fillOpacity: 1 }).bindTooltip('Final').addTo(capaRuta);
    if (r.calca) {
      L.marker([r.calca.lat, r.calca.lon], { icon: L.divIcon({ className: 'ruta-calca', html: '<span>⛷</span>', iconSize: [28, 28] }) })
        .bindTooltip('Aquí comença la neu continuada (' + nf(r.calca.alt) + ' m)').addTo(capaRuta);
    }
    mapa.fitBounds(L.latLngBounds(m.map(function (p) { return [p.lat, p.lon]; })).pad(0.15));
    if (capaPend) { mapa.capes.removeLayer(capaPend); mapa.removeLayer(capaPend); capaPend = null; }
    capaPendents(m).then(function (c) { capaPend = c.addTo(mapa); mapa.capes.addOverlay(capaPend, 'Pendents de 30° o més'); });

    // Xifres
    var neuKm = r.neu + r.clapes / 2, mesurat = r.dist - r.fora - r.nuvol;
    $('ruta-dist').textContent = km(r.dist) + ' km';
    $('ruta-dist-d').textContent = '+' + nf(Math.round(r.puja / 10) * 10) + ' m / −' + nf(Math.round(r.baixa / 10) * 10) + ' m · de ' + nf(r.min) + ' a ' + nf(r.max) + ' m';
    $('ruta-neu').textContent = km(neuKm) + ' km';
    $('ruta-neu-d').textContent = mesurat > 0 ? Math.round(100 * (r.neu + r.clapes / 2) / mesurat) + ' % del recorregut amb dades' +
      (r.nuvol > 0 ? ' · ' + km(r.nuvol) + ' km sota núvols' : '') : 'Sense dades de neu per a aquesta ruta';
    if (r.calca) {
      $('ruta-calca').textContent = nf(Math.round(r.calca.alt / 10) * 10) + ' m';
      $('ruta-calca-d').textContent = 'Al km ' + km(r.calca.d) + ': a partir d\'aquí la neu és continuada';
    } else {
      $('ruta-calca').textContent = '–';
      $('ruta-calca-d').textContent = neuKm > 0 ? 'La neu no és continuada en cap tram llarg' : 'No hi ha neu a la ruta';
    }
    $('ruta-dret').textContent = km(r.dret) + ' km';
    $('ruta-dret-d').textContent = r.dret > 0 ? 'per terreny de 30° o més (o a tocar)' + (r.dretNeu > 0 ? ', ' + km(r.dretNeu) + ' km amb neu' : '') : 'La ruta no passa per pendents de 30° o més';

    pintaPerfil(r);
    pintaTrams(r);
    pintaBpa(r);
  }

  function pintaPerfil(r) {
    if (typeof Chart === 'undefined') { return; }
    var f = fosc(), c = f ? '#9aabc2' : '#5b6475', gr = f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)';
    var dades = r.m.map(function (p) { return { x: p.d / 1000, y: p.alt == null ? null : Math.round(p.alt) }; });
    var maxY = Math.ceil((r.max + 100) / 100) * 100, minY = Math.max(0, Math.floor((r.min - 100) / 100) * 100);
    var franges = r.m.map(function (p) { return { x: p.d / 1000, y: p.pmax >= 30 ? maxY : null }; });
    if (grafic) { grafic.destroy(); }
    grafic = new Chart($('ruta-perfil'), {
      type: 'line',
      data: { datasets: [
        { label: 'Altitud', data: dades, borderWidth: 3, pointRadius: 0, tension: 0.2, fill: { target: 'origin' },
          segment: { borderColor: function (ctx) { return COLORS[r.m[ctx.p1DataIndex].neu]; } },
          borderColor: COLORS.neu, backgroundColor: f ? 'rgba(77,163,255,.10)' : 'rgba(31,111,235,.08)', order: 1 },
        { label: 'Pendent de 30° o més', data: franges, type: 'bar', backgroundColor: 'rgba(225,40,40,.16)', borderWidth: 0, barPercentage: 1, categoryPercentage: 1, order: 2 }
      ] },
      options: {
        maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false },
          tooltip: { filter: function (it) { return it.datasetIndex === 0; },
            callbacks: { title: function (it) { return 'Km ' + nf(it[0].parsed.x, 2); },
              label: function (it) {
                var p = r.m[it.dataIndex];
                return [nf(it.parsed.y) + ' m · ' + NOMS[p.neu], 'Pendent: ' + (p.pend == null ? '–' : Math.round(p.pend) + '° ' + (sectorDe(p.or) || '')) + (p.pmax >= 30 ? ' · fins a ' + Math.round(p.pmax) + '° a tocar' : '')];
              } } } },
        scales: {
          x: { type: 'linear', min: 0, max: r.dist / 1000, title: { display: true, text: 'km', color: c }, ticks: { color: c }, grid: { color: gr } },
          y: { min: minY, max: maxY, title: { display: true, text: 'm', color: c }, ticks: { color: c, callback: function (v) { return nf(v); } }, grid: { color: gr } }
        }
      }
    });
  }

  function pintaTrams(r) {
    var el = $('ruta-trams');
    if (!r.trams.length) { el.innerHTML = '<p class="ruta-ok">✓ La ruta no passa per vessants de 30° o més, on es desencadenen la majoria d\'allaus.</p>'; return; }
    el.innerHTML = '<h4>Trams per terreny d\'allaus (30° o més)</h4><ol>' + r.trams.map(function (t) {
      var alt = t.altMin == null ? '' : nf(Math.round(t.altMin / 10) * 10) + (t.altMax - t.altMin > 20 ? '–' + nf(Math.round(t.altMax / 10) * 10) : '') + ' m';
      return '<li class="' + (t.ambNeu ? 'amb-neu' : '') + '"><b>Km ' + km(t.ini.d) + (t.fi.d - t.ini.d > 50 ? '–' + km(t.fi.d) : '') + '</b> · <span>' + alt +
        '</span> · <span>fins a ' + Math.round(t.pmax) + '°</span> · <span>vessant</span> ' + (t.or.length ? t.or.map(function (o) { return '<span>' + o + '</span>'; }).join(', ') : '–') +
        ' · <span class="ruta-et">' + (t.ambNeu ? 'amb neu' : 'sense neu ara') + '</span></li>';
    }).join('') + '</ol><p class="peu">Es compta el pendent de la ruta i el dels 60 m del voltant: una allau pot venir del vessant de sobre. El relleu és de 30 m: les canals estretes i les cornises no hi surten.</p>';
  }

  function pintaBpa(r) {
    var el = $('ruta-bpa');
    if (!r.zones.length) { el.innerHTML = ''; return; }
    (bpa || (bpa = json(BPA_API + new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) + ';1').catch(function () { return []; }))).then(function (b) {
      var perClau = {};
      (b || []).forEach(function (z) { perClau[norm(z.nom_zona).slice(0, 8)] = z; });
      el.innerHTML = r.zones.map(function (nom) {
        var z = perClau[norm(nom).slice(0, 8)], g = z ? Number(z.grau_perill_primari) || 0 : 0;
        var probs = z ? (z.problems || []).map(function (p) { return esc(p.tipus_situacio); }).join(', ') : '';
        return '<div class="ruta-bpa-z"><span class="num" style="background:' + (g ? GRAUS[g][1] : '#cfd6e0') + ';color:' + (g === 5 ? '#fff' : '#111') + '">' + (g || '–') + '</span>' +
          '<span><b>' + esc(nom) + '</b><br><span>' + (g ? 'Perill ' + GRAUS[g][0].toLowerCase() : (b && b.length ? 'Sense grau' : 'No s\'ha pogut carregar el butlletí')) + '</span>' + (probs ? ' · <span>' + probs + '</span>' : '') + '</span></div>';
      }).join('') + '<p class="peu">Perill d\'allaus d\'avui a les zones per on passa la ruta, segons el butlletí de l\'ICGC.</p><p class="peu"><a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">Butlletí complet a bpa.icgc.cat →</a></p>';
    });
  }

  // =================== CONTROLS ===================
  function llegeixFitxer(f) {
    if (!f) { return; }
    var rd = new FileReader();
    rd.onload = function () {
      try { var g = llegeixGpx(String(rd.result)); processa(g.nom || f.name.replace(/\.[^.]+$/, ''), g.punts); }
      catch (e) { estat(e.message); }
    };
    rd.readAsText(f);
  }
  function init() {
    Promise.all([
      json('dades/relleu/index.json'),
      json('dades/actual.json').catch(function () { return null; }),
      json('dades/zones.geojson').catch(function () { return null; })
    ]).then(function (r) {
      R.idx = r[0]; actual = r[1]; zones = r[2];
      return carregaNeu(actual);
    }).then(function () {
      creaMapa();
      $('ruta-fitxer').addEventListener('change', function () { llegeixFitxer(this.files[0]); this.value = ''; });
      var zona = $('ruta-deixa');
      ['dragenter', 'dragover'].forEach(function (ev) { zona.addEventListener(ev, function (e) { e.preventDefault(); zona.classList.add('sobre'); }); });
      ['dragleave', 'drop'].forEach(function (ev) { zona.addEventListener(ev, function () { zona.classList.remove('sobre'); }); });
      zona.addEventListener('drop', function (e) { e.preventDefault(); llegeixFitxer(e.dataTransfer.files[0]); });
      $('ruta-dibuixa').addEventListener('click', function () { modeDibuix(!dibuix.actiu); if (dibuix.actiu) { $('ruta-mapa').scrollIntoView({ behavior: 'smooth', block: 'center' }); } });
      $('ruta-desfes').addEventListener('click', function () { dibuix.punts.pop(); pintaDibuix(); });
      $('ruta-calcula').addEventListener('click', function () { if (dibuix.punts.length > 1) { processa('Ruta dibuixada', dibuix.punts.slice()); } });
      $('ruta-exemple').addEventListener('click', function () {
        fetch('dades/relleu/exemple-nuria-puigmal.gpx').then(function (r) { return r.text(); }).then(function (t) { var g = llegeixGpx(t); processa(g.nom, g.punts); });
      });
      new MutationObserver(function () { if (ruta) { pintaPerfil(ruta); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
      $('ruta-carrega').hidden = true;
    }).catch(function (e) {
      if (window.console) { console.warn('ruta', e); }
      $('ruta-carrega').textContent = 'No s\'ha pogut carregar el relleu.';
    });
  }

  quanEsVegi('ruta', init);
})();
