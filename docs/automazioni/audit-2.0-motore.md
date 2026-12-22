# Automation Coverage 2.0 — Fase zero: motore e catalogo

Analisi in sola lettura del codice (sezioni 3, 4, 31, 32, 33, 41, 42, 43, 44, 45 del documento «Automation Coverage 2.0»).

- **Ramo analizzato:** `automazioni-audit-motore`, creato da `origin/main`
- **Commit:** `575281708` (18/12/2026 13:23, «Confronto paghe compatto con esito, conti da assegnare, mastrini e F24 separati»)
- **Metodo:** lettura del codice e delle migrazioni. Nessun build, test, typecheck, accesso al database o pubblicazione.
- **Limite dichiarato:** tutto quello che segue descrive il **repository**. Lo stato reale di produzione (job pianificati, trigger attivi, funzioni pubblicate) può differire: dove conta è segnato «da verificare in produzione». Le righe 4635–4735, 4905–5090 e 5305–5585 di `process-automation/index.ts` (corpo email, casella azienda, risolutori di testo) non sono state lette.

Abbreviazioni: **PA** = `supabase/functions/process-automation/index.ts` · **CST** = `supabase/functions/check-scheduled-triggers/index.ts` · **FNC** = `src/lib/flow-node-catalog.ts` · **MIG** = `supabase/migrations/`.

---

## 1. In breve

1. **Il motore è adeguato e non va ricostruito.** Ha coda con presa in carico atomica, eventi con prenotazione a tempo (lease), ricevute di idempotenza per evento+flusso, ritentativi con attesa crescente, archivio degli errori definitivi, versioni dei flussi, attesa di evento con scadenza, finestre orarie, freno agli invii, approvazioni a più livelli (strato «Operations»).
2. **Il catalogo è reale, non un menu finto:** tutti i 79 trigger e le 40 azioni hanno un corrispondente nel motore. Le voci «solo menu» sono altrove: 24 casi su 27 del catalogo Operations, 10 modelli su 53 che usano nomi non riconosciuti, 2 azioni di sincronizzazione che scrivono solo un log.
3. **Il limite vero è la forma dei trigger: sono cablati uno per uno.** Ogni «situazione» (scaduto, fermo, in ritardo) è un `case` scritto a mano in CST. Non esistono componenti generici per soglia, mancato evento, stato che persiste, aggregazione o ricorrenza libera. Aggiungere una situazione oggi = scrivere codice.
4. **Le condizioni non sanno contare.** Niente conteggi, somme, «almeno N negli ultimi X giorni», confronto fra due campi. Guardano un record e i suoi collegati diretti.
5. **Gli eventi nascono quasi solo da trigger di database su 26 tabelle.** Questo è un bene (coprono anche import, RPC e portale), ma con due conseguenze: (a) interi moduli non emettono nulla — acquisti, DDT, SAL, varianti, rapportini, timbrature, banca, documenti, sicurezza, mezzi, subappalti; (b) non c'è modo di dire «questa è un'importazione, non far partire niente»: un import di contatti genera un evento per riga.
6. **Gli automatismi fuori dall'editor sono la maggioranza:** circa 183 processi pianificati nel repository (più altri creati direttamente in produzione), contro i 4 che servono il motore dei flussi. Sono invisibili all'utente e non configurabili.
7. **Le approvazioni sono 15 sistemi separati.** Quello delle automazioni (Operations) è il più completo ma copre solo 2 azioni lato server.
8. **Il motore non controlla né piano né moduli.** Il limite per piano vive solo nell'interfaccia.

---

## 2. Inventario numerico

Criterio: si conta ciò che è **dichiarato nel codice**, con il comando o il file indicato. «Collegato» significa che esiste nel motore un punto che lo gestisce.

| Cosa | Numero | Criterio di conteggio |
|---|---|---|
| Trigger nel catalogo | **79** | oggetti di primo livello di `TRIGGER_CATALOG` (FNC:118) |
| — visibili a un'azienda | 69 (68 senza WhatsApp Locale) | 79 − 10 di piattaforma (`TriggerCatalogList.tsx:15`) |
| — visibili al super admin | 45 | categorie di `ADMIN_CATEGORY_ORDER` (riga 16) |
| — a evento (trigger di database o funzione) | 50 | `dbEvent` INSERT/UPDATE + piattaforma |
| — a tempo (controllo periodico) | 25 | `dbEvent: 'SCHEDULED'` + 3 cron |
| — collegati al motore | 79 su 79 | `TRIGGER_EVENT_MAP` (PA:302) + `PLATFORM_TRIGGER_EVENT_MAP` + CST |
| Eventi emessi ma **senza** voce di catalogo | 11 famiglie | vedi §5.3 |
| Azioni nel catalogo | **40** | oggetti di `ACTION_CATALOG` (FNC:1656) |
| — visibili a un'azienda | 27 + 4 di logica | `ActionCatalogList.tsx:17` |
| — collegate al motore | 40 su 40 | `case` in `executeAction` (PA:1785) |
| — azioni nel motore senza voce di catalogo | 4 | `sync_google`, `sync_meta_lead`, `remove_from_automation`, `create_quote` (alias) |
| Tipi di nodo | **8** | `FlowNodeKind` (FNC:2392): trigger, action, condition, delay, goal, split, note, end |
| Condizioni (tipi di nodo logico) | **4** | `CONDITION_CATALOG` (FNC:2293): se, multi, obiettivo, divisione A/B |
| Operatori nel nodo condizione | 15 (+1 solo legacy) | `ConditionConfigPanel.tsx:39-56` |
| Operatori nei filtri del trigger | 24 | `_shared/automationFilters.ts:7-8` |
| Campi fissi nel nodo condizione | 16 | `ConditionConfigPanel.tsx:15-37` (+ campi personalizzati di 11 oggetti) |
| Variabili dei trigger | **405 voci, 200 chiavi uniche** | `outputVariables` di tutti i trigger |
| Variabili per le email | 581 campi su 27 oggetti + 13 di base | `EMAIL_RECORD_FIELDS`, `_shared/automationEmail.ts` |
| Modelli pronti | **53** dichiarati, ~43 visibili | `FLOW_TEMPLATES` (`flow-templates.ts:1165`); 10 esclusi da `automationTemplateInScope` |
| — pubblicabili con un clic | 2 | `prontoAllUso` (T02, T45; T45 però è fra i nascosti) |
| Modelli di invio di massa pianificato | 7 | `BULK_SCHEDULE_TEMPLATES` |
| Casi del catalogo Operations | **27** (3 attivabili, 4 da verificare, 20 senza sorgente) | `operationsCatalog.ts` |
| Trigger di database che emettono eventi | **26** tabelle | `CREATE TRIGGER` attivi, §5.2 |
| Controlli «a situazione» in CST | 22 | `switch` CST:406-830 |
| Processi pianificati nel repository | ~**183** attivi (208 definiti, 25 ritirati) | `cron.schedule` / `cron.unschedule` in MIG |
| — che servono il motore dei flussi | 4 | `process-automation-queue`, `check-scheduled-triggers-daily`, `automation-bulk-scheduler-runner`, `operations-approval-followup` |
| Funzioni edge totali | 544 | cartelle in `supabase/functions` |
| Trigger di database totali | ~1.588 statici + ~110 dinamici | parsing delle migrazioni |
| Sistemi di approvazione distinti | **15** | §8 |
| File di test sul motore | ~60 | `src/test/logic` e `src/test/ui` |

---

## 3. Dove vive il motore

| Parte | File |
|---|---|
| Pagina elenco | `src/pages/azienda/AutomazioniUnified.tsx` (schede «Le mie automazioni» / «Modelli pronti») |
| Editor | `src/components/flow-builder/FlowBuilderPage.tsx` + `catalog/`, `config-panels/`, `nodes/`, `panels/`, `tabs/` |
| Catalogo | `src/lib/flow-node-catalog.ts` (2.580 righe) |
| Modelli | `src/lib/flow-templates.ts`, `src/lib/automationTemplateScope.ts`, `src/lib/automations/bulkScheduleTemplates.ts` |
| Operations (governo e approvazioni) | `src/lib/automations/operationsCatalog.ts`, `tabs/Operations*.tsx`, `_shared/operationsAutomationPolicy.ts`, `_shared/operationsApprovals.ts` |
| Esecutore | `supabase/functions/process-automation/index.ts` (5.758 righe) |
| Controlli a tempo | `supabase/functions/check-scheduled-triggers/index.ts` (1.190 righe) |
| Invii di massa | `supabase/functions/automation-bulk-scheduler-runner/` |
| Webhook in ingresso | `automation-webhook-in/`, `automation-webhook-config/`, `_shared/inboundAutomationWebhook.ts` |
| Generatore con AI | `src/components/automazioni/CreaAutomazioneAIDialog.tsx`, `supabase/functions/ai-genera-automazione/` |
| Condivisi | `_shared/automationFilters.ts`, `automationContext.ts`, `automationCustomFields.ts`, `automationFieldContract.ts`, `condizioniData.ts`, `frenoInvii.ts`, `presaInCarico.ts`, `platformAutomation.ts` |

### Tabelle

`automation_flows`, `automation_nodes`, `automation_connections`, `automation_flow_versions`, `automation_enrollments`, `automation_queue`, `automation_trigger_events`, `automation_execution_log`, `flow_execution_runs`, `automation_dead_letter`, `automation_webhook_endpoints`, `automation_webhook_receipts`, `automation_assign_state`, `automazioni_freno_invii`, `bulk_scheduler_runs`, `bulk_scheduler_deliveries`; in `private`: `commercial_trigger_leases`, `commercial_trigger_flow_receipts`, `commercial_direct_trigger_requests`, `operations_approval_receipts`.

### Ciclo di vita

1. **Nasce un evento** → riga in `automation_trigger_events` (da trigger di database, funzione edge, CST, oppure avvio manuale).
2. **Ogni minuto** il job `process-automation-queue` chiama PA (`MIG/20270627000000`).
3. PA prende fino a 100 eventi con prenotazione di 10 minuti (`commercial_automation_trigger_candidates`, `MIG/20290802130900`).
4. **Abbinamento** (PA:405-447): scorre i flussi pubblicati dell'azienda, confronta il tipo e applica i filtri del trigger. **Non c'è un indice per tipo di evento:** a ogni evento si rileggono tutti i flussi pubblicati dell'azienda.
5. **Iscrizione atomica** (`commercial_automation_trigger_enroll`): iscrizione + righe di coda + registro, in una transazione, con ricevuta per (evento, flusso).
6. **Esecuzione** (PA:599): 50 passi per giro; presa in carico atomica; controlli (risposta del cliente, flusso ancora pubblicato, policy, finestra oraria, freno); `executeNode`; passi successivi.
7. **Attese:** il ritardo è un passo con data futura; l'attesa di evento è una riga in stato `waiting` con scadenza.
8. **Errori:** 3 tentativi a distanza crescente, poi `automation_dead_letter`.

---

## 4. Catalogo: stato reale

### 4.1 Trigger per modulo

| Modulo | N. | A evento | A tempo |
|---|---|---|---|
| CRM | 20 | contatto creato/aggiornato/assegnato, tag aggiunto/rimosso, campo personalizzato, webhook, opportunità creata/fase/vinta/persa, appuntamento creato/confermato/completato/no-show/annullato | compleanno, ricorrenza su data, opportunità ferma, appuntamento imminente |
| Marketing | 8 | email aperta/cliccata/ricevuta, modulo compilato, WhatsApp ricevuto (3 varianti), lead Facebook | — |
| HR | 8 | dipendente creato, richiesta ferie, candidato creato/fase/assunto, colloquio fissato | contratto in scadenza, documento in scadenza |
| Ordini | 4 | ordine creato, stato cambiato, data di posa fissata | ordine in ritardo |
| Fatturazione | 5 | fattura emessa, pagamento ricevuto, costo registrato | fattura scaduta, costo in scadenza |
| Preventivi | 5 | creato, accettato, rifiutato | in scadenza, senza risposta |
| Assistenza | 5 | ticket creato, stato cambiato | ticket senza risposta, manutenzione in scadenza, contratto di manutenzione in scadenza |
| Cantieri | 4 | cantiere creato, fase completata | cantiere in ritardo, lavori conclusi |
| Magazzino | 3 | scorta minima, prodotto esaurito, merce ricevuta | — |
| Task | 3 | creato, completato | scaduto |
| Generale | 4 | avvio manuale | giornaliero, settimanale, mensile |
| Piattaforma (solo super admin) | 10 | azienda creata, piano cambiato, abbonamento cancellato, ticket, pausa, cliente contrattualizzato, pagamento | prova in scadenza, crediti AI bassi, fattura scaduta |

**Assenti del tutto dal catalogo** (nessun trigger): ordini a fornitore, richieste d'offerta, DDT, fatture ricevute, SAL, varianti, rapportini, timbrature, presenze, banca/riconciliazione, cassa, documenti aziendali (DURC ecc.), sicurezza/POS, mezzi e attrezzature, subappalti, sopralluoghi, firma elettronica, portale cliente, margine/budget di commessa.

### 4.2 Azioni

| Gruppo | Azioni |
|---|---|
| Comunicazione (7) | notifica interna, notifica in app, email, WhatsApp Meta, WhatsApp Locale azienda, SMS, chiamata AI |
| CRM (8) | aggiungi/rimuovi tag, crea o aggiorna opportunità, sposta opportunità, punteggio, assegna responsabile, aggiorna campo, crea appuntamento |
| Creazione di record (7) | attività, aggiorna attività, bozza ordine, bozza preventivo, cantiere, ticket, bozza fattura |
| Generale (5) | messaggio con agente AI, webhook in uscita, attendi, passa a un'altra automazione, togli da automazione |
| Logica (4) | vai a, termina, aspetta evento, sequenza a goccia |
| Piattaforma (9) | solo super admin |

**Mancano azioni** su: acquisti (richiesta d'offerta, ordine a fornitore), magazzino (riordino, movimento), cantiere (fase, giornale, rapportino), documenti (genera PDF, richiedi documento), approvazione generica, scadenzario, calendario lavori/squadre, mezzi, sicurezza. «Aggiorna campo» lavora solo su 6 tabelle (contatti, opportunità, ticket, attività, ordini, fatture in bozza).

### 4.3 Condizioni

- **Due rami soltanto** (Sì/No). Più righe in E oppure in O, un solo livello. Niente scelta a più rami, niente gruppi annidati nel nodo (i gruppi annidati esistono solo nei filtri del trigger).
- **Operatori:** uguale, diverso, contiene, non contiene, inizia con, vuoto, non vuoto, maggiore, minore, ≥, ≤, da oggi, prima di oggi, oggi, domani. Nei filtri del trigger anche: tra, ieri, negli ultimi X giorni, nei prossimi X giorni, assegnato/non assegnato.
- **Record collegati:** sì, ma solo il diretto (`resolveAutomationRecord`, `_shared/automationContext.ts:126`); per contatto → opportunità/appuntamento/attività prende **il più recente**.
- **Non esistono:** conteggi, somme, medie, «almeno N», confronto fra due campi dello stesso record, confronto col valore precedente, percentuali, esiste/non esiste un collegato che soddisfa una condizione.

### 4.4 Attese e controllo del flusso

| Capacità | Stato |
|---|---|
| Attesa per durata (secondi → settimane) | presente |
| Attesa fino a un orario | presente |
| Attesa «N prima dell'appuntamento» | presente (solo appuntamenti) |
| Solo in certi giorni della settimana | presente |
| Attesa fino a una data di un campo qualunque | **mancante** |
| Orario lavorativo dell'azienda / festività | **mancante** (c'è la finestra oraria per flusso, non un calendario aziendale) |
| Attesa di evento con scadenza e due rami | presente, 12 eventi fissi (`wait_for_event`) |
| Obiettivo | presente ma valutato solo quando il flusso ci arriva: non interrompe il flusso da fuori |
| Divisione A/B o bilanciata (2–5 rami) | presente |
| Rami paralleli | presenti (più uscite dallo stesso nodo); **manca il ricongiungimento** («aspetta che finiscano tutti») |
| Ciclo su un elenco («per ogni riga/fase/operaio») | **mancante** |
| Sotto-flusso | parziale: «passa a un'altra automazione» senza ritorno né passaggio di dati |
| Continua se un passo fallisce | presente nel motore (PA:1081, `continua_se_fallisce`) ma **non esposto nell'editor** |
| Ramo «in caso di errore» | **mancante** |
| Uscita anticipata | presente solo per risposta del cliente / opportunità vinta (`fermaSeHaRisposto`, PA:663) |

### 4.5 Modelli

53 dichiarati. **T36–T45 (10 modelli «verticali edilizia») usano nomi in inglese** (`facebook_lead_received`, `assign_user`, `create_quote`…) che `automationTemplateInScope` non riconosce: restano fuori dalla galleria (`AutomazioniTemplateGallery.tsx:55`). Nessun modello usa condizioni, divisioni od obiettivi. Non esistono pacchetti di più automazioni. Il commento in testa al file dice ancora «35 template».

### 4.6 Generatore con AI

Riceve il catalogo **dal browser** e convalida solo contro quello (`ai-genera-automazione/index.ts:72-131`): il server non ha un proprio elenco. Produce solo flussi lineari (1 trigger + massimo 7 azioni), senza parametri, senza condizioni; può creare «vai a» senza destinazione. La bozza nasce sempre spenta.

---

## 5. Come nascono gli eventi

### 5.1 Quattro sorgenti

1. **Trigger di database** su tabelle di dominio (la maggior parte).
2. **Funzioni edge:** tracciamento email, webhook WhatsApp, lead Meta, moduli pubblici, posta in arrivo, scadenze HR, Stripe, creazione azienda, agenti vocali.
3. **Controlli periodici** (CST, alle 07:00; promemoria appuntamenti ogni 5 minuti).
4. **Avvio manuale** dal pannello Cronologia (solo su un contatto).

### 5.2 Tabelle che emettono eventi (26)

`marketing_contacts`, `marketing_opportunities`, `appointments`, `orders`, `order_work_phases`, `invoices`, `invoice_payments`, `company_costs`, `quotes`, `tickets`, `tasks`, `warehouse_stock`, `warehouse_movements`, `employees`, `leave_requests`, `hr_assenze_eventi`, `hr_candidati`, `hr_candidati_colloqui`, `form_submissions`, `call_logs`, `company_openwa_messages`, `whatsapp_messages`, `company_status_events`, `support_tickets`, tabelle dei campi personalizzati (dinamico), `automation_trigger_events` (rientro lead Facebook).

Definizioni principali: `MIG/20270616110000_automation_operational_trigger_emitters.sql`, `MIG/20280922230000_prenotazione_collegata_crm.sql` (`fire_marketing_automation`), `MIG/20271125000000`, `MIG/20280903310000`, `MIG/20290824120000`.

### 5.3 Eventi emessi che nessun trigger di catalogo ascolta

`appointment_reminder_24h`, `appointment_reminder_1h` (CST:949, 990), `appointment_status_changed`, `task_reopened`, `call_registered`, `ai_conversation_ended`, `ai_appointment_booked`, `ai_contact_created`, `internal_call_completed`, `company_whatsapp_*_message_sent`, `customer_replied`. Sono lavoro già fatto a metà: basta la voce di catalogo.

### 5.4 Percorsi di modifica e copertura

Poiché l'emissione sta nel database, **import, RPC, modifiche massive, portale e app operai emettono come l'interfaccia** per le 26 tabelle sopra. Questo copre bene la sezione «tutti i percorsi di modifica», ma apre il problema opposto:

| Percorso | Emette? | Nota |
|---|---|---|
| Interfaccia, RPC, portale, app operai su tabelle coperte | sì | — |
| Import fatture da provider esterno | **no**, escluse apposta | `external_provider IS NOT NULL` (`MIG/20271225000100`) |
| Contratti importati | **no**, esclusi | `MIG/20281030180000:329` |
| Lead Meta arretrati | evento sì, azioni di contatto saltate | PA:1899-1914 |
| **Import contatti / opportunità** | **sì, uno per riga** | nessun filtro in `fire_marketing_automation`; l'annullo dell'import cancella le iscrizioni (`MIG/20290507160000:198`) ma i messaggi già partiti restano |
| Import ordini, preventivi, costi, ticket, attività, magazzino | **sì, uno per riga** | nessuna esclusione |
| Modifiche su tabelle non coperte (acquisti, DDT, SAL, rapportini, banca, documenti…) | **no, da nessun percorso** | manca l'emettitore |
| Aggiornamenti che non cambiano stato | dipende | `orders`, `quotes`, `tickets`, `tasks` scattano su ogni UPDATE e filtrano dentro la funzione |
| Cancellazioni | **no** | nessun trigger su DELETE (tranne campi personalizzati) |
| Bonifiche in migrazione con `session_replication_role = replica` | no, per scelta | solo dentro migrazioni, non usabile dall'app |

**Non esiste un interruttore applicativo** (`skip_automation`, `is_import`…): zero occorrenze. L'unica protezione dall'arretrato è nel catalogo Operations (`finestra_giorni: 7` + timbro di attivazione, `MIG/20290824140000:546`).

---

## 6. Tipi di attivazione (sezione 4 del documento)

| Tipo | Stato | Dove / cosa manca |
|---|---|---|
| Evento semplice (creato, modificato) | **implementato** | 50 trigger |
| Cambio di stato «da → a» | **parziale** | solo «a» per ordini, ticket, candidati; «da» e «a» solo per le opportunità |
| Cambio di un campo qualunque | **parziale** | solo contatti (`campo_filtro`) e campi personalizzati |
| Data in arrivo / passata (scadenze) | **parziale** | 12 casi cablati in CST; «ricorrenza su campo data» accetta solo `created_at` e data di nascita |
| Mancato evento («non è successo X entro N») | **parziale** | 3 casi cablati: preventivo senza risposta, ticket senza risposta, opportunità ferma. Nel flusso: `wait_for_event` con scadenza |
| Stato che persiste («fermo in X da N giorni») | **parziale** | solo opportunità ferma (su `updated_at`, non sullo stato) |
| Soglia su un valore | **parziale** | scorta minima, importo minimo come filtro; crediti AI (piattaforma). Nessuna soglia generica |
| Soglia con riarmo (scatta, si riarma quando rientra) | **mancante** | la scorta minima riscatta a ogni aggiornamento sotto soglia |
| Aggregazione (somma/conteggio su un periodo o un gruppo) | **mancante** | — |
| Scostamento (previsto vs effettivo) | **mancante** | budget, margine, ore, avanzamento |
| Combinazione di più eventi (A e B entro N) | **mancante** | — |
| Sequenza (A poi B) | **parziale** | solo dentro un flusso con `wait_for_event` |
| Ricorrenza a calendario | **parziale** | giornaliero / settimanale (giorno) / mensile (giorno); niente orario, niente «ogni N», niente fine mese lavorativo |
| Manuale | **parziale** | solo su contatto, dal pannello Cronologia |
| Webhook in ingresso | **implementato** | firmato, con anti-replica e limite 60/minuto |
| Esito di un'altra automazione (secondo livello) | **mancante** | nessun evento «automazione completata/fallita»; solo «passa a un'altra automazione» |
| Esito di un'approvazione | **mancante** come trigger | l'approvazione sblocca il passo, non emette un evento |
| Azione dell'AI / dell'agente | **presente ma non collegato** | eventi `ai_*` emessi, nessuna voce di catalogo |

---

## 7. Protezioni (sezioni 42–44)

| Protezione | Stato | Riferimento |
|---|---|---|
| Idempotenza evento → flusso | **implementata** | ricevuta `commercial_trigger_flow_receipts` (`MIG/20290802130900:96`) |
| Idempotenza dell'avvio manuale | **implementata** | `request_key` + blocco consultivo (`MIG/20290802131100:42`) |
| Niente doppia iscrizione | **implementata** | `guard_automation_enrollment` (`MIG/20260930173612:46`) |
| Deduplica dei controlli periodici | **implementata** | `emitEventOnce`, chiave SHA-256 (CST:79) |
| Presa in carico senza doppioni | **implementata** | lease 10 min sugli eventi, `prendiInCarico` sulla coda |
| Ritentativi con attesa crescente | **implementata** | eventi 120 s × 2ⁿ fino a 1 h; passi 3 tentativi |
| Archivio errori definitivi | **implementata** | `automation_dead_letter` + riquadro nelle statistiche |
| Chiavi di idempotenza sugli invii | **parziale** | presenti per fattura di piattaforma, AI, WhatsApp Locale, appuntamento. Non verificato per email, SMS, WhatsApp Meta, crea attività/ticket/ordine |
| Freno per azienda e canale | **implementata** | WhatsApp 8, email 20, SMS 8 al minuto (`_shared/frenoInvii.ts`) |
| **Limite per singolo destinatario** | **mancante** | nessun «massimo N messaggi al giorno a questa persona» fra flussi diversi |
| Tempo minimo fra due avvii sullo stesso record (cooldown) | **mancante** | c'è solo «consenti rientro sì/no» |
| Finestra oraria | **parziale** | per flusso (con sabato/domenica) e per WhatsApp Locale; nessun calendario aziendale né festività |
| Anti-ciclo dentro il flusso | **implementata** | pubblicazione bloccata se c'è un ciclo; «vai a» max 200 salti |
| Anti-ciclo fra flussi | **parziale** | solo per i campi personalizzati (percorso max 32). Un flusso che crea un'attività fa scattare «attività creata» in un altro flusso senza alcun contatore di profondità |
| Conflitti fra flussi (due flussi scrivono lo stesso campo) | **mancante** | nessun rilevamento, né in pubblicazione né in esecuzione |
| Isolamento per azienda | **implementata** | `company_id` ovunque + strato `commercial_*` + guardia eventi di piattaforma |
| Permessi sull'avvio manuale | **implementata** | `_shared/automationTriggerAccess.ts` |
| Limiti per piano / modulo nel motore | **mancante** | PA non importa `resolve_company_feature` né `moduloAttivo`; `automazioni_advanced` non è mai controllato |
| Tetto di flussi / esecuzioni per azienda | **mancante** | — |
| Crediti email / AI | **implementata** | addebito con rimborso |
| Simulazione senza invii reali | **parziale** | `test_mode` simula tutte le azioni (PA:1863); manca la prova «a secco» su dati veri prima di accendere (quanti record prenderebbe oggi) |
| Protezione dall'arretrato all'attivazione | **parziale** | solo catalogo Operations |
| Abbinamento evento → flussi | **parziale** | scansione di tutti i flussi pubblicati a ogni evento, senza indice per tipo |
| Storico e versioni | **implementata** | `automation_flow_versions`, registro per passo |
| Coda vecchia senza lavoratore | **presente ma non collegato** | trigger `ia_*` e `trg_internal_auto_*` ancora definiti nelle migrazioni; job ritirato (`MIG/20290506151000`). Da verificare in produzione se scrivono ancora in `internal_automation_queue` |

---

## 8. Approvazioni (sezione 30) — stato

Non esiste un sistema centralizzato. Sono **15 sistemi separati**:

1. **Operations** delle automazioni (`private.operations_approval_receipts`; livelli 2–3, fino a 20 approvatori, scadenza, promemoria, escalation; `MIG/20290824130000`, `…140000`). È un attributo del singolo flusso, **non un nodo**. Lato server copre solo `crea_task` e `invia_whatsapp`. Nessuna soglia per importo o ruolo, nessuna delega.
2. Proposte di Silvio (`ai_action_proposals`)
3. Silvio super admin (`silvio_pending_approvals`)
4. Agente MCP «proponi» (`private.agente_azioni_in_attesa`)
5. Sconti sui preventivi (`quote_approvals`, soglia in `company_governance_settings`)
6. Ferie e permessi
7. Rapportini, timbrature, bolle (`ufficio_da_approvare`)
8. Prelievi di magazzino
9. Varianti e computo
10. Piano economico commesse generali
11. Distinte di pagamento
12. Documenti del fornitore
13. Post social
14. Portale cliente
15. Sequenze email AI

Mezzi aggregatori: `ufficio_da_approvare` / `ufficio_altre_approvazioni` (campo e ufficio) e `company_governance_settings` (soglie e interruttori).

---

## 9. Automatismi fuori dall'editor (sezione 41)

### 9.1 Processi pianificati: ~183 nel repository

Attenzione: in produzione esistono job creati fuori dalle migrazioni (`outreach-dispatch`, `outreach-imap-poll`, `outreach-warmup`, `openwa-campagna-dispatch`, `hr-check-scadenze-daily`, `meta-leads-backfill-5min`, `mattino-email-unica`, `task-riepilogo-email-daily` e altri). **L'elenco vero si legge solo da `cron.job`.**

| Area | N. circa | Esempi | Classe (sez. 41) |
|---|---|---|---|
| Motore automazioni e bus | 12 | `process-automation-queue`, `check-scheduled-triggers-daily`, `operations-approval-followup`, `dispatch-global-webhooks`, `importazioni-programmate` | infrastruttura: lasciare |
| Marketing, outreach, CRM | 38 | `richiami-crm`, `appuntamenti-promemoria`, `quote-expiry-reminder`, `quotes-marca-scadute`, `outreach-arruola-*`, `crm-score-decay-daily`, `mkt-motore-regole` | misto: promemoria e richiami **da rendere visibili**; outreach resta dedicato |
| Fatture, scadenze, banca | 29 | `rate-preavviso-daily`, `uscite-preavviso-daily`, `riba-avviso-in-arrivo`, `ritenute-mature-avviso`, `cliente-rate-promemoria`, `process-dunning-daily`, `oda-promemoria-conferma`, `tesoreria-classifica-coda` | avvisi **da esporre come trigger**; ricalcoli e riconciliazioni: lasciare |
| Cantiere, HR, documenti | 28 | `campo-promemoria-rapportino`, `sottofasi-ritardo-avviso`, `check-scadenze-documenti-daily`, `task-due-notifications-daily`, `sal-firme-avvisi`, `generali-avvisi` | avvisi **da esporre come trigger** |
| AI e Silvio | 35 | `silvio-trigger-tick-6h`, `silvio_detect_30min`, `ai-proactive-proposals-daily`, `email-ai-*` | esecutore distinto: lasciare, ma dichiarare nell'elenco |
| Piattaforma SaaS | 14 | `platform-lifecycle-avvisi`, `auto-topup-check`, `scadenza-prova-mese` | lasciare |
| Manutenzione | 35 | sonde, backup, pulizie, viste | lasciare |

**Sovrapposizioni da decidere** (stesso avviso da due strade):
- preventivo in scadenza: trigger di catalogo `preventivo_in_scadenza` **e** job `quote-expiry-reminder` **e** interruttore `promemoria_preventivo_cliente`;
- appuntamento: trigger `appuntamento_imminente` **e** `appuntamenti-promemoria` **e** promemoria 24h/1h di CST;
- attività scaduta: trigger `task_scaduto` **e** `task-due-notifications-daily`;
- costo/uscita in scadenza: trigger `costo_in_scadenza` **e** `uscite-preavviso-daily`;
- documenti HR: trigger `documento_hr_in_scadenza` **e** `check-scadenze-documenti-daily`;
- cantiere in ritardo: trigger `cantiere_in_ritardo` **e** `sottofasi-ritardo-avviso`;
- WhatsApp di servizio: flussi **e** `wa_notifiche_event_queue` + `check-wa-notifiche`.

### 9.2 Altri canali paralleli di eventi

- **Webhook globali** (`webhook_deliveries`, `MIG/20290311180000`): unico catalogo di eventi con nomi canonici (`contact.*`, `opportunity.*`, `order.*`, `appointment.*`, `task.*`, `payment.*`); scrive solo se l'azienda ha un webhook attivo.
- **Code dedicate:** `wa_notifiche_event_queue`, conversioni Meta/Google, `email_outbox`, `silvio_action_queue`, `private.operazioni_coda`.
- **Interruttori su `companies`** (`AutomazioniCheParteDaSole.tsx`): giornale automatico, briefing del mattino, promemoria preventivo, brief di Silvio.
- **Trigger di database con effetti a catena** (~1.588): ricalcoli di giacenze, costi medi, rate, collegamenti fattura-bolla, variante approvata che crea lavori, attività ricorrente che genera la successiva. Sono regole di integrità: **non vanno portate nell'editor**.

### 9.3 Funzioni non collegate

- `check-lifecycle-events`: nessun job la richiama nelle migrazioni e non alimenta il motore.
- `lifecycle-email-tick`: job rimosso.
- `OperationsCatalogSection.tsx`: usato solo da un test.

---

## 10. Cosa ha introdotto l'intervento precedente

Dalla storia dei file del motore (43 commit dal 15/10/2026):

| Periodo | Intervento |
|---|---|
| 19/10 | Nutrimento che ascolta le risposte e salta le ferie; «basta così» chiude anche gli altri nutrimenti |
| 26/10 | Verifica e correzioni: avvio manuale protetto, campi personalizzati nelle condizioni e in «aggiorna campo», filtri Magazzino/HR |
| 05/11 | Condizioni «è oggi / è domani», attesa «prima dell'appuntamento» |
| 11/11 | Parità con Squadd: ripristino trigger, rami sicuri, ricerca passi, statistiche; campi personalizzati completi (`automation_write_custom_field`), calendari di squadra, **webhook in ingresso autenticati** |
| 01–02/12 | WhatsApp a doppio fornitore; strato **commercial**: lease sugli eventi, iscrizione atomica, attese atomiche, isolamento dei trigger «avvelenati», pipeline riservate |
| 03–08/12 | **OS360** (23 incrementi): policy Operations per flusso, approvazioni a più livelli con promemoria ed escalation, catalogo Operations (27 casi), «niente valanga all'attivazione», 5 modelli edilizia T47–T51, correzione di «merce ricevuta» e dei trigger di manutenzione, pagina a due schede. Portato in produzione a tappe (`docs/operations-os360/PIANO_SQL_IN_PRODUZIONE.md`, migrazioni `20290824100000`–`140000`) |
| 10/12 | Meno controlli ripetuti e meno memoria nei conteggi |
| 14/12 | Simulazione dei percorsi sul diagramma, protezione di riprogrammazioni e rinvii, data dell'appuntamento nei WhatsApp |
| 16/12 | I passi in pausa non occupano più la coda; il WhatsApp della sera aspetta il mattino |

Documenti esistenti da non ripetere: `docs/automazioni-verifica-20261026.md`, `automazioni-correzioni-20261026.md`, `automazioni-parita-squadd-2026-11-11.md`, `automazioni-acquisti.md`, `automazioni-tesoreria-cdg.md`, `automazioni-subappalti-operativita.md`, `docs/operations-os360/2026-12-03/` (in particolare `backlog.csv`: 29 punti ancora parziali).

---

## 11. Matrice (motore e catalogo)

Classi: **V** già implementato e verificato (ha test) · **P** parziale · **NC** presente ma non collegato · **M** mancante · **D** duplicato · **NN** non necessario · **NA** non applicabile · **PRE** richiede funzionalità preliminare.

«Test» = esiste almeno un file di test dedicato nel repository (non eseguito in questa analisi).

| Modulo | Funzionalità | Evento | Trigger | Azione | Condizione | Variabili | Test | Classe | Gap |
|---|---|---|---|---|---|---|---|---|---|
| Motore | Coda, presa in carico, ritentativi | — | — | — | — | — | sì | V | — |
| Motore | Lease e ricevute sugli eventi | sì | — | — | — | — | sì | V | — |
| Motore | Abbinamento evento → flussi | sì | — | — | — | — | sì | P | scansione senza indice per tipo |
| Motore | Versioni e registro per passo | — | — | — | — | — | sì | V | — |
| Motore | Errori definitivi | — | — | — | — | — | sì | V | nessun evento «fallita» riusabile |
| Motore | Continua se fallisce | — | — | — | — | — | sì | NC | non esposto nell'editor |
| Motore | Stato coda `canceled` / `cancelled` | — | — | — | — | — | no | P | due grafie (PA:2072, `MIG/20290507160000:198`) |
| Motore | Motore vecchio `internal_automation_*` | sì | — | — | — | — | no | NC | trigger ancora definiti, nessun lavoratore |
| Motore | Controllo piano / moduli | — | — | — | — | — | no | M | — |
| Motore | Limite per destinatario | — | — | — | — | — | no | M | — |
| Motore | Cooldown per record | — | — | — | — | — | no | M | — |
| Motore | Profondità catena fra flussi | — | — | — | — | — | no | P | solo campi personalizzati |
| Motore | Rilevamento conflitti fra flussi | — | — | — | — | — | no | M | — |
| Motore | Soppressione su importazione | — | — | — | — | — | no | P | solo fatture e contratti |
| Motore | Prova a secco su dati veri | — | — | — | — | — | no | M | — |
| Editor | Nodo condizione Sì/No | — | — | — | sì | sì | sì | V | — |
| Editor | Scelta a più rami | — | — | — | no | — | no | M | — |
| Editor | Condizioni con conteggi/somme | — | — | — | no | — | no | M | — |
| Editor | Confronto fra due campi / valore precedente | — | — | — | no | — | no | M | — |
| Editor | Attesa per durata / orario / giorni | — | — | sì | — | — | sì | V | — |
| Editor | Attesa fino a data di un campo | — | — | no | — | — | no | M | — |
| Editor | Attesa di evento con scadenza | sì | — | sì | — | — | sì | V | elenco fisso di 12 eventi |
| Editor | Obiettivo | — | — | sì | sì | — | sì | P | non interrompe da fuori |
| Editor | Divisione A/B | — | — | sì | — | — | sì | V | — |
| Editor | Ricongiungimento rami paralleli | — | — | no | — | — | no | M | — |
| Editor | Ciclo su elenco | — | — | no | — | — | no | M | — |
| Editor | Sotto-flusso con ritorno | — | — | parz. | — | — | sì | P | senza ritorno né dati |
| Editor | Ramo in caso di errore | — | — | no | — | — | no | M | — |
| Editor | Nodo approvazione | — | — | no | — | — | sì (policy) | P | è una policy del flusso, 2 azioni |
| Editor | «Vai a» | — | — | sì | — | — | sì | P | destinazione scritta a mano |
| Editor | Generatore con AI | — | — | — | — | — | no | P | convalida solo lato browser, solo lineare |
| Editor | Filtri sul trigger | — | sì | — | sì | — | sì | P | 20 trigger senza filtri; 5 chiavi orfane in `TRIGGER_CATEGORY_MAP` |
| Catalogo | Trigger CRM (20) | sì | sì | — | sì | sì | sì | V | cancellazione non emessa |
| Catalogo | Trigger marketing (8) | sì | sì | — | parz. | sì | sì | V | — |
| Catalogo | Trigger preventivi (5) | sì | sì | — | sì | sì | parz. | V | manca inviato, visto, firmato, revisionato |
| Catalogo | Trigger ordini/cantieri (8) | sì | sì | — | sì | sì | parz. | P | manca avanzamento, blocco, margine, variante, SAL |
| Catalogo | Trigger fatturazione (5) | sì | sì | — | sì | sì | parz. | P | manca fattura ricevuta, nota di credito, insoluto, SDI |
| Catalogo | Trigger magazzino (3) | sì | sì | — | parz. | sì | sì | P | scorta minima senza riarmo; nessun campo nei filtri di `warehouse_movement` |
| Catalogo | Trigger HR (8) | sì | sì | — | parz. | sì | parz. | P | «ferie richiesta» scatta sulla registrazione dell'ufficio, non sulla richiesta del dipendente (`hr_richieste`); trigger anche su `leave_requests` inutilizzata |
| Catalogo | Trigger assistenza (5) | sì | sì | — | sì | sì | parz. | V | — |
| Catalogo | Trigger task (3) | sì | sì | — | sì | sì | sì | P | `task_reopened` emesso, non in catalogo |
| Catalogo | Trigger a calendario (3) | — | sì | — | — | sì | parz. | P | niente orario né «ogni N» |
| Catalogo | Avvio manuale | — | sì | — | — | sì | sì | P | solo su contatto |
| Catalogo | Webhook in ingresso | sì | sì | — | sì | sì | sì | V | — |
| Catalogo | Eventi AI e chiamate | sì | no | — | — | — | no | NC | 5 eventi emessi senza voce |
| Catalogo | Promemoria 24h/1h | sì | no | — | — | — | no | NC | emessi senza voce |
| Catalogo | Trigger acquisti, DDT, SAL, varianti, rapportini, timbrature, banca, documenti, sicurezza, mezzi, subappalti | no | no | no | no | no | no | M / PRE | manca l'emettitore |
| Catalogo | Azioni comunicazione (7) | — | — | sì | — | sì | sì | V | — |
| Catalogo | Azioni CRM (8) | — | — | sì | — | sì | sì | V | — |
| Catalogo | Azioni di creazione record (7) | — | — | sì | — | sì | parz. | P | idempotenza non verificata |
| Catalogo | «Aggiorna campo» | — | — | sì | — | sì | sì | P | 6 tabelle |
| Catalogo | Azioni su acquisti, magazzino, cantiere, documenti | — | — | no | — | — | no | M | — |
| Catalogo | `sync_google` / `sync_meta_lead` (contatto) | — | — | stub | — | — | no | NC | scrivono solo un log (PA:5649, 5707) |
| Catalogo | Modelli T01–T35, T46–T51 | — | sì | sì | — | sì | parz. | V | nessuno usa condizioni |
| Catalogo | Modelli T36–T45 | — | no | no | — | — | no | NC | nomi non riconosciuti, nascosti |
| Catalogo | Pacchetti di automazioni | — | — | — | — | — | no | M | — |
| Operations | 3 casi attivabili | sì | sì | sì | — | sì | sì | V | — |
| Operations | 4 casi da verificare | sì | parz. | sì | — | — | no | P | — |
| Operations | 20 casi senza sorgente | no | no | — | — | — | no | PRE | manca l'evento |
| Operations | Azioni governabili | — | — | 4 UI / 2 server | — | — | sì | P | disallineamento |
| Operations | Soglie per importo/ruolo, deleghe | — | — | no | — | — | no | M | — |
| Fuori editor | Avvisi di scadenza pianificati (rate, uscite, RiBa, ritenute, documenti, sottofasi…) | interno | no | fisso | no | no | parz. | NC | non visibili né configurabili |
| Fuori editor | Promemoria doppi (preventivo, appuntamento, attività, costo, documenti) | — | sì | sì | — | — | — | D | due o tre strade per lo stesso avviso |
| Fuori editor | Ricalcoli e integrità (trigger di database) | — | — | — | — | — | sì | NN | restano nel database |
| Fuori editor | Manutenzione, backup, sonde | — | — | — | — | — | sì | NA | — |
| Fuori editor | `check-lifecycle-events` | — | — | — | — | — | no | NC | non pianificata |
| Trasversale | Approvazioni | — | — | — | — | — | parz. | D | 15 sistemi separati |
| Trasversale | Bus eventi unico | parz. | — | — | — | — | sì | P | `automation_trigger_events` di fatto; nomi canonici solo nei webhook globali |

---

## 12. Gap in ordine di priorità

### P0 — rischio di danno (invii sbagliati, valanghe, cicli)

| # | Gap | Dove |
|---|---|---|
| P0-1 | **Import di contatti/opportunità/ordini/preventivi fa partire le automazioni, una per riga.** Nessun interruttore. | `fire_marketing_automation` (`MIG/20280922230000`), `fire_order_automation`, `fire_quote_automation`, `fire_cost_automation`, `fire_ticket_automation`, `fire_task_automation` (`MIG/20270616110000`); percorsi `importazioni_programmate_esegui` (`MIG/20290507130000`), `billing-import`, `catalog-import-batch` |
| P0-2 | **Nessun limite per destinatario fra flussi diversi.** Dieci flussi possono scrivere alla stessa persona lo stesso giorno. | `processQueue` (PA:599), `_shared/frenoInvii.ts`, `freno_invii_prenota` (`MIG/20281008180000`) |
| P0-3 | **Nessuna profondità di catena fra flussi.** Flusso A crea un'attività → «attività creata» avvia il flusso B → che crea un'attività… | `handleTrigger` (PA:199); esiste solo `custom_field_flow_path` (PA:416) |
| P0-4 | **Attivazione di un flusso a tempo senza protezione dall'arretrato** (fuori dal catalogo Operations): il primo giro prende tutto lo storico scaduto. | `periodicLowerBound` (CST:111) |
| P0-5 | **Il motore non controlla piano e moduli.** | PA righe 1–68 (import), `_shared/moduloAttivo.ts` non usato |
| P0-6 | **Idempotenza degli invii e delle creazioni non uniforme:** dopo un ritentativo, email/SMS/WhatsApp Meta e «crea attività/ticket/ordine» possono ripetersi. Da verificare azione per azione. | `executeSendEmail` (PA:4475), `executeSendWhatsApp` (PA:5154), `create_task` (PA:2490), `crea_ticket` (PA:3529), `crea_bozza_ordine` (PA:3331) |
| P0-7 | **Trigger del motore vecchio ancora presenti** (scrivono in una coda che nessuno legge). Verificare in produzione e ritirarli. | `trigger_internal_automations` (`MIG/20260309134242…`), trigger `ia_*`, `trg_internal_auto_*` |

### P1 — componenti generici che sbloccano la copertura

| # | Gap | Dove |
|---|---|---|
| P1-1 | Trigger a tempo cablati uno per uno: manca il **«controllo su scadenza» generico** (entità + campo data + anticipo/ritardo + filtro). | `switch` CST:406-830; `custom_date` accetta solo due campi |
| P1-2 | Manca **«fermo in uno stato da N giorni»** generico. | CST (`opportunity_stale` è l'unico) |
| P1-3 | Manca **«non è successo X entro N»** generico. | CST (`quote_unanswered`, `ticket_unanswered`) |
| P1-4 | Mancano **soglia con riarmo** e **aggregazione**. | `fire_stock_automation` (`MIG/20270616110000:428`) |
| P1-5 | **Condizioni senza conteggi, somme, confronto fra campi, valore precedente.** | `executeCondition` (PA:1512), `evaluateAutomationFilters` (`_shared/automationFilters.ts:85`), `ConditionConfigPanel.tsx` |
| P1-6 | **Moduli senza emettitore:** acquisti, DDT, fatture ricevute, SAL, varianti, rapportini, timbrature, banca, documenti, sicurezza, mezzi, subappalti. | nessun `fire_*` su quelle tabelle |
| P1-7 | **Nessun evento di esito** (automazione completata/fallita, approvazione decisa) riusabile come trigger. | `completeExecutionRun` (PA:5593), `automation_dead_letter`, `operations_approval_decide` |
| P1-8 | **Approvazione non è un nodo** e copre 2 azioni; nessuna soglia per importo/ruolo, nessuna delega. | `_shared/operationsAutomationPolicy.ts:2-7`, `MIG/20290824130000:123, 341` |
| P1-9 | **Cambio di stato «da → a»** solo per le opportunità; nei payload manca spesso il valore precedente. | `fire_order_automation`, `fire_ticket_automation`, `fire_quote_automation` |

### P2 — voci presenti ma non collegate, incoerenze

| # | Gap | Dove |
|---|---|---|
| P2-1 | 11 famiglie di eventi emessi senza voce di catalogo. | §5.3; `TRIGGER_EVENT_MAP` (PA:302), FNC |
| P2-2 | Modelli T36–T45 nascosti perché usano nomi in inglese. | `flow-templates.ts:800-1019`, `automationTemplateScope.ts:6-15` |
| P2-3 | «Continua se fallisce» esiste nel motore, non nell'editor. | PA:1081; `FlowBuilderConfigPanel.tsx` |
| P2-4 | `sync_google` e `sync_meta_lead` (contatto) scrivono solo un log. | PA:5649, 5707 |
| P2-5 | Stato di coda con due grafie. | PA:2072; `MIG/20290507160000:198` |
| P2-6 | Operations: 4 azioni in interfaccia, 2 sul server. | `operationsAutomationPolicy.ts:2`, `MIG/20290824130000:123` |
| P2-7 | «Ferie richiesta» scatta sull'evento sbagliato. | `fire_leave_automation`, `fire_hr_assenza_automation`; tabella giusta `hr_richieste` |
| P2-8 | Promemoria doppi fra editor e processi pianificati. | §9.1 |
| P2-9 | 20 trigger senza sezione Filtri; 5 chiavi orfane. | `FlowBuilderConfigPanel.tsx:78-161` |
| P2-10 | Generatore AI convalida solo lato browser. | `ai-genera-automazione/index.ts:72-131` |
| P2-11 | `check-lifecycle-events` non pianificata; `OperationsCatalogSection.tsx` usato solo da un test. | — |
| P2-12 | `src/integrations/supabase/types.ts` senza le colonne `retry_attempts`, `next_attempt_at`, `commercial_*`. | — |

### P3 — completezza dell'editor

| # | Gap |
|---|---|
| P3-1 | Scelta a più rami; ricongiungimento dei rami paralleli; ciclo su elenco; ramo «in caso di errore» |
| P3-2 | Attesa fino alla data di un campo; calendario lavorativo e festività dell'azienda |
| P3-3 | Sotto-flusso con ritorno e passaggio di dati |
| P3-4 | «Vai a» con scelta del passo da elenco (il selettore `flow_node_select` esiste già) |
| P3-5 | Avvio manuale su qualunque record, non solo contatti (`_shared/automationTriggerAccess.ts`) |
| P3-6 | Ricorrenze: orario, «ogni N», ultimo giorno lavorativo |
| P3-7 | Azioni mancanti: acquisti, magazzino, cantiere, documenti; «aggiorna campo» su più tabelle |
| P3-8 | Prova a secco: «quanti record prenderebbe oggi» prima di accendere |
| P3-9 | Rilevamento dei conflitti in pubblicazione (due flussi sullo stesso evento che scrivono lo stesso campo) |
| P3-10 | Indice per tipo di evento nell'abbinamento (`handleTrigger`, PA:225) |

### P4 — rifiniture

- Pacchetti di modelli per mestiere; modelli che usano condizioni.
- Elenco «Automatismi di sistema» in sola lettura (i processi pianificati che toccano l'azienda).
- Test dedicati per CST e per l'invio di massa.
- Commento «35 template» in `flow-templates.ts`; `ADMIN_CATEGORY_ORDER` con «comunicazione» vuota.
- Tetto di flussi/esecuzioni per piano; evento «obiettivo raggiunto».

---

## 13. Proposta: componenti generici, senza ricostruire il motore

Tutto ciò che segue **riusa** coda, eventi, lease, ricevute, registro e policy esistenti. Nessuna nuova coda, nessun secondo esecutore.

### A. Busta comune dell'evento (base di tutto)

Una sola funzione di database `private.automation_emit(company, evento, tipo, id, payload, origine, catena)` che tutti gli emettitori chiamano. Aggiunge a ogni evento:
- `origine`: `utente | importazione | automazione | sistema | portale | api`;
- `catena`: elenco dei flussi già attraversati (estende `custom_field_flow_path` a tutti gli eventi);
- `prima` / `dopo` per i campi cambiati.

Risolve in un punto solo P0-1 (un flusso sceglie se ascoltare le importazioni; predefinito **no**), P0-3 (profondità massima), P1-9 (da → a). Le funzioni `fire_*` restano, cambiano solo la riga di inserimento. L'origine si passa con un'impostazione di sessione (`set_config('eic.origine', 'importazione', true)`), stessa tecnica già usata per `acquisti.processo` e simili.

### B. Quattro trigger «a situazione» generici in CST

Un solo `case` per ciascuno, guidato dalla configurazione del nodo e da un **registro di entità ammesse** (tabella → campi data/stato/numero consentiti, sempre filtrati per azienda; nessun SQL scritto dall'utente):

1. **Scadenza:** entità + campo data + N giorni/ore prima o dopo + filtro.
2. **Fermo in uno stato:** entità + campo stato + valore + da N giorni (richiede la data dell'ultimo cambio: già presente o ricavabile da `order_events` / registro).
3. **Mancato evento:** «dopo l'evento A non è arrivato B entro N».
4. **Soglia con riarmo:** campo numerico o aggregato (somma/conteggio su periodo) sopra/sotto un valore; scatta una volta, si riarma quando rientra (stato in una piccola tabella `automation_trigger_state`).

Tutti passano da `emitEventOnce` e da `periodicLowerBound` con **«attivo dal»** obbligatorio (risolve P0-4). I 12 `case` cablati di oggi restano come alias dei generici.

### C. Condizioni: tre aggiunte al valutatore esistente

In `_shared/automationFilters.ts` + `ConditionConfigPanel.tsx`:
- **Collegati con conteggio/somma:** «numero di {fatture scadute} del cliente ≥ 2», tramite una RPC di sola lettura con elenco chiuso di relazioni (stesso modello di `commercial_automation_record`).
- **Confronto fra campi** e **valore precedente** (dal `prima/dopo` della busta).
- **Scelta a più rami** come nuovo tipo di nodo, riusando le etichette degli archi già usate da divisione e attesa.

### D. Nodo «Approvazione»

Promuovere a nodo ciò che oggi è policy: stessa tabella `operations_approval_receipts`, stesse RPC, stesso job dei solleciti. Aggiunge: regola di instradamento per **ruolo** e **soglia d'importo**, uscite Approvato / Rifiutato / Scaduto, evento `approval_decided`. È il punto d'aggancio per unificare nel tempo i 15 sistemi senza toccarli subito.

### E. Eventi di esito (secondo livello)

Emettere `automation_completed`, `automation_failed` (da `automation_dead_letter`), `automation_goal_reached`, `approval_decided` con la `catena` valorizzata, e 4 voci di catalogo. Protetti dalla profondità massima del punto A.

### F. Guardie trasversali in `processQueue`

- **Limite per destinatario** (per canale e totale, al giorno/settimana, per azienda): estendere `freno_invii_prenota` con la chiave del destinatario.
- **Cooldown per record** sul flusso (accanto a «consenti rientro»).
- **Controllo piano/modulo** con `_shared/moduloAttivo.ts` alla pubblicazione e all'esecuzione.
- **Chiave di idempotenza uniforme** `automation:{queue.id}:{node.id}` per tutti gli invii e le creazioni.

### G. Emettitori per i moduli scoperti

Aggiungere trigger `fire_*` (via la busta A) su: ordini a fornitore, DDT, fatture ricevute, SAL, varianti, rapportini, timbrature, documenti aziendali, movimenti bancari, mezzi, subappalti. L'elenco esatto delle tabelle e degli stati arriva dagli altri due audit (`audit-2.0-economia.md`, `audit-2.0-operativo.md`). Ogni voce nasce spenta e con «attivo dal».

### H. Voci di catalogo a costo quasi zero

- 11 eventi già emessi (§5.3) → voci di catalogo.
- T36–T45 → rinominare gli identificativi con quelli italiani del catalogo.
- «Continua se fallisce» → una spunta nel pannello del passo.
- «Vai a» → usare `flow_node_select`.
- Avvio manuale su ordine, preventivo, ticket, attività.

### I. Elenco «Automatismi di sistema»

Una vista in sola lettura alimentata da un registro (nome, cosa fa, frequenza, interruttore dove esiste) per i processi pianificati che toccano l'azienda. Per i doppioni del §9.1: un solo proprietario per avviso (il flusso, se pubblicato, spegne il promemoria fisso).

### Ordine consigliato

1. **A + F** (busta, origine, catena, limiti, idempotenza) — mette in sicurezza prima di allargare.
2. **H** (voci già pronte) — copertura immediata senza rischio.
3. **B** (quattro trigger generici) + **C** (condizioni).
4. **G** (emettitori), guidato dagli altri due audit, per impatto economico.
5. **D + E** (approvazione come nodo, eventi di esito).
6. **I** e P3/P4.

---

## 14. Da verificare in produzione (sola lettura) prima di intervenire

1. Elenco reale dei job: `select jobname, schedule, active from cron.job`.
2. Trigger del motore vecchio ancora attivi (`ia_*`, `trg_internal_auto_*`) e righe recenti in `internal_automation_queue`.
3. Quanti flussi pubblicati per azienda e quanti eventi al giorno (per il peso dell'abbinamento senza indice).
4. Righe in `automation_dead_letter` non risolte e loro cause.
5. Eventi `processed = false` più vecchi di un'ora.
6. Versione pubblicata di `process-automation` rispetto al repository.

---

## 15. Avanzamento (solo locale, ramo `automazioni-audit-motore`)

### 18/12/2026 — primo giro: voci già pronte (proposta H)

| Punto | Fatto | File |
|---|---|---|
| P2-2 | I 10 modelli T36–T45 usano ora gli identificativi del catalogo e le variabili vere: compaiono nella galleria. Tolto «pronto con un clic» da T45 (mai provato). | `src/lib/flow-templates.ts` |
| P2-3 | Nel pannello di ogni passo che «fa qualcosa» c'è la scelta «Se non riesce, vai avanti lo stesso» (`continua_se_fallisce`, già letto dal motore). | `FlowBuilderConfigPanel.tsx` |
| P3-4 | «Vai a» fa scegliere il passo da un elenco dei passi salvati di questa automazione (prima: codice scritto a mano). | `flow-node-catalog.ts`, `FlowBuilderConfigPanel.tsx` |
| P2-1 (parte) | 4 eventi già emessi hanno una voce: attività riaperta, chiamata registrata, conversazione con l'agente vocale terminata, appuntamento preso dall'agente vocale. Catalogo: 83 trigger. | `flow-node-catalog.ts`, `process-automation/index.ts` (mappa), `nodeIcons.ts` |
| — | Test nuovo che tiene visibili tutti i modelli; traduzioni delle 4 frasi nuove in 8 lingue. | `src/test/logic/automazioniModelliVisibili.test.ts`, dizionari |

**Provato:** 15 file di test su catalogo, galleria, editor, motore e lingue (verdi). **Non provato:** controllo dei tipi, build, prova nel browser, esecuzione vera dei 10 modelli e dei 4 eventi nuovi su Demo Azienda 2. I 4 eventi nuovi funzionano solo dopo la pubblicazione di `process-automation`.

**Lasciati fuori di proposito** fra gli eventi senza voce: promemoria 24h/1h (doppione di «appuntamento imminente»), `appointment_status_changed` (coperto dai trigger specifici), `*_message_sent`, `internal_call_completed`, `ai_contact_created` (coperto da «contatto creato»).

**Prossimo giro (richiede database, quindi il via di Florin):** busta comune dell'evento con origine e catena (A), limite per destinatario e idempotenza uniforme (F).

### 18/12/2026 — secondo giro: messa in sicurezza del motore (proposta F) e componenti generici (B, C)

Tutto in locale, niente pubblicato, database non toccato. Le modifiche al database sono solo bozze in
`docs/automazioni/bozze-database/` (fuori da `supabase/migrations/` di proposito).

| Punto | Fatto | Dove | Vale per le automazioni già esistenti? |
|---|---|---|---|
| P0-1 Importazioni | Il motore riconosce l'elemento importato (fonte «importazione» o registro delle importazioni) e lo marca; il trigger «Contatto creato» / «Opportunità creata» ha la scelta «Parte anche per gli elementi importati», che nasce su **No** | `_shared/automationGuards.ts`, `process-automation` (`handleTrigger`), catalogo | **No**: senza il campo restano come prima (gli importati entrano). Vanno aperte e messe su «No» una per una |
| P0-2 Tetto per persona | Massimo 6 WhatsApp, 6 email, 4 SMS al giorno alla stessa persona, sommando tutte le automazioni. Oltre, il passo aspetta (non fallisce, non si perde). Modificabile per automazione con `tetto_persona_giorno` (0 = nessun tetto) | `automationGuards.ts`, `process-automation` (`processQueue`) | **Sì**, da subito per tutte |
| P0-3 Consenso | Su ogni invio alla persona: «Solo a chi ha dato il consenso marketing». Senza consenso il passo si ferma, senza errore rosso | catalogo, `processQueue` | No: è una scelta da accendere |
| P0-4 Catene | La catena delle automazioni attraversate viaggia con l'iscrizione; A→B→A si ferma. Più un tetto: 20 partenze in un'ora della stessa automazione sullo stesso elemento (esclusi i messaggi ricevuti) | `handleTrigger`, `iscrivi_in_automazione` | **Sì** |
| P1 Arretrato | I 7 controlli a tempo che guardano all'indietro saltano ciò che era già in ritardo prima dell'accensione; scelta «Considera anche le situazioni già aperte» | `check-scheduled-triggers`, `useAutomationBuilder` (timbra `attivo_dal`) | No: solo quelle pubblicate dall'editor da adesso in poi |
| P0-5 Piano | Azienda sospesa/cessata: nessuna automazione parte. Eventi di commesse, magazzino, assistenza, personale: partono solo se il piano comprende il modulo | `handleTrigger` | **Sì** — è l'unico punto che può spegnere qualcosa che oggi gira: va controllato sui piani veri prima di pubblicare |
| C Conteggi | Nelle condizioni: 7 conteggi e somme sul contatto (`conteggio.*`): opportunità aperte e loro valore, preventivi in attesa e loro valore, preventivi totali, attività aperte, messaggi automatici negli ultimi 7 giorni | `_shared/automationConteggi.ts`, `executeCondition`, `ConditionConfigPanel` | Nuovo |
| B Situazione che dura | Nuovo trigger a tempo generico con tre situazioni: preventivo preparato e mai inviato, appuntamento passato senza esito, commessa ferma nello stesso stato. Riparte da solo se la situazione si ripresenta | `_shared/automationSituazioni.ts`, `check-scheduled-triggers`, catalogo (84 trigger) | Nuovo |

**Provato davvero** (vitest, un file alla volta):
- `automazioniProtezioni.test.ts` — 36 simulazioni sulle regole (500 contatti importati → 0 partenze; 9 messaggi → 6 partono e 3 aspettano; giro A↔B; 200 fatture vecchie + 2 nuove → partono le 2; piano senza Assistenza; tre situazioni che durano).
- `automationRuntime.test.ts` — 19 simulazioni nuove **sul codice vero di `process-automation`** (caricato dal file, database finto): importato sì/no, catena, 19/20 partenze, piano e sospensione, consenso, tetto (sesto parte, settimo aspetta 24 ore senza occupare il posto al minuto), conteggi e somme, errori di conteggio.
- In tutto 34 file di test su motore, catalogo, editor, lingue: 895 prove verdi. Controllo dei tipi sui tre file nuovi, da soli: pulito.

**Non provato:**
- Niente è stato eseguito contro il database vero, né su Demo Azienda 2: le simulazioni usano un database finto. Le letture nuove (`importazioni_registro_creati`, `companies` + `subscription_plans`, `marketing_contacts.marketing_consent`, i conteggi, le tre situazioni) sono scritte guardando lo schema in `types.ts`, non lanciate.
- Con le regole di accesso commerciali attive (`createCommercialScopedDatabase`), i conteggi nelle condizioni passano dall'adattatore: non provato; se una tabella non è ammessa il passo fallisce con un messaggio, non sceglie un ramo.
- La pagina dell'editor nel browser (campi nuovi, conteggi nel menu delle condizioni, nuovo trigger): non aperta.
- Controllo dei tipi completo e build: non lanciati (Mac da 8 GB).
- `frenoInvii.test.ts` era già rosso prima di queste modifiche (cerca una riga del motore che non esiste più): non toccato.

**Non fatto, e perché:**
- **Soglia con riarmo vero** (scatta sopra X, si riarma solo quando torna sotto Y): serve ricordare lo stato fra un controllo e l'altro, cioè una tabella nuova. Senza database non si può fare onestamente.
- **La catena attraverso le modifiche ai dati** (un'automazione cambia un campo → nasce un evento → riparte): vedi `bozze-database/04_…md`; oggi la ferma solo il tetto delle 20 partenze.
- **Importazioni che aggiornano** contatti esistenti (`contact_updated`): il registro segna solo i creati.
- Traduzioni nelle altre lingue delle etichette nuove di catalogo, conteggi e situazioni.

### 18/12/2026 — terzo giro: la pagina Automazioni (elenco, modelli, editor)

Richiesta di Florin: migliorare anche la pagina, con le regole fisse (niente spazi inutili, campi compatti,
nessun termine tecnico, ogni scelta spiegata).

- **Parole tecniche tolte**: una quarantina di testi dei passi riscritti («Stage» → «Fase», «deal» → «opportunità»,
  «Chiama webhook esterno» → «Avvisa un programma esterno», «URL endpoint», «Metodo HTTP», «Headers (JSON)»,
  «Attendi (delay)», «flow», «trigger», «step», «nodo», «record», «slug», nomi interni degli eventi).
  Nell'editor: la scheda «Builder» ora è «Disegno», «Aggiungi trigger» è «Scegli da cosa parte», il tipo del
  passo non compare più in inglese («trigger», «action») ma come Partenza / Azione / Condizione / Attesa.
- **Errori**: 17 punti mostravano il messaggio grezzo del database; ora passano da `messaggioErrore`.
- **Variabili**: dal menu dei dati da inserire spariscono i codici interni (i campi di tipo uuid).
- **Pannello del passo**: la spiegazione sta in cima sotto il nome (prima era un riquadro in fondo), margini e
  spazi fra i campi più stretti, niente più codice `{{contact.id}}` a vista.
- **Galleria modelli**: spazi ridotti, «template» → «modello», messaggi di creazione senza «builder».
- 16 frasi nuove tradotte nelle 8 lingue.

**Provato**: 24 file di test su pagina, editor, catalogo e lingue (520 prove verdi, 3 aggiornate alle frasi
nuove); controllo dei tipi sui file toccati senza errori.
**Non visto dal vivo**: la pagina in locale parte (porta 56881, configurazione `eic-automazioni`), ma chiede
l'accesso e la password non la inserisce l'assistente. L'impaginazione è stata corretta leggendo il codice,
non guardando lo schermo: va guardata una volta da Florin.
**Non fatto**: affiancare i campi corti su due colonne e ripensare il telefono — senza vedere la pagina sarebbe
alla cieca. Il titolo resta «Flussi di lavoro» mentre la scheda dice «Le mie automazioni».

### 18/12/2026 — quarto giro: aggancio dei segnali dei moduli economici

Richieste della sottochat `auto-economia` (elenco letto da `eic-audit-economia/src/lib/automations/economiaCatalog.ts`,
senza unire il ramo).

1. **Nove punti di partenza nuovi** nel catalogo (93 in tutto) e nella mappa nome → evento del motore: margine che
   peggiora, margine in calo, soglia dei costi, costi avanti ai lavori, SAL non fatturato, costi non attribuiti,
   incasso scaduto, controllo acquisti (problema aperto / risolto). Con etichette, icone e dati in italiano.
2. **Tipo «scadenza»**: il motore legge la tabella `scadenze` e da lì risale a contatto, commessa e fattura.
   Il vincolo del database sulle iscrizioni va allargato: fatto il 19/12/2026 con `20291222100000_automazioni_tipi_iscrizione.sql`.
3. **Numeri del segnale nelle condizioni**: campo `segnale.<nome>` (soglia, margine, residuo, giorni, gradino…).
   Nell'editor compaiono da soli in cima all'elenco dei campi, in base al punto di partenza scelto.
4. **Incasso scaduto**: prima di ogni passo il motore rilegge la scadenza. Pagata, annullata o sparita → l'automazione
   si ferma; lettura non riuscita → riprova dopo 15 minuti, non sollecita alla cieca.

**Provato**: 34 file di test, 957 prove verdi su 958. Simulazioni nuove: i nove segnali allineati fra catalogo e
motore, sei condizioni sui numeri del segnale sul codice vero del motore, otto casi del ricontrollo dell'incasso.
**Già rosso prima**: `campiSistemaRisoluzione.test.ts` (1 prova: il database finto del test non ha `rpc`) — fallisce
anche senza le mie modifiche; `frenoInvii.test.ts` come sopra.
**Non provato**: nessun segnale è mai arrivato davvero, perché la bozza che li emette non è applicata. Il ricontrollo
dell'incasso è provato come regola, non dentro un giro intero della coda.
**Non fatto**: la seconda lista della sottochat economia (18 segnali: fatture native, banca, solleciti, rate,
varianti, ordini ai fornitori) e il tipo «documento fiscale», arrivati dopo la richiesta dei nove.

### 18/12/2026 — quinto giro: i tre rami uniti, agganci completi, bozze in una cartella sola

Uniti in locale `automazioni-audit-operativo` e `automazioni-audit-economia`. Le tre regole sul passato (60 giorni,
finestra del flusso, arretrato alla prima accensione) convivono senza doppioni.

1. **27 segnali economici** (9 + 18) nel motore e nel catalogo, costruiti da `economiaCatalog.ts`: una sola fonte.
   Nell'editor restano **spenti** (`SEGNALI_ECONOMIA_ACCESI`), come i 13 operativi: il database non li emette ancora.
   Prima di oggi i nove del quarto giro si potevano già scegliere, e un flusso costruito lì non sarebbe mai partito.
2. **Oggetti nuovi che il motore sa leggere**: scadenza, fattura nativa, mezzo, rapportino, richiesta di ferie, verbale di collaudo.
3. **Stesso debito, due segnali**: dentro la stessa automazione ne passa uno solo ogni tre giorni. Due automazioni
   diverse, una per segnale, scriverebbero invece entrambe.
4. **Rientro per evento**: per questi segnali il punto di partenza nasce con «riparte a ogni evento». Un'automazione
   ancora in corso sullo stesso elemento non si sdoppia.
5. **Filtro sul dato dell'evento** (`filtri_evento`): funziona nel motore, **non ha ancora i campi nell'editor**.
6. **Passo verso il cliente senza contatto**: saltato con il motivo nel registro. Se il contatto c'è ma gli manca il
   recapito resta un errore.
7. **Bozze** tutte in `bozze-database/`, con ordine e istruzioni nel `LEGGIMI.md`. Nessuna applicata.

**Provato**: i test mirati sulle automazioni, con le simulazioni dei punti 1–6. **Già rosso prima**: `frenoInvii.test.ts` (1).
**Non provato**: database vero, editor a schermo, un giro intero della coda, build e controllo completo dei tipi.

**Vista a schermo (18/12/2026, Demo Azienda 2, sola lettura)**: elenco, modelli pronti, editor, pannello del passo,
scelta della partenza, elenco da telefono. I 27 segnali spenti non compaiono. Corretti: la parola trigger in una
trentina di scritte (ora partenza) e i nomi interni sotto i modelli (cron settimanale, ora Ogni settimana).

## Sesto giro (18/12/2026): prova vera e controllo dei modelli

**Prova vera in Demo Azienda 2** (motore online, non quello di questo ramo): «Avvio manuale» → «Notifica interna» alla campanella. Salvata, pubblicata, eseguita in circa un minuto, avviso arrivato. Il flusso si chiama «Nuova PROVA — campanella a Florin».

**Motore**
- Solleciti su fattura scaduta e preventivo senza risposta / in scadenza: `sollecitoDaFermare` rilegge il documento prima di ogni passo. Chi ha pagato o ha già risposto non riceve il messaggio successivo. Prima il ricontrollo c'era solo per gli incassi (`scadenza`).
- `quote_expiring` considera solo i preventivi inviati e non cestinati: prima prendeva anche le bozze.
- Titolo di ripiego della notifica interna: «Avviso su …», non più «Nuovo contatto da ricontattare».

**Modelli** (59)
- Tre «report» (T33–T35) usavano numeri `report.*` che nessuno calcola: ora sono promemoria onesti. Un report con numeri veri resta da costruire.
- T32 creava un'attività che a sua volta scadeva: ora avvisa e basta.
- Tolte le frasi inventate verso il cliente («valido ancora 48 ore», «entro 1 ora») e il segno «non rinnovato» messo senza controllare.
- Nomi e descrizioni in italiano semplice; sei modelli nuovi (T52–T57) su partenze già funzionanti.
- `automazioniModelliOnesti.test.ts` blocca variabili inesistenti e termini tecnici.

**Resta**: provare i modelli uno per uno sul database vero; campo nell'editor per `filtri_evento`.
