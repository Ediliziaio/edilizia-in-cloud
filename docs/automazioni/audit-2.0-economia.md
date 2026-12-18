# Automation Coverage 2.0 — Fase zero — Moduli economici e amministrativi

Audit di copertura delle sezioni 8, 9, 10, 11, 12, 15, 16, 17, 18, 19 del documento
«EDILIZIA IN CLOUD — AUTOMATION COVERAGE 2.0».

| | |
|---|---|
| Ramo | `automazioni-audit-economia` |
| Commit analizzato | `575281708d463679dbf920e1877a3baeb81a2e8e` (= `origin/main` del 18/12/2026, «Confronto paghe compatto con esito, conti da assegnare, mastrini e F24 separati») |
| Data dell'audit | 18/12/2026 |
| Metodo | Sola lettura del codice: pagine, hook, `src/lib`, `supabase/functions`, migrazioni, RPC, trigger. Nessun build, test, typecheck, dev server. Nessuna lettura né scrittura sul database. |
| Documento gemello | `docs/automazioni/audit-2.0-motore.md` (audit completo del motore, altra sessione). Qui il motore è descritto solo per quanto serve ai moduli economici. |

## Limiti da tenere presenti leggendo

1. **Il codice non è il database vivo.** Sul repository esistono centinaia di migrazioni non applicate in produzione e molte funzioni SQL vengono corrette con sostituzioni di testo dentro blocchi `DO` (non compaiono cercando `CREATE OR REPLACE`). Ogni «esiste» qui significa «esiste nel codice a questo commit»: prima di costruirci sopra, ogni funzione o trigger citato va riletto sul database vivo.
2. **Nessun test è stato eseguito.** La colonna «Test» indica un file di test che esiste (o la prova senza effetti suggerita), non un esito.
3. **«Non verificato» / «NV»** vuol dire che il codice non è stato letto abbastanza per affermarlo. L'elenco completo è in fondo.
4. I fatti portanti (fatture native senza eventi, origine di `pagamento_ricevuto`, assenza del pregresso su `fattura_scaduta`, azione `crea_fattura`, regole bancarie senza valutatore, solleciti pianificati senza chiamante, punto di avviso del margine) sono stati riletti una seconda volta direttamente sui file.

## Abbreviazioni dei percorsi

| Sigla | Percorso |
|---|---|
| `M/`, `mig/` | `supabase/migrations/` |
| `F/`, `fn/` | `supabase/functions/` |
| `CAT` | `src/lib/flow-node-catalog.ts` (catalogo dell'editor: trigger r.118, azioni r.1656, condizioni r.2293) |
| `PA`, `EXE` | `supabase/functions/process-automation/index.ts` (esecutore) |
| `CST`, `SCH` | `supabase/functions/check-scheduled-triggers/index.ts` (controlli periodici) |
| `AF` | `supabase/functions/_shared/automationFilters.ts` |
| `AC`, `CTX` | `supabase/functions/_shared/automationContext.ts` |
| `EMIT` | `M/20270616110000_automation_operational_trigger_emitters.sql` |
| `T` | `src/integrations/supabase/types.ts` |
| `TX` | `M/20290420125000_magazzino_flussi_transazionali.sql` |
| `ECC` | `M/20290504113000_eccezioni_e_verifica_pagamenti.sql` |
| `RISCHIO` | `M/20290504113500_materiali_a_rischio_consegna.sql` |

## Classificazione usata (sezione 3 del documento)

`già implementato e verificato` (GV) · `implementato parzialmente` (IP) · `presente ma non collegato` (PNC) · `mancante` (M) · `duplicato` (DUP) · `non necessario` (NN) · `non applicabile` (NA) · `richiede funzionalità preliminare` (RFP).

«Verificato» = letto nel codice, non provato in esecuzione.

---

# 1. Sintesi: cosa è emerso

## 1.1 Cosa offre oggi il motore a quest'area

Su 77 trigger, 40 azioni e 4 condizioni del catalogo, quelli che toccano i moduli economici sono:

- **Trigger**: `preventivo_creato/accettato/rifiutato/in_scadenza/senza_risposta`, `ordine_creato` (= commessa), `ordine_stato_cambiato`, `commessa_data_installazione`, `ordine_in_ritardo` (= commessa), `cantiere_creato/fase_completata/in_ritardo/lavori_conclusi`, `fattura_creata`, `fattura_scaduta`, `pagamento_ricevuto`, `costo_registrato`, `costo_in_scadenza`, `scorta_minima`, `prodotto_esaurito`, `carico_magazzino`.
- **Azioni**: `crea_bozza_preventivo`, `crea_bozza_ordine` (= commessa), `crea_cantiere`, `crea_fattura`, `aggiorna_campo`, più le generiche (`crea_task`, notifiche, messaggi, webhook, attese).
- **Condizioni**: confronti su colonne del record collegato. Un solo campo economico selezionabile nell'editor: «Importo ordine».

Il motore **non ha nulla** su: ordini a fornitore, richieste d'offerta, DDT, fatture ricevute, merce presa in negozio, SAL, rate di commessa, ritenute, movimenti bancari, riconciliazione, scadenzario, effetti/RiBa, distinte, solleciti, margine e budget di commessa.

## 1.2 I dieci fatti che condizionano tutto il resto

1. **Le fatture emesse dal gestionale sono invisibili al motore.** I trigger guardano `invoices` / `invoice_payments` (fatture importate e storiche); la fatturazione nativa scrive `documenti_fiscali` e nessun emettitore la nomina. `fattura_creata` in più salta le importate: oggi scatta in pratica solo per le bozze create dal motore stesso. `fattura_scaduta` vede le importate ma mai le native. `pagamento_ricevuto` non scatta mai per chi fattura dall'app né per chi segna «pagato» sul gestionale esterno.
2. **Nessuna protezione dal pregresso.** `fattura_scaduta`, `ordine_in_ritardo`, `preventivo_in_scadenza/senza_risposta`, `costo_in_scadenza` non hanno un limite inferiore di data: alla pubblicazione di un flusso entra tutto lo storico (comprese fatture importate vecchie di anni). Con un'email al cliente dentro, è un invio in massa.
3. **Le azioni «crea…» sono inserimenti diretti**, senza le procedure ufficiali e senza idempotenza: `crea_fattura` scrive una riga in `invoices` senza righe, IVA, numero (non è una bozza della fatturazione nativa); `crea_cantiere` nasce «confermato» senza legame col preventivo, rate, fasi; un passo riprovato può creare doppioni. Le procedure ufficiali esistono (`crea_commessa_preventivo_atomic`, `documento_crea`, `generale_fattura_crea`, `silvio_create_quote_draft`…) ma pretendono un utente.
4. **Le condizioni non sanno leggere numeri economici**: nessuna aggregazione (margine, insoluto del cliente, saldo, budget consumato), nessun dato del payload dell'evento, un solo campo economico nell'editor.
5. **Quasi tutte le procedure ufficiali di scrittura rifiutano il motore** (richiedono `auth.uid()`, un permesso, un attore non nullo): conversione in commessa, movimenti di magazzino, ordini, distinte, registro ritenute. È una protezione voluta: per usarle serve una variante «per conto di» una persona reale (autore del flusso o approvatore), non un aggiramento.
6. **Esistono già tre altri canali di avviso, non componibili nei flussi**: notifiche scritte da SQL (margine commessa, rate, uscite, ritenute, RiBa, ODA annullato…), coda WhatsApp `wa_notifiche_event_queue` (`fattura_emessa`, `preventivo_inviato`, `sal_raggiunto`, `margine_basso`), avvisi di Silvio (`silvio_alerts`: scorta, cassa critica, rincari). Ogni nuovo trigger va deciso insieme a questi, altrimenti il cliente o l'ufficio ricevono due volte la stessa cosa.
7. **Esistono già tre «motori di rilevazione» pronti che non parlano col motore**: (a) `ordine_margine_valuta` (margine della commessa ricalcolato a ogni costo, semaforo, avviso al peggioramento); (b) `private.operazioni_eccezioni` (materiale a rischio, fattura fornitore che non torna con bolla/ordine, DDT mancanti); (c) `tesoreria_esiti` + storia (incasso non riconosciuto, conflitto, parziale, eccedenza, storno, conferma automatica). **Collegare questi tre punti copre con tre emettitori circa trenta situazioni dell'elenco**, senza scrivere nuova logica di rilevazione.
8. **La logica del margine è una sola e va riusata**: vista privata `private.office_order_economics_base`, letta con `economia_commesse(p_ids)` (veloce, per id) — mai `v_ordine_marginalita` dentro un cron (ricalcola tutte le commesse). Previsto: `costo_previsto_commesse(p_ids)`. Manca però lo **storico del margine** (una riga per commessa: «sceso di N punti» non è rilevabile) e la memoria delle soglie di budget già avvisate.
9. **Cose che l'utente crede attive e non lo sono**: le regole di avviso bancario (`bank_alert_rules`: saldo sotto soglia, addebito grande, non riconciliati, consenso in scadenza) si salvano dall'interfaccia ma nessun codice le valuta; la scala dei solleciti (`dunning_pianifica` → `dunning_actions`) è completa ma nessuno la chiama né la esegue; `check-scadenze-alerts` non ha cron.
10. **Dati che non esistono** e quindi situazioni non automatizzabili oggi: richiesta d'acquisto con approvazione, limite di credito del cliente, promessa di pagamento con esito, piano di rientro, contestazione di una fattura emessa, affidamento a legale, sospensione dei solleciti per fattura; RiBa attive (presentazione, distinta, esiti), mandati SDD, file CBI/SEPA; prerequisiti di avvio commessa come entità; storico margine.

## 1.3 Difetti del catalogo attuale trovati lungo la strada

Non sono gap di copertura ma errori di ciò che c'è già; vanno corretti prima di aggiungere altro (dettaglio nella sezione 2).

| Difetto | Dove |
|---|---|
| Variabili dichiarate e mai valorizzate: tutte quelle di `costo_in_scadenza` e `cantiere_fase_completata`; `costo.id`, `pagamento.id`, `cantiere.id`, `prodotto.id`, `carico.id`; `costo.fornitore` contiene un UUID | `PA:1932, 1957-1968`; payload in `EMIT` e `CST` |
| «Attendi pagamento ricevuto» non si chiude mai sull'evento (entità diversa): esce solo per timeout | `M/20290802130700_commercial_generic_wait_delivery.sql:8-17` |
| `ordine_in_ritardo` e `crea_bozza_ordine` parlano di **commesse**, non di ordini a fornitore: etichette ingannevoli | `CST:439-465`, `PA:3331-3380` |
| `carico_magazzino` scatta anche per trasferimenti, rettifiche d'inventario, divisioni tra fasi, giacenza iniziale | `M/20290824120000:6-49`, `TX:735-737, 838` |
| `scorta_minima` usa la giacenza fisica, l'avviso di Silvio il disponibile: con merce prenotata dicono cose diverse | `EMIT:383-432`, `M/20260504300000:272-294` |
| `costo_registrato` scatta anche per i costi creati in automatico (fatture contabilizzate, ricorrenti, campo, banca, ricezione ordini) | `EMIT:201-237` |
| `chiama_webhook` non invia il payload dell'evento e non firma la chiamata | `PA:3283-3327` |
| `fattura_creata → crea_fattura` può richiamarsi da solo | `PA:3565` + trigger su `invoices` |
| Condizioni con prefisso `costo.`, `cantiere.`, `prodotto.`, `carico.` vanno in errore «Tipo di record non supportato» | `AC:126-136` |
| I controlli periodici girano **una volta al giorno** (07:02 UTC): nessuna scadenza può scattare a un'ora scelta | cron `check-scheduled-triggers-daily` |
| IVA predefinita diversa fra ricalcolo SQL (22%) e interfaccia (10%) quando l'aliquota di riga manca | `do_recalculate_quote_totals`, `src/lib/preventivi/ivaPredefinita.ts:8` |

## 1.4 Conteggio per classificazione (indicativo, sulle righe delle matrici)

| Area | Totale righe | Già fatto | Parziale | Presente non collegato | Mancante | Duplicato | Non necessario / n.a. | Richiede preliminare |
|---|---|---|---|---|---|---|---|---|
| §8 Preventivi | 28 | 2 | 8 | 9 | 2 | 1 | 0 | 6 |
| §9 Contratti e avvio | 17 | 0 | 5 | 9 | 1 | 1 | 0 | 1 |
| §10 Acquisti | 29 | 0 | 6 | 15 | 2 | 0 | 1 | 5 |
| §10–12 Azioni | 14 | 0 | 3 | 1 | 3 | 0 | 0 | 7 |
| §11 DDT | 15 | 0 | 5 | 8 | 0 | 0 | 0 | 2 |
| §12 Magazzino | 22 | 0 | 6 | 7 | 1 | 0 | 5 | 3 |
| §15 Conto economico | 12 | 0 | 4 | 5 | 0 | 0 | 0 | 3 |
| §16 SAL e fatture | 18 | 0 | 6 | 9 | 1 | 1 | 0 | 1 |
| §17 Banca e cassa | 31 | 3 | 5 | 16 | 3 | 1 | 1 | 2 |
| §17–19 Azioni | 14 | 1 | 4 | 6 | 1 | 0 | 0 | 2 |
| §18 RiBa, SDD, distinte | 13 | 1 | 1 | 5 | 2 | 0 | 0 | 4 |
| §19 Recupero crediti | 20 | 0 | 9 | 1 | 0 | 0 | 0 | 10 |
| **Totale** | **233** | **7** | **62** | **91** | **16** | **4** | **7** | **46** |

La lettura d'insieme: **la categoria più grande è «presente ma non collegato»**. I dati e spesso anche la rilevazione ci sono già; manca l'emissione dell'evento verso il motore e la possibilità di leggerli in una condizione.

---

# 2. Il motore visto dai moduli economici

Trigger, azioni e condizioni che toccano quest'area, con origine reale dell'evento, vie di modifica dei dati che restano fuori, variabili vere e protezioni. L'audit completo del motore è nel documento gemello.

## 0. Come funziona il motore (in breve)

| Pezzo | Dove | Cosa fa |
|---|---|---|
| Catalogo editor | `CAT` (TRIGGER r.118, ACTION r.1656, CONDITION r.2293) | Id italiani, variabili dichiarate, campi di configurazione |
| Mappa id → evento | `PA:302-396` (`TRIGGER_EVENT_MAP`) | es. `fattura_creata`→`invoice_created` |
| Coda eventi | tabella `automation_trigger_events` | Scritta da trigger DB `fire_*_automation` e da edge periodiche |
| Emettitore periodico | `CST` (cron `2 7 * * *` UTC, una volta al giorno) | Scadenze, ritardi, cron, avvio manuale |
| Lavoratore | `PA` (cron ogni minuto: `processTriggerEvents` r.4271 + `processQueue` r.599) | Iscrive i record ai flussi ed esegue i passi |
| Filtri del trigger | `AF:140` `matchesAutomationTriggerConfig` | Soglia importo, `stato_a`, filtri avanzati |
| Lettura record collegati | `AC:126-191` `resolveAutomationRecord` | Risolve il record per prefisso (ordine, fattura…) |

Due mondi di fatture, e il motore ne vede uno solo:
- `public.invoices` (fatture «importate/esterne» + quelle create dall'automazione) → qui stanno i trigger `fire_invoice_automation` e `fire_payment_automation` (via `invoice_payments`), e qui legge `invoice_overdue`.
- `public.documenti_fiscali` (fatture NATIVE emesse dal gestionale; `private.fattura_ledger_eventi` ha FK su `documenti_fiscali`, `M/20290803092000_fattura_incassi_quote_ledger.sql:19-22`) → **nessun trigger di automazione** (elenco dei trigger su `documenti_fiscali`: ricerca, scadenze, collisioni, guardie; nessun `fire_*`), e `CST`, `avvisoScadenza.ts`, `AC` non la nominano mai (0 occorrenze).

---

## 1–4. Trigger: origine reale, vie escluse, variabili, filtri

### 1.1 Tabella riassuntiva

| Trigger (riga `CAT`) | Evento | Origine reale | Config dichiarata | Chi applica la config |
|---|---|---|---|---|
| `ordine_creato` (501) | `order_created` | Trigger DB `trg_fire_order_automation` AFTER INSERT OR UPDATE ON `orders`, senza WHEN (`EMIT:110-113`); funzione `fire_order_automation` `M/20280919300000_flusso_commessa_fasi_e_data_installazione.sql:270-319` | `importo_minimo` | `AF:177-182` (≥ su `importo ?? total_amount ?? value ?? total`) |
| `cantiere_creato` (1304) | `order_created` (stesso evento) | come sopra: nessuna distinzione ordine/cantiere | — | — |
| `ordine_stato_cambiato` (521) | `order_status_changed` | stessa funzione, su UPDATE se cambia `current_status_id` O `status` | `stato_a` | `AF:187-194` (confronto normalizzato con status, status_name, new_status, current_status_id) |
| `commessa_data_installazione` (542) | `order_installation_date_set` | stessa funzione: INSERT con `expected_date` non nulla, o UPDATE che la cambia a valore non nullo | nessuna | — |
| `ordine_in_ritardo` (559) | `order_overdue` | Edge periodica `CST:439-465` (`orders.expected_date < oggi − tolleranza`, esclusi stati chiusi/annullati) | `giorni_tolleranza` (def 1) | `CST` |
| `cantiere_in_ritardo` (1340) | `site_overdue` | `CST:769-796` (`work_end_date < oggi − tolleranza`) | `giorni_tolleranza` (def 0), finestra opzionale | `CST` (`periodicLowerBound` r.110) |
| `cantiere_lavori_conclusi` (808) | `order_work_completed` | `CST:687-711` (`work_end_date ≤ oggi − N` e stato completato/chiuso/consegnato) | `giorni_dopo` | `CST` |
| `cantiere_fase_completata` (1325) | `site_phase_completed` | Trigger DB `fire_phase_automation` AFTER UPDATE OF status ON `order_work_phases`, solo quando diventa `completata` (`M/20271125000000_automation_triggers_revive.sql:125-149`); entità = commessa | nessuna | — |
| `fattura_creata` (578) | `invoice_created` | Trigger DB AFTER INSERT ON `invoices` (`EMIT:154-157`), funzione `M/20271225000100_fire_invoice_automation_skip_imported.sql:5-20`; salta `external_provider IS NOT NULL` | `importo_minimo` | `AF:177-182` |
| `fattura_scaduta` (599) | `invoice_overdue` | `CST:537-564` su `invoices` (`due_date ≤ oggi − N`, regola `avvisoScadenza`) | `giorni_dopo_scadenza` (def 3) | `CST` |
| `pagamento_ricevuto` (618) | `payment_received` | Trigger DB `trg_fire_payment_automation` AFTER INSERT ON `invoice_payments` (`EMIT:162-196`) | `importo_minimo` | `AF:177-182` (payload ha `importo`) |
| `costo_registrato` (636) | `cost_registered` | Trigger DB AFTER INSERT ON `company_costs` (`EMIT:201-237`) | `importo_soglia` | `AF:177-182` (accetta anche `importo_soglia`) |
| `costo_in_scadenza` (655) | `cost_due` | `CST:495-508` (`company_costs.is_paid=false`, `due_date` fra oggi e oggi+N) | `days_before` (def 7) | `CST` |
| `preventivo_creato` (673) | `quote_created` | Trigger DB AFTER INSERT OR UPDATE ON `quotes` (`EMIT:315-318`), funzione `M/20281030180000_rientro_e_contratti_correzioni.sql:314-357`; salta `source='contratto_importato'` | (importo: non verificato) | `AF` |
| `preventivo_accettato` (693) | `quote_accepted` | stessa funzione: UPDATE con `signed_at` da null a valorizzato O status che diventa accettato/a, accepted, firmato/a, approvato, approved, vinto, won | — | — |
| `preventivo_rifiutato` (713) | `quote_rejected` | stessa funzione: `refused_at` valorizzato O status rifiutato/a, rejected, declined, perso, lost | — | — |
| `preventivo_in_scadenza` (729) | `quote_expiring` | `CST:566-592` (`expires_at` fra adesso e +N giorni, non firmato né rifiutato) | `giorni_prima` (def 3) | `CST` |
| `preventivo_senza_risposta` (748) | `quote_unanswered` | `CST:594-621` (status `inviata`, `sent_at ≤ −N giorni`, non cancellato) | `giorni_senza_risposta` (def 5) | `CST` |
| `scorta_minima` (894) | `stock_below_minimum` | Trigger DB `fire_stock_automation` AFTER UPDATE ON `warehouse_stock` WHEN cambia quantity o min_stock_level (`EMIT:383-432`) | nessuna | — |
| `prodotto_esaurito` (911) | `stock_out` | stessa funzione (`NEW.quantity ≤ 0` e `OLD.quantity > 0`) | nessuna | — |
| `carico_magazzino` (925) | `stock_received` | Trigger DB AFTER INSERT ON `warehouse_movements`, solo `movement_type='carico'` non di rientro (`M/20290824120000_merce_ricevuta_evento_leggibile.sql:6-49`) | nessuna | — |
| `cron_giornaliero/settimanale/mensile` (1411/1426/1445) | `cron_daily/weekly/monthly` | `CST:213-255` e `798-804` (fuso Europe/Rome, entità `cron:<flow>:<data>`) | `giorno`, `giorno_mese` (1–28) | `CST` |
| `manuale` (1460) | `manual_run` | `CST:260-310` (`handleManualRun`) oppure avvio diretto dal browser via `PA:120-141` | — | `automationTriggerAccess.ts` |

Nota sui periodici: `CST` gira **una volta al giorno** (07:02 UTC). Un cron «giornaliero» o una scadenza non possono scattare a un'ora scelta dall'azienda diversa da quel giro (l'ora eventualmente configurata nel nodo: non verificato come venga usata).

### 1.2 Vie di modifica dei dati da cui l'evento NON parte

| Trigger | Cosa resta fuori (verificato) |
|---|---|
| `fattura_creata` | (a) **Tutte le fatture native** (`documenti_fiscali`): nessun emettitore. (b) Import da gestionale esterno e XML (`billing-import/index.ts:358,374`, `importa_xml_emessa_un_corpo` `M/20290803091900…:40`, `billing_import_itala_issued`): hanno `external_provider` → saltate apposta. (c) L'evento parte solo all'INSERT: una bozza che diventa emessa non genera niente; viceversa parte anche per bozze (`status draft`) e note di credito. In pratica oggi gli INSERT su `invoices` senza `external_provider` sono: l'azione `crea_fattura` dell'automazione stessa (`PA:3565`) e lo scenario demo (`demo_scenario_applica`). |
| `pagamento_ricevuto` | Il trigger guarda SOLO `invoice_payments`. Le funzioni SQL che vi inseriscono (ultima definizione) sono quattro: `registra_incasso_importato_idempotente` (`M/20290811100000…:138`, solo fatture con `external_provider`), `riconcilia_movimento_su_documenti` (`M/20290419140000_tesoreria_distinte_riba.sql:578`), `prima_nota_modifica` (`M/20290421182000…:99`), `private.prima_nota_manuale_incasso` (`M/20290728100000…:272`). Dal client nessun insert diretto (solo letture: `HubEsterno.tsx:181`, `ContabilitaGenerale.tsx:961`). **Restano fuori**: incasso di fatture native (`registra_incasso_singolo_idempotente`, `registra_incasso_quote_commesse`, `riconcilia_bonifico_fattura`, `riconcilia_bonifico_parlante(_quote)`, `riconcilia_banca_quote_commesse`: scrivono su `private.fattura_ledger_eventi`, `private.fattura_incasso_*`, `scadenze`, `prima_nota_entries`, `bank_reconciliations`; nessun INSERT in `invoice_payments` nei loro corpi), rate di commessa `order_installments`, effetti/RiBa, `riconcilia_cliente_emessa_importata` (fa solo UPDATE di `invoices`), storni. Quindi: **una fattura nativa pagata da riconciliazione bancaria NON fa partire `pagamento_ricevuto`**; una fattura importata incassata dall'Hub esterno o un movimento riconciliato con `riconcilia_movimento_su_documenti` sì. |
| `fattura_scaduta` | Legge solo `invoices`: le fatture native non scadono mai per il motore. Non filtra `external_provider` né `storico_esterno`: le fatture importate/storiche scadute ENTRANO (a differenza di `fattura_creata`). |
| `costo_registrato` | Parte da qualunque INSERT in `company_costs`, quindi anche da quelli automatici: `contabilizza_fattura_ricevuta`, `crea_costo_da_ricezione_oda`, `warehouse_register_carico_v2`, `campo_acquisto_verifica`, `campo_spesa_approvata_collega`, `rapportino_voce_applica`, `sincronizza_costo_da_ticket`, `acquisto_a_mano_allinea_costo`, `chiudi_movimento_senza_fattura`, `private.bank_register_difference`, `private.tes_chiudi_senza_fattura`, `warehouse_salva_scheda_articolo` (elenco da ricerca sulle ultime definizioni), più i costi ricorrenti generati da `CST` (r.~1110+, non verificato nel dettaglio). Nessuna guardia per import massivi. Non parte per UPDATE (cambio importo, pagamento del costo) né per le fatture ricevute non ancora contabilizzate (`fatture_ricevute`). |
| `costo_in_scadenza` | Solo `company_costs` con `due_date`; scadenze fornitori in `scadenze` non lette. |
| `ordine_creato` / `ordine_stato_cambiato` | Nessun filtro: partono anche per import, bozze, commesse generali/unità (`commessa_generale_crea`, `generale_unita_nuova_commessa`), contratti di manutenzione, e per le commesse create dalle azioni dell'automazione. `order_status_changed` scatta a ogni cambio di `status` o `current_status_id` senza deduplica. |
| `preventivo_*` | Solo tabella `quotes`. Lo status `convertita` (da `crea_commessa_preventivo_atomic`) non è «accettato». I preventivatori verticali (`sr_progetti`, `fv_progetti`, `bgn_progetti`…) non hanno emettitore trovato (non verificato a fondo). La bonifica `M/20280909000000` ha spento il trigger durante la migrazione. |
| `scorta_minima` / `prodotto_esaurito` | Solo UPDATE di `warehouse_stock`: un articolo inserito già sotto scorta non emette. |
| Tutti i trigger DB | Ripristino backup e alcuni import eseguiti con `session_replication_role = replica` non emettono (CLAUDE.md, sezione backup). |

### 1.3 Variabili dichiarate vs payload reale

Regola di risoluzione nelle azioni (`PA:1957-1968`): chiave esatta nel payload, altrimenti l'ULTIMO segmento (es. `{{costo.importo}}` → `importo`), ma mai per chiavi che finiscono in `.id`; il prefisso dell'entità del flusso è mappato solo per contact, opportunity, appointment, order, quote, invoice, task, ticket (`PA:1932`). Il payload è arricchito con l'intera riga DB quando il tipo ha una tabella in `AC:4-17`.

| Trigger | Variabili del catalogo che NON si valorizzano | Perché |
|---|---|---|
| `costo_registrato` | `costo.id`, `costo.creato_da`; `costo.fornitore` contiene un UUID, non un nome | payload: `costo_id`, `fornitore = supplier_id` (`EMIT:212-230`); tipo `cost` senza tabella in `AC` |
| `costo_in_scadenza` | `costo.id`, `costo.importo`, `costo.descrizione` (tutte) | payload: `cost_id`, `name`, `amount` (`CST:495-508`) |
| `pagamento_ricevuto` | `pagamento.id` | payload: `pagamento_id`; prefisso payment non mappato |
| `cantiere_fase_completata` | `fase.id`, `fase.nome`, `cantiere.id`, `cantiere.nome` (tutte) | payload: `phase_id`, `phase_name`, `order_id`; funziona invece `ordine.id` |
| `cantiere_lavori_conclusi` | `cantiere.id`, `cliente.id` | payload: `order_id`, `cliente_id` |
| `cantiere_in_ritardo` | `cantiere.id` | payload: `cantiere_id` |
| `scorta_minima`, `prodotto_esaurito` | `prodotto.id` | payload: `prodotto_id` |
| `carico_magazzino` | `carico.id` | payload: `carico_id` |

Funzionano: `ordine.*`, `fattura.*` (anche `giorni_scaduta`), `preventivo.*` (anche `giorni_alla_scadenza`, `giorni_da_invio`, `visualizzato`), `pagamento.importo/metodo/fattura_id/data`, `cron.*`, `manuale.*`.

### 1.4 Filtri avanzati (`AF`)

- Operatori (`AF:7-8`): is_empty, is_not_empty, is_assigned, is_not_assigned, is_true, is_false, today, yesterday, equals, not_equals, contains, not_contains, starts_with, ends_with, gt, gte, lt, lte, between, on, before, after, in_last_x_days, in_next_x_days. Gruppi AND/OR annidati con `negate`. Un filtro malformato non corrisponde mai.
- Alias campi `AF:9` (es. `total_amount`→`total`, `valid_until`→`expires_at`).
- I filtri si valutano sul payload dell'evento (arricchito dalla riga), non su record collegati.

---

## 5. Azioni: cosa fa davvero l'esecutore

| Azione (riga `CAT`) | Esecutore | Cosa scrive | Bozza o definitivo | Idempotenza | Note |
|---|---|---|---|---|---|
| `crea_fattura` (2024) | `PA:3550-3578` | INSERT DIRETTO in `invoices`: `status "draft"`, `subtotal = total = importo`, senza IVA, senza numero, senza righe, `client_id` = id contatto marketing, `notes`, `due_date` | bozza | nessuna | Non passa dai servizi di fatturazione; crea un documento nel mondo `invoices`, **non** in `documenti_fiscali`: non è una bozza di fattura nativa emettibile (come la bozza venga poi mostrata/emessa: non verificato). L'insert fa scattare `invoice_created`. |
| `crea_bozza_ordine` (1939) | `PA:3331-3380` | INSERT DIRETTO in `orders` (`status "bozza"`, `order_code` da RPC `prossimo_numero_commessa`, stato iniziale da `order_statuses`, `created_by` = autore del flusso) + rata «Saldo» in `order_installments` | bozza | nessuna | IVA da `ncfg.iva` default 22, non esposta nel catalogo; `assegnato_a` del catalogo ignorato; output `ordine_id`. Se la rata fallisce restituisce successo con avviso. Fa scattare `order_created`. |
| `crea_cantiere` (1968) | `PA:3410-3464` | INSERT DIRETTO in `orders` con `status "confermato"` | **definitivo** | nessuna | Senza `order_code`, senza `current_status_id`, senza `created_by`, senza rate. |
| `crea_bozza_preventivo` (1954) | `PA:3382-3408` | INSERT DIRETTO in `quotes` (`status "bozza"`, numero da RPC `generate_quote_number` o `AUTO-…`) | bozza | nessuna | Nessuna riga né importo. Fa scattare `quote_created`. |
| `aggiorna_campo` (1918) | `PA:2155-2190` (`update_field`) | UPDATE sul record collegato all'entità del flusso | — | — | Whitelist `automationFieldContract.ts:2-22`: contacts (anagrafica, notes, source), opportunities (name, notes, value), tickets (subject, description, priority), tasks (title, notes, priority, due_date), **orders (description, internal_notes)**, **invoices (notes), solo se la fattura è draft/bozza** (`PA:2181`). Più campi personalizzati (non per le fatture). Nessun campo economico (importi, stati, scadenze, pagato). |
| `crea_task` (1660) | `PA:2490-2525` | INSERT in `tasks` (`da_fare`), collegamenti contact/opportunity/order/ticket/cost | — | nessuna | Non restituisce `task.id` benché dichiarato. |
| `notifica_interna` (1698) | `PA:2577-2944` | tipo `app` → `lifecycle_notifications`; `email`; `sms` | — | — | Per fatture con `giorni_scaduta` ricontrolla che sia ancora scaduta (fattura, rate, note di credito) e salta se non lo è (`PA:2582-2604`). Email/SMS a destinatari esterni bloccati in ambito commerciale ristretto. |
| `chiama_webhook` (2059) | `PA:3283-3327` | HTTP verso URL esterno | — | nessun retry dedicato | Controllo SSRF, metodi GET/POST/PUT/PATCH, timeout 10 s, redirect vietati. Corpo = `{entity_id, company_id, config}`: **non invia il payload dell'evento**, nessuna firma. |
| `wait_for_event` (2106) | `PA:3243-3281`, `4158-4200` | riga in coda `waiting` fino all'evento o al timeout | — | — | vedi §7 |
| `attendi` (2074) | `PA:1314-1510` (`executeDelay`) | — | — | — | giorni/ore/minuti, orario fisso, giorni della settimana, settimane e periodi esclusi; default difensivo 1 ora. |

Conseguenza comune: tutte le azioni «crea_*» scrivono direttamente in tabella e non hanno chiave di idempotenza; un passo riprovato (fino a 3 tentativi) dopo un errore a valle può creare doppioni. Non ho trovato una guardia contro le catene fra flussi (azione che crea un ordine → `order_created` → altro flusso), oltre a quella dei campi personalizzati.

---

## 6. Protezioni generali

| Protezione | Esiste? | Dove / limiti |
|---|---|---|
| Deduplica eventi periodici | Sì | `CST:78-92`: `dedup_key` = hash di azienda, evento, entità, flusso, nodo, **config del nodo**, occorrenza. Cambiare la config rigenera la chiave. |
| Deduplica eventi da trigger DB | No | Ogni scrittura che soddisfa la condizione emette un evento. |
| Presa in carico atomica degli eventi | Sì | `M/20290802130900_commercial_trigger_event_lease.sql` (lease 10 min, retry con ritardo crescente) |
| Rientro nel flusso | Sì | Iscrizione bloccata se esiste un'iscrizione attiva/in attesa/in pausa per (flusso, entità); se completata, solo con rientro abilitato (`PA:470-484`) |
| Attraversamento soglia + riarmo | Solo `scorta_minima` | `EMIT:383-432`: emette solo al passaggio sotto il minimo; riscatta dopo che la giacenza è tornata sopra |
| Cooldown generico | No | non trovato |
| Limiti per azienda/piano | No | `automationTriggerAccess.ts` autorizza solo l'avvio dal browser (permessi, flusso pubblicato, solo entità contatto ed eventi contatto/manuale). Ricerca di `max_flows`, `automation_limit` e simili: nessun risultato. |
| Freno agli invii | Solo messaggi | `_shared/frenoInvii.ts`: 8 WhatsApp, 20 email, 8 SMS al minuto per azienda. Non riguarda le azioni economiche. |
| Retry / dead letter | Sì | `PA:925-931`, `1137-1169` (3 tentativi, poi `automation_dead_letter`) |
| Politica import storici | Parziale | Saltati solo: fatture con `external_provider` (per `fattura_creata`) e preventivi `contratto_importato`. Ordini, costi, pagamenti importati non hanno guardia. |
| Arretrato all'attivazione | Nessuna protezione | `fattura_scaduta`, `ordine_in_ritardo`, `preventivo_*`, `costo_in_scadenza` non hanno finestra: all'attivazione entra tutto lo storico che soddisfa la condizione (finestra solo per `site_overdue` e `task_overdue`). |
| Conservazione eventi | 30 giorni | `M/20260715073823_automation_trigger_events_retention.sql`: gli eventi elaborati spariscono, e con loro la `dedup_key` → riemissione possibile dopo 30 giorni se la condizione persiste (deduzione dal codice, effetto reale non verificato). |
| Indice unico su `dedup_key` | non verificato | Usato con `on conflict (dedup_key)` ma la definizione dell'indice non è stata trovata nelle migrazioni del repository. |
| Politica Operations (opt-in per flusso) | Sì | `_shared/operationsAutomationPolicy.ts`: modi off/manual/simulation/proposal/automatic/approval; i flussi senza politica restano non governati. |

---

## 7. Condizioni e attese

| Nodo | Operatori | Cosa legge davvero |
|---|---|---|
| `condition_se` (2295) | uguale, diverso, contiene, non_contiene, maggiore, minore, maggiore_uguale, minore_uguale, vuoto, non_vuoto, inizia_con, finisce_con, da_oggi, prima_di_oggi, oggi, domani | `PA:1512-1583`: SOLO colonne del record DB risolto per prefisso (`PA:1541,1555`), non il payload dell'evento |
| `condition_multi` (2318) | gli stessi, in AND/OR | idem |
| `goal` (2331) | uguale, diverso, non_vuoto, maggiore | `PA:1266-1272` (stessa valutazione) |
| `split_ab` (2346) | 2–5 rami, percentuali, casuale/equilibrato | `PA:1586` |

Limiti verificati:
- **L'editor offre un solo campo economico**: `ordine.total_amount` («Importo ordine»). L'elenco `CAMPI` in `src/components/flow-builder/config-panels/ConditionConfigPanel.tsx:15-37` contiene contatto, opportunità, appuntamento, quell'unico campo ordine, priorità ticket e i campi personalizzati. Nessun campo di fattura, pagamento, costo, preventivo, magazzino.
- Variabili solo-payload (`giorni_ritardo`, `giorni_scaduta`, `giorni_da_invio`, `status_name`…) non sono leggibili dalle condizioni.
- Prefissi senza tabella (costo, cantiere, prodotto, fase, carico, cron, manuale) fanno lanciare «Tipo di record non supportato» (`AC:126+`); effetto sul passo: non verificato.
- Entità collegate: solo tramite chiave diretta (`AC:149-180`): pagamento→fattura, contatto via contact_id / `invoice.client_id` / customer_id, oggetti legati a commessa o ticket (il più recente).
- **Nessuna aggregazione**: niente somme, conteggi, margine di commessa, insoluto del cliente, saldo.

`wait_for_event`: eventi dichiarati email_opened, email_clicked, whatsapp_message_received (e varianti azienda), appointment_booked, quote_accepted, payment_received, opportunity_won, form_submitted, contact_updated, tag_added; timeout intero 1–365 giorni (default 7). L'abbinamento è per nome evento e `entity_id` uguale a quello del flusso (`M/20290802130700_commercial_generic_wait_delivery.sql:8-17`). Quindi **«attendi pagamento ricevuto» non si chiude mai sull'evento** in un flusso partito da fattura, ordine o contatto (l'evento ha come entità la riga di `invoice_payments`): esce solo per timeout. `quote_accepted` funziona solo se il flusso è partito da quel preventivo.

---

## 8. Approvazioni riusabili

| Elemento | Dove |
|---|---|
| Ricevute di approvazione | `private.operations_approval_receipts` (stati pending/approved/rejected/invalid/claimed/applied/failed), collegate a `ai_action_proposals` — `M/20290824130000_approvazioni_operative.sql` |
| Più livelli, scadenza, promemoria | `M/20290824140000_approvazioni_a_piu_livelli_e_promemoria.sql` (2–3 livelli, durata 1–1440 min) |
| RPC lato motore | `_shared/operationsApprovals.ts` (prepare/claim/finish/verify); aggancio in `PA:941-960`, `1011-1019` |
| Interfaccia | `src/components/flow-builder/tabs/OperationsApprovalsPanel.tsx` (RPC `operations_approvals_list` r.83, `operations_approval_decide` r.96), `OperationsApprovalLevels.tsx`, `OperationsPolicyEditor.tsx` |

Cosa si può approvare oggi: **solo `crea_task`** (assegnatario fisso) **e `invia_whatsapp`** via Meta al contatto sorgente, con testo letterale (senza variabili `{{`). Le azioni ammesse nei flussi governati sono crea_task, aggiorna_task, notifica_interna, invia_whatsapp (`operationsAutomationPolicy.ts:2-7`). Nessuna azione economica (`crea_fattura`, `crea_bozza_ordine`, `aggiorna_campo`) è approvabile. Il catalogo dei casi d'uso (`src/lib/automations/operationsCatalog.ts`) non ha voci economiche configurabili; per la scorta minima annota che le approvazioni non sanno ancora leggere un articolo di magazzino.

---

## 9. Test in `src/test` che toccano queste voci

| File | Cosa copre (dai titoli dei test) |
|---|---|
| `src/test/logic/automationRuntime.test.ts` | bozza d'ordine con stato/autore/IVA/rata (r.565), cliente configurato (r.559), pagamento→fattura→cliente (r.775, r.782), «zero giorni = fattura scaduta oggi» (r.372), chiave di occorrenza del periodico (r.584-594), attese e timeout, condizioni |
| `src/test/logic/automationFilters.test.ts`, `src/test/ui/automationFilters.test.tsx` | filtri del trigger |
| `src/test/logic/automationValidation.test.ts` | validazione config di azioni e condizioni |
| `src/test/logic/automationCatalog.test.ts`, `automationCatalogSearch.test.ts`, `automationTriggerScaffold.test.ts` | catalogo |
| `src/test/logic/automationNextContext.test.ts` | passaggio degli id fra i passi |
| `src/test/logic/automationWebhook.test.ts` | webhook in uscita |
| `src/test/logic/automationCustomFields.test.ts`, `automationCustomFieldsSql.test.ts` | campi personalizzati |
| `src/test/logic/commercialTriggerLease.test.ts`, `commercialGenericWaitAtomic.test.ts`, `automazioniPresaInCarico.test.ts` | lease eventi, attese, presa in carico |
| `src/test/logic/operationsApprovals.test.ts`, `operationsAutomationPolicy.test.ts`, `operationsCatalog.test.ts`, `operationsFlowSettings.test.ts`, `operationsReadiness.test.ts` | politica Operations e approvazioni |
| `src/test/logic/frenoInvii.test.ts`, `automazioniContinuaSeFallisce.test.ts`, `automazioniEsecuzioneChiusa.test.ts` | freno, errori, chiusura |
| `src/test/logic/platformAutomationServices.test.ts` | cita eventi economici (ambito piattaforma) |

Non ho trovato test dedicati a: `crea_fattura`, `crea_cantiere`, `crea_bozza_preventivo`, emettitori `fire_payment_automation`/`fire_cost_automation`/`fire_invoice_automation`, handler `cost_due`/`invoice_overdue`/`order_overdue` (ricerca per nome; contenuto dei singoli test non letto riga per riga → «non verificato» oltre i titoli).

---

## 10. Eventi già emessi ma NON nel catalogo, e altri registri economici

### 10.1 In `automation_trigger_events` (elenco completo degli emettitori trovati)

Ricerca su tutte le migrazioni e le edge function. Eventi di ambito economico/operativo:

| Evento | Emettitore | Nel catalogo? |
|---|---|---|
| `order_created`, `order_status_changed`, `order_installation_date_set` | `fire_order_automation` (orders) | sì |
| `invoice_created` | `fire_invoice_automation` (invoices) | sì |
| `payment_received` | `fire_payment_automation` (invoice_payments) | sì |
| `cost_registered` | `fire_cost_automation` (company_costs) | sì |
| `quote_created/accepted/rejected` | `fire_quote_automation` (quotes) | sì |
| `site_phase_completed` | `fire_phase_automation` (order_work_phases) | sì |
| `stock_below_minimum`, `stock_out` | `fire_stock_automation` (warehouse_stock) | sì |
| `stock_received` | `fire_stock_movement_automation` (warehouse_movements) | sì |
| `hr_document_expiring` | edge `hr-check-scadenze/index.ts:200` | sì (`documento_hr_in_scadenza`, `PA:380`) |
| `appointment_reminder_24h`, `appointment_reminder_1h` | `CST` (r.~949, ~990) | non trovati nel catalogo (non economici) |
| `commercial_workflow_transition` | `M/20290801123900…:73` | interno |
| `PLATFORM_TICKET_OPENED`, `PLATFORM_COMPANY_PAUSED` | `M/20281010101811…:14,39` | solo piattaforma |

Altri emettitori non economici: task, ticket, candidati/colloqui, dipendenti/assenze, contatti/tag/opportunità, form, lead Facebook, WhatsApp, email aperte/cliccate/ricevute, webhook in ingresso, campi personalizzati, chiamate.

**Conclusione del punto 10**: non esiste alcun evento economico già emesso in `automation_trigger_events` che manchi dal catalogo. Tutto ciò che di economico arriva in coda è già esposto; il resto dei fatti economici non arriva in coda affatto.

### 10.2 Fatti economici registrati altrove (non collegati al motore)

| Registro | Cosa contiene | Scritto da |
|---|---|---|
| `private.fattura_ledger_eventi` / `fattura_ledger_quote` | incassi e storni delle fatture native, per commessa e rata, immutabili | `M/20290803092000_fattura_incassi_quote_ledger.sql:19-51,122,144,348` |
| `bank_reconciliations`, `bank_transactions` | riconciliazioni bancarie | stessa migrazione r.1405-1411 e funzioni `riconcilia_*` |
| `prima_nota_entries`, `scadenze` | prima nota e scadenzario (incassi, pagamenti, scadenze clienti/fornitori) | funzioni prima nota / trigger `trg_scadenza_da_documento_fiscale` |
| `effetti_pagamento`, `ritenute_bonifici` | effetti/RiBa, ritenute subite | stessa migrazione r.1263, r.1334 |
| `wa_notifiche_event_queue` | `fattura_emessa` (INSERT su `invoices`), `preventivo_inviato` (status inviato su `quotes`), `sal_raggiunto` (soglie 50/75/100% di `orders.percentuale_avanzamento`) | `M/20260423200000_mp_final_gap_closure.sql:218-324`; consumata dall'edge `check-wa-notifiche` (`supabase/functions/check-wa-notifiche/index.ts:65, 251-271`) |
| `lifecycle_notifications` | `cash_flow_alert` (previsione negativa del mese successivo) | `CST` r.~1006-1104; non genera evento di automazione |
| `giornale_eventi` | eventi del giornale lavori | `M/20281231120000_giornale_eventi.sql` (contenuto non verificato; non economico per nome) |
| `procurement_document_events`, `cassa_in_cloud_eventi` | eventi documenti d'acquisto e cassa | tabelle esistenti, contenuto non verificato |

Eventi economici che oggi nessuno emette verso il motore (assenza verificata per ricerca): fattura nativa emessa, fattura nativa incassata/parzialmente incassata, rata di commessa incassata o scaduta, SAL raggiunto/firmato, fattura ricevuta registrata, scadenza fornitore, movimento bancario riconciliato o non riconciliato, nota di credito, superamento di budget o margine di commessa, costo pagato.

---

# 3. Sezione 8 — Preventivi, listini, margine commerciale, revisioni

## 3.1 Come funziona oggi

**Tabelle.** `quotes`, `quote_items` (`prezzo_acquisto`, `margine_percentuale`, `overhead_importo`, `vat_rate`, `discount_percent`, `is_optional`, `tariffa_id`, `supplier_catalog_id`, `analisi_riga_id`), `quote_versions`, `quote_approvals`, `discount_rules`, `preventivo_impostazioni` (`margine_minimo_percentuale`, `margine_target_default`, `overhead_percentuale`), `preventivo_analisi_costi`, `quote_clause_templates`, `payment_plan_templates(+_rows)`, `signature_requests`, `fea_audit_log`, `fea_firmatari`; bozze di computo in `computo_preventivo_drafts`.

**Stati di `quotes.status`.** Vocabolario chiuso da CHECK: `bozza, inviata, accettata, rifiutata, scaduta, convertita, annullata` (`mig/20280903100000_quotes_stato_vocabolario_unico.sql:128-136`); un trigger BEFORE normalizza ogni scrittura (`:104-124`). Stato unificato dei moduli: `bozza / in_corso / vinto / perso / altro` (vista `v_preventivi_unificati`, e `src/lib/preventivi/statoUnificato.ts:11`).

| Transizione | Chi la fa |
|---|---|
| → inviata (+`sent_at`) | `fn/send-quote-signature/index.ts:446-448`, `fn/fea-richiedi-firma/index.ts:392-394` |
| `viewed_at` | `fn/quote-sign/index.ts:168-171` (prima apertura del link); per la firma a codice l'apertura è l'evento `link_aperto` in `fea_audit_log` (`fn/fea-documento-pubblico/index.ts:300`) |
| → accettata (+`signed_at`) | `fn/quote-sign/index.ts:315-318`, `fn/fea-completa-firma/index.ts:268-270`, RPC `preventivo_firmato_su_carta` (`mig/20290418130000_computo_firmato_su_carta.sql`) |
| → rifiutata (+`refused_at`, motivo) | `fn/quote-sign/index.ts:409-412`, `fn/fea-rifiuta-firma/index.ts:168` |
| → scaduta | cron SQL `mig/20280204000000_cron_quotes_scadute.sql:18`; anche `quote-sign/index.ts:108-113` all'apertura di un link scaduto |
| → convertita | RPC `crea_commessa_preventivo_atomic` (corpo letto fino alla creazione della commessa; la riga che scrive `convertita` non verificata) |

**Revisioni.** Due meccanismi distinti: (a) `quote_versions` = fotografia `{quote, items, saved_at}` con `version_num` progressivo, scritta dall'edge `salva-versione-preventivo` (`index.ts:56-90`; richiede utente con `can_edit_preventivi`); (b) revisione come nuovo preventivo figlio (`quotes.parent_quote_id`, `revision_number`; `preventivo_prossima_revisione` in `mig/20290801090003_preventivi_progressivi_copie_atomiche.sql:179`). Non esiste un concetto di «revisione approvata/respinta» interno: l'unica approvazione è quella dello sconto.

**Sconto.** `quotes.discount_percent` / `discount_amount`, `quote_items.discount_percent`. Il limite autorizzato esiste: tabella `discount_rules` (per azienda, commerciale, categoria cliente, fascia d'importo, `approva_oltre_pct`), RPC `compute_max_discount(p_quote_id)` (`mig/20280229000000_compute_max_discount_guardia.sql:19`), richiesta con `request_quote_approval` (`mig/20280918180000_funzioni_colonne_inesistenti.sql:204-261`: scrive `quote_approvals`, mette `quotes.approval_status='pending'`, notifica gli amministratori) e decisione con `decide_quote_approval` (`mig/20261023120000_preventivi_v2_foundations.sql:343`, corpo non letto). Il rispetto del limite al salvataggio è nell'interfaccia (`src/components/preventivi/QuoteDiscountControl.tsx:48-82`; Serramenti replica la regola nel browser, `src/components/serramenti/StepEconomia.tsx:237`): un vincolo lato database che impedisca di salvare uno sconto oltre soglia non l'ho trovato (non verificato in modo esaustivo).

**Costo e margine.**
- Il calcolo dell'analisi costi (`analizzaPreventivo`, `src/lib/preventivi/analisiCosti.ts:114-150`) gira nel browser.
- Sul database si salvano: la composizione dei costi in `preventivo_analisi_costi.dati` (JSON, una riga corrente con `revisione=''`); una copia per ogni versione (`revisione='Rev. N'`, trigger su `quote_versions`, `mig/20290507120200_preventivo_analisi_costi.sql:99-137`); una copia congelata all'accettazione (`revisione='Accettata'`, con testata e righe in `fotografia`, `:140-160`).
- Il **risultato** (costo totale, margine) non è in quella tabella. Sta in `quotes.totale_costo_interno`, `totale_overhead`, `margine_totale_percentuale`, `margine_pct_snapshot`, scritti dal browser al salvataggio (`src/pages/azienda/marketing/QuoteBuilder.tsx:2058-2071`) e lasciati **vuoti** se una riga venduta non ha costo.
- Esiste una replica SQL del calcolo, `private.budget_analisi_preventivo` (`:192`), ma lavora solo sulla copia «Accettata» e serve a portare il costo nelle righe della commessa; non è eseguibile dai ruoli applicativi.
- Vista `v_preventivo_analisi` (costo/ricavo/margine per preventivo, da `quotes` + righe): letta da `fn/ai-analisi-preventivi`.
- `do_recalculate_quote_totals` (`mig/20280923100000_quote_totals_rounding_parity.sql`) ricalcola solo subtotale, sconto, IVA, totale: non il margine.

**Listini e date.** `listino_prezzi` (`valido_dal`, `valido_al`, `updated_at`), `listino_griglia_history` (`changed_at`, prezzi acquisto/vendita), `listini_fornitore` (`valido_dal`, `valido_al`, `revisione_voci`, `updated_at`), `listino_fornitore_voci` (senza data propria), `material_price_index`. Sulla riga di preventivo non c'è una colonna «prezzo letto il»: la provenienza sta nel JSON (`src/lib/preventivi/provenienzaPrezzo.ts`, `provenienzaCosti.ts` con `calcolataIl`), non interrogabile in SQL senza scavare il JSON.

**Pagamenti, acconto, IVA.** `quotes.payment_phases` (JSON: acconto/saldo/finanziamento, default 30% alla firma + 70% a fine lavori — `src/lib/preventivi/paymentTerms.ts:63-66`), `payment_method`, `ritenuta_garanzia` (JSON), `financing_*`. Controlli solo nel browser: `paymentPlanError`, `pianoCompleto`, `controlliCommerciali` (`src/lib/preventivi/controlliCommerciali.ts:25-62`: voci senza prezzo, condizioni disattivate, piano incompleto, percentuali che non tornano). IVA per riga `quote_items.vat_rate`; attenzione: il ricalcolo SQL assume **22%** quando manca (`do_recalculate_quote_totals`), l'interfaccia propone **10%** (`src/lib/preventivi/ivaPredefinita.ts:8`).

**Firma.** `signature_requests.status`: `pending, otp_verified, signed, refused, expired, cancelled`; cointestatario con `gruppo_firma_id`, `firmatari_richiesti`, `ordine_firmatario`, `gruppo_completato_at`. Registro `fea_audit_log.evento` (catena di hash): `link_inviato, link_aperto, documento_congelato, sessione_creata, dichiarazione_accettata, otp_inviato, otp_verificato, otp_fallito, tentativi_esauriti, identita_registrata, firma_completata, firma_rifiutata, email_copia_inviata`. Cronologia degli invii ricostruita da `fn/quote-send-history`.

**Conversione in commessa.** Edge `converti-preventivo-cantiere` → RPC `crea_commessa_preventivo_atomic` (`mig/20290418120000_commessa_da_computo_con_detrazioni.sql:17`). È idempotente: blocco della riga (`FOR UPDATE`), controllo «esiste già una commessa», controllo sulla famiglia di revisioni (una revisione di un preventivo già commessa va registrata come variante), e indice unico `orders_un_contratto_una_commessa` su `orders(quote_id)` (`mig/20281029270000_contratto_firmato_su_carta.sql:132-133`). Moduli: `converti_modulo_commessa_atomic`; computo: `prepara_commessa_computo_atomic` (`mig/20290507120500`). **Limite per le automazioni:** edge e RPC pretendono un utente (`auth.uid()` e permesso `can_edit_orders`); l'edge chiama la RPC col token del chiamante (`index.ts:163-169`). Il motore, che gira da servizio, oggi non può usarle.

## 3.2 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Preventivi | Creato | `quote_created` su INSERT in `quotes` | preventivo_creato | notifica, crea_task | importo minimo | id, numero, totale, cliente, scadenza, stato | INSERT annullato + lettura evento | Moduli: scatta sulla riga ombra di firma; mancano sconto, margine, tipo lavoro nel payload | IP |
| Preventivi | Accettato / rifiutato | `quote_accepted` / `quote_rejected` | sì | notifica, crea_task | importo minimo | come sopra + motivo rifiuto | UPDATE `signed_at` annullato | Possibile doppio evento se firma e stato arrivano in due scritture (deduplica del motore non verificata) | GV |
| Preventivi | In scadenza / senza risposta | cron | sì | notifica | giorni | giorni, `visualizzato` | lettura della query a `index.ts:596` | Solo `quotes`; i moduli restano fuori | GV |
| Preventivi | Inviato | `sent_at`, stato `inviata`; coda WhatsApp `preventivo_inviato` | no | — | — | `sent_at` | — | Aggiungere ramo in `fire_quote_automation` su cambio stato → `inviata` | PNC |
| Preventivi | Visualizzato dal cliente | `quotes.viewed_at`; `fea_audit_log` `link_aperto` | no (solo variabile di «senza risposta») | — | — | `viewed_at` | — | Ramo su `viewed_at` null → valorizzato; per la firma a codice serve leggere `fea_audit_log` | PNC |
| Preventivi | Scaduto | stato `scaduta` da cron SQL | no | — | — | `expires_at` | — | Ramo su stato → `scaduta` | PNC |
| Preventivi | Sconto oltre limite | `discount_rules`, `compute_max_discount`, `quote_approvals`, `quotes.approval_status`; notifica interna alla richiesta | no | richiesta: `request_quote_approval` | — | sconto richiesto/autorizzato, margine stimato, importo | chiamata RPC annullata | Dati presenti. Il superamento è rilevato solo nell'interfaccia; la RPC pretende utente (`auth.uid()` come richiedente) | PNC |
| Preventivi | Richiesta di approvazione sconto: creata / decisa | `quote_approvals` INSERT e `decided_at` | no | — | — | decisione, note | — | Emettitore su `quote_approvals` | PNC |
| Preventivi | Margine sotto minimo | soglia `preventivo_impostazioni.margine_minimo_percentuale`; valore `quotes.margine_totale_percentuale` | no | — | margine < soglia | margine %, costo interno | lettura | Valore scritto dal browser, vuoto se i costi sono incompleti; assente per i moduli (colonne proprie non verificate) | IP |
| Preventivi | Prezzo sotto costo | `quote_items.unit_price` vs `prezzo_acquisto` | no | — | — | — | query di lettura | Calcolabile per riga solo se `prezzo_acquisto` è compilato; con l'analisi costi il costo vero sta nel JSON | IP |
| Preventivi | Costo d'acquisto mancante | `quote_items.prezzo_acquisto` nullo; `quotes.totale_costo_interno` nullo = costi incompleti | no | — | — | n. righe senza costo | lettura | Il «nullo» è un segnale affidabile solo dal 05/10/2026 (commento a `QuoteBuilder.tsx:2058`) | IP |
| Preventivi | Manodopera non valorizzata | risorse `tipo='manodopera'` nel JSON dell'analisi; controllo nel browser (`avvisiInserimento.ts:4`) | no | — | — | — | — | Solo nel browser / dentro JSON | RFP |
| Preventivi | Voci non prezzate | `quote_items` con prezzo ≤ 0 e non opzionali | no | — | — | elenco righe | query | Regola scritta solo nel browser (`controlliCommerciali.ts:27-37`); va replicata in SQL, con l'eccezione del prezzo a corpo | IP |
| Preventivi | IVA da verificare | `quote_items.vat_rate`, `prezzo_manuale_iva_pct` | no | — | — | aliquote | — | Nessuna regola che dica quando è «da verificare»; default diverso fra SQL (22) e interfaccia (10) | RFP |
| Preventivi | Condizioni di pagamento incomplete | `quotes.payment_phases`, `payment_method` | no | — | — | somma percentuali | query sul JSON | Regola solo nel browser (`paymentPlanError`, `pianoCompleto`) | IP |
| Preventivi | Acconto sotto soglia | prima fase `type='deposit'` in `payment_phases` | no | — | — | % acconto | query sul JSON | Manca la soglia come impostazione aziendale | RFP |
| Preventivi | Pagamento troppo dilazionato | `payment_phases` (eventi, non date) | no | — | — | n. rate, quota a saldo | — | Le fasi sono a evento: la dilazione in giorni non è nota al preventivo; manca la soglia | RFP |
| Preventivi | Prezzo fornitore scaduto | `listini_fornitore.valido_al` | no | — | — | — | — | Manca il legame affidabile riga → voce del listino fornitore (solo `supplier_catalog_id` e provenienza nel JSON) | RFP |
| Preventivi | Listino aggiornato dopo la creazione | `listino_prezzi.updated_at`, `listino_griglia_history.changed_at`, `listini_fornitore.revisione_voci` | no | — | — | — | — | Sulla riga non c'è la data del prezzo letto; confronto possibile solo con `quotes.created_at` e `tariffa_id`, grossolano | RFP |
| Preventivi | Nuova revisione | INSERT in `quote_versions`; nuovo figlio con `parent_quote_id` | no | — | — | numero versione, nota | INSERT annullato | Emettitore su `quote_versions` (un trigger AFTER INSERT esiste già per la copia dei costi) | PNC |
| Preventivi | Variazione totale / sconto / margine fra revisioni | fotografie in `quote_versions.snapshot` e `preventivo_analisi_costi` | no | — | delta ≥ N | totale prima/dopo | confronto fra due fotografie | Il delta va calcolato; il margine nella fotografia c'è solo se era salvato | IP |
| Preventivi | Revisione approvata / respinta | non esiste | no | — | — | — | — | Esiste solo l'approvazione dello sconto | M |
| Preventivi | Azione: richiedi approvazione sconto/margine | RPC `request_quote_approval` | — | no | — | — | — | Pretende utente; per il margine non c'è niente | IP |
| Preventivi | Azione: ricalcola costi | `analizzaPreventivo` nel browser; `do_recalculate_quote_totals` solo per i totali | — | no | — | — | — | Nessuna funzione server che ricalcoli costo e margine di un preventivo aperto | M |
| Preventivi | Azione: genera revisione | edge `salva-versione-preventivo` | — | no | — | — | — | Pretende utente con permesso; da servizio serve una variante interna | PNC |
| Preventivi | Azione: genera PDF | edge `generate-quote-pdf`, `sr-genera-pdf`, `fv-genera-pdf`, `bgn-genera-pdf` | — | no | — | — | — | Autorizzazione per chiamata da servizio non verificata | PNC |
| Preventivi | Azione: richiedi firma | edge `fea-richiedi-firma`, `send-quote-signature` | — | no | — | — | — | Invio al cliente: va confermato da una persona; chiamata da servizio non verificata | PNC |
| Preventivi | Azione: crea bozza preventivo | `crea_bozza_preventivo` (inserimento nudo); ufficiale `silvio_create_quote_draft` | — | sì | — | — | — | L'azione non usa la RPC atomica che accetta righe, IVA, tipo lavoro | DUP |

## 3.3 Dove agganciarsi

- Eventi inviato / visualizzato / scaduto / annullato: aggiungere rami nell'UPDATE di `fire_quote_automation` — `mig/20281030180000_rientro_e_contratti_correzioni.sql:335-349`. Nello stesso punto arricchire il payload con `discount_percent`, `margine_totale_percentuale`, `totale_costo_interno`, `version`, `source`, `tipo_lavoro`, `salesperson_id`. Rischio: la riga ombra dei moduli (`source like 'modulo:%'`) va distinta, altrimenti gli stessi flussi scattano due volte o in ritardo.
- Sconto: `request_quote_approval` `mig/20280918180000_funzioni_colonne_inesistenti.sql:224-237`; `decide_quote_approval` `mig/20261023120000_preventivi_v2_foundations.sql:343`; limite `compute_max_discount` `mig/20280229000000_compute_max_discount_guardia.sql:19-80`. Rischio: finché il limite è applicato solo dall'interfaccia, un evento «sconto oltre limite» va calcolato sul server al salvataggio, non fidandosi del browser.
- Margine / costi: i valori nascono in `src/pages/azienda/marketing/QuoteBuilder.tsx:2058-2071`; calcolo in `src/lib/preventivi/analisiCosti.ts:114-150`; replica SQL `private.budget_analisi_preventivo` `mig/20290507120200_preventivo_analisi_costi.sql:192`. Per un controllo server affidabile serve estendere quella funzione al documento corrente (`revisione=''`). Rischio: margine calcolato su costi incompleti (già successo, commento a `QuoteBuilder.tsx:2058`).
- Revisioni: trigger AFTER INSERT già esistente su `quote_versions` — `mig/20290507120200_preventivo_analisi_costi.sql:131-133`; edge `fn/salva-versione-preventivo/index.ts:56-90`.
- Controlli da portare sul server: `src/lib/preventivi/controlliCommerciali.ts:25-62`, `paymentTerms.ts:120`, `avvisiInserimento.ts:4-46`.
- Scadenza: `mig/20280204000000_cron_quotes_scadute.sql:18`; promemoria `fn/quote-expiry-reminder/index.ts:58-70`.
- Azioni del motore da sostituire: `fn/process-automation/index.ts:3382-3408` (preventivo) → `silvio_create_quote_draft` (`mig/20261007160000_silvio_atomic_quote_draft.sql`).

---

# 4. Sezione 9 — Contratti, firma, avvio commessa

## 4.1 Come funziona oggi

- **Per il privato il preventivo firmato è il contratto** (`mig/20281231220000_contratti_dei_preventivatori.sql:1`): `quotes.contratto_firmato` (JSON), `firma_modo` (digitale/online/carta/importato), `signed_at`. Non c'è un'entità contratto separata con un suo ciclo di stati.
- Entità contratto che esistono, ma per altri casi: `contratti_documents` (testo generato da `fn/genera-contratto-ai`, nasce `status='bozza'`, ha `approved_at`, `versione`, `order_id`; altri stati non verificati); `generale_contratti` (appalto: ribasso, anticipazione, `ritenuta_pct`, `sal_cadenza_giorni`, `sal_soglia_importo`, penali, CIG/CUP) con `generale_contratto_atti` e `generale_contratto_garanzie`; `appalto_contratti` (committenti); `contratti_subappalto`; `contratti_manutenzione` (unico con trigger nel catalogo).
- **Modelli:** clausole in `quote_clause_templates`; `modulo_contratto(p_modulo, p_progetto_id)` per i preventivatori; `subappalto_modello_contratto`.
- **Scadenziario contrattuale:** `order_installments` (`amount`, `expected_date`, `is_paid`, `paid_date`, `trigger_evento`, `trigger_numero`, `invoice_id`, `documento_fiscale_id`, `giorni_preavviso`, `importo_da_misurare`). Eventi di maturazione: accettazione preventivo, firma contratto, merce a magazzino, consegna in cantiere, inizio lavori, data posa, SAL n°, fine lavori, fattura acconto/saldo, stato commessa, data fissa (`mig/20280903190002_rate_eventi_completi.sql:7-19`). La data attesa la tiene il database (`mig/20281007180000_rate_date_da_eventi.sql`). Generatori lato server: `rate_da_modello`, `rate_da_piano_preventivo`.
- **Prerequisiti di avvio:** non esiste una tabella di prerequisiti. Esistono: la catena di attività della commessa (`order_task_template` → `tasks`) con chiusura automatica `chiudi_su_evento`, oggi limitata a `incasso_registrato` (`mig/20280903600000_sblocco_da_incasso.sql:34-49`, scatta da rata incassata, pagamento fattura, ticket saldato `:213-283`); `orders.operational_checklist` (JSON, contenuto non verificato); sopralluoghi e documenti in moduli separati, senza un legame «blocca l'avvio».
- **Data di avvio:** `orders.work_start_date`, `expected_date` (posa). Solo `expected_date` ha un evento (`commessa_data_installazione`).
- Registro eventi della commessa: `order_events` con tipi fra cui `contratto_firmato`, `preventivo_accettato`, `acconto_ricevuto`, `saldo_ricevuto`, `fattura_creata`, `fattura_inviata_sdi`, `fattura_pagata` (enum in `types.ts`). Chi lo scrive davvero: non verificato.

## 4.2 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Contratti | Generato | `contratti_documents` INSERT (AI); per il privato coincide col PDF del preventivo (`pdf_generated_at`) | no | edge `genera-contratto-ai` | — | numero, importo, date | — | Nessun evento | PNC |
| Contratti | Inviato | `fea_audit_log` `link_inviato`; `signature_requests` creata | no | — | — | firmatario, scadenza | — | Emettitore su `signature_requests` INSERT | PNC |
| Contratti | Visualizzato | `fea_audit_log` `link_aperto`; `quotes.viewed_at` | no | — | — | — | — | idem | PNC |
| Contratti | Firmato | `signature_requests.status='signed'`, `signed_at`; per `quotes` arriva come preventivo_accettato | parziale | — | — | — | — | Ordini, SAL, rendiconti, subappalto, varianti firmati: nessun evento | IP |
| Contratti | Firma rifiutata | `status='refused'`, `rifiuto_motivo`; per `quotes` → preventivo_rifiutato | parziale | — | — | motivo | — | idem | IP |
| Contratti | Firma scaduta | `expires_at`; stato `expired` scritto solo in alcuni percorsi (altrove calcolato in lettura) | no | — | — | — | query su `expires_at` | Serve un controllo a cron: lo stato non è sempre scritto | PNC |
| Contratti | Firma parziale (cointestatario) | `gruppo_firma_id`, `firmatari_richiesti`, `gruppo_completato_at` | no | — | — | firmati / richiesti | — | Dati presenti | PNC |
| Contratti | Modificato dopo l'invio | `quotes.version`, `quote_versions`; `contratti_documents.versione` | no | — | — | — | — | Manca il confronto con `documento_hash` della richiesta di firma | IP |
| Contratti | Acconto mancante / insufficiente | `order_installments` (`type='deposit'`, `is_paid`, `expected_date`); `orders.deposit_*` | no | — | — | importo, data attesa | query | Dati presenti; manca la soglia e il legame con l'avvio lavori | PNC |
| Contratti | Prerequisiti completati | catena `tasks` da `order_task_template`; chiusura automatica solo per `incasso_registrato` | no (esiste il trigger generico sulle attività completate) | — | — | — | — | Nessuna entità «prerequisito»; rilievo e documenti non collegati all'avvio | RFP |
| Contratti | Data avvio confermata / modificata | `orders.work_start_date`; `expected_date` (posa) | parziale: solo data posa | — | — | data prima / dopo | UPDATE annullato | Aggiungere `work_start_date` a `fire_order_automation`; «confermata» non esiste come dato | IP |
| Contratti | Azione: genera contratto | edge `genera-contratto-ai`; `modulo_contratto` | — | no | — | — | — | Costo AI a carico dell'azienda; chiamata da servizio non verificata | PNC |
| Contratti | Azione: richiesta acconto | `src/lib/fatturazione/richiestaIncasso.ts`, `proforma.ts` (browser) | — | no | — | — | — | Nessuna funzione server dedicata trovata | M |
| Contratti | Azione: crea bozza commessa | `crea_commessa_preventivo_atomic`, `converti_modulo_commessa_atomic`, `prepara_commessa_computo_atomic` (ufficiali, idempotenti); azione `crea_cantiere` = inserimento nudo | — | sì ma scollegata | — | — | — | L'azione non lega il preventivo, non porta righe, rate, fasi; le RPC ufficiali pretendono utente | DUP |
| Contratti | Azione: trasferisci voci al budget | dentro la conversione (`private.budget_analisi_preventivo`); `commessa_lavorazioni_dal_computo` | — | no | — | — | — | Avviene solo alla conversione, non richiamabile da sola | IP |
| Contratti | Azione: crea scadenziario | `rate_da_modello`, `rate_da_piano_preventivo`, `order_rate_sostituisci`; dentro la conversione | — | no | — | — | — | `order_rate_sostituisci` riscrive tutte le rate: rischio sui legami con fatture | PNC |
| Contratti | Azione: genera fasi da modello | `commessa_lavorazioni_dal_computo`; attività da `order_task_template` | — | no | — | — | — | Chiamata da servizio non verificata | PNC |

## 4.3 Dove agganciarsi

- Eventi di firma: scritture di `fea_audit_log` in `fn/fea-richiedi-firma/index.ts:462` (inviato), `fn/fea-documento-pubblico/index.ts:300` (aperto), `fn/fea-completa-firma/index.ts:335` (firmato), `fn/fea-rifiuta-firma/index.ts:137` (rifiutato). Un solo trigger AFTER INSERT su `fea_audit_log` copre tutti i documenti (preventivo, ordine, SAL, rendiconto, subappalto, variante). Rischio: la tabella è una catena di hash; il trigger deve solo leggere.
- Firma senza codice: `fn/quote-sign/index.ts:168-171, 315-318, 409-412`.
- Conversione: `fn/converti-preventivo-cantiere/index.ts:66-80, 163-169`; RPC `mig/20290418120000_commessa_da_computo_con_detrazioni.sql:17`; indice unico `mig/20281029270000_contratto_firmato_su_carta.sql:132-133`. Per usarla da automazione serve una variante che accetti un utente «per conto di» (il creatore del flusso, come fa già `crea_bozza_preventivo` a `process-automation/index.ts:3387-3389`). Rischio doppioni: coperto dall'indice unico, ma solo se la commessa nasce con `quote_id`; `crea_cantiere` (`:3441-3462`) non lo scrive.
- Acconto e prerequisiti: `fire_incasso_da_rata` `mig/20280903600000_sblocco_da_incasso.sql:213-234`; vocabolario `chiudi_su_evento` `:44-49` (estendibile a firma, rilievo approvato, documenti).
- Data di avvio: `fire_order_automation` — `mig/20280919300000_flusso_commessa_fasi_e_data_installazione.sql` (aggiungere `work_start_date`).

---

# 5. Sezione 10 — Acquisti, fornitori, ordini

## 5.1 Constatazioni che valgono per acquisti, DDT e magazzino

1. **«Ordine» nel motore è la commessa, non l'ordine a fornitore.** `ordine_in_ritardo` (CAT:559) → `order_overdue`, calcolato su `orders.expected_date` (SCH:439-463). `crea_bozza_ordine` (CAT:1939) inserisce in `orders` + `order_installments` (EXE:3331-3379). **Il motore non ha nessun trigger, condizione o azione su `purchase_orders`, `supplier_rfqs`, `ddt_*`, `fatture_ricevute`, `campo_acquisti`, `mezzi`** (grep `ddt|bolla|purchase_order|supplier_rfq` in CAT/EXE/SCH = 0 risultati utili).
2. **I sei trigger dell'area esistono davvero**: `scorta_minima`/`prodotto_esaurito` da `fire_stock_automation` AFTER UPDATE `warehouse_stock` (M/20270616110000:383-432); `carico_magazzino` da `fire_stock_movement_automation` (ultima def. M/20290824120000:6-47); `costo_registrato` da `fire_cost_automation` AFTER INSERT `company_costs` (M/20270616110000:201-237); `costo_in_scadenza` → `cost_due` (SCH:495); `ordine_in_ritardo` (sopra). Difetti verificati sui tre di magazzino:
   - `{{prodotto.id}}` e `{{carico.id}}` dichiarate in CAT:902,921,933 **non si popolano** (EXE:1932 `entityPrefix` non conosce `stock`; EXE:1966 esclude il ripiego per le chiavi `.id`); le altre sì, per ripiego sull'ultimo segmento (EXE:1958-1968).
   - Condizioni con prefisso `prodotto.`/`carico.` → errore «Tipo di record non supportato» (CTX:136); funzionano solo `stock.`, `warehouse.`, `stock_movement.`. Dal trigger `carico_magazzino` l'articolo non è raggiungibile (CTX:167 segue `warehouse_id` = deposito).
   - `carico_magazzino` scatta anche per: carico a destinazione di un trasferimento (TX:735-737), rettifica inventario positiva (TX:838), «Divisione tra le fasi», giacenza iniziale di scheda nuova: `warehouse_movements.movement_type` ammette solo `carico`/`scarico` (M/20260213154656:30-44). Esclusi solo i rientri (`rientro_commessa`).
   - `scorta_minima` usa `quantity`; l'avviso parallelo `silvio_alerts.low_stock` usa `quantity_available` (M/20260504300000:272-294): con merce prenotata le due soglie divergono.
   - Vincolo `automation_enrollments_entity_type_check`: l'ultima ridefinizione completa per ordine di file (M/20280902140000:11-16) non contiene `stock_movement`; il commento in M/20290824120000:2-3 dice che in produzione c'è. NV.
   - `costo_registrato` scatta su **ogni** INSERT in `company_costs`: anche occorrenze ricorrenti generate (SCH:1120-1175), costi nati da `contabilizza_fattura_ricevuta`, da `campo_acquisto_verifica`, da ricezione ODA (`trg_po_costo_da_ricezione`). Il payload ha `fornitore` = `supplier_id` (uuid, non il nome: CAT:647 lo etichetta «Fornitore» stringa) e non ha `order_id`.
3. **Esiste già un secondo motore di segnalazioni, fuori dall'editor, che copre buona parte dell'elenco**: `private.operazioni_eccezioni` (ECC:4-18) con tre tipi — `ddt` («Completa i DDT della fattura N»), `pagamento` («Verifica la fattura N prima del pagamento», con `problemi[]` tipizzati `ordine|divisa|rettifica|righe|articolo|prezzo|quantita`), `cantiere` («Materiale a rischio per la commessa X»: materiale che serve entro `data_fabbisogno`/inizio fase, non coperto da ordini con consegna in tempo, RISCHIO:6-89). Alimentato da trigger su `order_items`, `purchase_order_items`, `order_work_phases`, `purchase_orders` (RISCHIO:137-149) e `fatture_ricevute`, coda `private.operazioni_coda`, cron `operazioni-eccezioni` ogni minuto (ECC:546), notifica al responsabile, UI `src/components/operazioni/EccezioniOperative.tsx`. **È il punto unico più economico da collegare al motore** (`private.operazioni_eccezione_salva` ECC:324-349 / `_chiudi` ECC:351): un solo emettitore dà «materiale a rischio», «quantità/prezzo fattura non corrispondenti», «DDT mancanti».
4. **Il filone «senza AI» dichiarato nei tre documenti esiste su main** (verificata l'esistenza, non rieseguiti i test): `shared/acquisti/{normalizza,riconciliazione,anagrafiche,riferimentiFattura,catena,righe,traccia}.ts` (+ `destinazioneBolla.ts`, `prezziListino.ts` non citati nel doc), `shared/subappalti/controlloFattura.ts`, `shared/bollette/lettura.ts`; `F/_shared/{collegamentoAutomatico,catenaFatturaServer,riconciliazioneRegole}.ts`; `F/subappalti-collega-fatture`, `F/bollette-riconosci` con cron `7,22,37,52` e `11,26,41,56` (M/20290415230000:15,33); tutte le 22 migrazioni citate (20290404210000…20290712100100, 20290415130000…230000) presenti; `registroAutomatismi.ts` con 6 righe (`registrazione-fatture-ricevute`, `collegamento-documenti`, `fornitori-dalle-fatture`, `subappalti-fattura-contratto-sal`, `incassi-giroconti-banca`, `bollette-utenze`); `VerificaCollegamentiDialog.tsx`, `MisuraAutomazioni.tsx`, `lib/orders/odaContabilita.ts`. Confermato anche il «non fatto» dichiarato: **nessun `cron.schedule` per `fatture_registra_automatiche_giro`** (unico file che la nomina: M/20290712100000). Scostamento dal doc: le tolleranze «da decidere» (§6.1) hanno già le colonne `company_governance_settings.acquisti_prezzo_toll_cent/_perc`, `acquisti_quantita_toll_perc` (T:32369); chi le legge è NV.
5. **I due filoni non si parlano**: la traccia `acquisti_collegamenti` (stati `proposto→collegato→verificato→approvato_pagamento→pagato`, `rifiutato`, `annullato`; storia da trigger M/20290404210000:88-102) non emette nulla verso `automation_trigger_events`, e il motore non sa leggere né scrivere collegamenti.
6. **Nessuna azione di scrittura dell'area è richiamabile dal service role con le procedure ufficiali.** Tutte le RPC di movimentazione v2/v3 passano da `warehouse_access_v2` (`auth.uid()` nullo → 42501, TX:38-45) e `warehouse_claim_v2` (`actor_id` NOT NULL, TX:65-77); `warehouse_movements.performed_by` è NOT NULL; `ddt_conferma_consegna`, `ddt_documento_registra`, `rdo_aggiudica` (security invoker, M/20290103100000:567), `acquisti_richiedi_offerta`, `arrivo_registra`, `arrivo_riordina` (`get_my_company_id()`, M/20290104100000:512) richiedono l'utente. Eccezioni: `acquisti_collega_ddt`, `conferma_carico_ddt` (con `p_utente`), `campo_acquisto_registra_whatsapp`, `ddt_documento_prendi`, `_materiali_riconciliazione_righe`, `get_low_stock_alerts`, `magazzino_quadratura`, `magazzino_rincari_avvisa`. Precedenti lato server: token dell'utente (`F/platform-mcp/aziendaTools.ts:76-84`) oppure scrittura diretta non atomica (`F/_shared/silvioTools.ts:6187-6288`).
7. **Non esiste l'oggetto «richiesta d'acquisto» con approvazione.** Le forme reali sono: (a) segnalazione dal campo = `tickets` con `category='materiale_mancante'`, `merce_stato='da_ordinare'`, `serve_entro` (`src/pages/campo/CampoTicketNuovo.tsx:103-105`; WhatsApp `F/whatsapp-ai-processor/tools/operaio/crea_segnalazione.ts:134-151`); (b) fabbisogno di commessa = `order_items natura_riga='materiale'` con `data_fabbisogno` (pagina `FabbisognoMateriali.tsx`, RPC `acquisti_materiali_da_ordinare`); (c) lista libera `acquisti_a_mano` (stato `da_ordinare|ordinato|in_arrivo|in_magazzino`, priorità `alta|media|bassa`, `entro_il`; M/20281029305000:46-49); (d) merce già presa in negozio `campo_acquisti` (`da_verificare|registrato|rifiutato|annullato`); (e) proposte di Silvio `proposed_purchase_orders`. Nessuna ha stati «approvata/respinta» d'acquisto, soglia di budget o centro di costo obbligatorio. L'unico blocco «prima di comprare» è tecnico: `materiali_motivo_blocco_acquisto` (fase non validata dal tecnico; M/20281222180000:100-120, impostazione `validazione_obbligatoria`).

## 5.2 Matrice — richieste d'acquisto

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Richieste | Generata da commessa (fabbisogno) | dati presenti: `order_items` materiale + `_materiali_riconciliazione_righe(company, order)` (M/20281222200000:32-112: previsto/ordinato/ricevuto/residuo/`data_serve`/`ordina_entro`/stato). Cron `materiali-promemoria-acquisti` 06:30: una notifica aggregata al giorno (:216-266) | nessuno | nessuna | — | disponibili: materiale, commessa, fase, residuo, serve, ordina_entro, fornitore proposto | `acquistiMaterialiDaOrdinare.test.ts`, `riconciliazioneMateriali.test.ts`, `fabbisognoMateriali.test.ts` | manca l'evento per riga («materiale da ordinare entro il …»); emettitore a tempo in SCH chiamando `_materiali_riconciliazione_righe` (grant solo service_role) | presente ma non collegato |
| Richieste | Generata dal campo («manca materiale») | INSERT `tickets` con `category='materiale_mancante'`, `merce_stato='da_ordinare'`, `serve_entro`; push all'ufficio (crea_segnalazione.ts:210-215) | `ticket_creato` esiste e porta `category` nel payload (M/20270616110000:336-347) | `crea_task`, notifiche | filtro su `category` possibile | `subject, priority, category, assigned_to, status`; **mancano** `serve_entro`, `order_id`, `merce_stato` nel payload (ma l'entità ticket viene ricaricata: NV che il lettore le esponga) | — | funziona già come trigger generico; manca un trigger dedicato «richiesta materiale dal campo» con `serve_entro` e commessa; `merce_stato` cambia senza evento | implementato parzialmente |
| Richieste | Oltre budget | **assenti** come regola. Esistono i pezzi: costo previsto (`order_work_phase_voci.costo_materiali`, T:92070), costi reali per fase (`costi_fase_ddt_diretto`, solo utente con `can_view_costs`), notifica `margine_commessa` sotto soglia (M/20281019360000:305, `company_governance_settings.marginalita_*`) | nessuno | — | — | — | `materialCostVariance.test.ts`, `odaImpattoCommessa.test.tsx` | non esiste un «budget materiali di commessa» con residuo calcolato lato server richiamabile dal service role; serve una funzione `budget_residuo_materiali(order, fase)` prima di qualunque trigger | richiede funzionalità preliminare |
| Richieste | Urgente | parziali: `tickets.priority/priorita`, `tickets.serve_entro`; `acquisti_a_mano.priorita`, `entro_il`; `order_items.data_fabbisogno`; eccezione `cantiere` «Materiale a rischio» quando oggi ≥ serve − lead time (RISCHIO:68-76) | nessuno dedicato (`ticket_creato` + condizione su priority) | — | — | serve, lead, residuo, mancante, ordini | `operationalMaterialCoverage.test.ts` | collegare `operazioni_eccezione_salva` tipo `cantiere` al motore | presente ma non collegato |
| Richieste | Duplicata | parziali: `acquisti_richiedi_offerta` rifiuta materiali già in RDO aperta/aggiudicata (M/20290103100000:455-475); `warehouse_reorder_v3` salta articoli già in ordine aperto (TX:913-915); `campo_acquisti` doppione entro 120 gg (`bolla_controllo_campo`, M/20290104120000:68). Per i ticket «manca materiale» e `acquisti_a_mano`: assente | nessuno | — | — | — | `planimetriaMaterialiDuplicati.test.tsx` | i doppioni sono **rifiuti** (eccezioni), non lasciano traccia: nessun evento possibile senza registro | mancante |
| Richieste | Senza centro di costo | assenti: non esiste un campo «centro di costo» sulle richieste; l'equivalente sono conto/categoria del costo (`fornitori_conti_costo`) valutati solo alla registrazione fattura (`fattura_registrazione_valuta`) | — | — | — | — | — | il concetto non c'è nel modello | non applicabile |
| Richieste | Senza cantiere | presenti: `tickets.order_id IS NULL`, `acquisti_a_mano` non ha commessa (per disegno: `warehouse_id`), `purchase_orders.order_id IS NULL` (legittimo: magazzino/spese generali), `campo_acquisti.order_id` | nessuno | — | condizione possibile su ticket | — | — | un ODA senza commessa è normale: utile solo per i ticket dal campo | presente ma non collegato |
| Richieste | Approvata / Respinta | **assenti** per gli acquisti. Stati vicini: `campo_acquisti.stato` `registrato/rifiutato` con notifica all'operaio (`campo_acquisto_verifica`, M/20281019060000:39-111); `prelievi_campo` `consegnato/rifiutato`; validazione tecnica della fase | — | — | — | — | `campoAcquisti.test.ts`, `acquistiCampoCard.test.tsx` | non esiste un flusso approvativo dell'acquisto (soglia, approvatore, esito); il motore ha un meccanismo di approvazioni proprio (`operationsAutomationPolicy`) ma non sa leggere né un ODA né un articolo | richiede funzionalità preliminare |
| Richieste | In attesa oltre soglia | parziali: ticket → `ticket_senza_risposta` (SCH:713) già trigger generico; `campo_acquisti.stato='da_verificare'` con `created_at`; `acquisti_a_mano.stato='da_ordinare'` + `entro_il` | `ticket_senza_risposta` (generico) | — | — | — | — | manca il caso «merce da verificare da N giorni» e «da ordinare oltre `entro_il`»: emettitore a tempo in SCH con `emitEventOnce` (SCH:79-91) | implementato parzialmente |

## 5.3 Matrice — fornitori

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Fornitori | Nuovo fornitore | INSERT `suppliers` (browser, oppure trigger `acquisti_fornitore_automatico_da_fattura` se l'interruttore è acceso: `suppliers.creato_dalla_fattura_id`); `log_suppliers_activity` (M/20260217204809:183) | nessuno | — | — | disponibili: name, vat_number, tipo, creato_dalla_fattura_id | `acquistiFornitoriAutomaticiSql.test.ts`, `fornitoriDalleFatture.test.tsx` | emettitore AFTER INSERT su `suppliers`; attenzione al lotto storico (1.198 creati in un colpo: `acquisti_fornitori_automatici_lotto`) → escludere i lotti o si generano migliaia di eventi | presente ma non collegato |
| Fornitori | Senza documentazione | parziali: `durc_documents.target_type='supplier'` (M/20260506091600:15) e `subappaltatori_documenti` (per il fornitore-subappaltatore via `suppliers.subappaltatore_id`); `supplier_contract_documents`. Non esiste l'elenco dei documenti **richiesti** a un fornitore semplice | nessuno | — | — | — | — | senza «documenti obbligatori per tipo fornitore» l'assenza non è calcolabile; per i subappaltatori esiste `silvio_tool_lista_subappaltatori_compliance` (M/20260506093300:168) | richiede funzionalità preliminare |
| Fornitori | Documentazione scaduta | presenti: `durc_documents.data_scadenza`, `status`, colonne `alert_30d/15d/7d/expired_sent_at`; `subappaltatori_documenti.scadenza`, `alert_*`; `silvio_tool_lista_scadenze_durc`, `silvio_tool_lista_documenti_in_scadenza`. Chi valorizza gli `alert_*_sent_at`: NV (`F/check-due-dates:135-164` avvisa solo sul DURC **dell'azienda**; `F/hr-check-scadenze` e `ai-proactive-proposals-daily` citano durc: non letti) | nessuno (`documento_hr_in_scadenza` è solo HR; `contratto_in_scadenza` SCH:740 è altro: NV su quale tabella) | — | — | target, scadenza, esito, enti_irregolari | — | emettitore a tempo in SCH su `durc_documents`/`subappaltatori_documenti` con dedup sulle colonne `alert_*` già esistenti | presente ma non collegato |
| Fornitori | Condizioni modificate | parziali: `suppliers.termini_giorni/termini_fine_mese/payment_method/sconto_percentuale/credit_limit/iban` senza storico (solo `log_suppliers_activity`, corpo NV); `fornitori_iban_storico` (IBAN nuovi visti in fattura, `confermato`); `supplier_contracts` (starts_on/ends_on/notice_days/automatic_renewal); `listino_fornitore_voci` con trigger di revisione → `listini_fornitore.revisione_voci` | nessuno | — | — | — | `fornitoriReferentiCondizioni.test.ts`, `accordoFornitorePagamento.test.ts` | due segnali forti già scritti: **IBAN nuovo non confermato** (frode tipica, citata nel doc acquisti §5) e scadenza/rinnovo `supplier_contracts`; emettitori AFTER INSERT su `fornitori_iban_storico` e a tempo su `supplier_contracts.ends_on − notice_days` | presente ma non collegato |
| Fornitori | Aumento prezzi | presenti: `warehouse_rincari` (movement_id unico, `scostamento_perc`, `spesa_in_piu`; trigger `magazzino_annota_rincaro` M/20281203100000:209-277), soglie `company_governance_settings.rincaro_*`; avviso mensile `magazzino_rincari_avvisa` → `silvio_alerts`; lato fattura `problemi[tipo=prezzo]` nelle eccezioni `pagamento`; lato listino `revisione_voci` | nessuno | — | — | prezzo_pagato, medio_prima, scostamento_perc, spesa_in_piu, fornitore via movimento | `magazzinoAndamentoPrezzo.test.tsx`, `supabase/tests/magazzino_rincari_verifica.sql` | emettitore AFTER INSERT su `warehouse_rincari` (idempotente per `movement_id`); solo aumenti e solo su merce passata dal magazzino | presente ma non collegato |
| Fornitori | Consegne spesso in ritardo | parziali: `purchase_orders.expected_delivery_date` vs `actual_delivery_date`, `purchase_order_items.received_date`, `ddt_ricezione.data_ricezione`; `suppliers.rating`, `lead_time_days`; vista `supplier_procurement_report` (T:153652) ha solo conteggi/importi/aperto, **non la puntualità** | nessuno | — | — | — | — | manca il calcolo (tasso di ritardo per fornitore su N ordini); `actual_delivery_date` è scritta dal browser solo nel ramo «senza righe» (`usePurchaseOrders.ts:199`): affidabilità del dato NV | richiede funzionalità preliminare |
| Fornitori | Contestazioni aperte | parziali: `arrivi_posizione` con `esito IN ('danneggiata','sbagliata','mancante')` e `stato='aperto'`, `reclamo_inviato_il` (M/20290104100000:27-29); `ddt_ricezione.stato='non_conforme'`, `has_damages`, `non_conformita`; `verification_discrepancies.resolution_status='open'`; `silvio_tool_resolve_complaint` (NV a cosa si riferisce) | nessuno | — | — | — | `arrivoPosizioni.test.ts`, `arrivoPosizioniPanel.test.tsx` | non esiste un'entità unica «contestazione fornitore»; il conteggio per fornitore va calcolato su `arrivi_posizione` (solo forniture per posizione/su misura) | implementato parzialmente |
| Fornitori | Esposizione oltre soglia | parziali: `suppliers.credit_limit` («Plafond», solo mostrato: `OdaFornitoreCard.tsx:67`, `SchedaFornitore.tsx:243`); aperto per fornitore in `supplier_procurement_report.open_due_amount`, `cg_debiti_fornitori_aperti` (RPC), `rate_fornitori` | nessuno | — | — | — | `fattureDebitiFornitore.test.tsx`, `estrattoContoFornitore.test.ts` | nessun confronto plafond ↔ esposizione (debito aperto + ordinato non fatturato); servono una funzione server e la scelta di cosa conta come esposizione | richiede funzionalità preliminare |
| Fornitori | Pagamento imminente | presenti: `rate_fornitori.scadenza/stato`, `company_costs.due_date/giorni_preavviso/trigger_evento` (M/20280903200001:23-27), cron `uscite-preavviso-daily`; `cost_due` nel motore | `costo_in_scadenza` | — | — | — | `forecastRateFornitori.test.ts`, `rateStatoDalleProve.test.ts` | il trigger guarda il costo, non la rata; con fatture a più rate scatta solo sulla data del costo | implementato parzialmente |

## 5.4 Matrice — ordini a fornitore e richieste d'offerta

Stati ODA: `bozza, inviato, confermato, parziale, ricevuto, annullato` (`src/lib/odaStatus.ts:10-17`); origine `email|telefono|portale|documento|negozio` (`src/lib/odaOrigine.ts:18`). Cambio stato: UPDATE dal browser (`usePurchaseOrders.ts:180-200`, `PurchaseOrderDetail.tsx:1068`), `parziale/ricevuto` da `ddt_conferma_consegna` (M/20290801083000:325-326) / `oda_registra_arrivo`; `trg_ddt_ricezione_muove_oda`. Registro: `procurement_document_events` (revisioni ed email di ODA e RDO, trigger `procurement_revision_capture`, M/20281216133000:66-72). Stati RDO: `bozza, inviata, in_valutazione, aggiudicata, chiusa, annullata`; riga fornitore `da_inviare, inviata, risposta, rifiutata, scaduta` (`src/lib/rdoStatus.ts`).

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| ODA | Senza conferma | presenti: `status='inviato'` + `sent_at`, `conferma_sollecitata_il`, `controlli_documento_fornitore(tipo='conferma')`; cron `oda-promemoria-conferma` 06:40 (M/20290103200000:284-322) notifica chi ha `can_manage_purchasing` — **solo per ordini con righe su misura** (`misure_fonte is not null`) | nessuno | — | — | oda_number, fornitore, giorni, link | `odaConfermaOriginale.test.tsx`, `confrontoDocumentoFornitore.test.ts` | per gli ordini non su misura nessun sollecito; emettitore a tempo in SCH generalizzando la stessa query (senza il filtro `misure_fonte`) | implementato parzialmente (fuori dal motore) |
| ODA | Prezzo diverso dal preventivo fornitore | presenti: `controlli_documento_fornitore.righe[].esito` verde/giallo/rosso su offerta/conferma ↔ ODA (`F/verify-purchase-order/controlloDocumento.ts:294`); `verification_discrepancies.discrepancy_type='price_mismatch'`; `supplier_rfq_quotes.prezzo_unitario` ↔ `purchase_order_items.unit_price`, `price_pending` | nessuno | — | — | esito per riga, chiesto/letto | `confrontoDocumentoFornitore.test.ts`, `controlliOrdineAcquisto.test.ts` | il confronto nasce solo quando una persona carica il documento (o da `aggancia_email_a_oda`, trigger su `email_inbox`, M/20290103200000:216-220: corpo NV); evento possibile dopo `stato='letto'` | presente ma non collegato |
| ODA | Quantità diversa dalla richiesta | presenti: `_materiali_riconciliazione_righe` (ordinato vs previsto, `eccedenza`), stessi controlli documento fornitore (`quantity_mismatch`) | nessuno | — | — | previsto, ordinato, residuo, eccedenza | `riconciliazioneMateriali.test.ts`, `pianoAcquistiComputo.test.ts` | evento su eccedenza/residuo al passaggio dell'ODA a `inviato` | presente ma non collegato |
| ODA | Consegna incompatibile col cronoprogramma | **presenti e già calcolati**: eccezione `cantiere` «Materiale a rischio» (RISCHIO:6-89): confronta `expected_delivery_date` di ogni ODA con `data_fabbisogno`/`order_work_phases.start_date`, lead time fornitore, quantità destinate alla commessa; si riapre da sé al cambio data/stato (trigger RISCHIO:137-149) | nessuno (`purchase-overdue`/`materials-insufficient` sono `missing` in `operationsCatalog.ts:67-69`) | — | — | materiale, fase, commessa, serve, residuo, mancante, ordini[{numero, fornitore, consegna, residuo}] | `operationalMaterialCoverage.test.ts`, `ritardoCronoprogramma.test.ts` (attinenza NV) | emettere verso il motore dentro `private.operazioni_eccezione_salva` (ECC:324) solo all'apertura o al cambio d'impronta | presente ma non collegato |
| ODA | Materiale non disponibile | presenti solo in RDO: `supplier_rfq_quotes.disponibile=false`, `supplier_rfq_suppliers.disponibilita_note`, stato `rifiutata`. Su ODA confermato: assente (solo testo nella conferma letta) | nessuno | — | — | — | `rdoCondizioniOfferta.test.tsx` | — | implementato parzialmente |
| ODA | Consegna parziale | presenti: `purchase_orders.status='parziale'`, `purchase_order_items.quantity_received < quantity`, `ddt_consegne`, `email_ddt_carico.scostamenti_totali`; il confronto bolla↔ordine è calcolato **nel client** e non salvato (`src/lib/ddt/controlloOrdini.ts:14-103`) | nessuno (`delivery-partial` è `missing`, `operationsCatalog.ts:68`) | — | — | residuo per riga | `ddtControlloOrdini.test.ts`, `ddtConsegnaResiduoAttesoSql.test.ts` | emettitore AFTER UPDATE OF status su `purchase_orders` (→ `parziale`) o AFTER INSERT su `ddt_operazioni_consegna` (una volta per conferma, chiave `p_id`) | presente ma non collegato |
| ODA | Materiale danneggiato | presenti: `arrivi_posizione.esito='danneggiata'` + foto; `ddt_ricezione.has_damages/stato='non_conforme'` (UPDATE dal client, `DDTRicezioneDetail.tsx:316-346`); `goods_receipts.quality_check_status='damaged'` (non carica la giacenza, TX:1610) | nessuno | — | — | posizione, quantità, nota, foto | `arrivoPosizioni.test.ts`, `magazzinoRicezioneEsito.test.tsx` | tre posti diversi; `non_conforme` non passa da RPC | presente ma non collegato |
| ODA | Quantità eccedente / mancante | presenti: `arrivi_posizione.esito IN ('mancante','sbagliata')`; eccedenza bloccata in `ddt_conferma_consegna` salvo `accetta_eccedenza` (M/20290801083000:278); `problemi[tipo=quantita]` sulla fattura; `ddt_discordanze` (lettura, non in `types.ts`: NV in produzione) | nessuno | — | — | fatturata/ricevuta/mancante, ddt_id, ordine_id | `ddtQuantitaPerUnita.test.ts`, `discordanzeBolla.test.tsx` | idem; il blocco dell'eccedenza è un'eccezione senza traccia | presente ma non collegato |
| ODA | Ordine annullato | **già gestito**: trigger `purchase_order_annullato_avvisa` AFTER UPDATE OF status (M/20281222250000:18-65) notifica chi compra quando l'ODA copriva righe di commessa; `arrivo_riordino_annullato`, `materiali_prezzo_ordine_annullato` | nessuno | — | — | oda_number, commessa, link materiali | `odaAnnullaSenzaArrivi.test.ts` | emettere lo stesso evento accanto alla notifica | presente ma non collegato |
| ODA | Ordine (fornitore) in ritardo | presenti: `expected_delivery_date < oggi` con stato `inviato/confermato/parziale`; `magazzino_riepilogo` «righe in ritardo», `magazzino_in_arrivo`; eccezione `cantiere` (flag `in_ritardo`, RISCHIO:62) solo per materiali di commessa | **nessuno** (`ordine_in_ritardo` è la commessa) | — | — | — | `magazzinoVisteEAcquisti.test.ts` | nuovo caso in SCH su `purchase_orders` (modello SCH:439-463); `expected_delivery_date` spesso vuota: NV | mancante (nel motore), dati presenti |
| RDO | Offerta ricevuta / scaduta / confronto | presenti: `supplier_rfq_suppliers.status`, `risposta_at`, `totale_offerto`, `giorni_consegna`, `validita_offerta`, `aggancio_da_confermare`; `supplier_rfqs.scadenza_offerte`; lettura offerte `F/rdo-ai-estrai-offerta`; registro `procurement_document_events`. Chi porta a `scaduta`: nessuno scrittore trovato nelle migrazioni (grep `'scaduta'` su rfq = 0) → NV | nessuno | — | — | — | `rdoRigaFornitore.test.ts`, `sintesiRdo.test.tsx`, `commercialRdoEmailTrigger.test.ts` (contenuto NV) | emettitori: AFTER UPDATE OF status su `supplier_rfq_suppliers`; a tempo su `scadenza_offerte` | presente ma non collegato |

## 5.5 Matrice — azioni candidate (acquisti, DDT, magazzino)

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Azioni | Genera richiesta d'acquisto | nessuna procedura: non esiste l'entità (§0.7). Equivalenti: INSERT `acquisti_a_mano` (browser), ticket `materiale_mancante` | — | nessuna (oggi solo `crea_task`) | — | — | `acquistiAManoHook.test.tsx` | definire prima l'oggetto; nel frattempo l'azione sensata è un'attività | richiede funzionalità preliminare |
| Azioni | Genera bozza ODA | procedure ufficiali: `warehouse_reorder_v3` (TX:887: bozza `origine='portale'`, salta gli articoli già in ordine, idempotente) — solo utente con `can_edit_warehouse`+`can_manage_purchasing`; creazione ODA da materiali di commessa `createMaterialPurchaseOrder` (browser; RPC sottostante NV, test `odaMaterialiAtomicaSql.test.ts`); Silvio: `silvio_tool_crea_proposta_ordine_fornitore` → `proposed_purchase_orders` (firma con `p_user_id`: NV) | — | nessuna (`crea_bozza_ordine` crea una commessa) | — | — | `warehouseRiassortimento.test.ts`, `createMaterialPurchaseOrder.test.ts`, `numerazioneOda.test.ts` | serve variante «di sistema» con attore esplicito (autore del flusso, come EXE:1971-1975) che passi da numerazione (`trg_auto_oda_number`), blocchi (`purchase_order_items_materiale_validato`, `solo_materiali_acquistabili`) e idempotenza. Rischio doppioni se si scrive diretto | richiede funzionalità preliminare |
| Azioni | Richiedi preventivo a fornitori | `acquisti_richiedi_offerta(p_items, p_titolo, p_fornitori, p_scadenza)` (M/20290103100000:432, definer, lock sulle righe, rifiuta doppioni); invio email dal browser (`src/lib/rdoEmail.ts`); `assistenza_crea_rdo` (invoker, con UUID d'operazione) | — | nessuna | — | — | `rdoEmailDiretta.test.tsx`, `rdoAssistenza.test.tsx` | passa da `acquisti_materiali_controllati` (controllo accesso con utente: corpo NV) → dal service role NV; l'invio al fornitore è un messaggio esterno: va dietro approvazione | richiede funzionalità preliminare |
| Azioni | Richiedi approvazione acquisto | assente (nessun flusso approvativo d'acquisto) | — | nessuna | — | — | — | il motore ha approvazioni proprie ma non legge ODA/articoli (`operationsCatalog.ts:64`) | richiede funzionalità preliminare |
| Azioni | Confronta offerte | calcolo nel browser sulla scheda RDO (`SupplierRfqDetail.tsx`, `sintesiRdo`); aggiudicazione `rdo_aggiudica` (invoker, crea l'ODA; M/20290103100000:567) | — | nessuna | — | — | `sintesiRdo.test.tsx`, `rdoRigaFornitore.test.ts` | il confronto non è una funzione server; l'aggiudicazione deve restare umana | richiede funzionalità preliminare |
| Azioni | Aggiorna data consegna | UPDATE diretto `purchase_orders.expected_delivery_date` dal browser (nessuna RPC); il cambio riaccoda da sé il ricalcolo «materiale a rischio» (trigger `operazioni_ordine_evento`, RISCHIO:147-149) e passa da `a_po_campi_protetti` (corpo NV) | — | nessuna | — | — | — | un UPDATE del service role funzionerebbe tecnicamente (trigger compresi) ma senza registro di chi/perché: `procurement_revision_capture` registra la revisione (attore nullo) | implementato parzialmente (solo browser) |
| Azioni | Crea contestazione / reso / sostituzione | `arrivo_registra` (esiti per posizione), `arrivo_riordina(p_esiti, p_gratis)` (sostituzione: nuova riga d'ordine, M/20290104100000:512), `reclamo_inviato_il`; DDT di reso a fornitore: NV | — | nessuna | — | — | `arrivoPosizioni.test.ts`, `proposteArrivoOda.test.ts` | solo utente (`get_my_company_id()`); copre le forniture per posizione, non la merce sfusa | implementato parzialmente (solo utente) |
| Azioni | Prenota / rilascia materiale | `warehouse_reserve_v2(p_order_item_id, p_quantity, p_request_id)` (TX:1941); rilascio = quantità 0; rilascio automatico all'uscita e a `installato` | — | nessuna | — | — | `magazzinoPrenotazione.test.tsx` | NO dal service role (permessi + `actor_id`); l'UPDATE diretto di `order_items` è protetto dal trigger di guardia ma salta permessi, tetto e idempotenza | richiede funzionalità preliminare |
| Azioni | Richiesta di trasferimento | assente: gli stati `bozza/confermato/in_transito` esistono nel CHECK (M/20260802000003:11-18) ma nessun codice li usa; `warehouse_transfer_v3` esegue subito | — | nessuna | — | — | — | costruire la richiesta (bozza) e tenere l'esecuzione dietro conferma | mancante |
| Azioni | Proposta di riordino | lettura dal service role: `get_low_stock_alerts(company)` (M/20290615100100:19-35); con utente: `warehouse_reorder_preview_v3` (deficit, in arrivo, quantità suggerita); precedente: `silvio_alerts.low_stock` con azione proposta | — | nessuna | — | articolo, deficit, fornitore | `warehouseRiassortimento.test.ts`, `bestInfissiRiordinoDatabase.test.ts` | la proposta (lettura) è fattibile subito; la bozza ODA no (vedi sopra) | implementato parzialmente |
| Azioni | Attività di inventario | assente come funzione: il conteggio materiali è per articolo con snapshot (`warehouse_inventory_count_v3`); l'inventario mezzi si apre con insert dal browser (`useMezzi.ts:1489`) | — | `crea_task` generico | — | — | — | oggi si può solo creare un'attività normale | mancante |
| Azioni | Assegna materiale a commessa | `warehouse_register_uscita_v2` (TX:195, poi `create_ddt_from_uscita` TX:1239: uscita a due fasi), `materiali_scarica_magazzino` (M/20290116220000:43), `warehouse_movimento_rapido`, `campo_magazzino_preleva` (operaio, con approvazione `prelievo_campo_approva/rifiuta`) | — | nessuna | — | — | `warehouseUsciteDdt.test.tsx`, `materialiScaricoMagazzino.test.tsx`, `campoMagazzinoSql.test.ts` | tutte solo utente; muove merce e costo di commessa: da tenere dietro conferma umana | richiede funzionalità preliminare |
| Azioni | Checklist carico / restituzione | assente (nessuna tabella di checklist per attrezzature; `mezzi_verbali_tecnici`, `mezzi_giornate` sono altro) | — | nessuna | — | — | — | da costruire | mancante |
| Azioni | Collega documenti (fattura↔bolla↔ordine↔commessa) | **procedura ufficiale pronta per i processi**: `acquisti_collegamento_registra(…)` (M/20290404220000; applica da sé l'interruttore `collegamento_automatico`, idempotente, autore = `acquisti.processo`), `acquisti_collega_ddt` (M/20290404250000:10) | — | nessuna | — | — | `acquistiCollegamentiSql.test.ts` | unica scrittura dell'area già pensata per il service role: candidata naturale ad azione del motore | presente ma non collegato |

## 5.6 Dove agganciarsi

- **Punto unico consigliato**: `private.operazioni_eccezione_salva` ECC:324-349 e `private.operazioni_eccezione_chiudi` ECC:351 → evento all'apertura (o al cambio d'impronta) e alla chiusura. Copre «materiale a rischio / consegna incompatibile / ordine fornitore in ritardo su materiale di commessa» (tipo `cantiere`, calcolo in RISCHIO:6-89, trigger RISCHIO:137-149) e «fattura con quantità/prezzo/ordine che non tornano» (tipo `pagamento`), «DDT mancanti» (tipo `ddt`). Rischio: l'eccezione si riscrive a ogni ricalcolo (cron ogni minuto): senza dedup sull'impronta si inonda la coda.
- **ODA**: nuovo emettitore AFTER UPDATE OF status su `purchase_orders` accanto a `purchase_order_annullato_avvisa` (M/20281222250000:62-65) per `inviato/confermato/parziale/ricevuto/annullato`; i cambi arrivano dal browser (`src/hooks/usePurchaseOrders.ts:180-200`), da `ddt_conferma_consegna` (M/20290801083000:325-326) e da `oda_registra_arrivo` (M/20280911000006:25). Dati: `oda_number, supplier_id, order_id, expected_delivery_date, total, origine`.
- **ODA senza conferma / in ritardo**: caso nuovo in SCH sul modello SCH:439-463, con la query di `oda_promemoria_conferma` (M/20290103200000:284-316) e `emitEventOnce` (SCH:79-91). Rischio: doppione con la notifica delle 06:40 → spegnere il promemoria quando il flusso è attivo, o non duplicare.
- **Fabbisogno / da ordinare entro**: SCH + `_materiali_riconciliazione_righe(company, order)` (M/20281222200000:32-112, grant solo service_role). Rischio: funzione pesante (tutte le righe materiali dell'azienda) e doppione col promemoria `materiali_promemoria_acquisti` (:216-266).
- **Richiesta dal campo**: `fire_ticket_automation` (M/20270616110000:324-373): aggiungere `serve_entro`, `order_id`, `merce_stato`, `fonte` al payload ed emettere anche su `merce_stato` cambiato. Scritture: `src/pages/campo/CampoTicketNuovo.tsx:103-105`, `F/whatsapp-ai-processor/tools/operaio/crea_segnalazione.ts:134-151`.
- **Merce presa in negozio**: `campo_acquisto_registra` (M/20281004220000:220), `_whatsapp` (M/20281018120000:212), `campo_acquisto_verifica` (M/20281019060000:39, 60, 88, 107): le notifiche esistono negli stessi punti.
- **RDO**: AFTER UPDATE OF status su `supplier_rfq_suppliers` e `supplier_rfqs`; registro già scritto `procurement_document_events` (M/20281216133000:19,66-72).
- **Fornitori**: AFTER INSERT su `suppliers` (escludendo i lotti); AFTER INSERT su `fornitori_iban_storico` (IBAN nuovo non confermato); SCH su `durc_documents`/`subappaltatori_documenti` (dedup con `alert_*_sent_at`) e su `supplier_contracts.ends_on`; AFTER INSERT su `warehouse_rincari` (M/20281203100000:209-277).
- **Collegamenti senza AI**: AFTER INSERT OR UPDATE su `acquisti_collegamenti` (trigger storia M/20290404210000:101) per «proposta da confermare», «collegato da solo», «rifiutato»; come azione: `acquisti_collegamento_registra`. Misure già pronte: `acquisti_da_fare`, `acquisti_misura`, `acquisti_quadratura_ingresso` (M/20290711200000: buchi di numerazione, fatture non registrabili) — nessuna è collegata al motore.
- **Registrazione automatica fatture**: `fatture_registra_automatiche_giro` esiste, **cron non creato** (M/20290712100000:518-519): è un automatismo pronto e spento per decisione, non un gap del motore.

---

# 6. Sezione 11 — DDT, OCR, lettura documenti

## 6.1 Matrice

Dettaglio in `audit-economia-dettaglio-ddt.md` (cartella condivisa delle sessioni). Coda `ddt_document_jobs`: stati `queued, processing, review, registered, error, split, da_leggere`, 5 tentativi, cron `ddt-documenti-recovery` ogni minuto (M/20290214100000:157-160); nessun trigger AFTER, nessuna notifica. Bolla `ddt_ricezione.stato`: `atteso, attesa, parziale, ricevuto, verificato, non_conforme`.

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| DDT | Ricevuto via email | parziali: la mail arriva in `email_inbox` ma **non esiste la categoria `ddt`**; diventa DDT solo dopo il clic «Estrai dati» → `email_documento_estratto.tipo='ddt'` (`F/email-ai-estrai-allegato/index.ts:318`). Il cron `email-ai-dispatch-fatture-7min` è stato rimosso (M/20290510118000:16-21) | `email_ricevuta` scatta solo se il mittente è un contatto CRM (`F/_shared/emailRicevutaEvento.ts:118-133`), senza allegati | — | — | — | `emailAllegatoCodaEndpoint.test.ts`, `ddtCaricoRiferimenti.test.ts` | un evento a monte farebbe ripartire letture AI a pagamento che il titolare ha spento; aggancio sicuro solo DOPO l'estrazione (AFTER INSERT `email_documento_estratto`) | richiede funzionalità preliminare |
| DDT | Caricato / fotografato da smartphone | presenti: INSERT `ddt_document_jobs` con `source IN ('campo','whatsapp')` (`ddt_documento_accoda` M/20290313210000:84; `F/_shared/ddtWhatsappPersistente.ts:112-137`); merce presa in negozio → `campo_acquisti` + notifica «Merce da verificare» (M/20281004220000:234) | nessuno | — | — | source, order_id, destinazione, employee_id, created_by | `ddtDocumentiPersistentiSql.test.ts`, `ddtWhatsappPersistente.test.ts`, `campoDdtPersistente.test.tsx` | trigger AFTER INSERT su `ddt_document_jobs`; un PDF diviso genera un job per bolla | presente ma non collegato |
| DDT | OCR completato | presenti: `processing→review` + `result` (`F/ddt-documenti-processa/worker.ts:270-284`) | nessuno | — | — | `result` (intestazione, righe, confidence, warnings) | `ddtWorkerPersistente.test.ts`, `ddtLetturaAI.test.ts` | `review` è anche lo stato del PDF «da smistare» con `result` nullo (worker.ts:229-232): filtrare `result is not null` | presente ma non collegato |
| DDT | OCR fallito | presenti: `status='error'`, `last_error`, `attempts`; email: `email_estrazione_tentativi`; `document_analysis_results.status='failed'`; conferme fornitore `stato='errore'` | nessuno | — | — | last_error, attempts | `ddtWorkerPersistente.test.ts` | emettere solo sull'errore definitivo (worker.ts:293-310, ramo senza riprova; `ddt_documento_prendi` M/20290214100000:92) | presente ma non collegato |
| DDT | Affidabilità bassa | parziali: `ddt_document_jobs.result->>'confidence'` → `ddt_ricezione.ai_confidenza` + `ai_avvisi`; `email_documento_estratto.confidenza_tipo/dati_incerti`; `document_analysis_results.classification_confidence`; `purchase_order_verifications.confidence_score`. **Nessuna soglia salvata**; default 0.55 quando il modello tace (`F/_shared/estrazioneDdt.ts:179`) | nessuno | — | — | confidence, warnings | `ddtNormalizzazioneOCR.test.ts` | la confidenza è auto-dichiarata dal modello (il doc acquisti §3 regola 4 vieta di usarla come prova): usarla solo per instradare alla revisione, mai per approvare; serve soglia per azienda | implementato parzialmente |
| DDT | Documento duplicato | parziali: stesso file = UNIQUE `(company_id,file_hash)` → risposta `duplicate:true` non salvata; stessa bolla = `ddt_ingresso_duplicati` calcolata a richiesta dal client (M/20290715100100:37-69); alla registrazione solo eccezione (trigger `trg_ddt_zz_duplicato_normalizzato`, indice per anno M/20290404308000:12-14); `ddt_whatsapp_invii.duplicati_identici` | nessuno | — | — | — | `ddtStessoNumeroAnniDiversiSql.test.ts`, `doppioniSenzaFornitoreSenzaPivaSql.test.ts` | il doppione è bloccato ma non registrato: non c'è una riga su cui far scattare un evento | implementato parzialmente (blocco sì, segnale no) |
| DDT | Fornitore non riconosciuto | parziali: abbinamento **nel client** al momento della revisione (`src/lib/ddt/abbinaFornitore.ts:53`), non salvato sul job; dopo: `ddt_ricezione.supplier_id IS NULL`; email: `fornitore_match_id IS NULL`. RPC server pronta ma usata solo da `document-ai-linker`: `ddt_find_supplier_candidates` (M/20280918170000:342) | nessuno | — | — | — | `fornitoriSuggeriti.test.ts` | portare l'abbinamento nel worker dopo la lettura; senza fornitore la bolla non si aggancia alle fatture (M/20290404210000:305) | richiede funzionalità preliminare |
| DDT | Cantiere non riconosciuto | parziali: job con `order_id` e `destinazione` nulli (WhatsApp); avviso testuale in `last_error` se la bolla cita un cantiere diverso (worker.ts:43-61); `shared/acquisti/destinazioneBolla.ts` (non letto) | nessuno | — | — | — | `destinazioneBolla.test.ts`, `ddtLuogoConsegna.test.ts` | `last_error` mescola avvisi ed errori | implementato parzialmente |
| DDT | Numero mancante | presenti dopo la lettura: `result#>>'{intestazione,numero_ddt}'` nullo + warning (estrazioneDdt.ts:153-154); registrazione bloccata (M/20290313210000:208) | nessuno | — | — | — | `ddtLetto.test.ts` | stesso emettitore di «OCR completato» con condizione sul payload | presente ma non collegato |
| DDT | Senza ordine associato | presenti: `ddt_ricezione.purchase_order_id IS NULL` e nessuna riga `ddt_ordini_acquisto`; `email_ddt_carico.senza_ordine` | nessuno | — | — | — | `ddtOrdiniMultipliSql.test.ts` | molte bolle sono legittimamente senza ordine (banco, magazzino): meglio condizione a tempo («ancora senza ordine dopo N giorni») | presente ma non collegato |
| DDT | Quantità / prezzo non corrispondenti | bolla↔ordine: calcolo nel client, non salvato, **senza prezzi**; fattura↔bolla↔ordine: SQL `private.pagamento_fornitore_controllo` (ultima def. M/20290811140000:60) → eccezione `pagamento` con `problemi[tipo=quantita/prezzo/articolo/righe/ordine]` + notifica; valorizzazione bolle dalla fattura: cron `ddt-prezzi-fatture` ogni minuto (M/20290502081500:476-478) | nessuno | — | — | problemi[], impronta | `ddtConfrontoFattura.test.tsx`, `ddtPrezziDaFatturaSql.test.ts`, `riconciliazioneFatture.test.ts` | lato fattura: collegare `operazioni_eccezione_salva`; lato bolla↔ordine: il confronto va prima portato sul server | implementato parzialmente |
| DDT | Materiale non previsto | parziali: `ddt_righe.purchase_order_item_id IS NULL` su bolla con ODA (transitorio finché non si abbina); conferma bloccata se la riga non è abbinata o dichiarata fuori ordine (M/20290801083000:281-282); `purchase_order_verifications.items_extra` | nessuno | — | — | — | `righeBolla.test.ts` | evento valido solo alla conferma (`abbinamento='manuale'` senza riga ODA), non all'inserimento delle righe | presente ma non collegato |
| DDT | In attesa di validazione | presenti: job `review`/`da_leggere`; `campo_acquisti.stato='da_verificare'`; `email_documento_estratto.stato='da_confermare'`; `email_ddt_carico.stato='bozza'`; `acquisti_collegamenti.stato='proposto'` (contati da `acquisti_da_fare`, M/20290404307000) | nessuno | — | — | — | `daFareAcquisti.test.tsx` | condizione a tempo in SCH; `ddt_document_jobs` ha indice parziale solo su `queued/processing`: misurare prima | presente ma non collegato |
| DDT | Approvato | presenti ma con tre significati: job `registered`; `ddt_ricezione.stato='verificato'` (UPDATE dal client, nessuna RPC); merce confermata = INSERT `ddt_operazioni_consegna` (idempotente); `campo_acquisti.stato='registrato'`; collegamento `collegato/verificato` | solo `carico_magazzino` indiretto, per riga, e solo verso magazzino | — | — | — | `ddtConsegneSql.test.ts`, `collegaDdtFattura.test.ts` | scegliere UN significato per evento; preferibile AFTER INSERT su `ddt_operazioni_consegna` («merce confermata») | presente ma non collegato |
| DDT | Respinto | parziali: `ddt_ricezione.stato='non_conforme'` (client); `campo_acquisti.stato='rifiutato'` + `motivo_rifiuto` + notifica; `email_*.stato='scartato'`; `acquisti_collegamenti.stato='rifiutato'` con motivo; **job scartato = riga cancellata** (`ddt_documento_scarta`, M/20290315100004:12-30) | nessuno | — | — | — | `ddtScartaBolla.test.tsx` | lo scarto del job non lascia traccia: evento da emettere prima del DELETE con payload autosufficiente | implementato parzialmente |

## 6.2 Dove agganciarsi

- **Coda** `ddt_document_jobs`: nessun trigger AFTER oggi (solo BEFORE `ddt_invio_da_pdf`, M/20290504123000:82). Un AFTER INSERT / AFTER UPDATE OF status copre caricato, letto (`review` con `result`), fallito (`error`), registrato. Scritture: `ddt_documento_accoda` M/20290313210000:84; `F/_shared/ddtWhatsappPersistente.ts:112-137`; `F/ddt-documenti-processa/worker.ts:229-232, 270-284, 293-310`; `ddt_documento_prendi` M/20290214100000:92; `ddt_documento_registra` M/20290313210000:241; `ddt_documento_scarta` M/20290315100004:26 (DELETE).
- **Bolla** `ddt_ricezione`: AFTER INSERT (registrata; senza ordine; senza fornitore) e AFTER UPDATE OF stato (`verificato`/`non_conforme`, scritti dal client: `src/pages/azienda/DDTRicezioneDetail.tsx:316-346`), accanto a `trg_ddt_ricezione_muove_oda` (M/20280121000000:144-149) e `acquisti_ddt_cerca_fatture` (M/20290404210000:319-321).
- **Merce confermata**: AFTER INSERT su `ddt_operazioni_consegna` (un evento per conferma, chiave `p_id`; `ddt_conferma_consegna` M/20290801083000:194, movimenti :320-322) senza toccare la funzione, che è corretta da patch dinamiche successive.
- **Email**: dopo `email_ai_salva_bozza` in `F/email-ai-estrai-allegato/index.ts:318`; bozza di carico `F/_shared/ddtCarico.ts:220-241`.
- **Conferme/offerte fornitore**: `F/verify-purchase-order/controlloDocumento.ts:294` (letto + esito), `:304` (errore); `controllo_documento_approva` M/20290313090000:104; `controllo_documento_decidi` :87.
- **A tempo** («in revisione da N giorni», «senza ordine dopo N giorni», «arrivata e non fatturata»): SCH; funzioni di lettura `ddt_stato_conferma`, `ddt_arrivate_non_fatturate` (non presenti in `types.ts`: NV in produzione).
- Rischi: contabilizzare o caricare a magazzino da una lettura incerta (la confidenza è auto-dichiarata, default 0.55); doppio effetto con `stock_received` per riga; doppioni se si emette prima dei controlli BEFORE della bolla.

---

# 7. Sezione 12 — Magazzino, materiali, attrezzature

## 7.1 Matrice — ciò che è già nel motore

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Magazzino | Sotto scorta minima | `stock_below_minimum` all'attraversamento della soglia (M/20270616110000:403-417); in parallelo `silvio_alerts.low_stock` ogni 30 min | `scorta_minima` (CAT:894) | — | solo `stock.*`/`warehouse.*` | `name, quantity, min_stock_level, supplier_id` + tutte le colonne di `warehouse_stock` (CTX:127); `prodotto.id` vuota | `warehouseRiassortimento.test.ts`, `automationTriggerScaffold.test.ts` | usa `quantity` e non `quantity_available`; `operationsCatalog.ts:63-66` lo tiene non selezionabile; doppione con Silvio | implementato parzialmente |
| Magazzino | Prodotto esaurito | `stock_out` (M/…:394-399) | `prodotto_esaurito` (CAT:911) | — | idem | `prodotto_id, name` | — | ignora il prenotato; `.id` vuota | implementato parzialmente |
| Magazzino | Carico in magazzino | `stock_received` per riga di movimento `carico` | `carico_magazzino` (CAT:925) | — | `stock_movement.*`; articolo non raggiungibile | `carico_id, stock_item_id, quantity, order_id, lot_number, prodotto, unita, commessa, destinazione` | — | falsi carichi (trasferimenti, rettifiche, divisioni, giacenza iniziale); nessun id bolla/ODA/fornitore; un evento per riga, non per consegna; vincolo `stock_movement` NV | implementato parzialmente |
| Costi | Costo registrato | `cost_registered` a ogni INSERT `company_costs` | `costo_registrato` (CAT:636), filtro `importo_soglia` | — | — | `costo_id, importo, categoria, descrizione, fornitore(uuid), cost_type, due_date, is_paid` | — | nessuna distinzione d'origine (manuale / fattura / ricorrente / campo / ODA), nessun `order_id`, etichetta «Fornitore» fuorviante | implementato parzialmente |
| Costi | Costo in scadenza | `cost_due` (SCH:495-508); in parallelo cron `uscite-preavviso-daily` 05:45 → `crea_notifiche_uscite_in_arrivo` (M/20280903200001:174,249) | `costo_in_scadenza` (CAT:655) | — | — | `costo.id, importo, descrizione` | — | guarda `company_costs.due_date`, non le rate (`rate_fornitori.scadenza`) né `scadenze`; senza fornitore né IBAN | implementato parzialmente |
| Commesse | Ordine in ritardo | `order_overdue` su `orders.expected_date` | `ordine_in_ritardo` (CAT:559) | — | — | `order_code, giorni_ritardo, customer_id` | — | **è la commessa cliente, non l'ordine fornitore**: l'etichetta «Ordine in ritardo sulla consegna» inganna chi cerca gli acquisti | non applicabile (all'area acquisti) |
| Commesse | Crea bozza ordine | — | — | `crea_bozza_ordine` (CAT:1939; EXE:3331) | — | `ordine.id` | — | crea una **commessa** in bozza + rata, non un ODA | non applicabile (all'area acquisti) |

## 7.2 Matrice — situazioni candidate

Dettaglio in `audit-economia-dettaglio-magazzino.md` (cartella condivisa delle sessioni). Prenotazioni: `order_items.warehouse_reserved_quantity` (+ `fulfillment_status='received'`), somma in `warehouse_stock.quantity_reserved`, `quantity_available` generata.

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Magazzino | Disponibile non prenotato | presenti: `warehouse_stock.quantity_available`; fabbisogni aperti in `_materiali_riconciliazione_righe` (che però **non guarda la giacenza**) | nessuno | — | `stock.quantity_available` leggibile | — | `magazzinoPrenotazione.test.tsx`, `materialiPrenotatiPrelievo.test.ts` | è uno stato: serve incrocio fabbisogno×giacenza (stesso `stock_item_id`) e scansione a tempo | richiede funzionalità preliminare |
| Magazzino | Prenotato per due cantieri | impedito alla fonte: trigger `warehouse_reservation_guard_v2` (TX:88-133) + CHECK `warehouse_reserved_within_stock_v2` (NOT VALID, TX:139) | — | — | — | — | `magazzinoTransazionale.test.ts` | non può accadere; al più scansione delle incoerenze storiche | non necessario |
| Magazzino | Insufficiente per lavorazione imminente | presenti: eccezione `cantiere` «Materiale a rischio» (RISCHIO) per i materiali di commessa; per i materiali serviti da giacenza l'incrocio manca | nessuno | — | — | serve, residuo, mancante | `operationalMaterialCoverage.test.ts` | collegare l'eccezione; l'incrocio con la giacenza è da costruire | presente ma non collegato |
| Magazzino | In arrivo dopo la data d'uso | presenti: stessa eccezione `cantiere` (RISCHIO:60-62 `in_tempo`/`in_ritardo`) | nessuno | — | — | ordini[{consegna}] | idem | idem | presente ma non collegato |
| Magazzino | Inutilizzato da N giorni | parziali: ricavabile da `max(warehouse_movements.created_at)` per articolo; nessuna colonna «ultimo movimento», nessuna funzione; `warehouse_stock.updated_at` non è affidabile | nessuno | — | — | — | — | scansione a tempo con aggregazione per articolo: da misurare sulle aziende grandi | mancante |
| Magazzino | Danneggiato | parziali: `goods_receipts.quality_check_status='damaged'`; `stock_units.status IN ('defective','scrapped')` (cambio libero dal browser, `useStockUnits.ts:133`); per lo sfuso in giacenza: assente | nessuno | — | — | — | `magazzinoRicezioneEsito.test.tsx` | manca un movimento «scarto/danno» con causale | implementato parzialmente |
| Magazzino | Reso dal cantiere | presenti: movimento `carico` con `rientro_commessa=true`, `warehouse_return_allocations`; candidati `warehouse_return_candidates_v2` | nessuno (l'emettitore del carico **esclude** i rientri, M/20290824120000:11) | — | — | — | `rientroMagazzinoP2.test.tsx` | ramo dedicato nello stesso emettitore; con matricole un movimento per pezzo → N eventi | presente ma non collegato |
| Magazzino | Trasferito tra magazzini | presenti: `warehouse_transfers` (nasce già `ricevuto`, TX:697-698) + righe | nessuno dedicato; oggi produce falsi `stock_received` | — | — | — | `magazzinoOperazioniP3.test.tsx` | emettitore AFTER INSERT su `warehouse_transfers` e filtro dei falsi carichi | presente ma non collegato |
| Magazzino | Giacenza negativa | impossibile: CHECK `warehouse_stock_quantity_non_negativa` (M/20280904040000:44). Resta «giacenza ≠ somma movimenti»: `magazzino_quadratura(company)` (M/20281129100000:425-470, grant service_role, **nessun chiamante**) | — | — | — | — | `ddtIntegritaMagazzino.test.ts` | utile semmai un controllo periodico di quadratura | non necessario (negativa); mancante (quadratura) |
| Magazzino | Differenza inventario | presenti: `warehouse_inventory_counts_v3.difference` / `inventory_audits.difference`; mezzi: segnalazione `smarrito` alla chiusura (`mezzi_inventario_chiudi`, M/20281005160000:233) | nessuno | — | — | atteso, contato, differenza | `magazzinoProtocolloP2.test.ts`, `inventariErroreLettura.test.tsx` | due tabelle (protocollo vecchio e v3) = due emettitori | presente ma non collegato |
| Magazzino | Consumo oltre previsto | parziali: `saldi_materiali_cantiere` (consegnato/usato/rientrato per riga, M/20291213145300:5,48), `order_items.quantity` previsto; usati nei rapportini (JSON); indiretto: notifica `margine_commessa` | nessuno | — | — | — | `consumiMateriali.test.ts`, `materialUsage.test.ts`, `warehouseConsumiScorta.test.tsx` | confronto usato/previsto non esiste lato server; unità non sempre confrontabili | richiede funzionalità preliminare |
| Magazzino | Costo medio variato | presenti: `warehouse_movements.medio_prima` → `warehouse_stock.unit_cost` (trigger `magazzino_valorizza_medio`, M/20281203100000:163-207); rincari oltre soglia in `warehouse_rincari` | nessuno | — | — | medio_prima, prezzo, scostamento | `ddtCostoMedioCronologicoSql.test.ts`, `supabase/tests/magazzino_costo_medio_verifica.sql` | emettitore su `warehouse_rincari` (solo aumenti oltre soglia) | presente ma non collegato |
| Attrezzature | Non restituita | parziali: `mezzi.assegnato_order_id/assegnato_hr_profilo_id`, `mezzi_assegnazioni.al IS NULL`, `mezzi_allocazioni.al IS NULL`, `mezzi_giornate.dove`; **manca una data di rientro attesa** | nessuno | — | — | — | `mezziRientroAtomicoSql.test.ts`, `mezziFineGiornata.test.tsx` | senza data attesa la regola è «aperta da N giorni» o «commessa chiusa con attrezzi ancora assegnati» | richiede funzionalità preliminare |
| Attrezzature | Assegnata due volte | impossibile per i pezzi singoli; bloccata per quelli a quantità (`mezzi_allocazioni_controlla`, 23514); programmazione: controllo «orari sovrapposti» (M/20291213235801:296) | — | — | — | — | `mezziAttrezzatureQr.test.ts` | è un rifiuto, non un evento | non necessario |
| Attrezzature | Guasto / danno / smarrimento | presenti: INSERT `mezzi_segnalazioni` + notifica `mezzo_segnalazione` (M/20280924170000:280-338) | nessuno (`vehicle-fault` è `missing`, `operationsCatalog.ts:77`) | — | — | tipo, descrizione, mezzo | `mezzi.test.ts` | emettitore accanto alla notifica | presente ma non collegato |

## 7.3 Dove agganciarsi

- **Correzioni a costo zero sul già esistente**: `entityPrefix` EXE:1932 e ripiego `.id` EXE:1966; alias `prodotto`/`carico` in CTX:4-17,86-93 e CTX:136; articolo dal movimento CTX:167; falsi carichi nell'emettitore M/20290824120000:11; vincolo `stock_movement` (M/20280902140000:11-16, M/20290311150000:124-131); allineare `scorta_minima` a `quantity_available`.
- **Nuovi emettitori** (modello M/20270616110000:383-432): `warehouse_movements` ramo reso (`rientro_commessa`) e ramo rettifica; `warehouse_transfers` AFTER INSERT; `warehouse_inventory_counts_v3` + `inventory_audits`; `warehouse_rincari`; `goods_receipts` (damaged); `prelievi_campo` (`richiesto/consegnato/rifiutato`, M/20280929100000:30); `mezzi_segnalazioni` (accanto a M/20280924170000:336); `mezzi`/`mezzi_allocazioni` (assegnazione/rientro).
- **A tempo** (SCH, schema del caso SCH:623-653): inutilizzato da N giorni, attrezzatura aperta su commessa chiusa, quadratura (`magazzino_quadratura`), sotto scorta sul disponibile (`get_low_stock_alerts`).
- **Azioni**: nessuna RPC di movimentazione dal service role (TX:38-77). Strade osservate: token dell'utente (`F/platform-mcp/aziendaTools.ts:76-84`), scrittura diretta non atomica (`F/_shared/silvioTools.ts:6187-6288`, da non imitare), oppure varianti «di sistema» con attore esplicito. `warehouse_operation_requests.actor_id` e `warehouse_movements.performed_by` sono NOT NULL: serve comunque una persona reale (chi approva o l'autore del flusso).
- Rischi: giacenze incoerenti se si scrive fuori dalle RPC (il CHECK non-negativo e la guardia prenotazioni proteggono, ma costo medio e allocazioni dei resi no); N eventi per operazioni con matricole; aggregazioni sui movimenti per le scansioni a tempo.

---

# 8. Sezione 15 — Conto economico di commessa

**Logica di margine da usare (una sola, già presente):** vista privata `private.office_order_economics_base`, letta con la RPC `economia_commesse(p_ids uuid[])` — `supabase/migrations/20290322090000_economia_commesse_per_id.sql:28-64`, usata dalle pagine tramite `src/lib/economiaCommesse.ts`. Costo previsto: `costo_previsto_commesse(p_ids)` — `supabase/migrations/20290817100000_costo_previsto_commesse.sql:150`. Semaforo e avviso: `ordine_margine_valuta` — `supabase/migrations/20281019360000_margine_magazzino_ripartizioni.sql:214-325`. Non va proposta una seconda logica.

## 8.1 Come funziona oggi

**La logica ufficiale è una sola**: la vista privata `private.office_order_economics_base`, nata dal testo di `v_ordine_marginalita` (`mig/20290314000002_protezione_economia_collaboratori_ufficio.sql:201-215`) e poi corretta tre volte con patch testuali (SAL dei subappaltatori approvati non ancora fatturati — `mig/20290322132000`; ricavo «a misura» dal rendicontato — `mig/20290705200000`; costi di magazzino incerti — `mig/20290801083000:1680-1756`). Si legge in due modi, stessi numeri e stessi diritti:

- `v_ordine_marginalita` — ricalcola **tutte** le commesse visibili a ogni lettura, anche filtrando per id (1,4–3 s per azienda);
- `economia_commesse(p_ids uuid[])` (`mig/20290322090000_economia_commesse_per_id.sql:28-64`) — solo le commesse chieste, 29 ms per 11 righe. È la più recente ed è quella che le pagine usano (`src/lib/economiaCommesse.ts`). Eseguibile anche da servizio; `private.office_company_rights` dà tutti i diritti al ruolo di servizio (il ramo di `office_visible_order` per il servizio l'ho visto solo troncato: parzialmente verificato).

Colonne restituite: `preventivo_contratto` (= `orders.total_amount`, imponibile), `variazioni_approvate` (somma `ordini_variazione` approvate), `preventivo_totale`, `costo_acquisti` (ordini a fornitore emessi; dal 19/10/2026 le fatture collegate quando ci sono), `costo_materiali_magazzino`, `movimenti_magazzino_senza_costo`, `costo_manodopera` (persone `order_employees` + ditte `order_external_teams` senza IVA), `costo_provvigioni`, `costo_errori`, `costo_diretto` (`company_costs` senza ordine né ditta, ripartizioni incluse), `costo_rimborsi_km` (+ da approvare), `consuntivo`, `margine`, `margine_perc`, `percentuale_avanzamento`.

Accanto:
- `costo_previsto_commesse(p_ids)` (`mig/20290817100000_costo_previsto_commesse.sql:150`): costo previsto delle lavorazioni (lavoro + materiali), numero di lavorazioni, flag `parziale`. ~45 ms per 289 commesse.
- `cg_get_marginalita_commesse` (Controllo di gestione) legge la stessa base.
- La suddivisione fine (subappalti, professionisti, noleggi, oneri di cantiere, quota di struttura, margine netto, «previsto ad oggi» secondo l'avanzamento) è calcolata **nel browser**: `src/lib/orders/contoEconomicoCommessa.ts` (classifica i costi diretti per `suppliers.tipo`), struttura in `src/lib/controlloGestione/ripartoStruttura.ts`.
- Incassi e rate: `commessa_quadro_pagamenti(p_order_id)` (JSON: rate, incassi, SAL cliente, uscite), `v_rate_commessa_stato`, `rate_da_incassare`.

**Allarme già esistente sul margine (fuori dal motore).** `ordine_margine_valuta(order_id, causa)` (`mig/20281019360000_margine_magazzino_ripartizioni.sql:214-325`): a ogni scrittura su `purchase_orders`, `order_errors`, `order_employees`, `order_external_teams`, `order_salespeople`, `company_costs`, `ordini_variazione`, `orders.total_amount` (`mig/20280905160000_margine_commessa_in_tempo_reale.sql:210-226`), `warehouse_movements` e `hr_rimborsi_km` (`mig/20281019360000:416-430`) ricalcola il margine, aggiorna `ordine_margine_stato` (semaforo verde/giallo/rosso, soglia da `company_governance_settings.marginalita_soglia_perc`, predefinita 15) e, **solo quando il livello peggiora**, scrive una notifica `margine_commessa` al responsabile con la voce di costo più pesante. Costo dichiarato: 5,1 ms per commessa. In più: avviso WhatsApp giornaliero `margine_basso` (`get_cantieri_margine_basso`, solo servizio) e sezione margini nel riepilogo del mattino (`mig/20280905180000`).

**Storico del margine: non c'è.** `ordine_margine_stato` ha una riga per commessa (ultimo valore, `valutato_at`, `ultima_causa`). `client_margin_history` è dichiarata codice morto (`mig/20280918180000:44-46`). «Margine sceso di N punti» oggi non è rilevabile: manca il valore precedente.

**Budget.** Budget di commessa = il costo previsto delle lavorazioni (`order_work_phase_voci.costo_manodopera/costo_materiali`, `order_employees.cost_preventivo`, `order_items.purchase_price/standard_cost`). `cost_budgets` e `cg_budget` sono budget aziendali per categoria e mese, non di commessa. Nessun cron o avviso sul consumo del budget trovato.

**«Calcola come finire».** `src/components/orders/PianoCantiereDialog.tsx`: calcolo nel browser; salva solo le rese (`piano_cantiere_salva_resa`) e le previsioni in `commessa_previsioni_lavori` (JSON `previsione`, `totale`, giorni). Non produce avvisi.

### Variabili: cosa è davvero calcolabile

| Variabile | Esito | Fonte |
|---|---|---|
| Ricavi contrattuali | sì | `economia_commesse.preventivo_contratto` |
| Ricavi approvati (contratto + varianti) | sì | `preventivo_totale`, `variazioni_approvate` |
| Ricavi fatturati | parziale | nessuna colonna nell'economia; ricavabile da `documenti_fiscali.ordine_id` + `invoices.order_id` (due tabelle, rischio doppio conteggio con le importate) |
| Ricavi incassati | parziale | `order_installments.is_paid`, `commessa_quadro_pagamenti`, vista `fattura_pagamento_stato` (per fattura) |
| Costi preventivati | sì, con flag `parziale` | `costo_previsto_commesse` |
| Costi impegnati (ordini a fornitore) | parziale | `costo_acquisti` fonde impegnato e fatturato: non sono due numeri distinti |
| Costi effettivi | sì | `consuntivo` |
| Manodopera | sì (persone + ditte insieme) | `costo_manodopera`; persone sole solo nel browser o da `commessa_costo_personale_aggregato` |
| Materiali | sì | `costo_acquisti` + `costo_materiali_magazzino` |
| Fornitori | parziale | dentro `costo_acquisti` e `costo_diretto` |
| Subappalto | parziale | dentro `costo_manodopera` (ditte) + SAL sub maturati dentro `costo_diretto`; separato solo nel browser |
| Noleggio | parziale | solo nel browser, per `suppliers.tipo`; stima mezzi in `v_ordine_costi_mezzi_stimati` |
| Trasporto | no | nessuna voce dedicata nel consuntivo (solo rimborsi km) |
| Struttura attribuita | parziale | solo nel browser (`ripartoStruttura.ts`) |
| Margine diretto e percentuale | sì | `margine`, `margine_perc` |
| Margine finale (netto di struttura) | parziale | solo nel browser |
| Costi residui stimati | parziale | previsto − consuntivo, da comporre; affidabile solo se `parziale = false` |
| Margine a completamento | parziale | usato nel riepilogo commesse nel browser; nessuna RPC che lo restituisca |
| Scostamento dal budget | parziale | due RPC da combinare; per voce solo nel browser (`src/lib/commesse/scostamenti.ts`) |
| Avanzamento fisico | sì | `orders.percentuale_avanzamento` (`recompute_order_progress`) |

## 8.2 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Conto economico | Margine sotto soglia | `ordine_margine_valuta` → notifica `margine_commessa` al peggioramento; WhatsApp `margine_basso` | no | notifica interna già attiva | soglia aziendale | margine %, voce più pesante, causa | chiamata della funzione in transazione annullata | Aggiungere una INSERT in `automation_trigger_events` nel ramo «avvisato» | PNC |
| Conto economico | Margine previsto negativo | semaforo `rosso` (margine attuale < 0) | no | — | — | — | — | «Previsto» a fine lavori = ricavo − max(consuntivo, previsto): da comporre | IP |
| Conto economico | Margine sceso di N punti | solo ultimo valore in `ordine_margine_stato` | no | — | — | — | — | Serve una tabella di storico (una riga al giorno o a ogni valutazione) | RFP |
| Conto economico | Budget consumato 50/75/90/100% | nessuno | no | — | — | consuntivo / previsto | due RPC in lettura | Calcolabile; inaffidabile se `parziale`; serve memoria delle soglie già avvisate | RFP |
| Conto economico | Impegnati > budget residuo | — | no | — | — | — | — | L'impegnato non è separato dal fatturato in `costo_acquisti`; va letto da `purchase_orders` | RFP |
| Conto economico | Costi effettivi > avanzamento | `percentuale_avanzamento` + consuntivo + previsto | no | — | consuntivo/previsto > avanzamento + tolleranza | — | lettura | Regola solo nel browser («previsto ad oggi») | IP |
| Conto economico | Manodopera / materiali / subappalti oltre previsto | previsto per lavorazione; consuntivo per voce | no | — | — | — | — | Manodopera e materiali confrontabili; subappalto separato solo nel browser | IP |
| Conto economico | Fattura fornitore senza commessa | `fatture_ricevute`; RPC `fatture_da_sistemare`, `fatture_proponi_commessa_da_codici`, `acquisti_commessa_della_fattura` | no | — | — | — | chiamata RPC | Dati presenti (corpi non letti) | PNC |
| Conto economico | Costo registrato due volte | `silvio_tool_detect_duplicate_payments`; `costo_sostituisci_con_fattura`; controllo doppie voci solo sul preventivo | no | — | — | — | — | Riguarda i pagamenti; per i costi doppi nessuna regola unica trovata | IP |
| Conto economico | Costo orario mancante | RPC `personale_senza_costo(p_company_id)` (`mig/20291214223000`); `movimenti_magazzino_senza_costo` nell'economia | no | — | — | elenco persone | chiamata RPC | Serve un controllo a cron | PNC |
| Conto economico | Cantiere concluso con costi da registrare | RPC `commessa_costi_da_completare(p_order_id)`; `costi_commessa_fatture_arrivate`; `rimborsi_km_da_approvare` | no | — | — | — | chiamata RPC | Da combinare con `cantiere_lavori_conclusi` come condizione | PNC |
| Conto economico | Azione: ricalcola costi | `ordine_margine_valuta` | — | no | — | — | — | Richiamabile; non è fra le azioni | PNC |

## 8.3 Dove agganciarsi

- Punto unico: `ordine_margine_valuta` — `mig/20281019360000_margine_magazzino_ripartizioni.sql:214`; il ramo che avvisa è a `:305`. Lì si aggiungono (a) la INSERT in `automation_trigger_events` e (b) la scrittura dello storico. È già chiamata da tutti i trigger dei costi (`mig/20280905160000_margine_commessa_in_tempo_reale.sql:210-226`, `mig/20281019360000:416-430`).
- Attenzione: quella funzione legge ancora `v_ordine_marginalita`, poi sostituita dalla vista privata con una patch testuale (`mig/20290314000002:430`); l'ultima forma effettiva non l'ho verificata sul database.
- Letture per condizioni: `economia_commesse` `mig/20290322090000_economia_commesse_per_id.sql:28`; `costo_previsto_commesse` `mig/20290817100000_costo_previsto_commesse.sql:150`. Mai `v_ordine_marginalita` dentro un cron per azienda (ricalcola tutto).
- Regole da portare sul server: `src/lib/orders/contoEconomicoCommessa.ts`, `src/lib/commesse/scostamenti.ts:21-26` (soglie 15%, errori ≥ 2%, costi ≥ 85%).
- Controlli pronti da mettere a cron: `personale_senza_costo` (`mig/20291214223000_personale_senza_costo.sql`), `commessa_costi_da_completare` (`mig/20290318120000_…`), `fatture_da_sistemare` (`mig/20290510117000_fatture_da_sistemare.sql`).
- Rischio prestazioni: i trigger del margine girano a ogni riga di costo; ogni aggiunta deve restare nell'ordine dei millisecondi. Per le soglie di budget meglio un cron a rotazione che un altro trigger.
- Rischio rumore: l'avviso esistente scatta solo al peggioramento di livello; un trigger «a ogni costo» verso il motore va deduplicato per commessa e soglia.

---

# 9. Sezione 16 — SAL, contabilità lavori, fatturazione attiva, ritenute

## 9.1 Come funziona oggi

**SAL attivi verso il cliente — quattro percorsi.**
- `sal_records` (+ `sal_voci`, `sal_voci_sottofasi`, `sal_certificati`, `sal_signature_tokens`, `sal_contratto_emesso`): il SAL della commessa. Stati `bozza, emesso, approvato, firmato` (CHECK più recente trovato). Legato alla rata con `installment_id`; `maturato_il` scritto da trigger al cambio stato secondo `company_pagamenti_settings.sal_matura_quando` (`emesso` o `approvato`). RPC: `sal_bozza_aggiorna` (`mig/20290822220000:15`), `sal_sign_with_token` (pubblica, firma cliente), PDF `fn/generate-sal-pdf`, proposta AI `fn/suggerisci-sal-ai`.
- `generale_sal` (+ `_voci`, `_lettere`): SAL di contratto d'appalto, appoggiato a `sal_records` della generale; lordo → ritenuta → recupero anticipazione → netto. RPC `generale_sal_anteprima`, `generale_sal_crea` (`mig/20281031100000:795`), `generale_sal_controlla`, `generale_sal_registra_ritenuta`.
- `appalto_sal`: rendiconto al committente. Stati visti: `bozza, inviato, approvato` (elenco completo non verificato); `inviato_at`, `approvato_at`, `accettato_il`, `firma_richiesta_id`, `documento_fiscale_id`. RPC `appalto_sal_crea`, `appalto_sal_collega_fattura`.
- `lp_sal`: lavori pubblici, RPC `lp_sal_emetti` (stati non verificati).
- Tabella `sal` (generazione AI, `sal_auto_generation_runs`, `silvio_tool_compone_sal_da_rapportini`, `silvio_tool_approva_sal`): una migrazione del 07/10/2026 la descrive come «tabella vecchia, vuota» (`mig/20281007180000:13-14`). Da non usare come fonte senza verifica sui dati.

**SAL passivi (subappalto).** `sal_subappaltatori` (`importo_lordo`, `ritenuta_pct`, `ritenuta_importo`, `acconto_recuperato`, `note_contestazione`, `data_pagamento`; stati visti: `verificato, pagato, contestato` — elenco completo non verificato), `sal_sub_pagamenti`, `sal_sub_verbali`. RPC `subappalto_sal_da_misure`, `registra_pagamento_sal_sub`, `sal_sub_registra_con_garanzia`.

**SAL ↔ rata ↔ fattura.** `sal_records.installment_id` → `order_installments`; la rata porta `documento_fiscale_id` (fattura interna) o `invoice_id` (provider esterno). Rata incassata ⇄ fattura pagata sono allineate nei due versi (`mig/20280925020000_rate_commessa_e_fatture_allineate.sql:14-25`; RPC `collega_rata_fattura`, `incassa_fattura_da_rata`). Fatture da SAL di contratto: `generale_fattura_crea` → bozza di `documenti_fiscali` via `documento_crea`, legame in `generale_fatture` che impedisce la seconda fattura sullo stesso SAL (`mig/20281105100000:3-12, 268`).

**Ritenute di garanzia.** Registro `ritenute_garanzia` (`direzione` attiva/passiva, `importo`, `percentuale_applicata`, `data_svincolo_prevista`, `data_svincolo_effettiva`, `stato` in `trattenuta, svincolata, persa`, legami a SAL, contratto, commessa). Avviso già attivo: cron `ritenute-mature-avviso` ogni mattina → `ritenute_mature_avvisa()` (`mig/20290704100500:29`), una notifica per ritenuta, memoria in `ritenute_garanzia_avvisi`. **Vincolo:** ogni scrittura sul registro passa dal guardiano fiscale, che pretende un amministratore in persona (`mig/20290704100400:5-8`): un'automazione non può scriverci.

**Fatture attive.** Due tabelle:
- `documenti_fiscali` (nativa, SDI: `sdi_stato`, `sdi_errori`, `data_scadenza`, `scadenze_pagamento`, `importo_pagato`, `pagato_at`, `ordine_id`, `ritenuta_*`). Diventa pagata con `registra_incasso_atomico` (segna pagata, registro incassi, banca — `mig/20290803092000_fattura_incassi_quote_ledger.sql`), o dalla rata. Stato di pagamento per fattura: vista `fattura_pagamento_stato`.
- `invoices` (storica + importate FIC/XML: `external_provider`, `external_status`, `storico_esterno`; `paid_amount`, `payment_date`, `due_date`, `order_id`). Stati visti nel codice: `draft, sent, issued, paid, partial, cancelled, credited` (nessun CHECK trovato). Pagata: `invoice_payments` (manuale), riconciliazione bancaria (`riconcilia_bonifico_fattura`, lotti in `mig/20290317090000:178-193`), importazione. Controlli pronti: `fatture_importate_senza_incasso`, `incassi_fatture_senza_rata`, `fatture_da_sistemare`.

## 9.2 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| SAL | Maturato | `sal_records.maturato_il` (trigger); coda WhatsApp `sal_raggiunto` a 50/75/100% | no | — | — | numero, importo, rata | UPDATE stato annullato | Emettitore su `sal_records` quando `maturato_il` si valorizza | PNC |
| SAL | Non predisposto | rata a evento «SAL n°» senza SAL; appalto: `sal_cadenza_giorni`, `sal_soglia_importo`, `generale_sal_controlla` | no | — | — | — | — | Per la commessa ordinaria manca la regola «quando un SAL è dovuto»; `generale_sal_controlla` non letta | RFP |
| SAL | Predisposto non inviato | `sal_records.stato='bozza'` + `created_at`; `appalto_sal.inviato_at` nullo | no | — | giorni in bozza | — | query | Controllo a cron | PNC |
| SAL | Inviato non approvato | `stato='emesso'` senza firma; `appalto_sal` inviato senza `approvato_at` | no | — | giorni | — | query | `sal_records` non ha la data d'invio (solo `data_emissione`) | IP |
| SAL | Approvato non fatturato | SAL approvato/firmato con rata senza `documento_fiscale_id`/`invoice_id`; `appalto_sal.documento_fiscale_id` nullo; `generale_fatture` | no | — | giorni | importo | query | Controllo a cron; il legame passa dalla rata (un SAL senza rata resta invisibile) | PNC |
| SAL | Contestato | `sal_subappaltatori.note_contestazione` e stato `contestato` (passivi) | no | — | — | — | — | Per i SAL attivi non esiste lo stato «contestato» | IP |
| SAL | Fattura diversa dal SAL | importo SAL vs importo fattura collegata alla rata | no | — | — | differenza | query | Confrontabile solo dove il legame rata↔fattura esiste; ritenuta e recupero anticipazione spiegano differenze legittime | IP |
| Ritenute | In scadenza / non svincolata | cron `ritenute_mature_avvisa` → notifica una volta, il giorno della scadenza | no | notifica già attiva | — | importo, controparte | lettura del registro | Non c'è preavviso (N giorni prima) né sollecito dopo; nessun evento al motore | PNC |
| Fatture | Acconto da detrarre | `sal.detrazione_anticipi`, `generale_sal.recupero_anticipazione`, `sal_certificati.acconti_precedenti`; `orders.deposit_*` | no | — | — | — | — | Calcolato dentro le singole funzioni SAL; nessuna regola trasversale | IP |
| Fatture | Saldo residuo | `fattura_pagamento_stato.importo_residuo`; `normalized_order_balance_amount`; `rate_da_incassare` | no | — | — | residuo | lettura | Dati presenti | PNC |
| Fatture | Lavori completati senza fattura finale | `orders.work_end_date` / stato + rate `balance` non fatturate | no (esiste `cantiere_lavori_conclusi`) | — | rata di saldo senza fattura | — | query | Dati presenti: basta una condizione sul trigger esistente | PNC |
| Fatture | Fatturato oltre contratto | somma fatture per commessa vs `preventivo_totale` | no | — | — | — | query | Due tabelle fatture da sommare senza doppi (importate + native) | IP |
| Fatture | Fattura nativa emessa / pagata / scartata da SDI | `documenti_fiscali.stato`, `sdi_stato`, `sdi_errori`, `pagato_at` | no | — | — | — | UPDATE annullato | Emettitore su `documenti_fiscali`, con ID evento distinti per non doppiare `invoices` | PNC |
| Fatture | Rata incassata | `order_installments.is_paid` (trigger `fire_incasso_da_rata` chiude le attività in attesa) | no | — | — | — | — | Aggiungere evento accanto a `chiudi_passi_su_evento` | PNC |
| Fatture | Rata scaduta non incassata | `order_installments.expected_date`; `rate_da_incassare`; `v_rate_commessa_stato` | no | — | giorni | — | chiamata RPC | Controllo a cron | PNC |
| SAL | Azione: genera bozza SAL | `sal_bozza_aggiorna`, `generale_sal_crea`, `appalto_sal_crea`, `lp_sal_emetti`, `subappalto_sal_da_misure`; edge `suggerisci-sal-ai` | — | no | — | — | — | Permessi per chiamata da servizio non verificati; la creazione della bozza ordinaria avviene dal browser (non ho trovato una RPC «crea») | IP |
| Fatture | Azione: genera bozza fattura | ufficiali: `documento_crea`, `generale_fattura_crea`, `silvio_create_invoice_draft`; azione `crea_fattura` = riga in `invoices` | — | sì ma sulla tabella storica | — | — | — | La bozza del motore non compare nella fatturazione interna, non ha righe né IVA | DUP |
| Fatture | Azione: crea scadenza | rate: `rate_da_modello`; scadenze fattura in `documenti_fiscali.scadenze_pagamento` | — | no (c'è `crea_task`) | — | — | — | Nessuna azione dedicata | M |

## 9.3 Dove agganciarsi

- SAL maturato: trigger che scrive `maturato_il` — `mig/20281007180000_rate_date_da_eventi.sql` (riga del trigger non individuata); modifica bozza `mig/20290822220000_sal_bozza_aggiorna.sql:15`; SAL di contratto `mig/20281031100000_generale_contratto_e_sal.sql:795`.
- Avanzamento 50/75/100: `fn_enqueue_sal_raggiunto` — `mig/20260423200000_mp_final_gap_closure.sql:250-285` (aggiungere l'evento per il motore accanto alla coda WhatsApp).
- Fatture native: nessun emettitore; il modello è `fire_invoice_automation` (`mig/20271225000100_fire_invoice_automation_skip_imported.sql`). Su `documenti_fiscali` l'evento giusto è il cambio di `stato` (bozza → emessa, → pagata, → rifiutata), non l'INSERT (nasce bozza). Rischio fiscale: sola lettura, nessuna scrittura sul documento.
- Scadute: `fn/check-scheduled-triggers/index.ts:538-563` legge solo `invoices`; va affiancata la lettura di `documenti_fiscali.data_scadenza` / `fattura_pagamento_stato`.
- Rate ↔ fatture: `mig/20280925020000_rate_commessa_e_fatture_allineate.sql` (`collega_rata_fattura`, `incassa_fattura_da_rata`); incassi `mig/20290803092000_fattura_incassi_quote_ledger.sql`.
- Ritenute: `ritenute_mature_avvisa` — `mig/20290704100500_avviso_ritenute_importo_in_italiano.sql:29` (aggiungere preavviso ed evento). Rischio fiscale: il registro non è scrivibile da automazione (`mig/20290704100400:5-8`).
- Bozza fattura: `documento_crea` (`mig/20281012090000_documento_crea_nuova_bozza_solo_se_vuota.sql`), `generale_fattura_crea` (`mig/20281105100000_generale_fatture.sql:268`); azione attuale `fn/process-automation/index.ts:3550-3578`. Rischio doppioni: `generale_fatture` blocca la seconda fattura sullo stesso SAL; per le rate ordinarie il blocco equivalente non l'ho verificato.

---

# 10. Sezione 17 — Banca, tesoreria, cash flow

## 10.1 Due anagrafi di fatture emesse, un solo motore che ne guarda una

| Tabella | Cosa contiene | Chi la scrive |
|---|---|---|
| `documenti_fiscali` | fatture **native** (modulo Fatturazione corrente) | interfaccia + RPC |
| `invoices` | fatture **importate** (FIC/Aruba, `external_provider`), righe storiche, bozze create dall'azione `crea_fattura` del motore | `billing-import`, `process-automation` |

I tre trigger del motore guardano **solo `invoices` / `invoice_payments`**:
- `fattura_creata` → trigger DB `trg_fire_invoice_automation` AFTER INSERT su `invoices`, e **salta le importate** (`20271225000100_fire_invoice_automation_skip_imported.sql`: `IF NEW.external_provider IS NOT NULL THEN RETURN NEW`). Quindi oggi scatta di fatto solo per le righe `invoices` senza provider (storiche o bozze create dal motore stesso). **Per le fatture native (`documenti_fiscali`) non esiste nessun emettitore.**
- `pagamento_ricevuto` → `trg_fire_payment_automation` AFTER INSERT su `invoice_payments` (`20270616110000_automation_operational_trigger_emitters.sql:163-196`).
- `fattura_scaduta` → `check-scheduled-triggers/index.ts:537-564`, query su `invoices`.

## 10.2 Quando parte «pagamento ricevuto», via per via

| Via | Fattura nativa (`documenti_fiscali`) | Fattura importata (`invoices`) |
|---|---|---|
| (1) Segnata pagata a mano | `registra_incasso_singolo_idempotente` / `registra_incasso_quote_commesse` (`useMovimentiCassa.ts`, `lib/fatturazione/incassi.ts`) → registro `private.fattura_ledger_*`, movimento di cassa, prima nota, `documenti_fiscali.importo_pagato`. **Nessuna riga in `invoice_payments` → il trigger NON parte** (`20290803092000`: zero occorrenze di `invoice_payments`; `20290811100000:4-5` lo dice esplicitamente) | `registra_incasso_importato_idempotente` (`20290811100000:110`, INSERT `invoice_payments` riga 138) → **parte** |
| (2) Incasso su scadenza/rata | Scadenza generica: `mark_scadenza_paid_con_richiesta` (`20281028060040:69`) scrive `scadenze.paid_amount/status` + `prima_nota_entries`; se la scadenza è di una fattura (`[DOC:`) rifiuta e rimanda alla fattura (riga 126). **Non parte.** Rata di commessa: `order_installments.is_paid` → `orders.deposit_paid/balance_paid` → `execute_automation('payment_received', …)` (`20260217212554:243-250`), che è il **vecchio motore** su tabella `automations`, non `automation_trigger_events`. **Non parte il trigger dell'editor.** | come (1) se passa dalla fattura |
| (3) Riconciliazione bancaria (singola `bank_conferma_ripartizione`, lotto `bank_conferma_lotto`, automatica `tesoreria_conferma_automatica` → `private.tes_conferma_una`) | riga `documento` di `riconcilia_movimento_su_documenti` (`20290419140000:664-695`) → `registra_incasso_atomico` → ledger. **Non parte** | riga `invoice` (`:697-724`): INSERT `bank_reconciliations` + INSERT `invoice_payments` con `reference='recon:<id>'` → **parte, una volta per quota** (un bonifico su 3 fatture = 3 eventi) |
| (4) Import da sistema esterno (FIC) | — | `billing-import/index.ts:296,331,357,374` scrive direttamente `invoices.paid_amount/status`; nessun INSERT in `invoice_payments` → **NON parte**. Idem il write-back `billing-payment-push` (`:263`, update di `invoices`) |

Conseguenza: «Pagamento ricevuto» oggi scatta **solo** per incassi registrati a mano o da banca su fatture **importate**. Per chi fattura col modulo nativo non scatta mai; per chi importa da FIC e segna pagato su FIC non scatta mai. Variabili: `pagamento.id/importo/metodo/fattura_id/data` (più `reference` nel payload, non in catalogo). Nessun nome cliente, nessun residuo, nessun «saldo completo sì/no».

Storno: la cancellazione/annullo di un incasso non emette nulla (il trigger è solo INSERT). Un flusso «grazie per il pagamento» non si ritira se l'incasso viene annullato.

## 10.3 «Fattura scaduta» e «costo in scadenza»

- Guarda le **fatture** (`invoices.due_date`), non le scadenze né le rate, al momento dell'emissione (`avvisoScadenza(inv, oggi)` chiamata senza rate: `check-scheduled-triggers/index.ts:552`). Le rate e le note di credito vengono ricontrollate **solo** dentro l'azione `internal_notification` (`process-automation/index.ts:2582-2600`, legge `scadenze_saldi_operativi` e le NC): le altre azioni (email/WhatsApp/SMS al cliente) non hanno questo secondo controllo — non verificato in dettaglio come risolvano il destinatario per un'entità `invoice`.
- **Considera le importate** (nessun filtro su `external_provider`) e **ignora le native** (`documenti_fiscali` non è letta).
- Esclusi stati `paid/pagata/cancelled/annullata/draft/bozza/credited/void/rejected`, note di credito (TD04/TD08), residuo ≤ 0.
- **Deduplica**: `emitEventOnce` (`:79-92`) con chiave SHA-256 di azienda + evento + fattura + flusso + nodo trigger + configurazione + `due_date`. Parte **una volta sola** per fattura/flusso/configurazione; riparte se cambia `due_date` o la configurazione del nodo. In più il motore blocca la re-iscrizione della stessa entità salvo `allow_reentry` (`process-automation/index.ts:472`).
- **Nessun limite inferiore di data**: alla pubblicazione il flusso prende tutte le fatture scadute da sempre (`.lte("due_date", cutoff)` senza `gte`). Rischio di invio in massa sul pregresso.
- Scala 1/7/15/30/60: possibile solo con N nodi trigger a configurazione diversa (ognuno emette una volta) oppure con attese dentro il flusso; non c'è la variabile «passo».
- `costo_in_scadenza`: legge `company_costs.due_date` con `is_paid=false` (`:495-507`), non `scadenze` né `rate_fornitori` né le fatture ricevute. Stessa deduplica per `due_date`.

## 10.4 Riscontro dei documenti di tesoreria già presenti

`docs/automazioni-tesoreria-cdg.md` — riscontrato sul codice:
- Migrazioni `20290404310000` … `20290404324000` e lotto 9 `202904171000xx`: presenti.
- `tesoreria_esiti`, `tesoreria_esiti_storia`, `tesoreria_iban_verificati`, `tesoreria_paganti_autorizzati`, `tesoreria_riallineo_esterno`, `scadenze_sostituzioni`: in `types.ts`.
- Cron `bank-auto-reconcile-nightly` 06:00 UTC (`20271006000000:15`) → edge `bank-auto-reconcile/index.ts` che chiama nell'ordine `bank_suggerisci_riconciliazioni`, `tesoreria_classifica_movimenti`, `tesoreria_conferma_automatica`, `tesoreria_riallineo_da_fare` + `billing-payment-push {azione:"allinea_banca"}`: confermato riga per riga.
- Interruttore `company_governance_settings.collegamento_automatico`, conferma per conto di `companies.titolare_user_id`, «fermata» senza titolare: confermato (`20290419150100:120-179`).
- Traccia comune `acquisti_collegamento_registra` in `20290404317000`: presente (2 occorrenze). Riga «Incassi e giroconti dalla banca» in `src/components/settings/automazioni/registroAutomatismi.ts:128`, hook `src/hooks/useUltimoEsitoTesoreria.ts`: presenti.
- Schermate `EsitoMovimento.tsx`, `RiferimentiVerificati.tsx`, `ControlliDoppiCard.tsx`: presenti. Test `src/test/security/tesoreriaEsitiRiconciliazione.test.ts`: presente (non eseguito).
- **Più recente del documento, non descritto lì**: cron `tesoreria-classifica-coda` ogni minuto, in-database (`20290701100000:176`); nature `gia_pagata`/`gia_incassata` confermabili in automatico; secondo interruttore `chiusura_senza_fattura_automatica` e `chiusura_spese_bancarie_automatica` (`company_governance_settings`), che fa girare `cassa_regole_applica` + `private.tes_chiudi_senza_fattura` dentro il giro notturno; natura `riba_distinta` (R-RIBA, `20290419140000`); soglia `banca_differenza_max` per azienda.
- «Previsionale 18 fonti, nel browser»: vero ma incompleto — vedi 0.5.

`docs/piano-ai-addebiti-e-automazioni-20261115.md`: è il piano quadro (regole e aree); per quest'area rimanda al documento sopra. Niente da smentire.

## 10.5 Previsionale di cassa: i calcoli esistenti

| Calcolo | Dove | Fonti | Uso |
|---|---|---|---|
| `forecastLedger.ts` (2.517 righe) + `caricaPrevisionale.ts` | browser | 18 fonti, doppioni marcati | pagina Previsionale, Cruscotto, «scaduto da sollecitare» (`incassiScaduti.ts`) — **fa fede** |
| edge `precalcolo-cassa` | server, ma **col token dell'utente** | importa lo stesso `caricaPrevisionale.ts`; cache 5 minuti in `private.precalcolo_cassa` (per utente+sessione) | solo acceleratore del browser; non esiste una versione «per azienda» lanciabile da cron |
| `get_cash_flow_forecast` (`20281024110000:116`) | RPC | `bank_accounts` + `invoices` + `scadenze` | `Tesoreria.tsx` |
| `silvio_cashflow_forecast_90d` (`20281019290000:163`) + `silvio_detect_cashflow_alerts` (`20260505010000:278`) | RPC, cron Silvio | `bank_accounts`, `rate_da_incassare`, `fatture_ricevute`, `employees` | avvisi Silvio «cassa critica» |
| blocco «Cash Flow Alert» in `check-scheduled-triggers/index.ts:1005-1105` | edge giornaliera | `order_installments` − `company_costs` del mese dopo | notifica `cash_flow_alert` in `lifecycle_notifications` |
| `ai-cashflow-forecast-builder` → `cashflow_forecast_snapshots` | edge | 3 scenari | cron: non verificato |

I cinque numeri possono divergere (il file `incassiScaduti.ts` documenta già un caso con tre valori diversi). Un trigger «liquidità prevista sotto soglia» deve scegliere una fonte sola.

## 10.6 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Banca | Movimento importato (estratto CSV/AI) | INSERT `bank_transactions` (`source`, `external_transaction_id`) da `BankStatementImportDialog.tsx` + edge `ai-bank-statement-parser`; entra nella coda `private.tesoreria_classifica_coda` | nessuno nel motore | classificazione automatica ogni minuto (cron in-DB) | — | id, importo, data, causale, controparte, IBAN, conto | `bankMovementWorkspace.test.tsx` | manca l'emettitore verso `automation_trigger_events`; un evento per riga sarebbe troppo (centinaia per import): serve un evento **per lotto** | mancante |
| Banca | Movimento ricevuto da integrazione | sync `bank-distyra` (cron `bank-distyra-twice-daily` 05,06,16,17 → `bank_sync_enqueue` → `bank_sync_runs`), log in `bank_sync_logs` (`transactions_fetched`) | nessuno | idem | — | giro, conto, n. movimenti | `distyraHandlers.test.ts` | evento «giro concluso con N movimenti nuovi» non emesso; dato presente in `bank_sync_runs.movements` | mancante |
| Banca | Incasso non riconosciuto | `tesoreria_esiti.esito='da_gestire'` su movimento `credit`; `tesoreria_aperti_vecchi(azienda, giorni)` conta i vecchi | nessuno | proposta/elenco in Tesoreria | esito, natura, `mancanti[]` | `risultato` jsonb (motivi, mancanti, candidati) | `tesoreriaEsitiRiconciliazione.test.ts` | i dati ci sono tutti (`tesoreria_esiti` + `_storia`); manca solo l'emissione. Agganciarsi al cambio di esito, non al movimento | presente ma non collegato |
| Banca | Pagamento non riconosciuto | come sopra su `debit` | nessuno | idem | idem | idem | idem | idem | presente ma non collegato |
| Banca | Movimento potenzialmente duplicato | import: unicità su `external_transaction_id`; RPC `bank_movimenti_simili(p_company,p_tx)`; controllo `cdg_controllo_doppi` → `prima_nota_doppia`, `movimento_oltre_importo` | nessuno | pannello CdG «Niente contato due volte» | — | tipo rilievo, documenti, importo | test UI lato movimento | manca un rilevatore di doppione fra estratto caricato a mano e stesso movimento arrivato dall'integrazione (id esterni diversi): non verificato se esista | implementato parzialmente |
| Banca | Movimento senza categoria | `bank_transactions.category` / `cassa_voce_id` nulli; RPC `cassa_movimenti_da_classificare`; regole `bank_categorization_rules` + `cassa_regole_applica`; edge `bank-categorize-ai` | nessuno | regole automatiche se `chiusura_senza_fattura_automatica` | — | movimento, voce suggerita | non verificato | conteggio disponibile lato server; nessun evento né report | presente ma non collegato |
| Banca | Movimento senza commessa | `bank_transaction_contexts` (kind/target), `tesoreria_esiti.risultato.ripartizione_da_completare`, `commesse[]` | nessuno | — | — | commesse e quote | test esiti | dato presente; nessun evento | presente ma non collegato |
| Banca | Movimento senza documento | `reconciliation_status in (pending,suggestion,parziale)` e `chiuso_senza_documento IS NULL`; `chiudi_movimento_senza_fattura`; `tesoreria_spese_bancarie_aperte` | nessuno | chiusura automatica opzionale (spese bancarie, tributi, stipendi) | — | movimento, natura | test esiti | idem | presente ma non collegato |
| Banca | Incasso superiore al previsto | natura `eccedenza` (resto da qualificare) nell'esito | nessuno | proposta | — | `differenza` | test esiti | solo come esito del singolo movimento | presente ma non collegato |
| Banca | Incasso inferiore al previsto | natura `parziale`, `differenza` (≤ soglia `banca_differenza_max`) | nessuno | proposta di quota parziale; `private.bank_register_difference` | — | residuo, quota | test esiti | idem | presente ma non collegato |
| Banca | Pagamento duplicato sospetto | guardia `private.tes_spesa_da_banca_non_doppia` su `company_costs` (blocca il caso verificato, avvisa il plausibile); `cdg_controllo_doppi` → `spesa_da_banca_su_debito_aperto`, `documento_oltre_totale` | nessuno | blocco/avviso | — | costo, debito aperto | test esiti | copre «costo doppio», non «stesso bonifico pagato due volte allo stesso fornitore» | implementato parzialmente |
| Banca | Bonifico respinto / storno | natura `storno` (R-STORNO: segno opposto entro 60 giorni + parola chiave) | nessuno | proposta | — | movimento originario | test esiti | riconosciuto ma non lega/riapre la partita in automatico (non verificato) | presente ma non collegato |
| Banca | Addebito ricorrente variato | `tesoreria_controparti_apprese`; costi ricorrenti in `company_costs.recurrence*` (generati da `generate-recurring-costs` e dal blocco in `check-scheduled-triggers:1108+`) | nessuno | — | — | — | — | nessun confronto fra addebito atteso e addebito reale | mancante |
| Tesoreria | Saldo sotto soglia | `bank_accounts.current_balance`, `available_balance`, `balance_updated_at`; regola salvabile in `bank_alert_rules` (`balance_below`) | nessuno | — | — | conto, saldo | — | **la regola si salva ma nessuno la valuta**: `bank_alert_rules` è letta solo da `BankAlertRules.tsx` (ricerca negativa su edge e migrazioni). Lo stesso vale per `large_debit`, `unreconciled_days`, `connection_expiring` | presente ma non collegato |
| Cash flow | Liquidità prevista sotto soglia | tre avvisi diversi: `cash_flow_alert` (mese dopo < 0, `check-scheduled-triggers:1005`), Silvio `cashflow_critical_forecast` (90 giorni), `ai-cashflow-forecast-builder` (scenario peggiore) | nessuno nel motore | notifica interna | soglia fissa a zero | saldo minimo, settimana critica | — | tre fonti non allineate fra loro e con il Previsionale; nessuna soglia configurabile | duplicato |
| Cash flow | Scadenze a 7/15/30 giorni oltre la disponibilità | browser: `forecastLedger.ts`; server: `scadenzario_fonti`, `scadenze_saldi_operativi`, `rate_da_incassare`, `v_riba_fornitori`, saldi conti | nessuno | — | — | — | `forecastDataset.test.ts` | il confronto «uscite entro N giorni > saldo disponibile» non esiste lato server | richiede funzionalità preliminare |
| Cash flow | Concentrazione incassi su un cliente | calcolo nel browser (`src/lib/indicatoriGuida.ts`, `controlloGestione/interpreter.ts`) | nessuno | — | — | — | — | nessuna versione server | richiede funzionalità preliminare |
| Cash flow | Crediti oltre soglia | server: `rate_da_incassare(p_company)`, `scadenze_saldi_operativi` (direction `entrata`), `fattura_pagamento_stato`, `get_scadenzario_summary` | nessuno | — | — | residuo per cliente/fattura | — | serve una RPC di riepilogo per soglia + emettitore | presente ma non collegato |
| Cash flow | Debiti fornitori oltre soglia | `rate_fornitori`, `fatture_ricevute_pagamento`, `scadenzario_rate_fornitori`, `private.distinta_pagamenti_partite` | nessuno | — | — | residuo per fornitore | — | idem | presente ma non collegato |
| Riconciliazione | Proposte | `bank_suggerisci_riconciliazioni`, `bank_proposte_movimento`, `tesoreria_classifica_movimenti` | fuori editor: cron notturno + cron al minuto | proposta | — | — | test esiti | già automatico; nel motore servirebbe solo come azione «rilancia analisi» | già implementato e verificato |
| Riconciliazione | Affidabilità bassa | `tesoreria_esiti.esito in ('scelta','conflitto')`, `candidati[].forza='debole'`, `conflitti[]` | nessuno | — | esito/forza | motivi e conflitti leggibili | test esiti | dato presente; nessun evento | presente ma non collegato |
| Riconciliazione | Conferma automatica | `tesoreria_conferma_automatica` (interruttore `collegamento_automatico`, per conto del titolare); storia `confermato_auto`/`confermato_clic`/`errore_auto` | fuori editor | registra incasso/giroconto | solo esito `automatico` ricalcolato, un candidato forte, residuo esatto | — | test esiti, `impostazioniAutomazioni.test.tsx` | **non emette `pagamento_ricevuto` per le native** (vedi 0.2) | già implementato e verificato |
| Riconciliazione | Riallineo gestionale esterno | `tesoreria_riallineo_esterno` (tentativi ≤ 20, `ultimo_errore`) | fuori editor | `billing-payment-push allinea_banca` | — | fattura, errore | — | il fallimento dopo 20 tentativi non avvisa nessuno (non verificato) | implementato parzialmente |
| Prima nota | Registrazione | `prima_nota_entries` (trigger di cattura dagli incassi), `prima_nota_registra_divisa`, `prima_nota_modifica` | nessuno | — | — | — | test prima nota | non serve un trigger per riga | non necessario |
| Scadenzario attivo | Scadenza cliente imminente/scaduta | `scadenze` (direction, status, `paid_amount`, `alert_sent_at`), vista `scadenze_saldi_operativi`, `check_overdue_and_upcoming_scadenze` | nessuno (il motore guarda `invoices.due_date`) | edge `check-scadenze-alerts` senza cron | — | — | — | l'edge c'è ma non gira; `scadenza_alert_prefs` vuota secondo `20280903200001:171` (non verificato) | presente ma non collegato |
| Scadenzario passivo | Costo in scadenza | `company_costs.due_date` | `costo_in_scadenza` | azioni generiche | giorni di preavviso | costo.id/importo/descrizione | — | non guarda `scadenze`, `rate_fornitori`, fatture ricevute a rate; manca fornitore e metodo | implementato parzialmente |
| Scadenzario passivo | Uscita in arrivo | `v_uscite_stato` → notifica `uscita_preavviso` (`crea_notifiche_uscite_in_arrivo`) | fuori editor | notifica interna | — | — | — | cron non verificato | implementato parzialmente |
| Banca | Collegamento bancario scaduto | `bank_connections.expires_at`, `status` (`linked/pending/error/expired/disconnected`), `distyra_renewals` / `distyra_renew` | nessuno | — | — | banca, scadenza consenso | `distyraBankConnections.test.tsx` | nessuno avvisa prima della scadenza (regola `connection_expiring` non valutata) | presente ma non collegato |
| Banca | Sincronizzazione fallita | `bank_sync_runs.status='failed'` + `error_message`; `bank_sync_logs.status='error'`; `bank_connections.error_message` (`bank-distyra/index.ts:664-677`) | nessuno | banner in pagina `AvvisoImportBanca.tsx` | — | banca, errore | — | si vede solo aprendo la Tesoreria; nessuna notifica | presente ma non collegato |
| Banca | Dati bancari non aggiornati | `bank_connections.last_sync_at`, `bank_accounts.balance_updated_at` | nessuno | — | — | ore dall'ultimo giro | — | nessun controllo «fermo da N ore» | presente ma non collegato |
| Scadenzario | Quadratura RiBa/RID contro banca | `scadenzario_quadratura`, allarme `ops_quadratura_allarme` via `ops-canarino/quadratura.ts` (email al titolare, promemoria giornaliero) | fuori editor | email + rapporto del mattino | soglie `quadratura_soglie` | scarto per distinta | — | già coperto fuori editor; non duplicarlo nel motore | già implementato e verificato |

## 10.7 Matrice — azioni candidate (banca, distinte, crediti)

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Azione | Proponi riconciliazione | — | — | `bank_suggerisci_riconciliazioni(p_company)`, `tesoreria_classifica_movimenti(p_company,p_limite,p_anteprima)`; edge `bank-auto-reconcile` (accetta `company_id` con segreto cron) | — | n. proposte, esiti | test esiti | richiamabile da servizio: sì. Già gira da solo | già implementato e verificato |
| Azione | Richiedi verifica amministrativa | — | — | `crea_task` / `internal_notification` del motore | — | — | — | basta l'azione generica; manca il collegamento dell'attività al movimento (`collegamentiDelFlusso` conosce solo contatto, opportunità, commessa, ticket, costo: `process-automation/index.ts:1738-1748`) | implementato parzialmente |
| Azione | Crea sollecito | — | — | `dunning_pianifica` (service_role) scrive l'azione; `silvio_tool_invia_sollecito_pagamento` accoda un messaggio generico | — | — | `sollecitiPianificati.test.ts` | manca l'esecutore che invia e segna `executed_at`; manca il testo per passo per le aziende (`dunning_email_templates` è della piattaforma) | presente ma non collegato |
| Azione | Aggiorna previsione di cassa | — | — | nessuna versione per azienda: `precalcolo-cassa` vuole il token dell'utente | — | — | `precalcoloCassa.test.ts` | il calcolo è TypeScript puro e si importa già in Deno; serve un ingresso con service role + regole di visibilità esplicite | richiede funzionalità preliminare |
| Azione | Report di tesoreria | — | — | pezzi lato server: `tesoreria_aperti_vecchi`, `scadenzario_quadratura`, `cdg_controllo_doppi`, `tesoreria_stato_automatismo`, `get_scadenzario_summary` | — | — | — | nessuna funzione che li componga; molte RPC controllano `auth.uid()` (da verificare una per una se accettano service role) | implementato parzialmente |
| Azione | Proposta priorità pagamenti | — | — | `distinta_pagamenti_proposte(p_company, p_fino_al, p_limite)` | — | partite, residui, problemi | — | solo `authenticated` | presente ma non collegato |
| Azione | Richiedi approvazione pagamento | — | — | `distinta_pagamenti_crea` (bozza) → notifica a chi ha `operazioni_puo_approvare` → `distinta_pagamenti_approva` | — | — | — | il motore non può creare la bozza (grant); l'approvazione deve restare umana | presente ma non collegato |
| Azione | Report movimenti non classificati | — | — | `cassa_movimenti_da_classificare`, `tesoreria_aperti_vecchi`, select su `tesoreria_esiti` per esito | — | — | — | manca il componitore e l'invio | implementato parzialmente |
| Azione | Genera proposta distinta | — | — | passive: `distinta_proposta(movimento)`; pagamenti: `distinta_pagamenti_proposte` | — | — | — | per le RiBa attive non esiste | implementato parzialmente |
| Azione | Valida dati | — | — | `private.distinta_pagamenti_problemi(fatture[])`, `pagamenti_verifiche_fornitori`, `fornitori_iban_storico.confermato` | — | — | — | funzioni private, non esposte al servizio | presente ma non collegato |
| Azione | Genera file | — | — | CSV nel browser (`exportToCSV`) | — | — | — | nessun generatore server, nessun formato bancario | mancante |
| Azione | Registra esito | — | — | `chiudi_effetto_quote_commesse` / `effetto_segna_esito` (utente) | — | — | test UI | scrive denaro (prima nota): deve restare con conferma umana | presente ma non collegato |
| Azione | Aggiorna scadenzario | — | — | `mark_scadenza_paid_con_richiesta` (accetta `service_role`, idempotente su `p_request`), `scadenza_modifica_manuale`, `scadenza_documento_data_concordata` | — | — | — | registrare un pagamento da un flusso è un rischio: va limitato a «sposta data» e «aggiungi nota» | presente ma non collegato |
| Azione | Avvia recupero credito | — | — | nessuna: mancano stato, storico e responsabile sul credito | — | — | — | — | richiede funzionalità preliminare |

## 10.8 Dove agganciarsi

1. **Emettitore unico degli incassi (priorità 1).** Il punto dove native e importate convergono è il registro `private.fattura_ledger_eventi` / la funzione `private.fattura_ledger_registra` (`supabase/migrations/20290803092000_fattura_incassi_quote_ledger.sql:19,53`) per le native, e `invoice_payments` per le importate. Per coprire le native serve un emettitore lì (o un trigger su `documenti_fiscali.importo_pagato`). Dati disponibili: documento, importo in centesimi, quote per commessa, chi, richiesta idempotente. Rischi: (a) **doppio evento** sulle importate se si aggiunge un emettitore comune senza spegnere `trg_fire_payment_automation` (`20270616110000:193-196`); (b) un bonifico cumulativo produce N eventi → N messaggi di ringraziamento allo stesso cliente: serve `dedup_key` per movimento bancario o per richiesta; (c) lo storno (`private.fattura_ledger_storna`, `:130`) deve emettere l'evento contrario o fermare i flussi in attesa.
2. **Import FIC senza evento.** `supabase/functions/billing-import/index.ts:296,318-374`. Se si vuole «pagamento ricevuto» anche qui, va emesso solo quando `paid_amount` **aumenta** rispetto alla riga esistente e solo per fatture non storiche (`campiEmessaStorica`, `:318`): un primo import di anni di fatture pagate altrimenti manderebbe migliaia di eventi.
3. **Esiti di tesoreria come sorgente di eventi.** Tabella `tesoreria_esiti_storia` (colonne `evento`, `esito`, `natura`, `regola`, `impronta`, `da`, `il`): è già un registro append con chiave `(transaction_id, impronta, evento)`. Punto di scrittura: `tesoreria_classifica_movimenti` e `private.tes_conferma_una` (`20290404324000_tesoreria_revisione_finale.sql`, poi `20290419150100:120-179`). Un emettitore su INSERT in `_storia` darebbe: incasso/pagamento non riconosciuto (`da_gestire`), conflitto, scelta, confermato in automatico, errore della conferma. Rischi: volume (la coda gira ogni minuto, `20290701100000:176`) → emettere solo sul **cambio** di esito e raggruppare per azienda/giorno; lock aziendale 3101/2810 già preso dal classificatore: l'INSERT dell'evento deve stare nella stessa transazione senza chiamate HTTP.
4. **Regole di avviso bancarie già configurabili ma mute.** `src/components/tesoreria/BankAlertRules.tsx:18-23` scrive `bank_alert_rules` (`balance_below`, `large_debit`, `unreconciled_days`, `connection_expiring`, con `notify_email`/`notify_inapp`). Manca il valutatore. Il posto naturale è la fine del giro di sincronizzazione (`supabase/functions/bank-distyra/index.ts:592-610`, dopo l'aggiornamento di `last_sync_at`) per saldo e addebito grande, e un controllo giornaliero in-database per consenso in scadenza (`bank_connections.expires_at`) e non riconciliati (`tesoreria_aperti_vecchi`). Rischio: l'utente oggi crede che queste regole funzionino.
5. **Sincronizzazione fallita / dati non aggiornati.** Scritture in `bank-distyra/index.ts:664-677` (`bank_sync_runs.status='failed'`, `bank_sync_logs.status='error'`, `bank_connections.error_message`). Oggi lo legge solo `src/components/tesoreria/AvvisoImportBanca.tsx:19-45`. Aggancio: stesso punto, con deduplica per connessione e per giorno (il cron gira 4 volte al giorno: senza deduplica 4 avvisi).
6. **Previsione di cassa lato server.** `supabase/functions/precalcolo-cassa/index.ts:4-7` importa `src/lib/finance/caricaPrevisionale.ts`: il modulo gira già in Deno. Per un trigger «liquidità sotto soglia / scadenze oltre la disponibilità» serve un ingresso da cron con service role. Rischi: prestazioni (18 fonti per azienda; il limite vero è la CPU del worker, vedi `CLAUDE.md` «Cron e pg_net») → a rotazione con tetto per giro; **visibilità** (il calcolo oggi rispetta i permessi di chi guarda: un report da cron vede tutto e va mandato solo a chi può vedere tutto). Non usare `get_cash_flow_forecast` né il blocco di `check-scheduled-triggers:1005-1105` come fonte: sono calcoli più poveri e darebbero numeri diversi dalla pagina.
7. **Avvisi di cassa doppi.** `check-scheduled-triggers/index.ts:1005-1105` (`cash_flow_alert`) e `silvio_detect_cashflow_alerts` (`20260505010000:278-318`) dicono la stessa cosa con due conti. Prima di aggiungere un trigger nel motore, sceglierne uno.
8. **Costi ricorrenti generati due volte?** `check-scheduled-triggers/index.ts:1108-1180` e l'edge `generate-recurring-costs` (cron `generate-recurring-costs-monthly`) fanno lo stesso lavoro con upsert su `(company_id,name,due_date)`: l'upsert evita il doppione, ma ogni costo generato emette `cost_registered` → un flusso «costo registrato» scatta anche per le occorrenze automatiche (fino a 3 mesi avanti).

---

# 11. Sezione 18 — RiBa, SDD, distinte

## 11.1 Cosa esiste davvero

Esiste solo il **lato passivo e la registrazione dell'effetto**, non la presentazione all'incasso:
- **RiBa/RID passive** (addebitate dalla banca): vista `v_riba_fornitori` (`20281029235000:50`), avviso giornaliero `riba_avvisa_in_arrivo` (cron `riba-avviso-in-arrivo` 06:15, `20281105440000:27,87`, deduplica in `riba_avvisi`), quadratura contro la banca (`riba_quadratura_distinte`, `scadenzario_quadratura`, `20290707810000`), abbinamento distinta→rate (`distinta_proposta` / `distinta_abbina` / `distinta_disfa`, `20290707820000:37,147,235`), documenti della distinta (`distinta_documenti`, `distinta_effetti_documento`, `distinta_correzioni`), registro (`distinte_registro`), insoluti letti dall'estratto conto (`distinte_insoluti`, `20290819130000:54`), export CSV del periodo (`distinte_export`).
- **Distinte di pagamento fornitori** (bonifici da disporre): `private.distinte_pagamenti_fornitori` + `_righe`, stati `bozza → approvata → annullata`, RPC `distinta_pagamenti_proposte/crea/approva/esporta/annulla` (`20290504114000:140-289`). L'export è un **CSV** fatto dal browser (`DistintePagamenti.tsx:117-124`). Le RPC sono **revocate a `service_role`** e richiedono `auth.uid()` + `private.operazioni_puo_approvare`.
- **Effetti** (`effetti_pagamento`, `20290702100000:9-41`): tipo `assegno|riba|rid`, direzione `emesso|ricevuto`, stato `in_attesa|pagato|insoluto|annullato`, agganciato a una scadenza, un costo o un documento. RPC `registra_effetto`, `chiudi_effetto(_quote_commesse)`, `effetto_segna_esito`, `effetti_elenco`, `storna_effetto_incasso`. È un **registro manuale** dell'effetto e del suo esito.
- **Assenti** (ricerca su `src`, `supabase/functions`, `supabase/migrations`): generazione di file CBI/SEPA (`pain.001`, `pain.008`), distinta di **presentazione** RiBa attive, mandati SDD (nessuna tabella, nessun campo), stati «presentata/accettata/esportata/validata», importazione degli esiti dalla banca, IBAN/ABI-CAB d'appoggio del cliente per RiBa.

## 11.2 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| RiBa passive | Scadenza RiBa imminente | `v_riba_fornitori.stato='in_arrivo'`; `riba_avvisa_in_arrivo()` ogni giorno, 5 giorni prima, una notifica per azienda, deduplica `riba_avvisi` | fuori editor | notifica agli amministratori | — | n. effetti, totale, prima data, fornitori | non verificato | già gestito; nel motore sarebbe un doppione dell'avviso | già implementato e verificato |
| RiBa attive | Pronta per presentazione | nessuno: `effetti_pagamento` nasce già «in attesa», non c'è lo stato «da presentare» | — | — | — | — | — | manca il concetto di presentazione | mancante |
| RiBa attive | Dati bancari mancanti | nessuno: nessun campo ABI/CAB/IBAN d'appoggio del cliente per RiBa | — | — | — | — | — | — | richiede funzionalità preliminare |
| RiBa attive | Già in distinta | nessuno: non esiste la distinta di presentazione | — | — | — | — | — | — | richiede funzionalità preliminare |
| Distinta pagamenti fornitori | Generata | `distinta_pagamenti_crea` → stato `bozza` | nessuno | — | — | id, totale, fino_al | non verificato | nessun evento; RPC non chiamabili dal motore (revocate a `service_role`, richiedono utente) | presente ma non collegato |
| Distinta pagamenti fornitori | Validata / approvata | `distinta_pagamenti_approva` → `approvata` (controlla residui, verifiche fatture `pagamenti_verifiche_fornitori`, permesso `operazioni_puo_approvare`) | nessuno | — | — | chi, quando | non verificato | idem; è il punto giusto per «richiedi approvazione pagamento» | presente ma non collegato |
| Distinta pagamenti fornitori | Esportata | `distinta_pagamenti_esporta` restituisce righe; CSV fatto dal browser | nessuno | — | — | — | — | l'esportazione non lascia traccia (nessuna colonna `esportata_il`); nessun file bancario (CBI/SEPA) | implementato parzialmente |
| Effetti | Esito ricevuto | `effetti_pagamento.stato` cambia con `chiudi_effetto` / `effetto_segna_esito` (a mano) | nessuno | — | — | effetto, esito, data | `effettiAssegni.test.tsx` | esito inserito a mano; nessuna lettura dall'estratto conto per gli effetti attivi | presente ma non collegato |
| Effetti / RiBa passive | Insoluto | attivo: `effetti_pagamento.stato='insoluto'` (a mano). Passivo: `distinte_insoluti` legge l'estratto conto e separa capitale e commissione | nessuno | registro distinte | — | importo, distinta, commissione | non verificato | due fonti non collegate; nessun evento. Per l'attivo l'insoluto non riapre il sollecito | presente ma non collegato |
| Effetti | Incasso parziale | un effetto copre una quota (`residuoLibero` in `useEffetti.ts`), più effetti sulla stessa fonte | nessuno | — | — | residuo libero | test UI | — | presente ma non collegato |
| SDD | Mandato mancante / revocato | nessuno: nessuna tabella o campo mandato | — | — | — | — | — | — | richiede funzionalità preliminare |
| SDD | Addebito respinto | passivo: riconoscibile solo come storno/insoluto nell'estratto. Attivo: `effetti_pagamento` tipo `rid` stato `insoluto` a mano | nessuno | — | — | — | — | — | richiede funzionalità preliminare |
| File bancari | Generazione CBI / SEPA XML | nessuno | — | — | — | — | — | assente in tutto il repository | mancante |

## 11.3 Dove agganciarsi

1. **Insoluto passivo → evento.** `public.distinte_insoluti` (`supabase/migrations/20290819130000_distinte_insoluti_export_chi.sql:54`) legge già l'estratto conto e separa capitale e commissione. Aggancio: nel classificatore, quando la natura del movimento è insoluto (`20290701200000_tesoreria_natura_da_causale.sql`). Rischio: la stessa causale appare su capitale e commissione → due eventi per un insoluto.
2. **Esito dell'effetto attivo → evento.** `public.effetto_segna_esito` (`20290702100000_effetti_pagamento.sql:181-211`) è il solo punto in cui `stato` cambia. Dati: tipo, direzione, importo, fonte (scadenza/costo/documento), data esito. Rischio: `chiudi_effetto` con esito `pagato` registra anche l'incasso → se si aggiunge l'emettitore degli incassi (2.A.1) e quello dell'effetto, il cliente riceve due messaggi.
3. **Distinta pagamenti fornitori.** `distinta_pagamenti_crea/approva/esporta` (`20290504114000:159,212,257`). Per «richiedi approvazione» basta un emettitore sul cambio di `stato` di `private.distinte_pagamenti_fornitori`. **Non** dare al motore la possibilità di approvare o esportare: le funzioni sono volutamente chiuse al servizio (`:300-309`) e legate a `private.operazioni_puo_approvare`. Manca la traccia dell'esportazione (nessuna colonna): due persone possono scaricare e disporre la stessa distinta → pagamento doppio.
4. **RiBa passive in arrivo.** Già gestite da `riba_avvisa_in_arrivo` (`20281105440000:27`). Un trigger nel motore sarebbe un secondo avviso sugli stessi effetti: se lo si vuole, riusare `riba_avvisi` come deduplica.
5. **RiBa attive, SDD, file bancari.** Niente a cui agganciarsi: servono prima anagrafica bancaria del cliente, mandato, distinta di presentazione con stati e un generatore di file. Finché non c'è, le voci «pronta per presentazione / validata / esportata / mandato revocato» non sono automatizzabili.

---

# 12. Sezione 19 — Recupero crediti

## 12.1 Cosa esiste davvero

- `dunning_policies` (per azienda: `step_days`, `preferred_channels`, `enable_auto_voice_call`, `enable_legal_letter`) e `dunning_actions` (passo, canale, tono, `scheduled_at`, `executed_at`, `outcome`, `customer_response`, `paid_at`).
- `dunning_pianifica(p_company_id, p_max)` (`20280905100002:34`): calcola il passo dovuto per ogni fattura `invoices` scaduta e scrive l'azione con `executed_at NULL`; indice unico `(invoice_id, step_n)`. **Solo `service_role`, non la chiama nessuno** (nessun cron, nessuna edge, nessuna pagina: ricerca negativa). Nessuno esegue le azioni pianificate. Guarda `invoices`, non `documenti_fiscali`.
- `process-dunning` + `dunning_attempts` + `dunning_email_templates` + `v_insoluti`: sono i **solleciti della piattaforma** sugli abbonamenti (`subscription_invoices`), non quelli delle aziende ai loro clienti. Stesso nome, altra cosa.
- Solleciti manuali: pulsante «Sollecita» precompilato in `OrderDetail.tsx:1022-1804`, `CommittenteDetail.tsx:836`, `CompanyCustomerDetail.tsx:375`, modello «Sollecito pagamento» in `useMessageTemplates.ts:50`. Strumento di Silvio `silvio_tool_invia_sollecito_pagamento` (`20270614120000:27`): accoda un messaggio generico in `silvio_outbound_enqueue`, senza guardare residuo o stato.
- Automatici verso il cliente finale: cron `cliente-rate-promemoria` 07:03 → `cliente_notifica_invia('rate')` → edge `cliente-notifica` (rate di commessa a 6-7 giorni e scadute da ≤ 3 giorni, una volta per rata in `cliente_avvisi`). Riguarda `order_installments`, non le fatture.
- Avvisi interni: `crea_notifiche_rate_in_arrivo` (cron `rate-preavviso-daily`, tipi `rata_preavviso`/`rata_scaduta`, `20280903180000:133,207`); `crea_notifiche_uscite_in_arrivo` (`20280903200001:174`).
- `check-scadenze-alerts` (email da `scadenza_alert_prefs`): l'edge esiste ma **non ha un cron** (lo dice anche `20280903200001:170`); non l'ho trovata schedulata.
- **Assenti**: promessa di pagamento, piano di rientro, contestazione della fattura, limite di credito del cliente (`credit_limit` esiste solo su `suppliers`: è il fido che il fornitore concede all'azienda), affidamento a legale come stato, sospensione dei solleciti decisa dal responsabile. L'unica cosa vicina a una promessa è `scadenza_documento_data_concordata` (`20290810006000:32`): data di pagamento concordata, letta da promemoria e previsioni, senza esito «rispettata/non rispettata».

## 12.2 Matrice

| Modulo | Funzionalità | Evento oggi | Trigger | Azione | Condizione | Variabili | Test | Gap | Classificazione |
|---|---|---|---|---|---|---|---|---|---|
| Crediti | Fattura in scadenza (prima della data) | nessuno per le fatture; per le rate di commessa `cliente-notifica` (6-7 giorni prima) e `rata_preavviso` interno | nessuno | email al cliente (solo rate) | — | — | — | per le fatture manca del tutto; due automatismi sulle rate già attivi → rischio doppia email se si aggiunge un flusso | implementato parzialmente |
| Crediti | Fattura scaduta da 1/7/15/30/60 giorni | `check-scheduled-triggers:537-564` su `invoices` | `fattura_scaduta` | azioni generiche; `internal_notification` ricontrolla residuo, rate, NC | giorni dopo scadenza | fattura.id/numero/totale/cliente/email/giorni_scaduta | — | **ignora le fatture native**; nessun residuo fra le variabili; nessun limite inferiore di data; una emissione per configurazione | implementato parzialmente |
| Crediti | Scala di solleciti per passo | `dunning_pianifica` scrive `dunning_actions` (passo, canale, tono) | nessuno | nessuna: le azioni restano con `executed_at NULL` | `dunning_policies.enabled` | passo, canale, tono | `sollecitiPianificati.test.ts` | nessuno la chiama, nessuno esegue; guarda solo `invoices`; `customer_id` sempre nullo per incompatibilità di chiavi | presente ma non collegato |
| Crediti | Cliente con più insoluti | calcolabile da `invoices` / `documenti_fiscali` / `scadenze_saldi_operativi`; `silvio_tool_storico_pagamenti` (analisi per cliente) | nessuno | — | — | n. fatture scadute, totale | — | nessuna RPC di riepilogo per cliente; identità del cliente su tre modelli (`client_id` contatto CRM, `anagrafica_id`, `cliente_snapshot`) | richiede funzionalità preliminare |
| Crediti | Cliente oltre limite di credito | nessuno: nessun campo limite sul cliente | — | — | — | — | — | — | richiede funzionalità preliminare |
| Crediti | Promessa di pagamento registrata | solo `scadenza_documento_data_concordata` (nuova data operativa) | nessuno | — | — | data concordata | non verificato | manca importo promesso, chi, canale, esito | implementato parzialmente |
| Crediti | Promessa non rispettata | nessuno | — | — | — | — | — | — | richiede funzionalità preliminare |
| Crediti | Piano di rientro concordato | nessuno (si può simulare ripianificando le rate: `rate_scadenze_fattura`, `order_rate_sostituisci`, senza stato «piano») | — | — | — | — | — | — | richiede funzionalità preliminare |
| Crediti | Rata del piano non pagata | nessuno come piano; per le rate normali `v_rate_commessa_stato.stato_incasso='scaduta'` → notifica `rata_scaduta` | fuori editor | notifica interna | — | — | — | — | richiede funzionalità preliminare |
| Crediti | Contestazione ricevuta | nessuno sulle fatture emesse (le «contestazioni» nel codice sono su misure ditta e SAL subappalto) | — | — | — | — | — | — | richiede funzionalità preliminare |
| Crediti | Incasso parziale | native: `fattura_pagamento_stato.stato_pagamento`, `importo_residuo`; importate: `invoices.paid_amount < total` | `pagamento_ricevuto` (solo importate, vedi 0.2) | azioni generiche | importo minimo | pagamento.* (senza residuo) | — | il trigger non distingue parziale da saldo | implementato parzialmente |
| Crediti | Incasso completo | native: `documenti_fiscali.pagato_at`; importate: `invoices.status='paid'` | idem | idem | — | idem | — | idem; per le native nessun evento | implementato parzialmente |
| Crediti | Affidato a legale | solo configurazione `dunning_policies.enable_legal_letter` e canale `letter_legal`; nessuno stato sulla fattura | nessuno | — | — | — | — | — | richiede funzionalità preliminare |
| Crediti | Arresto: pagata | dato presente (vedi sopra) | — | — | sì | — | — | il motore non ha una condizione «fattura ancora aperta» per email/WhatsApp; solo `internal_notification` ricontrolla | implementato parzialmente |
| Crediti | Arresto: contestata | dato assente | — | — | no | — | — | — | richiede funzionalità preliminare |
| Crediti | Arresto: piano approvato | dato assente | — | — | no | — | — | — | richiede funzionalità preliminare |
| Crediti | Arresto: sospesa dal responsabile | dato assente (esiste solo `dunning_policies.enabled` per tutta l'azienda; commessa cestinata sospende i solleciti a video) | — | — | no | — | — | serve un flag per fattura o per cliente | richiede funzionalità preliminare |
| Crediti | Sollecito manuale | pulsanti «Sollecita» e modello email | — | apertura bozza | — | — | — | non lascia una traccia strutturata («sollecitata il», n. solleciti): `StoricoEmailDocumento.tsx` mostra le email del documento (dettaglio non verificato) | implementato parzialmente |
| Motore | `fattura_creata` | INSERT su `invoices` senza provider | `fattura_creata` | — | importo minimo | fattura.* | — | non scatta per native né importate; l'azione `crea_fattura` scrive proprio in `invoices` → un flusso `fattura_creata → crea_fattura` si richiama da solo | implementato parzialmente |
| Motore | Azione `crea_fattura` | `process-automation/index.ts:3550-3577`: INSERT bozza in `invoices` | — | `crea_fattura` | — | fattura_id | — | crea la bozza nella tabella sbagliata rispetto al modulo nativo (`documenti_fiscali`): se la bozza sia visibile nell'interfaccia non è verificato | implementato parzialmente |

## 12.3 Dove agganciarsi

1. **Fonte unica dello scaduto.** Lato server la vista che unisce native, importate, rate e note di credito è `public.scadenze_saldi_operativi` (`20290830200100_scadenzario_lotti_da_200_a_5000.sql:152`), già usata dal motore per ricontrollare (`process-automation/index.ts:2591-2592`). `check-scheduled-triggers/index.ts:537-564` dovrebbe leggere da lì (direzione `entrata`, non previsionale) invece che da `invoices`: coprirebbe le native e scadrebbe **per rata**. Rischi: cambia l'entità dell'evento (da fattura a scadenza) → le chiavi di deduplica già emesse non valgono più e i flussi pubblicati ripartirebbero su tutto il pregresso; serve un limite inferiore (`operations_attivo_dal` / `finestra_giorni`, funzione `periodicLowerBound` già usata per altri controlli, `:107-111`).
2. **Pregresso.** Stesso punto (`:543-549`): aggiungere `gte(due_date, …)` o la finestra. Senza, la prima pubblicazione di un flusso con email al cliente scrive a tutti i debitori storici, compresi quelli di fatture importate vecchie di anni.
3. **Scala dei solleciti.** `public.dunning_pianifica` (`20280905100002:34-146`) è già una macchina a passi idempotente (`ux_dunning_actions_fattura_passo`). Due strade: (a) farne la sorgente di eventi (`sollecito_dovuto` con `passo`, `canale`, `tono`) emettendo all'INSERT in `dunning_actions`; (b) lasciarla morta e usare solo il motore. Tenerle entrambe vuol dire due solleciti allo stesso cliente. Limiti da sistemare prima: legge solo `invoices`; `customer_id` nullo; nessun esecutore che valorizzi `executed_at`/`outcome`.
4. **Condizione di arresto «ancora aperta».** `supabase/functions/_shared/avvisoScadenza.ts:8-37` è già la regola giusta (residuo, rate, note di credito, piano NC da verificare). Oggi la usa solo `internal_notification` (`process-automation/index.ts:2582-2600`). Va chiamata prima di **ogni** invio verso il cliente quando l'entità è una fattura/scadenza: oggi un flusso con attesa di 7 giorni e poi email parte anche se il cliente ha pagato il giorno prima.
5. **Rate di commessa: tre automatismi già attivi.** `cliente-notifica` (email al cliente, `20280911000000:134-139`), `crea_notifiche_rate_in_arrivo` (interno, `20280903180000:133-207`), vecchio motore `execute_automation('payment_received')` (`20260217212554:243-250`, tabella `automations`; se l'interfaccia la esponga ancora non è verificato). Un flusso nuovo sulle rate va deduplicato contro `cliente_avvisi`.
6. **Sollecito manuale senza traccia.** `OrderDetail.tsx:1022-1804`, `CommittenteDetail.tsx:836`, `CompanyCustomerDetail.tsx:375`: aprono una bozza. Per condizioni tipo «già sollecitata N volte» serve una scrittura strutturata (la candidata naturale è `dunning_actions` con `channel='manual'`).
7. **Dati da creare prima** (nessun aggancio possibile oggi): limite di credito del cliente, promessa di pagamento con esito, piano di rientro, contestazione, stato «affidata a legale», sospensione per fattura/cliente con responsabile e motivo.

---

# 13. Rischi trasversali e opportunità non previste dall'elenco

## 13.1 Rischi trasversali (denaro, comunicazioni, prestazioni, identità del cliente)

- **Doppi conteggi**: il motore non deve mai registrare denaro. Le funzioni che lo fanno (`mark_scadenza_paid_con_richiesta`, `riconcilia_movimento_su_documenti`, `chiudi_effetto`) hanno idempotenza per richiesta e lock aziendale, ma un flusso che le chiamasse con chiavi nuove a ogni retry pagherebbe due volte.
- **Comunicazioni duplicate al cliente**: tre canali già scrivono al cliente o all'ufficio sulle rate; `pagamento_ricevuto` emette per quota; `fattura_scaduta` non ha limite sul pregresso; `dunning_pianifica` è un secondo binario pronto a essere acceso.
- **Pagamenti non autorizzati**: distinte e approvazioni sono chiuse al servizio di proposito. `azione crea_fattura` scrive con service role in `invoices` senza controllo di permesso dell'autore del flusso (non verificato se esista un controllo a monte).
- **Prestazioni**: `check-scheduled-triggers` gira una volta al giorno su tutti i flussi pubblicati e fa una query per nodo trigger; la previsione di cassa lato server è pesante; il classificatore tiene il lock aziendale fino a 8 s al minuto.
- **Identità del cliente**: `invoices.client_id` → contatto CRM, `documenti_fiscali.anagrafica_id` + `cliente_snapshot`, `dunning_actions.customer_id` → `profiles`, registro IBAN per chiave fiscale. Qualunque regola «per cliente» (insoluti multipli, limite, concentrazione) deve prima scegliere una chiave: la più coperta secondo il documento di tesoreria è la chiave fiscale (`partner_tax_key`).

## 13.2 Opportunità — preventivi, commesse, SAL

1. **Riga ombra dei moduli**: decidere se `preventivo_creato` deve scattare per i preventivi di modulo e, se sì, emetterlo dalle tabelle `*_progetti`; oggi il comportamento è accidentale.
2. **Fatture native mute**: è il gap più largo per chi fattura dall'app; tre trigger del catalogo oggi non scattano per loro.
3. **Storico del margine**: una tabella sola sblocca «sceso di N punti», andamento per commessa e confronto mese su mese; il punto di scrittura esiste già.
4. **Rata come entità del motore**: maturata (evento avvenuto), scaduta, incassata. I dati sono i più puliti dell'area (date tenute dal database).
5. **Approvazione sconto come evento**: richiesta creata / decisa / in attesa da N giorni (`quote_approvals.requested_at`, `decided_at`).
6. **Variante di commessa approvata** (`ordini_variazione.status='approvato'`, già trigger del margine) e variante firmata (`fea_registra_firma_variante`): nessun evento al motore.
7. **SAL del subappaltatore approvato e non fatturato**: già calcolato per il margine (`private.sal_sub_da_fatturare`, `mig/20290322132000`), utilizzabile come avviso.
8. **Movimenti di magazzino senza costo** (`movimenti_magazzino_senza_costo`): segnala un margine sovrastimato, già in ogni lettura dell'economia.
9. **Unificare i tre canali di avviso** (notifiche interne da SQL, coda WhatsApp, motore): oggi «margine basso», «SAL raggiunto», «fattura emessa», «ritenuta matura» esistono ma non sono componibili nei flussi.

## 13.3 Opportunità — acquisti, DDT, magazzino

1. **IBAN nuovo del fornitore non confermato** (`fornitori_iban_storico.confermato=false`): segnale antifrode già scritto, nessun avviso.
2. **Fatture ferme** (`acquisti_quadratura_ingresso`: importo zero, XML non letto, buchi di numerazione; il doc cita 680 fatture non guardate da nessuno): tre contatori pronti, nessuna notifica.
3. **Proposte di collegamento in attesa** (`acquisti_collegamenti.stato='proposto'`, `acquisti_da_fare`): trigger «N proposte da confermare da X giorni».
4. **Fattura registrabile da sola ma interruttore spento / dichiarazione «spese generali» mancante** (`fatture_registrazione_anteprima`): suggerimento mirato per fornitore ricorrente.
5. **Bolla arrivata e non fatturata** (`ddt_arrivate_non_fatturate`, soglia `attesa_fattura_giorni`; NV in produzione) e **merce arrivata ≠ fatturato per ordine** (`consegnatoFatturatoOda`, oggi solo browser: `src/lib/orders/odaContabilita.ts`).
6. **Prezzo da definire** (`purchase_order_items.price_pending`, `warehouse_stock.prezzo_da_definire`): ordini ricevuti senza prezzo da N giorni.
7. **Prelievo dal campo da approvare** (`prelievi_campo.stato='richiesto'`): nessuna notifica trovata.
8. **Ordinato comunque con misure non confermate** (`purchase_orders.ordina_comunque_*`): evento di rischio già tracciato sul record.
9. **Lotti in scadenza** (`wh_get_lotti_in_scadenza`, TX:994) e **scadenze mezzi** (vista `mezzi_scadenze`): nessun cron dedicato.
10. **Etichette del catalogo da correggere** prima di aggiungere altro: `ordine_in_ritardo`/`crea_bozza_ordine` parlano di commesse; `costo.fornitore` è un uuid.

## 13.4 Opportunità — banca, distinte, crediti

1. **Valutatore di `bank_alert_rules`**: quattro avvisi già configurabili dall'utente e oggi muti; è il lavoro col miglior rapporto fra costo e valore, e chiude una promessa dell'interfaccia.
2. **Titolare mancante**: senza `companies.titolare_user_id` la conferma automatica si ferma in silenzio («fermata»). Un avviso «automatismo acceso ma fermo» è un controllo a costo zero (`tesoreria_stato_automatismo` lo sa già).
3. **Riallineo esterno esaurito**: `tesoreria_riallineo_esterno.tentativi` arriva a 20 e poi tace → evento «gestionale esterno non allineato» per l'amministrazione.
4. **Distinta approvata e non riconciliata dopo N giorni**: `distinta_pagamenti_elenco` espone `in_banca < totale`; segnala bonifici disposti e mai partiti (o partiti e non abbinati).
5. **Effetto in attesa oltre la scadenza**: `effetti_pagamento.stato='in_attesa'` con `data_scadenza < oggi` = assegno/RiBa di cui nessuno ha registrato l'esito.
6. **Fatture importate segnate pagate senza incasso**: RPC `fatture_importate_senza_incasso` e `pagamenti_segnati_da_sistemare` esistono già → report periodico.
7. **Rilievi di `cdg_controllo_doppi` e `scadenzario_quadratura`**: già calcolati, mostrati solo a chi apre la pagina (la quadratura ha il suo allarme, i doppi no).
8. **Costo ricorrente generato in automatico**: distinguere nel payload di `cost_registered` le occorrenze generate (`recurrence_auto=false` figlie) per non far scattare flussi di approvazione su costi già noti.
9. **Data concordata superata**: `scadenza_documento_data_concordata` + residuo ancora aperto = «promessa non rispettata» ottenibile quasi gratis, senza costruire prima il modulo promesse.

---

# 14. Elenco finale ordinato per impatto economico

Ordine: prima le voci P1 della sezione 47 (marginalità, budget, cash flow, recupero crediti, varianti, SAL non fatturati, costi non attribuiti, controllo acquisti, controllo ore), dalla più redditizia alla meno; poi i prerequisiti trasversali che le P1 richiedono; poi il resto.

Per ogni voce: **cosa**, **dove agganciarsi**, **dati disponibili**, **rischio**, **sforzo** (S = un emettitore o una lettura; M = emettitore + lettura/condizione + deduplica; L = serve costruire una funzione o un dato nuovo).

## 14.1 P1 — in testa

| # | Voce (tema P1) | Dove agganciarsi | Dati disponibili | Rischio | Sforzo | Richiede |
|---|---|---|---|---|---|---|
| 1 | **Margine di commessa sotto soglia / peggiorato** (marginalità) | Ramo che già avvisa in `ordine_margine_valuta` — `M/20281019360000_margine_magazzino_ripartizioni.sql:214-325` (notifica a r.305). Aggiungere lì la scrittura dell'evento. | margine %, semaforo prima/dopo, soglia (`company_governance_settings.marginalita_soglia_perc`), voce di costo più pesante, causa | Rumore: emettere solo al cambio di livello (già così); prestazioni: la funzione gira a ogni riga di costo, deve restare nell'ordine dei millisecondi; la forma viva della funzione va riletta sul database (corretta da patch) | S | T4 |
| 2 | **Fatture emesse dal gestionale: emessa, scaduta, incassata, scartata** (cash flow, crediti) | Nessun emettitore su `documenti_fiscali`: modello `fire_invoice_automation`; evento sul cambio di `stato`, non sull'INSERT. Incassi: `private.fattura_ledger_registra` — `M/20290803092000_fattura_incassi_quote_ledger.sql:53` (e `fattura_ledger_storna` r.130). Scadute: `CST:537-564` da affiancare con `scadenze_saldi_operativi`. | stato, `sdi_stato`, `data_scadenza`, `importo_pagato`, `pagato_at`, `ordine_id`; vista `fattura_pagamento_stato` (residuo) | Doppio evento con `invoices` se non si distinguono gli id evento; N eventi per un bonifico cumulativo; lo storno deve fermare i flussi in attesa; sola lettura sul documento fiscale | M | T1, T2 |
| 3 | **Scaduto clienti per rata, con arresto se pagato** (recupero crediti) | Fonte unica: `scadenze_saldi_operativi` (`M/20290830200100:152`), già usata dal motore per ricontrollare (`PA:2591`). Regola di arresto già scritta: `F/_shared/avvisoScadenza.ts:8-37`, oggi usata solo da `notifica_interna` (`PA:2582-2600`): va chiamata prima di **ogni** invio al cliente. | residuo, rate, note di credito, giorni di ritardo; data concordata (`scadenza_documento_data_concordata`) | Invio in massa sul pregresso; cambio d'entità (da fattura a scadenza) invalida le deduplicazioni già emesse; tre automatismi già attivi sulle rate (`cliente-notifica`, `rata_preavviso/scaduta`, vecchio motore) → doppie email | M | T1, T2, T6 |
| 4 | **SAL approvato o maturato e non fatturato; lavori conclusi senza fattura di saldo** (SAL non fatturati) | Emettitore su `sal_records` quando `maturato_il` si valorizza; controllo periodico su SAL approvato/firmato con rata senza `documento_fiscale_id`/`invoice_id`; condizione «rata di saldo senza fattura» sul trigger esistente `cantiere_lavori_conclusi`. Avanzamento 50/75/100: `fn_enqueue_sal_raggiunto` — `M/20260423200000_mp_final_gap_closure.sql:250-285`. | `sal_records.stato/maturato_il/installment_id`, `order_installments`, `appalto_sal`, `generale_fatture` | Quattro percorsi SAL (ordinario, appalto, committente, lavori pubblici) = quattro emettitori; un SAL senza rata resta invisibile; differenze legittime per ritenuta e recupero anticipazione | M | T4 |
| 5 | **Rata di commessa: maturata, scaduta, incassata; acconto mancante** (cash flow) | `fire_incasso_da_rata` — `M/20280903600000_sblocco_da_incasso.sql:213-234`; controllo periodico con `rate_da_incassare` / `v_rate_commessa_stato` | `order_installments` (`expected_date` tenuta dal database, `is_paid`, `trigger_evento`, `giorni_preavviso`) | Doppione con `cliente-notifica` e con le notifiche interne sulle rate: deduplicare contro `cliente_avvisi` | S–M | T6 |
| 6 | **Variante di commessa approvata / firmata; sconto oltre limite e approvazione sconto** (varianti, marginalità) | `ordini_variazione.status='approvato'` (già trigger del margine); `fea_registra_firma_variante`. Sconto: `request_quote_approval` (`M/20280918180000:204-261`), `decide_quote_approval`, `compute_max_discount`; emettitore su `quote_approvals`. | importo variante, margine dopo; `discount_rules`, `quote_approvals.requested_at/decided_at`, `quotes.approval_status` | Il limite di sconto oggi è applicato solo dall'interfaccia: l'evento va calcolato sul server al salvataggio | S (varianti) · M (sconto) | T4 |
| 7 | **Costi non attribuiti: fattura fornitore senza commessa, persone senza costo orario, cantiere chiuso con costi da registrare, movimenti di magazzino senza costo** (costi non attribuiti, controllo ore) | Controlli già pronti da mettere a controllo periodico: `fatture_da_sistemare`, `personale_senza_costo(p_company_id)` (`M/20291214223000`), `commessa_costi_da_completare(p_order_id)`, colonna `movimenti_magazzino_senza_costo` in `economia_commesse` | elenchi già calcolati | Corpi di tre RPC non letti; un controllo giornaliero per azienda va fatto a rotazione | S | T3 |
| 8 | **Controllo acquisti: fattura fornitore che non torna con bolla/ordine, materiale a rischio per la data d'uso, DDT mancanti** (controllo acquisti) | Punto unico: `private.operazioni_eccezione_salva` / `_chiudi` — `ECC:324-351`. Emettere all'apertura, al cambio d'impronta, alla chiusura. | `problemi[]` tipizzati (ordine, prezzo, quantità, articolo, righe), commessa, responsabile, scadenza; per il materiale: serve entro, residuo, ordini con data di consegna | L'eccezione si riscrive a ogni ricalcolo (ogni minuto): senza deduplica sull'impronta si inonda la coda | S | T4 |
| 9 | **Incassi e pagamenti non riconosciuti in banca, conflitti, parziali, storni** (cash flow) | INSERT in `tesoreria_esiti_storia` (scritta da `tesoreria_classifica_movimenti` e `private.tes_conferma_una`, `M/20290404324000`, `M/20290419150100:120-179`) | esito, natura, motivi, mancanti, candidati, differenza, commesse | Volume (coda ogni minuto): emettere solo al cambio di esito, raggruppato per azienda/giorno; l'evento va scritto nella stessa transazione, senza chiamate esterne | M | T4 |
| 10 | **Saldo sotto soglia, addebito grande, movimenti non riconciliati da N giorni, consenso bancario in scadenza, sincronizzazione fallita** (cash flow) | Valutatore mancante di `bank_alert_rules` (scritta da `src/components/tesoreria/BankAlertRules.tsx:18-23`): a fine sincronizzazione `F/bank-distyra/index.ts:592-610` e `:664-677` (errore), più un controllo giornaliero su `bank_connections.expires_at` e `tesoreria_aperti_vecchi` | `bank_accounts.current_balance`, `bank_connections.expires_at/status/error_message`, `bank_sync_runs` | Oggi l'utente crede che queste regole funzionino; quattro sincronizzazioni al giorno → deduplica per connessione e giorno | M | — |
| 11 | **Budget di commessa consumato 50/75/90/100%; costi oltre l'avanzamento; margine sceso di N punti** (budget, marginalità) | Stesso punto di `ordine_margine_valuta` per scrivere lo storico; lettura con `economia_commesse` + `costo_previsto_commesse`; regole oggi nel browser: `src/lib/orders/contoEconomicoCommessa.ts`, `src/lib/commesse/scostamenti.ts:21-26` | consuntivo, previsto (con flag `parziale`), `percentuale_avanzamento` | Richiede una tabella nuova (storico margine + soglie già avvisate); il previsto è inaffidabile quando `parziale`; l'impegnato non è separato dal fatturato in `costo_acquisti` | L | T3, T4 |
| 12 | **Liquidità prevista sotto soglia; scadenze a 7/15/30 giorni oltre la disponibilità** (cash flow) | Ingresso da cron per `F/precalcolo-cassa` (riusa `src/lib/finance/caricaPrevisionale.ts`, che fa fede) | 18 fonti del previsionale | Cinque calcoli diversi già in giro (due avvisi «cassa negativa» attivi con conti diversi): scegliere una fonte sola; calcolo pesante → a rotazione; il report da cron vede tutto: va mandato solo a chi può vedere tutto | L | — |
| 13 | **Scala dei solleciti per passo** (recupero crediti) | `dunning_pianifica` (`M/20280905100002:34-146`) come sorgente di eventi, oppure lasciarla spenta: non entrambe | passo, canale, tono, politica per azienda | Legge solo `invoices`; `customer_id` sempre nullo; nessun esecutore; due binari = due solleciti allo stesso cliente | M | voci 2 e 3 |
| 14 | **Ordine a fornitore: senza conferma, in ritardo, consegna parziale, annullato; prezzi in aumento; IBAN nuovo del fornitore non confermato** (controllo acquisti) | Emettitore AFTER UPDATE OF status su `purchase_orders` accanto a `purchase_order_annullato_avvisa` (`M/20281222250000:62-65`); caso nuovo in `CST` sul modello r.439-463 con la query di `oda_promemoria_conferma` (`M/20290103200000:284-316`); AFTER INSERT su `warehouse_rincari` e su `fornitori_iban_storico` | stato, `sent_at`, `expected_delivery_date`, `quantity_received`; `scostamento_perc`, `spesa_in_piu`; `confermato=false` | Doppione col promemoria delle 06:40; `expected_delivery_date` spesso vuota (non verificato sui dati) | M | T4 |

## 14.2 Prerequisiti trasversali richiesti dalle P1

| Sigla | Prerequisito | Perché | Dove |
|---|---|---|---|
| T1 | **Limite inferiore di data sui controlli periodici** («solo da quando il flusso è attivo» o finestra di N giorni) | Senza, ogni flusso con messaggio al cliente parte su tutto lo storico | `CST:107-111` (`periodicLowerBound`, già usata per cantieri e attività) da estendere a `invoice_overdue`, `order_overdue`, `quote_*`, `cost_due` |
| T2 | **Una sola identità per «fattura emessa»** agli occhi del motore (native + importate) e per «cliente» | Oggi due tabelle e tre chiavi cliente (`client_id` contatto, `anagrafica_id`, `cliente_snapshot`); qualunque regola «per cliente» deve scegliere una chiave | `scadenze_saldi_operativi`; chiave fiscale (`partner_tax_key`) |
| T3 | **Condizioni che leggono numeri economici** tramite un lettore sicuro (margine, residuo, budget consumato, insoluto del cliente) | Oggi le condizioni leggono solo colonne del record; un solo campo economico nell'editor | `AC:126-191`, `src/components/flow-builder/config-panels/ConditionConfigPanel.tsx:15-37`; letture: `economia_commesse`, `costo_previsto_commesse`, `fattura_pagamento_stato` |
| T4 | **Deduplica per gli eventi da trigger DB** (chiave per entità + soglia/impronta) e riarmo | Oggi esiste solo per i periodici e per `scorta_minima`; i tre motori di rilevazione riscrivono spesso | `CST:78-92` (`emitEventOnce`) come modello; indice unico su `dedup_key` da verificare sul database |
| T5 | **Azioni economiche attraverso le procedure ufficiali, per conto di una persona, con chiave di idempotenza e approvazione** | Le azioni attuali sono inserimenti diretti; le procedure ufficiali rifiutano il motore; le approvazioni oggi coprono solo `crea_task` e WhatsApp | `PA:3331-3578`; approvazioni `M/20290824130000`, `M/20290824140000`, `F/_shared/operationsApprovals.ts`, `operationsAutomationPolicy.ts:2-7` |
| T6 | **Regia unica degli avvisi verso il cliente** (motore, `cliente-notifica`, coda WhatsApp, solleciti pianificati) | Evitare due messaggi per lo stesso fatto | `cliente_avvisi`, `wa_notifiche_event_queue`, `dunning_actions` |

Fra questi, T1 è una correzione di sicurezza da fare comunque, anche senza aggiungere nulla.

## 14.3 P2 — utili, dopo le P1

| # | Voce | Dove agganciarsi | Rischio | Sforzo |
|---|---|---|---|---|
| 15 | Preventivo inviato / visualizzato / scaduto; nuova revisione; firma inviata, aperta, parziale, rifiutata, scaduta (per tutti i documenti firmabili) | Rami in `fire_quote_automation` (`M/20281030180000:335-349`); un trigger in sola lettura su `fea_audit_log`; trigger esistente su `quote_versions` (`M/20290507120200:131-133`) | Riga «ombra» dei preventivi di modulo: va distinta o gli stessi flussi scattano due volte; `fea_audit_log` è una catena di hash, solo lettura | M |
| 16 | Margine del preventivo sotto minimo, prezzo sotto costo, voci non prezzate, costi mancanti, piano pagamenti incompleto | Portare sul server i controlli oggi nel browser: `src/lib/preventivi/controlliCommerciali.ts:25-62`, `analisiCosti.ts:114-150`; replica SQL esistente solo per la copia accettata (`private.budget_analisi_preventivo`) | Margine calcolato su costi incompleti (già successo); moduli verticali con colonne proprie non verificate | L |
| 17 | DDT: caricato, letto, lettura fallita, in attesa di verifica da N giorni, merce confermata, bolla arrivata e non fatturata | AFTER INSERT / UPDATE OF status su `ddt_document_jobs`; AFTER INSERT su `ddt_operazioni_consegna` | Mai contabilizzare o caricare a magazzino da una lettura incerta (confidenza auto-dichiarata, predefinita 0,55); lo scarto cancella la riga | M |
| 18 | Ritenuta di garanzia: preavviso e sollecito dopo la scadenza | `ritenute_mature_avvisa` — `M/20290704100500:29` | Il registro non è scrivibile da automazione (guardiano fiscale): solo avvisi | S |
| 19 | Effetti: esito registrato, insoluto, effetto in attesa oltre la scadenza; distinta pagamenti creata / approvata / non riconciliata dopo N giorni | `effetto_segna_esito` (`M/20290702100000:181-211`); cambio di `stato` di `private.distinte_pagamenti_fornitori` | Mai approvare o esportare dal motore (funzioni chiuse di proposito); l'export non lascia traccia → rischio pagamento doppio | S–M |
| 20 | Magazzino: reso dal cantiere, trasferimento, differenza d'inventario, guasto/smarrimento mezzi, prelievo dal campo da approvare | Emettitori sul modello `EMIT:383-432` | N eventi con le matricole | S ciascuno |
| 21 | Fornitori: documenti in scadenza (DURC), contratto fornitore in scadenza, nuovo fornitore | `CST` su `durc_documents` / `subappaltatori_documenti` (deduplica con le colonne `alert_*` esistenti) | Lotto storico di fornitori creati in automatico: escluderlo | S |
| 22 | Azione «collega documenti» (fattura↔bolla↔ordine↔commessa) | `acquisti_collegamento_registra` — unica scrittura dell'area già pensata per i processi | Rispetta da sola l'interruttore `collegamento_automatico` | S |

## 14.4 P3 / P4 — richiedono di costruire prima il dato o la funzione

- Richiesta d'acquisto con approvazione, budget materiali residuo per commessa/fase, esposizione fornitore contro plafond, puntualità dei fornitori.
- Limite di credito del cliente, promessa di pagamento con esito (una versione minima è quasi gratis: «data concordata superata con residuo aperto»), piano di rientro, contestazione, affidamento a legale, sospensione dei solleciti per fattura o cliente.
- RiBa attive (anagrafica bancaria del cliente, presentazione, distinta, esiti), mandati SDD, file CBI/SEPA.
- Prerequisiti di avvio commessa come entità (oggi solo la catena di attività con chiusura automatica su «incasso registrato»).
- Richiesta di trasferimento fra magazzini, attività di inventario, checklist di carico/restituzione attrezzature, data di rientro attesa delle attrezzature.
- Consumo materiali oltre previsto, materiale inutilizzato da N giorni, disponibile non prenotato (servono incroci lato server).

## 14.5 Da non fare (già coperto o impossibile per vincolo)

| Voce | Motivo |
|---|---|
| RiBa passive in arrivo, quadratura RiBa contro banca | Già avvisate fuori dal motore (`riba_avvisa_in_arrivo`, `ops_quadratura_allarme`): un trigger sarebbe un secondo avviso |
| Proposte e conferme di riconciliazione | Già automatiche (cron notturno e al minuto) |
| Giacenza negativa, materiale prenotato per due cantieri, attrezzatura assegnata due volte | Impedite da vincoli del database: sono rifiuti, non eventi |
| Scrivere sul registro ritenute, approvare o esportare distinte, registrare incassi o pagamenti da un flusso | Chiuso di proposito; il motore non deve mai registrare denaro né modificare documenti firmati o fiscali |
| Un secondo calcolo del margine o della cassa | Esiste già una logica ufficiale per ciascuno (margine) — per la cassa ne esistono già cinque: va ridotta, non aumentata |

---

# 15. Problemi notati fuori dal perimetro (non corretti: solo segnalati)

1. Regole di avviso bancario salvabili ma mai valutate (promessa dell'interfaccia non mantenuta).
2. `check-scadenze-alerts` senza cron; `dunning_pianifica` senza chiamante.
3. Due generatori di costi ricorrenti (`CST:1108-1180` e `generate-recurring-costs`): l'upsert evita il doppione, ma ogni costo generato emette `cost_registered`.
4. Due avvisi «cassa negativa» con conti diversi (`CST:1005-1105` e `silvio_detect_cashflow_alerts`).
5. Conferma automatica della tesoreria che si ferma in silenzio se manca `companies.titolare_user_id`; riallineo col gestionale esterno che tace dopo 20 tentativi.
6. Export della distinta pagamenti senza traccia: due persone possono disporre la stessa distinta.
7. IVA predefinita diversa fra SQL e interfaccia sui preventivi.
8. Coda `wa_notifiche_event_queue` (`fattura_emessa`, `preventivo_inviato`, `sal_raggiunto`): è un canale parallelo al motore, consumato da `check-wa-notifiche`; gli stessi fatti non sono disponibili nei flussi.
9. Vecchio motore `execute_automation` (tabella `automations`) ancora chiamato dalle rate di commessa: non verificato se l'interfaccia lo esponga ancora.

---

# 16. Non verificato (riepilogo unico)

- Stato reale del database vivo: cron attivi e orari, vincoli CHECK, indice unico su `dedup_key`, forma finale delle funzioni corrette con sostituzioni di testo (in particolare `ordine_margine_valuta`, la vista economica, `riconcilia_movimento_su_documenti`, `ddt_conferma_consegna`), applicazione delle migrazioni più recenti.
- Corpi non letti: `decide_quote_approval`, `generale_sal_controlla`, `fatture_da_sistemare`, `commessa_costi_da_completare`, `personale_senza_costo`, `silvio_create_invoice_draft`, `documento_crea`, `converti_modulo_commessa_atomic`, `aggancia_email_a_oda`, `a_po_campi_protetti`, `log_suppliers_activity`, `acquisti_materiali_controllati`.
- Se le edge function (`generate-quote-pdf`, `fea-richiedi-firma`, `genera-contratto-ai`, `suggerisci-sal-ai`) accettano una chiamata senza utente.
- Vocabolario completo degli stati di `appalto_sal`, `lp_sal`, `sal_subappaltatori`, `contratti_documents`, `invoices`; se la tabella `sal` (generazione AI) è ancora alimentata; chi scrive `order_events`.
- Colonne di costo e margine nelle tabelle dei preventivi di modulo (`sr_progetti`, `fv_progetti`, …).
- Come `invia_email` / `invia_whatsapp` trovano il destinatario quando l'entità del flusso è una fattura, un pagamento o un costo.
- Se il sync o il webhook del gestionale esterno scrivono mai in `invoice_payments` passando da RPC.
- Qualità dei dati (quanto spesso sono compilati `expected_delivery_date`, `data_fabbisogno`, `lead_time_days`, costi di riga dei preventivi): nessun database consultato.
- Contenuto dei test citati: verificata solo l'esistenza dei file.

Dettaglio riga per riga di DDT e magazzino (tabelle, stati, firme delle RPC): note di lavoro nella cartella condivisa delle sessioni, file `audit-economia-dettaglio-ddt.md` e `audit-economia-dettaglio-magazzino.md`.
