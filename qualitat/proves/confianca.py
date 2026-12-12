"""Prova per a l'indicador de confiança de les xifres d'avui (desembre del 2026). Sense Earth Engine.
Escriu qualitat/proves/confianca.json.

L'indicador (comu.js, window.confianca) mira dues coses de la xifra d'una zona:
  1. Quants dies fa la imatge. Prova: amb dies clars (com a molt un 10 % de la zona sense dades), quant canvia
     el % nevat entre dues imatges segons els dies que les separen (novembre-maig, totes les temporades S2).
  2. Quina part de la zona es veia. Prova: per a cada dia amb dies clars a banda i banda (a 6 dies o menys),
     es compara el % nevat del dia amb la interpolació lineal entre els dos dies clars, segons la part visible
     de la zona. Si l'estimació sota núvols falla, l'error creix quan la zona està més tapada.

Ús: python qualitat/proves/confianca.py   (uns segons; no es fa servir a cap workflow)
"""
import json, os, statistics as st
from collections import defaultdict
from datetime import date

ARREL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
serie = json.load(open(os.path.join(ARREL, 'dades', 'serie.json'), encoding='utf-8'))
DIES = serie['dies']
ZONES = list(DIES[-1]['zones'])
CLAR = 10      # % màxim de la zona sense dades per dir que el dia és clar
VEI = 6        # dies màxims fins al dia clar veí (prova 2)


def p(v, q):
    v = sorted(v)
    return round(v[min(len(v) - 1, int(q * len(v)))], 1)


def resum(v):
    return {'n': len(v), 'mediana': round(st.median(v), 1), 'p80': p(v, 0.8)} if v else {'n': 0}


def sense(z):
    return z.get('pct_sense_dades') or 0


# 1. Canvi del % nevat entre imatges clares segons els dies que les separen
TRAMS = [(1, 5), (6, 10), (11, 15), (16, 25)]
canvi = defaultdict(list)
for zona in ZONES:
    pts = [(date.fromisoformat(d['data']), d['zones'][zona]['pct_nevat']) for d in DIES
           if zona in d['zones'] and d['zones'][zona].get('pct_nevat') is not None
           and sense(d['zones'][zona]) <= CLAR and date.fromisoformat(d['data']).month in (11, 12, 1, 2, 3, 4, 5)]
    for i, (a, pa) in enumerate(pts):
        for b, pb in pts[i + 1:]:
            g = (b - a).days
            if g > 25:
                break
            for t in TRAMS:
                if t[0] <= g <= t[1]:
                    canvi['%d-%d' % t].append(abs(pb - pa))

# 2. Error de l'estimació sota núvols segons la part visible de la zona
CLASSES = [(90, 101), (70, 90), (50, 70), (0, 50)]
error = defaultdict(list)
for zona in ZONES:
    pts = [(date.fromisoformat(d['data']), d['zones'][zona]) for d in DIES
           if zona in d['zones'] and d['zones'][zona].get('pct_nevat') is not None]
    for i in range(1, len(pts) - 1):
        t, v = pts[i]
        ant = [q for q in pts[:i] if sense(q[1]) <= CLAR and 0 < (t - q[0]).days <= VEI]
        seg = [q for q in pts[i + 1:] if sense(q[1]) <= CLAR and 0 < (q[0] - t).days <= VEI]
        if not ant or not seg:
            continue
        a, b = ant[-1], seg[0]
        w = (t - a[0]).days / (b[0] - a[0]).days
        interp = a[1]['pct_nevat'] * (1 - w) + b[1]['pct_nevat'] * w
        vis = 100 - sense(v)
        for c in CLASSES:
            if c[0] <= vis < c[1]:
                error['%d-%d' % (c[0], min(c[1], 100))].append(abs(v['pct_nevat'] - interp))

sortida = {
    'generat': date.today().isoformat(),
    'serie_actualitzada': serie.get('actualitzat'),
    'dia_clar_max_sense_dades_pct': CLAR,
    'canvi_pct_nevat_segons_dies': {k: resum(canvi[k]) for k in ('%d-%d' % t for t in TRAMS)},
    'error_sota_nuvols_segons_visible': {k: resum(error[k]) for k in ('%d-%d' % (c[0], min(c[1], 100)) for c in CLASSES)},
}
json.dump(sortida, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'confianca.json'), 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
print(json.dumps(sortida, ensure_ascii=False, indent=1))
