(function () {
  var reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 1. Neu que cau a la capçalera
  var cv = document.getElementById('neu-cau');
  if (cv && !reduit) {
    var cx = cv.getContext('2d'), flocs = [], w, h, dpr = Math.min(window.devicePixelRatio || 1, 2);
    function mida() {
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(w * h / 9000);
      while (flocs.length < n) { flocs.push(nouFloc(true)); }
      flocs.length = n;
    }
    function nouFloc(onsevol) {
      return { x: Math.random() * w, y: onsevol ? Math.random() * h : -5,
               r: 0.8 + Math.random() * 2.2, v: 0.25 + Math.random() * 0.7,
               a: Math.random() * 6.28, o: 0.35 + Math.random() * 0.55 };
    }
    var actiu = true;
    function pas() {
      if (actiu) {
        cx.clearRect(0, 0, w, h);
        for (var i = 0; i < flocs.length; i++) {
          var f = flocs[i];
          f.y += f.v; f.a += 0.01; f.x += Math.sin(f.a) * 0.35;
          if (f.y > h + 5) { flocs[i] = nouFloc(false); continue; }
          cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.283);
          cx.fillStyle = 'rgba(255,255,255,' + f.o + ')'; cx.fill();
        }
      }
      requestAnimationFrame(pas);
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { actiu = e[0].isIntersecting; }).observe(cv);
    }
    window.addEventListener('resize', mida);
    mida(); pas();
  }

  // 2. Aparició en fer scroll + comptadors de les xifres
  function compta(el) {
    var fi = Number(el.getAttribute('data-compta')), ini = fi > 1000 ? fi - 30 : 0, t0 = null;
    if (reduit) { el.textContent = fi; return; }
    function f(t) {
      if (!t0) { t0 = t; }
      var k = Math.min((t - t0) / 1200, 1), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(ini + (fi - ini) * e);
      if (k < 1) { requestAnimationFrame(f); }
    }
    requestAnimationFrame(f);
  }
  var revela = document.querySelectorAll('.revela');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entrades) {
      entrades.forEach(function (e) {
        if (!e.isIntersecting) { return; }
        e.target.classList.add('visible');
        e.target.querySelectorAll('[data-compta]').forEach(compta);
        io.unobserve(e.target);
      });
    }, { threshold: 0, rootMargin: '0px 0px -8% 0px' });   // amb 0 també funciona amb seccions molt altes (mòbil)
    revela.forEach(function (el) { io.observe(el); });
  } else {
    revela.forEach(function (el) { el.classList.add('visible'); });
  }

  // 3. Botó de mode clar / fosc, al costat del selector d'idioma (per defecte segueix el sistema; la tria es recorda)
  var lloc = document.querySelector('header .idiomes') || document.querySelector('header nav .seccions') || document.querySelector('header nav');
  if (lloc) {
    var arrel = document.documentElement;
    var TXT = { ca: ['Mode fosc', 'Mode clar'], es: ['Modo oscuro', 'Modo claro'], en: ['Dark mode', 'Light mode'] };
    var txt = TXT[(arrel.lang || 'ca').slice(0, 2)] || TXT.ca;
    var esFosc = function () { var t = arrel.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; };
    var boto = document.createElement('button');
    boto.type = 'button'; boto.className = 'boto-tema';
    var etiqueta = function () {
      var f = esFosc(), t = f ? txt[1] : txt[0];
      boto.textContent = f ? '☀' : '☾';
      boto.title = t; boto.setAttribute('aria-label', t);
    };
    etiqueta();
    boto.addEventListener('click', function () {
      var nou = esFosc() ? 'clar' : 'fosc';
      arrel.setAttribute('data-tema', nou);
      try { localStorage.setItem('tema', nou); } catch (e) {}
      etiqueta();
      document.dispatchEvent(new Event('canvitema'));
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', etiqueta);
    lloc.appendChild(boto);
  }
})();

// 4b. Confiança de les xifres d'avui (la mateixa regla a tot el web; el widget.html en té una còpia).
//    Mira dues coses de la imatge Sentinel-2 d'on surt la xifra:
//      - quants dies fa (compten en hora de Catalunya),
//      - quina part de la zona es veia (sense núvols).
//    Alta: 5 dies o menys i almenys la meitat de la zona visible. Mitjana: de 6 a 10 dies. Baixa: més de 10 dies
//    o menys de la meitat visible. Per què aquests llindars: qualitat/proves/confianca.py (amb dies clars, el % nevat
//    canvia una mediana de 5 punts en 5 dies i de 9 punts en 6-10 dies; amb menys de la meitat visible, l'error
//    de l'estimació sota núvols es triplica). Explicat a com-funciona.html#confianca.
window.CONFIANCA = { diesAlta: 5, diesMitjana: 10, minVisible: 50 };
window.diesDes = function (dataISO) {
  var avui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return Math.max(0, Math.round((Date.parse(avui + 'T00:00:00Z') - Date.parse(dataISO + 'T00:00:00Z')) / 86400000));
};
window.confianca = function (dataISO, visible, totaArea) {
  var C = window.CONFIANCA, dies = window.diesDes(dataISO), vis = visible == null ? null : Math.round(visible);
  var nivell = (vis != null && vis < C.minVisible) || dies > C.diesMitjana ? 'baixa' : dies > C.diesAlta ? 'mitjana' : 'alta';
  var quan = dies === 0 ? 'Imatge d\'avui' : dies === 1 ? 'Imatge d\'ahir' : 'Imatge de fa ' + dies + ' dies';
  var motiu = nivell === 'alta' ? 'Confiança alta: imatge de 5 dies o menys i almenys la meitat de la zona visible.' :
    nivell === 'mitjana' ? 'Confiança mitjana: la imatge té de 6 a 10 dies i la neu pot haver canviat.' :
    (vis != null && vis < C.minVisible ? 'Confiança baixa: es veia menys de la meitat de la zona; la resta s\'estima.' :
      'Confiança baixa: la imatge té més de 10 dies i la neu pot haver canviat molt.');
  var el = document.createElement('a');
  el.className = 'confianca ' + nivell;
  el.href = 'com-funciona.html#confianca';
  el.title = motiu + ' Toca per veure com es decideix.';
  el.textContent = nivell === 'alta' ? 'Confiança alta' : nivell === 'mitjana' ? 'Confiança mitjana' : 'Confiança baixa';
  var visText = vis == null ? '' : vis + (totaArea ? ' % de l\'àrea visible' : ' % de la zona visible');
  return { nivell: nivell, dies: dies, visible: vis, quan: quan, visText: visText, element: el,
    // Omple un element amb «Imatge de fa N dies · N % visible» i l'etiqueta (trossos separats perquè es tradueixin sols)
    pinta: function (dest) {
      dest.textContent = '';
      dest.appendChild(document.createTextNode(quan));
      if (visText) { dest.appendChild(document.createTextNode(' · ')); dest.appendChild(document.createTextNode(visText)); }
      dest.appendChild(el);
    } };
};

// 4. Capa de neu dels mapes, lleugera per al mòbil: a vista general es fa servir una sola imatge
//    (dades/mapa_neu_capa.png) i, només en apropar-s'hi, les peces de 20 m que queden a la vista.
window.capaNeu = function (m, op) {
  var v = '?v=' + encodeURIComponent(m.data);
  var general = L.imageOverlay(m.capes.neu + v, m.limits, op);
  if (!m.capes.neu_parts || !m.capes.neu_parts.length) { return general; }
  var grup = L.featureGroup(), llest = {}, limits = L.latLngBounds(m.limits);
  var peces = m.capes.neu_parts.map(function (p, i) {
    var l = L.imageOverlay(p.fitxer + v, p.limits, op);
    l.once('load', function () { llest[i] = true; actualitza(); });
    return l;
  });
  function actualitza() {
    var mapa = grup._map;
    if (!mapa) { return; }
    var z = mapa.getZoom(), vista = mapa.getBounds();
    var ample = mapa.project(limits.getNorthEast(), z).x - mapa.project(limits.getSouthWest(), z).x;
    var ampleGeneral = (general.getElement() && general.getElement().naturalWidth) || 3000;
    var detall = ample * Math.min(window.devicePixelRatio || 1, 2) > ampleGeneral * 1.2;
    var totes = true;
    peces.forEach(function (l, i) {
      if (detall && vista.intersects(l.getBounds())) {
        if (!grup.hasLayer(l)) { grup.addLayer(l); }
        if (!llest[i]) { totes = false; }
      } else if (!detall && grup.hasLayer(l)) { grup.removeLayer(l); }
    });
    // La imatge general es manté a sota mentre les peces es carreguen
    if (detall && totes) { if (grup.hasLayer(general)) { grup.removeLayer(general); } }
    else if (!grup.hasLayer(general)) { grup.addLayer(general); general.bringToBack(); }
  }
  grup.onAdd = function (mapa) { L.FeatureGroup.prototype.onAdd.call(grup, mapa); mapa.on('zoomend moveend', actualitza); actualitza(); };
  grup.onRemove = function (mapa) { mapa.off('zoomend moveend', actualitza); L.FeatureGroup.prototype.onRemove.call(grup, mapa); };
  grup.setOpacity = function (o) { general.setOpacity(o); peces.forEach(function (l) { l.setOpacity(o); }); return grup; };
  return grup;
};

// Control de qualitat del gruix de neu de la XEMA (variable 38): treu les lectures errònies del sensor.
// punts: [{x: temps en ms, y: cm}] ordenats per temps. Retorna una còpia sense les lectures dolentes.
// 1) Fora de rang: valors no numèrics, negatius (es posen a 0) i > 400 cm (com el filtre del servidor).
// 2) Pics: una lectura que s'allunya en el mateix sentit de la mediana de les lectures d'abans i de les d'després
//    (finestra de 3 h) més de 8 cm + 10 % del gruix es descarta. Una nevada real puja de mica en mica i es queda,
//    per això no la toca. A la vora de la sèrie (només hi ha lectures d'un costat) el marge és de 20 cm + 10 %.
// Per a sèries diàries, opcions {finestra: 3 * 86400000, marge: 15}.
window.netejaGruix = function (punts, op) {
  op = op || {};
  var F = op.finestra || 3 * 3600000, M = op.marge == null ? 8 : op.marge, MV = op.margeVora || 20, MAX = op.max || 400;
  var p = punts.filter(function (q) { return isFinite(q.y) && q.y <= MAX; })
    .map(function (q) { return { x: q.x, y: Math.max(0, q.y) }; });
  function mediana(v) { v.sort(function (a, b) { return a - b; }); var n = v.length; return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2; }
  var dolent = p.map(function (q, i) {
    var abans = [], despres = [], j;
    for (j = i - 1; j >= 0 && q.x - p[j].x <= F; j--) { abans.push(p[j].y); }
    for (j = i + 1; j < p.length && p[j].x - q.x <= F; j++) { despres.push(p[j].y); }
    var a = abans.length >= 2 ? mediana(abans) : null, d = despres.length >= 2 ? mediana(despres) : null;
    if (a != null && d != null) {
      var da = q.y - a, dd = q.y - d, m = M + 0.1 * Math.max(a, d);
      return (da > m && dd > m) || (da < -m && dd < -m);
    }
    var r = a != null ? a : d;
    return r != null && Math.abs(q.y - r) > MV + 0.1 * r;
  });
  return p.filter(function (q, i) { return !dolent[i]; });
};

// Comptador de visites amb GoatCounter (sense galetes ni dades personals; no cal avís de consentiment).
// Només compta a la web publicada. El total es mostra discretament al peu de pàgina.
(function () {
  if (location.hostname !== 'martiroca99.github.io') { return; }
  var BASE = 'https://nivomarti.goatcounter.com';
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://gc.zgo.at/count.js';
  s.setAttribute('data-goatcounter', BASE + '/count');
  document.head.appendChild(s);

  var peu = document.querySelector('footer');
  if (!peu || !window.fetch) { return; }
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var mot = { ca: 'visites', es: 'visitas', en: 'visits' }[lang] || 'visites';
  fetch(BASE + '/counter/TOTAL.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var n = d && parseInt(String(d.count).replace(/\D/g, ''), 10);
    if (!n) { return; }
    var el = document.createElement('div');
    el.className = 'visites';
    el.setAttribute('translate', 'no');
    el.textContent = n.toLocaleString(lang === 'en' ? 'en-GB' : lang + '-ES') + ' ' + mot;
    peu.appendChild(el);
  }).catch(function () {});
})();

// Mòbil: el menú de pàgines llisca en una fila; posa la pàgina actual a la vista
(function () {
  var fila = document.querySelector('nav .pagines'), act = fila && fila.querySelector('[aria-current="page"]');
  if (!act || fila.scrollWidth <= fila.clientWidth) return;
  fila.scrollLeft = Math.max(0, act.offsetLeft - fila.offsetLeft - 16);
})();

// Data d'actualització de les dades al peu de cada pàgina (llegida del fitxer de dades de la pàgina)
(function () {
  var el = document.getElementById('dades-act');
  if (!el || !window.fetch) { return; }
  var peu = el.closest('footer');
  var url = (peu && peu.getAttribute('data-dades')) || 'dades/actual.json';
  var camp = (peu && peu.getAttribute('data-camp')) || 'actualitzat';
  fetch(url).then(function (r) { return r.json(); }).then(function (d) {
    var s = d && d[camp]; if (!s) { return; }
    var dt = new Date(s); if (isNaN(dt)) { return; }
    var lang = document.documentElement.lang || 'ca';
    el.textContent = dt.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
    el.setAttribute('datetime', dt.toISOString());
    el.title = dt.toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' });
  }).catch(function () { el.parentNode && (el.textContent = '–'); });
})();

// Cita: posa la data d'avui i botó per copiar-la (Sobre el projecte)
(function () {
  var cita = document.getElementById('cita-text');
  if (!cita) { return; }
  var avui = cita.querySelector('.cita-avui');
  if (avui) { avui.textContent = new Date().toLocaleDateString('ca-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  var boto = document.getElementById('cita-copia');
  if (!boto || !navigator.clipboard) { if (boto) { boto.hidden = true; } return; }
  var txt0 = boto.textContent;
  boto.addEventListener('click', function () {
    navigator.clipboard.writeText(cita.textContent.replace(/\s+/g, ' ').trim()).then(function () {
      boto.textContent = ({ es: 'Copiada ✓', en: 'Copied ✓' })[(document.documentElement.lang || 'ca').slice(0, 2)] || 'Copiada ✓';
      setTimeout(function () { boto.textContent = txt0; }, 2000);
    });
  });
})();

// Compartir: la pàgina (peu), cada gràfic (icona al costat del títol) i la fitxa d'una zona (window.comparteix).
// Al mòbil fa servir el menú de compartir del sistema; a l'ordinador, un menú petit amb WhatsApp, Telegram, X i copiar l'enllaç.
// Els gràfics es poden compartir o baixar com a imatge PNG amb el títol i l'adreça del web.
(function () {
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var T = {
    ca: { comp: 'Comparteix', pag: 'Comparteix aquesta pàgina', graf: 'Comparteix aquest gràfic', copia: "Copia l'enllaç", copiat: 'Enllaç copiat', baixa: 'Baixa la imatge (PNG)', web: 'La neu en xifres' },
    es: { comp: 'Comparte', pag: 'Comparte esta página', graf: 'Comparte este gráfico', copia: 'Copia el enlace', copiat: 'Enlace copiado', baixa: 'Descarga la imagen (PNG)', web: 'La nieve en cifras' },
    en: { comp: 'Share', pag: 'Share this page', graf: 'Share this chart', copia: 'Copy link', copiat: 'Link copied', baixa: 'Download image (PNG)', web: 'Snow in Numbers' }
  }[lang] || null;
  if (!T) { return; }
  var ICONA = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
  var tactil = window.matchMedia('(pointer: coarse)').matches;
  var menu = null;

  function urlNeta(ancora) {
    var u = location.href.split('#')[0].split('?')[0];
    return ancora ? u + '#' + ancora : u;
  }
  function tanca() { if (menu) { menu.remove(); menu = null; document.removeEventListener('click', foraMenu, true); } }
  function foraMenu(e) { if (menu && !menu.contains(e.target)) { tanca(); } }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { tanca(); } });

  // Imatge del gràfic: fons del tema, títol a dalt i adreça del web a baix
  function imatge(canvas, titol, cb, extra) {
    var esc = Math.max(1, canvas.width / (canvas.clientWidth || canvas.width)), w = canvas.width, h = canvas.height, m = 18 * esc, cap = 44 * esc, peu = (extra ? 48 : 30) * esc;
    var c = document.createElement('canvas'); c.width = w + 2 * m; c.height = h + cap + peu;
    var x = c.getContext('2d'), st = getComputedStyle(document.body);
    x.fillStyle = st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)' ? st.backgroundColor : '#ffffff';
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = st.color || '#1f2937';
    x.font = '700 ' + (17 * esc) + 'px Inter, system-ui, sans-serif';
    x.fillText(titol, m, 30 * esc);
    x.drawImage(canvas, m, cap);
    x.font = '500 ' + (12 * esc) + 'px Inter, system-ui, sans-serif';
    x.globalAlpha = 0.7;
    x.fillText(T.web + ' · martiroca99.github.io/nivomarti', m, c.height - 11 * esc);
    if (extra) { x.fillText(extra, m, c.height - 29 * esc); }
    c.toBlob(cb, 'image/png');
  }
  window.imatgeGrafic = imatge;   // el laboratori la fa servir per als seus botons de PNG
  function nomFitxer(titol) {
    return (titol || 'grafic').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + '.png';
  }

  function comparteix(boto, o) {
    var text = o.titol ? o.titol + ' · ' + T.web : document.title;
    if (tactil && navigator.share) {
      var basic = function () { navigator.share({ title: text, text: text, url: o.url }).catch(function () {}); };
      if (o.canvas && navigator.canShare && window.File) {
        imatge(o.canvas, o.titol, function (b) {
          var f = b && new File([b], nomFitxer(o.titol), { type: 'image/png' });
          if (f && navigator.canShare({ files: [f] })) {
            navigator.share({ files: [f], title: text, text: text + '\n' + o.url }).catch(function () {});
          } else { basic(); }
        });
      } else { basic(); }
      return;
    }
    if (menu) { var era = menu.boto === boto; tanca(); if (era) { return; } }
    menu = document.createElement('div');
    menu.className = 'menu-comparteix'; menu.boto = boto; menu.setAttribute('role', 'menu');
    var tu = encodeURIComponent(text), uu = encodeURIComponent(o.url);
    var opcions = [
      ['WhatsApp', 'https://wa.me/?text=' + encodeURIComponent(text + ' ' + o.url)],
      ['Telegram', 'https://t.me/share/url?url=' + uu + '&text=' + tu],
      ['X', 'https://x.com/intent/post?url=' + uu + '&text=' + tu]
    ];
    menu.innerHTML = opcions.map(function (p) { return '<a role="menuitem" target="_blank" rel="noopener" href="' + p[1] + '">' + p[0] + '</a>'; }).join('') +
      '<button type="button" role="menuitem" data-acc="copia">' + T.copia + '</button>' +
      (o.canvas ? '<button type="button" role="menuitem" data-acc="baixa">' + T.baixa + '</button>' : '');
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]');
      if (!b) { if (e.target.closest('a')) { setTimeout(tanca, 0); } return; }
      if (b.getAttribute('data-acc') === 'copia') {
        var fet = function () { b.textContent = T.copiat + ' ✓'; setTimeout(tanca, 1100); };
        if (navigator.clipboard) { navigator.clipboard.writeText(o.url).then(fet, function () { prompt(T.copia, o.url); }); } else { prompt(T.copia, o.url); }
      } else {
        imatge(o.canvas, o.titol, function (bl) {
          var a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = nomFitxer(o.titol);
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000); tanca();
        });
      }
    });
    document.body.appendChild(menu);
    var r = boto.getBoundingClientRect(), mw = menu.offsetWidth;
    menu.style.top = (r.bottom + window.scrollY + 6) + 'px';
    menu.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - mw - 8)) + 'px';
    setTimeout(function () { document.addEventListener('click', foraMenu, true); }, 0);
  }
  window.comparteix = function (boto, url, titol) { comparteix(boto, { url: url, titol: titol }); };

  function botoIcona(etiqueta) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'boto-comparteix'; b.innerHTML = ICONA;
    b.title = etiqueta; b.setAttribute('aria-label', etiqueta);
    return b;
  }
  // Gràfics
  document.querySelectorAll('.grafic .cap-grafic h3').forEach(function (h3) {
    var g = h3.closest('.grafic'), sec = h3.closest('section[id]');
    if (g.hasAttribute('data-sense-comparteix')) { return; }   // el laboratori té els seus botons
    var b = botoIcona(T.graf);
    h3.parentNode.insertBefore(b, h3.nextSibling);   // fora del h3: alguns títols els reescriu el script
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var titol = (h3.textContent || '').trim();
      comparteix(b, { url: urlNeta(sec ? sec.id : ''), titol: titol, canvas: g.querySelector('canvas') });
    });
  });
  // Peu de pàgina
  var peu = document.querySelector('footer');
  if (peu) {
    var bp = document.createElement('button');
    bp.type = 'button'; bp.className = 'comparteix-peu'; bp.innerHTML = ICONA + ' ' + T.pag;
    bp.addEventListener('click', function (e) { e.stopPropagation(); comparteix(bp, { url: urlNeta(''), titol: '' }); });
    var d = document.createElement('div'); d.appendChild(bp);
    peu.insertBefore(d, peu.firstChild);
  }
})();

// Ajuda «?» als gràfics complexos: el text és a l'HTML (<div class="ajuda" hidden> just després del títol),
// així es tradueix amb la resta de la pàgina. Aquí només es crea el botó i la finestreta.
(function () {
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var T = {
    ca: { boto: 'Com es llegeix aquest gràfic', tanca: 'Tanca' },
    es: { boto: 'Cómo se lee este gráfico', tanca: 'Cerrar' },
    en: { boto: 'How to read this chart', tanca: 'Close' }
  }[lang] || { boto: 'Ajuda', tanca: '×' };
  var obert = null;

  function tanca(tornaFocus) {
    if (!obert) { return; }
    var o = obert; obert = null;
    o.caixa.hidden = true;
    o.boto.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', fora, true);
    if (tornaFocus) { o.boto.focus(); }
  }
  function fora(e) { if (obert && !obert.caixa.contains(e.target) && !obert.boto.contains(e.target)) { tanca(false); } }
  function situa(o) {
    var c = o.caixa, r = o.boto.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    c.style.width = Math.min(340, vw - 16) + 'px';
    c.style.top = (r.bottom + window.scrollY + 8) + 'px';
    c.style.left = Math.max(8, Math.min(r.left + window.scrollX - 12, window.scrollX + vw - c.offsetWidth - 8)) + 'px';
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && obert) { tanca(true); } });
  window.addEventListener('resize', function () { if (obert) { situa(obert); } });
  // Si la pàgina canvia d'alçada amb la finestreta oberta (imatges o gràfics que acaben de carregar), la torna a enganxar al botó
  if ('ResizeObserver' in window) { new ResizeObserver(function () { if (obert) { situa(obert); } }).observe(document.body); }

  document.querySelectorAll('.ajuda[id]').forEach(function (caixa) {
    var h = caixa.previousElementSibling;
    while (h && !/^H[2-4]$/.test(h.tagName)) { h = h.previousElementSibling; }
    if (!h) { return; }
    var titol = (h.textContent || '').trim();
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'boto-ajuda'; b.title = T.boto;
    b.setAttribute('aria-label', T.boto + ': ' + titol);
    b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', caixa.id);
    // Fora del títol si el script el reescriu (té id) o si és a la capçalera d'un gràfic; si no, al final del títol
    if (h.id || h.parentNode.classList.contains('cap-grafic')) { h.parentNode.insertBefore(b, h.nextSibling); } else { h.appendChild(b); }
    var x = document.createElement('button');
    x.type = 'button'; x.className = 'ajuda-tanca'; x.setAttribute('aria-label', T.tanca); x.textContent = '×';
    caixa.insertBefore(x, caixa.firstChild);
    caixa.setAttribute('role', 'dialog'); caixa.setAttribute('aria-label', T.boto + ': ' + titol); caixa.tabIndex = -1;
    document.body.appendChild(caixa);   // a nivell de pàgina: cap targeta la retalla
    var o = { boto: b, caixa: caixa };
    x.addEventListener('click', function () { tanca(true); });
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var era = obert === o; tanca(false);
      if (era) { return; }
      obert = o; caixa.hidden = false; b.setAttribute('aria-expanded', 'true');
      situa(o); caixa.focus({ preventScroll: true });
      setTimeout(function () { document.addEventListener('click', fora, true); }, 0);
    });
  });
})();

// App instal·lable (PWA): service worker, botó «Instal·la l'app» al peu i, al mòbil, un avís discret
(function () {
  var js = document.currentScript && document.currentScript.src;
  if (!js || !('serviceWorker' in navigator)) { return; }
  var sw = new URL('sw.js', js);
  window.addEventListener('load', function () {
    navigator.serviceWorker.register(sw.href, { scope: new URL('./', sw).pathname }).catch(function () {});
  });

  var dins = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (dins) { return; }   // ja s'està fent servir com a app
  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var android = /Android/.test(ua);
  var mobil = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var T = {
    ca: { titol: 'Instal·la l\'app', boto: 'Instal·la', tanca: 'Tanca', peu: 'Instal·la l\'app',
          text: 'Tingues La neu en xifres a la pantalla d\'inici, també sense connexió.',
          ios: 'Toca <b>Comparteix</b> <span aria-hidden="true">⬆︎</span> i després <b>Afegeix a la pantalla d\'inici</b>.',
          passosIos: ['Obre aquesta pàgina amb <b>Safari</b>.', 'Toca el botó <b>Comparteix</b> {C} a la barra de baix.',
                      'Tria <b>Afegeix a la pantalla d\'inici</b> i toca <b>Afegeix</b>.'],
          passosAndroid: ['Toca el menú <b>⋮</b> de Chrome (a dalt a la dreta).', 'Tria <b>Instal·la l\'aplicació</b> o <b>Afegeix a la pantalla d\'inici</b>.'],
          passosPc: ['Al Chrome o l\'Edge, fes clic a la icona d\'instal·lar {I} de la barra d\'adreces.', 'O al menú <b>⋮</b>: <b>Desa i comparteix › Instal·la la pàgina com a aplicació</b>.'],
          fet: 'L\'app s\'obrirà sola, a pantalla completa, i les pàgines que hagis vist es podran consultar sense connexió.' },
    es: { titol: 'Instala la app', boto: 'Instalar', tanca: 'Cerrar', peu: 'Instala la app',
          text: 'Ten La nieve en cifras en la pantalla de inicio, también sin conexión.',
          ios: 'Toca <b>Compartir</b> <span aria-hidden="true">⬆︎</span> y luego <b>Añadir a pantalla de inicio</b>.',
          passosIos: ['Abre esta página con <b>Safari</b>.', 'Toca el botón <b>Compartir</b> {C} en la barra inferior.',
                      'Elige <b>Añadir a pantalla de inicio</b> y toca <b>Añadir</b>.'],
          passosAndroid: ['Toca el menú <b>⋮</b> de Chrome (arriba a la derecha).', 'Elige <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.'],
          passosPc: ['En Chrome o Edge, haz clic en el icono de instalar {I} de la barra de direcciones.', 'O en el menú <b>⋮</b>: <b>Guardar y compartir › Instalar página como aplicación</b>.'],
          fet: 'La app se abrirá a pantalla completa y las páginas que hayas visto se podrán consultar sin conexión.' },
    en: { titol: 'Install the app', boto: 'Install', tanca: 'Close', peu: 'Install the app',
          text: 'Keep Snow in Numbers on your home screen, offline too.',
          ios: 'Tap <b>Share</b> <span aria-hidden="true">⬆︎</span> then <b>Add to Home Screen</b>.',
          passosIos: ['Open this page in <b>Safari</b>.', 'Tap the <b>Share</b> button {C} in the bottom bar.',
                      'Choose <b>Add to Home Screen</b> and tap <b>Add</b>.'],
          passosAndroid: ['Tap Chrome\'s <b>⋮</b> menu (top right).', 'Choose <b>Install app</b> or <b>Add to Home screen</b>.'],
          passosPc: ['In Chrome or Edge, click the install icon {I} in the address bar.', 'Or in the <b>⋮</b> menu: <b>Save and share › Install page as app</b>.'],
          fet: 'The app opens full screen, and pages you have visited stay available offline.' }
  }[lang];
  if (!T) { return; }
  var ICONA_COMPARTIR = '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" aria-label="⬆︎"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICONA_INSTAL = '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.5v6M9.5 11 12 13.5 14.5 11M8 20h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICONA_MOBIL = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v7M9.5 11.5 12 14l2.5-2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var iconaApp = new URL('img/app/icona-192.png', sw).href;

  var st = document.createElement('style');
  st.textContent = '.avis-app{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:2000;display:flex;gap:10px;align-items:center;' +
    'padding:10px 12px;border-radius:14px;background:var(--pagina,#fff);color:var(--text,#1d2330);border:1px solid var(--targeta-vora,#d4e2f1);' +
    'box-shadow:0 8px 28px rgba(8,22,46,.28);font-size:.88rem;line-height:1.35;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);animation:avis-app .35s ease-out}' +
    '.avis-app img{width:40px;height:40px;border-radius:10px;flex:none}.avis-app p{margin:0;flex:1}.avis-app strong{display:block;font-size:.95rem}' +
    '.avis-app .instal{flex:none;border:0;border-radius:999px;padding:8px 14px;font:inherit;font-weight:600;background:#12345f;color:#fff;cursor:pointer}' +
    '.avis-app .tanca,.guia-app .tanca{flex:none;border:0;background:none;color:var(--suau,#5b6475);font-size:1.4rem;line-height:1;padding:4px 6px;cursor:pointer}' +
    '@keyframes avis-app{from{transform:translateY(120%);opacity:0}}' +
    'footer .boto-app{display:inline-flex;align-items:center;gap:7px;margin:4px 0 10px;padding:7px 16px;border-radius:999px;border:1px solid rgba(143,193,255,.5);' +
    'background:rgba(143,193,255,.12);color:#fff;font:inherit;font-weight:600;line-height:1.3;cursor:pointer;transition:background .15s,border-color .15s}' +
    'footer .boto-app:hover,footer .boto-app:focus-visible{background:rgba(143,193,255,.24);border-color:#fff}' +
    '.guia-app-fons{position:fixed;inset:0;z-index:2001;background:rgba(8,22,46,.45);display:flex;align-items:flex-end;justify-content:center;padding:12px;animation:guia-fons .2s ease-out}' +
    '@media(min-width:700px){.guia-app-fons{align-items:center}}' +
    '.guia-app{position:relative;max-width:420px;width:100%;box-sizing:border-box;padding:18px 20px 16px;border-radius:18px;background:var(--targeta-b,#fff);color:var(--text,#1d2330);' +
    'border:1px solid var(--targeta-vora,#d4e2f1);box-shadow:0 14px 40px rgba(8,22,46,.35);font-size:.95rem;line-height:1.45;animation:avis-app .3s ease-out;margin-bottom:env(safe-area-inset-bottom)}' +
    '.guia-app .cap{display:flex;align-items:center;gap:12px;margin-bottom:10px}.guia-app .cap img{width:48px;height:48px;border-radius:12px}' +
    '.guia-app .tit{margin:0;font-size:1.1rem;flex:1}.guia-app ol{margin:0 0 10px;padding-left:1.3em}.guia-app li{margin:6px 0}' +
    '.guia-app .ic{vertical-align:-3px;color:var(--neu,#1f6feb)}.guia-app .nota{margin:0;font-size:.85rem;color:var(--suau,#5b6475)}' +
    '@keyframes guia-fons{from{opacity:0}}' +
    '@media (prefers-reduced-motion:reduce){.avis-app,.guia-app,.guia-app-fons{animation:none}}';
  document.head.appendChild(st);

  var peticio = null, caixa = null, boto = null;

  // Finestreta amb els passos (iPhone, o quan el navegador no ofereix el diàleg d'instal·lació)
  function guia() {
    var passos = ios ? T.passosIos : (android ? T.passosAndroid : T.passosPc);
    var fons = document.createElement('div');
    fons.className = 'guia-app-fons';
    fons.innerHTML = '<div class="guia-app" role="dialog" aria-modal="true" aria-labelledby="guia-app-t">' +
      '<div class="cap"><img src="' + iconaApp + '" alt=""><strong class="tit" id="guia-app-t">' + T.titol + '</strong>' +
      '<button type="button" class="tanca" aria-label="' + T.tanca + '">×</button></div>' +
      '<ol>' + passos.map(function (p) { return '<li>' + p.replace('{C}', ICONA_COMPARTIR).replace('{I}', ICONA_INSTAL) + '</li>'; }).join('') + '</ol>' +
      '<p class="nota">' + T.fet + '</p></div>';
    var abans = document.activeElement;
    function tanca() { fons.remove(); document.removeEventListener('keydown', tecla); if (abans && abans.focus) { abans.focus(); } }
    function tecla(e) { if (e.key === 'Escape') { tanca(); } }
    fons.addEventListener('click', function (e) { if (e.target === fons) { tanca(); } });
    fons.querySelector('.tanca').addEventListener('click', tanca);
    document.addEventListener('keydown', tecla);
    document.body.appendChild(fons);
    fons.querySelector('.tanca').focus();
  }

  function instala() {
    if (!peticio) { guia(); return; }
    var p = peticio; peticio = null;
    amaga(false);
    p.prompt();
    p.userChoice.then(function (r) { if (r && r.outcome === 'dismissed') { amaga(true); } }).catch(function () {});
  }

  // Botó al peu de totes les pàgines
  var peu = document.querySelector('footer');
  if (peu) {
    boto = document.createElement('button');
    boto.type = 'button';
    boto.className = 'boto-app';
    boto.innerHTML = ICONA_MOBIL + '<span>' + T.peu + '</span>';
    boto.addEventListener('click', instala);
    var envol = document.createElement('div');
    envol.appendChild(boto);
    peu.insertBefore(envol, peu.firstChild);
  }

  function amaga(perSempre) {
    if (caixa) { caixa.remove(); caixa = null; }
    if (perSempre) { try { localStorage.setItem('app-avis', 'no'); } catch (e) {} }
  }

  // Avís flotant: només al mòbil, a partir de la segona visita, i fins que es tanca
  var visites = 0, avisOk = mobil;
  try {
    if (localStorage.getItem('app-avis') === 'no') { avisOk = false; }
    if (avisOk) {
      visites = (parseInt(localStorage.getItem('app-visites'), 10) || 0) + 1;
      localStorage.setItem('app-visites', String(visites));
    }
  } catch (e) { avisOk = false; }

  // No tapa la primera pantalla (cercadors, xifres): espera que la persona hagi fet scroll i no estigui escrivint
  function mostra() {
    if (!avisOk || caixa || (!peticio && !ios)) { return; }
    var actiu = document.activeElement;
    if (window.scrollY < window.innerHeight * 0.8 || (actiu && /^(INPUT|SELECT|TEXTAREA)$/.test(actiu.tagName))) {
      if (!mostra.espera) {
        mostra.espera = function () { if (window.scrollY >= window.innerHeight * 0.8) { window.removeEventListener('scroll', mostra.espera); mostra.espera = null; setTimeout(mostra, 1500); } };
        window.addEventListener('scroll', mostra.espera, { passive: true });
      }
      return;
    }
    caixa = document.createElement('div');
    caixa.className = 'avis-app';
    caixa.setAttribute('role', 'dialog');
    caixa.setAttribute('aria-label', T.titol);
    caixa.innerHTML = '<img src="' + iconaApp + '" alt="">' +
      '<p><strong>' + T.titol + '</strong>' + (peticio ? T.text : T.ios) + '</p>' +
      (peticio ? '<button type="button" class="instal">' + T.boto + '</button>' : '') +
      '<button type="button" class="tanca" aria-label="' + T.tanca + '">×</button>';
    caixa.querySelector('.tanca').addEventListener('click', function () { amaga(true); });
    var b = caixa.querySelector('.instal');
    if (b) { b.addEventListener('click', instala); }
    document.body.appendChild(caixa);
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    peticio = e;
    if (visites >= 2) { setTimeout(mostra, 6000); }
  });
  window.addEventListener('appinstalled', function () {
    amaga(true);
    if (boto) { boto.parentNode.remove(); boto = null; }
  });
  // A l'iPhone no hi ha avís del navegador: s'explica com fer-ho, a partir de la segona visita
  if (ios && visites >= 2) { setTimeout(mostra, 8000); }
})();

// Enllaços «Compara» dels gràfics: obren el laboratori amb la zona que hi ha triada a la pàgina
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a.boto-lab[data-zona]');
  if (!a) { return; }
  var sel = document.getElementById(a.getAttribute('data-zona'));
  if (!sel || sel.selectedIndex < 0) { return; }
  var i = sel.selectedIndex, h = a.getAttribute('href');
  a.setAttribute('href', h.replace(/([=~])([a-z0-9_]+)\.\d+\./g, '$1$2.' + i + '.').replace(/([#&])z=\d+/, '$1z=' + i));
});

// Novetat: avís flotant del Laboratori de dades (es pot tancar i no torna a sortir; caduca sol)
(function () {
  var CLAU = 'novetat-lab', FI = new Date(2027, 1, 1);
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var T = {
    ca: { nou: 'Novetat', t: 'Laboratori de dades', d: 'Compara zones, temporades i fonts, i fes el teu gràfic', vull: 'Prova-ho', tanca: 'Tanca l\'avís' },
    es: { nou: 'Novedad', t: 'Laboratorio de datos', d: 'Compara zonas, temporadas y fuentes, y haz tu gráfico', vull: 'Pruébalo', tanca: 'Cierra el aviso' },
    en: { nou: 'New', t: 'Data lab', d: 'Compare zones, seasons and sources, and make your own chart', vull: 'Try it', tanca: 'Close notice' }
  }[lang];
  if (!T || new Date() > FI || /laboratori\.html$/.test(location.pathname) || document.body.classList.contains('sense-novetat')) { return; }
  try { if (localStorage.getItem(CLAU) === 'vist') { return; } } catch (e) { return; }
  if (window.matchMedia('(display-mode: standalone)').matches && !document.querySelector('footer')) { return; }
  setTimeout(function () {
    if (document.querySelector('.avis-app, .guia-app')) { return; }   // no se superposa a l'avís d'instal·lar l'app
    var a = document.createElement('a');
    a.className = 'novetat';
    a.href = (lang === 'ca' ? '' : lang + '/') + 'laboratori.html';
    a.innerHTML = '<span class="novetat-xip">' + T.nou + '</span><span class="novetat-text"><b>' + T.t + '</b><span>' + T.d + '</span></span>' +
      '<span class="novetat-vull">' + T.vull + ' →</span><button type="button" class="novetat-tanca" aria-label="' + T.tanca + '" title="' + T.tanca + '">×</button>';
    var marca = function () { try { localStorage.setItem(CLAU, 'vist'); } catch (e) {} };
    a.addEventListener('click', function (e) {
      if (e.target.closest('.novetat-tanca')) { e.preventDefault(); e.stopPropagation(); marca(); a.classList.add('fora'); setTimeout(function () { a.remove(); }, 300); return; }
      marca();
    });
    document.body.appendChild(a);
  }, 1800);
})();
