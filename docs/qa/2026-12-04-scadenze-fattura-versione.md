# Scadenze fattura e aggiornamenti automatici — 4 dicembre 2026

## Problema e riscontro

Nella fattura Vulcano 1/253, osservata senza scritture, una PATCH automatica Deno ha preceduto un salvataggio dell'editor con la versione precedente. Il salvataggio successivo ha risposto HTTP 200 con corpo di due byte e nessuna riga: il controllo ottimistico ha quindi rilevato un conflitto. Non è evidenza di un permesso rimosso. Il generatore PDF aggiorna pdf_url e, come ogni UPDATE, incrementa version. Non si può attribuire con certezza la specifica PATCH al generatore dai soli log della tabella.

L'editor reinviava anche tutti i campi non modificati, attivando trigger UPDATE OF sui totali. Le date del piano rate non erano allineate alla scadenza riepilogativa; aggiungere una rata riutilizzava l'intero totale. Le operazioni puramente sulle scadenze non devono ricalcolare i valori di un documento emesso.

## Correzione

- Payload con i soli campi cambiati rispetto alla baseline confermata; coda di salvataggio e filtro version conservati.
- Lettura autorizzata della riga corrente dopo UPDATE senza righe; un solo nuovo tentativo soltanto se l'intero documento letto è invariato. Si ignorano esclusivamente version, updated_at e pdf_url. Dati utente, stato SDI e incassi restano nel confronto. Ogni tentativo mantiene azienda, documento, cancellazione e versione nei filtri, senza allargamenti RLS.
- Documenti emessi inizializzati senza ricalcolo implicito. Cambio della scadenza non modifica righe, prezzi o IVA.
- Scadenza riepilogativa sincronizzata con la prima rata aperta. Con più rate le date si modificano nel piano, con indicazione esplicita nella testata. Le vecchie fatture con testata vuota mostrano il riepilogo derivato senza scritture.
- Giorni per rata, con calcolo immediato dalla data fattura. Esempio: 04/12/2026 +30 = 03/01/2027; +60 = 02/02/2027. Giorni di calendario, nessuna regola fine mese implicita.
- Aggiunta della rata con il solo importo non ancora distribuito, numerazione riallineata dopo rimozione; date e importi leggibili e accessibili. Traduzioni in otto dizionari base.

## Verifiche e limiti

122 test locali PASS su 11 file, due casi già esclusi dalla suite esistente. Incluse prove PostgreSQL/PGlite con policy aziendale, due editor, versione obsoleta dopo PDF, conservazione dei dati del collega, stato cambiato, secondo conflitto durante recupero e caso sintetico con gli importi/piano della 1/253. Prima della correzione, cinque delle sei nuove prove iniziali fallivano.

Lint mirato: nessun errore, un warning preesistente sull'hook documenti. Compilazione completa e pipeline di rilascio sono verificate separatamente prima di dichiarare la pubblicazione completata; il report esterno contiene gli esiti definitivi.

Nessuna migrazione, nessun cambiamento permessi, nessuna bonifica dei documenti e nessun invio SDI. Tutte le prove con scritture usano dati sintetici isolati. La fattura reale resta nella gestione dell'azienda; i test non ne modificano le date o gli importi. Il master prompt generale non è avviato da questo intervento.

## Rilascio e ripristino

Pubblicazione solo dal ramo main dopo i gate della CI. Per ripristinare il frontend usare un revert dei commit dell'intervento; non ripristinare o cancellare le fatture nel database. Nessun rollback SQL necessario.
