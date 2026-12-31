# Automazioni · Bozze e pubblicazione

## Comportamento

- Su un flusso acceso, **Salva bozza** conserva i passi e i collegamenti in `automation_flows.draft_graph`. I nuovi ingressi leggono il grafo pubblicato. Nome, impostazioni e stato continuano a essere aggiornati separatamente.
- **Pubblica modifiche** verifica i dati e sostituisce il grafo in una transazione. Finché esistono iscrizioni attive, in attesa o in pausa il motore conserva la versione in uso. Spegnere un flusso non libera le iscrizioni in pausa.
- **Scarta bozza** richiede conferma e mantiene lo stato corrente. Se si spegne un flusso con una bozza, riaprirlo nell’editor per decidere se pubblicarla o scartarla. Il ripristino dallo storico è disponibile a flusso spento e senza bozza.
- La generazione AI produce fino a dodici nodi inclusa la partenza. Ogni bivio richiede di completare il criterio nell’editor. Il testo della domanda non verifica automaticamente lo stato aggiornato di un preventivo.
- I tre contatti fittizi permettono di provare con email, telefono o nessun recapito. Non simulano una lettura in tempo reale dei dati di cantiere.

## Rilascio in collaudo

1. Applicare in ordine le migrazioni `20300208100000_automazioni_bozza.sql`, `20300208110000_automazioni_rapportini.sql` e `20300208120000_automazioni_diagnosi.sql` dopo le migrazioni già presenti e aggiornare lo schema PostgREST. Verificare che i ruoli applicativi autorizzati possano aggiornare la colonna utilizzando le regole aziendali esistenti.
2. Verificare che siano disponibili `automation_flows.draft_graph`, `automation_enrollments.report_id` e le RPC `publish_automation_draft` e `automation_diagnostics`. Distribuire `process-automation` e `ai-genera-automazione` con il modulo condiviso `automationPlan.ts`. I client precedenti devono essere aggiornati per ricevere bivi e attese.
3. Distribuire il frontend. Le vecchie schede non possono più sostituire direttamente il grafo pubblicato tramite save_automation_graph. Ricaricare la pagina.
4. Su un’azienda di prova, con invii esterni disabilitati, salvare B mentre A è attiva. Controllare che la prova mostri B e gli ingressi reali usino A. Provare due sessioni concorrenti, una pubblicazione bloccata da un’attesa, lo scarto e infine una pubblicazione riuscita. Controllare anche flussi riceventi, messaggi programmati, altre aziende e ruoli senza permessi di modifica.
5. Se occorre ripristinare il frontend precedente, mantenere la colonna e le protezioni finché le bozze non sono state gestite. Non eliminare la colonna con bozze ancora presenti.

## Verifiche locali

```sh
node_modules/.bin/vitest run src/test/logic/automation src/test/logic/automazioni src/test/ui/automation src/test/ui/automazioni src/test/logic/flowAdapterRami src/test/ui/platformAutomationPreview --maxWorkers=3 --testTimeout=90000 --hookTimeout=90000
deno check --no-lock --node-modules-dir=none supabase/functions/ai-genera-automazione/index.ts supabase/functions/process-automation/index.ts
```

Il test SQL usa PGlite con schema ridotto e la funzione di salvataggio del progetto. Le prove dell’editor simulano il servizio Supabase. Il test di generazione controlla la trasformazione della risposta strutturata senza contattare un modello a pagamento.
