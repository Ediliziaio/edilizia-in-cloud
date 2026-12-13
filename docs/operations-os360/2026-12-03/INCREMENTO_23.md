# Increment 23 — Tidy automations page and construction templates

Local only.

## Automations page
- Two tabs, "Le mie automazioni" and "Modelli pronti" (`?vista=modelli`), instead of the small "Template" toggle. On the phone only the list.
- A single template gallery, with Cantieri and Task first. The 3 proven operational cases are normal cards ("Con approvazioni"). The separate panel and the list of the 24 unavailable cases are gone.

## Four new standard templates (`src/lib/flow-templates.ts`, T47–T50)
- **T47 · Data di posa fissata → Prepara materiali e squadra** (`commessa_data_installazione`, DB producer `fire_order_automation`).
- **T48 · Documento del personale in scadenza → Rinnovo** (`documento_hr_in_scadenza`, producer `hr-check-scadenze`).
- **T49 · Spesa da pagare in scadenza → Promemoria amministrazione** (`costo_in_scadenza`, `check-scheduled-triggers`).
- **T50 · Giro settimanale dei cantieri** (`cron_settimanale`, Monday).

The tasks created have their own due date and no template starts from overdue tasks, so they can't create chains.

**Proof** `node scripts/operations-os360/test-templates-edilizia.mjs`:
- T47, T49 and T50 run with the real producers; T48 with an event that has the same shape as `hr-check-scadenze` (that function isn't available in the lab: declared);
- tasks created with every variable filled in;
- a second run doesn't duplicate anything;
- demo cleaned at the end.

## Signals found broken or misleading
- **`carico_magazzino` (stock_received)**: the producer writes `entity_type='stock_movement'`, which `automation_enrollments` doesn't accept (CHECK). The flow can never start, so no template is built on it.
- **`ferie_richiesta` (leave_requested)**:
  - it fires when the office records an absence in the staff calendar (`hr_assenze_eventi`), not when the employee makes the request (`hr_richieste`);
  - the `leave_requests` trigger is on an unused table;
  - the absence type can be "malattia": the catalog reason has been corrected;
  - the existing template "ferie richiesta" fires on that office registration, not on the employee's request.

## Main (PR)
- [Ediliziaio/edilizia-in-cloud#321](https://github.com/Ediliziaio/edilizia-in-cloud/pull/321): the 13 "cantieri non assegnati" phrases translated into 8 languages, with Auto-fix and automatic merge on.

## Increment 24 — "Merce ricevuta" works

The signal `carico_magazzino` → `stock_received` had been broken in two places, so no load ever started an automation (in the demo there was 1 event since 4 December, retried 76 times):
1. The CHECK on `automation_enrollments` didn't accept `entity_type='stock_movement'`. Fixed in `sql-candidates/automation-carico-magazzino.sql`: the CHECK is added NOT VALID and then validated.
2. The worker read the source record from a table that doesn't exist (`warehouse_stock_movements` instead of `warehouse_movements`), in `_shared/automationContext.ts` and in the node catalog. Fixed.

The event now also carries `prodotto`, `unita`, `commessa` and `destinazione`, and doesn't fire on returns from site (`rientro_commessa`).

New template **T51 · Merce arrivata → Controllo e sistemazione** (warehouse).

**Proof** `node scripts/operations-os360/test-carico-magazzino.mjs`:
- a real load creates "Merce arrivata: 12 pz di Demo · Piastrelle di prova per commessa DEMO-OS-COPERTURA · controllare e sistemare";
- return from site and unload → no event;
- no duplicates;
- demo restored.

**Lab** restarted with today's code (OS360 + main): all of today's simulations green again (next approver, follow-up, multilevel, periodic catalog, construction templates).

`campiSistemaRisoluzione.test.ts` (1 case) fails the same way on clean main: the test's fake database doesn't simulate `rpc`. It doesn't come from this increment.
