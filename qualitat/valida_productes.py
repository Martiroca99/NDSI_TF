#!/usr/bin/env python3
"""Validació dels productes derivats, sense Earth Engine: només llegeix dades que el web ja té.

  python qualitat/valida_productes.py        -> dades/validacio_productes.json

Què comprova (cada bloc diu les dades que fa servir i el criteri, perquè es pugui repetir):

1. Dates de fusió (A la muntanya > Quan es fondrà la neu, scripts/fusio.py)
   a) Contra les estacions XEMA: data en què el gruix de cada estació baixa per sota de 2 cm
      per última vegada a la primavera, comparada amb la data en què la franja de 100 m de
      l'estació (mateixa zona, Sentinel-2) baixa del 50 % nevat, la mateixa temporada.
      Mesura si el mètode (franja < 50 %) marca el mateix dia que el terreny.
   b) Validació creuada deixant una temporada fora: la data típica (mediana de les altres
      temporades) com a previsió de la temporada que queda fora. Mesura l'error que pot
      esperar qui la fa servir, i quantes vegades la data real cau dins la franja p20–p80.
2. Cota de neu del 50 % contra les estacions: per a cada parella estació–dia (gruix XEMA
   a l'hora de pas, Sentinel-2 de la mateixa data), diferència entre l'altitud de l'estació
   i la cota de la seva zona, i si l'estació tenia neu. Ajust logístic P(neu | alt − cota):
   el punt del 50 % és el biaix de la cota; la distància entre el 25 % i el 75 %, la dispersió.
3. Regla «cota de neu = isoterma de 0 °C − 300 m» (cota prevista i avisos): dies amb imatge
   Sentinel-2 just després d'una nevada (ERA5-Land, ≥ 2 mm a la zona en els 3 dies d'abans) en
   què la cota ha baixat respecte de la imatge anterior (la neu nova marca la cota). Diferència
   entre la isoterma de 0 °C observada (estacions XEMA) els dies de nevada i la cota de neu.
   Comprova la regla amb la isoterma OBSERVADA: l'error de la previsió del model s'hi afegeix.
4. % de l'habitual: dispersió entre temporades a la mateixa data (terciles de les altres
   temporades Sentinel-2), per poder dir «per sota / dins / per sobre del normal» com fan els
   butlletins climàtics (terciles), en lloc de llindars fixos del 85 % i el 115 %.
5. Superfície: soroll entre imatges seguides sense nevada ni fusió apreciable, per saber quin
   canvi de km² és real (llindar de «setmana estable» de la crònica).
"""
import datetime as dt
import json
import math
import os
import statistics as st

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ARREL, 'dades', *p)
ZT = "Tota l'àrea"
LLINDAR_CM = 2          # com a la validació de la detecció (validacio.json)
LLINDAR_FRANJA = 50     # com a scripts/fusio.py
MARGE_REGLA = 300       # el que fan servir muntanya-seccions.js i scripts/avisos.py
VERSIO = 1


def llegeix(*p):
    with open(D(*p), encoding='utf-8') as fh:
        return json.load(fh)


def temporada(data):
    d = dt.date.fromisoformat(data)
    return d.year if d.month >= 8 else d.year - 1


def dia_oct(data, t):
    return (dt.date.fromisoformat(data) - dt.date(t, 10, 1)).days


def resum(v):
    v = [x for x in v if x is not None]
    if not v:
        return None
    s = sorted(v)
    q = lambda p: s[min(len(s) - 1, max(0, int(round(p * (len(s) - 1)))))]
    return {'n': len(v), 'biaix': round(st.mean(v), 1), 'mediana': round(st.median(v), 1),
            'eam': round(st.mean(abs(x) for x in v), 1),
            'eqm': round(math.sqrt(st.mean(x * x for x in v)), 1),
            'p10': q(0.1), 'p25': q(0.25), 'p75': q(0.75), 'p90': q(0.9)}


# ---------- Geometria: estació -> zona
def dins(lon, lat, anell):
    c = False
    j = len(anell) - 1
    for i in range(len(anell)):
        xi, yi = anell[i][0], anell[i][1]
        xj, yj = anell[j][0], anell[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def zona_de(lon, lat, zones):
    for f in zones['features']:
        g = f['geometry']
        polis = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        for p in polis:
            if dins(lon, lat, p[0]) and not any(dins(lon, lat, forat) for forat in p[1:]):
                return f['properties']['nom']
    return None


def estacions_i_gruix():
    """Estacions XEMA de la validació, amb zona, i gruix diari (de les parelles MODIS, que són diàries)."""
    zones = llegeix('zones.geojson')
    est, gruix = {}, {}
    for f in sorted(os.listdir(D('validacio'))):
        if not f.startswith('temporada_'):
            continue
        t = llegeix('validacio', f)
        for k, e in t['estacions'].items():
            if k not in est:
                est[k] = dict(e, zona=zona_de(e['lon'], e['lat'], zones))
        for fila in t['modis']:
            codi, data, g = fila[0], fila[1], fila[2]
            if g is not None:
                gruix.setdefault(codi, {})[data] = g
    return est, gruix


# ---------- 1. Fusió
def fusio_estacio(serie, t):
    """Dia (des de l'1 d'octubre) de l'última baixada per sota de LLINDAR_CM a la primavera.
    None si l'estació no tenia neu continuada a l'hivern o si falten dades a la primavera."""
    dies = sorted((dia_oct(d, t), g) for d, g in serie.items() if temporada(d) == t)
    hivern = [(d, g) for d, g in dies if 92 <= d <= 250]      # 1 de gener – 8 de juny
    if len(hivern) < 100 or max(g for _, g in hivern) < 10:
        return None
    amb_neu = [d for d, g in hivern if g >= LLINDAR_CM]
    if not amb_neu:
        return None
    ultim = max(amb_neu)
    if ultim >= hivern[-1][0] - 3:          # encara nevada al final de les dades
        return None
    return ultim + 1


def valida_fusio(est, gruix):
    f = llegeix('fusio.json')
    franges = f['franges']
    out = {'estacions': [], 'creuada': {}}
    errs = []
    for k, e in est.items():
        z = e.get('zona')
        if not z or z not in f['zones']:
            continue
        fr = next((i for i, x in enumerate(franges) if int(x.split('-')[0]) <= e['alt'] < int(x.split('-')[1])), None)
        if fr is None:
            continue
        anys = f['zones'][z]['total']['anys']
        for t in f['temporades']:
            obs = fusio_estacio(gruix.get(k, {}), t)
            sat = anys.get(str(t), [None] * len(franges))[fr]
            if obs is None or not isinstance(sat, (int, float)):
                continue
            errs.append(sat - obs)
            out['estacions'].append({'codi': k, 'nom': e['nom'], 'alt': e['alt'], 'zona': z, 'temporada': t,
                                     'estacio': obs, 'satel_lit': sat, 'diferencia': sat - obs})
    out['metode'] = resum(errs)

    # b) Validació creuada: per a cada zona, orientació i franja, la mediana de les altres temporades
    #    (amb >= 4 temporades) com a previsió de la temporada que queda fora.
    errs, dins_franja, n = [], 0, 0
    for z, oz in f['zones'].items():
        if z == ZT:
            continue
        for o, r in oz.items():
            for fr in range(len(franges)):
                vals = {t: r['anys'].get(str(t), [None] * len(franges))[fr] for t in f['temporades']}
                num = {t: v for t, v in vals.items() if isinstance(v, (int, float))}
                for t, v in num.items():
                    altres = sorted(x for u, x in num.items() if u != t)
                    if len(altres) < 4:
                        continue
                    pred = st.median(altres)
                    k20 = altres[int(round(0.2 * (len(altres) - 1)))]
                    k80 = altres[int(round(0.8 * (len(altres) - 1)))]
                    errs.append(v - pred)
                    n += 1
                    if k20 <= v <= k80:
                        dins_franja += 1
    out['creuada'] = dict(resum(errs) or {}, dins_p20_p80=round(100 * dins_franja / n) if n else None)
    return out


# ---------- 2. Cota de neu contra estacions
def logistica(xs, ys):
    """Ajust logístic P(y=1) = 1 / (1 + exp(-(x - x0) / s)) per màxima versemblança (cerca en graella de 10 m)."""
    def ll(x0, s):
        t = 0.0
        for x, y in zip(xs, ys):
            p = 1 / (1 + math.exp(-max(-40, min(40, (x - x0) / s))))
            p = min(max(p, 1e-9), 1 - 1e-9)
            t += math.log(p) if y else math.log(1 - p)
        return t
    millor = None
    for s in (25, 50, 75, 100, 150, 200, 250, 300, 400, 500):
        for x0 in range(-800, 801, 20):
            v = ll(x0, s)
            if millor is None or v > millor[0]:
                millor = (v, x0, s)
    _, x0, s = millor
    for s2 in range(max(10, s - 50), s + 51, 10):
        for x02 in range(x0 - 30, x0 + 31, 5):
            v = ll(x02, s2)
            if v > millor[0]:
                millor = (v, x02, s2)
    return millor[1], millor[2]


def valida_cota(est):
    serie = llegeix('serie.json')
    cota = {(d['data'], z): v.get('cota') for d in serie['dies'] for z, v in d['zones'].items()}
    xs, ys, enc, n = [], [], 0, 0
    files = []
    for f in sorted(os.listdir(D('validacio'))):
        if not f.startswith('temporada_'):
            continue
        t = llegeix('validacio', f)
        camps = t['camps_s2'] if isinstance(t['camps_s2'], list) else None
        for fila in t['s2']:
            codi, data, g = fila[0], fila[1], fila[2]
            e = est.get(codi)
            if g is None or not e or not e.get('zona'):
                continue
            c = cota.get((data, e['zona']))
            if c is None:
                continue
            d = e['alt'] - c
            neu = 1 if g >= LLINDAR_CM else 0
            xs.append(d); ys.append(neu)
            n += 1
            if (d >= 0) == bool(neu):
                enc += 1
            files.append((d, neu))
    x0, s = logistica(xs, ys)
    q = math.log(3)           # 25 % i 75 %
    # Error de la cota en metres: per a cada parella mal classificada, a quina distància de la cota era
    mal = sorted(abs(d) for d, nn in files if (d >= 0) != bool(nn))
    return {'n': n, 'encert': round(100 * enc / n, 1) if n else None,
            'biaix_m': round(x0), 'dispersio_m': round(s * q),
            'mal_classificades_mediana_m': round(st.median(mal)) if mal else None,
            'nota': 'biaix_m > 0: a les estacions la neu comença més amunt que la cota del satèl·lit'}


# ---------- 3. Regla isoterma − 300 m
def valida_regla():
    serie = llegeix('serie.json')
    per_t = {}
    for d in serie['dies']:
        per_t.setdefault(temporada(d['data']), []).append(d)
    marges, per_lag = [], {}
    casos = []
    for t, dies in per_t.items():
        try:
            c = llegeix('clima', 'temporada_%d.json' % t)
        except OSError:
            continue
        ini = dt.date.fromisoformat(c['inici'])
        iso = (c.get('xema') or {}).get('isoterma') or []
        dies = sorted(dies, key=lambda d: d['data'])
        for a, b in zip(dies, dies[1:]):
            db = dt.date.fromisoformat(b['data'])
            for z in serie['zones']:
                if z == ZT:
                    continue
                ca, cb = (a['zones'].get(z) or {}).get('cota'), (b['zones'].get(z) or {}).get('cota')
                if ca is None or cb is None or cb > ca - 100:
                    continue
                neu = (c['era5'].get(z) or {}).get('neu') or []
                pes, suma, lag = 0.0, 0.0, None
                for k in range(1, 4):
                    i = (db - dt.timedelta(days=k) - ini).days
                    if 0 <= i < len(neu) and i < len(iso) and neu[i] and neu[i] >= 2 and iso[i] is not None:
                        pes += neu[i]; suma += neu[i] * iso[i]
                        lag = k if lag is None else lag
                if pes < 2:
                    continue
                m = suma / pes - cb
                marges.append(m)
                per_lag.setdefault(lag, []).append(m)
                casos.append({'data': b['data'], 'zona': z, 'cota': cb, 'isoterma': round(suma / pes), 'dies': lag})
    r = resum(marges) or {}
    return dict(r, regla_m=MARGE_REGLA, per_dies={str(k): resum(v) for k, v in sorted(per_lag.items())}, casos=casos)


# ---------- 4. Dispersió del % de l'habitual
def interpola(dies, z, t):
    ini = dt.date(t, 11, 1)
    pts = [((dt.date.fromisoformat(d['data']) - ini).days, d['zones'][z]['neu_est_ha'] / 100)
           for d in dies if d['zones'].get(z) and d['zones'][z].get('neu_est_ha') is not None]
    pts = [p for p in pts if p[0] >= 0]
    if len(pts) < 5:
        return None
    out = [None] * 213
    for (d0, v0), (d1, v1) in zip(pts, pts[1:]):
        for k in range(d0, min(d1, 212) + 1):
            out[k] = v0 + (v1 - v0) * (k - d0) / max(d1 - d0, 1)
    return out


def dispersio_habitual():
    serie = llegeix('serie.json')
    per_t = {}
    for d in serie['dies']:
        per_t.setdefault(temporada(d['data']), []).append(d)
    actual = max(per_t)
    anys = [t for t in per_t if t != actual]
    res = {}
    for z in serie['zones']:
        s = {t: interpola(per_t[t], z, t) for t in anys}
        s = {t: v for t, v in s.items() if v}
        rel = []          # amplada de la franja normal (terciles) en % de la mitjana
        for k in range(0, 213, 2):
            vals = sorted(v[k] for v in s.values() if v[k] is not None)
            if len(vals) < 5:
                continue
            m = st.mean(vals)
            if m < 5:
                continue
            t1 = vals[int(round((len(vals) - 1) / 3))]
            t2 = vals[int(round(2 * (len(vals) - 1) / 3))]
            rel.append((100 * t1 / m, 100 * t2 / m, 100 * min(vals) / m, 100 * max(vals) / m))
        if rel:
            res[z] = {'tercil_baix_pct': round(st.median(r[0] for r in rel)),
                      'tercil_alt_pct': round(st.median(r[1] for r in rel)),
                      'minim_pct': round(st.median(r[2] for r in rel)),
                      'maxim_pct': round(st.median(r[3] for r in rel)),
                      'temporades': len(s)}
    return res


# ---------- 5. Soroll de la superfície entre imatges seguides sense nevada
def soroll_superficie():
    serie = llegeix('serie.json')
    per_t = {}
    for d in serie['dies']:
        per_t.setdefault(temporada(d['data']), []).append(d)
    canvis = []
    for t, dies in per_t.items():
        try:
            c = llegeix('clima', 'temporada_%d.json' % t)
        except OSError:
            continue
        ini = dt.date.fromisoformat(c['inici'])
        neu = (c['era5'].get(ZT) or {}).get('neu') or []
        fus = (c['era5'].get(ZT) or {}).get('fusio') or []
        dies = sorted(dies, key=lambda d: d['data'])
        for a, b in zip(dies, dies[1:]):
            da, db = dt.date.fromisoformat(a['data']), dt.date.fromisoformat(b['data'])
            if (db - da).days > 6:
                continue
            ii = range((da - ini).days + 1, (db - ini).days + 1)
            if any(i >= len(neu) or neu[i] is None or neu[i] >= 0.5 for i in ii):
                continue
            if any(i >= len(fus) or fus[i] is None or fus[i] >= 0.5 for i in ii):
                continue
            va, vb = a['zones'][ZT].get('neu_est_ha'), b['zones'][ZT].get('neu_est_ha')
            if va is None or vb is None:
                continue
            canvis.append(abs(vb - va) / 100)
    if not canvis:
        return None
    s = sorted(canvis)
    return {'n': len(s), 'mediana_km2': round(st.median(s)), 'p80_km2': round(s[int(0.8 * (len(s) - 1))]),
            'p90_km2': round(s[int(0.9 * (len(s) - 1))])}


def main():
    est, gruix = estacions_i_gruix()
    out = {'versio': VERSIO, 'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
           'estacions': {k: {'nom': e['nom'], 'alt': e['alt'], 'zona': e.get('zona')} for k, e in est.items()},
           'fusio': valida_fusio(est, gruix),
           'cota_estacions': valida_cota(est),
           'regla_isoterma': valida_regla(),
           'habitual': dispersio_habitual(),
           'soroll_superficie': soroll_superficie()}
    with open(D('validacio_productes.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    sense = dict(out)
    sense['fusio'] = {k: v for k, v in out['fusio'].items() if k != 'estacions'}
    sense['regla_isoterma'] = {k: v for k, v in out['regla_isoterma'].items() if k != 'casos'}
    print(json.dumps(sense, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
