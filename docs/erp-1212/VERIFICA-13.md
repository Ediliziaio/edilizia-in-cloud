> [Verifica integrata più recente](VERIFICA-INTEGRATA.md). Documento storico. Le versioni delle migrazioni sono state rinumerate nel ramo integrato.

# Verifica ERP del 13 dicembre 2026

Ramo locale `codex/erp-audit-1212`, base `0a0848f1f`. Questo aggiornamento integra [architettura, rischi e misure precedenti](README.md) e [piano](PIANO.md). Nessun rilascio, invio a fornitori o modifica di dati remoti. Le tre migrazioni sono proposte locali.

## Risultati operativi

- Dal dialogo di collegamento di una fattura con merce, senza ordine o DDT già individuato e con i permessi richiesti, **Ricevi merce** prepara la consegna. L'operatore sceglie destinazione, righe e quantità reali. Confermando può creare il nuovo articolo. L'imputazione economica resta separata. Il sistema riusa il documento interno di origine fattura. La lettura della fattura lascia invariata la giacenza.
- Su una fattura sintetica con 50 pezzi di malta e trasporto, il secondo invio ha riutilizzato lo stesso documento. Due prove alternative con ripristino intermedio hanno prodotto rispettivamente 50 pezzi in commessa senza creare scorta centrale e 50 pezzi in magazzino con un movimento. Il trasporto è escluso. L'anteprima del listino propone 10 euro per pezzo. Ripetendo il salvataggio si ritrova la scheda esistente. Per i beni su misura vengono controllate anche le misure strutturate dell'ordine. La classificazione di tutti i testi liberi resta da convalidare.
- Il rapportino ammette l'inserimento di un materiale non censito con provenienza da verificare. La prova dell'interfaccia copre la registrazione. Resta da dimostrare il ricongiungimento automatico con documenti tardivi e il costo finale per un'impresa senza magazzino.
- In una prova separata, ordine di 100 m, ricezione autonoma, fattura a 20 euro, DDT tardivo e rapportino da 30 m. Con rilascio esplicito della riserva e scarico ripetuto si ottengono un carico, uno scarico da 600 euro, 70 m residui e una bozza con 30 m. La prova verifica il costo del movimento. La quadratura di tutte le viste economiche resta aperta.
- Prima della terza migrazione il saldo si correggeva ma la bozza conservava la quantità precedente. Ora 30 → 20 → 15 produce rientri per 15, saldo 85 e quantità 15 in bozza. Una nota lascia invariati i movimenti. Due annullamenti riportano lo stock a 100. In prove separate il rifiuto ripetuto ripristina la scorta e la riga manuale 25 × 30 conserva 750. Restano da verificare annullamento nel rendiconto, sostituzioni, riapertura, righe ambigue e periodi chiusi per ogni percorso.
- L'importo di una fattura XML su due DDT è stato verificato con richieste concorrenti e ripetute. Totale 100, due valorizzazioni, 4 m e prezzo medio 25. Due richieste da 3 sulla stessa ricezione da 4 hanno prodotto una sola quota da 3. Il primo clone ammetteva due DDT concorrenti. Completati i prerequisiti storici di unicità nel laboratorio, il secondo inserimento è stato respinto e il numero è rimasto disponibile l'anno successivo.

## Modifiche e riproduzione

| File o versione | Effetto e limite |
|---|---|
| CollegaFatturaCommesseDialog.tsx, collegaFatturaCommesse.test.tsx | Azione separata, protezione del doppio clic e creazione esplicita del documento per il magazzino |
| 20291213145000, listinoMaterialiRicevuti.test.ts | Proposta da ddt_consegne o fattura_ricezione_autonoma_quote, controllo misure e salvataggio in article_families |
| 20291213145100 | Rientro per differenza e gestione del rifiuto su campo_rapportini e warehouse_movements |
| 20291213145200 | Aggiornamento di appalto_rendiconto_righe in rendiconti_giornalieri solo per materiale univoco di bozza collegata, senza prezzo, senza SAL e con quantità iniziale invariata |
| laboratorio_ciclo.py, prova_sequenza_materiali.py, ciclo_rapportino.sql | Preparazione locale, test in transazione e confronto prima e dopo il rollback su 14 tabelle e indicatori di schema |

[Procedura PostgreSQL](../../scripts/magazzino-integrato/README.md) e [risultati aggregati](evidenze-13.txt). La copia temporanea del laboratorio storico ripristina parti di migrazioni. Usa righe operative sintetiche. Alcune RPC sono installate con autorizzazione interna senza i wrapper commerciali, la lettura delle consegne copre l'ufficio. Non certifica la parità con Supabase né tutti i ruoli.

- Comando combinato concluso con codice 0. Ciclo, 14 verifiche di concorrenza e riconciliazione, unicità DDT, 10 test Python, riferimento documentale e XML multi-DDT. Le suite si sovrappongono.
- Vitest su 337 file selezionati con percorsi esterni adattati localmente, 4.133 superati e 2 saltati. Avviso di timeout alla chiusura del processo di parseRapportinoCredito. Dopo l'ultimo test sulle misure, ripetizione mirata di 5 file con 46 superati, inclusa questa suite. Nessuna somma fra esecuzioni.
- ESLint e diagnostica TypeScript sul gruppo dei 33 file modificati in src superati. Il controllo isolato di un solo test senza le dichiarazioni Node del gruppo segnalava node:fs. Controllo applicativo tsgo su tsconfig.app.json con esito 0. Build locale rapida Rolldown riuscita in 1 min 56 s, 11.817 moduli. Restano da eseguire pipeline di rilascio e verifica post-rilascio. Nessuna nuova stima di miglioramento prestazionale.

## Stato e vincoli di rilascio

[Checklist](checklist.csv) con 74 sezioni applicabili, 32 da analizzare, 15 in analisi, 26 in verifica e 1 bloccata. Implementate e verificate localmente 18 sottoattività F1–F18. Nessuna intera sezione certificata su tutti i requisiti, quindi **0/74 (0%)**. Il totale dei difetti P0 e P1 resta indeterminato. [Matrice](matrice.csv) con 100 scenari, 10 superati nel perimetro SQL, 34 parziali, 55 da testare e 1 bloccato per E2E. Nessun fallimento finale nelle prove locali riportate. Il conteggio esclude le prove non eseguite.

Per chiudere 51 e 96 serve ancora un unico percorso con consegna diretta, consumo dalla stessa disponibilità di cantiere, conferma del responsabile, reimportazione dei file, nuova esecuzione dell'automazione e riscontro contabile. Le prove separate non dimostrano quel percorso. Per 100 e 72 occorrono ambiente equivalente con ruoli reali di prova, collaudo desktop e mobile e rilascio verificato. Restano aperte le altre voci della matrice, inclusi inventario, attrezzature, conversioni, trasferimenti, MRP completo e correzioni economiche. Nessuna bonifica dei dati storici. Restano validi i vincoli del piano su simulazione, backup, autorizzazione e ripristino.
