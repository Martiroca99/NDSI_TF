// Pàgina «Neu en 3D» (neu3d.html): la vista 3D de vista3d.js dins la pàgina, amb triador de valls,
// mapa per triar qualsevol punt, comparació amb les setmanes anteriors (mapes setmanals del timelapse)
// i enllaç per compartir (#ll=lat,lon&d=data&c=azimut,polar,distància).
const V3 = window.Vista3D;
const MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
const $ = (id) => document.getElementById(id);
const nf = (x, d) => Number(x).toLocaleString('ca-ES', { maximumFractionDigits: d || 0 });
const dataCat = (iso) => { const p = String(iso).slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1]; };
const json = (u) => fetch(u).then((r) => { if (!r.ok) { throw new Error(r.status); } return r.json(); });
const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;

const h = V3.munta($('n3-escena'));
const E = { lat: null, lon: null, nom: '', clau: 'avui', dates: [], tl: null, play: null, avuiData: null };

// ---------- Triador de llocs ----------
const sel = $('n3-lloc');
sel.innerHTML = '<option value="">Un punt del mapa</option>' + V3.LLOCS.map((l, i) => '<option value="' + i + '">' + l.nom + '</option>').join('');
sel.addEventListener('change', () => { const l = V3.LLOCS[Number(sel.value)]; if (l) { ves(l.lat, l.lon, l.nom); } });
document.querySelectorAll('.v3d-mira button').forEach((b) => { b.textContent = V3.LLETRES[b.dataset.c]; b.addEventListener('click', () => { gira(false); h.mira(b.dataset.c); setTimeout(desaURL, 1000); }); });

// ---------- Llegenda i opcions ----------
function llegenda() {
  const q = (c) => '<i style="background:' + c + '"></i>';
  $('n3-llegenda').innerHTML = h.mode === 'mapa'
    ? '<span>' + q('#1d4ed8') + 'Neu</span><span>' + q('#93c5fd') + 'Clapes de neu</span><span>' + q('#fcd34d') + 'Núvol: no es veu</span><span>' + q('#c4c6ca') + 'Sense neu</span>'
    : '<span>' + q('#f6f9ff') + 'Neu</span><span>' + q('#c7cfd4') + 'Clapes de neu</span><span>' + q('#c9b85a') + 'Núvol: no es veu</span><span>' + q('#8a9a6c') + 'Sense neu</span>';
}
$('n3-exag').addEventListener('change', (e) => h.posaExag(e.target.checked ? 1.5 : 1));
$('n3-mode').addEventListener('change', (e) => { h.posaMode(e.target.checked ? 'mapa' : 'real'); llegenda(); });
$('n3-cims').addEventListener('change', (e) => h.posaCims(e.target.checked));
function gira(on) {
  h.gira(on); $('n3-gira').setAttribute('aria-pressed', on ? 'true' : 'false');
}
$('n3-gira').addEventListener('click', () => gira($('n3-gira').getAttribute('aria-pressed') !== 'true'));

// ---------- Dates ----------
function carregaDates() {
  if (E.tl) { return E.tl; }
  return (E.tl = json('dades/timelapse/index.json').then((idx) => {
    const anys = Object.keys(idx.temporades || {}).sort(), fr = anys.length ? idx.temporades[anys[anys.length - 1]] : [];
    return fr.filter((f) => f.f && !f.amaga).slice(-8).map((f) => ({ d: f.d, url: f.f + '?v=' + (idx.v || 1), ara: !!f.ara, limits: idx.limits }));
  }).catch(() => []));
}
function pintaBarres() {
  const cont = $('n3-barres'), max = Math.max(1, ...E.dates.map((d) => d.km2 || 0));
  cont.innerHTML = E.dates.map((d, i) => {
    const alt = d.km2 == null ? 0 : Math.max(3, d.km2 / max * 100);
    const act = (d.ara && E.clau === 'avui') || E.clau === d.d;
    return '<button type="button" class="n3-barra-d' + (act ? ' activa' : '') + '" data-i="' + i + '" aria-pressed="' + act + '">' +
      '<span class="n3-valor">' + (d.km2 == null ? '…' : nf(d.km2, d.km2 < 10 ? 1 : 0) + ' km²') + '</span>' +
      '<span class="n3-col"><i style="height:' + alt + '%"></i></span>' +
      '<span class="n3-dia">' + (d.ara ? 'Avui' : dataCat(d.d)) + '</span></button>';
  }).join('');
  cont.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { atura(); triaData(E.dates[Number(b.dataset.i)]); }));
}
function triaData(d) {
  if (!d) { return Promise.resolve(); }
  const clau = d.ara ? 'avui' : d.d;
  const fet = d.ara ? Promise.resolve() : h.capa(d.d, [{ url: d.url, limits: d.limits }], true);
  return fet.then(() => {
    h.mostra(clau); E.clau = clau;
    $('n3-data').innerHTML = d.ara
      ? '<b>Avui</b> · Sentinel-2, ' + dataCat(E.avuiData) + ' · 20 m'
      : '<b>' + dataCat(d.d) + '</b> · <span>mapa setmanal de dies clars (~150 m)</span>';
    $('n3-data').classList.toggle('passat', !d.ara);
    pintaBarres(); desaURL();
  });
}
function calculaBarres() {
  return carregaDates().then((ds) => {
    const lloc = E.lat + ',' + E.lon;
    E.dates = ds.map((d) => ({ ...d }));
    if (!E.dates.length || !E.dates[E.dates.length - 1].ara) {
      E.dates.push({ d: E.avuiData, ara: true, url: null });
    }
    pintaBarres();
    // Superfície amb neu de cada data, sobre els mapes setmanals (mateixa resolució per a totes)
    return E.dates.reduce((p, d) => p.then(() => {
      if (lloc !== E.lat + ',' + E.lon || !d.url) { return; }
      const clau = 'tl:' + d.d;
      return h.capa(clau, [{ url: d.url, limits: d.limits }], true).then(() => {
        if (lloc !== E.lat + ',' + E.lon) { return; }
        if (!d.ara) { h.cau[d.d] = h.cau[clau]; }
        const s = h.superficies(clau); d.km2 = s ? s.neu : null;
        pintaBarres();
      });
    }), Promise.resolve());
  });
}
function atura() {
  if (E.play) { clearTimeout(E.play); E.play = null; }
  $('n3-play').setAttribute('aria-pressed', 'false'); $('n3-play').textContent = '▶ Passa les setmanes';
}
$('n3-play').addEventListener('click', () => {
  if (E.play) { atura(); return; }
  $('n3-play').setAttribute('aria-pressed', 'true'); $('n3-play').textContent = '❚❚ Atura';
  let i = 0;
  const pas = () => {
    triaData(E.dates[i]).then(() => {
      if (!E.play) { return; }
      i++;
      if (i >= E.dates.length) { atura(); return; }
      E.play = setTimeout(pas, reduit ? 2500 : 1300);
    });
  };
  E.play = setTimeout(pas, 10);
});

// ---------- Canvi de lloc ----------
function ves(lat, lon, nom, camera, clau) {
  atura();
  E.lat = Number(lat.toFixed(4)); E.lon = Number(lon.toFixed(4)); E.nom = nom || '';
  const ix = V3.LLOCS.findIndex((l) => Math.abs(l.lat - lat) < 1e-3 && Math.abs(l.lon - lon) < 1e-3);
  sel.value = ix >= 0 ? String(ix) : '';
  $('n3-carrega').hidden = false;
  $('n3-carrega').innerHTML = '<span class="v3d-roda" aria-hidden="true"></span><span>Construint el relleu…</span>';
  $('n3-nom').textContent = nom || 'Punt triat';
  $('n3-sub').textContent = '';
  if (window.mapaN3) { posaMarca(); }
  return h.lloc(E.lat, E.lon).then((r) => {
    if (!r) { return; }
    $('n3-carrega').hidden = true;
    E.avuiData = r.data;
    $('n3-sub').textContent = nf(r.alt) + ' m';
    if (camera) { h.posaCamera(camera); }
    h.enCanvi(desaURL);
    E.clau = 'avui';
    return calculaBarres().then(() => {
      const d = clau && E.dates.find((x) => x.d === clau && !x.ara);
      return d ? triaData(d) : triaData(E.dates[E.dates.length - 1]);
    });
  }).catch((e) => {
    $('n3-carrega').hidden = false;
    $('n3-carrega').innerHTML = '<span>' + (e && e.message === 'pla' ? 'Aquí no hi ha relleu d\'alta muntanya per mostrar en 3D. Tria un altre lloc.' : 'No s\'ha pogut carregar el relleu o la neu. Torna-ho a provar.') + '</span>';
  });
}

// ---------- Enllaç per compartir ----------
function desaURL() {
  if (E.lat == null) { return; }
  const c = h.camera();
  let hs = '#ll=' + E.lat + ',' + E.lon;
  if (E.clau !== 'avui') { hs += '&d=' + E.clau; }
  if (c) { hs += '&c=' + c.az.toFixed(2) + ',' + c.po.toFixed(2) + ',' + c.di.toFixed(1); }
  history.replaceState(null, '', hs);
}
$('n3-comparteix').addEventListener('click', () => {
  desaURL();
  const b = $('n3-comparteix'), url = location.href;
  const fet = () => { b.textContent = 'Enllaç copiat ✓'; setTimeout(() => { b.textContent = 'Copia l\'enllaç'; }, 2000); };
  if (navigator.share && matchMedia('(max-width: 700px)').matches) { navigator.share({ title: document.title, url }).catch(() => {}); return; }
  if (navigator.clipboard) { navigator.clipboard.writeText(url).then(fet, fet); } else { fet(); }
});
function llegeixURL() {
  const p = {}; location.hash.slice(1).split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } });
  const out = {};
  if (p.ll) { const a = p.ll.split(',').map(Number); if (a.length === 2 && a.every(isFinite)) { out.lat = a[0]; out.lon = a[1]; } }
  if (p.z) { const l = V3.LLOCS.find((x) => x.zona === p.z); if (l) { out.lat = l.lat; out.lon = l.lon; out.nom = l.nom; } }
  if (p.c) { const c = p.c.split(',').map(Number); if (c.length === 3 && c.every(isFinite)) { out.camera = { az: c[0], po: c[1], di: c[2] }; } }
  if (p.d && /^\d{4}-\d\d-\d\d$/.test(p.d)) { out.clau = p.d; }
  if (out.lat != null && !out.nom) {
    const l = V3.LLOCS.find((x) => Math.abs(x.lat - out.lat) < 1e-3 && Math.abs(x.lon - out.lon) < 1e-3); if (l) { out.nom = l.nom; }
  }
  return out;
}

// ---------- Mapa per triar un punt (Leaflet només si cal) ----------
function carregaScript(src) { return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); }); }
let marca = null;
function posaMarca() {
  if (!window.mapaN3) { return; }
  if (marca) { marca.remove(); }
  const d = 7 / 110.574, dl = 7 / (111.32 * Math.cos(E.lat * Math.PI / 180));
  marca = L.layerGroup([
    L.rectangle([[E.lat - d, E.lon - dl], [E.lat + d, E.lon + dl]], { color: '#f97316', weight: 2, fill: false, dashArray: '5 5' }),
    L.circleMarker([E.lat, E.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1 })
  ]).addTo(window.mapaN3);
}
$('n3-mapa-boto').addEventListener('click', () => {
  const caixa = $('n3-mapa'), obert = caixa.hidden;
  caixa.hidden = !obert; $('n3-mapa-peu').hidden = !obert; $('n3-mapa-boto').setAttribute('aria-expanded', obert ? 'true' : 'false');
  if (!obert) { return; }
  if (window.mapaN3) { window.mapaN3.invalidateSize(); return; }
  (window.L ? Promise.resolve() : carregaScript('vendor/leaflet/leaflet.js')).then(() => h.dades()).then((actual) => {
    const m = actual.mapa;
    const mapa = window.mapaN3 = L.map('n3-mapa', { scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 14 });
    L.tileLayer('https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/topografic-gris/MON3857NW/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.icgc.cat/" target="_blank" rel="noopener">ICGC</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(mapa);
    if (m && m.capes && window.capaNeu) { window.capaNeu(m, { opacity: 0.85, className: 'capa-neu', attribution: 'Neu: Sentinel-2 © Copernicus' }).addTo(mapa); }
    mapa.fitBounds(m.limits);
    mapa.on('focus click', () => mapa.scrollWheelZoom.enable());
    mapa.on('click', (e) => { ves(e.latlng.lat, e.latlng.lng, ''); $('n3-escena').scrollIntoView({ behavior: reduit ? 'auto' : 'smooth', block: 'center' }); });
    posaMarca();
  }).catch(() => { caixa.textContent = 'No s\'ha pogut carregar el mapa.'; });
});

// ---------- Inici ----------
llegenda();
if (!h.suporta()) {
  $('n3-carrega').innerHTML = '<span>Aquest navegador no pot mostrar gràfics 3D (WebGL).</span>';
} else {
  const u = llegeixURL();
  if (u.lat != null) { ves(u.lat, u.lon, u.nom, u.camera, u.clau); } else { const l = V3.LLOCS[0]; ves(l.lat, l.lon, l.nom); }
}
window.addEventListener('hashchange', () => {
  const u = llegeixURL();
  if (u.lat != null && (Math.abs(u.lat - E.lat) > 1e-4 || Math.abs(u.lon - E.lon) > 1e-4)) { ves(u.lat, u.lon, u.nom, u.camera, u.clau); }
});
