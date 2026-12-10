// Crònica setmanal (cronica.html). Els textos ja venen escrits en ca/es/en des de scripts/cronica.py:
//   dades/croniques/index.json        [{data, titol:{ca,es,en}}], la més nova primer
//   dades/croniques/AAAA-MM-DD.json   {data, titol, paragrafs:{ca:[...]}, xifres, serie:[[data, km²]]}
// #AAAA-MM-DD a l'adreça obre una crònica concreta.
(function () {
  'use strict';
  var LANG = (document.documentElement.lang || 'ca').slice(0, 2);
  var LOC = { ca: 'ca-ES', es: 'es-ES', en: 'en-GB' }[LANG] || 'ca-ES';
  var T = {
    ca: { setmana: 'Setmana del {0}', imatge: 'Imatge Sentinel-2', copiat: 'Adreça copiada', error: 'No s\'ha pogut carregar la crònica.', cap: 'Encara no hi ha cap crònica.' },
    es: { setmana: 'Semana del {0}', imatge: 'Imagen Sentinel-2', copiat: 'Dirección copiada', error: 'No se ha podido cargar la crónica.', cap: 'Aún no hay ninguna crónica.' },
    en: { setmana: 'Week of {0}', imatge: 'Sentinel-2 image', copiat: 'Address copied', error: 'The chronicle could not be loaded.', cap: 'There are no chronicles yet.' }
  };
  var L = T[LANG] || T.ca;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function data(iso, any) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString(LOC, any ? { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function nf(x) { return Number(x).toLocaleString(LOC, { maximumFractionDigits: 0 }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function txt(o) { return (o && (o[LANG] || o.ca)) || ''; }

  var index = [], graf = null;

  function obre(dia, desplaca) {
    json('dades/croniques/' + dia + '.json').then(function (c) {
      $('cr-data').innerHTML = '<span translate="no">' + esc(L.setmana.replace('{0}', data(c.data, true))) + '</span>';
      $('cr-titol').textContent = txt(c.titol);
      $('cr-titol').setAttribute('translate', 'no');
      $('cr-cos').innerHTML = (c.paragrafs[LANG] || c.paragrafs.ca).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
      $('cr-cos').setAttribute('translate', 'no');
      grafic(c);
      var i = index.findIndex(function (e) { return e.data === dia; });
      $('cr-ant').hidden = i < 0 || i >= index.length - 1;
      $('cr-seg').hidden = i <= 0;
      $('cr-ant').onclick = function () { obre(index[i + 1].data, true); };
      $('cr-pdf').href = 'butlleti.html?dia=' + dia + '&idioma=' + LANG;   // dues pàgines A4 per desar en PDF (butlleti.html)
      $('cr-seg').onclick = function () { obre(index[i - 1].data, true); };
      Array.prototype.forEach.call(document.querySelectorAll('#cr-arxiu a'), function (a) { a.classList.toggle('actiu', a.getAttribute('data-dia') === dia); });
      if (history.replaceState) { history.replaceState(null, '', dia === index[0].data ? location.pathname : '#' + dia); }
      if (desplaca) { $('cronica').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    }).catch(function () { $('cr-data').textContent = L.error; });
  }

  function grafic(c) {
    var s = c.serie || [];
    $('cr-grafic').hidden = s.length < 2;
    if (s.length < 2 || !window.Chart) { return; }
    var f = fosc(), col = f ? '#9aabc2' : '#5b6475', gr = f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)', blau = f ? '#5aa2ff' : '#1f6feb';
    var im = c.xifres && c.xifres.imatge;
    var dades = { labels: s.map(function (p) { return data(p[0]); }),
      datasets: [{ label: 'km²', data: s.map(function (p) { return p[1]; }), borderColor: blau, backgroundColor: blau + '22', fill: true, cubicInterpolationMode: 'monotone',
        pointRadius: s.map(function (p) { return p[0] === im ? 6 : 3; }), pointBackgroundColor: s.map(function (p) { return p[0] === im ? blau : '#fff'; }), pointBorderColor: blau, pointBorderWidth: 2 }] };
    var opts = { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false },
        tooltip: { callbacks: { title: function (it) { return L.imatge + ' · ' + it[0].label; }, label: function (x) { return nf(x.raw) + ' km²'; } } } },
      scales: { x: { ticks: { color: col, maxRotation: 0, autoSkip: true }, grid: { color: gr } },
                y: { min: 0, ticks: { color: col, callback: function (v) { return nf(v) + ' km²'; } }, grid: { color: gr } } } };
    if (graf) { graf.data = dades; graf.options = opts; graf.update(); return; }
    graf = new Chart($('cr-graf'), { type: 'line', data: dades, options: opts });
  }

  json('dades/croniques/index.json').then(function (ix) {
    index = ix;
    if (!ix.length) { $('cr-data').textContent = L.cap; $('cr-arxiu').innerHTML = ''; return; }
    $('cr-arxiu').innerHTML = ix.map(function (e) {
      return '<li><a href="#' + e.data + '" data-dia="' + e.data + '"><span class="cr-arxiu-data">' + esc(data(e.data, true)) + '</span> ' + esc(txt(e.titol)) + '</a></li>';
    }).join('');
    $('cr-arxiu').setAttribute('translate', 'no');
    Array.prototype.forEach.call(document.querySelectorAll('#cr-arxiu a'), function (a) {
      a.addEventListener('click', function (ev) { ev.preventDefault(); obre(a.getAttribute('data-dia'), true); });
    });
    var h = location.hash.slice(1);
    obre(ix.some(function (e) { return e.data === h; }) ? h : ix[0].data, false);
  }).catch(function () { $('cr-data').textContent = L.error; $('cr-arxiu').innerHTML = ''; });

  $('cr-copia').addEventListener('click', function () {
    var u = new URL('cronica.xml', document.baseURI).href, b = this;
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () {
      var t = b.textContent; b.textContent = L.copiat; setTimeout(function () { b.textContent = t; }, 1800);
    }).catch(function () { window.prompt('RSS', u); });
  });
})();

// Avisa'm al mòbil (ntfy): un tema per idioma i la llista dels últims avisos (dades/avisos.json)
(function () {
  'use strict';
  var LANG = (document.documentElement.lang || 'ca').slice(0, 2);
  if (['ca', 'es', 'en'].indexOf(LANG) < 0) { LANG = 'ca'; }
  var LOC = { ca: 'ca-ES', es: 'es-ES', en: 'en-GB' }[LANG];
  var M = { ca: { cap: 'Encara no s\'ha enviat cap avís.', copiat: 'Copiat' }, es: { cap: 'Aún no se ha enviado ningún aviso.', copiat: 'Copiado' }, en: { cap: 'No alerts have been sent yet.', copiat: 'Copied' } }[LANG];
  var llista = document.getElementById('av-darrers');
  if (!llista) { return; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function posaTema(base) {
    var tema = base + '-' + LANG;
    Array.prototype.forEach.call(document.querySelectorAll('.av-tema'), function (el) { el.textContent = tema; });
    document.getElementById('av-web').href = 'https://ntfy.sh/' + tema;
    return tema;
  }
  var tema = posaTema('neu-en-xifres');
  document.getElementById('av-copia').addEventListener('click', function () {
    var b = this, t = b.textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(tema) : Promise.reject()).then(function () {
      b.textContent = M.copiat; setTimeout(function () { b.textContent = t; }, 1800);
    }).catch(function () {});
  });
  fetch('dades/avisos.json').then(function (r) { return r.json(); }).then(function (d) {
    if (d.tema) { tema = posaTema(d.tema); }
    var v = d.darrers || [];
    llista.innerHTML = v.length ? v.map(function (a) {
      var dia = new Date(a.data).toLocaleDateString(LOC, { day: 'numeric', month: 'long', year: 'numeric' });
      var t = (a.titol && (a.titol[LANG] || a.titol.ca)) || '';
      var u = (a.click && (a.click[LANG] || a.click.ca)) || '#';
      return '<li><a href="' + esc(u) + '"><span class="cr-arxiu-data">' + esc(dia) + '</span> ' + esc(t) + '</a></li>';
    }).join('') : '<li class="carregant">' + M.cap + '</li>';
    llista.setAttribute('translate', 'no');
  }).catch(function () { llista.innerHTML = '<li class="carregant">' + M.cap + '</li>'; });
})();
