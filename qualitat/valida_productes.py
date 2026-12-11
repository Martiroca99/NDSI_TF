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
6. Per què Sentinel-2 i MODIS no diuen el mateix (validacio.html#s2-modis): a partir de les parelles
   de dades/validacio_parelles.csv, els dies i estacions que tots dos veuen clar: detecció de cada
   satèl·lit segons el gruix mesurat, i NDSI de MODIS els dies que Sentinel-2 veu neu i MODIS no.
   I el desnivell que hi ha dins d'una cel·la de 500 m (la mida d'un píxel de MODIS) a l'alta muntanya
   de l'àrea d'estudi (mitjana ≥ 1.500 m), amb el relleu de 30 m del web (dades/relleu).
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
VERSIO = 2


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
            'p10': round(q(0.1), 1), 'p25': round(q(0.25), 1), 'p75': round(q(0.75), 1), 'p90': round(q(0.9), 1)}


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
    perfils = llegeix('perfils.json')
    franges = perfils['franges']
    info = {(d['data'], z): v for d in serie['dies'] for z, v in d['zones'].items()}

    def inici(data, z):        # com iniciNeu() d'index.html: primera franja amb >= 20 % nevat (per sota de 3.100 m)
        llista = ((perfils['dies'].get(data) or {}).get(z) or [None])[0]
        for i, v in enumerate(llista or []):
            if int(franges[i].split('-')[0]) >= 3100:
                break
            if v is not None and v >= 20:
                return int(franges[i].split('-')[0])
        return None

    grups = {'fiable': [], 'r2_baix': [], 'inici_20': []}
    for f in sorted(os.listdir(D('validacio'))):
        if not f.startswith('temporada_'):
            continue
        t = llegeix('validacio', f)
        for fila in t['s2']:
            codi, data, g = fila[0], fila[1], fila[2]
            e = est.get(codi)
            if g is None or not e or not e.get('zona'):
                continue
            v = info.get((data, e['zona']))
            if not v:
                continue
            neu = 1 if g >= LLINDAR_CM else 0
            c = v.get('cota')
            fiable = c is not None and (v.get('pct_nevat') or 0) >= 2 and (v.get('r2') is None or v['r2'] >= 0.7)
            if c is not None and fiable:
                grups['fiable'].append((e['alt'] - c, neu))
            elif c is not None:
                grups['r2_baix'].append((e['alt'] - c, neu))
            if not fiable:
                ci = inici(data, e['zona'])
                if ci is not None:
                    grups['inici_20'].append((e['alt'] - ci, neu))
    out = {}
    for k, files in grups.items():
        if not files:
            continue
        xs, ys = [d for d, _ in files], [n for _, n in files]
        enc = sum(1 for d, n in files if (d >= 0) == bool(n))
        mal = sorted(abs(d) for d, n in files if (d >= 0) != bool(n))
        r = {'n': len(files), 'encert': round(100 * enc / len(files), 1),
             'mal_classificades_mediana_m': round(st.median(mal)) if mal else None}
        if len(files) >= 50:
            x0, s = logistica(xs, ys)
            r.update(neu_50pct_m=x0, transicio_25_75_m=round(2 * s * math.log(3)))
        out[k] = r
    out['nota'] = ('d = altitud de l\'estació − cota de la seva zona. neu_50pct_m: valor de d on la meitat de '
                   'les estacions tenen neu (negatiu: les estacions tenen neu per sota de la cota del satèl·lit).')
    return out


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
                pes, suma, lag, dies_neu = 0.0, 0.0, None, []
                for k in range(1, 4):
                    i = (db - dt.timedelta(days=k) - ini).days
                    if 0 <= i < len(neu) and i < len(iso) and neu[i] and neu[i] >= 2 and iso[i] is not None:
                        pes += neu[i]; suma += neu[i] * iso[i]
                        lag = k if lag is None else lag
                        dies_neu.append(k)
                if pes < 2:
                    continue
                m = suma / pes - cb
                marges.append(m)
                per_lag.setdefault(lag, []).append(m)
                casos.append({'data': b['data'], 'zona': z, 'cota': cb, 'isoterma': round(suma / pes), 'dies': lag, 'dies_neu': dies_neu})
    r = resum(marges) or {}
    return dict(r, regla_m=MARGE_REGLA, per_dies={str(k): resum(v) for k, v in sorted(per_lag.items())}, casos=casos)


# ---------- 3b. Cota prevista (Open-Meteo, isoterma − 300 m) contra la cota vista per Sentinel-2
def valida_previsio(casos):
    """Per a cada cas de valida_regla(): la cota prevista com la calcula el web (mínim, a les hores amb
    precipitació ≥ 0,1 mm, de la isoterma de 0 °C − 300 m, als dies de nevada) contra la cota de Sentinel-2.
    Les previsions són les de l'API de previsions històriques d'Open-Meteo (primeres hores de cada passada
    del model): és l'error mínim que es pot esperar, a més termini serà més gran."""
    om = {}
    dir_om = os.path.join(ARREL, 'qualitat', 'openmeteo')
    if not os.path.isdir(dir_om):
        return None
    for f in os.listdir(dir_om):
        with open(os.path.join(dir_om, f), encoding='utf-8') as fh:
            d = json.load(fh)
        for z, v in d['zones'].items():
            o = om.setdefault(z, {})
            for t, iso, pr in zip(v['time'], v['iso'], v['pr']):
                if iso is not None and pr is not None:
                    o.setdefault(t[:10], []).append((iso, pr))
    errs = []
    for c in casos:
        o = om.get(c['zona'])
        if not o:
            continue
        db = dt.date.fromisoformat(c['data'])
        cotes = []
        for k in c.get('dies_neu', []):
            dia = (db - dt.timedelta(days=k)).isoformat()
            cotes += [iso - MARGE_REGLA for iso, pr in o.get(dia, []) if pr >= 0.1]
        if not cotes:
            continue
        errs.append(min(cotes) - c['cota'])
    r = resum(errs)
    return dict(r, font='Open-Meteo, API de previsions històriques') if r else None


# ---------- 6. Aigua a la neu contra els parts de neu de la CHE (ERHIN, model ASTER)
NOSTRES = ['Aran - Franja Nord de la Pallaresa', 'Ribagorçana - Vall Fosca', 'Pallaresa', 'Perafita - Puigpedrós']
CHE = ['12', '13', '14', '15', '17']        # Garona (Bossòst + Torán), N. Ribagorzana, N. Pallaresa, Segre (sense Valira: Andorra)
# Superfície de cada conca (km²), de la taula dels informes ERHIN (columna «Superficie»)
AREA_CHE = {'12': 475.7, '13': 108.4, '14': 566.6, '15': 2064.3, '17': 1239.6}


def valida_erhin():
    f = os.path.join(ARREL, 'qualitat', 'erhin', 'erhin.json')
    if not os.path.exists(f):
        return None
    with open(f, encoding='utf-8') as fh:
        erhin = json.load(fh)['dies']
    nostres = {}
    for fi in sorted(os.listdir(D('swe_alta'))):
        if not fi.startswith('temporada_'):
            continue
        t = llegeix('swe_alta', fi)
        for data, v in t['dies'].items():
            z = v.get('zones') or {}
            if all(n in z and z[n].get('hm3') is not None for n in NOSTRES):
                nostres[data] = sum(z[n]['hm3'] for n in NOSTRES)
    dates = sorted(nostres)
    files = []
    for data, v in sorted(erhin.items()):
        if not all(k in v for k in CHE):
            continue
        che = sum(v[k] for k in CHE)
        d = dt.date.fromisoformat(data)
        abans = [x for x in dates if x <= data]
        despres = [x for x in dates if x >= data]
        if not abans or not despres:
            continue
        a, b = abans[-1], despres[0]
        da, db = dt.date.fromisoformat(a), dt.date.fromisoformat(b)
        if (db - da).days > 8:
            continue
        w = 0 if a == b else (d - da).days / (db - da).days
        nos = nostres[a] + w * (nostres[b] - nostres[a])
        files.append({'data': data, 'nostre_hm3': round(nos, 1), 'che_hm3': round(che, 1)})
    valides = [x for x in files if x['che_hm3'] >= 10]
    if not valides:
        return None
    rat = sorted(x['nostre_hm3'] / x['che_hm3'] for x in valides)
    q = lambda p: rat[min(len(rat) - 1, int(round(p * (len(rat) - 1))))]
    xs, ys = [x['che_hm3'] for x in valides], [x['nostre_hm3'] for x in valides]
    mx, my = st.mean(xs), st.mean(ys)
    sxy = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
    r = sxy / math.sqrt(sum((a - mx) ** 2 for a in xs) * sum((b - my) ** 2 for b in ys))
    area_nostra = sum(llegeix('swe_alta.json')['arees_km2'][z] for z in NOSTRES)
    area_che = sum(AREA_CHE[k] for k in CHE)
    return {'n': len(valides), 'area_nostra_km2': round(area_nostra), 'area_che_km2': round(area_che),
            'mediana_ratio_per_km2': round(st.median(rat) * area_che / area_nostra, 2),
            'mediana_ratio': round(st.median(rat), 2),
            'ratio_per_mes': {m: round(st.median(x['nostre_hm3'] / x['che_hm3'] for x in valides if x['data'][5:7] == m), 2)
                              for m in sorted(set(x['data'][5:7] for x in valides))}, 'p25_ratio': round(q(0.25), 2), 'p75_ratio': round(q(0.75), 2),
            'r': round(r, 2), 'nostres_zones': NOSTRES, 'punts_che': CHE, 'setmanes': files,
            'font': 'CHE, parts de neu setmanals (programa ERHIN del MITECO, model ASTER)'}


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


# ---------- 6. Sentinel-2 i MODIS: mateixos dies, gruix i desnivell dins d'un píxel de 500 m
FRANGES_GRUIX = [(2, 10), (10, 30), (30, 60), (60, None)]


def quartils(v):
    v = sorted(v)
    q = lambda f: v[min(len(v) - 1, int(round(f * (len(v) - 1))))]
    return [round(q(.25), 2), round(q(.5), 2), round(q(.75), 2)]


def desnivell_pixel_modis(mida_m=500, alt_min=1500):
    """Desnivell (màx. − mín.) dins de cel·les de ~500 m de costat, només les que són senceres dins les zones
    i amb altitud mitjana ≥ alt_min. Relleu Copernicus GLO-30 (dades/relleu, altitud = R*256 + G)."""
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return None
    idx = llegeix('relleu', 'index.json')
    W, H, P = idx['ample'], idx['alt'], idx['peca']
    fila = [None] * H
    for p in idx['peces']:
        r, c = map(int, p.split('_'))
        im = Image.open(D('relleu', 'r_%s.webp' % p)).convert('RGB')
        w, h = im.size
        px = im.load()
        for y in range(h):
            if fila[r * P + y] is None:
                fila[r * P + y] = [None] * W
            f = fila[r * P + y]
            for x in range(w):
                R, G, _ = px[x, y]
                f[c * P + x] = R * 256 + G
    zones = llegeix('zones.geojson')
    mask = Image.new('L', (W, H), 0)
    dib = ImageDraw.Draw(mask)
    for f in zones['features']:
        g = f['geometry']
        for poli in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
            dib.polygon([((x - idx['oest']) / idx['pas_lon'], (idx['nord'] - y) / idx['pas_lat']) for x, y, *_ in poli[0]], fill=1)
    mk = mask.load()
    m_lat = 111320 * idx['pas_lat']
    ry = round(mida_m / m_lat)
    rx = round(mida_m / (m_lat * math.cos(math.radians(idx['nord'] - idx['pas_lat'] * H / 2))))
    rangs = []
    for i in range(0, H - ry, ry):
        for j in range(0, W - rx, rx):
            if not all(mk[j + a, i + b] for a in (0, rx - 1) for b in (0, ry - 1)):
                continue
            v = [fila[i + b][j + a] for b in range(ry) for a in range(rx)]
            if None in v or not all(mk[j + a, i + b] for b in range(0, ry, 3) for a in range(0, rx, 3)):
                continue
            if sum(v) / len(v) < alt_min:
                continue
            rangs.append(max(v) - min(v))
    if not rangs:
        return None
    rangs.sort()
    return {'n_cel_les': len(rangs), 'mida_m': mida_m, 'alt_min': alt_min, 'mediana_m': round(st.median(rangs)),
            'p25_m': rangs[len(rangs) // 4], 'p75_m': rangs[3 * len(rangs) // 4],
            'mes_de_100m': round(sum(r > 100 for r in rangs) / len(rangs), 3)}


def s2_modis():
    import csv
    s2, md = {}, {}
    with open(D('validacio_parelles.csv'), encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            if r['satel_lit_clar'] != '1' or r['neu_terreny'] == '':
                continue
            (s2 if r['sensor'] == 'Sentinel-2' else md)[(r['codi_estacio'], r['data'])] = r
    comuns = [k for k in s2 if k in md]
    if not comuns:
        return None
    gruix = []
    for lo, hi in FRANGES_GRUIX:
        ks = [k for k in comuns if s2[k]['neu_terreny'] == '1' and float(s2[k]['gruix_cm']) >= lo and (hi is None or float(s2[k]['gruix_cm']) < hi)]
        if ks:
            gruix.append({'de_cm': lo, 'a_cm': hi, 'n': len(ks),
                          'deteccio_s2': round(sum(s2[k]['satel_lit_neu'] == '1' for k in ks) / len(ks), 3),
                          'deteccio_modis': round(sum(md[k]['satel_lit_neu'] == '1' for k in ks) / len(ks), 3)})
    nomes_s2 = [k for k in comuns if s2[k]['satel_lit_neu'] == '1' and md[k]['satel_lit_neu'] == '0']
    nomes_m = [k for k in comuns if s2[k]['satel_lit_neu'] == '0' and md[k]['satel_lit_neu'] == '1']
    ndsi = [float(md[k]['ndsi']) for k in nomes_s2 if md[k]['ndsi'] not in ('', None)]
    # Prova de McNemar (amb correcció de continuïtat) sobre els dies que no coincideixen: qui té raó segons l'estació
    a = sum(s2[k]['neu_terreny'] == '1' for k in nomes_s2) + sum(s2[k]['neu_terreny'] == '0' for k in nomes_m)
    b = len(nomes_s2) + len(nomes_m) - a
    chi2 = (abs(a - b) - 1) ** 2 / (a + b) if a + b else 0
    mcnemar = {'s2_encerta': a, 'modis_encerta': b, 'chi2': round(chi2, 1), 'p': float('%.2g' % math.erfc(math.sqrt(chi2 / 2)))}
    return {'mcnemar': mcnemar,'n_comuns': len(comuns), 'per_gruix': gruix,
            'nomes_s2': {'n': len(nomes_s2), 'amb_neu_estacio': sum(s2[k]['neu_terreny'] == '1' for k in nomes_s2),
                         'ndsi_modis_quartils': quartils(ndsi) if ndsi else None},
            'nomes_modis': {'n': len(nomes_m), 'amb_neu_estacio': sum(s2[k]['neu_terreny'] == '1' for k in nomes_m)},
            'desnivell_pixel_modis': desnivell_pixel_modis()}


def main():
    est, gruix = estacions_i_gruix()
    out = {'versio': VERSIO, 'generat': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
           'estacions': {k: {'nom': e['nom'], 'alt': e['alt'], 'zona': e.get('zona')} for k, e in est.items()},
           'fusio': valida_fusio(est, gruix),
           'cota_estacions': valida_cota(est),
           'regla_isoterma': valida_regla(),
           'erhin': valida_erhin(),
           'habitual': dispersio_habitual(),
           'soroll_superficie': soroll_superficie(),
           's2_modis': s2_modis()}
    out['cota_prevista'] = valida_previsio(out['regla_isoterma'].get('casos', []))
    with open(D('validacio_productes.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    sense = dict(out)
    sense['fusio'] = {k: v for k, v in out['fusio'].items() if k != 'estacions'}
    sense['regla_isoterma'] = {k: v for k, v in out['regla_isoterma'].items() if k != 'casos'}
    sense['erhin'] = {k: v for k, v in (out['erhin'] or {}).items() if k != 'setmanes'}
    sense.pop('estacions', None)
    print(json.dumps(sense, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
