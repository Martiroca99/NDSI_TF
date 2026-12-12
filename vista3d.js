// Neu en 3D: la neu d'avui (Sentinel-2) posada sobre el relleu, en un bloc de 14 x 14 km al voltant d'un punt.
// Tot al navegador i amb dades del mateix web, sense cap servei extern ni Earth Engine:
//   dades/relleu/index.json + r_FILA_COL.webp   relleu Copernicus GLO-30 (~30 m), altitud = R*256 + G
//   actual.json -> mapa.capes.neu_parts          la mateixa capa de neu (20 m) que tots els mapes d'avui
//   dades/cims.json                              noms i altituds dels cims, © OpenStreetMap (ODbL), scripts/cims_osm.py
// Es carrega només quan algú obre la vista (Punt.obre3d), amb three.js reduït (vendor/three).
// Ús: Vista3D.obre(lat, lon, { nom })
import * as T from './vendor/three/three-vista3d.min.js';

const MESOS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
const MITJA = 7;               // km del centre a la vora (bloc de 14 x 14 km)
const MOBIL = Math.min(screen.width, screen.height) < 700;
const N = MOBIL ? 181 : 257;   // vèrtexs per costat (~78 m o ~55 m)
const TEX = MOBIL ? 1024 : 1536;
const SOL = { az: 315, alt: 45 };  // ombrejat cartogràfic clàssic: llum des del nord-oest
const LANG = (document.documentElement.lang || 'ca').slice(0, 2);
const LLETRES = LANG === 'en' ? { N: 'N', E: 'E', S: 'S', O: 'W' } : { N: 'N', E: 'E', S: 'S', O: 'O' };

const nf = (x) => Number(x).toLocaleString('ca-ES', { maximumFractionDigits: 0 });
const dataCat = (iso) => { const p = String(iso).slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESOS[Number(p[1]) - 1]; };
const json = (u) => fetch(u).then((r) => { if (!r.ok) { throw new Error(r.status); } return r.json(); });
const imatge = (u) => new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ko; im.src = u; });
const mercY = (lat) => { const r = lat * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + r / 2)); };

// Llocs per començar o canviar de vall (un o dos per zona nivoclimàtica, per explorar)
const LLOCS = [
  { nom: 'Sant Maurici i els Encantats', lat: 42.582, lon: 1.000, zona: 'Pallaresa' },
  { nom: "Pica d'Estats", lat: 42.666, lon: 1.398, zona: 'Pallaresa' },
  { nom: "Aigüestortes", lat: 42.573, lon: 0.944, zona: 'Ribagorçana - Vall Fosca' },
  { nom: 'Montarto i la Restanca', lat: 42.660, lon: 0.870, zona: 'Aran - Franja Nord de la Pallaresa' },
  { nom: 'Puigpedrós', lat: 42.480, lon: 1.790, zona: 'Perafita - Puigpedrós' },
  { nom: 'Cadí', lat: 42.290, lon: 1.650, zona: 'Vessant Nord del Cadí - Moixeró' },
  { nom: 'Vall de Núria', lat: 42.397, lon: 2.153, zona: 'Ter - Freser' },
  { nom: 'Pedraforca', lat: 42.239, lon: 1.703, zona: 'Prepirineu' }
];

// =================== RELLEU ===================
let idxRelleu = null;
const peces = {};
function pecaRelleu(k) {
  if (peces[k] !== undefined) { return Promise.resolve(peces[k]); }
  if (idxRelleu.peces.indexOf(k) < 0) { peces[k] = null; return Promise.resolve(null); }
  return imatge('dades/relleu/r_' + k + '.webp').then((im) => {
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
    const d = cx.getImageData(0, 0, c.width, c.height).data, alt = new Int16Array(c.width * c.height);
    for (let i = 0; i < alt.length; i++) { alt[i] = d[i * 4] * 256 + d[i * 4 + 1]; }
    return (peces[k] = { w: c.width, alt });
  }, () => (peces[k] = null));
}
function altPix(x, y) {
  const P = idxRelleu.peca, p = peces[Math.floor(y / P) + '_' + Math.floor(x / P)];
  if (!p) { return NaN; }
  const v = p.alt[(y % P) * p.w + (x % P)];
  return v > 0 ? v : NaN;
}
// Altitud bilineal en coordenades de píxel del relleu
function altBil(x, y) {
  const xa = x - 0.5, ya = y - 0.5, x0 = Math.floor(xa), y0 = Math.floor(ya), fx = xa - x0, fy = ya - y0;
  const a = altPix(x0, y0), b = altPix(x0 + 1, y0), c = altPix(x0, y0 + 1), d = altPix(x0 + 1, y0 + 1);
  if (isNaN(b) || isNaN(c) || isNaN(d)) { return a; }
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

// Graella mètrica N x N centrada al punt: x cap a l'est, y cap al sud (fila 0 = nord)
function graella(lat0, lon0) {
  const kmLat = 110.574, kmLon = 111.32 * Math.cos(lat0 * Math.PI / 180);
  const o = { lat0, lon0, kmLat, kmLon };
  o.nord = lat0 + MITJA / kmLat; o.sud = lat0 - MITJA / kmLat;
  o.oest = lon0 - MITJA / kmLon; o.est = lon0 + MITJA / kmLon;
  o.px = (lon) => (lon - idxRelleu.oest) / idxRelleu.pas_lon;
  o.py = (lat) => (idxRelleu.nord - lat) / idxRelleu.pas_lat;
  return o;
}
function carregaRelleu(g) {
  const P = idxRelleu.peca, cal = {};
  const x0 = Math.floor(g.px(g.oest) / P), x1 = Math.floor(g.px(g.est) / P);
  const y0 = Math.floor(g.py(g.nord) / P), y1 = Math.floor(g.py(g.sud) / P);
  for (let j = y0; j <= y1; j++) { for (let i = x0; i <= x1; i++) { if (i >= 0 && j >= 0) { cal[j + '_' + i] = 1; } } }
  return Promise.all(Object.keys(cal).map(pecaRelleu));
}
function altituds(g) {
  const alt = new Float32Array(N * N);
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < N; j++) {
    const lat = g.nord - (g.nord - g.sud) * j / (N - 1), y = g.py(lat);
    for (let i = 0; i < N; i++) {
      const lon = g.oest + (g.est - g.oest) * i / (N - 1), v = altBil(g.px(lon), y);
      alt[j * N + i] = v;
      if (!isNaN(v)) { if (v < min) { min = v; } if (v > max) { max = v; } }
    }
  }
  if (!isFinite(min)) { return null; }
  // Fora de les peces d'alta muntanya no hi ha relleu: queda pla, a l'altitud més baixa del bloc
  let forats = 0;
  for (let k = 0; k < alt.length; k++) { if (isNaN(alt[k])) { alt[k] = min; forats++; } }
  return { alt, min, max, forats: forats / alt.length };
}

// =================== NEU D'AVUI ===================
// Retalla les peces de la capa de neu (Web Mercator) dins el bloc i les pinta en un llenç de TEX x TEX.
// En 14 km, la diferència entre Mercator i latitud lineal és < 0,5 píxels: es pot dibuixar directe.
function capaNeu(actual, g) {
  const m = actual.mapa, v = '?v=' + encodeURIComponent(m.data);
  const parts = (m.capes.neu_parts && m.capes.neu_parts.length) ? m.capes.neu_parts : [{ fitxer: m.capes.neu, limits: m.limits }];
  return capaImatges(parts.map((p) => ({ url: p.fitxer + v, limits: p.limits })), g, false);
}
// Qualsevol capa de neu en Web Mercator amb els colors del web ({url, limits}); suau = imatge de poca resolució
function capaImatges(parts, g, suau) {
  const tria = parts.filter((p) => { const l = p.limits; return l[0][0] < g.nord && l[1][0] > g.sud && l[0][1] < g.est && l[1][1] > g.oest; });
  const c = document.createElement('canvas'); c.width = c.height = TEX;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingEnabled = !!suau;
  return Promise.all(tria.map((p) => imatge(p.url).then((im) => {
    const l = p.limits, W = im.naturalWidth, H = im.naturalHeight;
    const ym = (lat) => (mercY(l[1][0]) - mercY(lat)) / (mercY(l[1][0]) - mercY(l[0][0])) * H;
    const xm = (lon) => (lon - l[0][1]) / (l[1][1] - l[0][1]) * W;
    const dx0 = (l[0][1] - g.oest) / (g.est - g.oest) * TEX, dx1 = (l[1][1] - g.oest) / (g.est - g.oest) * TEX;
    const sx0 = Math.max(0, xm(g.oest)), sx1 = Math.min(W, xm(g.est)), sy0 = Math.max(0, ym(g.nord)), sy1 = Math.min(H, ym(g.sud));
    if (sx1 <= sx0 || sy1 <= sy0) { return; }
    const tx = (sx) => dx0 + (sx / W) * (dx1 - dx0);
    const lat = (sy) => { const yy = mercY(l[1][0]) - sy / H * (mercY(l[1][0]) - mercY(l[0][0])); return (2 * Math.atan(Math.exp(yy)) - Math.PI / 2) * 180 / Math.PI; };
    const ty = (sy) => (g.nord - lat(sy)) / (g.nord - g.sud) * TEX;
    cx.drawImage(im, sx0, sy0, sx1 - sx0, sy1 - sy0, tx(sx0), ty(sy0), tx(sx1) - tx(sx0), ty(sy1) - ty(sy0));
  }).catch(() => null))).then(() => cx.getImageData(0, 0, TEX, TEX).data);
}
// Superfície de cada classe dins el bloc (km²), amb el mateix criteri de colors que la textura
function superficies(neu) {
  let n = 0, cl = 0, nv = 0;
  for (let k = 0; k < neu.length; k += 4) {
    const r = neu[k], g = neu[k + 1], b = neu[k + 2], a = neu[k + 3];
    if (a > 40) { if (b > r + 40) { if (r < 100) { n++; } else { cl++; } } else if (r > 150 && g > 120 && b < 140) { nv++; } }
  }
  const px = (2 * MITJA) * (2 * MITJA) / (TEX * TEX);
  return { neu: n * px, clapes: cl * px, nuvol: nv * px, total: 4 * MITJA * MITJA };
}

// =================== TEXTURA ===================
// Ombrejat del relleu + color segons la neu. 'real': neu blanca sobre roca i prat; 'mapa': els colors dels mapes del web.
const COL = {
  real: { neu: [246, 249, 255], clapes: null, nuvol: [250, 204, 21] },
  mapa: { neu: [29, 78, 216], clapes: [147, 197, 253], nuvol: [250, 204, 21] }
};
function terra(alt) {
  // De prat (fons de vall) a roca (cims), sense pretendre ser una ortofoto
  const t = Math.max(0, Math.min(1, (alt - 1300) / 1300));
  return [128 + 30 * t, 138 + 6 * t, 104 + 38 * t];
}
function textura(g, rel, neu, mode) {
  const c = document.createElement('canvas'); c.width = c.height = TEX;
  const cx = c.getContext('2d'), out = cx.createImageData(TEX, TEX), d = out.data;
  const az = SOL.az * Math.PI / 180, el = SOL.alt * Math.PI / 180;
  const Lx = Math.sin(az) * Math.cos(el), Ly = Math.cos(az) * Math.cos(el), Lz = Math.sin(el);
  const mx = idxRelleu.pas_lon * 111320 * Math.cos(g.lat0 * Math.PI / 180), my = idxRelleu.pas_lat * 110574;
  const pal = COL[mode], gris = mode === 'mapa';
  const fora = rel.min;
  const A = (x, y) => { const v = altBil(x, y); return isNaN(v) ? fora : v; };
  for (let j = 0; j < TEX; j++) {
    const lat = g.nord - (g.nord - g.sud) * (j + 0.5) / TEX, y = g.py(lat);
    for (let i = 0; i < TEX; i++) {
      const lon = g.oest + (g.est - g.oest) * (i + 0.5) / TEX, x = g.px(lon);
      const a = A(x, y), ae = A(x + 1, y), ao = A(x - 1, y), an = A(x, y - 1), as = A(x, y + 1);
      const gx = (ae - ao) / (2 * mx), gn = (an - as) / (2 * my);   // pendent cap a l'est i cap al nord
      const nl = Math.sqrt(gx * gx + gn * gn + 1);
      let s = (-gx * Lx - gn * Ly + Lz) / nl; if (s < 0) { s = 0; }
      const k = (j * TEX + i) * 4;
      const r = neu[k], gg = neu[k + 1], b = neu[k + 2], al = neu[k + 3];
      let base = gris ? [196, 198, 202] : terra(a), col = base, llum = 0.32 + 0.78 * s;
      if (al > 40) {
        if (b > r + 40) {
          if (r < 100) { col = pal.neu; llum = gris ? 0.55 + 0.5 * s : 0.5 + 0.55 * s; }
          else { col = pal.clapes || [(base[0] + pal.neu[0]) / 2, (base[1] + pal.neu[1]) / 2, (base[2] + pal.neu[2]) / 2]; llum = 0.45 + 0.6 * s; }
        } else if (r > 150 && gg > 120 && b < 140) {
          col = [base[0] * 0.5 + pal.nuvol[0] * 0.5, base[1] * 0.5 + pal.nuvol[1] * 0.5, base[2] * 0.5 + pal.nuvol[2] * 0.5];
        }
      }
      // Ombres de la neu lleugerament blaves, com a la muntanya
      const blau = col === pal.neu && !gris ? (1 - s) * 18 : 0;
      d[k] = Math.min(255, col[0] * llum); d[k + 1] = Math.min(255, col[1] * llum + blau * 0.3); d[k + 2] = Math.min(255, col[2] * llum + blau);
      d[k + 3] = 255;
    }
  }
  cx.putImageData(out, 0, 0);
  return c;
}

// =================== NOMS DELS CIMS ===================
// Cims d'OpenStreetMap (natural=peak amb nom). Se'n mostren pocs: els més alts del bloc, separats entre ells,
// i a cada moment s'amaguen els que queden darrere d'una muntanya o es trepitgen amb un de més alt.
let cimsP = null;
const carregaCims = () => cimsP || (cimsP = json('dades/cims.json').then((d) => d.cims || [], () => []));
const MAX_CIMS = MOBIL ? 8 : 14, SEPARA = MOBIL ? 1.6 : 1.2, ALT_RETOL = MOBIL ? 21 : 24;   // alçada del rètol en px   // km entre cims triats

function triaCims(llista, g, rel) {
  const dins = [];
  llista.forEach((c) => {
    const x = (c[2] - g.lon0) * g.kmLon, z = (g.lat0 - c[1]) * g.kmLat;
    if (Math.abs(x) > MITJA - 0.25 || Math.abs(z) > MITJA - 0.25) { return; }
    // Altitud del relleu: la més alta a ~60 m del node (el node d'OSM no sempre és exactament al cim)
    const i = (x + MITJA) / (2 * MITJA) * (N - 1), j = (z + MITJA) / (2 * MITJA) * (N - 1);
    let dem = -Infinity;
    for (let b = -1; b <= 1; b++) { for (let a = -1; a <= 1; a++) {
      const ii = Math.round(i) + a, jj = Math.round(j) + b;
      if (ii >= 0 && jj >= 0 && ii < N && jj < N) { dem = Math.max(dem, rel.alt[jj * N + ii]); }
    } }
    if (!isFinite(dem) || dem <= rel.min + 1) { return; }   // fora del relleu d'alta muntanya
    // Altitud escrita: la d'OSM si és coherent amb el relleu (±100 m); si no, la del relleu
    const ele = c[3] != null && Math.abs(c[3] - dem) <= 100 ? c[3] : dem;
    dins.push({ nom: c[0], x, z, dem, ele: Math.round(ele) });
  });
  dins.sort((a, b) => b.ele - a.ele);
  const tria = [];
  dins.forEach((c) => {
    if (tria.length >= MAX_CIMS) { return; }
    if (tria.every((t) => Math.hypot(t.x - c.x, t.z - c.z) >= SEPARA)) { tria.push(c); }
  });
  return tria;
}

function retolCim(c) {
  const dpr = 2, fN = 26 * dpr, fA = 22 * dpr, pad = 10 * dpr, punta = 9 * dpr;
  const cv = document.createElement('canvas'), cx = cv.getContext('2d');
  const tN = c.nom, tA = nf(c.ele) + ' m';
  cx.font = '600 ' + fN + 'px system-ui, sans-serif'; const wN = cx.measureText(tN).width;
  cx.font = fA + 'px system-ui, sans-serif'; const wA = cx.measureText(tA).width;
  const gap = 8 * dpr, w = Math.ceil(wN + gap + wA + pad * 2), hc = Math.round(fN * 1.55), h = hc + punta;
  cv.width = w; cv.height = h;
  cx.fillStyle = 'rgba(10,22,40,.80)';
  const r = hc / 2;
  cx.beginPath(); cx.moveTo(r, 0); cx.lineTo(w - r, 0); cx.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); cx.lineTo(w / 2 + punta, hc);
  cx.lineTo(w / 2, h); cx.lineTo(w / 2 - punta, hc); cx.lineTo(r, hc); cx.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); cx.fill();
  cx.textBaseline = 'middle';
  cx.fillStyle = '#fff'; cx.font = '600 ' + fN + 'px system-ui, sans-serif'; cx.fillText(tN, pad, hc / 2 + dpr);
  cx.fillStyle = '#c7d7ee'; cx.font = fA + 'px system-ui, sans-serif'; cx.fillText(tA, pad + wN + gap, hc / 2 + dpr);
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace;
  const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false, opacity: 0 }));
  s.center.set(0.5, 0); s.renderOrder = 11;   // per sobre de les lletres N/E/S/O
  s.userData = { cim: c, vol: 0, ra: w / h };
  return s;
}

function posaCims(v, llista) {
  if (v.cims) { v.scene.remove(v.cims); v.cims.traverse((o) => { if (o.material) { o.material.map.dispose(); o.material.dispose(); } }); }
  v.cims = new T.Group();
  triaCims(llista, v.g, v.rel).forEach((c) => v.cims.add(retolCim(c)));
  v.cims.visible = v.op.cims !== false;
  v.scene.add(v.cims);
  alturesCims(v);
}
function alturesCims(v) {
  if (!v.cims) { return; }
  v.cims.children.forEach((s) => { s.position.set(s.userData.cim.x, s.userData.cim.dem / 1000 * v.op.exag + 0.03, s.userData.cim.z); });
}
// Altura del terreny (km, amb exageració) en un punt del bloc
function terreny(v, x, z) {
  const i = Math.round((x + MITJA) / (2 * MITJA) * (N - 1)), j = Math.round((z + MITJA) / (2 * MITJA) * (N - 1));
  if (i < 0 || j < 0 || i >= N || j >= N) { return -Infinity; }
  return v.rel.alt[j * N + i] / 1000 * v.op.exag;
}
const pC = new T.Vector3();
function actualitzaCims(v) {
  if (!v.cims || !v.cims.visible) { return; }
  const cam = v.camera.position, W = v.el.clientWidth || 1, H = v.el.clientHeight || 1, ocupat = [];
  // Mida fixa en píxels: sense atenuació, l'alçada a la pantalla és escala * P[1][1] * H / 2
  const esc = ALT_RETOL * 2 / (H * v.camera.projectionMatrix.elements[5]);
  v.cims.children.forEach((s) => {   // ja estan ordenats del més alt al més baix
    const p = s.position;
    s.scale.set(esc * s.userData.ra, esc, 1);
    let vol = 1;
    // Amagat si el terreny talla la línia entre la càmera i el cim
    for (let k = 1; k < 48 && vol; k++) {
      const f = k / 48;
      if (f > 0.985) { break; }
      const x = p.x + (cam.x - p.x) * f, y = p.y + (cam.y - p.y) * f, z = p.z + (cam.z - p.z) * f;
      if (terreny(v, x, z) > y + 0.015) { vol = 0; }
    }
    if (vol) {
      // Caixa a la pantalla, per no trepitjar un rètol d'un cim més alt
      pC.copy(p).project(v.camera);
      const hh = ALT_RETOL, ww = ALT_RETOL * s.userData.ra, cxp = (pC.x + 1) * W / 2, cyp = (1 - pC.y) * H / 2;
      const r = { x0: cxp - ww / 2 - 3, x1: cxp + ww / 2 + 3, y0: cyp - hh - 2, y1: cyp + 2 };
      if (pC.z > 1 || r.x0 < 2 || r.x1 > W - 2 || r.y0 < 2 || r.y1 > H) { vol = 0; } else {
        if (ocupat.some((o) => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0)) { vol = 0; } else { ocupat.push(r); }
      }
    }
    s.userData.vol = vol;
    const m = s.material, o = m.opacity + (vol - m.opacity) * 0.2;
    m.opacity = Math.abs(o - vol) < 0.02 ? vol : o;
    s.visible = m.opacity > 0.01;
  });
}

// =================== ESCENA ===================
let V = null;   // estat de la vista oberta

function geometria(rel, exag) {
  // Superfície (N x N) i parets del bloc, en km; y = altitud * exageració
  const S = 2 * MITJA, pos = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2), idx = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      pos[k * 3] = -MITJA + S * i / (N - 1); pos[k * 3 + 1] = rel.alt[k] / 1000 * exag; pos[k * 3 + 2] = -MITJA + S * j / (N - 1);
      uv[k * 2] = i / (N - 1); uv[k * 2 + 1] = 1 - j / (N - 1);
      if (i < N - 1 && j < N - 1) { idx.push(k, k + N, k + 1, k + 1, k + N, k + N + 1); }
    }
  }
  const sup = new T.BufferGeometry();
  sup.setAttribute('position', new T.BufferAttribute(pos, 3)); sup.setAttribute('uv', new T.BufferAttribute(uv, 2)); sup.setIndex(idx);
  // Parets: la vora del relleu baixa fins a una base comuna
  const base = (rel.min - 250) / 1000 * exag, vora = [];
  for (let i = 0; i < N; i++) { vora.push(i); }
  for (let j = 1; j < N; j++) { vora.push(j * N + N - 1); }
  for (let i = N - 2; i >= 0; i--) { vora.push((N - 1) * N + i); }
  for (let j = N - 2; j >= 0; j--) { vora.push(j * N); }
  const pp = [], ii = [];
  vora.forEach((k, n) => { pp.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], pos[k * 3], base, pos[k * 3 + 2]); if (n) { const a = (n - 1) * 2; ii.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } });
  const par = new T.BufferGeometry();
  par.setAttribute('position', new T.Float32BufferAttribute(pp, 3)); par.setIndex(ii);
  return { sup, par };
}

function etiqueta(text, mida) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const cx = c.getContext('2d');
  cx.fillStyle = 'rgba(10,22,40,.78)'; cx.beginPath(); cx.arc(64, 64, 52, 0, Math.PI * 2); cx.fill();
  cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.lineWidth = 5; cx.stroke();
  cx.fillStyle = '#fff'; cx.font = 'bold 64px system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.fillText(text, 64, 68);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
  const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false }));
  s.scale.set(mida, mida, 1); s.renderOrder = 10;
  return s;
}

function construeix(el, g, rel, neu, op) {
  const W = el.clientWidth, H = el.clientHeight;
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MOBIL ? 2 : 1.75));
  renderer.setSize(W, H);
  renderer.setClearColor(0x000000, 0);   // fons transparent: el cel el posa el CSS (.v3d-escena, .n3-escena-caixa)
  el.appendChild(renderer.domElement);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(42, W / H, 0.05, 200);
  const tex = new T.CanvasTexture(textura(g, rel, neu, op.mode));
  tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const geo = geometria(rel, op.exag);
  const mSup = new T.Mesh(geo.sup, new T.MeshBasicMaterial({ map: tex }));
  const mPar = new T.Mesh(geo.par, new T.MeshBasicMaterial({ color: 0x2b3747, side: T.DoubleSide }));
  scene.add(mSup, mPar);

  // El punt triat: agulla taronja (el color del punt als altres mapes)
  const altC = rel.alt[Math.floor(N / 2) * N + Math.floor(N / 2)];
  const agulla = new T.Group();
  const cap = new T.Mesh(new T.ConeGeometry(0.16, 0.5, 20), new T.MeshBasicMaterial({ color: 0xf97316 }));
  cap.rotation.x = Math.PI; cap.position.y = 0.25;
  const pal = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.6, 8), new T.MeshBasicMaterial({ color: 0xffffff }));
  pal.position.y = 0.8;
  const bola = new T.Mesh(new T.ConeGeometry(0.17, 0.01, 20), new T.MeshBasicMaterial({ color: 0xf97316 }));
  bola.position.y = 0.5;
  agulla.add(cap, pal, bola);
  scene.add(agulla);

  // Punts cardinals a les vores del bloc
  const cards = new T.Group(), dist = MITJA + 0.9;
  [['N', 0, -dist], ['S', 0, dist], ['E', dist, 0], ['O', -dist, 0]].forEach((c) => {
    const s = etiqueta(LLETRES[c[0]], MOBIL ? 0.06 : 0.05); s.position.set(c[1], 0, c[2]); s.userData.k = c[0]; cards.add(s);
  });
  scene.add(cards);

  const controls = new T.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 2.5; controls.maxDistance = 60; controls.maxPolarAngle = Math.PI * 0.47;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;

  const v = { el, renderer, scene, camera, controls, tex, mSup, mPar, agulla, cards, g, rel, neu, op, altC, anim: null, viu: true };
  posaAltures(v);
  carregaCims().then((ll) => { if (v.viu) { posaCims(v, ll); } });
  // Vista inicial: des del sud-est, a mitja alçada, mirant el punt (els vessants nord queden a la vista girant)
  miraDes(v, 'S', true);
  const bucle = () => {
    if (!v.viu) { return; }
    requestAnimationFrame(bucle);
    if (v.anim) { v.anim(); }
    controls.update();
    actualitzaCims(v);
    renderer.render(scene, camera);
  };
  bucle();
  v.redimensiona = () => {
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) { return; }
    camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h);
  };
  window.addEventListener('resize', v.redimensiona);
  if (window.ResizeObserver) { v.ro = new ResizeObserver(v.redimensiona); v.ro.observe(el); }
  return v;
}

function destrueix(v) {
  v.viu = false;
  window.removeEventListener('resize', v.redimensiona);
  if (v.ro) { v.ro.disconnect(); }
  v.scene.traverse((o) => { if (o.geometry) { o.geometry.dispose(); } if (o.material) { if (o.material.map) { o.material.map.dispose(); } o.material.dispose(); } });
  v.controls.dispose(); v.renderer.dispose();
  if (v.renderer.forceContextLoss) { v.renderer.forceContextLoss(); }
  v.renderer.domElement.remove();
}

function posaAltures(v) {
  const e = v.op.exag, yC = v.altC / 1000 * e;
  v.agulla.position.set(0, yC, 0);
  const yCards = (v.rel.min - 250) / 1000 * e;
  v.cards.children.forEach((s) => { s.position.y = yCards + 0.2; });
  alturesCims(v);
  v.controls.target.set(0, (v.rel.min - 250 + v.rel.max) / 2000 * e, 0);   // centre del bloc, de la base al cim més alt
}

// Enquadra el bloc sencer (i les lletres dels punts cardinals) tan gran com es pugui i centrat a la pantalla.
// Torna el punt on mira la càmera i la distància.
function enquadra(v, dir) {
  const e = v.op.exag, base = (v.rel.min - 250) / 1000 * e, dalt = v.rel.max / 1000 * e, M = MITJA, L = MITJA + 0.9;
  const punts = [];
  [-M, M].forEach((x) => [-M, M].forEach((z) => [base, dalt].forEach((y) => punts.push(new T.Vector3(x, y, z)))));
  [[0, -L], [0, L], [L, 0], [-L, 0]].forEach((c) => punts.push(new T.Vector3(c[0], base + 0.2, c[1])));
  const cam = v.camera.clone(), q = new T.Vector3(), t = new T.Vector3(0, (base + dalt) / 2, 0);
  const posa = (d) => { cam.position.copy(t).addScaledVector(dir, d); cam.lookAt(t); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); };
  const caixa = () => {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    punts.forEach((p) => { q.copy(p).project(cam); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); });
    return { x0, x1, y0, y1 };
  };
  const cap = (d) => { posa(d); const c = caixa(); return c.x1 - c.x0 <= 1.84 && c.y1 - c.y0 <= 1.56; };
  let d = 30;
  for (let it = 0; it < 3; it++) {
    let lo = 3, hi = 90;
    for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (cap(m)) { hi = m; } else { lo = m; } }
    d = hi; posa(d);
    // Desplaça el punt de mira perquè el bloc quedi centrat (amb una mica més d'aire a dalt, on hi ha el títol)
    const c = caixa(), th = Math.tan(cam.fov * Math.PI / 360) * d;
    const up = new T.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), dreta = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    t.addScaledVector(dreta, (c.x0 + c.x1) / 2 * th * cam.aspect).addScaledVector(up, ((c.y0 + c.y1) / 2 + 0.04) * th);
  }
  return { t, d };
}

// Col·loca la càmera al costat indicat (N: des del nord, per veure els vessants que miren al nord)
function miraDes(v, costat, directe) {
  const ang = { N: Math.PI, E: Math.PI / 2, S: 0, O: -Math.PI / 2 }[costat] + (costat === 'S' ? 0.45 : 0);
  // Tan a prop com es pugui sense tallar el bloc: així no queden grans buits foscos al voltant
  const vert = v.camera.aspect < 1, incl = (vert ? 52 : 33) * Math.PI / 180;
  const dir = new T.Vector3(Math.sin(ang) * Math.cos(incl), Math.sin(incl), Math.cos(ang) * Math.cos(incl));
  const fit = enquadra(v, dir), d = fit.d, r = d * Math.cos(incl), alt = d * Math.sin(incl);
  const ini0 = v.camera.position.clone().sub(v.controls.target);
  v.controls.target.copy(fit.t); v.camera.position.copy(fit.t).add(ini0);
  const t = v.controls.target;
  const desti = new T.Vector3(t.x + dir.x * d, t.y + dir.y * d, t.z + dir.z * d);
  if (directe || matchMedia('(prefers-reduced-motion: reduce)').matches) { v.camera.position.copy(desti); v.anim = null; return; }
  const ini = v.camera.position.clone(), t0 = performance.now(), dur = 900;
  // Gira al voltant del punt (no travessa la muntanya)
  const a0 = Math.atan2(ini.x - t.x, ini.z - t.z), r0 = Math.hypot(ini.x - t.x, ini.z - t.z), h0 = ini.y - t.y;
  let da = ang - a0; while (da > Math.PI) { da -= 2 * Math.PI; } while (da < -Math.PI) { da += 2 * Math.PI; }
  v.anim = () => {
    const f = Math.min(1, (performance.now() - t0) / dur), e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
    const a = a0 + da * e, rr = r0 + (r - r0) * e, h = h0 + (alt - h0) * e;
    v.camera.position.set(t.x + rr * Math.sin(a), t.y + h, t.z + rr * Math.cos(a));
    if (f >= 1) { v.anim = null; }
  };
}

function refesTextura(v, llenc) {
  const nova = new T.CanvasTexture(llenc || textura(v.g, v.rel, v.neu, v.op.mode));
  nova.colorSpace = T.SRGBColorSpace; nova.anisotropy = v.tex.anisotropy;
  v.mSup.material.map = nova; v.mSup.material.needsUpdate = true; v.tex.dispose(); v.tex = nova;
}
function refesGeometria(v) {
  const geo = geometria(v.rel, v.op.exag);
  v.mSup.geometry.dispose(); v.mPar.geometry.dispose();
  v.mSup.geometry = geo.sup; v.mPar.geometry = geo.par;
  const dy = (v.rel.min - 250 + v.rel.max) / 2000 * v.op.exag - v.controls.target.y;
  posaAltures(v); v.camera.position.y += dy;
}

function tanca(perHistoria) {
  if (!V) { return; }
  const v = V; V = null;
  v.viu = false;
  document.removeEventListener('keydown', v.tecla);
  if (v.renderer) { destrueix(v); }
  v.caixa.remove();
  document.documentElement.classList.remove('v3d-obert');
  if (v.tornaFocus && v.tornaFocus.focus) { v.tornaFocus.focus(); }
  if (perHistoria !== true && history.state && history.state.v3d) { history.back(); }
}

function suportaWebGL() {
  try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; }
}

function obre(lat, lon, opcions) {
  opcions = opcions || {};
  if (lat == null) {
    const l = LLOCS.filter((x) => x.zona === opcions.zona)[0] || LLOCS[0];
    lat = l.lat; lon = l.lon; opcions.nom = l.nom;
  }
  const focusPrevi = V ? V.tornaFocus : document.activeElement;
  if (V) { tanca(true); }
  const caixa = document.createElement('div');
  caixa.className = 'v3d'; caixa.setAttribute('role', 'dialog'); caixa.setAttribute('aria-modal', 'true'); caixa.setAttribute('aria-label', 'Neu en 3D');
  caixa.innerHTML =
    '<div class="v3d-cap">' +
      '<div class="v3d-titol"><b>Neu en 3D</b> <span class="v3d-sub" id="v3d-sub">Carregant el relleu i la neu…</span></div>' +
      '<label class="v3d-llocs"><span class="v3d-amaga">Canvia de lloc</span><select id="v3d-lloc"><option value="">Canvia de lloc…</option>' +
        LLOCS.map((l, i) => '<option value="' + i + '">' + l.nom + '</option>').join('') + '</select></label>' +
      '<button type="button" class="v3d-tanca" aria-label="Tanca">✕</button>' +
    '</div>' +
    '<div class="v3d-escena" id="v3d-escena"><div class="v3d-carrega"><span class="v3d-roda" aria-hidden="true"></span><span>Construint el relleu…</span></div></div>' +
    '<div class="v3d-peu">' +
      '<div class="v3d-mira" role="group" aria-label="Mira els vessants orientats a"><span>Mira els vessants orientats a:</span>' +
        '<button type="button" data-c="N">' + LLETRES.N + '</button><button type="button" data-c="E">' + LLETRES.E + '</button>' +
        '<button type="button" data-c="S">' + LLETRES.S + '</button><button type="button" data-c="O">' + LLETRES.O + '</button></div>' +
      '<div class="v3d-opcions">' +
        '<label><input type="checkbox" id="v3d-exag"> <span>Relleu exagerat (×1,5)</span></label>' +
        '<label><input type="checkbox" id="v3d-mode"> <span>Colors del mapa</span></label>' +
        '<label><input type="checkbox" id="v3d-cims" checked> <span>Noms dels cims</span></label>' +
      '</div>' +
      '<div class="v3d-llegenda" id="v3d-llegenda"></div>' +
      '<p class="v3d-nota"><a class="v3d-pagina" id="v3d-pagina" href="neu3d.html">Obre-ho a la pàgina 3D: compara amb les setmanes anteriors →</a></p>' +
      '<p class="v3d-nota" id="v3d-nota">Arrossega per girar, pessiga o fes servir la roda per apropar-te. Bloc de 14 × 14 km.</p>' +
      '<p class="v3d-nota v3d-font">Relleu: Copernicus GLO-30 (~30 m). Neu: la mateixa capa de Sentinel-2 (20 m) que els mapes d\'avui. Noms dels cims: © OpenStreetMap (ODbL).</p>' +
    '</div>';
  document.body.appendChild(caixa);
  document.documentElement.classList.add('v3d-obert');
  const v0 = { caixa, viu: true, tornaFocus: focusPrevi };
  V = v0;
  v0.tecla = (e) => { if (e.key === 'Escape') { tanca(); } };
  document.addEventListener('keydown', v0.tecla);
  caixa.querySelector('.v3d-tanca').addEventListener('click', () => tanca());
  caixa.querySelector('#v3d-pagina').href = new URL('neu3d.html', location.href).href + '#ll=' + lat.toFixed(4) + ',' + lon.toFixed(4);
  caixa.querySelector('#v3d-lloc').addEventListener('change', (e) => {
    const l = LLOCS[Number(e.target.value)]; if (l) { obre(l.lat, l.lon, { nom: l.nom }); }
  });
  caixa.querySelector('.v3d-tanca').focus();
  // El botó «enrere» del mòbil tanca la vista en lloc de sortir de la pàgina
  try { if (!(history.state && history.state.v3d)) { history.pushState({ v3d: 1 }, ''); } } catch (e) {}

  const sub = caixa.querySelector('#v3d-sub'), escena = caixa.querySelector('#v3d-escena');
  const error = (t) => { if (V !== v0) { return; } escena.innerHTML = '<div class="v3d-carrega"><span>' + t + '</span></div>'; sub.textContent = ''; };
  if (!suportaWebGL()) { error('Aquest navegador no pot mostrar gràfics 3D (WebGL).'); return; }

  Promise.all([json('dades/actual.json'), json('dades/relleu/index.json')]).then(([actual, idx]) => {
    idxRelleu = idx;
    const g = graella(lat, lon);
    return Promise.all([carregaRelleu(g), capaNeu(actual, g)]).then(([, neu]) => {
      if (V !== v0) { return; }
      const rel = altituds(g);
      if (!rel || rel.max - rel.min < 150) { error('Aquí no hi ha relleu d\'alta muntanya per mostrar en 3D.'); return; }
      const data = actual.mapa ? actual.mapa.data : actual.data;
      const op = { exag: 1, mode: 'real', cims: true };
      escena.innerHTML = '';
      // Deixa pintar el missatge abans del càlcul de la textura (~0,2 s)
      requestAnimationFrame(() => setTimeout(() => {
        if (V !== v0) { return; }
        const v = construeix(escena, g, rel, neu, op);
        Object.assign(v, v0); V = v;
        const altP = Math.round(rel.alt[Math.floor(N / 2) * N + Math.floor(N / 2)]);
        sub.textContent = (opcions.nom ? opcions.nom + ' · ' : '') + nf(altP) + ' m · Sentinel-2, ' + dataCat(data);
        llegenda(caixa, op.mode);
        caixa.querySelectorAll('.v3d-mira button').forEach((b) => b.addEventListener('click', () => miraDes(v, b.dataset.c)));
        caixa.querySelector('#v3d-exag').addEventListener('change', (e) => { op.exag = e.target.checked ? 1.5 : 1; refesGeometria(v); });
        caixa.querySelector('#v3d-cims').addEventListener('change', (e) => { op.cims = e.target.checked; if (v.cims) { v.cims.visible = op.cims; } });
        caixa.querySelector('#v3d-mode').addEventListener('change', (e) => { op.mode = e.target.checked ? 'mapa' : 'real'; refesTextura(v); llegenda(caixa, op.mode); });
        if (rel.forats > 0.15) {
          caixa.querySelector('#v3d-nota').insertAdjacentHTML('beforeend', ' <span>Les zones planes de la vora queden fora del relleu d\'alta muntanya que fem servir.</span>');
        }
      }, 30));
    });
  }).catch(() => error('No s\'ha pogut carregar el relleu o la neu. Torna-ho a provar.'));
}

function llegenda(caixa, mode) {
  const q = (c) => '<i style="background:' + c + '"></i>';
  caixa.querySelector('#v3d-llegenda').innerHTML = mode === 'mapa'
    ? '<span>' + q('#1d4ed8') + 'Neu</span><span>' + q('#93c5fd') + 'Clapes de neu</span><span>' + q('#fcd34d') + 'Núvol: avui no es veu</span><span>' + q('#c4c6ca') + 'Sense neu</span>'
    : '<span>' + q('#f6f9ff') + 'Neu</span><span>' + q('#c7cfd4') + 'Clapes de neu</span><span>' + q('#c9b85a') + 'Núvol: avui no es veu</span><span>' + q('#8a9a6c') + 'Sense neu</span>';
}

// =================== VISTA DINS D'UNA PÀGINA (neu3d.html) ===================
// const h = Vista3D.munta(element); await h.lloc(lat, lon); await h.capa('2026-11-29', [{url, limits}], true); h.mostra('2026-11-29')
function munta(el) {
  let dades = null;
  const h = { v: null, g: null, rel: null, actual: null, exag: 1, mode: 'real', cims: true, clau: 'avui', cau: {}, llencs: {}, torn: 0 };
  h.dades = () => dades || (dades = Promise.all([json('dades/actual.json'), json('dades/relleu/index.json')]).then(([a, i]) => { h.actual = a; idxRelleu = i; return a; }));
  h.suporta = suportaWebGL;
  h.lloc = (lat, lon) => {
    const torn = ++h.torn;
    return h.dades().then(() => {
      const g = graella(lat, lon);
      return Promise.all([carregaRelleu(g), capaNeu(h.actual, g)]).then(([, neu]) => {
        if (torn !== h.torn) { return null; }
        const rel = altituds(g);
        if (!rel || rel.max - rel.min < 150) { throw new Error('pla'); }
        if (h.v) { destrueix(h.v); }
        h.g = g; h.rel = rel; h.cau = { avui: neu }; h.llencs = {}; h.clau = 'avui';
        h.v = construeix(el, g, rel, neu, { exag: h.exag, mode: h.mode, cims: h.cims });
        return { alt: rel.alt[Math.floor(N / 2) * N + Math.floor(N / 2)], data: h.actual.mapa ? h.actual.mapa.data : h.actual.data };
      });
    });
  };
  // Capa d'una altra data (per al lloc actual); es desa per no tornar-la a calcular
  h.capa = (clau, parts, suau) => {
    if (h.cau[clau]) { return Promise.resolve(h.cau[clau]); }
    const g = h.g;
    return capaImatges(parts, g, suau).then((d) => { if (g === h.g) { h.cau[clau] = d; } return d; });
  };
  h.superficies = (clau) => (h.cau[clau] ? superficies(h.cau[clau]) : null);
  h.mostra = (clau) => {
    if (!h.v || !h.cau[clau]) { return; }
    h.clau = clau; h.v.neu = h.cau[clau];
    const k = clau + '|' + h.mode;
    if (!h.llencs[k]) {
      h.llencs[k] = textura(h.g, h.rel, h.cau[clau], h.mode);
      // Només uns quants llenços a la memòria (cada un ocupa uns quants MB)
      const ks = Object.keys(h.llencs); if (ks.length > (MOBIL ? 6 : 5)) { delete h.llencs[ks[0]]; }
    }
    refesTextura(h.v, h.llencs[k]);
  };
  h.mira = (c) => { if (h.v) { h.v.controls.autoRotate = false; miraDes(h.v, c); } };
  h.posaExag = (x) => { h.exag = x; if (h.v) { h.v.op.exag = x; refesGeometria(h.v); } };
  h.posaMode = (m) => { h.mode = m; if (h.v) { h.v.op.mode = m; h.mostra(h.clau); } };
  h.posaCims = (on) => { h.cims = !!on; if (h.v) { h.v.op.cims = h.cims; if (h.v.cims) { h.v.cims.visible = h.cims; } } };
  h.gira = (on) => { if (h.v) { h.v.controls.autoRotate = !!on; h.v.controls.autoRotateSpeed = 0.7; } };
  h.camera = () => (h.v ? { az: h.v.controls.getAzimuthalAngle(), po: h.v.controls.getPolarAngle(), di: h.v.controls.getDistance() } : null);
  h.posaCamera = (c) => {
    if (!h.v || !c) { return; }
    const t = h.v.controls.target, di = Math.max(2.5, Math.min(60, c.di)), po = Math.max(0.05, Math.min(Math.PI * 0.47, c.po));
    h.v.camera.position.set(t.x + di * Math.sin(po) * Math.sin(c.az), t.y + di * Math.cos(po), t.z + di * Math.sin(po) * Math.cos(c.az));
    h.v.anim = null; h.v.controls.update();
  };
  h.enCanvi = (fn) => { if (h.v) { h.v.controls.addEventListener('end', fn); } };
  return h;
}

// Botó «enrere» del mòbil: el navegador ja ha tret l'entrada de l'historial
window.addEventListener('popstate', () => { if (V && !(history.state && history.state.v3d)) { tanca(true); } });

window.Vista3D = { obre, tanca, munta, LLOCS, LLETRES };
window.dispatchEvent(new Event('vista3d-llesta'));
