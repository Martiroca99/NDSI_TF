"""Noms i altituds dels cims del Pirineu català per a la vista 3D (vista3d.js), d'OpenStreetMap.

Fa una sola consulta a Overpass (natural=peak amb nom, dins el rectangle del mapa de neu) i desa
dades/cims.json: [[nom, lat, lon, altitud_o_null], ...], ordenat per altitud, només dins les peces del
relleu de 30 m (dades/relleu, on la vista 3D pot dibuixar). Nom: l'oficial de l'etiqueta name (en la
llengua del lloc: català, aranès o castellà a l'Aragó); name:ca només si no n'hi ha. Les dades són
© OpenStreetMap contributors (ODbL). S'executa a mà (workflow cims.yml); els cims no canvien.
"""
import json, os, re, sys, time, urllib.parse, urllib.request

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAIXA = (42.05, 0.55, 42.95, 2.50)   # sud, oest, nord, est (una mica més gran que el mapa de neu)
CONSULTA = '[out:json][timeout:120];node["natural"="peak"]["name"](%s,%s,%s,%s);out body;' % CAIXA
SERVIDORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']


def altitud(t):
    m = re.match(r'^\s*(\d{3,4})(?:[.,]\d+)?\s*(m)?\s*$', t.get('ele', '') or '')
    return int(m.group(1)) if m else None


def baixa():
    dades = urllib.parse.urlencode({'data': CONSULTA}).encode()
    for intent in range(3):
        for s in SERVIDORS:
            try:
                req = urllib.request.Request(s, data=dades, headers={'User-Agent': 'neu-en-xifres/1.0'})
                return json.load(urllib.request.urlopen(req, timeout=180))
            except Exception as e:  # noqa: BLE001
                print('Error a', s, e, file=sys.stderr)
        time.sleep(20)
    raise SystemExit('Overpass no respon')


def dins_relleu():
    idx = json.load(open(os.path.join(ARREL, 'dades', 'relleu', 'index.json'), encoding='utf-8'))
    peces, P = set(idx['peces']), idx['peca']

    def dins(lat, lon):
        x = (lon - idx['oest']) / idx['pas_lon']
        y = (idx['nord'] - lat) / idx['pas_lat']
        return x >= 0 and y >= 0 and '%d_%d' % (y // P, x // P) in peces
    return dins


def main():
    els = baixa()['elements']
    dins = dins_relleu()
    cims, vist = [], set()
    for e in els:
        t = e.get('tags', {})
        nom = (t.get('name') or t.get('name:ca') or '').split(';')[0].split(' / ')[0].strip()
        if not nom or not dins(e['lat'], e['lon']):
            continue
        clau = (nom, round(e['lat'], 3), round(e['lon'], 3))
        if clau in vist:
            continue
        vist.add(clau)
        cims.append([nom, round(e['lat'], 4), round(e['lon'], 4), altitud(t)])
    cims.sort(key=lambda c: -(c[3] or 0))
    out = os.path.join(ARREL, 'dades', 'cims.json')
    json.dump({'font': '© OpenStreetMap contributors (ODbL)', 'cims': cims}, open(out, 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(len(cims), 'cims;', sum(1 for c in cims if c[3]), 'amb altitud')


if __name__ == '__main__':
    main()

