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
    el('tl-ara').hidden = !f.ara;     // darrer fotograma: la darrera imatge (la de la targeta i «Abans i ara»)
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
    fotos = (idx.temporades[a] || []).filter(function (f) { return f.f && !f.amaga; });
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
