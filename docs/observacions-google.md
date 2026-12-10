# Observacions de camp: posar en marxa el formulari de Google

Uns 10 minuts, un sol cop. Cal un compte de Google.

1. **Crea el formulari.** Ves a <https://script.google.com>, *Projecte nou*, esborra el que hi hagi i enganxa-hi tot el fitxer `docs/observacions-formulari.gs`. Desa. A dalt, tria la funció `creaFormulari` i prem **Executa**. La primera vegada Google demana permisos: *Revisa els permisos* → el teu compte → *Configuració avançada* → *Ves a (projecte)* → *Permet*. Al registre d'execució surt l'enllaç per editar el formulari.
2. **Afegeix la foto.** Obre aquest enllaç i afegeix una pregunta **Foto** de tipus *Pujada de fitxers*: només imatges, 1 fitxer, 10 MB. Deixa-la opcional. (Google la crea a mà: no es pot fer amb el script.)
3. **Prepara el full.** Torna al script, tria `preparaFull` i prem **Executa**. Crea el full *Observacions de neu (respostes)* amb la columna groga **Aprovada** i la pestanya **Publiques**. Al registre surt un **enllaç per al web** que comença per `https://docs.google.com/forms/...&entry.`: copia'l.
4. **Publica la pestanya Publiques.** Al full: *Fitxer → Comparteix → Publica al web* → tria la pestanya **Publiques** i el format **Valors separats per comes (.csv)** → *Publica*. Copia l'enllaç que surt.
5. **Comparteix la carpeta de fotos.** A Google Drive hi ha una carpeta nova del formulari (… *(File responses)*). Botó dret → *Comparteix* → *Accés general: Qualsevol persona amb l'enllaç* (lector). Així el web pot baixar les fotos aprovades. Ningú pot veure la llista de fitxers sense l'enllaç.
6. **Envia els dos enllaços** (punts 3 i 4) i s'afegeixen a `dades/observacions-config.json`.

## Moderar

Cada observació nova arriba com una fila a la pestanya *Respostes*. Si és correcta, marca la casella **Aprovada**. En menys de 2 hores surt al web (workflow *Observacions de camp*; també es pot llançar a mà des d'Actions). Per treure-la, desmarca la casella: la següent execució l'esborra del web i en treu la foto.

No aprovis fotos on es vegin cares de gent identificable o matrícules, ni comentaris amb dades personals.

## Com funciona

- `camp.js`: secció *Observacions de camp* a `muntanya.html#camp`, línia a la fitxa del lloc i capa al mapa de la portada. L'enllaç al formulari porta ja la latitud, la longitud, el lloc i, si es toca el mapa o es fa servir el GPS, l'altitud del relleu.
- `scripts/observacions.py` (workflow `observacions.yml`, cada 2 hores): llegeix el CSV publicat, comprova coordenades i cota, baixa les fotos, les redueix (1000 i 320 px, WebP, sense EXIF) i escriu `dades/observacions.json`.
