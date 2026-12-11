#!/usr/bin/env python3
"""Guardià de les automatitzacions.

Els horaris («cron») de GitHub Actions no són fiables en aquest repositori: del 7 a l'11 de
desembre de 2026 GitHub només va disparar 2 execucions programades en tot el repo (una 14 h
tard, l'altra 2 h tard), tot i tenir la configuració correcta (branca main, minuts no rodons,
workflows actius). Per això aquest guardià és el rellotge real: ho comprova des de fora i
llança a mà (workflow_dispatch) tot el que s'hauria d'haver executat i no ho ha fet, en ordre, esperant que cada un acabi.

L'executa cada dia una tasca programada de Claude (fora de GitHub), amb `gh` autenticat.

    python3 revisio/guardia.py            # comprova i llança el que falti
    python3 revisio/guardia.py --prova    # només diu què faria

Surt amb codi 0 si tot està bé al final, 1 si alguna cosa ha fallat o no s'ha pogut llançar.
L'últim bloc impreso entre =====GUARDIA_JSON===== i =====FI_GUARDIA_JSON===== és l'informe.
"""
import datetime as dt
import json
import subprocess
import sys
import time

REPO = 'martiroca99/nivomarti'
UTC = dt.timezone.utc

# (fitxer, freqüència, hora UTC a partir de la qual ja hauria d'haver corregut [h, min])
# L'ordre importa: els setmanals es llancen un darrere l'altre (cadascun fa commits a main).
# L'actualització va primer: en acabar, GitHub encadena la revisió (workflow_run), que així
# mira les dades del dia; si ja ha corregut, la revisió no es torna a llançar.
TASQUES = [
    ('actualitza.yml', 'diari', (6, 7)),
    ('revisio.yml', 'diari', (5, 41)),
    ('observacions.yml', 'diari', (5, 23)),
    ('avisos.yml', 'diari', (6, 17)),
    ('clima.yml', 'dilluns', (7, 37)),
    ('swe_alta.yml', 'dilluns', (8, 43)),
    ('timelapse.yml', 'dilluns', (9, 47)),
    ('validacio.yml', 'mensual', (8, 13)),
]
# En aquests, una execució per «push» és una prova d'un canvi, no la feina del dia.
NOMES_PROGRAMADES = {'revisio.yml'}
MARGE = dt.timedelta(minutes=40)   # temps que deixem a GitHub per si arriba tard
ESPERA_MAX = 30 * 60               # segons màxims que esperem que acabi una execució


def gh(*args, dades=None):
    r = subprocess.run(['gh', 'api', *args], capture_output=True, text=True,
                       input=dades)
    if r.returncode != 0:
        raise RuntimeError(f"gh api {' '.join(args)}: {r.stderr.strip()[:300]}")
    return json.loads(r.stdout) if r.stdout.strip() else None


def data(s):
    return dt.datetime.fromisoformat(s.replace('Z', '+00:00'))


def inici_finestra(freq, hm, ara):
    """Moment des del qual comptem una execució com «la d'aquest període», o None si
    encara no toca (no ha passat l'hora + el marge)."""
    avui = ara.replace(hour=hm[0], minute=hm[1], second=0, microsecond=0)
    if freq == 'diari':
        inici = avui
    elif freq == 'dilluns':
        inici = avui - dt.timedelta(days=ara.weekday())
    else:  # mensual, dia 1
        inici = avui.replace(day=1)
    if ara < inici + MARGE:
        # encara no toca en aquest període: mirem el període anterior
        if freq == 'diari':
            inici -= dt.timedelta(days=1)
        elif freq == 'dilluns':
            inici -= dt.timedelta(days=7)
        else:
            inici = (inici - dt.timedelta(days=1)).replace(day=1)
    # comptem també les execucions una mica abans de l'hora (push a main, llançaments a mà)
    return inici - dt.timedelta(hours=2)


def execucions(fitxer):
    r = gh(f'repos/{REPO}/actions/workflows/{fitxer}/runs?branch=main&per_page=30')
    return r.get('workflow_runs', [])


def espera(fitxer, despres_de):
    """Espera que aparegui i acabi una execució de `fitxer` creada després de `despres_de`."""
    limit = time.time() + ESPERA_MAX
    while time.time() < limit:
        time.sleep(20)
        noves = [x for x in execucions(fitxer) if data(x['created_at']) >= despres_de]
        if noves and noves[0]['status'] == 'completed':
            return noves[0]
    return None


def main():
    prova = '--prova' in sys.argv
    ara = dt.datetime.now(UTC)
    informe = {'data': ara.strftime('%Y-%m-%dT%H:%MZ'), 'ok': [], 'llancats': [],
               'errors': []}
    encadena_desde = None   # moment en què hem llançat l'actualització (la revisió va darrere)
    for fitxer, freq, hm in TASQUES:
        desde = inici_finestra(freq, hm, ara)
        try:
            runs = [x for x in execucions(fitxer) if data(x['created_at']) >= desde
                    and not (fitxer in NOMES_PROGRAMADES and x['event'] == 'push')]
        except RuntimeError as e:
            informe['errors'].append(f'{fitxer}: no puc llegir l\'historial ({e})')
            continue
        if runs:
            ult = runs[0]
            if ult['status'] != 'completed':
                informe['ok'].append(f"{fitxer}: s'està executant ara ({ult['event']})")
            elif ult['conclusion'] in ('success', 'skipped'):
                informe['ok'].append(f"{fitxer}: correcte ({ult['event']}, {ult['created_at']})")
            else:
                informe['errors'].append(
                    f"{fitxer}: l'última execució ha acabat en «{ult['conclusion']}» "
                    f"({ult['event']}, {ult['created_at']}) {ult['html_url']}")
            continue
        # Si acabem de llançar l'actualització, la revisió arriba sola (workflow_run): l'esperem.
        if fitxer == 'revisio.yml' and encadena_desde and not prova:
            r = espera(fitxer, encadena_desde)
            if r is not None:
                if r['conclusion'] == 'success':
                    informe['llancats'].append(f"{fitxer}: encadenada després de l'actualització i correcta {r['html_url']}")
                else:
                    informe['errors'].append(
                        f"{fitxer}: encadenada després de l'actualització i ha acabat en «{r['conclusion']}» {r['html_url']}")
                continue
        # No ha corregut en aquest període: el llancem a mà.
        if prova:
            informe['llancats'].append(f'{fitxer}: el llançaria (prova)')
            continue
        abans = dt.datetime.now(UTC) - dt.timedelta(seconds=5)
        try:
            gh('-X', 'POST', f'repos/{REPO}/actions/workflows/{fitxer}/dispatches',
               '-f', 'ref=main')
        except RuntimeError as e:
            informe['errors'].append(f'{fitxer}: no s\'ha pogut llançar ({e})')
            continue
        r = espera(fitxer, abans)
        if fitxer == 'actualitza.yml' and r is not None:
            encadena_desde = abans
        if r is None:
            informe['errors'].append(f'{fitxer}: llançat però no ha acabat en {ESPERA_MAX // 60} min')
        elif r['conclusion'] == 'success':
            informe['llancats'].append(f"{fitxer}: no s'havia executat; llançat a mà i correcte {r['html_url']}")
        else:
            informe['errors'].append(
                f"{fitxer}: no s'havia executat; llançat a mà i ha acabat en «{r['conclusion']}» {r['html_url']}")

    print('=====GUARDIA_JSON=====')
    print(json.dumps(informe, ensure_ascii=False, indent=1))
    print('=====FI_GUARDIA_JSON=====')
    return 1 if informe['errors'] else 0


if __name__ == '__main__':
    sys.exit(main())
