# Lavorazioni di cantiere · piano di sviluppo

Analisi delle cinque schermate e lettura del codice locale. Stime in giornate di una persona, da aggiornare dopo la verifica dello schema e dei permessi. Nessun tempo di utilizzo misurato. Il prototipo allegato usa solo esempi in memoria.

## 1 · Semplificare l'accesso e conservare il contesto | 2–3 giorni

In OrganizzaLavoroDialog il limite desktop è 72rem. Le schede passano da otto a cinque entrando nella voce. Il riepilogo ripete collegamenti e anticipa il subappalto persino prima dell'avanzamento. La doppia lista delle fasi in Lavorazioni occupa spazio utile alle date.

- Rendere comprimibile l'indice. Aprire il dettaglio cliccando sul titolo. Riservare le caselle alle azioni multiple e mostrare sempre numero e ambito prima di applicare.
- Usare il 96% dello schermo fino a 100rem, con pulsante a tutto schermo. Su telefono mostrare un livello per volta. Testata e azioni fisse, scorrimento del contenuto e ritorno alla stessa fase, scheda e posizione. Proteggere le bozze alla chiusura.
- Quattro destinazioni stabili. Lavorazione contiene avanzamento, giorni, quantità, vendita, note e materiali. Squadra contiene turni e incarichi. Subappalti contiene offerte e contratti. Mezzi contiene disponibilità e noleggi. Economia e previsione restano raggiungibili dal riepilogo costi secondo permessi.
- Assegna chi la fa apre Squadra sulla fase. Ditte e contratti apre Subappalti su tutta la commessa. Le operazioni di dettaglio sostituiscono il contenuto con un comando Indietro.

## 2 · Turni condivisi | 4–6 giorni

Verificare il collegamento fase e sottofase del calendario esistente in CalendarioOperativo e src/lib/programmazione. IncaricoCantiere distingue già il ruolo organizzativo dalle ore. Riutilizzare la stessa scrittura da Programmazione e Lavorazioni. Se manca il collegamento, estendere il turno con riferimenti facoltativi coerenti con azienda e commessa.

- Mostrare oggi, domani e settimana. Partire anche dal solo cantiere. Scegliere persone o squadra, fascia oraria e giorni. Espandere il gruppo nei singoli partecipanti alla conferma. Offrire copia e sostituzione per quella data o per le date selezionate con anteprima.
- Controllare assenze, sovrapposizioni anche tra cantieri e giorni chiusi. Consentire due turni contigui. Usare il calendario condiviso e il fuso del cantiere. Se slitta il Gantt proporre lo spostamento dei turni futuri e delle prenotazioni con conflitti evidenziati.
- Tenere distinti responsabile, persone previste e ore registrate. Evitare che la stessa ora entri due volte nei costi. Una sostituzione conserva incarico, giorni precedenti e rapportini.

## 3 · Mezzi e noleggi | 3–5 giorni

PianoMezziCantiere raccoglie risorsa, ambito, responsabile, date, quantità, fornitore, tariffa, extra e note in un modulo da 42rem. Esiste un rientro parziale. Ampliare a 72rem con due colonne e totale visibile. Su telefono usare una colonna e riepilogo compatto.

- Scegliere mezzo proprio, noleggio o voce dal computo. Precompilare fase e periodo modificabili. Per il mezzo proprio verificare disponibilità e manutenzione. Per il noleggio mostrare fornitore, riferimento, consegna, restituzione prevista e tariffa concordata.
- Mostrare giorni di disponibilità e giorni fatturabili separati. Prevedere calendario, lavorativi e forfait secondo accordo, preservando le tariffe esistenti. Separare trasporto, montaggio, smontaggio ed extra una tantum. Se manca una tariffa o una data necessaria indicare stima incompleta.
- Prenotazione, consegna, proroga, rientro parziale o totale con data effettiva e residuo. Verificare disponibilità prima di prorogare. Collegare costo previsto, consuntivo e fattura senza sommarli come tre spese. Una voce importata resta collegata alla risorsa.
- Prova con due unità a 50 € al giorno da venerdì a lunedì inclusi, trasporto unico 80 €. Attesi 480 € a calendario e 280 € su cinque giorni settimanali senza festività. Dopo il rientro di una unità resta una in uso.

## 4 · Offerte, ripartizione e contratto | 6–10 giorni

DitteContrattiCommessa riusa il registro richieste. Oggi la ditta di fase è singola e la ripartizione per attività è separata. Il messaggio di completamento con 29 voci prive di costo e nessuna ditta confonde. Usare stati distinti per lavoro interno, da decidere, da quotare, parzialmente affidato, affidato e contrattualizzato.

1. Selezionare fase o voci. Richiedi offerta e Inserisci offerta portano alle stesse righe. Registrare ditta, fonte, versione, validità, quantità, unità, prezzo e allegato. Inserimento manuale anche senza richiesta inviata o listino. Mai inviare prezzi di vendita o preventivi concorrenti.
2. Confrontare a parità di quantità e unità con esclusioni visibili. Un prezzo mancante rimane da definire. Confermare esplicitamente lo zero. Le offerte alternative possono coprire ciascuna il 100% e restano fuori dai costi impegnati.
3. Affidare per quantità o attività distinta. Per la stessa attività bloccare eccedenze anche con due conferme simultanee. Per attività complementari sulla stessa superficie permettere copertura completa per ciascuna. Mostrare residuo, lavoro interno e totale per ditta. Derivare le ditte di fase dalle righe, preservando gli affidamenti storici.
4. Generare una bozza per ditta dalle sole quote confermate e ancora libere. Conferma idempotente e atomica. Congelare prezzi e quantità alla firma. Varianti tracciate per variazioni successive. Collegare SAL alle quote, verificando il residuo contrattuale.
5. Prova con 180 m², 100 a 12 € e 80 a 14 €. Totale affidato 2.320 €, due bozze, residuo zero e vendita invariata. Bloccare un ulteriore metro per la stessa attività.

## 5 · Collaudo locale | 3–5 giorni

- Database locale con dati sintetici e rete esterna disabilitata. Due amministratori in sessioni separate, un lettore e una ditta esterna. Verificare permessi anche nel database, isolamento aziende, prezzi riservati e accesso della ditta alle sole proprie righe.
- Aggiornamenti nei due sensi senza ricarica. Al salvataggio verificare versione e disponibilità in transazione. Simulare modifiche simultanee, doppio clic, disconnessione e riconnessione. Conservare la bozza in conflitto e mostrare le differenze.
- Provare a 390, 1024 e 1440 px, tastiera e zoom 200%. Obiettivi da misurare prima e dopo su 5 fasi e 29 voci e su 500 voci. Zero finestre sovrapposte, cambio operaio da turno visibile in tre azioni, ritorno senza perdita di filtri, nessun costo duplicato.
- Prima della consegna eseguire lint, tipi, test dei calcoli, test transazionali e percorsi in due browser. Nessun invio, firma reale o rilascio durante il collaudo.

Totale indicativo 18–29 giornate. Esclusi nuovi servizi esterni e bonifiche storiche. Prima consegna utile dopo i primi due blocchi.
