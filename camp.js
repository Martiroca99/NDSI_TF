// Observacions de camp: la gent que és a la muntanya diu on comença la neu i en penja una foto.
// - S'envien com a issue del repositori amb la plantilla .github/ISSUE_TEMPLATE/observacio.yml (camps
//   omplerts per l'enllaç). Es moderen amb l'etiqueta «aprovada»; el workflow observacions.yml publica
//   les aprovades a dades/observacions.json i dades/observacions/ID(_p).webp (scripts/observacions.py).
// - Aquí: secció #camp de muntanya.html (mapa, llista, enviar), línia a la fitxa del lloc i capa al mapa
//   de la portada (ObsCamp.capa).
(function () {
  'use strict';
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var ICGC = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/';
  var ATR_ICGC = '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>';
  var RECENT = 7, A_PROP_KM = 5, A_PROP_DIES = 14;

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(x) { return Number(x).toLocaleString('ca-ES', { maximumFractionDigits: 0 }); }
  function dataCat(iso) { var p = iso.split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1]; }
  function dies(iso) { return Math.floor((Date.now() - new Date(iso + 'T12:00:00Z').getTime()) / 864e5); }
  function km(a, b, c, d) {
    var r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }
  var dadesP = null;
  function dades() {
    return dadesP || (dadesP = Promise.all([
      fetch('dades/observacions.json').then(function (r) { return r.json(); }).catch(function () { return { obs: [] }; }),
      fetch('dades/observacions-config.json').then(function (r) { return r.json(); }).catch(function () { return {}; })
    ]).then(function (r) { return { obs: r[0].obs || [], cfg: r[1] || {} }; }));
  }

  // Enllaç al formulari (issue nova amb la plantilla) amb els camps omplerts
  function enllac(cfg, v) {
    if (!cfg.repo) { return null; }
    v = v || {};
    var d = new Date(), q = ['template=' + encodeURIComponent(cfg.plantilla || 'observacio.yml'),
      'data=' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')];
    if (v.lloc) { q.push('title=' + encodeURIComponent('Observació: ' + v.lloc)); }
    ['lloc', 'lat', 'lon', 'cota'].forEach(function (k) { if (v[k] != null && v[k] !== '') { q.push(k + '=' + encodeURIComponent(v[k])); } });
    return 'https://github.com/' + cfg.repo + '/issues/new?' + q.join('&');
  }

  function foto(o, petita) { return 'dades/observacions/' + o.id + (petita ? '_p' : '') + '.webp'; }
  function fitxaHtml(o) {
    return (o.foto ? '<a href="' + foto(o) + '" target="_blank" rel="noopener"><img class="camp-foto" src="' + foto(o, true) + '" alt="" loading="lazy"></a>' : '') +
      '<b><span>Neu des de</span> ' + nf(o.cota) + ' m</b>' + (o.orient && o.orient !== 'No ho sé' ? ' · <span>vessant</span> ' + esc(o.orient) : '') +
      '<br><span class="camp-lloc" translate="no">' + esc(o.lloc) + '</span> · ' + dataCat(o.data) +
      (o.neu ? '<br><span>' + esc(o.neu) + '</span>' : '') +
      (o.comentari ? '<br><q translate="no">' + esc(o.comentari) + '</q>' : '') +
      (o.nom ? '<br><small>— <span translate="no">' + esc(o.nom) + '</span></small>' : '');
  }
  function marca(o) {
    var r = dies(o.data) <= RECENT;
    return L.circleMarker([o.lat, o.lon], { radius: r ? 8 : 6, weight: 2, color: '#fff', fillColor: r ? '#f97316' : '#8a94a6', fillOpacity: 1 })
      .bindPopup('<div class="camp-pop">' + fitxaHtml(o) + '</div>', { maxWidth: 260, className: 'camp-popup' });
  }

  // Capa per al mapa de la portada (només les recents)
  function capa(mapa, ctrl) {
    dades().then(function (d) {
      var rec = d.obs.filter(function (o) { return dies(o.data) <= A_PROP_DIES; });
      if (!rec.length) { return; }
      var g = L.layerGroup(rec.map(marca)).addTo(mapa);
      if (ctrl) { ctrl.addOverlay(g, 'Observacions de camp'); }
    });
  }

  // ---------- muntanya.html, secció #camp ----------
  var mapa = null, capaObs = null;
  function seccio() {
    if (!$('camp')) { return; }
    dades().then(function (d) {
      var url = enllac(d.cfg, {});
      if (url) { $('camp-form').href = url; $('camp-envia').hidden = false; $('camp-aviat').hidden = true; }
      llista(d.obs);
      var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); creaMapa(d); } }, { rootMargin: '300px 0px' });
      io.observe($('camp-mapa'));
      $('camp-gps').addEventListener('click', function () { desDOnSoc(d.cfg); });
    });
  }
  function llista(obs) {
    var el = $('camp-llista');
    if (!obs.length) { el.innerHTML = '<li class="camp-buit">Encara no hi ha cap observació publicada. Sigues la primera persona a enviar-ne una!</li>'; return; }
    el.innerHTML = obs.slice(0, 12).map(function (o) {
      return '<li><button type="button" data-id="' + esc(o.id) + '">' + (o.foto ? '<img src="' + foto(o, true) + '" alt="" loading="lazy">' : '<span class="camp-sense-foto" aria-hidden="true">❄</span>') +
        '<span><b><span>Neu des de</span> ' + nf(o.cota) + ' m</b><br><span translate="no">' + esc(o.lloc) + '</span><br><small>' + dataCat(o.data) + '</small></span></button></li>';
    }).join('');
    el.querySelectorAll('button[data-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var o = obs.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
        if (!o || !mapa) { return; }
        $('camp-mapa').scrollIntoView({ behavior: 'smooth', block: 'center' });
        mapa.setView([o.lat, o.lon], 13, { animate: false });
        setTimeout(function () { capaObs.eachLayer(function (l) { if (l.obs === o) { l.openPopup(); } }); }, 350);
      });
    });
  }
  function creaMapa(d) {
    mapa = L.map('camp-mapa', { scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 16 });
    L.tileLayer(ICGC + 'topografic-gris/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC }).addTo(mapa);
    mapa.fitBounds([[42.15, 0.65], [42.86, 2.45]]);
    capaObs = L.layerGroup().addTo(mapa);
    d.obs.slice().reverse().forEach(function (o) { var m = marca(o); m.obs = o; capaObs.addLayer(m); });
    // Toca el mapa on començava la neu: altitud del relleu i enllaç al formulari amb tot omplert
    mapa.on('click', function (e) {
      var ll = e.latlng, p = L.popup({ maxWidth: 250 }).setLatLng(ll).setContent('<span class="punt-carrega">Calculant…</span>').openOn(mapa);
      (window.Punt ? window.Punt.relleu(ll.lat, ll.lng) : Promise.resolve(null)).catch(function () { return null; }).then(function (r) {
        var alt = r && r.alt != null ? Math.round(r.alt / 10) * 10 : null;
        var u = enllac(d.cfg, { lat: ll.lat.toFixed(5), lon: ll.lng.toFixed(5), cota: alt });
        p.setContent('<div class="camp-pop">' + (alt != null ? '<b>' + nf(alt) + ' m</b><br>' : '') +
          (u ? '<a class="camp-boto" href="' + u + '" target="_blank" rel="noopener">📷 La neu començava aquí: envia-ho</a>' : '<span>Aviat podràs enviar observacions des d\'aquí.</span>') + '</div>');
      });
    });
  }
  function desDOnSoc(cfg) {
    var e = $('camp-estat');
    if (!navigator.geolocation) { e.textContent = 'Aquest dispositiu no té GPS.'; return; }
    e.textContent = 'Buscant la teva posició…';
    navigator.geolocation.getCurrentPosition(function (pos) {
      var c = pos.coords;
      (window.Punt ? window.Punt.relleu(c.latitude, c.longitude) : Promise.resolve(null)).catch(function () { return null; }).then(function (r) {
        var alt = r && r.alt != null ? Math.round(r.alt / 10) * 10 : (c.altitude != null ? Math.round(c.altitude / 10) * 10 : null);
        var u = enllac(cfg, { lat: c.latitude.toFixed(5), lon: c.longitude.toFixed(5), cota: alt });
        if (!u) { e.textContent = ''; return; }
        e.innerHTML = '<a class="camp-boto" href="' + u + '" target="_blank" rel="noopener">Obre el formulari amb la teva posició →</a>' +
          (alt != null ? '<br><span>Ets a ' + nf(alt) + ' m. Si la neu comença més amunt o més avall, corregeix la cota al formulari.</span>' : '');
      });
    }, function (err) {
      e.textContent = err.code === 1 ? 'Cal donar permís d\'ubicació al navegador.' : 'No s\'ha pogut obtenir la posició.';
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }

  // ---------- Fitxa del lloc: observacions a prop i enllaç per enviar-ne una d'aquí ----------
  function aLaFitxa() {
    var cap = document.querySelector('#fitxa > .m-cap');
    if (!cap || !window.llocMuntanya) { return; }
    var el = document.createElement('p');
    el.className = 'camp-fitxa'; el.hidden = true;
    cap.parentNode.insertBefore(el, cap.nextSibling);
    function pinta() {
      var ll = window.llocMuntanya(); if (!ll) { return; }
      dades().then(function (d) {
        var prop = d.obs.filter(function (o) { return dies(o.data) <= A_PROP_DIES && km(ll.lat, ll.lon, o.lat, o.lon) <= A_PROP_KM; });
        var u = enllac(d.cfg, { lloc: ll.tipus === 'punt' ? '' : ll.nom, lat: ll.lat.toFixed(5), lon: ll.lon.toFixed(5) });
        var t = '';
        if (prop.length) {
          var o = prop[0];
          t += '📷 <a href="#camp" data-camp="' + esc(o.id) + '"><span>Observació de camp a prop</span>: <span>neu des de</span> ' + nf(o.cota) + ' m</a> <span class="camp-lloc" translate="no">(' + esc(o.lloc) + ',</span> ' + dataCat(o.data) + ')' +
            (prop.length > 1 ? ' <span>i ' + (prop.length - 1) + ' més</span>' : '');
        }
        if (u) { t += (t ? ' · ' : '📷 ') + '<a href="' + u + '" target="_blank" rel="noopener">Hi has estat? Envia una observació d\'aquí</a>'; }
        el.innerHTML = t; el.hidden = !t;
        var a = el.querySelector('a[data-camp]');
        if (a) {
          a.addEventListener('click', function () {
            var b = document.querySelector('#camp-llista button[data-id="' + a.getAttribute('data-camp') + '"]');
            setTimeout(function () { if (b) { b.click(); } }, 400);
          });
        }
      });
    }
    pinta();
    new MutationObserver(pinta).observe($('f-nom'), { childList: true, characterData: true, subtree: true });
  }

  window.ObsCamp = { capa: capa, dades: dades };
  function inici() { seccio(); aLaFitxa(); }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', inici); } else { inici(); }
})();
