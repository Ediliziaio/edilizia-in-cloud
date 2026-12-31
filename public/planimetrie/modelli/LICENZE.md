# Modelli e materiali 3D

## Arredi Poly Haven

Modelli e mappe con licenza [CC0 1.0 Universal](https://polyhaven.com/license). Le mesh sono distribuite in GLB e le mappe di colore, rilievo e rugosità sono ottimizzate per la visualizzazione.

| File | Opera e autore |
| --- | --- |
| `tavolo-massello.glb` | [Wooden Table 02 · Serhii Khromov](https://polyhaven.com/a/wooden_table_02) |
| `sedia-pelle.glb` | [Dining Chair 02 · James Ray Cock](https://polyhaven.com/a/dining_chair_02) |
| `tavolino-intarsio.glb` | [Modern Coffee Table 01 · Amin](https://polyhaven.com/a/modern_coffee_table_01) |
| `poltrona-scocca.glb` | [Modern Arm Chair 01 · Vibrant Nordic](https://polyhaven.com/a/modern_arm_chair_01) |
| `divano-classico.glb` | [Sofa 02 · Kirill Sannikov](https://polyhaven.com/a/sofa_02) |
| `pianta-haworthia.glb` | [Potted Plant 04 · James Ray Cock](https://polyhaven.com/a/potted_plant_04) |
| `poltrona-lounge.glb` | [Mid Century Lounge Chair · Kuutti Siitonen](https://polyhaven.com/a/mid_century_lounge_chair) |
| `divano-salotto.glb` | [Sofa 03 · Fran Calvente](https://polyhaven.com/a/sofa_03) |
| `tavolino-spalla.glb` | [Side Table 01 · James Ray Cock](https://polyhaven.com/a/side_table_01) |
| `credenza-moderna.glb` | [Modern Wooden Cabinet · Patrik Pangerl](https://polyhaven.com/a/modern_wooden_cabinet) |
| `tavolino-circolare.glb` | [Coffee Table Round 01 · Ulan Cabanilla](https://polyhaven.com/a/coffee_table_round_01) |
| `tavolo-tondo-legno.glb` | [Round Wooden Table 02 · Ulan Cabanilla](https://polyhaven.com/a/round_wooden_table_02) |
| `scrivania-ufficio.glb` | [Metal Office Desk · Ulan Cabanilla](https://polyhaven.com/a/metal_office_desk) |
| `sgabello-pieghevole.glb` | [Folding Wooden Stool · Ulan Cabanilla](https://polyhaven.com/a/folding_wooden_stool) |
| `comodino-classico.glb` | [Classic Nightstand 01 · Kirill Sannikov](https://polyhaven.com/a/ClassicNightstand_01) |
| `pouf-ottomana.glb` | [Ottoman 01 · Caspian Fortune](https://polyhaven.com/a/Ottoman_01) |

Per questi dieci modelli le mesh sono state compresse con Meshopt, le mappe PBR ridotte a 512 px e i contorni in pianta proiettati dalle geometrie.

L’impiallacciatura usa [Oak Veneer 01 di Jenelle van Heerden](https://polyhaven.com/a/oak_veneer_01). Il panorama del render locale usa [Kloofendal 48d Partly Cloudy di Greg Zaal](https://polyhaven.com/a/kloofendal_48d_partly_cloudy), in EXR 2K. Anche queste risorse sono CC0.

I modelli parametrici usano come riferimenti dimensionali le schede [Bosch](https://media3.bosch-home.com/Documents/specsheet/en-GB/KGN39VL35G.pdf) per il frigorifero da 60 × 66 × 203 cm e [LG](https://www.lg.com/uk/tvs-soundbars/oled-evo/oled55c43la/) per lo schermo da 55″. Per i dettagli di porte e scorrevoli sono state consultate [ECLISSE](https://www.eclisse.it/download/syntesis-collection/syntesis-line-scorrevole/) e [Schüco](https://www.schueco.com/uk/fabricators/products/sliding-systems/panorama-design/sliding-and-lift-sliding-systems-/ase-60).

## Auto

Modelli generici con licenza [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).

- `auto-compatta.glb` proviene dal [Three-door hatchback di 3DAssets.dev](https://3dassets.dev/assets/car-park-and-road-vehicle-fleet-three-door-hatchback-87fedf50), versione 1.
- `auto-berlina.glb` proviene dal [Four-door saloon di 3DAssets.dev](https://3dassets.dev/assets/car-park-and-road-vehicle-fleet-saloon-ad831b1f), versione 1.
- `auto-suv.glb` proviene dal [Mid-Size SUV di tevy](https://tevy.dev/models/suv), versione 1 LOD0. Le mappe KTX sono state rimosse per usare i materiali geometrici condivisi dal visore ed export GLB.

- `auto-station_wagon_tevy.glb` deriva da [Family Estate Car di tevy](https://tevy.dev/models/estate-car), v1 LOD0, CC0. SHA-256 del GLB originale `38be587aa4fdebbabefa0cf290c2ac4bae14bbf08b65940dde8baea1b27d1f9e`. La variante locale conserva le mesh, usa materiali senza mappe KTX e vetri semitrasparenti. Il disegno in pianta deriva dalla proiezione ortogonale della stessa geometria.

## Tesla Model 3 Highland

`auto-highland.glb` e `highland-*.png` derivano da “2024 Tesla Model 3” di [RBLXSupercars](https://sketchfab.com/RBLXSupercars), distribuito da [brandonleong28](https://sketchfab.com/brandonleong28) con licenza [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

[Fonte Sketchfab riportata nel GLB originale](https://sketchfab.com/3d-models/2024-tesla-model-3-fd22be415215453693d67e33aa7812d0). [Copia attribuita e verificata](https://github.com/erictfree/Carbon-Footprint-AI-Visualizer/blob/af4bef33ca371b24c1f043486f09a13571f4919b/models/tesla-model-3-2024/CREDITS.md).
SHA-256 originale `6ef6933d93ee0812d4049446a38e9b46273cab03b21be1e2ef1d502eccdb684b`.

Adattamenti di Edilizia in Cloud: compressione Meshopt, orientamento e scala, base colore in file separati, materiali e colorazione di vernice condivisi fra visore e Blender. Marca e modello identificano il veicolo rappresentato.

Il visore usa i veicoli in sosta, con la posa statica e le dimensioni memorizzate sulla planimetria.

## Piastrelle e resine disegnate dal codice

Le texture di gres (60×60, 30×60, 120×120), cotto 30×30, mosaico 5×5, piastrelle da parete 7,5×15 e resina
non sono file: le disegna `src/lib/planimetrie/tred/trameGenerate.ts` nel browser (colore, rilievo e
lucentezza). Sono opera di Edilizia in Cloud, senza materiale di terzi e senza licenze da rispettare.
Le foto mostrate accanto ai campioni nell'editor sono quelle già presenti in `public/render-references`.

## Kenney Furniture Kit

I file con prefisso `kenney-` provengono dal [Furniture Kit 2.0 di Kenney](https://kenney.nl/assets/furniture-kit), distribuito con [licenza CC0](https://creativecommons.org/publicdomain/zero/1.0/). I GLB conservano i materiali e le geometrie dell'archivio originale. Gli ingombri in centimetri sono impostazioni di progetto modificabili. Le proiezioni in pianta sono ricavate dagli stessi modelli.

Archivio di riferimento con SHA-256 `e67652d0932cee41683f74711c03d3e192a2af9979ef8e6b237711f5482d46b0`.

## Velluti contemporanei distribuiti da Khronos

- **Glam Velvet Sofa**, © 2021 Wayfair, LLC, opera di Eric Chadwick. La variante blu del divano è distribuita secondo la licenza Creative Commons Attribuzione 4.0 Internazionale. [Opera originale](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea/Models/GlamVelvetSofa) · [Licenza CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Sheen Chair**, © 2020 Wayfair, LLC, opera di Eric Chadwick. La poltrona propone il rivestimento originale Mango Velvet. [Opera originale](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea/Models/SheenChair) · [Licenza CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

Per la distribuzione web abbiamo conservato la geometria della variante principale, adattato le mappe del colore, della normale e della rugosità ai materiali del gestionale e rimosso le luci di scena incorporate. I contorni 2D e le miniature derivano dalle geometrie. Il GLB esportato include fonte, autore e licenza delle opere presenti.


## Modelli originali dei produttori — 30 novembre 2026

I seguenti file derivano dai CAD ufficiali dei produttori e **non sono CC0**:

- `muuto-fiber-chair`: Muuto Fiber Side Chair Tube Base, design Iskos-Berlin.
- `muuto-midst-table`: Muuto Midst Ø120, design TAF Studio.
- `kaldewei-oyo-duo`: Kaldewei Meisterstück OYO DUO 1050, design Stefan Diez.
- `bette-air`: BetteAir 7350, piatto e scarico; senza box, cristallo e rubinetteria.

L’utente ha dichiarato in chat il 30/11/2026 di possedere l’autorizzazione dei produttori per la distribuzione nel gestionale. Questa dichiarazione è registrata nei rispettivi `<id>.provenienza.json` insieme a fonte ufficiale, condizioni, SHA256, misure e adattamenti. Non è stata attribuita una licenza libera né inventato un documento di concessione. I crediti accompagnano anche le esportazioni GLB, OBJ e MTL.

Le texture colore Muuto sono originali; i canali neutri di normale e rugosità sono adattamenti tecnici esplicitati nella provenienza. I CAD Bette/Kaldewei non forniscono UV o texture: lo smalto bianco, il metallo e gli elementi di scarico sono materiali impostati per la visualizzazione, senza fotografie inventate.

Per `poltrona-scocca` è stata verificata separatamente la fonte Poly Haven/Vibrant Nordic e la licenza CC0. Il buffer geometrico originale è rimasto identico; la miniatura è un render locale originale della geometria, non un’immagine del sito Poly Haven. Il relativo manifest conserva hash del download ufficiale e mappe PBR.

## Tessuti degli interni

Campioni di ambientCG, [CC0 1.0](https://docs.ambientcg.com/license/). Per ciascuno sono state ridotte a 512 × 512 le mappe Color, NormalGL e Roughness del pacchetto 1K-JPG.

- `lino-*` da [Fabric 036](https://ambientcg.com/view?id=Fabric036)
- `boucle-*` da [Fabric 019](https://ambientcg.com/view?id=Fabric019)

## Panorama di contesto

`../prato.jpg` deriva dal JPG tonemapped di [Meadow 2](https://polyhaven.com/a/meadow_2), Poly Haven, [CC0](https://polyhaven.com/license). Ridotto a 2048 × 1024 per le viste WebGL. È un fondale illustrativo.

`../piazza.jpg` deriva dal JPG tonemapped di [Piazza Bologni](https://polyhaven.com/a/piazza_bologni), Poly Haven, [CC0](https://polyhaven.com/license). Ridotto a 2048 × 1024 per il contesto urbano illustrativo dei tour.
