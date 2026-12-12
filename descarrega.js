// Descàrrega de dades en CSV (es genera al navegador a partir dels JSON del web; no fa cap càlcul nou).
// Cada botó amb data-csv="..." genera un fitxer. Separador coma, decimal amb punt, UTF-8.
(function () {
  var WEB = 'https://martiroca99.github.io/nivomarti/';
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  var TT = {
    ca: { font: 'Font', cita: 'Cita', citaTxt: 'Roca Camps, M. (2026). La neu en xifres: superfície nevada del Pirineu de Catalunya (mètode v1.2) [web i conjunt de dades]. ' + WEB,
          generat: 'Generat', actualitzat: 'Dades actualitzades', unitats: 'Columnes i unitats', notes: 'Notes',
          buit: 'Cel·la buida = sense dada.', llic: 'Llicència: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/); les fonts originals mantenen la seva.', carregant: 'Preparant…', error: 'No s\'han pogut carregar les dades. Torna-ho a provar.' },
    es: { font: 'Fuente', cita: 'Cita', citaTxt: 'Roca Camps, M. (2026). La neu en xifres: superficie nevada del Pirineo de Cataluña (método v1.2) [web y conjunto de datos]. ' + WEB,
          generat: 'Generado', actualitzat: 'Datos actualizados', unitats: 'Columnas y unidades', notes: 'Notas',
          buit: 'Celda vacía = sin dato.', llic: 'Licencia: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/); las fuentes originales mantienen la suya.', carregant: 'Preparando…', error: 'No se han podido cargar los datos. Vuelve a intentarlo.' },
    en: { font: 'Source', cita: 'Citation', citaTxt: 'Roca Camps, M. (2026). La neu en xifres: snow cover of the Catalan Pyrenees (method v1.2) [website and dataset]. ' + WEB,
          generat: 'Generated', actualitzat: 'Data updated', unitats: 'Columns and units', notes: 'Notes',
          buit: 'Empty cell = no data.', llic: 'Licence: CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/); original sources keep their own licences.', carregant: 'Preparing…', error: 'Could not load the data. Please try again.' }
  };
  var T = TT[lang] || TT.ca;

  function json(u) {
    return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) { throw new Error(u); } return r.json(); });
  }
  function cela(v) {
    if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) { return ''; }
    var s = String(v);
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function temporadaActual() { var d = new Date(); return d.getMonth() >= 9 ? d.getFullYear() : d.getFullYear() - 1; }
  function sumaDies(iso, n) { var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  // Capçalera de metadades (línies que comencen per #: pandas comment='#', R comment.char='#').
  function capcalera(titol, font, actualitzat, columnes, notes) {
    var l = ['# ' + titol, '# ' + T.font + ': ' + font];
    if (actualitzat) { l.push('# ' + T.actualitzat + ': ' + actualitzat); }
    l.push('# ' + T.generat + ': ' + new Date().toISOString().slice(0, 16) + 'Z');
    l.push('# ' + T.cita + ': ' + T.citaTxt);
    l.push('# ' + T.llic);
    l.push('# ' + T.unitats + ':');
    columnes.forEach(function (c) { l.push('#   ' + c[0] + ': ' + c[1]); });
    if (notes) { l.push('# ' + T.notes + ': ' + notes + ' ' + T.buit); } else { l.push('# ' + T.buit); }
    return l;
  }
  function desa(nom, cap, columnes, files) {
    var txt = cap.concat([columnes.map(function (c) { return c[0]; }).join(',')])
      .concat(files.map(function (f) { return f.map(cela).join(','); })).join('\r\n') + '\r\n';
    var blob = new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  var DATASETS = {
    // 1. Sentinel-2: sèrie per zona i orientació
    serie: function () {
      return json('dades/serie.json').then(function (s) {
        var col = [
          ['data', 'AAAA-MM-DD (imatge Sentinel-2)'], ['zona', 'zona nivoclimàtica'],
          ['visible_pct', '% de l\'àrea visible (sense núvols) a la imatge'],
          ['neu_observada_ha', 'neu vista directament (ha)'], ['neu_estimada_ha', 'neu estimada incloent-hi les parts tapades (ha)'],
          ['nevat_pct', '% de la zona nevada'], ['sense_dades_pct', '% de la zona sense dades'],
          ['cota_neu_m', 'cota de neu de la zona (m)'],
          ['cota_N_m', 'cota de neu, orientació nord (m)'], ['cota_E_m', 'cota de neu, orientació est (m)'],
          ['cota_S_m', 'cota de neu, orientació sud (m)'], ['cota_O_m', 'cota de neu, orientació oest (m)']];
        var files = [];
        s.dies.forEach(function (d) {
          (s.zones || Object.keys(d.zones)).forEach(function (z) {
            var v = d.zones[z]; if (!v) { return; }
            var o = v.orient || {};
            function oc(k) { return o[k] ? o[k].cota : null; }
            files.push([d.data, z, d.visible, v.neu_obs_ha, v.neu_est_ha, v.pct_nevat, v.pct_sense_dades, v.cota,
                        oc('N'), oc('E'), oc('S'), oc('O')]);
          });
        });
        var p = s.parametres || {};
        desa('neu_sentinel2_zones.csv',
          capcalera('Superfície nevada i cota de neu per zona i orientació (Sentinel-2)',
            'Copernicus Sentinel-2 (ESA) processat amb Google Earth Engine; NDSI ≥ ' + p.ndsi + ' (' + p.ndsiBosc + ' al bosc), píxel ' + p.escala_m + ' m',
            s.actualitzat, col, 'La cota buida vol dir que el % nevat no arriba al 50 % en cap franja.'),
          col, files);
      });
    },

    // 2. Indicadors per temporada (MODIS + ERA5-Land + XEMA)
    indicadors: function () {
      return json('dades/clima/resum.json').then(function (r) {
        var col = [
          ['temporada', 'any d\'inici (2025 = octubre 2025 – juliol 2026)'], ['zona', 'zona nivoclimàtica'],
          ['completa', '1 = temporada acabada, 0 = en curs'],
          ['dies_neu', 'dies de neu mitjans d\'un punt de la zona (MODIS)'], ['dies_50', 'dies amb més del 50 % de la zona nevada (MODIS)'],
          ['sup_max_km2', 'superfície nevada màxima (km², MODIS)'], ['data_sup_max', 'data de la superfície màxima'],
          ['inici', 'inici del mantell continu'], ['fusio', 'data en què es fon la meitat de la neu'],
          ['vel_fusio_km2_dia', 'velocitat de fusió (km²/dia)'], ['albedo_primavera_pct', 'albedo mitjà de la neu a març-abril (%)'],
          ['swe_max_mm', 'màxim d\'aigua a la neu (mm, ERA5-Land)'], ['data_swe_max', 'data del màxim d\'aigua'],
          ['swe_max_hm3', 'màxim d\'aigua a la neu (hm³, ERA5-Land)'], ['fi_neu_swe', 'data en què l\'aigua de la neu arriba a 0'],
          ['fusio_mm_dia', 'fusió mitjana (mm/dia)'], ['neu_caiguda_mm', 'neu caiguda a la temporada (mm d\'aigua, ERA5-Land)'],
          ['t_hivern_c', 'temperatura mitjana desembre-febrer per sobre dels 1.000 m (°C, ERA5-Land)'],
          ['isoterma_hivern_m', 'isoterma de 0 °C mitjana desembre-març (m, XEMA; només tota l\'àrea)']];
        var K = ['dies_neu', 'dies_50', 'sup_max_km2', 'data_max', 'inici', 'fusio', 'vel_fusio_km2_dia', 'albedo_primavera',
                 'swe_max_mm', 'data_swe_max', 'swe_max_hm3', 'fi_neu_swe', 'fusio_mm_dia', 'neu_caiguda_mm', 't_hivern', 'isoterma_hivern'];
        var files = [];
        r.temporades.forEach(function (a) {
          var ind = r.indicadors[a] || {};
          r.zones.forEach(function (z) {
            var v = ind[z]; if (!v) { return; }
            files.push([a, z, v.complet ? 1 : 0].concat(K.map(function (k) { return v[k]; })));
          });
        });
        desa('indicadors_temporada.csv',
          capcalera('Indicadors de neu per temporada i zona, des del 2000',
            'NASA MODIS (MOD10A1/MYD10A1), Copernicus ERA5-Land, Meteocat XEMA', r.actualitzat, col,
            'Els valors de la temporada en curs són provisionals.'),
          col, files);
      });
    },

    // 3. Sèrie diària d'una temporada o de totes (MODIS + ERA5-Land + XEMA)
    diari: function (boto) {
      var sel = document.getElementById(boto.getAttribute('data-select'));
      var tria = sel ? sel.value : String(temporadaActual());
      var anys = [];
      if (tria === 'totes') { for (var a = 2000; a <= temporadaActual(); a++) { anys.push(a); } } else { anys.push(+tria); }
      return Promise.all(anys.map(function (a) {
        return json('dades/clima/temporada_' + a + '.json').catch(function () { return null; });
      })).then(function (ts) {
        ts = ts.filter(Boolean);
        if (!ts.length) { throw new Error('buit'); }
        var col = [
          ['data', 'AAAA-MM-DD'], ['temporada', 'any d\'inici de la temporada'], ['zona', 'zona nivoclimàtica'],
          ['modis_clar_pct', '% de l\'àrea sense núvols a MODIS (tota l\'àrea)'],
          ['neu_pct', 'superfície nevada (% de la zona, MODIS, interpolat entre dies ennuvolats)'],
          ['neu_N_pct', '% nevat orientació nord'], ['neu_E_pct', '% nevat orientació est'],
          ['neu_S_pct', '% nevat orientació sud'], ['neu_O_pct', '% nevat orientació oest'],
          ['albedo_pct', 'albedo de la neu (%, MODIS)'],
          ['swe_mm', 'aigua a la neu (mm, ERA5-Land)'], ['neu_caiguda_mm', 'neu caiguda el dia (mm d\'aigua, ERA5-Land)'],
          ['fusio_mm', 'fusió del dia (mm d\'aigua, ERA5-Land)'],
          ['isoterma_0_m', 'isoterma de 0 °C (m, estacions XEMA; igual per a totes les zones)']];
        var files = [], act = '';
        ts.forEach(function (t) {
          if (t.actualitzat > act) { act = t.actualitzat; }
          var n = (t.modis && t.modis.clar || []).length, mz = (t.modis || {}).zones || {}, ez = t.era5 || {}, x = t.xema || {};
          t.zones.forEach(function (z) {
            var m = mz[z] || {}, e = ez[z] || {};
            function g(arr, i) { return arr ? arr[i] : null; }
            for (var i = 0; i < n; i++) {
              files.push([sumaDies(t.inici, i), t.temporada, z, t.modis.clar[i], g(m.total, i), g(m.N, i), g(m.E, i), g(m.S, i), g(m.O, i),
                          g(m.albedo, i), g(e.swe, i), g(e.neu, i), g(e.fusio, i), g(x.isoterma, i)]);
            }
          });
        });
        var nom = tria === 'totes' ? 'neu_diaria_2000-' + temporadaActual() + '.csv' : 'neu_diaria_temporada_' + tria + '.csv';
        desa(nom,
          capcalera('Neu diària per zona: superfície nevada, albedo, aigua a la neu i isoterma',
            'NASA MODIS (MOD10A1/MYD10A1), Copernicus ERA5-Land, Meteocat XEMA', act, col,
            'Dies posteriors a l\'última actualització buits.'),
          col, files);
      });
    },

    // 4. Aigua a la neu d'alta resolució per conca (setmanal)
    swe: function () {
      var anys = []; for (var a = 2016; a <= temporadaActual(); a++) { anys.push(a); }
      return Promise.all(anys.map(function (a) {
        return json('dades/swe_alta/temporada_' + a + '.json').catch(function () { return null; });
      })).then(function (ts) {
        ts = ts.filter(Boolean);
        if (!ts.length) { throw new Error('buit'); }
        var col = [
          ['data', 'AAAA-MM-DD (setmanal)'], ['temporada', 'any d\'inici de la temporada'], ['zona', 'zona nivoclimàtica / conca'],
          ['area_km2', 'superfície de la zona (km²)'], ['neu_km2', 'superfície nevada (km², Sentinel-2)'],
          ['vist', 'fracció de la zona vista sense núvols (0–1)'],
          ['swe_mm', 'aigua a la neu (mm), model S2 + gruix XEMA'], ['swe_hm3', 'aigua a la neu (hm³)'],
          ['gruix_cm', 'gruix de neu mitjà estimat (cm)'],
          ['era5_swe_mm', 'aigua a la neu segons ERA5-Land (mm), per comparar'], ['era5_swe_hm3', 'aigua a la neu segons ERA5-Land (hm³)'],
          ['ref_gruix_cm', 'gruix mitjà a les estacions XEMA de referència (cm)'], ['n_estacions', 'estacions de referència amb dada']];
        var files = [], act = '';
        ts.forEach(function (t) {
          if (t.generat > act) { act = t.generat; }
          Object.keys(t.dies).sort().forEach(function (d) {
            var v = t.dies[d], zs = v.zones || {};
            Object.keys(zs).sort().forEach(function (z) {
              var w = zs[z];
              files.push([d, t.temporada, z, w.km2, w.neu_km2, w.vist, w.swe_mm, w.hm3, w.gruix_cm, w.era5_mm, w.era5_hm3, v.ref_cm, v.n_ref]);
            });
          });
        });
        desa('aigua_neu_conques.csv',
          capcalera('Aigua a la neu (SWE) per conca, d\'alta resolució',
            'Copernicus Sentinel-2 + gruix de neu de la XEMA (Meteocat), comparat amb Copernicus ERA5-Land', act, col,
            'Estimació BETA; vegeu la validació a ' + WEB + 'hidrologia.html.'),
          col, files);
      });
    }
  };

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-csv]');
    if (!b || !DATASETS[b.getAttribute('data-csv')]) { return; }
    ev.preventDefault();
    if (b.disabled) { return; }
    var txt = b.textContent;
    b.disabled = true; b.textContent = T.carregant;
    Promise.resolve().then(function () { return DATASETS[b.getAttribute('data-csv')](b); })
      .then(function () { b.disabled = false; b.textContent = txt; },
            function () { b.disabled = false; b.textContent = T.error; setTimeout(function () { b.textContent = txt; }, 4000); });
  });
})();

// Giny per incrustar (com-funciona.html#widget): tria zona i idioma, mostra el codi i una vista prèvia en directe.
(function () {
  var zona = document.getElementById('giny-zona'), idioma = document.getElementById('giny-idioma');
  var codi = document.getElementById('giny-codi'), mostra = document.getElementById('giny-mostra'), boto = document.getElementById('giny-copia');
  if (!zona || !idioma || !codi) { return; }
  var lang = (document.documentElement.lang || 'ca').slice(0, 2);
  if (['ca', 'es', 'en'].indexOf(lang) >= 0) { idioma.value = lang; }
  function actualitza() {
    var q = 'zona=' + zona.value + '&idioma=' + idioma.value;
    codi.textContent = '<iframe src="https://martiroca99.github.io/nivomarti/widget.html?' + q +
      '" width="100%" height="150" style="border:0;max-width:480px" loading="lazy" title="La neu en xifres"></iframe>';
    if (mostra) { mostra.src = 'widget.html?' + q; }
  }
  zona.addEventListener('change', actualitza);
  idioma.addEventListener('change', actualitza);
  actualitza();
  if (boto && navigator.clipboard) {
    boto.hidden = false;
    var txt0 = boto.textContent;
    boto.addEventListener('click', function () {
      navigator.clipboard.writeText(codi.textContent).then(function () {
        boto.textContent = ({ es: 'Copiado ✓', en: 'Copied ✓' })[lang] || 'Copiat ✓';
        setTimeout(function () { boto.textContent = txt0; }, 2000);
      });
    });
  }
})();
