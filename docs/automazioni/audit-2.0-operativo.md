# Automation Coverage 2.0 — Fase zero · Moduli operativi e commerciali

Analisi in sola lettura. Nessuna modifica al codice dell'app, al database o alle funzioni pubblicate. Nessuna build, test o typecheck eseguiti: tutto ciò che segue viene dalla lettura dei file.

- **Ramo analizzato:** `automazioni-audit-operativo` (creato da `origin/main`)
- **Commit analizzato:** `575281708` — «Confronto paghe compatto con esito, conti da assegnare, mastrini e F24 separati»
- **Data:** 18/12/2026
- **Perimetro:** sezioni 5, 6, 7, 13, 14, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29 del documento «Automation Coverage 2.0».
- **Fuori perimetro (altre due analisi):** motore e catalogo generale (`audit-2.0-motore.md`), moduli economici (`audit-2.0-economia.md`).

## Come leggere le classi

| Classe | Significato |
|---|---|
| già implementato | Evento reale + voce nel motore; funziona da codice letto |
| parziale | Esiste ma con limiti precisi (indicati) |
| presente ma non collegato | I dati o la funzione ci sono, il motore non li vede |
| mancante | Dati presenti, nessuna logica che rilevi la situazione |
| richiede funzione preliminare | Manca un dato o un pezzo prima di poter automatizzare |
| non applicabile | Il modulo non esiste nel gestionale |

«Verificato» = letto nei file. Dove un punto non è stato verificato è scritto «non verificato». Nessuna voce è stata provata in esecuzione.

## 0. Cosa espone oggi il motore (per il confronto)

Fonti: `src/lib/flow-node-catalog.ts` (catalogo dell'editor), `src/lib/automations/operationsCatalog.ts` (catalogo operativo), `supabase/functions/process-automation/index.ts` (esecutore), `supabase/functions/check-scheduled-triggers/index.ts` (controlli periodici), `supabase/functions/_shared/automationFilters.ts` (filtri).

**Trigger nel catalogo dell'editor (aziende):** `contatto_creato`, `contatto_aggiornato`, `contatto_assegnato`, `tag_aggiunto`, `tag_rimosso`, `compleanno_contatto`, `data_personalizzata`, `opportunita_creata`, `opportunita_stage_cambiato`, `opportunita_vinta`, `opportunita_persa`, `opportunita_stale`, `appuntamento_creato|confermato|completato|no_show|annullato|imminente`, `ordine_creato`, `ordine_stato_cambiato`, `commessa_data_installazione`, `ordine_in_ritardo`, `fattura_creata`, `fattura_scaduta`, `pagamento_ricevuto`, `costo_registrato`, `costo_in_scadenza`, `preventivo_creato|accettato|rifiutato|in_scadenza|senza_risposta`, `manutenzione_in_scadenza`, `contratto_manutenzione_in_scadenza`, `cantiere_lavori_conclusi`, `ticket_creato`, `ticket_stato_cambiato`, `ticket_senza_risposta`, `scorta_minima`, `prodotto_esaurito`, `carico_magazzino`, `email_aperta`, `email_cliccata`, `form_compilato`, `whatsapp_ricevuto` (+ `whatsapp_meta_ricevuto`, `whatsapp_locale_azienda_ricevuto`), `email_ricevuta`, `campagna_facebook_lead`, `dipendente_creato`, `contratto_in_scadenza`, `documento_hr_in_scadenza`, `ferie_richiesta`, `candidato_creato`, `candidato_fase_cambiata`, `candidato_assunto`, `colloquio_fissato`, `cantiere_creato`, `cantiere_fase_completata`, `cantiere_in_ritardo`, `task_creato`, `task_completato`, `task_scaduto`, `cron_giornaliero|settimanale|mensile`, `manuale`, più il webhook in ingresso.

**Azioni:** `crea_task`, `aggiorna_task`, `notifica_interna`, `invia_notifica_inapp`, `invia_email`, `invia_whatsapp`, `invia_whatsapp_locale`, `invia_whatsapp_locale_azienda`, `invia_sms`, `chiama_ai`, `aggiungi_tag`, `rimuovi_tag`, `crea_opportunita`, `aggiorna_punteggio`, `sposta_opportunita`, `assegna_agente`, `aggiorna_campo`, `crea_bozza_ordine`, `crea_bozza_preventivo`, `crea_cantiere`, `crea_appuntamento`, `crea_ticket`, `crea_fattura`, `esegui_agente_ai`, `chiama_webhook`, `attendi`, `vai_a`, `end_automation`, `wait_for_event`, `drip_sequenza`, `iscrivi_in_automazione`, `rimuovi_da_automazione`; logica: `condition_se`, `condition_multi`, `goal`, `split_ab`.

**Controlli periodici esistenti** (`check-scheduled-triggers`): `appointment_reminder`, `birthday_reminder`, `contract_expiring`, `contratto_manut_expiring`, `cost_due`, `cron_daily|weekly|monthly`, `custom_date`, `invoice_overdue`, `manutenzione_scheduled`, `opportunity_stale`, `order_overdue`, `order_work_completed`, `quote_expiring`, `quote_unanswered`, `site_overdue`, `task_overdue`, `ticket_unanswered`.

**Catalogo operativo** (`operationsCatalog.ts`): 4 voci configurabili e provate da capo a fondo (`phase-completed`, `site-overdue`, `task-overdue`, più `task-completed` solo «da verificare»); `stock-below-minimum`, `leave-requested`, `recurring-task` «da verificare»; **19 voci dichiarate `source_missing`** (rapportino mancante/approvato/rifiutato, richieste dal campo, materiali insufficienti, consegna parziale, acquisto in ritardo, squadra scoperta, risorse sovrapposte, mezzo guasto, extra da preventivare, documento mancante, cantiere bloccato, chiusura cantiere, riepiloghi mattino/sera, ricontatto esterno, errore AI ripetuto). Questo elenco è la conferma, scritta nel codice, dei gap operativi.

---

## 1. Lead, CRM, performance e recupero commerciale, marketing (sezioni 5 e 6)

**Come funziona oggi il motore su quest'area**

- **Assegnazione** — `assegna_agente` → `assign_user` in `supabase/functions/process-automation/index.ts:2192`. Tre strategie: `specifico`, `round_robin` (RPC atomica `automation_assign_next` per flusso/nodo), `meno_carico` (conta le `marketing_opportunities` con `status='open'`, solo fra gli agenti scelti). Non esistono: assegnazione pesata, per provincia/zona, per turno, né che tenga conto di ferie/assenze.
- **Condizioni** — gli eventi opportunità caricano l'intera riga (`_shared/automationContext.ts:automationEventPayload`); il nodo condizione legge qualsiasi `prefisso.campo` (`index.ts:~1546 evalRow`). Il pannello `ConditionConfigPanel.tsx:15` però propone solo 15 campi: mancano `lost_reason_category`, `next_action_date`, `attr_source`, `lead_score`.
- **Consenso** — il motore blocca l'invio con `opt_out`, `optout_email`, `optout_sms`, `optout_whatsapp`, `unsubscribed` (`index.ts:3071, 4504, 5104`). **`marketing_consent` non viene mai controllato.**
- **Frequenza** — tetto al minuto per azienda e canale (`index.ts:983`), finestra oraria del flusso (`dentroLaFinestra`), tetti anti-blocco di WhatsApp Locale. **Nessun tetto per singolo contatto.**

| Modulo | Funzionalità | Dati (tabella/colonna/RPC + file) | Evento oggi | Nel motore | Classe | Aggancio | Rischio |
|---|---|---|---|---|---|---|---|
| Lead | Ingresso da form | `form_submissions`; `form-submit/index.ts` (UTM → `attr_*`, dedup per email l.337, `assigned_to` dal form l.370); `public-lead-submit` | `form_submitted` | trigger `form_compilato` | già implementato | – | basso |
| Lead | Ingresso Meta Lead Ads | `meta-process-leads/index.ts:653` (dedup email/telefono, `normalizePhone` l.968, titolare fisso `pipelineSettings.owner_user_id`); trigger DB `dedupe_fb_open_opportunity` | `facebook_lead_received`, `_updated` | `campagna_facebook_lead` | già implementato | – | arretrato bloccato di proposito (l.181) |
| Lead | Webhook in ingresso | `_shared/inboundAutomationWebhook.ts`, RPC `automation_accept_webhook` | sì | webhook | già implementato | – | basso |
| Lead | Import CSV | `src/lib/marketing/importaContatti.ts` (doppioni nel file, RPC `contatti_per_email`, `assegnaATurno`) | `contact_created` da trigger DB | `contatto_creato` | già implementato | – | esecuzioni in massa tutte insieme |
| Lead | Rilevamento doppioni | solo lato client `MarketingContacts.tsx:204`; unione manuale RPC `unisci_contatti_marketing` (`20280925140000`); `telefono_normalized` **vuoto su tutte le righe** (`20280238000000_openwa_niente_doppioni.sql:20`); `openwa_norm_tel()` | nessuno | nessuno | richiede funzione preliminare | trigger DB su `marketing_contacts` con `openwa_norm_tel`, poi evento «possibile doppione» in `fire_marketing_automation` | unione automatica pericolosa: solo segnalazione |
| Lead | Normalizzazione recapiti | sparsa: `contactUtils.telefonoInternazionale`, `meta-process-leads.normalizePhone`, SQL `openwa_norm_tel` | – | – | parziale | unificare su una sola funzione | chiavi incoerenti fra percorsi |
| Lead | Campi obbligatori | form/webhook/import: email o telefono; `ContactDialog.tsx:106` | – | `condition_se` (vuoto/non vuoto) | parziale | – | basso |
| Lead | Assegnazione a turno / meno carico | `index.ts:2196-2235` | `contact_assigned` (solo contatti) | `assegna_agente` | già implementato | – | `meno_carico` ignora contatti e attività |
| Lead | Assegnazione per provincia/zona | `marketing_contacts.province/region/lat/lng` | – | fattibile a mano con `condition_multi` + rami | presente ma non collegato | nuova strategia `per_zona` in `assign_user` | regole lunghe da scrivere |
| Lead | Assegnazione per turno/ferie | ferie e presenze esistono in HR, non incrociate | – | – | mancante | `assign_user`: escludere chi è assente | lead a venditori in ferie |
| Lead | Riassegnazione dei non gestiti | `tasks.callback_at`, `call_logs` | – | `attendi` + `condition_se`, ma `call_logs` non è leggibile da una condizione | richiede funzione preliminare | nuovo controllo in `check-scheduled-triggers` | – |
| Performance | Lead non contattato entro N minuti | `call_logs.started_at` vs `marketing_opportunities.created_at`; RPC `tempi_risposta_crm` (`20291215105500`); `src/lib/reporting/tempiContatto.ts`; `lead_first_touch_runs` | nessuno | – | richiede funzione preliminare | `check-scheduled-triggers`: nuovo caso, occorrenza = id opportunità | cadenza del cron non verificata |
| Lead | Già cliente / opportunità già aperta | `marketing_contacts.customer_profile_id`, `contact_type`; `create_opportunity` non duplica l'opportunità aperta (`index.ts:2296-2345`) | – | condizione su `contatto.contact_type` | parziale | esporre `customer_profile_id` nel pannello condizioni | basso |
| Performance | Ultima / prossima attività | opportunità: `last_activity_at`, `stage_changed_at`, `next_action`, `next_action_date`; contatto: `last_activity_at`, `ricontatta_dopo` (non usato da nessuna funzione); **nessuna colonna di primo contatto** | – | letti dalla riga, non nel pannello | presente ma non collegato | `ConditionConfigPanel.CAMPI` | – |
| Performance | Contatore tentativi / esito chiamata | calcolato al volo da `call_logs`; RPC `esito_opportunita` (`20291215104500`) | nessun evento sull'esito | – | richiede funzione preliminare | emettere evento da `esito_opportunita` | – |
| Recupero | Richiami pianificati | `tasks.callback_at/callback_label`, cron `richiami-crm` ogni minuto → `notifications` (`avvisa_richiami_crm`); `crm_regole_richiami.segnala_senza_azione` (solo UI) | `task_created` generico | `task_creato` / `task_scaduto` | parziale | – | doppie notifiche se si aggiunge un'automazione |
| Performance | Opportunità senza prossima attività | `next_action_date IS NULL` + nessuna attività di richiamo; flag usato solo in `AgendaRichiami.tsx:74` | – | – | presente ma non collegato | nuovo caso periodico | – |
| Performance | Opportunità senza preventivo | `quotes.opportunity_id` | – | – | mancante | caso periodico (join con `quotes`) | – |
| Performance | Opportunità senza valore | `marketing_opportunities.value` | `opportunity_created` | `condition_se` su `opportunita.value` | già implementato | – | basso |
| Recupero | Persa senza motivo / per prezzo / per tempi | `lost_reason_category` (valori ammessi), `lost_reason`, `loss_reason`; scritti dalla UI solo se toccati (`OpportunityDetailDialog.tsx:744`); `opportunity_loss_reasons` | `opportunity_lost` (riga intera) | trigger `opportunita_persa`; il catalogo espone solo `loss_reason` | parziale | aggiungere `lost_reason_category` al catalogo (`flow-node-catalog.ts:352`) | tre colonne per lo stesso motivo |
| Recupero | Opportunità ferma (`opportunita_stale`) | `check-scheduled-triggers/index.ts:423`: **usa `updated_at`**, non `last_activity_at`/`stage_changed_at`; nessun filtro pipeline/fase; `stalled_notified_at` mai usato | sì | trigger | parziale | passare a `greatest(last_activity_at, stage_changed_at)` + filtro pipeline | ogni modifica (anche un tag) azzera il conteggio |
| Performance | Venditore con troppe opportunità aperte | solo il conteggio dentro `meno_carico` | – | – | mancante | caso periodico | – |
| Performance | Cambio titolare dell'opportunità | `marketing_opportunities.assigned_to` | **nessun evento**: `fire_marketing_automation` (`20280922230000:87-125`) emette solo stato/fase | – | mancante | ramo opportunità di `fire_marketing_automation` | – |
| Performance | Obiettivi / target | `sales_targets`, `marketing_agent_targets`, `agenzia_obiettivi`; `useObiettiviVenditori.ts`; RPC `get_vendor_kpi_per_agent`, `get_weighted_pipeline`, `get_sales_forecast`, `get_sales_velocity`, `get_vendor_funnel_stages` | – | – | presente ma non collegato | `cron_giornaliero` + nuovo caso «obiettivo raggiunto/non raggiunto» | due sistemi di target |
| Performance | Valore pipeline / conversione | RPC sopra + `pipeline_forecasts`, `marketing_opportunity_stage_history` | – | – | presente ma non collegato | – | – |
| Recupero | Consenso / opt-out | flag opt-out rispettati; `marketing_consent`, `_at`, `_source` ignorati | opt-out blocca i trigger WhatsApp (`index.ts:402`) | – | parziale | controllo del consenso negli invii marketing | GDPR |
| Recupero | Tetto messaggi per contatto | assente | – | – | mancante | `process-automation`, prima di ogni invio | troppi messaggi allo stesso cliente |
| Marketing | Attribuzione / UTM | `marketing_contacts.attr_source/medium/campaign/content/model`, `gclid`, `fbclid`, `meta_campaign_id/adset/ad`, `google_campaign_id`; `contact_attributions`; `attribution_sessions/pageviews` | in `contact_created` arrivano solo `source`/`tags` | condizione su `contatto.attr_source` possibile ma non nel pannello | presente ma non collegato | pannello condizioni | – |
| Marketing | Lead senza attribuzione | come sopra | – | condizione «vuoto» possibile | presente ma non collegato | – | – |
| Marketing | CPL campagna oltre soglia | `meta_insights_cache.cost_per_lead_cents/leads/spend_cents` (`meta-ads-sync-insights`); `google_ads_stats` | – | – | richiede funzione preliminare | caso periodico con entità «campagna» | il motore oggi ragiona per contatto |
| Marketing | Campagna senza lead da N giorni | `meta_insights_cache.leads`, `marketing_contacts.meta_campaign_id` | – | – | richiede funzione preliminare | come sopra | – |
| Marketing | Budget pubblicitario vicino al limite | `ad_spend_guard` (tetto giornaliero/mensile, `alert_threshold_pct`, autopausa); `meta-ads-spend-check` manda solo email e mette in pausa | nessun evento | – | presente ma non collegato | `meta-ads-spend-check` l.202 | – |
| Marketing | Costo appuntamento / costo acquisizione / ROAS | spesa in `meta_insights_cache`; ricavo per campagna non verificato | – | – | richiede funzione preliminare | – | metriche da non dichiarare se non calcolabili |
| Social | Post programmato / pubblicato / fallito | `social_posts.status` (draft/scheduled/processing/published/failed/review, `20280916910000:43`), `publish_attempts`, `publish_result`; `social_publish_jobs.last_error`; `social-publish-scheduler` | nessuno, nessuna notifica | – | presente ma non collegato | `_shared/socialPublishCore.ts` all'esito | – |
| Social | Contenuto in attesa di approvazione | `social_posts.status='review'`, `approvato_da/il`, `review_note` | – | – | presente ma non collegato | trigger DB su `social_posts` | – |
| Social | Calendario editoriale vuoto | `social_posts.scheduled_at` | – | – | mancante | caso periodico | – |
| Social | Credenziali in scadenza / account scollegato | `social_accounts.token_expires_at`, `social_account_tokens.token_expires_at` senza controllo; Meta: `meta-health-check` porta `integrations.status` a `token_expired` e scrive a un indirizzo di piattaforma, non al titolare | – | – | parziale | `meta-health-check` + nuovo controllo social | il titolare non lo sa |
| Marketing | Recensione ricevuta / negativa | `gbp_reviews.star_rating`, `triage_status`, `triage_assigned_to` (`gbp-sync-reviews`); `reputation_reviews.rating/sentiment` (RPC `submit_public_reputation_review`) | nessuno | solo `cantiere_lavori_conclusi` per chiederla | presente ma non collegato | `gbp-sync-reviews/index.ts:~194` + trigger su `reputation_reviews` | – |
| Marketing | Commenti / richieste dai social | non trovato nel codice | – | – | non applicabile | – | – |
| Marketing | Report marketing giornaliero/settimanale | nessuna funzione dedicata (`silvio-daily-briefing`/`morning-brief` non leggono lead o spesa) | – | `cron_giornaliero` + `invia_email` senza dati aggregati | mancante | serve un nodo «dati aggregati» (vedi analisi motore) | – |

**Opportunità trovate nel codice e non previste dal documento**

- **Punteggio del contatto**: `ai_score`, `ai_score_tier`, `lead_score`, `icp_tier` (`ai-lead-score`) esistono, ma non c'è un evento «punteggio cambiato» né una soglia.
- **`ricontatta_dopo` sul contatto** non è letto da nessuna funzione: è il candidato naturale per un trigger «richiamo dovuto».
- **Esiti di chiamata** (`call_logs`, RPC `esito_opportunita`: non risponde, occupato, numero errato) non emettono eventi: la sequenza «non risponde tre volte» oggi non è automatizzabile.
- **Conversioni offline già pronte senza nodo**: `meta-capi-send-event`, `meta-crm-conversion-sync`, `google_ads_offline_conversion_events`. Manca l'azione «invia conversione» su opportunità vinta.
- **Tre sistemi di invio paralleli al motore**: `winback_campaigns`, `reputation_campaigns`, `crm_campaigns` (`send-crm-campaign`). Tetti e consenso andrebbero unificati.
- **Cron `meta-ads-automation-runner-hourly`** (`20260529142433`) punta a una funzione che non c'è nel repository. Non verificato se sia attivo in produzione.

---

## 2. Sopralluoghi e rilievi, cantieri e cronoprogramma, varianti ed extra, chiusura cantiere (sezioni 7, 13, 14, 26)

**Come funziona oggi il motore su quest'area**

- Un cantiere è una riga di `orders`. `cantiere_creato` e `ordine_creato` sono **lo stesso evento** (`order_created`).
- Gli eventi emessi sono solo cinque: creazione, cambio stato e data di installazione (`fire_order_automation`, `20280919300000_flusso_commessa_fasi_e_data_installazione.sql`), fase completata (`fire_phase_automation`, `20271125000000`), più tre controlli periodici (`order_overdue`, `site_overdue`, `order_work_completed`).
- **Nessun evento** parte da sopralluoghi, planimetrie, varianti, rapportini, programmazione, SAL o collaudo.

| Modulo | Funzionalità | Dati (tabella/colonna/RPC + file) | Evento oggi | Nel motore | Classe | Aggancio | Rischio |
|---|---|---|---|---|---|---|---|
| Sopralluoghi | Sopralluogo creato / fissato | `surveys` (`status` draft/in_progress/completed/reviewed/signed/converted/archived/cancelled; `tipo` commerciale/tecnico; `scheduled_at`) — `20260510130000_create_surveys_module.sql`; RPC `sopralluogo_da_appuntamento` | parte solo l'appuntamento (filtro tipo = sopralluogo) | `appuntamento_creato` | parziale | nuovo trigger su `surveys` | l'appuntamento non è il sopralluogo |
| Sopralluoghi | Sopralluogo senza tecnico | `surveys.technician_id`, `survey_assignees`, RPC `sopralluogo_assegna_tecnico` | no | no | mancante | controllo periodico | due fonti diverse per l'assegnazione |
| Sopralluoghi | Completato senza misure o foto obbligatorie | foto obbligatorie nel modello (`src/types/surveys.ts`); la mancanza si calcola solo nel browser (`src/lib/surveys/report.ts`); `survey_elements.missing_required_fields` | no | no | richiede funzione preliminare: calcolo sul server | trigger su `surveys` al passaggio a completato | il controllo oggi esiste solo sul telefono/PC |
| Sopralluoghi | Revisione dell'ufficio (approvato / rimandato) | RPC `survey_office_review`, `survey_activity_log` (`20281028052100`) | no | no | presente ma non collegato | trigger su `surveys.status` | – |
| Sopralluoghi | Misure modificate dopo la conferma | `order_items.measure_status`; `order_item_misure_storico.evento` (rilevato/modificato/confermato) — `20290102100000_sopralluogo_misure_definitive.sql`; `rdo_misure_cambiate` | no | no | presente ma non collegato | trigger all'inserimento in `order_item_misure_storico` con evento «modificato» | **alto valore**: un ordine al fornitore può essere già partito |
| Sopralluoghi | Secondo sopralluogo (tecnico dopo commerciale) | `surveys.ruolo_misure`, RPC `sopralluogo_tecnico_da_commerciale` | no | no | mancante | stesso trigger su `surveys` | – |
| Sopralluoghi | Sopralluogo convertito in preventivo / senza preventivo dopo N giorni | `surveys.estimate_id`, stato `converted` | no | `crea_bozza_preventivo` non legge i sopralluoghi | parziale | stesso trigger + controllo periodico | – |
| Planimetrie | Nuova revisione della planimetria | `planimetrie`, `planimetrie_versioni`, `planimetrie_file` (`20281030260000`) | no | no | presente ma non collegato | trigger su `planimetrie_versioni` | applicazione in produzione non verificata |
| Cantieri | Cantiere senza data inizio / responsabile | `orders.work_start_date`, `work_end_date`, `assigned_to`, `capomastro_user_id` | `order_created` | `cantiere_creato` + `condition_se` | già implementato, solo alla creazione | controllo periodico per i giorni successivi | non viene ricontrollato dopo |
| Cantieri | Cantiere senza budget | nessun campo budget su `orders`; previsioni in `commessa_previsioni_lavori`, `order_items.costo_stimato_iniziale` | no | no | richiede funzione preliminare | – | i costi richiedono il permesso |
| Cantieri | Cantiere senza squadra | `external_teams`, `squadre_componenti`, `squadre_commesse`, `order_external_teams`, `order_phase_assignments` | no | no | mancante | controllo periodico | più fonti sovrapposte |
| Cronoprogramma | Fase completata | `order_work_phases.status` | `site_phase_completed` | `cantiere_fase_completata` (provato da capo a fondo) | già implementato | – | il dato porta `phase_name`, il catalogo promette `fase.nome`: la variabile potrebbe uscire vuota (non verificato in esecuzione) |
| Cronoprogramma | Fase iniziata / in corso | stesso campo | no | no | presente ma non collegato | `fire_phase_automation`: aggiungere gli altri passaggi | – |
| Cronoprogramma | Fase o sottofase in ritardo | `sottofasi_ritardo_avvisa()` ogni giorno → campanella + `ritardo_avvisato_il` (`20281031141500`) | solo notifica | no | presente ma non collegato | stessa funzione: aggiungere l'evento | – |
| Cronoprogramma | Fase pronta / bloccata / in anticipo; dipendenze | non esistono stati «pronta/bloccata» né dipendenze fra fasi (solo ordine e «in parallelo»); `cantiere_segnalazioni.stato` | no | no | richiede funzione preliminare | – | – |
| Cantieri | Cantiere in ritardo / lavori conclusi | `orders.work_end_date` + `status` | `site_overdue`, `order_work_completed` | sì | già implementato | `check-scheduled-triggers` | filtrano sul testo `orders.status`, non su `commessa_aperta()`: allineamento non verificato |
| Programmazione | Persone sovrapposte, capacità superata, piano diverso dal rilevato | RPC `programmazione_cruscotto`, `programmazione_verifica_giorni` | no | no (`resource-overlap`) | richiede funzione preliminare: versione chiamabile dal motore | nuovo caso periodico | – |
| Programmazione | Mezzi sovrapposti | bloccato già al salvataggio (`mezzi_piani_cantiere`) | – | – | non applicabile: è impedito | – | – |
| Programmazione | Copertura materiali della fase | `materiali_fasi_validazione`, `oda_copertura_righe`, `prelievi_campo`, `orders.fulfillment_status` | no | no | presente ma non collegato | – | – |
| Programmazione | Meteo avverso | previsioni solo nel browser (`useWeatherForecast.ts`); sul server solo meteo attuale della sede | no | no | richiede funzione preliminare | – | nessuna previsione per cantiere sul server |
| Cantieri | Nessuna attività / nessun aggiornamento da N giorni | `campo_rapportini.data_lavoro`, `giornale_lavori`, `foto_cantiere`, `order_events`, `note_cantiere` | no | no | presente ma non collegato | controllo periodico | – |
| Cantieri | Segnalazione urgente dal cantiere | `cantiere_segnalazioni` (aperta → risolta, urgenza) | no | no (`site-blocked`) | presente ma non collegato | trigger sulla tabella | – |
| Varianti | Variante creata / in attesa / approvata / rifiutata | `ordini_variazione` (`status`, `impatto_economico`, `impatto_giorni`, `firma_token`, `link_expires_at`), RPC `variation_workflow_commit` (`20281014113913`) | no | leggibile solo come variabile | presente ma non collegato | trigger sul cambio di stato | – |
| Varianti | Firma della variante in scadenza | `ordini_variazione.link_expires_at` (30 giorni) | no | no | presente ma non collegato | controllo periodico | – |
| Varianti | Variante approvata ma non entrata nei lavori | `variante_crea_lavori` crea fase e voci da sola (`20281215100000`); se fallisce resta vuota | no | no | parziale | stesso trigger: verificare che esista la fase con origine «variante» | – |
| Varianti | Variante eseguita / non fatturata | nessuno stato «eseguita» o «fatturata», nessun legame variante–fattura | – | – | richiede funzione preliminare | – | – |
| Extra | Lavori extra e materiale non previsto | `rapportino_voci_libere`, `appalto_rendiconto_righe.extra_contratto`, `rapportino_materiali_regolarizzati` | no | no (`extra-to-quote`) | presente ma non collegato | trigger all'approvazione del rapportino | – |
| Chiusura | Lavoro finito segnalato dal cantiere | `campo_rapportini.lavoro_completato`, `firma_cliente_at` | no | no | presente ma non collegato | trigger sul rapportino | – |
| Chiusura | Collaudo / verbale di consegna finalizzato | `order_acceptance_reports`, funzione `collaudo-commessa`; `orders.operational_checklist` | campanella | no | presente ma non collegato | trigger su finalizzato | – |
| Chiusura | Completato ma non fatturato | `order_installments`, `invoices.order_id`, `operational_checklist.fatturazione` | no | no | richiede funzione preliminare: residuo da fatturare, varianti comprese | controllo periodico | – |
| Chiusura | Controlli di chiusura | `orders.operational_checklist` (sopralluogo, materiale, posa, collaudo, fatturazione) | no | no (`closure-checklist`) | presente ma non collegato | controllo periodico | – |
| Chiusura | Stati di chiusura distinti (operativa, documentale, economica, finanziaria) | non esistono | – | – | richiede funzione preliminare | – | – |
| Chiusura | Fascicolo finale di consegna | non esiste (`generale-dossier-invia` è un'altra cosa) | – | – | richiede funzione preliminare | – | – |
| Chiusura | Registrazione garanzia | `impianti_cliente.garanzia_scadenza`, `stock_units.warranty_expires_at` | no | no | presente ma non collegato | controllo periodico | – |

**Opportunità non previste dal documento**

- Richieste di materiale dal cantiere (`prelievi_campo` da confermare, `serve_entro` sul ticket).
- `ai-proactive-proposals-daily` crea proposte «cantiere in ritardo» fuori dal motore: è un doppione di `site_overdue`, da unificare.

---

## 3. Personale, presenze, rapportini, costo del lavoro, ferie e turni (sezioni 20 e 21)

**Come funziona oggi**

- **Timbrature** — `campo_timbrature` viene copiata da un trigger in `hr_timbrature`, il registro canonico (`20280218000000_timbrature_una_sola_verita.sql`). Correzioni in `campo_timbrature_correzioni`.
- **Rapportini** — `campo_rapportini.stato`: bozza / inviato / approvato / rifiutato; sempre legati a una commessa. Approvazione riservata all'ufficio. Correzione dopo l'approvazione solo con RPC `rapportino_correggi` (motivo obbligatorio, storico in `rapportino_modifiche`, `20290115170000`).
- **Costo orario** — `costi_orari_storico` con `valido_dal` e vincolo di unicità: due validità non possono sovrapporsi. RPC `personale_senza_costo` funziona solo con un utente collegato.
- **Promemoria già attivi fuori dal motore** — `public.campo_promemoria()`: uscita 17:30, rapportino 18:30, riepilogo ufficio 07:30, avviso del giorno dopo 19:00 (`20280910000000`, `20290610100300`). Orari e soglie uguali per tutti.
- **Anomalie già calcolate** — RPC `programmazione_cruscotto` (`20290805130000`): rapportino atteso, sovrapposizione, capacità, piano diverso dal rilevato. Richiede un utente collegato: il motore non può chiamarla.
- **Ferie** — le richieste vere stanno in `hr_richieste` (create dall'operaio in `src/pages/campo/CampoFerie.tsx`, approvate con RPC `hr_update_richiesta_stato`). Gli eventi registrati dall'ufficio stanno in `hr_assenze_eventi`. **Non esiste un modulo turni.**
- **Limiti del motore** — `aggiorna_campo` scrive solo su contatti, opportunità, ticket, attività, commesse e fatture; `wait_for_event` non ha eventi di personale o cantiere.

| Modulo | Funzionalità | Dati | Evento oggi | Nel motore | Classe | Aggancio | Rischio |
|---|---|---|---|---|---|---|---|
| Presenze | Uscita non timbrata | `campo_timbrature` | promemoria 17:30 solo all'operaio | no | presente ma non collegato | nuovo caso periodico o evento da `campo_promemoria` | basso |
| Presenze | Entrata mancante | `hr_giornate`, programmazione | nessuno | no | richiede funzione preliminare | versione di `programmazione_cruscotto` per il motore | basso |
| Presenze | Timbrature sovrapposte | `hr_timbrature` | nessuno | no | mancante | nuova query | basso |
| Presenze | Presenza senza cantiere | `campo_timbrature.order_id` vuoto | solo pannello ufficio | no | presente ma non collegato | controllo periodico | basso |
| Presenze | Ore oltre soglia | `campo_controlla_ore_persona` (blocca oltre 24 h); anomalia capacità | blocco all'approvazione | no | parziale | come «entrata mancante» | medio |
| Rapportini | Rapportino mancante entro un'ora | `campo_rapportini`, programmazione | promemoria 18:30 all'operaio | no (`report-missing`) | presente ma non collegato | `campo_promemoria` / caso periodico con orario per azienda | basso |
| Rapportini | Rapportino senza descrizione | `descrizione_lavori` facoltativa | nessuno | no | mancante | trigger dopo l'invio | basso |
| Rapportini | Inviato e non approvato | `stato='inviato'` | riepilogo 07:30; avviso a ogni invio (`campo_rapportino_avvisa_ufficio`) | no | presente ma non collegato | stesso trigger | basso |
| Rapportini | Approvato / rifiutato | `stato`, `motivo_rifiuto` | notifica all'operaio (`tg_campo_rapportino_esito`) | no (`report-approved/rejected`) | presente ma non collegato | stesso trigger: aggiungere l'evento | basso |
| Rapportini | Corretto dopo l'approvazione | `rapportino_modifiche` | nessuno | no | presente ma non collegato | `rapportino_storico_trg` | medio: ore e costi |
| Rapportini | Timbrature diverse dai rapportini | `campo_regole_azienda.avviso_scostamento_minuti` | solo avviso al capo nell'app | no | parziale | punto di approvazione | basso |
| Costo lavoro | Costo orario mancante | RPC `personale_senza_costo` (`20291214223000`) | nessuno | no | richiede funzione preliminare | variante per il motore | alto: dato retributivo |
| Costo lavoro | Costo orario cambiato | `costi_orari_storico` | nessuno | no | presente ma non collegato | trigger sulla tabella | alto: dato retributivo |
| Costo lavoro | Validità del costo sovrapposte | impedite dal vincolo | – | – | non applicabile | – | – |
| Costo lavoro | Straordinari da verificare | `campo_rapportini.ore_straordinario`; `hr_richieste` | nessuno | no | presente ma non collegato | trigger | medio |
| Presenze | Correzione timbratura in attesa | `campo_timbrature_correzioni.stato` | notifiche dal database | no | presente ma non collegato | trigger esistente | basso |
| Ferie | Ferie richieste dall'operaio | `hr_richieste` (in_attesa) | notifica all'amministratore | **no**: `ferie_richiesta` ascolta `hr_assenze_eventi` e la tabella non usata `leave_requests` | parziale, collegato alla tabella sbagliata | trigger su `hr_richieste` | **alto**: il campo `tipo` espone malattia/infortunio |
| Ferie | Assegnato a un cantiere durante ferie approvate | `hr_richieste` + `order_campo_assignments`; `src/lib/orders/assenzeCantiere.ts` | nessuno | no | richiede funzione preliminare | trigger sull'assegnazione, mostrando solo le date | **alto**: tipo di assenza |
| Ferie | Squadra incompleta | `squadre_componenti`, programmazione | nessuno | no (`team-uncovered`) | mancante | – | basso |
| Ferie | Ferie in fase critica | nessun dato sulle «fasi critiche» | – | – | richiede funzione preliminare | – | – |
| Turni | Turno scoperto | nessun modulo turni | – | – | non applicabile | – | – |
| Personale | Dipendente creato | `employees` (`fire_employee_automation`) | sì | `dipendente_creato` | già implementato | – | il modulo vivo è `hr_profili`: non verificato che l'evento parta da lì |
| Personale | Contratto in scadenza | `hr_profili.data_cessazione` (`check-scheduled-triggers:740`) | sì | `contratto_in_scadenza` | già implementato | – | basso |

**Da correggere prima di tutto:** `ferie_richiesta` non parte quando l'operaio chiede le ferie; il filtro «ferie» non può mai scattare (non è fra i tipi di `hr_assenze_eventi`); il dato passato al flusso contiene il tipo di assenza.

**Opportunità non previste:** note spese (`campo_spese`), fermi per maltempo (`campo_fermi` → pratica di cassa integrazione), chiusura del mese (`hr_chiusure_mensili`).

## 4. Sicurezza, documenti e conformità (sezione 22)

- Quattro archivi con scadenza: `hr_documenti`, `sicurezza_documenti` (PSC, POS, DURC, patente a crediti, PiMUS, formazione, DPI…), `azienda_documenti`, `mezzi_documenti`; vista unica `sicurezza_scadenze` (`20290113100000`).
- Solo `sicurezza_fascicolo` ha un ciclo di verifica: da_richiedere → richiesto → ricevuto → integrazione → verificato.
- I requisiti degli addetti (`sicurezza_verifiche_addetti`) **non bloccano le assegnazioni**.
- Il controllo giornaliero `supabase/functions/hr-check-scadenze/index.ts` (07:34) manda campanella ed email per tutto, ma **scrive un evento per il motore solo per il personale** (riga 213).

| Funzionalità | Dati | Evento oggi | Nel motore | Classe | Aggancio | Rischio |
|---|---|---|---|---|---|---|
| Documento del personale in scadenza / scaduto | `hr_documenti.data_scadenza` | `hr_document_expiring` | `documento_hr_in_scadenza` | già implementato | – | medio: visita medica, idoneità, permesso di soggiorno |
| Scadenze sicurezza / azienda / mezzi | `sicurezza_scadenze`, `azienda_documenti`, `mezzi_scadenze` | solo campanella ed email | no | presente ma non collegato | `hr-check-scadenze`: `controllaSicurezza`, `controllaDocumentiAzienda`, `controllaMezzi` | basso |
| Documento obbligatorio mancante | `sicurezza_fascicolo.stato`; `sicurezza_verifiche_addetti` da_integrare | nessuno | no (`document-missing`) | presente ma non collegato | trigger su `sicurezza_fascicolo` | medio |
| Documento rifiutato / non validato | `sicurezza_fascicolo` (integrazione); in `hr_documenti` non c'è uno stato | nessuno | no | presente ma non collegato / richiede funzione preliminare per il personale | trigger sullo stato | medio |
| Assegnato senza requisiti verificati | `sicurezza_verifiche_addetti`, `order_campo_assignments` | nessuno | no | richiede funzione preliminare | assegnazione + `useRequisitiAddetti` | medio |
| Checklist di sicurezza incompleta | `checklist_sicurezza.completata/firmata` | nessuno | no | presente ma non collegato | controllo periodico | basso |
| Infortunio / quasi incidente non preso in carico | `sicurezza_eventi.stato`, `azioni_correttive` (`20290523110000`) | notifica all'inserimento | no | presente ma non collegato | trigger su `sicurezza_eventi` | **alto**: dati sanitari da tenere fuori dal flusso |
| Non conformità aperta / scaduta | `verbali_sicurezza.esito` senza stato né scadenza; `adempimenti_sicurezza.scadenza_data` | solo adempimenti | no | parziale / richiede funzione preliminare | – | medio |

Tabelle senza uso nell'app: `employee_visite_mediche`, `durc_documents`. Non usarle come fonte.

## 5. Subappaltatori, mezzi e attrezzature, qualità e collaudi (sezioni 23, 24, 25)

| Modulo | Funzionalità | Dati | Evento oggi | Nel motore | Classe | Aggancio | Rischio |
|---|---|---|---|---|---|---|---|
| Subappalti | Ditta assegnata a una commessa | `subappaltatori_assegnazioni`, `subappalto_affidamenti` | no | no | presente ma non collegato | trigger all'inserimento | basso |
| Subappalti | Contratto: stato, fine prevista | `contratti_subappalto` | no | no | presente ma non collegato | trigger sullo stato + controllo periodico | medio: importi riservati |
| Subappalti | Documenti e DURC in scadenza | `subappaltatori_documenti.scadenza` (`alert_expired_sent_at` mai scritto); `subappaltatori_sicurezza.durc_scadenza` | DURC: campanella ed email; altri: niente | no | parziale | `hr-check-scadenze` + caso periodico | basso |
| Subappalti | SAL della ditta creato / contestato / approvato | `sal_subappaltatori`, `sal_sub_verbali` | no | no | presente ma non collegato | trigger | medio: importi |
| Subappalti | Fattura collegata o in conflitto col contratto | RPC `subappalto_collega_fattura` (`20290415210000`) | solo il collegamento | `costo_registrato` generico | parziale | evento dentro la RPC | medio |
| Subappalti | Costo oltre il contratto / acconto oltre | `src/lib/subappaltatori/riconciliazioneContratto.ts`, `controlloFatturaSubappalto.ts` (calcolo nel browser) | no | no | richiede funzione preliminare | portare il controllo sul server | medio |
| Subappalti | Pagamenti dovuti | `sal_sub_pagamenti`, `company_costs.due_date` | `cost_due` | `costo_in_scadenza` generico | parziale | filtro sul fornitore | basso |
| Subappalti | Ritenuta di garanzia matura | `ritenute_garanzia.data_svincolo_prevista`, `ritenute_mature_avvisa()` (`20290704100400`) | solo campanella | no | parziale | stessa funzione | basso |
| Subappalti | Valutazione della ditta | nessun dato | – | – | richiede funzione preliminare | – | – |
| Mezzi | Assegnazione / prenotazione | `mezzi_piani_cantiere`, RPC `salva_piano_mezzo_operativo` | no | no | presente ma non collegato | trigger | basso |
| Mezzi | Revisione, assicurazione, bollo, tagliando, soglia km/ore | `mezzi_documenti`, `mezzi_manutenzioni`, vista `mezzi_scadenze` | campanella ed email | no | presente ma non collegato | `hr-check-scadenze` (~riga 280) | basso |
| Mezzi | Guasto o danno segnalato | `mezzi_segnalazioni`; `mezzi_segnalazione_avvisa()` (`20290502082200`) | campanella | `vehicle-fault` indicato come «fonte mancante», ma la fonte c'è | presente ma non collegato | stessa funzione; ammettere l'entità «mezzo» | basso |
| Mezzi | Noleggio non rientrato | `mezzi_piani_cantiere.al_concordato/rientrato_il` | no | no | presente ma non collegato | caso periodico | basso |
| Mezzi | Rientro registrato | RPC `registra_rientro_piano_mezzo` | no | no | presente ma non collegato | dentro la RPC | basso |
| Mezzi | Giornata del mezzo non compilata | `mezzi_giornate` | no | no | presente ma non collegato | controllo serale | medio |
| Qualità | Collaudo positivo / con riserve / negativo | `order_acceptance_reports` (esito e azioni dentro un campo JSON), `collaudo-commessa` | campanella | no | presente ma non collegato | `collaudo-commessa/index.ts` (`finalize`/`sign`) | medio |
| Qualità | Azione correttiva scaduta | dentro lo stesso JSON | no | no | richiede funzione preliminare | – | medio |
| Qualità | Difetti e non conformità | nessuna tabella dedicata | – | – | richiede funzione preliminare | – | – |
| Qualità | Reclamo cliente / reclamo al fornitore | si usa il ticket; stato `reclamo_fornitore` non selezionabile nel filtro | evento ticket | `ticket_creato`, `ticket_stato_cambiato` | parziale | `flow-node-catalog.ts` ~riga 868 | basso |

## 6. Garanzie, assistenza e manutenzioni (sezione 27)

| Funzionalità | Dati | Evento oggi | Nel motore | Classe | Aggancio | Rischio |
|---|---|---|---|---|---|---|
| Ticket creato / cambio stato | `tickets` (`fire_ticket_automation`) | sì | `ticket_creato`, `ticket_stato_cambiato` | già implementato, con i limiti sotto | – | – |
| Filtro sullo stato | 15 stati reali, 4 selezionabili | sì | mancano reclamo_fornitore, da_fatturare, da_riprogrammare, in_attesa_merce, programmato, annullato, aperto | parziale | `flow-node-catalog.ts` | basso |
| Ticket riaperto | `old_status` è nell'evento | sì | manca il filtro «da stato» | parziale | catalogo + `_shared/automationFilters.ts` | basso |
| Scadenza garanzia | `impianti_cliente.garanzia_scadenza` | no | campo offerto nelle condizioni (`src/types/automationBuilder.ts:341`) ma mai valorizzato | parziale | nuovo caso periodico | basso |
| Dentro / fuori garanzia | `tickets.a_pagamento`, `motivo_gratuito`; nessun calcolo dalla data | no | no | richiede funzione preliminare | `fire_ticket_automation` | basso |
| Ticket ricorrenti per prodotto / modello / fornitore | `tickets.impianto_id`, `impianti_cliente` | no | no | richiede funzione preliminare (serve un conteggio) | trigger alla creazione | medio |
| Solleciti del cliente | `tickets.richiami_count`, RPC `ticket_segna_richiamo` | no | no | presente ma non collegato | `fire_ticket_automation` | basso |
| Merce del ticket | `tickets.merce_stato`, `merce_mancante`; `purchase_orders.ticket_id` | no | `carico_magazzino` generico | parziale | `fire_ticket_automation` | basso |
| Intervento da fatturare | `tickets.importo_finale`, `pagato`; stato `da_fatturare` | no | stato non selezionabile | presente ma non collegato | filtro stato | medio |
| Manutenzione periodica in scadenza | `piani_manutenzione.prossima_scadenza` | sì | `manutenzione_in_scadenza` | già implementato (vedi §10, punto 9) | – | – |
| Contratto di manutenzione in scadenza | `contratti_manutenzione.data_scadenza` | sì | `contratto_manutenzione_in_scadenza` | già implementato (vedi §10, punto 9) | – | – |
| Rapportino d'intervento firmato | `rapportini_intervento.firmato_il` | no | no | presente ma non collegato | trigger | basso |
| Soddisfazione dopo l'intervento | `nps_surveys` riguarda la piattaforma, non il cliente finale | no | no | richiede funzione preliminare | – | – |
| `crea_ticket` da manutenzione | azione esistente | – | non accetta impianto, tipo o piano | parziale | `process-automation` | il ticket perde il legame con l'impianto |

## 7. Gare d'appalto (sezione 28)

Il modulo **esiste, ma come progetto pilota**: `src/modules/gare-appalti/*`, `20290528113200_gare_pilota_bozze.sql` e successive, funzioni `gare-pilot-ai`, `gare-pilot-tools`. È abilitato per una sola azienda (vincolo in `gare_private.pilot`: Demo Azienda 2).

| Funzionalità | Dati | Evento oggi | Nel motore | Classe |
|---|---|---|---|---|
| Scadenza gara vicina | `gare_tenders.deadline_date/time` | no | no | presente ma non collegato |
| Requisito mancante / evidenza scaduta | `gare_requirements`, `gare_evidence.expires_on` | no | no | presente ma non collegato |
| Documento obbligatorio non approvato / firma mancante | `gare_documents` | no | no | presente ma non collegato |
| Attività di gara scaduta | `gare_tasks.due_date` | no | no | presente ma non collegato |
| Approvazione della partecipazione | `gare_participations.decision` | no | no | parziale: non c'è un vero passaggio di approvazione |
| Esito vinta / persa | testo libero | no | no | richiede funzione preliminare |
| Gara vinta → commessa | nessun legame | no | no | richiede funzione preliminare |

Finché il modulo è pilota su una sola azienda, automazioni generali sulle gare sarebbero una funzione «solo demo»: priorità bassa.

## 8. Portale cliente e collaborazione (sezione 29)

Il portale esiste (`/cliente/*`, `src/routes/portalRoutes.tsx`), spento di default (`companies.customer_portal_enabled`). Pagine pubbliche: preventivo, firme, prenotazione, feedback, recensione.

| Operazione | Dati | Evento oggi | Nel motore | Classe |
|---|---|---|---|---|
| Invito inviato / accettato / primo accesso | `create-customer/index.ts`; nessuna data registrata | no | no | richiede funzione preliminare |
| Documento visto / scaricato | `CustomerDocuments.tsx` non registra nulla | no | no | richiede funzione preliminare |
| Preventivo visto | `quotes.viewed_at` (`quote-sign`) | no | no | presente ma non collegato |
| Preventivo accettato / rifiutato | `quote-sign`, `fea-*` → `fire_quote_automation` | sì | `preventivo_accettato/rifiutato` | già implementato |
| Firma completata / rifiutata / scaduta | `signature_requests.status`, cron `fea-expire-stale-requests` | solo attraverso il preventivo | no | presente ma non collegato |
| Variante approvata / rifiutata dal cliente | `ordini_variazione`, `odv_reject_with_token`, `firma-odv-webhook` | solo notifica all'azienda | no | presente ma non collegato |
| Messaggio del cliente sul ticket | `ticket_messages` | no | no | presente ma non collegato |
| Foto caricata dal cliente | non esiste il caricamento | no | no | richiede funzione preliminare |
| Pagamento registrato | `invoice_payments` → `fire_payment_automation` | sì | `pagamento_ricevuto` | già implementato |
| Richiesta di assistenza | `tickets` da `CreateTicket.tsx` | sì | `ticket_creato` | già implementato |
| Appuntamento prenotato / annullato | `appointments` da `public-booking-crea` | sì, solo con contatto collegato | `appuntamento_*` | già implementato |
| Feedback / recensione | `nps_surveys`, recensioni pubbliche | no | no | presente ma non collegato |

## 9. Da dove partono davvero gli eventi

Tutti gli eventi finiscono in `automation_trigger_events`; l'esecutore li traduce con `TRIGGER_EVENT_MAP` (`process-automation/index.ts:302-396`). Nessun evento parte dal browser.

| Trigger | Da dove parte | Note |
|---|---|---|
| contatti e tag | `fire_marketing_automation` (`20280922230000`, `20280925001500`) · `marketing_contacts` | saltato se cambia solo l'ultima attività |
| opportunità | stessa funzione · `marketing_opportunities` | l'entità del flusso è il **contatto**; nessun evento sul cambio di titolare |
| `appuntamento_*` | stessa funzione · `appointments` | **non parte se manca il contatto** |
| `form_compilato` | `fire_form_submission_automation` + RPC `trigger_form_automations` | doppioni scartati entro un'ora |
| `campagna_facebook_lead` | `meta-process-leads/index.ts:189` | – |
| `dipendente_creato` | `fire_employee_automation` · `employees` | – |
| `ferie_richiesta` | `fire_leave_automation` · `leave_requests` | tabella non usata: vedi §3 |
| candidati e colloqui | `20280902130000` | nessuna variabile «candidato» nei messaggi |
| `ordine_creato` / `cantiere_creato` | `fire_order_automation` · `orders` | stesso evento |
| `cantiere_lavori_conclusi` | solo controllo periodico (`check-scheduled-triggers:687`) | elenco fisso di stati |
| attività | `fire_task_automation` (`20280903310000`) | emette anche «riaperta», non in catalogo |
| ticket | `fire_ticket_automation` | guarda solo lo stato |
| `scorta_minima`, `prodotto_esaurito` | `fire_stock_automation` · `warehouse_stock`, solo in aggiornamento | un articolo che nasce sotto scorta non avvisa |
| `carico_magazzino` | `fire_stock_movement_automation` (`20290824120000`) | escluso il rientro da commessa |

**Vie che saltano gli eventi (verificate):** scenario demo, ripristino di un backup, alcune bonifiche una tantum. Le funzioni operative ingoiano i propri errori (l'evento può mancare in silenzio); `fire_marketing_automation` no: un suo errore blocca il salvataggio del contatto.

**Condizioni e variabili**

- Filtri (`_shared/automationFilters.ts`): uguale, diverso, contiene, vuoto/non vuoto, maggiore/minore, fra, date relative, gruppi E/O.
- Il nodo «Se» sa risalire ai record collegati (contatto, opportunità/appuntamento/attività più recenti).
- **Nessun conteggio o somma**: è il limite che blocca «troppe opportunità aperte», «ticket ricorrenti», «CPL oltre soglia».
- Variabili nei messaggi (`_shared/automationEmail.ts`): **mancano candidato, magazzino, mezzo, gara, sopralluogo**.
- Gli importi sono oscurati se chi ha scritto il flusso non ha il permesso di vederli (`20290801123300`).

## 10. Difetti trovati leggendo, su funzioni già attive

Da confermare con una prova prima di correggere.

1. **`ferie_richiesta`** non parte sulle richieste vere e porta nel flusso il tipo di assenza (malattia, infortunio). **Correzione pronta in bozza** (vedi sotto).
2. ~~Filtro priorità di `ticket_creato`~~ — **falso allarme**: verificato che il filtro tratta «media» e «normale» come la stessa cosa (`_shared/automationFilters.ts`). Cambiata solo l'etichetta in «Normale».
3. **`ticket_senza_risposta`** scattava anche su ticket annullati o con preventivo rifiutato. **Corretto in locale.**
4. **`aggiorna_campo` sulla descrizione del ticket** falliva: il campo ammesso era `description`, la colonna è `descrizione`. **Corretto in locale** (i flussi già salvati continuano a funzionare).
5. **`opportunita_stale`** misura su `updated_at`: basta un tag per azzerare i giorni di fermo. **Aggiunta in locale la scelta «I giorni si contano da»**: ultima modifica (come oggi, predefinito) oppure ultimo contatto col cliente o cambio di fase.
6. **`marketing_consent` non è controllato** prima degli invii; nessun tetto di messaggi per contatto.
7. **`alert-manutenzione`**: senza controllo di accesso e senza protezione dai doppioni. Oggi nessun orario la chiama; da ritirare o far passare da `pianifica_visita`.
8. **Appuntamenti senza contatto**: nessun trigger parte. **Correzione pronta in bozza** (vedi sotto).
9. **Da verificare sul database vero**: l'ultimo file che ridefinisce i tipi di entità ammessi per le iscrizioni (`20280902140000`) non contiene `manutenzione`, `contratto_manutenzione`, `stock_movement`; un commento in `20290824120000` dice che in produzione sono accettati. Se non lo fossero, i due trigger di manutenzione non iscriverebbero nessuno.
10. **`cantiere_fase_completata`**: il dato porta `phase_name`, il catalogo promette `fase.nome` (variabile forse vuota).
11. **`site_overdue` / `order_work_completed`** leggono il testo `orders.status` invece dello stato vero della commessa.
12. **Cron `meta-ads-automation-runner-hourly`** punta a una funzione assente dal repository.

**Correzioni fatte in locale dopo l'analisi (18/12/2026, non pubblicate, non provate su flussi veri):** punti 3, 4, 5 qui sopra; il filtro di `ticket_stato_cambiato` ora offre tutti i 15 stati e un nuovo «Solo se prima era» per riconoscere il ticket riaperto. Controllate la sintassi dei file e, con una prova a mano, il filtro «da stato»; la suite di test non è stata lanciata (in questa copia mancano le dipendenze).

### Seconda tornata di correzioni (18/12/2026, solo in locale)

Niente è stato applicato al database, pubblicato o spedito. Prove e limiti: `docs/automazioni/simulazioni/README.md`.

**Già nel codice del ramo** (funzionano appena il ramo viene pubblicato, senza migrazione):

| Cosa | Dove | Provato |
|---|---|---|
| Scadenze dei **documenti dell'azienda** → trigger nuovo `documento_azienda_in_scadenza` | `hr-check-scadenze` + catalogo + motore | test, non su dati veri |
| Scadenze della **sicurezza di cantiere** → trigger nuovo `scadenza_sicurezza` (parte sulla commessa; senza cantiere, sull'azienda) | come sopra | test, non su dati veri |
| Scadenze dei **mezzi**: l'evento `vehicle_deadline_expiring` viene già scritto, ma la voce di catalogo aspetta la migrazione (serve il tipo «mezzo») | `hr-check-scadenze` | test, non su dati veri |
| Filtro ferie: tolta «Malattia» dall'editor | catalogo | test |
| Corretto un mio errore del primo giro: la correzione sul campo «descrizione» del ticket faceva fallire 5 test esistenti (`automationRuntime`) | test | 424 test verdi |

**In bozza, da applicare al database** (`docs/automazioni/bozze-migrazioni/20291219100000_automazioni_eventi_operativi.sql`, fuori da `supabase/migrations` di proposito):

| Punto | Evento | Scatta quando |
|---|---|---|
| Ferie (difetto 1) | `leave_requested` da `hr_richieste` | nasce una richiesta di ferie/permesso; il tipo esce solo come ferie / permesso / altro |
| | `leave_request_decided` | l'ufficio approva o rifiuta |
| | `absence_registered` | l'ufficio registra un'assenza (prima usciva come «ferie richieste» col tipo in chiaro) |
| Appuntamenti senza contatto (difetto 8) | `appointment_*` con record = appuntamento | solo se manca il contatto: con il contatto resta il trigger di oggi |
| Rapportini | `report_submitted` / `report_approved` / `report_rejected` / `report_corrected` | cambio di stato; correzione dopo l'approvazione. Senza costi nel dato |
| Varianti | `variation_status_changed` | nasce o cambia stato. Senza importo nel dato |
| Misure | `measures_changed_after_confirmation` | una misura già confermata viene modificata |
| Collaudo | `acceptance_report_finalized` / `acceptance_report_signed` | verbale chiuso; firmato dal cliente |
| Mezzi | `vehicle_fault_reported` | segnalazione di guasto o danno |
| Lavorazioni | `site_subphase_overdue` | parte l'avviso di ritardo di una lavorazione, una volta per ritardo |
| Iscrizioni | tipo `mezzo` ammesso | la regola esistente viene conservata e allargata |

Le voci di catalogo corrispondenti (13) sono pronte in `docs/automazioni/bozze-migrazioni/voci-catalogo-dopo-migrazione.ts`: si accendono insieme alla migrazione, non prima, perché il test `automationCatalog` vieta le voci il cui evento non è emesso da nessuno.

**Ordine per andare online:** 1) provare la bozza sul database vero in transazione annullata; 2) `apply_migration` e riallineo della versione; 3) copiare il file in `supabase/migrations`; 4) copiare voci e mappa nel catalogo e nel motore; 5) push.

**Manutenzioni in scadenza (difetto 9):** non risolto, resta da verificare sul database vero quali tipi ammette oggi la regola delle iscrizioni. La bozza non la riscrive: la legge e ci aggiunge solo «mezzo», quindi non può togliere nulla. Se dalla verifica mancano `manutenzione`, `contratto_manutenzione`, `stock_movement`, vanno aggiunti allo stesso modo.

**Pezzi generici del motore che servono (non scritti qui, da decidere con chi cura il motore):**

1. **Rientro per evento, non per record.** Rapportini, varianti e scadenze partono sulla commessa o sull'azienda: il secondo rapportino della stessa commessa non rientra in un flusso già concluso se il flusso non ha «consenti rientro». Serve una regola «una iscrizione per evento» per questi trigger. Non ho verificato come si comporta `commercial_automation_trigger_enroll`.
2. **Record operativi nel contesto.** Mezzo, rapportino, richiesta di ferie e verbale di collaudo non sono tra i record che il motore sa caricare (`_shared/automationContext.ts`): nei messaggi funzionano le variabili dell'evento, non le condizioni sui campi del record.
3. **Filtro generico sul dato dell'evento** (es. esito del collaudo, guasto o danno): oggi ogni filtro ha una chiave scritta a mano.
4. **Passi verso il cliente senza destinatario** (appuntamento senza contatto): va verificato che il motore li salti in modo pulito invece di fallire.

**Non provato:** nessuna esecuzione vera di un flusso; nessuna prova sul database vero; nessun controllo a schermo dell'editor (le due voci nuove sono state verificate solo dai test); nessuna build e nessun typecheck completo.

## 11. Elenco finale per priorità

Criterio usato (lettura mia della sezione 47, da confermare): **P0** = errori e rischi su ciò che è già attivo (privacy, consenso, trigger che non scattano); **P1** = alto valore e costo basso, perché dato e avviso esistono già e manca solo l'evento; **P2** = serve un nuovo controllo periodico o un trigger nuovo su dati esistenti; **P3** = serve prima una funzione o un dato che oggi manca; **P4** = valore basso, modulo pilota o non applicabile.

**P0 — correggere prima di aggiungere**

1. `ferie_richiesta`: spostarlo su `hr_richieste` e togliere il tipo di assenza dal dato (§3).
2. Consenso marketing e tetto di messaggi per contatto negli invii (§1).
3. `opportunita_stale` su ultima attività / cambio fase, con filtro pipeline (§1).
4. Filtri e campi del ticket: priorità «normale», stati mancanti, «da stato», campo `descrizione`, ticket chiusi esclusi dal «senza risposta» (§6, §10).
5. Verifica sul database dei tipi di entità per manutenzioni e carichi (§10.9).
6. `alert-manutenzione` da ritirare (§10.7).
7. Variabili di `cantiere_fase_completata` e stato vero della commessa nei controlli di ritardo (§10.10-11).

**P1 — l'avviso c'è già, manca solo l'evento**

1. Rapportino inviato / approvato / rifiutato / corretto dopo l'approvazione (§3).
2. Scadenze di mezzi, sicurezza, documenti azienda e DURC dei subappaltatori da `hr-check-scadenze` (§4, §5).
3. Guasto o danno a un mezzo da `mezzi_segnalazione_avvisa` (§5).
4. Fase o sottofase in ritardo da `sottofasi_ritardo_avvisa` (§2).
5. Variante: cambio di stato e firma in scadenza (§2, §8).
6. Misure modificate dopo la conferma (§2).
7. Collaudo / verbale di consegna finalizzato (§2, §5).
8. Ritenuta di garanzia matura; budget pubblicitario vicino al tetto (§5, §1).
9. Campi già leggibili da esporre nel pannello condizioni: motivo di perdita, prossima azione, attribuzione, punteggio, già cliente, titolare (§1).
10. Solleciti del cliente e merce del ticket; preventivo visto; firma completata/rifiutata/scaduta (§6, §8).

**P2 — nuovo trigger o controllo periodico su dati esistenti**

1. Eventi dei sopralluoghi (creato, assegnato, completato, revisionato, convertito) e sopralluogo senza tecnico (§2).
2. Lead non contattato entro N minuti; opportunità senza prossima attività o senza preventivo; cambio di titolare (§1).
3. Rapportino mancante e uscita non timbrata con orario per azienda; presenza senza cantiere (§3).
4. Cantiere senza squadra, responsabile o date; nessuna attività da N giorni; segnalazione urgente; controlli di chiusura (§2).
5. Subappalti: assegnazione, contratto, SAL, fattura in conflitto (§5).
6. Noleggio non rientrato; giornata del mezzo mancante (§5).
7. Documento mancante o da integrare nel fascicolo sicurezza; evento di sicurezza non preso in carico, senza dati sanitari (§4).
8. Scadenza garanzia dell'impianto; rapportino d'intervento firmato (§6).
9. Recensione ricevuta o negativa; post social fallito o in attesa di approvazione; credenziali social in scadenza (§1).
10. Assegnazione dei lead per zona; obiettivi dei venditori raggiunti o no (§1).
11. Lavori extra e materiale non previsto verso «extra da preventivare» (§2).

**P3 — serve prima una funzione o un dato**

1. Conteggi e somme nelle condizioni (carico del venditore, ticket ricorrenti, CPL, campagna senza lead).
2. Versione per il motore di `programmazione_cruscotto` e `personale_senza_costo` (sovrapposizioni, capacità, entrata mancante, costo orario mancante).
3. Doppioni dei contatti: prima riempire il telefono normalizzato, poi solo segnalazione.
4. Esiti di chiamata e contatore dei tentativi come eventi.
5. Assegnato durante ferie approvate e senza requisiti verificati (solo date, senza tipo di assenza).
6. Completato ma non fatturato (residuo con varianti); variante eseguita / fatturata; stati di chiusura distinti; fascicolo finale.
7. Foto e misure obbligatorie del sopralluogo calcolate sul server.
8. Costo del subappalto oltre il contratto, calcolato sul server.
9. Dentro / fuori garanzia calcolato; soddisfazione dopo l'intervento.
10. Non conformità e azioni correttive come dati veri (oggi dentro un JSON o assenti).
11. Portale: invito, primo accesso, documento visto, foto dal cliente.
12. Meteo per cantiere sul server; budget di commessa; fasi «pronta/bloccata» e dipendenze.

**P4 — valore basso o non applicabile**

1. Gare d'appalto: modulo pilota su una sola azienda.
2. Turni: il modulo non esiste.
3. Validità del costo orario sovrapposte e mezzi sovrapposti: già impediti.
4. Commenti dai social: non presenti nel gestionale.
5. Valutazione dei subappaltatori: nessun dato.

## 12. Cosa non è stato verificato

- Nessuna prova in esecuzione: tutto viene dalla lettura dei file al commit indicato.
- Stato reale del database di produzione (vincoli, cron attivi, migrazioni delle planimetrie).
- Se `dipendente_creato` parte anche dal modulo `hr_profili`.
- Se `orders.status` resta allineato allo stato vero della commessa.
- Calcolo di ROAS e costo per appuntamento (ricavo per campagna non trovato).
- Numeri di riga indicati con «~» sono approssimativi.

