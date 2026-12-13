# Collaudo locale: Preventivi, Silvio AI e build — 2 dicembre 2026

## Esito e perimetro

**Build locale riuscita, 2.767/2.767 test passati, lint senza errori o avvisi sui 198 file controllati e sul modulo condiviso AI verificato separatamente.** Passati anche 81 controlli PostgreSQL nativi e il controllo TypeScript della configurazione Node.

Lavoro locale sul branch `codex/collaudo-preventivi-locale-20261201`, base `ec5d8e1c08263963929b55416d16a1677efd1738`. Nessun push, deploy, server di preview, pubblicazione o migrazione remota. L’interfaccia resta disponibile su localhost per Demo Azienda 2.

## Spazi e navigazione

Eliminato il doppio padding del contenitore del preventivo: 24 px aggiuntivi su desktop. Gap esterno ridotto da 16 a 8 px e spazio sopra la navigazione da 16 a 8 px. Il computo occupa l’altezza disponibile e i pulsanti restano in fondo: verifica browser a 1.585 × 955 px, bordo inferiore main a 922 e navigazione a 898, quindi 24 px di margine.

La bozza 23 mostra le due lavorazioni, quantità 6 e 19,32 e stato **Salvato**. Aprendo i dettagli, lo scorrimento cresce a 1.502 px su 858 visibili e Avanti resta raggiungibile. Verificato anche il breakpoint mobile a 390 × 844: nessun overflow orizzontale, righe e navigazione raggiungibili. Ripristinata la dimensione desktop prima della consegna.

«Da completare» è un pulsante compatto accanto a Lavorazioni, con dettagli su richiesta. Nel generico il focus del prezzo reale è stato verificato nel browser; negli otto verticali apre il capitolo corretto e punta il dato richiesto, conservando la successiva chiusura manuale. I costi restano nascosti senza permesso. Conservato il fieldset reale e la sua disabilitazione: nessun `display: contents` nel risultato finale.

## Build locale riproducibile

```sh
npm run build:local:setup
npm run build:local
```

Il setup installa soltanto il compilatore isolato in `tools/local-build`, con manifest e lock dedicati, versione esatta `rolldown-vite@7.3.1` e script d’installazione disabilitati. Non sostituisce le dipendenze Vite di sviluppo o CI. L’output predefinito è `work/local-build-dist`; sono supportati `--mode`, `--outDir`, `--emptyOutDir` e `--no-emptyOutDir`.

Comando finale eseguito dopo il setup reale:

```sh
npm run build:local -- --outDir work/preventivi-simulazioni-20261202/build-finale --emptyOutDir
```

**Exit 0 in 247,79 secondi.** Elaborati 11.414 moduli, generati bundle, CSS critico e PWA. Audit indipendente: 23 riferimenti precache e 10 asset HTML presenti, service worker e relativi import presenti, nessuna traccia dell’adattatore QA nei JavaScript. L’HTML non è nel precache della configurazione corrente, quindi non presenta una revisione incoerente con Beasties. La verifica browser usa il server di sviluppo locale; l’output generato è stato controllato staticamente e con le fixture, senza avviare un server di preview.

Il runner riprende la configurazione reale, mantiene esbuild per minificazione JS e CSS e conserva la rimozione di debugger/log e gli effetti collaterali degli argomenti. Toglie dalla sola copia locale l’opzione Rollup non supportata `maxParallelFileOps`. Beasties ora usa root e `outDir` risolti invece di scrivere sempre in `dist`. Il valore predefinito `dist` del percorso esistente resta valido.

La compatibilità del ponte Vite 7/Rolldown e la necessità di una versione fissata sono documentate nelle [istruzioni ufficiali Vite 7](https://v7.vite.dev/guide/rolldown). Il pacchetto è uno strumento di transizione verso Vite 8, come indicato dalla [guida di migrazione](https://vite.dev/guide/migration); qui è confinato al comando locale. Non è stato effettuato un aggiornamento generale del progetto a Vite 8.

### Memoria: cosa dimostra il risultato

I tentativi Node a 4 GB hanno esaurito l’heap. Quelli diagnostici a 5/6 GB, anche con GC preventiva, sono stati interrotti per paging prolungato: non sono build riuscite. La prova completa con Bun ha usato più memoria ed è stata scartata. Nessun comando Bun sperimentale resta nel package principale.

La soluzione consegnata rende la compilazione **completabile su questo computer**, usando il motore nativo isolato. Non dimostra che l’app intera richieda soltanto 1,47 GB: il massimo RSS della prova finale è 1.472.266.240 byte, una misura residente. Una precedente prova diretta del compilatore, anch’essa riuscita in 247,44 s, ha registrato anche un distinto «peak memory footprint» macOS di 10.575.310.896 byte. Il limite Node di 3.072 MB riguarda soltanto l’heap JavaScript, non la memoria nativa Rust o tutta la macchina. La misura «peak memory footprint» del lancio finale tramite npm riguarda il processo npm e non è confrontabile con quella del compilatore diretto. Non viene quindi usata per dichiarare un calo della memoria totale. La compilazione resta un’attività impegnativa per questo Mac.

Il vecchio comando completo `npm run build`, con prerender browser e ulteriori fasi, non è stato eseguito in questo incarico. Il successo attesta il nuovo comando locale di compilazione Vite/PWA. Resta un avviso non bloccante sull’import statico e dinamico di Sentry.

## Equivalenza delle librerie e dipendenze

- Import nominativi Lucide/date-fns diretti agli stessi export installati: SVG, alias, factory, locale e sourcemap verificati. Fixture **2.087 → 30 moduli**; non è una percentuale stimata per tutta l’app.
- Worker POS, pdfmake, font, ExcelJS e PDF.js precompilati come asset locali con hash, senza CDN. PDF POS worker/fallback identici, 92.459 byte, font Roboto originale. Verificati protocollo, versione layout e base URL sotto-path.
- Excel: export default/namespace/Workbook/enum equivalenti, XLSX letto in entrambe le direzioni, zero distinto dai dati mancanti. Le formule mantengono il comportamento della libreria originale. PDF.js legacy 6.3.289: testo estratto da PDF sintetico e `GlobalWorkerOptions` condiviso fra alias. Fixture RSS **561 → 209 MB**, heap **286 → 58 MB**: sono misure della fixture, non dell’app completa.
- Il lettore delle pagine PDF usa l’helper asincrono già presente, mantenendo worker, wasm, cleanup e API. Gli asset creati nelle prove Node/Bun sono risultati identici byte per byte; questo confronto non ha reso positiva la build completa Bun, che è stata scartata.
- Ripristinato `@capacitor/file-viewer` 2.0.4 nella posizione corretta, sostituendo un collegamento temporaneo con la stessa versione verificata contro SHA-512 del lock. Nessun aggiornamento degli altri pacchetti runtime.

## Correzioni funzionali

Risolti i problemi di idratazione del builder e i relativi errori lint: modello predefinito senza sovrascrivere una scelta manuale, prefill filtrato per azienda e protetto da risposte tardive, righe e allegati conservati, snapshot aggiornati nel momento corretto.

Omaggio a zero consentito soltanto dal mandato umano pertinente, senza usare lo storico, un’ipotesi o una revoca come autorizzazione. Oggetto, ambiente, quantità e unità devono corrispondere; un prezzo manuale positivo è protetto. Sistemate le detrazioni a corpo e l’allineamento di importi, costi, margini e PDF: il credito conserva il segno meno e i costi privati non entrano nel documento cliente.

Il salvataggio riprende una bozza locale non vuota rimasta senza prima copia cloud, mentre una nuova bozza ancora vuota non viene creata automaticamente. La riprova reale della bozza 31 ha conservato 88,8 mq e raggiunto lo stato Salvato.

## Simulazioni reali con Silvio AI incorporato nel preventivo

Scenari completamente inventati, eseguiti dalla schermata richiesta su Demo Azienda 2 in localhost, con autenticazione esistente e servizio AI reale configurato. Scritture dei preventivi dirette al PostgreSQL locale isolato, non al database aziendale remoto. I prezzi seguenti sono dati di test, non prezzi di mercato consigliati.

| Tipologia | Riscontro |
| --- | --- |
| Cappotto | 12 × 8 meno quattro finestre 1,20 × 1,50 = **88,80 mq**; niente ponteggio automatico; prezzo mancante conservato. |
| Copertura | Due falde già misurate 8 × 5 = **80 mq**, gronda separata **16 m**; nessun ulteriore coefficiente di pendenza. |
| Tinteggiatura | Pareti di due stanze, aperture detratte: **79,44 mq**; soffitti esclusi. |
| Terrazzo | **24 mq** per impermeabilizzazione e **24 mq** per posa, due righe; nessun risvolto non misurato aggiunto. |
| Cartongesso | 6 × 2,80 meno porta 0,90 × 2,10 = **14,91 mq**; nessun raddoppio per le due facce. |
| Infissi | Tre finestre a 400 €/pz e due porte a 650 €/pz: **2.500 € imponibile**; unità a pezzo conservate. |
| Elettrico | 12 prese × 30 €, 8 interruttori × 20 €, 6 punti luce × 45 €: **790 € imponibile**, senza altre voci. |
| Riscaldamento | **9.500 € a corpo**; gli 85 mq descrittivi non moltiplicano l’importo. |
| Scavo | 8 × 0,60 × 0,80 = **3,84 mc**; reinterro e smaltimento esclusi. |
| Massetto e omaggio | Massetto **64 mq**, volume teorico **3,84 mc** solo come base; prezzo mancante. Posa **64 mq**, prezzo **0**, trattamento omaggio. |

Le dieci tipologie sono state revisionate e salvate in locale. Sono disponibili i riscontri dei payload PostgreSQL nei file `work/preventivi-simulazioni-20261202/*-pg.json`, insieme a scenari e risultati.

Sono state inviate **15 richieste al servizio AI**: comprendono le dieci prove iniziali, le riprove dell’omaggio e una prova negativa con omaggio non autorizzato. La prima prova omaggio ha trovato una discrepanza fra testo e prezzo della riga, poi corretta. Due richieste successive hanno ricevuto `AI_RESPONSE_INVALID`: sono state rifiutate lasciando intatta la bozza, senza tentativi automatici. La causa interna di questi due rifiuti non è stata dimostrata; non vengono nascosti o classificati come successi. L’ultima riprova reale, bozza 44, è riuscita: tabella, revisione e database mostrano massetto senza prezzo e posa a zero come omaggio. La prova negativa 41 conserva invece il prezzo mancante.

Le richieste AI usano il servizio remoto e possono generare utilizzo, addebiti e cronologia del provider: il codice e i preventivi di prova restano locali. Non è stato verificato indipendentemente l’identificativo grezzo del modello; l’etichetta dell’interfaccia non viene spacciata per una ricevuta del provider.

## Controlli finali ed evidenze

- **2.767/2.767 test**, nessun fallimento o test pendente, suite consolidata con un solo worker e rete esterna bloccata. Include le regressioni AI, i 16 casi dei verticali e i controlli del tooling.
- **Lint 198 file: 0 errori, 0 avvisi**. Regole equivalenti estese anche a `.mts`/`.mjs` con ambiente Node; il modulo condiviso `quoteHumanGift.ts`, normalmente escluso, verificato separatamente senza errori o avvisi. Non è una dichiarazione sul lint di ogni file storico dell’ERP.
- **TypeScript mirato su 184 sorgenti/test: exit 0**; **`tsconfig.node.json`: exit 0**, corretti sette errori osservati nella configurazione, con tipi precisi per i moduli JS, librerie DOM per callback browser, annotazione Buffer e condizioni plugin booleane. Passato anche il controllo mirato dei helper build.
- **81/81 controlli PostgreSQL nativi**, ripetuti dopo l’ultima pulizia lint della fixture: RLS, isolamento aziende, permessi, rollback, copie, revisioni e concorrenza. Auth/RBAC e schema circostante sono fixture sintetiche: non è il replay di tutte le migrazioni ERP. Lo script PostgreSQL non si collega al database di produzione.
- Revisione indipendente del focus, dei calcoli, delle guardie AI, del tooling isolato e dell’output finale positiva. Renderer rigenerati, immagini e warehouse verificati. `git diff --check` superato.

Evidenze in `work/preventivi-simulazioni-20261202`: `test-consegna-completa.json`, `lint-consegna-completa.json`, `lint-shared-consegna.json`, `postgres-consegna-finale.json`, `scenari.json`, `tentativi-ai.json`, `tentativi-build.json` e `sorgenti-congelati.json`. Log build finale: `/tmp/eic-build-locale-consegna.log`. I tentativi interrotti e i rifiuti del servizio AI sono conservati come tali.

## Storico dell’AI

Riutilizzare i vecchi preventivi richiede recuperare esempi pertinenti con fonte e data e distinguere preferenze aziendali da decisioni da confermare. Non significa riaddestrare automaticamente il modello a ogni correzione. Non viene introdotto un addestramento automatico dell’intero archivio: un omaggio presente nello storico non autorizza un nuovo omaggio.
