/* Traducció al navegador dels textos que escriuen els scripts (gràfics, fitxes, taules, avisos...).
 * Només es carrega a les pàgines es/ i en/, que genera scripts/idiomes.py. El text fix de la pàgina
 * ja arriba traduït; aquí es tradueix el que s'afegeix després, amb el diccionari window.I18N.
 * Si un text no és al diccionari es deixa tal qual (en català): mai es trenca res.
 * Per veure què falta: afegeix ?i18n=falten a l'adreça i mira la consola (console.table).
 */
(function () {
  var D = window.I18N || { idioma: 'es', t: {} };
  var IDI = D.idioma, T = D.t;
  var LOCALE = IDI === 'en' ? 'en-GB' : 'es-ES';
  var MESOS_CA = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var MESOS = IDI === 'en'
    ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    : ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];
  var recull = /[?&]i18n=falten/.test(location.search);
  var falten = window.I18N_FALTEN = {};

  // 1. Números i dates amb el format de l'idioma (els scripts demanen 'ca-ES')
  function loc(l) { return (typeof l === 'string' && /^ca\b/i.test(l)) || (Array.isArray(l) && /^ca\b/i.test(l[0])) ? LOCALE : l; }
  ['toLocaleString'].forEach(function (f) {
    var o = Number.prototype[f];
    Number.prototype[f] = function (l, op) { return o.call(this, loc(l), op); };
  });
  ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].forEach(function (f) {
    var o = Date.prototype[f];
    Date.prototype[f] = function (l, op) { return o.call(this, loc(l), op); };
  });
  var NF = Intl.NumberFormat;
  Intl.NumberFormat = function (l, op) { return new NF(loc(l), op); };
  Intl.NumberFormat.prototype = NF.prototype;
  Intl.NumberFormat.supportedLocalesOf = NF.supportedLocalesOf;
  var DTF = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (l, op) { return new DTF(loc(l), op); };
  Intl.DateTimeFormat.prototype = DTF.prototype;
  Intl.DateTimeFormat.supportedLocalesOf = DTF.supportedLocalesOf;

  // 2. Diccionari amb plantilles: els números i les dates es tornen {0}, {1}...
  var RE_MES = MESOS_CA.map(function (m) { return m.replace('.', '\\.'); }).join('|');
  var RE_TOK = new RegExp('(\\d{1,2} (?:' + RE_MES + ')(?: \\d{4})?(?![A-Za-zÀ-ÿ])|(?:^|(?<=[^A-Za-zÀ-ÿ0-9]))[-−+]?\\d[\\d.,:]*(?<![.,:]))', 'g');
  function plantilla(s, vals) {
    return s.replace(RE_TOK, function (x) { if (vals) { vals.push(x); } return '{' + (vals ? vals.length - 1 : 0) + '}'; });
  }
  var TP = {};
  // Els números de la traducció es busquen també amb els mesos de l'idioma (7 Dec 2026 = 7 des. 2026)
  var RE_TOK_V = new RegExp('(\\d{1,2} (?:' + MESOS_CA.concat(MESOS).map(function (m) { return m.replace('.', '\\.'); }).join('|') +
    ')(?: \\d{4})?(?![A-Za-zÀ-ÿ])|(?:^|(?<=[^A-Za-zÀ-ÿ0-9]))[-−+]?\\d[\\d.,:]*(?<![.,:]))', 'g');
  function normNum(x) {
    var d = x.match(/^(\d{1,2}) (\S+)(?: (\d{4}))?$/);
    if (d) { var i = MESOS_CA.indexOf(d[2]); if (i < 0) { i = MESOS.indexOf(d[2]); } if (i >= 0) { return d[1] + '/' + i + '/' + (d[3] || ''); } }
    return x.replace(/[.,\s]/g, '').replace('−', '-');
  }
  Object.keys(T).forEach(function (k) {
    if (!/\d/.test(k)) { return; }
    var vk = [], pk = plantilla(k, vk);
    if (!vk.length) { return; }
    // A la traducció, els mateixos números (en qualsevol ordre) passen a ser els mateixos {i}
    // (comparats sense separadors: el català escriu 2.500 i 20,4; l'anglès, 2,500 i 20.4)
    var v = T[k], usat = {};
    var pv = v.replace(RE_TOK_V, function (x) {
      for (var i = 0; i < vk.length; i++) { if (!usat[i] && normNum(vk[i]) === normNum(x)) { usat[i] = 1; return '{' + i + '}'; } }
      return x;
    });
    // Si algun número de la traducció no s'ha pogut lligar, la plantilla no serveix per a altres valors
    if (/\d/.test(pv.replace(/\{\d+\}/g, '')) && Object.keys(usat).length < vk.length) { return; }
    TP[pk] = pv;
  });
  var RE_DATA = new RegExp('\\b\\d{1,2} (?:' + RE_MES + ')(?: \\d{4})?(?![A-Za-zÀ-ÿ])', 'g');
  function data(x) {
    var m = x.match(/^(\d{1,2}) (\S+)(?: (\d{4}))?$/);
    if (!m) { return x; }
    var i = MESOS_CA.indexOf(m[2]);
    if (i < 0) { return x; }
    var mes = MESOS[i];
    return IDI === 'en' ? m[1] + ' ' + mes + (m[3] ? ' ' + m[3] : '') : m[1] + ' ' + mes + (m[3] ? ' ' + m[3] : '');
  }
  function omple(p, vals) {
    return p.replace(/\{(\d+)\}/g, function (x, i) { var v = vals[Number(i)]; return v == null ? x : data(v); });
  }
  var SEP = /(\s*(?:[·:;,()|—–\/=]|\{\d+\}|\s-\s|→|←|↑|↓)\s*)/;
  function peca(s) {
    if (T[s]) { return T[s]; }
    var m = s.match(/^(.*?)([.:!?…]+)$/);
    if (m && T[m[1]]) { return T[m[1]] + m[2]; }
    var mm = MESOS_CA.indexOf(s);
    if (mm >= 0) { return MESOS[mm]; }
    return null;
  }
  var cache = {};
  function tr(s) {
    if (!s || s.length > 2000 || !/[A-Za-zÀ-ÿ]/.test(s)) { return s; }
    if (cache.hasOwnProperty(s)) { return cache[s]; }
    var m = s.match(/^(\s*)([\s\S]*?)(\s*)$/), cos = m[2].replace(/\s+/g, ' ');
    var r = peca(cos);
    if (r == null) {
      var vals = [], p = plantilla(cos, vals);
      if (vals.length && TP[p] != null) { r = omple(TP[p], vals); }
      else {
        // Per trossos: cada part entre signes de puntuació i números
        var parts = p.split(SEP), alguna = false;
        for (var i = 0; i < parts.length; i += 2) {
          var t = parts[i];
          if (!t || !/[A-Za-zÀ-ÿ]{2}/.test(t)) { continue; }
          var q = peca(t);
          if (q != null) { parts[i] = q; alguna = true; }

        }
        var res = omple(parts.join(''), vals);
        r = alguna || res !== cos ? res : null;
        if (recull && !alguna) { falten[cos] = (falten[cos] || 0) + 1; }
      }
    }
    if (r != null) { r = r.replace(RE_DATA, function (x) { return data(x); }); }
    else if (RE_DATA.test(cos)) { RE_DATA.lastIndex = 0; r = cos.replace(RE_DATA, function (x) { return data(x); }); }
    RE_DATA.lastIndex = 0;
    var out = r == null ? s : m[1] + r + m[3];
    cache[s] = out;
    cache[out] = out;
    return out;
  }
  window.tradueix = tr;

  // 3. Text del canvas (Chart.js i altres gràfics): es tradueix en mesurar i en dibuixar
  var C2 = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (C2) {
    ['fillText', 'strokeText', 'measureText'].forEach(function (f) {
      var o = C2[f];
      C2[f] = function (t) { var a = Array.prototype.slice.call(arguments); if (typeof t === 'string') { a[0] = tr(t); } return o.apply(this, a); };
    });
  }

  // 4. Enllaços: amb <base href="../">, les #àncores i les pàgines del web han d'anar a la carpeta de l'idioma
  var pag = location.pathname.split('/').pop();
  var PAGINES = /^(?:\.\/|index\.html|[a-z0-9-]+\.html)?(#.*)?$/;
  function enllac(a) {
    var h = a.getAttribute('href');
    if (h == null || /^[a-z]+:|^\/\/|^\//i.test(h) || h.indexOf(IDI + '/') === 0 || a.closest('.idiomes')) { return; }
    if (h.charAt(0) === '#') { a.setAttribute('href', IDI + '/' + pag + h); return; }
    if (PAGINES.test(h) && !/^(es|en|dades|img|vendor|i18n)\//.test(h)) {
      a.setAttribute('href', IDI + '/' + h.replace(/^\.\/|^index\.html/, ''));
    }
  }
  ['pushState', 'replaceState'].forEach(function (f) {
    var o = history[f];
    history[f] = function (st, ti, url) {
      if (typeof url === 'string' && url.charAt(0) === '#') { url = location.pathname + location.search + url; }
      return o.call(this, st, ti, url);
    };
  });

  // 5. Observa els canvis del document i tradueix el que hi entra
  var ATR = ['title', 'aria-label', 'alt', 'placeholder'];
  function salta(n) { var p = n.parentNode; return p && (p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE' || p.nodeName === 'TEXTAREA'); }
  function textNode(n) {
    if (salta(n)) { return; }
    var v = n.nodeValue, t = tr(v);
    if (t !== v) { n.nodeValue = t; }
  }
  function atributs(el) {
    for (var i = 0; i < ATR.length; i++) {
      var v = el.getAttribute(ATR[i]);
      if (v) { var t = tr(v); if (t !== v) { el.setAttribute(ATR[i], t); } }
    }
    if (el.nodeName === 'A') { enllac(el); }
    if ((el.nodeName === 'INPUT') && (el.type === 'button' || el.type === 'submit') && el.value) { el.value = tr(el.value); }
  }
  function arbre(n) {
    if (n.nodeType === 3) { textNode(n); return; }
    if (n.nodeType !== 1 || n.nodeName === 'SCRIPT' || n.nodeName === 'STYLE') { return; }
    atributs(n);
    var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null), x;
    while ((x = w.nextNode())) {
      if (x.nodeType === 3) { textNode(x); } else { atributs(x); }
    }
  }
  var obs = new MutationObserver(function (llista) {
    for (var i = 0; i < llista.length; i++) {
      var m = llista[i];
      if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) { arbre(m.addedNodes[j]); } }
      else if (m.type === 'characterData') { textNode(m.target); }
      else if (m.type === 'attributes') { atributs(m.target); }
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATR.concat(['href']) });

  // Els diàlegs del navegador (alert/confirm) també
  ['alert', 'confirm', 'prompt'].forEach(function (f) {
    var o = window[f];
    if (o) { window[f] = function (t) { var a = Array.prototype.slice.call(arguments); if (typeof t === 'string') { a[0] = tr(t); } return o.apply(window, a); }; }
  });
  document.addEventListener('DOMContentLoaded', function () {
    if (document.title) { document.title = tr(document.title); }
    if (recull) {
      setTimeout(function () { console.log('i18n falten', JSON.stringify(Object.keys(falten))); }, 8000);
    }
  });
})();
