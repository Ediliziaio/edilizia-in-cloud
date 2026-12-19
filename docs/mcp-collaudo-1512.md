# Collaudo MCP del 15 dicembre 2026

## Cosa è stato verificato

Il catalogo locale registra 238 nomi distinti. Di questi, 24 hanno ambito `platform:*`. I 214 rimanenti includono azioni condivise, riservate agli amministratori e `lista_aziende`, che richiede il contesto piattaforma. Ogni dipendente vede soltanto il sottoinsieme autorizzato. Il CSV Strumenti elenca le definizioni statiche. Un campo di regola personale nullo non concede accesso. Contano anche consenso, ambito, modalità, piano, visibilità degli importi, assegnazioni, eventuale pilota e controlli sui dati.

- Nel client interrogare `guida_piattaforma` con `cerca` per vedere ruolo, azienda, modalità, strumenti visibili e fino a 20 risultati dettagliati. Ripetere dopo il cambio di permessi.
- La suite mirata ha superato 1.397 prove in 73 file, incluse la lettura del collegamento CRM e la simulazione di margine. Le ulteriori 27 prove locali sui documenti originali includono le copie personalizzate FV e serramenti, con archiviazione e firma simulate. Due asserzioni editoriali cercavano nel modello Finestre un titolo dei sanitari. Ora verificano il riferimento alla scheda tecnica del produttore del campione.
- PGlite ha provato il salvataggio dei 602 interventi con schema parziale e identità simulate. La prova della generazione è separata dal salvataggio. Le 595 copie dei nove moduli React PDF contengono la fornitura di prova e 244,00 euro. Per gli altri sette modelli il servizio Chromium locale ha convertito gli HTML FV del test nativo. Verifica visiva a campione su bagno, finestre e nuovo impianto FV. Il CSV Collaudo-602 riporta le impronte SHA-256. I preventivi classici dipendono dai modelli di ogni impresa e sono esclusi dal conteggio.
- Deno ha controllato le due funzioni e generato un campione per ciascuno dei nove motori React PDF. Le risposte MCP per risorsa incorporata e collegamento sono state provate con Storage simulato, compresi rifiuto della simulazione economica, isolamento, revisione modificata e importi nascosti.
- Claude web ha chiesto la riconnessione di EIC ADMIN. La chat temporanea di ChatGPT non ha esposto i due strumenti richiesti. Nessuna prova del download via connettore reale è conclusa. Anche il caricamento manuale del campione è rimasto senza esito verificabile.

Il pacchetto Docker usa la mappa import_map.json di platform-mcp anche nel controllo locale. La dipendenza Supabase JS è fissata alla versione 2.119.2 dopo due errori di risoluzione di auth-js 2.120.1. Deno segnala ancora un avviso sulle dipendenze React di react-leaflet.

## Verifiche sul ramo Supabase di prova

Il ramo temporaneo mcp-personale-1512 è stato creato senza copiare i dati di produzione. La CLI ha pubblicato platform-mcp e fv-genera-pdf solo sul ramo. Entrambi i metadati OAuth hanno risposto con HTTP 200. Il catalogo anonimo pubblicato prima del nuovo collegamento CRM contiene 163 definizioni, incluse le tre aggiunte descritte sotto. Senza autenticazione initialize ha risposto con 401 e lista_opportunita è stata rifiutata senza fornire dati.

La cronologia ospitata si è fermata a 2.684 migrazioni dopo 20260506090200. Il registro segnala la tabella entity_attachments assente. La versione locale di 20260506090300 controlla già la dipendenza. Il confronto in sola lettura ha elencato 4.397 migrazioni ancora da applicare. Ho sospeso i 21 processi pianificati del ramo. Prima di ripetere la prova ospitata isolare le destinazioni HTTP, le credenziali e le pianificazioni delle migrazioni storiche. Verificare anche la disponibilità degli asset pubblici FV che la CLI esclude dal pacchetto. Il test locale senza rete ha applicato tutte le 7.081 migrazioni applicative con 74 migrazioni di base Storage e nessuna correzione in sospeso.

La prova scripts/fixtures/mcp-personale.sql usa i ruoli e le funzioni PostgreSQL dello schema completo, con identità simulate. Due dipendenti hanno aperto tre consensi su due client. La prova controlla il divieto di invii e accesso alla piattaforma per il personale, la revoca di un solo collegamento e la disattivazione aziendale. La transazione termina con rollback. I nomi dei client nella prova sono fittizi.

## Avanzamento del 15 dicembre

La CLI ha applicato al ramo di prova solo 20260506090300 dopo una simulazione con la stessa selezione. Il conteggio remoto è salito a 2.685. Restano 4.396 migrazioni di quella versione del repository, più la nuova 20291216063008_mcp_collega_opportunita. Nell’insieme storico 179 file contengono cron.schedule e 89 il riferimento al progetto di produzione. Il file Migrazioni-da-verificare.csv segnala i 234 file che contengono almeno uno dei sei riferimenti cercati. Questi conteggi includono eventuali commenti. Il ripristino ospitato richiede isolamento delle destinazioni e dei processi esterni. Applicare la nuova migrazione prima di pubblicare il nuovo platform-mcp.

In PGlite è stato verificato un collegamento per ciascuno dei dieci moduli, con prove di rifiuto per contatto errato, trattativa superata, email diversa, impresa diversa, importi nascosti, accesso limitato alle assegnazioni e secondo collegamento anche a parità di versione. Il database parziale usa permessi simulati. La prova non misura il ricalcolo del valore CRM da parte dei trigger aziendali.

La ricostruzione PostgreSQL locale senza rete ha superato la suite standard su 7.084 migrazioni applicative, 74 migrazioni di base Storage e 81 pianificazioni controllate senza esecuzione. Sullo stesso contenitore è stata applicata la migrazione 7.085 per le voci del computo. Sono passati i controlli finali dello schema e delle procedure.

La prova scripts/fixtures/mcp-cantiere.sql usa un amministratore sintetico e privilegi temporanei sulle tabelle di prova per simulare PostgREST, con RLS attiva e rollback. Verifica rettifiche, storico, versione obsoleta, copia delle misure, protezione del contrattuale, modifica e inserimento in variante. Verificare separatamente i privilegi effettivi sul servizio ospitato e le politiche di ogni ruolo.

Il calcolo di margine è una simulazione locale ai dati della richiesta. La prova verifica il margine del 30% su 80.000 € con costi netti di 56.000 €, l’arrotondamento del prezzo minimo, il limite allo sconto e i permessi di lettura. Non sono stati verificati i costi reali di un’azienda.

## Matricole con DDT, lotti e turni

Questa estensione aggiunge 14 strumenti ai 212 precedenti. La suite del connettore usa risposte simulate del database. La prova SQL esegue le procedure effettive come amministratore aziendale sintetico, in una transazione annullata a fine prova. Restano da verificare le chiamate OAuth tramite i client reali con profili aziendali diversi.

| Prova | Risultato osservato |
|---|---|
| Due arrivi parziali su una bolla | Due matricole collegate al DDT e residuo esaurito |
| Errore simulato durante il collegamento al documento | Nessuna matricola, nessuna giacenza e nessuna quantità ricevuta sull’ordine |
| Conferma ripetuta di carico e lotto | Due unità totali, un solo lotto per la prima matricola |
| Lotto pieno, matricola già associata, azienda diversa | Operazioni bloccate |
| Turno in bozza e aggiornamento orario | La versione precedente viene respinta alla pubblicazione |
| Pubblicazione su database senza rete | Un avviso interno simulato e un accesso. Nessun contatto reale |

## Resi, matricole, fatture e calendario

I 16 strumenti della fase precedente usano la sessione personale aziendale. Le sei scritture richiedono modalità operativa e conferma. La vista del calendario personale conserva il filtro delle assegnazioni. Quella di squadra richiede il permesso dedicato. Le risposte omettono nomi degli addetti e indirizzi.

La prova `scripts/fixtures/mcp-logistica.sql` esegue le procedure sullo schema completo in PostgreSQL senza rete. Usa un amministratore aziendale sintetico e annulla i dati a fine prova. Il primo tentativo ha evidenziato che il controllo sui dati storici delle unità di misura cercava il codice nelle funzioni pubbliche di instradamento. La migrazione `20291216063009_ricezioni_verifica_implementazioni` verifica le implementazioni effettive, compresa quella con le regole di accesso per riga. In un controllo separato, togliendo il riferimento di versione in una transazione di prova il servizio ha segnalato correttamente l’indisponibilità. La migrazione è stata riapplicata con successo.

| Prova PostgreSQL | Risultato osservato |
|---|---|
| Ricezione senza DDT e seconda chiamata identica | Due unità, due matricole |
| Abbinamento di una unità su due e ripetizione | Una unità residua sia sulla fattura sia sulla ricezione |
| Rettifica con nota già ricevuta | Quota residua azzerata |
| Uscita e rientro della matricola QA1 | Due unità disponibili a magazzino |
| Bolla ricevuta dopo il carico | Due pezzi documentati, giacenza invariata |
| Reso di un pezzo su una bolla interamente ricevuta da due pezzi | Un pezzo in magazzino e uno ricevuto sull’ordine |

I test del connettore simulano le risposte delle procedure. Sono distinti dal collaudo SQL. Coprono anche utenti limitati, revoca dei permessi, revisione superata, quote non verificabili, matricole duplicate e conferme ripetute. Rimane il collaudo via OAuth con le due applicazioni e con utenti aziendali di ruolo diverso.

## Acquisti e DDT

Il connettore chiama le procedure aziendali acquisti_materiali_da_ordinare, crea_oda_materiali_atomica e ddt_conferma_consegna usando la sessione personale. I test MCP usano risposte simulate, senza scritture remote. Verificano rettifiche del prezzo, articoli ripetuti, quantità oltre il residuo, revoca dei permessi, aziende e magazzini diversi, danni e ripetizione della stessa conferma. Per il fabbisogno dettagliato oltre 100 articoli, 100 ordini o 500 righe di copertura si rinvia al gestionale. Il carico richiede una nuova lettura dopo ogni conferma.

Rigenerare le regole di calcolo con node scripts/build-mcp-acquisti.mjs quando cambiano materialProcurement o verificaAcquisto. In staging confrontare i totali con la scheda, verificare gli eventi di magazzino, le rate e gli effetti sui costi. Nessun invio al fornitore, nessun articolo creato automaticamente e nessuna prova con scorte di produzione.

## Conversione del contratto in commessa

Le due nuove operazioni anteprima_commessa_intervento e converti_commessa_intervento richiamano modulo_contratto e converti_modulo_commessa_atomic con la sessione aziendale. La conferma è vincolata al collegamento, all’utente, alle opzioni e all’anteprima. Gli identificativi temporanei dei gruppi di misure dei serramenti sono esclusi dal confronto. Le scansioni delle firme, le note interne e i costi delle righe non compaiono nel riepilogo.

La prova MCP usa risposte simulate del database per tutti i dieci moduli. Copre i permessi revocati, i contratti non firmati, i duplicati, il cambio di quantità sulla seconda pagina, la ripresa dopo interruzione e la mancata conferma dell’avvio. Le prove del gestionale includono la conversione su PGlite con schema ridotto e migrazioni del 2026. Resta da provare una conversione con contratto firmato e regole aziendali reali sullo schema ospitato aggiornato. In chat si usano i materiali proposti dal motore. La selezione manuale rimane nel gestionale.

## Dal preventivo al ricontatto

1. Con OAuth aziendale operativo, scegliere una casella attiva fra quelle restituite da caselle_email_personali. Rileggere la revisione del preventivo specializzato. Mostrare mittente, destinatario, oggetto, testo e documento prima di chiedere conferma.
2. Chiamare bozza_email_preventivo. Controllare in Posta → Bozze che sia presente il PDF. Il test simulato verifica che una casella altrui o una revisione superata blocchino l’operazione e che un secondo tentativo identico non crei un duplicato. Nessuna spedizione. Per i preventivi classici resta da integrare la bozza con allegato.
3. Per un promemoria usare lista_opportunita, verificare il contatto e confermare titolo e scadenza. Passare id, contact.id e updated_at come opportunita_id, contatto_id e aggiornato_il a pianifica_ricontatto_opportunita. Il promemoria è assegnato all’utente collegato. Non modifica il preventivo e non contatta il cliente.

## Ripresa del lavoro

Sul collegamento OAuth usare un singolo `lavoro_id` UUID per le scritture di una pratica e un `request_id` distinto per ogni passo. Una ripetizione della stessa richiesta deve mantenere entrambi gli ID e tutti i parametri. Le richieste senza `lavoro_id` restano compatibili e non entrano nella cronologia. Una ricevuta senza esito certo richiede una verifica nel gestionale.

`stato_lavoro` restituisce fino a 25 passaggi recenti, oppure solo quelli dell’ID richiesto. Seguire prossimo_offset anche se la pagina è vuota dopo il filtro dei permessi. Le operazioni restano legate al collegamento, all'utente, all'azienda e all'ambito originali. La risposta non copia testo delle email, prezzi, token o link ai file. Dove disponibile, il campo verifica indica una lettura da eseguire per conoscere lo stato attuale. Le proposte approvate possono essere ancora in esecuzione. La cronologia non avvia automaticamente operazioni.

## Verifica del preventivo prima della consegna

- Chiamare `dettaglio_preventivo_intervento` con chiave e progetto_id. Leggere tutte le pagine con la stessa revisione. Il server restituisce le voci di vendita e i totali salvati, senza campi di costo o margine. Limite di 200 righe per gruppo. Le righe opzionali e gli sconti vanno interpretati secondo il modulo.
- Dopo il calcolo definitivo usare `pdf_preventivo_chat` con la revisione appena letta. Se la revisione è cambiata, fermarsi e mostrare le variazioni. Il parametro è facoltativo per compatibilità. La prova automatica ha modificato una riga della seconda pagina e verificato il blocco prima del caricamento.
- Per un originale firmato richiedere `solo_firmato=true` sul collegamento aziendale. Il server verifica richiesta di firma, percorso del file, eventuale gruppo e SHA-256 prima del link. Se mancano i dati, il PDF originale o i diritti di lettura, la richiesta si ferma. Un preventivo firmato non va ricostruito dal modello corrente. Provati con Storage simulato un classico, un bagno e un FV, inclusi percorso estraneo, firme incomplete e impronta errata.
- PGlite ha verificato la prenotazione dei passi insieme ai limiti per strumento, il blocco dei doppioni, l'interruzione, la scadenza, la revoca e l'isolamento tra due client. Deno e la compilazione del frontend sono passati. Il controllo Docker del progetto ha prodotto un pacchetto MCP compresso di 4.139.710 byte entro il limite di 5.000.000. Con Colima eseguire il controllo impostando TMPDIR alla directory utente condivisa. Restano da verificare RLS, Storage e OAuth nell'ambiente ospitato. Produzione invariata.

## Prima del rilascio

1. Il ramo ha integrato main fino a 5bd9c419b. Rigenerare il bundle con `node scripts/bgn-render/build.mjs --mcp` se cambiano i generatori o i modelli. Ripetere `node scripts/test-mcp-personale.mjs`, `TUTTI=1 node scripts/test-mcp-pdf.mjs /tmp/eic-mcp-pdf` e la suite descritta in services/preventivi-pdf/README.md. Il test locale delle immagini legge public. In staging controllare APP_URL, autorizzazioni Storage e disponibilità di foto, loghi, condizioni e schede reali.
2. Applicare le migrazioni del piano personale e poi 20291216063006_mcp_pdf_chat, 20291216063007_mcp_lavori, 20291216063008_mcp_collega_opportunita, 20291216063009_ricezioni_verifica_implementazioni, 20291216063010_matricole_documento_lotto e 20291216063011_mcp_voce_computo. Verificare che il bucket sia privato e inaccessibile senza autorizzazione. Pubblicare prima fv-genera-pdf con la verifica della copia commerciale, poi platform-mcp con renderModelli.mjs. Verificare PREVENTIVI_PDF_RENDER_URL e PREVENTIVI_PDF_TOKEN e le origini abilitate. Misurare tempi, memoria e limiti di risposta sul runtime ospitato.
3. Collegare un'impresa dimostrativa con due utenti e due client. Tenere separata la connessione super admin. Provare lettura, modifica, pagina nascosta, revoca immediata, ripetizione della richiesta e aziende diverse. Confrontare il PDF con la revisione del gestionale, provare link scaduto, documento grande, foto private, IVA, condizioni legali e prezzo reale. Controllare se il client visualizza il file o solo il collegamento.
4. Per gli interventi usare `pdf_preventivo_chat` con chiave e progetto_id. Per il classico usare `pdf_preventivo`. Il collegamento firmato dura 15 minuti per gli interventi e un'ora per il classico. Chi possiede il link può usarlo fino alla scadenza. Con `incorpora=true` il server allega anche una risorsa MCP binaria fino a 2 MiB se disponibile. Negli altri casi offre il link. Il file scaricato resta nel client. Nessun invio al cliente. Per i moduli specializzati sono esclusi progetti senza modello congelato valido, documenti accettati senza originale verificabile e file oltre 20 MiB. Le copie tecniche più vecchie di un giorno vengono ripulite alla successiva generazione con EdgeRuntime e storage_oggetti_scaduti, fino a 500 per volta. Verificare la pulizia e programmare un controllo indipendente in caso di inattività.

## Copertura residua rispetto al piano

| Area | Funzioni presenti nel codice | Prova o sviluppo ancora necessario |
|---|---|---|
| Collegamenti personali | Consenso e revoca personali, controllo pagina e importi, guida filtrata | Collaudare più utenti reali e i ruoli con sole assegnazioni. Alcune operazioni restano bloccate quando manca un filtro per assegnatario |
| Super admin | Aziende, piani, indicatori, assistenza, funzioni di posta condivise | Controllare casella, allegati, destinatari e accessi temporanei alle imprese. Completare il confronto pagina per pagina delle impostazioni |
| Preventivi e prodotti | Catalogo, prodotti, bozze, simulazione di margine su costi confermati, copie PDF, percorsi classico e FV | Verificare dati reali, versioni, loghi, preventivi preesistenti senza modello, firme congiunte in staging e varianti. Le personalizzazioni locali vanno sincronizzate |
| Opportunità, agenda e CRM | Contatti, fasi, attività, sopralluoghi, collegamento bozza a opportunità e ricontatto | Provare lead da email fino alla commessa senza duplicati e con ruoli distinti |
| Computi e planimetrie | 133 modelli di lavorazioni, lettura, importazione, disegno, varianti e revisione delle voci ordinarie in bozza | Estendere a capitoli, misure e ricalcolo complessivo. Verificare scala, misure e tracciabilità delle varianti |
| Ordini, magazzino e DDT | Fabbisogno, bozza per fornitore, preavviso, carico da DDT, resi, matricole con e senza DDT, lotti serializzati, tracciabilità, bolla tardiva, quote fattura e rettifiche | Provare in staging con ruoli differenti. Estendere a lotti sfusi, trasferimenti tra lotti, resi su documenti diversi e ripartizioni complesse |
| Commesse, rapportini e personale | Calendario personale e di squadra, creazione e modifica dei turni in bozza, prima pubblicazione, conversione dei contratti specializzati, ricerca, fasi, registrazione, approvazione, storico e rettifiche dei rapportini e delle voci libere | Estendere a giornate miste e modifiche dopo la pubblicazione. Provare allegati, doppia approvazione e viaggi. La lettura non comprende GPS, firme o paghe |
| Posta, WhatsApp, social | Lettura, risposte, stato, bozze, revisione e pianificazione social | Verificare allegati, canale e destinatari, esito esterno e annullamenti. Nessun invio reale nel collaudo |
| Gare | Archivio, fascicolo e avvio pratica nel pilota | Verificare requisiti e scadenze con fonti, responsabilità e gestione documenti |
| Amministrazione, documenti, mezzi | Fatture, incassi, scadenze e strumenti di consultazione | Provare scarti, anomalie, rinnovi e accesso ai documenti per singolo cantiere |
| Attività su più passaggi | Cronologia persistente delle scritture raggruppate, riferimenti, proposte e controllo permessi alla ripresa | Aggiungere gestione delle dipendenze tra passi, ripresa guidata di errori esterni e prove su sessioni reali |
