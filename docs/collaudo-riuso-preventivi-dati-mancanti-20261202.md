# Riuso preventivi e dati mancanti — collaudo locale 2 dicembre 2026

Ambito: Demo Azienda 2, localhost8080 e archivio SQL sintetico privato localhost8084. Nessun push, deploy o preview. Provider AI già configurato utilizzabile solo con scenari inventati. I test automatizzati dell’assistente usano trasporti controllati; separare dalle prove browser con AI reale.

## Riuso storico

Selettore inline «Da un vecchio preventivo» negli strumenti di Silvio, sia nel preventivo sia nella chat principale del computo. Legge metadata classici/nativi e dettaglio pubblico solo su scelta, con azienda, permessi, abort e guardia sulla revisione. Esclude documento corrente e cestino. Nessuna scrittura sul documento sorgente.

Le quantità non vengono copiate. Prezzi disattivati inizialmente; opt-in con provenienza storica, data/stato e avviso di verifica. Sconto originario di riga applicato una sola volta al prezzo unitario; nessuna IVA, sconto globale, cliente o costo interno trasferito. Offerta rifiutata e prezzo indicativo non diventano prezzi riutilizzabili. Nessuna fonte storica viene spacciata per tariffa di prezzario.

## Dati mancanti

Un campo alla volta, compilazione locale tramite patch revisionata e undo, senza perdere il testo in composizione. Null distinto da zero; prezzo zero richiede trattamento esplicito nella voce. Unità native validate. Rinvii persistiti nella progressione della voce, compresi unità e specifica rinviate insieme. Evidenza inviata al modello limitata ai fatti pubblici del computo, provenienza storica e domanda prioritaria; non riempie sconosciuti con0/1.

## Verifiche automatiche

- Suite complessiva:289/289 verdi.
- Dopo ultimi correttivi:57/57 mirati verdi (storico, pannello, Workspace e rinvii roundtrip).
- ESLint dei file interessati: nessun errore o warning.
- Simulazione live su archivio locale: passata. Bagno80€/mq−10%=72€/mq; nuova quantità8mq→576€. Copertura nuova quantità120mq×45€→5.400€. Infissi rifiutati senza prezzo; rinvio quantità mantiene null. Duplicati, documento corrente, azienda estranea e sorgente invariata verificati.

Problemi corretti durante review: colonna classica inesistente, cestino, limiti prezzo salvabile, motivi tecnici confusi con rinvii, unità invalide, rinvii persi alla riapertura e collisione dei rinvii unità/specifica. Nessuna modifica allo schema o migrazione necessaria per questa funzionalità.

Controllo tipi esteso ai file interessati e ai relativi test: passato (tsconfig-riuso-dati.json), dopo correzione di tre inferenze null/any e import del solo client QA locale. Nessuna build completa ripetuta per questa consegna.

## Prove browser con Silvio reale

Percorso su Demo Azienda2: nuova chat computo → Da un vecchio preventivo → cerca QA-STO-BAGNO → seleziona solo posa → abilita esplicitamente prezzi → importa. Verificato default prezzi disattivo, quantità nulla, prezzo netto storico72€ e avviso fonte2024. Pannello locale chiede soltanto quantità;8mq confermati senza chiamata AI. Inclusione esplicita, review e salvataggio locale UUID73b3741e-0d03-4c5c-ae5a-a2af786fde39, revisione1, totale576€. Audit SQL salvato in work/preventivi-simulazioni-20261202/riuso-browser-saved-audit.json: nessun costo importato, origine company e basis storico conservati.

Due richieste reali al provider configurato usando solo lo scenario inventato. La prima risposta non ha ripetuto quantità ma ha omesso il totale; corretto riconoscimento delle richieste sui totali con riepilogo software. Seconda richiesta dopo riapertura: risposta definitiva «Netto576€», IVA/lordo da definire, nessuna mutazione; pulsante Rivedi e salva disabilitato. La bozza riaperta conserva quantità8 e prezzo72, senza falsi cambiamenti. Corrette anche etichette tecniche in inglese e singolari/plurali.

Avvio sviluppo a freddo: primo caricamento ha richiesto Riprova/ricaricamento; a controlli conclusi l’ultimo riavvio è entrato normalmente. Nessuna cancellazione cache o perdita di memoria chat.


La prova live è nel file `work/preventivi-simulazioni-20261202/riuso-dati-live.test.ts`; eseguita con ambiente Node (il setup UI jsdom non è adatto alla rete live). Il primo tentativo UI è terminato per timeout del test; la prova Node reale conclude in171ms.

Controllo finale testo riepilogo commerciale:14/14 test passati. Server localhost riavviato per servire anche l’ultima pulizia testuale; archivio QA privato lasciato intatto.
