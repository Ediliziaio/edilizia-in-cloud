# Implementazione locale — identità azioni WhatsApp Meta

3 dicembre 2026; baseline `10d1282863a175e12f4b4d2ac625e8a4d60992b3`, branch `codex/operations-os360-audit-20261203`. Letti CLAUDE, README e MP00–12, coordinamento, piano integrato. Perimetro assegnato B05/B09, conservando il protocollo conferme e gli altri moduli. Nuove automazioni e bot OS soltanto Meta / Business API; nessuna modifica a Locale. Modello ereditato, metriche costo/token non esposte.

## Difetto e correzione

`crea_attivita_ufficio` usava sourceMessageId come PK task; due azioni dallo stesso messaggio competevano per lo stesso record. Anche task_attachments.id usava il messaggio, impedendo il collegamento dello stesso media a due task.

Riutilizzata la fonte durevole **già esistente** `whatsapp_operations`: `runWhatsAppTool` ora passa alla callback l'ID restituito dal claim SQL, prima dell'effetto. Non usa l'UUID del lease, hash del testo, indice AI o UUID creato dal tool. Il processor inserisce quel valore nel ToolCtx server (`actionId`), assente dallo schema dei parametri modello. Task e singolo allegato corrente usano tale identità. Il tool ne richiede la validità e continua a ricontrollare grant, ufficio attivo, commessa e assegnatario. Un retry su stesso ID accetta soltanto stessi dati e tenant/creatore.

Il contesto della prenotazione registra prima dell'effetto origine verificata, attore, ID conferma, source_channel=whatsapp_meta e schema_version=1; la ricevuta collega task/action_id/source_message_id. Nessuna nuova tabella o migrazione necessaria. Conferme congelate/hash/CAS e blocco degli esiti incerti invariati: un invio o effetto incerto non viene ripetuto automaticamente.

Compatibilità: un task storico corrispondente con PK=messaggio viene riusato con filtro azienda+creatore e confronto del payload completo. Non si riscrivono PK o righe storiche. Una fonte storica con payload diverso non viene sovrascritta; un'altra azione può produrre il proprio nuovo task. L'errore nel lookup storico blocca la creazione per evitare duplicazioni. L'allegato mantiene l'origine nel path, con PK/task_id specifici per azione.

## File modificati

- `supabase/functions/_shared/whatsappOperations.ts`: callback operationId e origine nel contesto.
- `supabase/functions/whatsapp-ai-processor/index.ts`: consegna actionId alla callback dei tool mutanti/approvati e origine dal contesto server.
- `supabase/functions/whatsapp-ai-processor/tools/shared/types.ts`: campo server actionId.
- `supabase/functions/whatsapp-ai-processor/tools/operaio/crea_attivita_ufficio.ts`: identità/compatibilità/allegato/ricevuta.
- `src/test/logic/whatsappActionIdentity.test.ts`: 9 regressioni nuove.
- `src/test/logic/whatsappAssistenteDemo.test.ts`: fixture claim ora restituisce UUID persistito distinto da key; aspettative task/allegato aggiornate senza indebolire le verifiche di creazione.

## Test effettivi

Nuovo test inizialmente **4 falliti / 7 totali** sulla versione originale: seconda azione dallo stesso messaggio, identità mancante, collisione tenant e passaggio claim→effetto. Dopo correzione esteso a 9 casi: due azioni con stesso allegato, retry, payload diverso stesso ID, ID dal modello ignorato, legacy, tenant/creatore differente, revoca grant/ufficio, identità durabile con provenienza prima dell'effetto, claim concorrente e replay.

Comando finale:

```sh
npx vitest run src/test/logic/whatsappActionIdentity.test.ts src/test/logic/whatsappOperationsSafety.test.ts src/test/logic/whatsappAssistenteDemo.test.ts --maxWorkers=2
```

**3 file / 58 test PASS**, exit 0, 4,99s. Il test concorrenza usa un claim simulato e una barriera esplicita: uno esegue, il concorrente riceve operation_in_progress, il successivo replay legge la ricevuta senza altra scrittura; payload modificato dà conflict. Non è concorrenza PostgreSQL reale. Il test della collisione task applica esplicitamente l'unicità PK mancante nel fixture generico, per non accettare falsamente ID duplicati.

```sh
deno check --no-lock supabase/functions/whatsapp-ai-processor/tools/operaio/crea_attivita_ufficio.ts supabase/functions/_shared/whatsappOperations.ts
```

**PASS**. `deno check` dell'index completo non concluso: dependency preesistente `npm:pdfjs-dist@4.0.379` non disponibile nel node_modules congelato. Nessuna installazione o modifica dependency effettuata. Due entry di manifest workspace aggiunte automaticamente a deno.lock dal primo comando sono state rimosse selettivamente; diff lock pulito.

ESLint sui due test: exit 0, nessun errore. I file edge sono ignorati dalla configurazione ESLint e hanno prodotto tre warning ignored: non dichiarare lint edge eseguito. Nessuna build/suite globale eseguita da questo agente.

## Stato e rischi residui

B09 correzione applicativa verificata con simulazione del processor e test di helper; B05 **base del contratto** riutilizzata e provenienza persistita, non contratto OS trasversale completato. B10 **non completato**: sessione conserva una sola conferma; batch multi-intento durevole, conferma selettiva e ripresa di più proposte richiedono un incremento dedicato e test d'integrazione. Non vengono introdotti prototipi non integrati o un secondo store pratiche.

Rimangono test PostgreSQL nativi multi-connessione, RLS completa, browser e provider Meta reali. Nessun dato cliente letto/modificato, messaggio inviato, provider a pagamento, push/deploy, DDL/DML remoto o SQL canonicale aggiunto. Altri file modificati da root/agenti non toccati. Richiesta revisione indipendente al coordinatore prima del consolidamento.
