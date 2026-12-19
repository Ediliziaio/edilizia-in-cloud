# Rapportini e rendiconti · verifica del 13 dicembre 2026

Le prove usano dati simulati e una copia locale parziale di Demo Azienda 2. Nessun invio al provider e nessun documento creato in produzione.

## Evidenze

1. **Presenze, materiali e costi**. Il test in whatsappRapportinoSafety usa lo strumento di creazione con un archivio simulato e la funzione della vista presenze. Due invii da 4 ore su cantieri distinti producono 8 ore. I reinvii sono respinti, 8 ore timbrate prevalgono e un annullamento senza timbrature lascia 4 ore. Lo script test-campo-labor-cost-sql.mjs controlla 10 tariffe, 50 prodotti monetari, approvazione ripetuta e storno dopo cambio tariffa. La prova locale portale_demo2.py --consuntivi ha restituito 12 esiti positivi, inclusi 20 pezzi rivalutati da 200 a 220 euro con XML ripetuto e consumo extra di 2,75 m senza alterare il contratto. Il ripristino locale con prova_rendiconto e bimestre ha verificato la correzione da 20 a 15, riapertura, annullamento e 6 cantieri con 6 ordini, 178 DDT, 278 XML e 113 rapportini. Dei 1.943 m ricevuti, 1.717 risultano consumati e 226 residui. Sono verifiche per segmenti. Resta il percorso unico con interfaccia autenticata e controllo di gestione.
2. **Listini**. Lo scenario scripts/prove-db/listini-commessa.sql controlla una tariffa generale di 50 euro e due committenti con 42 e 57 euro per la stessa posa. Rilegge il primo prezzo dopo il secondo. Le migrazioni relative a rientri, consegne, riepilogo e rendiconti individuano ora le copie della funzione tramite il riferimento del database invece di un numero fisso.
3. **Anteprima**. In Chromium isolato con dati sintetici, prove di serramenti, assistenza e trasporto. Il mezzo passa da 18 a 31 km. Il pannello desktop misura 398 px e la finestra mobile 388 px su schermo da 390, senza eccedenze orizzontali nella prova. Il confronto Prima e Bozza disattiva la sostituzione temporanea dei campi.
4. **WhatsApp**. La migrazione 20291213212000 espone al servizio il ruolo del responsabile. La lettura fallita del modello blocca l'operazione. I test locali controllano permessi, obbligatorietà, unità e campi del ruolo. check-whatsapp-rapportini-local.mjs applica la migrazione due volte. Le verifiche operations e sessions coprono rispettivamente 8 e 5 casi SQL isolati. Nessun collaudo con telefono reale.
5. **Effetti della configurazione**. Il pannello usa le regole in modifica e i blocchi della versione visualizzata. La prova nel browser verifica il cambio di testo disattivando i materiali. È una spiegazione delle regole, senza simulare una registrazione contabile.

## Rilascio

Prima del rilascio riallineare con main e ripetere i controlli in un ambiente autenticato. Applicare la modifica di ruolo prima del processore WhatsApp. In caso di regressione ripristinare il client e il processore precedenti, poi la definizione precedente della funzione di contesto. Per le funzioni di magazzino conservare prima le definizioni e i privilegi dell'ambiente di destinazione e provare il ripristino su copia. Evitare di cancellare movimenti o rigiocare i documenti.

## Esiti finali del laboratorio

- 86 file Vitest e 1.344 test superati con 3 processi e timeout di 15 secondi. Restano avvisi React su aggiornamenti asincroni nei test. Controllo TypeScript mirato su 14 file inclusa la configurazione dei test, ESLint sui file interessati coperti e Deno lint sui 5 file del processore.
- Build locale Rolldown riuscita in 1 minuto e 45 secondi con indirizzo locale e chiave di prova. La configurazione pubblica per la build di rilascio manca in questa copia.
- Dopo il blocco alla migrazione 7.000, il confronto con la funzione ricostruita dalle migrazioni 20290703200000 e 20290810110200 ha confermato la variante con richiesta_id e risoluzione dei trasporti. Entrambe le copie private avevano la stessa impronta. Ripresa transazionale sul database isolato da 6.999 fino a 7.007 migrazioni. La successiva prova da zero ha esposto tre errori 42501 su 13 controlli finanziari. La funzione di rientro materiali modificata risultava ancora registrata con il corpo precedente. La migrazione 20291213213000 aggiorna solo la coppia di impronte verificata, senza cambiare permessi. Applicata due volte, lascia zero lettori scoperti. In caso di ripristino riallineare nella stessa transazione il corpo e la sua impronta verificata.
- SQL listini superato, inclusi prezzi 42/57/42, 8 ore con costo 176 euro e tariffa scaduta senza prezzo. Superati tutti i 35 scenari di listini-api.mjs, inclusa la prova Chromium a 375 px, la separazione fra aziende e il costo unico da SAL e fattura.
- Nessuna pubblicazione su main. Da verificare anche la divergenza del ramo prima dell'integrazione.

Il collaudo finale scripts/prove-db/listini-e2e.sh è terminato con codice 0 da database vuoto. Applicate 7.008 migrazioni e 74 prerequisiti storage, zero patch differite, 13 verifiche finanziarie e 35 scenari superati. Rete esterna e cron disabilitati.
