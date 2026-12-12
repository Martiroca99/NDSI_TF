#!/usr/bin/env python3
"""Taula «Tots els paràmetres del mètode» de com-funciona.html, generada des del codi.

  python qualitat/parametres.py            escriu la taula entre <!-- parametres:inici --> i <!-- parametres:fi -->
  python qualitat/parametres.py --comprova surt amb error si els valors de la taula no coincideixen amb el codi

Els VALORS es llegeixen dels scripts i del JavaScript (no s'escriuen a mà), perquè el text del web i el
codi no puguin divergir mai. La justificació de cada paràmetre és la de l'auditoria de rigor
(desembre 2026) i les validacions de dades/validacio.json i dades/validacio_productes.json.
Després d'executar-lo, cal tornar a generar les traduccions: python scripts/idiomes.py
"""
import ast
import html
import json
import os
import re
import sys

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGINA = os.path.join(ARREL, 'com-funciona.html')
INICI, FI = '<!-- parametres:inici -->', '<!-- parametres:fi -->'


def font(f):
    with open(os.path.join(ARREL, f), encoding='utf-8') as fh:
        return fh.read()


def py(f, nom):
    """Valor d'una constant de nivell de mòdul d'un script Python (literal)."""
    arbre = ast.parse(font(f))
    for n in arbre.body:
        if isinstance(n, ast.Assign):
            for t in n.targets:
                if isinstance(t, ast.Name) and t.id == nom:
                    return ast.literal_eval(n.value)
                if isinstance(t, ast.Tuple) and nom in [e.id for e in t.elts if isinstance(e, ast.Name)]:
                    i = [e.id for e in t.elts].index(nom)
                    return ast.literal_eval(n.value)[i]
    raise KeyError('%s: %s' % (f, nom))


def js(f, nom):
    m = re.search(r'\b%s\s*=\s*(-?[0-9.]+)' % re.escape(nom), font(f))
    if not m:
        raise KeyError('%s: %s' % (f, nom))
    v = float(m.group(1))
    return int(v) if v.is_integer() else v


def n(x, d=None):
    """Número amb coma decimal (com la resta del web en català)."""
    if isinstance(x, float) and d is None:
        s = ('%.3f' % x).rstrip('0').rstrip('.')
    elif d is not None:
        s = '%.*f' % (d, x)
    else:
        s = str(x)
    ent, _, dec = s.partition('.')
    if len(ent.lstrip('-')) > 3:
        ent = ent[:-3] + '.' + ent[-3:]
    return ent + (',' + dec if dec else '')


def dades(f):
    try:
        with open(os.path.join(ARREL, 'dades', f), encoding='utf-8') as fh:
            return json.load(fh)
    except OSError:
        return {}


BETA = '<a class="beta" href="com-funciona.html#estat-validacio" title="Estimació encara no validada. Mira l\'estat de validació de cada dada.">BETA</a>'
ESTATS = {'ok': '<span class="estat-ok">Validat</span>', 'propi': '<span class="estat-ok">Validació pròpia</span>',
          'pub': 'Publicat', 'oficial': 'Font oficial', 'conv': 'Convenció', 'triat': 'Valor triat, sense prova pròpia', 'glob': 'Dins la validació global', 'beta': BETA}


def files():
    A = 'scripts/actualitza_neu.py'
    par = py(A, 'PAR')
    resc, ombra, prof = py(A, 'RESCAT_NEU'), py(A, 'NEU_OMBRA'), py(A, 'NEU_OMBRA_PROFUNDA')
    barr, clap = py(A, 'NEU_BARREJA'), py(A, 'CLAPES')
    val = dades('validacio.json')
    s2 = (val.get('s2') or {}).get('global') or {}
    vp = dades('validacio_productes.json')
    ce = (vp.get('cota_estacions') or {})
    fi, r2b, ini = ce.get('fiable') or {}, ce.get('r2_baix') or {}, ce.get('inici_20') or {}
    fu = vp.get('fusio') or {}
    fm, fc = fu.get('metode') or {}, fu.get('creuada') or {}
    ri = vp.get('regla_isoterma') or {}
    cp = vp.get('cota_prevista') or {}
    er = vp.get('erhin') or {}
    hab = (vp.get('habitual') or {}).get("Tota l'àrea") or {}
    so = vp.get('soroll_superficie') or {}
    # Prova de l'indicador de confiança (qualitat/proves/confianca.py): error de l'estimació sota núvols segons la part visible
    try:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'proves', 'confianca.json'), encoding='utf-8') as fh:
            ev = json.load(fh).get('error_sota_nuvols_segons_visible') or {}
    except (OSError, ValueError):
        ev = {}
    ev_ok = all(k in ev and ev[k].get('n') for k in ('90-100', '70-90', '50-70', '0-50'))
    ev_mig = '%s a %s' % tuple(n(x) for x in sorted([ev['70-90']['mediana'], ev['50-70']['mediana']])) if ev_ok else ''
    glob = 'Inclòs a la validació global (%s %% d\'encert, kappa %s)' % (n(round(100 * s2.get('exactitud', 0), 1)), n(round(s2.get('kappa', 0), 2))) if s2 else 'Inclòs a la validació global'
    ndsi = par['ndsi']
    ndsi_just = ('Hall et al. (2002) i Gascoin et al. (2019) fan servir 0,4. Amb les parelles satèl·lit–estació, 0,4 i 0,5 '
                 'donen el mateix resultat (kappa 0,747 i 0,748 a les temporades de prova)'
                 if abs(ndsi - 0.4) > 1e-9 else 'Hall et al. (2002); Gascoin et al. (2019)')
    F = [
        # (grup, paràmetre, valor, fitxer, justificació, estat)
        ('Detecció de neu (Sentinel-2)', 'Índex de neu', 'NDSI = (B3 − B11) / (B3 + B11)', A, 'Dozier (1989); Hall et al. (1995)', 'pub'),
        ('Detecció de neu (Sentinel-2)', 'Llindar NDSI general', 'NDSI ≥ ' + n(ndsi), A, ndsi_just, 'propi' if abs(ndsi - 0.4) > 1e-9 else 'pub'),
        ('Detecció de neu (Sentinel-2)', 'Llindar NDSI al bosc', 'NDSI ≥ ' + n(par['ndsiBosc']), A, 'Klein et al. (1998); Gascoin et al. (2019). Triat amb 2016–21 i comprovat amb 2021–27', 'propi'),
        ('Detecció de neu (Sentinel-2)', 'Reflectància mínima a l\'infraroig proper', 'B8 > ' + n(py(A, 'LLINDAR_NIR')), A, 'Hall et al. (2002): banda 2 de MODIS ≥ 11 %', 'pub'),
        ('Detecció de neu (Sentinel-2)', 'Neu barrejada amb roca', 'NDSI ≥ %s i B4 > %s' % (n(barr['ndsi']), n(barr['vermell'])), A, 'Passada 1 de Theia (Gascoin et al. 2019). Temporades de prova: kappa 0,743 → 0,748', 'pub'),
        ('Detecció de neu (Sentinel-2)', 'Neu a l\'ombra', 'NDSI ≥ %s, B8 > %s, B3 > %s' % (n(ombra['ndsi']), n(ombra['nir']), n(ombra['verd'])), A, 'Temporades de prova: sense la regla, la kappa baixa de 0,748 a 0,734', 'propi'),
        ('Detecció de neu (Sentinel-2)', 'Neu a l\'ombra profunda', 'NDSI ≥ %s, B11 ≤ %s, B3 ≥ %s' % (n(prof['ndsi']), n(prof['swir_max']), n(prof['verd'])), A, 'Triat amb 2016–21, comprovat amb 2021–27: kappa 0,72 → 0,75, cap falsa alarma nova', 'propi'),
        ('Detecció de neu (Sentinel-2)', 'Neu que el filtre de núvols marca com a núvol', 'NDSI ≥ %s, B3 > %s, B11 < %s' % (n(resc['ndsi']), n(resc['verd']), n(resc['swir_max'])), A, 'Els núvols són brillants a l\'infraroig d\'ona curta i la neu no (Dozier 1989). Valors sense prova separada. ' + glob, 'glob'),
        ('Detecció de neu (Sentinel-2)', 'Núvols', 'Cloud Score+ < ' + n(par['nuvols']), A, 'Pasquarella et al. (2023); Google recomana de 0,50 a 0,65', 'pub'),
        ('Detecció de neu (Sentinel-2)', 'Bosc', 'ESA WorldCover 2021, classe 10', A, 'Zanaga et al. (2022)', 'oficial'),
        ('Detecció de neu (Sentinel-2)', 'Clapes de neu (només al mapa, no compten)', 'NDSI ≥ %s, B3 ≥ %s, B4 > %s' % (n(clap['ndsi']), n(clap['verd']), n(clap['vermell'])), A, 'A les estacions, 41 % d\'aquests píxels tenen neu, davant d\'un 10 % a la resta', 'propi'),
        ('Detecció de neu (Sentinel-2)', 'Dia vàlid', '≥ %s %% de l\'àrea visible' % n(round(100 * py(A, 'MIN_VISIBLE'))), A,
         ('Amb menys de la meitat visible, el %% nevat d\'una zona s\'allunya %s punts (mediana, %s casos) de la interpolació entre dies clars, '
          'davant de %s punts amb un 50–90 %% visible i %s amb dies clars' % (n(ev['0-50']['mediana']), ev['0-50']['n'], ev_mig, n(ev['90-100']['mediana'])))
         if ev_ok else 'Cada xifra diu quina part de l\'àrea era visible', 'propi' if ev_ok else 'triat'),
        ('Detecció de neu (Sentinel-2)', 'Superfície sota núvols', 'La part tapada de cada franja es comporta com la part vista', A,
         ('Amb un 50–90 %% de la zona visible, el %% nevat s\'allunya %s punts (mediana, %s casos) de la interpolació entre dies clars, '
          'com els dies clars (%s): la hipòtesi aguanta. La xifra la porta separada (km² vistos i estimats)' % (ev_mig, ev['70-90']['n'] + ev['50-70']['n'], n(ev['90-100']['mediana'])))
         if ev_ok else 'Hipòtesi sense prova pròpia: la xifra la porta separada (km² vistos i estimats)', 'propi' if ev_ok else 'beta'),
        ('Detecció de neu (Sentinel-2)', 'Resolució del càlcul de les xifres', '%s m' % py(A, 'ESCALA'), A, 'El mapa es dibuixa a %s m' % py(A, 'MIDA_PIXEL_NEU'), 'conv'),
        ('Cota de neu', 'Cota de neu', 'Altitud on el % nevat val 50 %', A, 'Krajčí et al. (2014). Ajust logístic: 29 m de diferència mitjana amb el seu mètode en 195 dies', 'pub'),
        ('Cota de neu', 'Comparació amb les estacions', 'Estació per sobre de la cota = neu', 'qualitat/valida_productes.py',
         ('%s parelles: %s %% d\'encert; quan falla, l\'estació és a %s m de la cota (mediana)' % (n(fi['n']), n(fi['encert']), n(fi['mal_classificades_mediana_m']))) if fi else 'Pendent', 'propi'),
        ('Cota de neu', 'Franges que compten a l\'ajust', '≥ %s ha observades, franges de %s m' % (py(A, 'MIN_HA_AJUST'), py(A, 'PAS')), A, 'Convenció', 'conv'),
        ('Cota de neu', 'Qualitat mínima per donar la cota', '≥ %s %% nevat i R² ≥ %s' % (n(js('index.html', 'MIN_PCT_COTA')), n(js('index.html', 'MIN_R2_COTA'))), 'index.html',
         ('Amb R² < 0,7 els errors de cota són molt més grans: %s m de mediana davant de %s m (%s parelles)' % (n(r2b.get('mal_classificades_mediana_m')), n(fi.get('mal_classificades_mediana_m')), r2b.get('n'))) if r2b and fi else 'Valors triats', 'propi'),
        ('Cota de neu', 'Cota on comença la neu (quan no hi ha cota del 50 %)', 'Primera franja amb ≥ %s %% nevat' % js('index.html', 'LLINDAR_INICI'), 'index.html',
         ('%s parelles: %s %% d\'encert a les estacions' % (n(ini['n']), n(ini['encert']))) if ini else 'Valor triat', 'propi'),
        ('Cota de neu', 'Orientacions', 'N, E, S, O de 90°; pla si el pendent < %s°' % py(A, 'PENDENT_PLA'), A, 'Convenció habitual', 'conv'),
        ('% de l\'habitual', 'Referència', 'Mitjana de les altres temporades Sentinel-2 (des del 2017) a la mateixa data', 'index.html', '9 temporades: és l\'habitual dels últims anys, no una normal climàtica de 30 anys', 'conv'),
        ('% de l\'habitual', '«Dins del que és habitual»', 'Dins el terç central de les altres temporades a la mateixa data (85–115 % si n\'hi ha menys de 5)', 'index.html',
         'Com els butlletins climàtics, que classifiquen per terços o percentils dels anys de referència i no per un % fix' + ((': aquí els terços cauen, de mediana, al %s %% i al %s %%' % (hab.get('tercil_baix_pct'), hab.get('tercil_alt_pct'))) if hab else ''), 'conv'),
        ('% de l\'habitual', '«Molt per sota / molt per sobre» (crònica)', 'Per sota del 50 % o per sobre del 150 %', 'scripts/cronica.py',
         ('La temporada més pobra i la més rica a la mateixa data queden, de mediana, al %s %% i al %s %%' % (hab.get('minim_pct'), hab.get('maxim_pct'))) if hab else 'Valors triats', 'propi'),
        ('Crònica setmanal', '«Setmana estable»', 'Canvi < %s km²' % py('scripts/cronica.py', 'CANVI'), 'scripts/cronica.py',
         ('Entre imatges seguides sense nevada ni fusió, la superfície varia %s km² de mediana i %s km² al percentil 80 (%s parelles): un canvi més petit pot ser soroll' % (so.get('mediana_km2'), so.get('p80_km2'), so.get('n'))) if so else '', 'propi'),
        ('Clima (MODIS, ERA5-Land, estacions)', 'Neu MODIS', 'NDSI_Snow_Cover ≥ %s' % py('scripts/clima_neu.py', 'NDSI_MODIS'), 'scripts/clima_neu.py', 'Hall et al. (2002). Validació amb les estacions: 86,6 % d\'encert, kappa 0,73', 'ok'),
        ('Clima (MODIS, ERA5-Land, estacions)', 'Dia MODIS vàlid', '≥ %s %% sense núvols' % n(round(100 * py('scripts/clima_neu.py', 'MIN_CLAR'))), 'scripts/clima_neu.py', 'Els dies que la compleixen s\'assemblen més a Sentinel-2 (error quadràtic de 8,6 a 7,1 punts)', 'triat'),
        ('Clima (MODIS, ERA5-Land, estacions)', 'Albedo de la neu', 'Només píxels amb NDSI ≥ %s' % n(py('scripts/clima_neu.py', 'NDSI_ALBEDO') / 100), 'scripts/clima_neu.py', 'Filtre nostre per treure bosc i clapes, sense prova separada', 'beta'),
        ('Clima (MODIS, ERA5-Land, estacions)', 'Isoterma de 0 °C', 'Recta temperatura–altitud, estacions XEMA ≥ %s m' % n(py('scripts/clima_neu.py', 'XEMA_ALT_MIN')), 'scripts/clima_neu.py', 'Gradient lineal, mètode estàndard. Sense comparar amb sondejos', 'pub'),
        ('Clima (MODIS, ERA5-Land, estacions)', 'Aigua a la neu, neu caiguda i fosa', 'ERA5-Land, cel·les de 9 km', 'scripts/clima_neu.py', 'Muñoz-Sabater et al. (2021). Es queda curt a la muntanya: només per comparar anys', 'oficial'),
        ('Quan es fondrà la neu', 'Data de fusió d\'una franja', 'Quan baixa del %s %% nevat a la primavera' % py('scripts/fusio.py', 'LLINDAR'), 'scripts/fusio.py',
         ('A les estacions XEMA la neu dura més: %s dies de mediana (%s casos). Validació creuada: error mitjà de %s dies; només el %s %% de les dates cau dins la franja que es mostra' % (n(abs(fm.get('mediana', 0))), fm.get('n'), n(round(fc.get('eam', 0))), fc.get('dins_p20_p80'))) if fm and fc else 'Pendent', 'beta'),
        ('Quan es fondrà la neu', 'Estimació de la temporada', 'Es mostra si r ≥ %s' % n(py('scripts/fusio.py', 'R_MIN')), 'scripts/fusio.py', 'Valor triat', 'beta'),
        ('Cota de neu prevista', 'Cota de neu', 'Isoterma de 0 °C prevista − %s m' % js('muntanya-seccions.js', 'CP_MARGE'), 'muntanya-seccions.js',
         ('White et al. (2002, 2010) mesuren de 150 a 460 m als EUA. Al Pirineu no es confirma: després de nevar, la cota de Sentinel-2 queda de mediana %s m %s de la isoterma observada, amb una dispersió de ±%s m (%s casos)' % (n(abs(round(ri.get('mediana', 0)))), 'per sobre' if ri.get('mediana', 0) < 0 else 'per sota', n(round(ri.get('eam', 0))), ri.get('n'))
          + ('. La previsió (Open-Meteo) s\'equivoca de mitjana %s m i dona la cota %s m massa baixa (mediana, %s casos)' % (n(round(cp['eam'])), n(abs(round(cp['mediana']))), cp['n']) if cp.get('n') else '')) if ri.get('n') else 'White et al. (2002, 2010), dades dels EUA', 'beta'),
        ('Cota de neu prevista', 'Neu nova', '1 mm de precipitació = 1 cm de neu', 'muntanya-seccions.js', 'Relació 10:1 habitual; la densitat de la neu nova va de 10 a 257 kg/m³ (Judson i Doesken 2000)', 'beta'),
        ('Avisos al mòbil', 'Avís de nevada', '≥ %s cm a %s m en 72 h' % (py('scripts/avisos.py', 'NEU_MIN'), n(py('scripts/avisos.py', 'ALT'))), 'scripts/avisos.py', 'Valor triat, amb la neu nova de dalt', 'beta'),
        ('Avisos al mòbil', 'Avís d\'allaus', 'Perill ≥ %s (marcat)' % py('scripts/avisos.py', 'GRAU_MIN'), 'scripts/avisos.py', 'Escala europea de perill d\'allaus (EAWS), butlletí de l\'ICGC', 'oficial'),
        ('A la muntanya', 'Terreny d\'allaus', 'Pendent ≥ 30° amb relleu de 30 m', 'ruta.js', 'Cal un pendent d\'uns 30° perquè surti una allau de placa (Schweizer et al. 2021). Un relleu de 30 m suavitza els pendents', 'pub'),
        ('Aigua a la neu (hidrologia)', 'Densitat de la neu', 'Model alpí', 'hidrologia/swe_alta.py', 'Sturm et al. (2010)', 'pub'),
        ('Aigua a la neu (hidrologia)', 'Gruix fora de les estacions', 'Factor de cota amb estacions ≥ %s m' % n(py('hidrologia/swe_alta.py', 'ALT_REF')), 'hidrologia/swe_alta.py', 'Ajust nostre sense habilitat espacial demostrada' + ('. Contra la CHE (ERHIN, %s setmanes) segueix l\'evolució (r = %s); en conques diferents, dona el %s %% del seu volum total i el %s %% per km² (medianes)' % (er['n'], n(er['r']), round(100 * er['mediana_ratio']), round(100 * er['mediana_ratio_per_km2'])) if er.get('n') else '') + '. Per això només se\'n dona l\'ordre de magnitud', 'beta'),
    ]
    return F


def taula(F):
    out = ['<details class="parametres" id="parametres"><summary>Tots els paràmetres del mètode, un per un</summary>',
           '  <p class="peu">Taula generada automàticament a partir del codi del web (qualitat/parametres.py): els valors són exactament els que es fan servir. «Validació pròpia» vol dir comparat per nosaltres amb mesures independents (estacions XEMA).</p>',
           '  <div class="taula-wrap"><table class="taula taula-estat taula-par">',
           '    <thead><tr><th>Paràmetre</th><th>Valor</th><th>Justificació</th><th>Estat</th></tr></thead>',
           '    <tbody>']
    grup = None
    for g, p, v, f, j, e in F:
        if g != grup:
            out.append('      <tr class="grup"><th colspan="4">%s</th></tr>' % html.escape(g, quote=False))
            grup = g
        out.append('      <tr><td class="ajusta">%s</td><td class="ajusta">%s</td><td class="ajusta">%s</td><td>%s</td></tr>'
                   % (html.escape(p, quote=False), html.escape(v, quote=False), html.escape(j, quote=False), ESTATS[e]))
    out += ['    </tbody></table></div>', '</details>']
    return '\n'.join(out)


def main():
    pag = font('com-funciona.html')
    if INICI not in pag:
        sys.exit('No trobo %s a com-funciona.html' % INICI)
    nou = taula(files())
    a, resta = pag.split(INICI, 1)
    _, b = resta.split(FI, 1)
    actual = resta.split(FI, 1)[0].strip()
    if '--comprova' in sys.argv:
        # Només els valors (columnes Paràmetre i Valor) han de ser idèntics al codi: les xifres de la
        # justificació venen de les validacions, que es recalculen cada mes, i es posen al dia quan es regenera.
        fila = re.compile(r'<tr><td class="ajusta">(.*?)</td><td class="ajusta">(.*?)</td>')
        if fila.findall(actual) != fila.findall(nou):
            print('La taula de paràmetres de com-funciona.html no coincideix amb el codi: executa python qualitat/parametres.py')
            sys.exit(1)
        print('Taula de paràmetres al dia.')
        return
    with open(PAGINA, 'w', encoding='utf-8') as fh:
        fh.write(a + INICI + '\n' + nou + '\n' + FI + b)
    print('Taula de paràmetres escrita (%d files).' % len(files()))


if __name__ == '__main__':
    main()
