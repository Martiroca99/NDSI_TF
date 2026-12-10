#!/usr/bin/env python3
"""Genera les versions en castellà (es/) i anglès (en/) del web a partir de les pàgines en català.

Ús:  python scripts/idiomes.py            (genera es/ i en/, i actualitza català i sitemap)
     python scripts/idiomes.py --falten   (a més, escriu i18n/falten.json amb els textos sense traduir)

Les traduccions són a i18n/es.json i i18n/en.json (clau = text en català, valor = traducció).
Si un text no hi és, la pàgina traduïda el deixa en català: mai es trenca res.
Els textos que creen els scripts (gràfics, fitxes, taules...) els tradueix i18n/idioma.js
al navegador amb el mateix diccionari.
"""
import json, os, re, sys, hashlib, html as htmlmod

ARREL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'https://martiroca99.github.io/nivomarti/'
IDIOMES = {'es': {'nom': 'Español', 'locale': 'es_ES', 'app': 'Nieve en cifras'}, 'en': {'nom': 'English', 'locale': 'en_GB', 'app': 'Snow in Numbers'}}
EXCLOSES = re.compile(r'^(google[0-9a-f]+|offline|widget|butlleti)\.html$')
INLINE = {'a', 'b', 'i', 'strong', 'em', 'span', 'code', 'sub', 'sup', 'br', 'abbr', 'small', 'u', 'mark', 'time', 'kbd', 'q', 's', 'wbr'}
ATRIBUTS = ('title', 'alt', 'aria-label', 'placeholder')
META_TEXT = re.compile(r'^(description|og:title|og:description|og:image:alt|og:site_name|twitter:title|twitter:description)$')
LLETRES = re.compile(r'[A-Za-zÀ-ÿ]{2}')
TOKEN = re.compile(r'(<script\b.*?</script\s*>|<style\b.*?</style\s*>|<!--.*?-->|<svg\b.*?</svg\s*>|<[^>]+>)', re.S | re.I)


def pagines():
    return sorted(f for f in os.listdir(ARREL) if f.endswith('.html') and not EXCLOSES.match(f))


def nom_tag(t):
    m = re.match(r'</?\s*([a-zA-Z0-9]+)', t)
    return m.group(1).lower() if m else ''


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


class Traductor:
    def __init__(self, dic):
        self.dic = dic
        self.falten = []

    def t(self, s, origen=True):
        k = norm(s)
        if not k or not LLETRES.search(re.sub(r'<[^>]+>', '', k)):
            return s
        if k in self.dic and self.dic[k]:
            return self.dic[k]
        if origen and k not in self.falten:
            self.falten.append(k)
        return s

    def atributs(self, tag, origen=True):
        def rep(m):
            nom, q, val = m.group(1), m.group(2), m.group(3)
            if nom.lower() in ATRIBUTS:
                return '%s=%s%s%s' % (nom, q, htmlmod.escape(self.t(htmlmod.unescape(val), origen), quote=False).replace(q, '&quot;' if q == '"' else '&#39;'), q)
            return m.group(0)
        tag = re.sub(r'([a-zA-Z-]+)=(["\'])(.*?)\2', rep, tag)
        if nom_tag(tag) == 'meta':
            p = re.search(r'(?:name|property)=["\']([^"\']+)["\']', tag)
            if p and META_TEXT.match(p.group(1)):
                tag = re.sub(r'content=(["\'])(.*?)\1', lambda m: 'content=%s%s%s' % (m.group(1), htmlmod.escape(self.t(htmlmod.unescape(m.group(2)), origen), quote=False).replace('"', '&quot;'), m.group(1)), tag)
        return tag


def tradueix_html(src, tr):
    """Tradueix el text visible (agrupat per blocs, amb les etiquetes en línia dins) i els atributs."""
    peces = TOKEN.split(src)
    out, run = [], []

    def buida():
        if not run:
            return
        txt = ''.join(run)
        run.clear()
        out.append(tradueix_run(txt, tr))

    cap = True
    for i, p in enumerate(peces):
        if not p:
            continue
        es_tag = i % 2 == 1
        if not es_tag:
            run.append(p)
            continue
        low = p[:8].lower()
        if low.startswith('<script') or low.startswith('<style') or low.startswith('<!--') or low.startswith('<svg'):
            buida()
            if 'application/ld+json' in p[:60]:
                p = tradueix_jsonld(p, tr)
            out.append(p)
            continue
        nom = nom_tag(p)
        if nom in INLINE:
            run.append(tr.atributs(p))
        else:
            buida()
            out.append(tr.atributs(p))
    buida()
    return ''.join(out)


def trossos(txt):
    """Divideix un tros de HTML en línia en elements de primer nivell i text. None si està desequilibrat."""
    parts = TOKEN.split(txt)
    res, prof, act = [], 0, ''
    for i, p in enumerate(parts):
        if not p:
            continue
        if i % 2 == 0:
            if prof == 0:
                res.append(('t', p))
            else:
                act += p
            continue
        nom = nom_tag(p)
        tanca = p.startswith('</')
        sol = nom in ('br', 'wbr') or p.endswith('/>')
        if prof == 0 and sol:
            res.append(('e', p))
            continue
        if not tanca and not sol:
            prof += 1
            act += p
        elif tanca:
            prof -= 1
            act += p
            if prof < 0:
                return None
            if prof == 0:
                res.append(('e', act))
                act = ''
        else:
            act += p
    return res if prof == 0 else None


def tradueix_run(txt, tr):
    m = re.match(r'^(\s*)(.*?)(\s*)$', txt, re.S)
    cos = m.group(2)
    if not cos or not LLETRES.search(re.sub(r'<[^>]+>', ' ', cos)):
        return txt
    tr_ = trossos(cos)
    if tr_ and not any(k == 't' and LLETRES.search(v) for k, v in tr_):
        # Només elements (separats per espais): es tradueix l'interior de cadascun
        nou = ''
        for k, v in tr_:
            if k == 't':
                nou += v
                continue
            mm = re.match(r'^(<[^>]+>)(.*)(</[^>]+>)$', v, re.S)
            if not mm:
                nou += v
                continue
            nou += tr.atributs(mm.group(1)) + tradueix_run(mm.group(2), tr) + mm.group(3)
        return m.group(1) + nou + m.group(3)
    return m.group(1) + tr.t(cos) + m.group(3)


def tradueix_jsonld(bloc, tr):
    m = re.match(r'(<script[^>]*>)(.*)(</script\s*>)', bloc, re.S)
    try:
        dades = json.loads(m.group(2))
    except Exception:
        return bloc

    def rec(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ('name', 'description', 'alternateName') and isinstance(v, str):
                    o[k] = tr.t(v)
                elif k == 'keywords' and isinstance(v, list):
                    o[k] = [tr.t(x) for x in v]
                else:
                    rec(v)
        elif isinstance(o, list):
            for x in o:
                rec(x)
    rec(dades)
    return m.group(1) + '\n  ' + json.dumps(dades, ensure_ascii=False) + '\n  ' + m.group(3)


def url_pagina(pag, idioma):
    camí = '' if pag == 'index.html' else pag
    return URL + ('' if idioma == 'ca' else idioma + '/') + camí


def bloc_cap(pag):
    l = ['<!-- idiomes:inici (generat per scripts/idiomes.py) -->']
    for idi in ['ca'] + list(IDIOMES):
        l.append('  <link rel="alternate" hreflang="%s" href="%s">' % (idi, url_pagina(pag, idi)))
    l.append('  <link rel="alternate" hreflang="x-default" href="%s">' % url_pagina(pag, 'ca'))
    l.append('  <style>.idiomes{position:absolute;top:0;right:0;z-index:3;display:flex;gap:2px;font-size:.82rem;font-weight:600}'
             '.idiomes a{color:#fff;text-decoration:none;padding:3px 7px;border-radius:6px;opacity:.75;letter-spacing:.03em}'
             '.idiomes a:hover{opacity:1;background:rgba(255,255,255,.15)}'
             '.idiomes a[aria-current]{opacity:1;background:rgba(255,255,255,.22)}'
             'header .contingut{padding-right:0}@media(max-width:600px){.idiomes{font-size:.75rem}}</style>')
    l.append('  <!-- idiomes:fi -->')
    return '\n'.join(l)


def selector(pag, actual):
    """Enllaços CA · ES · EN. A les pàgines traduïdes hi ha <base href="../">, per això els camins són des de l'arrel."""
    cami = './' if pag == 'index.html' else pag
    noms = {'ca': 'Català', 'es': 'Español', 'en': 'English'}
    l = []
    for idi in ['ca'] + list(IDIOMES):
        href = cami if idi == 'ca' else idi + '/' + ('' if pag == 'index.html' else pag)
        cur = ' aria-current="true"' if idi == actual else ''
        l.append('<a href="%s" hreflang="%s" lang="%s" title="%s"%s>%s</a>' % (href, idi, idi, noms[idi], cur, idi.upper()))
    return '<!-- idiomes:selector --><div class="idiomes" role="navigation" aria-label="Idioma · Language">' + ''.join(l) + '</div><!-- /idiomes:selector -->'


def posa_blocs(src, pag, idioma):
    src = re.sub(r'\s*<!-- idiomes:inici.*?<!-- idiomes:fi -->', '', src, flags=re.S)
    src = re.sub(r'\n[ \t]*<!-- idiomes:selector -->.*?<!-- /idiomes:selector -->', '', src, flags=re.S)
    src = re.sub(r'(</head>)', bloc_cap(pag) + '\n\\1', src, count=1)
    src = re.sub(r'(<header\b[^>]*>.*?<div class="contingut">)(?:\n[ \t]*(?=\n))+', r'\1', src, count=1, flags=re.S)
    src = re.sub(r'(<header\b[^>]*>.*?<div class="contingut">)', lambda m: m.group(1) + '\n    ' + selector(pag, idioma), src, count=1, flags=re.S)
    return src


def enllacos(src, pag, idioma, pags):
    """Amb <base href="../"> els enllaços a pàgines i a #àncores han d'apuntar a la carpeta de l'idioma."""
    prop = '' if pag == 'index.html' else pag

    def rep(m):
        pre, q, href = m.group(1), m.group(2), m.group(3)
        if href.startswith('#'):
            return '%s%s%s/%s%s%s' % (pre, q, idioma, prop, href, q)
        base, _, frag = href.partition('#')
        if base in ('./', '', 'index.html') and not href.startswith('#'):
            if base == '' and not frag:
                return m.group(0)
            return '%s%s%s/%s%s' % (pre, q, idioma, ('#' + frag) if frag else '', q)
        if base in pags:
            return '%s%s%s/%s%s' % (pre, q, idioma, href, q)
        return m.group(0)
    return re.sub(r'(<a\b[^>]*?\shref=)(["\'])([^"\']*)\2', rep, src)


def genera(idioma, dic, falten):
    tr = Traductor(dic)
    pags = pagines()
    os.makedirs(os.path.join(ARREL, idioma), exist_ok=True)
    for pag in pags:
        src = open(os.path.join(ARREL, pag), encoding='utf-8').read()
        src = re.sub(r'\s*<!-- idiomes:inici.*?<!-- idiomes:fi -->', '', src, flags=re.S)
        src = re.sub(r'\n[ \t]*<!-- idiomes:selector -->.*?<!-- /idiomes:selector -->', '', src, flags=re.S)
        nou = tradueix_html(src, tr)
        nou = enllacos(nou, pag, idioma, pags)
        nou = re.sub(r'<html lang="ca"', '<html lang="%s"' % idioma, nou, count=1)
        nou = nou.replace('content="ca_ES"', 'content="%s"' % IDIOMES[idioma]['locale'])
        nou = nou.replace('"inLanguage": "ca"', '"inLanguage": "%s"' % idioma)
        for prop in ('canonical', ):
            nou = re.sub(r'(<link rel="canonical" href=")[^"]*', lambda m: m.group(1) + url_pagina(pag, idioma), nou)
        nou = nou.replace('/img/og.jpg"', '/img/og_%s.jpg"' % idioma)   # targeta per a xarxes en l'idioma (xarxes/targeta.py)
        # App instal·lable: manifest de l'idioma (es/manifest.webmanifest) i nom a la pantalla d'inici
        nou = nou.replace('<link rel="manifest" href="manifest.webmanifest">', '<link rel="manifest" href="%s/manifest.webmanifest">' % idioma)
        nou = nou.replace('<meta name="apple-mobile-web-app-title" content="Neu en xifres">', '<meta name="apple-mobile-web-app-title" content="%s">' % IDIOMES[idioma]['app'])
        nou = re.sub(r'(<meta property="og:url" content=")[^"]*', lambda m: m.group(1) + url_pagina(pag, idioma), nou)
        nou = re.sub(r'(<meta charset="utf-8">)', '\\1\n  <base href="../">\n  <script src="i18n/%s.js?v=%s"></script>\n  <script src="i18n/idioma.js?v=2"></script>' % (idioma, VERSIO_DIC[idioma]), nou, count=1)
        nou = posa_blocs(nou, pag, idioma)
        nou = '<!-- Pàgina generada automàticament per scripts/idiomes.py a partir de ../%s. No l\'editis a mà. -->\n' % pag + nou
        open(os.path.join(ARREL, idioma, pag), 'w', encoding='utf-8').write(nou)
    falten[idioma] = tr.falten


def dic_navegador(idioma, dic):
    """Només els textos curts sense etiquetes: són els que poden sortir dels scripts."""
    d = {k: v for k, v in dic.items() if v and '<' not in k and len(k) < 400}
    js = '/* Generat per scripts/idiomes.py a partir de i18n/%s.json */\nwindow.I18N=%s;\n' % (idioma, json.dumps({'idioma': idioma, 't': d}, ensure_ascii=False, separators=(',', ':')))
    open(os.path.join(ARREL, 'i18n', idioma + '.js'), 'w', encoding='utf-8').write(js)
    return hashlib.md5(js.encode()).hexdigest()[:8]


def sitemap():
    p = os.path.join(ARREL, 'sitemap.xml')
    src = open(p, encoding='utf-8').read()
    urls = re.findall(r'<url>.*?</url>', src, re.S)
    nous = []
    for u in urls:
        loc = re.search(r'<loc>(.*?)</loc>', u).group(1)
        if any(loc.startswith(URL + i + '/') for i in IDIOMES):
            continue
        pag = loc[len(URL):] or 'index.html'
        resta = re.sub(r'<loc>.*?</loc>|<xhtml:link[^>]*/>', '', u)
        resta = re.sub(r'^<url>\s*|\s*</url>$', '', resta.strip()).strip()
        alt = ''.join('<xhtml:link rel="alternate" hreflang="%s" href="%s"/>' % (i, url_pagina(pag, i)) for i in ['ca'] + list(IDIOMES))
        for idi in ['ca'] + list(IDIOMES):
            nous.append('  <url><loc>%s</loc>%s%s</url>' % (url_pagina(pag, idi), resta, alt))
    out = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
           + '\n'.join(nous) + '\n</urlset>\n')
    open(p, 'w', encoding='utf-8').write(out)


VERSIO_DIC = {}

if __name__ == '__main__':
    falten = {}
    dics = {}
    for idi in IDIOMES:
        f = os.path.join(ARREL, 'i18n', idi + '.json')
        dics[idi] = json.load(open(f, encoding='utf-8')) if os.path.exists(f) else {}
        VERSIO_DIC[idi] = dic_navegador(idi, dics[idi])
    for idi in IDIOMES:
        genera(idi, dics[idi], falten)
    for pag in pagines():
        p = os.path.join(ARREL, pag)
        src = open(p, encoding='utf-8').read()
        nou = posa_blocs(src, pag, 'ca')
        if nou != src:
            open(p, 'w', encoding='utf-8').write(nou)
    sitemap()
    for idi in IDIOMES:
        print('%s: %d textos sense traduir' % (idi, len(falten[idi])))
    if '--falten' in sys.argv:
        json.dump(falten, open(os.path.join(ARREL, 'i18n', 'falten.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
