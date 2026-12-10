/* La neu en xifres · service worker
 *
 * - Pàgines HTML i dades (dades/…): primer la xarxa, perquè sempre surtin les dades
 *   fresques; si no hi ha connexió, l'última còpia desada.
 * - Fitxers estàtics (CSS, JS, vendor/, icones, i18n/): primer la memòria cau. Els que
 *   porten ?v=… són immutables (cada canvi canvia la URL); els altres es tornen a demanar
 *   en segon pla (stale-while-revalidate).
 * - Res d'altres dominis (mapes de fons, XEMA, ICGC, GoatCounter, Earth Engine): no es toca.
 *
 * - Sortides desades (sortida.js): la memòria cau 'sortides' guarda la pàgina sortida.html, els seus
 *   fitxers, dades, relleu i el mapa topogràfic de l'ICGC de la zona. No es toca en actualitzar i es
 *   fa servir sempre com a últim recurs quan no hi ha xarxa (també per a les tessel·les de l'ICGC).
 *
 * Quan canviïs aquest fitxer, puja VERSIO: en activar-se la versió nova s'esborren les
 * memòries cau antigues i les pàgines obertes passen a la nova sense fer res.
 */
var VERSIO = 'v2';
var CAU_SORTIDES = 'sortides';   // la gestiona sortida.js; no comença per neu-, així que no s'esborra
var CAU_ESTATIC = 'neu-estatic-' + VERSIO;
var CAU_PAGINES = 'neu-pagines-' + VERSIO;
var CAU_DADES = 'neu-dades-' + VERSIO;
var MAX_DADES = 120;     // entrades màximes de dades/ desades (mapes i JSON)
var MAX_PAGINES = 40;
var TEMPS_XARXA = 6000;  // ms abans de servir la còpia desada si la xarxa no respon

var ARREL = new URL('./', self.location).pathname;   // /nivomarti/
var BASIQUES = ['./', 'manifest.webmanifest', 'img/app/icona-192.png', 'offline.html'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CAU_PAGINES).then(function (c) {
      return Promise.all(BASIQUES.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  var bones = [CAU_ESTATIC, CAU_PAGINES, CAU_DADES];
  e.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.filter(function (n) {
        return n.indexOf('neu-') === 0 && bones.indexOf(n) < 0;
      }).map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function retalla(nom, max) {
  caches.open(nom).then(function (c) {
    c.keys().then(function (k) {
      if (k.length > max) {
        Promise.all(k.slice(0, k.length - max).map(function (r) { return c.delete(r); }));
      }
    });
  });
}

// Clau sense ?revisio=… ni altres paràmetres de pàgina, perquè no s'acumulin còpies
function clauPagina(req) {
  var u = new URL(req.url);
  u.search = '';
  u.hash = '';
  return u.href;
}

function xarxaPrimer(req, cau, max, clau, e) {
  var xarxa = fetch(req).then(function (r) {
    if (r && r.ok && r.type === 'basic') {
      var copia = r.clone();
      e.waitUntil(caches.open(cau).then(function (c) {
        return c.put(clau, copia);
      }).then(function () { retalla(cau, max); }));
    }
    return r;
  });
  var desat = function () {
    return caches.open(cau).then(function (c) { return c.match(clau); }).then(function (r) { return r || deSortides(clau); });
  };
  // Si la xarxa falla o triga massa, l'última còpia desada (si n'hi ha)
  return new Promise(function (resol, rebutja) {
    var fet = false;
    var t = setTimeout(function () {
      desat().then(function (r) { if (r && !fet) { fet = true; resol(r); } });
    }, TEMPS_XARXA);
    xarxa.then(function (r) {
      clearTimeout(t);
      if (!fet) { fet = true; resol(r); }
    }, function (err) {
      clearTimeout(t);
      desat().then(function (r) {
        if (fet) { return; }
        fet = true;
        if (r) { resol(r); } else { rebutja(err); }
      });
    });
  });
}

// Últim recurs: el que s'ha desat per a una sortida sense cobertura
function deSortides(clau) {
  return caches.open(CAU_SORTIDES).then(function (c) { return c.match(clau); }).catch(function () { return undefined; });
}

function pagina(req, e) {
  var clau = clauPagina(req);
  return xarxaPrimer(req, CAU_PAGINES, MAX_PAGINES, clau, e).catch(function () {
    // Sense xarxa i sense còpia d'aquesta pàgina: avís de fora de línia (amb enllaç a la portada)
    return caches.open(CAU_PAGINES).then(function (c) {
      return c.match(new URL('offline.html', self.location).href);
    }).then(function (r) {
      return r || new Response('Sense connexió', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    });
  });
}

function estatic(req, e) {
  var immutable = /[?&]v=/.test(req.url) || req.url.indexOf(ARREL + 'vendor/') > 0;
  return caches.open(CAU_ESTATIC).then(function (c) {
    return c.match(req).then(function (desat) {
      var xarxa = fetch(req).then(function (r) {
        if (r && r.ok && r.type === 'basic') {
          var copia = r.clone();
          e.waitUntil(c.put(req, copia));
        }
        return r;
      });
      if (desat) {
        if (!immutable) { e.waitUntil(xarxa.catch(function () {})); }
        return desat;
      }
      return xarxa.catch(function (err) {
        return deSortides(req.url).then(function (r) { if (r) { return r; } throw err; });
      });
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') { return; }
  var u = new URL(req.url);
  // Mapa topogràfic de l'ICGC: xarxa i, si no n'hi ha, les tessel·les desades per a una sortida
  if (u.hostname === 'geoserveis.icgc.cat') {
    e.respondWith(fetch(req).catch(function (err) {
      return deSortides(req.url).then(function (r) { if (r) { return r; } throw err; });
    }));
    return;
  }
  // Altres dominis (APIs, comptador, Earth Engine): el navegador fa la seva
  if (u.origin !== self.location.origin || u.pathname.indexOf(ARREL) !== 0) { return; }
  if (req.headers.has('range')) { return; }
  var cami = u.pathname.slice(ARREL.length);
  if (cami === 'sw.js') { return; }

  if (req.mode === 'navigate' || /\.html?$/.test(cami) || cami === '' || /\/$/.test(cami)) {
    e.respondWith(pagina(req, e));
  } else if (/^dades\//.test(cami) || /\.(json|geojson|csv|webmanifest)$/.test(cami) || /^img\/og/.test(cami)) {
    // Les dades es diuen sempre igual i canvien cada setmana: primer la xarxa
    e.respondWith(xarxaPrimer(req, CAU_DADES, MAX_DADES, req.url, e));
  } else if (/\.(css|js|png|jpe?g|svg|webp|gif|ico|woff2?)$/.test(cami)) {
    e.respondWith(estatic(req, e));
  }
});
