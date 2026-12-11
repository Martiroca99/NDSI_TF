#!/usr/bin/env python3
"""Extreu la reserva de neu (hm³, model ASTER) dels parts de neu de la CHE / ERHIN baixats per
qualitat/referencies.py (text a qualitat/erhin/text/) i la desa a qualitat/erhin/erhin.json.

Punts de control que toquen l'àrea del web (numeració dels parts de la CHE):
  12 Garona en Bossòst · 13 Garona en Torán · 14 N. Ribagorzana en Pont de Suert ·
  15 N. Pallaresa en E. de Talarn · 16 Valira en Seo d'Urgel · 17 Segre en Seo d'Urgel
"""
import datetime as dt
import json
import os
import re

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ARREL, 'qualitat', 'erhin')
PUNTS = {'12': r'Garona en Boss', '13': r'Garona en Tor', '14': r'Ribagorzana (hasta )?Pont de Suert',
         '15': r'Pallaresa en E(mb)?\.? de Tal', '16': r'Valira en Seo', '17': r'Segre en Seo'}
NUM = re.compile(r'(?<![\d,.])\d{1,3}(?:\.\d{3})*(?:,\d+)?(?![\d,])')


def nombre(t):
    return float(t.replace('.', '').replace(',', '.'))


def llegeix(fitxer):
    text = open(os.path.join(DIR, 'text', fitxer), encoding='utf-8').read()
    m = re.match(r'(che_ParteNieve|erhin_)(\d{6,8})\.txt', fitxer)
    if not m:
        return None, None
    s = m.group(2)
    data = dt.date(2000 + int(s[:2]), int(s[2:4]), int(s[4:6])) if len(s) == 6 else dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))
    out = {}
    for linia in text.splitlines():
        for k, pat in PUNTS.items():
            if k in out or not re.search(pat, linia, re.I):
                continue
            nums = [nombre(x) for x in NUM.findall(linia.split(re.search(pat, linia, re.I).group(0), 1)[1])]
            if m.group(1) == 'erhin_':
                # Taula de l'informe ERHIN: superfície (km²), superfície innivada (km²), VAFN (hm³), aportació (hm³)
                if len(nums) >= 4:
                    out[k] = nums[2]
            else:
                # Part de la CHE: reserva de neu (hm³), després aportació i variacions
                if len(nums) >= 2 and not re.search(r'\(\d', linia):
                    out[k] = nums[0]
    return data, out


def main():
    res = {}
    for f in sorted(os.listdir(os.path.join(DIR, 'text'))):
        if f == 'che_ParteNieve.txt':
            continue        # l'últim publicat: sense data al nom
        data, v = llegeix(f)
        if data and v and len(v) >= 5:
            res.setdefault(data.isoformat(), {}).update({k: x for k, x in v.items() if k not in res.get(data.isoformat(), {})})
    with open(os.path.join(DIR, 'erhin.json'), 'w', encoding='utf-8') as fh:
        json.dump({'font': 'Confederación Hidrográfica del Ebro, programa ERHIN (MITECO), modelo ASTER. Partes de nieve semanales.',
                   'unitat': 'hm³ de agua en forma de nieve (VAFN)', 'punts': {k: p for k, p in PUNTS.items()}, 'dies': res},
                  fh, ensure_ascii=False, indent=1)
    print('%d informes amb dades' % len(res))
    return res


if __name__ == '__main__':
    r = main()
    for d in list(r)[:3] + list(r)[-3:]:
        print(d, r[d])
