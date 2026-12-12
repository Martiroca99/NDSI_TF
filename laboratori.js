/* Laboratori de dades: compara variables, zones, temporades i fonts.
   Tot es calcula al navegador amb els mateixos JSON que la resta del web (cap crida a Earth Engine).
   Regles del web: Sentinel-2 primer; MODIS i ERA5-Land només com a context; BETA a les estimacions no validades. */
(function () {
  'use strict';
  var ZONA_TOTA = "Tota l'àrea";
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var NOMS_BONS = { 'Ribagor�ana': 'Ribagorçana', 'Puigpedr�s': 'Puigpedrós', 'Cad�': 'Cadí', 'Moixer�': 'Moixeró' };
  var DIA = 86400000, MAX_CORBES = 6;
  var PAS_COMP = 2, N_COMP = 106;            // com a la portada: cada 2 dies de l'1 de novembre a l'1 de juny
  var MIN_PCT_COTA = 2, MIN_R2_COTA = 0.7;   // com a la portada: la cota només es dona si és fiable
  var PAL_C = ['#1f6feb', '#e8590c', '#2f9e44', '#7048e8', '#c2255c', '#0c8599'];
  var PAL_F = ['#5aa2ff', '#ff8a65', '#69db7c', '#9775fa', '#f06595', '#3bc9db'];
  var BETA = '<a class="beta" href="com-funciona.html#estat-validacio" title="Estimació encara no validada. Mira l\'estat de validació de cada dada.">BETA</a>';

  // ---------- frases amb valors: es tradueixen aquí (els textos fixos els tradueix i18n/idioma.js amb i18n/*.json)
  var IDI = (document.documentElement.lang || 'ca').slice(0, 2);
  var FR = {
    'Sense valor habitual (no es dibuixa en mode diferència): {0}.': ['Sin valor habitual (no se dibuja en modo diferencia): {0}.', 'No usual value (not drawn in difference mode): {0}.'],
    'Sense valor habitual: {0}.': ['Sin valor habitual: {0}.', 'No usual value: {0}.'],
    'Com a màxim es poden combinar dues unitats: {0} ({1}) no es dibuixa.': ['Como máximo se pueden combinar dos unidades: {0} ({1}) no se dibuja.', 'At most two units can be combined: {0} ({1}) is not drawn.'],
    'Sense dades: {0}.': ['Sin datos: {0}.', 'No data: {0}.'],
    'La franja ombrejada és el rang habitual (8 de cada 10 temporades).': ['La franja sombreada es el rango habitual (8 de cada 10 temporadas).', 'The shaded band is the usual range (8 out of 10 seasons).'],
    'MODIS i ERA5-Land són context climàtic: la xifra de referència del web és la de Sentinel-2.': ['MODIS y ERA5-Land son contexto climático: la cifra de referencia de la web es la de Sentinel-2.', 'MODIS and ERA5-Land are climate context: the reference figure on this site is the Sentinel-2 one.'],
    'Algunes dades són estimacions': ['Algunos datos son estimaciones', 'Some data are estimates'],
    'Diferència amb l\'habitual: {0}': ['Diferencia con lo habitual: {0}', 'Difference from usual: {0}'],
    'r de Pearson = {0} ({1} temporades acabades): {2}. Relació no vol dir causa.': ['r de Pearson = {0} ({1} temporadas terminadas): {2}. Relación no significa causa.', 'Pearson r = {0} ({1} completed seasons): {2}. Correlation does not mean causation.'],
    'relació forta, van junts': ['relación fuerte, van juntos', 'strong relationship, they move together'],
    'relació forta, van al revés': ['relación fuerte, van al revés', 'strong relationship, they move in opposite directions'],
    'relació moderada, van junts': ['relación moderada, van juntos', 'moderate relationship, they move together'],
    'relació moderada, van al revés': ['relación moderada, van al revés', 'moderate relationship, they move in opposite directions'],
    'relació feble o cap': ['relación débil o nula', 'weak or no relationship'],
    'Calen almenys 5 temporades acabades per calcular la relació.': ['Hacen falta al menos 5 temporadas terminadas para calcular la relación.', 'At least 5 completed seasons are needed to compute the relationship.'],
    'Eix vertical:': ['Eje vertical:', 'Vertical axis:'],
    'Eix horitzontal:': ['Eje horizontal:', 'Horizontal axis:'],
    '{0} per temporada · {1}': ['{0} por temporada · {1}', '{0} by season · {1}'],
    '{0} vs. {1} · {2}': ['{0} vs. {1} · {2}', '{0} vs. {1} · {2}'],
    'Carregant {0} temporades MODIS…': ['Cargando {0} temporadas MODIS…', 'Loading {0} MODIS seasons…'],
    '{0} (diferència {1})': ['{0} (diferencia {1})', '{0} (difference {1})'],
    'fins al {0}': ['hasta el {0}', 'up to {0}'],
    'Fins al {0}, la temporada {1} s\'assembla més a {2}': ['Hasta el {0}, la temporada {1} se parece más a {2}', 'Up to {0}, the {1} season looks most like {2}'],
    ', després a {0}': [', después a {0}', ', then {0}'],
    ' i {0}': [' y {0}', ' and {0}'],
    'No hi ha cap altra temporada amb prou dies per comparar.': ['No hay ninguna otra temporada con suficientes días para comparar.', 'No other season has enough days to compare.'],
    'La diferència mitjana amb {0} és de {1}, un {2} % del valor mitjà de {3} en aquests dies.': ['La diferencia media con {0} es de {1}, un {2} % del valor medio de {3} en estos días.', 'The mean difference with {0} is {1}, {2} % of the mean value of {3} over these days.'],
    'Diferència mitjana entre les corbes de l\'1 de novembre al {0}: com més petita, més semblants. La barra més curta és la temporada més semblant. És una comparació, no una previsió.': ['Diferencia media entre las curvas del 1 de noviembre al {0}: cuanto más pequeña, más parecidas. La barra más corta es la temporada más parecida. Es una comparación, no una previsión.', 'Mean difference between the curves from 1 November to {0}: the smaller, the more alike. The shortest bar is the most similar season. It is a comparison, not a forecast.'],
    'Diferència mitjana entre les corbes de l\'1 d\'octubre al {0}: com més petita, més semblants. La barra més curta és la temporada més semblant. És una comparació, no una previsió.': ['Diferencia media entre las curvas del 1 de octubre al {0}: cuanto más pequeña, más parecidas. La barra más corta es la temporada más parecida. Es una comparación, no una previsión.', 'Mean difference between the curves from 1 October to {0}: the smaller, the more alike. The shortest bar is the most similar season. It is a comparison, not a forecast.'],
    'Sentinel-2 interpolat cada 2 dies, com a la portada.': ['Sentinel-2 interpolado cada 2 días, como en la portada.', 'Sentinel-2 interpolated every 2 days, as on the home page.'],
    'MODIS és context climàtic (des del 2000, menys detall); la xifra de referència del web és la de Sentinel-2.': ['MODIS es contexto climático (desde 2000, menos detalle); la cifra de referencia de la web es la de Sentinel-2.', 'MODIS is climate context (since 2000, less detail); the reference figure on this site is the Sentinel-2 one.'],
    'cap': ['ninguno', 'none'],
    'Consultant les estacions de la XEMA…': ['Consultando las estaciones de la XEMA…', 'Querying XEMA stations…'],
    'Terreny nevat, Sentinel-2 (%) · {0}': ['Terreno nevado, Sentinel-2 (%) · {0}', 'Snow-covered ground, Sentinel-2 (%) · {0}'],
    'Gruix estimat (S2 + XEMA, BETA) · setmana del {0}': ['Espesor estimado (S2 + XEMA, BETA) · semana del {0}', 'Estimated depth (S2 + XEMA, BETA) · week of {0}'],
    'No s\'han pogut consultar les estacions de la XEMA per al {0}.': ['No se han podido consultar las estaciones de la XEMA para el {0}.', 'XEMA stations could not be queried for {0}.'],
    'La XEMA encara no té lectures del {0} entre les 09:00 i les 12:59 UTC.': ['La XEMA aún no tiene lecturas del {0} entre las 09:00 y las 12:59 UTC.', 'XEMA has no readings yet for {0} between 09:00 and 12:59 UTC.'],
    'Mitjana de les estacions XEMA · {0}': ['Media de las estaciones XEMA · {0}', 'Mean of XEMA stations · {0}'],
    'sense estacions': ['sin estaciones', 'no stations'],
    '{0} estació': ['{0} estación', '{0} station'],
    '{0} estacions': ['{0} estaciones', '{0} stations'],
    'Més de {0} m': ['Más de {0} m', 'Above {0} m'],
    '{0} cm de mitjana (de {1} a {2} cm): {3}': ['{0} cm de media (de {1} a {2} cm): {3}', '{0} cm on average ({1} to {2} cm): {3}'],
    '{0}: per sobre de 2.000 m, les estacions marquen uns {1} cm de mitjana (de {2} a {3} cm segons l\'estació).': ['{0}: por encima de 2.000 m, las estaciones marcan unos {1} cm de media (de {2} a {3} cm según la estación).', '{0}: above 2,000 m, stations show about {1} cm on average ({2} to {3} cm depending on the station).'],
    '{0}: cap estació de més de 2.000 m amb dades.': ['{0}: ninguna estación de más de 2.000 m con datos.', '{0}: no station above 2,000 m with data.'],
    'Són {0} cm més que el {1}.': ['Son {0} cm más que el {1}.', 'That is {0} cm more than on {1}.'],
    'Són {0} cm menys que el {1}.': ['Son {0} cm menos que el {1}.', 'That is {0} cm less than on {1}.'],
    'Igual que el {1}.': ['Igual que el {1}.', 'The same as on {1}.'],
    'Punts: cada estació a la seva altitud. Zona blava: % del terreny nevat que veu Sentinel-2 a cada franja de 100 m (eix de dalt).': ['Puntos: cada estación a su altitud. Zona azul: % del terreno nevado que ve Sentinel-2 en cada franja de 100 m (eje de arriba).', 'Points: each station at its altitude. Blue area: % of snow-covered ground seen by Sentinel-2 in each 100 m band (top axis).'],
    'Línia lila: gruix estimat per franges de 200 m, orientatiu': ['Línea lila: espesor estimado por franjas de 200 m, orientativo', 'Purple line: estimated depth in 200 m bands, indicative'],
    'Gruix estimat per a tota l\'àrea, setmana del {0}: uns {1} cm a 1.500 m, {2} cm a 2.000 m i {3} cm per sobre de 2.200 m.': ['Espesor estimado para toda el área, semana del {0}: unos {1} cm a 1.500 m, {2} cm a 2.000 m y {3} cm por encima de 2.200 m.', 'Estimated depth for the whole area, week of {0}: about {1} cm at 1,500 m, {2} cm at 2,000 m and {3} cm above 2,200 m.'],
    'El gruix estimat parteix de les estacions de més de 2.100 m i és orientatiu.': ['El espesor estimado parte de las estaciones de más de 2.100 m y es orientativo.', 'The estimated depth is based on stations above 2,100 m and is indicative.'],
    'Gruix estimat (BETA) · {0}': ['Espesor estimado (BETA) · {0}', 'Estimated depth (BETA) · {0}'],
    'Estacions XEMA (cm) · {0}': ['Estaciones XEMA (cm) · {0}', 'XEMA stations (cm) · {0}'],
    'Nevat S2 (%) · {0}': ['Nevado S2 (%) · {0}', 'Snow-covered S2 (%) · {0}'],
    'Gruix mesurat a les estacions XEMA (cm) · {0}': ['Espesor medido en las estaciones XEMA (cm) · {0}', 'Depth measured at XEMA stations (cm) · {0}'],
    'No hi ha dades per a aquest dia.': ['No hay datos para este día.', 'No data for this day.'],
    'Altitud (m)': ['Altitud (m)', 'Altitude (m)'],
    'nevat': ['nevado', 'snow-covered'],
    'Gruix de neu (cm)': ['Espesor de nieve (cm)', 'Snow depth (cm)'],
    'Terreny nevat, Sentinel-2 (%)': ['Terreno nevado, Sentinel-2 (%)', 'Snow-covered ground, Sentinel-2 (%)'],
    '{0}: {1} estacions de la XEMA amb dades. La que en té més és {2} ({3} m), amb {4} cm.': ['{0}: {1} estaciones de la XEMA con datos. La que tiene más es {2} ({3} m), con {4} cm.', '{0}: {1} XEMA stations with data. The deepest is {2} ({3} m), with {4} cm.'],
    'Per sobre de 2.000 m, de {0} a {1} cm.': ['Por encima de 2.000 m, de {0} a {1} cm.', 'Above 2,000 m, from {0} to {1} cm.'],
    'Les estacions mesuren un sol punt: el vent pot escombrar o acumular la neu. Dades de la XEMA (Meteocat), consultades en directe.': ['Las estaciones miden un solo punto: el viento puede barrer o acumular la nieve. Datos de la XEMA (Meteocat), consultados en directo.', 'Stations measure a single point: wind can scour or pile up snow. XEMA data (Meteocat), queried live.'],
    'El gruix estimat per franja és orientatiu': ['El espesor estimado por franja es orientativo', 'The estimated depth per band is indicative'],
    'Estació': ['Estación', 'Station'],
    'Altitud': ['Altitud', 'Altitude'],
    'Diferència': ['Diferencia', 'Difference'],
    'Gruix de neu per cota · {0}': ['Espesor de nieve por cota · {0}', 'Snow depth by altitude · {0}'],
    'Temporades semblants a {0} · {1}': ['Temporadas parecidas a {0} · {1}', 'Seasons similar to {0} · {1}'],
    'La neu en xifres · Laboratori de dades · {0}': ['La nieve en cifras · Laboratorio de datos · {0}', 'Snow in Numbers · Data lab · {0}'],
    'Fonts: {0}': ['Fuentes: {0}', 'Sources: {0}'],
    'Llicència: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/) · Cita: Roca Camps, M. La neu en xifres. https://martiroca99.github.io/nivomarti/': ['Licencia: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/) · Cita: Roca Camps, M. La neu en xifres. https://martiroca99.github.io/nivomarti/', 'Licence: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/) · Cite: Roca Camps, M. La neu en xifres. https://martiroca99.github.io/nivomarti/']
  };
  function F(k) {
    var a = Array.prototype.slice.call(arguments, 1), t = FR[k] && IDI !== 'ca' ? FR[k][IDI === 'es' ? 0 : 1] : k;
    return t.replace(/\{(\d)\}/g, function (x, i) { return a[i]; });
  }
  // Text d'una nota: cada frase en un <span> perquè el traductor les trobi senceres
  // Noms fixos (variables i indicadors) traduïts abans de combinar-los amb valors
  function tt(t) { return window.tradueix ? window.tradueix(t) : t; }
  function frases(l) { return l.filter(function (x, i, a) { return x && a.indexOf(x) === i; }).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' '); }

  // ---------- utilitats
  function netejaNom(n) { Object.keys(NOMS_BONS).forEach(function (k) { n = n.split(k).join(NOMS_BONS[k]); }); return n; }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function num(x, d) { return x == null || isNaN(x) ? '–' : Number(x).toLocaleString('ca-ES', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); }
  function parseData(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function mesDia(x) { var d = typeof x === 'number' ? new Date(x) : parseData(x); return d.getDate() + ' ' + MESOS[d.getMonth()]; }
  function dataLlarga(s) { var d = parseData(s); return d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + d.getFullYear(); }
  function nomTemp(a) { a = Number(a); return a + '-' + String(a + 1).slice(-2); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  // Temporada d'una data: de l'1 d'agost al 31 de juliol (sèries) …
  function tempDe(d) { var a = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); return m >= 8 ? a : a - 1; }
  // … i la de la portada per als càlculs Sentinel-2 cada 2 dies (rànquing, habitual): de novembre a octubre
  function tempS2(d) { var a = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); return m >= 11 ? a : a - 1; }
  // Totes les temporades es dibuixen sobre un calendari de referència (oct. 2003 – jul. 2004, amb 29 de febrer)
  function xRef(d) { var m = Number(d.slice(5, 7)); return new Date(m >= 8 ? 2003 : 2004, m - 1, Number(d.slice(8, 10))).getTime(); }
  function sumaDies(d, n) { var x = parseData(d); x.setDate(x.getDate() + n); return iso(x); }
  function colors() {
    var f = fosc();
    return { pal: f ? PAL_F : PAL_C, text: f ? '#dfe7f2' : '#1d2330', suau: f ? '#9aabc2' : '#5b6475', gris: f ? '#9aabc2' : '#6b7280',
             reixa: f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)' };
  }
  function perZona(obj, z) {
    if (!obj) { return null; }
    if (obj[z]) { return obj[z]; }
    var k = Object.keys(obj).filter(function (x) { return netejaNom(x) === z; })[0];
    return k ? obj[k] : null;
  }

  // ---------- dades (cada fitxer es baixa una sola vegada)
  var cau = {};
  function carrega(f) {
    if (!cau[f]) { cau[f] = fetch(f, { cache: 'no-cache' }).then(function (r) { if (!r.ok) { throw new Error(f); } return r.json(); }); }
    return cau[f];
  }
  var D = {};          // resum, serie, alta, valid
  var zones = [];
  function clima(a) { return carrega('dades/clima/temporada_' + a + '.json'); }
  function validacio(a) { return carrega('dades/validacio/temporada_' + a + '.json'); }

  // ---------- catàleg de variables (ordre = ordre dels menús: Sentinel-2 primer)
  var FONTS = [
    ['s2', 'Sentinel-2 · font principal (des del 2017)'],
    ['xema', 'Estacions XEMA · mesura directa'],
    ['alta', 'Aigua a la neu: Sentinel-2 + XEMA (BETA)'],
    ['modis', 'MODIS · context climàtic (des del 2000)'],
    ['era5', 'ERA5-Land · model, context climàtic']
  ];
  var CURT = { s2: 'Sentinel-2', xema: 'XEMA', alta: 'S2 + XEMA', modis: 'MODIS', era5: 'ERA5-Land' };
  var VARS = [
    { k: 's2_km2', f: 's2', nom: 'Superfície nevada', u: 'km²', dec: 0, hab: 's2', punts: true },
    { k: 's2_pct', f: 's2', nom: '% de la zona nevat', u: '%', dec: 1, hab: 's2', punts: true },
    { k: 's2_cota', f: 's2', nom: 'Cota de neu (50 %)', u: 'm', dec: 0, or: true, punts: true },
    { k: 'est', f: 'xema', nom: "Gruix de neu a l'estació", u: 'cm', dec: 0, est: true },
    { k: 'iso', f: 'xema', nom: 'Isoterma de 0 °C', u: 'm', dec: 0, tota: true, hab: 'isoterma' },
    { k: 'alta_mm', f: 'alta', nom: 'Aigua a la neu', u: 'mm', dec: 1, beta: true, punts: true },
    { k: 'alta_hm3', f: 'alta', nom: 'Aigua a la neu (volum)', u: 'hm³', dec: 1, beta: true, punts: true },
    { k: 'modis_pct', f: 'modis', nom: '% de superfície nevada', u: '%', dec: 1, or: true, hab: 'neu' },
    { k: 'modis_alb', f: 'modis', nom: 'Albedo de la neu', u: '%', dec: 1, beta: true, hab: 'albedo' },
    { k: 'era5_swe', f: 'era5', nom: 'Aigua a la neu', u: 'mm', dec: 1, hab: 'swe' },
    { k: 'era5_neu', f: 'era5', nom: 'Neu caiguda', u: 'mm/dia', dec: 1 },
    { k: 'era5_fusio', f: 'era5', nom: 'Fusió', u: 'mm/dia', dec: 1 },
    { k: 'era5_t', f: 'era5', nom: 'Temperatura mitjana', u: '°C', dec: 1, hab: 't' }
  ];
  var VAR = {}; VARS.forEach(function (v) { VAR[v.k] = v; });
  var ORIENT = [['t', 'Totes les orientacions'], ['N', 'Nord'], ['E', 'Est'], ['S', 'Sud'], ['O', 'Oest']];

  function tempsVar(v) {
    if (v.f === 's2') {
      var t = []; D.serie.dies.forEach(function (d) { var a = tempDe(d.data); if (t.indexOf(a) < 0) { t.push(a); } });
      return t.sort();
    }
    if (v.f === 'alta') { return D.alta ? Object.keys(D.alta.temporades).map(Number).sort() : []; }
    if (v.f === 'xema' && v.est) { return D.valid ? D.valid.temporades.map(function (s) { return Number(s.slice(0, 4)); }) : []; }
    return D.resum.temporades.slice();
  }
  function estacions() { return D.valid ? D.valid.estacions.slice().sort(function (a, b) { return b.alt - a.alt; }) : []; }
  function nomEst(codi) { var e = estacions().filter(function (x) { return x.codi === codi; })[0]; return e ? e.nom.replace(/ \([\d.]+ m\)/, '') + ' (' + num(e.alt) + ' m)' : codi; }

  // ---------- sèries d'una corba: [{x (calendari de referència), y, d (data real)}]
  function cotaS2(q, o) {
    if (!q || q.pct_nevat == null || q.pct_nevat < MIN_PCT_COTA || (q.r2 != null && q.r2 < MIN_R2_COTA)) { return null; }
    if (o === 't') { return q.cota; }
    return q.orient && q.orient[o] ? q.orient[o].cota : null;
  }
  function deVector(ini, v) {
    var out = [];
    (v || []).forEach(function (y, i) { if (y != null) { var d = sumaDies(ini, i); out.push({ x: xRef(d), y: y, d: d }); } });
    return out;
  }
  function dadesCorba(c) {
    var v = VAR[c.v], z = zones[c.z], a = c.a;
    if (v.f === 's2') {
      return Promise.resolve(D.serie.dies.filter(function (d) { return tempDe(d.data) === a; }).map(function (d) {
        var q = d.zones[z]; if (!q) { return null; }
        var y = v.k === 's2_km2' ? (q.neu_est_ha == null ? null : q.neu_est_ha / 100) : v.k === 's2_pct' ? q.pct_nevat : cotaS2(q, c.o);
        return y == null ? null : { x: xRef(d.data), y: y, d: d.data };
      }).filter(Boolean));
    }
    if (v.f === 'alta') {
      var t = D.alta && D.alta.temporades[String(a)], s = t && perZona(t.zones, z), area = perZona(D.alta.arees_km2, z);
      if (!s) { return Promise.resolve([]); }
      return Promise.resolve(t.dies.map(function (d, i) {
        var mm = s.mm[i]; if (mm == null) { return null; }
        return { x: xRef(d), y: v.k === 'alta_mm' ? mm : mm * area / 1000, d: d };
      }).filter(Boolean));
    }
    if (v.est) {
      return validacio(a).then(function (t) {
        var pts = (t.modis || []).filter(function (r) { return r[0] === c.e && r[2] != null; })
          .map(function (r) { return { x: parseData(r[1]).getTime(), y: r[2] }; });
        if (window.netejaGruix) { pts = window.netejaGruix(pts, { finestra: 3 * DIA, marge: 15, margeVora: 40 }); }
        return pts.map(function (p) { var d = iso(new Date(p.x)); return { x: xRef(d), y: p.y, d: d }; });
      });
    }
    return clima(a).then(function (t) {
      if (v.k === 'iso') { return deVector(t.inici, t.xema && t.xema.isoterma); }
      if (v.f === 'modis') {
        var mz = perZona(t.modis && t.modis.zones, z) || {};
        return deVector(t.inici, v.k === 'modis_alb' ? mz.albedo : c.o === 't' ? mz.total : mz[c.o]);
      }
      var ez = perZona(t.era5, z) || {};
      return deVector(t.inici, ez[{ era5_swe: 'swe', era5_neu: 'neu', era5_fusio: 'fusio', era5_t: 't' }[v.k]]);
    });
  }

  // ---------- Sentinel-2 interpolat cada 2 dies des de l'1 de novembre (el mateix càlcul que la portada)
  function valS2(q, camp) { return q == null ? null : camp === 'km2' ? (q.neu_est_ha == null ? null : q.neu_est_ha / 100) : q.pct_nevat; }
  function interpS2(zona, a, camp) {
    var ini = Date.UTC(a, 10, 1);
    var pts = D.serie.dies.filter(function (d) { return tempS2(d.data) === a && valS2(d.zones[zona], camp) != null; })
      .map(function (d) { var p = d.data.split('-'); return [(Date.UTC(+p[0], +p[1] - 1, +p[2]) - ini) / DIA, valS2(d.zones[zona], camp)]; });
    if (pts.length < 3) { return null; }
    if (pts[0][0] > 0) { pts.unshift([0, 0]); }
    var out = [], j = 0;
    for (var i = 0; i <= N_COMP; i++) {
      var x = i * PAS_COMP;
      while (j < pts.length - 2 && pts[j + 1][0] < x) { j++; }
      var p = pts[j], q = pts[j + 1];
      if (x < pts[0][0] || x > pts[pts.length - 1][0]) { out.push(null); continue; }
      out.push(q[0] === p[0] ? p[1] : p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]));
    }
    return out;
  }
  function tempsS2() { var t = []; D.serie.dies.forEach(function (d) { var a = tempS2(d.data); if (t.indexOf(a) < 0) { t.push(a); } }); return t.sort(); }
  function actualS2() { return tempS2(D.serie.dies[D.serie.dies.length - 1].data); }
  function dataGrid(a, i) { return sumaDies(a + '-11-01', i * PAS_COMP); }

  // ---------- l'habitual d'una corba: {nom, mitjana: [{x,y}], p10, p90, f(data) → valor}
  function habitual(c) {
    var v = VAR[c.v], z = v.tota ? ZONA_TOTA : zones[c.z];
    if (!v.hab || (v.or && c.o !== 't')) { return null; }
    if (v.hab === 's2') {
      var camp = v.k === 's2_km2' ? 'km2' : 'pct', act = actualS2();
      var altres = tempsS2().filter(function (t) { return t !== c.a && t !== act; }).map(function (t) { return interpS2(z, t, camp); }).filter(Boolean);
      var mj = [];
      for (var i = 0; i <= N_COMP; i++) {
        var vals = altres.map(function (s) { return s[i]; }).filter(function (x) { return x != null; });
        mj.push(vals.length >= 3 ? vals.reduce(function (p, q) { return p + q; }, 0) / vals.length : null);
      }
      if (!mj.some(function (x) { return x != null; })) { return null; }
      return { nom: 'Habitual Sentinel-2 (mitjana d\'altres temporades)', curt: 'S2',
        mitjana: mj.map(function (y, i) { return { x: xRef(dataGrid(2003, i)), y: y }; }),
        f: function (d) {
          var a = tempS2(d), k = (Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(a, 10, 1)) / DIA / PAS_COMP;
          if (k < 0 || k > N_COMP) { return null; }
          var i0 = Math.floor(k), i1 = Math.min(N_COMP, i0 + 1), y0 = mj[i0], y1 = mj[i1];
          return y0 == null || y1 == null ? null : y0 + (y1 - y0) * (k - i0);
        } };
    }
    var cz = perZona(D.resum.clima, z), cl = cz && cz[v.hab];
    if (!cl || !cl.mitjana) { return null; }
    var idx = {}; D.resum.dies_clima.forEach(function (md, i) { idx[md] = i; });
    var p = D.resum.periode_clima, per = p ? p[0] + '–' + (p[1] + 1) : '';
    function serieClima(arr) { return arr ? D.resum.dies_clima.map(function (md, i) { return { x: xRef((Number(md.slice(0, 2)) >= 8 ? '2003-' : '2004-') + md), y: arr[i] }; }) : null; }
    return { nom: 'Habitual ' + CURT[v.f] + ' ' + per, curt: CURT[v.f], mitjana: serieClima(cl.mitjana), p10: serieClima(cl.p10), p90: serieClima(cl.p90),
      f: function (d) { var i = idx[d.slice(5)]; return i == null ? null : cl.mitjana[i]; } };
  }

  // ---------- estat (es guarda a l'adreça per poder compartir el gràfic)
  var E = { m: 's', gd: null, gd2: null, gz: 0, corbes: [], h: false, dif: false, tx: 'any', ty: 'dies_neu', tz: 0, pa: null, pz: 0, pf: 's2' };
  function llegeixAdreca() {
    var h = location.hash.replace(/^#/, ''); if (!h || h.indexOf('=') < 0) { return false; }
    var q = {}; h.split('&').forEach(function (p) { var kv = p.split('='); q[kv[0]] = decodeURIComponent(kv[1] || ''); });
    if (q.m) { E.m = q.m; }
    if (q.c) {
      E.corbes = q.c.split('~').map(function (s) {
        var p = s.split('.'), v = VAR[p[0]]; if (!v) { return null; }
        var c = { v: p[0], z: 0, o: 't', e: null, a: null };
        if (v.est) { c.e = p[1]; } else { c.z = Math.max(0, Math.min(zones.length - 1, Number(p[1]) || 0)); }
        c.o = v.or && /^[tNESO]$/.test(p[2]) ? p[2] : 't';
        var ts = tempsVar(v);
        c.a = p[3] === 'a' ? ts[ts.length - 1] : p[3] === 'a1' ? ts[ts.length - 2] : Number(p[3]);
        if (ts.indexOf(c.a) < 0) { c.a = ts[ts.length - 1]; }
        return c;
      }).filter(Boolean).slice(0, MAX_CORBES);
    }
    E.h = q.h === '1'; E.dif = q.d === '1';
    if (q.x && (q.x === 'any' || IND[q.x])) { E.tx = q.x; }
    if (q.y && IND[q.y]) { E.ty = q.y; }
    if (q.z != null && q.z !== '') { E.tz = E.pz = Math.max(0, Math.min(zones.length - 1, Number(q.z) || 0)); }
    if (q.a) { E.pa = q.a === 'a' ? null : Number(q.a); }
    if (q.f === 'modis' || q.f === 's2') { E.pf = q.f; }
    if (q.z != null && q.z !== '') { E.gz = E.pz; }
    if (/^\d{4}-\d\d-\d\d$/.test(q.dia || '')) { E.gd = q.dia; }
    if (/^\d{4}-\d\d-\d\d$/.test(q.dia2 || '')) { E.gd2 = q.dia2; }
    return true;
  }
  function adreca() {
    var p = ['m=' + E.m];
    if (E.m === 's') {
      p.push('c=' + E.corbes.map(function (c) { return [c.v, VAR[c.v].est ? c.e : c.z, c.o, c.a].join('.'); }).join('~'));
      if (E.h) { p.push('h=1'); } if (E.dif) { p.push('d=1'); }
    } else if (E.m === 't') { p.push('x=' + E.tx, 'y=' + E.ty, 'z=' + E.tz); }
    else if (E.m === 'g') { p.push('z=' + (E.gz || 0)); if (E.gd) { p.push('dia=' + E.gd); } if (E.gd2) { p.push('dia2=' + E.gd2); } }
    else { p.push('z=' + E.pz, 'f=' + E.pf); if (E.pa != null) { p.push('a=' + E.pa); } }
    return p.join('&');
  }
  function desaAdreca() { try { history.replaceState(null, '', location.pathname + location.search + '#' + adreca()); } catch (e) {} }

  // ---------- gràfics
  var grafics = {};
  function dibuixa(id, cfg) {
    if (grafics[id]) { grafics[id].destroy(); }
    grafics[id] = new Chart($(id), cfg);
    return grafics[id];
  }
  function eixCalendari(min, max) {
    var c = colors();
    return { type: 'time', min: min, max: max, grid: { color: c.reixa },
      afterBuildTicks: function (scale) {
        var estret = scale.chart.width < 560, t = [], d = new Date(scale.min); d.setDate(1);
        if (d.getTime() < scale.min) { d.setMonth(d.getMonth() + 1); }
        for (; d.getTime() <= scale.max; d.setMonth(d.getMonth() + 1)) {
          t.push({ value: d.getTime() });
          var d15 = new Date(d.getFullYear(), d.getMonth(), 15).getTime(); if (!estret && d15 <= scale.max) { t.push({ value: d15 }); }
        }
        scale.ticks = t;
      },
      ticks: { color: c.suau, autoSkip: false, maxRotation: 0, callback: function (v) { return mesDia(v); } } };
  }
  // Línia vertical (per marcar «fins avui» a les temporades semblants)
  var liniaVertical = { id: 'liniaVertical', afterDatasetsDraw: function (ch) {
    var o = ch.options.plugins.liniaVertical; if (!o || o.x == null) { return; }
    var x = ch.scales.x.getPixelForValue(o.x), a = ch.chartArea, g = ch.ctx;
    if (x < a.left || x > a.right) { return; }
    g.save(); g.strokeStyle = colors().gris; g.setLineDash([4, 4]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, a.top); g.lineTo(x, a.bottom); g.stroke();
    g.setLineDash([]); g.fillStyle = colors().suau; g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'right';
    g.fillText(o.text || '', x - 4, a.top + 12); g.restore();
  } };
  function opcionsBase() {
    var c = colors();
    return {
      locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      elements: { point: { radius: 0, hoverRadius: 4, hitRadius: 6 }, line: { borderWidth: 1.6, cubicInterpolationMode: 'monotone' } },
      plugins: { legend: { display: true, position: 'bottom', labels: { color: c.text, usePointStyle: true, pointStyle: 'line', boxWidth: 26,
        filter: function (it, d) { return !d.datasets[it.datasetIndex].amagaLlegenda; } } } },
      scales: {}
    };
  }
  function eixY(u, dreta, c) {
    return { position: dreta ? 'right' : 'left', title: { display: true, text: u, color: c.suau }, ticks: { color: c.suau }, grid: { color: c.reixa, drawOnChartArea: !dreta } };
  }

  // ================= MODE 1: sèries dia a dia
  function lloc(c) { var v = VAR[c.v]; return v.est ? nomEst(c.e) : v.tota ? ZONA_TOTA : zones[c.z]; }
  function etiqueta(c) {
    var v = VAR[c.v], o = v.or && c.o !== 't' ? ' ' + c.o : '';
    return tt(v.nom) + o + ' (' + CURT[v.f] + (v.beta ? ', BETA' : '') + ') · ' + lloc(c) + ' · ' + nomTemp(c.a);
  }
  // Llegenda curta: només el que canvia d'una corba a l'altra (la resta ja és al títol i a l'eix)
  function etiquetaCurta(c, totes) {
    var dif = function (f) { return totes.some(function (x) { return f(x) !== f(totes[0]); }); };
    var nomV = function (x) { var v = VAR[x.v]; return tt(v.nom) + (v.or && x.o !== 't' ? ' ' + x.o : '') + ' (' + CURT[v.f] + (v.beta ? ', BETA' : '') + ')'; };
    var tros = [];
    if (totes.length === 1 || dif(nomV)) { tros.push(nomV(c)); }
    if (totes.length === 1 || dif(lloc)) { tros.push(lloc(c)); }
    if (totes.length === 1 || dif(function (x) { return x.a; })) { tros.push(nomTemp(c.a)); }
    return tros.length ? tros.join(' · ') : etiqueta(c);
  }
  function opcioVar(sel, valor) {
    sel.innerHTML = FONTS.map(function (f) {
      return '<optgroup label="' + esc(f[1]) + '">' + VARS.filter(function (v) { return v.f === f[0]; }).map(function (v) {
        return '<option value="' + v.k + '"' + (v.k === valor ? ' selected' : '') + '>' + esc(tt(v.nom) + (v.beta ? ' (BETA)' : '') + ' · ' + v.u + ' · ' + CURT[v.f]) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }
  function filaCorba(c, i) {
    var v = VAR[c.v], col = colors().pal[i % 6], ts = tempsVar(v);
    var div = document.createElement('div'); div.className = 'lab-corba'; div.dataset.i = i;
    var h = '<span class="lab-color" style="background:' + col + '"></span>' +
      '<label><span class="lab-et">Variable</span><select data-c="v"></select></label>';
    if (v.est) {
      h += '<label><span class="lab-et">Estació</span><select data-c="e">' + estacions().map(function (e) {
        return '<option value="' + e.codi + '"' + (e.codi === c.e ? ' selected' : '') + '>' + esc(nomEst(e.codi)) + '</option>'; }).join('') + '</select></label>';
    } else if (!v.tota) {
      h += '<label><span class="lab-et">Zona</span><select data-c="z">' + zones.map(function (z, k) {
        return '<option value="' + k + '"' + (k === c.z ? ' selected' : '') + '>' + esc(z) + '</option>'; }).join('') + '</select></label>';
    } else { h += '<label><span class="lab-et">Zona</span><select disabled><option>' + esc(ZONA_TOTA) + '</option></select></label>'; }
    if (v.or) {
      h += '<label><span class="lab-et">Orientació</span><select data-c="o">' + ORIENT.map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === c.o ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
    }
    h += '<label><span class="lab-et">Temporada</span><select data-c="a">' + ts.slice().reverse().map(function (a) {
      return '<option value="' + a + '"' + (a === c.a ? ' selected' : '') + '>' + nomTemp(a) + '</option>'; }).join('') + '</select></label>';
    h += '<button type="button" class="lab-treu" data-treu title="Treu aquesta corba" aria-label="Treu aquesta corba">×</button>';
    div.innerHTML = h;
    opcioVar(div.querySelector('[data-c="v"]'), c.v);
    return div;
  }
  function pintaCorbes() {
    var cont = $('s-corbes'); cont.innerHTML = '';
    E.corbes.forEach(function (c, i) { cont.appendChild(filaCorba(c, i)); });
    cont.querySelectorAll('[data-treu]').forEach(function (b) { b.hidden = E.corbes.length < 2; });
    $('s-afegeix').hidden = E.corbes.length >= MAX_CORBES;
    $('s-habitual').checked = E.h; $('s-dif').checked = E.dif;
  }
  $('s-corbes').addEventListener('change', function (e) {
    var s = e.target.closest('select[data-c]'); if (!s) { return; }
    var i = Number(s.closest('.lab-corba').dataset.i), c = E.corbes[i], k = s.dataset.c;
    if (k === 'v') {
      var v = VAR[s.value], ts = tempsVar(v);
      c.v = s.value; if (!v.or) { c.o = 't'; }
      if (v.est && !c.e) { c.e = (estacions()[0] || {}).codi; }
      if (ts.indexOf(c.a) < 0) { c.a = ts[ts.length - 1]; }
    } else if (k === 'z') { c.z = Number(s.value); } else if (k === 'a') { c.a = Number(s.value); } else { c[k] = s.value; }
    pintaCorbes(); pintaSeries();
  });
  $('s-corbes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-treu]'); if (!b) { return; }
    E.corbes.splice(Number(b.closest('.lab-corba').dataset.i), 1); pintaCorbes(); pintaSeries();
  });
  $('s-afegeix').addEventListener('click', function () {
    var u = E.corbes[E.corbes.length - 1], c = u ? { v: u.v, z: u.z, o: u.o, e: u.e, a: u.a } : { v: 's2_km2', z: 0, o: 't', e: null, a: null };
    var ts = tempsVar(VAR[c.v]), k = ts.indexOf(c.a);
    c.a = k > 0 ? ts[k - 1] : ts[ts.length - 1];       // per defecte, la temporada anterior
    E.corbes.push(c); pintaCorbes(); pintaSeries();
  });
  $('s-habitual').addEventListener('change', function () { E.h = this.checked; pintaSeries(); });
  $('s-dif').addEventListener('change', function () { E.dif = this.checked; pintaSeries(); });

  var exportS = null;
  function pintaSeries() {
    desaAdreca();
    var c = colors(), corbes = E.corbes.slice(), nota = [], fonts = {};
    $('s-buit').hidden = false; $('s-buit-t').textContent = 'Carregant…';
    Promise.all(corbes.map(function (cb) { return dadesCorba(cb).catch(function () { return []; }); })).then(function (series) {
      var unitats = [], ds = [], min = Infinity, max = -Infinity, files = [], beta = false, ctx = false;
      corbes.forEach(function (cb, i) {
        var v = VAR[cb.v], pts = series[i], hab = habitual(cb), col = c.pal[i % 6];
        var u = (E.dif ? 'Δ ' : '') + v.u;
        if (E.dif) {
          if (!hab) { nota.push(F('Sense valor habitual (no es dibuixa en mode diferència): {0}.', tt(v.nom) + ' (' + CURT[v.f] + ')')); return; }
          pts = pts.map(function (p) { var h = hab.f(p.d); return h == null ? null : { x: p.x, y: p.y - h, d: p.d }; }).filter(Boolean);
        }
        var eix = unitats.indexOf(u);
        if (eix < 0) {
          if (unitats.length >= 2) { nota.push(F('Com a màxim es poden combinar dues unitats: {0} ({1}) no es dibuixa.', tt(v.nom), u)); return; }
          unitats.push(u); eix = unitats.length - 1;
        }
        fonts[CURT[v.f]] = 1; if (v.beta) { beta = true; } if (v.f === 'modis' || v.f === 'era5') { ctx = true; }
        if (!pts.length) { nota.push(F('Sense dades: {0}.', etiqueta(cb))); }
        pts.forEach(function (p) { min = Math.min(min, p.x); max = Math.max(max, p.x); files.push([etiqueta(cb), p.d, p.y, u]); });
        ds.push({ label: etiquetaCurta(cb, corbes), data: pts, borderColor: col, backgroundColor: col, yAxisID: eix ? 'y1' : 'y', spanGaps: true,
          pointRadius: v.punts ? 2.5 : 0, borderWidth: i === 0 ? 2.2 : 1.7, unitat: v.u, dec: v.dec, order: 1 });
        if (E.h && !E.dif && hab) {
          var clau = cb.v + cb.z + cb.o;
          if (!ds.some(function (d) { return d.clauHab === clau; })) {
            var g = c.gris;
            ds.push({ label: hab.nom + (v.tota || !corbes.some(function (x) { return x.z !== cb.z; }) ? '' : ' · ' + lloc(cb)), clauHab: clau, data: hab.mitjana, borderColor: g, backgroundColor: g, borderDash: [6, 4], borderWidth: 1.4,
              yAxisID: eix ? 'y1' : 'y', spanGaps: true, unitat: v.u, dec: v.dec, order: 2, pointRadius: 0 });
            if (hab.p10 && hab.p90) {
              ds.push({ label: 'p90', data: hab.p90, borderWidth: 0, pointRadius: 0, backgroundColor: col + '22', fill: '+1', yAxisID: eix ? 'y1' : 'y', amagaLlegenda: true, amagaTooltip: true, order: 3 });
              ds.push({ label: 'p10', data: hab.p10, borderWidth: 0, pointRadius: 0, fill: false, yAxisID: eix ? 'y1' : 'y', amagaLlegenda: true, amagaTooltip: true, order: 3 });
              nota.push(F('La franja ombrejada és el rang habitual (8 de cada 10 temporades).'));
            }
          }
        } else if (E.h && !E.dif && !hab) { nota.push(F('Sense valor habitual: {0}.', tt(v.nom) + ' (' + CURT[v.f] + ')')); }
      });
      if (!isFinite(min)) { $('s-buit').hidden = false; $('s-buit-t').textContent = 'No hi ha dades per a aquesta combinació.'; if (grafics['g-lab-s']) { grafics['g-lab-s'].destroy(); delete grafics['g-lab-s']; } $('s-nota').innerHTML = frases(nota); return; }
      $('s-buit').hidden = true;
      var d0 = new Date(min); d0.setDate(1); var d1 = new Date(max); d1.setMonth(d1.getMonth() + 1, 1);
      var o = opcionsBase();
      o.scales.x = eixCalendari(d0.getTime(), d1.getTime());
      o.scales.y = eixY(unitats[0], false, c);
      if (unitats[1]) { o.scales.y1 = eixY(unitats[1], true, c); }
      o.plugins.tooltip = { filter: function (it) { return !it.dataset.amagaTooltip; }, callbacks: {
        title: function (it) { var r = it.length && it[0].raw; return r && r.d ? dataLlarga(r.d) : it.length ? mesDia(it[0].parsed.x) : ''; },
        label: function (it) { return it.dataset.label + ': ' + num(it.parsed.y, it.dataset.dec) + ' ' + (E.dif ? 'Δ ' : '') + it.dataset.unitat; } } };
      dibuixa('g-lab-s', { type: 'line', data: { datasets: ds }, options: o });
      var txt = [];
      if (ctx) { txt.push(F('MODIS i ERA5-Land són context climàtic: la xifra de referència del web és la de Sentinel-2.')); }
      txt = txt.concat(nota.filter(function (x, i, a) { return a.indexOf(x) === i; }));
      $('s-nota').innerHTML = frases(txt) + (beta ? ' <span>' + F('Algunes dades són estimacions') + '</span> ' + BETA : '');
      var uniq = function (f) { return corbes.map(f).filter(function (x, i, a) { return a.indexOf(x) === i; }); };
      var titol = uniq(function (cb) { var v = VAR[cb.v]; return tt(v.nom) + (v.or && cb.o !== 't' ? ' ' + cb.o : '') + ' (' + CURT[v.f] + ')'; }).join(' / ') + ' · ' + uniq(lloc).join(', ') + ' · ' + uniq(function (cb) { return nomTemp(cb.a); }).join(', ');
      if (E.dif) { titol = F('Diferència amb l\'habitual: {0}', titol); }
      $('s-titol').textContent = titol;
      exportS = { titol: titol, canvas: $('g-lab-s'),
        fonts: Object.keys(fonts), cap: ['corba', 'data', 'valor', 'unitat'], files: files };
    });
  }

  // ================= MODE 2: temporada a temporada
  var INDS = [
    { k: 's2_mitjana', f: 's2', nom: 'Superfície nevada mitjana', u: 'km²', desc: 'Superfície nevada mitjana entre l\'1 de novembre i l\'1 de juny (Sentinel-2, com al rànquing de la portada).' },
    { k: 's2_max', f: 's2', nom: 'Superfície nevada màxima', u: 'km²', desc: 'La superfície nevada més gran vista en una imatge Sentinel-2 de la temporada.' },
    { k: 'alta_max', f: 'alta', nom: "Màxim d'aigua a la neu", u: 'mm', dec: 1, beta: true, desc: "El màxim setmanal d'aigua a la neu de la millor estimació (Sentinel-2 + XEMA), des del 2021." },
    { k: 'isoterma_hivern', f: 'xema', nom: "Isoterma de 0 °C d'hivern", u: 'm', tota: true, desc: 'Altitud mitjana de l\'isoterma de 0 °C de desembre a març (estacions XEMA). Només per a tota l\'àrea.' },
    { k: 'dies_neu', f: 'modis', nom: 'Dies de neu', u: 'dies', desc: 'Nombre mitjà de dies que un punt de la zona ha estat nevat (de l\'1 d\'octubre al 31 de juliol).' },
    { k: 'dies_50', f: 'modis', nom: 'Dies amb més de mitja zona nevada', u: 'dies', desc: 'Dies en què més de la meitat de la zona era nevada.' },
    { k: 'sup_max_km2', f: 'modis', nom: 'Superfície màxima', u: 'km²', desc: 'La superfície nevada més gran de la temporada (MODIS).' },
    { k: 'inici', f: 'modis', nom: 'Arribada de la neu', data: true, desc: 'Primer dia en què la superfície nevada arriba a la meitat del màxim de la temporada.' },
    { k: 'data_max', f: 'modis', nom: 'Dia de la superfície màxima', data: true, desc: 'Dia en què la superfície nevada va ser més gran.' },
    { k: 'fusio', f: 'modis', nom: 'Data de fusió', data: true, desc: 'Primer dia en què la superfície nevada baixa definitivament per sota de la meitat del màxim.' },
    { k: 'vel_fusio_km2_dia', f: 'modis', nom: 'Velocitat de fusió', u: 'km²/dia', dec: 1, desc: 'Superfície nevada que es perd cada dia mentre es fon, entre el 80 % i el 20 % del màxim.' },
    { k: 'albedo_primavera', f: 'modis', nom: 'Albedo de primavera', u: '%', dec: 1, beta: true, desc: 'Albedo mitjà de la neu al març i l\'abril. Com més baix, més bruta o envellida és la neu.' },
    { k: 'swe_max_mm', f: 'era5', nom: 'Aigua màxima a la neu', u: 'mm', desc: 'El màxim d\'aigua emmagatzemada a la neu de la temporada, en mm (ERA5-Land).' },
    { k: 'swe_max_hm3', f: 'era5', nom: 'Aigua màxima a la neu (volum)', u: 'hm³', desc: 'El màxim d\'aigua emmagatzemada a la neu de la temporada, en hm³ (ERA5-Land).' },
    { k: 'data_swe_max', f: 'era5', nom: "Dia del màxim d'aigua", data: true, desc: 'Dia en què la neu guardava més aigua (ERA5-Land).' },
    { k: 'fi_neu_swe', f: 'era5', nom: "Fi de l'aigua a la neu", data: true, desc: 'Primer dia, després del màxim, en què l\'aigua a la neu baixa del 10 % del màxim (ERA5-Land).' },
    { k: 'fusio_mm_dia', f: 'era5', nom: 'Fusió mitjana', u: 'mm/dia', dec: 1, desc: 'Aigua que perd la neu cada dia de mitjana, des del màxim fins que en queda el 10 % (ERA5-Land).' },
    { k: 'neu_caiguda_mm', f: 'era5', nom: 'Neu caiguda', u: 'mm', desc: 'Total de neu caiguda a la temporada, en mm d\'aigua (ERA5-Land).' },
    { k: 't_hivern', f: 'era5', nom: "Temperatura d'hivern", u: '°C', dec: 1, desc: 'Temperatura mitjana a 2 m per sobre dels 1.000 m, de desembre a febrer (ERA5-Land).' }
  ];
  var IND = { any: { k: 'any', nom: 'Temporada', u: '' } }; INDS.forEach(function (x) { IND[x.k] = x; });
  function opcionsInd(sel, valor, ambAny) {
    sel.innerHTML = (ambAny ? '<option value="any"' + (valor === 'any' ? ' selected' : '') + '>Temporada (any)</option>' : '') + FONTS.map(function (f) {
      var l = INDS.filter(function (x) { return x.f === f[0]; }); if (!l.length) { return ''; }
      return '<optgroup label="' + esc(f[1]) + '">' + l.map(function (x) {
        return '<option value="' + x.k + '"' + (x.k === valor ? ' selected' : '') + '>' + esc(tt(x.nom) + (x.beta ? ' (BETA)' : '') + (x.u ? ' · ' + x.u : '')) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }
  // Valors de cada temporada: {any: {k: valor}} (les dates, en dies des de l'1 d'octubre)
  function valorsTemporada(z) {
    var out = {}, act = actualS2();
    D.resum.temporades.forEach(function (a) {
      var ind = perZona(D.resum.indicadors[a] || {}, z) || {}, indT = perZona(D.resum.indicadors[a] || {}, ZONA_TOTA) || {}, r = { complet: !!indT.complet };
      INDS.forEach(function (x) {
        if (x.f !== 'modis' && x.f !== 'era5' && x.k !== 'isoterma_hivern') { return; }
        var v = (x.tota ? indT : ind)[x.k];
        if (v == null) { return; }
        r[x.k] = x.data ? Math.round((parseData(v) - new Date(a, 9, 1)) / DIA) : v;
      });
      out[a] = r;
    });
    tempsS2().forEach(function (a) {
      var si = interpS2(z, a, 'km2'); if (!si) { return; }
      var v = si.filter(function (x) { return x != null; }), mx = 0;
      D.serie.dies.forEach(function (d) { var q = d.zones[z]; if (tempS2(d.data) === a && q && q.neu_est_ha != null && q.neu_est_ha / 100 > mx) { mx = q.neu_est_ha / 100; } });
      out[a] = out[a] || {}; out[a].s2_mitjana = v.reduce(function (p, q) { return p + q; }, 0) / v.length; out[a].s2_max = mx;
      if (a === act) { out[a].enCursS2 = true; }
    });
    if (D.alta) {
      Object.keys(D.alta.temporades).forEach(function (a) {
        var s = perZona(D.alta.temporades[a].zones, z), v = s ? s.mm.filter(function (x) { return x != null; }) : [];
        if (v.length) { out[a] = out[a] || {}; out[a].alta_max = Math.max.apply(null, v); }
      });
    }
    var ult = D.resum.temporades[D.resum.temporades.length - 1];
    Object.keys(out).forEach(function (a) { out[a].enCurs = Number(a) === ult || Number(a) === act; });
    return out;
  }
  function fmtInd(x, v) {
    if (v == null) { return '–'; }
    if (x.k === 'any') { return nomTemp(v); }
    if (x.data) { return mesDia(new Date(2003, 9, 1 + Math.round(v)).getTime()); }
    return num(v, x.dec) + (x.u ? ' ' + x.u : '');
  }
  function pearson(p) {
    var n = p.length; if (n < 5) { return null; }
    var mx = 0, my = 0; p.forEach(function (q) { mx += q[0]; my += q[1]; }); mx /= n; my /= n;
    var sxy = 0, sxx = 0, syy = 0; p.forEach(function (q) { sxy += (q[0] - mx) * (q[1] - my); sxx += (q[0] - mx) * (q[0] - mx); syy += (q[1] - my) * (q[1] - my); });
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  }
  var ordreT = { k: 'any', desc: true }, exportT = null;
  ['t-x', 't-y', 't-zona'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      E.tx = $('t-x').value; E.ty = $('t-y').value; E.tz = Number($('t-zona').value); pintaTemporades();
    });
  });
  $('t-cap').addEventListener('click', function (e) {
    var th = e.target.closest('th[data-k]'); if (!th) { return; }
    if (ordreT.k === th.dataset.k) { ordreT.desc = !ordreT.desc; } else { ordreT.k = th.dataset.k; ordreT.desc = true; }
    pintaTemporades();
  });
  function pintaTemporades() {
    desaAdreca();
    opcionsInd($('t-x'), E.tx, true); opcionsInd($('t-y'), E.ty, false); $('t-zona').value = E.tz;
    var X = IND[E.tx], Y = IND[E.ty], z = (X.tota || Y.tota) ? ZONA_TOTA : zones[E.tz], c = colors();
    $('t-zona').disabled = !!(X.tota || Y.tota);
    var vals = valorsTemporada(z), anys = Object.keys(vals).map(Number).sort();
    var files = anys.map(function (a) { var r = vals[a]; return { a: a, x: X.k === 'any' ? a : r[X.k], y: r[Y.k], enCurs: r.enCurs }; })
      .filter(function (f) { return f.x != null && f.y != null; });
    if (!files.length) {
      $('t-buit').hidden = false; $('t-buit-t').textContent = 'No hi ha cap temporada amb aquests dos indicadors.';
      if (grafics['g-lab-t']) { grafics['g-lab-t'].destroy(); delete grafics['g-lab-t']; }
      $('t-files').innerHTML = ''; $('t-nota').textContent = ''; return;
    }
    $('t-buit').hidden = true;
    var a0 = files[0].a, a1 = files[files.length - 1].a;
    var colorAny = function (a) { var t = a1 === a0 ? 1 : (a - a0) / (a1 - a0); return fosc() ? 'rgba(90,162,255,' + (0.35 + 0.65 * t).toFixed(2) + ')' : 'rgba(31,111,235,' + (0.3 + 0.7 * t).toFixed(2) + ')'; };
    var acabades = files.filter(function (f) { return !f.enCurs; }), enCurs = files.filter(function (f) { return f.enCurs; });
    var punt = function (f) { return { x: f.x, y: f.y, a: f.a }; };
    var ds = [{ label: 'Temporades acabades', data: acabades.map(punt), pointRadius: 5, pointHoverRadius: 7, showLine: X.k === 'any', borderColor: c.gris + '88', borderWidth: 1,
      pointBackgroundColor: acabades.map(function (f) { return colorAny(f.a); }), pointBorderColor: acabades.map(function (f) { return colorAny(f.a); }) }];
    if (enCurs.length) { ds.push({ label: 'Temporada en curs (encara no ha acabat)', data: enCurs.map(punt), pointRadius: 6, pointStyle: 'circle', borderColor: '#e8590c', pointBorderColor: '#e8590c', pointBorderWidth: 2, pointBackgroundColor: 'transparent', backgroundColor: 'transparent' }); }
    var eixInd = function (x, pos) {
      var o = { position: pos, title: { display: true, text: x.k === 'any' ? 'Temporada' : tt(x.nom) + (x.u ? ' (' + x.u + ')' : ''), color: c.suau }, ticks: { color: c.suau }, grid: { color: c.reixa } };
      if (x.data || x.k === 'any') { o.ticks.callback = function (v) { return fmtInd(x, v); }; }
      if (x.k === 'any') { o.ticks.stepSize = 2; o.ticks.callback = function (v) { return v % 1 ? '' : nomTemp(v); }; }
      return o;
    };
    var r = pearson(acabades.map(function (f) { return [f.x, f.y]; })), txt = [];
    if (r != null && X.k !== 'any') {     // recta de mínims quadrats (només temporades acabades)
      var n = acabades.length, mx = 0, my = 0, sxy = 0, sxx = 0, xmin = Infinity, xmax = -Infinity;
      acabades.forEach(function (f) { mx += f.x / n; my += f.y / n; xmin = Math.min(xmin, f.x); xmax = Math.max(xmax, f.x); });
      acabades.forEach(function (f) { sxy += (f.x - mx) * (f.y - my); sxx += (f.x - mx) * (f.x - mx); });
      var pend = sxy / sxx, rec = function (x) { return { x: x, y: my + pend * (x - mx) }; };
      ds.push({ label: 'Recta de regressió', type: 'line', data: [rec(xmin), rec(xmax)], borderColor: c.gris, borderDash: [6, 4], borderWidth: 1.3, pointRadius: 0, pointHitRadius: 0, order: 3 });
    }
    dibuixa('g-lab-t', { type: 'scatter', data: { datasets: ds }, options: {
      locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
      plugins: { legend: { position: 'bottom', labels: { color: c.text, usePointStyle: true } },
        tooltip: { filter: function (it) { return it.raw && it.raw.a != null; }, callbacks: { title: function (it) { return it.length ? nomTemp(it[0].raw.a) : ''; },
          label: function (it) { return (X.k === 'any' ? '' : tt(X.nom) + ': ' + fmtInd(X, it.raw.x) + ' · ') + tt(Y.nom) + ': ' + fmtInd(Y, it.raw.y); } } } },
      scales: { x: eixInd(X, 'bottom'), y: eixInd(Y, 'left') } } });
    if (X.k !== 'any') {
      txt.push(r == null ? F('Calen almenys 5 temporades acabades per calcular la relació.') :
        F('r de Pearson = {0} ({1} temporades acabades): {2}. Relació no vol dir causa.', num(r, 2), acabades.length,
          F(Math.abs(r) >= 0.7 ? (r > 0 ? 'relació forta, van junts' : 'relació forta, van al revés') : Math.abs(r) >= 0.4 ? (r > 0 ? 'relació moderada, van junts' : 'relació moderada, van al revés') : 'relació feble o cap')));
    }
    txt.push(F('Eix vertical:'), tt(Y.desc)); if (X.k !== 'any') { txt.push(F('Eix horitzontal:'), tt(X.desc)); }
    if (X.f === 'modis' || X.f === 'era5' || Y.f === 'modis' || Y.f === 'era5') { txt.push(F('MODIS i ERA5-Land són context climàtic: la xifra de referència del web és la de Sentinel-2.')); }
    $('t-nota').innerHTML = frases(txt) + (X.beta || Y.beta ? ' <span>' + F('Algunes dades són estimacions') + '</span> ' + BETA : '');
    // taula
    var cols = [{ k: 'any', nom: 'Temporada' }, { k: 'y', nom: tt(Y.nom) }].concat(X.k === 'any' ? [] : [{ k: 'x', nom: tt(X.nom) }]);
    $('t-cap').innerHTML = cols.map(function (x) { return '<th data-k="' + x.k + '" class="ordenable' + (ordreT.k === x.k ? ' actiu' : '') + '">' + esc(tt(x.nom)) + (ordreT.k === x.k ? (ordreT.desc ? ' ▼' : ' ▲') : '') + '</th>'; }).join('');
    var ord = files.slice().sort(function (p, q) { var k = ordreT.k === 'any' ? 'a' : ordreT.k, d = (p[k] - q[k]) * (ordreT.desc ? -1 : 1); return d || q.a - p.a; });
    $('t-files').innerHTML = ord.map(function (f) {
      return '<tr><td>' + nomTemp(f.a) + (f.enCurs ? ' <span class="en-curs">en curs</span>' : '') + '</td><td>' + fmtInd(Y, f.y) + '</td>' + (X.k === 'any' ? '' : '<td>' + fmtInd(X, f.x) + '</td>') + '</tr>';
    }).join('');
    var fts = {}; [X, Y].forEach(function (x) { if (x.f) { fts[CURT[x.f]] = 1; } });
    exportT = { titol: X.k === 'any' ? F('{0} per temporada · {1}', tt(Y.nom), z) : F('{0} vs. {1} · {2}', tt(Y.nom), tt(X.nom), z), canvas: $('g-lab-t'), fonts: Object.keys(fts),
      cap: ['temporada', E.ty + (Y.u ? ' (' + Y.u + ')' : '')].concat(X.k === 'any' ? [] : [E.tx + (X.u ? ' (' + X.u + ')' : '')]).concat(['en_curs']),
      files: files.map(function (f) { var row = [nomTemp(f.a), Y.data ? sumaDies(f.a + '-10-01', f.y) : f.y]; if (X.k !== 'any') { row.push(X.data ? sumaDies(f.a + '-10-01', f.x) : f.x); } row.push(f.enCurs ? 'sí' : 'no'); return row; }) };
  }

  // ================= MODE 3: temporades semblants
  var exportP = null;
  ['p-temp', 'p-zona', 'p-font'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      if (id === 'p-font') { E.pf = $('p-font').value; E.pa = null; } else { E.pa = Number($('p-temp').value); }
      E.pz = Number($('p-zona').value); pintaSemblants();
    });
  });
  function seriesSemblants(z) {
    if (E.pf === 's2') {
      var out = {}; tempsS2().forEach(function (a) { var s = interpS2(z, a, 'km2'); if (s) { out[a] = s; } });
      return Promise.resolve({ s: out, u: 'km²', dec: 0, x: function (a, i) { return xRef(dataGrid(a, i)); }, d: function (a, i) { return dataGrid(a, i); }, min: 10 });
    }
    $('p-buit').hidden = false; $('p-buit-t').textContent = F('Carregant {0} temporades MODIS…', D.resum.temporades.length);
    return Promise.all(D.resum.temporades.map(function (a) { return clima(a).catch(function () { return null; }); })).then(function (ts) {
      var out = {}, ini = {};
      ts.forEach(function (t) { if (!t) { return; } var mz = perZona(t.modis && t.modis.zones, z); if (mz && mz.total) { out[t.temporada] = mz.total; ini[t.temporada] = t.inici; } });
      return { s: out, u: '%', dec: 1, x: function (a, i) { return xRef(sumaDies(ini[a], i)); }, d: function (a, i) { return sumaDies(ini[a], i); }, min: 20 };
    });
  }
  function pintaSemblants() {
    var z = zones[E.pz], c = colors();
    $('p-font').value = E.pf; $('p-zona').value = E.pz;
    seriesSemblants(z).then(function (R) {
      var anys = Object.keys(R.s).map(Number).sort();
      $('p-temp').innerHTML = anys.slice().reverse().map(function (a) { return '<option value="' + a + '">' + nomTemp(a) + '</option>'; }).join('');
      if (E.pa == null || anys.indexOf(E.pa) < 0) { E.pa = anys[anys.length - 1]; }
      $('p-temp').value = E.pa; desaAdreca();
      var T = R.s[E.pa], L = -1; for (var i = T.length - 1; i >= 0; i--) { if (T[i] != null) { L = i; break; } }
      var nT = 0; for (i = 0; i <= L; i++) { if (T[i] != null) { nT++; } }
      if (nT < R.min) {
        $('p-buit').hidden = false; $('p-buit-t').textContent = 'Aquesta temporada encara té massa pocs dies amb dades per comparar-la.';
        if (grafics['g-lab-p']) { grafics['g-lab-p'].destroy(); delete grafics['g-lab-p']; }
        $('p-llista').innerHTML = ''; $('p-veredicte').textContent = ''; $('p-nota').textContent = ''; exportP = null; return;
      }
      var rank = anys.filter(function (a) { return a !== E.pa; }).map(function (a) {
        var s = R.s[a], suma = 0, n = 0;
        for (var k = 0; k <= L; k++) { if (T[k] != null && s[k] != null) { suma += Math.abs(T[k] - s[k]); n++; } }
        return n >= 0.8 * nT ? { a: a, d: suma / n } : null;
      }).filter(Boolean).sort(function (p, q) { return p.d - q.d; });
      $('p-buit').hidden = true;
      var top = rank.slice(0, 3), pal = c.pal;
      var serieDs = function (a) { return R.s[a].map(function (y, k) { return y == null ? null : { x: R.x(a, k), y: y, d: R.d(a, k) }; }).filter(Boolean); };
      var ds = [{ label: nomTemp(E.pa), data: serieDs(E.pa), borderColor: pal[0], backgroundColor: pal[0], borderWidth: 3, order: 0, spanGaps: true }];
      top.forEach(function (r, k) { ds.push({ label: F('{0} (diferència {1})', nomTemp(r.a), num(r.d, R.dec) + ' ' + R.u), data: serieDs(r.a), borderColor: pal[k + 1], backgroundColor: pal[k + 1], borderWidth: 1.6, order: 1, spanGaps: true }); });
      var o = opcionsBase(), fiX = R.x(E.pa, L);
      o.scales.x = eixCalendari(new Date(2003, E.pf === 's2' ? 10 : 9, 1).getTime(), new Date(2004, E.pf === 's2' ? 5 : 6, E.pf === 's2' ? 1 : 31).getTime());
      o.scales.y = eixY(R.u, false, c); o.scales.y.min = 0;
      o.plugins.liniaVertical = { x: fiX, text: F('fins al {0}', mesDia(fiX)) };
      o.plugins.tooltip = { callbacks: { title: function (it) { var r = it.length && it[0].raw; return r && r.d ? dataLlarga(r.d) : ''; },
        label: function (it) { return it.dataset.label.split(' (')[0] + ': ' + num(it.parsed.y, R.dec) + ' ' + R.u; } } };
      dibuixa('g-lab-p', { type: 'line', data: { datasets: ds }, options: o, plugins: [liniaVertical] });
      var dataFi = R.d(E.pa, L);
      var bS = function (a) { return '<b>' + nomTemp(a) + '</b>'; };
      $('p-veredicte').innerHTML = rank.length ? '<span>' + F('Fins al {0}, la temporada {1} s\'assembla més a {2}', esc(dataLlarga(dataFi)), bS(E.pa), bS(rank[0].a)) +
        (rank[1] ? F(', després a {0}', nomTemp(rank[1].a)) + (rank[2] ? F(' i {0}', nomTemp(rank[2].a)) : '') : '') + '.</span>' : '<span>' + F('No hi ha cap altra temporada amb prou dies per comparar.') + '</span>';
      var vT = T.slice(0, L + 1).filter(function (y) { return y != null; }), mT = vT.reduce(function (p, q) { return p + q; }, 0) / vT.length;
      if (rank.length && mT > 0) { $('p-veredicte').innerHTML += ' <span class="lab-mida">' + F('La diferència mitjana amb {0} és de {1}, un {2} % del valor mitjà de {3} en aquests dies.', nomTemp(rank[0].a), num(rank[0].d, R.dec) + ' ' + R.u, num(100 * rank[0].d / mT), nomTemp(E.pa)) + '</span>'; }
      var mx = rank.length ? rank[rank.length - 1].d : 1;
      $('p-llista').innerHTML = rank.map(function (r, k) {
        return '<li><span class="pos">' + (k + 1) + '</span><span class="nom-t">' + nomTemp(r.a) + '</span><span class="barra-r"><i style="width:' + Math.max(2, 100 * r.d / mx).toFixed(1) + '%"></i></span><span class="val">' + num(r.d, R.dec) + ' ' + R.u + '</span></li>';
      }).join('');
      $('p-nota').innerHTML = frases([F(E.pf === 's2' ? 'Diferència mitjana entre les corbes de l\'1 de novembre al {0}: com més petita, més semblants. La barra més curta és la temporada més semblant. És una comparació, no una previsió.' : 'Diferència mitjana entre les corbes de l\'1 d\'octubre al {0}: com més petita, més semblants. La barra més curta és la temporada més semblant. És una comparació, no una previsió.', mesDia(fiX)),
        F(E.pf === 'modis' ? 'MODIS és context climàtic (des del 2000, menys detall); la xifra de referència del web és la de Sentinel-2.' : 'Sentinel-2 interpolat cada 2 dies, com a la portada.')]);
      exportP = { titol: F('Temporades semblants a {0} · {1}', nomTemp(E.pa), z), canvas: $('g-lab-p'), fonts: [E.pf === 's2' ? 'Sentinel-2' : 'MODIS'],
        cap: ['temporada', 'diferencia_mitjana (' + R.u + ')', 'dies_comparats_fins'], files: rank.map(function (r) { return [nomTemp(r.a), Math.round(r.d * 10) / 10, dataFi]; }) };
    });
  }

  // ================= MODE 4: gruix per cota (estacions XEMA en directe + Sentinel-2 + estimació BETA)
  var SOCRATA = 'https://analisi.transparenciacatalunya.cat/resource/', V_GRUIX = '38', FINESTRA = [9, 12];   // finestra UTC de la validació
  var exportG = null, estXema = null;
  var FRANGES_G = [[2500, 9000], [2000, 2500], [1500, 2000], [1000, 1500]];
  var FR200 = [1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600, 2800, 3000];
  function franges200(d, z) {
    var p = D.perfils && D.perfils.dies[d], q = p && perZona(p, z);
    return FR200.map(function (a, j) { if (!q) { return null; } var v = [q[0][2 * j], q[0][2 * j + 1]].filter(function (x) { return x != null; }); return v.length ? v.reduce(function (s_, x) { return s_ + x; }, 0) / v.length : null; });
  }
  function barresH(id, etiq, sèries, u, max) {
    var c = colors(), mx = max || Math.max.apply(null, [5].concat(sèries.map(function (s_) { return Math.max.apply(null, s_.dades.filter(function (v) { return v != null; }).concat([0])); })));
    var pl = { id: 'valorsH', afterDatasetsDraw: function (ch) {
      var cx = ch.ctx; cx.save(); cx.font = '600 12px system-ui, sans-serif'; cx.fillStyle = c.text; cx.textBaseline = 'middle';
      ch.data.datasets.forEach(function (x, i) { ch.getDatasetMeta(i).data.forEach(function (el, j) { var v = x.data[j]; cx.fillText(v == null ? '–' : num(v) + u, (v == null ? ch.scales.x.left : el.x) + 5, el.y); }); });
      cx.restore();
    } };
    return dibuixa(id, { type: 'bar', data: { labels: etiq, datasets: sèries.map(function (s_, k) { return { label: s_.nom, data: s_.dades, backgroundColor: k ? s_.col + '88' : s_.col, borderColor: s_.col, borderWidth: k ? 1.5 : 0, borderRadius: 3, barPercentage: sèries.length > 1 ? 0.9 : 0.7, categoryPercentage: 0.85 }; }) }, plugins: [pl],
      options: { indexAxis: 'y', locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        plugins: { legend: { display: sèries.length > 1, position: 'bottom', labels: { color: c.text, boxWidth: 14 } }, tooltip: { callbacks: { label: function (it) { return it.dataset.label + ': ' + (it.raw == null ? '–' : num(it.raw) + u); } } } },
        scales: { x: { min: 0, max: max ? max * 1.18 : Math.ceil(mx * 1.35 / (mx > 20 ? 10 : 5)) * (mx > 20 ? 10 : 5), ticks: { color: c.suau, stepSize: max ? 50 : (mx > 20 ? 10 : 5), maxRotation: 0, callback: function (v) { return max && v > max ? '' : v; } }, title: { display: true, text: u.trim(), color: c.suau }, grid: { color: c.reixa } },
          y: { ticks: { color: c.text, autoSkip: false, font: { size: 11 } }, grid: { display: false } } } } });
  }
  function nomFranja(fr) { return fr[1] > 5000 ? F('Més de {0} m', num(fr[0])) : num(fr[0]) + '–' + num(fr[1]) + ' m'; }
  function socrata(taula, q) { return fetch(SOCRATA + taula + '.json?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&')).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function estacionsXema() {
    if (!estXema) {
      estXema = socrata('yqwd-vj5e', { $limit: 1000 }).then(function (es) {
        var o = {}; es.forEach(function (e) { o[e.codi_estacio] = { codi: e.codi_estacio, nom: String(e.nom_estacio).replace(/\s*\(.*\)\s*$/, ''), alt: Number(e.altitud) }; }); return o;
      });
    }
    return estXema;
  }
  // Gruix de cada estació un dia: mitjana de les lectures de 09:00 a 12:59 UTC, després del filtre de lectures errònies
  function gruixDia(d) {
    return carrega.cauXema && carrega.cauXema[d] ? carrega.cauXema[d] : ((carrega.cauXema = carrega.cauXema || {})[d] = Promise.all([estacionsXema(),
      socrata('nzvn-apee', { $select: 'codi_estacio, valor_lectura, data_lectura', $where: "codi_variable='" + V_GRUIX + "' AND data_lectura >= '" + d + "T06:00:00' AND data_lectura < '" + d + "T16:00:00'", $order: 'data_lectura', $limit: 20000 })
    ]).then(function (r) {
      var es = r[0], series = {};
      r[1].forEach(function (l) { (series[l.codi_estacio] = series[l.codi_estacio] || []).push({ x: new Date(l.data_lectura.replace(/\.\d+$/, '') + 'Z').getTime(), y: Number(l.valor_lectura) }); });
      return Object.keys(series).map(function (c) {
        var s = window.netejaGruix ? window.netejaGruix(series[c]) : series[c];
        var v = s.filter(function (p) { var h = new Date(p.x).getUTCHours(); return h >= FINESTRA[0] && h <= FINESTRA[1]; }).map(function (p) { return p.y; });
        var e = es[c]; if (!v.length || !e || !isFinite(e.alt)) { return null; }
        return { codi: c, nom: e.nom, alt: e.alt, cm: v.reduce(function (a, b) { return a + b; }, 0) / v.length };
      }).filter(function (e) { return e && e.alt >= 1000; }).sort(function (a, b) { return b.alt - a.alt; });
    }));
  }
  function carregaPerfils() {
    return D.perfils ? Promise.resolve() : carrega('dades/perfils.json').then(function (p) {
      Object.keys(p.dies).forEach(function (d) { var n = {}; Object.keys(p.dies[d]).forEach(function (k) { n[netejaNom(k)] = p.dies[d][k]; }); p.dies[d] = n; });
      D.perfils = p;
    });
  }
  function perfilS2(d, z) {
    var p = D.perfils && D.perfils.dies[d], q = p && perZona(p, z);
    if (!q) { return []; }
    return q[0].map(function (v, i) { return v == null ? null : { x: v, y: 1000 + 100 * i + 50 }; }).filter(Boolean);
  }
  // Setmana del producte S2 + XEMA més propera (com a molt 3 dies)
  function estimacio(d) {
    var a = tempDe(d);
    return (D.alta && D.alta.temporades[String(a)] ? carrega('dades/swe_alta/temporada_' + a + '.json') : Promise.resolve(null)).then(function (t) {
      if (!t) { return null; }
      var best = null, dist = 7;   // producte setmanal: la setmana més propera (com a molt 6 dies)
      Object.keys(t.dies).forEach(function (k) { var x = Math.abs((parseData(k) - parseData(d)) / DIA); if (x < dist && t.dies[k].franges) { dist = x; best = k; } });
      if (!best) { return null; }
      var f = t.dies[best].franges;
      return { data: best, punts: Object.keys(f).map(Number).sort(function (p, q) { return p - q; }).filter(function (k) { return f[k].gruix_cm != null && f[k].neu_km2 > 0; })
        .map(function (k) { return { x: f[k].gruix_cm, y: k + 100 }; }) };
    }).catch(function () { return null; });
  }
  ['g-dia', 'g-dia2', 'g-zona'].forEach(function (id) {
    $(id).addEventListener('change', function () { E.gd = $('g-dia').value; E.gd2 = $('g-dia2').value || null; E.gz = Number($('g-zona').value); pintaGruix(); });
  });
  function pintaGruix() {
    var dies = Object.keys(D.perfils.dies).sort().reverse();
    if (!E.gd || dies.indexOf(E.gd) < 0) { E.gd = dies[0]; }
    if (E.gd2 && dies.indexOf(E.gd2) < 0) { E.gd2 = null; }
    $('g-dia').innerHTML = dies.map(function (d) { return '<option value="' + d + '">' + dataLlarga(d) + '</option>'; }).join('');
    $('g-dia2').innerHTML = '<option value="">' + esc(F('cap')) + '</option>' + dies.map(function (d) { return '<option value="' + d + '">' + dataLlarga(d) + '</option>'; }).join('');
    $('g-dia').value = E.gd; $('g-dia2').value = E.gd2 || ''; $('g-zona').value = E.gz || 0;
    desaAdreca();
    var estret = window.innerWidth < 600, z = zones[E.gz || 0], c = colors(), dd = [E.gd].concat(E.gd2 ? [E.gd2] : []);
    $('g-buit').hidden = false; $('g-buit-t').textContent = F('Consultant les estacions de la XEMA…');
    Promise.all(dd.map(function (d) { return Promise.all([gruixDia(d).catch(function () { return null; }), estimacio(d)]); })).then(function (r) {
      var files = {}, nota = [], cols = [c.pal[0], c.pal[1]], hiHa = false, s2s = [], estims = [];
      dd.forEach(function (d, k) {
        var est = r[k][0], nomD = dataLlarga(d);
        s2s.push(franges200(d, z)); estims.push(r[k][1]);
        if (s2s[k].some(function (v) { return v != null; })) { hiHa = true; }
        if (est === null) { nota.push(F('No s\'han pogut consultar les estacions de la XEMA per al {0}.', nomD)); }
        else if (!est.length) { nota.push(F('La XEMA encara no té lectures del {0} entre les 09:00 i les 12:59 UTC.', nomD)); }
        else { hiHa = true; est.forEach(function (e) { files[e.codi] = files[e.codi] || { nom: e.nom, alt: e.alt }; files[e.codi]['d' + k] = e.cm; }); }
      });
      if (!hiHa) { $('g-buit-t').textContent = F('No hi ha dades per a aquest dia.'); return; }
      $('g-buit').hidden = true;
      var ll = Object.keys(files).map(function (k) { return files[k]; }).sort(function (a, b) { return b.alt - a.alt; });
      // detall 1: una barra per estació, ordenades per altitud
      $('g-lab-e').parentNode.style.setProperty('height', Math.max(220, ll.length * (dd.length > 1 ? 34 : 24) + 70) + 'px', 'important');
      barresH('g-lab-e', ll.map(function (f) { var n = f.nom.replace(/ - .*$/, ''); return (estret && n.length > 14 ? n.slice(0, 13) + '…' : n) + ' · ' + num(f.alt) + ' m'; }),
        dd.map(function (d, k) { return { nom: dataLlarga(d), col: cols[k], dades: ll.map(function (f) { return f['d' + k] == null ? null : Math.round(f['d' + k]); }) }; }), ' cm', null);
      // detall 2: % nevat Sentinel-2 per franges de 200 m
      var etS = FR200.slice().reverse().map(function (a) { return num(a) + '–' + num(a + 200) + ' m'; });
      barresH('g-lab-n', etS, dd.map(function (d, k) { return { nom: dataLlarga(d), col: cols[k], dades: s2s[k].slice().reverse().map(function (v) { return v == null ? null : Math.round(v); }) }; }), ' %', 100);
      // vista principal: gruix mesurat per franges de 500 m (mitjana de les estacions de cada franja)
      var mitjanes = dd.map(function (d, k) {
        var est = r[k][0] || [];
        return FRANGES_G.map(function (fr) {
          var v = est.filter(function (e) { return e.alt >= fr[0] && e.alt < fr[1]; });
          return v.length ? { cm: v.reduce(function (s_, e) { return s_ + e.cm; }, 0) / v.length, n: v.length, min: Math.min.apply(null, v.map(function (e) { return e.cm; })), max: Math.max.apply(null, v.map(function (e) { return e.cm; })), noms: v.map(function (e) { return e.nom; }) } : null;
        });
      });
      var etiq = FRANGES_G.map(nomFranja);
      var dsb = dd.map(function (d, k) {
        return { label: F('Mitjana de les estacions XEMA · {0}', dataLlarga(d)), data: mitjanes[k].map(function (m) { return m ? Math.round(m.cm) : null; }), info: mitjanes[k],
          backgroundColor: k ? cols[1] + '88' : cols[0], borderColor: cols[k], borderWidth: k ? 1.5 : 0, borderRadius: 4, barPercentage: dd.length > 1 ? 0.9 : 0.6, categoryPercentage: 0.8 };
      });
      var maxB = Math.max.apply(null, [5].concat(dsb.map(function (x) { return Math.max.apply(null, x.data.filter(function (v) { return v != null; }).concat([0])); })));
      var etiquetes = { id: 'etiquetesB', afterDatasetsDraw: function (ch) {
        var cx = ch.ctx; cx.save(); cx.font = '600 13px system-ui, sans-serif'; cx.fillStyle = c.text; cx.textBaseline = 'middle';
        ch.data.datasets.forEach(function (x, i) {
          ch.getDatasetMeta(i).data.forEach(function (el, j) {
            var m = x.info[j]; var t = m ? num(Math.round(m.cm)) + ' cm' : F('sense estacions');
            if (m && !estret) { t += ' · ' + F(m.n === 1 ? '{0} estació' : '{0} estacions', m.n); }
            cx.fillText(t, (m ? el.x : ch.scales.x.left) + 6, el.y);
          });
        }); cx.restore();
      } };
      dibuixa('g-lab-b', { type: 'bar', data: { labels: etiq, datasets: dsb }, plugins: [etiquetes], options: {
        indexAxis: 'y', locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        layout: { padding: { right: 8 } },
        plugins: { legend: { display: dd.length > 1, position: 'bottom', labels: { color: c.text, boxWidth: 14 } },
          tooltip: { callbacks: { label: function (it) { var m = it.dataset.info[it.dataIndex]; return m ? F('{0} cm de mitjana (de {1} a {2} cm): {3}', num(m.cm), num(m.min), num(m.max), m.noms.join(', ')) : F('sense estacions'); } } } },
        scales: { x: { min: 0, max: Math.ceil(maxB * (estret ? 1.45 : 1.6) / 5) * 5, title: { display: true, text: F('Gruix de neu (cm)'), color: c.suau }, ticks: { color: c.suau }, grid: { color: c.reixa } },
          y: { ticks: { color: c.text, font: { weight: '600' } }, grid: { display: false } } } } });
      var e0 = r[0][0] || [], alts = e0.filter(function (e) { return e.alt >= 2000; });
      if (e0.length) {
        var fr = [];
        if (alts.length) { var mA = alts.reduce(function (s_, e) { return s_ + e.cm; }, 0) / alts.length;
          fr.push(F('{0}: per sobre de 2.000 m, les estacions marquen uns {1} cm de mitjana (de {2} a {3} cm segons l\'estació).', dataLlarga(E.gd), num(Math.round(mA)), num(Math.min.apply(null, alts.map(function (e) { return e.cm; }))), num(Math.max.apply(null, alts.map(function (e) { return e.cm; }))))); }
        else { fr.push(F('{0}: cap estació de més de 2.000 m amb dades.', dataLlarga(E.gd))); }
        if (E.gd2 && r[1][0] && r[1][0].length) {
          var a2 = r[1][0].filter(function (e) { return e.alt >= 2000; });
          if (a2.length && alts.length) { var m2 = a2.reduce(function (s_, e) { return s_ + e.cm; }, 0) / a2.length, dif = Math.round(mA - m2);
            fr.push(F(dif > 0 ? 'Són {0} cm més que el {1}.' : dif < 0 ? 'Són {0} cm menys que el {1}.' : 'Igual que el {1}.', num(Math.abs(dif)), dataLlarga(E.gd2))); }
        }
        $('g-veredicte').innerHTML = frases(fr);
      } else { $('g-veredicte').innerHTML = ''; }
      nota.push(F('Les estacions mesuren un sol punt: el vent pot escombrar o acumular la neu. Dades de la XEMA (Meteocat), consultades en directe.'));
      $('g-nota').innerHTML = frases(nota);
      var a0 = estims[0], fb = '';
      if (a0 && a0.punts.length) {
        var gA = function (y) { var p = a0.punts.filter(function (q) { return y >= q.y - 100 && y < q.y + 100; })[0]; return p ? num(Math.round(p.x)) : null; };
        var g15 = gA(1500), g20 = gA(2000), g23 = gA(2300);
        if (g20 != null && g23 != null) { fb = F('Gruix estimat per a tota l\'àrea, setmana del {0}: uns {1} cm a 1.500 m, {2} cm a 2.000 m i {3} cm per sobre de 2.200 m.', dataLlarga(a0.data), g15 == null ? '0' : g15, g20, g23); }
      }
      $('g-nota2').innerHTML = (fb ? '<span>' + esc(fb) + '</span> ' + BETA + ' ' : '') + frases([F('El gruix estimat parteix de les estacions de més de 2.100 m i és orientatiu.')]);
      exportG = { titol: F('Gruix de neu per cota · {0}', dd.map(dataLlarga).join(' vs. ')), canvas: $('g-lab-b'), fonts: ['XEMA (Meteocat)', 'Sentinel-2', 'S2 + XEMA (BETA)'],
        cap: ['estacio', 'altitud_m'].concat(dd.map(function (d) { return 'gruix_cm_' + d; })), files: ll.map(function (f) { return [f.nom, f.alt, f.d0 == null ? '' : Math.round(f.d0)].concat(E.gd2 ? [f.d1 == null ? '' : Math.round(f.d1)] : []); }) };
    });
  }

  // ================= exportació: PNG, CSV i enllaç
  var ACCIONS = '<button type="button" class="boto-play" data-acc="png">Baixa la imatge (PNG)</button>' +
    '<button type="button" class="boto-play" data-acc="csv">Baixa les dades (CSV)</button>' +
    '<button type="button" class="boto-play" data-acc="link">Copia l\'enllaç</button>';
  document.querySelectorAll('.lab-accions').forEach(function (d) { d.innerHTML = ACCIONS; });
  function nomFitxer(t, ext) { return 'laboratori-' + (t || 'grafic').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + '.' + ext; }
  function baixa(blob, nom) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csv(x) {
    var cel = function (v) { v = v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var l = ['# ' + x.titol, '# ' + F('La neu en xifres · Laboratori de dades · {0}', location.href), '# ' + F('Fonts: {0}', x.fonts.join(', ')),
      '# ' + F('Llicència: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/) · Cita: Roca Camps, M. La neu en xifres. https://martiroca99.github.io/nivomarti/'),
      x.cap.join(',')];
    x.files.forEach(function (f) { l.push(f.map(cel).join(',')); });
    return new Blob(['﻿' + l.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.lab-accions [data-acc]'); if (!b) { return; }
    var m = b.parentNode.dataset.mode, x = m === 's' ? exportS : m === 't' ? exportT : m === 'g' ? exportG : exportP;
    var acc = b.dataset.acc, txt = b.textContent;
    var avisa = function (t) { b.textContent = t + ' ✓'; setTimeout(function () { b.textContent = txt; }, 1400); };
    if (acc === 'link') {
      var u = location.href;
      if (navigator.clipboard) { navigator.clipboard.writeText(u).then(function () { avisa('Enllaç copiat'); }, function () { prompt('Copia l\'enllaç', u); }); } else { prompt('Copia l\'enllaç', u); }
      return;
    }
    if (!x) { return; }
    if (acc === 'csv') { baixa(csv(x), nomFitxer(x.titol, 'csv')); return; }
    if (window.imatgeGrafic) { window.imatgeGrafic(x.canvas, x.titol, function (bl) { baixa(bl, nomFitxer(x.titol, 'png')); }, F('Fonts: {0}', x.fonts.join(', ')) + ' · CC BY-NC 4.0'); }
  });

  // ================= modes i arrencada
  function posaMode(m, desplaca) {
    E.m = m;
    document.querySelectorAll('#lab-modes [data-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === m)); });
    ['s', 'g', 't', 'p'].forEach(function (k) { $('mode-' + k).hidden = k !== m; });
    if (m === 's') { pintaCorbes(); pintaSeries(); } else if (m === 't') { pintaTemporades(); } else if (m === 'g') { carregaPerfils().then(pintaGruix); } else { pintaSemblants(); }
    if (desplaca) { $('lab-modes').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }
  $('lab-modes').addEventListener('click', function (e) { var b = e.target.closest('[data-mode]'); if (b) { posaMode(b.dataset.mode); } });
  document.querySelectorAll('.seccions a[data-mode]').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); posaMode(a.dataset.mode, true); });
  });
  document.addEventListener('canvitema', function () { posaMode(E.m); });
  window.addEventListener('hashchange', function () { if (location.hash.replace('#', '') !== adreca() && llegeixAdreca()) { posaMode(E.m); } });

  Promise.all([carrega('dades/clima/resum.json'), carrega('dades/serie.json'),
    carrega('dades/swe_alta.json').catch(function () { return null; }), carrega('dades/validacio.json').catch(function () { return null; })]).then(function (r) {
    D.resum = r[0]; D.serie = r[1]; D.alta = r[2] && r[2].temporades && Object.keys(r[2].temporades).length ? r[2] : null; D.valid = r[3];
    zones = (D.serie.zones || D.resum.zones).map(netejaNom);
    D.serie.dies.forEach(function (d) { var n = {}; Object.keys(d.zones).forEach(function (k) { n[netejaNom(k)] = d.zones[k]; }); d.zones = n; });
    var opZ = zones.map(function (z, k) { return '<option value="' + k + '">' + esc(z) + '</option>'; }).join('');
    $('t-zona').innerHTML = opZ; $('p-zona').innerHTML = opZ; $('g-zona').innerHTML = opZ;
    if (!llegeixAdreca() || (E.m === 's' && !E.corbes.length)) {
      var ts = tempsVar(VAR.s2_km2);
      E.corbes = [{ v: 's2_km2', z: 0, o: 't', e: null, a: ts[ts.length - 1] }, { v: 's2_km2', z: 0, o: 't', e: null, a: ts[ts.length - 2] }];
      E.h = true;
    }
    if (!E.corbes.length) { var t2 = tempsVar(VAR.s2_km2); E.corbes = [{ v: 's2_km2', z: 0, o: 't', e: null, a: t2[t2.length - 1] }]; }
    if (['s', 'g', 't', 'p'].indexOf(E.m) < 0) { E.m = 's'; }
    posaMode(E.m);
  }).catch(function (err) {
    $('s-buit').hidden = false; $('s-buit-t').textContent = 'No s\'han pogut carregar les dades. Torna-ho a provar més tard.';
    if (window.console) { console.error(err); }
  });
})();
