// Toca qualsevol cim: en tocar un punt dels mapes, l'altitud, el pendent, l'orientació i la neu d'avui.
// Tot al navegador, sense cap servei extern:
//   dades/relleu/index.json + r_FILA_COL.webp  relleu Copernicus GLO-30 (~30 m), altitud = R*256 + G
//   capa de neu del mapa (actual.json -> mapa.capes.neu_parts, 20 m, Web Mercator)
//   perfil del dia de la zona (actual.json -> zones[zona].perfil: % nevat per franja i orientació)
// Ús: Punt.activa(mapa)  ·  Punt.popup(mapa, latlng, opcions)  ·  Punt.info(lat, lon) -> Promise
(function () {
  'use strict';
  var ORIENT = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var EST = {
    neu: ['❄', 'Neu', 'p-neu'], clapes: ['◐', 'Clapes de neu', 'p-clapes'], sense: ['○', 'Sense neu', 'p-sense'],
    nuvol: ['☁', 'Núvol: avui no es veu', 'p-nuvol']
  };

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(x) { return Number(x).toLocaleString('ca-ES', { maximumFractionDigits: 0 }); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function dataCat(iso) { var p = String(iso).slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1]; }
  function carregaImatge(u) {
    return new Promise(function (ok, ko) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = ko; im.src = u; });
  }
  function pixelsDe(im) {
    var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    var cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
    return { w: c.width, h: c.height, d: cx.getImageData(0, 0, c.width, c.height).data };
  }
  var memo = {};
  function un(u) { return memo[u] || (memo[u] = json(u).catch(function () { delete memo[u]; return null; })); }

  // =================== RELLEU (peces de 512 x 512, ~30 m) ===================
  var R = { idx: null, peces: {}, pendents: {} };
  function peca(k) {
    if (R.peces[k] !== undefined) { return Promise.resolve(R.peces[k]); }
    if (R.pendents[k]) { return R.pendents[k]; }
    if (R.idx.peces.indexOf(k) < 0) { R.peces[k] = null; return Promise.resolve(null); }
    return (R.pendents[k] = carregaImatge('dades/relleu/r_' + k + '.webp').then(function (im) {
      var p = pixelsDe(im), alt = new Int16Array(p.w * p.h);
      for (var i = 0; i < alt.length; i++) { alt[i] = p.d[i * 4] * 256 + p.d[i * 4 + 1]; }
      return (R.peces[k] = { w: p.w, alt: alt });
    }, function () { delete R.pendents[k]; return null; }));
  }
  function altPix(x, y) {
    if (x < 0 || y < 0 || x >= R.idx.ample || y >= R.idx.alt) { return null; }
    var P = R.idx.peca, p = R.peces[Math.floor(y / P) + '_' + Math.floor(x / P)]; if (!p) { return null; }
    var v = p.alt[(y % P) * p.w + (x % P)];
    return v > 0 ? v : null;
  }
  function relleu(lat, lon) {
    return un('dades/relleu/index.json').then(function (idx) {
      if (!idx) { return null; }
      R.idx = idx;
      var x = (lon - idx.oest) / idx.pas_lon, y = (idx.nord - lat) / idx.pas_lat, P = idx.peca, cl = {};
      if (x < 2 || y < 2 || x >= idx.ample - 2 || y >= idx.alt - 2) { return null; }
      [-2, 2].forEach(function (dy) { [-2, 2].forEach(function (dx) { cl[Math.floor((y + dy) / P) + '_' + Math.floor((x + dx) / P)] = 1; }); });
      return Promise.all(Object.keys(cl).map(peca)).then(function () {
        // Altitud bilineal
        var xa = x - 0.5, ya = y - 0.5, x0 = Math.floor(xa), y0 = Math.floor(ya), fx = xa - x0, fy = ya - y0;
        var a = altPix(x0, y0), b = altPix(x0 + 1, y0), c = altPix(x0, y0 + 1), d = altPix(x0 + 1, y0 + 1);
        if (a == null) { return null; }
        var alt = (b == null || c == null || d == null) ? a : a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
        // Pendent i orientació (Horn) al píxel tocat
        var X = Math.floor(x), Y = Math.floor(y), z = [];
        for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { var v = altPix(X + i, Y + j); if (v == null) { return { alt: alt }; } z.push(v); } }
        var ddx = idx.pas_lon * 111320 * Math.cos(lat * Math.PI / 180), ddy = idx.pas_lat * 110574;
        var gx = ((z[2] + 2 * z[5] + z[8]) - (z[0] + 2 * z[3] + z[6])) / (8 * ddx);
        var gn = ((z[0] + 2 * z[1] + z[2]) - (z[6] + 2 * z[7] + z[8])) / (8 * ddy);
        // Pendent màxim a ±1 píxel (~30 m): una canal estreta no s'ha d'escapar
        var pmax = 0;
        for (j = -1; j <= 1; j++) {
          for (i = -1; i <= 1; i++) {
            var w = [];
            for (var q = -1; q <= 1; q++) { for (var r = -1; r <= 1; r++) { var u = altPix(X + i + r, Y + j + q); w.push(u); } }
            if (w.some(function (k) { return k == null; })) { continue; }
            var hx = ((w[2] + 2 * w[5] + w[8]) - (w[0] + 2 * w[3] + w[6])) / (8 * ddx), hn = ((w[0] + 2 * w[1] + w[2]) - (w[6] + 2 * w[7] + w[8])) / (8 * ddy);
            pmax = Math.max(pmax, Math.atan(Math.sqrt(hx * hx + hn * hn)) * 180 / Math.PI);
          }
        }
        return {
          alt: alt,
          pend: Math.atan(Math.sqrt(gx * gx + gn * gn)) * 180 / Math.PI,
          pmax: pmax,
          az: (Math.atan2(-gx, -gn) * 180 / Math.PI + 360) % 360
        };
      });
    });
  }

  // =================== NEU D'AVUI (capa del mapa) ===================
  var N = null;
  function mercY(lat) { var r = lat * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + r / 2)); }
  function neu(actual, lat, lon) {
    var m = actual && actual.mapa;
    if (!m || !m.capes) { return Promise.resolve(null); }
    if (!N) {
      var v = '?v=' + encodeURIComponent(m.data);
      var parts = (m.capes.neu_parts && m.capes.neu_parts.length) ? m.capes.neu_parts : [{ fitxer: m.capes.neu, limits: m.limits }];
      N = parts.map(function (p) { return { lim: p.limits, url: p.fitxer + v, px: null }; });
    }
    var q = N.filter(function (p) { var l = p.lim; return lat >= l[0][0] && lat <= l[1][0] && lon >= l[0][1] && lon <= l[1][1]; })[0];
    if (!q) { return Promise.resolve(null); }
    if (!q.px) { q.px = carregaImatge(q.url).then(pixelsDe, function () { q.px = null; return null; }); }
    return Promise.resolve(q.px).then(function (px) {
      if (!px) { return null; }
      q.px = px;
      var l = q.lim, x = (lon - l[0][1]) / (l[1][1] - l[0][1]) * px.w;
      var y = (mercY(l[1][0]) - mercY(lat)) / (mercY(l[1][0]) - mercY(l[0][0])) * px.h;
      var n = 0, cl = 0, nv = 0, tot = 0;
      for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
          var X = Math.floor(x) + i, Y = Math.floor(y) + j; if (X < 0 || Y < 0 || X >= px.w || Y >= px.h) { continue; }
          var k = (Y * px.w + X) * 4, r = px.d[k], g = px.d[k + 1], b = px.d[k + 2], a = px.d[k + 3];
          tot++;
          if (a > 40) {
            if (b > r + 40) { if (r < 100) { n++; } else { cl++; } }
            else if (r > 150 && g > 120 && b < 140) { nv++; }
          }
        }
      }
      if (!tot) { return null; }
      if (n / tot >= 0.45) { return 'neu'; }
      if ((n + cl) / tot >= 0.3) { return 'clapes'; }
      if (nv / tot >= 0.45) { return 'nuvol'; }
      return 'sense';
    });
  }

  // =================== ZONES ===================
  function dinsAnell(x, y, a) {
    var dins = false;
    for (var i = 0, j = a.length - 1; i < a.length; j = i++) {
      if (((a[i][1] > y) !== (a[j][1] > y)) && (x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0])) { dins = !dins; }
    }
    return dins;
  }
  function zonaDe(zones, lat, lon) {
    if (!zones) { return null; }
    for (var k = 0; k < zones.features.length; k++) {
      var f = zones.features[k], pols = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (var m = 0; m < pols.length; m++) { if (dinsAnell(lon, lat, pols[m][0])) { return f.properties.nom; } }
    }
    return null;
  }
  function pctFranja(actual, zona, alt, or4) {
    var z = actual && actual.zones && actual.zones[zona], p = z && z.perfil; if (!p || alt == null) { return null; }
    var i = Math.max(0, Math.min(p.franges.length - 1, Math.floor((alt - 1000) / 100)));
    var s = (or4 && p[or4]) || p.total;
    for (var k = i; k >= 0; k--) { if (s[k] != null) { return s[k]; } }
    return p.total[i];
  }

  // =================== API ===================
  function info(lat, lon) {
    return Promise.all([un('dades/actual.json'), un('dades/zones.geojson'), relleu(lat, lon)]).then(function (r) {
      var actual = r[0], rel = r[2];
      var o = { lat: lat, lon: lon, zona: zonaDe(r[1], lat, lon), data: actual && actual.mapa ? actual.mapa.data : actual && actual.data };
      if (rel) {
        o.alt = Math.round(rel.alt);
        if (rel.pend != null) {
          o.pend = rel.pend; o.pmax = rel.pmax; o.az = rel.az;
          o.or = rel.pend < 4 ? null : ORIENT[Math.round(rel.az / 45) % 8];
          o.or4 = rel.pend < 4 ? null : ['N', 'E', 'S', 'O'][Math.round(rel.az / 90) % 4];
        }
      }
      if (o.zona && o.alt != null) { o.pct = pctFranja(actual, o.zona, o.alt, o.or4); }
      return neu(actual, lat, lon).then(function (n) { o.neu = n; return o; });
    });
  }

  function html(o, op) {
    op = op || {};
    var t = '<div class="punt-pop">';
    if (o.alt != null) {
      t += '<div class="punt-alt"><b>' + nf(o.alt) + ' m</b></div>';
      if (o.pend != null) {
        t += '<div class="punt-rel">' + (o.or ? '<span>Pendent ' + nf(o.pend) + '°</span> · <span>Orientació</span> <span>' + o.or + '</span>' : '<span>Pla (pendent ' + nf(o.pend) + '°)</span>') + '</div>';
        if (o.pmax >= 30) { t += '<div class="punt-pend">⚠ <span>Terreny de ' + nf(o.pmax) + '° a tocar: pot fer allaus</span></div>'; }
      }
    } else {
      t += '<div class="punt-rel"><span>Fora del relleu d\'alta muntanya (sense altitud)</span></div>';
    }
    if (o.zona) { t += '<div class="punt-zona">' + esc(o.zona) + '</div>'; }
    if (o.neu) {
      var e = EST[o.neu];
      t += '<div class="punt-neu ' + e[2] + '"><span class="punt-ic" aria-hidden="true">' + e[0] + '</span> <span>' + e[1] + '</span> <small>(Sentinel-2, ' + dataCat(o.data) + ')</small></div>';
    } else if (o.data) {
      t += '<div class="punt-neu p-fora"><span>Fora del mapa de neu</span></div>';
    }
    if (o.pct != null) {
      t += '<div class="punt-pct"><span>A la zona, a aquesta altitud' + (o.or4 ? ' i orientació' : '') + ', hi ha neu al ' + nf(o.pct) + ' % del terreny</span></div>';
    }
    if (op.extra) { t += '<div class="punt-extra">' + op.extra + '</div>'; }
    var enllacos = [];
    if (o.alt != null) { enllacos.push('<button type="button" class="punt-3d">⛰ Mira-ho en 3D</button>'); }
    if (op.zonaBoto && o.zona) { enllacos.push('<button type="button" class="punt-zbtn">Fitxa de la zona →</button>'); }
    if (op.fitxa !== false) {
      enllacos.push('<a href="muntanya.html#punt=' + o.lat.toFixed(4) + ',' + o.lon.toFixed(4) + '">Fitxa completa del punt →</a>');
    }
    if (enllacos.length) { t += '<div class="punt-links">' + enllacos.join('') + '</div>'; }
    return t + '</div>';
  }

  function popup(mapa, ll, op) {
    op = op || {};
    var p = L.popup({ className: 'punt-popup', maxWidth: 270, autoPanPadding: [16, 16] }).setLatLng(ll)
      .setContent('<div class="punt-pop"><span class="punt-carrega">Calculant…</span></div>').openOn(mapa);
    info(ll.lat, ll.lng).then(function (o) {
      if (!mapa.hasLayer(p)) { return; }
      p.setContent(html(o, op));
      var b = p.getElement() && p.getElement().querySelector('.punt-zbtn');
      // Delegat al contenidor: el traductor (es/en) pot substituir el botó després de crear-lo
      var el = p.getElement();
      if (el && o.alt != null) {
        el.onclick = function (ev) { if (ev.target.closest && ev.target.closest('.punt-3d')) { obre3d(o.lat, o.lon); } };
      }
      if (b && op.zonaBoto) { b.addEventListener('click', function () { mapa.closePopup(p); op.zonaBoto(o.zona); }); }
      // Si el mapa encara s'estava movent (p. ex. s'apropa a la zona tocada), torna a encabir la fitxa quan pari
      mapa.once('moveend', function () { if (mapa.hasLayer(p)) { p.update(); } });
    }).catch(function () { if (mapa.hasLayer(p)) { p.setContent('<div class="punt-pop">No s\'ha pogut calcular</div>'); } });
    return p;
  }

  // Neu en 3D (vista3d.js + three.js): només es descarrega quan algú l'obre
  var carrega3d = null;
  function obre3d(lat, lon, op) {
    if (!carrega3d) {
      carrega3d = new Promise(function (ok, ko) {
        if (window.Vista3D) { ok(); return; }
        window.addEventListener('vista3d-llesta', function () { ok(); }, { once: true });
        var s = document.createElement('script'); s.type = 'module'; s.src = 'vista3d.js?v=1';
        s.onerror = function () { carrega3d = null; ko(); };
        document.head.appendChild(s);
      });
    }
    return carrega3d.then(function () { window.Vista3D.obre(lat, lon, op); }, function () {
      alert('No s\'ha pogut carregar la vista 3D. Comprova la connexió.');
    });
  }

  function activa(mapa, op) {
    mapa.on('click', function (e) {
      if (op && op.quan && !op.quan(e)) { return; }
      popup(mapa, e.latlng, op);
    });
  }

  window.Punt = { info: info, relleu: relleu, popup: popup, html: html, activa: activa, obre3d: obre3d };
})();
