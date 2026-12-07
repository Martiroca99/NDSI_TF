#!/usr/bin/env python3
"""
Actualització automàtica del mantell nival (Sentinel-2 · NDSI · Cloud Score+).

Fa el mateix càlcul que el visor de Google Earth Engine i desa els resultats a
  dades/serie.json   -> un registre per dia amb imatge (sèrie de la temporada)
  dades/actual.json  -> l'últim dia vàlid, amb el perfil per franges

Ús:
  python scripts/actualitza_neu.py                 # només els dies nous des de l'última data
  python scripts/actualitza_neu.py --des 2026-10-01  # recalcula a partir d'una data

Autenticació (GitHub Actions): variables d'entorn
  EE_SERVICE_ACCOUNT_KEY  -> contingut JSON de la clau del compte de servei
  EE_PROJECT              -> projecte de Google Cloud (p. ex. eemartiroca)
En local, si no hi ha clau, fa servir `earthengine authenticate`.
"""
import argparse
import datetime as dt
import json
import math
import os
import sys
import time

import ee

# =====================================================================
# 0. PARÀMETRES (els mateixos que el visor)
# =====================================================================
AOI = 'users/Marti_roca/zn'                                   # àrea d'estudi
ZONES = 'users/Marti_roca/zn'                                 # zones nivoclimàtiques
CAMP_NOM_ZONA = 'NOM'
MDE = 'projects/eemartiroca/assets/MDE_5X5'

PAR = {'ndsi': 0.5, 'ndsiBosc': 0.5, 'nuvols': 0.6}
LLINDAR_NIR = 0.11
COTA_MIN, COTA_MAX, PAS = 1000, 3200, 100
PENDENT_PLA = 5
ESCALA = 30                     # resolució del càlcul automàtic (m), igual que la sèrie del visor
CRS = 'EPSG:25831'
MIN_HA_AJUST = 5
MIN_HA_GRAFIC = 1
MIN_VISIBLE = 0.5               # fracció mínima de l'àrea visible perquè un dia es desi

N_FRANGES = round((COTA_MAX - COTA_MIN) / PAS)
NOMS_ORIENT = ['Pla', 'N', 'E', 'S', 'O']

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F_SERIE = os.path.join(ARREL, 'dades', 'serie.json')
F_ACTUAL = os.path.join(ARREL, 'dades', 'actual.json')


# =====================================================================
# 1. AUTENTICACIÓ
# =====================================================================
def inicia_ee():
    clau = os.environ.get('EE_SERVICE_ACCOUNT_KEY')
    projecte = os.environ.get('EE_PROJECT') or None
    if clau:
        clau = clau.strip().lstrip('\ufeff')
        if not clau.startswith('{'):
            try:                                   # per si s'ha enganxat codificada en base64
                import base64
                clau = base64.b64decode(clau).decode('utf-8').strip()
            except Exception:
                pass
        try:
            info = json.loads(clau)
            info['client_email']
        except (ValueError, KeyError, TypeError):
            sys.exit('ERROR: el secret EE_SERVICE_ACCOUNT_KEY no és el fitxer JSON de la clau. '
                     'Ha de començar amb { i contenir "client_email". Torna\'l a enganxar sencer '
                     '(obre el .json amb el Bloc de notes, Ctrl+A, Ctrl+C).')
        cred = ee.ServiceAccountCredentials(info['client_email'], key_data=clau)
        ee.Initialize(cred, project=projecte or info.get('project_id'))
    else:
        ee.Initialize(project=projecte)


# =====================================================================
# 2. CAPES (servidor)
# =====================================================================
def capes():
    aoi = ee.FeatureCollection(AOI)
    zones = ee.FeatureCollection(ZONES)
    geom = aoi.geometry()
    dem = ee.Image(MDE).select(0).rename('cota')
    area_ha = ee.Image.pixelArea().divide(10000)

    pendent = ee.Terrain.slope(dem)
    aspecte = ee.Terrain.aspect(dem)
    orient = (ee.Image(0)
              .where(aspecte.gte(315).Or(aspecte.lt(45)), 1)
              .where(aspecte.gte(45).And(aspecte.lt(135)), 2)
              .where(aspecte.gte(135).And(aspecte.lt(225)), 3)
              .where(aspecte.gte(225).And(aspecte.lt(315)), 4)
              .where(pendent.lt(PENDENT_PLA), 0)
              .int().rename('orient'))
    bosc = (ee.ImageCollection('ESA/WorldCover/v200').first()
            .select('Map').eq(10).unmask(0).rename('bosc'))

    n = zones.size()
    llista = zones.toList(n)

    def amb_id(i):
        i = ee.Number(i).toInt()
        f = ee.Feature(llista.get(i.subtract(1)))
        nom = ee.Algorithms.If(f.propertyNames().contains(CAMP_NOM_ZONA),
                               ee.Algorithms.String(f.get(CAMP_NOM_ZONA)),
                               ee.String('Zona ').cat(i.format()))
        return f.set({'zona_id': i, 'zona_nom': nom})

    zones_id = ee.FeatureCollection(ee.List.sequence(1, n).map(amb_id))
    zona_img = ee.Image().paint(zones_id, 'zona_id').unmask(0).int().rename('zona')
    noms_zones = zones_id.aggregate_array('zona_nom').getInfo()

    dins_rang = dem.gt(COTA_MIN).And(dem.lte(COTA_MAX))
    franja = dem.subtract(COTA_MIN).divide(PAS).ceil().subtract(1)
    clau = (zona_img.multiply(10000).add(bosc.multiply(1000))
            .add(orient.multiply(100)).add(franja).int().rename('clau'))

    return dict(geom=geom, bosc=bosc, area_ha=area_ha, dins_rang=dins_rang,
                clau=clau, noms_zones=[str(x) for x in noms_zones])




def col_s2(geom, inici, fi):
    cs = ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED')
    return (ee.ImageCollection('COPERNICUS/S2_HARMONIZED')
            .filterBounds(geom).filterDate(inici, fi)
            .linkCollection(cs, ['cs_cdf']))


def cs_de(img):
    return ee.Image(ee.Algorithms.If(
        img.bandNames().contains('cs_cdf'),
        img.select('cs_cdf'),
        ee.Image(1).toFloat().rename('cs_cdf').updateMask(img.select('B2').mask())))


def amb_reintents(fn, descripcio, intents=6):
    """Executa una consulta a Earth Engine reintentant si el servidor va saturat (429)."""
    espera = 15
    for i in range(intents):
        try:
            return fn()
        except ee.EEException as e:
            if i == intents - 1:
                raise
            print('  %s: %s · reintent en %d s' % (descripcio, e, espera))
            time.sleep(espera)
            espera = min(espera * 2, 240)


def fraccions_visibles(c, inici, fi):
    """Llista [[data, fracció visible], ...]. Es calcula dia a dia per no saturar Earth Engine."""
    col = col_s2(c['geom'], inici, fi)
    dies = amb_reintents(lambda: ee.List(col.aggregate_array('system:time_start'))
                         .map(lambda t: ee.Date(t).format('YYYY-MM-dd')).distinct().sort().getInfo(),
                         'llista de dies')
    sortida = []
    for d in dies:
        d0 = ee.Date(d)
        cs = col.filterDate(d0, d0.advance(1, 'day')).map(cs_de).mosaic()
        consulta = cs.gte(PAR['nuvols']).unmask(0).rename('clar').reduceRegion(
            reducer=ee.Reducer.mean(), geometry=c['geom'], scale=200, crs=CRS,
            maxPixels=1e10, tileScale=4).get('clar')
        f = amb_reintents(consulta.getInfo, d)
        print('  %s · visible %s %%' % (d, '–' if f is None else round(f * 100)))
        sortida.append([d, f])
    return sortida


def estadistiques(c, data):
    d0 = ee.Date(data)
    col = col_s2(c['geom'], d0, d0.advance(1, 'day'))
    bandes = ['B2', 'B3', 'B4', 'B8', 'B11']
    image = col.map(lambda img: img.select(bandes).divide(10000)
                    .updateMask(cs_de(img).gte(PAR['nuvols']))).mosaic()
    ndsi = image.normalizedDifference(['B3', 'B11'])
    observat = ndsi.mask().gt(0)
    llindar = ee.Image.constant(PAR['ndsi']).where(c['bosc'], PAR['ndsiBosc'])
    neu = ndsi.gte(llindar).And(image.select('B8').gt(LLINDAR_NIR))

    pila = ee.Image.cat([
        neu.unmask(0).multiply(c['area_ha']).rename('neu_ha'),
        observat.unmask(0).multiply(c['area_ha']).rename('obs_ha'),
        c['area_ha'].rename('total_ha'),
        c['clau']
    ]).updateMask(c['dins_rang'])
    res = pila.reduceRegion(
        reducer=ee.Reducer.sum().repeat(3).group(groupField=3, groupName='clau'),
        geometry=c['geom'], scale=ESCALA, crs=CRS, maxPixels=1e13, tileScale=8)
    return ee.List(res.get('groups')).getInfo()


# =====================================================================
# 3. ANÀLISI (igual que al visor)
# =====================================================================
def decodifica(grups):
    files = []
    for g in grups:
        cl = int(round(g['clau']))
        files.append({'zona': cl // 10000, 'bosc': (cl % 10000) // 1000,
                      'orient': (cl % 1000) // 100, 'franja': cl % 100,
                      'neu': g['sum'][0], 'obs': g['sum'][1], 'tot': g['sum'][2]})
    return files


def perfil(files, filtre):
    p = [{'franja': i, 'cotaMin': COTA_MIN + i * PAS, 'neu': 0.0, 'obs': 0.0, 'tot': 0.0}
         for i in range(N_FRANGES)]
    for r in files:
        if 0 <= r['franja'] < N_FRANGES and filtre(r):
            b = p[r['franja']]
            b['neu'] += r['neu']; b['obs'] += r['obs']; b['tot'] += r['tot']
    return p


def resum(p):
    r = {'neu': 0.0, 'obs': 0.0, 'tot': 0.0, 'est': 0.0}
    for b in p:
        r['neu'] += b['neu']; r['obs'] += b['obs']; r['tot'] += b['tot']
        if b['obs'] > 0:
            r['est'] += b['neu'] / b['obs'] * b['tot']
    r['pct_est'] = 100 * r['est'] / r['tot'] if r['tot'] > 0 else None
    r['pct_sense_dades'] = 100 * (r['tot'] - r['obs']) / r['tot'] if r['tot'] > 0 else None
    return r


def ajusta_cota(p):
    punts = [(b['cotaMin'] + PAS / 2, 100 * b['neu'] / b['obs'], b['obs'])
             for b in p if b['obs'] >= MIN_HA_AJUST]
    if len(punts) < 3:
        return None

    def error(A, s, z0):
        e = 0.0
        for z, y, w in punts:
            x = -(z - z0) / s
            f = A / (1 + math.exp(x)) if x < 700 else 0.0
            e += w * (y - f) ** 2
        return e

    millor = {'e': float('inf')}

    def prova(A, s, z0):
        e = error(A, s, z0)
        if e < millor['e']:
            millor.update(A=A, s=s, z0=z0, e=e)

    A = 50
    while A <= 100:
        s = 25.0
        while s <= 600:
            z0 = COTA_MIN - 500
            while z0 <= COTA_MAX + 500:
                prova(A, s, z0); z0 += 50
            s *= 1.4
        A += 10
    b = dict(millor)
    A = max(40, b['A'] - 10)
    while A <= min(100, b['A'] + 10):
        s = b['s'] / 1.4
        while s <= b['s'] * 1.4:
            z0 = b['z0'] - 50
            while z0 <= b['z0'] + 50:
                prova(A, s, z0); z0 += 5
            s *= 1.1
        A += 2.5

    sw = sum(w for _, _, w in punts)
    mitja = sum(w * y for _, y, w in punts) / sw
    sst = sum(w * (y - mitja) ** 2 for _, y, w in punts)
    z50 = (millor['z0'] - millor['s'] * math.log(millor['A'] / 50 - 1)) if millor['A'] > 50 else None
    return {'z50': z50, 'r2': 1 - millor['e'] / sst if sst > 0 else None}


def cota_num(aj):
    if not aj or aj['z50'] is None:
        return None
    return round(aj['z50']) if COTA_MIN <= aj['z50'] <= COTA_MAX else None


def cota_text(aj):
    if not aj:
        return 'dades insuficients'
    if aj['z50'] is None:
        return 'el % nevat no arriba al 50 %'
    if aj['z50'] < COTA_MIN:
        return '< %d m' % COTA_MIN
    if aj['z50'] > COTA_MAX:
        return '> %d m' % COTA_MAX
    return '%d m' % round(aj['z50'])


def r1(x, d=1):
    return None if x is None else round(x, d)


def resum_zona(files, filtre_zona, amb_perfil=False):
    p = perfil(files, filtre_zona)
    r = resum(p)
    if r['tot'] == 0:
        return None
    aj = ajusta_cota(p)
    sortida = {
        'neu_obs_ha': round(r['neu']), 'neu_est_ha': round(r['est']),
        'pct_nevat': r1(r['pct_est']), 'pct_sense_dades': r1(r['pct_sense_dades']),
        'cota': cota_num(aj), 'cota_text': cota_text(aj),
        'r2': r1(aj['r2'], 2) if aj and aj['r2'] is not None else None,
        'orient': {}
    }
    for o in range(1, 5):
        pO = perfil(files, lambda f, o=o: filtre_zona(f) and f['orient'] == o)
        ajO = ajusta_cota(pO)
        sortida['orient'][NOMS_ORIENT[o]] = {'cota': cota_num(ajO), 'cota_text': cota_text(ajO)}
    if amb_perfil:
        def pct(b):
            return r1(100 * b['neu'] / b['obs']) if b['obs'] >= MIN_HA_GRAFIC else None
        sortida['perfil'] = {
            'franges': ['%d-%d' % (COTA_MIN + i * PAS, COTA_MIN + (i + 1) * PAS) for i in range(N_FRANGES)],
            'total': [pct(b) for b in p],
        }
        for o in range(1, 5):
            pO = perfil(files, lambda f, o=o: filtre_zona(f) and f['orient'] == o)
            sortida['perfil'][NOMS_ORIENT[o]] = [pct(b) for b in pO]
    return sortida


def resultat_dia(files, noms_zones, data, vis, amb_perfil=False):
    zones = {'Tota l\'àrea': resum_zona(files, lambda f: True, amb_perfil)}
    for i, nom in enumerate(noms_zones, start=1):
        z = resum_zona(files, lambda f, i=i: f['zona'] == i, amb_perfil)
        if z:
            zones[nom] = z
    return {'data': data, 'visible': round(vis * 100), 'zones': zones}


# =====================================================================
# 4. PROGRAMA
# =====================================================================
def llegeix(fitxer, defecte):
    try:
        with open(fitxer, encoding='utf-8') as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return defecte


def desa(fitxer, contingut):
    os.makedirs(os.path.dirname(fitxer), exist_ok=True)
    with open(fitxer, 'w', encoding='utf-8') as f:
        json.dump(contingut, f, ensure_ascii=False, indent=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--des', help='data inicial AAAA-MM-DD (recalcula des d\'aquí)')
    args = ap.parse_args()

    serie = llegeix(F_SERIE, {})
    if serie.get('exemple'):            # les dades d'exemple es descarten en la primera execució real
        serie = {}
    registres = {r['data']: r for r in serie.get('dies', [])}

    avui = dt.date.today()
    if args.des:
        inici = dt.date.fromisoformat(args.des)
    elif registres:
        inici = dt.date.fromisoformat(max(registres)) + dt.timedelta(days=1)
    else:                               # sense dades reals: tota la temporada (des de l'1 d'octubre)
        inici = dt.date(avui.year if avui.month >= 10 else avui.year - 1, 10, 1)
    fi = avui + dt.timedelta(days=1)
    print('Cercant imatges entre %s i %s…' % (inici, avui))

    inicia_ee()
    c = capes()
    dies = fraccions_visibles(c, inici.isoformat(), fi.isoformat())
    candidats = [(d, f or 0) for d, f in dies if (f or 0) >= MIN_VISIBLE]
    print('%d dies amb imatge, %d amb prou superfície visible.' % (len(dies), len(candidats)))

    nous = 0
    ultim = None
    for data, vis in candidats:
        try:
            files = decodifica(amb_reintents(lambda: estadistiques(c, data), data))
        except ee.EEException as e:
            print('  %s: no s\'ha pogut calcular (%s), s\'omet.' % (data, e))
            continue
        registres[data] = resultat_dia(files, c['noms_zones'], data, vis)
        ultim = (files, data, vis)
        nous += 1
        print('  %s · visible %d %% · cota %s' % (data, round(vis * 100),
              registres[data]['zones']['Tota l\'àrea']['cota_text']))

    ultim_amb_perfil = resultat_dia(ultim[0], c['noms_zones'], ultim[1], ultim[2], amb_perfil=True) if ultim else None
    ara = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    desa(F_SERIE, {
        'actualitzat': ara,
        'parametres': dict(PAR, escala_m=ESCALA, min_visible=MIN_VISIBLE,
                           cota_min=COTA_MIN, cota_max=COTA_MAX, pas=PAS),
        'zones': ['Tota l\'àrea'] + c['noms_zones'],
        'dies': [registres[k] for k in sorted(registres)],
    })
    if ultim_amb_perfil:
        ultim_amb_perfil['actualitzat'] = ara
        desa(F_ACTUAL, ultim_amb_perfil)
    else:
        actual = llegeix(F_ACTUAL, None)
        if actual and not actual.get('exemple'):
            actual['actualitzat'] = ara
            desa(F_ACTUAL, actual)
    print('Fet: %d dies nous. Total a la sèrie: %d.' % (nous, len(registres)))


if __name__ == '__main__':
    sys.exit(main())
