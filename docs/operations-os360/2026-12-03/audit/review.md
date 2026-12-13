# Revisione indipendente del piano Operations OS360

Data: 3 dicembre 2026. Revisore distinto dagli autori degli audit e del piano; modello ereditato dalla sessione, costo/token non esposti. Repository alla baseline `10d1282863a175e12f4b4d2ac625e8a4d60992b3`, branch `codex/operations-os360-audit-20261203`.

## Verdetto

**Piano documentale accettabile dopo le correzioni riesaminate. Nessun P0/P1 documentale aperto rilevato nel perimetro della revisione.** Il verdetto riguarda la fase 00 e la preparazione degli incrementi locali: non certifica l'intero prodotto, le policy installate, la build o il funzionamento delle nuove integrazioni.

La versione finale recepisce la conferma successiva dell'utente: nuovo bot operativo e automazioni OS su **Meta / WhatsApp Business API soltanto**; nessun nuovo ponte/fallback verso Locale, configurazioni preesistenti conservate. Gli audit storici sulla parità Locale non prevalgono su questa decisione.

## Materiali e controlli indipendenti

Letti integralmente README, MP00–12, coordinamento, CLAUDE.md, tre audit, piano finale, CSV, inventario, VERIFICHE e RICOGNIZIONE_DEMO. Il consolidato è stato confrontato programmaticamente: ogni originale compare integralmente una volta. Ricalcolati SHA-256 e dimensioni delle 17 fonti, senza discrepanze. Nessuna modifica applicativa, migrazione, accesso a servizi cloud, invio o dato cliente da questo revisore; unica scrittura questo rapporto.

Verificati autonomamente:

- 31 work package distinti, dipendenze esistenti e DAG aciclico; tutti i percorsi principali del CSV esistono. Copertura delle 13 aree e checklist S01–S14 esplicita, con terzo tenant nello scenario OFF/simulazione/automatico.
- 24 percorsi di test esistenti e distinti; totale dichiarato dai tre esecutori 378+664+24+97=1.163. Le copie dei tre audit nella consegna erano identiche agli originali locali.
- 6.713 versioni locali uniche, massimo `20290808233000`; MD5 delle versioni ordinate concatenate con virgola `29acca0c809f2060cb63552976c4ed2b`. Il confronto remoto è evidenza fornita dal coordinatore, non ripetuta dal revisore: prova identificativi, non identità dei corpi SQL o isolamento runtime.
- Collisione `tasks.id = sourceMessageId` nel tool `crea_attivita_ufficio.ts`: due attività differenti dallo stesso messaggio non hanno identità indipendenti. Il piano propone stabilità per azione e compatibilità storica, senza cancellare PK esistenti.
- Percorso canonico loader `src/lib/attivita/dashboardTasks.ts`; 201 pagine a 50k righe è una deduzione algoritmica, non una latenza misurata.
- `CartografiaOperativa.tsx` usa Leaflet; `CartografiaVettoriale.ts` aggiunge il livello MapLibre al contenitore Leaflet. La precisazione finale del piano è coerente; OSRM/HERE dipendono dalla configurazione, GPS registrato non è tracking live.
- Script effettivi package: build completa distinta da build:local/build:fast; nessuna build/replay nuovo dichiarato passato. La procedura storica CLAUDE di rinumerazione non viene eseguita né proposta come automatismo.

### Test rieseguiti dal revisore

```sh
npx vitest run src/test/logic/campoVoiceProposal.test.ts src/test/logic/orderDetailNavigation.test.ts src/test/logic/automationPreview.test.ts --maxWorkers=2
```

**3 file / 64 test PASS**, exit 0, Vitest 4.1.12, durata 1,17 s. Sono un sottoinsieme dei 1.163: non sommare. Verifiche di logica/contratto, non browser→API→RLS→dato e non provider reale.

## Problemi individuati e correzioni riesaminate

| ID / gravità | Evidenza e impatto | Correzione finale verificata |
|---|---|---|
| R1 / P1, gate CSV | Nella prima versione B02, P0 sui callback SQL, era un ramo terminale non richiesto da B28/B29; il criterio richiedeva red test ma non esito verde. Il gate integrato poteva essere raggiunto lasciando aperta questa verifica. Non è una nuova vulnerabilità dimostrata. | B28 dipende ora da B02; B02 richiede rosso→patch minima→verde e casi negativi oppure non riproducibilità corrente motivata, rischi residui tracciati e nessun P0 aperto al gate. Chiuso. |
| R2 / P2, tracciabilità QA | I gruppi sintetici del primo piano non rendevano immediatamente tracciabili tutti i 14 scenari MP12, in particolare differenze OFF/sim/auto e chiusura/resi. | VERIFICHE contiene S01–S14, richiamati da B28, con stati futuri espliciti. Chiuso. |
| R3 / P2, descrizione renderer | Descrizione iniziale MapLibre/OpenFreeMap poteva nascondere il contenitore Leaflet effettivo. | ADR10 precisa Leaflet più layer vettoriale configurato; riscontro sui due file citati. Chiuso. |

Il nuovo errore UI della lettura coda Locale è correttamente separato in B30: causa non diagnosticata, riproduzione locale e casi allow/deny, nessun invio o ampliamento delle automazioni Locale. B28 lo include come verifica da risolvere o circoscrivere con decisione esplicita. L'avviso rate/fatture non viene trasformato in bug contabile senza prova.

## Valutazione delle scelte e rischi residui

Il piano riusa i domini nativi, evita tabelle universali e scheduler paralleli, serializza la DDL con un integratore unico, distingue modalità policy da stati workflow/pratica. Mantiene authorization server, deny/sola lettura, revoca e cambio tenant, grants per colonna e protezione degli aggregati; non assume che una tabella figlia senza company_id sia vulnerabile. Retry per azione, revisione approvazioni ed esito esterno incerto sono distinti; rollback non riapre invii né cancella movimenti/documenti firmati.

La ricognizione autenticata Demo 2 è attestata dal coordinatore in RICOGNIZIONE_DEMO, non eseguita personalmente da questo revisore. Mostra percorsi Admin in lettura e due anomalie, non permessi negativi o flussi di scrittura. Non sono stati verificati runtime Solaria, consegne Meta, audio offline reale, tutte le RLS/ACL, concorrenza PostgreSQL, replay storico completo, benchmark o build integrata. Queste prove restano gate futuri espliciti. Localhost usa backend cloud: prove di scrittura solo dopo isolamento sintetico effettivo.

L'inventario iniziale è un censimento mirato e un backlog per completare matrice endpoint/policy, non l'affermazione di aver analizzato ogni singola funzione del repository. Nessuna garanzia di assenza globale di bug, nessuno SLA prestazionale raggiunto e nessuna autorizzazione al rilascio derivano dalla presente revisione.

## Impronta della versione riesaminata

SHA-256 prima della copia di questo rapporto nella consegna:

```text
PIANO_ESECUTIVO.md df2ce14a54c9754138f4379510a55413cf535d3f4c065a93d3b0c0e0288dc283
backlog.csv 6c51fa848e17450ab1e6222728f7b292173fb5e869959a75a1c7545cca4d8c12
inventario.json c1961083d84c810778103dfe7edc881c21b428d0edfea9b77c15c7614d3bb6e1
VERIFICHE.md e6c5f219f6a09e74687fcf739a4720b9fa8e962bc6d9eb810a4f1a3e70f02d0c
RICOGNIZIONE_DEMO.md bcbb5521f4fbcb92118fc8d78c65c540fa0818dd6e9157b25345ceb567b98ed8
```

La sola aggiunta del link/esito di questa revisione può aggiornare VERIFICHE senza cambiare il contenuto tecnico riesaminato.
