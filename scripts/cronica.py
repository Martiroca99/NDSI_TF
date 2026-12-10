"""Crònica setmanal de la neu (cronica.html): un resum automàtic de cada setmana, en català, castellà i anglès.

No fa servir Earth Engine: només llegeix dades que el web ja té.
  python scripts/cronica.py            # crònica del dilluns d'aquesta setmana (i les de la temporada que faltin)
  python scripts/cronica.py --totes    # torna a escriure totes les de la temporada

Escriu:
  dades/croniques/AAAA-MM-DD.json   una per dilluns (data de la crònica)
  dades/croniques/index.json        llista, la més nova primer
  cronica.xml                       canal RSS (en català) amb les 20 últimes
Sentinel-2 sempre per davant (com a tot el web):
  - superfície nevada, cota i «respecte a l'habitual»: Sentinel-2 (dades/serie.json), el mateix càlcul que la portada
    (index.html pintaComparacio) i la targeta per a xarxes (xarxes/targeta.py);
  - aigua a la neu: la millor estimació (Sentinel-2 + estacions, dades/swe_alta.json), la mateixa xifra que hidrologia.html;
  - MODIS i ERA5-Land (dades/clima/) només com a context històric 2000–2025, i dit així: posició entre els 25 hiverns
    (MODIS) i % del normal de l'aigua (ERA5-Land, com la targeta «És molt o poc?» d'hidrologia);
  - fusió (dades/fusio.json).
"""
import datetime as dt
import json
import os
import sys
from xml.sax.saxutils import escape

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'https://martiroca99.github.io/nivomarti/'
TOT = "Tota l'àrea"
VISIBLE_MIN = 90      # % visible perquè una imatge Sentinel-2 compti (les ennuvolades enganyen)
DIES_MIN = 5          # la imatge de comparació ha de ser com a mínim 5 dies més antiga
CANVI = 50            # km²: per sota, la setmana es considera estable
MIN_NORMAL = 5        # % nevat habitual mínim per comparar amb l'habitual (a la tardor és massa soroll)
MIN_MITJANA_SWE = 5   # mm: com MIN_MITJANA d'hidrologia.js (per sota, el % del normal no diu res)

MESOS = {
    'ca': ['de gener', 'de febrer', 'de març', "d'abril", 'de maig', 'de juny', 'de juliol', "d'agost", 'de setembre', "d'octubre", 'de novembre', 'de desembre'],
    'es': ['de enero', 'de febrero', 'de marzo', 'de abril', 'de mayo', 'de junio', 'de julio', 'de agosto', 'de septiembre', 'de octubre', 'de noviembre', 'de diciembre'],
    'en': ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}
ZONA_CURT = {
    'Aran - Franja Nord de la Pallaresa': ("l'Aran", 'el Arán', 'Aran'),
    'Ribagorçana - Vall Fosca': ('la Ribagorçana', 'la Ribagorçana', 'Ribagorçana'),
    'Pallaresa': ('la Pallaresa', 'la Pallaresa', 'Pallaresa'),
    'Perafita - Puigpedrós': ('Perafita-Puigpedrós', 'Perafita-Puigpedrós', 'Perafita-Puigpedrós'),
    'Vessant Nord del Cadí - Moixeró': ('el Cadí-Moixeró', 'el Cadí-Moixeró', 'Cadí-Moixeró'),
    'Ter - Freser': ('el Ter-Freser', 'el Ter-Freser', 'Ter-Freser'),
    'Prepirineu': ('el Prepirineu', 'el Prepirineo', 'the Pre-Pyrenees'),
}
IDI = ['ca', 'es', 'en']


def nf(x, l):
    s = '{:,.0f}'.format(round(x))
    return s.replace(',', '.') if l != 'en' else s


def nf_sig(x, l):
    return ('+' if x > 0 else '−' if x < 0 else '') + nf(abs(x), l)


def pct_txt(x, l):
    if x >= 10:
        return str(round(x))
    t = '%.1f' % x
    return t if l == 'en' else t.replace('.', ',')


def el_pc(t, l):
    """En català, «l'11 %», «l'1 %», «el 54 %»; en castellà «el 54 %» ja va al text; en anglès res."""
    if l != 'ca':
        return t
    return ("l'" if t.split(',')[0] in ('1', '11') else 'el ') + t


def mm_txt(x, l):
    """mm com hidrologia.html: un decimal per sota de 10."""
    if x >= 10:
        return nf(x, l)
    t = '%.1f' % x
    return t if l == 'en' else t.replace('.', ',')


def data_txt(iso, l):
    d = dt.date.fromisoformat(iso)
    return ('%d %s' % (d.day, MESOS[l][d.month - 1])) if l != 'en' else '%d %s' % (d.day, MESOS[l][d.month - 1])


def zona(z, l):
    return ZONA_CURT[z][IDI.index(l)]


def temporada(d):
    return d.year if d.month >= 10 else d.year - 1


# Sèrie Sentinel-2 interpolada cada 2 dies des de l'1 de novembre (igual que index.html i xarxes/targeta.py)
PAS_S2, N_S2 = 2, 106


def temporada_s2(d):
    a, m = int(d[:4]), int(d[5:7])
    return a if m >= 11 else a - 1


def dins_temporada_s2(d):
    m, dia = int(d[5:7]), int(d[8:10])
    return m >= 11 or m <= 5 or (m == 6 and dia == 1)


def interpolada_s2(dies, a0):
    ini = dt.date(a0, 11, 1)
    pts = [((dt.date.fromisoformat(d['data']) - ini).days, d['zones'][TOT]['neu_est_ha'] / 100) for d in dies
           if temporada_s2(d['data']) == a0 and d['zones'].get(TOT) and d['zones'][TOT].get('neu_est_ha') is not None]
    if len(pts) < 3:
        return None
    if pts[0][0] > 0:
        pts.insert(0, (0, 0))
    out, j = [], 0
    for i in range(N_S2 + 1):
        x = i * PAS_S2
        while j < len(pts) - 2 and pts[j + 1][0] < x:
            j += 1
        a, b = pts[j], pts[j + 1]
        if x < pts[0][0] or x > pts[-1][0]:
            out.append(None)
            continue
        out.append(a[1] if b[0] == a[0] else a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))
    return out


def fmt_v(v, l):
    """Volum arrodonit com a hidrologia.html (fmtV): dues xifres significatives."""
    if v >= 100:
        return nf(round(v / 10) * 10, l)
    if v >= 10:
        return nf(v, l)
    t = '%.1f' % v
    return t if l == 'en' else t.replace('.', ',')


def llegeix(*cami):
    with open(os.path.join(ARREL, *cami), encoding='utf-8') as f:
        return json.load(f)


# ---------------------------------------------------------------- dades
class Dades:
    def __init__(self):
        s = llegeix('dades', 'serie.json')
        self.s2 = [d for d in s['dies'] if float(d.get('visible') or 0) >= VISIBLE_MIN and d['zones'].get(TOT)]
        self.resum = llegeix('dades', 'clima', 'resum.json')
        self.temp = {}
        for a in self.resum['temporades']:
            try:
                self.temp[a] = llegeix('dades', 'clima', 'temporada_%d.json' % a)
            except OSError:
                pass
        self.serie_tota = s['dies']          # totes les imatges, com la portada (per al % respecte a l'habitual)
        try:
            self.alta = llegeix('dades', 'swe_alta.json')
        except OSError:
            self.alta = None
        try:
            self.fusio = llegeix('dades', 'fusio.json')
        except OSError:
            self.fusio = None

    def imatge(self, fins):
        """Última imatge clara fins a la data (inclosa)."""
        c = [d for d in self.s2 if d['data'] <= fins]
        return c[-1] if c else None

    def modis(self, dia_m):
        """% nevat MODIS de la temporada a la data, el normal i la posició entre totes les temporades."""
        t = temporada(dia_m)
        if t not in self.temp:
            return None
        serie = self.temp[t]['modis']['zones'][TOT]['total']
        i = min((dia_m - dt.date(t, 10, 1)).days, len(serie) - 1)
        while i >= 0 and serie[i] is None:
            i -= 1
        if i < 0:
            return None
        normal = self.resum['clima'][TOT]['neu']['mitjana'][i]
        vals = []
        for a, tt in self.temp.items():
            v = tt['modis']['zones'][TOT]['total']
            if i < len(v) and v[i] is not None:
                vals.append((v[i], a))
        rang = 1 + sum(1 for v, a in vals if v > serie[i])
        return {'dia': (dt.date(t, 10, 1) + dt.timedelta(days=i)).isoformat(), 'pct': serie[i], 'normal': normal,
                'rang': rang, 'n': len(vals)}

    def swe(self, dia_m):
        t = temporada(dia_m)
        if t not in self.temp:
            return None
        serie = self.temp[t]['era5'].get(TOT, {}).get('swe') or []
        i = min((dia_m - dt.date(t, 10, 1)).days, len(serie) - 1)
        while i >= 0 and serie[i] is None:
            i -= 1
        if i < 0:
            return None
        normal = self.resum['clima'][TOT]['swe']['mitjana'][i]
        km2 = self.resum['arees_km2'][TOT]['total']
        return {'dia': (dt.date(t, 10, 1) + dt.timedelta(days=i)).isoformat(), 'mm': serie[i], 'normal': normal,
                'hm3': serie[i] * km2 / 1000}

    def habitual(self, dia_m):
        """% de superfície nevada (Sentinel-2) respecte a la mitjana de les altres temporades: el MATEIX càlcul que la portada
        (index.html, pintaComparacio + serieInterpolada) i xarxes/targeta.py, amb les imatges fins al dilluns."""
        fins = dia_m.isoformat()
        dies = [d for d in self.serie_tota if d['data'] <= fins and dins_temporada_s2(d['data'])]
        actual = temporada_s2(fins)
        anys = sorted({temporada_s2(d['data']) for d in dies} - {actual})
        altres = [x for x in (interpolada_s2(dies, a) for a in anys) if x]
        meva = interpolada_s2(dies, actual) or []
        for k in range(len(meva) - 1, -1, -1):
            v = [x[k] for x in altres if x[k] is not None]
            if meva[k] is not None and len(v) >= 3 and sum(v):
                mitj = sum(v) / len(v)
                return {'dia': (dt.date(actual, 11, 1) + dt.timedelta(days=k * PAS_S2)).isoformat(), 'km2': meva[k], 'mitjana': mitj,
                        'pct': round(100 * meva[k] / mitj), 'des_de': min(anys), 'fins_a': max(anys) + 1}
        return None

    def aigua(self, dia_m):
        """Millor estimació de l'aigua a la neu (Sentinel-2 + estacions), la mateixa que hidrologia.html:
        última data amb valor fins al dilluns, en hm³, amb l'interval del 80 %."""
        if not self.alta:
            return None
        t = self.alta['temporades'].get(str(temporada(dia_m)))
        z = t and t['zones'].get(TOT)
        if not z:
            return None
        for i in range(len(t['dies']) - 1, -1, -1):
            if t['dies'][i] <= dia_m.isoformat() and z['mm'][i] is not None:
                hm3 = z['mm'][i] * self.alta['arees_km2'][TOT] / 1000
                return {'dia': t['dies'][i], 'mm': z['mm'][i], 'hm3': hm3,
                        'lo': hm3 * self.alta['factor_baix'], 'hi': hm3 * self.alta['factor_alt']}
        return None

    def serie_temporada(self, dia_m):
        t = temporada(dia_m)
        ini = dt.date(t, 10, 1).isoformat()
        return [[d['data'], round(d['zones'][TOT]['neu_est_ha'] / 100)] for d in self.s2 if ini <= d['data'] <= dia_m.isoformat()]


# ---------------------------------------------------------------- textos
T = {
    'ca': {
        'puja': 'La neu guanya terreny: {0} km²', 'baixa': 'La neu recula: {0} km²',
        'estable': 'Setmana estable per a la neu al Pirineu', 'primera': 'Primera crònica de la temporada', 'sense': 'Setmana sense imatges noves del satèl·lit',
        'ara': 'El {0}, el satèl·lit Sentinel-2 veia {1} km² nevats al Pirineu català, {2} % del territori.',
        'compara': ' A la imatge clara anterior, del {0}, n\'hi havia {1} km²: la superfície nevada ha variat {2} km².',
        'repe': ' No hi ha cap imatge clara més nova: és la mateixa que la setmana passada.',
        'zona_mes': ' On més ha canviat és {0} ({1} km²).',
        'pic': ' Entremig, el {0}, havia arribat a {1} km².',
        'cota': 'La neu comença cap als {0} m a les obagues', 'cota_s': ' i cap als {0} m a les solanes', 'cota_s_no': ', i a les solanes encara n\'hi ha poca',
        'cota_dif': ' ({0} m respecte a la imatge anterior)', 'punt': '.',
        'hab': 'Comparat amb la mitjana de les temporades {0} vistes per Sentinel-2, la superfície nevada del {1} és {2} % de l\'habitual: {3}.',
        'modis': ' Amb la perspectiva més llarga dels hiverns des del 2000 (satèl·lit MODIS, de menys detall), és la {0} temporada amb més neu en aquesta data, de {1}.',
        'molt_mes': 'molta més neu que de costum', 'mes': 'més neu que de costum', 'normal': 'una quantitat normal', 'menys': 'menys neu que de costum', 'molt_menys': 'molta menys neu que de costum',
        'aviat': 'Encara és massa aviat per comparar amb l\'habitual: a la tardor la neu va i ve.',
        'aigua': 'La neu guarda uns {0} hm³ d\'aigua ({1} mm de mitjana), probablement entre {2} i {3} hm³: és la millor estimació, feta amb Sentinel-2 i les estacions de neu ({4}).',
        'aigua_cap': 'Encara gairebé no hi ha aigua guardada a la neu (estimació del {0} amb Sentinel-2 i les estacions).',
        'aigua_model': 'Encara no hi ha estimació de l\'aigua amb satèl·lit; el model ERA5-Land, que sol quedar-se curt, en calcula unes {0} hm³ ({1}).',
        'era5': ' Per saber si és molt o poc cal la sèrie llarga del model ERA5-Land (2000–2025): hi ha {0} % de l\'aigua habitual per aquestes dates.',
        'fusio_ok': ' Amb la neu acumulada fins ara, el model de fusió (MODIS i ERA5-Land, 2000–2025) apunta a {0}.', 'fusio_hora': '{0} dies abans del normal', 'fusio_tard': '{0} dies més tard del normal', 'fusio_normal': 'dates normals',
        'rang': ['1a', '2a', '3a', '4a', '5a', '6a', '7a', '8a', '9a', '10a'], 'rang_n': '{0}a',
    },
    'es': {
        'puja': 'La nieve gana terreno: {0} km²', 'baixa': 'La nieve retrocede: {0} km²',
        'estable': 'Semana estable para la nieve en el Pirineo', 'primera': 'Primera crónica de la temporada', 'sense': 'Semana sin imágenes nuevas del satélite',
        'ara': 'El {0}, el satélite Sentinel-2 veía {1} km² nevados en el Pirineo catalán, el {2} % del territorio.',
        'compara': ' En la imagen clara anterior, del {0}, había {1} km²: la superficie nevada ha variado {2} km².',
        'repe': ' No hay ninguna imagen clara más reciente: es la misma que la semana pasada.',
        'zona_mes': ' Donde más ha cambiado es en {0} ({1} km²).',
        'pic': ' Entre medias, el {0}, había llegado a {1} km².',
        'cota': 'La nieve empieza hacia los {0} m en las umbrías', 'cota_s': ' y hacia los {0} m en las solanas', 'cota_s_no': ', y en las solanas aún hay poca',
        'cota_dif': ' ({0} m respecto a la imagen anterior)', 'punt': '.',
        'hab': 'Comparada con la media de las temporadas {0} vistas por Sentinel-2, la superficie nevada del {1} es el {2} % de lo habitual: {3}.',
        'modis': ' Con la perspectiva más larga de los inviernos desde 2000 (satélite MODIS, de menos detalle), es la {0} temporada con más nieve en esta fecha, de {1}.',
        'molt_mes': 'mucha más nieve de lo habitual', 'mes': 'más nieve de lo habitual', 'normal': 'una cantidad normal', 'menys': 'menos nieve de lo habitual', 'molt_menys': 'mucha menos nieve de lo habitual',
        'aviat': 'Aún es demasiado pronto para comparar con lo habitual: en otoño la nieve va y viene.',
        'aigua': 'La nieve guarda unos {0} hm³ de agua ({1} mm de media), probablemente entre {2} y {3} hm³: es la mejor estimación, hecha con Sentinel-2 y las estaciones de nieve ({4}).',
        'aigua_cap': 'Aún casi no hay agua guardada en la nieve (estimación del {0} con Sentinel-2 y las estaciones).',
        'aigua_model': 'Aún no hay estimación del agua con satélite; el modelo ERA5-Land, que suele quedarse corto, calcula unos {0} hm³ ({1}).',
        'era5': ' Para saber si es mucha o poca hace falta la serie larga del modelo ERA5-Land (2000–2025): hay el {0} % del agua habitual en estas fechas.',
        'fusio_ok': ' Con la nieve acumulada hasta ahora, el modelo de fusión (MODIS y ERA5-Land, 2000–2025) apunta a {0}.', 'fusio_hora': '{0} días antes de lo normal', 'fusio_tard': '{0} días más tarde de lo normal', 'fusio_normal': 'fechas normales',
        'rang': ['1.ª', '2.ª', '3.ª', '4.ª', '5.ª', '6.ª', '7.ª', '8.ª', '9.ª', '10.ª'], 'rang_n': '{0}.ª',
    },
    'en': {
        'puja': 'Snow gains ground: {0} km²', 'baixa': 'Snow retreats: {0} km²',
        'estable': 'A steady week for snow in the Pyrenees', 'primera': 'First chronicle of the season', 'sense': 'A week with no new satellite images',
        'ara': 'On {0}, the Sentinel-2 satellite saw {1} km² of snow in the Catalan Pyrenees, {2} % of the area.',
        'compara': ' In the previous clear image, from {0}, there were {1} km²: the snow-covered area changed by {2} km².',
        'repe': ' There is no newer clear image: it is the same one as last week.',
        'zona_mes': ' The biggest change was in {0} ({1} km²).',
        'pic': ' In between, on {0}, it had reached {1} km².',
        'cota': 'Snow starts at around {0} m on north-facing slopes', 'cota_s': ' and around {0} m on south-facing slopes', 'cota_s_no': ', with little yet on south-facing slopes',
        'cota_dif': ' ({0} m compared with the previous image)', 'punt': '.',
        'hab': 'Compared with the average of the {0} seasons seen by Sentinel-2, the snow-covered area on {1} is {2} % of usual: {3}.',
        'modis': ' Over the longer view of the winters since 2000 (MODIS satellite, less detailed), it is the {0} snowiest season on this date, out of {1}.',
        'molt_mes': 'much more snow than usual', 'mes': 'more snow than usual', 'normal': 'about the usual amount', 'menys': 'less snow than usual', 'molt_menys': 'much less snow than usual',
        'aviat': 'It is still too early to compare with the usual: in autumn snow comes and goes.',
        'aigua': 'The snow holds about {0} hm³ of water ({1} mm on average), probably between {2} and {3} hm³: this is the best estimate, made with Sentinel-2 and the snow stations ({4}).',
        'aigua_cap': 'There is still hardly any water stored in the snow (estimate of {0} with Sentinel-2 and the stations).',
        'aigua_model': 'There is no satellite estimate of the water yet; the ERA5-Land model, which tends to fall short, puts it at about {0} hm³ ({1}).',
        'era5': ' To tell whether that is a lot or a little takes the long record of the ERA5-Land model (2000–2025): there is {0} % of the usual water for the date.',
        'fusio_ok': ' With the snow accumulated so far, the melt model (MODIS and ERA5-Land, 2000–2025) points to {0}.', 'fusio_hora': '{0} days earlier than normal', 'fusio_tard': '{0} days later than normal', 'fusio_normal': 'normal dates',
        'rang': ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'], 'rang_n': '{0}th',
    },
}


def f(t, *a):
    for i, v in enumerate(a):
        t = t.replace('{%d}' % i, str(v))
    return t


def rang(n, l):
    if n <= 10:
        return T[l]['rang'][n - 1]
    if l == 'en':
        return '%d%s' % (n, 'th' if 10 < n % 100 < 14 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th'))
    return f(T[l]['rang_n'], n)


def judici(pc):
    """Mateixos llindars que la portada: ≥ 115 % per sobre, ≤ 85 % per sota."""
    return 'molt_mes' if pc >= 150 else 'mes' if pc >= 115 else 'normal' if pc > 85 else 'menys' if pc > 50 else 'molt_menys'


def cronica(D, dilluns, darrera):
    """Crònica del dilluns donat (data). darrera = és la més recent (hi afegeix l'estimació de fusió)."""
    im = D.imatge(dilluns.isoformat())
    if not im or temporada(dt.date.fromisoformat(im['data'])) != temporada(dilluns):
        return None
    ant = D.imatge((dt.date.fromisoformat(im['data']) - dt.timedelta(days=DIES_MIN)).isoformat())
    if ant and temporada(dt.date.fromisoformat(ant['data'])) != temporada(dilluns):
        ant = None
    repe = (dilluns - dt.date.fromisoformat(im['data'])).days > 7
    z1 = im['zones'][TOT]
    km = z1['neu_est_ha'] / 100
    x = {'imatge': im['data'], 'km2': round(km), 'pct': z1['pct_nevat'],
         'cota_n': z1['orient'].get('N', {}).get('cota'), 'cota_s': z1['orient'].get('S', {}).get('cota')}
    if ant:
        z0 = ant['zones'][TOT]
        x['anterior'] = ant['data']
        x['km2_ant'] = round(z0['neu_est_ha'] / 100)
        x['dif_km2'] = round(km - z0['neu_est_ha'] / 100)
        difs = [(im['zones'][z]['neu_est_ha'] / 100 - ant['zones'][z]['neu_est_ha'] / 100, z) for z in im['zones'] if z != TOT and z in ant['zones']]
        if difs:
            dz = max(difs, key=lambda d: abs(d[0]))
            x['zona_mes'], x['zona_dif'] = dz[1], round(dz[0])
        mig = [d for d in D.s2 if ant['data'] < d['data'] < im['data']]
        if mig:
            pic = max(mig, key=lambda d: d['zones'][TOT]['neu_est_ha'])
            kp = pic['zones'][TOT]['neu_est_ha'] / 100
            if kp >= max(km, x['km2_ant']) + CANVI:
                x['pic'], x['km2_pic'] = pic['data'], round(kp)
        cn0 = z0['orient'].get('N', {}).get('cota')
        if cn0 and x['cota_n']:
            x['cota_n_dif'] = x['cota_n'] - cn0
    m = D.modis(dilluns)
    if m:
        x['modis'] = m
    h = D.habitual(dilluns)
    if h:
        x['habitual'] = h
    a = D.aigua(dilluns)
    if a:
        x['aigua'] = a
    s = D.swe(dilluns)
    if s:
        x['swe'] = s
    area = km * 100 / z1['pct_nevat'] if z1.get('pct_nevat') else None
    if darrera and D.fusio:
        e = D.fusio.get('estimacio', {}).get(TOT)
        if e and e.get('valida'):
            x['fusio'] = e['desplacament']

    out = {'data': dilluns.isoformat(), 'xifres': x, 'titol': {}, 'paragrafs': {}, 'serie': D.serie_temporada(dilluns)}
    for l in IDI:
        L = T[l]
        if repe:
            tit = L['sense']
        elif not ant:
            tit = L['primera']
        elif x['dif_km2'] >= CANVI:
            tit = f(L['puja'], nf_sig(x['dif_km2'], l))
        elif x['dif_km2'] <= -CANVI:
            tit = f(L['baixa'], nf_sig(x['dif_km2'], l))
        else:
            tit = L['estable']
        p = []
        t1 = f(L['ara'], data_txt(im['data'], l), nf(km, l), el_pc(pct_txt(z1['pct_nevat'], l), l))
        if repe:
            t1 += L['repe']
        elif ant:
            t1 += f(L['compara'], data_txt(ant['data'], l), nf(x['km2_ant'], l), nf_sig(x['dif_km2'], l))
            if x.get('pic'):
                t1 += f(L['pic'], data_txt(x['pic'], l), nf(x['km2_pic'], l))
            if x.get('zona_mes') and abs(x['zona_dif']) >= CANVI:
                t1 += f(L['zona_mes'], zona(x['zona_mes'], l), nf_sig(x['zona_dif'], l))
        p.append(t1)
        if x['cota_n'] and km >= 100:
            t2 = f(L['cota'], nf(round(x['cota_n'] / 50) * 50, l))
            if x.get('cota_n_dif') and abs(x['cota_n_dif']) >= 100 and x['km2_ant'] >= 100 and not repe:
                t2 += f(L['cota_dif'], nf_sig(round(x['cota_n_dif'] / 50) * 50, l))
            t2 += f(L['cota_s'], nf(round(x['cota_s'] / 50) * 50, l)) if x['cota_s'] else L['cota_s_no']
            p.append(t2 + L['punt'])
        # 3. Respecte a l'habitual: Sentinel-2 (la xifra de la portada); MODIS només per situar-ho entre els 25 hiverns
        if h and area and 100 * h['mitjana'] / area >= MIN_NORMAL:
            t3 = f(L['hab'], '%d–%d' % (h['des_de'], h['fins_a']), data_txt(h['dia'], l), el_pc(str(h['pct']), l), L[judici(h['pct'])])
            if m and m['normal'] >= MIN_NORMAL:
                t3 += f(L['modis'], rang(m['rang'], l), m['n'])
            p.append(t3)
        elif h or m:
            p.append(L['aviat'])
        # 4. Aigua: la millor estimació (Sentinel-2 + estacions, la xifra d'hidrologia); ERA5-Land només per dir si és molt o poc
        t4 = ''
        if a:
            if a['hm3'] < 0.5:
                t4 = f(L['aigua_cap'], data_txt(a['dia'], l))
            else:
                t4 = f(L['aigua'], fmt_v(a['hm3'], l), mm_txt(a['mm'], l), fmt_v(a['lo'], l), fmt_v(a['hi'], l), data_txt(a['dia'], l))
        elif s and s['mm'] >= 1:
            t4 = f(L['aigua_model'], fmt_v(s['hm3'], l), data_txt(s['dia'], l))
        if t4 and s and s['normal'] and s['normal'] >= MIN_MITJANA_SWE and (not a or a['hm3'] >= 0.5):
            t4 += f(L['era5'], el_pc(str(round(100 * s['mm'] / s['normal'])), l))
        if t4:
            if 'fusio' in x:
                d = x['fusio']
                t4 += f(L['fusio_ok'], L['fusio_normal'] if abs(d) < 4 else f(L['fusio_hora'], -d) if d < 0 else f(L['fusio_tard'], d))
            p.append(t4)
        out['titol'][l] = tit
        out['paragrafs'][l] = [q.replace(' %', '\u00a0%').replace(' km²', '\u00a0km²').replace(' hm³', '\u00a0hm³').replace(' mm', '\u00a0mm') for q in p]
    return out


def rss(index, cron):
    items = []
    for e in index[:20]:
        c = cron[e['data']]
        cos = ''.join('<p>%s</p>' % escape(p) for p in c['paragrafs']['ca'])
        d = dt.datetime.combine(dt.date.fromisoformat(e['data']), dt.time(8, 0), dt.timezone.utc)
        items.append('<item><title>%s</title><link>%scronica.html#%s</link><guid isPermaLink="false">cronica-%s</guid><pubDate>%s</pubDate><description>%s</description></item>'
                     % (escape(c['titol']['ca']), URL, e['data'], e['data'], d.strftime('%a, %d %b %Y %H:%M:%S +0000'), escape(cos)))
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
            '<title>La neu en xifres · Crònica setmanal</title><link>%scronica.html</link>'
            '<atom:link href="%scronica.xml" rel="self" type="application/rss+xml"/>'
            '<description>Com ha anat la setmana per a la neu al Pirineu català, segons el satèl·lit. Cada dilluns.</description>'
            '<language>ca</language>\n%s\n</channel></rss>\n' % (URL, URL, '\n'.join(items)))


def main():
    totes = '--totes' in sys.argv
    D = Dades()
    avui = dt.date.today()
    dilluns = avui - dt.timedelta(days=avui.weekday())
    ini = dt.date(temporada(dilluns), 10, 1)
    dir_c = os.path.join(ARREL, 'dades', 'croniques')
    os.makedirs(dir_c, exist_ok=True)
    dies = []
    d = ini + dt.timedelta(days=(7 - ini.weekday()) % 7)
    while d <= dilluns:
        dies.append(d)
        d += dt.timedelta(days=7)
    for d in dies:
        cami = os.path.join(dir_c, d.isoformat() + '.json')
        darrera = d == dilluns
        if os.path.exists(cami) and not totes and not darrera and (dilluns - d).days > 7:
            continue                      # les antigues no es toquen (la de la setmana passada sí, per si han arribat dades)
        c = cronica(D, d, darrera)
        if c:
            with open(cami, 'w', encoding='utf-8') as fh:
                json.dump(c, fh, ensure_ascii=False, separators=(',', ':'))
    cron = {}
    for nom in sorted(os.listdir(dir_c)):
        if nom[:4].isdigit() and nom.endswith('.json'):
            with open(os.path.join(dir_c, nom), encoding='utf-8') as fh:
                cron[nom[:-5]] = json.load(fh)
    index = [{'data': k, 'titol': v['titol']} for k, v in sorted(cron.items(), reverse=True)]
    with open(os.path.join(dir_c, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(ARREL, 'cronica.xml'), 'w', encoding='utf-8') as fh:
        fh.write(rss(index, cron))
    print('Cròniques: %d (última %s).' % (len(index), index[0]['data'] if index else '–'))


if __name__ == '__main__':
    main()
