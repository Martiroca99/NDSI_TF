/* La temporada setmana a setmana: timelapse dels mapes de neu setmanals (dades/timelapse/, scripts/timelapse_neu.py).
 * Pensat per al mòbil: no es baixa res fins que el bloc és a prop de la pantalla, i dels fotogrames només es
 * baixen el que es mostra i els dos següents (en reproduir). */
(function () {
  var bloc = document.getElementById('tl-bloc');
  if (!bloc) { return; }
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var PAS_MS = 700;
  var el = function (id) { return document.getElementById(id); };
  var sel = el('tl-temporada'), llis = el('tl-lliscador'), boto = el('tl-play'), capa = el('tl-capa');
  var idx = null, fotos = [], actual = -1, temporitzador = null, demanat = 0;
  var cau = {};      // fitxer -> Promise de la imatge carregada

  function dataText(d, ambAny) {
    var p = d.split('-');
    return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1] + (ambAny ? ' ' + p[0] : '');
  }
  function nomTemp(a) { a = Number(a); return a + '-' + String(a + 1).slice(2); }
  function km2(ha) { return Math.round(ha / 100).toLocaleString('ca-ES'); }

  function carrega(f) {
    if (!cau[f]) {
      cau[f] = new Promise(function (ok, ko) {
        var im = new Image();
        im.decoding = 'async';
        im.onload = function () { ok(f); };
        im.onerror = function () { delete cau[f]; ko(f); };
        im.src = f;
      });
    }
    return cau[f];
  }

  function mostra(i) {
    if (!fotos.length) { return; }
    i = Math.max(0, Math.min(fotos.length - 1, i));
    actual = i;
    llis.value = i;
    var f = fotos[i], torn = ++demanat;
    el('tl-data').textContent = dataText(f.d, true);
    el('tl-xifra').textContent = f.neu_ha != null ? '· ' + km2(f.neu_ha) + ' km² amb neu' : '';
    var lent = setTimeout(function () { if (torn === demanat) { el('tl-carrega').hidden = false; } }, 250);
    carrega(f.f).then(function () {
      if (torn !== demanat) { return; }
      capa.src = f.f;
    }, function () {}).then(function () {
      clearTimeout(lent);
      if (torn === demanat) { el('tl-carrega').hidden = true; }
    });
    for (var k = 1; k <= 2; k++) { if (fotos[i + k]) { carrega(fotos[i + k].f).catch(function () {}); } }
  }

  function atura() {
    clearTimeout(temporitzador); temporitzador = null;
    boto.setAttribute('aria-pressed', 'false'); boto.textContent = '▶ Reprodueix';
  }
  function seguent() {
    if (actual >= fotos.length - 1) { atura(); return; }
    var i = actual + 1;
    // Espera que el fotograma estigui baixat abans de passar al següent (connexions lentes)
    carrega(fotos[i].f).catch(function () {}).then(function () {
      if (!temporitzador) { return; }
      mostra(i);
      temporitzador = setTimeout(seguent, PAS_MS);
    });
  }
  function reprodueix() {
    if (temporitzador) { atura(); return; }
    boto.setAttribute('aria-pressed', 'true'); boto.textContent = '⏸ Atura';
    if (actual >= fotos.length - 1) { mostra(0); }
    temporitzador = setTimeout(seguent, PAS_MS);
  }

  function triaTemporada(a) {
    atura();
    fotos = (idx.temporades[a] || []).filter(function (f) { return f.f; });
    llis.max = Math.max(0, fotos.length - 1);
    llis.disabled = fotos.length < 2; boto.disabled = fotos.length < 2;
    el('tl-ini').textContent = fotos.length ? dataText(fotos[0].d) : '';
    el('tl-fi').textContent = fotos.length > 1 ? dataText(fotos[fotos.length - 1].d) : '';
    mostra(fotos.length - 1);
  }

  function inicia() {
    fetch('dades/timelapse/index.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) { throw new Error(r.status); }
      return r.json();
    }).then(function (d) {
      var anys = Object.keys(d.temporades || {}).filter(function (a) { return (d.temporades[a] || []).length; }).sort().reverse();
      if (!anys.length) { return; }
      idx = d;
      if (d.mida) { el('tl-marc').style.setProperty('--ratio', d.mida[0] + ' / ' + d.mida[1]); }
      el('tl-fons').src = d.fons;
      anys.forEach(function (a) { var o = document.createElement('option'); o.value = a; o.textContent = nomTemp(a); sel.appendChild(o); });
      sel.closest('label').style.display = anys.length < 2 ? 'none' : '';
      sel.addEventListener('change', function () { triaTemporada(sel.value); });
      llis.addEventListener('input', function () { atura(); mostra(Number(llis.value)); });
      boto.addEventListener('click', reprodueix);
      bloc.hidden = false;
      triaTemporada(anys[0]);
    }).catch(function () { /* encara no hi ha timelapse: el bloc queda amagat */ });
  }

  /* ---- Descàrrega: el mapa de la setmana (PNG amb data, llegenda i llicència) o tota la temporada (ZIP).
   * Tot es fa al navegador a partir dels mateixos fitxers que es mostren; no es calcula res de nou. */
  var WEB = 'martiroca99.github.io/nivomarti';
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var TT = {
    ca: { mesos: MESOS, neu: 'neu', sense: 'sense cap imatge clara', km: 'km² amb neu',
          metode: 'Sentinel-2 · última observació sense núvols de cada punt en 14 dies',
          peu: 'La neu en xifres · ' + WEB + ' · Roca Camps, M. · CC BY-NC 4.0',
          prep: 'Preparant {0} de {1}…', fet: 'Fet', error: 'No s\'ha pogut preparar. Torna-ho a provar.',
          llegeix: 'LLEGEIX-ME.txt',
          txt: ['La neu en xifres: mapes setmanals de neu de la temporada {0}', 'https://' + WEB + '/',
                '', 'Cada mapa mostra la neu detectada amb Sentinel-2 (Copernicus) a partir de l\'última observació sense núvols de cada punt',
                'dels 14 dies anteriors a la data. Blau: neu. Groc: sense cap imatge clara en aquells 14 dies.',
                '', 'mapes/: mapes amb fons de relleu, data i llegenda.', 'capes/: només la capa de neu (PNG transparent) i el fons, per superposar-los en un SIG.',
                'Projecció: Web Mercator (EPSG:3857). Mida: {1} píxels. Límits (lat/lon WGS84): S {2}, N {3}, O {4}, E {5}.',
                '', 'Superfície amb neu entre 1.000 i 3.200 m (km²):', '{6}',
                '', 'Cita: Roca Camps, M. La neu en xifres: mantell nival del Pirineu de Catalunya. https://' + WEB + '/',
                'Llicència: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/). Conté dades Copernicus Sentinel-2 modificades.'] },
    es: { mesos: ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'],
          neu: 'nieve', sense: 'sin ninguna imagen clara', km: 'km² con nieve',
          metode: 'Sentinel-2 · última observación sin nubes de cada punto en 14 días',
          peu: 'La neu en xifres · ' + WEB + ' · Roca Camps, M. · CC BY-NC 4.0',
          prep: 'Preparando {0} de {1}…', fet: 'Hecho', error: 'No se ha podido preparar. Vuelve a intentarlo.',
          llegeix: 'LEEME.txt',
          txt: ['La neu en xifres: mapas semanales de nieve de la temporada {0}', 'https://' + WEB + '/es/',
                '', 'Cada mapa muestra la nieve detectada con Sentinel-2 (Copernicus) a partir de la última observación sin nubes de cada punto',
                'en los 14 días anteriores a la fecha. Azul: nieve. Amarillo: sin ninguna imagen clara en esos 14 días.',
                '', 'mapes/: mapas con fondo de relieve, fecha y leyenda.', 'capes/: solo la capa de nieve (PNG transparente) y el fondo, para superponerlos en un SIG.',
                'Proyección: Web Mercator (EPSG:3857). Tamaño: {1} píxeles. Límites (lat/lon WGS84): S {2}, N {3}, O {4}, E {5}.',
                '', 'Superficie con nieve entre 1.000 y 3.200 m (km²):', '{6}',
                '', 'Cita: Roca Camps, M. La neu en xifres: manto nival del Pirineo de Cataluña. https://' + WEB + '/es/',
                'Licencia: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/). Contiene datos Copernicus Sentinel-2 modificados.'] },
    en: { mesos: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
          neu: 'snow', sense: 'no clear image', km: 'km² snow-covered',
          metode: 'Sentinel-2 · latest cloud-free view of each point over 14 days',
          peu: 'La neu en xifres · ' + WEB + ' · Roca Camps, M. · CC BY-NC 4.0',
          prep: 'Preparing {0} of {1}…', fet: 'Done', error: 'Could not prepare it. Please try again.',
          llegeix: 'README.txt',
          txt: ['La neu en xifres: weekly snow maps for the {0} season', 'https://' + WEB + '/en/',
                '', 'Each map shows snow detected with Sentinel-2 (Copernicus) from the latest cloud-free view of each point',
                'in the 14 days before the date. Blue: snow. Yellow: no clear image in those 14 days.',
                '', 'mapes/: maps with relief background, date and legend.', 'capes/: snow layer only (transparent PNG) and the background, to overlay in a GIS.',
                'Projection: Web Mercator (EPSG:3857). Size: {1} pixels. Bounds (lat/lon WGS84): S {2}, N {3}, W {4}, E {5}.',
                '', 'Snow-covered area between 1,000 and 3,200 m (km²):', '{6}',
                '', 'Citation: Roca Camps, M. La neu en xifres: snowpack of the Catalan Pyrenees. https://' + WEB + '/en/',
                'Licence: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/). Contains modified Copernicus Sentinel-2 data.'] }
  };
  var T = TT[lang] || TT.ca;
  var PEU = 64, COLOR_NEU = '#1d4ed8', COLOR_SENSE = 'rgba(250, 204, 21, .55)';
  function fmt(t, a) { return t.replace(/\{(\d)\}/g, function (m, i) { return a[i]; }); }
  function dataLlarga(d) { var p = d.split('-'); return Number(p[2]) + ' ' + T.mesos[Number(p[1]) - 1] + ' ' + p[0]; }
  function nomFitxer(d) { return 'neu-pirineu_' + d + '.png'; }
  function imatge(src) {
    return new Promise(function (ok, ko) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = ko; im.src = src; });
  }
  function bytes(src) {
    return fetch(src).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
  }

  // Mapa de la setmana: fons de relleu + capa de neu + rètol (data i km²) + peu amb llegenda, mètode i llicència
  function compon(f) {
    return Promise.all([imatge(idx.fons), imatge(f.f)]).then(function (ims) {
      var w = ims[0].naturalWidth, h = ims[0].naturalHeight;
      var c = document.createElement('canvas'); c.width = w; c.height = h + PEU;
      var x = c.getContext('2d'), FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      x.drawImage(ims[0], 0, 0, w, h); x.drawImage(ims[1], 0, 0, w, h);
      // Rètol com el del web
      var rot = dataLlarga(f.d), xif = f.neu_ha != null ? ' · ' + km2(f.neu_ha) + ' ' + T.km : '';
      x.font = 'bold 17px ' + FONT; var w1 = x.measureText(rot).width;
      x.font = '16px ' + FONT; var w2 = x.measureText(xif).width;
      x.fillStyle = 'rgba(255, 255, 255, .9)';
      x.beginPath(); if (x.roundRect) { x.roundRect(12, 12, w1 + w2 + 28, 32, 16); } else { x.rect(12, 12, w1 + w2 + 28, 32); } x.fill();
      x.fillStyle = '#0f172a'; x.textBaseline = 'middle';
      x.font = 'bold 17px ' + FONT; x.fillText(rot, 26, 28.5);
      x.font = '16px ' + FONT; x.fillStyle = '#334155'; x.fillText(xif, 26 + w1, 28.5);
      // Peu
      x.fillStyle = '#ffffff'; x.fillRect(0, h, w, PEU);
      x.fillStyle = '#e2e8f0'; x.fillRect(0, h, w, 1);
      var y1 = h + 21, y2 = h + 46, px = 14;
      x.font = '14px ' + FONT;
      [[COLOR_NEU, T.neu], [COLOR_SENSE, T.sense]].forEach(function (l) {
        x.fillStyle = l[0]; x.fillRect(px, y1 - 6, 13, 13);
        x.fillStyle = '#334155'; x.fillText(l[1], px + 19, y1 + 1); px += 19 + x.measureText(l[1]).width + 18;
      });
      x.fillStyle = '#5b6475'; x.textAlign = 'right'; x.fillText(T.metode, w - 14, y1 + 1);
      x.textAlign = 'left'; x.font = '13px ' + FONT; x.fillStyle = '#5b6475'; x.fillText(T.peu, 14, y2);
      return new Promise(function (ok, ko) { c.toBlob(function (b) { if (b) { ok(b); } else { ko(new Error('toBlob')); } }, 'image/png'); });
    });
  }

  // ZIP sense compressió (les imatges ja ho són): prou per a uns quants mapes, sense biblioteques externes
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var k = n; for (var j = 0; j < 8; j++) { k = k & 1 ? 0xEDB88320 ^ (k >>> 1) : k >>> 1; } t[n] = k >>> 0; }
    return t;
  })();
  function crc32(u) { var c = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) { c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); } return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(fitxers) {
    var parts = [], centre = [], off = 0, ara = new Date();
    var hora = (ara.getHours() << 11) | (ara.getMinutes() << 5) | (ara.getSeconds() >> 1);
    var dia = ((ara.getFullYear() - 1980) << 9) | ((ara.getMonth() + 1) << 5) | ara.getDate();
    fitxers.forEach(function (f) {
      var nom = new TextEncoder().encode(f.nom), d = f.dades, crc = crc32(d);
      var cap = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, hora, 2], [12, dia, 2], [14, crc, 4], [18, d.length, 4], [22, d.length, 4], [26, nom.length, 2], [28, 0, 2]]
        .forEach(function (v) { if (v[2] === 4) { cap.setUint32(v[0], v[1], true); } else { cap.setUint16(v[0], v[1], true); } });
      var cen = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, hora, 2], [14, dia, 2], [16, crc, 4], [20, d.length, 4], [24, d.length, 4], [28, nom.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
        .forEach(function (v) { if (v[2] === 4) { cen.setUint32(v[0], v[1], true); } else { cen.setUint16(v[0], v[1], true); } });
      parts.push(cap, nom, d); centre.push(cen, nom);
      off += 30 + nom.length + d.length;
    });
    var mida = centre.reduce(function (s, p) { return s + p.byteLength; }, 0);
    var fi = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [8, fitxers.length, 2], [10, fitxers.length, 2], [12, mida, 4], [16, off, 4]]
      .forEach(function (v) { if (v[2] === 4) { fi.setUint32(v[0], v[1], true); } else { fi.setUint16(v[0], v[1], true); } });
    return new Blob(parts.concat(centre, [fi]), { type: 'application/zip' });
  }

  function desa(blob, nom) {
    var a = document.createElement('a'), u = URL.createObjectURL(blob);
    a.href = u; a.download = nom; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }
  var bPng = el('tl-baixa-png'), bZip = el('tl-baixa-zip'), estat = el('tl-baixa-estat');
  function ocupat(si) { bPng.disabled = si; bZip.disabled = si; }
  function falla() { ocupat(false); estat.textContent = T.error; }

  function baixaPng() {
    var f = fotos[actual]; if (!f) { return; }
    ocupat(true); estat.textContent = '';
    compon(f).then(function (b) { desa(b, nomFitxer(f.d)); ocupat(false); }, falla);
  }
  function baixaZip() {
    if (!fotos.length) { return; }
    atura(); ocupat(true);
    var llista = fotos.slice(), temp = nomTemp(sel.value || llista[0].d.slice(0, 4)), sortida = [], i = 0;
    var seg = function () {
      if (i >= llista.length) { return Promise.resolve(); }
      var f = llista[i++];
      estat.textContent = fmt(T.prep, [i, llista.length]);
      return compon(f).then(function (b) { return b.arrayBuffer(); }).then(function (b) {
        sortida.push({ nom: 'mapes/' + nomFitxer(f.d), dades: new Uint8Array(b) });
        return bytes(f.f);
      }).then(function (u) { sortida.push({ nom: 'capes/neu_' + f.d + '.png', dades: u }); return seg(); });
    };
    seg().then(function () { return bytes(idx.fons); }).then(function (u) {
      sortida.push({ nom: 'capes/fons_relleu.jpg', dades: u });
      var L = idx.limits || [[0, 0], [0, 0]], r = function (v) { return Number(v).toFixed(4); };
      var xif = llista.map(function (f) { return f.d + '\t' + (f.neu_ha != null ? Math.round(f.neu_ha / 100) : '–'); }).join('\r\n');
      var txt = fmt(T.txt.join('\r\n'), [temp, (idx.mida || []).join(' × '), r(L[0][0]), r(L[1][0]), r(L[0][1]), r(L[1][1]), xif]) + '\r\n';
      sortida.unshift({ nom: T.llegeix, dades: new TextEncoder().encode(txt) });
      desa(zip(sortida), 'neu-pirineu_temporada-' + temp + '.zip');
      ocupat(false); estat.textContent = T.fet;
      setTimeout(function () { if (estat.textContent === T.fet) { estat.textContent = ''; } }, 4000);
    }).catch(falla);
  }
  if (bPng && bZip) { bPng.addEventListener('click', baixaPng); bZip.addEventListener('click', baixaZip); }

  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (e) {
      if (e.some(function (x) { return x.isIntersecting; })) { io.disconnect(); inicia(); }
    }, { rootMargin: '400px 0px' });
    // El bloc està amagat fins que hi ha dades: s'observa el que ve just després (el títol "Evolució de la temporada")
    io.observe(bloc.nextElementSibling || bloc.parentElement);
  } else {
    inicia();
  }
})();
