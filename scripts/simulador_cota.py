"""Prepara les dades del simulador de cota de neu (muntanya.html#simulador).

S'executa una sola vegada (el relleu no canvia) i no fa servir Earth Engine:
  pip install rasterio shapely numpy scipy pillow
  python scripts/simulador_cota.py DIR_TIFS

DIR_TIFS ha de tenir les fulles del Copernicus DEM GLO-30 que cobreixen les zones
(N42 E000, E001, E002), descarregables lliurement de
https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N42_00_E00X_00_DEM/...

Genera a dades/cota/:
  relleu_1000.webp, relleu_2000.webp (WebP sense pèrdua)  mapa en EPSG:3857 retallat a les zones.
      Canal R = altitud codificada (0 = fora de l'àrea; v -> BASE + (v-1)*PAS m)
      Canal G = orientació (0 resta / pla, 1 nord, 2 sud)
      Canal B = zona (1..7, ordre de zones.geojson; 0 = fora)
  hipsometria.json  superfície (ha) per franja de PAS m, per zona i orientació,
      calculada a la resolució original (30 m) amb l'àrea real de cada píxel.
"""
import glob, io, json, os, sys
import numpy as np
import rasterio
from rasterio.merge import merge
from rasterio.features import rasterize
from rasterio.warp import reproject, Resampling, transform_bounds
from rasterio.transform import from_bounds
from shapely.geometry import shape
from PIL import Image
from scipy.ndimage import gaussian_filter

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SORTIDA = os.path.join(ARREL, 'dades', 'cota')
BASE, PAS = 570, 10            # 1 -> 570 m, 255 -> 3110 m
PENDENT_MIN = 5                # graus: per sota, terreny pla (sense orientació)
SUAVITZAT = 3                  # píxels (≈90 m): l'orientació és la del vessant, no la del microrelleu
LIMITS = (0.63, 42.11, 2.42, 42.87)  # W S E N, una mica més gran que les zones
AMPLADES = (1000, 2000)


def main(dir_tifs):
    zones = json.load(open(os.path.join(ARREL, 'dades', 'zones.geojson'), encoding='utf-8'))
    noms = [f['properties']['nom'] for f in zones['features']]
    fonts = [rasterio.open(f) for f in sorted(glob.glob(os.path.join(dir_tifs, '*.tif')))]
    dem, tr = merge(fonts, bounds=LIMITS)
    dem = dem[0].astype('float32')
    zid = rasterize([(shape(f['geometry']), i + 1) for i, f in enumerate(zones['features'])],
                    out_shape=dem.shape, transform=tr, fill=0, dtype='uint8')

    # Mida real de cada píxel (graus -> metres) i orientació
    files = np.arange(dem.shape[0])
    lat = tr.f + (files + 0.5) * tr.e
    dy = abs(tr.e) * 111320.0
    dx = tr.a * 111320.0 * np.cos(np.radians(lat))[:, None]
    gy, gx = np.gradient(gaussian_filter(dem, SUAVITZAT))                       # gy: cap al sud (files creixen), gx: cap a l'est
    dzdx = gx / dx
    dzdn = -gy / dy                                  # pendent cap al nord
    pendent = np.degrees(np.arctan(np.hypot(dzdx, dzdn)))
    aspecte = (np.degrees(np.arctan2(-dzdx, -dzdn)) + 360) % 360   # cap on mira el vessant (0 = N)
    orient = np.zeros(dem.shape, 'uint8')
    orient[(aspecte >= 315) | (aspecte < 45)] = 1
    orient[(aspecte >= 135) & (aspecte < 225)] = 2
    orient[pendent < PENDENT_MIN] = 0
    area_ha = (dx * dy / 1e4) * np.ones(dem.shape, 'float32')

    franja = np.clip(np.floor((dem - BASE) / PAS), 0, 254).astype('int32')
    n = 255

    def hipso(mascara):
        out = {}
        for k, o in (('resta', 0), ('N', 1), ('S', 2)):
            m = mascara & (orient == o)
            out[k] = [round(float(v), 1) for v in np.bincount(franja[m], weights=area_ha[m], minlength=n)]
        return out

    hips = {"Tota l'àrea": hipso(zid > 0)}
    for i, nom in enumerate(noms):
        hips[nom] = hipso(zid == i + 1)
    for nom, h in hips.items():
        tot = sum(sum(v) for v in h.values())
        print(f'{nom}: {tot / 100:.0f} km²')

    # Mapes per al navegador
    x0, y0, x1, y1 = transform_bounds('EPSG:4326', 'EPSG:3857', *LIMITS)
    os.makedirs(SORTIDA, exist_ok=True)
    for w in AMPLADES:
        h = round(w * (y1 - y0) / (x1 - x0))
        t = from_bounds(x0, y0, x1, y1, w, h)
        d = np.zeros((h, w), 'float32'); z = np.zeros((h, w), 'uint8'); o = np.zeros((h, w), 'uint8')
        kw = dict(src_transform=tr, src_crs='EPSG:4326', dst_transform=t, dst_crs='EPSG:3857')
        reproject(dem, d, resampling=Resampling.average, **kw)
        reproject(zid, z, resampling=Resampling.nearest, **kw)
        reproject(orient, o, resampling=Resampling.mode, **kw)
        r = np.clip(np.round((d - BASE) / PAS) + 1, 1, 255).astype('uint8')
        r[z == 0] = 0
        o[z == 0] = 0
        rgb = np.dstack([r, o, z])
        Image.fromarray(rgb, 'RGB').save(os.path.join(SORTIDA, f'relleu_{w}.webp'), lossless=True, quality=100, method=6)
        print(w, h, os.path.getsize(os.path.join(SORTIDA, f'relleu_{w}.webp')) // 1024, 'kB')

    json.dump({
        'font': 'Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 i © Airbus Defence and Space GmbH 2014-2018, proporcionat sota COPERNICUS per la Unió Europea i l\'ESA)',
        'base': BASE, 'pas': PAS,
        'limits': [[LIMITS[1], LIMITS[0]], [LIMITS[3], LIMITS[2]]],
        'mapes': {str(w): f'dades/cota/relleu_{w}.webp' for w in AMPLADES},
        'pendent_min': PENDENT_MIN,
        'zones': hips,
    }, open(os.path.join(SORTIDA, 'hipsometria.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('hipsometria.json', os.path.getsize(os.path.join(SORTIDA, 'hipsometria.json')) // 1024, 'kB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
