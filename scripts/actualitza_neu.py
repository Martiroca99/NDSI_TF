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
import shutil
import urllib.request

import ee

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from portada import fes_portada  # noqa: E402

try:                    # per aprimar les imatges (opcional: sense Pillow es desen tal com arriben)
    from PIL import Image
except ImportError:     # pragma: no cover
    Image = None

# =====================================================================
# 0. PARÀMETRES (els mateixos que el visor)
# =====================================================================
AOI = 'users/Marti_roca/zn'                                   # àrea d'estudi
ZONES = 'users/Marti_roca/zn'                                 # zones nivoclimàtiques
CAMP_NOM_ZONA = 'NOM'
MDE = 'projects/eemartiroca/assets/MDE_5X5'

# En bosc la capçada amaga part de la neu i l'NDSI baixa: llindar 0,4 (com la passada 1 de Theia/LIS i
# Klein et al. 1998). Validació (des. 2026): triat només amb les temporades 2016-17 a 2020-21.
PAR = {'ndsi': 0.5, 'ndsiBosc': 0.4, 'nuvols': 0.6}
LLINDAR_NIR = 0.11
# Cloud Score+ de vegades marca la neu molt brillant com a núvol (sobretot a l'hivern amb sol baix).
# Un píxel amb aspecte clar de neu (NDSI alt, verd brillant i SWIR fosc, a diferència dels núvols d'aigua,
# que són brillants al SWIR) es considera visible encara que Cloud Score+ el marqui com a núvol.
RESCAT_NEU = {'ndsi': 0.6, 'verd': 0.15, 'swir_max': 0.15}
# Neu a l'ombra (obagues ombrejades): reflectància baixa, el NIR no arriba a LLINDAR_NIR,
# però l'NDSI continua sent molt alt. S'accepta amb NDSI més exigent i NIR més baix, fora de l'aigua.
NEU_OMBRA = {'ndsi': 0.6, 'nir': 0.04, 'verd': 0.03}
# Neu a l'ombra profunda (obagues i bosc a l'hivern, sol molt baix): només arriba llum difusa del cel,
# el NIR queda per sota de 0,04 i l'NDSI s'infla també en terreny sense neu (0,7-0,85). La neu, però,
# absorbeix gairebé tot el SWIR: B11 < 0,006 i NDSI >= 0,88. Validació amb estacions XEMA (des. 2026):
# triat amb 2016-17 a 2020-21 i comprovat amb 2021-22 a 2026-27 (cap falsa alarma nova).
NEU_OMBRA_PROFUNDA = {'ndsi': 0.88, 'swir_max': 0.006, 'verd': 0.04}
# Neu barrejada amb roca (diagnosi 7 des. 2026: píxels blancs i clars amb NDSI 0,2-0,5 i SWIR 0,2-0,3).
NEU_BARREJA = {'ndsi': 0.4, 'vermell': 0.2}
# Clapes de neu (només al mapa, no compten a les xifres): píxels brillants amb NDSI >= 0,1 que no arriben a neu.
# Són neu barrejada amb roca o amb arbres esparsos (p. ex. Malniu) i, en conjunt, a 4 de cada 10 hi ha neu a terra
# segons les estacions XEMA (validació des. 2026), davant d'1 de cada 10 a la resta de píxels sense neu.
CLAPES = {'ndsi': 0.1, 'verd': 0.2, 'vermell': 0.2}
COLOR_CLAPES = '93c5fd'
VERSIO_MASCARA = 5          # 5: neu a l'ombra profunda i llindar de bosc 0,4 (des. 2026)
VERSIO_MAPA = 7             # 7: clapes més àmplies i el mapa es refà quan canvia VERSIO_MASCARA
MIDA_PIXEL_NEU = 20         # m per píxel de la capa de neu del mapa interactiu (la banda B11 és de 20 m)
MAX_PECA = 3000             # píxels màxims per costat de cada peça          # augmenta-la força a refer el mapa (p. ex. si canvia el dibuix)
COTA_MIN, COTA_MAX, PAS = 1000, 3200, 100
PENDENT_PLA = 5
ESCALA = 30                     # resolució del càlcul automàtic (m), igual que la sèrie del visor
CRS = 'EPSG:25831'
MIN_HA_AJUST = 5
CORREGEIX_NOMS = {'Ribagor\ufffdana': 'Ribagorçana', 'Puigpedr\ufffds': 'Puigpedrós',
                  'Cad\ufffd': 'Cadí', 'Moixer\ufffd': 'Moixeró'}
MIN_HA_GRAFIC = 1
MIN_VISIBLE = 0.5               # fracció mínima de l'àrea visible perquè un dia es desi
INICI_TEMPORADA = (11, 1)        # la temporada va de l'1 de novembre…
FI_TEMPORADA = (6, 1)            # …a l'1 de juny (inclòs)


def dins_temporada(data):
    """True si la data AAAA-MM-DD és entre l'1 de novembre i l'1 de juny."""
    m, d = int(data[5:7]), int(data[8:10])
    return (m, d) >= INICI_TEMPORADA or (m, d) <= FI_TEMPORADA

N_FRANGES = round((COTA_MAX - COTA_MIN) / PAS)
NOMS_ORIENT = ['Pla', 'N', 'E', 'S', 'O']

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F_SERIE = os.path.join(ARREL, 'dades', 'serie.json')
F_ACTUAL = os.path.join(ARREL, 'dades', 'actual.json')
F_MAPA = os.path.join(ARREL, 'dades', 'mapa_neu.jpg')
F_PERFILS = os.path.join(ARREL, 'dades', 'perfils.json')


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

    # Camp amb el nom de la zona: CAMP_NOM_ZONA si existeix; si no, el primer camp de text
    props = ee.Feature(zones.first()).toDictionary().getInfo()
    print('Camps de les zones:', props)
    camp = CAMP_NOM_ZONA if CAMP_NOM_ZONA in props else None
    if camp is None:
        preferits = ['nom', 'name', 'nom_zona', 'zona', 'zone', 'nom_zn', 'zn', 'id_zona']
        per_minuscula = {k.lower(): k for k in props}
        camp = next((per_minuscula[k] for k in preferits if k in per_minuscula), None)
    if camp is None:
        camp = next((k for k, v in props.items() if isinstance(v, str)), None)
    print('Camp de nom de zona:', camp)
    n_py = zones.size().getInfo()
    valors = zones.aggregate_array(camp).getInfo() if camp else []
    if len(valors) != n_py:                      # algun valor buit: no es poden aparellar
        valors = []
    noms_zones = []
    for i in range(n_py):
        v = valors[i] if i < len(valors) else None
        if v is None or str(v).strip() == '':
            noms_zones.append('Zona %d' % (i + 1))
        elif isinstance(v, (int, float)) or str(v).replace('.', '', 1).isdigit():
            noms_zones.append('Zona %s' % (int(v) if float(v).is_integer() else v))
        else:
            noms_zones.append(str(v).strip())
    # L'asset té els accents malmesos (codificació del shapefile): es corregeixen
    for mal, be in CORREGEIX_NOMS.items():
        noms_zones = [nm.replace(mal, be) for nm in noms_zones]
    vistos = {}
    for i, nm in enumerate(noms_zones):          # noms repetits -> "Nom (2)"
        vistos[nm] = vistos.get(nm, 0) + 1
        if vistos[nm] > 1:
            noms_zones[i] = '%s (%d)' % (nm, vistos[nm])
    print('Zones:', noms_zones)

    def amb_id(i):
        i = ee.Number(i).toInt()
        return ee.Feature(llista.get(i.subtract(1))).set({'zona_id': i})

    zones_id = ee.FeatureCollection(ee.List.sequence(1, n).map(amb_id))
    zona_img = ee.Image().paint(zones_id, 'zona_id').unmask(0).int().rename('zona')

    dins_rang = dem.gt(COTA_MIN).And(dem.lte(COTA_MAX))
    franja = dem.subtract(COTA_MIN).divide(PAS).ceil().subtract(1)
    clau = (zona_img.multiply(10000).add(bosc.multiply(1000))
            .add(orient.multiply(100)).add(franja).int().rename('clau'))

    aigua = (ee.Image('JRC/GSW1_4/GlobalSurfaceWater').select('occurrence')
             .gt(50).unmask(0).rename('aigua'))
    return dict(geom=geom, bosc=bosc, aigua=aigua, area_ha=area_ha, dins_rang=dins_rang,
                clau=clau, noms_zones=noms_zones, zones_id=zones_id)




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


def clar_de(img):
    """Màscara de píxel visible: Cloud Score+ prou alt o aspecte inequívoc de neu (vegeu RESCAT_NEU)."""
    b3 = img.select('B3').divide(10000)
    b11 = img.select('B11').divide(10000)
    ndsi = b3.subtract(b11).divide(b3.add(b11))
    neu_clara = ndsi.gte(RESCAT_NEU['ndsi']).And(b3.gt(RESCAT_NEU['verd'])).And(b11.lt(RESCAT_NEU['swir_max']))
    return cs_de(img).gte(PAR['nuvols']).Or(neu_clara.unmask(0))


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
        clar = col.filterDate(d0, d0.advance(1, 'day')).map(
            lambda img: clar_de(img).updateMask(img.select('B2').mask()).rename('clar').toFloat()).mosaic()
        consulta = clar.unmask(0).rename('clar').reduceRegion(
            reducer=ee.Reducer.mean(), geometry=c['geom'], scale=200, crs=CRS,
            maxPixels=1e10, tileScale=4).get('clar')
        f = amb_reintents(consulta.getInfo, d)
        print('  %s · visible %s %%' % (d, '–' if f is None else round(f * 100)))
        sortida.append([d, f])
    return sortida


def es_neu(image, c):
    """Classificació de neu (bandes B3, B4, B8, B11 en reflectància): regla general, neu barrejada amb roca
    (NDSI >= 0,4 i vermell > 0,2, com la passada 1 de Theia/LIS), neu a l'ombra i neu a l'ombra profunda."""
    ndsi = image.normalizedDifference(['B3', 'B11'])
    llindar = ee.Image.constant(PAR['ndsi']).where(c['bosc'], PAR['ndsiBosc'])
    general = ndsi.gte(llindar).And(image.select('B8').gt(LLINDAR_NIR))
    ombra = (ndsi.gte(NEU_OMBRA['ndsi']).And(image.select('B8').gt(NEU_OMBRA['nir']))
             .And(image.select('B3').gt(NEU_OMBRA['verd'])).And(c['aigua'].Not()))
    barreja = ndsi.gte(NEU_BARREJA['ndsi']).And(image.select('B4').gt(NEU_BARREJA['vermell']))
    profunda = (ndsi.gte(NEU_OMBRA_PROFUNDA['ndsi']).And(image.select('B11').lte(NEU_OMBRA_PROFUNDA['swir_max']))
                .And(image.select('B3').gte(NEU_OMBRA_PROFUNDA['verd'])).And(c['aigua'].Not()))
    return general.Or(barreja).Or(ombra).Or(profunda)


def clapes_neu(image, c):
    """Només per al mapa: píxels brillants amb NDSI >= 0,1 que no arriben a neu (neu en clapes, part del píxel és roca o arbres)."""
    ndsi = image.normalizedDifference(['B3', 'B11'])
    return (ndsi.gte(CLAPES['ndsi']).And(image.select('B3').gte(CLAPES['verd']))
            .And(image.select('B4').gt(CLAPES['vermell'])).And(es_neu(image, c).Not()))


def estadistiques(c, data):
    d0 = ee.Date(data)
    col = col_s2(c['geom'], d0, d0.advance(1, 'day'))
    bandes = ['B2', 'B3', 'B4', 'B8', 'B11']
    image = col.map(lambda img: img.select(bandes).divide(10000)
                    .updateMask(clar_de(img))).mosaic()
    ndsi = image.normalizedDifference(['B3', 'B11'])
    observat = ndsi.mask().gt(0)
    neu = es_neu(image, c)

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


def no_vist(col):
    """Píxels amb imatge però cap observació clara: núvol o possible neu que el filtre no deixa confirmar."""
    vist = col.map(lambda img: clar_de(img).unmask(0).updateMask(img.select('B2').mask()).toByte()).max()
    return vist.eq(0)


COLOR_DUBTE = 'facc15'      # groc: núvol / possible neu


def mapa_neu(c, data, fitxer, zona=None):
    """Desa un PNG: color real Sentinel-2 del dia, neu detectada en cian i fora de l'àmbit (o de la zona) enfosquit.
    zona: índex (1..n) d'una zona nivoclimàtica per fer-ne un mapa ampliat; None = tota l'àrea."""
    d0 = ee.Date(data)
    col = col_s2(c['geom'], d0, d0.advance(1, 'day'))
    rgb = col.select(['B4', 'B3', 'B2']).mosaic().visualize(min=0, max=3500, gamma=1.3)
    image = col.map(lambda img: img.select(['B3', 'B4', 'B8', 'B11']).divide(10000)
                    .updateMask(clar_de(img))).mosaic()
    ndsi = image.normalizedDifference(['B3', 'B11'])
    neu = es_neu(image, c)
    neu_vis = neu.selfMask().visualize(palette=['22d3ee'], opacity=0.55)
    dubte_vis = no_vist(col).selfMask().visualize(palette=[COLOR_DUBTE], opacity=0.5)
    clapes_vis = clapes_neu(image, c).selfMask().visualize(palette=[COLOR_CLAPES], opacity=0.55)
    zones = ee.FeatureCollection(ZONES)
    if zona is None:
        ambit = ee.FeatureCollection(AOI)
        regio = c['geom'].bounds()
    else:
        ambit = ee.FeatureCollection([ee.Feature(zones.toList(zones.size()).get(zona - 1))])
        regio = ambit.geometry().bounds().buffer(1500).bounds()
    dins = ee.Image(0).paint(ambit, 1)
    fora = dins.eq(0).selfMask().visualize(palette=['0b1424'], opacity=0.6)
    vores = ee.Image().byte().paint(zones, 1, 1).visualize(palette=['ffffff'], opacity=0.6)
    composicio = rgb.blend(dubte_vis).blend(clapes_vis).blend(neu_vis).blend(fora).blend(vores)
    if zona is not None:
        composicio = composicio.blend(ee.Image().byte().paint(ambit, 1, 3).visualize(palette=['ffffff']))
    url = composicio.getThumbURL({'region': regio, 'dimensions': 1600, 'format': 'jpg'})
    with urllib.request.urlopen(url, timeout=300) as r:
        contingut = r.read()
    if not (contingut.startswith(b'\x89PNG') or contingut.startswith(b'\xff\xd8')):
        raise RuntimeError('la miniatura no és una imatge')
    with open(os.path.join(ARREL, fitxer), 'wb') as f:
        f.write(contingut)
    print('Mapa de neu desat: %s (%s, %d kB).' % (fitxer, data, len(contingut) // 1024))
    aprima_imatge(fitxer)


def baixa_miniatura(imatge, params, fitxer):
    url = imatge.getThumbURL(params)
    with urllib.request.urlopen(url, timeout=300) as r:
        contingut = r.read()
    if not (contingut.startswith(b'\x89PNG') or contingut.startswith(b'\xff\xd8')):
        raise RuntimeError('la miniatura no és una imatge')
    with open(os.path.join(ARREL, fitxer), 'wb') as f:
        f.write(contingut)
    print('Desat %s (%d kB).' % (fitxer, len(contingut) // 1024))
    aprima_imatge(fitxer)


def aprima_imatge(fitxer):
    """Fa més lleugeres les imatges que es publiquen al web (sobretot pel mòbil), sense canviar-ne l'aspecte:
    PNG amb pocs colors -> PNG de paleta; JPG -> qualitat 82 progressiu (EE el dona a ~95)."""
    if Image is None:
        return
    ruta = os.path.join(ARREL, fitxer)
    try:
        abans = os.path.getsize(ruta)
        im = Image.open(ruta)
        im.load()
        tmp = ruta + '.tmp'
        if im.format == 'PNG':
            rgba = im.convert('RGBA')
            colors = rgba.getcolors(256)
            if not colors or len(colors) < 2:     # una peça buida es deixa igual (la revisió diària vol >3 kB)
                return
            colors = [c for _, c in colors]
            idx = {c: i for i, c in enumerate(colors)}
            pal = Image.new('P', rgba.size)
            px = rgba.get_flattened_data() if hasattr(rgba, 'get_flattened_data') else rgba.getdata()
            pal.putdata([idx[p] for p in px])
            pal.putpalette([v for c in colors for v in c[:3]])
            pal.save(tmp, format='PNG', optimize=True, transparency=bytes(c[3] for c in colors))
        elif im.format == 'JPEG':
            im.convert('RGB').save(tmp, format='JPEG', quality=82, optimize=True, progressive=True)
        else:
            return
        if os.path.getsize(tmp) < abans:
            os.replace(tmp, ruta)
            print('  aprimada %s: %d -> %d kB' % (fitxer, abans // 1024, os.path.getsize(ruta) // 1024))
        else:
            os.remove(tmp)
    except Exception as e:      # aprimar és opcional
        print('  no s\'ha pogut aprimar %s: %s' % (fitxer, e))


def versio_petita(fitxer, desti, ample=900):
    """Còpia petita d'una imatge (per a la portada al mòbil)."""
    if Image is None:
        return
    try:
        im = Image.open(os.path.join(ARREL, fitxer)).convert('RGB')
        im.thumbnail((ample, ample))
        im.save(os.path.join(ARREL, desti), format='JPEG', quality=78, optimize=True, progressive=True)
    except Exception as e:
        print('  no s\'ha pogut fer %s: %s' % (desti, e))


def capes_mapa(c, data):
    """Capes georeferenciades (Web Mercator) per al mapa interactiu: color real i neu detectada.
    Retorna els límits [[sud, oest], [nord, est]]."""
    d0 = ee.Date(data)
    col = col_s2(c['geom'], d0, d0.advance(1, 'day'))
    coords = c['geom'].bounds().coordinates().get(0).getInfo()
    lons = [p[0] for p in coords]; lats = [p[1] for p in coords]
    w, e, s, n = min(lons), max(lons), min(lats), max(lats)
    regio = ee.Geometry.Rectangle([w, s, e, n], 'EPSG:4326', False)
    params = {'region': regio, 'dimensions': 3000, 'format': 'png', 'crs': 'EPSG:3857'}
    rgb = col.select(['B4', 'B3', 'B2']).mosaic().visualize(min=0, max=3500, gamma=1.3)
    baixa_miniatura(rgb, dict(params, format='jpg'), 'dades/mapa_rgb.jpg')
    image = col.map(lambda img: img.select(['B3', 'B4', 'B8', 'B11']).divide(10000)
                    .updateMask(clar_de(img))).mosaic()
    ndsi = image.normalizedDifference(['B3', 'B11'])
    neu = es_neu(image, c).clip(c['geom'])
    dubte = no_vist(col).clip(c['geom']).selfMask().visualize(palette=[COLOR_DUBTE], opacity=0.55)
    clapes = clapes_neu(image, c).clip(c['geom']).selfMask().visualize(palette=[COLOR_CLAPES])
    capa = dubte.blend(clapes).blend(neu.selfMask().visualize(palette=['1d4ed8']))
    baixa_miniatura(capa, params, 'dades/mapa_neu_capa.png')       # vista general (i reserva)
    parts = parts_neu(capa, w, e, s, n)
    return [[s, w], [n, e]], parts


def merc_y(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def lat_merc(y):
    return math.degrees(2 * math.atan(math.exp(y)) - math.pi / 2)


def parts_neu(capa, w, e, s, n):
    """Capa de neu a resolució completa (~MIDA_PIXEL_NEU m), en una graella de peces perquè quedi nítida en fer zoom.
    Les peces es tallen en Web Mercator perquè encaixin exactament. Retorna [{'fitxer', 'limits'}]."""
    lat_mitja = math.radians((s + n) / 2)
    ample_m = (e - w) * 111320 * math.cos(lat_mitja)
    alt_m = (merc_y(n) - merc_y(s)) * 6378137 * math.cos(lat_mitja)
    px_w, px_h = ample_m / MIDA_PIXEL_NEU, alt_m / MIDA_PIXEL_NEU
    cols, files = max(1, math.ceil(px_w / MAX_PECA)), max(1, math.ceil(px_h / MAX_PECA))
    dim_w, dim_h = int(round(px_w / cols)), int(round(px_h / files))
    ys = [merc_y(s) + (merc_y(n) - merc_y(s)) * k / files for k in range(files + 1)]
    xs = [w + (e - w) * k / cols for k in range(cols + 1)]
    os.makedirs(os.path.join(ARREL, 'dades', 'neu'), exist_ok=True)
    parts = []
    for fi in range(files):
        for co in range(cols):
            ps, pn, pw, pe = lat_merc(ys[fi]), lat_merc(ys[fi + 1]), xs[co], xs[co + 1]
            regio = ee.Geometry.Rectangle([pw, ps, pe, pn], 'EPSG:4326', False)
            fitxer = 'dades/neu/neu_%d_%d.png' % (fi, co)
            amb_reintents(lambda: baixa_miniatura(capa, {'region': regio, 'dimensions': '%dx%d' % (dim_w, dim_h),
                                                         'format': 'png', 'crs': 'EPSG:3857'}, fitxer),
                          'peça %s' % fitxer, intents=3)
            parts.append({'fitxer': fitxer, 'limits': [[ps, pw], [pn, pe]]})
    return parts


def zones_geojson(c):
    """dades/zones.geojson amb el contorn simplificat de cada zona i el seu nom."""
    fc = ee.FeatureCollection(ZONES).map(lambda f: ee.Feature(f.geometry().simplify(150)))
    gj = fc.getInfo()

    def arrodoneix(x):
        return [arrodoneix(y) for y in x] if isinstance(x, list) else round(x, 5)
    feats = []
    for i, f in enumerate(gj.get('features', [])):
        g = f['geometry']
        g['coordinates'] = arrodoneix(g['coordinates'])
        nom = c['noms_zones'][i] if i < len(c['noms_zones']) else 'Zona %d' % (i + 1)
        feats.append({'type': 'Feature', 'properties': {'nom': nom}, 'geometry': g})
    with open(os.path.join(ARREL, 'dades', 'zones.geojson'), 'w', encoding='utf-8') as fh:
        json.dump({'type': 'FeatureCollection', 'features': feats}, fh, ensure_ascii=False, separators=(',', ':'))
    print('Desat dades/zones.geojson (%d zones).' % len(feats))


ABANS_MIN_VISIBLE = 90        # % de l'àrea visible perquè una imatge entri al comparador «Abans i ara» (si no, hi surten sobretot núvols)
ABANS_MIN_DIES = 5            # separació preferida entre l'«abans» i l'«ara»
ABANS_MAX_DIES = 21           # separació màxima: l'«abans» és un dia clar de les 3 setmanes anteriors


def _dies(a, b):
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def es_clara(data, visibles):
    return bool(data) and visibles.get(data, 0) >= ABANS_MIN_VISIBLE


def copia_mapa(entrada, prefix):
    """Copia els fitxers d'un mapa (tota l'àrea + zones) amb un altre nom, abans que es sobreescriguin."""
    ext = os.path.splitext(entrada['fitxer'])[1]
    nova = {'fitxer': 'dades/%s%s' % (prefix, ext), 'data': entrada['data'],
            'm': entrada.get('m'), 'mm': entrada.get('mm'), 'zones': {}}
    shutil.copyfile(os.path.join(ARREL, entrada['fitxer']), os.path.join(ARREL, nova['fitxer']))
    for i, (nom, f) in enumerate(sorted((entrada.get('zones') or {}).items()), start=1):
        desti = 'dades/%s_z%d%s' % (prefix, i, os.path.splitext(f)[1])
        shutil.copyfile(os.path.join(ARREL, f), os.path.join(ARREL, desti))
        nova['zones'][nom] = desti
    return nova


def roda_abans_ara(data, mapa_vell, visibles):
    """Comparador «Abans i ara»: només dies clars (>= ABANS_MIN_VISIBLE % visible).
    'clara' = última imatge clara, si la nova no ho és (així l'«ara» no surt tapat de núvols);
    'anterior' = la imatge clara d'abans. Es copien els fitxers abans que el mapa nou els sobreescrigui."""
    res = {}
    ant = mapa_vell.get('anterior')
    if ant and not es_clara(ant.get('data'), visibles):
        ant = None
    if es_clara(mapa_vell.get('data'), visibles):
        darrera = mapa_vell
    elif mapa_vell.get('clara') and es_clara(mapa_vell['clara'].get('data'), visibles):
        darrera = mapa_vell['clara']
    else:
        darrera = None
    if es_clara(data, visibles):
        # La nova és clara: la clara d'abans passa a ser l'«abans», tret que sigui massa recent
        # i ja n'hi hagi una de bona (així l'«abans» no queda a un o dos dies de l'«ara»)
        ant_bona = ant and 0 < _dies(ant['data'], data) <= ABANS_MAX_DIES
        if darrera and darrera['data'] != data and not (_dies(darrera['data'], data) < ABANS_MIN_DIES and ant_bona):
            res['anterior'] = copia_mapa(darrera, 'mapa_anterior')
        elif ant:
            res['anterior'] = ant
    else:
        if darrera is mapa_vell:
            res['clara'] = copia_mapa(darrera, 'mapa_clara')
        elif darrera:
            res['clara'] = darrera
        if ant:
            res['anterior'] = ant
    return res


def fes_mapes_dia(c, data, prefix):
    """Mapa d'un dia concret (tota l'àrea + zones) amb un prefix propi; per al comparador «Abans i ara»."""
    nova = {'fitxer': 'dades/%s.jpg' % prefix, 'data': data, 'm': VERSIO_MAPA, 'mm': VERSIO_MASCARA, 'zones': {}}
    amb_reintents(lambda: mapa_neu(c, data, nova['fitxer']), 'mapa del %s' % data, intents=3)
    for i, nom in enumerate(c['noms_zones'], start=1):
        f = 'dades/%s_z%d.jpg' % (prefix, i)
        try:
            amb_reintents(lambda: mapa_neu(c, data, f, zona=i), 'mapa de %s del %s' % (nom, data), intents=3)
            nova['zones'][nom] = f
        except Exception as e:
            print('No s\'ha pogut fer el mapa de %s del %s: %s' % (nom, data, e))
    return nova


def completa_abans_ara(c, mapa, visibles):
    """Si el comparador no té una parella de dies clars (o els mapes són d'una versió antiga), la refà:
    l'«abans» és el dia clar més recent d'entre 5 i 21 dies abans de l'«ara» (o, si no n'hi ha, de menys de 5).
    Només crida l'Earth Engine quan cal (uns quants mapes petits)."""
    versio = lambda e: e.get('m') == VERSIO_MAPA and e.get('mm') == VERSIO_MASCARA
    clara = mapa.get('clara')
    if es_clara(mapa.get('data'), visibles):
        mapa.pop('clara', None)
        ara = mapa
    elif clara and es_clara(clara.get('data'), visibles):
        if not versio(clara):
            clara = mapa['clara'] = fes_mapes_dia(c, clara['data'], 'mapa_clara')
        ara = clara
    else:
        mapa.pop('clara', None)
        return mapa                       # cap «ara» clar: el comparador s'amaga
    ant = mapa.get('anterior')
    if ant and es_clara(ant.get('data'), visibles) and 0 < _dies(ant['data'], ara['data']) <= ABANS_MAX_DIES:
        if not versio(ant):
            mapa['anterior'] = fes_mapes_dia(c, ant['data'], 'mapa_anterior')
        return mapa
    cands = [d for d in visibles if es_clara(d, visibles) and 0 < _dies(d, ara['data']) <= ABANS_MAX_DIES]
    if not cands:
        mapa.pop('anterior', None)
        return mapa
    lluny = [d for d in cands if _dies(d, ara['data']) >= ABANS_MIN_DIES]
    dia = max(lluny or cands)
    print('Comparador «Abans i ara»: es fa el mapa del %s (%d %% visible).' % (dia, visibles[dia]))
    mapa['anterior'] = fes_mapes_dia(c, dia, 'mapa_anterior')
    return mapa


def mapes_neu(c, data, mapa_vell, visibles=None):
    """Mapa de tota l'àrea i un d'ampliat per a cada zona. Si un falla, es conserva l'anterior."""
    vell = mapa_vell if mapa_vell and mapa_vell.get('data') == data else {}
    mapa = {'fitxer': 'dades/mapa_neu.jpg', 'data': data, 'm': VERSIO_MAPA, 'mm': VERSIO_MASCARA,
            'zones': dict(vell.get('zones') or {})}
    # Comparador «Abans i ara» (només dies clars): es guarden les imatges que calen abans de sobreescriure el mapa
    if mapa_vell and mapa_vell.get('data') != data:
        try:
            mapa.update(roda_abans_ara(data, mapa_vell, visibles or {}))
        except OSError as e:
            print('No s\'ha pogut guardar la imatge anterior: %s' % e)
    elif mapa_vell:
        mapa.update({k: mapa_vell[k] for k in ('anterior', 'clara') if mapa_vell.get(k)})
    try:
        amb_reintents(lambda: mapa_neu(c, data, mapa['fitxer']), 'mapa de neu', intents=3)
        versio_petita(mapa['fitxer'], 'dades/mapa_neu_petit.jpg')
    except Exception as e:      # el mapa és opcional
        print('No s\'ha pogut fer el mapa de neu: %s' % e)
        return mapa_vell
    try:
        mapa['limits'], parts = amb_reintents(lambda: capes_mapa(c, data), 'capes del mapa interactiu', intents=3)
        mapa['capes'] = {'rgb': 'dades/mapa_rgb.jpg', 'neu': 'dades/mapa_neu_capa.png', 'neu_parts': parts}
        if os.path.exists(os.path.join(ARREL, 'dades', 'zones.geojson')):
            fes_portada(mapa['limits'])      # fons nítid de la portada, en local a partir de les capes
    except Exception as e:
        print('No s\'han pogut fer les capes del mapa interactiu: %s' % e)
    try:
        if not os.path.exists(os.path.join(ARREL, 'dades', 'zones.geojson')) or mapa_vell is None or not mapa_vell.get('capes'):
            amb_reintents(lambda: zones_geojson(c), 'contorns de les zones', intents=3)
    except Exception as e:
        print('No s\'han pogut desar els contorns de les zones: %s' % e)
    for i, nom in enumerate(c['noms_zones'], start=1):
        fitxer = 'dades/mapa_neu_z%d.jpg' % i
        try:
            amb_reintents(lambda: mapa_neu(c, data, fitxer, zona=i), 'mapa de %s' % nom, intents=3)
            mapa['zones'][nom] = fitxer
        except Exception as e:
            print('No s\'ha pogut fer el mapa de %s: %s' % (nom, e))
    return mapa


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

    # La corba no pot posar la cota per sobre del terreny observat: si la franja més alta amb dades no arriba
    # al 50 %, la cota del 50 % seria una extrapolació (p. ex. 3.050 m en una zona que no passa de 2.910 m)
    sostre = max(b['cotaMin'] + PAS for b in p if b['obs'] >= MIN_HA_AJUST)
    sw = sum(w for _, _, w in punts)
    mitja = sum(w * y for _, y, w in punts) / sw
    sst = sum(w * (y - mitja) ** 2 for _, y, w in punts)
    z50 = (millor['z0'] - millor['s'] * math.log(millor['A'] / 50 - 1)) if millor['A'] > 50 else None
    if z50 is not None and z50 > sostre:
        z50 = None                       # «el % nevat no arriba al 50 %»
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


def perfils_dia(files, noms_zones):
    """Perfil compacte (% nevat enter per franja: total, N, E, S, O) de cada zona, per a dades/perfils.json."""
    def llista(p):
        return [round(100 * b['neu'] / b['obs']) if b['obs'] >= MIN_HA_GRAFIC else None for b in p]

    def zona(filtre):
        p = perfil(files, filtre)
        if sum(b['tot'] for b in p) == 0:
            return None
        return [llista(p)] + [llista(perfil(files, lambda f, o=o: filtre(f) and f['orient'] == o))
                              for o in range(1, 5)]
    sortida = {'Tota l\'àrea': zona(lambda f: True)}
    for i, nom in enumerate(noms_zones, start=1):
        sortida[nom] = zona(lambda f, i=i: f['zona'] == i)
    return {k: v for k, v in sortida.items() if v}


def resultat_dia(files, noms_zones, data, vis, amb_perfil=False):
    zones = {'Tota l\'àrea': resum_zona(files, lambda f: True, amb_perfil)}
    for i, nom in enumerate(noms_zones, start=1):
        z = resum_zona(files, lambda f, i=i: f['zona'] == i, amb_perfil)
        if z:
            zones[nom] = z
    return {'data': data, 'visible': round(vis * 100), 'm': VERSIO_MASCARA, 'zones': zones}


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
        json.dump(contingut, f, ensure_ascii=False, separators=(',', ':'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--des', help='data inicial AAAA-MM-DD (recalcula des d\'aquí)')
    ap.add_argument('--temporada', type=int,
                    help='any d\'inici d\'una temporada sencera (p. ex. 2019 = 1 nov. 2019 - 1 juny 2020); '
                         'no fa res si ja està calculada')
    args = ap.parse_args()

    serie = llegeix(F_SERIE, {})
    if serie.get('exemple'):            # les dades d'exemple es descarten en la primera execució real
        serie = {}
    registres = {r['data']: r for r in serie.get('dies', [])}
    perfils = llegeix(F_PERFILS, {}).get('dies', {})

    avui = dt.date.today()
    fi = avui
    if args.temporada:
        inici = dt.date(args.temporada, *INICI_TEMPORADA)
        fi = min(avui, dt.date(args.temporada + 1, *FI_TEMPORADA))
        ja = [k for k in registres if inici.isoformat() <= k <= fi.isoformat()]
        if len(ja) >= 10 and all(k in perfils and registres[k].get('m') == VERSIO_MASCARA for k in ja):
            print('La temporada %d-%d ja té %d dies calculats: no es recalcula.' % (args.temporada, args.temporada + 1, len(ja)))
            return 0
    elif args.des:
        inici = dt.date.fromisoformat(args.des)
    elif registres:
        inici = dt.date.fromisoformat(max(registres)) + dt.timedelta(days=1)
    else:                               # sense dades reals: tota la temporada (des de l'1 de novembre)
        inici = dt.date(avui.year if avui.month >= 11 else avui.year - 1, *INICI_TEMPORADA)
    print('Cercant imatges entre %s i %s…' % (inici, fi))
    fi = fi + dt.timedelta(days=1)

    inicia_ee()
    c = capes()
    dies = fraccions_visibles(c, inici.isoformat(), fi.isoformat())
    candidats = [(d, f or 0) for d, f in dies
                 if (f or 0) >= MIN_VISIBLE and dins_temporada(d)]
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
        perfils[data] = perfils_dia(files, c['noms_zones'])
        ultim = (files, data, vis)
        nous += 1
        print('  %s · visible %d %% · cota %s' % (data, round(vis * 100),
              registres[data]['zones']['Tota l\'àrea']['cota_text']))

    for k in [k for k in registres if not dins_temporada(k)]:    # fora de l'1 nov. - 1 juny
        del registres[k]
    for k in [k for k in perfils if k not in registres]:
        del perfils[k]

    zones_noves = ['Tota l\'àrea'] + c['noms_zones']
    zones_velles = serie.get('zones') or []
    if zones_velles and zones_velles != zones_noves and len(zones_velles) == len(zones_noves):
        canvi = dict(zip(zones_velles, zones_noves))
        for r in registres.values():
            r['zones'] = {canvi.get(k, k): v for k, v in r['zones'].items()}
        for k in perfils:
            perfils[k] = {canvi.get(z, z): v for z, v in perfils[k].items()}

    ultim_amb_perfil = resultat_dia(ultim[0], c['noms_zones'], ultim[1], ultim[2], amb_perfil=True) if ultim else None
    ara = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    desa(F_SERIE, {
        'actualitzat': ara,
        'parametres': dict(PAR, escala_m=ESCALA, min_visible=MIN_VISIBLE,
                           cota_min=COTA_MIN, cota_max=COTA_MAX, pas=PAS),
        'zones': zones_noves,
        'dies': [registres[k] for k in sorted(registres)],
    })
    desa(F_PERFILS, {
        'franges': ['%d-%d' % (COTA_MIN + i * PAS, COTA_MIN + (i + 1) * PAS) for i in range(N_FRANGES)],
        'ordre': ['total', 'N', 'E', 'S', 'O'],
        'dies': {k: perfils[k] for k in sorted(perfils)},
    })
    actual = llegeix(F_ACTUAL, None)
    if actual and actual.get('exemple'):
        actual = None
    mapa_vell = (actual or {}).get('mapa')
    if ultim_amb_perfil and (not actual or ultim_amb_perfil['data'] >= actual['data']):
        actual = ultim_amb_perfil
    elif actual and zones_velles != zones_noves and len(zones_velles) == len(zones_noves):
        canvi = dict(zip(zones_velles, zones_noves))
        actual['zones'] = {canvi.get(k, k): v for k, v in actual['zones'].items()}
    if actual:
        actual['mapa'] = mapa_vell
        visibles = {k: r.get('visible', 0) for k, r in registres.items()}
        if (not mapa_vell or mapa_vell.get('data') != actual['data'] or not mapa_vell.get('zones')
                or not mapa_vell.get('capes') or mapa_vell.get('m') != VERSIO_MAPA
                or mapa_vell.get('mm') != VERSIO_MASCARA            # la regla de neu ha canviat: el mapa també
                or not os.path.exists(F_MAPA)):
            actual['mapa'] = mapes_neu(c, actual['data'], mapa_vell, visibles)
        if actual.get('mapa'):
            try:
                actual['mapa'] = completa_abans_ara(c, actual['mapa'], visibles)
            except Exception as e:      # el comparador és opcional
                print('No s\'ha pogut completar el comparador «Abans i ara»: %s' % e)
        if not actual.get('mapa'):
            actual.pop('mapa', None)
        actual['actualitzat'] = ara
        desa(F_ACTUAL, actual)
    print('Fet: %d dies nous. Total a la sèrie: %d.' % (nous, len(registres)))


if __name__ == '__main__':
    sys.exit(main())
