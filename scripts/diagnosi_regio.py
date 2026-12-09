"""Diagnosi de la detecció de neu d'un dia en una regió petita (només escriu al registre).
Ús: python scripts/diagnosi_regio.py AAAA-MM-DD oest,sud,est,nord
Mostra què passa amb els píxels de muntanya que no surten com a neu: núvol, ombra, bosc, NDSI, etc.,
i escriu enllaços a miniatures (color real, classificació) per veure-les."""
import sys
import ee
from actualitza_neu import (inicia_ee, capes, col_s2, cs_de, clar_de, es_neu, clapes_neu, no_vist, MDE)

data = sys.argv[1] if len(sys.argv) > 1 else '2026-12-07'
caixa = [float(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '1.58,42.40,1.92,42.55').split(',')]
inicia_ee()
c = capes()
regio = ee.Geometry.Rectangle(caixa, 'EPSG:4326', False)
d0 = ee.Date(data)
col = col_s2(regio, d0, d0.advance(1, 'day'))
print('Imatges:', col.aggregate_array('system:index').getInfo())
print('Sol (zenit, azimut):', col.aggregate_array('MEAN_SOLAR_ZENITH_ANGLE').getInfo(),
      col.aggregate_array('MEAN_SOLAR_AZIMUTH_ANGLE').getInfo())

dem = ee.Image(MDE).select(0).rename('cota')
zen = ee.Number(col.aggregate_mean('MEAN_SOLAR_ZENITH_ANGLE'))
azi = ee.Number(col.aggregate_mean('MEAN_SOLAR_AZIMUTH_ANGLE'))
ombrejat = ee.Terrain.hillshade(dem, azi, ee.Number(90).subtract(zen)).rename('llum')   # 0 = ombra pròpia
pendent = ee.Terrain.slope(dem).rename('pendent')

bandes = ['B2', 'B3', 'B4', 'B8', 'B11']
cru = col.map(lambda img: img.select(bandes).divide(10000).addBands(cs_de(img))
              .addBands(clar_de(img).rename('clar').toByte())).mosaic()
neta = col.map(lambda img: img.select(bandes).divide(10000).updateMask(clar_de(img))).mosaic()
neu = es_neu(neta, c).unmask(0).rename('neu')
clapes = clapes_neu(neta, c).unmask(0).rename('clapa')
dubte = no_vist(col).unmask(0).rename('dubte')
ndsi = cru.normalizedDifference(['B3', 'B11']).rename('ndsi')
pila = (cru.addBands([ndsi, neu, clapes, dubte, c['bosc'], c['aigua'], dem, ombrejat, pendent])
        .updateMask(dem.gte(1700)).clip(regio))
ESC = 20


def compta(img, nom):
    r = img.select('B3').reduceRegion(ee.Reducer.count(), regio, ESC, maxPixels=1e10, tileScale=4).getInfo()
    print('%-55s %s' % (nom, r.get('B3')))


print('\n--- Píxels per sobre de 1700 m (20 m) ---')
compta(pila, 'Total:')
compta(pila.updateMask(pila.select('neu')), 'Neu:')
compta(pila.updateMask(pila.select('clapa')), 'Clapes (només mapa):')
compta(pila.updateMask(pila.select('dubte')), 'Núvol / no vist:')
res = pila.updateMask(pila.select('neu').Not().And(pila.select('clapa').Not()).And(pila.select('dubte').Not()))
compta(res, 'Clar i SENSE neu:')
compta(res.updateMask(res.select('clar').eq(0)), '  ... tapat per Cloud Score+ en alguna imatge:')
compta(res.updateMask(res.select('bosc')), '  ... en bosc:')
compta(res.updateMask(res.select('llum').lt(60)), '  ... a l\'ombra (llum < 60):')

hist = {'ndsi': [-1, 0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 1.01],
        'B3': [0, 0.03, 0.04, 0.06, 0.1, 0.15, 0.2, 0.3, 0.5, 2],
        'B4': [0, 0.03, 0.06, 0.1, 0.2, 0.3, 2],
        'B8': [0, 0.04, 0.08, 0.11, 0.2, 0.4, 2],
        'B11': [0, 0.006, 0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 2],
        'cs_cdf': [0, 0.3, 0.5, 0.6, 0.7, 0.8, 1.01],
        'llum': [0, 20, 60, 100, 150, 256],
        'cota': [1700, 1900, 2100, 2300, 2500, 3200]}


def histograma(img, titol):
    print('\n--- Histogrames: %s ---' % titol)
    for b, lims in hist.items():
        grups = ee.Image(0).rename('g')
        for k, (a, z) in enumerate(zip(lims[:-1], lims[1:])):
            grups = grups.where(img.select(b).gte(a).And(img.select(b).lt(z)), k + 1)
        r = (ee.Image(1).rename('n').addBands(grups).updateMask(img.select('B3').mask())
             .reduceRegion(ee.Reducer.count().group(1, 'g'), regio, ESC, maxPixels=1e10, tileScale=4).getInfo())
        compt = {g['g']: g['count'] for g in r.get('groups', [])}
        print('%-6s' % b, ' | '.join('%s-%s: %s' % (a, z, compt.get(k + 1, 0)) for k, (a, z) in enumerate(zip(lims[:-1], lims[1:]))))


histograma(res, 'clar i sense neu')
histograma(pila.updateMask(pila.select('neu')), 'neu')


def mostra(img, titol, n):
    print('\n--- Mostra: %s ---' % titol)
    fc = img.sample(region=regio, scale=ESC, numPixels=20000, seed=3, geometries=True, tileScale=4).limit(n).getInfo()
    for f in fc['features']:
        p = f['properties']
        print('%.4f %.4f' % tuple(f['geometry']['coordinates']),
              ' '.join('%s=%.3f' % (k, p[k]) for k in ['B3', 'B4', 'B8', 'B11', 'ndsi', 'cs_cdf'] if k in p),
              'cota=%d llum=%d pend=%d bosc=%s clar=%s' % (p.get('cota', 0), p.get('llum', 0), p.get('pendent', 0),
                                                         p.get('bosc'), p.get('clar')))


mostra(res, 'clar i sense neu', 60)
mostra(res.updateMask(res.select('ndsi').gte(0.3)), 'clar, sense neu i NDSI >= 0,3', 40)
mostra(res.updateMask(res.select('B3').gte(0.2)), 'clar, sense neu i verd brillant (B3 >= 0,2)', 30)

# Miniatures per mirar-les
rgb = col.select(['B4', 'B3', 'B2']).mosaic().visualize(min=0, max=3500, gamma=1.3)
fals = col.select(['B11', 'B8', 'B3']).mosaic().visualize(min=0, max=4000)
classe = (ee.Image(0).where(pila.select('clapa'), 2).where(pila.select('neu'), 1).where(pila.select('dubte'), 3)
          .where(res.select('B3').mask(), 4).updateMask(dem.gte(1700)))
cls = classe.visualize(min=0, max=4, palette=['000000', '1d4ed8', '93c5fd', 'facc15', 'ef4444'])
for nom, im in [('rgb', rgb), ('fals_color_B11_B8_B3', fals), ('classes_blau_neu_vermell_sense', cls),
                ('ndsi', ndsi.clip(regio).visualize(min=-0.2, max=1, palette=['8c510a', 'f6e8c3', 'c7eae5', '01665e'])),
                ('cs_cdf', cru.select('cs_cdf').visualize(min=0, max=1)), ('llum', ombrejat.visualize(min=0, max=255))]:
    print('MINIATURA %s %s' % (nom, im.getThumbURL({'region': regio, 'dimensions': 1400, 'format': 'png'})))
