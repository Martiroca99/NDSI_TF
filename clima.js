/* Clima i tendències: MODIS (des del 2000), ERA5-Land i XEMA. Dades a dades/clima/. */
(function () {
  var ZONA_TOTA = "Tota l'àrea";
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var ORIENT = [['N', '#7048e8'], ['E', '#2f9e44'], ['S', '#e03131'], ['O', '#f08c00']];
  var NOMS_BONS = { 'Ribagor�ana': 'Ribagorçana', 'Puigpedr�s': 'Puigpedrós', 'Cad�': 'Cadí', 'Moixer�': 'Moixeró' };
  var resum, serieS2 = null, alta = null, temporades = {}, grafics = {}, orientActives = {}, metrica = 'dies_neu';
  var ordre = { col: 'dies_neu', desc: true };

  // ---------- utilitats
  function netejaNom(n) { Object.keys(NOMS_BONS).forEach(function (k) { n = n.split(k).join(NOMS_BONS[k]); }); return n; }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function num(x, d) { return x == null || isNaN(x) ? '–' : Number(x).toLocaleString('ca-ES', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); }
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dataCurta(x) { var d = typeof x === 'number' ? new Date(x) : parseData(x); return d.getDate() + ' ' + MESOS[d.getMonth()]; }
  function dataLlarga(x) { var d = typeof x === 'number' ? new Date(x) : parseData(x); return d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + d.getFullYear(); }
  function parseData(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function nomTemp(a) { a = Number(a); return a + '-' + String(a + 1).slice(-2); }
  function mitjana(v) { v = v.filter(function (x) { return x != null && !isNaN(x); }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
  function carrega(f) { return fetch(f, { cache: 'no-cache' }).then(function (r) { if (!r.ok) { throw new Error(f); } return r.json(); }); }
  function colors() {
    var f = fosc();
    return { neu: f ? '#5aa2ff' : '#1f6feb', text: f ? '#dfe7f2' : '#1d2330', suau: f ? '#9aabc2' : '#5b6475',
             gris: f ? '#9aabc2' : '#6b7280', reixa: f ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)',
             calid: f ? '#ff8a65' : '#e8590c', fred: f ? '#5aa2ff' : '#1f6feb', fusio: f ? '#ffa94d' : '#f08c00' };
  }
  function opcions(extra) {
    var c = colors();
    var o = {
      locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
      interaction: { mode: 'index', intersect: false },
      elements: { point: { radius: 0, hoverRadius: 4, hitRadius: 8 }, line: { borderWidth: 1.5, cubicInterpolationMode: 'monotone', tension: 0.3 } },
      plugins: { legend: { display: true, position: 'bottom', labels: { color: c.text, usePointStyle: true, pointStyle: 'line', boxWidth: 26 } } },
      scales: { x: { ticks: { color: c.suau, maxRotation: 0, autoSkipPadding: 14 }, grid: { color: c.reixa } },
                y: { ticks: { color: c.suau }, grid: { color: c.reixa } } }
    };
    return Chart.helpers.merge(o, extra || {});
  }
  function dibuixa(id, cfg) {
    if (grafics[id]) { grafics[id].destroy(); }
    grafics[id] = new Chart(document.getElementById(id), cfg);
  }

  // ---------- eix de temporada: 1 de novembre - 1 de juny, amb les mateixes marques cada any
  function eix(anyIni) {
    var ini = new Date(anyIni, 10, 1).getTime(), fi = new Date(anyIni + 1, 5, 1).getTime();
    return { type: 'time', min: ini, max: fi,
      afterBuildTicks: function (scale) {
        var estret = scale.chart.width < 560, t = [];
        for (var m = 0; m <= 7; m++) {
          var d1 = new Date(anyIni, 10 + m, 1).getTime(); if (d1 <= fi) { t.push({ value: d1 }); }
          var d15 = new Date(anyIni, 10 + m, 15).getTime(); if (!estret && d15 < fi) { t.push({ value: d15 }); }
        }
        scale.ticks = t;
      },
      ticks: { autoSkip: false, callback: function (v) { return dataCurta(v); } } };
  }
  function tooltipData(unitat, dec) {
    return { callbacks: {
      title: function (it) { return it.length ? dataLlarga(it[0].parsed.x) : ''; },
      label: function (it) { return it.dataset.label + ': ' + (it.parsed.y == null ? '–' : num(it.parsed.y, dec)) + ' ' + unitat; } },
      filter: function (it) { return !it.dataset.amagaTooltip; } };
  }
  // Sèrie d'una temporada (índex 0 = 1 d'octubre) a punts {x, y}; només de l'1 de novembre a l'1 de juny
  function punts(t, serie, f) {
    var a = t.temporada, ini = new Date(a, 10, 1).getTime(), fi = new Date(a + 1, 5, 1).getTime(), out = [];
    var d0 = parseData(t.inici);
    (serie || []).forEach(function (v, i) {
      var x = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i).getTime();
      if (x >= ini && x <= fi) { out.push({ x: x, y: v == null ? null : (f ? f(v) : v) }); }
    });
    return out;
  }
  // Climatologia (índex = dia 'MM-DD' de resum.dies_clima) a punts de la temporada triada
  function puntsClima(anyIni, serie, f) {
    var ini = new Date(anyIni, 10, 1).getTime(), fi = new Date(anyIni + 1, 5, 1).getTime(), out = [];
    resum.dies_clima.forEach(function (md, i) {
      var m = Number(md.slice(0, 2)), d = Number(md.slice(3, 5));
      var x = new Date(m >= 10 ? anyIni : anyIni + 1, m - 1, d).getTime();
      if (x >= ini && x <= fi && serie) { out.push({ x: x, y: serie[i] == null ? null : (f ? f(serie[i]) : serie[i]) }); }
    });
    return out;
  }
  function climaDia(serie, data) {      // valor climatològic d'un dia 'AAAA-MM-DD'
    var i = resum.dies_clima.indexOf(data.slice(5));
    return i < 0 || !serie ? null : serie[i];
  }
  function ultimIdx(v) { if (!v) { return -1; } for (var i = v.length - 1; i >= 0; i--) { if (v[i] != null) { return i; } } return -1; }
  function dataIdx(t, i) { var d0 = parseData(t.inici); return iso(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i)); }
  function periode() { var p = resum.periode_clima; return p ? p[0] + '–' + (p[1] + 1) : ''; }
  function rangSets(c, cl, f, nomBanda) {   // banda p10-p90 + mitjana
    return [
      { label: 'p90', data: puntsClima(c.any, cl.p90, f), borderWidth: 0, pointRadius: 0, backgroundColor: c.gris + '2e', fill: '+1', order: 3, amagaTooltip: true },
      { label: 'p10', data: puntsClima(c.any, cl.p10, f), borderWidth: 0, pointRadius: 0, backgroundColor: c.gris + '2e', fill: false, order: 3, amagaTooltip: true },
      { label: 'Mitjana ' + periode(), data: puntsClima(c.any, cl.mitjana, f), borderColor: c.gris, backgroundColor: c.gris, borderWidth: 1.6, borderDash: [6, 4], order: 2 }
    ];
  }
  function llegendaRang(nom) {
    return { filter: function (it) { return it.text !== 'p10'; },
      generateLabels: function (ch) {
        var g = colors().gris, l = Chart.defaults.plugins.legend.labels.generateLabels(ch);
        l.forEach(function (x) { if (x.text === 'p90') { x.text = nom || 'Rang habitual (8 de cada 10 temporades)'; x.pointStyle = 'rect'; x.fillStyle = g + '55'; x.strokeStyle = g + '55'; } });
        return l; } };
  }

  // ---------- xips d'orientació (Total sempre; N, E, S, O opcionals)
  function pintaXips() {
    document.querySelectorAll('[data-xips]').forEach(function (cont) {
      cont.innerHTML = '<span class="xip total">Total</span>' + ORIENT.map(function (o) {
        return '<button type="button" class="xip" style="--c:' + o[1] + '" data-o="' + o[0] + '" aria-pressed="' + (orientActives[o[0]] ? 'true' : 'false') +
               '" title="Mostra o amaga l\'orientació ' + o[0] + '">' + o[0] + '</button>';
      }).join('');
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.xip[data-o]');
    if (!b) { return; }
    orientActives[b.dataset.o] = !orientActives[b.dataset.o];
    pintaXips();
    var g = grafics['g-sca'];
    if (g) { g.data.datasets.forEach(function (d) { if (d.orient) { d.hidden = !orientActives[d.orient]; } }); g.update(); }
  });

  // ---------- càrrega
  var selZ = document.getElementById('c-zona'), selT = document.getElementById('c-temp');
  carrega('dades/clima/resum.json').then(function (r) {
    resum = r;
    resum.zones.forEach(function (z) { selZ.add(new Option(netejaNom(z), z)); });
    resum.temporades.slice().reverse().forEach(function (a) { selT.add(new Option(nomTemp(a) + (resum.indicadors[a] && !resum.indicadors[a][ZONA_TOTA].complet ? ' (en curs)' : ''), a)); });
    var esperades = new Date().getFullYear() - (new Date().getMonth() >= 9 ? 1999 : 2000);
    if (!resum.exemple && resum.temporades.length < esperades) {
      var av0 = document.getElementById('c-avis');
      av0.hidden = false;
      av0.textContent = '⏳ S\'estan calculant les temporades anteriors: ja n\'hi ha ' + resum.temporades.length + ' de ' + esperades +
        ' (des del 2000). Les mitjanes, la tendència i el rànquing es completaran sols quan acabi el càlcul.';
    }
    if (resum.exemple) {
      var av = document.getElementById('c-avis');
      av.hidden = false;
      av.textContent = '⚠ Dades d\'exemple inventades per provar la pàgina. Se substituiran soles quan acabi el primer càlcul real.';
    }
    var h = location.hash.match(/temporada=(\d{4})/);
    if (h && resum.temporades.indexOf(Number(h[1])) >= 0) { selT.value = h[1]; }
    // #zona=… (des de la fitxa d'una zona al mapa de la portada)
    var hz = location.hash.match(/zona=([^&]+)/);
    if (hz) { var nz = decodeURIComponent(hz[1]); if (resum.zones.indexOf(nz) >= 0) { selZ.value = nz; } }
    selZ.addEventListener('change', pinta);
    selT.addEventListener('change', pinta);
    document.addEventListener('canvitema', pinta);
    pintaXipsMetrica();
    pintaXips();
    pinta();
    carrega('dades/serie.json').then(function (s) { serieS2 = s; pinta(); }).catch(function () {});
    carrega('dades/swe_alta.json').then(function (a) { alta = a && a.temporades ? a : null; pinta(); }).catch(function () {});
  }).catch(function () {
    document.getElementById('c-avis').hidden = false;
    document.getElementById('c-avis').textContent = 'Encara no hi ha dades d\'aquesta pàgina: s\'estan calculant.';
  });

  function temporada(a) {
    if (!temporades[a]) { temporades[a] = carrega('dades/clima/temporada_' + a + '.json'); }
    return temporades[a];
  }

  function pinta() {
    if (typeof Chart === 'undefined' || !resum) { return; }
    var a = Number(selT.value), zona = selZ.value;
    temporada(a).then(function (t) {
      if (Number(selT.value) !== a || selZ.value !== zona) { return; }
      var c = colors(); c.any = a;
      pintaContext(t, zona, c);
      pintaAigua(t, zona, c);
      pintaIsoterma(t, zona, c);
      pintaFusio(t, zona, c);
    }).catch(function () {});
    pintaHistoria(zona, a);
    pintaRanquing(zona, a);
  }

  // ---------- Sentinel-2 per davant: les xifres d'ara són les mateixes que a la portada i a Hidrologia
  // % respecte a l'habitual: el MATEIX càlcul que index.html (serieInterpolada + pintaComparacio / habitualZona)
  var PAS_S2 = 2, N_S2 = 106;
  function dinsTempS2(d) { var m = Number(d.slice(5, 7)), dia = Number(d.slice(8, 10)); return m >= 11 || m <= 5 || (m === 6 && dia === 1); }
  function tempS2(d) { var a = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); return m >= 11 ? a + '-' + (a + 1) : (a - 1) + '-' + a; }
  function interpS2(dies, zona, t) {
    var a0 = Number(t.slice(0, 4)), ini = Date.UTC(a0, 10, 1);
    var pts = dies.filter(function (d) { return tempS2(d.data) === t && d.zones[zona] && d.zones[zona].neu_est_ha != null; })
      .map(function (d) { var p = d.data.split('-'); return [(Date.UTC(+p[0], +p[1] - 1, +p[2]) - ini) / 86400000, d.zones[zona].neu_est_ha / 100]; });
    if (pts.length < 3) { return null; }
    if (pts[0][0] > 0) { pts.unshift([0, 0]); }
    var out = [], j = 0;
    for (var i = 0; i <= N_S2; i++) {
      var x = i * PAS_S2;
      while (j < pts.length - 2 && pts[j + 1][0] < x) { j++; }
      var a = pts[j], b = pts[j + 1];
      if (x < pts[0][0] || x > pts[pts.length - 1][0]) { out.push(null); continue; }
      out.push(b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]));
    }
    return out;
  }
  // Estat d'ara segons Sentinel-2 per a una zona: última imatge i % respecte a l'habitual (null si no hi ha sèrie)
  function araS2(zona) {
    if (!serieS2 || !serieS2.dies || !serieS2.dies.length) { return null; }
    var dies = serieS2.dies.filter(function (d) { return dinsTempS2(d.data); });
    if (!dies.length) { return null; }
    var ult = null;
    for (var i = dies.length - 1; i >= 0 && !ult; i--) { if (dies[i].zones[zona] && dies[i].zones[zona].neu_est_ha != null) { ult = dies[i]; } }
    if (!ult) { return null; }
    var actualT = tempS2(dies[dies.length - 1].data), anys = [];
    dies.forEach(function (d) { var t = tempS2(d.data); if (t !== actualT && anys.indexOf(t) < 0) { anys.push(t); } });
    anys.sort();
    var altres = anys.map(function (t) { return interpS2(dies, zona, t); }).filter(Boolean);
    var meva = interpS2(dies, zona, actualT) || [], r = null;
    for (var k = meva.length - 1; k >= 0 && r == null; k--) {
      var v = altres.map(function (x) { return x[k]; }).filter(function (x) { return x != null; });
      if (meva[k] != null && v.length >= 3) { var mj = v.reduce(function (a, b) { return a + b; }, 0) / v.length; if (mj) { r = Math.round(100 * meva[k] / mj); } }
    }
    var z = ult.zones[zona];
    return { data: ult.data, km2: z.neu_est_ha / 100, pct: z.pct_nevat, r: r, temp: Number(actualT.slice(0, 4)),
             rang: anys.length ? anys[0].slice(0, 4) + '–' + anys[anys.length - 1].slice(-4) : '' };
  }
  // Aigua a la neu: estimació BETA (Sentinel-2 + estacions), la mateixa xifra que Hidrologia
  // Volum experimental: només l'ordre de magnitud (una xifra significativa), la mateixa regla que hidrologia.js (fmtAprox)
  function fmtAprox(v) {
    if (v < 10) { return num(Math.max(1, Math.round(v))); }
    var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
    return num(Math.round(v / p) * p);
  }
  function araAigua(zona, temp) {
    var t = alta && alta.temporades[String(temp)], s = t && t.zones[zona], ar = alta && alta.arees_km2[zona];
    if (!s || !ar) { return null; }
    for (var i = t.dies.length - 1; i >= 0; i--) {
      if (s.mm[i] != null) { var h = s.mm[i] * ar / 1000; return { data: t.dies[i], mm: s.mm[i], hm3: h, lo: h * alta.factor_baix, hi: h * alta.factor_alt }; }
    }
    return null;
  }

  // ---------- 1. La temporada en context
  function pintaContext(t, zona, c) {
    var mz = t.modis.zones[zona] || {}, cl = (resum.clima[zona] || {}).neu, area = (t.arees_km2[zona] || {}).total;
    var enCurs = !t.complet, ind = (resum.indicadors[t.temporada] || {})[zona] || {};
    // Xifra: superfície nevada
    var iu = ultimIdx(mz.total), s2 = enCurs ? araS2(zona) : null;
    if (s2 && s2.temp === t.temporada) {
      // Sentinel-2: la mateixa xifra i el mateix % que la portada
      document.getElementById('k-sup').innerHTML = num(s2.km2) + '<span class="unitat">km²</span>';
      document.getElementById('k-sup-d').textContent = 'Sentinel-2, ' + dataCurta(s2.data) + (s2.r != null ? ' · ' + s2.r + ' % de l\'habitual (' + s2.rang + ')' : '');
    } else if (enCurs && iu >= 0) {
      var d = dataIdx(t, iu), v = mz.total[iu];
      document.getElementById('k-sup').innerHTML = num(v * area / 100) + '<span class="unitat">km²</span>';
      document.getElementById('k-sup-d').textContent = num(v) + ' % de la zona el ' + dataCurta(d) + ' (MODIS)';
    } else {
      document.getElementById('k-sup').innerHTML = num(ind.sup_max_km2) + '<span class="unitat">km²</span>';
      document.getElementById('k-sup-d').textContent = ind.data_max ? 'màxim de la temporada, el ' + dataLlarga(ind.data_max) + ' (MODIS)' : '';
    }
    // Xifra: aigua
    var ez = (t.era5 || {})[zona] || {}, clS = (resum.clima[zona] || {}).swe, iw = ultimIdx(ez.swe), aa = enCurs ? araAigua(zona, t.temporada) : null;
    var pcE = null;
    if (iw >= 0) { var mw = climaDia(clS && clS.mitjana, dataIdx(t, iw)); if (mw && mw >= 5) { pcE = Math.round(100 * ez.swe[iw] / mw); } }
    if (aa) {
      // Estimació BETA (Sentinel-2 + estacions): la mateixa xifra i el mateix arrodoniment que Hidrologia
      document.getElementById('k-swe').innerHTML = (aa.hm3 < 0.5 ? '0' : '≈ ' + fmtAprox(aa.hm3)) + '<span class="unitat">hm³</span>';
      document.getElementById('k-swe-d').textContent = 'Estimació BETA (Sentinel-2 + estacions), ' + dataCurta(aa.data) + ' · només l\'ordre de magnitud';
    } else if (enCurs && iw >= 0) {
      var dw = dataIdx(t, iw);
      document.getElementById('k-swe').innerHTML = num(ez.swe[iw] * area / 1000) + '<span class="unitat">hm³</span>';
      document.getElementById('k-swe-d').textContent = 'model ERA5-Land, ' + dataCurta(dw) + ' (sol quedar-se curt)' + (pcE != null ? ' · ' + pcE + ' % del normal' : '');
    } else {
      document.getElementById('k-swe').innerHTML = num(ind.swe_max_hm3) + '<span class="unitat">hm³</span>';
      document.getElementById('k-swe-d').textContent = ind.data_swe_max ? 'màxim, el ' + dataLlarga(ind.data_swe_max) + ' (model ERA5-Land)' : '';
    }
    // Xifra: dies de neu acumulats vs. mitjana fins a la mateixa data
    if (iu >= 0) {
      var acum = 0, acumM = 0, ok = true;
      for (var i = 0; i <= iu; i++) {
        acum += (mz.total[i] || 0) / 100;
        var mm = climaDia(cl && cl.mitjana, dataIdx(t, i));
        if (mm == null && dataIdx(t, i).slice(5) !== '02-29') { ok = false; } acumM += (mm || 0) / 100;
      }
      document.getElementById('k-dies').innerHTML = num(acum) + '<span class="unitat">dies</span>';
      var dif = Math.round(acum - acumM);
      document.getElementById('k-dies-d').textContent = !ok ? 'des de l\'1 d\'octubre' :
        (dif === 0 ? 'com la mitjana' : (Math.abs(dif) + (Math.abs(dif) === 1 ? ' dia' : ' dies') + (dif > 0 ? ' més' : ' menys') + ' que la mitjana')) + (enCurs ? ' a aquesta data' : '');
    }
    // Xifra: isoterma
    var xs = t.xema && t.xema.isoterma, ii = ultimIdx(xs);
    if (enCurs && ii >= 0) {
      document.getElementById('k-iso').innerHTML = num(xs[ii]) + '<span class="unitat">m</span>';
      document.getElementById('k-iso-d').textContent = 'el ' + dataLlarga(dataIdx(t, ii)) + ' (estacions XEMA)';
    } else {
      var isoH = ((resum.indicadors[t.temporada] || {})[ZONA_TOTA] || {}).isoterma_hivern;
      document.getElementById('k-iso').innerHTML = num(isoH) + '<span class="unitat">m</span>';
      document.getElementById('k-iso-d').textContent = isoH != null ? 'mitjana de desembre a març' : 'sense dades de les estacions';
    }

    // Gràfic de % nevat
    var sets = cl ? rangSets(c, cl) : [];
    sets.push({ label: 'Temporada ' + nomTemp(t.temporada), data: punts(t, mz.total), borderColor: c.neu, backgroundColor: c.neu, borderWidth: 2.6, order: 1 });
    ORIENT.forEach(function (o) {
      sets.push({ label: o[0], orient: o[0], hidden: !orientActives[o[0]], data: punts(t, mz[o[0]]), borderColor: o[1], backgroundColor: o[1], borderWidth: 1.4, order: 0 });
    });
    dibuixa('g-sca', { type: 'line', data: { datasets: sets }, options: opcions({
      plugins: { legend: { labels: Chart.helpers.merge(llegendaRang(), { filter: function (it, ch) { return it.text !== 'p10' && !ch.datasets[it.datasetIndex].orient; } }) },
                 tooltip: tooltipData('%') },
      scales: { x: eix(t.temporada), y: { min: 0, max: 100, title: { display: true, text: '% de la zona nevat' } } } }) });
    var txt = '';
    if (iu >= 0 && cl) {
      var ig = ultimDiaGrafic(t, iu), dd = dataIdx(t, ig), vv = mz.total[ig];
      var mm2 = climaDia(cl.mitjana, dd), p10 = climaDia(cl.p10, dd), p90 = climaDia(cl.p90, dd);
      if (mm2) {
        // Sense xifres pròpies d'avui (les d'avui són les de Sentinel-2, a dalt): MODIS només situa la temporada entre les del 2000 ençà
        txt = 'Segons MODIS, el ' + dataLlarga(dd) + ' la temporada ' + (vv > p90 ? 'era de les més nevades des del 2000 en aquesta data.' :
              vv < p10 ? 'era de les que tenien menys neu des del 2000 en aquesta data.' : vv >= mm2 ? 'estava dins del que passa 8 anys de cada 10, per sobre de la mitjana.' :
              'estava dins del que passa 8 anys de cada 10, per sota de la mitjana.');
      }
    }
    document.getElementById('t-sca').textContent = cl ? txt + ' La banda grisa és on cauen 8 de cada 10 temporades.' : 'La mitjana i el rang habitual sortiran quan s\'hagin calculat les temporades anteriors.';
  }
  function ultimDiaGrafic(t, i) {   // l'últim índex dins de l'eix (fins a l'1 de juny)
    var d0 = parseData(t.inici), fi = new Date(t.temporada + 1, 5, 1);
    var max = Math.round((fi - d0) / 86400000);
    return Math.min(i, max);
  }

  // ---------- 2. Aigua a la neu
  function pintaAigua(t, zona, c) {
    var ez = (t.era5 || {})[zona] || {}, cl = (resum.clima[zona] || {}).swe, area = (t.arees_km2[zona] || {}).total;
    var hm3 = function (mm) { return mm * area / 1000; };
    var sets = cl ? rangSets(c, cl, hm3) : [];
    sets.push({ label: 'Temporada ' + nomTemp(t.temporada), data: punts(t, ez.swe, hm3), borderColor: c.neu, backgroundColor: c.neu + '22', fill: 'origin', borderWidth: 2.6, order: 1 });
    dibuixa('g-swe', { type: 'line', data: { datasets: sets }, options: opcions({
      plugins: { legend: { labels: llegendaRang() }, tooltip: tooltipData('hm³') },
      scales: { x: eix(t.temporada), y: { beginAtZero: true, title: { display: true, text: 'hm³' } } } }) });
    var iw = ultimIdx(ez.swe), txt = '', aa = !t.complet ? araAigua(zona, t.temporada) : null;
    if (iw >= 0) {
      var d = dataIdx(t, ultimDiaGrafic(t, iw)), v = ez.swe[ultimDiaGrafic(t, iw)], m = cl && climaDia(cl.mitjana, d);
      // La quantitat d'ara és la millor estimació (Sentinel-2 + estacions, com a Hidrologia); el model ERA5-Land
      // d'aquest gràfic només serveix per comparar amb 2000–2025
      txt = (aa && aa.hm3 >= 0.5 ? 'Ara: de l\'ordre de ' + fmtAprox(aa.hm3) + ' hm³ d\'aigua a la neu (estimació BETA, Sentinel-2 + estacions, ' + dataCurta(aa.data) + '). ' : '') +
            'El gràfic és el model ERA5-Land, que sol quedar-se curt però permet comparar amb el 2000–2025' +
            (m && m >= 5 ? ': el ' + dataLlarga(d) + ' hi havia un ' + num(100 * v / m) + ' % de l\'aigua normal per aquella data.' : '.') + ' 1 hm³ = mil milions de litres.';
    }
    document.getElementById('t-swe').textContent = txt;
    dibuixa('g-bal', { type: 'bar', data: { datasets: [
      { label: 'Neu caiguda', data: punts(t, ez.neu), backgroundColor: c.neu, borderWidth: 0, barPercentage: 1, categoryPercentage: 1 },
      { label: 'Fusió', data: punts(t, ez.fusio, function (v) { return -v; }), backgroundColor: c.fusio, borderWidth: 0, barPercentage: 1, categoryPercentage: 1 }
    ] }, options: opcions({
      plugins: { legend: { labels: { pointStyle: 'rect' } }, tooltip: { callbacks: {
        title: function (it) { return it.length ? dataLlarga(it[0].parsed.x) : ''; },
        label: function (it) { return it.dataset.label + ': ' + num(Math.abs(it.parsed.y), 1) + ' mm'; } } } },
      scales: { x: Chart.helpers.merge(eix(t.temporada), { stacked: true, offset: false }), y: { stacked: true, title: { display: true, text: 'mm' },
                ticks: { callback: function (v) { return num(Math.abs(v), v % 1 ? 1 : 0); } } } } }) });
  }

  // ---------- 3. Història des del 2000
  var METRIQUES = [
    { k: 'dies_neu', nom: 'Dies de neu', unitat: 'dies', titol: 'Dies de neu per temporada', mes: 'més', desc: 'Nombre mitjà de dies que un punt de la zona ha estat nevat (de l\'1 d\'octubre al 31 de juliol).' },
    { k: 'sup_max_km2', nom: 'Superfície màxima', unitat: 'km²', titol: 'Superfície nevada màxima', desc: 'La superfície nevada més gran de la temporada (MODIS).' },
    { k: 'swe_max_hm3', nom: 'Aigua màxima', unitat: 'hm³', titol: 'Màxim d\'aigua a la neu', desc: 'El màxim d\'aigua emmagatzemada a la neu de la temporada (ERA5-Land).' },
    { k: 'neu_caiguda_mm', nom: 'Neu caiguda', unitat: 'mm', titol: 'Neu caiguda (mm d\'aigua)', desc: 'Total de neu caiguda a la temporada, en mm d\'aigua (ERA5-Land).' },
    { k: 'fusio', nom: 'Data de fusió', unitat: '', data: true, titol: 'Data en què es fon la meitat de la neu', desc: 'Primer dia en què la superfície nevada baixa definitivament per sota de la meitat del màxim. Com més amunt, més tard es fon.' },
    { k: 't_hivern', nom: 'Temperatura d\'hivern', unitat: '°C', dec: 1, calor: true, titol: 'Temperatura mitjana de desembre a febrer', desc: 'Temperatura mitjana a 2 m per sobre dels 1.000 m, de desembre a febrer (ERA5-Land).' },
    { k: 'isoterma_hivern', nom: 'Isoterma d\'hivern', unitat: 'm', calor: true, nomesTota: true, titol: 'Isoterma de 0 °C mitjana de desembre a març', desc: 'Altitud mitjana de l\'isoterma de 0 °C de desembre a març (estacions XEMA). Només per a tota l\'àrea.' },
    { k: 'albedo_primavera', nom: 'Albedo de primavera', unitat: '%', dec: 1, titol: 'Albedo mitjà de la neu al març i l\'abril', desc: 'Com més baix, més bruta o envellida és la neu i més de pressa es fon.' }
  ];
  function pintaXipsMetrica() {
    document.getElementById('h-xips').innerHTML = METRIQUES.map(function (m) {
      return '<button type="button" class="xip" style="--c: var(--neu)" data-m="' + m.k + '" aria-pressed="' + (m.k === metrica) + '">' + m.nom + '</button>';
    }).join('');
  }
  document.getElementById('h-xips').addEventListener('click', function (e) {
    var b = e.target.closest('.xip'); if (!b) { return; }
    metrica = b.dataset.m; pintaXipsMetrica(); pintaHistoria(selZ.value, Number(selT.value));
  });
  // Dates com a dia de l'any comptat des de l'1 de gener de l'any de la fusió
  function valorMetrica(m, ind, a) {
    var v = ind && ind[m.k];
    if (v == null) { return null; }
    if (m.data) { var d = parseData(v); return Math.round((d - new Date(a + 1, 0, 1)) / 86400000); }
    return v;
  }
  function textMetrica(m, v, a) {
    if (v == null) { return '–'; }
    if (m.data) { return dataCurta(new Date(a + 1, 0, 1 + v).getTime()); }
    return num(v, m.dec) + (m.unitat ? ' ' + m.unitat : '');
  }
  function tendencia(xs, ys) {      // recta de mínims quadrats + test de Mann-Kendall
    var n = xs.length; if (n < 5) { return null; }
    var mx = mitjana(xs), my = mitjana(ys), sxy = 0, sxx = 0;
    for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    var b = sxy / sxx, s = 0;
    for (i = 0; i < n - 1; i++) { for (var j = i + 1; j < n; j++) { s += Math.sign(ys[j] - ys[i]); } }
    var vs = n * (n - 1) * (2 * n + 5) / 18, z = s > 0 ? (s - 1) / Math.sqrt(vs) : s < 0 ? (s + 1) / Math.sqrt(vs) : 0;
    return { b: b, a: my - b * mx, z: z };
  }
  function pintaHistoria(zona, triat) {
    var m = METRIQUES.filter(function (x) { return x.k === metrica; })[0], c = colors();
    var z = m.nomesTota ? ZONA_TOTA : zona;
    document.getElementById('h-titol').textContent = m.titol + (m.nomesTota ? ' · tota l\'àrea' : ' · ' + netejaNom(zona));
    var files = resum.temporades.map(function (a) {
      var ind = (resum.indicadors[a] || {})[z] || {};
      return { a: a, v: valorMetrica(m, ind, a), complet: ind.complet };
    });
    var completes = files.filter(function (f) { return f.complet && f.v != null; });
    var mitj = mitjana(completes.map(function (f) { return f.v; }));
    var tr = tendencia(completes.map(function (f) { return f.a; }), completes.map(function (f) { return f.v; }));
    // Cada barra es compara amb la línia de tendència d'aquell any (si no n'hi ha, amb la mitjana):
    // per sobre = blau, per sota = taronja. Per a temperatura i isoterma, al revés.
    var color = function (f) {
      if (f.v == null) { return 'transparent'; }
      if (!f.complet) { return c.gris + '88'; }
      var ref = tr ? tr.a + tr.b * f.a : mitj;
      var alt = f.v >= ref, bo = m.calor ? !alt : alt;
      return (bo ? c.fred : c.calid) + (f.a === triat ? '' : 'b0');
    };
    var minY = null;
    if (m.k === 't_hivern' || m.k === 'isoterma_hivern' || m.k === 'albedo_primavera' || m.data) {
      var vals = completes.map(function (f) { return f.v; });
      if (vals.length) { var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals); minY = lo - (hi - lo) * 0.25; }
    }
    var sets = [{ type: 'bar', label: m.nom, data: files.map(function (f) { return { x: nomTemp(f.a), y: f.v }; }),
                  backgroundColor: files.map(color), borderColor: files.map(function (f) { return f.a === triat ? c.text : 'transparent'; }),
                  borderWidth: files.map(function (f) { return f.a === triat ? 2 : 0; }), borderRadius: 3, order: 2 }];
    if (tr) {
      sets.push({ type: 'line', label: 'Tendència', data: files.map(function (f) { return { x: nomTemp(f.a), y: tr.a + tr.b * f.a }; }),
                  borderColor: c.text, borderDash: [6, 4], borderWidth: 1.6, pointRadius: 0, order: 1 });
    }
    dibuixa('g-hist', { data: { labels: files.map(function (f) { return nomTemp(f.a); }), datasets: sets }, options: opcions({
      interaction: { mode: 'index', intersect: false },
      onClick: function (e, els) { if (els.length) { selT.value = files[els[0].index].a; pinta(); } },
      plugins: { legend: { display: false }, tooltip: { callbacks: {
        title: function (it) { var f = files[it[0].dataIndex]; return 'Temporada ' + nomTemp(f.a) + (f.complet ? '' : ' (en curs)'); },
        label: function (it) { return it.dataset.label + ': ' + textMetrica(m, it.parsed.y, files[it.dataIndex].a); } } } },
      scales: { x: { type: 'category', ticks: { autoSkip: true, maxRotation: 0, autoSkipPadding: 8 } },
                y: { min: minY == null ? undefined : (m.k === 'isoterma_hivern' ? Math.floor(minY / 100) * 100 : Math.floor(minY)), beginAtZero: minY == null,
                     title: { display: !!m.unitat || m.data, text: m.data ? 'data' : m.unitat },
                     ticks: { callback: function (v) { return m.data ? dataCurta(new Date(2001, 0, 1 + v).getTime()) : num(v, m.dec && Math.abs(v) < 10 ? 1 : 0); } } } } }) });

    // Franges de color (una per temporada) i rècords
    var fr = document.getElementById('h-franges');
    var lo2 = Math.min.apply(null, completes.map(function (f) { return f.v; })), hi2 = Math.max.apply(null, completes.map(function (f) { return f.v; }));
    fr.innerHTML = files.map(function (f) {
      if (f.v == null) { return '<i></i>'; }
      var k = hi2 > lo2 ? (f.v - mitj) / Math.max(hi2 - mitj, mitj - lo2) : 0; if (m.calor) { k = -k; }
      var col = k >= 0 ? 'rgba(31,111,235,' + (0.12 + 0.85 * k) + ')' : 'rgba(232,89,12,' + (0.12 - 0.85 * k) + ')';
      return '<i title="' + nomTemp(f.a) + ': ' + textMetrica(m, f.v, f.a) + '" style="background:' + col + (f.complet ? '' : ';opacity:.45') + '"></i>';
    }).join('') + '<span>' + nomTemp(resum.temporades[0]) + '</span><span>' + nomTemp(resum.temporades[resum.temporades.length - 1]) + '</span>';

    // Cada frase en un <span> propi perquè el traductor (es/en) les trobi senceres al diccionari
    var frases = [m.desc];
    if (tr) {
      var perDecada = tr.b * 10, clar = Math.abs(tr.z) >= 1.96;
      var tx = m.data ? (Math.abs(Math.round(perDecada)) + ' dies ' + (perDecada < 0 ? 'abans' : 'més tard'))
                      : (num(Math.abs(perDecada), m.dec || (Math.abs(perDecada) < 10 ? 1 : 0)) + ' ' + m.unitat + (perDecada < 0 ? ' menys' : ' més'));
      frases.push('Tendència: ' + tx + ' per dècada (' + completes[0].a + '–' + (completes[completes.length - 1].a + 1) + ').',
                  clar ? 'És una tendència clara: estadísticament significativa (prova de Mann-Kendall, 95 %).' : 'Les diferències entre anys són més grans que la tendència: encara no és estadísticament clara.',
                  m.calor ? 'Barres: en blau, per sota de la línia de tendència (més fred); en taronja, per sobre.' : 'Barres: en blau, per sobre de la línia de tendència; en taronja, per sota.',
                  'La franja de colors de sota compara cada temporada amb la mitjana.');
    }
    var th = document.getElementById('t-hist');
    th.textContent = '';
    frases.forEach(function (f, i) { if (i) { th.appendChild(document.createTextNode(' ')); } var sp = document.createElement('span'); sp.textContent = f; th.appendChild(sp); });
    var ord = completes.slice().sort(function (p, q) { return q.v - p.v; });
    var rec = document.getElementById('h-records');
    if (!ord.length) { rec.innerHTML = ''; return; }
    var max = ord[0], min = ord[ord.length - 1];
    var etM = m.data ? 'La més tardana' : m.calor ? 'La més alta' : 'La que més', etm = m.data ? 'La més primerenca' : m.calor ? 'La més baixa' : 'La que menys';
    var actual = files.filter(function (f) { return f.a === triat; })[0];
    var pos = actual && actual.complet && actual.v != null ? ord.indexOf(actual) + 1 : null;
    rec.innerHTML = [
      ['🏔', etM, nomTemp(max.a), textMetrica(m, max.v, max.a)],
      ['🌱', etm, nomTemp(min.a), textMetrica(m, min.v, min.a)],
      ['≈', 'Mitjana ' + completes[0].a + '–' + (completes[completes.length - 1].a + 1), '', textMetrica(m, m.data ? Math.round(mitj) : mitj, 2000)],
      ['★', 'Temporada ' + nomTemp(triat), pos ? pos + 'a de ' + ord.length : (actual && !actual.complet ? 'en curs' : ''), textMetrica(m, actual && actual.v, triat)]
    ].map(function (r) { return '<div class="record"><span class="ic">' + r[0] + '</span><span class="et">' + r[1] + '</span><b>' + r[3] + '</b><span class="det">' + r[2] + '</span></div>'; }).join('');
  }

  // ---------- 4. Isoterma de 0 °C i temperatura
  function suau(pts, sigmaDies) {
    var DIA = 86400000, v = pts.filter(function (p) { return p.y != null; });
    return pts.map(function (p) {
      var s = 0, w = 0;
      v.forEach(function (q) { var d = (q.x - p.x) / (sigmaDies * DIA); if (Math.abs(d) <= 2.5) { var k = Math.exp(-0.5 * d * d); s += k * q.y; w += k; } });
      return { x: p.x, y: w > 0.6 ? Math.round(s / w) : null };
    });
  }
  function suauDec(pts, sigmaDies) {   // com suau() però sense arrodonir (temperatures)
    var DIA = 86400000, v = pts.filter(function (p) { return p.y != null; });
    return pts.map(function (p) {
      if (p.y == null) { return p; }
      var s = 0, w = 0;
      v.forEach(function (q) { var d = (q.x - p.x) / (sigmaDies * DIA); if (Math.abs(d) <= 2.5) { var k = Math.exp(-0.5 * d * d); s += k * q.y; w += k; } });
      return { x: p.x, y: s / w };
    });
  }
  function pintaIsoterma(t, zona, c) {
    var xs = t.xema && t.xema.isoterma, buit = document.getElementById('iso-buit');
    var sets = [], tieneIso = xs && xs.some(function (x) { return x != null; });
    buit.hidden = !!tieneIso;
    var pIso = tieneIso ? punts(t, xs) : [];
    if (tieneIso) {
      sets.push({ label: 'Isoterma 0 °C (diària)', data: pIso, borderColor: c.calid + '55', backgroundColor: c.calid + '55', borderWidth: 1, order: 3, spanGaps: false, amagaTooltip: true });
      sets.push({ label: 'Isoterma 0 °C', data: suau(pIso, 3), borderColor: c.calid, backgroundColor: c.calid, borderWidth: 2.4, order: 1, spanGaps: true });
      var clI = (resum.clima[ZONA_TOTA] || {}).isoterma;
      if (clI) {
        sets.push({ label: 'Isoterma mitjana ' + periode(), data: suau(puntsClima(t.temporada, clI.mitjana), 5), borderColor: c.gris, borderDash: [6, 4], borderWidth: 1.4, order: 2, spanGaps: true });
      }
    }
    // Cota de neu de la pàgina principal (Sentinel-2)
    var cota = [];
    if (serieS2) {
      var ini = new Date(t.temporada, 10, 1).getTime(), fi = new Date(t.temporada + 1, 5, 1).getTime();
      serieS2.dies.forEach(function (d) {
        var x = parseData(d.data).getTime(), r = d.zones[zona];
        if (x < ini || x > fi || !r) { return; }
        if (r.cota != null && r.pct_nevat != null && r.pct_nevat >= 2 && (r.r2 == null || r.r2 >= 0.7)) { cota.push({ x: x, y: r.cota }); }
      });
    }
    if (cota.length) {
      sets.push({ label: 'Cota de neu (Sentinel-2) · ' + netejaNom(zona), data: suau(cota, 5), borderColor: c.neu, backgroundColor: c.neu, borderWidth: 2.4,
                  pointRadius: 3, pointHoverRadius: 5, order: 0, spanGaps: true });
    }
    if (!tieneIso && cota.length) { buit.hidden = true; }
    dibuixa('g-iso', { type: 'line', data: { datasets: sets }, options: opcions({
      plugins: { tooltip: tooltipData('m') },
      scales: { x: eix(t.temporada), y: { min: 0, max: 4000, title: { display: true, text: 'altitud (m)' } } } }) });
    var txt = [];
    if (tieneIso) {
      var hivern = pIso.filter(function (p) { var mm = new Date(p.x).getMonth(); return p.y != null && (mm === 11 || mm <= 1); });
      var alts = hivern.filter(function (p) { return p.y >= 2500; }).length;
      var mI = mitjana(pIso.map(function (p) { return p.y; }));
      txt.push('Isoterma mitjana d\'aquesta temporada: ' + num(mI) + ' m.');
      if (hivern.length) { txt.push('De desembre a febrer, ' + alts + (alts === 1 ? ' dia' : ' dies') + ' amb l\'isoterma per sobre dels ' + num(2500) + ' m (pluja o fusió fins a l\'alta muntanya).'); }
      if (cota.length) {
        var mC = mitjana(cota.map(function (p) { return p.y; }));
        txt.push('La cota de neu ha estat de mitjana ' + num(mC) + ' m.');
      }
      if (t.xema.estacions) { txt.push('Calculada amb ' + t.xema.estacions.length + ' estacions XEMA (' + num(t.xema.estacions[0][2]) + '–' + num(t.xema.estacions[t.xema.estacions.length - 1][2]) + ' m).'); }
    } else if (!cota.length) {
      document.getElementById('iso-buit-t').textContent = 'Encara no hi ha dades de les estacions per a aquesta temporada.';
    }
    if (!cota.length && t.temporada < 2017) { txt.push('La cota de neu de Sentinel-2 només existeix des de la temporada 2017-18.'); }
    document.getElementById('t-iso').textContent = txt.join(' ');

    var ez = (t.era5 || {})[zona] || {}, clT = (resum.clima[zona] || {}).t;
    var setsT = clT ? rangSets(c, clT) : [];
    setsT.push({ label: 'Temporada ' + nomTemp(t.temporada), data: suauDec(punts(t, ez.t), 2), borderColor: c.calid, backgroundColor: c.calid, borderWidth: 2, order: 1 });
    dibuixa('g-temp', { type: 'line', data: { datasets: setsT }, options: opcions({
      plugins: { legend: { labels: llegendaRang() }, tooltip: tooltipData('°C', 1) },
      scales: { x: eix(t.temporada), y: { title: { display: true, text: '°C' }, grid: { color: function (ctx) { return ctx.tick && ctx.tick.value === 0 ? c.suau : c.reixa; } } } } }) });
  }

  // ---------- 5. Fusió i albedo
  function pintaFusio(t, zona, c) {
    var ind = resum.indicadors[t.temporada] || {};
    document.getElementById('f-files').innerHTML = resum.zones.map(function (z) {
      var r = ind[z] || {};
      var dc = function (d) { return d ? dataCurta(d) + (t.complet ? '' : '*') : '–'; };   // temporada en curs: dates provisionals
      return '<tr data-z="' + z.replace(/"/g, '&quot;') + '"' + (z === zona ? ' class="triada"' : '') + '><td>' + netejaNom(z) + '</td>' +
        '<td class="n">' + dc(r.data_max) + '</td><td class="n">' + dc(r.data_swe_max) + '</td><td class="n">' + dc(r.fusio) + '</td>' +
        '<td class="n">' + (r.vel_fusio_km2_dia != null ? num(r.vel_fusio_km2_dia, r.vel_fusio_km2_dia < 10 ? 1 : 0) + ' km²/dia' : '–') + '</td>' +
        '<td class="n">' + (r.fusio_mm_dia != null ? num(r.fusio_mm_dia, 1) + ' mm/dia' : '–') + '</td><td class="n">' + dc(r.fi_neu_swe) + '</td></tr>';
    }).join('');
    document.getElementById('f-prov').hidden = !!t.complet;
    var mz = t.modis.zones[zona] || {}, cl = (resum.clima[zona] || {}).albedo, sets = [];
    if (cl) { sets.push({ label: 'Mitjana ' + periode(), data: puntsClima(t.temporada, cl.mitjana), borderColor: c.gris, borderDash: [6, 4], borderWidth: 1.6, order: 2 }); }
    sets.push({ label: 'Temporada ' + nomTemp(t.temporada), data: punts(t, mz.albedo), borderColor: c.neu, backgroundColor: c.neu, borderWidth: 2.4, order: 1 });
    dibuixa('g-alb', { type: 'line', data: { datasets: sets }, options: opcions({
      plugins: { tooltip: tooltipData('%', 1) },
      scales: { x: eix(t.temporada), y: { suggestedMin: 30, suggestedMax: 90, title: { display: true, text: '%' } } } }) });
  }
  document.getElementById('f-files').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-z]'); if (!tr) { return; }
    selZ.value = tr.dataset.z; pinta();
  });

  // ---------- 6. Rànquing
  var COLS = [
    { k: 'dies_neu', nom: 'Dies de neu', f: function (v) { return num(v); } },
    { k: 'sup_max_km2', nom: 'Sup. màxima', f: function (v) { return num(v) + ' km²'; } },
    { k: 'swe_max_hm3', nom: 'Aigua màxima', f: function (v) { return num(v) + ' hm³'; } },
    { k: 'neu_caiguda_mm', nom: 'Neu caiguda', f: function (v) { return num(v) + ' mm'; } },
    { k: 'fusio', nom: 'Meitat fosa', data: true },
    { k: 't_hivern', nom: 'T hivern', f: function (v) { return num(v, 1) + ' °C'; } }
  ];
  document.getElementById('r-cap').addEventListener('click', function (e) {
    var th = e.target.closest('th[data-k]'); if (!th) { return; }
    if (ordre.col === th.dataset.k) { ordre.desc = !ordre.desc; } else { ordre.col = th.dataset.k; ordre.desc = th.dataset.k !== 't_hivern'; }
    pintaRanquing(selZ.value, Number(selT.value));
  });
  document.getElementById('r-files').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-a]'); if (!tr) { return; }
    selT.value = tr.dataset.a; pinta();
    document.getElementById('context').scrollIntoView({ behavior: 'smooth' });
  });
  function pintaRanquing(zona, triat) {
    var col = COLS.filter(function (x) { return x.k === ordre.col; })[0];
    document.getElementById('r-cap').innerHTML = '<th class="n">#</th><th>Temporada</th>' + COLS.map(function (x) {
      return '<th class="n ordenable' + (x.k === ordre.col ? ' actiu' : '') + '" data-k="' + x.k + '">' + x.nom + (x.k === ordre.col ? (ordre.desc ? ' ▼' : ' ▲') : '') + '</th>';
    }).join('');
    var files = resum.temporades.map(function (a) { return { a: a, r: (resum.indicadors[a] || {})[zona] || {} }; });
    var val = function (f) { var v = f.r[col.k]; return v == null ? null : col.data ? valorMetrica({ k: col.k, data: true }, f.r, f.a) : v; };
    files.sort(function (p, q) {
      var vp = val(p), vq = val(q);
      if (p.r.complet !== q.r.complet) { return p.r.complet ? -1 : 1; }
      if (vp == null || vq == null) { return vp == null ? 1 : -1; }
      return ordre.desc ? vq - vp : vp - vq;
    });
    var vals = files.filter(function (f) { return f.r.complet; }).map(val).filter(function (v) { return v != null; });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pos = 0;
    document.getElementById('r-files').innerHTML = files.map(function (f) {
      if (f.r.complet) { pos++; }
      var medalla = f.r.complet && pos <= 3 ? ['🥇', '🥈', '🥉'][pos - 1] : f.r.complet ? pos : '–';
      return '<tr data-a="' + f.a + '" class="' + (f.a === triat ? 'triada' : '') + (f.r.complet ? '' : ' en-curs') + '"><td class="n">' + medalla + '</td><td>' + nomTemp(f.a) + (f.r.complet ? '' : ' (en curs)') + '</td>' +
        COLS.map(function (x) {
          var v = f.r[x.k], txt = v == null ? '–' : x.data ? dataCurta(v) : x.f(v), barra = '';
          if (x.k === col.k && v != null && hi > lo) {
            var vv = val(f), k = Math.max(0, Math.min(1, (vv - lo) / (hi - lo))); barra = '<span class="barra-neu" style="width:' + Math.round(6 + 44 * k) + 'px"></span>';
          }
          return '<td class="n">' + txt + barra + '</td>';
        }).join('') + '</tr>';
    }).join('');
  }
})();
