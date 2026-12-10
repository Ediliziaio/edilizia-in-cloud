# Stato per il consulente e confronto ore

2 dicembre 2026. Lavoro locale su Demo Azienda 2, settembre 2026. Nessun commit, push, deploy, migrazione o modifica ai dati aziendali online.

## Funzioni implementate

Il quarto indicatore del Prospetto mensile mostra lo stato per il consulente. Usa il controllo SQL già presente, validato a runtime e legato ad azienda e mese della query. Richiede amministratore autorizzato, mese concluso, giornate presenti, conteggi coerenti fra server e griglia completa, misure HR valide, zero ostacoli e fonti aggiornate. Caricamento, errori, cache scadute e cambi di contesto sospendono Pronto. Il conteggio resta globale anche quando si filtra una persona. Lo stato di chiusura, il risultato zero in un filtro o l’uguaglianza delle ore non sostituiscono il controllo del server.

Il controllo riflette l’ultimo esito disponibile: non è una certificazione del consulente né una garanzia in tempo reale contro modifiche esterne non ancora osservate. Il comando Ricontrolla aggiorna le fonti e riattiva le verifiche esistenti. Le modifiche ai calendari invalidano il controllo della sola azienda interessata, anche con cambio azienda durante l’attesa; le chiavi delle quattro mutazioni preservano il contesto originario.

Il confronto è chiuso inizialmente, senza nuovi riquadri grandi o un secondo comando di download. Mostra ore previste SOLO sulle giornate registrate, ore HR e differenza HR/previste. Non inventa un monte ore contrattuale del mese. HR e cantieri sono confrontati soltanto sulla stessa persona e giornata, con collegamento univoco. Le giornate con ore di cantiere in attesa sono escluse. Mancanti, valori non numerici e zero sono distinti; omonimi rimangono separati. Le differenze sono informative, non diventano automaticamente errori o straordinario e non bloccano da sole la chiusura.

Cantieri e squadre selezionano persone; le ore HR rimangono quelle dell’intero mese di tali persone, mentre i rapportini usati nel confronto rispettano i filtri. Ore senza nominativo, giornate HR senza cantiere e giornate di cantiere senza HR sono esplicite e separate.

## Risultati della copia locale

- 1.061 giornate HR, 6.696 ore previste sulle sole giornate registrate, 7.868,93 ore HR.
- 409 giornate abbinate: 3.556,49 ore HR e 3.272 ore di cantiere, differenza cantiere meno HR -284,49 ore. La differenza non è dichiarata un errore amministrativo.
- 652 giornate HR senza cantiere; una giornata di cantiere senza giornata HR; 31 ore senza nominativo separate.
- Stato Da verificare: 171 controlli del mese ancora da completare. Il filtro Francesco Barbieri non nasconde il conteggio globale.

Il totale HR della copia comprende la precedente rettifica locale del 1 settembre per Francesco (7,5 ore). Nessuna rettifica è stata applicata online in questa operazione.

## Collaudo e limiti

87 suite e 942 test superati. Inclusi isolamento delle cache A/B, cambio azienda durante una mutazione calendario simulata, controlli aggiornati/scaduti, dataset parziali, mese corrente/futuro, omonimi, zero/mancanti, rapportini in attesa e fonti non autorizzate. Compilazione completa superata in 225,49 secondi. Controllo TypeScript mirato di tutti i nuovi file e dipendenze: zero errori. Non è stato rieseguito il controllo TypeScript globale dell’intero repository in questa fase. Lint: zero errori; rimangono cinque avvisi preesistenti per tipi any nel file delle festività.

Sei verifiche browser finali passate: stato globale, confronto, filtro personale, download PDF originale dal gestionale, layout 375 px senza allargamenti e ritorno al confronto chiuso. Nessuna eccezione JavaScript nella sessione finale. PDF filtrato scaricato: generato dall’applicazione, non ricostruito esternamente.

Durante la prima prova la lettura live della tabella hr_timbrature ha restituito HTTP 500 con statement timeout. È una lettura già esistente e resta un limite da approfondire sul servizio online; questa fase locale non applica indici, migrazioni o modifiche di produzione. Il collaudo finale usa le 2.220 timbrature della stessa copia originale utilizzata dal clone SQL, limitatamente al selettore del prospetto mensile. Il controllo server e il registro ore continuano a usare le vere funzioni SQL del clone. Le altre letture sono autorizzate e circoscritte alla demo. Le scritture aziendali online sono bloccate.

Un primo instradamento di prova troppo ampio ha restituito dati parziali anche al pulsante di timbratura: è stato corretto nel solo strumento di collaudo, limitandolo alla query mensile. Non sono state modificate timbrature aziendali. Gli esiti delle prove esplorative restano separati dalle sei verifiche finali.

## Rilascio e annullamento

Nessuna nuova tabella, servizio, agente applicativo o migrazione. Utilizzate le query e la funzione hr_verifica_mese esistenti. L’AI non è necessaria. Modifiche locali integrate con il lavoro già presente nel worktree, senza alterarne l’indice Git o pubblicarlo. Un futuro rilascio richiede riallineamento con il main corrente e relativi controlli. L’annullamento riguarda soltanto file applicativi e test, senza rettifiche del database.
