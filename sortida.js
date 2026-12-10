// Mode sortida sense cobertura.
// 1) A muntanya.html: «Desa per anar sense cobertura» a la fitxa d'un lloc i a «Planifica la sortida».
//    Es desa una còpia de les dades (localStorage 'sortides') i es baixen a la memòria cau 'sortides'
//    la pàgina sortida.html, els seus fitxers, el relleu de 30 m, la capa de neu i el mapa topogràfic
//    de l'ICGC (z 11-15) de la zona. El service worker (sw.js) els serveix quan no hi ha xarxa.
// 2) A sortida.html: la llista de sortides desades i, per a cadascuna, el mapa, les xifres del dia que
//    es va desar i «On sóc» amb el GPS del mòbil (funciona sense cobertura).
(function () {
  'use strict';
  var CLAU = 'sortides', CAU = 'sortides', MAX = 8;
  var TOPO = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/topografic/MON3857NW/{z}/{x}/{y}.png';
  var ATR_ICGC = '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>';
  var ZMIN = 11, ZMAX = 15, MAX_TESSEL = 900;
  var COLORS = { neu: '#1f6feb', clapes: '#7fb5ff', sense: '#b08560', nuvol: '#e0b84a', fora: '#8a94a6' };
  var NOMS = { neu: 'neu', clapes: 'clapes de neu', sense: 'sense neu', nuvol: 'núvol (no se sap)', fora: 'fora de l\'àrea' };
  var CODI = ['neu', 'clapes', 'sense', 'nuvol', 'fora'];
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(x, d) { return Number(x).toLocaleString('ca-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function km(m) { return m >= 10000 ? nf(m / 1000, 1) : nf(m / 1000, 2).replace(/0$/, ''); }
  function dataCat(iso) { var p = String(iso).slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1]; }
  function dataHora(iso) {
    var d = new Date(iso);
    return d.getDate() + ' ' + MESOS[d.getMonth()] + ' a les ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function dist(a, b) {
    var r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r;
    return Math.sqrt(x * x + y * y) * 6371000;
  }
  function llegeix() { try { return JSON.parse(localStorage.getItem(CLAU)) || []; } catch (e) { return []; } }
  function escriu(l) { localStorage.setItem(CLAU, JSON.stringify(l)); }
  function abs(u) { return new URL(u, document.baseURI).href; }
  function senseIds(h) { return String(h || '').replace(/\s(id|aria-labelledby|for)="[^"]*"/g, ''); }

  // =================== QUÈ CAL BAIXAR ===================
  function tessel(lat, lon, z) {
    var n = Math.pow(2, z), r = lat * Math.PI / 180;
    return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
  }
  function tesselles(b) {   // b = [[sud, oest], [nord, est]]
    var out = [];
    for (var z = ZMIN; z <= ZMAX; z++) {
      var a = tessel(b[1][0], b[0][1], z), c = tessel(b[0][0], b[1][1], z), capa = [];
      for (var x = a[0]; x <= c[0]; x++) { for (var y = a[1]; y <= c[1]; y++) { capa.push(TOPO.replace('{z}', z).replace('{x}', x).replace('{y}', y)); } }
      if (out.length + capa.length > MAX_TESSEL) { break; }   // ruta molt llarga: sense el nivell més detallat
      out = out.concat(capa);
    }
    return out;
  }
  function amplia(b, m) {   // marge en metres
    var dl = m / 111320, dn = m / (111320 * Math.cos((b[0][0] + b[1][0]) / 2 * Math.PI / 180));
    return [[b[0][0] - dl, b[0][1] - dn], [b[1][0] + dl, b[1][1] + dn]];
  }
  function talla(a, b) { return !(a[1][0] < b[0][0] || a[0][0] > b[1][0] || a[1][1] < b[0][1] || a[0][1] > b[1][1]); }

  function recursos(e) {
    var b = e.bbox, urls = [], v = '?v=' + encodeURIComponent(e.mapa ? e.mapa.data : '');
    var pagina = (document.documentElement.lang && document.documentElement.lang !== 'ca' ? document.documentElement.lang + '/' : '') + 'sortida.html';
    urls.push(abs(pagina), abs('dades/actual.json'), abs('dades/zones.geojson'), abs('dades/relleu/index.json'));
    if (e.mapa && e.mapa.capes) {
      urls.push(abs(e.mapa.capes.neu + v));
      (e.mapa.capes.neu_parts || []).forEach(function (p) { if (talla(p.limits, b)) { urls.push(abs(p.fitxer + v)); } });
    }
    return Promise.all([
      fetch('dades/relleu/index.json').then(function (r) { return r.json(); }).catch(function () { return null; }),
      fetch(pagina).then(function (r) { return r.text(); }).catch(function () { return ''; })
    ]).then(function (r) {
      var idx = r[0];
      if (idx) {
        var P = idx.peca;
        var x0 = Math.floor((b[0][1] - idx.oest) / idx.pas_lon / P), x1 = Math.floor((b[1][1] - idx.oest) / idx.pas_lon / P);
        var y0 = Math.floor((idx.nord - b[1][0]) / idx.pas_lat / P), y1 = Math.floor((idx.nord - b[0][0]) / idx.pas_lat / P);
        for (var y = y0; y <= y1; y++) { for (var x = x0; x <= x1; x++) { if (idx.peces.indexOf(y + '_' + x) >= 0) { urls.push(abs('dades/relleu/r_' + y + '_' + x + '.webp')); } } }
      }
      // Tot el que carrega sortida.html (CSS, scripts, icones, traduccions)
      if (r[1]) {
        var doc = new DOMParser().parseFromString(r[1], 'text/html'), base = new URL(pagina, document.baseURI).href;
        var bel = doc.querySelector('base[href]'); if (bel) { base = new URL(bel.getAttribute('href'), base).href; }
        doc.querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="icon"][href], link[rel="manifest"][href]').forEach(function (el) {
          var u = new URL(el.getAttribute('src') || el.getAttribute('href'), base);
          if (u.origin === location.origin) { urls.push(u.href); }
        });
      }
      urls = urls.concat(tesselles(amplia(b, 1500)));
      return urls.filter(function (u, i) { return urls.indexOf(u) === i; });
    });
  }

  function baixa(urls, progres) {
    if (!('caches' in window)) { return Promise.reject(new Error('caches')); }
    return caches.open(CAU).then(function (c) {
      var i = 0, fets = 0, errors = 0;
      function una() {
        if (i >= urls.length) { return Promise.resolve(); }
        var u = urls[i++];
        return c.match(u).then(function (ja) {
          if (ja) { return; }
          var ext = u.indexOf(location.origin) !== 0;
          return fetch(u, { mode: ext ? 'cors' : 'same-origin', cache: 'no-cache' })
            .catch(function () { return ext ? fetch(u, { mode: 'no-cors' }) : null; })
            .then(function (r) { if (r && (r.ok || r.type === 'opaque')) { return c.put(u, r); } errors++; });
        }).catch(function () { errors++; }).then(function () { fets++; if (progres) { progres(fets, urls.length); } return una(); });
      }
      return Promise.all([una(), una(), una(), una(), una(), una()]).then(function () { return errors; });
    });
  }

  // Esborra de la memòria cau el que ja no fa servir cap sortida
  function neteja(llista) {
    if (!('caches' in window)) { return Promise.resolve(); }
    var calen = {};
    llista.forEach(function (e) { (e.urls || []).forEach(function (u) { calen[u] = 1; }); });
    return caches.open(CAU).then(function (c) {
      return c.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return !calen[k.url]; }).map(function (k) { return c.delete(k); })); });
    });
  }

  function desa(e, boto) {
    var text = boto.textContent;
    boto.disabled = true;
    boto.textContent = 'Preparant…';
    e.id = e.id || (e.tipus + '-' + Date.now().toString(36));
    e.desat = new Date().toISOString();
    if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }
    return recursos(e).then(function (urls) {
      e.urls = urls;
      return baixa(urls, function (f, t) { boto.textContent = 'Desant el mapa… ' + Math.round(100 * f / t) + ' %'; });
    }).then(function (errors) {
      var l = llegeix().filter(function (x) { return !(x.tipus === e.tipus && x.nom === e.nom); });
      l.unshift(e);
      var fora = l.slice(MAX);
      l = l.slice(0, MAX);
      try { escriu(l); } catch (err) { throw new Error('espai'); }
      if (fora.length) { neteja(l); }
      boto.textContent = '✓ Desada';
      avis(boto, errors);
    }).catch(function (err) {
      boto.textContent = text;
      boto.disabled = false;
      avis(boto, -1, err && err.message);
    });
  }
  function avis(boto, errors, motiu) {
    var p = boto.parentNode.parentNode.querySelector('.sortida-avis') || document.createElement('p');
    p.className = 'sortida-avis';
    if (errors < 0) {
      p.innerHTML = motiu === 'espai' ? '<span>No hi ha prou espai per desar-la. Esborra alguna sortida antiga a</span> <a href="sortida.html">Les meves sortides</a>.'
        : '<span>No s\'ha pogut desar. Torna-ho a provar amb connexió.</span>';
    } else {
      p.innerHTML = '<span>Desada. Per veure-la sense cobertura, ves a</span> <a href="sortida.html">Les meves sortides</a>.' +
        (errors > 0 ? ' <span>Alguns trossos del mapa no s\'han pogut baixar.</span>' : '');
    }
    boto.parentNode.parentNode.insertBefore(p, boto.parentNode.nextSibling);
  }

  // =================== A MUNTANYA: BOTONS PER DESAR ===================
  function xifres(sel) {
    return Array.prototype.map.call(document.querySelectorAll(sel + ' .xifra'), function (x) {
      function t(c) { var e = x.querySelector(c); return e ? e.textContent.trim() : ''; }
      return [t('.etiqueta'), t('.valor'), t('.detall')];
    });
  }
  function mapaActual() { return window.actualMuntanya && window.actualMuntanya() && window.actualMuntanya().mapa; }
  function botoDesa(despres, id, fn) {
    var ref = document.querySelector(despres); if (!ref || $(id)) { return; }
    var d = document.createElement('div');
    d.className = 'sortida-desa';
    d.innerHTML = '<button type="button" class="m-comparteix sortida-boto" id="' + id + '">📥 Desa per anar sense cobertura</button>' +
      '<a class="sortida-llista" href="sortida.html">Les meves sortides →</a>';
    ref.parentNode.insertBefore(d, ref.nextSibling);
    $(id).addEventListener('click', function () { fn(this); });
  }
  function desaLloc(boto) {
    var ll = window.llocMuntanya && window.llocMuntanya(); if (!ll) { return; }
    var b = amplia([[ll.lat, ll.lon], [ll.lat, ll.lon]], 2500);
    desa({
      tipus: 'lloc', nom: ll.tipus === 'punt' ? $('f-nom').textContent : ll.nom, lat: ll.lat, lon: ll.lon, alt: ll.alt, bbox: b,
      mapa: mapaActual(), sub: $('f-sub').textContent, pct: $('f-pct').textContent, frase: $('f-frase').textContent,
      explica: $('f-explica').textContent, xifres: xifres('#fitxa'),
      bpa: senseIds($('f-bpa') && $('f-bpa').innerHTML), previsio: senseIds($('p-dies') && $('p-dies').innerHTML)
    }, boto);
  }
  function desaRuta(boto) {
    var r = window.rutaMuntanya && window.rutaMuntanya(); if (!r || !r.m || !r.m.length) { return; }
    var lats = r.m.map(function (p) { return p.lat; }), lons = r.m.map(function (p) { return p.lon; });
    var b = [[Math.min.apply(null, lats), Math.min.apply(null, lons)], [Math.max.apply(null, lats), Math.max.apply(null, lons)]];
    desa({
      tipus: 'ruta', nom: r.nom || 'La teva ruta', bbox: amplia(b, 300), mapa: mapaActual(),
      punts: r.m.map(function (p) {
        return [Math.round(p.lat * 1e5) / 1e5, Math.round(p.lon * 1e5) / 1e5, p.alt == null ? null : Math.round(p.alt), Math.max(0, CODI.indexOf(p.neu)), Math.round(p.pmax || 0), Math.round(p.d)];
      }),
      calca: r.calca ? [r.calca.lat, r.calca.lon, Math.round(r.calca.alt)] : null,
      trams: (r.trams || []).map(function (t) { return [t.ini.lat, t.ini.lon, Math.round(t.pmax), t.ambNeu ? 1 : 0]; }),
      xifres: xifres('#ruta-res'), tramsHtml: senseIds($('ruta-trams').innerHTML), bpa: senseIds($('ruta-bpa').innerHTML)
    }, boto);
  }
  function iniciMuntanya() {
    if (!$('fitxa') || !('caches' in window)) { return; }
    botoDesa('#fitxa > .m-cap', 'f-desa', desaLloc);
    var res = $('ruta-res');
    if (res) {
      botoDesa('#ruta-nom', 'ruta-desa', desaRuta);
      // Ruta nova: el botó torna a estar disponible
      new MutationObserver(function () {
        var b = $('ruta-desa'); if (b && b.disabled) { b.disabled = false; b.textContent = '📥 Desa per anar sense cobertura'; var a = res.querySelector('.sortida-avis'); if (a) { a.remove(); } }
      }).observe($('ruta-nom'), { childList: true, characterData: true, subtree: true });
    }
    new MutationObserver(function () {
      var b = $('f-desa'); if (b && b.disabled) { b.disabled = false; b.textContent = '📥 Desa per anar sense cobertura'; var a = $('fitxa').querySelector('.sortida-avis'); if (a) { a.remove(); } }
    }).observe($('f-nom'), { childList: true, characterData: true, subtree: true });
  }

  // =================== SORTIDA.HTML: EL VISOR ===================
  var V = { mapa: null, capa: null, e: null, gps: null, jo: null, cercle: null };
  function llista() {
    var l = llegeix(), el = $('s-llista');
    $('s-buit').hidden = l.length > 0;
    el.innerHTML = l.map(function (e) {
      var det = e.tipus === 'ruta' && e.punts && e.punts.length ? km(e.punts[e.punts.length - 1][5]) + ' km' : (e.alt != null ? nf(e.alt) + ' m' : '');
      return '<li><button type="button" class="s-obre" data-id="' + esc(e.id) + '"><span class="s-ic" aria-hidden="true">' + (e.tipus === 'ruta' ? '🥾' : '⛰') + '</span>' +
        '<span><b>' + esc(e.nom) + '</b><small><span>' + (e.tipus === 'ruta' ? 'Ruta' : 'Lloc') + '</span> · ' + det + ' · <span>desada el ' + dataHora(e.desat) + '</span></small></span></button>' +
        '<button type="button" class="s-esborra" data-id="' + esc(e.id) + '" aria-label="Esborra">✕</button></li>';
    }).join('');
    el.querySelectorAll('.s-obre').forEach(function (b) { b.addEventListener('click', function () { obre(b.getAttribute('data-id')); }); });
    el.querySelectorAll('.s-esborra').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-id'), resta = llegeix().filter(function (x) { return x.id !== id; });
        escriu(resta); neteja(resta); llista();
        if (V.e && V.e.id === id) { $('s-detall').hidden = true; V.e = null; history.replaceState(null, '', location.pathname); }
      });
    });
  }

  function obre(id) {
    var e = llegeix().filter(function (x) { return x.id === id; })[0]; if (!e) { return; }
    V.e = e;
    history.replaceState(null, '', '#' + id);
    $('s-detall').hidden = false;
    $('s-nom').textContent = e.nom;
    $('s-meta').innerHTML = '<span>' + (e.tipus === 'ruta' ? 'Ruta' : 'Lloc') + '</span> · <span>desada el ' + dataHora(e.desat) + '</span>' +
      (e.mapa ? ' · <span>neu de la imatge Sentinel-2 del ' + dataCat(e.mapa.data) + '</span>' : '');
    // Xifres desades
    var h = '';
    if (e.tipus === 'lloc') {
      h += '<p class="s-sub">' + esc(e.sub) + '</p><div class="s-veredicte"><b>' + esc(e.pct) + '</b><div><p class="m-frase">' + esc(e.frase) + '</p><p class="m-explica">' + esc(e.explica) + '</p></div></div>';
    }
    h += '<div class="estat">' + (e.xifres || []).map(function (x) {
      return '<div class="xifra"><span class="etiqueta">' + esc(x[0]) + '</span><span class="valor">' + esc(x[1]) + '</span><span class="detall">' + esc(x[2]) + '</span></div>';
    }).join('') + '</div>';
    $('s-xifres').innerHTML = h;
    var ex = '';
    if (e.tramsHtml) { ex += '<div class="grafic">' + e.tramsHtml + '</div>'; }
    if (e.bpa) { ex += '<div class="grafic"><h3>' + (e.tipus === 'ruta' ? 'Perill d\'allaus a la ruta' : 'Allaus a la zona') + '</h3><div class="m-bpa ruta-bpa">' + e.bpa + '</div></div>'; }
    if (e.previsio) { ex += '<div class="grafic ample"><h3>Previsió</h3><div class="m-dies">' + e.previsio + '</div></div>'; }
    $('s-extra').innerHTML = ex;
    $('s-gps').textContent = '';
    pintaMapa(e);
    $('s-detall').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function pintaMapa(e) {
    if (!V.mapa) {
      V.mapa = L.map('s-mapa', { zoomSnap: 0.5, minZoom: ZMIN - 1, maxZoom: 17 });
      L.tileLayer(TOPO, { maxNativeZoom: ZMAX, maxZoom: 17, attribution: ATR_ICGC }).addTo(V.mapa);
      L.control.scale({ imperial: false }).addTo(V.mapa);
      if (window.Punt) { window.Punt.activa(V.mapa, { fitxa: false }); }
    }
    if (V.capa) { V.mapa.removeLayer(V.capa); }
    V.capa = L.featureGroup().addTo(V.mapa);
    if (e.mapa && e.mapa.capes && window.capaNeu) {
      window.capaNeu(e.mapa, { opacity: 0.55, className: 'capa-neu', attribution: 'Neu: Sentinel-2 © Copernicus' }).addTo(V.capa);
    }
    if (e.tipus === 'ruta') {
      var m = e.punts, ini = 0;
      for (var i = 1; i <= m.length; i++) {
        if (i === m.length || m[i][3] !== m[ini][3]) {
          var tram = m.slice(ini, Math.min(i + 1, m.length)).map(function (p) { return [p[0], p[1]]; });
          L.polyline(tram, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(V.capa);
          L.polyline(tram, { color: COLORS[CODI[m[ini][3]]], weight: 5, interactive: false }).addTo(V.capa);
          ini = i;
        }
      }
      (e.trams || []).forEach(function (t, k) {
        L.circleMarker([t[0], t[1]], { radius: 9, color: '#fff', weight: 2, fillColor: t[3] ? '#e11d48' : '#f59e0b', fillOpacity: 1 })
          .bindTooltip('Tram ' + (k + 1) + ': ' + t[2] + '°').addTo(V.capa);
      });
      L.circleMarker([m[0][0], m[0][1]], { radius: 6, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).bindTooltip('Inici').addTo(V.capa);
      L.circleMarker([m[m.length - 1][0], m[m.length - 1][1]], { radius: 6, color: '#fff', weight: 2, fillColor: '#0f172a', fillOpacity: 1 }).bindTooltip('Final').addTo(V.capa);
      if (e.calca) {
        L.marker([e.calca[0], e.calca[1]], { icon: L.divIcon({ className: 'ruta-calca', html: '<span>⛷</span>', iconSize: [28, 28] }) })
          .bindTooltip('Aquí comença la neu continuada (' + nf(e.calca[2]) + ' m)').addTo(V.capa);
      }
      V.mapa.fitBounds(L.latLngBounds(m.map(function (p) { return [p[0], p[1]]; })).pad(0.1));
    } else {
      L.circleMarker([e.lat, e.lon], { radius: 8, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1 }).bindTooltip(esc(e.nom)).addTo(V.capa);
      V.mapa.setView([e.lat, e.lon], 14);
    }
    setTimeout(function () { V.mapa.invalidateSize(); }, 50);
  }

  // On sóc: GPS del mòbil (no necessita cobertura) + relleu i neu desats
  function onSoc() {
    var b = $('s-onsoc');
    if (V.gps != null) {
      navigator.geolocation.clearWatch(V.gps); V.gps = null;
      b.textContent = '📍 On sóc'; b.setAttribute('aria-pressed', 'false');
      return;
    }
    if (!navigator.geolocation) { $('s-gps').textContent = 'Aquest dispositiu no té GPS.'; return; }
    b.textContent = '📍 Deixa de seguir-me'; b.setAttribute('aria-pressed', 'true');
    $('s-gps').textContent = 'Buscant el senyal del GPS…';
    var primer = true;
    V.gps = navigator.geolocation.watchPosition(function (pos) {
      var c = pos.coords, ll = [c.latitude, c.longitude];
      if (!V.jo) {
        V.cercle = L.circle(ll, { radius: c.accuracy, color: '#2563eb', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(V.mapa);
        V.jo = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).addTo(V.mapa);
      } else { V.jo.setLatLng(ll); V.cercle.setLatLng(ll).setRadius(c.accuracy); }
      if (primer) { V.mapa.setView(ll, Math.max(V.mapa.getZoom(), 14)); primer = false; }
      infoJo(c);
    }, function (err) {
      $('s-gps').textContent = err.code === 1 ? 'Cal donar permís d\'ubicació al navegador.' : 'No s\'ha pogut obtenir la posició. Prova-ho a cel obert.';
      navigator.geolocation.clearWatch(V.gps); V.gps = null;
      b.textContent = '📍 On sóc'; b.setAttribute('aria-pressed', 'false');
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }
  function infoJo(c) {
    var e = V.e, ll = [c.latitude, c.longitude];
    var parts = ['<b>' + (c.altitude != null ? nf(c.altitude) + ' m (GPS)' : 'Posició GPS') + '</b>'], ruta = '';
    if (e && e.tipus === 'ruta') {
      var m = e.punts, mi = 0, dm = Infinity;
      m.forEach(function (p, i) { var d = dist(ll, p); if (d < dm) { dm = d; mi = i; } });
      var maxA = -Infinity, puja = 0;
      for (var i = mi + 1; i < m.length; i++) { if (m[i][2] != null && m[i - 1][2] != null && m[i][2] > m[i - 1][2]) { puja += m[i][2] - m[i - 1][2]; } if (m[i][2] > maxA) { maxA = m[i][2]; } }
      ruta = dm > 150 ? '<p class="s-fora">⚠ <span>Ets a ' + nf(Math.round(dm / 10) * 10) + ' m de la ruta</span></p>'
        : '<p><span>Km ' + km(m[mi][5]) + ' de ' + km(m[m.length - 1][5]) + '</span> · <span>falten ' + km(m[m.length - 1][5] - m[mi][5]) + ' km i +' + nf(Math.round(puja / 10) * 10) + ' m de pujada</span></p>';
      var seg = null;
      for (var k = mi; k < m.length; k++) { if (m[k][4] >= 30) { seg = m[k]; break; } }
      if (seg && dm <= 150) {
        ruta += '<p class="s-dret">⚠ <span>' + (seg[5] - m[mi][5] < 50 ? 'Ara passes per terreny de 30° o més (fins a ' + seg[4] + '°)'
          : 'Pròxim tram de 30° o més d\'aquí a ' + km(seg[5] - m[mi][5]) + ' km (fins a ' + seg[4] + '°)') + '</span></p>';
      }
    }
    var acc = '<small>± ' + nf(c.accuracy) + ' m</small>';
    $('s-gps').innerHTML = '<p>' + parts.join('') + ' ' + acc + '</p>' + ruta + '<p class="s-relleu" id="s-relleu"></p>';
    if (window.Punt) {
      window.Punt.info(ll[0], ll[1]).then(function (o) {
        var el = $('s-relleu'); if (!el) { return; }
        var t = [];
        if (o.alt != null) { t.push('<span>Relleu: ' + nf(o.alt) + ' m</span>'); }
        if (o.pend != null) { t.push('<span>pendent ' + nf(o.pend) + '°</span>' + (o.or ? ' <span>' + o.or + '</span>' : '')); }
        if (o.neu) { t.push('<span>' + { neu: '❄ neu', clapes: 'clapes de neu', sense: 'sense neu', nuvol: 'núvol' }[o.neu] + '</span>'); }
        el.innerHTML = t.join(' · ') + (o.pmax >= 30 && ruta.indexOf('Ara passes') < 0 ? '<br><b class="s-dret">⚠ <span>Terreny de ' + nf(o.pmax) + '° a tocar: pot fer allaus</span></b>' : '');
      }).catch(function () {});
    }
  }

  function iniciVisor() {
    if (!$('s-llista')) { return; }
    $('s-onsoc').addEventListener('click', onSoc);
    var estat = function () { $('s-xarxa').textContent = navigator.onLine ? 'Amb connexió' : 'Sense connexió: fas servir les dades desades'; $('s-xarxa').classList.toggle('fora', !navigator.onLine); };
    window.addEventListener('online', estat); window.addEventListener('offline', estat); estat();
    if (!('caches' in window)) { $('s-nocau').hidden = false; }
    llista();
    var id = location.hash.slice(1);
    if (id && llegeix().some(function (x) { return x.id === id; })) { obre(id); }
  }

  window.Sortides = { llegeix: llegeix, desa: desa };
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', function () { iniciMuntanya(); iniciVisor(); }); }
  else { iniciMuntanya(); iniciVisor(); }
})();
