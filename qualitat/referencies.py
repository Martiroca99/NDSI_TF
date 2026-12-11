#!/usr/bin/env python3
"""Baixa referències externes per validar productes del web (s'executa a GitHub Actions, sense Earth Engine).

  python qualitat/referencies.py

1. Parts de neu setmanals de la Confederació Hidrogràfica de l'Ebre (programa ERHIN del MITECO,
   model ASTER): reserva de neu en hm³ per punt de control. Baixa els ZIP setmanals de les pàgines
   d'informes del MITECO i els PDF de chebro.es de la llista CHEBRO, i en desa el text
   (pdftotext -layout) a qualitat/erhin/text/. L'extracció de xifres la fa qualitat/erhin.py.
2. Previsió de la isoterma de 0 °C i la precipitació (Open-Meteo, API de previsions històriques),
   als mateixos punts que la «Cota de neu prevista» (muntanya-seccions.js), per comparar-la amb la
   cota que Sentinel-2 va veure després. Desa qualitat/openmeteo/AAAA.json.
"""
import io
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import zipfile

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR_TXT = os.path.join(ARREL, 'qualitat', 'erhin', 'text')
DIR_OM = os.path.join(ARREL, 'qualitat', 'openmeteo')
TEMPORADES = ['2022-2023', '2023-2024', '2024-2025', '2025-2026', '2026-2027']
PAGINA = ('https://www.miteco.gob.es/es/agua/temas/evaluacion-de-los-recursos-hidricos/erhin/'
          'datos-interes/erhin-informes-evolucion-recursos-nivales-%s.html')
CHEBRO = [
    'https://www.chebro.es/documents/20121/972576/ParteNieve221226.pdf',
    'https://www.chebro.es/documents/20121/1047792/ParteNieve230306.pdf',
    'https://www.chebro.es/documents/20121/1052268/ParteNieve230313.pdf',
    'https://www.chebro.es/documents/20121/1057370/ParteNieve230320.pdf',
    'https://www.chebro.es/documents/20121/1145241/ParteNieve230522.pdf',
    'https://www.chebro.es/documents/20121/1381216/ParteNieve231113.pdf',
    'https://www.chebro.es/documents/20121/1381257/ParteNieve231120.pdf',
    'https://www.chebro.es/documents/20121/1395401/ParteNieve231127.pdf',
    'https://www.chebro.es/documents/20121/1620186/ParteNieve240401.pdf',
    'https://www.chebro.es/documents/20121/1665671/ParteNieve240408.pdf',
    'https://w.chebro.es/documents/20121/1685352/ParteNieve240415.pdf',
    'https://www.chebro.es/documents/20121/1705431/ParteNieve240422.pdf',
    'https://w.chebro.es/documents/20121/1739024/ParteNieve240506.pdf',
    'https://www.chebro.es/documents/20121/1822621/ParteNieve240526.pdf',
    'https://chebro.es/documents/20121/2415465/ParteNieve241203.pdf',
    'https://chebro.es/documents/20121/2434297/ParteNieve241209.pdf',
    'https://cph.chebro.es/documents/20121/2459059/ParteNieve241216.pdf',
    'https://chebro.es/documents/20121/2497402/ParteNieve241222.pdf',
    'https://chebro.es/documents/20121/2617733/ParteNieve250203.pdf',
    'https://chebro.es/documents/20121/2631098/ParteNieve250210.pdf',
    'https://chebro.es/documents/20121/2781824/ParteNieve250303.pdf',
    'https://ideebro.chebro.es/documents/20121/2822568/ParteNieve250310.pdf',
    'https://chebro.es/documents/20121/2946059/ParteNieve250407.pdf',
    'https://chebro.es/documents/20121/3085250/ParteNieve250505.pdf',
    'https://chebro.es/documents/20121/3154048/ParteNieve250519.pdf',
    'https://www.chebro.es/documents/20121/278448/ParteNieve.pdf',      # l'últim publicat
]
# Mateixos punts que CP_ZONES de muntanya-seccions.js
PUNTS = [['Aran - Franja Nord de la Pallaresa', 42.70, 0.90], ['Ribagorçana - Vall Fosca', 42.52, 0.85],
         ['Pallaresa', 42.55, 1.15], ['Perafita - Puigpedrós', 42.45, 1.62],
         ['Vessant Nord del Cadí - Moixeró', 42.31, 1.72], ['Ter - Freser', 42.38, 2.15], ['Prepirineu', 42.22, 1.75]]
UA = {'User-Agent': 'Mozilla/5.0 (validacio neu en xifres)'}


def baixa(url, intents=3):
    for k in range(intents):
        try:
            req = urllib.request.Request(url.replace(' ', '%20'), headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except Exception as e:      # noqa: BLE001
            print('  error %s (%s)' % (url, e))
            time.sleep(3 * (k + 1))
    return None


def text_pdf(dades):
    p = subprocess.run(['pdftotext', '-layout', '-', '-'], input=dades, capture_output=True)
    return p.stdout.decode('utf-8', 'replace')


def erhin():
    os.makedirs(DIR_TXT, exist_ok=True)
    index = []
    for t in TEMPORADES:
        html = baixa(PAGINA % t)
        if not html:
            continue
        zips = sorted(set(re.findall(r'href="([^"]+\.zip)"', html.decode('utf-8', 'replace'))))
        print('%s: %d zip' % (t, len(zips)))
        for z in zips:
            url = z if z.startswith('http') else 'https://www.miteco.gob.es' + z
            m = re.search(r'(20\d{6})', url.replace('%20', ''))
            if not m:
                continue
            desti = os.path.join(DIR_TXT, 'erhin_%s.txt' % m.group(1))
            if os.path.exists(desti):
                continue
            dades = baixa(url)
            if not dades:
                continue
            try:
                zf = zipfile.ZipFile(io.BytesIO(dades))
            except zipfile.BadZipFile:
                continue
            noms = zf.namelist()
            index.append({'zip': url, 'fitxers': noms})
            textos = []
            for n in noms:
                if n.lower().endswith('.pdf') and re.search(r'ebro|che|nieve', n, re.I):
                    textos.append('##### %s\n%s' % (n, text_pdf(zf.read(n))))
            if textos:
                with open(desti, 'w', encoding='utf-8') as fh:
                    fh.write('\n'.join(textos))
    for url in CHEBRO:
        nom = url.rsplit('/', 1)[1].replace('.pdf', '')
        desti = os.path.join(DIR_TXT, 'che_%s.txt' % nom)
        if os.path.exists(desti) and nom != 'ParteNieve':
            continue
        dades = baixa(url)
        if dades and dades[:4] == b'%PDF':
            with open(desti, 'w', encoding='utf-8') as fh:
                fh.write(text_pdf(dades))
    with open(os.path.join(ARREL, 'qualitat', 'erhin', 'zips.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)


def openmeteo():
    os.makedirs(DIR_OM, exist_ok=True)
    for a in range(2022, 2027):
        desti = os.path.join(DIR_OM, '%d.json' % a)
        if os.path.exists(desti) and a < 2026:
            continue
        ini, fi = '%d-10-01' % a, '%d-06-15' % (a + 1)
        if a == 2026:
            fi = time.strftime('%Y-%m-%d', time.gmtime(time.time() - 86400))
        u = ('https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s'
             '&hourly=freezing_level_height,precipitation&timezone=Europe%%2FMadrid&start_date=%s&end_date=%s'
             % (','.join(str(p[1]) for p in PUNTS), ','.join(str(p[2]) for p in PUNTS), ini, fi))
        d = baixa(u)
        if not d:
            continue
        r = json.loads(d)
        r = r if isinstance(r, list) else [r]
        out = {'font': 'Open-Meteo historical forecast API', 'url': u, 'zones': {}}
        for p, z in zip(PUNTS, r):
            out['zones'][p[0]] = {'time': z['hourly']['time'], 'iso': z['hourly']['freezing_level_height'],
                                  'pr': z['hourly']['precipitation']}
        with open(desti, 'w', encoding='utf-8') as fh:
            json.dump(out, fh, separators=(',', ':'))
        print('Open-Meteo %d: %d hores' % (a, len(r[0]['hourly']['time'])))


if __name__ == '__main__':
    quins = sys.argv[1:] or ['erhin', 'openmeteo']
    if 'erhin' in quins:
        erhin()
    if 'openmeteo' in quins:
        openmeteo()
