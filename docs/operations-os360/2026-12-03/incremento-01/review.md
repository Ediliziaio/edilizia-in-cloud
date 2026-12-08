# Revisione indipendente degli incrementi OS360 — 3 dicembre 2026

Baseline `10d1282863a175e12f4b4d2ac625e8a4d60992b3`, branch locale `codex/operations-os360-audit-20261203`. Revisore distinto da tutti gli autori. Modello ereditato dalla sessione, costo/token non esposti. Nessun accesso cloud, dato cliente, invio, provider a pagamento, push/deploy o DDL/DML remoto da questo revisore.

## Verdetto sull’incremento riesaminato

**Le correzioni riesaminate sono accettabili nel perimetro locale e sintetico descritto. Nessun P0/P1 aperto rilevato nei file e nei percorsi esaminati dopo le correzioni R1–R5.** Questo non certifica l’intero piano OS360, tutte le autorizzazioni installate, la build o una funzionalità già online.

## Perimetro e metodo

Letti CLAUDE, README e tutti i MP00–12 originali, coordinamento, piano integrato e diff degli incrementi WhatsApp, Campo, Attività e candidato fiscale. Ricognizione mirata, non analisi esaustiva di ogni endpoint del repository. Il vincolo utente confermato è Meta / WhatsApp Business API per nuovo bot e nuove automazioni; Locale resta escluso dal pilot e non modificato.

Esaminati:
- Runner `whatsapp_operations`, passaggio operation.id a ToolCtx server, inserimento task/allegato per azione, compatibilità dei PK storici e controlli prima dell’effetto.
- Query/viste Attività, caricamento su richiesta, paginazione del DOM, selezione per pagina, sospensione del DnD con pagine multiple, dettaglio corrente e dipendenze.
- DTO voce comune frontend/edge, recupero audio e separazione delle evidenze, esito RPC reale dell’alert e fermi al cambio contesto.
- Adapter SQL dedicato al cestino fiscale: sorgenti/owner/ACL riconosciuti, pubblico INVOKER, helper privato specifico con controlli, nessun grant sulle tabelle e nessuna cancellazione dello storico.

## Problemi individuati e correzioni riesaminate

| ID | Gravità | Evidenza e impatto | Stato |
|---|---|---|---|
| R1 | P1, regressione locale | `UnifiedTasks` abilitava la query soltanto in tab all. I link `?attivita=ID` da OrderDetail potevano arrivare allo standalone inizialmente myday (accountant/piattaforma): niente query, dettaglio mai aperto. Riprodotto indipendentemente con test fallito prima della patch. | Corretto: parametro attivita abilita lettura autorizzata anche da myday. Riesaminato codice e caso permanente in unifiedTasksLocal. |
| R2 | P2, ricerca | Picker dipendenze cercava sul server con trim, ma filtrava di nuovo col testo non normalizzato: spazi iniziali/finali nascondevano corrispondenze valide. | Corretto: filtro coerente con debouncedSearch normalizzato. Riesaminato. |
| R3 | P1, contesto client | Nuovi fence audio iniziali usavano profile.company_id; un cambio effectiveCompany multi-azienda può mantenere invariato quel profilo. Le proposte pendenti non erano separate dal contesto effettivo. | Corretto: effectiveCompany nel registratore e hook; remount per owner/tenant/order/day, risposta tardiva scartata, draft mascherato subito fuori scope. Test con profilo invariato e azienda effettiva cambiata. |
| R5 | P1, dati in cache dopo errore | Il nuovo throw nelle query dipendenze conserva la lastdata React Query; sotto l’alert restavano le liste e il badge, anche dopo una revoca con errore. Riprodotto con 1 test indipendente fallito: due titoli riservati ancora visibili dopo refetcherror. | Corretto: canShowDependencies nasconde badge ed entrambe le liste quando una fonte è in errore/pending. Test indipendente e caso canonico cache→negazione ora verdi; riesaminato. |
| R4 | P2, conteggi/click | Contatore revisione usa stage=review ma click originario imponeva in_revisione; completate settimana apriva un solo stato done senza filtro settimana. Con stati custom la lista non corrispondeva al numero. Problema logico ereditato, reso più evidente dal ridisegno. | Corretto: filtri semantici review-stage/completed-week, stessa logica per contatore e lista, tutti gli stati custom del relativo stage e intervallo settimanale; aria-pressed coerente. Helper e casi custom riesaminati. |

Il cambio di contratto Auth nei test voce richiedeva anche aggiornare la fixture preesistente `campoVocaleWorkDay`: il primo controllo allargato ha rilevato quattro test falliti perché il mock non esponeva effectiveCompany. La fixture è stata aggiornata conservando le asserzioni di upload/retry; esiti finali sotto.

## Verifiche indipendenti eseguite

### Candidato SQL fiscale

`node scripts/operations-os360/test-documento-trash-native.mjs`: **19 prove PASS**, exit 0, PostgreSQL 17.11 su loopback 6547. Il runner crea ed elimina solo il proprio database sintetico temporaneo.

Il factory e i corpi fiscali/trigger sono quelli nativi estratti dalle migrazioni; il diniego originale 42501 è riprodotto prima del candidato. Verificati successi autorizzati, retry senza doppia liberazione numero, cross-company, modulo/readonly/blocco/esterno/risorsa/antenato/valori negati, anon, accesso raw e prove private, email/contabilità/SDI protette, idempotenza, metadati ACL e drift rifiutato.

**Limite fondamentale:** membership e predicati risorsa/antenati del laboratorio sono sintetici; non è il replay delle 6.713 migrazioni né verifica di tutte le policy native installate. Nessun P0/P1 nuovo rilevato nel perimetro del candidato, che resta correttamente **non pronto per produzione e fuori da supabase/migrations**. Non chiudere B02 globale con queste prove.

### Applicazione

Primo giro: regressione R1 riprodotta con 1 test fallito / 24 passati, prima della patch; il test temporaneo indipendente è stato poi rimosso perché il caso è stato integrato nel file canonico del coordinatore. Giro successivo di 8 file / 52 test passato, comprendente il caso corretto e i primi test Campo; questi giri non si sommano ai totali finali perché sovrapposti.

Giro indipendente successivo: **11 file / 74 test PASS**, exit 0. Comando:

```sh
npx vitest run src/test/ui/unifiedTasksLocal.test.tsx src/test/ui/taskDependencySearch.test.tsx src/test/logic/whatsappActionIdentity.test.ts src/test/logic/whatsappOperationsSafety.test.ts src/test/ui/campoVoceRecupero.test.tsx src/test/ui/campoVoceEvidenze.test.tsx src/test/ui/campoVoceSessione.test.tsx src/test/ui/campoVocaleWorkDay.test.tsx src/test/logic/campoVoceInAttesa.test.ts src/test/logic/campoVoiceProposal.test.ts src/test/logic/campoSafetyAlertResult.test.ts --maxWorkers=1
```

R4/R5 corretti e riesaminati. Giro di conferma **13 file / 78 test PASS** (includeva il test temporaneo indipendente R5). I due fixture temporanei del revisore sono stati rimossi dopo integrazione dei casi permanenti nei test canonici degli autori. Nessun file prodotto modificato dal revisore.

Ultimo comando canonico:

```sh
npx vitest run src/test/ui/unifiedTasksLocal.test.tsx src/test/ui/taskDependencySearch.test.tsx src/test/logic/taskStatFilters.test.ts src/test/logic/whatsappActionIdentity.test.ts src/test/logic/whatsappOperationsSafety.test.ts src/test/ui/campoVoceRecupero.test.tsx src/test/ui/campoVoceEvidenze.test.tsx src/test/ui/campoVoceSessione.test.tsx src/test/ui/campoVocaleWorkDay.test.tsx src/test/logic/campoVoceInAttesa.test.ts src/test/logic/campoVoiceProposal.test.ts src/test/logic/campoSafetyAlertResult.test.ts --maxWorkers=1
```

**12 file / 77 test PASS**, exit 0, Vitest4.1.12, 11,98s. Queste ripetizioni sono sovrapposte e non si sommano ai totali degli implementatori. Il test indipendente R1 e quello R5 sono stati eseguiti rossi prima delle correzioni e verdi dopo, poi rimossi perché integrati nei file canonici.

`git diff --check`: PASS al controllo finale del revisore. I file applicativi restano quelli degli autori; il revisore consegna soltanto questo rapporto.

## Limiti tecnici del verdetto

Nessuna build completa, replay globale, benchmark 50k, browser mobile reale, offline browser con IndexedDB reale, tutte le RLS/ACL o consegna Meta eseguiti da questo revisore. I risultati di build/typecheck del coordinatore vanno registrati separatamente sulla versione finale.

La lista Attività ora limita le righe montate ma continua a caricare l’intero dataset quando si apre Regia: il B16 di query server/aggregati autorizzati non è completato. WhatsApp corregge identità degli effetti ma non la pratica con più conferme durevoli: B10 resta aperto. Audio recuperabile non equivale a parsing server idempotente o convergenza WhatsApp/app. Fine giornata persistente per contesto, policy tenant a sei modalità, integrazioni/readiness e intero collaudo OS non sono certificati da questi incrementi.
