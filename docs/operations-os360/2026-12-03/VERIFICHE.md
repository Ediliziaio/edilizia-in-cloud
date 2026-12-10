# Verifiche e limiti della consegna — 3 dicembre 2026

Baseline `10d1282863a175e12f4b4d2ac625e8a4d60992b3`. Modifiche soltanto documentali locali. Nessun invio, mutazione cliente, DDL/DML, push, deploy o automazione attivata.

## Test mirati eseguiti dai tre audit

24 file distinti, **1.163 test passati**. I comandi seguenti sono stati eseguiti dai sotto-agenti e riportati nei rispettivi audit. Test sintetici, helper e source-contract, con provider simulati: non sono collaudo UI, SQL nativo/RLS o prova di consegna reale.

### Permessi e governance

8 file, 378 test PASS, exit 0.

```sh
npx vitest run src/test/logic/accessiEffettivi.test.ts src/test/logic/permissionsRegistryParity.test.ts src/test/logic/staffPermissionsEdgeParity.test.ts src/test/logic/companyWhatsappPermissions.test.ts src/test/logic/commercialAccess.test.ts src/test/logic/automationPreview.test.ts src/test/logic/automationValidation.test.ts src/test/logic/automationRuntime.test.ts --maxWorkers=2
```

### Campo, Attività e bot simulato

8 file, 664 test PASS, exit 0.

```sh
npx vitest run src/test/logic/campoVoiceProposal.test.ts src/test/logic/campoSimulazioniOperative.test.ts src/test/logic/campoSpeseSegnalazioni.test.ts src/test/logic/dashboardAgenda.test.ts src/test/logic/attivitaTeamVisibility.test.ts src/test/logic/contractOfficeTasks.test.ts src/test/logic/whatsappOperationalTriage.test.ts src/test/logic/whatsappAssistenteDemo.test.ts --maxWorkers=2
```

### Sequenze e sicurezza WhatsApp

2 file, 24 test PASS, exit 0.

```sh
npx vitest run src/test/logic/whatsappLocaleSequenza.test.ts src/test/logic/whatsappOperationsSafety.test.ts --maxWorkers=2
```

### Moduli operativi

6 file, 97 test PASS, exit 0.

```sh
npx vitest run src/test/logic/regiaOperativa.test.ts src/test/logic/orderDetailNavigation.test.ts src/test/logic/mappaOperativa.test.ts src/test/logic/programmazioneIncarichi.test.ts src/test/logic/programmazionePeriodo.test.ts src/test/logic/programmazioneConflitto.test.ts --maxWorkers=2
```

## Revisione indipendente

Un quarto agente, diverso dagli autori degli audit e del piano, ha letto gli originali, verificato il consolidato e rieseguito 3 file/64 test (campoVoiceProposal, orderDetailNavigation, automationPreview). PASS; è un sottoinsieme dei 1.163, non va sommato. La [revisione finale indipendente](audit/review.md) giudica accettabile il piano documentale dopo tre correzioni riesaminate: gate P0 SQL, checklist MP12 e descrizione del renderer. Nessun P0/P1 documentale aperto rilevato nel perimetro; non è una certificazione del prodotto.

## Catalogo e inventario

Confronto remoto limitato a SELECT di metadati: 6.713 versioni migrazione, massimo 20290808233000, digest identico e nessun duplicato. Campione di 12 tabelle con RLS attiva. Dettagli e limiti in inventario.json. Non sono state confrontate tutte le definizioni SQL né eseguiti test nativi delle policy.

17 file allegati censiti con SHA-256. Consolidato verificato come concatenazione integrale di README e MP00–12 con soli separatori; coordinamenti identici. Nessuna dichiarazione dei prompt trattata come prova del comportamento attuale.

## Controlli del piano eseguiti

- 31 work package nel CSV, ID univoci e dipendenze esistenti senza cicli.
- Copertura MP00–12; file principali del backlog realmente esistenti nel repository.
- Manifest JSON valido e SHA-256 delle 17 fonti ricalcolati.
- Conteggi/versioni/digest locali corrispondenti all'osservazione remota registrata.
- 24 percorsi test esistenti e distinti; totale aritmetico 378+664+24+97=1.163.

## Verifiche ancora aperte

Consultazione ufficiale Demo Azienda 2 autenticata completata nei percorsi di RICOGNIZIONE_DEMO.md; restano ruoli negativi, flussi di scrittura e casi non coperti. Localhost usa un backend cloud e non è un ambiente di scrittura isolato. Nessun benchmark nuovo, prova audio offline reale, bot Locale end-to-end, replay SQL completo, suite globale, typecheck/lint globale o build completa eseguiti per questa consegna di documentazione. I gate per ogni incremento e per il candidato integrato sono nel piano e nel backlog: i test sopra non li sostituiscono.

Gli script reali presenti includono npm run typecheck:ci, npm run lint, npm test, npm run build. La build completa comprende controlli warehouse, immagini, renderer preventivi, bundle, browser/prerender e verifica route; build:local/build:fast non sono equivalenti alla build completa. Eseguirli sull'incremento applicativo con risorse e isolamento verificati, conservando esiti/limiti; non aggiornare baseline per nascondere errori.

## Evidenze di audit

- [Permessi e governance](audit/security-governance.md)
- [WhatsApp, Campo e Attività](audit/inputs-activity.md)
- [Programmazione, materiali, Regia e Mappa](audit/operations-map.md)


## Checklist integrata MP12 — gate futuro, non test già passati

Tutti i casi usano dati sintetici isolati. S06 aggiunge un terzo tenant per confrontare le tre modalità. Il canale WhatsApp di S01/S14 è Meta / Business API per conferma utente; Locale escluso.

| ID | Scenario da verificare | Esito attuale |
|---|---|---|
| S01 | Audio multi-intento → rapporto squadra/materiali/persona/extra/guasto, conferma selettiva e retry | Da implementare/collaudare |
| S02 | Materiale 20/12/8 → ordine parziale → DDT → conferma → prontezza | Da collaudare integrato |
| S03 | Assenza dopo pubblicazione → sostituzione proposta → conferma → notifica simulata | Da collaudare integrato |
| S04 | GPS storico negato al ruolo senza accesso, anche API/cache | Da collaudare nativo |
| S05 | Offline → riavvio → sync → rettifica; rendiconto firmato protetto | Da collaudare integrato |
| S06 | Azienda A OFF, B simulazione, C automatica; effetti distinti | Da implementare/collaudare con provider stub |
| S07 | Task in attesa, escalation e chiusura della fonte | Da collaudare integrato |
| S08 | Commessa chiusa, resi e checklist | Da collaudare integrato |
| S09 | Revoca durante pratica e cambio azienda | Da collaudare end-to-end |
| S10 | Due sessioni sullo stesso stock/piano | Da collaudare su SQL nativo |
| S11 | Timeout dopo commit e risposta esterna incerta | Da collaudare integrato |
| S12 | Documento malevolo e output AI malformato | Da collaudare integrato |
| S13 | Vecchi link e client mobile precedente | Da collaudare integrato |
| S14 | Stessa operazione condivisa WhatsApp Meta/app senza duplicazioni | Da implementare/collaudare |

Ricetta digest versioni: MD5 di versioni ordinate lessicograficamente unite con virgola, UTF-8, senza newline finale. Parità osservata degli ID, non dei corpi SQL.
