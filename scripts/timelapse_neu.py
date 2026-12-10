#!/usr/bin/env python3
"""
Timelapse del mantell nival: un mapa de neu per setmana de la temporada (Sentinel-2 · NDSI · Cloud Score+).

Cada fotograma correspon a un diumenge i mostra, per a cada píxel, l'última observació clara (sense núvol)
dels FINESTRA dies anteriors: així els núvols d'un dia concret gairebé no deixen forats. La classificació de neu
és la mateixa que la del càlcul principal (scripts/actualitza_neu.py: es_neu i clar_de).

Desa
  dades/timelapse/fons.jpg              -> relleu ombrejat amb el contorn de l'àmbit i de les zones (una sola vegada)
  dades/timelapse/<any>/<data>.png      -> capa de neu de cada setmana (PNG de paleta, transparent on no hi ha neu)
  dades/timelapse/index.json            -> llista de fotogrames per temporada, amb la superfície nevada

Ús:
  python scripts/timelapse_neu.py                        # temporada en curs (només els fotogrames que falten)
  python scripts/timelapse_neu.py --temporada 2025       # temporada 2025-26
  python scripts/timelapse_neu.py --temporada 2025 --forca
"""
import argparse
import datetime as dt
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ee  # noqa: E402
import actualitza_neu as an  # noqa: E402

ARREL = an.ARREL
DIR = os.path.join(ARREL, 'dades', 'timelapse')
F_INDEX = os.path.join(DIR, 'index.json')
VERSIO_FONS = 2             # augmenta-la per refer només el fons
VERSIO = 1                  # augmenta-la per refer tots els fotogrames (p. ex. si canvia el dibuix)
FINESTRA = 14               # dies enrere on es busca l'última observació clara de cada píxel
AMPLE = 1000                # píxels d'amplada dels fotogrames (prou per al mòbil i lleuger)
REFRESCA_DIES = 10          # els fotogrames d'aquests darrers dies es tornen a calcular (imatges que arriben tard)
COLOR_NEU = '1d4ed8'        # el mateix blau que el mapa interactiu
COLOR_SENSE = an.COLOR_DUBTE


def temporada_en_curs(avui):
    return avui.year if avui.month >= 10 else avui.year - 1


def diumenges(any_, avui):
    """Diumenges de la temporada (des de la segona setmana de novembre fins a l'1 de juny), ja passats."""
    d = dt.date(any_, 11, 7)
    d += dt.timedelta(days=(6 - d.weekday()) % 7)
    fi = min(dt.date(any_ + 1, 6, 1), avui - dt.timedelta(days=1))
    sortida = []
    while d <= fi:
        sortida.append(d)
        d += dt.timedelta(days=7)
    return sortida


def limits_i_mida(c):
    coords = c['geom'].bounds().coordinates().get(0).getInfo()
    lons = [p[0] for p in coords]
    lats = [p[1] for p in coords]
    w, e, s, n = min(lons), max(lons), min(lats), max(lats)
    alt = AMPLE * (an.merc_y(n) - an.merc_y(s)) / math.radians(e - w)
    return (w, e, s, n), (AMPLE, int(round(alt)))


def params(lim, mida, fmt):
    w, e, s, n = lim
    return {'region': ee.Geometry.Rectangle([w, s, e, n], 'EPSG:4326', False),
            'dimensions': '%dx%d' % mida, 'format': fmt, 'crs': 'EPSG:3857'}


def fons(c, lim, mida):
    """Relleu ombrejat clar, l'exterior de l'àmbit enfosquit i el contorn de les zones."""
    dem = ee.Image('USGS/SRTMGL1_003').select('elevation')
    ombra = ee.Terrain.hillshade(dem, 315, 40)
    relleu = ombra.visualize(min=60, max=255, palette=['8b8f98', 'f5f5f4'])
    fora = ee.Image(1).clip(c['geom']).unmask(0, False).eq(0).selfMask().visualize(palette=['1e293b'], opacity=0.6)
    zones = ee.Image().byte().paint(ee.FeatureCollection(an.ZONES), 1, 1).visualize(palette=['475569'], opacity=0.8)
    ambit = ee.Image().byte().paint(ee.FeatureCollection(an.AOI), 1, 2).visualize(palette=['1e293b'])
    imatge = relleu.blend(fora).blend(zones).blend(ambit)
    an.baixa_miniatura(imatge, params(lim, mida, 'jpg'), 'dades/timelapse/fons.jpg')


def composicio(c, diumenge):
    """Última observació clara de cada píxel dins la finestra: banda 'neu' (1/0), emmascarada on no hi ha cap."""
    fi = ee.Date(diumenge.isoformat()).advance(1, 'day')
    inici = fi.advance(-FINESTRA, 'day')
    col = an.col_s2(c['geom'], inici, fi)

    def classifica(img):
        refl = img.select(['B2', 'B3', 'B4', 'B8', 'B11']).divide(10000).updateMask(an.clar_de(img))
        neu = an.es_neu(refl, c).rename('neu').toByte()
        t = ee.Image.constant(img.date().difference(inici, 'day')).toFloat().rename('t')
        return neu.addBands(t).updateMask(refl.select('B11').mask())

    return col.map(classifica).qualityMosaic('t').select('neu').clip(c['geom'])


def fotograma(c, diumenge, lim, mida, fitxer):
    neu = composicio(c, diumenge)
    vist = neu.mask().gt(0)
    capa = (vist.Not().selfMask().visualize(palette=[COLOR_SENSE], opacity=0.55)
            .blend(neu.selfMask().visualize(palette=[COLOR_NEU])))
    an.baixa_miniatura(capa.clip(c['geom']), params(lim, mida, 'png'), fitxer)

    pila = ee.Image.cat([
        neu.unmask(0).multiply(c['area_ha']).rename('neu_ha'),
        vist.unmask(0).multiply(c['area_ha']).rename('vist_ha'),
        c['area_ha'].rename('total_ha'),
    ]).updateMask(c['dins_rang'])
    res = pila.reduceRegion(reducer=ee.Reducer.sum(), geometry=c['geom'], scale=200, crs=an.CRS,
                            maxPixels=1e12, tileScale=8).getInfo()
    total = res.get('total_ha') or 0
    return {'neu_ha': round(res.get('neu_ha') or 0),
            'vist': round((res.get('vist_ha') or 0) / total, 3) if total else None}


def llegeix_index():
    try:
        with open(F_INDEX, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def desa_index(idx):
    os.makedirs(DIR, exist_ok=True)
    with open(F_INDEX, 'w', encoding='utf-8') as f:
        json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--temporada', type=int, help="any d'inici de la temporada (per defecte, l'actual)")
    ap.add_argument('--forca', action='store_true', help='torna a calcular tots els fotogrames de la temporada')
    args = ap.parse_args()

    avui = dt.datetime.now(dt.timezone.utc).date()
    any_ = args.temporada or temporada_en_curs(avui)
    dies = diumenges(any_, avui)
    print('Temporada %d-%d: %d setmanes.' % (any_, any_ + 1, len(dies)))
    if not dies:
        return 0

    os.makedirs(os.path.join(DIR, str(any_)), exist_ok=True)
    an.inicia_ee()
    c = an.capes()
    lim, mida = limits_i_mida(c)
    idx = llegeix_index()
    mateix_marc = idx.get('mida') == list(mida) and idx.get('v') == VERSIO
    if not mateix_marc:              # canvi de dibuix o d'àmbit: tots els fotogrames s'han de refer
        idx = {'temporades': {}}
    idx.update({'v': VERSIO, 'm': an.VERSIO_MASCARA, 'finestra': FINESTRA, 'mida': list(mida),
                'limits': [[lim[2], lim[0]], [lim[3], lim[1]]], 'fons': 'dades/timelapse/fons.jpg'})
    if not mateix_marc or idx.get('vf') != VERSIO_FONS or not os.path.exists(os.path.join(DIR, 'fons.jpg')):
        an.amb_reintents(lambda: fons(c, lim, mida), 'fons', intents=3)
        idx['vf'] = VERSIO_FONS
    desa_index(idx)

    vells = {f['d']: f for f in idx['temporades'].get(str(any_), []) if not f.get('ara')}
    fotos, errors = [], 0
    for d in dies:
        data = d.isoformat()
        fitxer = 'dades/timelapse/%d/%s.png' % (any_, data)
        vell = vells.get(data)
        fresc = (avui - d).days <= REFRESCA_DIES
        if (vell and not args.forca and not fresc and vell.get('m') == an.VERSIO_MASCARA
                and os.path.exists(os.path.join(ARREL, fitxer))):
            fotos.append(vell)
            continue
        try:
            xifres = an.amb_reintents(lambda: fotograma(c, d, lim, mida, fitxer), data, intents=3)
        except Exception as e:      # un fotograma que falla no atura la resta
            print('  %s: no s\'ha pogut calcular (%s)' % (data, e))
            errors += 1
            if vell:
                fotos.append(vell)
            continue
        f = dict({'d': data, 'f': fitxer, 'm': an.VERSIO_MASCARA}, **xifres)
        print('  %s · neu %s ha · vist %s %%' % (data, f['neu_ha'], '–' if f['vist'] is None else round(f['vist'] * 100)))
        fotos.append(f)
        idx['temporades'][str(any_)] = sorted(fotos, key=lambda x: x['d'])
        desa_index(idx)         # es desa a cada pas: si s'atura, no es perd la feina
    idx['temporades'][str(any_)] = sorted(fotos, key=lambda x: x['d'])
    desa_index(idx)
    print('Fet: %d fotogrames, %d errors.' % (len(fotos), errors))
    try:                        # torna a afegir el fotograma de la darrera imatge si és posterior a l'últim diumenge
        import timelapse_ara
        timelapse_ara.main()
    except Exception as e:      # opcional: no fa fallar el timelapse
        print('No s\'ha pogut afegir el fotograma de la darrera imatge: %s' % e)
    return 1 if errors > len(dies) // 2 else 0


if __name__ == '__main__':
    sys.exit(main())
