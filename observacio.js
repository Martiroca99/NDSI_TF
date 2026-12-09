// Observació en directe: InfoGruixNEU (ICGC), estacions XEMA (Meteocat), BPA (ICGC) i webcams (Projecte 4 Estacions).
// Totes les fonts són públiques, sense clau i permeten la consulta des del navegador (CORS), així que no cal
// cap pas al workflow: les dades es demanen cada cop que algú obre la pestanya.
(function () {
  var SOCRATA = 'https://analisi.transparenciacatalunya.cat/resource/';
  var XEMA_DADES = 'nzvn-apee', XEMA_ESTACIONS = 'yqwd-vj5e';
  var BPA_API = 'https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values=';
  var CAMS = 'https://app.projecte4estacions.com/snapshots/';
  var MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var ALT_MIN_XEMA = 1400;   // només estacions d'alta muntanya (les baixes donen soroll de pocs cm)
  var V_GRUIX = '38', V_TEMP = '32', V_VENT = ['30', '48', '46'];   // vent a 10 m, 6 m o 2 m (el primer que hi hagi)

  // Estacions InfoGruixNEU (ICGC) i el codi de l'estació automàtica XEMA equivalent
  var GRUIX = [
    ['sasseuva', 'Sasseuva', 2228, 'NO', 'Aran - Franja Nord Pallaresa', 'Z6'],
    ['boi', 'Boí', 2535, 'NO', 'Ribagorçana - Vall Fosca', 'Z2'],
    ['bonaigua', 'Bonaigua', 2266, 'O', 'Aran - Franja Nord Pallaresa', 'Z1'],
    ['certascan', 'Certascan', 2400, 'S', 'Aran - Franja Nord Pallaresa', 'Z5'],
    ['cadi', 'Cadí Nord', 2143, 'N', 'Vessant Nord Cadí-Moixeró', 'Z9'],
    ['malniu', 'Malniu', 2230, 'SE', 'Perafita-Puigpedrós', 'Z3'],
    ['nuria', 'Núria', 1970, 'S', 'Ter-Freser', 'DG'],
    ['pastuira', 'Pastuïra', 2000, 'S', 'Ter-Freser', null]
  ];

  // Càmeres del Projecte 4 Estacions: [id, nom, lloc, altitud]
  var WEBCAMS = [
    ['pas-casa', 'Pas de la Casa', "Port d'Envalira - Encamp", 2503],
    ['porte-mine-haut', "Estació d'esquí de Portè Pimorent", 'Portè i Pimorent - Alta Cerdanya', 2479],
    ['refugiamitges', "Refugi d'Amitges", 'Espot - Pallars Sobirà', 2365],
    ['picdelcubil', "Estació d'esquí Pal Arinsal", 'Pic del Cubil - La Massana', 2364],
    ['formiguera-mauri', "Estació d'esquí de Formiguera", 'Formiguera - Capcir', 2320],
    ['peulla', 'La Peülla', 'Alt Àneu - Pallars Sobirà', 2300],
    ['boi-taull-mulleres', 'Boí Taüll - Cap de Mulleres', 'La Vall de Boí - Alta Ribagorça', 2280],
    ['refugicolomers', 'Refugi de Colomèrs', "Naut Aran - Val d'Aran", 2135],
    ['font-romeu', "Estació d'esquí de Font Romeu", 'Font Romeu - Alta Cerdanya', 2126],
    ['refugimalniu', 'Refugi de Malniu', 'Meranges - Cerdanya', 2125],
    ['portdelcomte1', 'Port del Comte - El Querol', 'La Coma i La Pedra - Solsonès', 2110],
    ['portdelcomte-sucre', 'Port del Comte - Retorn Sucre', 'La Coma i La Pedra - Solsonès', 2100],
    ['bonaigua', 'Port de la Bonaigua', 'Alt Àneu - Pallars Sobirà', 2070],
    ['les-angles', "Estació d'esquí dels Angles", 'Els Angles - Capcir', 2015],
    ['lles-estacio', "Estació d'esquí i muntanya Lles de Cerdanya", 'Lles de Cerdanya - Cerdanya', 1960],
    ['tuixentlavansa', "Estació d'esquí Tuixent - La Vansa", 'Josa i Tuixent - Alt Urgell', 1930],
    ['aransa-estacio', "Estació d'esquí i muntanya d'Aransa", 'Aransa - Cerdanya', 1895],
    ['cambra-asa-oree', "Estació d'esquí de Cambra d'Asa", 'Eina - Alta Cerdanya', 1885],
    ['portdelcomte-debutants', "Estació d'esquí Port del Comte", 'La Coma i La Pedra - Solsonès', 1800],
    ['refugirasos', 'Refugi Rasos de Peguera', 'Castellar del Riu - Berguedà', 1760],
    ['santjoan-estacio', "Estació d'esquí Sant Joan de l'Erm", 'Montferrer i Castellbò - Alt Urgell', 1725],
    ['viros-estacio', "Estació d'esquí Virós-Vallferrera", 'Alins - Pallars Sobirà', 1680],
    ['montgarri', 'Montgarri', "Naut Aran - Val d'Aran", 1650],
    ['vall-isil', 'Sorpe', 'Alt Àneu - Pallars Sobirà', 1640],
    ['espitau-vielha', 'Espitau de Vielha', "Vielha - Val d'Aran", 1620],
    ['taull', 'Taüll', 'La Vall de Boí - Alta Ribagorça', 1550],
    ['meranges', 'Meranges', 'Meranges - Cerdanya', 1550],
    ['llivia', 'Cereja', 'Llívia - Cerdanya', 1350],
    ['boi', 'Boí', 'La Vall de Boí - Alta Ribagorça', 1270],
    ['planoles', 'Can Fosses', 'Planoles - Ripollès', 1265],
    ['pedraforca', 'Pedraforca - Saldes', 'Saldes - Berguedà', 1265],
    ['areu', 'Àreu', 'Àreu - Pallars Sobirà', 1250],
    ['erill', 'Erill la Vall', 'La Vall de Boí - Alta Ribagorça', 1250],
    ['tuixentpoble', 'Tuixent', 'Josa i Tuixent - Alt Urgell', 1195],
    ['mollo', 'Molló', 'Molló - Ripollès', 1190],
    ['isil', 'Isil', 'Alt Àneu - Pallars Sobirà', 1165],
    ['bolvir', 'Bolvir', 'Bolvir - Cerdanya', 1140],
    ['ribes', 'Ribes de Freser', 'Ribes de Freser - Ripollès', 1140],
    ['bellver', 'Bellver de Cerdanya', 'Bellver - Cerdanya', 1080],
    ['andorralavella', 'Andorra la Vella', 'Andorra - Andorra la Vella', 1050],
    ['vilac', 'Vilac', "Vielha e Mijaran - Val d'Aran", 1040],
    ['vilaller', 'Vilaller', 'Vilaller - Alta Ribagorça', 985],
    ['vielha', 'Vielha e Mijaran', "Vielha e Mijaran - Val d'Aran", 980],
    ['esterri', "Esterri d'Àneu", "Esterri d'Àneu - Pallars Sobirà", 950],
    ['casesaltesdeposada', 'Cases Altes de Posada', 'Navès - Vall de Lord - Solsonès', 825],
    ['mirambell', 'Mirambell', 'Bassella - Alt Urgell', 680],
    ['canelles', 'Canelles', 'Fígols i Alinyà - Alt Urgell', 600],
    ['beget', 'Beget', 'Camprodon - Ripollès', 540]
  ];

  var GRAUS = { 1: ['Feble', '#ccff66'], 2: ['Moderat', '#ffff00'], 3: ['Marcat', '#ff9900'], 4: ['Fort', '#ff0000'], 5: ['Molt fort', ''] };

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fosc() { var t = document.documentElement.getAttribute('data-tema'); return t ? t === 'fosc' : window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function nf(x, d) { return Number(x).toLocaleString('ca-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }); }
  function socrata(taula, params) {
    var q = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return json(SOCRATA + taula + '.json?' + q);
  }
  // Les lectures XEMA estan en temps universal
  function dataXema(s) { return new Date(s.replace(/\.\d+$/, '') + 'Z'); }
  function isoUTC(d) { return d.toISOString().slice(0, 19); }
  function hora(d) {
    var avui = new Date().toDateString() === d.toDateString();
    var h = d.toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' });
    return avui ? 'avui ' + h : d.getDate() + ' ' + MESOS[d.getMonth()] + ' ' + h;
  }
  function dataCat(iso) { var p = iso.split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1] + ' ' + p[0]; }
  function error(el, txt) { el.innerHTML = '<p class="carregant">' + esc(txt) + '</p>'; }

  // ---------- Pestanyes ----------
  var inicials = {}, botons = Array.prototype.slice.call(document.querySelectorAll('#observacio [role=tab]'));
  function activa(b) {
    botons.forEach(function (x) {
      var sel = x === b;
      x.setAttribute('aria-selected', sel); x.tabIndex = sel ? 0 : -1;
      $(x.getAttribute('aria-controls')).hidden = !sel;
    });
    var id = b.getAttribute('aria-controls');
    if (!inicials[id]) { inicials[id] = true; INIT[id](); }
  }
  botons.forEach(function (b, i) {
    b.addEventListener('click', function () { activa(b); });
    b.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { var n = botons[(i + d + botons.length) % botons.length]; n.focus(); activa(n); }
    });
  });

  // ---------- 1. InfoGruixNEU ----------
  function initGruix() {
    var selE = $('g-estacio'), selT = $('g-temporada');
    GRUIX.forEach(function (g, i) { selE.add(new Option(g[1] + ' (' + nf(g[2]) + ' m)', i)); });
    var ara = new Date(), a0 = ara.getMonth() >= 8 ? ara.getFullYear() : ara.getFullYear() - 1;
    for (var a = a0; a >= 1985; a--) {
      var codi = String(a % 100).padStart(2, '0') + String((a + 1) % 100).padStart(2, '0');
      selT.add(new Option(a + '-' + String((a + 1) % 100).padStart(2, '0'), codi));
    }
    var img = $('g-img');
    img.addEventListener('error', function () {
      img.hidden = true;
      $('g-enllac').insertAdjacentHTML('afterend', '<p class="carregant" id="g-no">No hi ha gràfic d\'aquesta estació per a la temporada triada.</p>');
    });
    function pinta() {
      var g = GRUIX[selE.value], url = 'https://app.icgc.cat/allauscomact/gruixos/gruixos' + selT.value + '_' + g[0] + '.png';
      var no = $('g-no'); if (no) { no.remove(); }
      img.hidden = false;
      img.src = url + (selT.selectedIndex === 0 ? '?d=' + new Date().toISOString().slice(0, 10) : '');
      $('g-enllac').href = 'https://app.icgc.cat/web/ca/allaus_gruix_neu_v3.php?e=' + g[0];
      $('g-alt').textContent = g[1] + ' · ' + nf(g[2]) + ' m';
      $('g-info').textContent = 'Orientació ' + g[3] + ' · ' + g[4];
      var v = $('g-ara'), d = $('g-ara-d');
      if (!g[5]) { v.textContent = '–'; d.textContent = 'Estació manual: sense sensor automàtic'; return; }
      v.textContent = '…'; d.textContent = '';
      socrata(XEMA_DADES, { codi_estacio: g[5], codi_variable: V_GRUIX, $order: 'data_lectura DESC', $limit: 48 }).then(function (r) {
        if (selE.value !== String(GRUIX.indexOf(g))) { return; }
        var s = netejaGruix(r.map(function (l) { return { x: dataXema(l.data_lectura).getTime(), y: Number(l.valor_lectura) }; }).reverse()), u = s[s.length - 1];
        if (!u) { v.textContent = '–'; d.textContent = 'Sense lectures recents'; return; }
        v.textContent = nf(u.y) + ' cm';
        d.textContent = 'Lectura de ' + hora(new Date(u.x)) + ' · XEMA ' + g[5];
      }).catch(function () { v.textContent = '–'; d.textContent = 'No s\'han pogut obtenir les dades'; });
    }
    selE.addEventListener('change', pinta); selT.addEventListener('change', pinta);
    pinta();
  }

  // ---------- 2. Estacions XEMA (Meteocat) ----------
  var grafXema = null, estXema = {};
  function initXema() {
    var cos = $('x-files'), desde = isoUTC(new Date(Date.now() - 2 * 86400000));
    socrata(XEMA_DADES, {
      $select: 'codi_estacio, max(data_lectura) as ultima',
      $where: "codi_variable='" + V_GRUIX + "' AND data_lectura > '" + desde + "'",
      $group: 'codi_estacio'
    }).then(function (r) {
      var codis = r.map(function (x) { return x.codi_estacio; });
      if (!codis.length) { throw new Error('buit'); }
      var llista = "('" + codis.join("','") + "')";
      return Promise.all([
        socrata(XEMA_ESTACIONS, { $where: 'codi_estacio in ' + llista, $limit: 500 }),
        socrata(XEMA_DADES, {
          $select: 'codi_estacio, codi_variable, valor_lectura, data_lectura',
          $where: 'codi_estacio in ' + llista + " AND codi_variable in ('" + [V_GRUIX, V_TEMP].concat(V_VENT).join("','") + "') AND data_lectura > '" + desde + "'",
          $order: 'data_lectura DESC', $limit: 50000
        })
      ]);
    }).then(function (res) {
      res[0].forEach(function (e) { estXema[e.codi_estacio] = { codi: e.codi_estacio, nom: e.nom_estacio, alt: Number(e.altitud), comarca: e.nom_comarca, v: {} }; });
      res[1].forEach(function (l) {      // ordenat de més nou a més antic: ens quedem la primera lectura de cada variable
        var e = estXema[l.codi_estacio]; if (!e) { return; }
        if (l.codi_variable === V_GRUIX) { (e.sg = e.sg || []).unshift({ x: dataXema(l.data_lectura).getTime(), y: Number(l.valor_lectura) }); return; }
        if (e.v[l.codi_variable]) { return; }
        e.v[l.codi_variable] = { val: Number(l.valor_lectura), t: dataXema(l.data_lectura) };
      });
      Object.keys(estXema).forEach(function (k) {   // gruix: última lectura bona després de treure les errònies del sensor
        var e = estXema[k], s = e.sg ? netejaGruix(e.sg) : [], u = s[s.length - 1];
        if (u) { e.v[V_GRUIX] = { val: u.y, t: new Date(u.x) }; }
      });
      var llista = Object.keys(estXema).map(function (k) { return estXema[k]; })
        .filter(function (e) { return e.alt >= ALT_MIN_XEMA; }).sort(function (a, b) { return b.alt - a.alt; });
      var maxG = Math.max.apply(null, llista.map(function (e) { return e.v[V_GRUIX] ? e.v[V_GRUIX].val : 0; }).concat([1]));
      cos.innerHTML = llista.map(function (e) {
        var g = e.v[V_GRUIX], t = e.v[V_TEMP], w = null;
        V_VENT.forEach(function (c) { if (!w && e.v[c]) { w = e.v[c]; } });
        var gv = g ? Math.max(0, g.val) : null;
        return '<tr data-codi="' + esc(e.codi) + '" tabindex="0"><td><b>' + esc(e.nom.replace(/\s*\([\d.]+ m\)/, '')) + '</b> <span style="color:var(--suau);font-size:.8rem">' + esc(e.comarca || '') + '</span></td>' +
          '<td class="n">' + nf(e.alt) + ' m</td>' +
          '<td class="n">' + (gv == null ? '–' : nf(gv) + ' cm<span class="barra-neu" style="width:' + Math.round(50 * gv / maxG) + 'px"></span>') + '</td>' +
          '<td class="n">' + (t ? nf(t.val, 1) + ' °C' : '–') + '</td>' +
          '<td class="n">' + (w ? nf(w.val * 3.6) + ' km/h' : '–') + '</td>' +
          '<td>' + (g ? hora(g.t) : '–') + '</td></tr>';
      }).join('');
      Array.prototype.forEach.call(cos.querySelectorAll('tr'), function (tr) {
        function tria() { serieXema(tr.getAttribute('data-codi')); }
        tr.addEventListener('click', tria);
        tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') { tria(); } });
      });
      if (llista.length) { serieXema(llista[0].codi); }
    }).catch(function () {
      cos.innerHTML = '<tr><td colspan="6" class="carregant">No s\'han pogut carregar les dades de la XEMA. Torna-ho a provar més tard.</td></tr>';
    });
  }

  function serieXema(codi) {
    var e = estXema[codi]; if (!e) { return; }
    Array.prototype.forEach.call(document.querySelectorAll('#x-files tr'), function (tr) { tr.classList.toggle('triada', tr.getAttribute('data-codi') === codi); });
    $('x-titol').textContent = e.nom.replace(/\s*\([\d.]+ m\)/, '') + ' (' + nf(e.alt) + ' m) · gruix de neu i temperatura dels darrers 15 dies';
    socrata(XEMA_DADES, {
      $select: 'codi_variable, valor_lectura, data_lectura',
      $where: "codi_estacio='" + codi + "' AND codi_variable in ('" + V_GRUIX + "','" + V_TEMP + "') AND data_lectura > '" + isoUTC(new Date(Date.now() - 15 * 86400000)) + "'",
      $order: 'data_lectura', $limit: 5000
    }).then(function (r) {
      if (typeof Chart === 'undefined') { return; }
      var gruix = [], temp = [];
      r.forEach(function (l) {
        var p = { x: dataXema(l.data_lectura).getTime(), y: Number(l.valor_lectura) };
        if (l.codi_variable === V_GRUIX) { p.y = Math.max(0, p.y); gruix.push(p); } else { temp.push(p); }
      });
      gruix = medianaMobil(netejaGruix(gruix), 2);   // treu les lectures errònies del sensor i suavitza
      var c = fosc() ? '#9aabc2' : '#5b6475', gr = fosc() ? 'rgba(154,171,194,.15)' : 'rgba(91,100,117,.12)';
      var neu = fosc() ? '#5aa2ff' : '#1f6feb';
      if (grafXema) { grafXema.destroy(); }
      grafXema = new Chart($('x-graf'), {
        type: 'line',
        data: { datasets: [
          { label: 'Gruix de neu (cm)', data: gruix, yAxisID: 'y', borderColor: neu, backgroundColor: neu + '33', fill: true, pointRadius: 0, borderWidth: 2, tension: .2 },
          { label: 'Temperatura (°C)', data: temp, yAxisID: 'y1', borderColor: '#e5484d', backgroundColor: '#e5484d', pointRadius: 0, borderWidth: 1.2, tension: .2 }
        ] },
        options: {
          locale: 'ca-ES', responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { labels: { color: c, boxWidth: 12 } },
            tooltip: { callbacks: { title: function (it) { return it.length ? hora(new Date(it[0].raw.x)) : ''; } } } },
          scales: {
            x: { type: 'time', time: { unit: 'day' }, ticks: { color: c, callback: function (v) { var d = new Date(v); return d.getDate() + ' ' + MESOS[d.getMonth()]; } }, grid: { color: gr } },
            y: { beginAtZero: true, position: 'left', title: { display: true, text: 'cm', color: c }, ticks: { color: c }, grid: { color: gr } },
            y1: { position: 'right', title: { display: true, text: '°C', color: c }, ticks: { color: c }, grid: { drawOnChartArea: false } }
          }
        }
      });
    }).catch(function () { $('x-titol').textContent = e.nom + ' · no s\'ha pogut carregar la sèrie'; });
  }

  function medianaMobil(punts, k) {
    return punts.map(function (p, i) {
      var v = punts.slice(Math.max(0, i - k), i + k + 1).map(function (q) { return q.y; }).sort(function (a, b) { return a - b; });
      return { x: p.x, y: v[Math.floor(v.length / 2)] };
    });
  }

  // ---------- 3. BPA ----------
  function initBpa() {
    var cont = $('b-zones');
    var avui = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    json(BPA_API + avui + ';1').then(function (zones) {
      if (!zones || !zones.length) { throw new Error('buit'); }
      var z0 = zones[0];
      $('b-dates').textContent = 'Butlletí emès el ' + dataCat(z0.databutlleti) + (z0.datavalidesabutlleti ? ' · vàlid fins al ' + dataCat(z0.datavalidesabutlleti) : '') + '.';
      cont.innerHTML = zones.map(function (z) {
        var g = Number(z.grau_perill_primari) || 0, g2 = Number(z.grau_perill_secundari) || 0, info = GRAUS[g];
        var caixa = g ? '<div class="num g' + g + '" style="' + (g < 5 ? 'background:' + info[1] : '') + '">' + g + '</div>'
                      : '<div class="num g0">–</div>';
        var nom = g ? info[0] : 'Sense grau';
        var sub = g ? (g2 && g2 !== g ? 'Grau secundari: ' + g2 + ' (' + GRAUS[g2][0].toLowerCase() + ')' : '') : 'Nota informativa (poca neu)';
        var probs = (z.problems || []).slice().sort(function (a, b) { return (a.priority || 9) - (b.priority || 9); })
          .map(function (p) { return '<span>' + esc(p.tipus_situacio) + '</span>'; }).join('');
        var textos = [['Perill', z.perill_text], ['Estat del mantell', z.text_estat_mantell], ['Distribució', z.text_distribucio], ['Tendència', z.text_tendencia], ['', z.nota_text]]
          .filter(function (t) { return t[1] && t[1].trim(); })
          .map(function (t) { return '<p>' + (t[0] ? '<b>' + t[0] + ':</b> ' : '') + esc(t[1].trim()) + '</p>'; }).join('');
        return '<div class="bpa-zona"><h3>' + esc(z.nom_zona) + '</h3>' +
          '<div class="bpa-grau">' + caixa + '<div class="nom">' + nom + '<span class="sub">' + esc(sub) + '</span></div></div>' +
          (probs ? '<div class="bpa-problemes">' + probs + '</div>' : '') +
          (textos ? '<details><summary>Llegeix el text</summary>' + textos + '</details>' : '') + '</div>';
      }).join('');
    }).catch(function () { error(cont, 'No s\'ha pogut carregar el butlletí. Consulta\'l directament a bpa.icgc.cat.'); });
  }

  // ---------- 4. Webcams ----------
  // Emissió en directe (HLS). Safari/iOS el reprodueixen de forma nativa; la resta, amb hls.js (vendor/).
  var DIRECTE = 'https://newlive.projecte4estacions.com/live.m3u8';
  function initDirecte() {
    var v = $('c-video'), avis = $('c-video-avis');
    function falla() {
      avis.hidden = false;
      var et = document.querySelector('.etiq-directe'); if (et) { et.hidden = true; }
      avis.innerHTML = 'Ara mateix l\'emissió en directe no està disponible.<br><a href="https://app.projecte4estacions.com/" target="_blank" rel="noopener">Obre les càmeres al Projecte 4 Estacions ↗</a>';
    }
    function engega() { v.muted = true; var p = v.play(); if (p && p.catch) { p.catch(function () {}); } }
    if (window.Hls && Hls.isSupported()) {
      var hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 3 });
      hls.on(Hls.Events.MANIFEST_PARSED, engega);
      hls.on(Hls.Events.ERROR, function (e, d) {
        if (!d.fatal) { return; }
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); } else { hls.destroy(); falla(); }
      });
      hls.loadSource(DIRECTE); hls.attachMedia(v);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = DIRECTE; v.addEventListener('error', falla); engega();
    } else { falla(); }
    // Atura el vídeo quan la pestanya no es veu (estalvia dades) i el reprèn en tornar-hi
    botons.forEach(function (b) { b.addEventListener('click', function () { if ($('p-cams').hidden) { v.pause(); } else if (avis.hidden) { engega(); } }); });
  }

  function initCams() {
    var graella = $('c-graella'), filtre = $('c-filtre');
    var s = document.createElement('script');
    s.src = 'vendor/hls.light.min.js'; s.onload = initDirecte; s.onerror = initDirecte;
    document.head.appendChild(s);
    function pinta() {
      var min = Number(filtre.value), r = Date.now();
      graella.innerHTML = WEBCAMS.filter(function (c) { return c[3] >= min; }).map(function (c) {
        return '<a class="webcam" href="' + CAMS + c[0] + '.jpg?r=' + r + '" target="_blank" rel="noopener" title="Obre la imatge a mida completa">' +
          '<img loading="lazy" alt="' + esc(c[1]) + '" src="' + CAMS + c[0] + '-mini.jpg?r=' + r + '" onerror="this.closest(\'.webcam\').hidden=true">' +
          '<div class="peu-cam"><b>' + esc(c[1]) + '</b><span>' + esc(c[2]) + ' · ' + nf(c[3]) + ' m</span></div></a>';
      }).join('');
    }
    filtre.addEventListener('change', pinta);
    pinta();
    setInterval(function () {
      if (document.hidden || $('p-cams').hidden) { return; }
      var r = Date.now();
      Array.prototype.forEach.call(graella.querySelectorAll('img'), function (im) { im.src = im.src.replace(/r=\d+/, 'r=' + r); });
    }, 5 * 60000);
  }

  var INIT = { 'p-gruix': initGruix, 'p-xema': initXema, 'p-bpa': initBpa, 'p-cams': initCams };
  if (botons.length) { activa(botons[0]); }
})();
