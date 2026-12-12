"""Revisió diària del web «La neu en xifres».

Comprova tot el que pot fallar i deixa un informe a revisio.json i al resum del workflow:
  1. Workflows de GitHub Actions (últimes execucions).
  2. Dades (dades/*.json): frescor, marques d'exemple, NaN, valors absurds, forats.
     Coherència: les xifres d'avui són iguals a tots els fitxers (portada, widget, targeta), dins de rangs
     físics; una sola versió del mètode; taula de paràmetres igual al codi; BETA on toca (ca, es, en).
  3. Mapa de neu (dades/mapa_neu_capa.png): existeix, és recent i té sentit (neu vs núvol/possible neu).
  4. Fonts externes: XEMA (Socrata), InfoGruixNEU, BPA, Projecte 4 Estacions, teselles ICGC/OpenTopoMap.
  5. Pàgines publicades: es carreguen sense errors de JavaScript (ordinador i mòbil) i els gràfics es dibuixen.

Cada problema és un «error» (cal arreglar-ho) o un «avís» (cal vigilar-ho). Surt amb codi 1 si hi ha errors.
"""
import datetime as dt
import json
import time
import math
import re
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ARREL = Path(__file__).resolve().parent.parent
WEB = os.environ.get('WEB_URL', 'https://martiroca99.github.io/nivomarti/').rstrip('/') + '/'
REPO = os.environ.get('GITHUB_REPOSITORY', 'Martiroca99/nivomarti')
TOKEN = os.environ.get('GITHUB_TOKEN', '')
# Gràfics que depenen de fonts externes (XEMA...): si són buits és un avís, no un error nostre
CANVAS_EXTERNS = {'g-est', 'al-gruix', 'cp-graf'}   # gruix XEMA (portada i Allaus); previsió de cota a 7 dies (Open-Meteo)
# Missatges de consola de tercers que no són errors de la web: el visor de Google Earth Engine
# (iframe) intenta un inici de sessió passiu a accounts.google.com i el navegador el bloqueja per CORS
SOROLL_CONSOLA = ('accounts.google.com/ServiceLogin',)
AVUI = dt.datetime.now(dt.timezone.utc)

informe = {'data': AVUI.strftime('%Y-%m-%dT%H:%MZ'), 'errors': [], 'avisos': [], 'ok': [], 'detalls': {}}


def error(seccio, text):
    informe['errors'].append(f'[{seccio}] {text}')


def avis(seccio, text):
    informe['avisos'].append(f'[{seccio}] {text}')


def ok(seccio, text):
    informe['ok'].append(f'[{seccio}] {text}')


def baixa(url, capçaleres=None, temps=30):
    req = urllib.request.Request(url, headers={'User-Agent': 'revisio-nivomarti/1.0', **(capçaleres or {})})
    with urllib.request.urlopen(req, timeout=temps) as r:
        return r.status, r.headers.get('Content-Type', ''), r.read()


def dies_des_de(text):
    """Dies entre una data/hora ISO (AAAA-MM-DD o AAAA-MM-DDTHH:MMZ) i ara."""
    t = text.replace('Z', '+00:00')
    d = dt.datetime.fromisoformat(t) if 'T' in t else dt.datetime.fromisoformat(t + 'T12:00+00:00')
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return (AVUI - d).total_seconds() / 86400


def llegeix_json(ruta):
    """Llegeix un JSON i detecta NaN/Infinity (Python els accepta, el navegador no)."""
    dolents = []

    def constant(nom):
        dolents.append(nom)
        return None
    with open(ARREL / ruta, encoding='utf-8') as f:
        dades = json.load(f, parse_constant=constant)
    if dolents:
        error('dades', f'{ruta} conté valors no vàlids en JSON ({", ".join(sorted(set(dolents)))}): el web no el podrà llegir')
    return dades


def temporada_actual():
    """Any d'inici de la temporada (1 d'octubre)."""
    return AVUI.year if AVUI.month >= 10 else AVUI.year - 1


# ---------------------------------------------------------------- 1. Workflows

def revisa_workflows():
    if not TOKEN:
        avis('workflows', 'sense GITHUB_TOKEN: no es poden revisar les execucions')
        return
    cap = {'Authorization': f'Bearer {TOKEN}', 'Accept': 'application/vnd.github+json'}
    for fitxer, max_dies in [('actualitza.yml', 8), ('clima.yml', 8), ('temporades.yml', None)]:
        try:
            _, _, cos = baixa(f'https://api.github.com/repos/{REPO}/actions/workflows/{fitxer}/runs?per_page=30', cap)
        except Exception as e:
            avis('workflows', f'{fitxer}: no s\'ha pogut consultar ({e})')
            continue
        runs = [r for r in json.loads(cos)['workflow_runs'] if r['status'] == 'completed']
        acabades = [r for r in runs if r['conclusion'] in ('success', 'failure', 'timed_out', 'startup_failure')]
        if not acabades:
            ok('workflows', f'{fitxer}: cap execució acabada encara')
            continue
        darrera = acabades[0]
        if darrera['conclusion'] != 'success':
            error('workflows', f'{fitxer}: l\'última execució ha fallat ({darrera["conclusion"]}, '
                               f'{darrera["created_at"]}) {darrera["html_url"]}')
        else:
            ok('workflows', f'{fitxer}: última execució correcta ({darrera["created_at"]})')
        if max_dies:
            bones = [r for r in acabades if r['conclusion'] == 'success']
            if not bones or dies_des_de(bones[0]['created_at']) > max_dies:
                error('workflows', f'{fitxer}: fa més de {max_dies} dies que no acaba bé cap execució')


# ---------------------------------------------------------------- 2. Dades

def comprova_zona(nom_fitxer, dia, nom, z):
    llocs = f'{nom_fitxer} {dia} «{nom}»'
    for camp in ('pct_nevat', 'pct_sense_dades'):
        v = z.get(camp)
        if v is None or not (0 <= v <= 100):
            error('dades', f'{llocs}: {camp} fora de rang ({v})')
    for camp in ('neu_obs_ha', 'neu_est_ha'):
        v = z.get(camp)
        if v is None or v < 0:
            error('dades', f'{llocs}: {camp} no vàlid ({v})')
    if z.get('neu_obs_ha') is not None and z.get('neu_est_ha') is not None and z['neu_est_ha'] + 1 < z['neu_obs_ha']:
        error('dades', f'{llocs}: la neu estimada ({z["neu_est_ha"]}) és menor que l\'observada ({z["neu_obs_ha"]})')
    cotes = [z.get('cota')] + [o.get('cota') for o in (z.get('orient') or {}).values()]
    for c in cotes:
        if c is not None and not (900 <= c <= 3300):
            error('dades', f'{llocs}: cota absurda ({c} m)')
    r2 = z.get('r2')
    if r2 is not None and r2 > 1.01:   # pot ser negatiu (ajust pitjor que la mitjana), no és un error
        error('dades', f'{llocs}: r2 fora de rang ({r2})')


def revisa_dades():
    try:
        act = llegeix_json('dades/actual.json')
    except Exception as e:
        error('dades', f'dades/actual.json no es pot llegir: {e}')
        return None
    if act.get('exemple'):
        error('dades', 'dades/actual.json encara és de mostra ("exemple": true)')
    d_act = dies_des_de(act['actualitzat'])
    if d_act > 8:
        error('dades', f'dades/actual.json fa {d_act:.0f} dies que no s\'actualitza ({act["actualitzat"]})')
    d_obs = dies_des_de(act['data'])
    if d_obs > 21:
        error('dades', f'l\'última imatge útil és del {act["data"]} (fa {d_obs:.0f} dies)')
    elif d_obs > 12:
        avis('dades', f'l\'última imatge útil és del {act["data"]} (fa {d_obs:.0f} dies; pot ser per núvols)')
    for nom, z in act.get('zones', {}).items():
        comprova_zona('actual.json', act['data'], nom, z)
        perfil = z.get('perfil') or {}
        for clau, vals in perfil.items():
            if clau == 'franges':
                continue
            for v in vals or []:
                if v is not None and not (0 <= v <= 100):
                    error('dades', f'actual.json «{nom}» perfil {clau}: valor fora de rang ({v})')
                    break
    informe['detalls']['actual'] = {'data': act['data'], 'actualitzat': act['actualitzat'], 'visible': act.get('visible'),
                                    'pct_nevat': act['zones'].get("Tota l'àrea", {}).get('pct_nevat'),
                                    'pct_sense_dades': act['zones'].get("Tota l'àrea", {}).get('pct_sense_dades')}

    try:
        serie = llegeix_json('dades/serie.json')
    except Exception as e:
        error('dades', f'dades/serie.json no es pot llegir: {e}')
        return act
    if serie.get('exemple'):
        error('dades', 'dades/serie.json encara és de mostra ("exemple": true)')
    dies = serie.get('dies', [])
    dates = [d['data'] for d in dies]
    if dates != sorted(dates):
        error('dades', 'dades/serie.json: els dies no estan ordenats')
    if len(dates) != len(set(dates)):
        error('dades', 'dades/serie.json: hi ha dies repetits')
    for d in dies:
        for nom, z in d.get('zones', {}).items():
            comprova_zona('serie.json', d['data'], nom, z)
        if not (0 <= d.get('visible', -1) <= 100):
            error('dades', f'serie.json {d["data"]}: visible fora de rang ({d.get("visible")})')
    if dates and dates[-1] < act['data']:
        error('dades', f'serie.json acaba el {dates[-1]} però actual.json és del {act["data"]}')
    # Forats dins la temporada actual (de novembre a maig)
    t = temporada_actual()
    actuals = [dt.date.fromisoformat(x) for x in dates if x >= f'{t}-11-01']
    for a, b in zip(actuals, actuals[1:]):
        if (b - a).days > 20:
            avis('dades', f'serie.json: {(b - a).days} dies sense dades entre {a} i {b}')
    zones_serie = set(serie.get('zones', []))
    zones_act = set(act.get('zones', {}))
    if zones_serie and zones_act and zones_serie != zones_act:
        error('dades', f'les zones de serie.json i actual.json no coincideixen: {sorted(zones_serie ^ zones_act)}')
    ok('dades', f'serie.json: {len(dies)} dies, l\'últim {dates[-1] if dates else "-"}')

    try:
        perfils = llegeix_json('dades/perfils.json')
        if dates and dates[-1] not in perfils.get('dies', {}):
            avis('dades', f'perfils.json no té el perfil del {dates[-1]}')
    except Exception as e:
        error('dades', f'dades/perfils.json no es pot llegir: {e}')

    # Clima
    try:
        resum = llegeix_json('dades/clima/resum.json')
        if resum.get('exemple'):
            error('clima', 'dades/clima/resum.json encara és de mostra')
        if dies_des_de(resum['actualitzat']) > 9:
            error('clima', f'dades/clima/resum.json fa més de 9 dies que no s\'actualitza ({resum["actualitzat"]})')
        falten = [a for a in range(2000, t + 1) if not (ARREL / f'dades/clima/temporada_{a}.json').exists()]
        if falten:
            avis('clima', f'falten temporades: {falten}')
        for a in range(2000, t + 1):
            f = ARREL / f'dades/clima/temporada_{a}.json'
            if f.exists():
                tj = llegeix_json(f'dades/clima/temporada_{a}.json')
                if a < t and not tj.get('complet'):
                    avis('clima', f'temporada {a}-{a + 1} no està completa')
        ok('clima', f'resum.json actualitzat {resum["actualitzat"]}')
    except Exception as e:
        error('clima', f'dades del clima no es poden llegir: {e}')
    return act


# ---------------------------------------------------------------- 2b. Coherència i rigor
# Pàgines que han de dur l'etiqueta BETA (estimacions no validades), amb el mínim d'etiquetes a l'HTML
BETA_MIN = {'muntanya.html': 3, 'hidrologia.html': 5, 'cronica.html': 1, 'com-funciona.html': 4, 'clima.html': 1}
AREA_KM2 = 3741.5           # tota l'àrea d'estudi (dades/swe_alta.json arees_km2)
REF_KM2 = {}


def revisa_coherencia():
    """Una sola veritat: les xifres d'avui són les mateixes a tots els fitxers, dins de rangs físics,
    la versió del mètode és la mateixa a tot arreu, i les estimacions no validades porten BETA."""
    import re
    try:
        act = llegeix_json('dades/actual.json')
        avui = llegeix_json('dades/avui.json')
        serie = llegeix_json('dades/serie.json')
    except Exception as e:
        error('coherència', f'no es poden llegir les dades d\'avui: {e}')
        return
    probl = []
    ultim = serie['dies'][-1]['data'] if serie.get('dies') else None
    if avui.get('data') != act.get('data'):
        probl.append(f'avui.json (widget i targeta) és del {avui.get("data")} però actual.json és del {act.get("data")}')
    if ultim and ultim != act.get('data'):
        probl.append(f'l\'última imatge de serie.json ({ultim}) no és la d\'actual.json ({act.get("data")})')
    for nom, z in act.get('zones', {}).items():
        a = (avui.get('zones') or {}).get(nom)
        if not a:
            probl.append(f'avui.json no té la zona «{nom}»')
            continue
        km2 = round(z['neu_est_ha'] / 100) if z.get('neu_est_ha') is not None else None
        if a.get('km2') != km2:
            probl.append(f'«{nom}»: avui.json diu {a.get("km2")} km² i actual.json {km2} km²')
        if a.get('cota') != z.get('cota'):
            probl.append(f'«{nom}»: avui.json diu cota {a.get("cota")} m i actual.json {z.get("cota")} m')
        if km2 is not None and not (0 <= km2 <= AREA_KM2):
            probl.append(f'«{nom}»: {km2} km² fora de rang (0–{AREA_KM2:.0f})')
        if z.get('cota') is not None and not (1000 <= z['cota'] <= 3200):
            probl.append(f'«{nom}»: cota {z["cota"]} m fora de rang (1.000–3.200 m)')
    h = avui.get('habitual')
    if h is not None and not (0 <= h <= 500):
        probl.append(f'% de l\'habitual fora de rang: {h}')
    # Les dades derivades han d'anar amb l'última imatge
    try:
        fusio = llegeix_json('dades/fusio.json')
        perfils = llegeix_json('dades/perfils.json')
        if fusio.get('actualitzat') != max(perfils.get('dies', {'': 0})):
            avis('coherència', f'fusio.json és del {fusio.get("actualitzat")} però l\'últim perfil és del {max(perfils.get("dies", {"": 0}))}')
    except Exception as e:
        avis('coherència', f'no es pot comprovar fusio.json: {e}')
    try:
        tl = llegeix_json('dades/timelapse/index.json')
        darrer = max((x['d'] for v in tl.get('temporades', {}).values() for x in v), default=None)
        if darrer and act.get('data') and darrer < act['data']:
            avis('coherència', f'el timelapse acaba el {darrer} i l\'última imatge és del {act["data"]}')
    except Exception as e:
        avis('coherència', f'no es pot comprovar el timelapse: {e}')
    val = None
    try:
        val = llegeix_json('dades/validacio.json')
        g = val['s2']['global']
        if not (0 <= g['kappa'] <= 1 and 0 <= g['exactitud'] <= 1):
            probl.append('validacio.json: kappa o exactitud fora de rang')
    except Exception as e:
        avis('coherència', f'no es pot comprovar validacio.json: {e}')
    # Versió del mètode: la mateixa a totes les pàgines en català
    versions = {}
    for f in sorted(ARREL.glob('*.html')):
        for v in re.findall(r'mètode v(\d+\.\d+)', f.read_text(encoding='utf-8')):
            versions.setdefault(v, []).append(f.name)
    if len(versions) > 1:
        probl.append('la versió del mètode no és la mateixa a tot arreu: ' + '; '.join(f'v{v} a {", ".join(sorted(set(p)))}' for v, p in versions.items()))
    # Taula de paràmetres generada des del codi (si existeix)
    gen = ARREL / 'qualitat' / 'parametres.py'
    if gen.exists():
        import subprocess
        r = subprocess.run([sys.executable, str(gen), '--comprova'], capture_output=True, text=True, cwd=ARREL)
        if r.returncode != 0:
            probl.append('la taula de paràmetres de com-funciona.html no coincideix amb el codi (python qualitat/parametres.py)')
    for x in probl:
        error('coherència', x)
    if not probl:
        ok('coherència', f'xifres d\'avui ({act.get("data")}) iguals a actual.json, avui.json i serie.json, dins de rang; versió del mètode única')


def revisa_beta():
    """Les estimacions no validades han de dur BETA en els tres idiomes (HTML publicat)."""
    falta = []
    for pag, minim in BETA_MIN.items():
        for idi in ('', 'es/', 'en/'):
            try:
                _, _, cos = baixa(WEB + idi + pag)
                n = cos.decode('utf-8', 'replace').count('class="beta"')
                if n < minim:
                    falta.append(f'{idi}{pag}: {n} etiquetes BETA (n\'hi hauria d\'haver almenys {minim})')
            except Exception as e:
                avis('beta', f'{idi}{pag} no es pot llegir: {e}')
    for x in falta:
        error('beta', x)
    if not falta:
        ok('beta', f'etiquetes BETA presents a {len(BETA_MIN)} pàgines en català, castellà i anglès')


# ---------------------------------------------------------------- 3. Mapa

def revisa_mapa(act):
    if not act:
        return
    mapa = act.get('mapa') or {}
    capes = mapa.get('capes') or {}

    def fitxers_de(v):
        # Un valor pot ser una ruta, una llista de trossos ({fitxer, limits}) o un diccionari
        if isinstance(v, str):
            return [v]
        if isinstance(v, dict):
            return [v['fitxer']] if 'fitxer' in v else [f for x in v.values() for f in fitxers_de(x)]
        if isinstance(v, list):
            return [f for x in v for f in fitxers_de(x)]
        return []
    fitxers = [mapa.get('fitxer')] + list((mapa.get('zones') or {}).values()) + fitxers_de(capes)
    for f in filter(None, fitxers):
        p = ARREL / f
        if not p.exists():
            error('mapa', f'falta {f}')
        elif p.stat().st_size < 3000:
            error('mapa', f'{f} és massa petit ({p.stat().st_size} bytes): segurament és buit o un error')
    if mapa.get('data') and mapa['data'] != act['data']:
        avis('mapa', f'el mapa és del {mapa["data"]} però les dades són del {act["data"]}')
    # La capa de neu pot venir sencera (neu) o en trossos (neu_parts): s'analitzen tots
    rutes = fitxers_de(capes.get('neu_parts')) or fitxers_de(capes.get('neu')) or ['dades/mapa_neu_capa.png']
    rutes = [ARREL / r for r in rutes if (ARREL / r).exists()]
    if not rutes:
        return
    try:
        from PIL import Image
    except ImportError:
        avis('mapa', 'Pillow no instal·lat: no s\'analitza la capa')
        return
    neu = dubte = altres = 0
    for capa in rutes:
      im = Image.open(capa).convert('RGBA')
      im.thumbnail((1000, 1000), Image.NEAREST)
      for r, g, b, a in (im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()):
          if a < 20:
              continue
          if b > 150 and r < 90:          # blau: neu
              neu += 1
          elif b > 200 and 120 < r < 180:  # blau clar: clapes de neu
              neu += 1
          elif r > 180 and g > 150 and b < 90:   # groc: núvol / possible neu
              dubte += 1
          else:
              altres += 1
    total = neu + dubte
    frac_dubte = dubte / total if total else 0
    informe['detalls']['mapa'] = {'pixels_neu': neu, 'pixels_dubte': dubte, 'pixels_altres': altres,
                                  'fraccio_dubte': round(frac_dubte, 3)}
    tota = act['zones'].get("Tota l'àrea", {})
    if neu == 0 and (tota.get('pct_nevat') or 0) >= 1:
        error('mapa', f'la capa de neu no té cap píxel de neu però les dades diuen {tota.get("pct_nevat")} % nevat')
    if total and frac_dubte > 0.85 and (tota.get('pct_sense_dades') or 0) < 30:
        avis('mapa', f'el {frac_dubte:.0%} del que es pinta és «núvol / possible neu» tot i que només hi ha '
                     f'{tota.get("pct_sense_dades")} % sense dades: potser la màscara de núvols s\'emporta neu')
    ok('mapa', f'capa de neu: {neu} píxels de neu, {dubte} de núvol/possible neu')


# ---------------------------------------------------------------- 4. Fonts externes

def revisa_fonts():
    t = temporada_actual()
    tt = f'{t % 100:02d}{(t + 1) % 100:02d}'
    ahir = (AVUI - dt.timedelta(days=1)).strftime('%Y-%m-%d')
    des_de = (AVUI - dt.timedelta(days=3)).strftime('%Y-%m-%dT%H:%M:%S')
    proves = [
        ('XEMA dades (Socrata)', f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?'
                                 f'$limit=5&codi_variable=38&$where=data_lectura>%27{des_de}%27', 'json-llista'),
        ('XEMA estacions (Socrata)', 'https://analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json?$limit=1', 'json-llista'),
        ('InfoGruixNEU (ICGC)', f'https://app.icgc.cat/allauscomact/gruixos/gruixos{tt}_bonaigua.png', 'imatge'),
        ('BPA (ICGC)', f'https://bpa.icgc.cat/api/apiext/butlletiglobal?id=512&values={ahir};1', 'json'),
        ('Projecte 4 Estacions', 'https://app.projecte4estacions.com/snapshots/pas-casa-mini.jpg', 'imatge'),
        ('Teselles ICGC topogràfic', 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/topografic-gris/MON3857NW/8/129/95.png', 'imatge'),
        ('Teselles ICGC orto', 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/orto/MON3857NW/8/129/95.png', 'imatge'),
        ('Teselles OpenTopoMap', 'https://a.tile.opentopomap.org/8/129/95.png', 'imatge'),
        ('Visor Earth Engine', 'https://eemartiroca.projects.earthengine.app/view/ndsitf', 'qualsevol'),
    ]
    resultat = {}
    for nom, url, tipus in proves:
        try:
            estat, ctype, cos = baixa(url)
            if tipus == 'imatge' and not ctype.startswith('image/'):
                raise ValueError(f'no torna una imatge ({ctype})')
            if tipus.startswith('json'):
                d = json.loads(cos)
                if tipus == 'json-llista' and not d:
                    raise ValueError('resposta buida (sense dades recents)')
            resultat[nom] = 'ok'
            ok('fonts', f'{nom}: respon')
        except Exception as e:
            resultat[nom] = str(e)[:200]
            # Les fonts externes no depenen de nosaltres: avís (el web ja ho gestiona), no error
            avis('fonts', f'{nom} no respon bé: {str(e)[:200]} ({url})')
    informe['detalls']['fonts'] = resultat


# ---------------------------------------------------------------- 5. Pàgines al navegador

def revisa_pagines():
    try:
        REF_KM2['tot'] = llegeix_json('dades/avui.json')['zones']["Tota l'àrea"]['km2']
    except Exception:
        pass
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        avis('web', 'Playwright no instal·lat: no es revisen les pàgines')
        return
    # Totes les pàgines en català i la portada en castellà i anglès (traductor al navegador)
    pagines = ['', 'clima.html', 'muntanya.html', 'hidrologia.html', 'com-funciona.html', 'validacio.html', 'sobre.html', 'cronica.html', 'laboratori.html', 'es/', 'en/']
    detalls = {}
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
        for perfil, opcions in [('ordinador', {'viewport': {'width': 1440, 'height': 900}}),
                                ('mòbil', {**p.devices['Pixel 7']})]:
            ctx = nav.new_context(**opcions)
            # El visor de Google Earth Engine (iframe de la portada) calcula en directe i gasta quota del projecte:
            # la revisió no l'obre (ja es comprova a part que l'adreça respon, a «fonts»).
            ctx.route(re.compile(r'https://[^/]*earthengine\.(app|googleapis\.com)/'), lambda r: r.abort())
            for pag in pagines:
                url = WEB + pag
                pg = ctx.new_page()
                errors_js, fallades = [], []
                pg.on('pageerror', lambda e, l=errors_js: l.append(str(e)[:300]))
                pg.on('console', lambda m, l=errors_js: l.append('console: ' + m.text[:300])
                      if m.type == 'error' and 'Failed to load resource' not in m.text
                      and not any(x in m.text for x in SOROLL_CONSOLA) else None)
                pg.on('requestfailed', lambda r, l=fallades: l.append(r.url) if WEB in r.url else None)
                pg.on('response', lambda r, l=fallades: l.append(f'{r.status} {r.url}') if WEB in r.url and r.status >= 400 else None)
                try:
                    resp = pg.goto(url + ('?revisio=' + AVUI.strftime('%Y%m%d%H')), wait_until='networkidle', timeout=60000)
                    if not resp or resp.status >= 400:
                        error('web', f'{url} ({perfil}) respon {resp.status if resp else "res"}')
                        continue
                    # Baixa fins al final perquè es carreguin els gràfics «lazy»
                    pg.evaluate('window.scrollTo(0, document.body.scrollHeight)')
                    pg.wait_for_timeout(4000)
                    canvas = pg.evaluate('''() => [...document.querySelectorAll('canvas')].map(c => {
                        const r = c.getBoundingClientRect();
                        let pintat = false;
                        try {
                          const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data;
                          for (let i = 3; i < d.length; i += 64) { if (d[i] > 0) { pintat = true; break; } }
                        } catch (e) { pintat = true; }
                        return {id: c.id || c.parentElement.id || '', visible: r.width > 0 && r.height > 0 &&
                                getComputedStyle(c).display !== 'none' && c.offsetParent !== null, pintat};
                    })''')
                    # Una sola veritat: la superfície d'avui de la portada és la mateixa en els tres idiomes
                    if pag in ('', 'es/', 'en/') and REF_KM2.get('tot') is not None:
                        txt = pg.evaluate("(document.getElementById('e-sup') || {}).textContent || ''")
                        xifres = ''.join(ch for ch in txt.split('km')[0] if ch in '0123456789')
                        if xifres != str(REF_KM2['tot']):
                            error('web', f'{pag or "index.html"} ({perfil}): la portada diu «{txt.strip()}» i avui.json {REF_KM2["tot"]} km²')
                    buits = [c['id'] for c in canvas if c['visible'] and not c['pintat']]
                    desbordat = pg.evaluate('document.documentElement.scrollWidth > window.innerWidth + 2')
                    detalls[f'{perfil} {pag or "index.html"}'] = {'canvas': len(canvas), 'buits': buits,
                                                                  'errors_js': errors_js, 'fallades': fallades}
                    nom = f'{pag or "index.html"} ({perfil})'
                    for e in dict.fromkeys(errors_js):
                        error('web', f'{nom}: error de JavaScript: {e}')
                    for f in dict.fromkeys(fallades):
                        error('web', f'{nom}: no es carrega {f}')
                    externs = [b for b in buits if b in CANVAS_EXTERNS]
                    buits = [b for b in buits if b not in CANVAS_EXTERNS]
                    if externs:
                        avis('web', f'{nom}: gràfics de fonts externes buits: {externs} (mira l\'estat de les fonts)')
                    if buits:
                        error('web', f'{nom}: gràfics visibles però buits: {buits}')
                    if desbordat and perfil == 'mòbil':
                        avis('web', f'{nom}: la pàgina és més ampla que la pantalla (scroll horitzontal)')
                    if not errors_js and not fallades and not buits:
                        ok('web', f'{nom}: carrega bé ({len(canvas)} gràfics)')
                except Exception as e:
                    error('web', f'{url} ({perfil}) no s\'ha pogut carregar: {str(e)[:200]}')
                finally:
                    pg.close()
            ctx.close()
        nav.close()
    informe['detalls']['web'] = detalls


def revisa_app():
    """App instal·lable: els manifests (ca/es/en), les icones que hi surten i el service worker han de respondre."""
    problemes = []
    for man in ['manifest.webmanifest', 'es/manifest.webmanifest', 'en/manifest.webmanifest']:
        try:
            _, _, cos = baixa(WEB + man)
            m = json.loads(cos)
            base = urllib.parse.urljoin(WEB, man)
            for ic in m.get('icons', []):
                try:
                    _, tipus, _ = baixa(urllib.parse.urljoin(base, ic['src']))
                    if 'image' not in tipus:
                        problemes.append(f'{ic["src"]} no és una imatge ({tipus})')
                except Exception as e:
                    problemes.append(f'icona {ic["src"]} de {man}: {e}')
        except Exception as e:
            problemes.append(f'{man}: {e}')
    for f in ['sw.js', 'offline.html', 'img/app/apple-touch-icon.png']:
        try:
            baixa(WEB + f)
        except Exception as e:
            problemes.append(f'{f}: {e}')
    for x in problemes:
        error('app', x)
    if not problemes:
        ok('app', 'manifests, icones i service worker de l\'app instal·lable responen')


def main():
    act = {}

    def dades():
        act['d'] = revisa_dades()
    for pas in (revisa_workflows, dades, revisa_coherencia, lambda: revisa_mapa(act.get('d')), revisa_fonts, revisa_app, revisa_beta, revisa_pagines):
        try:
            pas()
        except Exception as e:
            error('revisió', f'la comprovació ha petat: {type(e).__name__}: {e}')

    # El web publicat pot fallar un moment sense que hi hagi cap problema real: just després d'un
    # canvi a main, GitHub Pages tarda uns minuts a publicar (404 de fitxers nous, 503 a mig
    # desplegament). Si el web o l'app han donat error, esperem i ho tornem a mirar un cop;
    # només compta el segon resultat.
    web_app = ('[web] ', '[app] ', '[beta] ')
    if any(e.startswith(web_app) for e in informe['errors']):
        espera = int(os.environ.get('REVISIO_ESPERA', '240'))
        print(f'El web o l\'app han donat error: torno a provar d\'aquí a {espera} s')
        time.sleep(espera)
        for clau in ('errors', 'avisos', 'ok'):
            informe[clau] = [x for x in informe[clau] if not x.startswith(web_app)]
        for pas in (revisa_app, revisa_beta, revisa_pagines):
            try:
                pas()
            except Exception as e:
                error('revisió', f'la comprovació ha petat: {type(e).__name__}: {e}')
        ok('revisió', 'el web s\'ha tornat a comprovar després d\'un error puntual')
    (ARREL / 'revisio.json').write_text(json.dumps(informe, ensure_ascii=False, indent=1), encoding='utf-8')

    linies = [f'# Revisió del web · {informe["data"]}', '']
    linies.append('**Tot correcte** ✅' if not informe['errors'] and not informe['avisos'] else
                  f'**{len(informe["errors"])} errors, {len(informe["avisos"])} avisos**')
    for titol, clau in [('Errors', 'errors'), ('Avisos', 'avisos'), ('Correcte', 'ok')]:
        if informe[clau]:
            linies += ['', f'## {titol}'] + [f'- {x}' for x in informe[clau]]
    text = '\n'.join(linies)
    print(text)
    print('\n=====REVISIO_JSON=====')
    print(json.dumps(informe, ensure_ascii=False))
    print('=====FI_REVISIO_JSON=====')
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as f:
            f.write(text + '\n')
    errors = informe['errors']
    if os.environ.get('REVISIO_PROVA') == 'true':
        # Prova d'un canvi en una branca: el web publicat és el de main, que aquesta branca no
        # toca. Només falla si la revisió mateixa peta, per no enviar correus de «run failed» en va.
        errors = [e for e in errors if e.startswith('[revisió]')]
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
