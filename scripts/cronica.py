"""Crònica setmanal de la neu (cronica.html): un resum automàtic de cada setmana, en català, castellà i anglès.

No fa servir Earth Engine: només llegeix dades que el web ja té.
  python scripts/cronica.py            # crònica del dilluns d'aquesta setmana (i les de la temporada que faltin)
  python scripts/cronica.py --totes    # torna a escriure totes les de la temporada

Escriu:
  dades/croniques/AAAA-MM-DD.json   una per dilluns (data de la crònica)
  dades/croniques/index.json        llista, la més nova primer
  cronica.xml                       canal RSS (en català) amb les 20 últimes
Fonts: Sentinel-2 (dades/serie.json), MODIS i ERA5-Land (dades/clima/), fusió (dades/fusio.json).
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
MIN_NORMAL = 5        # % nevat normal mínim per comparar amb el normal (a la tardor és massa soroll)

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


def data_txt(iso, l):
    d = dt.date.fromisoformat(iso)
    return ('%d %s' % (d.day, MESOS[l][d.month - 1])) if l != 'en' else '%d %s' % (d.day, MESOS[l][d.month - 1])


def zona(z, l):
    return ZONA_CURT[z][IDI.index(l)]


def temporada(d):
    return d.year if d.month >= 10 else d.year - 1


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

    def serie_temporada(self, dia_m):
        t = temporada(dia_m)
        ini = dt.date(t, 10, 1).isoformat()
        return [[d['data'], round(d['zones'][TOT]['neu_est_ha'] / 100)] for d in self.s2 if ini <= d['data'] <= dia_m.isoformat()]


# ---------------------------------------------------------------- textos
T = {
    'ca': {
        'puja': 'La neu guanya terreny: {0} km²', 'baixa': 'La neu recula: {0} km²',
        'estable': 'Setmana estable per a la neu al Pirineu', 'primera': 'Primera crònica de la temporada', 'sense': 'Setmana sense imatges noves del satèl·lit',
        'ara': 'El {0}, el satèl·lit Sentinel-2 veia {1} km² nevats al Pirineu català, el {2} % del territori.',
        'compara': ' A la imatge clara anterior, del {0}, n\'hi havia {1} km²: la superfície nevada ha variat {2} km².',
        'repe': ' No hi ha cap imatge clara més nova: és la mateixa que la setmana passada.',
        'zona_mes': ' On més ha canviat és {0} ({1} km²).',
        'pic': ' Entremig, el {0}, havia arribat a {1} km².',
        'cota': 'La neu comença cap als {0} m a les obagues', 'cota_s': ' i cap als {0} m a les solanes', 'cota_s_no': ', i a les solanes encara n\'hi ha poca',
        'cota_dif': ' ({0} m respecte a la imatge anterior)', 'punt': '.',
        'modis': 'Comparat amb els 25 hiverns des del 2000 (satèl·lit MODIS), la superfície nevada del {0} és el {1} % de la normal per aquestes dates: {2}. És la {3} temporada amb més neu en aquesta data, de {4}.',
        'molt_mes': 'molt per sobre del normal', 'mes': 'per sobre del normal', 'normal': 'dins del normal', 'menys': 'per sota del normal', 'molt_menys': 'molt per sota del normal',
        'aviat': 'Encara és massa aviat per comparar amb el normal: a la tardor la neu va i ve.',
        'swe': 'L\'aigua guardada a la neu (ERA5-Land, {0}) és d\'uns {1} hm³ ({2} mm de mitjana), el {3} % del normal.',
        'swe_cap': 'Encara gairebé no hi ha aigua guardada a la neu (ERA5-Land, {0}), quan el normal per aquestes dates és d\'uns {1} mm.',
        'fusio_ok': ' Amb la neu acumulada fins ara, la fusió apunta a {0}.', 'fusio_hora': '{0} dies abans del normal', 'fusio_tard': '{0} dies més tard del normal', 'fusio_normal': 'dates normals',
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
        'modis': 'Comparado con los 25 inviernos desde 2000 (satélite MODIS), la superficie nevada del {0} es el {1} % de la normal en estas fechas: {2}. Es la {3} temporada con más nieve en esta fecha, de {4}.',
        'molt_mes': 'muy por encima de lo normal', 'mes': 'por encima de lo normal', 'normal': 'dentro de lo normal', 'menys': 'por debajo de lo normal', 'molt_menys': 'muy por debajo de lo normal',
        'aviat': 'Aún es demasiado pronto para comparar con lo normal: en otoño la nieve va y viene.',
        'swe': 'El agua guardada en la nieve (ERA5-Land, {0}) es de unos {1} hm³ ({2} mm de media), el {3} % de lo normal.',
        'swe_cap': 'Aún casi no hay agua guardada en la nieve (ERA5-Land, {0}), cuando lo normal en estas fechas son unos {1} mm.',
        'fusio_ok': ' Con la nieve acumulada hasta ahora, la fusión apunta a {0}.', 'fusio_hora': '{0} días antes de lo normal', 'fusio_tard': '{0} días más tarde de lo normal', 'fusio_normal': 'fechas normales',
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
        'modis': 'Compared with the 25 winters since 2000 (MODIS satellite), the snow-covered area on {0} is {1} % of normal for the date: {2}. It is the {3} snowiest season on this date, out of {4}.',
        'molt_mes': 'well above normal', 'mes': 'above normal', 'normal': 'within the normal range', 'menys': 'below normal', 'molt_menys': 'well below normal',
        'aviat': 'It is still too early to compare with normal: in autumn snow comes and goes.',
        'swe': 'Water stored in the snow (ERA5-Land, {0}) is about {1} hm³ ({2} mm on average), {3} % of normal.',
        'swe_cap': 'There is still hardly any water stored in the snow (ERA5-Land, {0}), against a normal of about {1} mm for the date.',
        'fusio_ok': ' With the snow accumulated so far, melt points to {0}.', 'fusio_hora': '{0} days earlier than normal', 'fusio_tard': '{0} days later than normal', 'fusio_normal': 'normal dates',
        'rang': ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'], 'rang_n': '{0}th',
    },
}


def f(t, *a):
    for i, v in enumerate(a):
        t = t.replace('{%d}' % i, str(v))
    return t


def rang(n, l):
    return T[l]['rang'][n - 1] if n <= 10 else f(T[l]['rang_n'], n)


def judici(pct, normal):
    r = pct / normal if normal else 1
    return 'molt_mes' if r >= 1.5 else 'mes' if r >= 1.15 else 'normal' if r >= 0.85 else 'menys' if r >= 0.5 else 'molt_menys'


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
    s = D.swe(dilluns)
    if s:
        x['swe'] = s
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
        t1 = f(L['ara'], data_txt(im['data'], l), nf(km, l), pct_txt(z1['pct_nevat'], l))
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
        if m:
            if m['normal'] >= MIN_NORMAL:
                p.append(f(L['modis'], data_txt(m['dia'], l), str(round(100 * m['pct'] / m['normal'])), L[judici(m['pct'], m['normal'])], rang(m['rang'], l), m['n']))
            else:
                p.append(L['aviat'])
        if s and s['normal'] and s['normal'] >= 10:
            if s['mm'] < 1:
                t4 = f(L['swe_cap'], data_txt(s['dia'], l), nf(s['normal'], l))
            else:
                t4 = f(L['swe'], data_txt(s['dia'], l), nf(s['hm3'], l), nf(s['mm'], l), str(round(100 * s['mm'] / s['normal'])))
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
