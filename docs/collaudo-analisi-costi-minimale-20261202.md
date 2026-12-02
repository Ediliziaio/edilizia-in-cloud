# Analisi costi essenziale — collaudo locale del 2 dicembre 2026

## Modifiche

- Riepilogo compatto con ricavo, costi e margine; importi mancanti indicati con «—» e conteggio dei dati da completare.
- Descrizione breve nella tabella, risorse e provenienza apribili. Eliminati il minimo di altezza ereditato dal titolo e il contenitore vuoto sopra la chat.
- Silvio propone una struttura di risorse della singola lavorazione, senza valorizzare quantità, unità o prezzi. Il servizio AI è quello già configurato; vengono trasmessi la descrizione della lavorazione e gli identificativi necessari al protocollo, non costi privati o prezzi cliente.
- Revisione con scelta delle singole risorse; nessuna applicazione con selezione vuota. Blocco in caso di cambio di azienda, documento, revisione o dati della voce. Costi esistenti non sovrascritti.
- Storico con date dei campioni, attendibilità prudente e segnalazione di dati vecchi/variabili. Materiali dichiarati incompatibili esclusi anche se il codice coincide.
- Confronto differito con la sola commessa attiva collegata, filtrato per azienda, dichiarato provvisorio. Non rappresenta un apprendimento automatico del modello: i dati storici sono riferimenti da confermare.

## Prove reali nel browser

Ambiente localhost:8080, Demo Azienda 2; persistenza isolata su PostgreSQL QA locale:8084, provider AI reale autorizzato con scenario inventato. Nessuna preview, push, deploy o migrazione remota.

1. Prima richiesta sulla posa del pavimento bagno: protocollo valido ma 12 risorse, comprese demolizioni non richieste. Proposta annullata senza salvataggio.
2. Corrette le istruzioni sul perimetro e aggiunta selezione delle risorse. Seconda richiesta reale: posatore, collante/stucco, distanziatori/consumabili; nessuna demolizione proposta.
3. Deselezionate tutte le risorse: conferma disabilitata. Selezionato soltanto il posatore: salvata una sola risorsa, con prezzo, quantità e unità vuoti, fonte «Proposta Silvio · da verificare».
4. Verifica diretta del record locale `preventivo_analisi_costi`: una sola risorsa, versione 1; revisione del computo invariata. Evidenza in `work/preventivi-simulazioni-20261202/analisi-costi-prova-ai-locale.json`.
5. Provenienza apribile mostra data del prezzo assente e necessità di verifica. Costi e margine restano «—».
6. Preventivo senza commessa collegata: messaggio esplicito, nessun consuntivo inventato. Il caso con commessa e scostamento è verificato tramite test del caricatore con dati controllati, non su una commessa reale remota.
7. Desktop e mobile 390×844: riepilogo leggibile, tabella adattata in righe, larghezza documento 390 px, nessuna eccedenza orizzontale. Dimensioni del browser ripristinate.
8. Terza richiesta reale sulla posa del rivestimento pareti: quattro risorse pertinenti (posatore, adesivo, stucco/sigillante, distanziatori/profili), nessuna demolizione o acquisto di piastrelle. Proposta annullata senza salvataggio.

## Revisione indipendente

Corretti prima della consegna: campo `orders.order_number` inesistente sostituito con `order_code`; escluse commesse cestinate tramite `deleted_at IS NULL`. Test aggiornato per verificare selezione e filtro.

## Verifiche automatiche

- Suite ampia: 2.789 test superati su 2.790; un controllo del testo del prompt non superato durante l'aggiornamento della composizione AI. Non si dichiara questa esecuzione interamente verde.
- Ripetizione finale dei file interessati, dopo le correzioni: **37/37 test superati**, nessun pendente. Include composizione AI, selezione, risposte obsolete, UI, storico, fonti e caricatore consuntivi. Report: `work/preventivi-simulazioni-20261202/test-costi-finale-mirato.json`.
- Corretta anche una fragilità del test privacy: cercare «500» nell'intero JSON poteva intercettare un UUID casuale; il controllo verifica ora i messaggi effettivamente inviati. Prezzi e costi non vengono aggiunti al contesto della richiesta.
- ESLint: **212 file, 0 errori e 0 avvisi**. `git diff --check` superato.
- TypeScript dell'area verificata: **exit 0**, configurazione mirata con 195 file espliciti e relative dipendenze. Corrette annotazioni mancanti nei nuovi test; nessuna esclusione aggiunta per nascondere errori.
- La build locale a memoria ridotta era già stata verificata nella precedente consegna (`docs/collaudo-build-lint-silvio-20261202.md`); non è stata rieseguita per queste modifiche UI/logiche.

## Limiti

La qualità semantica delle risorse proposte dall’AI richiede sempre revisione: la prima prova ha dimostrato che le istruzioni da sole non garantiscono il perimetro. I valori economici del modello sono scartati. Nessun prezzo storico viene certificato o aggiornato automaticamente. Il confronto consuntivi non presume che tutti i costi della commessa siano già registrati.
