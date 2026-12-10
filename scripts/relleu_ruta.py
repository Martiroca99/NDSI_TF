"""Relleu de 30 m per a «Planifica la sortida» (muntanya.html#ruta).

S'executa una sola vegada (el relleu no canvia) i no fa servir Earth Engine:
  pip install rasterio numpy pillow
  python scripts/relleu_ruta.py DIR_TIFS

DIR_TIFS: fulles del Copernicus DEM GLO-30 N42 E000, E001 i E002
(https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N42_00_E00X_00_DEM/...).

Genera dades/relleu/r_FILA_COL.webp (peces de 512 x 512 píxels d'1 segon d'arc, ~30 m,
en coordenades geogràfiques, WebP sense pèrdua): altitud en metres = R * 256 + G.
El pendent i l'orientació es calculen al navegador a partir dels veïns.
Només es desen les peces amb terreny per sobre de 1.300 m; la llista és a dades/relleu/index.json.
"""
import glob, json, os, sys
import numpy as np
import rasterio
from rasterio.merge import merge
from PIL import Image

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SORTIDA = os.path.join(ARREL, 'dades', 'relleu')
LIMITS = (0.63, 42.11, 2.42, 42.87)   # W S E N, el mateix rectangle que el simulador
PECA = 512
ALT_MIN = 1300                        # una peça es desa si té almenys un 2 % del terreny per sobre d'això


def main(dir_tifs):
    fonts = [rasterio.open(f) for f in sorted(glob.glob(os.path.join(dir_tifs, '*.tif')))]
    dem, tr = merge(fonts, bounds=LIMITS)
    el = np.clip(np.round(dem[0]), 0, 65535).astype('uint16')
    os.makedirs(SORTIDA, exist_ok=True)
    H, W = el.shape
    peces = []
    for fy in range(0, (H + PECA - 1) // PECA):
        for cx in range(0, (W + PECA - 1) // PECA):
            t = el[fy * PECA:(fy + 1) * PECA, cx * PECA:(cx + 1) * PECA]
            if (t > ALT_MIN).mean() < 0.02:
                continue
            im = np.dstack([(t >> 8).astype('uint8'), (t & 255).astype('uint8'), np.zeros(t.shape, 'uint8')])
            Image.fromarray(im, 'RGB').save(os.path.join(SORTIDA, 'r_%d_%d.webp' % (fy, cx)), 'WEBP', lossless=True, quality=100, method=6)
            peces.append('%d_%d' % (fy, cx))
    json.dump({
        'font': "Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 i © Airbus Defence and Space GmbH 2014-2018, "
                "proporcionat sota COPERNICUS per la Unió Europea i l'ESA)",
        'oest': tr.c, 'nord': tr.f, 'pas_lon': tr.a, 'pas_lat': -tr.e, 'ample': W, 'alt': H, 'peca': PECA,
        'codi': 'altitud (m) = R * 256 + G', 'peces': peces
    }, open(os.path.join(SORTIDA, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('Desades %d peces a %s' % (len(peces), SORTIDA))


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1])
