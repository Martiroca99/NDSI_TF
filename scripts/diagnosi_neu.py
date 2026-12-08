"""Diagnosi de la detecció de neu d'un dia: per què hi ha píxels blancs i brillants que no surten com a neu.
Només escriu al registre (no desa res). Ús: python scripts/diagnosi_neu.py AAAA-MM-DD"""
import sys
import ee
from actualitza_neu import inicia_ee, capes, col_s2, cs_de, clar_de, es_neu, PAR

data = sys.argv[1] if len(sys.argv) > 1 else '2026-12-07'
inicia_ee()
c = capes()
d0 = ee.Date(data)
col = col_s2(c['geom'], d0, d0.advance(1, 'day'))
info = col.aggregate_array('system:index').getInfo()
print('Imatges del dia:', info)
print('Hores:', col.aggregate_array('system:time_start').map(lambda t: ee.Date(t).format('HH:mm')).getInfo())
print('Té cs_cdf:', col.map(lambda i: ee.Feature(None, {'cs': i.bandNames().contains('cs_cdf')})).aggregate_array('cs').getInfo())

bandes = ['B2', 'B3', 'B4', 'B8', 'B11']
cru = col.map(lambda img: img.select(bandes).divide(10000).addBands(cs_de(img))
              .addBands(clar_de(img).rename('clar').toByte())).mosaic()
neta = col.map(lambda img: img.select(bandes).divide(10000).updateMask(clar_de(img))).mosaic()
neu = es_neu(neta, c).unmask(0).rename('neu')
ndsi = cru.normalizedDifference(['B3', 'B11']).rename('ndsi')
blanc = cru.select('B3').gt(0.35).And(cru.select('B4').gt(0.3)).rename('blanc')
pila = cru.addBands(ndsi).addBands(neu).addBands(blanc).addBands(c['bosc']).updateMask(blanc).clip(c['geom'])

def recompte(img, nom):
    r = img.reduceRegion(ee.Reducer.count(), c['geom'], 20, maxPixels=1e10, tileScale=4).getInfo()
    print(nom, r.get('B3'))

recompte(pila, 'Píxels blancs (B3>0.35, B4>0.3):')
recompte(pila.updateMask(pila.select('neu')), '  ... detectats com a neu:')
fallen = pila.updateMask(pila.select('neu').Not())
recompte(fallen, '  ... NO detectats:')
recompte(fallen.updateMask(fallen.select('clar').eq(0)), '      d\'aquests, tapats per Cloud Score+ (no clars):')
for b, lims in [('ndsi', [-1, 0, 0.2, 0.3, 0.4, 0.5, 0.6, 1]), ('B11', [0, 0.1, 0.15, 0.2, 0.3, 0.5, 2]),
                ('B8', [0, 0.11, 0.3, 0.5, 2]), ('cs_cdf', [0, 0.3, 0.6, 0.8, 1.01])]:
    h = []
    for a, z in zip(lims[:-1], lims[1:]):
        m = fallen.select(b).gte(a).And(fallen.select(b).lt(z))
        n = fallen.select(b).updateMask(m).reduceRegion(ee.Reducer.count(), c['geom'], 20, maxPixels=1e10, tileScale=4).getInfo()
        h.append('%s-%s: %s' % (a, z, n.get(b)))
    print('Histograma %s (no detectats):' % b, ' | '.join(h))
mostra = fallen.sample(region=c['geom'], scale=20, numPixels=4000, seed=1, geometries=True).limit(25).getInfo()
for f in mostra['features']:
    p = f['properties']
    print('lon/lat %.4f %.4f' % tuple(f['geometry']['coordinates']),
          ' '.join('%s=%.3f' % (k, p[k]) for k in ['B2', 'B3', 'B4', 'B8', 'B11', 'ndsi', 'cs_cdf'] if k in p),
          'clar=%s bosc=%s' % (p.get('clar'), p.get('bosc')))
