"""Dues proves de rigor sense Earth Engine (desembre del 2026). Escriu qualitat/proves/rigor_menor.json.

1. R² de la cota de neu. L'R² de l'ajust logístic es calcula amb totes les franges d'altitud, també les baixes
   sense neu, que qualsevol corba encaixa. Pregunta: l'R² alt és només per aquestes franges? Es torna a fer
   l'ajust (el mateix de scripts/actualitza_neu.py) amb els perfils de dades/perfils.json, ponderant cada franja
   per la seva superfície (dades/cota/hipsometria.json), i es calcula l'R² només amb les franges de transició
   (entre el 5 % i el 95 % nevat). Aproximació: els perfils són % enters i el pes és la superfície de la franja,
   no la superfície vista aquell dia.

2. MODIS Terra + Aqua (Clima i tendències). Fins al juny del 2002 només hi ha Terra (MYD10A1 comença el
   4-7-2002) i des del 2020 l'òrbita de Terra s'avança. Es mira (a) la proporció de dies clars per temporada
   i (b) si les tendències canvien de signe o de significació (Mann-Kendall, 95 %) sense les temporades
   2000-01 i 2001-02, que només tenen Terra.

Ús: python qualitat/proves/rigor_menor.py   (uns minuts; no es fa servir a cap workflow)
"""
import json, math, os, statistics as st
from datetime import date

ARREL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
D = lambda *p: os.path.join(ARREL, 'dades', *p)
COTA_MIN, PAS, N_FR = 1000, 100, 22


# ---------- 1. R² de la cota
def pesos_franges(hip, zona):
    z = hip['zones'][zona]
    arr = None
    for v in z.values():
        if isinstance(v, list) and len(v) > 50:
            arr = v if arr is None else [a + b for a, b in zip(arr, v)]
    w = []
    for i in range(N_FR):
        lo = COTA_MIN + PAS * i
        w.append(sum(arr[j] for j in range(len(arr)) if lo <= hip['base'] + hip['pas'] * j < lo + PAS) or 1e-3)
    return w


def logistica(A, s, z0):
    return lambda z: A / (1 + math.exp(-(z - z0) / s)) if -(z - z0) / s < 700 else 0.0


def ajusta(punts):          # la mateixa cerca en graella que ajusta_cota() de scripts/actualitza_neu.py
    def err(A, s, z0):
        f = logistica(A, s, z0)
        return sum(w * (y - f(z)) ** 2 for z, y, w in punts)
    b = (float('inf'),)
    A = 50
    while A <= 100:
        s = 25.0
        while s <= 600:
            z0 = COTA_MIN - 500
            while z0 <= 3200 + 500:
                e = err(A, s, z0)
                if e < b[0]: b = (e, A, s, z0)
                z0 += 50
            s *= 1.4
        A += 10
    _, A0, s0, z00 = b
    A = max(40, A0 - 10)
    while A <= min(100, A0 + 10):
        s = s0 / 1.4
        while s <= s0 * 1.4:
            z0 = z00 - 50
            while z0 <= z00 + 50:
                e = err(A, s, z0)
                if e < b[0]: b = (e, A, s, z0)
                z0 += 5
            s *= 1.1
        A += 2.5
    return logistica(*b[1:])


def r2(punts, f):
    sw = sum(w for _, _, w in punts)
    m = sum(w * y for _, y, w in punts) / sw
    sst = sum(w * (y - m) ** 2 for _, y, w in punts)
    return 1 - sum(w * (y - f(z)) ** 2 for z, y, w in punts) / sst if sst > 0 else None


def q(l, p):
    l = sorted(l); return l[min(len(l) - 1, int(p * len(l)))]


def prova_r2():
    s = json.load(open(D('serie.json'))); p = json.load(open(D('perfils.json')))
    hip = json.load(open(D('cota', 'hipsometria.json')))
    pes, desades, totes, trans, canvis = {}, [], [], [], {'surten': 0, 'entren': 0, 'acceptades': 0}
    for d in s['dies']:
        pd = p['dies'].get(d['data'])
        for zona, v in d['zones'].items():
            if v.get('r2') is None or not pd or zona not in pd or zona not in hip['zones']:
                continue
            pes.setdefault(zona, pesos_franges(hip, zona))
            pts = [(COTA_MIN + PAS * i + PAS / 2, y, pes[zona][i]) for i, y in enumerate(pd[zona][0]) if y is not None]
            if len(pts) < 3:
                continue
            f = ajusta(pts)
            ra, tr = r2(pts, f), [x for x in pts if 5 < x[1] < 95]
            rt = r2(tr, f) if len(tr) >= 3 else None
            desades.append(v['r2'])
            if ra is not None: totes.append(ra)
            if rt is None: continue
            trans.append(rt)
            ok = (v.get('pct_nevat') or 0) >= 2 and v['r2'] >= 0.7
            canvis['acceptades'] += ok
            canvis['surten'] += ok and rt < 0.7
            canvis['entren'] += (not ok) and rt >= 0.7 and (v.get('pct_nevat') or 0) >= 2
    r = lambda x: round(x, 3)
    return {'n_cotes': len(desades),
            'r2_publicat': {'mediana': r(st.median(desades)), 'p10': r(q(desades, .1)), 'frac_ge_095': r(sum(x >= .95 for x in desades) / len(desades)),
                            'frac_lt_07': r(sum(x < .7 for x in desades) / len(desades))},
            'r2_refet_totes_franges': {'mediana': r(st.median(totes)), 'p10': r(q(totes, .1))},
            'r2_franges_transicio_5_95': {'n': len(trans), 'mediana': r(st.median(trans)), 'p10': r(q(trans, .1)), 'p25': r(q(trans, .25)),
                                         'frac_lt_07': r(sum(x < .7 for x in trans) / len(trans))},
            'llindar_07_amb_transicio': canvis}


# ---------- 2. MODIS Terra + Aqua
def tend(xs, ys):
    n = len(xs); mx, my = st.mean(xs), st.mean(ys)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs)
    s = sum((ys[j] > ys[i]) - (ys[j] < ys[i]) for i in range(n - 1) for j in range(i + 1, n))
    vs = n * (n - 1) * (2 * n + 5) / 18
    z = (s - 1) / math.sqrt(vs) if s > 0 else (s + 1) / math.sqrt(vs) if s < 0 else 0
    return round(b * 10, 2), abs(z) >= 1.96


def prova_modis():
    R = json.load(open(D('clima', 'resum.json')))
    clars = {}
    for a in R['temporades']:
        t = json.load(open(D('clima', 'temporada_%d.json' % a)))
        c = [x for x in t['modis']['clar'] if x is not None]
        if t.get('complet'):
            clars[a] = round(100 * sum(x >= 50 for x in c) / len(c))
    dia = lambda v, a: (date(*map(int, v.split('-'))) - date(a + 1, 1, 1)).days
    met = ['dies_neu', 'dies_50', 'sup_max_km2', 'inici', 'fusio', 'vel_fusio_km2_dia', 'albedo_primavera']
    files, signe, signif = [], 0, 0
    for z in R['zones']:
        for k in met:
            pts = []
            for a in R['temporades']:
                i = (R['indicadors'].get(str(a)) or R['indicadors'].get(a) or {}).get(z) or {}
                if i.get('complet') and i.get(k) is not None:
                    pts.append((a, dia(i[k], a) if k in ('inici', 'fusio') else i[k]))
            if len(pts) < 10:
                continue
            tota = tend(*zip(*pts)); sense = tend(*zip(*[x for x in pts if x[0] >= 2002]))
            files.append({'zona': z, 'indicador': k, 'tota_la_serie': tota, 'sense_2000_2001': sense})
            signe += (tota[0] > 0) != (sense[0] > 0)
            signif += tota[1] != sense[1]
    antes = [v for a, v in clars.items() if 2002 <= a <= 2019]; despres = [v for a, v in clars.items() if a >= 2020]
    return {'dies_clars_pct_per_temporada': clars,
            'dies_clars_2002_2019': [min(antes), round(st.mean(antes)), max(antes)],
            'dies_clars_2020_ara': [min(despres), round(st.mean(despres)), max(despres)],
            'tendencies': files, 'n_tendencies': len(files), 'canvien_de_signe': signe, 'canvien_de_significacio': signif}


if __name__ == '__main__':
    out = {'data': date.today().isoformat(), 'modis_terra_aqua': prova_modis(), 'r2_cota': prova_r2()}
    json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rigor_menor.json'), 'w'), ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in out['modis_terra_aqua'].items() if k != 'tendencies'}, ensure_ascii=False))
    print(json.dumps(out['r2_cota'], ensure_ascii=False))
