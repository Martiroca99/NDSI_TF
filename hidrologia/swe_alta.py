#!/usr/bin/env python3
"""
Aigua de la neu (SWE) d'alta resolució per conca (pàgina hidrologia.html).

ERA5-Land dona el gruix de la neu en cel·les de ~9 km, on el relleu queda tan suavitzat que les cotes
altes pesen poc: a les estacions de la XEMA, ERA5-Land dona de mitjana un 85 % menys de gruix del que
s'hi mesura. Aquí el volum d'aigua es calcula a 50 m combinant:

  1. On hi ha neu: la màscara de neu de Sentinel-2 del web (scripts/actualitza_neu.py, 20 m), amb
     l'última observació clara de cada píxel dels 7 dies anteriors. Els píxels que cap imatge no ha
     vist (núvols) prenen la fracció nevada dels píxels vistos de la mateixa zona, franja de 100 m,
     orientació i bosc/no bosc.
     Les setmanes en què s'ha vist menys del 30 % de la zona no es mostren.
  2. Quant gruix: el gruix mitjà del dia a les estacions automàtiques de la XEMA per sobre de
     2.100 m que tenen neu (G_ref), multiplicat per un factor de cota h(z): 1 per sobre de 2.200 m,
     h_baix per sota de 1.900 m i lineal entremig. h_baix s'ajusta amb les estacions de menys de
     1.900 m (pes igual per estació). Es descarten les lectures de més de 4 m (sensors encallats) i
     els salts de gruix que la precipitació (ERA5-Land al punt de l'estació) no justifica.
  3. Densitat: model de Sturm et al. (2010) per a neu alpina, en funció del gruix i del dia de la
     temporada. SWE (mm) = gruix (cm) × densitat (g/cm³) × 10.

Abans es va provar de corregir el gruix d'ERA5-Land amb la diferència de cota (regressió calibrada
amb la XEMA): en validació creuada no millorava el que dona la mitjana de les altres estacions, i
s'ha descartat. ERA5-Land queda com a referència de comparació.

Validació: deixant fora cada estació (leave-one-station-out). La banda d'incertesa (80 %) surt de
l'error de la mitjana de les estacions de cada dia en validació creuada, més un ±15 % per la densitat,
que les estacions no mesuren.

Desa:
  dades/swe_alta/calibracio.json       -> parelles estació-dia, paràmetres i mètriques de validació
  dades/swe_alta/temporada_AAAA.json   -> SWE setmanal per zona i franja de cota
  dades/swe_alta.json                  -> resum lleuger per a la pàgina

Ús:
  python hidrologia/swe_alta.py --calibra [--forca]   # ajusta i valida el model amb les estacions
  python hidrologia/swe_alta.py --temporada 2025      # calcula una temporada (només dates que falten)
  python hidrologia/swe_alta.py --resum               # refà dades/swe_alta.json
"""
import argparse
import datetime as dt
import glob
import json
import math
import os
import sys
import time

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ARREL, 'scripts'))
sys.path.insert(0, os.path.join(ARREL, 'validacio'))

VERSIO = 5                      # puja-la si canvia el càlcul: es recalcularan totes les temporades
DIR = os.path.join(ARREL, 'dades', 'swe_alta')
F_CALIB = os.path.join(DIR, 'calibracio.json')
F_RESUM = os.path.join(ARREL, 'dades', 'swe_alta.json')
DIR_VALIDACIO = os.path.join(ARREL, 'dades', 'validacio')
ZONA_TOTA = "Tota l'àrea"

ERA5 = 'ECMWF/ERA5_LAND/DAILY_AGGR'
PRIMERA_TEMPORADA = 2021        # al web, des de 2021-22: abans, el filtre de salts deixa massa poques
                                # estacions de referència (dades de gruix de la XEMA poc fiables 2016-2021)
INICI = (10, 1)                 # com la resta de la pàgina d'hidrologia: 1 d'octubre…
FI = (7, 31)                    # …31 de juliol
PAS_DIES = 7                    # una estimació per setmana
FINESTRA = 7                    # dies de Sentinel-2 que es combinen (última observació clara)
ESCALA = 50                     # m de resolució de l'agregació (la màscara de neu és de 20 m)
CRS = 'EPSG:25831'
FRANJA = 200                    # m de les franges de cota que es desen

ALT_REF = 2100                  # estacions de referència (alta muntanya)
Z_BAIX, Z_ALT = 1900, 2200      # rampa del factor de cota h(z)
MIN_NEU = 2                     # cm: per sota, l'estació no té neu (com la pàgina de validació)
MIN_EST = 3                     # estacions de referència mínimes per fer servir un dia
MAX_GRUIX = 400                 # cm: lectures més altes es descarten (sensors encallats o mal calibrats:
                                # n'hi ha sèries seguides de 5-6 m a 2.300 m, físicament improbables)
PUJADA_NEU = 3                  # cm de pujada de gruix admesos per mm de precipitació d'ERA5-Land. Es fa servir
                                # la precipitació total i no la neu caiguda perquè a la cel·la (més baixa que
                                # l'estació) pot ploure quan a l'estació neva; la neu nova fa ~1 cm per mm
PUJADA_MARGE = 20               # cm de pujada admesos sense nevada (vent, soroll del sensor)
PUJADA_SENSE_ERA5 = 80          # cm/dia admesos els dies que ERA5-Land encara no té dades
BAIXADA_MAX = 40                # cm/dia de baixada màxima (fusió + compactació)
REINICI = 20                    # dies sense lectures acceptades: es torna a començar des de 0 cm
MIN_VIST = 0.3                  # fracció mínima vista en 7 dies perquè la setmana es mostri al web
STURM = {'rho_max': 0.5975, 'rho_0': 0.2237, 'k1': 0.0012, 'k2': 0.0038}   # alpina, Sturm et al. 2010
RHO_MIN = 0.10
INC_DENSITAT = 0.15             # incertesa relativa de la densitat (RMSE típic dels models de densitat)
Z80 = 1.2816                    # quantil 90 de la normal: interval del 80 %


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


def quantil(v, q):
    v = sorted(v)
    if not v:
        return None
    k = (len(v) - 1) * q
    a, b = int(math.floor(k)), int(math.ceil(k))
    return v[a] + (v[b] - v[a]) * (k - a)


# =====================================================================
# Model
# =====================================================================
def factor_cota(z, h_baix):
    if z >= Z_ALT:
        return 1.0
    if z <= Z_BAIX:
        return h_baix
    return h_baix + (1 - h_baix) * (z - Z_BAIX) / (Z_ALT - Z_BAIX)


def referencia(dia, alt, excl=None):
    """Gruix de referència d'un dia: mitjana de les estacions >= ALT_REF amb neu (sense `excl`).
    Si n'hi ha menys de MIN_EST amb neu però sí MIN_EST lectures, la mitjana de totes (neu escassa)."""
    v = [g for k, g in dia.items() if k != excl and alt.get(k, 0) >= ALT_REF]
    amb = [g for g in v if g >= MIN_NEU]
    if len(amb) >= MIN_EST:
        return sum(amb) / len(amb), len(amb)
    if len(v) >= MIN_EST:
        return sum(v) / len(v), len(v)
    return None, len(v)


def doy_sturm(data):
    """Dia de l'any de Sturm et al.: 1 d'octubre = -92, 1 de gener = 1."""
    d = dt.date.fromisoformat(data)
    gen = dt.date(d.year + (d.month >= 10), 1, 1)
    return (d - gen).days + 1


def filtra_salts(serie, nevada):
    """serie {data: cm} d'una estació; nevada {data: mm d'aigua} d'ERA5-Land al punt. Retorna les lectures
    acceptades: una pujada respecte a l'última lectura bona ha d'anar acompanyada de neu caiguda
    (PUJADA_MARGE + PUJADA_NEU × mm) i una baixada no pot superar BAIXADA_MAX cm/dia."""
    ok, ultim = {}, None
    for d in sorted(serie):
        g, t = serie[d], dt.date.fromisoformat(d)
        if ultim is None or (t - ultim[0]).days > REINICI:
            ultim = (t - dt.timedelta(days=REINICI), 0.0)          # es comença des de terra sense neu
        dies = (t - ultim[0]).days
        permes = PUJADA_MARGE
        for k in range(dies):
            dk = (ultim[0] + dt.timedelta(days=k + 1)).isoformat()
            permes += PUJADA_NEU * nevada[dk] if dk in nevada else PUJADA_SENSE_ERA5
        if g - ultim[1] > permes or ultim[1] - g > BAIXADA_MAX * dies:
            continue
        ok[d] = g
        ultim = (t, g)
    return ok


def nevada_era5(est, ini, fi):
    """{codi: {data: mm}} de precipitació diària d'ERA5-Land (bilineal) a cada estació."""
    import ee
    from actualitza_neu import amb_reintents
    punts = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([v['lon'], v['lat']]), {'codi': k})
                                  for k, v in est.items()])
    sortida = {}
    a = ini
    while a <= fi:
        b = min(a + dt.timedelta(days=90), fi + dt.timedelta(days=1))
        col = ee.ImageCollection(ERA5).filterDate(a.isoformat(), b.isoformat()).select('total_precipitation_sum')

        def mostra(img):
            data = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd')
            return (img.unmask(0).multiply(1000).rename('n').resample('bilinear')
                    .sampleRegions(collection=punts, properties=['codi'], scale=100)
                    .map(lambda f: f.set('data', data)))
        res = amb_reintents(lambda: col.map(mostra).flatten().getInfo(), 'nevada ERA5 %s' % a.isoformat())
        for f in res['features']:
            p = f['properties']
            sortida.setdefault(p['codi'], {})[p['data']] = p.get('n') or 0.0
        a = b
    return sortida


def filtra_per_dia(per_dia, nevada):
    """Aplica filtra_salts a cada estació d'un diccionari {data: {codi: cm}}."""
    series = {}
    for d, v in per_dia.items():
        for k, g in v.items():
            series.setdefault(k, {})[d] = g
    sortida, n, fora = {}, 0, {}
    for k, serie in series.items():
        ok = filtra_salts(serie, nevada.get(k, {}))
        n += len(serie)
        if len(ok) < len(serie):
            fora[k] = len(serie) - len(ok)
        for d, g in ok.items():
            sortida.setdefault(d, {})[k] = g
    print('  Filtre de salts: %d de %d lectures descartades %s' % (sum(fora.values()), n, fora))
    return sortida


# =====================================================================
# 1. Calibració i validació amb les estacions
# =====================================================================
def carrega_validacio():
    """Estacions, gruix per dia i estació (totes les passades de Sentinel-2) i files on S2 veu clar."""
    est, per_dia, files = {}, {}, []
    for f in sorted(glob.glob(os.path.join(DIR_VALIDACIO, 'temporada_*.json'))):
        t = llegeix(f, {})
        camps = t.get('camps_s2') or []
        if not camps:
            continue
        ix = {k: i for i, k in enumerate(camps)}
        est.update(t.get('estacions') or {})
        for x in t.get('s2') or []:
            if x[ix['gruix_cm']] > MAX_GRUIX:
                continue
            per_dia.setdefault(x[ix['data']], {})[x[ix['codi']]] = x[ix['gruix_cm']]
            if x[ix['clar']]:
                files.append({'codi': x[ix['codi']], 'data': x[ix['data']], 'g': x[ix['gruix_cm']],
                              'neu_s2': int(x[ix['neu']]), 'temporada': t['temporada']})
    return est, per_dia, files


def ajusta_h_baix(files, per_dia, alt):
    """Factor de cota de les estacions baixes: mitjana (pes igual per estació) de gruix / referència."""
    acc = {}
    for f in files:
        if alt[f['codi']] > Z_BAIX:
            continue
        ref, _ = referencia(per_dia[f['data']], alt, f['codi'])
        if ref is None:
            continue
        a = acc.setdefault(f['codi'], [0.0, 0.0])
        a[0] += f['g']; a[1] += ref
    rat = [a[0] / a[1] for a in acc.values() if a[1] > 0]
    return sum(rat) / len(rat) if rat else 0.4, {k: r(a[0] / a[1], 3) for k, a in acc.items() if a[1] > 0}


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


def error_mitjana_diaria(files, pred):
    """ln(obs/pred) de la mitjana de les estacions de cada dia (>= 4 estacions): l'error que importa per a
    un volum de conca, on els errors de cada punt es compensen en part."""
    dies = {}
    for f, p in zip(files, pred):
        dies.setdefault(f['data'], []).append((f['g'], p))
    rat = [math.log(sum(o for o, _ in v) / sum(p for _, p in v)) for v in dies.values()
           if len(v) >= 4 and sum(o for o, _ in v) > 5 and sum(p for _, p in v) > 0.5]
    return {'dies': len(rat), 'ln_q10': r(quantil(rat, .1), 3), 'ln_q50': r(quantil(rat, .5), 3),
            'ln_q90': r(quantil(rat, .9), 3)}


def mostreja_era5(est, files):
    """Gruix d'ERA5-Land (cm, bilineal) a cada estació-dia, només per comparar. {(codi, data): cm}"""
    import ee
    from actualitza_neu import amb_reintents
    punts = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([v['lon'], v['lat']]), {'codi': k})
                                  for k, v in est.items()])
    dates = sorted({f['data'] for f in files})
    sortida = {}
    for i in range(0, len(dates), 60):
        tros = dates[i:i + 60]
        col = ee.ImageCollection(ERA5).filter(ee.Filter.inList('system:index', [d.replace('-', '') for d in tros]))

        def mostra(img):
            data = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd')
            return (img.select('snow_depth').unmask(0).multiply(100).rename('g').resample('bilinear')
                    .sampleRegions(collection=punts, properties=['codi'], scale=100)
                    .map(lambda f: f.set('data', data)))
        res = amb_reintents(lambda: col.map(mostra).flatten().getInfo(), 'ERA5 %s - %s' % (tros[0], tros[-1]))
        for f in res['features']:
            p = f['properties']
            sortida[(p['codi'], p['data'])] = p.get('g')
    print('  ERA5 a les estacions: %d mostres' % len(sortida))
    return sortida


def calibra(forca=False):
    vell = llegeix(F_CALIB, None)
    if vell and not forca and vell.get('versio') == VERSIO:
        print('La calibració ja existeix (fes servir --forca per refer-la).')
        return vell
    from actualitza_neu import inicia_ee
    inicia_ee()
    est, per_dia, totes = carrega_validacio()
    alt = {k: v['alt'] for k, v in est.items()}
    dates = sorted(per_dia)
    nevada = nevada_era5(est, dt.date.fromisoformat(dates[0]) - dt.timedelta(days=REINICI),
                         dt.date.fromisoformat(dates[-1]))
    per_dia = filtra_per_dia(per_dia, nevada)
    totes = [f for f in totes if f['codi'] in per_dia.get(f['data'], {})]
    ent = [f for f in totes if f['neu_s2'] and f['codi'] in alt]          # on s'aplica: S2 hi veu neu
    print('Estació-dies clars: %d · amb neu segons Sentinel-2: %d' % (len(totes), len(ent)))
    h_baix, rat_baixes = ajusta_h_baix(ent, per_dia, alt)
    print('Factor de cota per sota de %d m: %.3f  (per estació: %s)' % (Z_BAIX, h_baix, rat_baixes))

    # Validació creuada deixant fora cada estació (referència i h_baix sense l'estació)
    hb_sense = {}
    prova, pred = [], []
    for f in ent:
        ref, _ = referencia(per_dia[f['data']], alt, f['codi'])
        if ref is None:
            continue
        k = f['codi']
        if alt[k] < Z_ALT and k not in hb_sense:
            hb_sense[k] = ajusta_h_baix([x for x in ent if x['codi'] != k], per_dia, alt)[0]
        prova.append(f)
        pred.append(ref * factor_cota(alt[k], hb_sense.get(k, h_baix)))
    obs = [f['g'] for f in prova]

    era5 = {}
    try:
        era5 = mostreja_era5(est, prova)
    except Exception as e:                               # noqa: BLE001
        print('  ERA5 no disponible per comparar: %s' % e)
    amb5 = [i for i, f in enumerate(prova) if era5.get((f['codi'], f['data'])) is not None]
    p5 = [era5[(prova[i]['codi'], prova[i]['data'])] for i in amb5]
    val = {
        'estacions': {'descripcio': 'Gruix de les estacions de referència × factor de cota',
                      'loso': metriques(obs, pred), 'mitjana_diaria': error_mitjana_diaria(prova, pred)},
        'era5': {'descripcio': 'ERA5-Land tal qual (mateixes estació-dies)',
                 'loso': metriques([obs[i] for i in amb5], p5),
                 'mitjana_diaria': error_mitjana_diaria([prova[i] for i in amb5], p5)},
    }
    per_estacio, per_temporada = {}, {}
    for f, p in zip(prova, pred):
        a = per_estacio.setdefault(f['codi'], [[], [], []])
        a[0].append(f['g']); a[1].append(p); a[2].append(era5.get((f['codi'], f['data'])))
        b = per_temporada.setdefault(str(f['temporada']), [0.0, 0.0, 0])
        b[0] += f['g']; b[1] += p; b[2] += 1
    per_estacio = {k: dict(metriques(a[0], a[1]), nom=est[k]['nom'], alt=alt[k],
                           era5_mitja_cm=r(sum(x for x in a[2] if x is not None) / max(1, sum(1 for x in a[2] if x is not None))))
                   for k, a in sorted(per_estacio.items(), key=lambda kv: alt[kv[0]])}
    per_temporada = {k: {'n': b[2], 'obs_entre_pred': r(b[0] / b[1], 3) if b[1] else None}
                     for k, b in sorted(per_temporada.items())}

    md = val['estacions']['mitjana_diaria']
    dens = Z80 * INC_DENSITAT
    banda = {'ln_baix': r(md['ln_q50'] - math.hypot(md['ln_q50'] - md['ln_q10'], dens), 3),
             'ln_alt': r(md['ln_q50'] + math.hypot(md['ln_q90'] - md['ln_q50'], dens), 3)}
    calib = {
        'versio': VERSIO, 'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'model': {'h_baix': r(h_baix, 4), 'z_baix': Z_BAIX, 'z_alt': Z_ALT, 'alt_ref': ALT_REF,
                  'min_neu_cm': MIN_NEU, 'sturm': STURM, 'ratio_estacions_baixes': rat_baixes,
                  'estacions_ref': sorted(k for k in alt if alt[k] >= ALT_REF)},
        'banda80': banda, 'inc_densitat': INC_DENSITAT,
        'validacio': val, 'per_estacio': per_estacio, 'per_temporada': per_temporada,
        'n_parelles': len(prova), 'n_estacions': len({f['codi'] for f in prova}),
        'estacions': {k: {'nom': v['nom'], 'alt': v['alt'], 'lat': v['lat'], 'lon': v['lon']} for k, v in est.items()},
        'camps': ['codi', 'data', 'gruix_cm', 'prediccio_loso_cm', 'era5_cm'],
        'parelles': [[f['codi'], f['data'], f['g'], r(p), r(era5.get((f['codi'], f['data']))) if era5 else None]
                     for f, p in zip(prova, pred)],
    }
    desa(F_CALIB, calib)
    print('Model:', json.dumps(calib['model'], ensure_ascii=False))
    print('Banda 80 %%: x%.2f – x%.2f' % (math.exp(banda['ln_baix']), math.exp(banda['ln_alt'])))
    for nom, v in val.items():
        print('  %-9s %s' % (nom, v['loso']))
        print('  %-9s mitjana diària %s' % ('', v['mitjana_diaria']))
    print('  Per temporada (obs/pred):', per_temporada)
    return calib


# =====================================================================
# 2. Aplicació setmanal per zona
# =====================================================================
def dates_temporada(any_ini, fins):
    d = dt.date(any_ini, *INICI)
    fi = min(dt.date(any_ini + 1, *FI), fins)
    sortida = []
    while d <= fi:
        sortida.append(d.isoformat())
        d += dt.timedelta(days=PAS_DIES)
    return sortida


def gruix_xema(codis, dates):
    """{data: {codi: gruix cm}} a la finestra de 09-12 UTC (mateix control de qualitat que validacio)."""
    from valida_neu import socrata, XEMA_DADES, V_GRUIX, FINESTRA_UTC
    llista = '(' + ','.join("'%s'" % k for k in sorted(codis)) + ')'
    sortida = {}
    d0 = dt.date.fromisoformat(min(dates)) - dt.timedelta(days=REINICI + 15)
    mesos, m = [], dt.date(d0.year, d0.month, 1)
    while m.isoformat()[:7] <= max(dates)[:7]:
        mesos.append(m.isoformat()[:7])
        m = dt.date(m.year + (m.month == 12), m.month % 12 + 1, 1)
    for m in mesos:
        a = dt.date.fromisoformat(m + '-01')
        b = dt.date(a.year + (a.month == 12), a.month % 12 + 1, 1)
        files = socrata(XEMA_DADES, {
            '$select': 'codi_estacio, date_trunc_ymd(data_lectura) as dia, avg(valor_lectura) as g, '
                       'min(valor_lectura) as gmin, max(valor_lectura) as gmax, count(valor_lectura) as n',
            '$where': "codi_variable='%s' AND codi_estacio in %s AND data_lectura >= '%sT00:00:00' "
                      "AND data_lectura < '%sT00:00:00' AND date_extract_hh(data_lectura) between %d and %d"
                      % (V_GRUIX, llista, a.isoformat(), b.isoformat(), FINESTRA_UTC[0], FINESTRA_UTC[1]),
            '$group': 'codi_estacio, dia', '$limit': 50000})
        for f in files:
            d = f['dia'][:10]
            try:
                g, gmin, gmax, n = float(f['g']), float(f['gmin']), float(f['gmax']), int(float(f['n']))
            except (KeyError, TypeError, ValueError):
                continue
            if g < -5 or g > MAX_GRUIX or n < 3 or (gmax - gmin) > 40:
                continue
            sortida.setdefault(d, {})[f['codi_estacio']] = round(max(g, 0.0), 1)
    return sortida


class Calcul:
    def __init__(self, calib):
        import ee
        from actualitza_neu import capes, MDE
        self.c = capes()
        self.m = calib['model']
        self.dem = ee.Image(MDE).select(0).toFloat()
        zona = ee.Image().paint(self.c['zones_id'], 'zona_id').unmask(0).int()
        self.domini = self.c['dins_rang'].And(zona.gt(0))
        franja = self.dem.subtract(1000).divide(FRANJA).floor().clamp(0, 10).int()
        self.grup = zona.multiply(100).add(franja).rename('grup')
        hb = self.m['h_baix']
        self.h = (self.dem.subtract(Z_BAIX).divide(Z_ALT - Z_BAIX).clamp(0, 1)
                  .multiply(1 - hb).add(hb).rename('h'))
        self.noms = [ZONA_TOTA] + self.c['noms_zones']

    def dia(self, data, ref, amb_era5):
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

        # Pas 2: gruix (referència de les estacions × factor de cota), densitat de Sturm i SWE
        s = STURM
        gruix = self.h.multiply(ref)
        rho = (gruix.multiply(-s['k1']).subtract(s['k2'] * doy_sturm(data)).exp().multiply(-1).add(1)
               .multiply(s['rho_max'] - s['rho_0']).add(s['rho_0']).max(RHO_MIN))
        swe = gruix.multiply(rho).multiply(10)                     # cm × g/cm³ × 10 = mm d'aigua
        if amb_era5:
            era5 = (ee.ImageCollection(ERA5).filterDate(d0, d0.advance(1, 'day')).first()
                    .select('snow_depth_water_equivalent'))
            era5 = era5.updateMask(era5.lt(9)).multiply(1000).resample('bilinear').unmask(0)
        else:
            era5 = ee.Image.constant(0)
        p2 = ee.Image.cat([
            area.rename('a'),
            fsca.multiply(area).rename('neu'),
            obs.multiply(area).rename('obs'),
            swe.multiply(fsca).multiply(area).rename('swe'),
            gruix.multiply(fsca).multiply(area).rename('gruix'),
            era5.multiply(area).rename('era5'),
            self.grup,
        ]).updateMask(self.domini)
        g2 = amb_reintents(lambda: p2.reduceRegion(
            reducer=ee.Reducer.sum().repeat(6).group(groupField=6, groupName='g'),
            geometry=c['geom'], scale=ESCALA, crs=CRS, maxPixels=1e13, tileScale=8).get('groups').getInfo(),
            '%s SWE per zona' % data)
        return [[int(g['g'])] + [x for x in g['sum']] for g in g2]


def agrega(files, noms, amb_era5):
    """files: [grup, a, neu, obs, swe, gruix, era5] (sumes en m²). -> per zona i per franja."""
    per_zona, per_franja = {}, {}
    for f in files:
        zi, fr = divmod(f[0], 100)
        for clau, desti in ((noms[zi] if 0 < zi < len(noms) else None, per_zona), (ZONA_TOTA, per_zona), (fr, per_franja)):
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
                'era5_mm': r(a[5] / A, 1) if amb_era5 else None, 'era5_hm3': r(a[5] / 1e9, 2) if amb_era5 else None}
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
    avui = dt.date.today()
    dates = dates_temporada(any_ini, avui - dt.timedelta(days=1))
    acabada = avui > dt.date(any_ini + 1, *FI) + dt.timedelta(days=10)
    if vell and vell.get('acabada') and not forca:
        print('La temporada %d-%d ja està calculada.' % (any_ini, any_ini + 1))
        return False
    dies = {} if (forca or not vell) else vell['dies']
    # Es refan les dates sense ERA5 (encara no hi era) i les dues últimes de la temporada en curs
    pendents = [d for i, d in enumerate(dates) if d not in dies or dies[d].get('sense_era5')
                or (not acabada and i >= len(dates) - 2)]
    if not pendents:
        print('Temporada %d-%d: res de nou.' % (any_ini, any_ini + 1))
        return False
    ultim_era5 = amb_reintents(lambda: ee.Date(ee.ImageCollection(ERA5).filterDate(
        (avui - dt.timedelta(days=60)).isoformat(), '2100-01-01').aggregate_max('system:time_start'))
        .format('YYYY-MM-dd').getInfo(), 'última data ERA5')
    alt = {k: v['alt'] for k, v in calib['estacions'].items()}
    refs = [k for k in alt if alt[k] >= ALT_REF]
    xema = gruix_xema(refs, pendents)
    if xema:
        nev = nevada_era5({k: calib['estacions'][k] for k in refs}, dt.date.fromisoformat(min(xema)) - dt.timedelta(days=1),
                          dt.date.fromisoformat(max(xema)))
        xema = filtra_per_dia(xema, nev)
    calc = None
    nous = 0
    for d in pendents:
        ref, n_ref = referencia(xema.get(d, {}), alt)
        if ref is None:
            print('  %s: només %d estacions de referència amb dades, s\'omet' % (d, n_ref))
            continue
        base = {'ref_cm': r(ref), 'n_ref': n_ref}
        if ref < 1:
            dies[d] = dict(base, buit=True)          # sense neu a les estacions d'alta muntanya
            continue
        if calc is None:
            calc = Calcul(calib)
        amb_era5 = d <= ultim_era5
        t0 = time.time()
        try:
            files = calc.dia(d, ref, amb_era5)
        except ee.EEException as e:
            print('  %s: no s\'ha pogut calcular (%s)' % (d, e))
            continue
        zones, franges = agrega(files, calc.noms, amb_era5)
        dies[d] = dict(base, zones=zones, franges=franges, sense_era5=not amb_era5)
        nous += 1
        t = zones.get(ZONA_TOTA) or {}
        print('  %s · ref %s cm (%d est.) · %s hm³ (ERA5 %s) · neu %s km² · vist %s %% · %.0f s' % (
            d, r(ref), n_ref, t.get('hm3'), t.get('era5_hm3'), t.get('neu_km2'), round(100 * (t.get('vist') or 0)),
            time.time() - t0))
    desa(f, {'versio': VERSIO, 'model': id_model, 'mascara': VERSIO_MASCARA, 'temporada': any_ini,
             'acabada': acabada and all(d in dies for d in dates),
             'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
             'dies': {k: dies[k] for k in sorted(dies)}})
    print('Temporada %d-%d: %d dates calculades' % (any_ini, any_ini + 1, nous))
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
    temporades, zones, arees = {}, [], {}
    for f in sorted(glob.glob(os.path.join(DIR, 'temporada_*.json'))):
        t = llegeix(f, {})
        if t.get('model') != calib['generat'] or t.get('versio') != VERSIO or t['temporada'] < PRIMERA_TEMPORADA:
            continue
        dates = sorted(t['dies'])
        for v in t['dies'].values():
            if v.get('zones') and not zones:
                arees = {z: x['km2'] for z, x in v['zones'].items() if x}
                zones = sorted(arees, key=lambda z: (z != ZONA_TOTA, z))

        def camp(d, z, k, buit=0):
            v = t['dies'][d]
            if v.get('buit'):
                return buit
            x = v['zones'].get(z) or {}
            if k != 'vist' and (x.get('vist') or 0) < MIN_VIST:
                return None                      # setmana gairebé tota tapada: no es mostra
            return x.get(k)
        s = {'dies': dates, 'ref_cm': [t['dies'][d].get('ref_cm') for d in dates], 'zones': {}}
        for z in zones:
            s['zones'][z] = {'mm': [camp(d, z, 'swe_mm') for d in dates],
                             'era5': [camp(d, z, 'era5_mm') for d in dates],
                             'neu_km2': [camp(d, z, 'neu_km2') for d in dates],
                             'vist': [camp(d, z, 'vist', None) for d in dates]}
        ult = (next((d for d in reversed(dates) if t['dies'][d].get('franges') and not t['dies'][d].get('sense_era5')), None)
               or next((d for d in reversed(dates) if t['dies'][d].get('franges')), None))
        if ult:
            s['franges'] = t['dies'][ult]['franges']
            s['data_franges'] = ult
        temporades[str(t['temporada'])] = s
    val = calib['validacio']
    desa(F_RESUM, {
        'actualitzat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        'zones': zones, 'arees_km2': arees,
        'factor_baix': r(math.exp(b['ln_baix']), 3), 'factor_alt': r(math.exp(b['ln_alt']), 3),
        'model': {k: calib['model'][k] for k in ('h_baix', 'z_baix', 'z_alt', 'alt_ref')},
        'n_parelles': calib['n_parelles'], 'n_estacions': calib['n_estacions'],
        'n_ref': len(calib['model']['estacions_ref']), 'calibrat': calib['generat'],
        'validacio': {k: {'loso': v['loso'], 'mitjana_diaria': v['mitjana_diaria']} for k, v in val.items()},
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
        if not calib or calib.get('versio') != VERSIO:
            sys.exit('Cal calibrar primer (--calibra).')
        from actualitza_neu import inicia_ee
        inicia_ee()
        calcula_temporada(a.temporada, calib, a.forca)
    if a.resum:
        resum()


if __name__ == '__main__':
    main()
