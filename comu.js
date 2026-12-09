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
