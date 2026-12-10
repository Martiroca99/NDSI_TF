"""Quan es fondrà la neu? Prepara dades/fusio.json (A la muntanya > #fusio i fitxa de cada lloc).

No fa servir Earth Engine: només llegeix dades que el web ja té.
  python scripts/fusio.py

1. Data típica de fusió per zona, orientació i franja de 100 m (Sentinel-2, dades/perfils.json):
   per a cada temporada acabada, el dia de primavera en què la franja deixa d'estar nevada
   (passa per sota del 50 %, interpolant entre les dues imatges de cada costat). Si encara
   estava nevada a l'última imatge de la temporada (maig), compta com a "després".
2. Estimació d'aquesta temporada per zona (MODIS + ERA5-Land, dades/clima/): relació entre
   l'aigua a la neu (SWE) en aquesta data i el dia en què la zona baixa del 25 % nevat,
   a les 25 temporades des del 2000. Només es dona si la relació és prou forta (r >= 0,4):
   a l'hivern la data de fusió depèn sobretot de la neu que encara ha de caure.
Els dies es compten des de l'1 d'octubre (0 = 1 oct.).
"""
import datetime as dt
import json
import os
import statistics as st

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LLINDAR = 50          # % nevat de la franja
LLINDAR_MODIS = 25    # % nevat de la zona (com el calendari típic de l'atles)
DIA_MIN = 92          # la fusió es busca a partir de l'1 de gener
R_MIN = 0.4
ORIENT = ['total', 'N', 'E', 'S', 'O']


def temporada(data):
    d = dt.date.fromisoformat(data)
    return d.year if d.month >= 10 else d.year - 1


def dia(data, any_t):
    return (dt.date.fromisoformat(data) - dt.date(any_t, 10, 1)).days


def percentil(v, p):
    v = sorted(v)
    if not v:
        return None
    k = (len(v) - 1) * p
    a = int(k)
    b = min(a + 1, len(v) - 1)
    return v[a] + (v[b] - v[a]) * (k - a)


def fusio_franja(obs):
    """obs: [(dia, pct)] d'una temporada. Retorna (dia de fusió | 'despres' | None si no hi ha neu continuada)."""
    obs = [(d, p) for d, p in obs if p is not None]
    hiver = [(d, p) for d, p in obs if d >= DIA_MIN]
    if not hiver or max(p for _, p in hiver) < LLINDAR:
        return None
    ultima = max(i for i, (d, p) in enumerate(obs) if p >= LLINDAR)
    if ultima == len(obs) - 1:
        return 'despres'
    (d0, p0), (d1, p1) = obs[ultima], obs[ultima + 1]
    return round(d0 + (d1 - d0) * (p0 - LLINDAR) / max(p0 - p1, 1e-6))


def monotona(v, pes):
    """Regressió isotònica (no decreixent amb l'altitud) dels valors numèrics, ponderada per nombre de temporades:
    a més altitud la neu no es fon abans; treu el soroll de les franges amb poques temporades."""
    idx = [i for i, x in enumerate(v) if isinstance(x, (int, float))]
    blocs = []
    for i in idx:
        blocs.append([v[i] * pes[i], pes[i], [i]])
        while len(blocs) > 1 and blocs[-2][0] / blocs[-2][1] > blocs[-1][0] / blocs[-1][1]:
            b = blocs.pop()
            blocs[-1][0] += b[0]; blocs[-1][1] += b[1]; blocs[-1][2] += b[2]
    out = list(v)
    for suma, n, ii in blocs:
        for i in ii:
            out[i] = round(suma / n)
    return out


def tipiques():
    p = json.load(open(os.path.join(ARREL, 'dades', 'perfils.json'), encoding='utf-8'))
    franges, ordre = p['franges'], p['ordre']
    per_t = {}
    for data in sorted(p['dies']):
        per_t.setdefault(temporada(data), []).append(data)
    actual = max(per_t)
    # Temporades acabades: les que tenen imatges fins al maig
    acabades = [t for t, d in per_t.items() if t != actual and max(dia(x, t) for x in d) >= 220]
    zones = {}
    for zona in p['dies'][per_t[acabades[0]][0]]:
        zones[zona] = {}
        for k, o in enumerate(ordre):
            res = {'tipica': [], 'baixa': [], 'alta': [], 'n': [], 'despres': [], 'anys': {}}
            for f in range(len(franges)):
                vals, desp = [], 0
                for t in acabades:
                    obs = []
                    for data in per_t[t]:
                        z = p['dies'][data].get(zona)
                        if z and k < len(z) and f < len(z[k]):
                            obs.append((dia(data, t), z[k][f]))
                    r = fusio_franja(obs)
                    res['anys'].setdefault(str(t), []).append(r if r is None or r == 'despres' else int(r))
                    if r == 'despres':
                        desp += 1
                        vals.append(245)            # 1 de juny, com a mínim
                    elif r is not None:
                        vals.append(r)
                n = len(vals)
                if n < 4 or desp * 2 > n:
                    res['tipica'].append(None if n < 4 else 'despres')
                    res['baixa'].append(None); res['alta'].append(None)
                else:
                    res['tipica'].append(round(st.median(vals)))
                    res['baixa'].append(round(percentil(vals, 0.2)))
                    res['alta'].append(round(percentil(vals, 0.8)))
                res['n'].append(n)
                res['despres'].append(desp)
            pes = [max(n, 1) for n in res['n']]
            for c in ('tipica', 'baixa', 'alta'):
                res[c] = monotona(res[c], pes)
            zones[zona][o] = res
    return franges, sorted(acabades), zones


def estimacio():
    r = json.load(open(os.path.join(ARREL, 'dades', 'clima', 'resum.json'), encoding='utf-8'))
    T = {}
    for a in r['temporades']:
        try:
            T[a] = json.load(open(os.path.join(ARREL, 'dades', 'clima', 'temporada_%d.json' % a), encoding='utf-8'))
        except OSError:
            pass
    actual = max(T)
    out = {}
    for zona in r['zones']:
        swe = T[actual]['era5'].get(zona, {}).get('swe') or []
        dies = [i for i, x in enumerate(swe) if x is not None]
        if not dies:
            continue
        d = dies[-1]
        xs, ys = [], []
        for a, t in T.items():
            if a == actual or not t.get('complet'):
                continue
            m = t['modis']['zones'][zona]['total']
            ult = None
            for i, v in enumerate(m):
                if v is not None and v >= LLINDAR_MODIS and i > 120:
                    ult = i
            s = (t['era5'].get(zona, {}).get('swe') or [None] * (d + 1))
            if ult is None or ult < d or d >= len(s) or s[d] is None:
                continue
            xs.append(s[d]); ys.append(ult)
        if len(xs) < 12:
            continue
        mx, my = st.mean(xs), st.mean(ys)
        sxx = sum((x - mx) ** 2 for x in xs)
        syy = sum((y - my) ** 2 for y in ys)
        sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
        rr = sxy / (sxx * syy) ** 0.5 if sxx and syy else 0
        b = sxy / sxx if sxx else 0
        pred = my + b * (swe[d] - mx)
        res = [y - (my + b * (x - mx)) for x, y in zip(xs, ys)]
        out[zona] = {'dia': d, 'data': (dt.date(actual, 10, 1) + dt.timedelta(days=d)).isoformat(),
                     'r': round(rr, 2), 'n': len(xs), 'valida': rr >= R_MIN,
                     'desplacament': round(pred - st.median(ys)),
                     'error': round(st.pstdev(res)), 'swe_mm': swe[d]}
    return out


def main():
    franges, anys, zones = tipiques()
    # Data de l'última imatge (no l'hora d'ara): si no hi ha dades noves, el fitxer no canvia
    ultima = max(json.load(open(os.path.join(ARREL, 'dades', 'perfils.json'), encoding='utf-8'))['dies'])
    dades = {'actualitzat': ultima, 'llindar': LLINDAR,
             'franges': franges, 'temporades': anys, 'zones': zones, 'estimacio': estimacio()}
    with open(os.path.join(ARREL, 'dades', 'fusio.json'), 'w', encoding='utf-8') as fh:
        json.dump(dades, fh, ensure_ascii=False, separators=(',', ':'))
    print('Desat dades/fusio.json (%d temporades de referència).' % len(anys))


if __name__ == '__main__':
    main()
