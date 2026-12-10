"""Imatges de fons de la portada d'entrada (index.html), fetes en local sense Earth Engine.

Parteix de les capes del mapa interactiu que ja es baixen cada dia (dades/mapa_rgb.jpg i
dades/mapa_neu_capa.png, 3000 px, Web Mercator) i hi pinta el mateix estil que dades/mapa_neu.jpg:
neu en cian translúcid, fora de les zones enfosquit i la vora de les zones en blanc.

En surten tres WebP, perquè la portada es vegi nítida a cada pantalla sense pesar de més:
  dades/portada_alta.webp   retall vertical (3:5) a resolució completa, centrat on hi ha més neu (mòbil)
  dades/portada_ampla.webp  tota l'àrea a 2000 px (ordinador)
  dades/portada_gran.webp   tota l'àrea a 3000 px (pantalles grans o d'alta densitat)

Ús independent:  python scripts/portada.py
"""
import json
import math
import os

try:
    from PIL import Image, ImageDraw
except ImportError:     # pragma: no cover
    Image = None

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Colors de dades/mapa_neu_capa.png -> com es pinten a la portada (igual que mapa_neu.jpg)
NEU_CAPA = (0x1d, 0x4e, 0xd8)
NEU_PORTADA = (0x22, 0xd3, 0xee, int(.55 * 255))
CLAPES_CAPA = (0x93, 0xc5, 0xfd)
CLAPES_PORTADA = (0x93, 0xc5, 0xfd, int(.55 * 255))
FORA = (0x0b, 0x14, 0x24, int(.6 * 255))
VORA = (255, 255, 255, int(.6 * 255))

SORTIDES = {'alta': 'dades/portada_alta.webp', 'ampla': 'dades/portada_ampla.webp',
            'gran': 'dades/portada_gran.webp'}


def _pixels(im):
    return im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()


def _merc_y(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def composicio(rgb, capa, zones, limits):
    """Imatge RGB amb l'estil de mapa_neu.jpg a la mida de les capes."""
    (s, w), (n, e) = limits
    W, H = rgb.size
    y0, y1 = _merc_y(n), _merc_y(s)

    def px(lon, lat):
        return ((lon - w) / (e - w) * W, (y0 - _merc_y(lat)) / (y0 - y1) * H)

    # Capa de neu: el blau passa a cian translúcid i les clapes es fan translúcides; el groc (dubte) es manté
    capa = capa.convert('RGBA')
    dades = _pixels(capa)
    nova = []
    for p in dades:
        if p[3] == 0:
            nova.append(p)
        elif p[:3] == NEU_CAPA:
            nova.append(NEU_PORTADA)
        elif p[:3] == CLAPES_CAPA:
            nova.append(CLAPES_PORTADA)
        else:
            nova.append(p)
    capa.putdata(nova)
    im = Image.alpha_composite(rgb.convert('RGBA'), capa)

    # Fora de les zones, enfosquit; i la vora de cada zona en blanc
    dins = Image.new('L', (W, H), 0)
    vores = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d_dins, d_vores = ImageDraw.Draw(dins), ImageDraw.Draw(vores)
    gruix = max(1, round(W / 1600))
    for f in zones.get('features', []):
        g = f['geometry']
        poligons = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        for pol in poligons:
            for k, anell in enumerate(pol):
                punts = [px(lon, lat) for lon, lat in anell]
                d_dins.polygon(punts, fill=255 if k == 0 else 0)
                d_vores.line(punts + punts[:1], fill=VORA, width=gruix)
    fosc = Image.new('RGBA', (W, H), FORA)
    fosc.putalpha(dins.point(lambda v: 0 if v else FORA[3]))
    im = Image.alpha_composite(im, fosc)
    im = Image.alpha_composite(im, vores)
    return im.convert('RGB'), capa


def retall_vertical(capa, H, proporcio=0.6):
    """Columna d'inici del retall vertical que conté més neu (amb una mica de preferència pel centre)."""
    W = capa.size[0]
    ample = min(W, round(H * proporcio))
    alfa = capa.split()[3].resize((W // 10, 1), Image.BOX)       # quantitat de capa per columna
    col = list(_pixels(alfa))
    a = ample // 10
    millor, inici = -1, 0
    for x in range(0, len(col) - a + 1):
        centre = 1 - abs((x + a / 2) / len(col) - .5)          # 0.5 .. 1
        v = sum(col[x:x + a]) * (.8 + .2 * centre)
        if v > millor:
            millor, inici = v, x * 10
    return inici, ample


def fes_portada(limits, arrel=ARREL):
    """Desa les tres imatges de la portada. limits: [[sud, oest], [nord, est]] de les capes."""
    if Image is None:
        return False
    try:
        rgb = Image.open(os.path.join(arrel, 'dades', 'mapa_rgb.jpg')).convert('RGB')
        capa = Image.open(os.path.join(arrel, 'dades', 'mapa_neu_capa.png'))
        with open(os.path.join(arrel, 'dades', 'zones.geojson'), encoding='utf-8') as fh:
            zones = json.load(fh)
        if capa.size != rgb.size:
            capa = capa.resize(rgb.size, Image.NEAREST)
        im, capa_rgba = composicio(rgb, capa, zones, limits)
        W, H = im.size
        x, ample = retall_vertical(capa_rgba, H)
        alta = im.crop((x, 0, x + ample, H))
        ampla = im.resize((2000, round(H * 2000 / W)), Image.LANCZOS) if W > 2000 else im
        for clau, img, q in (('alta', alta, 64), ('ampla', ampla, 68), ('gran', im, 64)):
            ruta = os.path.join(arrel, SORTIDES[clau])
            img.save(ruta, format='WEBP', quality=q, method=6)
            print('Desat %s (%dx%d, %d kB).' % (SORTIDES[clau], img.size[0], img.size[1], os.path.getsize(ruta) // 1024))
        return True
    except Exception as e:      # la portada és opcional: si falla, el web fa servir mapa_neu.jpg
        print('No s\'ha pogut fer la portada: %s' % e)
        return False


if __name__ == '__main__':
    with open(os.path.join(ARREL, 'dades', 'actual.json'), encoding='utf-8') as fh:
        actual = json.load(fh)
    fes_portada(actual['mapa']['limits'])
