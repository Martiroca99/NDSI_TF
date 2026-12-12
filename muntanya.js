// A la muntanya: fitxa de neu d'un cim, estació d'esquí, refugi o qualsevol punt del mapa.
// Tot es calcula al navegador: dades/*.json del web (Sentinel-2) + fonts obertes amb CORS
// (XEMA, BPA, Projecte 4 Estacions, Open-Meteo). No cal cap pas nou al workflow.
(function () {
  'use strict';
  var SOCRATA = 'https://analisi.transparenciacatalunya.cat/resource/';
  var XEMA_DADES = 'nzvn-apee', XEMA_ESTACIONS = 'yqwd-vj5e', V_GRUIX = '38';
  var BPA_API = 'https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values=';
  var CAMS = 'https://app.projecte4estacions.com/snapshots/';
  var METEO = 'https://api.open-meteo.com/v1/';
  var ICGC = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/';
  var ATR_ICGC = '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var DIES = ['dg.', 'dl.', 'dt.', 'dc.', 'dj.', 'dv.', 'ds.'];
  var ORIENT = { N: 'nord', E: 'est', S: 'sud', O: 'oest' };
  var ORDRE = ['total', 'N', 'E', 'S', 'O'];
  var GRAUS = { 1: ['Feble', '#ccff66'], 2: ['Moderat', '#ffff00'], 3: ['Marcat', '#ff9900'], 4: ['Fort', '#ff0000'], 5: ['Molt fort', '#000'] };
  var TIPUS = { cim: '⛰ Cim', estacio: '⛷ Estació d\'esquí', refugi: '⌂ Refugi', punt: '📍 Punt triat al mapa' };

  // Frases de la fitxa que es munten a trossos: el traductor automàtic no les pot traduir senceres
  var LANG = (document.documentElement.lang || 'ca').slice(0, 2);
  var W = {
    ca: { loc: 'ca-ES', or: ORIENT, vessant: 'vessant {0}', orientacio: 'orientació {0}', pla: 'terreny pla', zona: 'zona {0}', fora: 'fora de l\'àmbit · zona més propera: {0}',
      franja: 'A la zona, el {0} % del terreny entre {1} i {2} m{3} està nevat', orientat: ' orientat a {0}', local: 'en un radi de 500 m del punt el satèl·lit hi veu un {0} % de neu',
      localI: ', i ', localHi: 'Hi ha neu: ', dubte: ' (amb un {0} % tapat per núvols)', imatge: '. Imatge Sentinel-2 del {0}', vessants: 'Vessants {0}', vessantsMin: 'vessants {0}',
      punt: 'Punt {0}', textos: { 'el % nevat no arriba al 50 %': 'el % nevat no arriba al 50 %', 'dades insuficients': 'dades insuficients' },
      fr: ['Aquest punt queda fora de la zona que analitzem.', 'La majoria del terreny d\'aquesta altitud i orientació està nevat.', 'Hi ha neu, però no és contínua: compta amb trams de roca o herba.', 'Només clapes als racons obacs i a les canals.', 'A aquesta altitud i orientació el terreny és pràcticament pelat.'] },
    es: { loc: 'es-ES', or: { N: 'norte', E: 'este', S: 'sur', O: 'oeste' }, vessant: 'vertiente {0}', orientacio: 'orientación {0}', pla: 'terreno llano', zona: 'zona {0}', fora: 'fuera del ámbito · zona más cercana: {0}',
      franja: 'En la zona, el {0} % del terreno entre {1} y {2} m{3} está nevado', orientat: ' orientado al {0}', local: 'en un radio de 500 m del punto el satélite ve un {0} % de nieve',
      localI: ', y ', localHi: 'Hay nieve: ', dubte: ' (con un {0} % tapado por nubes)', imatge: '. Imagen Sentinel-2 del {0}', vessants: 'Vertientes {0}', vessantsMin: 'vertientes {0}',
      punt: 'Punto {0}', textos: { 'el % nevat no arriba al 50 %': 'el % nevado no llega al 50 %', 'dades insuficients': 'datos insuficientes' },
      fr: ['Este punto queda fuera de la zona que analizamos.', 'La mayor parte del terreno de esta altitud y orientación está nevado.', 'Hay nieve, pero no es continua: cuenta con tramos de roca o hierba.', 'Solo manchas en los rincones umbríos y en las canales.', 'A esta altitud y orientación el terreno está prácticamente pelado.'] },
    en: { loc: 'en-GB', or: { N: 'north', E: 'east', S: 'south', O: 'west' }, vessant: '{0}-facing slope', orientacio: '{0}-facing', pla: 'flat ground', zona: 'zone {0}', fora: 'outside the study area · nearest zone: {0}',
      franja: 'In this zone, {0} % of the ground between {1} and {2} m{3} is snow-covered', orientat: ' facing {0}', local: 'within 500 m of the point the satellite sees {0} % snow',
      localI: ', and ', localHi: 'There is snow: ', dubte: ' (with {0} % hidden by clouds)', imatge: '. Sentinel-2 image from {0}', vessants: 'Slopes facing {0}', vessantsMin: '{0}-facing slopes',
      punt: 'Point {0}', textos: { 'el % nevat no arriba al 50 %': 'less than 50 % is snow-covered', 'dades insuficients': 'not enough data' },
      fr: ['This point is outside the area we analyse.', 'Most of the ground at this altitude and aspect is snow-covered.', 'There is snow, but it is patchy: expect stretches of rock or grass.', 'Only patches in shady corners and gullies.', 'At this altitude and aspect the ground is practically bare.'] }
  };
  var LW = W[LANG] || W.ca;
  function fw(t) { var a = arguments; return t.replace(/\{(\d)\}/g, function (m, k) { return a[Number(k) + 1]; }); }
  function nfl(x) { return Number(x).toLocaleString(LW.loc, { maximumFractionDigits: 0 }); }
  function dataL(iso) { var p = iso.slice(0, 10).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString(LW.loc, { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function cotaText(t) { return /^\d+ m$/.test(t || '') ? nfl(parseInt(t, 10)) + ' m' : (LW.textos[t] || t || ''); }
  function frIdx(p) { return p == null ? 0 : p >= 70 ? 1 : p >= 40 ? 2 : p >= 15 ? 3 : 4; }
  function noTrad() { for (var i = 0; i < arguments.length; i++) { var el = $(arguments[i]); if (el) { el.setAttribute('translate', 'no'); } } }

  // [id, nom, tipus, lat, lon, altitud, orientació principal (de la ruta o de les pistes)] · coordenades aproximades
  var LLOCS = [
    ['pica-estats', "Pica d'Estats", 'cim', 42.6667, 1.3978, 3143, 'S'],
    ['montardo', "Montardo d'Aran", 'cim', 42.6390, 0.8620, 2833, 'S'],
    ['besiberri', 'Besiberri Nord', 'cim', 42.6050, 0.8240, 3009, 'E'],
    ['comaloforno', 'Comaloforno', 'cim', 42.5860, 0.8170, 3029, 'E'],
    ['molieres', 'Tuc de Molières', 'cim', 42.6270, 0.7380, 3010, 'N'],
    ['mauberme', 'Tuc de Maubèrme', 'cim', 42.7900, 0.9170, 2880, 'N'],
    ['bassiero', 'Bassiero', 'cim', 42.5970, 0.9880, 2903, 'N'],
    ['peguera', 'Peguera', 'cim', 42.5340, 1.0330, 2982, 'N'],
    ['mont-roig', 'Mont-roig', 'cim', 42.6370, 1.1530, 2864, 'S'],
    ['certascan', 'Pic de Certascan', 'cim', 42.7070, 1.2880, 2853, 'S'],
    ['monteixo', 'Monteixo', 'cim', 42.6750, 1.3380, 2905, 'E'],
    ['saloria', 'Salòria', 'cim', 42.5740, 1.3940, 2789, 'O'],
    ['puigpedros', 'Puigpedrós', 'cim', 42.4930, 1.7390, 2914, 'E'],
    ['tossa-alp', "Tosa d'Alp", 'cim', 42.3220, 1.8820, 2536, 'N'],
    ['vulturo', 'Vulturó (Cadí)', 'cim', 42.2867, 1.5631, 2648, 'S'],
    ['pedraforca', 'Pedraforca', 'cim', 42.2399, 1.7020, 2506, 'N'],
    ['puigmal', 'Puigmal', 'cim', 42.3830, 2.1170, 2910, 'O'],
    ['bastiments', 'Bastiments', 'cim', 42.4208, 2.2397, 2881, 'S'],
    ['gra-fajol', 'Gra de Fajol', 'cim', 42.4120, 2.2810, 2714, 'O'],
    ['balandrau', 'Balandrau', 'cim', 42.3640, 2.2460, 2585, 'N'],
    ['taga', 'Taga', 'cim', 42.2887, 2.2240, 2040, 'S'],
    ['baqueira', 'Baqueira Beret', 'estacio', 42.6980, 0.9420, 2200, 'N'],
    ['boi-taull', 'Boí Taüll', 'estacio', 42.4790, 0.8650, 2400, 'N'],
    ['espot', 'Espot Esquí', 'estacio', 42.5560, 1.0670, 2100, 'N'],
    ['port-aine', 'Port Ainé', 'estacio', 42.4250, 1.1930, 2100, 'N'],
    ['tavascan', 'Tavascan', 'estacio', 42.6600, 1.2400, 2000, 'N'],
    ['viros', 'Virós-Vallferrera', 'estacio', 42.5300, 1.3000, 1750, 'N'],
    ['sant-joan-erm', "Sant Joan de l'Erm", 'estacio', 42.3880, 1.2870, 1800, 'N'],
    ['port-comte', 'Port del Comte', 'estacio', 42.1800, 1.5600, 2000, 'N'],
    ['tuixent', 'Tuixent - La Vansa', 'estacio', 42.2360, 1.5810, 1950, 'N'],
    ['lles', 'Lles de Cerdanya', 'estacio', 42.4280, 1.6630, 2000, 'N'],
    ['aransa', 'Aransa', 'estacio', 42.4205, 1.6894, 1950, 'N'],
    ['masella', 'Masella', 'estacio', 42.3400, 1.9030, 2100, 'N'],
    ['la-molina', 'La Molina', 'estacio', 42.3360, 1.9510, 2000, 'N'],
    ['nuria', 'Vall de Núria', 'estacio', 42.3980, 2.1530, 2050, 'E'],
    ['vallter', 'Vallter 2000', 'estacio', 42.4260, 2.2670, 2250, 'S'],
    ['ref-colomers', 'Refugi de Colomèrs', 'refugi', 42.6267, 0.9300, 2135, 'N'],
    ['ref-restanca', 'Refugi de la Restanca', 'refugi', 42.6234, 0.8608, 2010, 'N'],
    ['ref-saboredo', 'Refugi de Saboredo', 'refugi', 42.6156, 0.9861, 2310, 'N'],
    ['ref-amitges', "Refugi d'Amitges", 'refugi', 42.5933, 0.9867, 2380, 'S'],
    ['ref-ventosa', 'Refugi Ventosa i Calvell', 'refugi', 42.5650, 0.8517, 2215, 'O'],
    ['ref-estany-llong', "Refugi d'Estany Llong", 'refugi', 42.5717, 0.9480, 1985, 'N'],
    ['ref-jm-blanc', 'Refugi Josep Maria Blanc', 'refugi', 42.5410, 1.0103, 2318, 'E'],
    ['ref-certascan', 'Refugi de Certascan', 'refugi', 42.6967, 1.2933, 2240, 'S'],
    ['ref-vallferrera', 'Refugi de Vallferrera', 'refugi', 42.6339, 1.3622, 1940, 'O'],
    ['ref-malniu', 'Refugi de Malniu', 'refugi', 42.4664, 1.7808, 2138, 'S'],
    ['ref-estasen', 'Refugi Lluís Estasen', 'refugi', 42.2436, 1.7166, 1668, 'N'],
    ['ref-rasos', 'Refugi de Rasos de Peguera', 'refugi', 42.1406, 1.7522, 1760, 'N'],
    ['ref-ulldeter', "Refugi d'Ulldeter", 'refugi', 42.4130, 2.2610, 2220, 'E'],
    ['ref-coma-vaca', 'Refugi de Coma de Vaca', 'refugi', 42.3890, 2.2050, 1995, 'S']
  ].map(function (l) { return { id: l[0], nom: l[1], tipus: l[2], lat: l[3], lon: l[4], alt: l[5], or: l[6] }; });

  // Webcams del Projecte 4 Estacions amb coordenades aproximades: [id, nom, lat, lon, altitud]
  var WEBCAMS = [
    ['refugiamitges', "Refugi d'Amitges", 42.5933, 0.9867, 2365], ['peulla', 'La Peülla (Alt Àneu)', 42.6640, 1.0500, 2300],
    ['boi-taull-mulleres', 'Boí Taüll - Cap de Mulleres', 42.4750, 0.8700, 2280], ['refugicolomers', 'Refugi de Colomèrs', 42.6267, 0.9300, 2135],
    ['refugimalniu', 'Refugi de Malniu', 42.4664, 1.7808, 2125], ['portdelcomte1', 'Port del Comte - El Querol', 42.1800, 1.5600, 2110],
    ['bonaigua', 'Port de la Bonaigua', 42.6630, 1.0030, 2070], ['lles-estacio', 'Lles de Cerdanya', 42.4280, 1.6630, 1960],
    ['tuixentlavansa', 'Tuixent - La Vansa', 42.2360, 1.5810, 1930], ['aransa-estacio', 'Aransa', 42.4205, 1.6894, 1895],
    ['refugirasos', 'Refugi Rasos de Peguera', 42.1406, 1.7522, 1760], ['santjoan-estacio', "Sant Joan de l'Erm", 42.3880, 1.2870, 1725],
    ['viros-estacio', 'Virós-Vallferrera', 42.5300, 1.3000, 1680], ['montgarri', 'Montgarri', 42.7630, 0.9930, 1650],
    ['vall-isil', 'Sorpe', 42.6250, 1.1100, 1640], ['espitau-vielha', 'Espitau de Vielha', 42.6270, 0.7630, 1620],
    ['taull', 'Taüll', 42.5190, 0.8480, 1550], ['meranges', 'Meranges', 42.4470, 1.7860, 1550],
    ['boi', 'Boí', 42.5220, 0.8340, 1270], ['planoles', 'Planoles', 42.3160, 2.1030, 1265],
    ['pedraforca', 'Pedraforca - Saldes', 42.2260, 1.7050, 1265], ['areu', 'Àreu', 42.5940, 1.3300, 1250],
    ['erill', 'Erill la Vall', 42.5260, 0.8280, 1250], ['tuixentpoble', 'Tuixent', 42.2330, 1.5700, 1195],
    ['mollo', 'Molló', 42.3480, 2.4050, 1190], ['isil', 'Isil', 42.6900, 1.0900, 1165],
    ['ribes', 'Ribes de Freser', 42.3060, 2.1680, 1140], ['vielha', 'Vielha', 42.7020, 0.7950, 980],
    ['esterri', "Esterri d'Àneu", 42.6280, 1.1240, 950], ['font-romeu', 'Font Romeu', 42.5100, 2.0300, 2126],
    ['porte-mine-haut', 'Portè Pimorent', 42.5300, 1.8300, 2479], ['pas-casa', 'Pas de la Casa', 42.5420, 1.7330, 2503]
  ];

  var D = {};             // dades del web: actual, serie, zones
  var mapaTria, mapaLloc, capaMarques, grafPerfil, grafCota, pixels;
  var actual = null, filtre = '';

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function nf(x, d) { return Number(x).toLocaleString('ca-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function socrata(taula, p) { return json(SOCRATA + taula + '.json?' + Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&')); }
  function dataCat(iso) { var p = iso.slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1]; }
  function km(a, b, c, d) {
    var r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
  function color(p) {   // 0–100 → de gris pedra a blau neu
    if (p == null) { return '#8a94a6'; }
    return p >= 70 ? '#1f6feb' : p >= 40 ? '#4da3ff' : p >= 15 ? '#9cc8ff' : '#c9a27a';
  }

  // ---------- Zona nivològica del punt ----------
  function dinsAnell(x, y, a) {
    var dins = false;
    for (var i = 0, j = a.length - 1; i < a.length; j = i++) {
      if (((a[i][1] > y) !== (a[j][1] > y)) && (x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0])) { dins = !dins; }
    }
    return dins;
  }
  function zonaDe(lat, lon) {
    var millor = null, dmin = 1e9;
    D.zones.features.forEach(function (f) {
      var pols = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      pols.forEach(function (p) {
        if (dinsAnell(lon, lat, p[0])) { millor = { nom: f.properties.nom, dins: true }; dmin = -1; }
        if (dmin >= 0) {
          p[0].forEach(function (c) { var d = km(lat, lon, c[1], c[0]); if (d < dmin) { dmin = d; millor = { nom: f.properties.nom, dins: false, km: d }; } });
        }
      });
    });
    return millor;
  }

  // ---------- Neu al voltant del punt, llegida de la capa del mapa (píxels blaus) ----------
  function carregaPixels() {
    var m = actual.mapa; if (!m || !m.capes) { return Promise.resolve(null); }
    return new Promise(function (ok) {
      var im = new Image();
      im.onload = function () {
        try {
          var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
          var cx = c.getContext('2d'); cx.drawImage(im, 0, 0);
          pixels = { w: c.width, h: c.height, d: cx.getImageData(0, 0, c.width, c.height).data, lim: m.limits };
        } catch (e) { pixels = null; }
        ok(pixels);
      };
      im.onerror = function () { ok(null); };
      im.src = m.capes.neu + '?v=' + encodeURIComponent(m.data);
    });
  }
  function neuLocal(lat, lon, radi) {
    if (!pixels) { return null; }
    var s = pixels.lim[0][0], w = pixels.lim[0][1], n = pixels.lim[1][0], e = pixels.lim[1][1];
    if (lat < s || lat > n || lon < w || lon > e) { return null; }
    var px = (lon - w) / (e - w) * pixels.w, py = (n - lat) / (n - s) * pixels.h;
    var rx = radi / (111320 * Math.cos(lat * Math.PI / 180)) / ((e - w) / pixels.w), ry = radi / 110574 / ((n - s) / pixels.h);
    var tot = 0, neu = 0, dubte = 0;
    for (var y = Math.floor(py - ry); y <= Math.ceil(py + ry); y++) {
      for (var x = Math.floor(px - rx); x <= Math.ceil(px + rx); x++) {
        if (x < 0 || y < 0 || x >= pixels.w || y >= pixels.h) { continue; }
        var dx = (x - px) / rx, dy = (y - py) / ry; if (dx * dx + dy * dy > 1) { continue; }
        var i = (y * pixels.w + x) * 4, r = pixels.d[i], g = pixels.d[i + 1], b = pixels.d[i + 2], a = pixels.d[i + 3];
        tot++;
        if (a > 40) { if (b > r + 40) { neu += r < 100 ? 1 : 0.5; } else if (r > 150 && g > 120 && b < 110) { dubte++; } else { neu += 0.5; } }
      }
    }
    return tot ? { neu: 100 * neu / tot, dubte: 100 * dubte / tot } : null;
  }

  // ---------- % nevat a l'altitud i orientació del lloc (perfil del dia de la zona) ----------
  function perfilZona(zona) { var z = actual.zones[zona] || actual.zones["Tota l'àrea"]; return z && z.perfil; }
  function pctFranja(zona, alt, or) {
    var p = perfilZona(zona); if (!p) { return null; }
    var i = Math.max(0, Math.min(p.franges.length - 1, Math.floor((alt - 1000) / 100)));
    var serie = (or && p[or]) || p.total;
    for (var k = i; k >= 0; k--) { if (serie[k] != null) { return serie[k]; } }
    return p.total[i];
  }
  function cotaZona(zona, or) {
    var z = actual.zones[zona] || actual.zones["Tota l'àrea"]; if (!z) { return null; }
    if (or && z.orient && z.orient[or]) { return { cota: z.orient[or].cota, text: z.orient[or].cota_text, or: or }; }
    return { cota: z.cota, text: z.cota_text, or: null };
  }
  function avalua(ll) {
    var z = zonaDe(ll.lat, ll.lon), pf = pctFranja(z.nom, ll.alt, ll.or), loc = z.dins ? neuLocal(ll.lat, ll.lon, 500) : null;
    var pct = pf == null ? (loc ? loc.neu : null) : loc == null ? pf : 0.5 * pf + 0.5 * loc.neu;
    return { zona: z, franja: pf, local: loc, pct: pct == null ? null : Math.round(pct) };
  }
  function frase(p) {
    if (p == null) { return ['Sense dades', 'Aquest punt queda fora de la zona que analitzem.']; }
    if (p >= 70) { return ['Hi trobaràs neu', 'La majoria del terreny d\'aquesta altitud i orientació està nevat.']; }
    if (p >= 40) { return ['Neu probable, a clapes', 'Hi ha neu, però no és contínua: compta amb trams de roca o herba.']; }
    if (p >= 15) { return ['Poca neu', 'Només clapes als racons obacs i a les canals.']; }
    return ['Sense neu', 'A aquesta altitud i orientació el terreny és pràcticament pelat.'];
  }

  // ---------- Mapa per triar ----------
  function capaNeu(m) {
    // A vista general una sola imatge; les peces de 20 m només en apropar-s'hi (comu.js)
    return window.capaNeu(m, { opacity: 0.85, className: 'capa-neu', attribution: 'Neu: Sentinel-2 © Copernicus' });
  }
  function creaMapaTria() {
    mapaTria = L.map('m-mapa', { scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 15 });
    L.tileLayer(ICGC + 'topografic-gris/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC }).addTo(mapaTria);
    if (actual.mapa && actual.mapa.capes) { capaNeu(actual.mapa).addTo(mapaTria); }
    mapaTria.fitBounds(actual.mapa ? actual.mapa.limits : [[42.1, 0.64], [42.86, 2.41]]);
    capaMarques = L.layerGroup().addTo(mapaTria);
    mapaTria.on('click', function (e) { triaPunt(e.latlng.lat, e.latlng.lng); });
    pintaMarques();
  }
  function pintaMarques() {
    capaMarques.clearLayers();
    LLOCS.forEach(function (ll) {
      if (filtre && ll.tipus !== filtre) { return; }
      var mk = L.circleMarker([ll.lat, ll.lon], { radius: ll.tipus === 'cim' ? 7 : 6, weight: 2, color: '#fff', fillColor: color(ll.av.pct), fillOpacity: 1 });
      mk.bindTooltip('<b>' + esc(ll.nom) + '</b><br>' + nf(ll.alt) + ' m · ' + (ll.av.pct == null ? 'sense dades' : ll.av.pct + ' % neu'));
      mk.on('click', function (e) { L.DomEvent.stopPropagation(e); mostra(ll); });
      capaMarques.addLayer(mk);
    });
  }

  // Punt lliure: altitud, orientació i pendent amb el relleu de 30 m del web (punt.js); fora d'aquest
  // relleu (zones baixes), amb 5 altituds d'Open-Meteo (MDE de 90 m)
  function triaPunt(lat, lon) {
    var nom = 'Punt ' + lat.toFixed(4) + ', ' + lon.toFixed(4);
    $('m-cerca').value = '';
    (window.Punt ? window.Punt.relleu(lat, lon) : Promise.resolve(null)).catch(function () { return null; }).then(function (r) {
      if (!r || r.pend == null) { triaPuntMeteo(lat, lon); return; }
      var or = r.pend < 4 ? null : ['N', 'E', 'S', 'O'][Math.round(r.az / 90) % 4];
      mostra({ id: null, nom: nom, tipus: 'punt', lat: lat, lon: lon, alt: Math.round(r.alt), or: or, pendent: r.pend, az: r.az });
    });
  }
  function triaPuntMeteo(lat, lon) {
    var d = 0.0012, lats = [lat, lat + d, lat - d, lat, lat], lons = [lon, lon, lon, lon + d / Math.cos(lat * Math.PI / 180), lon - d / Math.cos(lat * Math.PI / 180)];
    $('m-cerca').value = '';
    json(METEO + 'elevation?latitude=' + lats.map(function (x) { return x.toFixed(5); }).join(',') + '&longitude=' + lons.map(function (x) { return x.toFixed(5); }).join(','))
      .then(function (r) {
        var z = r.elevation, dist = d * 111320 * 2;
        var gx = (z[3] - z[4]) / dist, gy = (z[1] - z[2]) / dist;        // pendent cap a l'est i cap al nord
        var pend = Math.atan(Math.sqrt(gx * gx + gy * gy)) * 180 / Math.PI;
        var az = (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360;     // cap on baixa el vessant
        var or = pend < 4 ? null : ['N', 'E', 'S', 'O'][Math.round(az / 90) % 4];
        mostra({ id: null, nom: 'Punt ' + lat.toFixed(4) + ', ' + lon.toFixed(4), tipus: 'punt', lat: lat, lon: lon, alt: Math.round(z[0]), or: or, pendent: pend, az: az });
      })
      .catch(function () { mostra({ id: null, nom: 'Punt ' + lat.toFixed(4) + ', ' + lon.toFixed(4), tipus: 'punt', lat: lat, lon: lon, alt: 2000, or: null, sensealt: true }); });
  }

  // ---------- La fitxa ----------
  function mostra(ll) {
    actualLloc = ll;
    ll.av = ll.av || avalua(ll);
    var av = ll.av, z = av.zona;
    $('fitxa').hidden = false; $('previsio').hidden = false;
    document.querySelectorAll('.nav-lloc').forEach(function (a) { a.hidden = false; });
    $('f-tipus').textContent = TIPUS[ll.tipus];
    $('f-nom').textContent = ll.tipus === 'punt' ? fw(LW.punt, ll.lat.toFixed(4) + ', ' + ll.lon.toFixed(4)) : ll.nom;
    var sub = [nf(ll.alt) + ' m' + (ll.sensealt ? ' (no s\'ha pogut obtenir l\'altitud)' : '')];
    if (ll.or) { sub.push(fw(ll.tipus === 'punt' ? LW.vessant : LW.orientacio, LW.or[ll.or])); } else if (ll.tipus === 'punt') { sub.push(LW.pla); }
    if (ll.pendent != null) { sub.push('pendent ~' + Math.round(ll.pendent) + '°' + (ll.pendent >= 30 && ll.pendent <= 45 ? ' (pendent típic d\'allaus)' : '')); }
    sub.push(fw(z.dins ? LW.zona : LW.fora, z.nom));
    if (LANG !== 'ca') {
      sub[0] = nfl(ll.alt) + ' m' + (ll.sensealt ? { es: ' (no se ha podido obtener la altitud)', en: ' (altitude not available)' }[LANG] || '' : '');
      noTrad('f-sub', 'f-explica', 'k-cota-d', 'f-nom');
    }
    $('f-sub').textContent = sub.join(' · ');
    history.replaceState(null, '', ll.id ? '#' + ll.id : '#punt=' + ll.lat.toFixed(4) + ',' + ll.lon.toFixed(4));
    try { localStorage.setItem('muntanya', location.hash); } catch (e) {}

    // Veredicte
    var fr = frase(av.pct);
    $('f-arc').setAttribute('stroke-dasharray', (av.pct || 0) + ' 100');
    $('f-arc').setAttribute('stroke', color(av.pct));
    $('f-pct').textContent = av.pct == null ? '–' : av.pct + ' %';
    $('f-frase').textContent = fr[0];
    var exp = LW.fr[frIdx(av.pct)] + ' ', fb = Math.floor(ll.alt / 100) * 100;
    if (av.franja != null) { exp += fw(LW.franja, Math.round(av.franja), fb, fb + 100, ll.or ? fw(LW.orientat, LW.or[ll.or]) : ''); }
    if (av.local) { exp += (av.franja != null ? LW.localI : LW.localHi) + fw(LW.local, Math.round(av.local.neu)) + (av.local.dubte > 10 ? fw(LW.dubte, Math.round(av.local.dubte)) : ''); }
    $('f-explica').textContent = exp + fw(LW.imatge, LANG === 'ca' ? dataCat(actual.data) : dataL(actual.data));
    // Confiança de la xifra (comu.js): dies de la imatge i part visible de la zona, la mateixa regla que la portada
    if (window.confianca) {
      var za = (actual.zones || {})[z.dins ? z.nom : "Tota l'àrea"];
      window.confianca(actual.data, za && za.pct_sense_dades != null ? 100 - za.pct_sense_dades : actual.visible, !z.dins).pinta($('f-confianca'));
    }

    // Cota
    var c = cotaZona(z.nom, ll.or);
    if (c && c.cota) {
      var dif = ll.alt - c.cota;
      $('k-cota').textContent = nf(c.cota) + ' m';
      $('k-cota-d').textContent = (c.or ? fw(LW.vessants, LW.or[c.or]) + ' · ' : '') + fw({ ca: dif >= 0 ? 'el lloc és {0} m per sobre' : 'el lloc és {0} m per sota', es: dif >= 0 ? 'el lugar está {0} m por encima' : 'el lugar está {0} m por debajo', en: dif >= 0 ? 'the place is {0} m above' : 'the place is {0} m below' }[LANG] || '', nfl(Math.abs(dif)));
    } else {
      $('k-cota').textContent = 'Sense cota';
      $('k-cota-d').textContent = c ? (c.or ? fw(LW.vessants, LW.or[c.or]) + ': ' : '') + cotaText(c.text) : '';
    }

    mapaDelLloc(ll);
    grafics(ll);
    gruix(ll);
    bpa(ll);
    webcam(ll);
    previsio(ll);
    if (window.fusioFitxa) { window.fusioFitxa(ll.alt, ll.or, z.nom); }
    $('fitxa').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  var actualLloc = null;
  window.llocMuntanya = function () { return actualLloc; };
  window.actualMuntanya = function () { return actual; };

  function mapaDelLloc(ll) {
    if (!mapaLloc) {
      mapaLloc = L.map('f-mapa', { scrollWheelZoom: false, zoomControl: true, maxZoom: 16 });
      var gris = L.tileLayer(ICGC + 'topografic-gris/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC });
      var orto = L.tileLayer(ICGC + 'orto/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC });
      var topo = L.tileLayer(ICGC + 'topografic/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: ATR_ICGC });
      topo.addTo(mapaLloc);
      var capes = {};
      if (actual.mapa && actual.mapa.capes) { capes['Neu detectada'] = capaNeu(actual.mapa).addTo(mapaLloc); }
      L.control.layers({ 'Topogràfic (ICGC)': topo, 'Topogràfic gris': gris, 'Ortofoto': orto }, capes, { collapsed: true }).addTo(mapaLloc);
      mapaLloc.capaLloc = L.layerGroup().addTo(mapaLloc);
      if (window.Punt) { window.Punt.activa(mapaLloc); }
      $('f-3d').addEventListener('click', function () {
        var l = actualLloc; if (l && window.Punt) { window.Punt.obre3d(l.lat, l.lon, { nom: l.tipus === 'punt' ? '' : l.nom }); }
      });
      $('f-data-mapa').textContent = actual.mapa ? dataCat(actual.mapa.data) : '–';
    }
    mapaLloc.capaLloc.clearLayers();
    L.circle([ll.lat, ll.lon], { radius: 500, color: '#f97316', weight: 2, fill: false, dashArray: '5 5' }).addTo(mapaLloc.capaLloc);
    L.circleMarker([ll.lat, ll.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1 }).addTo(mapaLloc.capaLloc);
    setTimeout(function () { mapaLloc.invalidateSize(); mapaLloc.setView([ll.lat, ll.lon], 13); }, 50);
  }

  function estilGrafic() { var f = fosc(); return { c: f ? '#9aabc2' : '#5b6475', gr: f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)' }; }
  function grafics(ll) {
    var s = estilGrafic(), z = ll.av.zona.nom, p = perfilZona(z), or = ll.or && p && p[ll.or] ? ll.or : 'total';
    var i = Math.max(0, Math.min(p.franges.length - 1, Math.floor((ll.alt - 1000) / 100)));
    while (i > 0 && p[or][i] == null) { i--; }
    $('f-perfil-t').textContent = '% nevat per altitud · ' + z + (or !== 'total' ? ' · ' + fw(LW.vessantsMin, LW.or[or]) : '');
    if (grafPerfil) { grafPerfil.destroy(); }
    grafPerfil = new Chart($('g-perfil'), {
      type: 'bar',
      data: { labels: p.franges.map(function (f) { return f.replace('-', '–') + ' m'; }),
        datasets: [{ data: p[or].map(function (v) { return v == null ? 0 : v; }), borderRadius: 3,
          backgroundColor: p.franges.map(function (f, k) { return k === i ? '#f97316' : (fosc() ? 'rgba(90,162,255,.7)' : 'rgba(31,111,235,.65)'); }) }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, animation: { duration: 400 },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return c.raw + ' % nevat'; } } } },
        scales: { x: { min: 0, max: 100, ticks: { color: s.c, callback: function (v) { return v + ' %'; } }, grid: { color: s.gr } },
                  y: { reverse: true, ticks: { color: s.c, autoSkip: true, font: { size: 10 } }, grid: { display: false } } } }
    });

    // Cota de la temporada (serie.json) amb l'altitud del lloc
    var ara = new Date(actual.data), any = ara.getMonth() >= 7 ? ara.getFullYear() : ara.getFullYear() - 1;
    var ini = new Date(any, 10, 1), fi = new Date(any + 1, 5, 1), inici = any + '-10-01';
    var punts = (D.serie.dies || []).filter(function (d) { return d.data >= inici; }).map(function (d) {
      var zz = d.zones[z]; if (!zz) { return null; }
      var v = or !== 'total' && zz.orient && zz.orient[or] ? zz.orient[or].cota : zz.cota;
      return { x: new Date(d.data).getTime(), y: v == null ? 3100 : Math.min(3100, Math.max(1000, v)) };
    }).filter(Boolean);
    $('f-cota-t').textContent = 'Cota de neu aquesta temporada (' + z + (or !== 'total' ? ', ' + fw(LW.vessantsMin, LW.or[or]) : '') + ') vs. ' + $('f-nom').textContent;
    if (grafCota) { grafCota.destroy(); }
    grafCota = new Chart($('g-cota'), {
      type: 'line',
      data: { datasets: [
        { label: 'Cota de neu', data: punts, borderColor: fosc() ? '#5aa2ff' : '#1f6feb', backgroundColor: 'rgba(31,111,235,.12)', fill: 'end', tension: 0.3, pointRadius: 3, borderWidth: 2 },
        { label: ll.nom + ' (' + nf(ll.alt) + ' m)', data: [{ x: ini.getTime(), y: ll.alt }, { x: fi.getTime(), y: ll.alt }], borderColor: '#f97316', borderDash: [6, 5], pointRadius: 0, borderWidth: 2 }
      ] },
      options: { maintainAspectRatio: false, animation: { duration: 400 }, interaction: { mode: 'nearest', intersect: false },
        plugins: { legend: { labels: { color: s.c, boxWidth: 14 } },
          tooltip: { callbacks: { title: function (it) { var d = new Date(it[0].raw.x); return d.getDate() + ' ' + MESOS[d.getMonth()]; }, label: function (c) { return c.dataset.label.split(' (')[0] + ': ' + nf(c.raw.y) + ' m'; } } } },
        scales: { x: { type: 'time', min: ini.getTime(), max: fi.getTime(), time: { unit: 'month' }, ticks: { color: s.c, callback: function (v) { return MESOS[new Date(v).getMonth()]; } }, grid: { color: s.gr } },
                  y: { min: 1000, max: ll.alt > 3100 ? 3200 : 3100, ticks: { color: s.c, callback: function (v) { return nf(v) + ' m'; } }, grid: { color: s.gr } } } }
    });
  }

  // Gruix: estació XEMA amb gruix de neu més propera (pes a la diferència d'altitud)
  var xema = null;
  function carregaXema() {
    if (xema) { return xema; }
    var desde = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 19);
    xema = socrata(XEMA_DADES, { $select: 'codi_estacio, valor_lectura, data_lectura', $where: "codi_variable='" + V_GRUIX + "' AND data_lectura > '" + desde + "'", $order: 'data_lectura DESC', $limit: 20000 })
      .then(function (r) {
        var series = {}, ult = {};   // sèrie de 2 dies per estació, neta de lectures errònies del sensor; ens quedem l'última bona
        r.forEach(function (l) { (series[l.codi_estacio] = series[l.codi_estacio] || []).unshift({ x: new Date(l.data_lectura.replace(/\.\d+$/, '') + 'Z').getTime(), y: Number(l.valor_lectura) }); });
        Object.keys(series).forEach(function (c) { var s = netejaGruix(series[c]), u = s[s.length - 1]; if (u) { ult[c] = { val: u.y, t: new Date(u.x) }; } });
        var codis = Object.keys(ult); if (!codis.length) { return []; }
        return socrata(XEMA_ESTACIONS, { $where: "codi_estacio in ('" + codis.join("','") + "')", $limit: 500 }).then(function (es) {
          return es.map(function (e) { return { codi: e.codi_estacio, nom: String(e.nom_estacio).replace(/\s*\(.*\)\s*$/, ''), alt: Number(e.altitud), lat: Number(e.latitud), lon: Number(e.longitud), g: ult[e.codi_estacio] }; })
            .filter(function (e) { return isFinite(e.lat) && e.alt >= 1200; });
        });
      });
    return xema;
  }
  function gruix(ll) {
    $('k-gruix').textContent = '…'; $('k-gruix-d').textContent = 'Consultant la XEMA';
    carregaXema().then(function (es) {
      if (actualLloc !== ll) { return; }
      var best = null, sc = 1e9;
      es.forEach(function (e) { var d = km(ll.lat, ll.lon, e.lat, e.lon), s = d + Math.abs(e.alt - ll.alt) / 100; if (s < sc) { sc = s; best = e; best.km = d; } });
      if (!best || best.km > 40) { $('k-gruix').textContent = '–'; $('k-gruix-d').textContent = 'Cap estació amb gruix a prop'; return; }
      var h = Math.round((Date.now() - best.g.t) / 3600000);
      $('k-gruix').innerHTML = nf(best.g.val) + '<span class="unitat">cm</span>';
      $('k-gruix-d').textContent = best.nom + ' (' + nf(best.alt) + ' m, a ' + nf(best.km) + ' km) · fa ' + (h < 1 ? 'menys d\'1 h' : h + ' h');
    }).catch(function () { $('k-gruix').textContent = '–'; $('k-gruix-d').textContent = 'No s\'han pogut obtenir les dades'; });
  }

  // BPA de la zona
  var bpaP = null;
  function bpa(ll) {
    var avui = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    bpaP = bpaP || json(BPA_API + avui + ';1');
    $('k-bpa').textContent = '…'; $('k-bpa-d').textContent = '';
    bpaP.then(function (zones) {
      if (actualLloc !== ll) { return; }
      var clau = norm(ll.av.zona.nom).slice(0, 8);
      var z = (zones || []).filter(function (x) { return norm(x.nom_zona).slice(0, 8) === clau; })[0];
      if (!z) { throw new Error('zona'); }
      var g = Number(z.grau_perill_primari) || 0, g2 = Number(z.grau_perill_secundari) || 0;
      $('k-bpa').innerHTML = g ? '<span class="m-grau g' + g + '" style="background:' + GRAUS[g][1] + '">' + g + '</span> ' + GRAUS[g][0] : 'Sense grau';
      $('k-bpa-d').textContent = g ? (g2 && g2 !== g ? 'Grau secundari ' + g2 + ' · ' : '') + esc(z.nom_zona) : 'Nota informativa: poca neu';
      var probs = (z.problems || []).slice().sort(function (a, b) { return (a.priority || 9) - (b.priority || 9); })
        .map(function (p) { return '<span>' + esc(p.tipus_situacio) + '</span>'; }).join('');
      var txt = [['Perill', z.perill_text], ['Estat del mantell', z.text_estat_mantell], ['Distribució', z.text_distribucio], ['Tendència', z.text_tendencia], ['', z.nota_text]]
        .filter(function (t) { return t[1] && String(t[1]).trim(); })
        .map(function (t) { return '<p>' + (t[0] ? '<b>' + t[0] + ':</b> ' : '') + esc(String(t[1]).trim()) + '</p>'; }).join('');
      $('f-bpa').innerHTML = '<div class="bpa-grau">' + (g ? '<div class="num g' + g + '" style="' + (g < 5 ? 'background:' + GRAUS[g][1] : '') + '">' + g + '</div>' : '<div class="num g0">–</div>') +
        '<div class="nom">' + (g ? GRAUS[g][0] : 'Sense grau') + '<span class="sub">' + esc(z.nom_zona) + ' · butlletí del ' + dataCat(z.databutlleti || avui) + '</span></div></div>' +
        (probs ? '<div class="bpa-problemes">' + probs + '</div>' : '') + (txt ? '<details><summary>Llegeix el butlletí</summary>' + txt + '</details>' : '') +
        '<p class="peu"><a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">Butlletí complet a bpa.icgc.cat →</a></p>';
    }).catch(function () {
      if (actualLloc !== ll) { return; }
      $('k-bpa').textContent = '–'; $('k-bpa-d').textContent = 'Consulta bpa.icgc.cat';
      $('f-bpa').innerHTML = '<p class="carregant">No s\'ha pogut carregar el butlletí d\'aquesta zona. <a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">Obre bpa.icgc.cat</a>.</p>';
    });
  }

  function webcam(ll) {
    var best = null, sc = 1e9;
    WEBCAMS.forEach(function (c) { var d = km(ll.lat, ll.lon, c[2], c[3]), s = d + Math.abs(c[4] - ll.alt) / 150; if (s < sc) { sc = s; best = c; best.km = d; } });
    if (!best || best.km > 35) { $('f-cam').innerHTML = '<p class="carregant">No hi ha cap webcam a prop d\'aquest lloc.</p>'; return; }
    var r = Math.floor(Date.now() / 600000);
    $('f-cam').innerHTML = '<a class="webcam" href="' + CAMS + best[0] + '.jpg?r=' + r + '" target="_blank" rel="noopener" title="Obre la imatge a mida completa">' +
      '<img alt="' + esc(best[1]) + '" src="' + CAMS + best[0] + '-mini.jpg?r=' + r + '" onerror="this.parentNode.innerHTML=\'<p class=carregant>La webcam no respon ara mateix.</p>\'">' +
      '<div class="peu-cam"><b>' + esc(best[1]) + '</b><span>' + nf(best[4]) + ' m · a ' + nf(best.km) + ' km del lloc</span></div></a>' +
      '<p class="peu">Imatge del <a href="https://www.projecte4estacions.com/" target="_blank" rel="noopener">Projecte 4 Estacions</a> (CC BY-NC-SA), s\'actualitza cada pocs minuts.</p>';
  }

  // Previsió Open-Meteo a l'altitud del lloc
  function previsio(ll) {
    $('p-nom').textContent = ll.nom; $('p-alt').textContent = nf(ll.alt) + ' m';
    $('p-dies').innerHTML = '<p class="carregant">Carregant…</p>'; $('k-nova').textContent = '…'; $('k-nova-d').textContent = '';
    var u = METEO + 'forecast?latitude=' + ll.lat.toFixed(4) + '&longitude=' + ll.lon.toFixed(4) + '&elevation=' + ll.alt +
      '&daily=snowfall_sum,precipitation_sum,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max,weather_code' +
      '&hourly=freezing_level_height&timezone=Europe%2FMadrid&forecast_days=4';
    json(u).then(function (r) {
      if (actualLloc !== ll) { return; }
      var d = r.daily, h = r.hourly, total = 0;
      var html = d.time.map(function (t, k) {
        var iso = h.freezing_level_height.filter(function (v, j) { return h.time[j].slice(0, 10) === t && v != null; });
        var isoMin = iso.length ? Math.min.apply(null, iso) : null, isoMax = iso.length ? Math.max.apply(null, iso) : null;
        var neu = d.snowfall_sum[k] || 0; total += neu;
        var dt = new Date(t + 'T12:00:00');
        var nom = k === 0 ? 'Avui' : k === 1 ? 'Demà' : DIES[dt.getDay()] + ' ' + dt.getDate();
        var cel = icona(d.weather_code[k]);
        var ratxa = d.wind_gusts_10m_max[k];
        return '<div class="m-dia' + (neu >= 1 ? ' amb-neu' : '') + '"><span class="m-dia-nom">' + nom + '</span><span class="m-cel" title="' + cel[1] + '">' + cel[0] + '</span>' +
          '<span class="m-neu-nova">' + (neu >= 0.5 ? nf(neu) + ' cm' : '—') + '</span><span class="m-et">neu nova</span>' +
          '<span class="m-temp"><b>' + nf(Math.round(d.temperature_2m_max[k]) || 0) + '°</b> / ' + nf(Math.round(d.temperature_2m_min[k]) || 0) + '°</span>' +
          '<span class="m-linia' + (ratxa >= 60 ? ' fort' : '') + '">Ratxa ' + nf(ratxa) + ' km/h</span>' +
          (isoMin != null ? '<span class="m-linia">0 °C: ' + (Math.round(isoMin / 50) === Math.round(isoMax / 50) ? nf(Math.round(isoMin / 50) * 50) : nf(Math.round(isoMin / 50) * 50) + '–' + nf(Math.round(isoMax / 50) * 50)) + ' m</span>' : '') + '</div>';
      }).join('');
      $('p-dies').innerHTML = html;
      $('k-nova').innerHTML = (total >= 0.5 ? nf(total) : '0') + '<span class="unitat">cm</span>';
      $('k-nova-d').textContent = total >= 10 ? 'Arriba una bona nevada' : total >= 0.5 ? 'Alguna nevada feble' : 'Sense neu nova a la vista';
    }).catch(function (e) {
      if (window.console) { console.warn('previsio', e); }
      if (actualLloc !== ll) { return; }
      $('p-dies').innerHTML = '<p class="carregant">No s\'ha pogut carregar la previsió.</p>'; $('k-nova').textContent = '–';
    });
  }
  function icona(c) {
    if (c == null) { return ['·', '']; }
    if (c >= 71 && c <= 77 || c === 85 || c === 86) { return ['❄', 'Neu']; }
    if (c >= 95) { return ['⛈', 'Tempesta']; }
    if (c >= 51) { return ['🌧', 'Pluja']; }
    if (c === 45 || c === 48) { return ['🌫', 'Boira']; }
    if (c >= 2) { return ['⛅', 'Núvols']; }
    return ['☀', 'Serè'];
  }

  // ---------- Rànquing ----------
  function ranquing() {
    var l = LLOCS.filter(function (x) { return x.av.pct != null; }).sort(function (a, b) { return b.av.pct - a.av.pct || b.alt - a.alt; });
    var VISIBLES = 12;
    $('r-llista').innerHTML = l.map(function (x, k) {
      return '<button type="button" class="m-fila" data-id="' + x.id + '"' + (k >= VISIBLES ? ' hidden' : '') + '><span class="m-pos">' + (k + 1) + '</span>' +
        '<span class="m-nom">' + esc(x.nom) + '<small>' + TIPUS[x.tipus] + ' · ' + nf(x.alt) + ' m</small></span>' +
        '<span class="m-barra"><i style="width:' + x.av.pct + '%;background:' + color(x.av.pct) + '"></i></span><span class="m-val">' + x.av.pct + ' %</span></button>';
    }).join('');
    var mes = $('r-mes');
    if (mes) {
      mes.hidden = l.length <= VISIBLES;
      mes.textContent = 'Mostra\'ls tots (' + l.length + ')';
      mes.onclick = function () {
        Array.prototype.forEach.call($('r-llista').querySelectorAll('.m-fila[hidden]'), function (b) { b.hidden = false; });
        mes.hidden = true;
      };
    }
    Array.prototype.forEach.call($('r-llista').querySelectorAll('.m-fila'), function (b) {
      b.addEventListener('click', function () { mostra(perId(b.getAttribute('data-id'))); });
    });
  }
  function perId(id) { return LLOCS.filter(function (x) { return x.id === id; })[0]; }

  // ---------- Cerca, filtres i enllaços ----------
  function initCerca() {
    var dl = $('m-llista');
    LLOCS.forEach(function (x) { var o = document.createElement('option'); o.value = x.nom; o.label = TIPUS[x.tipus] + ' · ' + nf(x.alt) + ' m'; dl.appendChild(o); });
    function busca() {
      var q = norm($('m-cerca').value); if (!q) { return; }
      var t = LLOCS.filter(function (x) { return norm(x.nom) === q; })[0] || LLOCS.filter(function (x) { return norm(x.nom).indexOf(q) >= 0; })[0];
      if (t) { mostra(t); }
    }
    $('m-cerca').addEventListener('change', busca);
    $('m-cerca').addEventListener('keydown', function (e) { if (e.key === 'Enter') { busca(); } });
    Array.prototype.forEach.call(document.querySelectorAll('.m-filtre'), function (b) {
      b.addEventListener('click', function () {
        filtre = b.getAttribute('data-tipus');
        Array.prototype.forEach.call(document.querySelectorAll('.m-filtre'), function (x) { x.classList.toggle('actiu', x === b); });
        pintaMarques();
      });
    });
    $('f-comparteix').addEventListener('click', function () {
      var b = $('f-comparteix'), u = location.href;
      (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { b.textContent = 'Enllaç copiat ✓'; }, function () { b.textContent = u; })
        .then(function () { setTimeout(function () { b.textContent = 'Copia l\'enllaç'; }, 2500); });
    });
  }
  window.addEventListener('hashchange', function () { if (/^#punt=/.test(location.hash)) { obreHash(location.hash); } });
  function obreHash(h) {
    if (!h || h.length < 2) { return false; }
    var m = h.match(/^#punt=(-?[\d.]+),(-?[\d.]+)$/);
    if (m) { triaPunt(Number(m[1]), Number(m[2])); return true; }
    var ll = perId(h.slice(1)); if (ll) { mostra(ll); return true; }
    return false;
  }

  // ---------- Arrencada ----------
  Promise.all([json('dades/actual.json'), json('dades/serie.json'), json('dades/zones.geojson')]).then(function (r) {
    actual = r[0]; D.serie = r[1]; D.zones = r[2];
    $('m-data-sat').textContent = dataCat(actual.data);
    return carregaPixels();
  }).then(function () {
    LLOCS.forEach(function (x) { x.av = avalua(x); });
    initCerca();
    creaMapaTria();
    ranquing();
    if (!obreHash(location.hash)) {
      var h = null; try { h = localStorage.getItem('muntanya'); } catch (e) {}
      if (h && /^#punt=/.test(h) === false && perId(h.slice(1))) { var ll = perId(h.slice(1)); mostra(ll); window.scrollTo(0, 0); }
    }
  }).catch(function (e) {
    $('m-mapa').innerHTML = '<p class="carregant">No s\'han pogut carregar les dades de neu (' + esc(e.message) + ').</p>';
  });
})();
