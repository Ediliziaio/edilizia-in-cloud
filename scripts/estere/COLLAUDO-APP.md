# Fatture estere · collaudo del 21 dicembre

## Esito e perimetro

Build locale di App su Chromium e WebKit. Accesso automatico di due utenti diversi tramite Supabase Auth locale. Pagina Fatture ricevute aperta direttamente, pulsanti e campi dell’applicazione reale, chiamate PostgREST alla copia isolata di Demo Azienda 2. Credenziali e documenti assenti dal repository. Nessun invio al provider. L’estensione pg_net non era attiva. Le prove non certificano la consegna né gli scarti SdI.

Il profilo demo di origine è rimasto a fatturazione esterna. Solo il clone temporaneo ha operato in modalità nativa. I due browser hanno letto lo stesso archivio, incluso l’indice OCR locale. Entrambi hanno avviato l’importazione e la preparazione. A differenza della prova precedente, le richieste passavano dall’app alle funzioni SQL via HTTP, con transazioni indipendenti. La rete del clone era disabilitata. A fine verifica il clone e il server temporaneo sono stati rimossi.

## Risultati

| Passaggio | Osservato |
|---|---|
| Lettura del lotto | 249 file in ciascun browser, 6 testi OCR da verificare |
| Importazione | 19 coppie EUR coerenti, 19 ricevute uniche, 38 allegati |
| Impronte SHA-256 | 38 su 38 uguali ai file nell’archivio |
| Importo degli originali | 44.423,37 € |
| Simulazione TD17 | 7 bozze, IVA 3.432,57 € |
| Simulazione TD18 | 6 bozze, IVA 2.562,85 € |
| Simulazione TD19 | 6 bozze, IVA 3.777,72 € |
| Scadenze aggiuntive e importi da pagare delle bozze | 0 |
| Nuovo accesso | Stessi 19 collegamenti in entrambi i browser, un editor aperto e una coppia riscaricata per browser |
| Regressione | 57 test mirati superati. TypeScript e lint del componente modificato superati |

I 211 file rimanenti non sono stati trasformati in bozze. Includono copie, documenti non abbinati, proforme e casi fuori dal perimetro del pilota. Il numero dei file non corrisponde al numero di fatture.

## Ipotesi della simulazione

Partita IVA fittizia, operazioni alternate per esercitare tutti e tre i tipi, aliquota del 22% e date di prova 1 febbraio 2025. Non usare queste scelte per registrazioni effettive. L’applicazione ha verificato la coerenza tecnica dei risultati. Nessuna validazione fiscale della natura delle 19 operazioni. Controllo aggregato ripetibile tramite verifica-app.sql prima della rimozione del clone.

## Da chiudere prima della produzione

Validazione del trattamento fiscale effettivo, cambi da fonte esterna e contabilizzazione degli anticipi, casi multi-aliquota e rettifiche, verifica deleghe e piani, simulazione completa di scarti e rientri del provider. Gli XML di esempio verificati in precedenza non sono le 19 bozze create nel collaudo.

## Secondo collaudo con scadenzario e cantieri

Clone effimero senza pg_net, con due accessi Auth distinti in Chromium e WebKit. Riletti 249 file per browser, 19 ricevute con due originali ciascuna e 19 bozze. In questa prova la prima integrazione usa due basi simulate, 1 € al 10% e il resto al 22%. Le classificazioni sono di collaudo.

1. Con la visibilità delle fatture non registrate disattivata, verificare che una ricevuta senza costo rimandi alla registrazione. Evitare di modificare questa preferenza per conto degli utenti.
2. Attivare l'opzione solo sul clone. Aprire Scadenzario da una ricevuta, verificare una sola uscita e confrontare il link alla bozza e gli hash dei download PDF e XML con l'indice del lotto.
3. Dal riepilogo selezionare due cantieri e salvare 60% e 40%. Ripetere su un secondo documento. Riaprire con WebKit e verificare entrambe le quote. Il test usa una riapertura esplicita, senza misurare Realtime.
4. Disattivare l'opzione sulla copia. Per le 19 ricevute del lotto restano due collegamenti allo scadenzario e 17 indicazioni di registrazione. Eseguire verifica-cantieri.sql sul clone per controllare i centesimi e le scadenze. Dalla prima bozza riaprire gli originali con entrambi gli operatori.
5. A 390 px i pannelli dell'elenco bozze hanno larghezza interna pari alla larghezza visibile in entrambi i browser. La prova non copre ogni schermata mobile.

Nessun invio al provider. I 211 altri file restano fuori dalla preparazione in serie. La verifica automatica copre 486 test in 39 file. Le modifiche successive al posizionamento del collegamento in EditorDocumento sono state verificate in entrambi i browser e con TypeScript.

## Riesame dei PDF singoli

Applicare pdf-servizi.sql solo sul clone dopo allegati.sql. Il nuovo percorso accetta PDF Meta con numero FBADS, dati completi e riscontro nel registro privo di conflitti. I dati fiscali e la natura del servizio richiedono conferma. Le decisioni locali vengono conservate solo salvando il lotto. Il CSV non contiene il testo OCR o i file.

Chromium e WebKit con due operatori distinti hanno riletto i 249 file. Sulla stessa ricevuta da 57 euro, con anagrafica simulata, un solo operatore ha ottenuto la registrazione. Il tentativo concorrente è stato respinto. Controllati il download PDF tramite SHA256, una bozza TD17, zero da pagare sulla bozza e nessuna scadenza aggiuntiva. Nessun XML originale inventato. La prova non estende la validazione fiscale agli altri 69 candidati.

Seconda prova sullo stesso clone. Il registro ha riconosciuto il primo PDF e il numero di candidati è sceso a 69. Anche sul secondo PDF da 8 euro un solo inserimento ha avuto successo. L'altro operatore ha ricevuto il messaggio specifico di duplicato. Il controllo finale ha restituito due TD17 in bozza per 65 euro di originali, zero scadenze delle integrazioni. Restano 68 candidati senza prova individuale. Clone rimosso dopo il test.

## Coda dei 68 PDF di servizi

Su replica isolata, Chromium e WebKit con due amministratori demo hanno registrato 34 originali ciascuno. Confrontati SHA-256, numero, data e importo con Coda211.csv. Creazione via RPC locale con parametri sintetici, IVA 22% e data di ricezione uguale alla data documento. Verifica68.sql (file verifica68.sql) controlla totale di 7.492,16 EUR e 68 TD17 senza seconda scadenza.

Per ripetere sul clone applicare realtime.sql e verificare che PostgreSQL consenta il plugin wal2json e lo slot di replica sia attivo. Con due sessioni aperte sul pannello, simulare solo sulla copia il campo sdi_stato su tre bozze distinte. AT poi NS sulla prima, RC sulla seconda e MC sulla terza. Tempi osservati fino alla visualizzazione su entrambi i browser 6599, 2208, 2582 e 4767 ms. Nessuna trasmissione. Il test copre la propagazione degli stati, non il trasporto SdI. Compensazioni e storni verificati con test separati, senza completare l'interazione nei due browser.

## Ripetizione con due operatori e verifica di riuso

Nella copia temporanea locale con pg_net e pg_cron disattivati, due amministratori demo distinti hanno analizzato lo stesso ZIP in Chromium e WebKit. Il primo avvio ha incontrato PGRST002 durante la preparazione dello schema. Entrambi hanno poi importato in contemporanea le 19 coppie. La prova di ripetizione inizialmente attendeva erroneamente 19 nuove importazioni. La nuova verifica riuso249.mjs attende invece il collegamento ai documenti già presenti.

| Gruppo | File |
|---|---:|
| Coppie importabili | 38 |
| PDF da controllare | 70 |
| Acconti e cambi | 51 |
| Possibili duplicati | 38 |
| Da separare | 27 |
| Altre verifiche | 25 |

Sono 249 file con 246 impronte distinte. I possibili duplicati richiedono riscontro. Le 38 impronte dei file registrati sono presenti nell’archivio. I 211 file fuori dalle coppie sono stati classificati, senza nuova registrazione. Riscontro SQL tramite verifica-app.sql con 19 ricevute da 44.423,37 € complessivi, 19 bozze con importi e IVA coerenti, nessuna scadenza aggiuntiva. TD17, TD18 e TD19 assegnati a rotazione per test. Validazione XSD sui tre esempi locali. Nessuna attestazione fiscale dei documenti reali.

Dopo la modifica alle letture di accesso, simulato un 503 PGRST002 per browser. Entrambi hanno recuperato e restituito gli stessi 19 ID. I test su scritture non ripetute coprono POST, PATCH e DELETE. Rimane possibile un timeout se il server resta indisponibile. Un utente sintetico esterno al pilota non vede gli allegati e non può preparare documenti.

Eseguire saldo-note.sql sulla replica demo prima di prova-saldo-note.sql. La prova in rollback verifica due note da 150 e 50 €, due anticipi da 300 e 400 €, riparto del secondo tra due fatture, doppia richiesta con la stessa chiave e blocco dell’eccedenza di 0,01 €. Superati inoltre prova.sql, prova-riparto.sql e prova-coppie.sql. Suite mirata di 542 test superata. Replica rimossa a fine collaudo.
