# WhatsApp Locale: errore 500 nella lettura della coda

## Causa riprodotta

La scheda Invii e automazioni di Demo Azienda 2 restituiva errore durante `list_queue`, mentre stato e conversazioni erano disponibili. La funzione SQL esiste, è eseguibile dal service role e restituisce correttamente una coda vuota per l’attore verificato. Il gateway ha URL HTTPS e configurazione presente.

Il controllo `validUuid` imponeva i bit RFC di versione e variante. L’identità demo salvata nel database ha versione 8 e variante 7: PostgreSQL la accetta, il validatore applicativo la rifiutava. `listCompanyOpenWaQueue` sollevava quindi un’eccezione prima di interrogare il database, trasformata dal gestore HTTP in 500. Il polling ogni dieci secondi ripeteva lo stesso errore.

## Correzione

Il controllo condiviso verifica ora esclusivamente la rappresentazione canonica UUID a 32 cifre esadecimali e trattini. Non modifica identità, dati, autorizzazioni, impostazioni del gateway o provider. L’attore continua a provenire dall’autenticazione, con controlli aziendali e ACL sulle righe.

Riferimento sul formato del tipo database: https://www.postgresql.org/docs/17/datatype-uuid.html.

## Prove

- Nuova regressione attraverso il gestore HTTP: identità sintetica con versione 8/variante 7, lettura coda e risposta 200; accesso a un’altra azienda ancora 403; nessuna chiamata al gateway. Prima della correzione la stessa prova restituisce 500.
- Inserimento locale in coda con la medesima classe di identificativo: l’attore viene autorizzato e conservato nel record.
- Input non UUID, tipi errati, cifre non esadecimali e suffissi aggiuntivi respinti.
- Suite backend WhatsApp, controlli Deno frozen, TypeScript mirato con dichiarazioni Node e lint sui test modificati.

Le prove di accodamento sono isolate in PGlite. Nessun messaggio WhatsApp reale viene inviato per il collaudo.
