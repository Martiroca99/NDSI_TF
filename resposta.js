// Portada: «Avui al Pirineu», la resposta del dia en tres línies:
//   1. des de quina cota hi ha neu (Sentinel-2, actual.json, per orientació)
//   2. el perill d'allaus d'avui (BPA de l'ICGC), resumit per zones
//   3. què diu la previsió dels pròxims 3 dies (Open-Meteo, un punt per zona; mateix càlcul que la Cota prevista d'A la muntanya)
// L'anomalia respecte a l'habitual és al requadre de just a sota (targetaHabitual).
(function () {
  'use strict';
  var BPA_API = 'https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values=';
  var GRAUS = { 1: 'feble', 2: 'moderat', 3: 'marcat', 4: 'fort', 5: 'molt fort' };
  var COLORS = { 1: '#ccff66', 2: '#ffff00', 3: '#ff9900', 4: '#ff0000', 5: '#000000' };
  var MESOS = ['de gener', 'de febrer', 'de març', 'd\'abril', 'de maig', 'de juny', 'de juliol', 'd\'agost', 'de setembre', 'd\'octubre', 'de novembre', 'de desembre'];
  // Punt de muntanya representatiu de cada zona (els mateixos que A la muntanya > Cota prevista)
  var ZONES = [
    ['Aran - Franja Nord de la Pallaresa', 42.70, 0.95, 'l\'Aran', 'Aran'],
    ['Ribagorçana - Vall Fosca', 42.55, 0.90, 'la Ribagorçana', 'Ribagorçana'],
    ['Pallaresa', 42.60, 1.20, 'la Pallaresa', 'Pallaresa'],
    ['Perafita - Puigpedrós', 42.45, 1.72, 'Perafita-Puigpedrós', 'Perafita-Puigpedrós'],
    ['Vessant Nord del Cadí - Moixeró', 42.31, 1.72, 'el Cadí-Moixeró', 'Cadí-Moixeró'],
    ['Ter - Freser', 42.38, 2.15, 'el Ter-Freser', 'Ter-Freser'],
    ['Prepirineu', 42.22, 1.75, 'el Prepirineu', 'Prepirineu']
  ];
  var ALT = 2000, MARGE = 300, PLUJA = 0.1, HORES = 72;
  // Les frases es munten aquí en cada idioma (el traductor automàtic no pot amb frases fetes a trossos)
  var LANG = (document.documentElement.lang || 'ca').slice(0, 2);
  var T = {
    ca: { loc: 'ca-ES', mesos: MESOS, i: ' i ', obagues: 'cap als <b>{0} m</b> a les obagues', eo: 'cap als {0} m als vessants est i oest',
      cap: 'Ara gairebé no hi ha neu al Pirineu català.', comenca: 'La cota de neu (on més de la meitat del terreny és nevat) és {0}.', comencaTot: 'La cota de neu (on més de la meitat del terreny és nevat) és cap als <b>{0} m</b>.',
      solana: ' A les solanes, cap als {0} m.', solanaPoca: ' A les solanes la neu no arriba a cobrir la meitat del terreny.', imatge: 'Imatge del {0}', fa: ', fa {0} dies', ahir: ', d\'ahir', avui: ', d\'avui',
      graus: GRAUS, noGrau: 'El butlletí d\'allaus d\'avui no dona grau de perill (hi ha poca neu).', perill: 'Perill d\'allaus {0} <b>{1}</b>',
      tot: ' a tot el Pirineu català.', a: ' a ', resta: ' a la resta', finsA: 'Perill d\'allaus fins a {0} <b>{1}</b>',
      senseA: 'sense grau a {0}', senseResta: 'a la resta, sense grau (poca neu)', senseGrau: 'sense grau', detall: 'Detall →', bpa: 'Consulta el perill d\'allaus d\'avui al <a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">butlletí de l\'ICGC</a>.',
      sense: 'Pròxims 3 dies: <b>sense nevades</b> importants.', iso: ' La isoterma de 0 °C no baixarà dels {0} m.',
      neva: 'Pròxims 3 dies: fins a <b>{0} cm de neu nova</b> a {1} m ({2})', baixa: ', amb la cota de neu baixant fins als {0} m', prev: 'Previsió per zones →' },
    es: { loc: 'es-ES', mesos: ['de enero', 'de febrero', 'de marzo', 'de abril', 'de mayo', 'de junio', 'de julio', 'de agosto', 'de septiembre', 'de octubre', 'de noviembre', 'de diciembre'],
      i: ' y ', obagues: 'hacia los <b>{0} m</b> en las umbrías', eo: 'hacia los {0} m en las vertientes este y oeste',
      cap: 'Ahora casi no hay nieve en el Pirineo catalán.', comenca: 'La cota de nieve (donde más de la mitad del terreno está nevado) está {0}.', comencaTot: 'La cota de nieve (donde más de la mitad del terreno está nevado) está hacia los <b>{0} m</b>.',
      solana: ' En las solanas, hacia los {0} m.', solanaPoca: ' En las solanas la nieve no llega a cubrir la mitad del terreno.', imatge: 'Imagen del {0}', fa: ', hace {0} días', ahir: ', de ayer', avui: ', de hoy',
      graus: { 1: 'débil', 2: 'moderado', 3: 'notable', 4: 'fuerte', 5: 'muy fuerte' }, noGrau: 'El boletín de aludes de hoy no da grado de peligro (hay poca nieve).', perill: 'Peligro de aludes {0} <b>{1}</b>',
      tot: ' en todo el Pirineo catalán.', a: ' en ', resta: ' en el resto', finsA: 'Peligro de aludes de hasta {0} <b>{1}</b>',
      senseA: 'sin grado en {0}', senseResta: 'en el resto, sin grado (poca nieve)', senseGrau: 'sin grado', detall: 'Detalle →', bpa: 'Consulta el peligro de aludes de hoy en el <a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">boletín del ICGC</a>.',
      sense: 'Próximos 3 días: <b>sin nevadas</b> importantes.', iso: ' La isoterma de 0 °C no bajará de los {0} m.',
      neva: 'Próximos 3 días: hasta <b>{0} cm de nieve nueva</b> a {1} m ({2})', baixa: ', con la cota de nieve bajando hasta los {0} m', prev: 'Previsión por zonas →' },
    en: { loc: 'en-GB', mesos: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      i: ' and ', obagues: 'at around <b>{0} m</b> on north-facing slopes', eo: 'around {0} m on east and west slopes',
      cap: 'There is hardly any snow in the Catalan Pyrenees right now.', comenca: 'The snow line (where more than half the ground is snow-covered) is {0}.', comencaTot: 'The snow line (where more than half the ground is snow-covered) is at around <b>{0} m</b>.',
      solana: ' On south-facing slopes, around {0} m.', solanaPoca: ' On south-facing slopes snow covers less than half the ground.', imatge: 'Image from {0}', fa: ', {0} days ago', ahir: ', yesterday', avui: ', today',
      graus: { 1: 'low', 2: 'moderate', 3: 'considerable', 4: 'high', 5: 'very high' }, noGrau: 'Today\'s avalanche bulletin gives no danger level (there is little snow).', perill: 'Avalanche danger {0} <b>{1}</b>',
      tot: ' across the Catalan Pyrenees.', a: ' in ', resta: ' elsewhere', finsA: 'Avalanche danger up to {0} <b>{1}</b>',
      senseA: 'no level in {0}', senseResta: 'no level elsewhere (little snow)', senseGrau: 'no level', detall: 'Details →', bpa: 'Check today\'s avalanche danger in the <a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">ICGC bulletin</a>.',
      sense: 'Next 3 days: <b>no significant snowfall</b>.', iso: ' The 0 °C freezing level will stay above {0} m.',
      neva: 'Next 3 days: up to <b>{0} cm of new snow</b> at {1} m ({2})', baixa: ', with the snow line dropping to {0} m', prev: 'Forecast by zone →' }
  };
  var L = T[LANG] || T.ca;
  function f(t) { var a = arguments; return t.replace(/\{(\d)\}/g, function (m, k) { return a[Number(k) + 1]; }); }

  function $(id) { return document.getElementById(id); }
  function nf(x) { return Number(x).toLocaleString(L.loc, { maximumFractionDigits: 0 }); }
  function arrod(v, p) { return Math.round(v / (p || 50)) * (p || 50); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
  function llista(v) { return v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + L.i + v[v.length - 1]; }
  function nomCurt(z) { return LANG === 'ca' ? z[3] : (LANG === 'es' && z[4] === 'Prepirineu' ? 'Prepirineo' : LANG === 'en' && z[4] === 'Prepirineu' ? 'Pre-Pyrenees' : z[4]); }
  function linia(id, html) { var el = $(id); if (el) { var t = el.querySelector('.rd-t'); t.innerHTML = html; t.setAttribute('translate', 'no'); el.hidden = false; } }

  // ---------- 1. Cota de neu ----------
  function cota(a) {
    var z = a.zones && a.zones["Tota l'àrea"]; if (!z) { return; }
    var o = z.orient || {}, c = function (k) { return o[k] && o[k].cota != null ? o[k].cota : null; };
    var n = c('N'), s = c('S'), eo = [c('E'), c('O')].filter(function (v) { return v != null; });
    var mig = eo.length ? eo.reduce(function (p, q) { return p + q; }, 0) / eo.length : null;
    var parts = [];
    if (n != null) { parts.push(f(L.obagues, nf(arrod(n)))); }
    if (mig != null) { parts.push(f(L.eo, nf(arrod(mig)))); }
    var dies = Math.round((Date.now() - new Date(a.data + 'T12:00:00').getTime()) / 86400000);
    var d = new Date(a.data + 'T12:00:00'), quan = LANG === 'en' ? d.getDate() + ' ' + L.mesos[d.getMonth()] : d.getDate() + ' ' + L.mesos[d.getMonth()];
    var t;
    if (!parts.length && z.cota == null) { t = L.cap; }
    else if (!parts.length) { t = f(L.comencaTot, nf(arrod(z.cota))); }
    else { t = f(L.comenca, llista(parts)) + (s != null ? f(L.solana, nf(arrod(s))) : L.solanaPoca); }
    linia('rd-cota', t + ' <span class="rd-d">' + f(L.imatge, quan) + (dies > 1 ? f(L.fa, dies) : dies === 1 ? L.ahir : L.avui) + '.</span>');
  }

  // ---------- 2. Allaus ----------
  // El BPA dona un grau per a cadascuna de les 7 zones nivoclimàtiques (o cap grau, quan hi ha poca neu).
  // Només es diu «a tot el Pirineu» si les 7 zones tenen el mateix grau; si no, es diu el grau més alt i on és,
  // i a sota hi ha una fila amb el grau de cada zona (el mateix que el mapa d'A la muntanya > Allaus).
  function bola(g) { return g ? '<i class="rd-grau" style="background:' + COLORS[g] + (g === 5 ? ';color:#fff' : '') + '">' + g + '</i>' : '<i class="rd-grau rd-g0">–</i>'; }
  function frasePerill(zs) {
    var perGrau = {};
    zs.forEach(function (z) { (perGrau[z.g] = perGrau[z.g] || []).push(z.nom); });
    var graus = Object.keys(perGrau).map(Number).filter(Boolean).sort(function (p, q) { return q - p; });
    var sense = perGrau[0] || [];
    if (!graus.length) { return L.noGrau; }
    var max = graus[0];
    if (graus.length === 1 && !sense.length) { return f(L.perill, bola(max), L.graus[max]) + L.tot; }
    // Grups: graus de més a menys i, al final, les zones sense grau. L'últim grup es diu «la resta» si té 3 zones o més.
    var grups = graus.map(function (g) { return { g: g, z: perGrau[g] }; });
    if (sense.length) { grups.push({ g: 0, z: sense }); }
    var on = function (k) { var gr = grups[k]; return (k === grups.length - 1 && gr.z.length >= 3) ? L.resta : L.a + llista(gr.z); };
    var t = f(graus.length > 1 ? L.finsA : L.perill, bola(max), L.graus[max]) + on(0);
    grups.slice(1).forEach(function (gr, i) {
      t += '; ' + (gr.g ? L.graus[gr.g] + ' (' + gr.g + ')' + on(i + 1) : (on(i + 1) === L.resta ? L.senseResta : f(L.senseA, llista(gr.z))));
    });
    return t + '.';
  }
  function allaus() {
    var avui = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    json(BPA_API + avui + ';1').then(function (b) {
      if (!b || !b.length) { throw new Error('buit'); }
      var zs = ZONES.map(function (z) {
        var x = b.filter(function (q) { return norm(q.nom_zona).slice(0, 8) === norm(z[0]).slice(0, 8); })[0];
        return { nom: nomCurt(z), curt: LANG === 'ca' ? z[4] : nomCurt(z), g: x ? Number(x.grau_perill_primari) || 0 : 0 };
      });
      var igual = zs.every(function (z) { return z.g === zs[0].g; });
      var fila = igual ? '' : '<span class="rd-zones">' + zs.map(function (z) {
        return '<a href="muntanya.html#allaus" title="' + z.curt + ': ' + (z.g ? z.g + ' · ' + L.graus[z.g] : L.senseGrau) + '">' + bola(z.g) + '<span>' + z.curt + '</span></a>';
      }).join('') + '</span>';
      linia('rd-allaus', frasePerill(zs) + ' <a href="muntanya.html#allaus">' + L.detall + '</a>' + fila);
    }).catch(function () {
      linia('rd-allaus', L.bpa);
    });
  }

  // ---------- 3. Previsió (pròximes 72 h) ----------
  function previsio() {
    var u = 'https://api.open-meteo.com/v1/forecast?latitude=' + ZONES.map(function (z) { return z[1]; }).join(',') +
      '&longitude=' + ZONES.map(function (z) { return z[2]; }).join(',') +
      '&hourly=freezing_level_height,precipitation&timezone=Europe%2FMadrid&forecast_days=4';
    json(u).then(function (r) {
      var d = Array.isArray(r) ? r : [r], ara = Date.now(), millor = null, cotaMin = null, iso = [];
      d.forEach(function (z, k) {
        var h = z.hourly, cm = 0, n = 0;
        h.time.forEach(function (t, i) {
          var ms = new Date(t).getTime(); if (ms < ara - 3600000 || n >= HORES) { return; }
          n++;
          var f = h.freezing_level_height[i], pr = h.precipitation[i] || 0;
          if (f != null) { iso.push(f); }
          if (pr && f != null) { cm += pr * Math.max(0, Math.min(1, (ALT - (f - MARGE)) / MARGE)); }   // pluja per sota de la cota, neu per sobre de la isoterma
          if (pr >= PLUJA && f != null) { var c = Math.max(0, f - MARGE); cotaMin = cotaMin == null ? c : Math.min(cotaMin, c); }
        });
        if (!millor || cm > millor.cm) { millor = { cm: cm, nom: LANG === 'ca' ? ZONES[k][4] : nomCurt(ZONES[k]) }; }
      });
      var t;
      if (!millor || millor.cm < 1) {
        var isoMin = iso.length ? Math.min.apply(null, iso) : null;
        t = L.sense + (isoMin != null ? f(L.iso, nf(arrod(isoMin, 100))) : '');
      } else {
        var cm = millor.cm < 5 ? Math.round(millor.cm) : arrod(millor.cm, 5);
        t = f(L.neva, nf(cm), nf(ALT), millor.nom) + (cotaMin != null ? f(L.baixa, nf(arrod(cotaMin, 100))) : '') + '.';
      }
      linia('rd-previsio', t + ' <a href="muntanya.html#cota-prev">' + L.prev + '</a>');
    }).catch(function () { var el = $('rd-previsio'); if (el) { el.hidden = true; } });
  }

  function init() {
    if (!$('resposta-dia')) { return; }
    json('dades/actual.json').then(function (a) {
      if (!a || a.exemple) { return; }
      $('resposta-dia').hidden = false;
      cota(a);
      allaus();
      previsio();
    }).catch(function () {});
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }
})();
