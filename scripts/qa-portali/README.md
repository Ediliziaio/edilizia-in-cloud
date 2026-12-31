# Verifica dei portali

Lo schema in `supabase/proposals/20300201090000_portali_documenti_report.sql` resta fuori dalle migrazioni automatiche. Il client gestisce l’assenza delle nuove RPC. Le simulazioni, gli indicatori, il grafico annotato, la sintesi e le attività ricorrenti usano la versione corrente dell’app.

## Test ripetibili

- Con PostgreSQL 17 in PATH, `bash scripts/qa-portali/verifica.sh` crea un cluster temporaneo senza TCP. Applica la proposta due volte e prova allegati, revisione concorrente, ruoli lato impresa, promemoria, riepiloghi e revoca delle pubblicazioni. Le funzioni di autorizzazione esterne sono simulate.
- `npx vitest run portaliAnalisi portaliSchede corniceStudio studioReportTitolare agenziaLavoro` verifica i calcoli e gli stati dell’interfaccia.
- Da telefono, usare Persone → Documenti e messaggi dello studio. Da computer, usare Persone → Commercialista. Il collegamento alle firme rispetta permessi e disponibilità del modulo FEA. L’approvazione di un PDF nel fascicolo conferma la verifica del documento. La firma elettronica ha un iter separato.
- In Agenzia → Dal lead all’ordine, selezionare una campagna. Con 175.000 euro di ordini, 3.000 di pubblicità e un margine ipotizzato del 20% il risultato è 32.000 euro. Le accettazioni si contano per lead, come nella sorgente. Verificare anche la mancata condivisione degli importi.
- La ricerca per tema funziona offline sui dati già disponibili. Se il browser ha un modello locale disponibile, può scegliere una delle voci. Il modello non produce i dati né le azioni.
- Le date delle note nel commento sono nel formato [GG/MM/AAAA]. Le note sono visibili al cliente quando il commento viene pubblicato.

## Prima dell'attivazione server

Provare su una preview con deleghe reali e due aziende distinte. Controllare le RPC sia da lettore che da collaboratore, amministratore e utente revocato. Provare una riassegnazione della delega e la revoca durante la sessione. Verificare la disponibilità di pg_cron per i solleciti. Il job verifica ogni giorno alle 07:30 UTC le richieste scadute e invia solo messaggi interni. I PDF sono conservati in una tabella privata con limite di 4 MiB. Il controllo dell’intestazione del file è elementare. Prima di aprire il caricamento esterno definire conservazione, scansione dei file e limiti di utilizzo del servizio.

L’approvazione dell’agenzia pubblica soltanto periodo, commento, lead e vendite nel cruscotto marketing dell’amministratore dal giorno selezionato, ora italiana. Cambiare il report revoca la condivisione. Il promemoria di revisione è un’attività distinta. Il riepilogo dello studio viene calcolato all’apertura sul mese solare precedente.

## Ripristino

Per il client ripristinare il commit precedente. Se lo schema è stato attivato, disabilitare il job portale-solleciti, revocare EXECUTE sulle quattro funzioni pubbliche di questa proposta e verificare la scomparsa degli accessi. Conservare richieste e allegati fino alla decisione dell’amministratore. Non eliminare le tabelle per ripristinare il client.
