# Servizi per le imprese · fasi 1–5

Prova integrata in Edilizia in Cloud, solo in sviluppo. La sidebar e la griglia App portano a /azienda/servizi. Il Super Admin usa /admin/servizi-imprese. La pagina anteprima.tsx è un selettore locale dei profili.

## Avvio sul Mac del laboratorio

Con Colima attivo e i container di prova già predisposti, se le porte sono spente eseguire `bash ~/EIC-Piano-Servizi/lab/riavvia.sh`. Le sessioni di prova sono automatiche su loopback. Non esporre in rete e usare esclusivamente dati fittizi.

- [Edil Aurora](http://127.0.0.1:58984/entra) per consultare i servizi, inviare la richiesta, allegare un documento e seguire gli aggiornamenti.
- [Super Admin](http://127.0.0.1:58985/entra) per configurare il catalogo o gestire una pratica. Aprire Dettagli per assegnare la pratica, cambiare stato, aggiungere una nota interna, proporre un preventivo o consegnare un file.
- [Cantieri Verdi](http://127.0.0.1:58986/entra) per verificare la separazione tra le aziende.

## Database e verifiche

Richiede schema EiC, utenti e aziende esistenti, GoTrue, PostgREST e Vite con URL Supabase locale. Su un database di prova nuovo caricare locale.sql e poi fasi.sql, partner.sql e accessi.sql con psql e ON_ERROR_STOP=1. Se si parte dalla prima versione del laboratorio applicare fasi.sql, partner.sql e accessi.sql. La RPC servizi_v2 sostituisce servizi_locali. I file SQL rimangono separati dalle migrazioni distribuite. La patch sorgente non include il gateway locale, gli utenti o le credenziali.

Il collaudo SQL richiede le identità sintetiche specifiche del laboratorio. Eseguire collaudo.sql con ON_ERROR_STOP=1 e controllare il rollback finale. Per i test frontend usare `node_modules/.bin/vitest run src/test/logic/{adminNav,serviziImpresa,sidebarMenuStability}.test.ts`.

## Limiti della prova

- Accesso per amministratori aziendali e Super Admin. Deleghe e personale da verificare separatamente.
- Le bozze aziendali vivono in memoria senza file. I recenti sono locali e i preferiti sono sul database. I suggerimenti per cliente, cantiere, dipendente e fattura usano fino a 100 record accessibili per elenco. Si salvano come testo modificabile.
- Documenti PDF, PNG e JPEG fino a 2 MB per file in PostgreSQL privato, scaricabili via RPC. Nessuna scansione antivirus. Prima della produzione rivalutare Storage, paginazione e distribuzione delle immagini.
- Aggiornamento al ritorno sulla scheda e ogni 15 secondi se visibile, sospeso durante la modifica del catalogo o la compilazione. Nessun canale Realtime.
- I prezzi sono dimostrativi. Stati di pagamento e commissioni sono gestionali. Pagamenti, notifiche esterne e invii ai fornitori sono esclusi.
- Durante il ripristino locale dello schema generale è stata mantenuta la funzione GraphQL dell’immagine. Il trigger di riallineamento della vista opportunità non si è installato per una differenza di proprietario. Questi percorsi non fanno parte del collaudo Servizi.

## Fase 5 · Portale partner

[Apri Tecnico ENEA](http://127.0.0.1:58988/entra) e [Apri Edilizia Legale](http://127.0.0.1:58989/entra). Sono profili GoTrue locali separati, associati per ID utente ai partner p0 e p1 nel laboratorio. Per ricreare il laboratorio, dopo il caricamento iniziale usare lo script locale partner.mjs nella cartella lab prima di partner.sql. Non vengono inviati inviti. Per i nuovi partner usare la procedura seguente.

1. Da Edil Aurora invia una pratica ENEA con un indirizzo riconoscibile e una scheda tecnica di prova.
2. In Super Admin apri Richieste, Dettagli, Gestione interna. Seleziona Tecnico ENEA, attiva la condivisione e salva. Cambiare partner azzera la spunta. Togliere la spunta e salvare revoca l’accesso per le successive richieste al server.
3. Nel portale tecnico apri la pratica e scegli Prendi in carico. Per chiedere integrazioni scrivi un messaggio e usa Richiedi integrazione. Dopo la risposta dell’impresa scegli Riprendi lavorazione. La presa in carico richiede uno stato compatibile e il passaggio In lavorazione abilitato nel servizio.
4. Carica un documento finale di prova e scegli Consegna documento. L’azienda lo trova in Le mie richieste, Dettagli, Cronologia e documenti. La pratica consegnata resta consultabile dal partner fino alla revoca.

La condivisione include risposte, messaggi pubblici e relativi allegati anche precedenti all’assegnazione. Le note interne, i costi e gli eventi di preventivo non sono esposti al partner. Il portale legge le variazioni ogni 15 secondi mentre è visibile e offre un aggiornamento manuale. Un file già scaricato rimane sul dispositivo. Usare collaudo-partner.sql sul solo database locale per provare isolamento, allegati privati, richiesta di integrazione, consegna e revoca in una transazione con rollback.

Il launcher del laboratorio usa vite.locale.ts per limitare la scansione Tailwind alle schermate interessate. Per le altre aree del gestionale usare la configurazione Vite standard. Il gateway del Mac inoltra la porta 58988 al tecnico e la 58989 al secondo partner. L’accesso automatico è riservato ai profili dimostrativi del laboratorio.

## Nuovi partner e credenziali

In Super Admin aprire Partner e Nuovo partner. Inserire nome ed email di prova, scegliere i servizi e lasciare selezionata la creazione dell’accesso. Un servizio ha un solo partner predefinito. Scegliere un servizio già assegnato cambia il referente per le nuove richieste. Le pratiche precedenti e la loro condivisione rimangono invariate.

Il gateway locale carica credenziali.cjs sul solo endpoint POST /credenziali-partner della porta 58985. Verifica la sessione del Super Admin tramite PostgREST, crea un account GoTrue confermato con una password casuale e lo associa al partner tramite l’ID di autenticazione e i metadati amministrativi. La chiave di servizio rimane nel gateway. Nessun invio email. Il salvataggio del catalogo precede la creazione dell’account. In caso di timeout riaprire lo stesso partner e ripetere l’attivazione. Un account estraneo con la stessa email non viene associato.

Copiare il codice e aprire il [portale partner](http://127.0.0.1:58990/entra). Scegliere Primo accesso, inserire il codice e impostare una password di almeno 12 caratteri. Usare Esci per cambiare account. Per gli accessi successivi usare email e password. Per reimpostare la password generare un nuovo codice dalla scheda partner. Per sospendere l’accesso togliere la spunta Abilita accesso al portale e salvare. I profili automatici di prova sulle porte 58988 e 58989 sono separati.

La verifica locale collaudo-accessi.sql controlla i permessi, il cambio di assegnazione, la protezione degli account esistenti e la sospensione. Usare solo dati sintetici. Il laboratorio include un accesso dimostrativo automatico al Super Admin e deve rimanere su loopback.

Sul database dedicato del laboratorio, per la lettura dello schema PostgREST, il ruolo authenticator usa statement_timeout di 300 secondi e JIT disattivato. La configurazione è limitata al database postgres di eic-servizi-pg. L'applicazione delle modifiche allo schema può richiedere alcuni minuti su una macchina sotto carico.

### Collaudo locale delle consegne

Il laboratorio usa il gateway su 127.0.0.1:58980. Solo in sviluppo con questo URL le richieste di accesso, profilo, ruoli e servizi_v2 hanno un limite di 80 secondi. Il gateway attende fino a 90 secondi. Il container locale eic-servizi-auth-locale ha limiti di 75 secondi per la richiesta e 60 per il database. Gli script auth-locale.sh e riavvia.sh sono nella cartella locale EIC-Piano-Servizi/lab, separati dal repository. La patch da sola non configura Docker.

1. Nel Super Admin crea un partner su un servizio disponibile e abilita l'accesso. Copia il codice senza salvarlo nei log.
2. Attiva il portale con il codice, esci e prova l'accesso con la password scelta.
3. Dall'azienda cerca il servizio, compila il modulo e invialo. Verifica che si apra la nuova pratica.
4. Dal Super Admin controlla il destinatario, abilita la condivisione della pratica e salva.
5. Dal portale prendi in carico, allega un PDF di prova e conferma la consegna.
6. Dall'azienda scarica il documento dalla pratica e confrontalo con l'originale. Controlla anche il collegamento nel catalogo.

Le prove usano Edil Aurora per i servizi tecnici e Cantieri Verdi per Assicurazioni. Per ripetere il primo accesso con un partner già attivo, genera un nuovo codice dalla scheda partner.

### Dipendenze della sidebar locale

Applicare al database dedicato anche la migrazione 20300201110000_menu_ordine_personale.sql per leggere i preferiti con il loro ordine. Nel laboratorio il caricamento dei permessi ha un limite complessivo di 45 secondi per includere le letture successive al resolver.

Il gateway in EIC-Piano-Servizi/lab usa funzioni-locali.cjs per lo stato TOTP e per inizio, aggiornamento e fine delle sessioni. Verifica l'utente con GoTrue e usa il database locale. La configurazione di nuovi fattori TOTP non è implementata nel laboratorio. Il filtro dei percorsi amministrativi GoTrue riguarda solo Auth. Il registro admin_audit_log passa da PostgREST con il token del chiamante.

### Catalogo selezionato e pulsanti contestuali

Sul laboratorio già configurato eseguire posizioni.sql e, una volta sola, catalogo-locale.sql. Il secondo script conserva la prima fotografia delle schede in eic_servizi.prima_selezione, sospende dieci schede demo e aggiorna descrizioni e posizioni iniziali delle altre dieci. Ripeterlo sovrascrive le scelte di pubblicazione e posizionamento effettuate successivamente. Richieste e documenti sono indipendenti dalla pubblicazione.

Le tre schede API sono simulazioni locali. I prezzi sono quelli del listino dimostrativo. La richiesta viene registrata per il Super Admin senza chiamare Openapi, acquistare documenti, eseguire firme o inviare PEC. I pulsanti usano la funzione servizi_pulsante che controlla azienda, ruolo e disponibilità. Dopo regole-pulsanti.sql viene scelta la regola disponibile più specifica. La pagina di destinazione mantiene i permessi previsti dal gestionale.

### Visura ordinaria delle società di capitali

Applicare visura.sql dopo le migrazioni locali precedenti. Il gateway su 58980 deve inoltrare /functions/v1/visura-test al modulo server visura.cjs con req, res e il lettore di segreti locale. Il laboratorio è già configurato. La funzione SQL di elaborazione è riservata al ruolo di servizio. Il gateway verifica l'utente con GoTrue e il database verifica autore, impresa, ruolo e tipo di pratica.

Il laboratorio isolato legge solo OPENAPI_IT_TOKEN_SANDBOX dall’ambiente del server. Non copiare segreti dal Vault remoto. In assenza di credenziali di test è disponibile solo il facsimile. Non usare variabili VITE per i segreti. Per la visura viene usato test.visurecamerali.openapi.it, con reindirizzamenti disabilitati. Abilitare POST ordinaria-societa-capitale, GET della richiesta e GET degli allegati. Contratto di riferimento https://docs.openapi.it/visurecamerali-redoc-static.html

Dal catalogo scegliere Visura camerale. Il test usa la partita IVA di esempio della documentazione. Il facsimile locale genera un PDF di prova senza contatti esterni. La sandbox registra l'identificativo, legge lo stato e apre il primo PDF dello ZIP in memoria (limite 8 MB). Dopo l’invio confermato il gateway locale esegue fino a 24 controlli in background anche uscendo dalla scheda. Se il gateway viene riavviato o il documento è ancora in preparazione, l’autore può riaprire la pratica per riprendere il controllo. L'invio iniziale con esito incerto non viene ripetuto automaticamente. Non esiste un passaggio automatico dalla sandbox al facsimile. Anche l’ispezione per immobile e la verifica IBAN supportano la sandbox. Le prestazioni restanti sono simulazioni locali.

Test del connettore con risposte simulate tramite `node --test dev/servizi/visura.test.cjs`.


La scheda Documenti elenca le consegne visibili all'impresa, incluse quelle dei servizi ora sospesi. La ricerca considera codice pratica, titolo, prestazione, fornitore della consegna, nome file, cantiere e partita IVA della visura. Il documento viene richiesto alla funzione di download autorizzata solo quando si sceglie Anteprima o Scarica. PDF.js visualizza una pagina alla volta nel browser.

Il gateway di riferimento è dev/servizi/gateway.cjs. Per il laboratorio già configurato si avvia con node dev/servizi/gateway.cjs al posto della copia in lab. Dipende da GoTrue, PostgREST e Vite sulle porte locali già descritte. Usa gli stessi file privati fuori dal repository. Non esporre questo gateway né il suo accesso automatico su una rete condivisa.

Test senza credenziali reali con `node --test dev/servizi/*.test.cjs`.

Dopo catalogo-locale.sql, applicare una volta enea-pratica-rapida.sql nel laboratorio per associare il partner ENEA e il costo concordato di 60 € più IVA. Il logo originale proviene da https://www.praticarapida.it/pratica-rapida-logo.png. I ruoli e gli accessi restano quelli di prova.

Applicare una volta listino-consigliato.sql dopo enea-pratica-rapida.sql. Tutte le pratiche ENEA costano 60 € + IVA anche all’impresa. La verifica IBAN è solo una simulazione con dati fittizi.


### IBAN, elenco note e pulsanti contestuali

Dopo listino-consigliato.sql applicare servizi-rapidi.sql una sola volta nel laboratorio e aggiornare visura.sql. Il primo script toglie firma elettronica e verifica formale duplicata dagli invii, conserva le richieste storiche e aggiunge Opportunità alle posizioni marketing. Nel Super Admin le posizioni restano modificabili. Il CRM deve essere attivo per l’impresa di prova.

Il gateway accetta solo l’ID di una richiesta autorizzata. I dati dei due esempi sono fissi sul server. Per Trust servono POST /iban-vop e GET /iban-vop/{id} su test.trust.openapi.com. Il PDF riepiloga l’esito di prova, senza avviare pagamenti. Per Catasto servono POST /ipotecarie-elenco-note, GET /ipotecarie/{id} e GET /ipotecarie/{id}/documento su test.catasto.openapi.it. Il documento proviene dalla sandbox. Specifiche di riferimento https://console.openapi.com/oas/it/trust.openapi.json e https://console.openapi.com/oas/it/catasto.openapi.json.

La disponibilità del token sul gateway non garantisce validità o permessi. In caso di errore controllare lo stato prima di effettuare un nuovo invio. Non inviare dati reali. Per le prove senza credenziali selezionare esplicitamente Facsimile locale.


### Pulsanti per settore

Nel solo laboratorio applicare regole-pulsanti.sql dopo servizi-rapidi.sql. La prima esecuzione importa le assegnazioni di pagina dal catalogo. Non ripetere gli script di inizializzazione del catalogo. Per aggiornare le regole aprire /admin/servizi-imprese#pulsanti sul Super Admin locale. La combinazione pagina e settore è unica anche per una regola in pausa. Se manca una regola specifica utilizzabile viene valutata quella generale. Per non mostrare alcun pulsante evitare anche la regola generale su quella pagina. La prestazione è facoltativa. Se viene rimossa dal catalogo, correggere la regola per ripristinarla.

collaudo-regole.sql usa le identità dimostrative di Cantieri Verdi e del Super Admin locale e annulla i cambiamenti con rollback.

### Suggerimenti e richieste precompilate

Solo nel laboratorio locale, dopo regole-pulsanti.sql e la pipeline demo, applicare contesto.sql. Le regole di pagina e quelle automatiche hanno posizioni distinte. Per riprodurre le prove su Cantieri Verdi applicare esempi-contesto.sql e poi collaudo-contesto.sql con le soglie iniziali nella stessa giornata. Il collaudo annulla le proprie modifiche, i dati di esempio restano disponibili.

Per il riepilogo Cantieri servono anche private.commesse_incassi_senza_rata_calcola e public.commesse_incassi_senza_rata dalla migrazione 20300131203000_commessa_incassi_e_scadenze_coerenti.sql. Aggiornare la cache dello schema PostgREST dopo il ripristino.

Provare Preventivi, Cantieri, Fornitori e Scadenzario con l'amministratore aziendale demo. Aprire il suggerimento e controllare i campi prima di inviare. Le verifiche in sandbox usano dati di prova separati dai riferimenti interni.

### Fase 4 · Per te e Risultati

Dopo contesto.sql applicare risultati.sql solo nel laboratorio locale. Con gli esempi iniziali eseguire collaudo-risultati.sql (rollback). Aprire /azienda/servizi?vista=consigli e /admin/servizi-imprese#risultati. Per te propone al massimo una scheda per regola automatica e mostra la pratica aperta se collegata. I rimandati di questa vista restano nella sessione della scheda del browser.

Le statistiche partono dalla prima apertura registrata. Una visita corrisponde al caricamento di un dettaglio con origine verificata. La conversione considera gli invii nello stesso dettaglio, non quelli da una bozza riaperta o dal catalogo generico. Il periodo è riferito alla data di apertura. Il tracciamento è indipendente dal salvataggio della pratica, quindi può sottostimare gli invii in caso di disconnessione. Nessuna stima di fatturato.

### Margini del Super Admin

Nel laboratorio locale applicare margini.sql. Per replicare gli esempi sulle pratiche demo esistenti usare esempi-margini.sql e poi collaudo-margini.sql (rollback). La scheda /admin/servizi-imprese#margini parte dal registro manuale. I movimenti di prova sono separati con il selettore Dati di esempio.

Inserire importi IVA esclusa per pratica con la data del movimento. Usare Rimborso per ridurre gli incassi e Storno costo per ridurre i costi. Il partner viene rilevato dalla pratica al momento della registrazione. Il registro non sincronizza banche, fatture o stati di pagamento simulati. Il margine di periodo include solo i movimenti datati nel periodo selezionato. Un costo mancante rende provvisorio il margine, un costo esplicito di zero lo conferma. Non sono incluse spese generali.

### Popup per servizio

In Super Admin aprire Servizi per le imprese → Servizi → Popup. Le personalizzazioni sono sotto popup nella scheda JSON esistente, salvata con la stessa revisione del catalogo. Non occorre una migrazione. Lasciare un campo vuoto per il valore predefinito. Il pulsante della singola prestazione ha precedenza su quello del servizio. Le descrizioni sono associate al nome della prestazione, quindi vanno ricontrollate dopo una rinomina.

La foto dedicata può provenire dalla libreria oppure da JPEG, PNG o WebP fino a 10 MB. Il ritaglio viene elaborato nel browser prima del salvataggio. La scheda intera resta soggetta al limite del listino locale. Le regole di apertura per pagina e settore restano nella scheda Pulsanti. L’anteprima non invia richieste.

### Assistente AI per i popup

Solo nel laboratorio macOS con Foundation Models disponibile, compilare dalla radice con `swiftc -parse-as-library dev/servizi/CopyPopup.swift -o "$HOME/EIC-Piano-Servizi/lab/copy-popup"`. La configurazione Vite locale carica il middleware copyLocale.ts. La richiesta richiede la sessione del Super Admin locale su 58985 e la verifica dei permessi su Supabase locale. Nessun servizio AI remoto. In caso di indisponibilità restano utilizzabili i campi manuali.

Dal popup del Super Admin selezionare Assistente AI, prestazione, obiettivo e settore. La generazione non salva il contenuto. Rivedere i testi e selezionare i campi prima di applicare alla bozza e salvare la scheda. Titolo e introduzione riguardano il servizio, descrizione e invio la sola prestazione. Le varianti sono memorizzate in popup.settori e applicate dal contesto aziendale. In assenza di settore viene usata la versione generale.
