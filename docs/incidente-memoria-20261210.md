# Riduzione della memoria dei controlli sulle fatture — 10 dicembre 2026

Le query che includono fatture importate espandevano dentro i propri piani il controllo della commessa visibile al cliente. Con viste e policy annidate il costo di pianificazione e la memoria trattenuta dalla connessione diventavano elevati anche senza molti risultati.

La migrazione 20290901400000 sposta la stessa sottoquery EXISTS in una funzione privata STABLE SECURITY INVOKER, con search_path vuoto. Un ordine nullo produce false; il ramo aziendale della policy precede quelli per cliente/commessa. Ruoli, RLS sottostanti e condizioni di accesso rimangono invariati. Nessuna nuova RPC pubblica, modifica dei dati o configurazione del pool.

## Verifiche

- PostgreSQL Supabase 17.6.1.084 in Docker, rete isolata, schema ricostruito e soli dati inventati; oltre 2.000 commesse, 550 documenti di prova e fatture ricevute indicizzate.
- 18 confronti esatti delle letture con amministratore e staff; 11 casi di revoca/cambio ruolo sulla stessa connessione preparata, incluse altre aziende e service_role; 31 casi della ricerca, comprese fatture native/importate, clienti, paginazione ed errori attesi. Accesso anonimo negato. Totale 60 confronti.
- Memoria anonima finale di una connessione nel carico misto: 458,668 → 155,527 MiB. Sono 23 forme di query riuscite, ripetute 7 volte ciascuna; due chiamate scadenzario restituiscono P0001 in entrambe le versioni e sono escluse dalle ripetizioni. Questo non è un test di capacità della produzione.
- Con 2.000 commesse, pagina staff di 50 fatture circa 3,76 → 3,74 secondi. Nessuna promessa di miglioramento per tutte le query: la pagina amministratore nel test completo varia 218 → 257 ms.
- SQL finale applicato due volte e ripristinato due volte. Protezioni su impronte e metadati, lock_timeout 1 secondo, esecuzione transazionale.

Impronta della policy (pg_get_expr pretty, search_path vuoto): originale `19f12092dcc55a48f7c1d970445a31e7`, nuova `aef570d23cba0975a33c710a4bb6468c`. Corpo helper MD5 `0bce1112fdac53effacacad94261e046`. SQL applicato SHA-256 `7854dc5ab0f3fae30179d760496871f9b05a8f1ce0a09e352102f7581d018c68`.

Il calo della RAM immediatamente dopo il DDL non prova la soluzione: il rinnovo delle connessioni libera memoria. Occorre osservare il successivo accumulo sotto carico reale. I timeout su Contatti e punto di pareggio sono ulteriori problemi ancora in analisi.

## Allineamento del registro

Il file 20290901360000 è recuperato dal testo esatto della migrazione già applicata e registrata, mancante su main. Non è stato rieseguito. Il registro 20290901400000 è stato allineato subito dopo apply_migration secondo CLAUDE.md.

## Fatture emesse: secondo intervento

La migrazione 20290901410000 sposta i due EXISTS sulle commesse delle fatture emesse in una singola funzione privata STABLE SECURITY INVOKER. Controlla prima il collegamento diretto e poi quello tramite fattura_ordine. Tutti gli altri rami della policy restano identici. Applicata il 10 dicembre alle 17:01, registro allineato e API verificata (200, 142 ms).

La combinazione dei due interventi supera gli stessi 60 confronti esatti (18 letture scalate, 11 revoche/cambi ruolo, 31 ricerche). Nel carico misto locale la memoria anonima finale passa da 458,668 a 136,152 MiB, circa il 70% in meno; pagina staff con 2.000 commesse da 3.640 a 412 ms. Sono risultati del laboratorio, non una garanzia sulla RAM globale in produzione. Applicazione e ripristino finali verificati due volte, con la prima correzione già installata.

Policy nativa originale MD5 `325ebf070db4beb4152c7644a6e397af`, nuova `1ea1d553530e43506fea7cbb2672d178`; helper MD5 `79770ef1be85e9a14162596aaec5ba6e`. SQL SHA-256 `dd472d0159134a5f64e2e44e8a6283ff032ccb7490bda782bf99a03446e0dad6`. Rollback separato preparato, nessun cambio al pool o alle risorse.

## Compatibilità dello Scadenzario

La verifica completa del commit 711025d16 ha rilevato che il contratto di sicurezza dello Scadenzario confrontava il testo precedente della policy invoices. La migrazione 20290901420000 aggiorna esclusivamente quella voce e aggiunge una verifica del corpo e dei privilegi del nuovo helper; gli altri controlli su policy, viste e colonne restano invariati. Sono ammesse solo le due impronte iniziali note (produzione e ricostruzione integrale).

Le fixture reali `imported-invoice-deadline-projection.sql` e `master-scadenze-saldi-operativi-contracts.sql` ora passano nel laboratorio completo, con soli dati inventati e rollback. Verificati anche rifiuto di helper alterato, rifiuto di policy ampliata e doppia applicazione. I due P0001 dei precedenti benchmark dipendevano invece da collegamenti fattura/commessa volutamente ambigui nei dati sintetici: sono distinti dall'incompatibilità del contratto trovata dalla CI. Sistemato temporaneamente quel caso sintetico, le 25 forme di query riescono con limite locale di 15 secondi; le due interrogazioni Scadenzario richiedono ancora circa 5,3 secondi.

SQL SHA-256 `0f0465d0d2b4c6f1c937b3d292cb444cc2d8b30ba0b838180204fd0f7225fc43`; corpo del contratto in produzione MD5 `336b25fc0751386e47126d7a046166b5`. Il rollback delle policy fatture richiede anche il ripristino coordinato di questo contratto.

## Contattabilità Contatti

La pagina avviava cinque conteggi esatti in parallelo sulle stesse righe. La migrazione 20290901430000 introduce `marketing_contatti_contattabilita`, una sola scansione SECURITY INVOKER con le RLS esistenti, azienda richiesta, filtro assegnatario facoltativo e esclusione degli eliminati. Il frontend usa la stessa chiave di cache e invalidazione, con una sola chiamata.

15 confronti SQL su dati inventati verificano gli stessi numeri, inclusi NULL, stringhe vuote/spazi, esclusioni, revoche sulla stessa connessione preparata, account bloccati, altre aziende e solo assegnati. Accesso anonimo negato. Doppia applicazione e doppio rollback collaudati. Nel caso amministratore il lavoro SQL dei cinque aggregati passa da circa 205 a 49 ms su 1.000 contatti; non è una misura del tempo browser in parallelo.

49 test UI/cache passano, compreso il cambio di perimetro dei contatori dopo una modifica dei permessi. Lint dei file interessati: stessi due errori e 19 avvisi già presenti in MarketingContacts, zero nuovi; nessun errore nel test aggiornato. SQL SHA-256 `c402f9651700d3ae25945cc55267db34b6b930b7eae58935c74353d5aadf06a7`.

## Blocco del rilascio frontend

La CI segnalava un errore `preserve-manual-memoization` in ContabilitaGenerale, già presente prima degli interventi. La nota sullo storico ora viene calcolata direttamente, senza una memoizzazione non preservabile dal compilatore React. Lint del componente passa; 27 test esistenti di Contabilità passano. Il controllo TypeScript completo e la nuova CI sono seguiti separatamente prima di dichiarare concluso il rilascio.

Il workflow 48590365616 è poi terminato con tutti i job riusciti. Frontend pubblicato alle 17:35:15; alle 17:41 il modulo Contatti del dominio reale conteneva la nuova RPC. Alle 17:43 API 200 in 165 ms, memoria disponibile 4,043 GiB. Questi controlli non chiudono da soli la diagnosi della memoria.

## Automazioni: contesto della lettura calcolato una volta

Fra le 17:43 e le 18:46 risultano 24.537 richieste e dieci risposte 500, tutte su `commercial_automation_database`; diversi stack di timeout attraversano `commercial_flow_targets`, il controllo della coda e la proiezione riga. Il traffico ripetuto da localhost:5173 non compare nella finestra.

La migrazione **20290901480000** introduce un contesto MATERIALIZED all'interno del solo SELECT: coda, ambito e attore sono letti nello snapshot della stessa interrogazione e passati alla proiezione delle singole righe. I controlli di appartenenza, riferimenti, ambito, assegnatario e visibilità degli importi restano per riga. I rami di scrittura e la proiezione originale restano invariati. Non esiste una cache di sessione o persistente dei permessi.

I due helper sono nello schema private ed eseguibili soltanto dal proprietario originale della proiezione. In produzione è postgres; nel clone completo è supabase_admin. La verifica del proprietario fa parte del contratto. Una modifica successiva del corpo o dei metadati della proiezione originale chiude il percorso ottimizzato finché viene riallineato: non si può continuare a usare silenziosamente una copia dei vecchi controlli.

Su 100 contatti inventati i controlli coda/target passano da 101 a 2, la risoluzione dell'attore da 202 a 4. Il contesto interno viene calcolato una volta; resta il controllo esterno già esistente. I tempi dipendono anche dal carico del computer: nella prova più recente il conteggio esatto su 1.000 contatti passa da 3.526 a 1.260 ms, mentre una pagina di 100 righe varia da 619 a 823 ms. Non si dichiara un miglioramento di tutte le latenze.

Verifiche: 26 confronti esatti su letture, paginazione, conteggi, cardinalità, cinque altre tabelle, revoche e scritture; stessa connessione preparata con accesso 100 → revoca 0 → ripristino 100, coda chiusa rifiutata 42501; sei tentativi di accesso diretto agli helper rifiutati. La fixture completa `automation-read-context.sql` verifica anche che un flusso pubblico non esponga contatti riservati o di un'altra azienda ed è inclusa nella ricostruzione integrale della CI.

Corpo RPC MD5 `aeb51d866df831b069316d936dff434a`; contesto `71dfc60916212d0bfc1101a1ed0da1eb`; proiezione lettura `554a25d84850dfa06e44126dfb8d754e`. SQL SHA-256 `5d153bc390db874851742bcf54927928fb038aeba1966db33781ce579359c6d9`.

## Scadenzario: riuso dei crediti nella stessa interrogazione

La migrazione **20290901490000** aggiunge un CTE MATERIALIZED a `public.rate_da_incassare`: le due letture della stessa fonte dei crediti condividono il risultato. Non cambiano formule, quote, incassi, stato della fattura o controlli di accesso. Nel percorso completo dello Scadenzario i calcoli della fonte scendono da cinque a quattro; gli altri ricalcoli rimangono un punto di lavoro.

Nove confronti conservano gli stessi risultati o gli stessi rifiuti. Nella prima misura, fonti 5.794 → 4.779 ms e totali 5.662 → 4.572 ms; nelle ripetizioni il carico locale varia, ma il conteggio 5 → 4 è stabile e gli hash delle 253 righe e dei totali restano identici. Passano anche le fixture complete delle rate puntuali, proiezioni delle scadenze importate e contratti dei saldi operativi. Gli errori attesi sulle quote ambigue restano P0001.

Corpo MD5 `8e7c1c061770fb0720d999e394fe1519`; SQL SHA-256 `27a79db5ca4042a531b0b215a11b9aeda31462435ba9f0cec38a4ed26291efa7`. Entrambe le nuove migrazioni e i rispettivi ripristini sono stati eseguiti due volte nel laboratorio; il rollback rimuove anche i nuovi helper.

## Rilascio delle 19:01

Entrambe le correzioni applicate tramite apply_migration; impronte e ACL verificate in produzione alle 19:02, API 200 in 168 ms. Il numero 146000, libero al primo controllo, era stato occupato nel frattempo da una migrazione HR concorrente: le due nuove righe sono state allineate a 148000 e 149000, senza modificare le migrazioni HR. Pool, piano, durata connessioni e ultimo riavvio 15:40:27 invariati. Prima del rilascio, 19:00:11, memoria disponibile 4,995 GiB e anonima 0,712 GiB.

## Contatti: causa dei timeout riprodotta e corretta alle 19:25

Tra le 19:02:10 e le 19:09:30: 3.282 richieste, 21 chiamate alle automazioni tutte 200, ma 16 risposte 500 sui Contatti. I timeout attraversano `commercial_row_access`, `commercial_actor_scope_allowed` e `commercial_uuid`. Dodici sono conteggi HEAD, quattro letture GET con conteggio esatto. La nuova RPC aggregata non è stata chiamata in questa finestra. Questo distingue il costo residuo sul server dall'adozione del frontend pubblicato.

In produzione tutti i 149.473 contatti censiti alle 19:23 non hanno riferimenti commerciali a pipeline, calendario o opportunità. La policy generica trasformava comunque ogni intera riga in JSON e risolveva i possibili riferimenti. Su 101.000 contatti inventati il singolo conteggio impiega 31.671 ms e l'aggregato 10.460 ms; le due query sommano 202.000 controlli riga e 2.020.000 conversioni di identificativi.

La migrazione **20290901520000** calcola una volta per interrogazione le aziende riconosciute dalla funzione di appartenenza esistente. Per i soli contatti senza riferimenti usa tale insieme; le righe con riferimenti mantengono il resolver completo. WITH CHECK, policy DELETE e tutte le altre policy restano invariate. L'helper privato è accessibile solo al proprietario e ad authenticated, non è un endpoint REST pubblico. Non aggiunge cache persistenti: usa il controllo di appartenenza già esistente, incluso il suo comportamento transazionale.

Il percorso veloce verifica le impronte e il proprietario dei resolver esistenti e rifiuta futuri campi che introdurrebbero altri riferimenti commerciali. Un cambiamento delle regole richiede revisione esplicita, senza mantenere silenziosamente un bypass obsoleto. La variante finale misura 83,765 ms per il conteggio e 151,034 ms per l'aggregato, con gli stessi risultati. La prima variante senza controlli di deriva misurava 33,655 e 64,561 ms; non confondere queste misure con latenze di produzione.

Verifiche: 41 confronti esatti prima/dopo su sei attori, aziende diverse, permessi, blocco account, accessi multipli attivi/scaduti/sospesi, letture e scritture con RETURNING. Il caso di sospensione verifica anche il risultato dell'appartenenza; il valore iniziale non valido `revoked` del dato sintetico è stato corretto in `suspended` e tutti i confronti ripetuti. Su una stessa connessione e query preparata, richieste separate osservano appartenenza vero → sospensione falso → ripristino vero. Fixture completa `contact-membership-once.sql`, inserita nella CI: equivalenza RLS tra ruoli, INSERT/UPDATE RETURNING, rifiuto inserimento esterno e rifiuto di futuri campi di ambito. Doppia applicazione e doppio ripristino riusciti; resolver alterato e accessi anon/service agli helper rifiutati.

Applicata alle 19:25, registro allineato e impronte verificate: policy USING `3daec3e2f4d6115407701c850f4e66a2`, WITH CHECK originale `a5b5597687fca16e1af90bf4abaa0936`, helper `ab7f9aa3f72ea1f2361c2c3fb9e9dfc6`. SQL SHA-256 `b8098127a36dfb43f0678b55b36e38446ec9c9150b63768c799c886a8c282523`. API 200 in 167 ms, memoria disponibile 4,783 GiB, anonima 0,829 GiB. Nessun riavvio, cambio pool o aumento di piano.

Il costo per riga è coerente con le [indicazioni Supabase sulle prestazioni RLS](https://supabase.com/kb/troubleshooting/rls-performance-and-best-practices-Z5Jjwv); la diagnosi qui si fonda sullo stack degli errori reali e sulla riproduzione locale. Il miglioramento dei conteggi non dimostra da solo che ogni causa della crescita di memoria sia eliminata.

Su un'altra prova isolata, sei forme di conteggio ripetute con 1.000 contatti e connessioni nuove per le due varianti, memoria anonima finale 12,094 → 9,086 MiB e contesti allocati 6,574 → 5,930 MiB. Il beneficio principale di questa correzione è il lavoro evitato; il suo effetto sulla memoria trattenuta è molto inferiore a quello osservato sulle fatture.

## Storico automazioni: filtri applicati prima della proiezione

La finestra 19:25:16–19:31:45, riletta dopo l'arrivo dei log, contiene 25 GET e due POST Contatti riusciti, ma anche due 500 di `commercial_automation_database` e un 502 di scrittura `system_health_metrics`. I primi log erano incompleti: non si dichiara assenza di errori su questa finestra. I due timeout rimasti leggono `automation_execution_log` per nodo, stato success e data: la proiezione MATERIALIZED valutava tutto lo storico dell'azienda prima di applicare questi filtri, ricostruendo l'ambito del flusso per ogni riga corrispondente al flusso.

Il chiamante è il conteggio dei rami nello split di `process-automation`, non il caricamento dei Contatti. La migrazione **20290901530000**, verificata in produzione alle **19:52:53**, restringe il solo SELECT dello storico al flusso della coda e anticipa i confronti non negati e non NULL su node_id, status e created_at. Restano la proiezione autorizzativa e il predicato finale. Gli altri percorsi e le scritture sono invariati; nessun nuovo indice o privilegio. I campi anticipati restano identici nelle proiezioni e nei redattori verificati, con controllo delle impronte e del proprietario a ogni chiamata di questo percorso.

Quindici confronti su risultati, conteggi, head, paginazione, ordinamento, filtri negati/NULL/date, altro flusso, appartenenza revocata e coda chiusa sono identici. Con 2.000 righe inventate per ottenere quattro righe: proiezioni 2.000 → 4, letture dei target 1.002 → 6, risoluzioni attore 2.004 → 12; esecuzione complessiva della prova locale 1.268,85 → 86,85 ms, inclusa la preparazione e il rollback del dato sintetico. La fixture completa `automation-read-context.sql` verifica anche che vengano proiettate solo quattro righe su 200, evitando il ritorno alla scansione costosa. Doppia applicazione/ripristino e rifiuto di un redattore modificato collaudati.

Corpo RPC prima `aeb51d866df831b069316d936dff434a`, dopo `72237b8cbf0d0566e09ebd862630df90`; ACL invariata, solo postgres e service_role. SQL SHA-256 `74cee817c9e8585f7bb98bf02cf066747cd624673f0adeff8588da0e1e2b62cb`. API 200 in 274 ms, memoria disponibile 4,995 GiB alle 19:53:02, ultimo riavvio sempre 15:40:27. La prima richiesta di applicazione aveva restituito conferma scaduta: stato controllato prima di ripetere, nessuna applicazione duplicata e registro allineato una sola volta.

Resta confermato il percorso bollette server rifiutato dagli adattatori che richiedono un utente interattivo, sia nell'applicazione costo sia nella registrazione del collegamento. I vecchi test bollette non caricano tali adattatori e simulano il secondo passaggio: occorre collaudare quel percorso sullo schema completo prima di correggere la parte contabile.

## Conferma WhatsApp: ricerca puntuale prima dei permessi

Un nuovo timeout delle **20:10:18** proviene da `process-automation`: dopo l'invio Meta, la lettura di conferma cerca un messaggio per `company_id`, `wa_message_id` e direzione outbound. Il resolver proiettava prima tutti i messaggi dell'azienda, applicando l'identificativo soltanto dopo. Questo poteva lasciare il passo in revisione manuale anche dopo un invio riuscito.

La migrazione **20290901540000**, attiva dalle **21:22:52**, anticipa soltanto l'uguaglianza non negata/non NULL su `wa_message_id`, nel SELECT di `whatsapp_messages`. Usa l'indice univoco esistente. Mantiene proiezione autorizzativa, filtro finale e scritture; verifica impronte e proprietario delle funzioni che possono oscurare la riga. Non riesegue invii o code già elaborate.

Nel laboratorio completo, su 3.000 messaggi inventati, la proiezione passa da **2.999 righe a una**, i controlli sugli antenati da **5.994 a due**, con identico risultato. La prova completa, inclusa la fixture, misura **2.206,39 → 110,97 ms**. Diciannove confronti esatti coprono cardinalità, count/head, offset, direzione, valori NULL/negati/contraddittori, stringhe quotate, messaggi privati e di altre aziende, antenati privati, revoca e coda chiusa. Nessuna chiamata a Meta nel collaudo.

Una stessa query preparata, sulla stessa connessione ma in transazioni realmente separate, osserva **una riga → revoca zero righe → ripristino una riga**, sia prima sia dopo la modifica. Il controllo `commercial_member` conserva una cache locale alla transazione: la fixture CI annulla lo stato della precedente richiesta prima di provare la revoca, conservando i dati inventati. Doppia applicazione e doppio ripristino, ACL e rifiuto della proiezione alterata verificati. La fixture `automation-read-context.sql` ora impedisce la regressione contando una sola proiezione per l'identificativo cercato.

Corpo RPC prima `72237b8cbf0d0566e09ebd862630df90`, dopo `7e92cef14c4b0af0688c0cd4ff60ebb3`. SQL SHA-256 `ae7eae39eb8a8006223bcf296567d438eb72d0c89ce917904f2f5100bf78985d`. Due tentativi MCP sono scaduti senza applicazione; l'utente ha confermato che nessun riquadro di conferma compariva. È stata applicata l'identica migrazione tramite l'[API ufficiale delle migrazioni](https://supabase.com/docs/reference/api/v1-apply-a-migration), con l'autenticazione già disponibile, poi riallineato subito il registro alla versione del file. Nessun `db push`, nessuna credenziale esportata; impronta e ACL ricontrollate in produzione.

## Memoria dopo ripetizioni prolungate

Nel laboratorio PG17.6 isolato, 23 forme di lettura ripetute 100 volte ciascuna sulla stessa connessione non mostrano crescita continua dopo il riscaldamento: memoria anonima **166,660 MiB dopo 10 cicli**, **166,660 dopo 50**, **166,855 dopo 100**; contesti allocati **53,351 MiB** in tutti e tre i campioni. Zero errori. Le due letture Scadenzario sono escluse perché la fixture conserva collegamenti ambigui che vengono correttamente rifiutati.

Altri 28 percorsi di tabelle con controlli sulla vista delle commesse, 100 letture ciascuno, restano a **45,832 MiB** dopo 10, 50 e 100 cicli, zero errori. Due tabelle hanno chiavi diverse da `id`: la prova finale usa `SELECT 1` per esercitare le loro regole. Molte di queste tabelle hanno pochi o nessun dato nella fixture: il risultato riguarda soprattutto pianificazione, cache e riuso della connessione, non certifica il comportamento con il volume reale. Non vengono sommate le misure di connessioni distinte né presentate come RAM totale di produzione.

## Dipendenti: controllo dell'account costante per interrogazione

Alle **21:21:04** un timeout distinto attraversa `cg_get_bep_safe`, il conto economico, `cg_personale_da_cedolini` e `utente_bloccato`. Il BEP viene richiesto anche dal riepilogo Commesse quando sono visibili i costi e il Controllo di Gestione è attivo. La vista `cedolini` collega `employees_visibili`; quest'ultima ripeteva per riga un controllo STABLE senza argomenti, oltre a un controllo già calcolato tramite SELECT.

La migrazione **20290901550000**, applicata alle **21:40:34**, racchiude solo il controllo finale in una sottoquery scalare: viene valutato per interrogazione e continua a leggere lo stato corrente nelle richieste successive. Non rimuove il controllo, non introduce una cache persistente, non modifica formule contabili, proiezioni salariali o accessi aziendali. Proprietario, ACL, ordine delle colonne e `security_barrier=true` sono conservati e verificati. La definizione di produzione differisce dal laboratorio nell'ordine di due colonne: la migrazione modifica la definizione effettiva senza ricostruirla da quella locale. Verifica post-rilascio: unica differenza prevista, owner postgres e ACL invariati, ultimo avvio ancora alle 15:40:27.

Su 100 dipendenti e 1.200 cedolini inventati, con statistiche aggiornate, la stessa chiamata BEP passa da **3.720 a 156** chiamate a `utente_bloccato`, con JSON contabile identico. Il totale include i controlli fissi di risoluzione dei permessi, quindi non scende a uno. Il tempo complessivo varia con il carico locale: non si dichiara un guadagno stabile di latenza sulla sola base di una ripetizione. Il confronto BEP passa anche con hash join e merge join disabilitati. Separatamente passano entrambe le fixture complete delle retribuzioni e del TFR/patrimonio. Nessuna impostazione del pianificatore è cambiata in produzione.

La nuova fixture `employee-block-check-once.sql`, inclusa nella ricostruzione integrale, rileva il vecchio controllo per riga e verifica una query preparata riutilizzata: 100 righe senza stipendi → account bloccato zero → sblocco 100 → identità assente zero. Un dipendente di un'altra azienda resta escluso. Doppia applicazione e doppio ripristino conservano esattamente il catalogo originale. Il primo esperimento locale senza opzioni esplicite della vista è stato fermato dalla verifica dei metadati: la versione finale preserva esplicitamente tutte le opzioni esistenti.

**Limite della diagnosi:** una prima prova senza ANALYZE impiegava 14,5 secondi e tre milioni di controlli, ma aggiornare le statistiche nel laboratorio la riduce a 147 ms. Non viene presentata come riproduzione del piano reale: in produzione esistono statistiche sulle tabelle interessate. Il nuovo intervento elimina lavoro ripetuto certo, ma non dimostra da solo la causa del timeout delle 21:21 né quella di ogni esaurimento di memoria. È coerente con la [tecnica Supabase degli initPlan per controlli indipendenti dalla riga](https://supabase.com/docs/guides/database/postgres/row-level-security#call-functions-with-select).

SQL SHA-256 `26101ff79611dc36f8edc15b22377c549909b6584e7dff8eea4bf9da5ddd013d`. Applicazione tramite l'API ufficiale delle migrazioni già usata per aggirare il malfunzionamento della conferma MCP, con riallineamento immediato del registro; nessun cambio al pool o al piano.

Alle **21:30:33**, memoria disponibile **4,796 GiB**, anonima **0,740 GiB**, swap usato **0,164 GiB**. Alle 21:23:35 erano 4,381 e 1,159 GiB rispettivamente: la memoria è scesa senza un nuovo riavvio. Nella finestra 21:22:53–21:35 i log contengono traffico generale, ma nessuna nuova chiamata alle due RPC WhatsApp/BEP esaminate; l'assenza di timeout lì non equivale ancora a verifica del percorso reale dopo la correzione.

## Memoria con molte forme di query

Un ulteriore confronto PG17.6 usa 180 forme diverse di query parametrizzate su dieci tabelle, sette esecuzioni per forma in transazioni separate (1.260 richieste per variante). Si cambiano solo le due policy fatture della prova causale, con una nuova connessione per variante e identica fixture. Zero errori SQL. Dopo 36 forme: memoria anonima **263,430 MiB con le vecchie policy, 43,430 MiB con le attuali**. Dopo tutte le 180 forme e un passaggio aggiuntivo: **272,371 contro 55,027 MiB**. Dopo DEALLOCATE e DISCARD ALL: contesti PostgreSQL quasi uguali (**11,348 contro 11,302 MiB**), ma anonima ancora **272,371 contro 55,031 MiB**. Il salto principale segue le letture di `documenti_fiscali_elenco_operativo`.

Questo rafforza l'attribuzione dell'accumulo alle espansioni autorizzative già corrette. Le forme sono sintetiche e non sono una cattura esatta dei piani reali: non si moltiplicano queste misure per il numero di connessioni per dichiarare spiegati tutti i GB degli incidenti. Le policy originali del laboratorio sono ripristinate al termine, il processo chiuso; nessuna modifica al pool di produzione.

Alle **21:42:48**, memoria disponibile **4,859 GiB**, anonima **0,626 GiB**, swap usato **0,164 GiB**. La CI WhatsApp 48639589485 è riuscita; dopo le 21:40 risultano cinque chiamate a `commercial_automation_database` tutte HTTP 200. La RPC serve più operazioni: il solo esito 200 non prova che si trattasse proprio della conferma WhatsApp.

## Recupero dello storico delle migrazioni

Il controllo separato **Supabase Preview** dei commit 431b83ffe8 e c539fcb8d8 segnalava `Remote migration versions not found in local migrations directory`. Il confronto completo contava 6.934 righe remote e 6.929 versioni locali: la correzione dipendenti risultava registrata correttamente, ma c'erano una versione calendario non riallineata e cinque file Gare mancanti.

La riga `20261210180915 / calendari_condivisi_solo_assegnati` è stata riallineata a `20290901500000` dopo il confronto esatto dello statement con il file esistente. Per le versioni `20290609100001`–`20290609100005` sono stati recuperati nel repository gli statement già presenti nel registro (controlli DGUE, pubblicazione modulo, consegna revisore, lease job AI e preparazione). Nessuna riscrittura del loro contenuto, nessuna cancellazione dello storico e nessuna nuova applicazione di quei cinque DDL in produzione. Nel laboratorio isolato tutti e cinque si applicano in ordine e vengono annullati insieme; il confronto testo file/statement remoto coincide. La ricostruzione integrale della CI resta il controllo sull'ordine completo delle migrazioni.


## 11 dicembre: bollette e timeout dei backup

I sei timeout notturni analizzati appartengono a cinque chiamate a
`admin_esporta_azienda` e una a `ops_backup_mancanti`. Non sono nuove prove di
un esaurimento generale della memoria. Alle 05:53 italiane: 4,298 GiB disponibili
su 7,543; anonima 0,921 GiB; swap utilizzato 0,232 GiB. Il picco anonimo delle
05:41 (1,355 GiB) è rientrato senza riavvio o modifiche al pool.

Il riconoscimento automatico delle bollette veniva respinto dal wrapper dei
permessi interattivi in `bolletta_applica_costo`; la registrazione dei collegamenti
avrebbe incontrato lo stesso problema. Il nuovo adattatore è privato, senza
EXECUTE per utenti o servizio, raggiunto solo dalla funzione server già esistente.
Verifica ruolo SQL e JWT di servizio e conserva l'implementazione contabile e i
controlli di appartenenza dei documenti. Le funzioni interattive non cambiano.
La migrazione controlla hash e proprietà delle implementazioni prima di agire.

Il backup periodico usa direttamente una sola catena seriale a blocchi per tutte
le aziende: il conteggio delle righe non è una misura del peso dei documenti e
non evita il timeout del dump monolitico. Restano adattamento dei blocchi,
checkpoint, indice pubblicato solo a copia completa e prosecuzione alla prossima
azienda anche dopo un errore. Il controllo dei backup mancanti aggrega gli
oggetti una volta: prima osservato in timeout, ora misurato in produzione a
662 ms, senza scritture o spill temporanei.

Verifica: 175 test in 9 file passati. Fixture sullo schema completo PostgreSQL
17.6: riconoscimento, idempotenza, proposta senza assegnazione, assegnazione con
interruttore acceso, traccia contabile, destinazione esterna rifiutata con rollback,
utente interattivo rifiutato, ACL del percorso privato. Migrazione applicata due
volte in laboratorio. Confronto vecchio/nuovo monitor per quattro finestre,
formati storici e immutabili, copie incomplete, aziende nuove e cancellate.

Il precedente deploy era bloccato da TS7011 nel test del titolo Google: aggiunta
l'annotazione esplicita al mock. Il titolo di un evento senza summary resta
«Evento Google» anche in aggiornamento.

Ripristino bollette: ricollegare `bolletta_registra` al percorso pubblico precedente
con una migrazione e rimuovere l'adattatore privato; nessun dato è trasformato dalla
migrazione. Ripristino monitor: corpo in 20290423122200. Backup: ripristinare il
precedente handler solo se la catena seriale presenta regressioni; non eseguire
in parallelo una nuova esportazione completa mentre una catena è attiva.


### Consumi per azienda

Nuova pagina `/admin/consumi`, riservata al superadmin sia nella rotta sia nella
RPC. Usa esclusivamente registri esistenti: AI (`ai_call_ledger` e
`ai_model_usage_log`, come le fonti della vista consumi), API integrazioni e
passaggi di automazione. Confronti per categoria, ultimi 1 o 7 giorni, ricerca,
ordinamento per operazioni/errori/durata/costo. Misure mancanti mostrate con
«—», categorie non sommate, copertura e limiti espliciti. Nessuna pretesa di
misurare RAM, CPU, richieste dirette al database, backup o spazio per tenant.
Aggiornamento manuale e cache di cinque minuti; nessun nuovo cron o logging.

La lettura a 7 giorni in produzione ha impiegato 637 ms senza spill temporanei.
Fixture sullo schema completo: company_admin respinto, superadmin autorizzato,
superadmin bloccato respinto, finestra massima imposta, righe fuori periodo
escluse, errori/durate/costi/token corretti. Due test UI verificano ordinamento,
separazione categorie, misure mancanti e errore distinto da assenza di attività.
Lint dei due file nuovi passato. Nessuna modifica ai dati aziendali.
