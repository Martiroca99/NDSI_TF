"""Targeta per a xarxes (og:image) amb les xifres de l'última imatge.

Genera img/og.jpg (català), img/og_es.jpg i img/og_en.jpg a partir de
dades/actual.json i dades/serie.json. No fa cap crida a Earth Engine.
També escriu dades/avui.json (uns pocs kB), les xifres d'avui per al widget incrustable (widget.html):
les mateixes que la portada, amb el % respecte a l'habitual calculat aquí una sola vegada.
El fons (cel + muntanyes) és xarxes/fons.png.

Ús: python xarxes/targeta.py
"""
import json
import os
from datetime import date

from PIL import Image, ImageDraw, ImageFont

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZONA = "Tota l'àrea"
PAS, N = 2, 106                       # com a index.html: un punt cada 2 dies de l'1 de nov. a l'1 de juny
MIN_PCT_COTA = 2
MIN_R2_COTA = 0.7          # com la portada (index.html): amb un ajust pitjor la cota no es mostra

MESOS = {
    'ca': ['de gener', 'de febrer', 'de març', "d'abril", 'de maig', 'de juny', 'de juliol', "d'agost",
           'de setembre', "d'octubre", 'de novembre', 'de desembre'],
    'es': ['de enero', 'de febrero', 'de marzo', 'de abril', 'de mayo', 'de junio', 'de julio', 'de agosto',
           'de septiembre', 'de octubre', 'de noviembre', 'de diciembre'],
    'en': ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
           'November', 'December'],
}
TXT = {
    'ca': {'sub': 'Pirineu de Catalunya · Sentinel-2', 'img': 'Imatge del {d}',
           'neu': 'superfície nevada', 'hab': "de l'habitual", 'cota': 'cota de neu',
           'sobre': 'per sobre', 'sota': 'per sota', 'dins': 'dins la mitjana', 'web': 'martiroca99.github.io/nivomarti'},
    'es': {'sub': 'Pirineo de Cataluña · Sentinel-2', 'img': 'Imagen del {d}',
           'neu': 'superficie nevada', 'hab': 'de lo habitual', 'cota': 'cota de nieve',
           'sobre': 'por encima', 'sota': 'por debajo', 'dins': 'dentro de la media', 'web': 'martiroca99.github.io/nivomarti/es/'},
    'en': {'sub': 'Catalan Pyrenees · Sentinel-2', 'img': 'Image from {d}',
           'neu': 'snow-covered area', 'hab': 'of usual', 'cota': 'snow line',
           'sobre': 'above usual', 'sota': 'below usual', 'dins': 'about usual', 'web': 'martiroca99.github.io/nivomarti/en/'},
}
TITOL = {'ca': 'La neu en xifres', 'es': 'La nieve en cifras', 'en': 'Snow in Numbers'}


def font(pes, mida):
    noms = {'b': ['Inter-Bold.otf', 'DejaVuSans-Bold.ttf'], 'm': ['Inter-Medium.otf', 'DejaVuSans.ttf'],
            'r': ['Inter-Regular.otf', 'DejaVuSans.ttf']}[pes]
    for d in ['/usr/share/fonts/opentype/inter', '/usr/share/fonts/truetype/dejavu']:
        for n in noms:
            p = os.path.join(d, n)
            if os.path.exists(p):
                return ImageFont.truetype(p, mida)
    return ImageFont.load_default(mida)


def temporada(d):
    a, m = int(d[:4]), int(d[5:7])
    return a if m >= 11 else a - 1          # any d'inici


def dies_des_1nov(d, a0):
    return (date.fromisoformat(d) - date(a0, 11, 1)).days


def interpolada(serie, a0):
    pts = [(dies_des_1nov(d['data'], a0), d['zones'][ZONA]['neu_est_ha']) for d in serie['dies']
           if temporada(d['data']) == a0 and ZONA in d['zones'] and d['zones'][ZONA].get('neu_est_ha') is not None]
    if len(pts) < 3:
        return None
    if pts[0][0] > 0:
        pts.insert(0, (0, 0))
    out, j = [], 0
    for i in range(N + 1):
        x = i * PAS
        while j < len(pts) - 2 and pts[j + 1][0] < x:
            j += 1
        a, b = pts[j], pts[j + 1]
        if x < pts[0][0] or x > pts[-1][0]:
            out.append(None)
            continue
        out.append(a[1] if b[0] == a[0] else a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))
    return out


def respecte_habitual(serie, data):
    """El mateix % que la portada: última data de la temporada en curs vs. mitjana de les anteriors."""
    actual = temporada(data)
    anys = sorted({temporada(d['data']) for d in serie['dies']} - {actual})
    altres = [s for s in (interpolada(serie, a) for a in anys) if s]
    meva = interpolada(serie, actual) or []
    for k in range(len(meva) - 1, -1, -1):
        v = [s[k] for s in altres if s[k] is not None]
        if meva[k] is not None and len(v) >= 3 and sum(v):
            mitj = sum(v) / len(v)
            vk = sorted(v)       # terç central de les altres temporades (index.html, tercilsPct)
            terc = ([round(100 * vk[int((len(vk) - 1) / 3 + 0.5)] / mitj), round(100 * vk[int(2 * (len(vk) - 1) / 3 + 0.5)] / mitj)]
                    if len(vk) >= 5 else None)
            return round(100 * meva[k] / mitj), terc
    return None, None


def mostra_cota(z):
    """La mateixa regla que la portada: prou neu i un ajust prou bo."""
    return (z.get('pct_nevat') or 0) >= MIN_PCT_COTA and (z.get('r2') is None or z['r2'] >= MIN_R2_COTA)


def num(n, llengua):
    s = f'{round(n):,}'
    return s.replace(',', '.') if llengua != 'en' else s


def data_llarga(d, llengua):
    dt = date.fromisoformat(d)
    if llengua == 'en':
        return f'{dt.day} {MESOS["en"][dt.month - 1]} {dt.year}'
    return f'{dt.day} {MESOS[llengua][dt.month - 1]} de {dt.year}'


def pinta(llengua, act, hab, terc, fons):
    t = TXT[llengua]
    im = fons.copy()
    dr = ImageDraw.Draw(im)
    z = act['zones'][ZONA]
    blanc, suau, neu = (255, 255, 255), (198, 216, 240), (143, 193, 255)

    dr.text((80, 62), TITOL[llengua], font=font('b', 58), fill=blanc)
    dr.text((82, 140), t['sub'] + ' · ' + t['img'].format(d=data_llarga(act['data'], llengua)), font=font('m', 25), fill=suau)

    caixes = [(num(z['neu_est_ha'] / 100, llengua) + ' km²', t['neu'] + (f" · {str(z['pct_nevat']).replace('.', ',') if llengua != 'en' else z['pct_nevat']} %" if z.get('pct_nevat') is not None else ''))]
    if hab is not None:
        lo, hi = terc if terc else (85, 115)     # la mateixa regla que la portada (judiciHabitual)
        estat = t['sobre'] if hab > hi else t['sota'] if hab < lo else t['dins']
        caixes.append((f'{hab} %', f"{t['hab']} · {estat}"))
    if mostra_cota(z):
        caixes.append((num(z['cota'], llengua) + ' m' if z.get('cota') else z.get('cota_text', '–'), t['cota']))

    x, y0 = 80, 205
    fb, fe = font('b', 60), font('m', 22)
    amples = [max(dr.textlength(v, font=fb), dr.textlength(e, font=fe)) for v, e in caixes]
    sep = (1200 - 160 - sum(amples)) / max(len(caixes) - 1, 1)
    sep = min(sep, 90)
    for (v, e), a in zip(caixes, amples):
        dr.text((x, y0), v, font=fb, fill=blanc)
        dr.text((x + 2, y0 + 76), e, font=fe, fill=neu)
        x += a + sep
    w = dr.textlength(t['web'], font=font('m', 22))
    dr.text((1200 - 40 - w, 600 - 6), t['web'], font=font('m', 22), fill=(40, 70, 110), anchor='ls')
    return im.convert('RGB')


def main():
    act = json.load(open(os.path.join(ARREL, 'dades', 'actual.json'), encoding='utf-8'))
    serie = json.load(open(os.path.join(ARREL, 'dades', 'serie.json'), encoding='utf-8'))
    # Com la portada (dinsTemporada): només 1 de novembre – 1 de juny, perquè el % sigui exactament el mateix
    serie['dies'] = [d for d in serie['dies'] if int(d['data'][5:7]) >= 11 or int(d['data'][5:7]) <= 5 or d['data'][5:10] == '06-01']
    hab, terc = respecte_habitual(serie, act['data'])
    fons = Image.open(os.path.join(ARREL, 'xarxes', 'fons.png')).convert('RGB')
    for ll, nom in [('ca', 'og.jpg'), ('es', 'og_es.jpg'), ('en', 'og_en.jpg')]:
        pinta(ll, act, hab, terc, fons).save(os.path.join(ARREL, 'img', nom), quality=86, optimize=True, progressive=True)
    avui = {'data': act['data'], 'actualitzat': act.get('actualitzat'), 'habitual': hab, 'zones': {}}
    for nom, z in act['zones'].items():
        avui['zones'][nom] = {'km2': round(z['neu_est_ha'] / 100) if z.get('neu_est_ha') is not None else None,
                              'pct_nevat': z.get('pct_nevat'),
                              'cota': z.get('cota') if mostra_cota(z) else None,
                              # part visible de la zona (per a l'indicador de confiança, com a la portada)
                              'visible': act.get('visible') if nom == "Tota l'àrea" or z.get('pct_sense_dades') is None
                              else round(100 - z['pct_sense_dades'])}
    with open(os.path.join(ARREL, 'dades', 'avui.json'), 'w', encoding='utf-8') as fh:
        json.dump(avui, fh, ensure_ascii=False, separators=(',', ':'))
    print('Targeta feta:', act['data'], 'habitual', hab)


if __name__ == '__main__':
    main()
