"""Avisos «Avisa'm» al mòbil amb ntfy (https://ntfy.sh), sense Earth Engine ni cap clau.

Cada execució mira tres coses i, si n'hi ha alguna de nova, publica un avís als canals de ntfy
(un per idioma: TEMA-ca, TEMA-es, TEMA-en). Qui vulgui els avisos s'hi subscriu amb l'app ntfy.
  1. Nevada a la vista: >= 15 cm de neu nova a 2.000 m en les pròximes 72 h en alguna zona (Open-Meteo).
  2. Puja el perill d'allaus: el grau màxim del BPA (ICGC) d'avui arriba a 3 (marcat) o més i és més alt que l'anterior.
  3. Nova crònica setmanal (dades/croniques/index.json).
L'estat (què s'ha avisat) es desa a dades/avisos.json; així no es repeteix cap avís.

  python scripts/avisos.py            # comprova i envia
  python scripts/avisos.py --prova    # comprova i ensenya què enviaria, sense enviar ni desar res
"""
import datetime as dt
import json
import os
import sys
import unicodedata
import urllib.request
from zoneinfo import ZoneInfo

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'https://martiroca99.github.io/nivomarti/'
TEMA = os.environ.get('NTFY_TEMA', 'neu-en-xifres')
NTFY = os.environ.get('NTFY_SERVIDOR', 'https://ntfy.sh')
ESTAT = os.path.join(ARREL, 'dades', 'avisos.json')
IDI = ['ca', 'es', 'en']
NEU_MIN = 15          # cm a 2.000 m en 72 h
ALT = 2000
MARGE = 300           # cota de neu = isoterma de 0 °C − 300 m (com a la web)
GRAU_MIN = 3
# Punt de muntanya representatiu de cada zona (els mateixos que la web)
ZONES = [
    ('Aran - Franja Nord de la Pallaresa', 42.70, 0.95, ("l'Aran", 'el Arán', 'Aran')),
    ('Ribagorçana - Vall Fosca', 42.55, 0.90, ('la Ribagorçana', 'la Ribagorçana', 'Ribagorçana')),
    ('Pallaresa', 42.60, 1.20, ('la Pallaresa', 'la Pallaresa', 'Pallaresa')),
    ('Perafita - Puigpedrós', 42.45, 1.72, ('Perafita-Puigpedrós', 'Perafita-Puigpedrós', 'Perafita-Puigpedrós')),
    ('Vessant Nord del Cadí - Moixeró', 42.31, 1.72, ('el Cadí-Moixeró', 'el Cadí-Moixeró', 'Cadí-Moixeró')),
    ('Ter - Freser', 42.38, 2.15, ('el Ter-Freser', 'el Ter-Freser', 'Ter-Freser')),
    ('Prepirineu', 42.22, 1.75, ('el Prepirineu', 'el Prepirineo', 'the Pre-Pyrenees')),
]
GRAUS = {'ca': ['', 'feble', 'moderat', 'marcat', 'fort', 'molt fort'], 'es': ['', 'débil', 'moderado', 'notable', 'fuerte', 'muy fuerte'],
         'en': ['', 'low', 'moderate', 'considerable', 'high', 'very high']}
T = {
    'ca': {'nev_t': 'Nevada a la vista: fins a {0} cm', 'nev': 'Les pròximes 72 h poden caure fins a {0} cm de neu nova a 2.000 m a {1}, amb la cota de neu baixant fins als {2} m. Previsió orientativa (Open-Meteo).',
           'all_t': 'Perill d\'allaus {0} ({1})', 'all': 'El butlletí d\'allaus d\'avui puja a grau {0} ({1}) a {2}. Consulta\'l abans de sortir: bpa.icgc.cat',
           'cr_t': 'Crònica de la setmana: {0}', 'cr': 'Com ha anat la setmana per a la neu al Pirineu català.', 'i': ' i '},
    'es': {'nev_t': 'Nevada a la vista: hasta {0} cm', 'nev': 'En las próximas 72 h pueden caer hasta {0} cm de nieve nueva a 2.000 m en {1}, con la cota de nieve bajando hasta los {2} m. Previsión orientativa (Open-Meteo).',
           'all_t': 'Peligro de aludes {0} ({1})', 'all': 'El boletín de aludes de hoy sube a grado {0} ({1}) en {2}. Consúltalo antes de salir: bpa.icgc.cat',
           'cr_t': 'Crónica de la semana: {0}', 'cr': 'Cómo ha ido la semana para la nieve en el Pirineo catalán.', 'i': ' y '},
    'en': {'nev_t': 'Snowfall ahead: up to {0} cm', 'nev': 'Up to {0} cm of new snow may fall at 2,000 m in {1} over the next 72 h, with the snow line dropping to {2} m. Indicative forecast (Open-Meteo).',
           'all_t': 'Avalanche danger {0} ({1})', 'all': 'Today\'s avalanche bulletin rises to level {0} ({1}) in {2}. Check it before you go: bpa.icgc.cat',
           'cr_t': 'This week\'s chronicle: {0}', 'cr': 'How the week went for snow in the Catalan Pyrenees.', 'i': ' and '},
}
PAG = {'ca': '', 'es': 'es/', 'en': 'en/'}


def f(t, *a):
    for i, v in enumerate(a):
        t = t.replace('{%d}' % i, str(v))
    return t


def nf(x, l):
    s = '{:,.0f}'.format(x)
    return s.replace(',', '.') if l != 'en' else s


def llista(v, l):
    return v[0] if len(v) == 1 else ', '.join(v[:-1]) + T[l]['i'] + v[-1]


def norm(s):
    s = unicodedata.normalize('NFD', s or '')
    return ''.join(c for c in s.lower() if 'a' <= c <= 'z')


def baixa(u):
    req = urllib.request.Request(u, headers={'User-Agent': 'neu-en-xifres-avisos'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def nevada():
    u = ('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&hourly=freezing_level_height,precipitation'
         '&timezone=Europe%%2FMadrid&forecast_days=4') % (','.join(str(z[1]) for z in ZONES), ','.join(str(z[2]) for z in ZONES))
    r = baixa(u)
    r = r if isinstance(r, list) else [r]
    ara = dt.datetime.now(ZoneInfo('Europe/Madrid')).replace(tzinfo=None)
    fins = ara + dt.timedelta(hours=72)
    res = []
    for z, d in zip(ZONES, r):
        h = d['hourly']
        neu, cota, primer = 0.0, None, None
        for t, iso, pr in zip(h['time'], h['freezing_level_height'], h['precipitation']):
            moment = dt.datetime.fromisoformat(t)
            if not (ara <= moment <= fins) or iso is None or not pr:
                continue
            fr = max(0.0, min(1.0, (ALT - (iso - MARGE)) / MARGE))
            neu += pr * fr                      # 1 cm de neu per mm
            if pr >= 0.1:
                cota = min(cota, iso - MARGE) if cota is not None else iso - MARGE
                if fr > 0 and primer is None:
                    primer = t[:10]
        res.append({'zona': z, 'neu': neu, 'cota': cota, 'primer': primer})
    return res


def allaus():
    avui = dt.datetime.now(ZoneInfo('Europe/Madrid')).date().isoformat()
    b = baixa('https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values=%s;1' % avui)
    graus = {}
    for z in ZONES:
        x = [q for q in b if norm(q.get('nom_zona'))[:8] == norm(z[0])[:8]]
        g = int(float(x[0].get('grau_perill_primari') or 0)) if x else 0
        if g:
            graus[z[0]] = g
    return avui, graus


def avisos(estat):
    """Retorna la llista d'avisos nous [{clau, tipus, titol{}, text{}, click{}}] i actualitza l'estat."""
    nous = []
    # 1. Nevada
    try:
        n = nevada()
        top = [x for x in n if x['neu'] >= NEU_MIN]
        if top:
            dia = min(x['primer'] for x in top if x['primer']) if any(x['primer'] for x in top) else dt.date.today().isoformat()
            clau = 'nevada-' + dia
            # una nevada només s'avisa un cop: també si ja s'ha avisat el dia abans pel mateix episodi
            ahir = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
            if clau not in estat['enviats'] and 'nevada-' + ahir not in estat['enviats']:
                maxim = round(max(x['neu'] for x in top))
                cota = min((x['cota'] for x in top if x['cota'] is not None), default=None)
                top.sort(key=lambda x: -x['neu'])
                i = lambda l: IDI.index(l)
                nous.append({'clau': clau, 'tipus': 'nevada', 'tags': 'snowflake',
                             'titol': {l: f(T[l]['nev_t'], maxim) for l in IDI},
                             'text': {l: f(T[l]['nev'], maxim, llista([x['zona'][3][i(l)] for x in top[:3]], l), nf(round((cota or ALT) / 100) * 100, l)) for l in IDI},
                             'click': {l: URL + PAG[l] + 'muntanya.html#cota-prev' for l in IDI}})
    except Exception as e:                         # una font caiguda no ha d'aturar les altres
        print('Avís: no s\'ha pogut llegir la previsió (%s)' % e)
    # 2. Allaus
    try:
        avui, graus = allaus()
        maxim = max(graus.values()) if graus else 0
        abans = estat.get('bpa', {}).get('grau', 0) if estat.get('bpa', {}).get('data') != avui else estat['bpa'].get('abans', 0)
        if maxim >= GRAU_MIN and maxim > abans and 'allaus-' + avui not in estat['enviats']:
            zs = [z for z in ZONES if graus.get(z[0]) == maxim]
            i = lambda l: IDI.index(l)
            nous.append({'clau': 'allaus-' + avui, 'tipus': 'allaus', 'tags': 'warning',
                         'titol': {l: f(T[l]['all_t'], GRAUS[l][maxim], maxim) for l in IDI},
                         'text': {l: f(T[l]['all'], maxim, GRAUS[l][maxim], llista([z[3][i(l)] for z in zs], l)) for l in IDI},
                         'click': {l: URL + PAG[l] + 'muntanya.html#allaus' for l in IDI}})
        estat['bpa'] = {'data': avui, 'grau': maxim, 'abans': abans}
    except Exception as e:
        print('Avís: no s\'ha pogut llegir el BPA (%s)' % e)
    # 3. Crònica
    try:
        with open(os.path.join(ARREL, 'dades', 'croniques', 'index.json'), encoding='utf-8') as fh:
            ix = json.load(fh)
        if ix and ix[0]['data'] != estat.get('cronica'):
            c = ix[0]
            if estat.get('cronica'):              # la primera vegada només es desa, no s'avisa de cròniques velles
                nous.append({'clau': 'cronica-' + c['data'], 'tipus': 'cronica', 'tags': 'newspaper',
                             'titol': {l: f(T[l]['cr_t'], c['titol'][l]) for l in IDI},
                             'text': {l: T[l]['cr'] for l in IDI},
                             'click': {l: URL + PAG[l] + 'cronica.html' for l in IDI}})
            estat['cronica'] = c['data']
    except OSError:
        pass
    return nous


def envia(a):
    for l in IDI:
        cos = {'topic': '%s-%s' % (TEMA, l), 'title': a['titol'][l], 'message': a['text'][l], 'tags': [a['tags']],
               'click': a['click'][l], 'icon': URL + 'img/app/icona-192.png'}
        req = urllib.request.Request(NTFY, data=json.dumps(cos).encode('utf-8'), method='POST',
                                     headers={'Content-Type': 'application/json', 'User-Agent': 'neu-en-xifres-avisos'})
        with urllib.request.urlopen(req, timeout=30) as r:
            r.read()


def main():
    prova = '--prova' in sys.argv
    try:
        with open(ESTAT, encoding='utf-8') as fh:
            estat = json.load(fh)
    except OSError:
        estat = {}
    estat.setdefault('enviats', {})
    estat.setdefault('darrers', [])
    nous = avisos(estat)
    ara = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    for a in nous:
        print('%s · %s' % (a['titol']['ca'], a['text']['ca']))
        if prova:
            continue
        envia(a)
        estat['enviats'][a['clau']] = ara
        estat['darrers'].insert(0, {'data': ara, 'tipus': a['tipus'], 'titol': a['titol'], 'click': a['click']})
    if prova:
        print('(prova: no s\'ha enviat ni desat res)')
        return
    # només es guarden els últims 60 dies de claus i els 20 últims avisos
    limit = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=60)).strftime('%Y-%m-%d')
    estat['enviats'] = {k: v for k, v in estat['enviats'].items() if v[:10] >= limit}
    estat['darrers'] = estat['darrers'][:20]
    estat['tema'] = TEMA
    with open(ESTAT, 'w', encoding='utf-8') as fh:
        json.dump(estat, fh, ensure_ascii=False, indent=1)
    print('Avisos nous: %d.' % len(nous))


if __name__ == '__main__':
    main()
