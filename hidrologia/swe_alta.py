#!/usr/bin/env python3
"""
Aigua de la neu (SWE) d'alta resolució per conca (pàgina hidrologia.html).

ERA5-Land dona el gruix i la densitat de la neu en cel·les de ~9 km: el relleu hi queda tan suavitzat
que les cotes altes, on hi ha més neu, pesen poc. Aquí es fa una reducció d'escala estadística:

  1. On hi ha neu: la màscara de neu de Sentinel-2 del web (scripts/actualitza_neu.py, 20 m), amb
     l'última observació clara de cada píxel dels 7 dies anteriors. Els píxels que cap imatge
     no ha vist (núvols) prenen la fracció nevada dels píxels vistos de la mateixa zona, franja de
     100 m, orientació i bosc/no bosc.
  2. Quanta neu hi ha: gruix calibrat amb les estacions de la XEMA (gruix de neu, variable 38)
         ln(1 + G) = a + b · ln(1 + G_ERA5) + c · Δz
     G = gruix observat (cm), G_ERA5 = gruix d'ERA5-Land a la cel·la (interpolació bilineal),
     Δz = cota del píxel (MDE 5 m) - cota mitjana de la cel·la d'ERA5 (km). L'ajust es fa amb
     els dies en què Sentinel-2 veu neu a l'estació (que és on s'aplicarà), amb correcció de
     Duan per tornar de l'escala logarítmica.
  3. SWE = gruix × densitat d'ERA5-Land (o 250 kg/m³ on ERA5 no té neu). Les estacions no mesuren
     densitat: aquest terme no es pot validar i s'hi suma un ±15 % d'incertesa.

Validació: deixant cada estació fora de l'ajust (leave-one-station-out) i cada temporada fora.
La banda d'incertesa (80 %) surt de l'error de la mitjana de les estacions de cada dia en validació
creuada més el terme de la densitat.

Desa:
  dades/swe_alta/calibracio.json       -> parelles estació-dia, coeficients i mètriques de validació
  dades/swe_alta/temporada_AAAA.json   -> SWE setmanal per zona i franja de cota
  dades/swe_alta.json                  -> resum lleuger per a la pàgina

Ús:
  python hidrologia/swe_alta.py --calibra [--forca]   # mostreja ERA5 a les estacions i ajusta el model
  python hidrologia/swe_alta.py --temporada 2025      # calcula una temporada (només dates que falten)
  python hidrologia/swe_alta.py --resum               # refà dades/swe_alta.json
"""
import argparse
import datetime as dt
import glob
import json
import math
import os
import random
import sys
import time

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ARREL, 'scripts'))

VERSIO = 1                      # puja-la si canvia el càlcul: es recalcularan totes les temporades
DIR = os.path.join(ARREL, 'dades', 'swe_alta')
F_CALIB = os.path.join(DIR, 'calibracio.json')
F_RESUM = os.path.join(ARREL, 'dades', 'swe_alta.json')
DIR_VALIDACIO = os.path.join(ARREL, 'dades', 'validacio')
DIR_CLIMA = os.path.join(ARREL, 'dades', 'clima')
ZONA_TOTA = "Tota l'àrea"

ERA5 = 'ECMWF/ERA5_LAND/DAILY_AGGR'
SRTM = 'CGIAR/SRTM90_V4'
PRIMERA_TEMPORADA = 2016        # primer hivern amb Sentinel-2 i Cloud Score+ complets
INICI = (10, 1)                 # com la resta de la pàgina d'hidrologia: 1 d'octubre…
FI = (7, 31)                    # …31 de juliol
PAS_DIES = 7                    # una estimació per setmana
FINESTRA = 7                    # dies de Sentinel-2 que es combinen (última observació clara)
ESCALA = 50                     # m de resolució de l'agregació (la màscara de neu és de 20 m)
CRS = 'EPSG:25831'
RHO_DEFECTE = 250               # kg/m³ on ERA5-Land no té neu però Sentinel-2 sí
INC_DENSITAT = 0.15             # incertesa relativa de la densitat (no es pot validar amb la XEMA)
Z80 = 1.2816                    # quantil 90 de la normal: interval del 80 %
FRANJA = 200                    # m de les franges de cota que es desen
MIN_GRUIX_ERA5 = 1              # cm: per sota, ERA5 no té neu a la cel·la


def llegeix(fitxer, defecte):
    try:
        with open(fitxer, encoding='utf-8') as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return defecte


def desa(fitxer, contingut):
    os.makedirs(os.path.dirname(fitxer), exist_ok=True)
    with open(fitxer, 'w', encoding='utf-8') as f:
        json.dump(contingut, f, ensure_ascii=False, separators=(',', ':'))


def r(x, d=1):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(x, d)


# =====================================================================
# Capes d'Earth Engine
# =====================================================================
def cota_cella():
    """Cota mitjana (SRTM) de cada cel·la d'ERA5-Land, interpolada bilinealment com el gruix."""
    import ee
    proj = ee.Image(ee.ImageCollection(ERA5).first()).select('snow_depth').projection()
    return (ee.Image(SRTM).select('elevation').toFloat()
            .reduceResolution(ee.Reducer.mean(), maxPixels=65535)
            .reproject(proj).resample('bilinear').rename('z_cel'))


def era5_imatge(img):
    """Gruix (cm), densitat (kg/m³) i SWE (mm) d'ERA5-Land, sense les cel·les de glacera (SWE 10 m)."""
    import ee
    img = ee.Image(img)
    swe = img.select('snow_depth_water_equivalent')
    ok = swe.unmask(0).lt(9)
    return ee.Image.cat([
        img.select('snow_depth').unmask(0).multiply(100).rename('g_era5'),
        img.select('snow_density').unmask(RHO_DEFECTE).rename('rho'),
        swe.unmask(0).multiply(1000).rename('swe_era5'),
    ]).updateMask(ok).resample('bilinear').set('system:time_start', img.get('system:time_start'))


# =====================================================================
# 1. Calibració amb les estacions
# =====================================================================
def parelles_validacio():
    """Estació-dies de dades/validacio/ on Sentinel-2 hi veu clar. Retorna (estacions, files)."""
    est, files = {}, []
    for f in sorted(glob.glob(os.path.join(DIR_VALIDACIO, 'temporada_*.json'))):
        t = llegeix(f, {})
        camps = t.get('camps_s2') or []
        if not camps:
            continue
        ix = {k: i for i, k in enumerate(camps)}
        est.update(t.get('estacions') or {})
        for x in t.get('s2') or []:
            if not x[ix['clar']]:
                continue
            files.append({'codi': x[ix['codi']], 'data': x[ix['data']], 'g': x[ix['gruix_cm']],
                          'neu_s2': int(x[ix['neu']]), 'temporada': t['temporada']})
    return est, files


def mostreja_era5(est, files):
    """Afegeix g_era5, rho, swe_era5 i z_cel a cada fila (mostreig bilineal al punt de l'estació)."""
    import ee
    from actualitza_neu import amb_reintents
    punts = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([v['lon'], v['lat']]), {'codi': k})
                                  for k, v in est.items()])
    zc = cota_cella()
    zcel = {f['properties']['codi']: f['properties'].get('z_cel') for f in amb_reintents(
        lambda: zc.sampleRegions(collection=punts, properties=['codi'], scale=90).getInfo(), 'cota cel·les')['features']}
    per_data = {}
    for f in files:
        per_data.setdefault(f['data'], []).append(f)
    dates = sorted(per_data)
    valors = {}
    for i in range(0, len(dates), 60):
        tros = dates[i:i + 60]
        ids = [d.replace('-', '') for d in tros]
        col = ee.ImageCollection(ERA5).filter(ee.Filter.inList('system:index', ids))

        def mostra(img):
            data = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd')
            return era5_imatge(img).sampleRegions(collection=punts, properties=['codi'], scale=100) \
                .map(lambda f: f.set('data', data))
        fc = col.map(mostra).flatten()
        res = amb_reintents(lambda: fc.getInfo(), 'ERA5 %s - %s' % (tros[0], tros[-1]))
        for f in res['features']:
            p = f['properties']
            valors[(p['codi'], p['data'])] = p
        print('  ERA5 a les estacions: %s - %s (%d mostres)' % (tros[0], tros[-1], len(res['features'])))
    sortida = []
    for f in files:
        p = valors.get((f['codi'], f['data']))
        if not p or p.get('g_era5') is None or zcel.get(f['codi']) is None:
            continue
        sortida.append(dict(f, g_era5=r(p['g_era5'], 2), rho=r(p.get('rho'), 0), swe_era5=r(p.get('swe_era5'), 1),
                            z_cel=r(zcel[f['codi']], 0), alt=est[f['codi']]['alt']))
    return sortida


# --- Regressió (mínims quadrats, sense numpy) ---
def ols(X, y):
    n, k = len(X), len(X[0])
    A = [[sum(X[i][a] * X[i][b] for i in range(n)) for b in range(k)] for a in range(k)]
    v = [sum(X[i][a] * y[i] for i in range(n)) for a in range(k)]
    for c in range(k):                                     # Gauss-Jordan amb pivot
        p = max(range(c, k), key=lambda j: abs(A[j][c]))
        A[c], A[p], v[c], v[p] = A[p], A[c], v[p], v[c]
        for j in range(k):
            if j != c and A[c][c]:
                m = A[j][c] / A[c][c]
                A[j] = [A[j][q] - m * A[c][q] for q in range(k)]
                v[j] -= m * v[c]
    return [v[c] / A[c][c] for c in range(k)]


MODELS = {
    # nom: (descripció, funció de predictors)
    'era5': ('ERA5-Land tal qual', None),
    'escala': ('ERA5-Land amb correcció de biaix', lambda f: [1, math.log1p(f['g_era5'])]),
    'cota': ('ERA5-Land + diferència de cota', lambda f: [1, math.log1p(f['g_era5']), (f['alt'] - f['z_cel']) / 1000]),
}


def ajusta(files, nom):
    """Coeficients + factor de Duan del model `nom` ajustat amb `files`."""
    fx = MODELS[nom][1]
    X = [fx(f) for f in files]
    y = [math.log1p(max(f['g'], 0)) for f in files]
    b = ols(X, y)
    res = [yi - sum(bi * xi for bi, xi in zip(b, x)) for x, yi in zip(X, y)]
    duan = sum(math.exp(e) for e in res) / len(res)
    return {'coef': b, 'duan': duan}


def prediu(f, nom, m, dz_lim=None):
    if nom == 'era5':
        return f['g_era5']
    x = MODELS[nom][1](f)
    if dz_lim and len(x) > 2:
        x[2] = min(max(x[2], dz_lim[0]), dz_lim[1])
    return max(0.0, m['duan'] * math.exp(sum(bi * xi for bi, xi in zip(m['coef'], x))) - 1)


def metriques(obs, pred):
    n = len(obs)
    if not n:
        return {'n': 0}
    mo = sum(obs) / n
    err = [p - o for p, o in zip(pred, obs)]
    sst = sum((o - mo) ** 2 for o in obs)
    return {'n': n, 'obs_mitja_cm': r(mo), 'pred_mitja_cm': r(sum(pred) / n), 'biaix_cm': r(sum(err) / n),
            'biaix_rel': r(sum(err) / n / mo, 3) if mo else None, 'mae_cm': r(sum(abs(e) for e in err) / n),
            'rmse_cm': r(math.sqrt(sum(e * e for e in err) / n)),
            'nse': r(1 - sum(e * e for e in err) / sst, 3) if sst else None}


def quantil(v, q):
    v = sorted(v)
    if not v:
        return None
    k = (len(v) - 1) * q
    a, b = int(math.floor(k)), int(math.ceil(k))
    return v[a] + (v[b] - v[a]) * (k - a)


def valida(files, dz_lim):
    """Validació creuada deixant fora cada estació i cada temporada. Retorna mètriques i ràtios diàries."""
    sortida = {}
    for nom in MODELS:
        per_est, per_temp = {}, {}
        for grup, desti in (('codi', per_est), ('temporada', per_temp)):
            for g in sorted({f[grup] for f in files}):
                entrena = [f for f in files if f[grup] != g]
                prova = [f for f in files if f[grup] == g]
                m = ajusta(entrena, nom) if nom != 'era5' else None
                for f in prova:
                    desti[(f['codi'], f['data'])] = prediu(f, nom, m, dz_lim)
        claus = [(f['codi'], f['data']) for f in files]
        obs = [f['g'] for f in files]
        res = {'descripcio': MODELS[nom][0],
               'loso': metriques(obs, [per_est[k] for k in claus]),
               'loyo': metriques(obs, [per_temp[k] for k in claus])}
        # Error de la mitjana de les estacions de cada dia (el que importa per a un volum de conca)
        dies = {}
        for f in files:
            dies.setdefault(f['data'], []).append((f['g'], per_est[(f['codi'], f['data'])]))
        rat = [math.log(sum(o for o, _ in v) / sum(p for _, p in v)) for v in dies.values()
               if len(v) >= 4 and sum(o for o, _ in v) > 5 and sum(p for _, p in v) > 0.5]
        res['mitjana_diaria'] = {'dies': len(rat), 'ln_q10': r(quantil(rat, .1), 3), 'ln_q50': r(quantil(rat, .5), 3),
                                 'ln_q90': r(quantil(rat, .9), 3)}
        sortida[nom] = res
    # Per estació, el model final
    per_estacio = {}
    m_tot = ajusta(files, 'cota')
    for codi in sorted({f['codi'] for f in files}):
        entrena = [f for f in files if f['codi'] != codi]
        prova = [f for f in files if f['codi'] == codi]
        m = ajusta(entrena, 'cota')
        per_estacio[codi] = {'cota': metriques([f['g'] for f in prova], [prediu(f, 'cota', m, dz_lim) for f in prova]),
                             'era5': metriques([f['g'] for f in prova], [f['g_era5'] for f in prova])}
    return sortida, per_estacio, m_tot


def calibra(forca=False):
    import ee  # noqa: F401
    from actualitza_neu import inicia_ee
    vell = llegeix(F_CALIB, None)
    est, totes = parelles_validacio()
    print('Estació-dies clars a dades/validacio: %d (amb neu segons Sentinel-2: %d)' % (
        len(totes), sum(1 for f in totes if f['neu_s2'])))
    if vell and not forca and vell.get('versio') == VERSIO:
        print('La calibració ja existeix (fes servir --forca per refer-la).')
        return vell
    inicia_ee()
    mostres = mostreja_era5(est, totes)
    ent = [f for f in mostres if f['neu_s2']]
    print('Parelles per ajustar (Sentinel-2 veu neu a l\'estació): %d de %d estacions' % (
        len(ent), len({f['codi'] for f in ent})))
    dz = [(f['alt'] - f['z_cel']) / 1000 for f in ent]
    dz_lim = [round(quantil(dz, 0.0), 3), round(quantil(dz, 1.0), 3)]
    val, per_est, m = valida(ent, dz_lim)
    # Bootstrap per estacions dels coeficients (només informatiu)
    random.seed(1)
    codis = sorted({f['codi'] for f in ent})
    boot = []
    for _ in range(200):
        tria = [random.choice(codis) for _ in codis]
        mostra = [f for c in tria for f in ent if f['codi'] == c]
        if len({f['codi'] for f in mostra}) >= 4:
            boot.append(ajusta(mostra, 'cota')['coef'])
    ic = [[r(quantil([b[i] for b in boot], .05), 3), r(quantil([b[i] for b in boot], .95), 3)] for i in range(3)]
    md = val['cota']['mitjana_diaria']
    dens = Z80 * INC_DENSITAT
    banda = {'ln_baix': r(md['ln_q50'] - math.hypot(md['ln_q50'] - md['ln_q10'], dens), 3),
             'ln_alt': r(md['ln_q50'] + math.hypot(md['ln_q90'] - md['ln_q50'], dens), 3)}
    calib = {
        'versio': VERSIO, 'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'model': {'a': r(m['coef'][0], 4), 'b': r(m['coef'][1], 4), 'c': r(m['coef'][2], 4), 'duan': r(m['duan'], 4),
                  'dz_lim_km': dz_lim, 'ic90': {'a': ic[0], 'b': ic[1], 'c': ic[2]},
                  'formula': 'G = duan·exp(a + b·ln(1+G_ERA5) + c·Δz) − 1'},
        'banda80': banda, 'inc_densitat': INC_DENSITAT, 'rho_defecte': RHO_DEFECTE,
        'validacio': val, 'per_estacio': per_est,
        'n_parelles': len(ent), 'n_estacions': len(codis),
        'temporades': sorted({f['temporada'] for f in ent}),
        'estacions': {k: {'nom': v['nom'], 'alt': v['alt']} for k, v in est.items() if k in codis},
        'camps': ['codi', 'data', 'gruix_cm', 'neu_s2', 'g_era5', 'rho', 'swe_era5', 'z_cel'],
        'parelles': [[f['codi'], f['data'], f['g'], f['neu_s2'], f['g_era5'], f['rho'], f['swe_era5'], f['z_cel']]
                     for f in mostres],
    }
    desa(F_CALIB, calib)
    print(json.dumps({k: calib[k] for k in ('model', 'banda80')}, ensure_ascii=False, indent=1))
    for nom, v in val.items():
        print('  %-7s LOSO %s' % (nom, v['loso']))
        print('  %-7s LOYO %s' % (nom, v['loyo']))
        print('  %-7s mitjana diària %s' % (nom, v['mitjana_diaria']))
    return calib


# =====================================================================
# 2. Aplicació setmanal per zona
# =====================================================================
def dates_temporada(any_ini, ultim_era5):
    d = dt.date(any_ini, *INICI)
    fi = min(dt.date(any_ini + 1, *FI), ultim_era5)
    sortida = []
    while d <= fi:
        sortida.append(d.isoformat())
        d += dt.timedelta(days=PAS_DIES)
    return sortida


def swe_era5_clima(any_ini):
    """SWE d'ERA5 de tota l'àrea de cada dia (dades/clima), per saltar les setmanes sense neu."""
    t = llegeix(os.path.join(DIR_CLIMA, 'temporada_%d.json' % any_ini), None)
    if not t:
        return {}
    ini = dt.date.fromisoformat(t['inici'])
    s = (t.get('era5') or {}).get(ZONA_TOTA, {}).get('swe') or []
    return {(ini + dt.timedelta(days=i)).isoformat(): v for i, v in enumerate(s)}


class Calcul:
    def __init__(self, calib):
        import ee
        from actualitza_neu import capes, MDE
        self.c = capes()
        m = calib['model']
        self.m = m
        c = self.c
        self.dem = ee.Image(MDE).select(0).toFloat()
        self.zcel = cota_cella()
        zona = ee.Image().paint(c['zones_id'], 'zona_id').unmask(0).int()
        self.domini = c['dins_rang'].And(zona.gt(0))
        franja = self.dem.subtract(1000).divide(FRANJA).floor().clamp(0, 10).int()
        self.grup = zona.multiply(100).add(franja).rename('grup')
        self.noms = [ZONA_TOTA] + c['noms_zones']

    def dia(self, data):
        import ee
        from actualitza_neu import col_s2, clar_de, es_neu, amb_reintents
        c = self.c
        d0 = ee.Date(data)
        col = col_s2(c['geom'], d0.advance(-(FINESTRA - 1), 'day'), d0.advance(1, 'day')).sort('system:time_start')
        bandes = ['B2', 'B3', 'B4', 'B8', 'B11']
        image = col.map(lambda img: img.select(bandes).divide(10000).updateMask(clar_de(img))).mosaic()
        obs = image.normalizedDifference(['B3', 'B11']).mask().gt(0).unmask(0)
        neu = es_neu(image, c).unmask(0).And(obs)
        area = ee.Image.pixelArea()

        # Pas 1: fracció nevada dels píxels vistos per classe (zona, bosc, orientació, franja de 100 m)
        p1 = ee.Image.cat([neu.multiply(area).rename('n'), obs.multiply(area).rename('o'), c['clau']]) \
            .updateMask(self.domini)
        g1 = amb_reintents(lambda: p1.reduceRegion(
            reducer=ee.Reducer.sum().repeat(2).group(groupField=2, groupName='k'),
            geometry=c['geom'], scale=ESCALA, crs=CRS, maxPixels=1e13, tileScale=8).get('groups').getInfo(),
            '%s fracció per classe' % data)
        n_tot = sum(g['sum'][0] for g in g1); o_tot = sum(g['sum'][1] for g in g1)
        frac_def = n_tot / o_tot if o_tot else 0.0
        claus = [int(g['k']) for g in g1 if g['sum'][1] > 0]
        fr = [g['sum'][0] / g['sum'][1] for g in g1 if g['sum'][1] > 0]
        omple = c['clau'].remap(claus, fr, frac_def) if claus else ee.Image.constant(frac_def)
        fsca = ee.Image(neu.toFloat()).where(obs.Not(), omple).rename('fsca')

        # Pas 2: gruix i SWE
        era = era5_imatge(ee.ImageCollection(ERA5).filterDate(d0, d0.advance(1, 'day')).first())
        g_era5 = era.select('g_era5').unmask(0).max(0)
        dz = self.dem.subtract(self.zcel).divide(1000).clamp(*self.m['dz_lim_km'])
        gruix = (g_era5.log1p().multiply(self.m['b']).add(dz.multiply(self.m['c'])).add(self.m['a'])
                 .exp().multiply(self.m['duan']).subtract(1).max(0))
        rho = era.select('rho').unmask(RHO_DEFECTE).where(g_era5.lt(MIN_GRUIX_ERA5), RHO_DEFECTE)
        swe = gruix.multiply(rho).divide(100)                     # cm × kg/m³ / 100 = mm d'aigua
        p2 = ee.Image.cat([
            area.rename('a'),
            fsca.multiply(area).rename('neu'),
            obs.multiply(area).rename('obs'),
            swe.multiply(fsca).multiply(area).rename('swe'),
            gruix.multiply(fsca).multiply(area).rename('gruix'),
            era.select('swe_era5').unmask(0).multiply(area).rename('era5'),
            self.grup,
        ]).updateMask(self.domini)
        g2 = amb_reintents(lambda: p2.reduceRegion(
            reducer=ee.Reducer.sum().repeat(6).group(groupField=6, groupName='g'),
            geometry=c['geom'], scale=ESCALA, crs=CRS, maxPixels=1e13, tileScale=8).get('groups').getInfo(),
            '%s SWE per zona' % data)
        return [[int(g['g'])] + [x for x in g['sum']] for g in g2]


def agrega(files, noms):
    """files: [grup, a, neu, obs, swe, gruix, era5] (sumes amb m²). -> per zona i per franja."""
    per_zona, per_franja = {}, {}
    for f in files:
        zi, fr = divmod(f[0], 100)
        for clau, desti in ((noms[zi] if zi < len(noms) else None, per_zona), (ZONA_TOTA, per_zona), (fr, per_franja)):
            if clau is None:
                continue
            acc = desti.setdefault(clau, [0.0] * 6)
            for i in range(6):
                acc[i] += f[1 + i]

    def fmt(a):
        A = a[0]
        if not A:
            return None
        return {'km2': r(A / 1e6, 1), 'neu_km2': r(a[1] / 1e6, 1), 'vist': r(a[2] / A, 3),
                'swe_mm': r(a[3] / A, 1), 'hm3': r(a[3] / 1e9, 2), 'gruix_cm': r(a[4] / a[1], 1) if a[1] else None,
                'era5_mm': r(a[5] / A, 1), 'era5_hm3': r(a[5] / 1e9, 2)}
    return ({z: fmt(v) for z, v in per_zona.items()},
            {str(1000 + FRANJA * k): fmt(v) for k, v in sorted(per_franja.items())})


def calcula_temporada(any_ini, calib, forca=False):
    import ee
    from actualitza_neu import amb_reintents, VERSIO_MASCARA
    f = os.path.join(DIR, 'temporada_%d.json' % any_ini)
    vell = llegeix(f, None)
    id_model = calib['generat']
    if vell and (vell.get('versio') != VERSIO or vell.get('model') != id_model):
        vell = None
    ultim = amb_reintents(lambda: ee.Date(ee.ImageCollection(ERA5).filterDate('%d-01-01' % (dt.date.today().year - 1), '2100-01-01')
                                          .aggregate_max('system:time_start')).format('YYYY-MM-dd').getInfo(), 'última data ERA5')
    ultim = dt.date.fromisoformat(ultim)
    dates = dates_temporada(any_ini, ultim)
    acabada = dt.date.today() > dt.date(any_ini + 1, *FI) + dt.timedelta(days=10)
    if vell and vell.get('acabada') and not forca and all(d in vell['dies'] for d in dates):
        print('La temporada %d-%d ja està calculada.' % (any_ini, any_ini + 1))
        return False
    dies = {} if (forca or not vell) else vell['dies']
    clima = swe_era5_clima(any_ini)
    calc = None
    nous = 0
    for i, d in enumerate(dates):
        if d in dies and not (i >= len(dates) - 2 and not acabada):   # les dues últimes es refan
            continue
        prev = [clima.get((dt.date.fromisoformat(d) - dt.timedelta(days=k)).isoformat()) for k in range(8)]
        if clima and all(v is not None and v < 1 for v in prev):
            dies[d] = None                     # ERA5 sense neu tota la setmana: no es calcula
            continue
        if calc is None:
            calc = Calcul(calib)
        t0 = time.time()
        try:
            files = calc.dia(d)
        except ee.EEException as e:
            print('  %s: no s\'ha pogut calcular (%s)' % (d, e))
            continue
        zones, franges = agrega(files, calc.noms)
        dies[d] = {'zones': zones, 'franges': franges}
        nous += 1
        t = zones.get(ZONA_TOTA) or {}
        print('  %s · %s hm³ (ERA5 %s) · neu %s km² · vist %s %% · %.0f s' % (
            d, t.get('hm3'), t.get('era5_hm3'), t.get('neu_km2'), round(100 * (t.get('vist') or 0)), time.time() - t0))
    desa(f, {'versio': VERSIO, 'model': id_model, 'mascara': VERSIO_MASCARA, 'temporada': any_ini,
             'acabada': acabada and all(d in dies for d in dates),
             'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
             'dies': {k: dies[k] for k in sorted(dies)}})
    print('Temporada %d-%d: %d dates noves' % (any_ini, any_ini + 1, nous))
    return True


# =====================================================================
# 3. Resum per a la pàgina
# =====================================================================
def resum():
    calib = llegeix(F_CALIB, None)
    if not calib:
        print('Encara no hi ha calibració.')
        return
    b = calib['banda80']
    fb, fa = math.exp(b['ln_baix']), math.exp(b['ln_alt'])
    temporades = {}
    zones = None
    for f in sorted(glob.glob(os.path.join(DIR, 'temporada_*.json'))):
        t = llegeix(f, {})
        if t.get('model') != calib['generat']:
            continue
        dates = sorted(t['dies'])
        zs = set()
        for v in t['dies'].values():
            if v:
                zs.update(v['zones'])
        zones = zones or sorted(zs, key=lambda z: (z != ZONA_TOTA, z))
        s = {'dies': dates, 'zones': {}}
        for z in zs:
            mm = [None if not t['dies'][d] else (t['dies'][d]['zones'].get(z) or {}).get('swe_mm', 0) for d in dates]
            s['zones'][z] = {
                'mm': [0 if v is None else v for v in mm],
                'era5': [0 if not t['dies'][d] else (t['dies'][d]['zones'].get(z) or {}).get('era5_mm', 0) for d in dates],
                'neu_km2': [0 if not t['dies'][d] else (t['dies'][d]['zones'].get(z) or {}).get('neu_km2', 0) for d in dates],
                'vist': [None if not t['dies'][d] else (t['dies'][d]['zones'].get(z) or {}).get('vist') for d in dates],
            }
        ult = next((d for d in reversed(dates) if t['dies'][d]), None)
        if ult:
            s['franges'] = t['dies'][ult]['franges']
            s['data_franges'] = ult
        temporades[str(t['temporada'])] = s
    arees = {}
    for f in sorted(glob.glob(os.path.join(DIR, 'temporada_*.json')), reverse=True):
        t = llegeix(f, {})
        v = next((v for v in t.get('dies', {}).values() if v), None)
        if v:
            arees = {z: x['km2'] for z, x in v['zones'].items()}
            break
    val = calib['validacio']
    desa(F_RESUM, {
        'actualitzat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'zones': zones or [], 'arees_km2': arees, 'factor_baix': r(fb, 3), 'factor_alt': r(fa, 3),
        'model': calib['model'], 'n_parelles': calib['n_parelles'], 'n_estacions': calib['n_estacions'],
        'calibrat': calib['generat'],
        'validacio': {k: {'loso': v['loso'], 'loyo': v['loyo'], 'mitjana_diaria': v['mitjana_diaria']} for k, v in val.items()},
        'temporades': temporades,
    })
    print('Resum desat: %d temporades' % len(temporades))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--calibra', action='store_true')
    ap.add_argument('--temporada', type=int)
    ap.add_argument('--resum', action='store_true')
    ap.add_argument('--forca', action='store_true')
    a = ap.parse_args()
    if a.calibra:
        calibra(a.forca)
    if a.temporada is not None:
        calib = llegeix(F_CALIB, None)
        if not calib:
            sys.exit('Cal calibrar primer (--calibra).')
        from actualitza_neu import inicia_ee
        inicia_ee()
        calcula_temporada(a.temporada, calib, a.forca)
    if a.resum:
        resum()


if __name__ == '__main__':
    main()
