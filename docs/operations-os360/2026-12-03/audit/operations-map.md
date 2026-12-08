# Operations OS 360 — audit operativo dei moduli 06–11

Data: 3 dicembre 2026. Repository: `/Users/agenteai/Documents/Codex/2026-12-01/rip/work/edilizia-in-cloud`, baseline `10d1282863a175e12f4b4d2ac625e8a4d60992b3`, branch `codex/operations-os360-audit-20261203`.

## Metodo e affidabilità

Letti integralmente README e master prompt 00–12 nella cartella allegata, oltre a `CLAUDE.md` e al master di coordinamento. Il root ha verificato che `MASTER_PLAN_COMPLETO.md` concatena gli stessi contenuti e che i due master di coordinamento sono identici. Le proposte degli allegati sono requisiti da valutare, non prove di funzionalità mancanti né autorizzazione a modificare produzione.

Audit mirato a Programmazione, Commessa, acquisti/magazzino/logistica, Regia, Mappa, HR/mezzi/sicurezza/extra. Ricerca per entry point, hook, migrazioni recenti, documentazione del 2 dicembre e test pertinenti; non lettura indiscriminata dell'intero repository. Nessuna modifica applicativa, migrazione, chiamata a provider cartografici, messaggio, push o deploy eseguito. Nessun dato cliente modificato.

La documentazione dei rilasci è distinta dalle verifiche eseguite qui. Il root riferisce confronto in sola lettura di 6.713 versioni di migrazione locali/remote identiche e presenza delle tabelle Programmazione e della RPC `programmazione_cruscotto(uuid,date,date,jsonb)`. Questo prova presenza del catalogo, non il corretto comportamento dell'interfaccia o delle policy con utenti reali. L'accesso ufficiale richiede login: nessun percorso autenticato Demo Azienda 2/Solaria è stato attestato da questo audit.

## Risultato principale

La base è molto più avanzata di quanto una lettura dei soli master prompt suggerisca. Non avviare nuovi motori paralleli per programmazione, magazzino, varianti, mezzi o sicurezza. Il lavoro residuo principale è unire fonti esistenti in una valutazione operativa spiegabile, verificare gli effetti dei permessi su ogni fonte e costruire percorsi coerenti tra le schermate, con prove end-to-end locali.

## 06 — Programmazione: estendere quella già presente

Commit canonico recente: `a28a3b758` (incarichi multipli, riepiloghi e notifiche protette). Altri passaggi recenti: `eaf1c71a4` (creazione commessa dal programma e apertura scheda intera), `35d372882` (scheda in Commesse e destinazione Campo), `b96509c1d` (assistenza/manutenzione con acquisti e programma).

Fonti:

- `src/hooks/useProgrammazioneGiornata.ts:487`: bozza/pubblicata, versione e pubblicazione. Lettura RPC a riga 513; salvataggio con versione attesa a 737; conflitto `PT409` documentato a 679. Riga 761 propaga il fallimento del salvataggio per impedire la pubblicazione silenziosa della vecchia giornata. Pubblicazione a 844. Salvataggio atomico multiperiodo e richiesta stabile a 879–887.
- `src/hooks/useCruscottoProgrammazione.ts:9`: cache include azienda, utente e intervallo; riga 12 riusa `programmazione_cruscotto`; riga 17 vieta il riuso del placeholder tra aziende/utenti diversi.
- `src/lib/programmazione/cruscotto.ts:10`: ordini con ore programmate/rendicontate/approvate e costi approvati; riga 11 anomalie con evidenza e destinazione autorizzata; riga 27 oscura informazioni HR non autorizzate; riga 32 ore sconosciute restano «Da definire».
- `supabase/migrations/20290805130000_programmazione_cruscotto.sql:99`: ore effettive tramite `coalesce(ore_hr,ore_rapportini)`, evitando somma doppia. Assenze native a 81; giorni non rilevati a 101; pagina limitata a 200 a 17–18 e lista incarichi persona limitata a 50 a 106.
- `docs/programmazione-rilascio-20261202.md` e `docs/programmazione-completamento-master-20261202.md`: ruoli operativi per azienda, durata, sostituzione/revoca/storia incarichi, viste giorno/settimana/persona/commessa/periodo, ricorrenze/copia, preview conflitti e notifiche. I numeri di test riportati lì sono storici e non vengono sommati ai test di oggi.

Migrazioni già presenti, da non ricreare:

1. `20290803100000_programmazione_incarichi_continuativi.sql`
2. `20290804110000_programmazione_giorni_atomici.sql`
3. `20290805100000_programmazione_ruoli_promemoria.sql`
4. `20290805130000_programmazione_cruscotto.sql`
5. `20290806100000_programmazione_eventi_multicanale.sql`

Distinzioni da conservare: incarico continuativo ≠ turno giornaliero ≠ presenza effettiva ≠ costo ≠ nomina di sicurezza ≠ privilegio amministrativo. La migrazione ruoli/promemoria a riga 247 precisa che gli incarichi continuativi non diventano automaticamente turni. La configurazione è amministrativa (righe 108, 144), con simulazione predefinita (389). Le nuove automazioni non vanno attivate per completare l'audit.

Residuo: verificare con fixture autorizzate i casi di fonte commerciale figlia della commessa, ruolo scaduto, sostituzione e revoca tra preview/pubblicazione/claim; dipendere da policy e RPC effettive, non dalla sola visibilità della commessa. Integrare anomalie di materiali/sicurezza senza duplicare calcolo ore o assegnazioni.

## 07 — Commessa: composizione della scheda esistente

`src/pages/azienda/OrderDetail.tsx:85` carica già moduli nativi di fasi, cronoprogramma, SAL, sicurezza, mezzi, logistica, previsto/reale, rapportini, ore/persone, rendiconto, timeline e problemi. Il riepilogo RPC a riga 449 riceve azienda e opzioni di economia/ticket. Materiali a 1846, uscite a 1973, economia a 1995: esistono aree integrate, non una scheda da ricostruire.

`src/lib/orders/detailNavigation.ts:4` definisce cinque macroaree canoniche; riga 11 usa deliberatamente il valore compatibile `ufficio` con etichetta «Attività». Le vecchie destinazioni `section-attivita` risolvono ancora Panoramica a riga 129; è un'ambiguità semantica da inventariare con i chiamanti e testare, non un rename automatico. I nuovi link operativi devono usare `tab=cantiere&vista_cantiere=ufficio` quando intendono quel workspace, oppure il dettaglio Attività nativo (`OrderDetail.tsx:1691`).

Residuo: introdurre nella scheda nativa un riepilogo operativo piccolo e a caricamento differito, alimentato dalle stesse anomalie della Regia/Programmazione; azioni sempre verso moduli canonici. Evitare nuova pagina «Commessa OS» con query e permessi duplicati. Distinguere accesso al cantiere, costi, finanza, HR, ticket e fonte commerciale.

## 08 — Acquisti, magazzino, logistica: ciclo già consistente da riusare

- `src/hooks/useMaterialProcurement.ts:16`: articoli ODA con quantità e quantità ricevuta; paginazione a 500 e validazione righe a 25. Non dedurre disponibilità dal solo stato dell'ODA.
- `src/types/warehouse.ts`: stock contempla già quantità riservata e disponibile.
- `src/hooks/warehouse/useWarehouseOperations.ts:30`: stock esplicito, azienda e `quantity_reserved`; riga 43 preserva identità della richiesta, senza fallback di scrittura su un'API vecchia dopo errore.
- `src/hooks/warehouse/useWarehouseUscita.ts:105`: protocollo idempotente v2; riga 109 ID richiesta; riga 139 creazione DDT nativa da uscita.
- `src/components/warehouse/OdaReceiveSheet.tsx:135`: ricezioni residue calcolate da quantità ordinata meno ricevuta.
- `src/components/warehouse/CollegaRicezioneDdt.tsx:72`: candidati ricezione/DDT con cursore; riga 81 collegamento RPC con richiesta stabile; riga 94 conflitto/risultato incerto non genera un nuovo invio cieco; riga 99 quantità limitata a entrambi i residui osservati.
- `supabase/migrations/20290801083000_ciclo_materiali_integrato.sql:155`: `warehouse_receive_oda_autonoma`; helper quantità DDT sicura a 626. È infrastruttura recente da approfondire prima di qualunque nuova tabella.

La documentazione `docs/calendari-mappa-operativa.md` descrive già DDT raggruppati per ODA, tappe fornitore e viaggi. I fatti da mantenere separati sono fabbisogno, disponibile, riservato, in arrivo, ricevuto, uscito e consegnato alla commessa. Il materiale acquistato non è automaticamente disponibile in cantiere.

Residuo: una proiezione di copertura materiale per intervento/fase/commessa, con unità e fonte esplicite; chiarire se il legame fase/intervento esiste per ogni ramo del ciclo prima di aggiungere soltanto l'eventuale relazione mancante. Testare concorrenza due ricezioni/uscite, retry dopo timeout, parziale/resi e articoli serializzati. Nessuna nuova tabella universale «fulfillment» proposta senza mappatura completa di quelle native.

## 09 — Regia: esiste, manca la verifica di una prontezza trasversale

`src/hooks/useRegiaOperativa.ts:35` usa agenda nativa di 14 giorni; righe 48–57 contano ticket aperti; righe 62–76 ODA in ritardo con count esatto e tre dettagli; righe 95–99 rispettano i permessi di approvazione; riga 101 riusa cruscotto lavori. Ordini urgenti limitati a otto a 104–115 e arricchimenti solo su quegli ordini a 118–136. Non è un elenco indiscriminato di tutte le tabelle.

`src/hooks/useAzioniRegia.ts:42` usa il cambio stato nativo; righe 53 e 64 aggiornano data lavoro/consegna native; invalidazioni condivise a 28–35. Non serve un secondo motore dei comandi.

Criticità verificabile da progettare: `useRegiaOperativa.ts:155` include nel loading soltanto agenda/lavori; riga 156 aggrega errori di quattro fonti principali, mentre altri widget possono ricevere fallback zero (`164`, `167`, `169`). Prima di presentare «tutto pronto», ogni indicatore deve distinguere zero vero, non autorizzato, non applicabile, mancante e errore. Non è stata dimostrata un'esposizione dati o una policy errata con questi soli riferimenti.

Nel perimetro letto non è emerso un contratto unico di «prontezza» che componga programma/materiali/mezzi/sicurezza/impedimenti. Questo è un candidato nuovo piccolo, non motivo per rifare la Regia. Riutilizzare anomalie e fonti già native, con esito spiegabile: stato, motivazione, sorgente, momento rilevazione, azione autorizzata. Valutazione da server solo per le fonti leggibili dall'attore; mai recuperare dati vietati e nasconderli nel browser. Configurazioni aziendali per soglie/regole; nessuna automazione hardcoded come effetto della sola visualizzazione.

## 10 — Mappa: OpenFreeMap, routing condizionale e GPS storico

Commit `a181c0c42`: sfondo OpenFreeMap e geocodifica HERE. Commit `cb023ea1d`: strada reale solo su richiesta, evitando costo a ogni apertura di viste non cartografiche. Commit `95ceebf14`: collegamento rapportini/carburante MIMIT; `eacd20d55`: integrazione calendari.

- `src/components/calendar/mappa/MappaOperativa.tsx:50`: viste giornata/percorso/problemi/timbrature/mezzi. Riga 176 carica RPC GPS solo nel contesto previsto; riga 189 fonte mezzi nativa; riga 361 limite client 500 eventi.
- `src/components/programmazione/VistaMappa.tsx:94`: GPS del giorno; riga 142 routing tramite servizio condiviso.
- `src/hooks/useStradeGiri.ts:4`: cache condivisa, chiamata reale solo con `chiedi:true`; riga 17 chiave azienda+punti ordinati arrotondati; riga 23 da 2 a 25 punti; riga 24 cache fresca 30 minuti. Le altre viste leggono eventualmente la cache.
- `supabase/functions/mappa-operativa/index.ts:48`: OSRM dedicato se configurato; riga 54 fallback HERE. Quota per provider/tenant a 58, limite globale HERE a 62–68. Commenti su geocodifica HERE/Google/Nominatim a 127. Non descrivere il sistema come «unico provider HERE» o «solo OSRM».
- `supabase/functions/mappa-operativa/provider.ts:11`: blocco degli host pubblici OSRM/Nominatim nell'adapter dedicato; timeout percorso a 170.
- Migrazioni già native: `20290507115400_mappa_mezzi_calendario.sql`, `20290507115500_mezzi_storico_percorsi.sql`.

GPS qui significa evidenza registrata alle timbrature e riferimenti registrati ai movimenti mezzi. Non è tracking live continuo. La posizione pianificata deve restare distinta dall'ultima registrata con data/fonte; nessuna coordinata nota non equivale a posizione corrente. Distanza dichiarata, stimata e ricostruita non si sovrascrivono; prezzi MIMIT non sono il costo effettivo della fattura carburante.

Residuo: layer leggibile della prontezza, proveniente dal contratto condiviso; gestione esplicita geocodifica assente/ambigua, limiti/troncamento e stato cached vs ricostruito. Verificare permessi RPC GPS e mezzi e propagazione revoca cache; nessuna nuova raccolta continua di posizione senza requisito e autorizzazione specifici.

## 11 — Risorse, sicurezza ed extra

- `src/hooks/usePianoMezziCantiere.ts:19` chiave azienda/commessa/utente; riga 26 piano nativo; riga 46 costi caricati separatamente e condizionati; riga 69 `salva_piano_mezzo_operativo`; riga 89 rientro totale/parziale. `src/components/mezzi/PianoMezziCantiere.tsx:820` esplicita che referente operativo non modifica nomine di sicurezza/accessi/abilitazioni.
- `src/hooks/useHrAssenze.ts:13`: fonte `hr_assenze_eventi`. `src/hooks/useHrLaborReconciliation.ts:13` richiede accesso persone+costi; riga 14 rapportini soltanto con relativi permessi; riga 33 select esplicita dei rapportini, non `*` su colonne economiche protette.
- `src/components/sicurezza/SicurezzaCommessa.tsx:113`: operatività collegata ai permessi; righe 151/183 fonti ponteggi e verbali native. Riga 564 dichiara che data/fase filtrano le evidenze note ma la vista non ricostruisce uno stato storico e i conteggi non attestano idoneità/ingresso. Riutilizzare questa precisione semantica anche nella futura prontezza.
- `supabase/migrations/20290701090000_lavoro_extra_accettato_senza_documento.sql:5`: approvazione interna extra già implementata sul flusso `ordini_variazione`, con permesso `can_approve_variations`, conferma esplicita, canale distinto dalla firma e idempotenza. Riga 8 collega contratto e fase con trigger nativo. `src/components/cliente/VariantiDaApprovare.tsx:49` legge lo stesso dominio `ordini_variazione`.
- Attenzione al ramo `src/components/orders/VariantiCard.tsx:82`, che usa invece `varianti_cliente` e aggiorna uno stato semplice a 124. Inventariare chiamanti e natura storica di quel ramo prima di progettare una «nuova approvazione extra». Non dichiarare i due insiemi automaticamente equivalenti né migrare dati senza analisi.

Residuo: comporre disponibilità e conflitti per risorse a data/fase, distinguere blocchi tecnici, mancanti documentali e avvisi orientativi. Non derivare validità legale o abilitazione all'uso dal semplice incarico. Prima di automatizzare conseguenze economiche, mostrare prova e chiedere la conferma nativa già prevista; nessuna approvazione automatica di extra durante i test.

## Backlog esecutivo integrato e dipendenze

| Priorità | Passo e file principali | Dipendenza / migrazione | Verifica e rischio |
|---|---|---|---|
| P0 | Matrice attore×azienda×fonte: Programmazione RPC, fonti commessa figlie, GPS/mezzi, HR/costi, ricezioni, varianti | Audit SQL completo e fixture isolate prima di nuove aggregazioni; nessuna DDL necessaria per l'inventario | Azienda A/B, membro revocato, read-only, costo negato, link diretto. Nessun dato vietato in payload/cache |
| P0 | Contratto semantico indicatori: `useRegiaOperativa`, cruscotto e nuove proiezioni | Prima del semaforo «pronto» | Iniezione errori parziali, null, fonte non autorizzata/non applicabile. Zero non deve mascherare errore |
| P1 | Proiezione unica piccola di prontezza con adapter alle fonti native; proposta indicativa `src/lib/operations/readiness.ts` e RPC dedicata solo se serve aggregazione server | P0; iniziare da calcolo puro su dati autorizzati. Migrazione additiva soltanto se misure richiedono RPC/indici, versione nuova verificata col registro | Test deterministici tabella regole, data/fase, assenza/ritardo/materiale parziale; motivazione sempre verificabile |
| P1 | Inventario definitivo copertura materiali per fase/intervento; riuso hook/RPC warehouse e ODA | Stato ciclo materiali e unità/seriali documentati; eventuale sola relazione mancante da progettare | Doppia ricezione, uscita concorrente, retry ambiguo, reso. Rischio stock negativo o doppio costo |
| P1 | Integrare prontezza nella Regia e nella scheda Commessa nativa con query limitate | Proiezione condivisa | Apertura azione corretta, query bounds, nessun accesso economico implicito |
| P1 | Allineare i link Attività/Commessa mantenendo compat legacy | Inventario chiamanti `detailNavigation.ts`, nessuna migrazione | Test deep link vecchi e nuovi, back/refresh, permessi, nessuna perdita del contesto |
| P2 | Esporre lo stesso esito in Programmazione e layer Mappa | P1; nessun nuovo motore percorso | Nessuna chiamata routing aprendo semplici card; GPS registrato chiaramente distinto da pianificato |
| P2 | Completare regole aziendali/automazioni con preview, idempotenza e claim rivalutato | Collegamento al motore automazioni già scelto dal piano generale; regole inizialmente disattive | Mutazione della fonte/revoca dopo preview; delivery incerta non ritentata ciecamente; nessun invio reale nel test |
| P2 | Razionalizzare i due rami varianti dopo inventario chiamanti | Verifica flusso `ordini_variazione` vs `varianti_cliente`; nessuna fusione distruttiva | Approvazione interna/online/offline, revisione concorrente, trigger fase una volta sola, contratto senza doppio importo |

Parallelizzabile dopo P0: adapter materiali, adapter persone/mezzi/sicurezza e contratto/calcolo puro; integrare UI e automazioni solo dopo stabilizzazione del contratto. Una sola responsabilità per ogni migrazione e coordinamento del registro globale. Il numero elevato di migrazioni rende particolarmente rischioso inventare versioni per data senza verificare quelle già occupate.

## Test eseguiti e prove ancora necessarie

Eseguito in questa sessione, senza provider reale:

```text
npx vitest run src/test/logic/regiaOperativa.test.ts src/test/logic/orderDetailNavigation.test.ts src/test/logic/mappaOperativa.test.ts src/test/logic/programmazioneIncarichi.test.ts src/test/logic/programmazionePeriodo.test.ts src/test/logic/programmazioneConflitto.test.ts --maxWorkers=2
6 file PASS — 97 test PASS — circa 3,06 secondi
```

I test cartografici sostituiscono `fetch` con mock. I test Regia includono controlli strutturali e funzioni pure: il passaggio non dimostra l'intero percorso autenticato browser→RPC→policy→dato. Nessuna build, replay PostgreSQL o e2e autenticata è stata eseguita da questo sotto-agente; il piano generale deve riportare separatamente i risultati del root e degli altri audit.

Prima di dichiarare completato: replay in DB locale isolato delle migrazioni coinvolte con test policy/RPC, prove concorrenti di versioni/idempotenza/materiali, e2e locale con utenti sintetici a permessi differenti; infine typecheck e build completa. Le vecchie metriche sintetiche (es. 1.002 commesse / 6.000 incarichi, mediana 5,8ms riportata nei documenti) non sono un SLA della produzione. Misurare query count, p95 e dimensioni payload su dataset locale rappresentativo, senza benchmark distruttivi o scansioni di clienti reali.

## Limiti aperti

Non certificati: tutte le policy sul catalogo reale, stato connessioni/provider configurati, uso effettivo UI degli utenti, correttezza dati storici, completezza di ogni ramo assistenza/manutenzione e tutte le automazioni. La presenza delle migrazioni online non sostituisce queste prove. Nessun nuovo bug di sicurezza è dichiarato accertato sulla sola base di query client; criticità e scoperture sopra sono priorità di verifica/progettazione con evidenza e perimetro espliciti.
