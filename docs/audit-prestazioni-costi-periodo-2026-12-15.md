# Conto economico e pagamenti da sistemare

## Evidenze del 15 dicembre 2026

Nei log aggregati tra le 00:00 e le 14:15 italiane gli 87 annullamenti del gruppo cg_get_ che menzionano user_can_read_accountant_company passano tutti dalla riga 101 della funzione interna del conto economico. Il punto corrisponde al confronto con i cedolini. Il contesto individua dove è avvenuta l'interruzione, senza misurare il costo esclusivo del controllo di accesso. Il gruppo comprende anche altre richieste oltre alle 81 del conto economico e del grafico mensile descritte nell'audit precedente.

## Intervento locale

- Migrazione 20291215170101. I due lettori economici aggregano una volta i costi per mese e classificazione. Riusano i gruppi per totali, costi senza classificazione e conguagli dei mesi con cedolini. Restano distinti i due percorsi di autorizzazione.
- Migrazione 20291215170102. L'elenco delle rate segnalate come pagate calcola la copertura una volta per costo e la usa sia per il filtro sia per il residuo mostrato. Il ramo relativo alle fatture senza rate rimane invariato.
- Annullamento delle letture obsolete per riepilogo delle scadenze, etichette delle opportunità, elenco, dettagli e candidati dei pagamenti. Le scritture non ricevono il segnale di annullamento.
- Ricerca fatture già dotata di interruzione, attesa durante la digitazione e controlli di accesso. Nessuna modifica alla ricerca SQL in questo intervento.

## Prove

| Prova isolata | Prima | Dopo |
|---|---:|---:|
| Gruppo di calcoli CE, mediana di tre esecuzioni | 364 ms | 153 ms |
| Pagamenti da sistemare con 1.200 rate, una prova | 3.103 ms | 1.060 ms |

Ripetere con BENCH_CE=1 su src/test/logic/cgLettoriPeriodo.test.ts e BENCH_LETTURE=1 su src/test/logic/lettureSaldiTesoreria.test.ts tramite Vitest. I test PGlite caricano prima le definizioni precedenti e applicano due volte la migrazione. L'ordine può favorire la seconda misura per effetto della cache. Il benchmark CE confronta 12 combinazioni di lettore e periodo, gli accessi negati e il dettaglio dei 12 mesi. Usa 12.000 costi sintetici più casi di controllo, con una tabella al posto della vista e alcune funzioni ausiliarie simulate. Il test pagamenti controlla parità dei risultati, altra azienda e sola lettura. Non sono misure di pagina né una prova dei ruoli reali di Supabase.

## Verifica e ripristino

Prima della pubblicazione salvare con pg_get_functiondef le tre funzioni interessate, proprietari, permessi e configurazioni nella specifica installazione. I nomi interni includono identificatori locali. Verificare in staging la sequenza di migrazioni precedente e applicare le nuove in ordine, ciascuna in transazione. Una definizione inattesa blocca la modifica. Non rimuovere i controlli sulle impronte per forzare la pubblicazione. Provare gli accessi effettivi con ruoli separati, documenti contestati, anticipi e storni. Confrontare tempi, p95, annullamenti e risposte con gli stessi periodi. In caso di regressione ripristinare il frontend e le tre definizioni salvate in ordine inverso, verificando l'assenza di revisioni successive. Non utilizzare le fixture di test come migrazioni.

Restano da misurare in staging la vista reale, i costi delle verifiche documentali, le ricerche estese e le funzioni di scadenzario e opportunità. La cancellazione nel browser non garantisce l'interruzione sul server. Nessun aggiornamento del database di produzione.
