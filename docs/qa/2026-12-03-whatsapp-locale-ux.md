# WhatsApp Locale: integrazione e collaudo del 3 dicembre 2026

## Allineamento a main

Copia di lavoro isolata `codex/whatsapp-locale-ux-20261203`, creata dopo `git fetch origin main` sul commit `c6f2bb4cf`. Nessuna modifica alle copie di lavoro degli altri terminali. Questo intervento non effettua push, deploy o invii reali.

## Piano e flusso di sviluppo

1. Riutilizzare il dialogo Contatta per SMS, WhatsApp Business API, email e WhatsApp Locale. Il canale Locale compare solo quando abilitato o con storico disponibile e con permesso sul tipo di scheda. Nessuna selezione automatica di un provider alternativo.
2. Passare sempre il contesto nativo salvato: cliente, commessa, opportunità, preventivo, appuntamento, fornitore, dipendente o squadra. L’ID marketing di un contatto non viene interpretato come ID cliente. Il server continua a risolvere destinatario e proprietà della scheda.
3. Condividere l’editor tra Contatta e conversazioni: formattazione WhatsApp, anteprima testo, allegato esplicito, scelta del mittente, conteggio caratteri e invio da tastiera. Mantenere il blocco dei doppi invii e la stessa richiesta dopo un esito incerto.
4. Sostituire le schede grezze della pagina Locale con elenco ricercabile, selezione evidente, intestazione del numero aziendale, messaggi in entrata/uscita e area risposta. Su schermi piccoli, mostrare elenco o chat con pulsante di ritorno.
5. Dopo l’invio confermato, annullare eventuali letture precedenti e ricaricare elenco, conversazione, storico della scheda e timeline del contatto per la sola azienda interessata. Verificare ricezione e persistenza con il provider simulato e PostgreSQL locale.

## Integrazione Contatta

Rimossi i pulsanti WhatsApp Locale isolati sopra le testate di commesse e clienti e dalla testata delle opportunità. Il pulsante Contatta della commessa e dell’opportunità apre il dialogo condiviso. Il cliente dispone di Contatta nella propria testata. Preventivi, appuntamenti, fornitori, dipendenti e squadre riutilizzano lo stesso ingresso Contatta, mantenendo contesto e permessi del precedente adattatore.

I configuratori di preventivo che preparano prima una copia PDF continuano a usare l’adattatore esistente: viene riutilizzato il nuovo editor senza modificare la preparazione del documento salvato.

## Editor e allegati

Il mittente usa il selettore dell’app, con selezione automatica solo quando esiste una singola sessione connessa. Con più numeri serve una scelta esplicita. Il testo resta modificabile anche prima del collegamento; l’invio richiede un mittente pronto.

Foto JPG/PNG/WebP e PDF, massimo 8 MB, file non vuoti. L’aggiunta di un allegato a un testo lungo non tronca il messaggio: segnala il limite della didascalia (1024 caratteri) e consente di accorciare il testo o rimuovere l’allegato. Senza allegato: 4096 caratteri. Il PDF della commessa resta disponibile solo a chi può vedere gli importi; viene generata la copia destinata al cliente.

## Conversazioni e aggiornamento dei messaggi

Ogni conversazione mantiene la coppia `session_id`/`chat_id`: lo stesso destinatario su due numeri aziendali non condivide erroneamente storico o mittente. Gli identificativi `@c.us` sono sostituiti a video da numeri leggibili; le identità non telefoniche restano da verificare. Ricerca sul numero, sull’anteprima e sul mittente delle conversazioni caricate; le altre conversazioni si caricano a pagine, senza scaricare tutto lo storico.

Gli stati accettato, consegnato, letto, non inviato ed esito da verificare restano distinti. Nessun messaggio viene mostrato come consegnato senza conferma del provider. Gli allegati si aprono tramite URL firmato ottenuto dal servizio autorizzato.

Corretto un caso emerso nel test: una lettura iniziale ancora pendente poteva mantenere a video i messaggi precedenti dopo un invio rapido. L’aggiornamento condiviso cancella quella lettura prima di ricaricare i dati persistiti. Un ulteriore test verifica la chiusura del popup durante un invio: la conferma aggiorna comunque la cache dell’azienda originale, senza invalidare quella di un’altra azienda.

Il polling si ferma in background. Aggiornamento manuale disponibile. Conservata la paginazione indipendente di conversazioni e messaggi e la protezione delle nuove bozze rispetto a risposte asincrone di un invio precedente.

## Prova grafica locale ripetibile

`npx vite --config dev/whatsapp-ux/vite.config.ts`

Apre `http://127.0.0.1:8086/`. Utilizza i componenti reali con contatti inventati e un servizio sostitutivo in memoria. È indicato visibilmente che dati e invii sono simulati. Non carica credenziali, non collega numeri e non effettua richieste a WhatsApp.

Controllati nel browser a larghezza desktop e a 390 × 844: vista elenco/chat, ricezione e invio simulati, aggiornamento dell’anteprima e dei messaggi, popup Contatta reale e menu del numero aziendale. Corretto il taglio del quarto canale su mobile disponendo le linguette su due colonne. Ripristinate le dimensioni originali del browser dopo la prova.

## Verifiche automatiche

- Servizio: `npm run test:company-openwa`: 230 test superati, 10 file. Database PostgreSQL locale PGlite e gateway simulato: contesti, autorizzazioni, isolamento aziende, webhook, riconciliazione, code, allegati e idempotenza.
- Interfaccia: suite mirata Contatta/editor/inbox/permessi/canali/azioni commessa, con verifiche di regressione su cambio scheda e invio rapido. 140 test superati in 22 file, comprese le regressioni delle schede cliente e commessa e il confronto tra provider. Totale con il servizio: 370 test superati.
- TypeScript: controllo sintattico e semantico dei 21 file sorgente e test interessati, con le dichiarazioni dei test caricate: zero diagnostiche.
- ESLint sui nuovi componenti, hook e utilità: nessun errore. Il dialogo condiviso contiene tre rilievi `set-state-in-effect` già presenti su main nella gestione SMS/email, non introdotti da questo intervento.

## Build

Il bundle del banco di prova, con i componenti reali Contatta/editor/inbox e i servizi simulati, compila correttamente: 1797 moduli trasformati. Il banco di prova riutilizza CSS e font pubblici del gestionale.

La build completa dell’app è stata interrotta intenzionalmente: su questo Mac con 8 GB di RAM il processo Bun raggiungeva circa 7,1 GB di memoria fisica, provocando forte pressione sulla memoria. La build completa non è quindi dichiarata superata. Non sono stati ridotti i controlli, modificate le configurazioni di produzione o eseguiti deploy per aggirare questo limite.

## Limiti del collaudo

Non è stato inviato alcun messaggio a contatti reali e non è stata effettuata una nuova associazione QR. La verifica grafica usa dati simulati; la consegna su un telefono reale richiede una sessione aziendale connessa. Nessuna modifica a schema, migrazioni o funzioni server è necessaria per questo intervento.
