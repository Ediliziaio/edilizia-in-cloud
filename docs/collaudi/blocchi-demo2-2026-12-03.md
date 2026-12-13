# Blocchi Commesse, Rapportini e Sopralluoghi — Demo Azienda 2

## Stato verificato dopo il rilascio

Il commit `f611f010d5c30e530952ad2460af2dacaa4a92a5` ha superato tutti i 20 gate della CI `47083010646`, compresi ricostruzione completa del database, protezione commerciale, tipi, lint e pubblicazione. Il frontend è stato pubblicato il 3 dicembre alle 11:29:03 italiane. Sul sito pubblico, con il normale account Demo Azienda 2, il collaudo ha completato 16 aperture: tutte le nove sezioni Commesse, due periodi, due dettagli, ritorno all'elenco e due pagine CRM, con zero errori JavaScript, zero HTTP inattesi e nessun messaggio di errore nell'interfaccia. Sono state controllate anche larghezze 375, 768, 1280 e 1920 pixel.

La prova pubblica del ritorno alla scheda mantiene lo stesso nodo della pagina visibile e le righe presenti, sia durante una verifica ritardata di 700 ms sia dopo un vero cambio di scheda. Chromium e WebKit hanno superato la medesima prova sul bundle locale con backend reale. Il primo collaudo pubblico non contava la ricerca perché il selettore del test era errato: non è usato come evidenza di quella funzione. Il collaudo successivo usa il nome accessibile del campo, richiede che esista e distingue le righe delle commesse dalle dodici righe della tabella del grafico.

Il difetto bloccante è corretto, ma i tempi dei numeri del riepilogo restano variabili: sul primo campione pubblico l'elenco è comparso a 3,16 s e «Da pagare» a 15,41 s. Non si dichiara che tutti i numeri arrivino entro 2–3 secondi. Il seguito del documento conserva le diagnosi e gli esiti intermedi, inclusi quelli falliti.

L'utente ha fornito un video di 144,82 secondi e schermate del 3 dicembre, confermando il contesto Demo Azienda 2 S.r.l. La verifica precedente era stata svolta sul primo demo e non dimostrava il funzionamento del secondo: il suo esito era stato comunicato troppo ampiamente. Il secondo demo contiene 215 commesse, 4.273 rapportini e 184 sopralluoghi. La nuova prova usa direttamente il normale account demo2, con sessione soltanto in memoria e senza modificare dati operativi.

## Baseline riprodotta prima della correzione

| Area | Prova | Risultato |
|---|---|---|
| Commesse | Apertura e osservazione per 35 secondi | Nessuna riga; letture orders_visibili e commesse_importi_finanziari HTTP 500 dopo circa 8 secondi |
| Rapportini | Mese dicembre 2026 | Errore visibile dopo 1,14 s; rapportini_costi HTTP 403 |
| Sopralluoghi | Apertura bacheca | Prima richiesta surveys in timeout; dopo retry righe a 16,78 s |
| Autorizzazione iniziale | Log nell'orario del video | Revisione HTTP 200 in meno di 0,1 s; comparsa transitoria dello stato di verifica |
| Opportunità e Contatti | Osservazione utente e collaudi precedenti | Non mostrano il medesimo blocco; da ricontrollare dopo il rilascio |

I log nella finestra italiana 06:42:30–06:47:30 mostrano 7 timeout di commesse_importi_finanziari, 6 di orders_visibili e 5 dinieghi di rapportini_costi. Non sono soltanto animazioni di caricamento: il database interrompe letture effettive. Il collegamento alla protezione per colonna mostrata nell'altra chat è confermato per il ramo Rapportini che legge ancora ordini e campi finanziari grezzi. Quella protezione viene mantenuta.

## Interventi del candidato

1. La verifica ricorsiva degli antenati richiamava due volte lo stesso padre con l'azione view_values. Il secondo controllo identico viene evitato quando l'azione corrente è già view_values: restano validazione dell'azienda, cicli, profondità e ogni altro permesso. La matrice sintetica confronta l'algoritmo originale e quello nuovo per quattro attori, documenti e azioni.
2. La lettura finanziaria dell'elenco calcolava i crediti anche per 207 commesse che non li restituiscono. Ora il lettore fiscale riceve soltanto gli 8 appalti a misura. Formule e ripartizioni dei documenti condivisi restano nelle funzioni precedenti. Il test confronta i risultati e forza un errore sui calcoli superflui: il vecchio lettore fallisce, quello nuovo continua a restituire tutte le righe.
3. La lettura mensile dei costi dei rapportini aveva azienda nulla nel dispatcher: una configurazione appartenente a un'altra azienda poteva selezionare il ramo invoker, incompatibile con le colonne protette. Dispatcher e guardia usano l'azienda effettiva. Per il ramo invoker uno stretto ingresso privato applica esplicitamente azienda, blocco, moduli, visibilità d'ufficio e commerciale; costi e presenze vengono mascherati come prima. Nessun GRANT sulle tabelle grezze.
4. La schermata iniziale conserva il controllo di accesso e mostra un normale scheletro di caricamento, senza la scritta transitoria “Verifica autorizzazioni…”. Gli errori e il pulsante Riprova restano espliciti.
5. I sopralluoghi propagano la cancellazione a tutte le letture e hanno un'attesa massima di 20 secondi senza ripetizioni automatiche che prolungano lo scheletro. La correzione del calcolo ricorsivo serve a eliminare il timeout del database, non viene sostituita dal solo timeout client.

## Verifiche prima della pubblicazione

| Controllo | Esito nella fotografia del candidato |
|---|---|
| Interfaccia, cache, revoca, rapportini, importi, sopralluoghi | 87 test passati |
| Matrice SQL antenati | Decisioni identiche fra originale e nuovo; prova locale circa 4,17 ms contro 2,28 ms sul piccolo grafo sintetico |
| Rapportini admin/staff/costi mascherati/risorsa riservata/azienda estranea | PASS nel clone sintetico |
| Formule, NC e incassi condivisi delle correzioni precedenti | Entrambe le fixture precedenti PASS |
| Permessi | SELECT grezza orders e colonne costo dei rapportini ancora negata; ingresso privato negato all'anonimo |
| Storico completo, produzione e tempi finali Demo2 | Da verificare nella pipeline completa e sul sito reale; nessun esito anticipato dichiarato |

La migrazione è nuova e atomica, successiva allo storico 20290807110000. Nessuna versione applicata viene modificata. Il clone storico usato per le prove mirate non accetta un contratto di una delle 35 routine della migrazione precedente: tale allineamento è stato annullato e non aggirato. Il replay completo della CI sul candidato è richiesto prima dell'applicazione online.

Non vengono inviate fatture, messaggi, pagamenti o modifiche ai documenti del demo. Il verbale finale deve contenere misure reali del secondo demo e distinguere il primo, i diversi profili e le sezioni effettivamente collaudate. Restano distinti gli avvisi pregressi del lint e delle dipendenze descritti nel precedente verbale: nessuna dichiarazione universale di assenza di bug.

## Primo intervento applicato e secondo affinamento

Il candidato 8654f0817 ha superato tutte le 18 verifiche della pipeline 47048733996; la migrazione 20290807113000 è stata applicata dopo un dry-run della sola versione e controlli dello SHA. Con il normale account demo2, le 215 identità delle commesse si leggono in 588 ms, i dati finanziari di 200 commesse in 156 ms e i 14 costi dei rapportini di dicembre in 91 ms, tutti HTTP 200. Azienda estranea, anonimo e tabella grezza sono correttamente respinti. La lettura di 184 sopralluoghi resta vicina al timeout (7.559 ms): il collaudo non è quindi considerato chiuso.

La successiva migrazione 20290807114000 evita l'espansione della medesima verifica dei diritti in ogni colonna della vista finanziaria. Nel clone con 200 commesse, la lettura completa passa da 83,49 a 24,00 ms, con le stesse colonne, opzioni, proprietario e ACL. Affina inoltre il controllo ricorsivo calcolando insieme la decisione richiesta e quella sui valori: ogni sottografo è attraversato una volta, con le due decisioni ancora distinte. Il riferimento precedente resta privato e non eseguibile dai client. La matrice confronta entrambi gli algoritmi, includendo un antenato che consente la lettura ma nega i valori economici; la negazione viene conservata. Nessuna cache dei permessi viene conservata fra richieste.

Anche per questo secondo intervento sono richiesti replay completo, test dei ruoli e ripetizione del video sul demo2 reale. I tempi locali non sono utilizzati come stima del risultato online.

## Ulteriore collo di bottiglia isolato sul contesto reale

Anche il candidato a82c299f6 ha passato tutte le 18 verifiche; la sola migrazione 114000 è stata applicata con dry-run e catalogo verificati. La prova della pagina completa conserva però due timeout di orders_visibili e le prime righe a 18,54 s; i sopralluoghi arrivano a 8,30 s. I rapportini funzionano a 1,68 s. Le letture API con poche colonne non costituiscono quindi una prova sufficiente del problema del video.

Un EXPLAIN con il ruolo authenticated e la stessa azienda misura 6.612 ms sui 184 sopralluoghi. Il profilo delle singole guardie isola 6.425 ms nel controllo dei metadati degli allegati; le altre guardie commerciali richiedono circa 32 ms ciascuna. Il tracciamento limitato alla transazione rileva 120 riferimenti a file, 141 registrazioni, 2.547 chiamate di commercial_storage_source e 3.690 verifiche degli antenati. Sono conservati i piani e i tempi, senza sessioni o credenziali.

La migrazione 20290808093000 riutilizza le risposte già calcolate soltanto all'interno della decisione sul singolo oggetto. La memoria è un JSON passato fra chiamate private e parte vuota ad ogni ingresso: nessuna cache di sessione o di autorizzazione persistente. La chiave comprende attore, tipo e identità della fonte, azione, azienda, profondità e cammino completo. Restano tutti i controlli sui link, sugli oggetti in staging e sull'azienda. I due esiti già prodotti dal controllo antenati vengono consumati insieme. I nuovi ingressi e i riferimenti precedenti sono privati e non eseguibili dai ruoli client; proprietari, ACL e configurazione delle routine esistenti sono preservati.

Il laboratorio confronta 6.720 risposte JSON identiche fra originale e candidato, oltre ai percorsi con registrazione doppia, risorsa riservata, altra azienda e staging scaduto. Comprende utente bloccato, anonimo, azioni diverse, limite di profondità, cammini già visitati, un ciclo fra commesse e un riferimento a sé stessa. Le prove precedenti su rapportini e mascheramento degli importi restano attive. Il candidato non è dichiarato risolutivo finché la pagina reale non viene riprovata dopo il rilascio.

## Allineamento delle migrazioni concorrenti

DDT cumulativi 20290808090000 e crediti a misura 20290808091000 sono stati recuperati senza riesecuzione. La chat responsabile ha poi riconciliato la versione temporanea 20261203070717 nella versione canonica 20290808092000: il ledger attuale contiene soltanto quella canonica. Questo ramo elimina quindi il file temporaneo importato e ripristina la versione canonica identica a main. Non effettua riparazioni ulteriori del ledger. Le migrazioni di questo intervento già applicate (113000, 114000 e 093000) restano immutate.

## Causa della pagina Commesse identificata sul piano SQL reale

La query PostgREST completa espandeva rate, materiali e addetti di **118 commesse prima di ordinare e limitare alle 20 righe richieste**. Con il vero ruolo authenticated del demo2 il piano richiede 8.471,723 ms e supera il limite del database. I rami principali costano circa 3.760 ms per gli addetti, 2.286 ms per le rate e 1.993 ms per i materiali; la lettura delle commesse con cliente e stato richiede circa 109 ms.

Il lettore ora determina prima gli ID della pagina con gli stessi filtri e conteggio, quindi richiede i dettagli soltanto per quegli ID espliciti, in lotti massimi di 50. Mantiene ordinamento, filtri sul cliente, azienda, righe eliminate e RLS in entrambe le letture; una riga revocata fra le due richieste viene omessa. Anche le esportazioni raccolgono gli ID prima dei dettagli. Un semplice IN con sottoquery non risolve: nel piano reale il filtro veniva applicato tardi.

Nella stessa fotografia REPEATABLE READ READ ONLY, il corpo completo restituito dalla query originale e da quella con 20 ID espliciti ha identica impronta MD5 `04ef6519d4c10731076b032a59d963ca`, stesso totale 118 e stesse 20 righe. Il piano corretto richiede **649,433 ms**, circa 13 volte meno. Questa è una misura del database: il tempo della pagina completa viene verificato separatamente nel browser.

La tabella delle ore di Marginalità usava lotti di 200 commesse: 2.155 righe elaborate prima del limite e circa 10 secondi, con timeout. I lotti di 50 conservano tutte le righe tramite la paginazione esistente; il piano misurato scende a circa 2,54 secondi. Nessuna formula o autorizzazione viene cambiata.

## Lampeggi tornando alla scheda e salvando permessi di un collega

La verifica al ritorno nella scheda mantiene la pagina già autorizzata montata e visibile, temporaneamente inerte. Non elimina bozze o scroll. Una revoca confermata, un errore o un cambio identità continuano a chiudere e ripulire i contenuti; i portali restano protetti durante la verifica.

La nuova migrazione 20290808140000 aggiunge soltanto metadati advisory alla revisione commerciale. Un UPDATE di staff_permissions con identità e azienda immutate può indicare il singolo collega interessato: soltanto la revisione successiva contigua, con marker uguale alla revisione e utente diverso dall'attore, evita la purga globale dell'interfaccia. Ogni evento viene comunque verificato sul server. Modifiche proprie, INSERT/DELETE, cambi di azienda o identità, revisioni saltate e marker vecchi conservano il comportamento prudente. Grant, RLS e incrementi della revisione restano invariati. Nessun intervento su creazione/cancellazione account, helper system_writer o RPC di competenza delle altre chat.

## Verifiche del candidato finale

109 test mirati in 9 file passano, compresi trigger PostgreSQL/PGlite, revoca propria e di altri utenti, eventi durante una lettura in corso, errori, filtri, conteggi, esportazione e righe revocate fra le due fasi. Typecheck completo: zero errori; lint dei file modificati: zero segnalazioni. Build completa Node 24 riuscita in 55,32 secondi entro il limite RSS di 8 GiB; il primo tentativo con heap 4 GiB era insufficiente e non è contato come successo. Il collaudo browser e i gate completi del commit finale sono ancora in corso: il documento non certifica ancora il rilascio o la risoluzione di tutte le sezioni.

## Ulteriori letture emerse dal collaudo browser

La prova dell'intera pagina ha dimostrato che il fix dell'elenco da solo lasciava il riepilogo globale troppo pesante. Anche per il riepilogo e il confronto annuale ora si selezionano gli ID prima dei dettagli, in lotti da50 e al massimo due richieste in parallelo. Il filtro del primo livello non attende più la mappa asincrona delle generali: evita di annullare la prima richiesta e ripartire quando la mappa arriva. Filtri e risultati finali restano gli stessi.

Marginalità leggeva inoltre tutte le presenze dell'azienda per classificare i dipendenti, mentre quasi tutti sono già classificabili dall'anagrafica. Le assegnazioni vengono lette soltanto per i profili legacy per cui cambiano la classificazione, con gli stessi filtri aziendali e ordini non cestinati. Tabella principale, struttura e note CdG vengono lette in sequenza, anche aggiornando manualmente.128 test integrati in13file passati; lint senza errori e cinque avvisi preesistenti nei file toccati. I test nuovi sono inclusi nella pipeline.

Il browser Chromium del candidato conferma pagina visibile e stesso nodo main durante verifica forzata di700ms e dopo cambio reale di scheda. Nessun remount, righe preservate. La prova in quel momento era sul bundle locale con backend reale: non viene presentata come prova del frontend online.

La migrazione150000 sostituisce le ripetute preparazioni SQL delle letture interne con piani statici e unisce nel medesimo cammino le due decisioni azione/valori. Non conserva decisioni tra richieste. Quattro contratti funzione (owner,ACL,config,firma,volatilità) e schema privato vengono verificati prima/dopo, i nuovi helper restano privati e non eseguibili dai client. Nel clone isolato di PostgreSQL, oltre alle6720decisioni originali, sono passati129600confronti JSON,129600intersezioni indipendenti azione/valori,346lookup,270percorsi/gruppi/staging e6vere chiamate helper negate. Il candidato deve ancora passare il replay completo e la nuova verifica browser online prima di essere dichiarato risolutivo.

## Ultimo affinamento delle riletture finanziarie

Il controllo della revisione finanziaria non comprendeva quattro lettori pesanti nel proprio conteggio delle richieste attive: costi da pagare, margini del perimetro, margini delle figlie fuori pagina e dettagli dell'elenco. Poteva quindi avviare un'altra rilettura mentre quelle precedenti erano ancora in corso. Gli stessi quattro lettori non venivano invalidati da quel controllo, con il rischio di numeri vecchi dopo un aggiornamento finanziario.

Ora partecipano al medesimo controllo. L'aggiornamento marca stale tutti i lettori finanziari e rilegge quelli attivi ed abilitati uno alla volta, dando precedenza all'elenco. Include gli osservatori nati durante il passaggio, lascia dormienti quelli disabilitati o inattivi e non cancella le richieste condivise. La revisione viene accettata soltanto dopo un giro completo riuscito; errore, sospensione, budget esaurito, pagina nascosta o cambio identità lasciano la revisione da riprovare. Non viene eliminata la prima verifica della revisione e non cambia alcuna formula, sorgente o autorizzazione. La sequenza riguarda le riletture di questo controllo, non pretende di serializzare ogni richiesta dell'applicazione.

57 test integrati in sei file e lint mirato passano. La build completa è riuscita; il controllo dei tipi viene eseguito dopo aver incluso il commit concorrente `a673f186f`, senza alterare la baseline. I nuovi test utilizzano il vero QueryClient della versione bloccata 5.100.14 e verificano sequenza, errore, revoca, cambio identità durante risposta tardiva, focus concorrente, cache inattive, osservatori nuovi, budget e ripetizione della revisione fallita.

Sul bundle candidato con backend reale, il secondo collaudo ha completato ricerca senza risultati, ripristino, due dettagli, ritorno, quattro larghezze e CRM senza errori. L'elenco iniziale compare fra 2,49 e 3,69 s nei campioni SPA; il primo totale fra 9,78 e 13,23 s. Una prova con ricaricamento completo ha impiegato 19,08 s per il totale: viene conservata e non scartata. Queste misure non sono una garanzia di latenza costante e non costituiscono ancora prova della pubblicazione di questo affinamento.

L'ultima modifica permette al lettore dei costi al massimo due lotti contemporanei, mantenendo il limite server di 100 ID, le stesse sorgenti e l'ordine originale della somma. Tre ulteriori prove controllano 213 righe con risposte invertite, revoca con risposta tardiva e abbandono del lettore: nessun totale parziale e nessun terzo lotto avviato dopo errore o cancellazione. Il gruppo integrato finale comprende 53 test in otto file, tutti riusciti; il controllo dei tipi dell'ultima modifica con le dichiarazioni ambienti originali e il lint mirato passano. La build completa richiede 80,56 s e un picco RSS di 7,47 GiB, senza superare il limite di 8 GiB. Nel campione browser finale il totale resta identico a 957.334 euro e non ci sono errori, ma elenco e totale richiedono rispettivamente 6,34 e 16,09 s mentre anche letture di configurazione prima rapide impiegano 2–3 s: questo campione non dimostra un miglioramento di latenza e viene riportato integralmente. Il vantaggio verificato del cambiamento è limitare l'accumulo delle riletture e ridurre le attese seriali; non si promette una soglia di tre secondi per tutti i totali.

## Incidente del database distinto dal codice

Il database ha effettuato un riavvio non pulito alle 11:20:37 italiane del 3 dicembre: `pg_postmaster_start_time` e i log riportano interruzione, recupero automatico e rifiuto temporaneo delle connessioni durante l'avvio. Nella stessa finestra anche semplici letture SQL dal canale di gestione scadevano. Questa chat non ha avviato riavvii, modificato risorse o impostazioni del server. I log raccolti non identificano la causa: non si attribuisce il riavvio alle altre chat o a una migrazione senza prova. Dopo il recupero il collaudo pubblico completo è riuscito. Non vengono eseguiti test di carico in produzione.

Le migrazioni 140000 e 150000 risultavano già applicate quando è stato eseguito il controllo manuale. Le altre chat hanno confermato di non averle applicate. È presente un ramo Supabase di produzione collegato a main; l'applicazione automatica tramite integrazione GitHub è una spiegazione plausibile, non una causalità dimostrata. I corpi e i contratti online sono stati verificati; non è stato ripetuto SQL già applicato e non è stato eseguito un db push globale.

## Verifica del rilascio e annullamento effettivo delle richieste

Il rilascio condiviso `4f9202e759d47120b24fa70ad7a0ee4e70d1bd17`, che contiene l'affinamento finanziario `d1ef7f96d`, ha concluso tutti i 20 job della CI con successo ed è stato pubblicato. Nel browser Chrome stabile installato, con protocollo predefinito e nuova sessione Demo2, le prime 20 righe sono apparse in 3.109 ms e il totale da pagare in 10.207 ms, invariato a 957.334 euro; nessun errore JavaScript. Un campione precedente del Chromium di test era molto più lento: non si attribuisce per questo il problema a HTTP/3, che nel Chrome stabile ha funzionato normalmente.

Un'ulteriore regressione riproducibile riguardava il controllo `commercial_access_revisions`: TanStack annullava la query, ma il segnale non era inoltrato al trasporto PostgREST. Ora `.abortSignal(signal)` interrompe anche la fetch del controllo precedente al cambio identità o alla revoca. I controlli delle autorizzazioni e le condizioni per riaprire i contenuti restano gli stessi.

Il test usa il vero client Supabase/PostgREST con una fetch controllata, senza traffico verso la produzione. Sul codice precedente fallisce perché il segnale è assente. I tre casi coprono cambio identità, revoca durante una richiesta in corso e recupero dopo errore 403; verificano anche purga dei dati privati e azzeramento della bozza dopo revoca. Insieme alle regressioni esistenti: 28 test in quattro file passati, typecheck completo zero errori e lint senza errori. Build completa riuscita in 152,19 s, picco RSS 6,42 GiB entro il limite di 8 GiB. Il glob commerciale già presente nella CI include automaticamente il nuovo test.

Questo fix interrompe richieste abbandonate; non dimostra da solo la risoluzione di ogni rallentamento. Nella finestra 12:14–12:17 del 3 dicembre sono documentati anche timeout simultanei di sorgenti indipendenti e pressione sulla memoria del database. Alle 12:15 i processi usavano 6,31 GiB e lo swap era circa 1 GiB. Il totale RAM del 98,6% comprende anche cache recuperabile e non basta, da solo, a giustificare un aumento di risorse. Nessun aumento del server, costo, riavvio o cambio di impostazioni è stato applicato da questa chat.

## Catene semplici nelle aziende senza governo commerciale

La sentinella globale del governo commerciale è attiva se una qualunque azienda ha regole o calendari configurati. Le righe figlie senza `company_id` esplicito entravano così nel cammino completo anche per Demo2 e Renova, entrambe senza governo commerciale attivo. Nel campione delle 20 commesse Demo2 più recenti, 17 non hanno parent commerciali diretti. La migrazione `20290808190000` evita il cammino completo soltanto quando una singola catena di parent effettivamente letti per chiave primaria conduce alla stessa azienda priva di governo. Il solo `company_id` dichiarato nel JSON non abilita la scorciatoia.

Ogni parent deve avere una propria azienda coerente; la visita si ferma dopo 12 lookup. Righe cancellate, ambiti commerciali, sezioni, grafi ramificati, cicli, riferimenti non risolti e dati malformati ricadono nel controllo completo. Il ramo globale spento preesistente è conservato integralmente. Non vengono memorizzate righe o decisioni e non vengono introdotte chiavi di sessione per ID di parent.

La V2 ha superato 3.130 confronti locali e 3.146 confronti indipendenti, comprese decisioni su valori, aziende incrociate, revoche e azioni non standard. Sul PostgreSQL 17 nativo, con funzioni reali e ruolo `authenticated`, il pacchetto canonico passa altri 2.340 confronti; due apply idempotenti, nove corpi alterati intenzionalmente rifiutati, tre vere chiamate all'helper negate e rollback finale sono verificati. La migrazione conserva l'intera riga di catalogo del guard pubblico salvo il corpo, oltre a schemi e otto dipendenze; rifiuta il rilascio se uno dei corpi verificati diverge. Il nuovo helper è privato e privo di EXECUTE per i ruoli client. La fixture nativa è inclusa nella ricostruzione completa della CI.

Nel benchmark indipendente di 1.000 chiamate sintetiche, il guard passa da 182,189 a 53,118 ms con sentinella globale attiva; con sentinella spenta resta circa 7 ms. Questi tempi misurano il guard locale, non una pagina o la memoria del database ospitato. La verifica online e il replay completo del nuovo pacchetto restano necessari per dichiararne il beneficio reale.

## Blocco di aggiornamento segnalato alle 15:05

Il commit `560812a58bebfcd38cdb77d0294f73c8e1e62c43` ha concluso tutti i 20 job della CI con successo. La 190000 risulta registrata nella versione canonica e con i corpi attesi, senza un apply manuale da questa chat. La ricostruzione completa comprende la nuova fixture nativa e passa.

La telemetria precedente al riavvio mostra errori di importazione dei moduli: dalle 15:01 alle 15:10, 75 eventi su `campoRoutes-C1HGwtvD.js` e 30 su `companyRoutes-DhYyQWTm.js` nelle pagine aziendali. Gli eventi sono conteggi, non utenti distinti. L'importazione reale del vecchio modulo Campo nel Chrome installato fallisce; la console indica MIME `text/html`. Anche quando la richiesta HTTP diretta riporta 200 e un tipo JavaScript, il corpo ricevuto inizia con HTML: lo stato HTTP da solo non certifica un asset valido. Gli indirizzi delle versioni precedenti non sono tutti presenti nel nuovo deployment e incontrano il fallback della SPA.

Separatamente, l'utente ha avviato un riavvio di Supabase. Il nuovo postmaster risulta avviato alle 15:13:22 italiane; nel campione successivo ci sono 43 connessioni, nessuna query client attiva e nessuna attesa per lock. I log 15:14–15:17 non mostrano errori server. Il riavvio non elimina i riferimenti ai moduli che sono già nella memoria dei browser.

Il recupero aveva due difetti riprodotti in un browser locale: attesa senza scadenza delle API service worker/cache e ricaricamenti senza limite quando sessionStorage era indisponibile. Il recupero Vite e quello React ora condividono tre tentativi in cinque minuti, con un contatore validato nell'URL come ripiego allo storage. La pulizia può ritardare la navigazione al massimo di 1.500 ms. Timer e prenotazioni vengono annullati su reset o smontaggio; una callback tardiva non può ricaricare una pagina già sana. Un click esplicito può riprovare dopo una navigazione annullata. Nessuna modifica a login, token, permessi, dati o impostazioni del server.

La revisione indipendente della patch è favorevole. I test dell'agente comprendono 53 casi riusciti, con cinque regressioni React montate; la ripetizione del gruppo principale in questa chat comprende 47 casi riusciti. La controprova della deadline sul codice precedente fallisce in sei casi. Nel browser isolato, chunk sempre assente e storage negato si fermano dopo tre navigazioni; le corse Vite/React producono una sola navigazione. Lint senza errori, build Vite/PWA riuscita in 121,92 s con picco RSS di 6,70 GiB. La verifica completa dei tipi e i gate del nuovo commit devono ancora concludersi prima di dichiarare il nuovo frontend online.

Una scheda già ferma nel codice precedente può richiedere un primo aggiornamento forzato per acquisire la correzione; una pubblicazione non sostituisce il JavaScript già in memoria. Questa limitazione è stata comunicata all'utente. Il fix impedisce il blocco del recupero, ma non costituisce da solo una garanzia sui tempi dei riepiloghi contabili.
