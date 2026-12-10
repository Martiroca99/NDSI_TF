#!/usr/bin/env python3
"""
Validació de la detecció de neu amb mesures de terreny (pàgina validacio.html).

Compara, estació a estació i dia a dia, el que diu el satèl·lit amb el gruix de neu mesurat
per les estacions automàtiques de la XEMA (Servei Meteorològic de Catalunya, dades obertes):

  * Sentinel-2 (10-20 m): exactament la mateixa classificació que fa servir el web
    (scripts/actualitza_neu.py: màscara de núvols Cloud Score+ amb rescat de neu i es_neu()).
  * MODIS Terra MOD10A1 v6.1 (500 m): NDSI_Snow_Cover >= 40, com la pàgina Clima i tendències.

Referència de terreny: gruix de neu (variable 38 de la XEMA, sensor d'ultrasons) en la finestra
09:00-12:59 UTC del mateix dia (Sentinel-2 i Terra passen cap a les 10:30-11:00 UTC). Hi ha neu
a terra si el gruix mitjà de la finestra és >= LLINDAR_CM.

Les dades de la XEMA són independents de l'algorisme: l'algorisme només fa servir reflectàncies
del satèl·lit, mai mesures de terreny.

Desa:
  dades/validacio/temporada_AAAA.json  -> parelles satèl·lit-estació d'una temporada (AAAA = any d'inici)
  dades/validacio.json                 -> mètriques (el que llegeix la pàgina)
  dades/validacio_parelles.csv         -> totes les parelles, per reproduir els càlculs

Ús:
  python validacio/valida_neu.py --temporada 2024    # calcula (o recalcula) una temporada
  python validacio/valida_neu.py --metriques         # només refà les mètriques a partir dels fitxers
"""
import argparse
import csv
import datetime as dt
import glob
import json
import math
import re
import os
import sys
import time
import urllib.parse
import urllib.request

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ARREL, 'scripts'))

VERSIO = 3                       # puja-la si canvia el càlcul: es recalcularan totes les temporades
                                 # 2 (des. 2026): nova regla de neu a l'ombra profunda i en bosc
DIR = os.path.join(ARREL, 'dades', 'validacio')
F_METRIQUES = os.path.join(ARREL, 'dades', 'validacio.json')
F_CSV = os.path.join(ARREL, 'dades', 'validacio_parelles.csv')

PRIMERA_TEMPORADA = 2016         # 2016-17: primer hivern amb Sentinel-2 i Cloud Score+ complets
INICI = (11, 1)                  # mateixa temporada que el web: 1 de novembre…
FI = (6, 1)                      # …a l'1 de juny

LLINDAR_CM = 2                   # gruix mínim per dir que hi ha neu a terra (soroll del sensor ~1 cm;
                                 # és també l'òptim de Gascoin et al. 2019 per a Sentinel-2)
FINESTRA_UTC = (9, 12)           # hores UTC (incloses) de les lectures de gruix que es fan servir
ALT_MIN = 1000                   # només estacions a partir de 1.000 m (el domini del web)
LAT_MIN = 42.1                   # només el Pirineu i el Prepirineu
NDSI_MODIS = 40

XEMA = 'https://analisi.transparenciacatalunya.cat/resource/'
XEMA_DADES = XEMA + 'nzvn-apee.json'
XEMA_EST = XEMA + 'yqwd-vj5e.json'
V_GRUIX = '38'

FRANGES_ALT = [(1000, 1800), (1800, 2200), (2200, 3200)]


# =====================================================================
# Utilitats
# =====================================================================
def limits(any_ini):
    return dt.date(any_ini, *INICI), dt.date(any_ini + 1, *FI)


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


def socrata(url, params, intents=4):
    q = urllib.parse.urlencode(params)
    espera = 20
    for i in range(intents):
        try:
            req = urllib.request.Request(url + '?' + q, headers={'User-Agent': 'nivomarti-validacio',
                                                                 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception as e:                       # noqa: BLE001
            if i == intents - 1:
                raise
            print('  XEMA: %s · reintent en %d s' % (e, espera))
            time.sleep(espera)
            espera *= 2


# =====================================================================
# XEMA: estacions amb gruix de neu i gruix diari a l'hora del satèl·lit
# =====================================================================
def estacions_pirineu():
    """Estacions de la XEMA del Pirineu i el Prepirineu a partir de ALT_MIN (amb sensor de neu o no:
    les que no en tenen no surten a la consulta del gruix)."""
    est = {}
    for e in socrata(XEMA_EST, {'$limit': 2000}):
        k = e.get('codi_estacio')
        try:
            alt, lat, lon = float(e['altitud']), float(e['latitud']), float(e['longitud'])
        except (KeyError, TypeError, ValueError):
            continue
        if alt < ALT_MIN or lat < LAT_MIN:
            continue
        est[k] = {'codi': k, 'nom': e.get('nom_estacio', k), 'alt': round(alt), 'lat': lat, 'lon': lon,
                  'comarca': e.get('nom_comarca', '')}
    print('Estacions XEMA del Pirineu >= %d m: %d' % (ALT_MIN, len(est)))
    return est


def gruix_diari(est, any_ini):
    """{codi: {data: [gruix mitjà cm, nombre de lectures]}} a la finestra FINESTRA_UTC."""
    ini, fi = limits(any_ini)
    llista = '(' + ','.join("'%s'" % k for k in sorted(est)) + ')'
    sortida = {}
    trams, a = [], ini
    while a <= fi:
        b = min(dt.date(a.year + (a.month == 12), a.month % 12 + 1, 1), fi + dt.timedelta(days=1))
        trams.append((a, b)); a = b
    for a, b in trams:
        if a >= dt.date.today():
            break
        t0 = time.time()
        files = socrata(XEMA_DADES, {
            '$select': 'codi_estacio, date_trunc_ymd(data_lectura) as dia, avg(valor_lectura) as g, '
                       'min(valor_lectura) as gmin, max(valor_lectura) as gmax, count(valor_lectura) as n',
            '$where': "codi_variable='%s' AND codi_estacio in %s AND data_lectura >= '%sT00:00:00' "
                      "AND data_lectura < '%sT00:00:00' AND date_extract_hh(data_lectura) between %d and %d"
                      % (V_GRUIX, llista, a.isoformat(), b.isoformat(), FINESTRA_UTC[0], FINESTRA_UTC[1]),
            '$group': 'codi_estacio, dia', '$limit': 50000})
        for f in files:
            try:
                g, gmin, gmax, n = float(f['g']), float(f['gmin']), float(f['gmax']), int(float(f['n']))
            except (KeyError, TypeError, ValueError):
                continue
            # Control de qualitat: valors impossibles o finestra amb un salt brusc (lectura errònia del sensor)
            if g < -5 or g > 600 or n < 3 or (gmax - gmin) > 40:
                continue
            sortida.setdefault(f['codi_estacio'], {})[f['dia'][:10]] = [round(max(g, 0.0), 1), n]
        print('  XEMA %s: %d files (%.0f s)' % (a.isoformat()[:7], len(files), time.time() - t0))
    print('  XEMA: %d estacions-dia amb gruix' % sum(len(v) for v in sortida.values()))
    return sortida


# =====================================================================
# Satèl·lit: mostreig a les estacions
# =====================================================================
def punts_ee(est, c):
    import ee
    fc = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([v['lon'], v['lat']]), {'codi': k}) for k, v in est.items()])
    return fc.map(lambda f: f.set('dins', c['geom'].contains(f.geometry(), 10)))


def s2_estacions(c, punts, ini, fi):
    """Llista de {codi, data, cob, clar, neu, veinat, ndsi, b3, b4, b8, b11, bosc} per a cada granule."""
    import ee
    from actualitza_neu import col_s2, clar_de, es_neu
    bandes = ['B2', 'B3', 'B4', 'B8', 'B11']
    regio = punts.geometry().buffer(500)

    def per_imatge(img):
        refl = img.select(bandes).divide(10000)
        neu = es_neu(refl, c).unmask(0)
        veinat = neu.focal_mean(30, 'square', 'meters')       # finestra de ~3x3 píxels de 20 m
        pila = ee.Image.cat([
            img.select('B2').mask().gt(0).unmask(0).rename('cob'),
            clar_de(img).unmask(0).rename('clar'),
            neu.rename('neu'),
            veinat.rename('veinat'),
            refl.normalizedDifference(['B3', 'B11']).unmask(-9).rename('ndsi'),
            refl.select(['B3', 'B4', 'B8', 'B11']).unmask(-9).rename(['b3', 'b4', 'b8', 'b11']),
            c['bosc'].rename('bosc'),
        ]).toFloat()
        data = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd')
        return pila.sampleRegions(collection=punts, properties=['codi'], scale=20, geometries=False) \
            .map(lambda f: f.set('data', data))

    sortida = []
    d = ini
    while d < fi:                                         # mes a mes, per no saturar Earth Engine
        d2 = min(dt.date(d.year + (d.month == 12), d.month % 12 + 1, 1), fi)
        col = col_s2(regio, d.isoformat(), d2.isoformat())
        fc = col.map(per_imatge).flatten()
        files = amb_reintents_ee(lambda: fc.getInfo(), 'S2 %s' % d.isoformat())
        n = 0
        for f in files['features']:
            p = f['properties']
            sortida.append(p); n += 1
        print('  S2 %s: %d mostres' % (d.isoformat()[:7], n))
        d = d2
    return sortida


def modis_estacions(punts, ini, fi):
    import ee
    regio = punts.geometry().buffer(1000)
    col = ee.ImageCollection('MODIS/061/MOD10A1').filterBounds(regio)

    def per_imatge(img):
        ndsi = img.select('NDSI_Snow_Cover').unmask(255).rename('ndsi')
        data = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd')
        return ndsi.sampleRegions(collection=punts, properties=['codi'], scale=463.3, geometries=False) \
            .map(lambda f: f.set('data', data))

    sortida = []
    d = ini
    while d < fi:
        d2 = min(dt.date(d.year + (d.month == 12), d.month % 12 + 1, 1), fi)
        fc = col.filterDate(d.isoformat(), d2.isoformat()).map(per_imatge).flatten()
        files = amb_reintents_ee(lambda: fc.getInfo(), 'MODIS %s' % d.isoformat())
        sortida += [f['properties'] for f in files['features']]
        d = d2
    print('  MODIS: %d mostres' % len(sortida))
    return sortida


def amb_reintents_ee(fn, descripcio):
    from actualitza_neu import amb_reintents
    return amb_reintents(fn, descripcio)


# =====================================================================
# Una temporada
# =====================================================================
def fitxer_temporada(any_ini):
    return os.path.join(DIR, 'temporada_%d.json' % any_ini)


def cal_calcular(any_ini, forca=False):
    vell = llegeix(fitxer_temporada(any_ini), None)
    acabada = dt.date.today() > limits(any_ini)[1] + dt.timedelta(days=10)
    return forca or not vell or vell.get('versio') != VERSIO or not acabada or not vell.get('acabada')


def calcula_temporada(any_ini, totes, c):
    ini, fi = limits(any_ini)
    fi_excl = min(fi + dt.timedelta(days=1), dt.date.today())
    print('Temporada %d-%d' % (any_ini, any_ini + 1))
    gruix = gruix_diari(totes, any_ini)
    est = {k: totes[k] for k, v in gruix.items() if k in totes and len(v) >= 10}
    print('  Estacions amb gruix de neu:', ', '.join('%s %s (%d m)' % (k, v['nom'], v['alt'])
                                                    for k, v in sorted(est.items(), key=lambda kv: -kv[1]['alt'])))
    if not est:
        print('  Cap estació amb dades: no es desa res.')
        return
    punts = punts_ee(est, c)
    dins = {f['properties']['codi']: f['properties']['dins'] for f in punts.getInfo()['features']}

    # Sentinel-2: un registre per estació i dia; si dues granules cobreixen l'estació el mateix dia,
    # es queda la que hi veu clar (i, si n'hi ha més d'una, la primera)
    s2 = {}
    for p in s2_estacions(c, punts, ini, fi_excl):
        if not p.get('cob'):
            continue
        k = (p['codi'], p['data'])
        if k not in s2 or (p.get('clar') and not s2[k].get('clar')):
            s2[k] = p
    modis = {}
    for p in modis_estacions(punts, ini, fi_excl):
        k = (p['codi'], p['data'])
        v = int(p.get('ndsi', 255))
        if k not in modis or (v <= 100 and modis[k] > 100):
            modis[k] = v

    files_s2, files_modis = [], []
    for (codi, data), p in sorted(s2.items()):
        g = gruix.get(codi, {}).get(data)
        if g is None:
            continue
        files_s2.append([codi, data, g[0], int(p['clar']), int(p['neu']), round(p['veinat'], 2),
                         round(p['ndsi'], 3), round(p['b3'], 4), round(p['b4'], 4), round(p['b8'], 4),
                         round(p['b11'], 4), int(p['bosc'])])
    for (codi, data), v in sorted(modis.items()):
        g = gruix.get(codi, {}).get(data)
        if g is None:
            continue
        files_modis.append([codi, data, g[0], v])
    print('  Parelles: S2 %d (clares %d) · MODIS %d (clares %d)' % (
        len(files_s2), sum(1 for f in files_s2 if f[3]), len(files_modis), sum(1 for f in files_modis if f[3] <= 100)))
    t = {'versio': VERSIO, 'temporada': any_ini, 'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
         'acabada': dt.date.today() > fi + dt.timedelta(days=10),
         'camps_s2': ['codi', 'data', 'gruix_cm', 'clar', 'neu', 'veinat', 'ndsi', 'b3', 'b4', 'b8', 'b11', 'bosc'],
         'camps_modis': ['codi', 'data', 'gruix_cm', 'ndsi_snow_cover'],
         's2': files_s2, 'modis': files_modis,
         'estacions': {k: dict(v, dins_area=bool(dins.get(k))) for k, v in est.items()}}
    desa(fitxer_temporada(any_ini), t)


# =====================================================================
# Mètriques
# =====================================================================
def matriu(parelles):
    """parelles: llista de (satèl·lit diu neu, terreny diu neu). Retorna la matriu i les mètriques."""
    vp = sum(1 for s, o in parelles if s and o)
    fp = sum(1 for s, o in parelles if s and not o)
    fn = sum(1 for s, o in parelles if not s and o)
    vn = sum(1 for s, o in parelles if not s and not o)
    n = vp + fp + fn + vn
    r = {'n': n, 'vp': vp, 'fp': fp, 'fn': fn, 'vn': vn}
    if n == 0:
        return r
    oa = (vp + vn) / n
    pe = ((vp + fp) * (vp + fn) + (fn + vn) * (fp + vn)) / (n * n)
    r['exactitud'] = round(oa, 4)
    r['kappa'] = round((oa - pe) / (1 - pe), 4) if pe < 1 else None
    r['pod'] = round(vp / (vp + fn), 4) if vp + fn else None             # sensibilitat / recall
    r['precisio'] = round(vp / (vp + fp), 4) if vp + fp else None
    r['far'] = round(fp / (vp + fp), 4) if vp + fp else None             # falsa alarma (de les deteccions)
    r['especificitat'] = round(vn / (vn + fp), 4) if vn + fp else None
    r['f1'] = round(2 * vp / (2 * vp + fp + fn), 4) if vp else None
    r['biaix'] = round((vp + fp) / (vp + fn), 3) if vp + fn else None    # >1 sobreestima la neu
    r['ic95_exactitud'] = ic_wilson(vp + vn, n)
    return r


def ic_wilson(k, n, z=1.96):
    if n == 0:
        return None
    p = k / n
    den = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / den
    marge = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return [round(centre - marge, 4), round(centre + marge, 4)]


def franja(alt):
    for a, b in FRANGES_ALT:
        if a <= alt < b:
            return '%d-%d m' % (a, b)
    return '>= %d m' % FRANGES_ALT[-1][1]


def classe_gruix(g):
    if g < LLINDAR_CM:
        return 'sense neu'
    if g < 10:
        return '2-10 cm'
    if g < 30:
        return '10-30 cm'
    if g < 100:
        return '30-100 cm'
    return '>= 100 cm'


# Regla de neu anterior i actual reproduïdes en Python a partir de les reflectàncies desades a cada parella
# (b3, b4, b8, b11, bosc). Serveixen per comparar-les amb les mateixes dades, sense tornar a Earth Engine.
TEMPORADES_AJUST = (2016, 2020)  # temporades amb què es van triar els llindars nous (2016-17 a 2020-21);
                                 # la resta (2021-22 en endavant) són dades que no s'han fet servir


def neu_regla(p, versio):
    if p['ndsi'] <= -9:
        return bool(p['neu'])
    n, b3, b4, b8, b11 = p['ndsi'], p['b3'], p['b4'], p['b8'], p['b11']
    llindar = 0.4 if (versio >= 3 or (versio >= 2 and p['bosc'])) else 0.5   # v3: 0,4 a tot arreu (Hall et al. 2002)
    neu = (n >= llindar and b8 > 0.11) or (n >= 0.6 and b8 > 0.04 and b3 > 0.03) or (n >= 0.4 and b4 > 0.2)
    if versio >= 2:
        neu = neu or (n >= 0.88 and b11 <= 0.006 and b3 >= 0.04)
    return neu


def millora(s2c, obs, est):
    """Abans / després del canvi de regla (des. 2026), separant les temporades d'ajust de les de prova."""
    ajust = lambda p: TEMPORADES_AJUST[0] <= p['temporada'] <= TEMPORADES_AJUST[1]   # noqa: E731
    grups = [('ajust', lambda p: ajust(p)), ('prova', lambda p: not ajust(p)), ('tot', lambda p: True)]
    r = {'temporades_ajust': ['%d-%02d' % (a, (a + 1) % 100) for a in TEMPORADES_AJUST]}
    for nom, f in grups:
        sub = [p for p in s2c if f(p)]
        r[nom] = {'abans': matriu([(neu_regla(p, 1), obs(p)) for p in sub]),
                  'despres': matriu([(neu_regla(p, 2), obs(p)) for p in sub])}
    canvis = [p for p in s2c if neu_regla(p, 1) != neu_regla(p, 2)]
    r['canvis'] = {'n': len(canvis), 'encerts': sum(1 for p in canvis if neu_regla(p, 2) == obs(p))}
    per_est = {}
    for p in canvis:
        per_est[est[p['codi']]['nom']] = per_est.get(est[p['codi']]['nom'], 0) + 1
    r['canvis']['per_estacio'] = dict(sorted(per_est.items(), key=lambda kv: -kv[1]))
    sense = [p for p in s2c if not p['bosc']]
    r['sense_estacions_bosc'] = {'abans': matriu([(neu_regla(p, 1), obs(p)) for p in sense]),
                                 'despres': matriu([(neu_regla(p, 2), obs(p)) for p in sense])}
    return r


def fes_metriques():
    temporades = [llegeix(f, None) for f in sorted(glob.glob(os.path.join(DIR, 'temporada_*.json')))]
    temporades = [t for t in temporades if t]
    if not temporades:
        print('Encara no hi ha cap temporada calculada.')
        return
    est = {}
    for t in temporades:
        est.update(t['estacions'])
    for e in est.values():                       # "Núria (1.971 m)" -> "Núria"
        e['nom'] = re.sub(r'\s*\([\d.,]+ m\)', '', e['nom']).strip()
    s2 = [dict(zip(t['camps_s2'], f), temporada=t['temporada']) for t in temporades for f in t['s2']]
    md = [dict(zip(t['camps_modis'], f), temporada=t['temporada']) for t in temporades for f in t['modis']]

    def obs(p, llindar=LLINDAR_CM):
        return p['gruix_cm'] >= llindar

    s2c = [p for p in s2 if p['clar']]
    mdc = [p for p in md if p['ndsi_snow_cover'] <= 100]

    def per(llista, clau, sat):
        grups = {}
        for p in llista:
            grups.setdefault(clau(p), []).append((sat(p), obs(p)))
        return {k: matriu(v) for k, v in sorted(grups.items())}

    sat_s2 = lambda p: bool(p['neu'])                       # noqa: E731
    sat_md = lambda p: p['ndsi_snow_cover'] >= NDSI_MODIS    # noqa: E731
    alt = lambda p: franja(est[p['codi']]['alt'])            # noqa: E731
    mes = lambda p: p['data'][5:7]                           # noqa: E731
    tmp = lambda p: '%d-%02d' % (p['temporada'], (p['temporada'] + 1) % 100)   # noqa: E731

    # Mateixos dies i estacions per als dos sensors (comparació justa)
    claus_md = {(p['codi'], p['data']): p for p in mdc}
    comuns = [(p, claus_md[(p['codi'], p['data'])]) for p in s2c if (p['codi'], p['data']) in claus_md]

    # Sensibilitat al llindar de gruix i al llindar d'NDSI (només la regla general, sense bosc)
    sens_gruix = [{'llindar_cm': l, 's2': matriu([(sat_s2(p), obs(p, l)) for p in s2c]),
                   'modis': matriu([(sat_md(p), obs(p, l)) for p in mdc])}
                  for l in [0.5, 1, 2, 5, 10, 15, 20, 30, 50]]
    sens_ndsi = []
    for l in [x / 20 for x in range(2, 17)]:
        m = matriu([(p['ndsi'] >= l and p['b8'] > 0.11, obs(p)) for p in s2c if p['ndsi'] > -9])
        sens_ndsi.append({'ndsi': l, 'kappa': m.get('kappa'), 'exactitud': m.get('exactitud'),
                          'pod': m.get('pod'), 'far': m.get('far')})

    # Núvols: quina part dels dies hi veu el satèl·lit, segons si hi ha neu a terra o no
    def visibilitat(llista, clar):
        r = {}
        for nom, f in [('amb_neu', lambda p: obs(p)), ('sense_neu', lambda p: not obs(p))]:
            sub = [p for p in llista if f(p)]
            r[nom] = {'n': len(sub), 'clars': sum(1 for p in sub if clar(p)),
                      'fraccio': round(sum(1 for p in sub if clar(p)) / len(sub), 4) if sub else None}
        return r

    # Errors segons el gruix (les omissions de neu prima són esperables)
    per_gruix = {}
    for p in s2c:
        per_gruix.setdefault(classe_gruix(p['gruix_cm']), [0, 0])
        per_gruix[classe_gruix(p['gruix_cm'])][0] += 1
        per_gruix[classe_gruix(p['gruix_cm'])][1] += int(sat_s2(p) == obs(p))
    per_gruix = {k: {'n': v[0], 'encerts': v[1], 'fraccio': round(v[1] / v[0], 4)} for k, v in per_gruix.items()}

    # D'on venen els errors
    fp = [p for p in s2c if sat_s2(p) and not obs(p)]
    fn = [p for p in s2c if not sat_s2(p) and obs(p)]
    errors = {'fp': len(fp), 'fp_amb_traces': sum(1 for p in fp if p['gruix_cm'] > 0),
              'fp_veinat_neu': sum(1 for p in fp if p['veinat'] >= 0.5),
              'fn': len(fn), 'fn_menys_10cm': sum(1 for p in fn if p['gruix_cm'] < 10),
              'fn_ndsi_alt': sum(1 for p in fn if p['ndsi'] >= 0.4),
              'fn_ombra': sum(1 for p in fn if p['ndsi'] >= 0.6 and p['b8'] <= 0.11),
              'fn_bosc': sum(1 for p in fn if p['bosc'])}

    estacions = []
    for k, e in sorted(est.items(), key=lambda kv: -kv[1]['alt']):
        m2 = matriu([(sat_s2(p), obs(p)) for p in s2c if p['codi'] == k])
        mm = matriu([(sat_md(p), obs(p)) for p in mdc if p['codi'] == k])
        estacions.append({'codi': k, 'nom': e['nom'], 'alt': e['alt'], 'lat': e['lat'], 'lon': e['lon'],
                          'comarca': e.get('comarca', ''), 'dins_area': e.get('dins_area'),
                          's2': m2, 'modis': mm,
                          'dies_neu': sum(1 for p in s2c if p['codi'] == k and obs(p))})

    dates = sorted(p['data'] for p in s2)
    resultat = {
        'versio': VERSIO, 'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'periode': [dates[0], dates[-1]] if dates else None,
        'parametres': {'llindar_cm': LLINDAR_CM, 'finestra_utc': list(FINESTRA_UTC), 'alt_min': ALT_MIN,
                       'ndsi_modis': NDSI_MODIS, 'temporada': ['%02d-%02d' % INICI, '%02d-%02d' % FI]},
        'temporades': ['%d-%02d' % (t['temporada'], (t['temporada'] + 1) % 100) for t in temporades],
        'n_estacions': len(est),
        's2': {'global': matriu([(sat_s2(p), obs(p)) for p in s2c]),
               'global_veinat': matriu([(p['veinat'] >= 0.5, obs(p)) for p in s2c]),
               'fora_bosc': matriu([(sat_s2(p), obs(p)) for p in s2c if not p['bosc']]),
               'dins_area': matriu([(sat_s2(p), obs(p)) for p in s2c if est[p['codi']].get('dins_area')]),
               'per_altitud': per(s2c, alt, sat_s2), 'per_mes': per(s2c, mes, sat_s2),
               'per_temporada': per(s2c, tmp, sat_s2),
               'visibilitat': visibilitat(s2, lambda p: p['clar']),
               'per_gruix': per_gruix, 'errors': errors,
               'sensibilitat_ndsi': sens_ndsi},
        'modis': {'global': matriu([(sat_md(p), obs(p)) for p in mdc]),
                  'per_altitud': per(mdc, alt, sat_md), 'per_mes': per(mdc, mes, sat_md),
                  'per_temporada': per(mdc, tmp, sat_md),
                  'visibilitat': visibilitat(md, lambda p: p['ndsi_snow_cover'] <= 100)},
        'comuns': {'n': len(comuns),
                   's2': matriu([(sat_s2(a), obs(a)) for a, b in comuns]),
                   'modis': matriu([(sat_md(b), obs(b)) for a, b in comuns]),
                   'acord_s2_modis': matriu([(sat_s2(a), sat_md(b)) for a, b in comuns])},
        'sensibilitat_gruix': sens_gruix,
        'millora': millora(s2c, obs, est),
        'estacions': estacions,
    }
    desa(F_METRIQUES, resultat)

    with open(F_CSV, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['sensor', 'codi_estacio', 'estacio', 'altitud_m', 'data', 'gruix_cm', 'neu_terreny',
                    'satel_lit_clar', 'satel_lit_neu', 'ndsi'])
        for p in s2:
            e = est[p['codi']]
            w.writerow(['Sentinel-2', p['codi'], e['nom'], e['alt'], p['data'], p['gruix_cm'], int(obs(p)),
                        p['clar'], p['neu'] if p['clar'] else '', p['ndsi'] if p['ndsi'] > -9 else ''])
        for p in md:
            e = est[p['codi']]
            clar = p['ndsi_snow_cover'] <= 100
            w.writerow(['MODIS Terra', p['codi'], e['nom'], e['alt'], p['data'], p['gruix_cm'], int(obs(p)),
                        int(clar), int(sat_md(p)) if clar else '', p['ndsi_snow_cover'] / 100 if clar else ''])
    g = resultat['s2']['global']
    print('Sentinel-2: n=%s exactitud=%s kappa=%s F1=%s POD=%s FAR=%s' % (
        g['n'], g.get('exactitud'), g.get('kappa'), g.get('f1'), g.get('pod'), g.get('far')))
    g = resultat['modis']['global']
    print('MODIS:      n=%s exactitud=%s kappa=%s F1=%s POD=%s FAR=%s' % (
        g['n'], g.get('exactitud'), g.get('kappa'), g.get('f1'), g.get('pod'), g.get('far')))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--temporada', type=int, action='append', help="any d'inici (es pot repetir)")
    ap.add_argument('--metriques', action='store_true', help='només refà les mètriques')
    ap.add_argument('--forca', action='store_true', help='recalcula encara que ja estigui feta')
    args = ap.parse_args()
    if args.metriques or not args.temporada:
        fes_metriques()
        return 0
    pendents = [a for a in args.temporada if cal_calcular(a, args.forca)]
    if pendents:
        from actualitza_neu import inicia_ee, capes
        inicia_ee()
        c = capes()
        totes = estacions_pirineu()
        for a in pendents:
            calcula_temporada(a, totes, c)
    fes_metriques()
    return 0


if __name__ == '__main__':
    sys.exit(main())
