# Mobili originali dei produttori — importazione del 30 novembre 2026

Sono stati scaricati e convertiti **due modelli originali Muuto** dai file CAD pubblici del produttore. Non sono modelli ricostruiti da una fotografia e non vengono qualificati CC0.

## Autorizzazione dichiarata e accesso

L’utente ha dichiarato in chat «Ho autorizzazioni dei produttori» per l’incorporazione dei modelli nel gestionale. La provenienza registra tale dichiarazione aziendale; non è stato fornito né inventato un documento di licenza. Restano indicati il produttore, il designer, i termini originali e la fonte dei file. I [termini Muuto](https://www.muuto.com/terms--agreements/) non vengono presentati come una licenza pubblica di redistribuzione.

Il [download center ufficiale Muuto](https://download.muuto.com/digitalshowroom/) è collegato dalle pagine prodotto. La ricerca anonima usata dal sito restituisce per i due archivi `published=1`, `protected=0`, `downloadblocked=0`; il download non ha richiesto registrazione, acquisti o autenticazione. Non sono stati creati account o accettati nuovi contratti.

## Due modelli convertiti e verificati

| ID | Originale / designer | Misure nominali L×P×H | Ingombro del CAD L×P×H | Triangoli | Materiali | Orientamento |
|---|---|---|---|---:|---:|---|
| `muuto-fiber-chair` | Fiber Side Chair Tube Base / Iskos-Berlin | 51×53×77 cm | 50,46×52,51×75,84 cm | 8.504 | 2 | Y alto, fronte +Z; schienale −Z |
| `muuto-midst-table` | Midst Table Ø120 / TAF Studio | 120×120×73,5 cm | 120×120×73,14 cm | 24.584 | 2 | Y alto, simmetria radiale |

Le misure nominali derivano dalle [specifiche Fiber](https://www.muuto.com/product/Fiber-Side-Chair-Tube-Base) e dalle [specifiche Midst](https://www.muuto.com/product/Midst-Table--MITAB120R/MITAB120R0203/?configure=true). I piccoli scarti del CAD sono conservati nella provenienza: il file è convertito da millimetri a metri senza correzioni geometriche arbitrarie, poi il loader esistente lo adatta alle misure scelte in catalogo.

Fonti originali:

- [Fiber-Side-Tube-3D.zip](https://assets.presscloud.com/file/32/321739749699899/Fiber-Side-Tube-3D.zip), SHA-256 `8255a840f108db7eb8705fa27f60c81c5d88e37c042250dd50c8b9ff710242bb`.
- [Midst-Table-3D.zip](https://assets.presscloud.com/file/57/579705961241518/Midst-Table-3D.zip), SHA-256 `cc28cb282a57cf5cf07b3905b52e9df98f378dc81215dbd7a04161852c2fa80c`.

È stata scelta Fiber senza rivestimento, scocca e telaio neri; per Midst il piano è in rovere oliato scuro con base nera. Le mappe colore sono quelle contenute negli archivi ufficiali. Gli archivi contengono anche altre varianti, che non vengono dichiarate importate solo perché presenti nello ZIP.

## Riparazioni e limiti materiali

I riferimenti MTL non corrispondenti ai nomi effettivi sono corretti esclusivamente nella copia di conversione. Il file originale e il suo hash restano conservati. Le mesh originali non sono sostituite con primitive o con disegni approssimati.

Il materiale Fiber è distinto fra scocca e base tubolare per la risposta della finitura. Per Midst si conservano piano e base. La conversione Phong → PBR usa rugosità costanti calibrate per le finiture, metallizzazione zero per la superficie verniciata e texture colore originali.

**Gli archivi non contengono mappe di rilievo e rugosità misurate.** Le mappe ausiliarie sono quindi neutre: normale `(128,128,255)` e ORM `(255,255,0)`, con AO=1, fattore rugosità=1 e metallo=0. La rugosità effettiva resta nel materiale; non si inventano dettagli fisici del produttore.

I materiali GLB espongono `extras.trama=catalogo-<id>-0/1`; i canali esterni hanno i nomi usati dal loader esistente. UV e immagini sono presenti anche nel GLB autonomo. Le anteprime JPEG sono render delle mesh effettivamente convertite.

## Verifiche eseguite

- Importazione OBJ e conversione GLB con Blender 4.5.3 LTS.
- Controllo manuale delle viste fronte, retro, alto e prospettiva: seduta orientata verso +Z, silhouette e parti coerenti; nessun pezzo flottante osservato.
- Appoggio a terra: errore massimo circa `2,1×10⁻⁸ m` dopo reimportazione GLB.
- Reimportazione dei GLB finali in Blender: 8.504 e 24.584 triangoli invariati, coordinate finite, UV presenti, nessuna texture mancante.
- Controllo struttura glTF 2.0: buffer e immagini incorporati, due nomi `trama` corretti per modello.

Gli script dedicati sono `scripts/planimetrie/converti-modelli-muuto.py` (Blender) e `scripts/planimetrie/prepara-mappe-muuto.py` (Pillow). Gli input si estraggono da ZIP verificati in `.tmp/modelli-produttori/mobili/muuto-fiber` e `muuto-midst`. Il convertitore verifica l’hash degli archivi; se cambia richiede una nuova verifica. Lo staging di output è `.tmp/modelli-produttori/mobili/output`; l’agente del catalogo integra i file nel percorso del loader `public/planimetrie/modelli` e i canali in `public/planimetrie/pbr`.

## Poliform rimandati su richiesta dell’utente

[Saint-Germain](https://www.poliform.it/it/prodotti/saint-germain/), [Westside](https://www.poliform.it/it/prodotti/westside-tavolini/) e [Symphony](https://www.poliform.it/en/products/symphony/?action=download) dichiarano file FBX ma l’interfaccia pubblica mostra lucchetto, `canDownload=false`, `isAuthenticated=false` e «I file sono disponibili per i professionisti». Nessuna loro mesh è stata scaricata né sostituita con un modello di altro marchio.

L’utente ha scelto «Completa quelli accessibili, gli altri dopo». Questi tre restano in attesa di file originali forniti o accesso professionista abilitato dal produttore; il problema di accesso è distinto dall’autorizzazione d’uso già dichiarata.
