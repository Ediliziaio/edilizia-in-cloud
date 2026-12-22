# Fatture estere • pilota locale

Base locale origin/main 9e2d9070bd. Ramo codex/estere-local. Dati di prova, nessun invio.
La disponibilità di una bozza non certifica la correttezza dell'operazione.

## Audit iniziale prima del collaudo del lotto

| Percorso osservato | Rischio | Intervento e verifica |
|---|---|---|
| Ricevute → IntegrazioneRicevutaDialog → datiIntegrazione → editor → useDocumentiFiscali → documento_crea | Il Paese estero impostava TD17 e il modulo proponeva 22%. | Scelta esplicita, controllo del collegamento e blocco se manca il Paese. Verifica TD16 in Vitest. Baseline manuale riprodotta a livello RPC con lettura della bozza in transazione annullata. |
| Documenti → Fatture estere → ricevute selezionate | Altro gestionale, sola lettura, azienda errata | Flag locale, controllo modalità e autorizzazione pilota nominativa, invoker, permessi nativi e RLS. Provato rifiuto su gestione esterna. Restano da verificare deleghe e tutte le combinazioni di piano. |
| ImportaFattureDialog → ai-fattura-ricevuta-ocr | PDF a consumo, doppia lettura | Nel pilota ingresso solo XML e PDF manuale separato. Non è stato collaudato il caricamento di file reali. Il percorso ordinario resta distinto. Nessuna prova del ledger dei crediti. |
| estere_prepara → documento_crea → documenti_fiscali | Doppio clic o modifica concorrente | Blocco della ricevuta e confronto updated_at. Due amministratori simultanei sulla stessa passiva hanno ottenuto lo stesso ID. La protezione riguarda la RPC pilota. Mancano vincolo trasversale alle scritture manuali e verifica di tutte le collisioni storiche. |
| Editor → useEditorState → scadenze | Riapertura ripristinava 1.220 da pagare | Tre prove da 1.000 + 220. Riapertura nell'app con zero da pagare e totale 1.220. Nessuna scadenza con invoice_id della bozza. Non sono stati verificati tutti i registri, margini, solleciti, banca o riparti. |
| generateXML condiviso → invia-sdi → provider → webhook → ricevute | Rientro come nuovo costo | XML sintetici allegati, nessun invio. Restano XSD, provider simulato, scarti, annullamenti, ritorno e registri IVA. |

## Matrice preliminare da validare

Riferimenti di progetto [guida AdE 1.9 del 5 marzo 2024, sezioni TD17–19](https://www.agenziaentrate.gov.it/portale/documents/20143/451259/Guida_compilazione-FE-Esterometro-V_1.9_2024-03-05.pdf) e [art. 1 comma 3-bis D.Lgs. 127/2015](https://www.normattiva.it/atto/caricaDettaglioAtto?atto.codiceRedazionale=15G00143&atto.dataPubblicazioneGazzetta=2015-08-18&tipoDettaglio=vigente). Verificare decorrenze alla data dell'operazione e versione accettata dal provider con il professionista prima del rilascio. Nessuna validazione professionale acquisita.

| Attestazione richiesta su passiva già registrata | Proposta | Riferimento da verificare |
|---|---|---|
| Servizi generici B2B rilevanti in Italia | TD17 | DPR 633/72 artt. 7-ter e 17 c. 2 |
| Beni spediti da Stato UE in Italia senza posa, acquisto intracomunitario ordinario | TD18 | DL 331/93 artt. 38, 39, 46 e 47 |
| Beni già in Italia, venditore non stabilito, anche UE | TD19 | DPR 633/72 art. 17 c. 2 |
| Posa, dogana, non territorialità, IVA estera, cambio, note, aliquote miste, casi dubbi | Escludere dalla preparazione in lotto, revisione manuale | Verificare separatamente acquisto, imposta e comunicazione |

Il termine mostrato è indicativo per la sola comunicazione, senza calendario festivo. Nessuna decisione automatica su obblighi o esenzioni. Il Paese anagrafico non prova stabilimento, valuta o tragitto. La conferma richiede verifica sull'originale. Il pilota non distingue ancora tutte le eccezioni territoriali o le date di esigibilità.

## Riproduzione

1. Solo in replica locale con dati sintetici applicare pilota.sql. Abilitare in estere_pilota la coppia azienda-operatore amministratore demo e impostare VITE_ESTERE_PILOTA sull'UUID aziendale con VITE_SUPABASE_URL su loopback. Non distribuire questa configurazione. Il test prova.sql usa gli UUID della replica Demo Azienda 2 e termina con rollback.
2. In modalità nativa aprire Documenti → Fatture estere oppure selezionare fino a 30 ricevute. Confermare i fatti per riga. I gruppi riepilogano le scelte senza copiare date o aliquote. Il salvataggio avviene per singola ricevuta. Nel browser le risposte temporanee restano in localStorage per utente, azienda, ID e versione. La validità è di 24 ore dall’ultima modifica e alla riapertura serve una nuova conferma. La copia scaduta viene rimossa al successivo accesso. Le bozze salvate sono native.
3. Per disattivare togliere il flag, chiudere la scheda e applicare rollback.sql. Rimuove solo la funzione e la lista di abilitazione pilota. Le bozze restano nel gestionale demo.

## Prossimi controlli prima di estendere

- Persistenza dei file e della coda dopo chiusura del browser, anteprima e prove per campo, import XML/PDF end-to-end, scansioni, errori, credito, audit versionato e retry selettivo.
- Completare il trattamento di valute e detraibilità, conferma per gruppi compatibili, contratti provider e contabilità fino al rientro. Bloccare i casi non validati.
- Ripetere confronto su 30 originali rappresentativi cronometrando tempo attivo e totale, errori, scarti e deviazioni. Le 30 ricevute sintetiche SQL misurano solo correttezza e idempotenza, non produttività o precisione OCR. Nessun dato sul guadagno del 70%.

## Controllo del lotto e importazione locale

Applicare in ordine pilota.sql, coppie.sql e allegati.sql solo sulla replica demo isolata. La funzione estere_riscontri cerca i numeri leggibili nell’intera azienda visibile all’operatore. Un numero coincidente da solo è un indizio. Il pulsante di importazione gestisce solo coppie Drutex EUR con netto uguale al lordo e IVA zero. Confermare partita IVA polacca, identità del cedente e destinatario sul PDF e sull’XML. Con la conferma in estere_con_allegati si registrano i dati, le impronte e i due allegati nella stessa transazione. Conservare separatamente gli originali. La selezione riguarda tutte le nuove coppie, anche se filtrate.

La RPC estere_coppia ripete il controllo al salvataggio, con blocco per azienda e numero fra chiamate al pilota. Altri percorsi di scrittura non acquisiscono questo blocco. Un conflitto richiede verifica manuale. Un originale già presente viene riutilizzato senza modificarne i dati. Aprire le ricevute per selezionare operazione, date e aliquota prima della preparazione.

Il test verifica.mjs accetta il percorso dello ZIP campione e facoltativamente un percorso nuovo esterno al repository per il JSON di date e importi. Usa un componente isolato con risposte simulate, senza invii. Per il test SQL aprire una transazione sulla replica, impostare test.lotto con SET LOCAL al JSON ottenuto e caricare prova-coppie.sql nella stessa sessione con ON_ERROR_STOP. Il test usa numeri e impronte fittizie, alterna tre scenari al 22% e termina con rollback. La distribuzione dei tipi non indica la natura fiscale dei documenti reali.

## Allegati e verifiche aggiuntive

Le nuove coppie importate dalla scheda sono leggibili dagli operatori abilitati della stessa azienda nella replica. Per le vecchie registrazioni senza allegati condivisi il pulsante tenta il recupero della copia IndexedDB di quel profilo. Nessuna migrazione retroattiva. Il lotto in revisione è separato dagli allegati confermati. Salva lotto conserva soltanto una copia per utente e azienda in quel browser. Dopo 24 ore la copia non è più recuperabile e viene rimossa al tentativo di riapertura. Le scelte fiscali richiedono nuova conferma. Usare Rimuovi copia locale per eliminare subito il lotto.

Il calcolatore usa il totale prima degli acconti e un cambio manuale in euro per unità di valuta. Fornisce una stima del saldo. Non modifica l'imponibile, non riconcilia pagamenti e non genera scritture. Le parti PDF vengono proposte solo per numeri FUE consecutivi e univoci su ogni pagina. Verificare sempre la suddivisione e conservare il PDF originale.

## Collaudo del 21 dicembre · solo demo isolata

- Il lotto originale contiene 249 file. Il riconoscimento su browser ha trovato 19 coppie utilizzabili, 1 coppia da verificare, 2 XML senza PDF, 3 copie binarie, 32 file con numero ripetuto e 6 pagamenti falliti. Il PDF multiplo è stato esportato in tre parti di due pagine. Nessuna classificazione fiscale automatica dei file reali.
- Chromium e WebKit hanno autenticato account demo distinti. Nel banco di prova del componente le chiamate al database passano da un adattatore di test che imposta il ruolo su una transazione condivisa. Le scritture usano numeri, anagrafiche e allegati sintetici. Ciascun operatore ha letto 38 allegati. Stessi 19 ID di bozza per entrambe le sessioni. Totale originali 44.423,37 €. Rollback concluso. Il test non copre il trasporto HTTP PostgREST reale delle coppie o la navigazione completa.
- concorrenza.py verifica separatamente il blocco in due transazioni indipendenti su PostgreSQL temporaneo con schema minimo e documento_crea simulato. Copre anche il rifiuto di un allegato incoerente e di un operatore escluso.
- prova-riparto.sql eseguito in rollback nella demo completa. Il costo pagato e le due quote 600/400 sono invariati, documento 1.220 €, IVA 220 €, da pagare zero. Non costituisce una prova completa di contabilità e liquidazione.
- schema.py verifica senza rete i tre esempi con lo schema 1.2.2 locale. Il controllo non equivale a verifica SdI. Il blocco del percorso ricezione è simulato con ESTERE_PILOTA_LOCALE uguale all'azienda e SUPABASE_URL su localhost. Non è stato attivato in produzione.

### Ripresa e OCR

Per OCR locale installato usare python3 scripts/estere/ocr_locale.py archivio.zip lettura.ocr.json e selezionare nel browser insieme lo ZIP e il file .ocr.json. Il file di testo derivato è riservato. L'abbinamento è per SHA-256. OCR e anteprime restano manuali. Nessun servizio AI a consumo utilizzato. Per la ripetizione del test locale usare OCR_FILE=percorso/lettura.ocr.json node scripts/estere/verifica.mjs archivio.zip. Il test usa risposte simulate del registro e controlla la riapertura del lotto.

### Limiti prima di estendere il pilota

Il CSV deve contenere Date,USD,CHF,... e unità estere per euro, una riga per giorno ISO. Non vengono scaricate quotazioni né contabilizzate differenze di cambio. L'aliquota ricordata è un suggerimento revocabile per 30 giorni dopo scelta esplicita dell'operazione. I promemoria sono limitati alle ricevute visualizzate e confermate. Google e Amazon sono riconoscimenti testuali preliminari verificati su esempi sintetici. Le rettifiche, i casi multi-aliquota e le operazioni incerte restano manuali.

Restano da validare la matrice fiscale aggiornata con il professionista, i permessi di delega e piano, l'archiviazione in produzione, la riconciliazione di incassi e anticipi e l'intero ciclo del provider simulato, inclusi scarti e rettifiche. Non sono disponibili misure di accuratezza fiscale su documenti reali, di costo totale per bozza o di tempo attivo dell'operatore. Prima di un rollback dello schema verificare la presenza di allegati e conservarli. Lo script rollback.sql elimina la tabella degli allegati e va usato soltanto in una replica sacrificabile.
