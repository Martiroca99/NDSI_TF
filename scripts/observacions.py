"""Observacions de camp: llegeix les issues del repositori amb les etiquetes «observacio» i «aprovada»
(enviades amb la plantilla .github/ISSUE_TEMPLATE/observacio.yml) i escriu dades/observacions.json i les
fotos reduïdes a dades/observacions/. Sense Earth Engine.

Moderar = posar l'etiqueta «aprovada» a la issue. Si es treu, la següent execució l'esborra del web.
Les fotos es redueixen a 1000 i 320 px en WebP i es desen sense dades EXIF (ni ubicació ni mòbil).

Ús:  GITHUB_TOKEN=... python scripts/observacions.py   (el token és opcional; sense, 60 consultes/hora)
"""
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


CAMPS = {"Data de l'observació": 'data', 'Lloc': 'lloc', 'Latitud': 'lat', 'Longitud': 'lon',
         'Cota on comença la neu (m)': 'cota', 'Orientació del vessant': 'orient', 'Com és la neu': 'neu',
         'Foto': 'foto', 'Comentari': 'comentari'}


def llegeix_cos(cos):
    """Cos d'una issue feta amb una plantilla de formulari: «### Títol» seguit del valor."""
    v = {}
    for m in re.finditer(r'^### (.+?)\s*\n(.*?)(?=^### |\Z)', cos or '', re.S | re.M):
        clau = CAMPS.get(m.group(1).strip())
        val = m.group(2).strip()
        if clau and val and val != '_No response_':
            v[clau] = val
    return v


def api(cami):
    cap = dict(AGENT, Accept='application/vnd.github+json')
    if os.environ.get('GITHUB_TOKEN'):
        cap['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    req = urllib.request.Request('https://api.github.com/' + cami, headers=cap)
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode())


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


def foto(text, oid):
    m = re.search(r'(https://(?:github\.com/user-attachments/assets/|user-images\.githubusercontent\.com/|private-user-images\.githubusercontent\.com/)[^\s)"\'<>]+)', text or '')
    if not m:
        return None
    from PIL import Image, ImageOps
    gran = os.path.join(FOTOS, oid + '.webp')
    petita = os.path.join(FOTOS, oid + '_p.webp')
    if os.path.exists(gran) and os.path.exists(petita):
        return oid
    try:
        dades = baixa(m.group(1))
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
    repo, etiqueta = cfg['repo'], cfg.get('etiqueta', 'aprovada')
    issues, pag = [], 1
    while True:
        r = api('repos/%s/issues?state=all&labels=observacio,%s&per_page=100&page=%d' % (repo, etiqueta, pag))
        issues += [i for i in r if 'pull_request' not in i]
        if len(r) < 100:
            break
        pag += 1
    os.makedirs(FOTOS, exist_ok=True)
    avui = dt.date.today()
    obs = []
    for i in issues:
        v = llegeix_cos(i.get('body'))
        lat, lon, cota = nombre(v.get('lat')), nombre(v.get('lon')), nombre(v.get('cota'))
        data = data_iso(v.get('data')) or i['created_at'][:10]
        if None in (lat, lon, cota):
            print('  #%d descartada (dades incompletes)' % i['number'])
            continue
        if not (LIMITS[0] <= lat <= LIMITS[1] and LIMITS[2] <= lon <= LIMITS[3]) or not 300 <= cota <= 3500:
            print('  #%d descartada (fora de rang): %s %s %s' % (i['number'], lat, lon, cota))
            continue
        if data > avui.isoformat() or (avui - dt.date.fromisoformat(data)).days > DIES_MAX:
            continue
        oid = 'o%d' % i['number']
        o = {'id': oid, 'data': data, 'lat': round(lat, 5), 'lon': round(lon, 5), 'cota': int(round(cota / 10.0) * 10),
             'lloc': v.get('lloc', '')[:80], 'orient': v.get('orient', '')[:20], 'neu': v.get('neu', '')[:60],
             'comentari': re.sub(r'\s+', ' ', v.get('comentari', ''))[:400], 'nom': i['user']['login'][:40],
             'issue': i['number']}
        if foto(v.get('foto'), oid):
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
