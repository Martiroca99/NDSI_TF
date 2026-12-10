#!/usr/bin/env python3
"""
Afegeix al timelapse de la temporada un darrer fotograma amb la darrera imatge (la mateixa del mapa del dia,
de la targeta i del comparador «Abans i ara»), sense tornar a cridar Earth Engine.

Els fotogrames setmanals (scripts/timelapse_neu.py) són de diumenge i es calculen els dilluns: entre setmana,
l'últim fotograma pot ser de fins a 8 dies abans que la darrera imatge i, si mentrestant ha nevat o s'ha fos,
no s'assemblen. Aquest script fa el fotograma «ara» a partir de la capa de neu del mapa interactiu
(dades/mapa_neu_capa.png, mateixos límits i projecció que el timelapse) reduïda a la mida dels fotogrames.
On la darrera imatge no veu el terra (núvols), es conserva el que mostrava l'últim fotograma setmanal,
com fa el timelapse amb l'última observació clara.

Ús: python scripts/timelapse_ara.py      (després de scripts/actualitza_neu.py i de scripts/timelapse_neu.py)
"""
import datetime as dt
import glob
import json
import os
import sys

from PIL import Image

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ARREL, 'dades', 'timelapse')
F_INDEX = os.path.join(DIR, 'index.json')
F_ACTUAL = os.path.join(ARREL, 'dades', 'actual.json')
NEU = (29, 78, 216)           # blau de neu (1d4ed8), el mateix a la capa del mapa i al timelapse
DUBTE = (250, 204, 21)        # groc de «sense cap imatge clara» (facc15)
TOT = "Tota l'àrea"


def llegeix(fitxer):
    try:
        with open(fitxer, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def temporada(data):
    d = dt.date.fromisoformat(data)
    return d.year if d.month >= 10 else d.year - 1


def mascares(capa, mida):
    """Fracció de cada píxel del fotograma coberta per neu i per «no vist» a la capa del mapa (3x més gran)."""
    rgba = capa.convert('RGBA')
    px = rgba.get_flattened_data() if hasattr(rgba, 'get_flattened_data') else rgba.getdata()
    neu, dubte = [], []
    for r, g, b, a in px:
        neu.append(255 if a > 127 and (r, g, b) == NEU else 0)
        dubte.append(255 if a > 0 and (r, g, b) == DUBTE else 0)
    m_neu, m_dubte = Image.new('L', rgba.size), Image.new('L', rgba.size)
    m_neu.putdata(neu)
    m_dubte.putdata(dubte)
    return m_neu.resize(mida, Image.BOX), m_dubte.resize(mida, Image.BOX)


def fotograma(capa, anterior, mida):
    """Imatge RGBA del fotograma: neu on la darrera imatge en veu; on no veu res, el fotograma setmanal anterior."""
    m_neu, m_dubte = mascares(capa, mida)
    prev = anterior.convert('RGBA').resize(mida, Image.NEAREST) if anterior is not None else None
    sortida = Image.new('RGBA', mida, (0, 0, 0, 0))
    n, d = m_neu.load(), m_dubte.load()
    o = sortida.load()
    p = prev.load() if prev is not None else None
    w, h = mida
    for y in range(h):
        for x in range(w):
            if n[x, y] >= 128:
                o[x, y] = NEU + (255,)
            elif d[x, y] >= 128 and p is not None:
                o[x, y] = p[x, y]
            elif d[x, y] >= 128:
                o[x, y] = DUBTE + (140,)
    return sortida


def desa_paleta(im, ruta):
    colors = [c for _, c in (im.getcolors(256) or [])]
    if not colors:
        im.save(ruta, format='PNG', optimize=True)
        return
    idx = {c: i for i, c in enumerate(colors)}
    pal = Image.new('P', im.size)
    px = im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()
    pal.putdata([idx[c] for c in px])
    pal.putpalette([v for c in colors for v in c[:3]])
    pal.save(ruta, format='PNG', optimize=True, transparency=bytes(c[3] for c in colors))


def mateixos_limits(a, b, tol=1e-6):
    try:
        return all(abs(a[i][j] - b[i][j]) < tol for i in range(2) for j in range(2))
    except (TypeError, IndexError):
        return False


def main():
    idx = llegeix(F_INDEX)
    actual = llegeix(F_ACTUAL)
    if not idx or not actual:
        print('Falta dades/timelapse/index.json o dades/actual.json: res a fer.')
        return 0
    mapa = actual.get('mapa') or {}
    data = mapa.get('data') or actual.get('data')
    f_capa = (mapa.get('capes') or {}).get('neu')
    any_ = str(temporada(data)) if data else None

    # Es treu el fotograma «ara» que hi hagués (es torna a fer a sota si encara cal)
    for clau, fotos in idx.get('temporades', {}).items():
        idx['temporades'][clau] = [f for f in fotos if not f.get('ara')]
        for f in idx['temporades'][clau]:
            f.pop('amaga', None)
    vells = set(glob.glob(os.path.join(DIR, '*', 'ara_*.png')))

    fotos = idx.get('temporades', {}).get(any_) or []
    motiu = None
    if not data or not f_capa or not os.path.exists(os.path.join(ARREL, f_capa)):
        motiu = 'no hi ha capa de neu del mapa'
    elif not fotos:
        motiu = 'encara no hi ha fotogrames setmanals d\'aquesta temporada'
    elif not mateixos_limits(mapa.get('limits'), idx.get('limits')):
        motiu = 'la capa del mapa i el timelapse no tenen els mateixos límits'

    if motiu is None:
        mida = tuple(idx['mida'])
        # Perquè el timelapse acabi sempre amb la mateixa imatge que la targeta i «Abans i ara», els fotogrames
        # setmanals del mateix dia o posteriors a la darrera imatge no es mostren (tornen quan hi ha imatge nova).
        for f in fotos:
            if f['d'] >= data:
                f['amaga'] = True
        abans = [f for f in fotos if not f.get('amaga')]
        f_ant = os.path.join(ARREL, abans[-1]['f']) if abans else ''
        anterior = Image.open(f_ant) if f_ant and os.path.exists(f_ant) else None
        im = fotograma(Image.open(os.path.join(ARREL, f_capa)), anterior, mida)
        rel = 'dades/timelapse/%s/ara_%s.png' % (any_, data)
        desa_paleta(im, os.path.join(ARREL, rel))
        vells.discard(os.path.join(ARREL, rel))
        zona = (actual.get('zones') or {}).get(TOT) or {}
        vis = actual.get('visible')
        fotos.append({'d': data, 'f': rel, 'm': actual.get('m'), 'ara': True,
                      'neu_ha': zona.get('neu_est_ha', zona.get('neu_obs_ha')),
                      'vist': round(vis / 100, 3) if isinstance(vis, (int, float)) else None})
        idx['temporades'][any_] = sorted(fotos, key=lambda f: (f['d'], bool(f.get('ara'))))
        print('Fotograma «ara» del timelapse: %s · neu %s ha.' % (data, fotos[-1]['neu_ha']))
    else:
        print('Sense fotograma «ara»: %s.' % motiu)

    for f in vells:
        os.remove(f)
    with open(F_INDEX, 'w', encoding='utf-8') as f:
        json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
