"""Observacions de camp: llegeix les respostes APROVADES del formulari de Google (pestanya «Publiques»
del full de càlcul, publicada al web en CSV) i escriu dades/observacions.json i les fotos reduïdes a
dades/observacions/. Sense Earth Engine.

La URL del CSV és a dades/observacions-config.json ("csv"). Si és buida, no fa res.
Les fotos es baixen de Google Drive (la carpeta de fitxers del formulari ha d'estar compartida
«qualsevol amb l'enllaç»), es redueixen a 1000 px i 320 px en WebP i es desa sense dades EXIF
(ni ubicació ni mòbil).

Ús:  python scripts/observacions.py
"""
import csv
import datetime as dt
import hashlib
import io
import json
import os
import re
import sys
import urllib.request

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(ARREL, 'dades', 'observacions-config.json')
SORTIDA = os.path.join(ARREL, 'dades', 'observacions.json')
FOTOS = os.path.join(ARREL, 'dades', 'observacions')
DIES_MAX = 400            # les observacions més antigues no es publiquen
LIMITS = (41.9, 43.1, 0.3, 3.4)   # Pirineu i Prepirineu de Catalunya i voltants
AGENT = {'User-Agent': 'nivomarti-observacions/1.0'}


def baixa(url, temps=40):
    req = urllib.request.Request(url, headers=AGENT)
    with urllib.request.urlopen(req, timeout=temps) as r:
        return r.read()


def norm(s):
    s = s.lower()
    for a, b in zip('àáèéíïòóúüç·', 'aaeeiioouuc.'):
        s = s.replace(a, b)
    return s


# Columnes per paraules clau de la capçalera (el formulari pot estar en qualsevol idioma o ordre)
CLAUS = {
    'marca': ['marca de temps', 'timestamp', 'marca temporal'],
    'data': ["data de l'observacio", 'data', 'fecha', 'date'],
    'lloc': ['lloc', 'lugar', 'place'],
    'lat': ['latitud', 'latitude'],
    'lon': ['longitud', 'longitude'],
    'cota': ['cota'],
    'orient': ['orientacio', 'orientacion', 'aspect'],
    'neu': ['com es la neu', 'tipus de neu', 'nieve', 'snow type'],
    'comentari': ['comentari', 'comentario', 'comment'],
    'nom': ['nom o alies', 'nom', 'nombre', 'name'],
    'foto': ['foto', 'photo', 'imatge'],
}


def columnes(cap):
    c = {}
    n = [norm(x.strip()) for x in cap]
    for clau, paraules in CLAUS.items():
        for p in paraules:
            i = next((k for k, x in enumerate(n) if x.startswith(p) and k not in c.values()), None)
            if i is not None:
                c[clau] = i
                break
    return c


def nombre(t):
    t = (t or '').strip().replace(' ', '').replace('m', '')
    if not t:
        return None
    if t.count(',') == 1 and t.count('.') == 0:
        t = t.replace(',', '.')
    elif t.count('.') >= 1 and t.count(',') == 0 and re.fullmatch(r'\d{1,2}\.\d{3}', t):
        t = t.replace('.', '')       # 2.400 (milers)
    try:
        return float(t)
    except ValueError:
        return None


def data_iso(t):
    t = (t or '').strip()
    for f in ('%d/%m/%Y', '%d/%m/%Y %H:%M:%S', '%Y-%m-%d', '%m/%d/%Y', '%d-%m-%Y'):
        try:
            return dt.datetime.strptime(t, f).date().isoformat()
        except ValueError:
            pass
    return None


def foto(url, oid):
    m = re.search(r'(?:id=|/d/)([\w-]{20,})', url or '')
    if not m:
        return None
    from PIL import Image, ImageOps
    gran = os.path.join(FOTOS, oid + '.webp')
    petita = os.path.join(FOTOS, oid + '_p.webp')
    if os.path.exists(gran) and os.path.exists(petita):
        return oid
    try:
        dades = baixa('https://drive.google.com/thumbnail?id=%s&sz=w1600' % m.group(1))
        im = Image.open(io.BytesIO(dades))
        im = ImageOps.exif_transpose(im).convert('RGB')
    except Exception as e:  # noqa: BLE001
        print('  foto no disponible (%s): %s' % (oid, e))
        return None
    for camí, mida, q in ((gran, 1000, 74), (petita, 320, 70)):
        c = im.copy()
        c.thumbnail((mida, mida))
        c.save(camí, 'WEBP', quality=q, method=6)   # sense EXIF
    return oid


def main():
    cfg = json.load(open(CONFIG, encoding='utf-8'))
    if not cfg.get('csv'):
        print('Sense URL del CSV a dades/observacions-config.json: res a fer.')
        return 0
    text = baixa(cfg['csv']).decode('utf-8-sig')
    files = list(csv.reader(io.StringIO(text)))
    if not files:
        print('CSV buit')
        return 0
    c = columnes(files[0])
    falten = [k for k in ('lat', 'lon', 'cota') if k not in c]
    if falten:
        print('Falten columnes al CSV:', falten, files[0])
        return 1
    os.makedirs(FOTOS, exist_ok=True)
    avui = dt.date.today()
    obs = []

    def v(f, k):
        i = c.get(k)
        return f[i].strip() if i is not None and i < len(f) else ''

    for f in files[1:]:
        if not any(x.strip() for x in f):
            continue
        lat, lon, cota = nombre(v(f, 'lat')), nombre(v(f, 'lon')), nombre(v(f, 'cota'))
        data = data_iso(v(f, 'data')) or data_iso(v(f, 'marca').split(' ')[0])
        if None in (lat, lon, cota) or not data:
            print('  fila descartada (dades incompletes):', v(f, 'marca'))
            continue
        if not (LIMITS[0] <= lat <= LIMITS[1] and LIMITS[2] <= lon <= LIMITS[3]) or not 300 <= cota <= 3500:
            print('  fila descartada (fora de rang):', v(f, 'marca'), lat, lon, cota)
            continue
        if (avui - dt.date.fromisoformat(data)).days > DIES_MAX:
            continue
        oid = hashlib.sha1(('%s|%.5f|%.5f' % (v(f, 'marca'), lat, lon)).encode()).hexdigest()[:12]
        o = {'id': oid, 'data': data, 'lat': round(lat, 5), 'lon': round(lon, 5), 'cota': int(round(cota / 10.0) * 10),
             'lloc': v(f, 'lloc')[:80], 'orient': v(f, 'orient')[:20], 'neu': v(f, 'neu')[:60],
             'comentari': v(f, 'comentari')[:400], 'nom': v(f, 'nom')[:40]}
        if foto(v(f, 'foto'), oid):
            o['foto'] = True
        obs.append(o)

    obs.sort(key=lambda o: (o['data'], o['id']), reverse=True)
    # Fotos d'observacions que ja no es publiquen (desaprovades o massa antigues): fora
    vius = {o['id'] for o in obs}
    for nom in os.listdir(FOTOS):
        if not nom.startswith('.') and nom.split('_')[0].split('.')[0] not in vius:
            os.remove(os.path.join(FOTOS, nom))
    anterior = None
    if os.path.exists(SORTIDA):
        anterior = json.load(open(SORTIDA, encoding='utf-8')).get('obs')
    if anterior == obs:
        print('Sense canvis (%d observacions).' % len(obs))
        return 0
    json.dump({'actualitzat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'), 'obs': obs},
              open(SORTIDA, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('Escrites %d observacions.' % len(obs))
    return 0


if __name__ == '__main__':
    sys.exit(main())
