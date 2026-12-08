#!/usr/bin/env python3
"""
Clima i tendències de la neu (pàgina clima.html).

Per a cada temporada (1 d'octubre - 31 de juliol; els gràfics en mostren de l'1 de novembre a l'1 de juny)
calcula, per zona nivoclimàtica i per a tota l'àrea (per sobre dels 1.000 m):

  * MODIS (Terra + Aqua, MOD10A1/MYD10A1 v6.1, 500 m, des del 2000): % de superfície nevada cada dia,
    total i per orientació (N, E, S, O), i albedo de la neu.
  * ERA5-Land (ECMWF, ~9 km, diari): equivalent en aigua de la neu (SWE), neu caiguda, fusió i temperatura a 2 m.
  * XEMA (Servei Meteorològic de Catalunya, dades obertes): isoterma de 0 °C diària, a partir de la
    temperatura mitjana de les estacions del Pirineu per sobre dels 900 m.

Desa:
  dades/clima/temporada_AAAA.json  -> sèries diàries d'una temporada (AAAA = any d'inici)
  dades/clima/resum.json           -> indicadors de cada temporada, climatologia diària i àrees

Ús:
  python scripts/clima_neu.py --temporada 2024     # calcula (o recalcula) una temporada
  python scripts/clima_neu.py --resum              # només refà resum.json a partir dels fitxers de temporada
Una temporada acabada ja calculada no es torna a calcular (si no és que es passa --forca).
"""
import argparse
import datetime as dt
import glob
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

import ee

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from actualitza_neu import inicia_ee, capes, amb_reintents, ARREL, NOMS_ORIENT, desa, llegeix  # noqa: E402

VERSIO = 1                      # si canvia el càlcul, puja-la i es recalcularan totes les temporades
DIR = os.path.join(ARREL, 'dades', 'clima')
F_RESUM = os.path.join(DIR, 'resum.json')
ZONA_TOTA = "Tota l'àrea"

INICI = (10, 1)                 # les sèries van de l'1 d'octubre…
FI = (7, 31)                    # …al 31 de juliol, perquè la fusió de les zones altes hi càpiga
COTA_BASE = 1000                # només terreny per sobre d'aquesta cota (com la pàgina principal)

MOD = 'MODIS/061/MOD10A1'
MYD = 'MODIS/061/MYD10A1'
NDSI_MODIS = 40                 # NDSI_Snow_Cover >= 40 (NDSI 0,4) -> neu
NDSI_ALBEDO = 70                # l'albedo només es fa amb píxels ben coberts (NDSI >= 0,7): treu bosc i neu a clapes
MIN_CLAR = 0.5                  # fracció mínima sense núvols perquè un dia compti (si no, s'interpola)
SRTM = 'CGIAR/SRTM90_V4'
ERA5 = 'ECMWF/ERA5_LAND/DAILY_AGGR'

XEMA = 'https://analisi.transparenciacatalunya.cat/resource/'
XEMA_DADES = XEMA + 'nzvn-apee.json'
XEMA_EST = XEMA + 'yqwd-vj5e.json'
XEMA_TEMP = '32'
XEMA_ALT_MIN = 900


# =====================================================================
# Utilitats de dates
# =====================================================================
def limits(any_ini):
    return dt.date(any_ini, *INICI), dt.date(any_ini + 1, *FI)


def dies_temporada(any_ini, fins=None):
    ini, fi = limits(any_ini)
    if fins:
        fi = min(fi, fins)
    n = (fi - ini).days + 1
    return [(ini + dt.timedelta(days=i)).isoformat() for i in range(max(n, 0))]


def trams(dies, mida):
    for i in range(0, len(dies), mida):
        yield dies[i:i + mida]


# =====================================================================
# MODIS: superfície nevada i albedo
# =====================================================================
def capes_modis(c):
    proj = ee.Image(ee.ImageCollection(MOD).first()).select('NDSI_Snow_Cover').projection()
    dem = (ee.Image(SRTM).select('elevation')
           .reduceResolution(ee.Reducer.mean(), maxPixels=1024).reproject(proj))
    pendent = ee.Terrain.slope(dem)
    aspecte = ee.Terrain.aspect(dem)
    orient = (ee.Image(0)
              .where(aspecte.gte(315).Or(aspecte.lt(45)), 1)
              .where(aspecte.gte(45).And(aspecte.lt(135)), 2)
              .where(aspecte.gte(135).And(aspecte.lt(225)), 3)
              .where(aspecte.gte(225).And(aspecte.lt(315)), 4)
              .where(pendent.lt(5), 0).int())
    zona = ee.Image().paint(c['zones_id'], 'zona_id').unmask(0).int().reproject(proj)
    dins = dem.gt(COTA_BASE).And(zona.gt(0))
    clau = zona.multiply(10).add(orient).rename('clau').reproject(proj)
    return dict(proj=proj, clau=clau, dins=dins, area=ee.Image.pixelArea().divide(10000))


def prep_modis(img):
    ndsi = img.select('NDSI_Snow_Cover')
    valid = ndsi.lte(100)
    neu = ndsi.gte(NDSI_MODIS).And(valid)
    alb = img.select('Snow_Albedo_Daily_Tile')
    alb = alb.updateMask(alb.gte(1).And(alb.lte(100)).And(ndsi.gte(NDSI_ALBEDO)).And(valid))   # només neu ben coberta
    return ee.Image.cat([neu.unmask(0).rename('neu'), valid.unmask(0).rename('clar'),
                         alb.rename('alb')]).toFloat()


def modis_tram(c, m, dies):
    """{data: [[clau, neu_ha, clar_ha, tot_ha, alb*ha, alb_ha], ...]} per a una llista de dies.
    Tots els dies van en una sola imatge (5 bandes per dia) i una sola agregació, per no superar
    el límit d'agregacions simultànies d'Earth Engine."""
    terra = ee.ImageCollection(MOD)
    aqua = ee.ImageCollection(MYD)
    buit = ee.Image.cat([ee.Image(0).rename('neu'), ee.Image(0).rename('clar'),
                         ee.Image(0).selfMask().rename('alb')]).toFloat()
    area = m['area']

    def dia(d):
        d0 = ee.Date(d)
        d1 = d0.advance(1, 'day')
        col = (terra.filterDate(d0, d1).merge(aqua.filterDate(d0, d1)).map(prep_modis)
               .merge(ee.ImageCollection([buit])))
        nc = col.select(['neu', 'clar']).max()
        alb = col.select('alb').mean()
        return ee.Image.cat([
            nc.select('neu').multiply(area), nc.select('clar').multiply(area), area,
            alb.multiply(area).unmask(0), alb.mask().gt(0).multiply(area).unmask(0)]).toFloat()

    n = len(dies)
    pila = ee.ImageCollection(ee.List(dies).map(dia)).toBands().addBands(m['clau']).updateMask(m['dins'])
    res = pila.reduceRegion(reducer=ee.Reducer.sum().repeat(5 * n).group(groupField=5 * n, groupName='clau'),
                            geometry=c['geom'], crs=m['proj'], maxPixels=1e10, tileScale=4)
    t0 = time.time()
    grups = amb_reintents(lambda: res.get('groups').getInfo(), 'MODIS %s - %s' % (dies[0], dies[-1]), intents=5)
    print('  MODIS %s - %s: %.0f s' % (dies[0], dies[-1], time.time() - t0))
    sortida = {d: [] for d in dies}
    for g in grups or []:
        cl = int(round(g['clau']))
        for i, d in enumerate(dies):
            sortida[d].append([cl] + g['sum'][5 * i:5 * i + 5])
    return sortida


def agrega_modis(diari, dies, noms_zones):
    """De les sumes per (zona, orientació) a % nevat per zona i orientació, i albedo per zona."""
    zones = {}
    totes = [ZONA_TOTA] + noms_zones
    for nom in totes:
        zones[nom] = {k: [] for k in ['total', 'N', 'E', 'S', 'O', 'albedo']}
    clar_tota = []
    arees = {nom: {} for nom in totes}
    for d in dies:
        files = diari.get(d) or []
        for zi, nom in enumerate(totes):
            sel = [f for f in files if zi == 0 or f[0] // 10 == zi]
            for o, clau in enumerate(['total', 'N', 'E', 'S', 'O']):
                ff = sel if o == 0 else [f for f in sel if f[0] % 10 == o]
                neu = sum(f[1] for f in ff); clar = sum(f[2] for f in ff); tot = sum(f[3] for f in ff)
                if tot > 0:
                    arees[nom][clau] = max(arees[nom].get(clau, 0), tot)
                ok = tot > 0 and clar / tot >= MIN_CLAR and clar > 0
                zones[nom][clau].append(100 * neu / clar if ok else None)
                if o == 0 and zi == 0:
                    clar_tota.append(round(100 * clar / tot) if tot > 0 else None)
            a = sum(f[4] for f in sel); n = sum(f[5] for f in sel)
            zones[nom]['albedo'].append(a / n if n >= 100 else None)
    for nom in totes:
        for k, v in zones[nom].items():
            zones[nom][k] = [None if x is None else round(x, 1) for x in suavitza(omple(v), 2 if k != 'albedo' else 3)]
    arees = {nom: {k: round(v / 100, 1) for k, v in a.items()} for nom, a in arees.items()}   # ha -> km²
    return zones, clar_tota, arees


def omple(v):
    """Interpola linealment els buits (dies ennuvolats); als extrems allarga el valor més proper."""
    idx = [i for i, x in enumerate(v) if x is not None]
    if not idx:
        return list(v)
    out = list(v)
    for i in range(len(v)):
        if out[i] is not None:
            continue
        ant = max((j for j in idx if j < i), default=None)
        seg = min((j for j in idx if j > i), default=None)
        if ant is None:
            out[i] = v[seg]
        elif seg is None:
            out[i] = v[ant]
        else:
            out[i] = v[ant] + (v[seg] - v[ant]) * (i - ant) / (seg - ant)
    return out


def suavitza(v, sigma):
    """Mitjana mòbil gaussiana (σ en dies) perquè les corbes siguin suaus."""
    if sigma <= 0:
        return v
    r = int(math.ceil(2.5 * sigma))
    pes = [math.exp(-0.5 * (k / sigma) ** 2) for k in range(-r, r + 1)]
    out = []
    for i in range(len(v)):
        s = w = 0.0
        for k in range(-r, r + 1):
            j = i + k
            if 0 <= j < len(v) and v[j] is not None:
                s += pes[k + r] * v[j]; w += pes[k + r]
        out.append(s / w if w else None)
    return out


# =====================================================================
# ERA5-Land: SWE, neu caiguda, fusió i temperatura
# =====================================================================
def era5_tram(c, dies):
    """Mitjana per zona (i de tota l'àrea) de cada dia: [{'d', 'z', 'swe', 'neu', 'fusio', 't'}, ...].
    Igual que amb MODIS, tots els dies van en una sola imatge i una agregació per consulta."""
    alt = ee.Image(SRTM).select('elevation').gt(COTA_BASE)
    zona = ee.Image().paint(c['zones_id'], 'zona_id').unmask(0).int().rename('zona')
    d0 = ee.Date(dies[0]); d1 = ee.Date(dies[-1]).advance(1, 'day')
    bandes = ['snow_depth_water_equivalent', 'snowfall_sum', 'snowmelt_sum', 'temperature_2m']
    col = ee.ImageCollection(ERA5).filterDate(d0, d1).select(bandes, ['swe', 'neu', 'fusio', 't'])

    def neteja(img):
        swe = img.select('swe')
        return img.addBands(swe.updateMask(swe.lt(9)), overwrite=True)     # 10 m = glacera a ERA5
    col = col.map(neteja)
    dates = amb_reintents(lambda: col.aggregate_array('system:time_start')
                          .map(lambda t: ee.Date(t).format('YYYY-MM-dd')).getInfo(), 'dates ERA5')
    if not dates:
        return []
    n = len(dates)
    pila = col.toBands().updateMask(alt).updateMask(zona.gt(0))
    t0 = time.time()
    per_zona = amb_reintents(lambda: pila.addBands(zona).reduceRegion(
        reducer=ee.Reducer.mean().repeat(4 * n).group(groupField=4 * n, groupName='z'),
        geometry=c['geom'], scale=1000, crs='EPSG:25831', maxPixels=1e10, tileScale=4).get('groups').getInfo(),
        'ERA5 per zona %s - %s' % (dies[0], dies[-1]), intents=5)
    total = amb_reintents(lambda: pila.reduceRegion(
        reducer=ee.Reducer.mean(), geometry=c['geom'], scale=1000, crs='EPSG:25831',
        maxPixels=1e10, tileScale=4).getInfo(), 'ERA5 tota l\'àrea %s - %s' % (dies[0], dies[-1]), intents=5)
    print('  ERA5 %s - %s: %.0f s' % (dies[0], dies[-1], time.time() - t0))
    noms = ['swe', 'neu', 'fusio', 't']
    files = []
    for g in per_zona or []:
        for i, d in enumerate(dates):
            r = {'d': d, 'z': int(round(g['z']))}
            r.update({k: g['mean'][4 * i + j] for j, k in enumerate(noms)})
            files.append(r)
    for d in dates:                     # toBands anomena les bandes "<id de la imatge>_<banda>" (id = AAAAMMDD)
        r = {'d': d, 'z': 0}
        r.update({k: total.get(d.replace('-', '') + '_' + k) for k in noms})
        files.append(r)
    return files


def agrega_era5(files, dies, noms_zones):
    totes = [ZONA_TOTA] + noms_zones
    per = {(r['d'], int(r['z'])): r for r in files}
    sortida = {}
    for zi, nom in enumerate(totes):
        s = {'swe': [], 'neu': [], 'fusio': [], 't': []}
        for d in dies:
            r = per.get((d, zi)) or {}
            s['swe'].append(None if r.get('swe') is None else round(r['swe'] * 1000))
            s['neu'].append(None if r.get('neu') is None else round(r['neu'] * 1000, 1))
            s['fusio'].append(None if r.get('fusio') is None else round(r['fusio'] * 1000, 1))
            s['t'].append(None if r.get('t') is None else round(r['t'] - 273.15, 1))
        sortida[nom] = s
    return sortida


# =====================================================================
# XEMA: isoterma de 0 °C
# =====================================================================
def socrata(url, params):
    q = urllib.parse.urlencode(params)
    req = urllib.request.Request(url + '?' + q, headers={'User-Agent': 'nivomarti-clima', 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read().decode('utf-8'))


def estacions_xema():
    est = {}
    for e in socrata(XEMA_EST, {'$limit': 2000}):
        try:
            alt = float(e.get('altitud'))
        except (TypeError, ValueError):
            continue
        lat = e.get('latitud'); lon = e.get('longitud')
        try:
            lat = float(lat); lon = float(lon)
        except (TypeError, ValueError):
            lat = lon = None
        if alt < XEMA_ALT_MIN:
            continue
        if lat is not None and (lat < 42.1 or lon < 0.6 or lon > 3.2):     # només el Pirineu i el Prepirineu
            continue
        est[e['codi_estacio']] = {'nom': e.get('nom_estacio', ''), 'alt': alt}
    return est


def isoterma(any_ini, dies):
    est = estacions_xema()
    if len(est) < 5:
        raise RuntimeError('poques estacions XEMA (%d)' % len(est))
    llista = '(' + ','.join("'%s'" % k for k in sorted(est)) + ')'
    temps = {}
    for tram in trams(dies, 160):    # dos trams per temporada (cada consulta tarda ~1 min)
        ini = tram[0] + 'T00:00:00'
        fi = (dt.date.fromisoformat(tram[-1]) + dt.timedelta(days=1)).isoformat() + 'T00:00:00'
        files = socrata(XEMA_DADES, {
            '$select': 'codi_estacio, date_trunc_ymd(data_lectura) as dia, avg(valor_lectura) as t, count(valor_lectura) as n',
            '$where': "codi_variable='%s' AND codi_estacio in %s AND data_lectura >= '%s' AND data_lectura < '%s'"
                      % (XEMA_TEMP, llista, ini, fi),
            '$group': 'codi_estacio, dia', '$limit': 50000})
        for f in files:
            if int(float(f.get('n') or 0)) < 24:          # dia incomplet (menys de mig dia de lectures)
                continue
            temps.setdefault(f['dia'][:10], []).append((est[f['codi_estacio']]['alt'], float(f['t'])))
    iso, n = [], []
    for d in dies:
        p = temps.get(d) or []
        n.append(len(p))
        if len(p) < 5 or max(a for a, _ in p) - min(a for a, _ in p) < 800:
            iso.append(None); continue
        ma = sum(a for a, _ in p) / len(p); mt = sum(t for _, t in p) / len(p)
        sxx = sum((a - ma) ** 2 for a, _ in p)
        b = sum((a - ma) * (t - mt) for a, t in p) / sxx          # °C per metre
        if b >= -0.002:                                          # inversió o gradient massa feble: no fiable
            iso.append(None); continue
        z0 = ma - mt / b
        iso.append(round(z0) if 0 <= z0 <= 4800 else None)
    usades = sorted({k for k in est}, key=lambda k: est[k]['alt'])
    return {'isoterma': iso, 'n': n,
            'estacions': [[k, est[k]['nom'], round(est[k]['alt'])] for k in usades]}


# =====================================================================
# Una temporada
# =====================================================================
def fitxer_temporada(any_ini):
    return os.path.join(DIR, 'temporada_%d.json' % any_ini)


def cal_calcular(any_ini, forca=False):
    vell = llegeix(fitxer_temporada(any_ini), None)
    if limits(any_ini)[0] >= dt.date.today():
        return False
    if (vell and not vell.get('exemple') and vell.get('complet') and vell.get('versio') == VERSIO
            and vell.get('xema') and not forca):
        print('Temporada %d-%d ja calculada.' % (any_ini, any_ini + 1))
        return False
    return True


def calcula_temporada(any_ini, c, m):
    vell = llegeix(fitxer_temporada(any_ini), None)
    avui = dt.date.today()
    complet = avui > limits(any_ini)[1] + dt.timedelta(days=10)
    dies = dies_temporada(any_ini, avui - dt.timedelta(days=1))
    print('== Temporada %d-%d (%s - %s) ==' % (any_ini, any_ini + 1, dies[0], dies[-1]))

    diari = {}
    for tram in trams(dies, 31):
        diari.update(modis_tram(c, m, tram))
    while dies and not any(f[2] > 0 for f in diari.get(dies[-1]) or []):     # últims dies encara sense imatge
        dies.pop()
    if not dies:
        print('  Encara no hi ha imatges MODIS.')
        return False
    modis, clar, arees = agrega_modis(diari, dies, c['noms_zones'])

    era = []
    for tram in trams(dies, 46):
        era += era5_tram(c, tram)
    era5 = agrega_era5(era, dies, c['noms_zones'])

    xema = None
    try:
        xema = isoterma(any_ini, dies)
        print('  XEMA: %d dies amb isoterma' % sum(1 for x in xema['isoterma'] if x is not None))
    except Exception as e:     # la isoterma és opcional: es tornarà a provar a la propera execució
        print('  XEMA no disponible: %s' % e)
        if vell and vell.get('xema') and not vell.get('exemple'):
            xema = vell['xema']

    desa(fitxer_temporada(any_ini), {
        'temporada': any_ini, 'inici': dies[0], 'versio': VERSIO, 'complet': complet,
        'actualitzat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'zones': [ZONA_TOTA] + c['noms_zones'], 'arees_km2': arees,
        'modis': {'clar': clar, 'zones': modis},
        'era5': era5, 'xema': xema,
    })
    print('  Desat %s' % os.path.relpath(fitxer_temporada(any_ini), ARREL))
    return True


# =====================================================================
# Resum: indicadors per temporada i climatologia
# =====================================================================
def data_de(inici, i):
    return (dt.date.fromisoformat(inici) + dt.timedelta(days=i)).isoformat()


def indicadors(t, nom):
    ini = t['inici']; any_ini = t['temporada']
    mz = t['modis']['zones'].get(nom) or {}
    ez = (t.get('era5') or {}).get(nom) or {}
    area = (t.get('arees_km2') or {}).get(nom, {}).get('total')
    pct = mz.get('total') or []
    r = {}
    v = [x for x in pct if x is not None]
    if v and area:
        mx = max(v); imx = pct.index(mx)
        r['sup_max_km2'] = round(mx * area / 100)
        r['data_max'] = data_de(ini, imx)
        r['dies_neu'] = round(sum(v) / 100)                       # dies de neu mitjans d'un punt de la zona
        # dies amb més de la meitat del terreny nevat
        r['dies_50'] = sum(1 for x in v if x >= 50)
        if mx >= 5:
            mig = mx / 2
            r['inici'] = data_de(ini, next(i for i, x in enumerate(pct) if x is not None and x >= mig))
            ult = max(i for i, x in enumerate(pct) if x is not None and x >= mig)
            if ult < len(pct) - 1:
                r['fusio'] = data_de(ini, ult + 1)
            i80 = max((i for i, x in enumerate(pct) if x is not None and x >= 0.8 * mx), default=None)
            i20 = max((i for i, x in enumerate(pct) if x is not None and x >= 0.2 * mx), default=None)
            if i80 is not None and i20 is not None and i20 > i80 and i20 < len(pct) - 1:
                r['vel_fusio_km2_dia'] = round((0.6 * mx * area / 100) / (i20 - i80), 1)
    alb = [x for i, x in enumerate(mz.get('albedo') or []) if x is not None and data_de(ini, i)[5:7] in ('03', '04')]
    if len(alb) >= 20:
        r['albedo_primavera'] = round(sum(alb) / len(alb), 1)
    swe = ez.get('swe') or []
    vs = [x for x in swe if x is not None]
    if vs:
        mx = max(vs); imx = swe.index(mx)
        r['swe_max_mm'] = mx
        r['data_swe_max'] = data_de(ini, imx)
        if area:
            r['swe_max_hm3'] = round(mx * area / 1000)
        if mx >= 10:
            fi = next((i for i in range(imx, len(swe)) if swe[i] is not None and swe[i] < 0.1 * mx), None)
            if fi is not None and fi > imx:
                r['fi_neu_swe'] = data_de(ini, fi)
                r['fusio_mm_dia'] = round((mx - swe[fi]) / (fi - imx), 1)
    neu = [x for x in ez.get('neu') or [] if x is not None]
    if neu:
        r['neu_caiguda_mm'] = round(sum(neu))
    tt = [x for i, x in enumerate(ez.get('t') or []) if x is not None and data_de(ini, i)[5:7] in ('12', '01', '02')]
    if len(tt) >= 60:
        r['t_hivern'] = round(sum(tt) / len(tt), 2)
    if nom == ZONA_TOTA and t.get('xema'):
        iso = [x for i, x in enumerate(t['xema']['isoterma']) if x is not None and data_de(ini, i)[5:7] in ('12', '01', '02', '03')]
        if len(iso) >= 40:
            r['isoterma_hivern'] = round(sum(iso) / len(iso))
    r['complet'] = bool(t.get('complet'))
    return r


def percentil(v, p):
    v = sorted(v)
    k = (len(v) - 1) * p
    f = int(math.floor(k)); c = min(f + 1, len(v) - 1)
    return v[f] + (v[c] - v[f]) * (k - f)


def fes_resum():
    temporades = {}
    for f in sorted(glob.glob(os.path.join(DIR, 'temporada_*.json'))):
        t = llegeix(f, None)
        if t:
            temporades[t['temporada']] = t
    if not temporades:
        return
    exemple = any(t.get('exemple') for t in temporades.values())
    darrera = temporades[max(temporades)]
    zones = darrera['zones']
    # Climatologia: per dia de temporada (1 oct. = 0; el 29 de febrer s'omet), només temporades completes
    clima = {}
    dies_tipus = [d[5:] for d in dies_temporada(2001)]           # temporada no de traspàs: 304 dies

    def per_mmdd(t, serie):
        return {data_de(t['inici'], i)[5:]: x for i, x in enumerate(serie)}
    for nom in zones:
        cz = {}
        for var, treu in [('neu', lambda t: t['modis']['zones'].get(nom, {}).get('total')),
                          ('albedo', lambda t: t['modis']['zones'].get(nom, {}).get('albedo')),
                          ('swe', lambda t: (t.get('era5') or {}).get(nom, {}).get('swe')),
                          ('t', lambda t: (t.get('era5') or {}).get(nom, {}).get('t')),
                          ('isoterma', lambda t: (t.get('xema') or {}).get('isoterma') if nom == ZONA_TOTA else None)]:
            series = [per_mmdd(t, treu(t)) for t in temporades.values() if t.get('complet') and treu(t)]
            est = {'mitjana': [], 'p10': [], 'p90': [], 'min': [], 'max': []}
            for md in dies_tipus:
                v = [s[md] for s in series if s.get(md) is not None]
                if len(v) < 3:
                    for k in est:
                        est[k].append(None)
                    continue
                est['mitjana'].append(round(sum(v) / len(v), 1))
                est['p10'].append(round(percentil(v, 0.1), 1)); est['p90'].append(round(percentil(v, 0.9), 1))
                est['min'].append(round(min(v), 1)); est['max'].append(round(max(v), 1))
            if var in ('albedo', 'isoterma'):
                est = {'mitjana': est['mitjana']}
            if any(x is not None for x in est['mitjana']):
                cz[var] = est
        clima[nom] = cz
    ind = {str(a): {nom: indicadors(t, nom) for nom in zones} for a, t in sorted(temporades.items())}
    completes = [t['temporada'] for t in temporades.values() if t.get('complet')]
    desa(F_RESUM, {
        'actualitzat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'exemple': exemple or None,
        'zones': zones, 'arees_km2': darrera.get('arees_km2'),
        'temporades': sorted(temporades), 'periode_clima': [min(completes), max(completes)] if completes else None,
        'dies_clima': dies_tipus, 'clima': clima, 'indicadors': ind,
        'parametres': {'ndsi_modis': NDSI_MODIS, 'min_clar': MIN_CLAR, 'cota_base': COTA_BASE,
                       'xema_alt_min': XEMA_ALT_MIN},
    })
    print('Desat dades/clima/resum.json (%d temporades).' % len(temporades))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--temporada', type=int, action='append', help="any d'inici (es pot repetir)")
    ap.add_argument('--resum', action='store_true', help='només refà resum.json')
    ap.add_argument('--forca', action='store_true', help='recalcula encara que ja estigui feta')
    args = ap.parse_args()
    os.makedirs(DIR, exist_ok=True)
    if args.resum or not args.temporada:
        fes_resum()
        return 0
    pendents = [a for a in args.temporada if cal_calcular(a, args.forca)]
    if pendents:
        inicia_ee()
        c = capes()
        m = capes_modis(c)
        for a in pendents:
            calcula_temporada(a, c, m)
    fes_resum()
    return 0


if __name__ == '__main__':
    sys.exit(main())
