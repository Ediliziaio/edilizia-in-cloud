# Più subappaltatori sulla stessa voce

Richiesta: una sola voce «Ponteggi», con montaggio, noleggio e smontaggio affidati a ditte diverse. Sviluppo e verifica iniziale su localhost; successivamente autorizzata una prova diretta in Demo Azienda 2. Nessuna pubblicazione della funzione.

1. Aggiungere un'attività all'affidamento, conservando gli affidamenti precedenti come attività non specificata. Le quantità si ripartiscono fra ditte della stessa attività. Attività differenti possono usare la stessa quantità della voce.
2. Esporre attività e ditte dal computo, consentire aggiunta, modifica e rimozione delle bozze. Le quote già contrattualizzate seguono il percorso di variante esistente.
3. Riportare l'attività nel testo dei contratti e delle richieste. Ogni quota mantiene il proprio identificativo, prezzo e collegamento al contratto.
4. Calcolare i costi sommando gli affidamenti. Il ricavo della voce resta unico; con attività distinte non attribuire artificialmente il ricavo o un margine a ogni ditta. Le quantità di attività differenti non rappresentano avanzamento dei lavori.
5. Provare tre ditte, quote della stessa attività, salvataggio e ricaricamento, limiti quantità, contratti, regressione legacy e isolamento delle aziende con PostgreSQL locale e test UI.

La modifica SQL resta in `dev/multi-subappaltatori/schema.sql`, fuori dalle migrazioni applicate automaticamente alla pubblicazione. Conservare i wrapper dei permessi esistenti: modificare solo i controlli interni che aggregano le quantità.

## Verifica locale

- Implementati attività per voce, prezzi separati e descrizione dell’attività nei documenti.
- Eseguito il caso Ponteggi con 3 ditte da browser: 300 mq, acquisito 18.000 €, costi 1.200 + 2.400 + 900 = 4.500 €. Dati conservati dopo ricaricamento e riavvio del server.
- Test UI e logica sugli affidamenti, contratti, richieste e oltre 1.000 quote. Controlli PostgreSQL su quantità, contratti, varianti, rimozione bozze e accessi tra aziende.
- La validazione dell’intero schema e dei wrapper commerciali in staging precede un eventuale rilascio. Nessun deploy richiesto o eseguito per questa funzionalità.

Esito finale: 58 test UI/logica e 20 verifiche PostgreSQL superati. TypeScript circoscritto (`tsconfig.multi-subappaltatori.json`) superato. TypeScript globale non completato: esaurimento del limite di memoria di 12 GB. Lint senza errori, con il warning preesistente sull’esportazione del hook nello stesso file del componente.

## Verifica diretta in Demo Azienda 2 — 10 dicembre 2026

Su richiesta dell'utente, creata da interfaccia la commessa `TEST-MULTI-SUB-101226`, id `a921c6cc-81fb-4832-83c4-1ae693292747`, esclusivamente nell'azienda demo `d2000000-0000-4000-a000-000000000002`. Cliente Famiglia DEMO 2026 1, imponibile 18.000 €, IVA 10%, stato Lavori programmati, incassato zero. Creata la fase `Ponteggi — TEST multi-subappaltatori`. Commessa e fase confermate dopo ricaricamento.

Nel percorso Cantiere → Lavorazioni → Ditte e contratti il selettore della fase è singolo: scegliendo prima `DEMO CFO · Squadra sub` e poi `DEMO CFO · Squadra mix`, la seconda sostituisce la prima e il pulsante rimane `Assegna ditte e costi (1)`. Le scelte non sono state applicate. Nessun contratto, invio, firma o pagamento effettuato.

La ricerca del listino per `ponteggio` e `ponte` non restituisce voci: la fase di prova resta senza voci del computo. La scheda Subappalto della fase mostra il lavoro a corpo e i comandi Chiedi preventivo / Prepara contratto. Questa verifica riproduce il limite del selettore della fase, ma NON costituisce collaudo degli affidamenti multipli per voce né dei nuovi salvataggi SQL, ancora solo locali.

Il codice `DitteContrattiCommessa.tsx` dispone già del percorso `Chi fa cosa` verso `AffidaVociDialog`, visibile solo in presenza di voci. Prima del rilascio va verificato anche questo ingresso con una voce di computo e resa chiara la distinzione tra ditta dell'intera fase e attività della singola voce. Il collaudo completo della nuova funzione nell'azienda online resta da eseguire dopo disponibilità del relativo schema e frontend.

## Aggiornamento del percorso e preparazione del collaudo online

Aggiunto «Più ditte e attività» su ogni fase in Ditte e contratti; il dialogo si apre sulle sole voci della fase. Il comando generale «Ripartisci tra più ditte» riapre tutte le voci. Il selettore singolo è esplicitamente «Ditta per l’intera fase».

64 test UI/logica e 21 verifiche PostgreSQL (compresa la riapplicazione idempotente) superati. TypeScript circoscritto, incluso DitteContrattiCommessa, superato. Migrazione applicata con MCP e registrata come `20290901560000_subappalto_attivita_distinte`; wrapper e permessi conservati. Le indicazioni “solo locale” nelle sezioni precedenti descrivono le verifiche iniziali.
