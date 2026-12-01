# Edilizia Search Engine 3.0 — implementazione e collaudo locale

> Rapporto storico della prima fase. Le estensioni e il collaudo successivo sono descritti in [search-engine-3-estensioni-20261201.md](search-engine-3-estensioni-20261201.md). I conteggi e le limitazioni qui sotto si riferiscono alla prima fase.


Data: 1 dicembre 2026. Base: `a7fba5d1d`, branch `codex/ripresa-edilizia-20261201`.

## Esito e perimetro

**COLLAUDO CON RISERVE. Il progetto complessivo Search Engine 3.0 non è dichiarato concluso.** È implementato un nucleo locale per fatture ricevute, emesse native, emesse importate, note di credito, righe e riferimenti XML. Le estensioni P1–P3 rimangono fuori dal risultato verificato. Il feature flag non è attivo nella configurazione ordinaria.

L'incarico dell'utente autorizza lavoro locale, nessun push e prove su Demo Azienda 2. Sono state effettuate solo letture sul database collegato. SQL, trigger, indice, backfill, errori simulati e cancellazioni sono stati eseguiti esclusivamente in database PostgreSQL WASM effimeri locali. Nessun commit, push, merge, deploy, migrazione remota, OCR o chiamata AI del motore.

I due master prompt di coordinamento e collaudo sono documenti di supporto. Non ampliano il permesso di pubblicare o modificare la produzione. Sono stati usati quattro sotto-agenti: audit/backend, parser/normalizzazione, frontend e revisore indipendente. Modello ereditato dall'ambiente; i nomi Haiku/Sonnet indicati nel documento non erano disponibili. Metriche di token/costo dei singoli agenti non esposte.

## Architettura iniziale e mappa delle fonti

L'audit del repository è stato confrontato con colonne e policy effettive del database collegato, PostgreSQL 17.6.1.084. La verifica remota non è un collaudo delle nuove funzioni: queste non sono installate online.

| Entità | Fonte autorevole | Ricerca iniziale | Nuovo percorso locale |
| --- | --- | --- | --- |
| Fattura ricevuta e nota di credito | `fatture_ricevute` | Testata/note/commesse/OdA già caricati nel browser; nessuna ricerca nelle righe | Unità per campo, riga JSON e riga/riferimento XML |
| Documento emesso nativo | `documenti_fiscali` | Elenco paginato server; numero, cliente, note, date/importi limitati | Stesso motore per testata, righe e riferimenti strutturati |
| Fattura emessa importata | `invoices` + `invoice_lines` | Hub unificato, copertura limitata | Fonte distinta, righe originali e controllo RLS anche sulle righe |
| XML ricevuto multi-corpo | `xml_raw` + `indice_corpo` | Disponibile nel dettaglio | Parsing solo in indicizzazione del corpo corretto |
| PDF e testo OCR | Flussi esistenti, documenti/allegati | Copertura diversa per modulo | Non riletti; indicizzazione degli allegati ancora mancante |
| DDT/OdA/commesse | Relazioni e riferimenti originali | Collegamenti operativi esistenti | Riferimenti testuali ricercabili; nessun attraversamento automatico delle relazioni |

Demo Azienda 2 contava 1.039 ricevute, 812 documenti nativi e 733 fatture importate al momento della lettura (conteggi grezzi comprensivi del cestino). Il campione locale comprende **20 ricevute, 20 documenti nativi e 11 fatture importate attive**, 480 righe JSON ricevute, 41 righe native e 22 righe importate. Non rappresenta l'intero storico; non va presentato come indicizzazione online dell'azienda.

## Decisione architetturale

| Alternativa | Vantaggio | Limite rilevato | Decisione |
| --- | --- | --- | --- |
| A. Interrogare JSON/XML originali a ogni ricerca | Nessuna cache derivata | Parsing/normalizzazione ripetuti; difficile preservare il contesto e indicizzare | Scartata per il percorso ordinario |
| B. Un testo unico per fattura | Semplice da interrogare | Falso prodotto da termini distribuiti fra righe; provenienza persa | Scartata |
| C. Proiezione privata per campo/riga | Ricostruibile, contesto conservato, sorgenti fiscali immutate | Spazio e lavoro aggiuntivo sulle scritture; RLS da misurare | Adottata e misurata localmente |

Non sono stati introdotti microservizi esterni, motori vettoriali o nuovi provider. La proiezione conserva testo originale pertinente, token, fonte, identificativo documento e riga. I pochi valori XML derivati servono a filtri tecnici e monetari senza rilettura; non diventano dati contabili ufficiali. Totali, stati e valori già strutturati sono letti dalle fonti originali. Nessun dato di marginalità o `company_costs` viene copiato.

La prima variante con GIN sull'array di token ha evidenziato un limite: il predicato non viene spinto nell'indice sotto la RLS. Il benchmark precedente all'ottimizzazione è conservato in `output/search-engine/benchmark-before.json`; non va nascosto o sostituito da risultati su un dataset più piccolo.

La versione finale usa un posting B-tree di token esatti con le stesse verifiche RLS delle unità. Le query selettive passano dall'uguaglianza del token; quelle frequenti selezionano prima gli identificativi della pagina e costruiscono dopo le anteprime. Un campione limitato a 201 candidati sceglie il percorso; non è il limite dei risultati. Le bande di ranking sono confrontate nei test con il percorso completo di riferimento. Data documentale e conteggio dei token sono metadata derivati aggiornati nella transazione, non prezzi o stati contabili copiati.

## Contratti, normalizzazione e ranking

`shared/search/query.ts` produce un contratto JSON versione 1: termini, frasi, esclusioni, filtri ed errori. Limiti validati anche dalla RPC: 400 caratteri, 20 criteri testuali, 10 filtri, 100 risultati massimi per pagina; il client ne richiede 25. Offset massimo 10.000: nessuna promessa di keyset pagination.

Supportati: `fattura`, `fornitore`, `cliente`, `articolo`, `anno`, `prezzo`, `importo`, `iva`, `stato`. `importo` indica il totale documento. `stato` è lo stato documentale originale, **non** una normalizzazione dei pagamenti. OR/AND espliciti, campi sconosciuti e criteri non interpretabili restituiscono errori; non vengono ignorati.

Normalizzazione condivisa TS/SQL: NFKD, segni combinanti da un dataset di intervalli Unicode versionato, minuscole, spazi, separatori dimensionali e un piccolo dizionario dichiarato (`tubi`/`tubo`, `zincati`/`zincato`, `cartongessi`/`cartongesso`). Non è correzione universale degli errori OCR e non deduce marche.

Le dimensioni mantengono ordine e numero di componenti. `20x20`, `20x20x2` e `200x200` restano diversi; nessuna misura senza unità viene equiparata automaticamente a una misura con unità. Sono verificate conversioni esplicite mm/cm/m, g/kg, litri/m³. kW/kWh e m²/m³ restano distinti. Codici, zeri iniziali e punteggiatura significativa sono preservati; `M8` non trova `M80`, `3/4"` non è il numero fattura `3/4`. I criteri monetari non passano attraverso `Number` JavaScript, evitando perdita di precisione.

I termini di prodotto devono essere presenti nella medesima riga o nel medesimo campo. Non si uniscono righe vicine. Filtri di testata possono combinarsi con una riga, mentre codice/prezzo/IVA devono riguardare quella riga. Il ranking è deterministico e documentato nel README SQL; i pareggi hanno data, ID e fonte stabili. La vista documentale non somma prezzi o quantità e mostra una sola voce per coppia fonte/ID, con al massimo cinque anteprime e conteggio esplicito delle corrispondenze.

## Frontend e mobile

`InvoiceSearchField` integra l'ingresso nelle barre esistenti, desktop e mobile, solo con `VITE_SEARCH_ENGINE_V3=1`. Il pannello cerca in tutti gli anni e lo dichiara: i filtri dell'elenco non vengono applicati implicitamente. Con flag spento rimangono i campi precedenti.

Il percorso è input → parser → debounce 300 ms → RPC parametrizzata → indice e fonti RLS → risultato con provenienza → documento originale. Cancellazione, timeout client 12 s, nessun retry automatico e risposta obsoleta nascosta. Cache isolata per azienda, utente e contesto di ruolo, senza persistenza. Le note di credito mantengono il proprio tipo; le anteprime e le evidenziazioni sono nodi di testo React, mai HTML inserito dal documento.

## Sicurezza e autorizzazioni

La RPC è `SECURITY INVOKER`. Le proiezioni private verificano le policy delle fonti correnti, incluse le `invoice_lines`: non basta l'accesso alla fattura padre. Gli helper di indicizzazione privilegiati non sono eseguibili da `PUBLIC`, `anon` o `authenticated`. Il backfill è riservato al proprietario del database. Nessuna funzione globale è stata marcata `LEAKPROOF`, né sono state ampliate le policy originali.

Il database collegato ha già `statement_timeout=8s` sui ruoli authenticated/authenticator e 3 s su anon, rilevati in sola lettura. Non si attribuisce alla funzione SQL un limite di 5 s che non interromperebbe la chiamata corrente; nessun `ALTER ROLE` globale è stato eseguito.

## Collaudo funzionale e regressioni

| Flusso | Ambiente e ruolo | Prova ed evidenza | Esito |
| --- | --- | --- | --- |
| Token/codici/dimensioni/importi | Vitest, logica pura | Fixture condivise TS/SQL, negativi e falsi positivi | Superato nei casi eseguiti |
| Ricevute/native/importate/NC | PostgreSQL locale, fixture authenticated | Righe isolate, valori NUMERIC, tipi e fonti originali | Superato nei casi eseguiti |
| XML | PostgreSQL locale | Namespace, corpo logico, riferimenti, righe, entità vietate e input non valido | Superato nei casi eseguiti |
| Accessi | PostgreSQL locale con RLS | Altro tenant, revoca billing, righe importate negate, helper e backfill vietati | Superato nella fixture; ruoli live non certificati |
| Incrementale | PostgreSQL locale | Inserimento, modifica, eliminazione, cascade, backfill e rimozione obsoleti | Superato nei casi eseguiti |
| Errori di indicizzazione | PostgreSQL locale | Errore forzato, fattura salvata, indice obsoleto rimosso, errore rilevabile e retry | Superato nei casi eseguiti |
| UI | Browser Chromium locale, campione Demo 2 | Desktop 1440, tablet 768, mobile 390; ricerca, vuoto, sintassi, errore/ripresa | Evidenze in `output/search-engine/` |
| Richieste obsolete/tenant/XSS | Vitest UI | Abort, cambio identità, testo non interpretato come HTML | Superato nei casi eseguiti |
| Ricerca precedente | Vitest regressioni | Filtri documenti, ricevute, PostgREST e query elenco | Eseguito sul perimetro interessato |
| SDI/OCR/banca/IVA/logistica | Nessun nuovo invio remoto | Nessuna scrittura fiscale o logistica del motore | End-to-end online non eseguito |

Non sono stati inviati documenti allo SDI, generate fatture di prova, modificati pagamenti o movimenti in Demo Azienda 2. I test locali non certificano la matrice completa dei ruoli live, Safari/iOS, concorrenza distribuita o milioni di righe.

Esito finale dei controlli eseguiti: **243 test automatici in 8 file**, inclusi **78 test del nuovo parser/interfaccia**; **99 verifiche SQL**; **15 verifiche browser**. Le ripetizioni del revisore non vengono sommate a questi conteggi. Il browser ha esercitato una vera seconda pagina delle emesse e verificato l'assenza di documenti ripetuti. Zero errori runtime e zero richieste verso servizi esterni nel percorso osservato.

Il report browser misura circa **3.143 ms per la prima ricerca**, che inizializza il database WASM del laboratorio, e **330–346 ms** per le successive, incluso il debounce. Non viene certificato il budget percepito di 700 ms sul primo avvio né su rete reale. Alcuni tentativi di navigazione del laboratorio in sviluppo a freddo hanno superato il timeout di 30 s; le ripetizioni sulla compilazione pronta passano. La causa precisa del ritardo di toolchain/risorse non è stata profilata e non viene attribuita al database di produzione.

Altri controlli inizialmente falliti sono stati corretti e ripetuti: pollici Unicode prima della normalizzazione, selettori test con testo evidenziato, precisione dei numeri e fixture del campione che selezionava solo emesse importate cestinate. Quest'ultima è stata sostituita con le 11 importate attive disponibili, mantenendo i test sintetici separati per la cancellazione. Il controllo TypeScript esteso alle due pagine modificate passa dopo aver incluso le dichiarazioni ambientali esistenti e reso disponibile una dipendenza già dichiarata nel progetto. Il controllo globale rimane distinto e non completato.

## Difetti confermati e corretti

| Gravità | Difetto e causa | Correzione | Retest |
| --- | --- | --- | --- |
| Alta | Anteprime importate accessibili quando le righe originali sono negate | Controllo RLS delle righe, oltre al padre | Riprodotto e chiuso dal revisore |
| Alta | Singola numerazione legacy fuori intervallo blocca ricerche monetarie | Validazione numerica e fallback di numerazione coerenti | Test SQL mirati |
| Media | `%`/filtro senza token diventava ricerca di tutto | Criteri vuoti rifiutati client e server | Test parser/RPC |
| Media | Codici `20x20A` e `12.5A` scambiati per misure | Confini atomici e ordine dei riconoscitori | Fixture TS/SQL |
| Media | Pollici interpretati come frase aperta | Token frazionario distinto dall'identificativo | Fixture TS/SQL |
| Media | Criterio monetario arrotondato da floating point | Canonicalizzazione decimale su stringa | Test precisione |
| Media | Normalizzazione diversa dei segni non latini | Dataset Unicode condiviso | Test arabo e segni estesi |
| Media | Clienti persona fisica esclusi e NULL non filtrati correttamente | Nome/cognome e confronti NULL espliciti | Retest SQL indipendente |
| Media | Conteggio o provenienza inventati in copertura/filtri | Copertura qualitativa esplicita, filtri documentali separati dalle righe | UI e SQL |

## Prestazioni e costi

I numeri ripetibili sono nei report JSON, non sono SLA live. `benchmark-search-engine.mjs` usa 10.000 documenti sintetici, 100.000 righe, 20 campioni per ricerca e una connessione locale. Conserva anche dimensioni delle strutture, latenza delle scritture ed EXPLAIN con buffer. Il campione browser comprende il debounce e la rete locale, non internet o carico concorrente.

Prima variante: P95 circa 264 ms per ricerca tecnica selettiva, 1.121 ms per termine comune, 286 ms per filtro documentale, 280 ms senza risultati. Non soddisfa l'obiettivo progettuale di 200 ms. L'inserimento locale di 1.000 documenti/10.000 righe passava da 38 ms senza indice a 1.035 ms con indicizzazione, circa 1 ms aggiuntivo per documento; rapporto 27× sulla fixture minimale, non su un'importazione SDI/OCR reale.

### Benchmark finale

Versione SQL verificata anche dal revisore: SHA-256 `c5b3eec03ad8f5245d4df5eb09fbdc22ddd153235a92d8b0de56724962b9f0d5`. Il medesimo hash è registrato nel report del benchmark. Due esecuzioni complete dell'ultima architettura sono conservate; la tabella usa la seconda, senza scegliere il risultato migliore.

| Flusso | Prima, P95 ms | Dopo, P50 ms | Dopo, P95 ms | Dopo, P99 ms | Causa e modifica |
| --- | ---: | ---: | ---: | ---: | --- |
| Tecnica selettiva | 264,0 | 8,21 | 12,39 | 21,76 | Token B-tree utilizzabile sotto RLS |
| Termine comune | 1.120,9 | 62,31 | 107,76 | 177,31 | Pagina selezionata prima delle anteprime; il solo posting aveva peggiorato il caso a 3.711 ms |
| Filtro documentale | 286,3 | 14,85 | 16,54 | 19,50 | Metadata di data indicizzati, filtro sulle fonti e pagina limitata |
| Nessun risultato | 280,1 | 3,28 | 4,12 | 4,38 | Assenza accertata tramite token indicizzato |
| Numero monetario esatto | Non misurato | 27,02 | 29,19 | 33,00 | Fonti NUMERIC autorevoli, pagina prima delle evidenze |
| Filtro prezzo di riga | Non misurato | 20,45 | 24,50 | 29,53 | Valutazione delle righe nei documenti candidati della pagina |

La colonna «prima» riguarda la prima implementazione SQL nuova: la vecchia UI non cercava nelle righe, quindi non esiste un confronto funzionale equivalente con essa.

Condizioni: 10.000 documenti, 100.000 righe, 20 esecuzioni per scenario, un tenant sintetico e una connessione WASM locale. L’obiettivo di 200 ms è rispettato **in questo campione locale**, non certificato su produzione o su carichi simultanei. Con 20 campioni il P99 coincide con il massimo osservato e non è una stima affidabile delle code rare.

La scrittura finale di 1.000 documenti/10.000 righe ha misurato **43,9 ms senza motore e 1.915,4 ms con indicizzazione**, rapporto **43,6×** sulla sorgente minimale. L'incremento è circa **1,87 ms per documento** in quel batch. Non viene nascosto dal buon risultato delle letture. L'effetto sull'importatore reale, sul WAL e sui lock resta da verificare prima del rilascio.

| Struttura derivata | Heap MB | Indici MB | Totale MB, incluso overhead/TOAST |
| --- | ---: | ---: | ---: |
| Unità per campo/riga | 27,31 | 14,69 | 42,03 |
| Posting token | 34,48 | 55,52 | 90,04 |
| Errori di indicizzazione | 0 | 0,008 | 0,016 |
| Totale strutture | | | **132,09** |

MB decimali. I totali di tabella includono già gli indici: non vengono sommati una seconda volta. Il dataset richiede circa 13,2 KB derivati per documento con dieci righe sintetiche. Un modello **puramente lineare e non un preventivo**, assumendo 10.000 documenti dello stesso tipo per azienda, dà:

| Aziende | Documenti ipotizzati | Spazio derivato stimato, GB decimali |
| ---: | ---: | ---: |
| 10 | 100.000 | 1,32 |
| 100 | 1.000.000 | 13,21 |
| 500 | 5.000.000 | 66,04 |
| 1.000 | 10.000.000 | 132,09 |
| 5.000 | 50.000.000 | 660,44 |

Distribuzione e lunghezza dei token, quantità di XML/JSON duplicati e compressione possono cambiare molto queste stime. CPU, RAM e connessioni non sono estrapolate linearmente; richiedono prove multi-tenant e concorrenti. Nessuna cifra monetaria Supabase viene inventata.

L'assenza di AI significa zero chiamate AI per ricerca, non costo infrastrutturale zero. Spazio, CPU, I/O e scritture rimangono da dimensionare sui tenant reali. Non vengono inventati costi Supabase o simulazioni economiche per 5.000 aziende. Le estrapolazioni devono dichiarare volume di token, distribuzione tenant e concorrenza.

## Operatività e verifiche ripetibili

```sh
npm run dev:search-local
npm run test:search-core
npm run test:search-sql
npm run test:search-browser
npm run typecheck:search
node scripts/benchmark-search-engine.mjs
```

L'anteprima isolata è su `http://127.0.0.1:8109/`. Richiede il campione autorizzato `dev/search-engine/demo2.json`, escluso da Git; in sua assenza restituisce un errore esplicito e non usa servizi online come fallback. Gli adattatori auth/Supabase del laboratorio non vengono usati dal gestionale ordinario. La configurazione è separata e ascolta solo loopback; l'endpoint accetta solo origine e azienda del laboratorio.

Il typecheck dei nuovi componenti e dipendenze reali è separato in `tsconfig.search-engine.json`. Il typecheck globale non viene dichiarato superato: un tentativo con heap predefinito è andato fuori memoria, il successivo con heap maggiore è stato interrotto per la pressione sulle risorse del Mac da 8 GB. La build verificata è quella del laboratorio; non è il rilascio Cloudflare completo.

Il backfill a cursore, le verifiche di errore e il rollback sono documentati in [`supabase/search-engine/README.md`](../supabase/search-engine/README.md). Lo script SQL è intenzionalmente **fuori** da `supabase/migrations`: non si applica per errore con un futuro deploy standard. Il rollback rimuove soltanto strutture derivate e trigger del motore, preservando documenti e righe originali.

## Limiti aperti e passi successivi

- Completare la copertura di allegati e testi OCR già estratti senza nuova lettura AI.
- Collegare lo stato di copertura alle specifiche disponibilità documentali; le limitazioni globali non certificano ogni allegato.
- Implementare filtri finanziari avanzati su residui, pagamenti e scadenze usando i calcoli autorevoli esistenti.
- Estendere periodi temporali, ordinamenti e vista righe/esportazioni; non sono equivalenti alla vista documentale già implementata.
- Verificare i permessi reali di ruolo e campo sul sistema completo, oltre alla fixture locale.
- Misurare grandi volumi, importazione concorrente, cache fredda, WAL, lock e carico multiutente prima di dichiarare raggiunti gli SLA.
- P1: entità, DDT, ordini, magazzino e preventivi. P2: relazioni confermate e allocazioni. P3: globale, storico acquisti, ricerche salvate, equivalenze confermate.

Nessun prezzo medio, disponibilità, quantità acquistata o collegamento logistico è dedotto dalla sola presenza del testo nei risultati. Nessuna ricerca genera ordini, movimenti, rettifiche fiscali o associazioni di catalogo.

## File e deliverable

- `shared/search/query.ts`, `fixtures.json`, `unicode-marks.json`: contratto e regole condivise.
- `supabase/search-engine/engine.sql`, `README.md`, `rollback.sql`: strutture e procedure locali, senza migrazione automatica.
- `src/hooks/useInvoiceSearch.ts`, `src/components/fatturazione/InvoiceSearchDialog.tsx`: hook, pannello, barra e fallback semplice.
- `src/pages/azienda/fatturazione/FattureRicevutePage.tsx` e `DocumentiFiscaliList.tsx`: integrazione degli ingressi esistenti.
- `dev/search-engine/`, `vite.search-engine.config.ts`: laboratorio isolato; campione aziendale escluso da Git.
- `scripts/search-engine-fixture.mjs`, `test-search-engine.mjs`, `test-search-engine-browser.mjs`, `benchmark-search-engine.mjs`: prove ripetibili.
- `src/test/logic/searchEngineQuery.test.ts`, `src/test/ui/invoiceSearch.test.tsx`, `tsconfig.search-engine.json` e script in `package.json`: controlli mirati.
- `output/search-engine/`: report JSON ed evidenze desktop/tablet/mobile. Le versioni intermedie del benchmark sono conservate con nome distinto.

I report non includono il contenuto integrale del campione o chiavi di servizio. Il file privato del campione e la configurazione delle dipendenze locali non sono aggiunti alle modifiche versionate.
