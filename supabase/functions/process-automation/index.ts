import { azioneVersoIlContatto, eLeadDiProva } from "../_shared/leadDiProva.ts";
import { resolveTriggerEvent } from "../_shared/automationTriggerEvent.ts";
import { chiusuraAttivita } from "../_shared/chiusuraAttivita.ts";
import { avvisoScadenza } from "../_shared/avvisoScadenza.ts";
import { prepareOperationsApproval, claimOperationsApproval, finishOperationsApproval, assertOperationsApproval } from "../_shared/operationsApprovals.ts";
import { operationsTriggerDecision, checkOperationsExecution, readOperationsPolicy } from "../_shared/operationsAutomationPolicy.ts";
import {executeCommercialPlatformEmail} from "../_shared/commercialPlatformEmail.ts";
import { commercialWorkflowTransition } from "../_shared/commercialWorkflowTransitions.ts";
import { createCommercialScopedDatabase, commercialDatabaseMode } from "../_shared/commercialScopedDatabase.ts";
import { commercialRenderFence, assertCommercialRenderFence, CommercialScopeDenied, resolveCommercialEventScope, commercialCandidateFlows, commercialQueueGuard, commercialActionAllowed, commercialRecipientAllowed, sameCommercialScope, filterCommercialEvidence, commercialFlowPayload } from "../_shared/commercialAutomation.ts";
import { matchesCompanyWhatsappWait } from "../_shared/automationWhatsappWait.ts";
import { enqueueCompanyOpenWa } from "../_shared/companyOpenWaQueue.ts";
import {prenotaSuCalendario} from "../_shared/calendarioPrenotazione.ts";
// Cambio piano in _shared/changeCompanyPlan.ts: lo stato dell'azienda segue il piano (30/10/2026).
/**
 * process-automation — esegue i nodi delle automazioni (trigger, delay, azioni).
 *
 * NB sulle notifiche interne (azione `notifica_interna`): l'invio ha una catena
 * di ripiego sul mittente, non un tentativo solo. Il perche' e il costo di non
 * averla sono documentati sul punto, cercare "Catena di ripiego sul MITTENTE".
 */
import { solariaWaitTimeoutDays, isSolariaCompat, solariaTimeoutValid, solariaReplyValue, runSolariaAction, solariaAfterDelay, solariaSkipOutgoing } from "../_shared/solariaCompat.mjs";
import { anticipoEntroLaFascia, preparaPromemoria, testoCheScade } from "../_shared/promemoriaPuntuale.ts";
import { canaleDelFreno, LIMITE_AL_MINUTO, riprovaDopoFreno } from "../_shared/frenoInvii.ts";
import {
  allungaCatena, canaleVersoPersona, catenaBloccata, catenaDi, consensoMancante, inviiAllaPersona, leggiPiano,
  chiaviDebito, debitoGiaSegnalato, incassoDaFermare, MOTIVO_INCASSO_SALDATO, saltaSeSenzaContatto, sollecitoDaFermare, MOTIVO_SENZA_CONSENSO, ORIGINE_IMPORTAZIONE, passoChiedeConsenso, pianoConsente, ripetizioneEccessiva,
  saltaPerImportazione, tettoPersona, valutaTetto, vieneDaImportazione,
} from "../_shared/automationGuards.ts";
import { calcolaConteggi } from "../_shared/automationConteggi.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { decryptMaybeEncrypted, getEncryptionKey } from "../_shared/encryption.ts";
import { romeMinuti, sendOpenWaMessage, OPENWA_PLATFORM_COMPANY_ID } from "../_shared/openwaSend.ts";
import { leggiFasceOrarie, minutiAllaFascia, parseOraMinuti } from "../_shared/openwaFinestraInvio.ts";
import { minutiAllApertura } from "../_shared/finestraFlusso.ts";
import { sendViaProviderWithFailover, loadProviderSettings, sanitizeFromName } from "../_shared/emailProvider.ts";
import { addEmailCredits, deductEmailCredits } from "../_shared/emailCredits.ts";
import { logEmailDelivery } from "../_shared/email-log.ts";
import { resolveSender } from "../_shared/resolveSender.ts";
import { getReplyAddress } from "../_shared/replyRoutes.ts";
import { getSuppressedEmailMap, normalizeEmailAddress } from "../_shared/emailSuppression.ts";

import { getCorsHeaders, secureHeaders } from "../_shared/headers.ts";
import { appendTrackingSig } from "../_shared/emailTrackingSignature.ts";
import { arcoDelRamo, inizioGiornoRoma, leggiPercentuali, letteraRamo, modalitaSplit, ramoEquilibrato, ramoPerNumero } from "../_shared/splitRami.ts";
import { nomeOpportunitaPulito, personeDaAvvisare, tagsUniti, testoNotaAggiornamento } from "../_shared/creaAggiornaOpportunita.ts";
import { campiPersonalizzatiDelModello, valoriDelModello } from "../_shared/variabiliModelloWhatsApp.ts";
import { conLinkCliccabili, fusoDelFlusso, invioEmailDaRimandare, MINUTI_RINVIO_EMAIL, mittenteDiRiserva, mittenteRifiutatoDalProvider, numeroWhatsApp, schedaAndataAvanti, senzaSpazioPrimaDellaVirgola, soloIndirizzo } from "../_shared/sequenzaContatto.ts";
import { mittenteDelPasso, dominiAmmessi, soloDominiDellAzienda } from "../_shared/mittenteAutomazione.ts";
import { calendarioDelGiorno, giornoAmmesso, leggiPeriodi, leggiSettimane } from "../_shared/attesaCalendario.ts";
import { classificaRispostaNutrimento, TAG_NUTRIMENTO_MENO } from "../_shared/nutrimentoRisposte.ts";
import { confrontoConOggi, eOperatoreData } from "../_shared/condizioniData.ts";
import { actionConfigErrors, conditionConfigErrors, delayConfigErrors } from "../_shared/automationValidation.ts";
import { automationWebhookUrl } from "../_shared/automationWebhook.ts";
import { automationNextContext } from "../_shared/automationNextContext.ts";
import { romaVersoUtc, urlGestione } from "../_shared/appuntamentiPubblici.ts";
import { fissaChiamataDaFascia } from "../_shared/chiamataDaFascia.ts";
import { isInternalRequest, isSuperAdminEmailAllowed, requireAuth, requireCompanyAccess, requireInternalSecret, resolveUserEmail } from "../_shared/auth.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";
import {
  COMPANY_ONLY_ACTION_IDS,
  isPlatformCompany,
  isPlatformEvent,
  PLATFORM_ACTION_IDS,
  PLATFORM_ADMIN_COMPANY_ID,
  PLATFORM_TRIGGER_EVENT_MAP,
  emitPlatformEvent,
  PLATFORM_EVENTS,
} from "../_shared/platformAutomation.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { changeCompanyPlan } from "../_shared/changeCompanyPlan.ts";
import { creaFasiCommessa } from "../_shared/fasiCommessa.ts";
import { platformCompanyAdmin } from "../_shared/platformCompanyAdmin.ts";
import { platformSubscriptionPlan } from "../_shared/platformSubscriptionPlan.ts";
import { brandEmailBody } from "../_shared/brandEmailBody.ts";
import { loadContactCustomFieldResolver, applyContactCustomFields } from "../_shared/contactCustomFields.ts";
import { nomeAzienda, nomeSaluto } from "../_shared/outreach-template.ts";
import { costruisciVariabiliCommessa, scegliFatturaDaAllegare, sostituisciVariabiliCommessa } from "../_shared/variabiliCommessa.ts";

import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
import { prendiInCarico } from "../_shared/presaInCarico.ts";
// 16/11/2026: matchesAutomationTriggerConfig ora accetta i lead del recupero senza page_id
// affidandosi al form_id (_shared/automationFilters.ts); questo commento tiene la funzione
// nell'elenco dei file cambiati, così il deploy la ripubblica col _shared aggiornato.
import { evaluateAutomationFilters, matchesAutomationTriggerConfig } from "../_shared/automationFilters.ts";
import { resolveAutomationRecord, loadAutomationCustomFields, automationEntityType, automationEventEntity, automationEventPayload } from "../_shared/automationContext.ts";
import { EMAIL_PREFIX_TYPES, EMAIL_RECORD_FIELDS, emailTokens, escapeEmailValue, emailContentEmpty, emailAddressList, automationEmailDelayMs, normalizeAutomationEmailConfig } from "../_shared/automationEmail.ts";
import { authorizeAutomationTrigger } from "../_shared/automationTriggerAccess.ts";
import { readAutomationCustomField, resolveAutomationCustomConfig, writeAutomationCustomField } from "../_shared/automationCustomFields.ts";
import { AUTOMATION_NATIVE_FIELDS, automationNativeField, customFieldId } from "../_shared/automationFieldContract.ts";
interface AutomationNode {
  id: string;
  flow_id: string;
  company_id: string;
  node_type: string;
  config_json: Record<string, any>;
  label: string | null;
}

interface AutomationConnection {
  id: string;
  flow_id: string;
  from_node_id: string;
  to_node_id: string;
  label: string | null;
}

serveConMetricheRapida("process-automation", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  const corsH = getCorsHeaders(req);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey);
  if(req.method==="GET"){
    const {data,error}=await supabase.rpc("automation_custom_fields_version");
    return new Response(JSON.stringify({capabilities:{custom_fields:!error&&data===1?1:0}}),{headers:{...corsH,"Content-Type":"application/json","Cache-Control":"no-store"}});
  }

  try {
    let body = await req.json();
    const { action } = body;

    // ── 1. Trigger: fire a new automation ──
    if (action === "trigger") {
      const internal = isInternalRequest(req);
      const requestKey = body.request_key;
      const preview = body.test_mode === true || body.dry_run === true || body.payload?.test_mode === true || body.payload?.dry_run === true;
      let actorId: string | null = null;
      if (!internal) {
        const { userId, supabaseAdmin } = await requireAuth(req, corsH);
        actorId = userId;
        if (!body.company_id || typeof body.company_id !== "string") {
          return new Response(JSON.stringify({ error: "company_id required" }), {
            status: 400,
            headers: { ...corsH, "Content-Type": "application/json" },
          });
        }
        await requireCompanyAccess(supabaseAdmin, userId, body.company_id, corsH);
        const userDb = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {global:{headers:{Authorization:req.headers.get("Authorization")!}}});
        body = await authorizeAutomationTrigger(supabaseAdmin, userDb, userId, body, corsH);
      }
      if (preview) return await handleTrigger(supabase, { ...body, test_mode: true });
      if (!internal && (typeof requestKey !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestKey))) {
        return new Response(JSON.stringify({ error: "Aggiorna la pagina e riprova l’iscrizione." }), { status: 400, headers: { ...corsH, "Content-Type": "application/json" } });
      }
      return await handleDirectTrigger(supabase, body, actorId, requestKey);
    }

    // ── 2. Process queue: poll pending trigger events, then execute queue items ──
    if (action === "process_queue") {
      requireInternalSecret(req, corsH);
      // First process any pending trigger events from DB triggers
      await processTriggerEvents(supabase);
      return await processQueue(supabase);
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsH, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    if (err instanceof Response) return err;
    console.error("process-automation error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsH, "Content-Type": "application/json" },
    });
  }
});

// ────────────────────────────────────────────────────
// TRIGGER: Find matching published flows and enroll
// ────────────────────────────────────────────────────
async function handleDirectTrigger(supabase: any, body: any, actorId: string | null, requestKey?: string) {
  // Preview requests never create a durable source or any business writes.
  if (body.test_mode === true || body.dry_run === true || body.payload?.test_mode === true || body.payload?.dry_run === true) return handleTrigger(supabase, { ...body, test_mode: true });
  const token = crypto.randomUUID();
  const { data: registration, error } = await supabase.rpc("commercial_automation_register_trigger", {
    p_company: body.company_id, p_actor: actorId, p_key: typeof requestKey === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestKey) ? requestKey : crypto.randomUUID(), p_token: token,
    p_input: { trigger_event: body.trigger_event, entity_id: body.entity_id, entity_type: body.entity_type || "contact", manual_flow_id: body.manual_flow_id ?? null, payload: body.payload || {} },
  });
  if (error) throw error;
  if (registration?.result) return jsonResponse(registration.result);
  const event = registration?.event;
  if (!event?.id) throw new Error("Richiesta di iscrizione non registrata");
  const lease = async (operation: "claim" | "renew" | "finish" | "retry") => {
    const { data, error } = await supabase.rpc(`commercial_automation_trigger_${operation}`, { p_company: event.company_id, p_event: event.id, p_token: token });
    if (error) throw error;
    return data === true;
  };
  if (registration.claimed !== true) return jsonResponse({ error: "Iscrizione in elaborazione: verifica la cronologia prima di riprovare." }, 409);
  const guard = async () => { if (!await lease("renew")) throw new Error("Presa in carico dell’iscrizione scaduta"); };
  try {
    await guard();
    const response = await handleTrigger(supabase, { trigger_event: event.trigger_event, company_id: event.company_id, entity_id: event.entity_id, entity_type: event.entity_type, payload: event.payload,
      source_event_id: event.id, manual_flow_id: event.payload?._automation_flow_id, _triggerLeaseToken: token, _triggerLeaseGuard: guard });
    if (!await lease("finish")) throw new Error("Esito dell’iscrizione non confermato");
    if (!response.ok) return response;
    return jsonResponse({ ...await response.json(), completed: true });
  } catch (error) {
    await lease(error instanceof CommercialScopeDenied ? "finish" : "retry");
    throw error;
  }
}

async function handleTrigger(supabase: any, body: any) {
  const { trigger_event, company_id, entity_id, entity_type, payload } = body;

  // Tests are read-only previews in the editor, never real enrollments.
  // Also protects older browser tabs still using the previous test endpoint.
  if (payload?.test_mode === true || payload?.dry_run === true || body.test_mode === true || body.dry_run === true) {
    return jsonResponse({ error: "Usa l’anteprima locale: i test non possono avviare esecuzioni reali.", enrolled: 0 }, 400);
  }

  if (!trigger_event || !company_id || !entity_id) {
    return jsonResponse({ error: "Missing trigger_event, company_id, or entity_id" }, 400);
  }

  // ── SEPARAZIONE AREA (trigger) ──
  // Un evento PLATFORM_* deve arruolare SOLO i flussi della platform-admin
  // company. Se arriva con un company_id di un'azienda è un errore o un
  // tentativo di leak cross-area → rifiuta. I flussi azienda non ricevono mai
  // questi eventi perché gli emettitori li scrivono con company_id piattaforma.
  if (isPlatformEvent(trigger_event) && !isPlatformCompany(company_id)) {
    return jsonResponse({
      message: "Platform trigger rejected outside platform context",
      enrolled: 0,
    });
  }

  // Find published flows for this company that have a trigger node matching this event
  let flowQuery = supabase
    .from("automation_flows")
    .select("id, version, config_json, allow_reentry, timezone")
    .eq("company_id", company_id)
    .eq("status", "published")
    .is("deleted_at", null);
  if (body.manual_flow_id) flowQuery = flowQuery.eq("id", body.manual_flow_id);
  if (trigger_event === "webhook_received") {
    if (typeof payload?._webhook_flow_id === "string" && /^[a-f0-9-]{36}$/i.test(payload._webhook_flow_id)) flowQuery=flowQuery.eq("id",payload._webhook_flow_id);
    else if (!body.manual_flow_id) return jsonResponse({error:"Webhook senza automazione di destinazione"},400);
  }
  const { data: flows, error: flowErr } = await flowQuery;

  if (flowErr) throw flowErr;
  if (!flows || flows.length === 0) {
    return jsonResponse({ message: "No published flows", enrolled: 0 });
  }

  const commercialScope = await resolveCommercialEventScope(supabase, {
    companyId: company_id, entityType: entity_type || "contact", entityId: entity_id,
    payload: payload || {}, sourceEventId: body.source_event_id,
  });
  const allowedFlows = await commercialCandidateFlows(supabase, company_id, flows.map((f: any) => f.id), commercialScope);
  const flowIds = flows.filter((f: any) => allowedFlows.has(f.id)).map((f: any) => f.id);
  if (!flowIds.length) return jsonResponse({ enrolled: 0, message: "Nessuna automazione autorizzata per questo evento" });

  // Batch pre-fetch: 3 queries total instead of 3N
  const [nodesResult, enrollmentsResult, connectionsResult] = await Promise.all([
    supabase.from("automation_nodes").select("*").in("flow_id", flowIds).eq("node_type", "trigger"),
    supabase.from("automation_enrollments").select("id, status, flow_id, created_at").in("flow_id", flowIds).eq("entity_id", entity_id),
    supabase.from("automation_connections").select("*").in("flow_id", flowIds),
  ]);
  for (const result of [nodesResult, enrollmentsResult, connectionsResult]) if (result.error) throw result.error;

  // Build lookup maps
  const nodesByFlow = new Map<string, AutomationNode[]>();
  for (const node of (nodesResult.data ?? [])) {
    if (!nodesByFlow.has(node.flow_id)) nodesByFlow.set(node.flow_id, []);
    nodesByFlow.get(node.flow_id)!.push(node);
  }

  // Tutte le iscrizioni esistenti per flow (non solo l'ultima riga: con la
  // mappa "last-one-wins" un enrollment "active" poteva essere mascherato da
  // una riga successiva con status diverso, causando doppi arruolamenti).
  const enrollmentsByFlow = new Map<string, Array<{ id: string; status: string; created_at?: string }>>();
  for (const e of (enrollmentsResult.data ?? [])) {
    if (!enrollmentsByFlow.has(e.flow_id)) enrollmentsByFlow.set(e.flow_id, []);
    enrollmentsByFlow.get(e.flow_id)!.push(e);
  }

  const connectionsByFlow = new Map<string, AutomationConnection[]>();
  for (const c of (connectionsResult.data ?? [])) {
    if (!connectionsByFlow.has(c.flow_id)) connectionsByFlow.set(c.flow_id, []);
    connectionsByFlow.get(c.flow_id)!.push(c);
  }

  let baseEnrichedPayload: Record<string, any> = await automationEventPayload(supabase, trigger_event, entity_type, entity_id, company_id, payload || {});

  let enrolled = 0;
  if ((nodesResult.data ?? []).some((n: any) => JSON.stringify(n.config_json).includes("custom_field."))) {
    const source = automationEventEntity(trigger_event, entity_type, entity_id, payload || {});
    baseEnrichedPayload = { ...baseEnrichedPayload, custom_field: await loadAutomationCustomFields(supabase, company_id, source.type, source.id) };
  }

  // P0-7: supporto `payload.legacy_events` per consolidamento multi-trigger.
  // Un evento può dichiarare alias legacy (es. whatsapp_received consolida
  // anche customer_replied). Un flusso configurato su uno qualsiasi di
  // questi nomi matcha. Non introduce false positive: se `legacy_events`
  // non è un array valido, si degrada all'ugaglianza stretta.
  const legacyEventsRaw = (payload as { legacy_events?: unknown })?.legacy_events;
  const legacyEvents: string[] = Array.isArray(legacyEventsRaw)
    ? legacyEventsRaw.filter((v): v is string => typeof v === "string")
    : [];

  // Il flow-builder salva l'id catalogo (italiano) in `config_json.item_id`,
  // mentre gli emettitori producono l'evento canonico (inglese). Mappa qui gli
  // id ad alta confidenza già emessi, con fallback a trigger_event/item_id.
  const TRIGGER_EVENT_MAP: Record<string, string> = {
    contatto_creato: "contact_created",
    contatto_aggiornato: "contact_updated",
    campo_custom_aggiornato: "custom_field_updated",
    webhook_in: "webhook_received",
    // Trigger CRM riattivati/aggiunti (audit automazioni 2026-07-02):
    contatto_assegnato: "contact_assigned",
    tag_aggiunto: "tag_added",
    tag_rimosso: "tag_removed",
    appuntamento_confermato: "appointment_confirmed",
    appuntamento_completato: "appointment_completed",
    appuntamento_no_show: "appointment_no_show",
    appuntamento_annullato: "appointment_canceled",
    opportunita_stale: "opportunity_stale",
    compleanno_contatto: "birthday_reminder",
    costo_in_scadenza: "cost_due",
    data_personalizzata: "custom_date",
    cantiere_fase_completata: "site_phase_completed",
    opportunita_creata: "opportunity_created",
    opportunita_stage_cambiato: "pipeline_stage_change",
    opportunita_vinta: "opportunity_won",
    opportunita_persa: "opportunity_lost",
    appuntamento_creato: "appointment_booked",
    email_aperta: "email_opened",
    email_cliccata: "email_clicked",
    form_compilato: "form_submitted",
    whatsapp_ricevuto: "whatsapp_message_received",
    whatsapp_locale_azienda_ricevuto: "company_whatsapp_locale_message_received",
    whatsapp_meta_ricevuto: "company_whatsapp_meta_message_received",
    // Un contatto ha scritto per email (20/09/2026): lo emettono
    // email-poll-inbox e email-inbound-reply, vedi _shared/emailRicevutaEvento.ts.
    email_ricevuta: "email_received",
    campagna_facebook_lead: "facebook_lead_received",

    // ── Trigger OPERATIVI (area azienda). Eventi emessi dai DB-trigger della
    // migration 20270616110000 e dal cron check-scheduled-triggers. Mappano
    // l'id catalogo italiano all'evento canonico inglese in automation_trigger_events.
    // Ordini / cantieri (un cantiere è un record orders → stesso evento order_created)
    ordine_creato: "order_created",
    cantiere_creato: "order_created",
    ordine_stato_cambiato: "order_status_changed",
    // Emesso da fire_order_automation quando si fissa o si sposta la data di
    // posa prevista (orders.expected_date).
    commessa_data_installazione: "order_installation_date_set",
    ordine_in_ritardo: "order_overdue",            // SCHEDULED
    cantiere_in_ritardo: "site_overdue",            // SCHEDULED
    // Fatturazione & incassi
    fattura_creata: "invoice_created",
    fattura_scaduta: "invoice_overdue",             // SCHEDULED (azienda, ≠ fattura_piattaforma_scaduta)
    pagamento_ricevuto: "payment_received",
    costo_registrato: "cost_registered",
    // Preventivi
    preventivo_creato: "quote_created",
    preventivo_accettato: "quote_accepted",
    preventivo_rifiutato: "quote_rejected",
    preventivo_in_scadenza: "quote_expiring",       // SCHEDULED
    preventivo_senza_risposta: "quote_unanswered",  // SCHEDULED
    // Assistenza e cantieri: tre trigger che i template pronti promettevano
    // da mesi con id inventati, quindi non scattavano mai.
    manutenzione_in_scadenza: "manutenzione_scheduled",           // SCHEDULED
    contratto_manutenzione_in_scadenza: "contratto_manut_expiring", // SCHEDULED
    cantiere_lavori_conclusi: "order_work_completed",             // SCHEDULED
    // Assistenza / ticket
    ticket_creato: "ticket_created",
    ticket_stato_cambiato: "ticket_status_changed",
    ticket_senza_risposta: "ticket_unanswered",     // SCHEDULED
    // Magazzino
    scorta_minima: "stock_below_minimum",
    prodotto_esaurito: "stock_out",
    carico_magazzino: "stock_received",
    // HR
    dipendente_creato: "employee_created",
    // Selezione candidati (emettitori: migration 20280902130000)
    candidato_creato: "candidate_created",
    candidato_fase_cambiata: "candidate_stage_changed",
    candidato_assunto: "candidate_hired",
    colloquio_fissato: "interview_scheduled",
    contratto_in_scadenza: "contract_expiring",     // SCHEDULED
    documento_hr_in_scadenza: "hr_document_expiring", // SCHEDULED (emesso da hr-check-scadenze)
    documento_azienda_in_scadenza: "company_document_expiring", // SCHEDULED (emesso da hr-check-scadenze)
    scadenza_sicurezza: "safety_deadline_expiring", // SCHEDULED (emesso da hr-check-scadenze)
    ferie_richiesta: "leave_requested",
    // Task
    task_creato: "task_created",
    task_completato: "task_completed",
    task_riaperto: "task_reopened",
    situazione_che_dura: "situation_lasting", // SCHEDULED
    // Moduli economici (18/12/2026): segnali emessi dal database.
    commessa_margine_sotto_soglia: "order_margin_alert",
    commessa_margine_in_calo: "order_margin_drop",
    commessa_budget_soglia: "order_budget_threshold",
    commessa_costi_avanti_ai_lavori: "order_cost_ahead_of_progress",
    sal_non_fatturato: "sal_not_invoiced",
    costi_non_attribuiti: "unassigned_costs_digest",
    incasso_scaduto: "receivable_overdue",
    controllo_acquisti_eccezione: "operations_exception_opened",
    controllo_acquisti_risolto: "operations_exception_closed",
    // Seconda parte dei moduli economici: fatture, banca, solleciti, rate, varianti, ordini ai fornitori.
    fattura_nativa_emessa: "fiscal_document_issued",
    fattura_nativa_incassata: "fiscal_document_paid",
    fattura_nativa_incasso_parziale: "fiscal_document_partially_paid",
    fattura_nativa_scartata: "fiscal_document_rejected",
    fattura_nativa_scaduta: "fiscal_document_overdue",
    banca_saldo_sotto_soglia: "bank_balance_below",
    banca_uscita_importante: "bank_large_debit",
    banca_movimenti_non_riconciliati: "bank_unreconciled_transactions",
    banca_collegamento_in_scadenza: "bank_connection_expiring",
    sollecito_passo_dovuto: "dunning_step_due",
    sollecito_da_fermare: "dunning_stopped",
    rata_incassata: "order_installment_paid",
    rata_non_fatturata: "order_installment_not_invoiced",
    variante_approvata: "change_order_approved",
    variante_rifiutata: "change_order_rejected",
    tesoreria_esito_deciso: "treasury_outcome_decided",
    ordine_fornitore_senza_conferma: "purchase_order_unconfirmed",
    ordine_fornitore_in_ritardo: "purchase_order_late",
    // Eventi già emessi (registro chiamate, agente vocale) rimasti senza voce di catalogo.
    chiamata_registrata: "call_registered",
    conversazione_ai_terminata: "ai_conversation_ended",
    appuntamento_prenotato_da_ai: "ai_appointment_booked",
    task_scaduto: "task_overdue",                   // SCHEDULED
    // Agenda
    appuntamento_imminente: "appointment_reminder", // SCHEDULED
    // Cron generici (enrollment diretto in check-scheduled-triggers; qui per robustezza)
    cron_giornaliero: "cron_daily",
    cron_settimanale: "cron_weekly",
    cron_mensile: "cron_monthly",
    manuale: "manual_run",
    // Segnali dal lavoro di ogni giorno (migrazione 20291222110000; voci in
    // src/lib/automations/vociEventiOperativi.ts).
    ferie_decisa: "leave_request_decided",
    assenza_registrata: "absence_registered",
    rapportino_inviato: "report_submitted",
    rapportino_approvato: "report_approved",
    rapportino_rifiutato: "report_rejected",
    rapportino_corretto: "report_corrected",
    variante_stato_cambiato: "variation_status_changed",
    misure_cambiate_dopo_conferma: "measures_changed_after_confirmation",
    collaudo_chiuso: "acceptance_report_finalized",
    collaudo_firmato: "acceptance_report_signed",
    mezzo_guasto: "vehicle_fault_reported",
    mezzo_scadenza: "vehicle_deadline_expiring", // emesso da hr-check-scadenze
    lavorazione_in_ritardo: "site_subphase_overdue",
    // Trigger di PIATTAFORMA (id catalogo italiano → nome canonico PLATFORM_*).
    // Fonte unica: _shared/platformAutomation.ts.
    ...PLATFORM_TRIGGER_EVENT_MAP,
  };

  // Normalizza anche l'evento IN INGRESSO: TestFlowDialog e altri chiamanti
  // frontend mandano l'id catalogo italiano (es. "contatto_creato") — prima
  // non matchava mai il nome canonico risolto dal nodo.
  const canonicalEvent = TRIGGER_EVENT_MAP[trigger_event as string] ?? trigger_event;
  if (["company_whatsapp_locale_message_received","company_whatsapp_meta_message_received"].includes(String(canonicalEvent)) && (baseEnrichedPayload.optout===true||baseEnrichedPayload.redacted===true)) return jsonResponse({enrolled:0,enrollment_ids:[],message:"Opposizione ricevuta: nessuna nuova automazione avviata"});
  const enrollmentIds: string[] = [];

  // ── Protezioni (18/12/2026, _shared/automationGuards.ts) ──
  // Piano e stato dell'azienda: un'azienda sospesa, o un modulo che il piano non comprende,
  // non fanno partire niente. Le automazioni di piattaforma non hanno un piano.
  if (!isPlatformCompany(company_id) && !body.manual_flow_id) {
    const piano = pianoConsente(await leggiPiano(supabase, company_id), String(canonicalEvent));
    if (!piano.consentito) return jsonResponse({ enrolled: 0, message: `Nessuna automazione avviata: ${piano.motivo}` });
  }
  // Importazioni: l'evento viene marcato qui; ogni trigger decide se gli importati entrano.
  if (await vieneDaImportazione(supabase, String(canonicalEvent), String(entity_id), baseEnrichedPayload)) {
    baseEnrichedPayload = { ...baseEnrichedPayload, _origine: ORIGINE_IMPORTAZIONE };
  }

  for (const flow of flows) {
    await body._triggerLeaseGuard?.();
    if (!allowedFlows.has(flow.id)) continue;
    // Opt-in policy never changes legacy flows or converts pending runs into approvals.
    let verifiedManualCommand = false;
    if (readOperationsPolicy(flow.config_json ?? {})?.mode === "manual" && body.source_event_id) {
      const proof = await supabase.rpc("operations_manual_trigger_allowed", { p_company: company_id, p_event: body.source_event_id, p_flow: flow.id });
      verifiedManualCommand = !proof.error && proof.data === true;
    }
    if (!operationsTriggerDecision(flow.config_json ?? {}, String(canonicalEvent), verifiedManualCommand).allowed) continue;
    let enrichedPayload=await commercialFlowPayload(supabase,company_id,flow.id,commercialScope,baseEnrichedPayload);
    const customPath=Array.isArray(enrichedPayload.custom_field_flow_path)?enrichedPayload.custom_field_flow_path:[];
    if(customPath.includes(flow.id)||customPath.length>=32)continue;
    // Catena: un'automazione non rientra in un giro che ha già attraversato.
    if (catenaBloccata(enrichedPayload, flow.id)) continue;
    // Ripetizioni: la stessa automazione, sullo stesso elemento, venti volte in un'ora è un
    // giro a vuoto. Si ferma e resta scritto nel registro, una volta sola per quell'ora.
    const partenzeRecenti = (enrollmentsByFlow.get(flow.id) ?? []).map((e) => e.created_at);
    if (ripetizioneEccessiva(String(canonicalEvent), partenzeRecenti)) {
      const { data: giaScritto } = await supabase.from("automation_execution_log").select("id")
        .eq("flow_id", flow.id).eq("company_id", company_id).eq("node_type", "trigger").eq("status", "skipped")
        .eq("input_json->>entity_id", String(entity_id)).gte("created_at", new Date(Date.now() - 3600_000).toISOString()).limit(1);
      if (!giaScritto?.length) await supabase.from("automation_execution_log").insert({
        flow_id: flow.id, company_id, node_type: "trigger", status: "skipped",
        input_json: { trigger_event, entity_id, entity_type },
        error_message: "Fermata: questa automazione è già partita troppe volte nell'ultima ora per lo stesso elemento. Controlla che non si richiami da sola.",
      });
      continue;
    }
    // Use in-memory lookup instead of per-flow query
    const nodes = nodesByFlow.get(flow.id) ?? [];
    const matchingTriggers = nodes.filter((n: AutomationNode) => {
      // Risolve l'evento del nodo da: trigger_event (canonico), oppure item_id
      // (builder), oppure trigger_type (template) — mappati all'evento canonico.
      const nodeEvent = resolveTriggerEvent(n.config_json, TRIGGER_EVENT_MAP);
      if (!nodeEvent) return false;
      if (nodeEvent === trigger_event || nodeEvent === canonicalEvent) return true;
      return legacyEvents.includes(nodeEvent);
    });

    let matchingTrigger: AutomationNode | undefined;
    for (const candidate of matchingTriggers) {

    if (payload?._automation_flow_id && payload._automation_flow_id !== flow.id) continue;
    if (payload?._automation_trigger_id && payload._automation_trigger_id !== candidate.id) continue;
    // Qui si decide CHI ENTRA, e conviene che decida qui: un flusso che
    // iscrive tutti e si affida alle condizioni per fermarli dopo sbaglia al
    // primo buco nelle condizioni. Il 10/11/2026 «DVS 7 · Nutrimento
    // pre-appuntamento» di Il Bagno Group aveva 93 iscrizioni per 3 invii,
    // perché il trigger non filtrava niente; la «call conoscitiva» che Giusy
    // si era fissata da sola è entrata e si è presa i messaggi dello
    // showroom. Dall'11/11/2026 i trigger degli appuntamenti filtrano anche
    // su un ELENCO di calendari (`calendari_filtro`), non solo su uno.
    if (!matchesAutomationTriggerConfig(candidate.config_json ?? {}, enrichedPayload, fusoDelFlusso(flow.timezone))) continue;
    // Elementi arrivati con un'importazione: entrano solo se il trigger non li esclude.
    if (saltaPerImportazione(candidate.config_json ?? {}, enrichedPayload)) continue;

    matchingTrigger = candidate;
    break;
    }
    if (!matchingTrigger) continue;
    // Stesso debito, due segnali (18/12/2026): «fattura scaduta» e «incasso scaduto» parlano dello
    // stesso cliente. Se questa automazione è già partita per quel debito con l'ALTRO segnale negli
    // ultimi giorni, non riparte: niente doppio sollecito.
    const debito = chiaviDebito(String(canonicalEvent), String(entity_id), enrichedPayload);
    if (debito.length) {
      const { data: partenze } = await supabase.from("automation_execution_log").select("input_json")
        .eq("flow_id", flow.id).eq("company_id", company_id).eq("node_type", "trigger").eq("status", "success")
        .gte("created_at", new Date(Date.now() - 3 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(200);
      if (debitoGiaSegnalato(String(canonicalEvent), debito, partenze ?? [])) continue;
      enrichedPayload = { ...enrichedPayload, _debito: debito };
    }
    // La catena viaggia con l'iscrizione (copia: il contenuto dell'evento è comune agli altri flussi).
    enrichedPayload = { ...enrichedPayload, _catena: allungaCatena(enrichedPayload, flow.id) };

    // Persisted events create their enrollment, initial queue and execution
    // record in one transaction. A crash/retry cannot leave a half enrollment
    // or re-enter a completed flow for the same source event.
    if (body.source_event_id && body._triggerLeaseToken) {
      await body._triggerLeaseGuard?.();
      const { data: result, error } = await supabase.rpc("commercial_automation_trigger_enroll", {
        p_company: company_id, p_event: body.source_event_id, p_token: body._triggerLeaseToken, p_flow: flow.id,
        p_input: { flow_version: flow.version, flow_config: flow.config_json ?? {}, trigger_node: matchingTrigger.id,
          trigger_config: matchingTrigger.config_json ?? {}, scope: commercialScope, payload: enrichedPayload },
      });
      if (error) throw error;
      if (!result || typeof result.enrolled !== "boolean") throw new Error("Iscrizione dell’evento non confermata");
      if (result.enrolled) { enrolled++;enrollmentIds.push(result.enrollment_id); }
      continue;
    }

    // Check re-enrollment settings (from flow config or trigger config)
    const flowSettings = flow.config_json?.settings || {};
    // `allow_reentry` è la casella che l'interfaccia mostra nelle impostazioni
    // del flusso: era salvata e mai letta, quindi spostarla non cambiava nulla.
    const allowReEnrollment = flow.allow_reentry === true
      || flowSettings.enable_reenrollment === true
      || matchingTrigger.config_json?.allow_re_enrollment === true;

    // Use in-memory lookup instead of per-flow query.
    // Blocca se QUALSIASI iscrizione esistente è in uno stato bloccante.
    const existingEnrollments = enrollmentsByFlow.get(flow.id) ?? [];
    if (existingEnrollments.length > 0) {
      const blockedStatuses = allowReEnrollment ? ["active", "waiting", "paused"] : ["active", "waiting", "paused", "completed"];
      if (existingEnrollments.some((e) => blockedStatuses.includes(e.status))) continue; // Already enrolled or completed (no re-enrollment)
    }

    // Create enrollment
    const { data: enrollment, error: enrollErr } = await supabase
      .from("automation_enrollments")
      .insert({
        flow_id: flow.id,
        company_id,
      commercial_pipeline_id:commercialScope?.pipeline_id??null,commercial_calendar_id:commercialScope?.calendar_id??null,commercial_opportunity_id:commercialScope?.opportunity_id??null,
        entity_id,
        entity_type: entity_type || "contact",
        flow_version: flow.version,
        status: "active",
      })
      .select("id")
      .single();

    if (enrollErr) {
      if (enrollErr.code === "23505") continue; // Another worker enrolled it first.
      console.error("Enrollment error:", enrollErr);
      // Onestà nel Registro: un enrollment fallito era invisibile (solo
      // console.error) — così il CHECK entity_type ha nascosto per mesi il
      // fatto che i trigger operativi non arruolavano MAI (fix 20271127000000).
      await supabase.from("automation_execution_log").insert({
        flow_id: flow.id,
        company_id,
      commercial_pipeline_id:commercialScope?.pipeline_id??null,commercial_calendar_id:commercialScope?.calendar_id??null,commercial_opportunity_id:commercialScope?.opportunity_id??null,
        node_id: matchingTrigger.id,
        node_type: "trigger",
        status: "error",
        input_json: { trigger_event, entity_id, entity_type },
        error_message: `Iscrizione fallita: ${enrollErr.message ?? enrollErr}`,
      });
      throw enrollErr; // Do not mark the source event processed after an enrollment failure.
    }

    // Find the first node after the trigger (in-memory lookup + filter)
    const connections = (connectionsByFlow.get(flow.id) ?? []).filter(
      (c: AutomationConnection) => c.from_node_id === matchingTrigger.id
    );

    if (connections.length > 0) {
      for (const conn of connections) {
        await supabase.from("automation_queue").insert({
          enrollment_id: enrollment.id,
          flow_id: flow.id,
          company_id,
      commercial_pipeline_id:commercialScope?.pipeline_id??null,commercial_calendar_id:commercialScope?.calendar_id??null,commercial_opportunity_id:commercialScope?.opportunity_id??null,
          current_node_id: conn.to_node_id,
          entity_id,
          entity_type: entity_type || "contact",
          status: "pending",
          execute_at: new Date().toISOString(),
          context_json: { source_event_id:body.source_event_id??null, _commercial_scope: commercialScope, payload: { ...enrichedPayload, _commercial_scope: commercialScope, id: enrichedPayload.id ?? entity_id }, branch: conn.label },
        });
      }
    }

    // Log trigger execution
    await supabase.from("automation_execution_log").insert({
      flow_id: flow.id,
      company_id,
      commercial_pipeline_id:commercialScope?.pipeline_id??null,commercial_calendar_id:commercialScope?.calendar_id??null,commercial_opportunity_id:commercialScope?.opportunity_id??null,
      enrollment_id: enrollment.id,
      node_id: matchingTrigger.id,
      node_type: "trigger",
      status: "success",
      input_json: { trigger_event, entity_id, payload:enrichedPayload },
      output_json: { enrolled: true },
    });

    // Create execution run record for tracking
    await supabase.from("flow_execution_runs").insert({
      flow_id: flow.id,
      company_id,
      commercial_pipeline_id:commercialScope?.pipeline_id??null,commercial_calendar_id:commercialScope?.calendar_id??null,commercial_opportunity_id:commercialScope?.opportunity_id??null,
      enrollment_id: enrollment.id,
      trigger_type: trigger_event,
      trigger_data: { entity_id, entity_type, payload:enrichedPayload },
      status: "running",
    });

    // Nodo trigger "foglia" (nessuna connessione in uscita): non c'è nulla da
    // accodare, quindi chiudi subito l'enrollment e la run — altrimenti
    // resterebbero per sempre "active"/"running" (stesso comportamento dei
    // nodi goal/end_automation e dei nodi foglia in queueNextNodes).
    if (connections.length === 0) {
      // In test mode chiudi come 'canceled': 'completed' bloccherebbe il
      // futuro arruolamento REALE del contatto (blockedStatuses).
      const leafStatus = payload?.test_mode || payload?.dry_run ? "canceled" : "completed";
      await supabase
        .from("automation_enrollments")
        .update({ status: leafStatus, updated_at: new Date().toISOString() })
        .eq("id", enrollment.id);
      await completeExecutionRun(supabase, enrollment.id, "completed");
    }

    enrolled++;
    enrollmentIds.push(enrollment.id);
  }

  // enrollment_id(s) in risposta: TestFlowDialog li usa per l'overlay
  // "percorso sul canvas" (prima non venivano restituiti e l'overlay era
  // codice morto).
  return jsonResponse({
    message: `Triggered`,
    enrolled,
    enrollment_ids: enrollmentIds,
    enrollment_id: enrollmentIds[0] ?? null,
  });
}

// ────────────────────────────────────────────────────
// PROCESS QUEUE: Execute pending queue items
// ────────────────────────────────────────────────────
async function processQueue(supabase: any) {
  const now = new Date().toISOString();

  // Fino a 50 passi da eseguire. I passi fermi (iscrizione in pausa, flusso in
  // bozza) si ricontrollano in una corsia a parte: ogni 5 minuti tornano
  // «scaduti» e, mescolati agli altri, 387 passi fermi di un'azienda si
  // prendevano i 50 posti di ogni giro. Un lead nuovo aspettava tre minuti a
  // passo, venti prima del WhatsApp (16/12/2026).
  const { data: daEseguire, error } = await supabase
    .from("automation_queue")
    .select("*")
    .eq("status", "pending")
    .lte("execute_at", now)
    .or("last_error.is.null,last_error.not.like.*in pausa*")
    .order("execute_at", { ascending: true })
    .limit(50);
  if (error) throw error;

  // Ai fermi vanno i posti avanzati, mai meno di 10: chi riprende un'iscrizione
  // non deve restare indietro quando la coda è piena.
  const { data: fermi, error: erroreFermi } = await supabase
    .from("automation_queue")
    .select("*")
    .eq("status", "pending")
    .lte("execute_at", now)
    .like("last_error", "%in pausa%")
    .order("execute_at", { ascending: true })
    .limit(Math.max(10, 50 - (daEseguire?.length ?? 0)));
  // I passi fermi non devono poter bloccare quelli da eseguire.
  if (erroreFermi) console.error("[process-automation] passi in pausa non letti:", erroreFermi);

  const items: any[] = [...new Map([...(daEseguire ?? []), ...(fermi ?? [])].map((i: any) => [i.id, i])).values()];
  if (items.length === 0) {
    return jsonResponse({ processed: 0 });
  }

  let processed = 0;

  // Un flusso messo in BOZZA (o archiviato/eliminato) non deve mandare più
  // niente, nemmeno i passi già in coda. Prima processQueue svuotava la coda
  // senza guardare lo stato del flusso: «spegnere» un'automazione fermava solo
  // i nuovi ingressi, mentre i passi già accodati partivano lo stesso
  // (28/09/2026, solleciti fotovoltaico). Ora un passo di un flusso non più
  // «published» si mette in pausa (congelato) invece di partire. Lo stato dei
  // flussi del lotto si
  // legge una volta sola.
  const flowIdsBatch = [...new Set((items as Array<{ flow_id?: string }>).map((i) => i.flow_id).filter(Boolean))] as string[];
  const flussiPubblicati = new Set<string>();
  if (flowIdsBatch.length) {
    const { data: statiFlussi } = await supabase.from("automation_flows")
      .select("id, status, deleted_at").in("id", flowIdsBatch);
    for (const f of (statiFlussi ?? []) as Array<{ id: string; status: string; deleted_at: string | null }>) {
      if (f.status === "published" && !f.deleted_at) flussiPubblicati.add(f.id);
    }
  }

  // "Ferma se risponde": impostazione del flusso che l'interfaccia salvava da
  // sempre e che NESSUNO leggeva. Su una sequenza da 45 email significa che chi
  // risponde "smettete di scrivermi" le riceve tutte lo stesso — il modo più
  // veloce per farsi segnalare come spam e bruciare il dominio.
  //
  // Una risposta = una email in arrivo da quell'indirizzo dopo l'iscrizione.
  // Le impostazioni dei flussi si leggono una volta sola per esecuzione.
  const impostazioniFlusso = new Map<string, { stopOnReply: boolean; pipelineCliente: string | null; nutrimento: boolean }>();
  async function fermaSeHaRisposto(item: any): Promise<boolean | "retry"> {
    if (!item.flow_id || !item.enrollment_id || !item.entity_id) return false;
    try {
      if (!impostazioniFlusso.has(item.flow_id)) {
        const { data: f, error } = await supabase.from("automation_flows")
          .select("stop_on_reply, stop_on_won_pipeline_id, config_json").eq("id", item.flow_id).eq("company_id", item.company_id).maybeSingle();
        if (error) throw error;
        impostazioniFlusso.set(item.flow_id, {
          stopOnReply: f?.stop_on_reply === true,
          pipelineCliente: typeof f?.stop_on_won_pipeline_id === "string" ? f.stop_on_won_pipeline_id : null,
          nutrimento: f?.config_json?.nutrimento === true,
        });
      }
      const imp = impostazioniFlusso.get(item.flow_id)!;
      if (!imp.stopOnReply && !imp.pipelineCliente && !imp.nutrimento) return false;

      const contact = await resolveAutomationRecord(supabase, "contact", item.entity_id, item.company_id, item);
      if (!contact) return false;
      const contactId = contact.id;
      const { data: iscr, error: enrollmentError } = await supabase.from("automation_enrollments")
        .select("created_at, status").eq("id", item.enrollment_id).maybeSingle();
      if (enrollmentError) throw enrollmentError;
      if (!iscr || !["active", "waiting"].includes(iscr.status)) return false;

      let motivo: string | null = null;

      // Nutrimento quotidiano (19/10/2026): le risposte «basta così» e «meno».
      // «basta così» → disiscrizione marketing ed esce da tutti i nutrimenti;
      // «meno» → tag del ritmo settimanale e si continua.
      if (imp.nutrimento) {
        const indirizzoN = String(contact.email ?? "").trim().toLowerCase();
        if (indirizzoN) {
          let { data: risposte, error } = await supabase.from("email_inbox")
            .select("id, raw_text, subject").eq("company_id", item.company_id)
            .ilike("from_email", indirizzoN).gt("received_at", iscr.created_at)
            .order("received_at", { ascending: false }).limit(10);
          if (error) throw error;
        risposte = await filterCommercialEvidence(supabase,item.company_id,item.id,"email_inbox",risposte);
          const esiti = ((risposte ?? []) as Array<{ raw_text: string | null; subject: string | null }>)
            .map((r) => classificaRispostaNutrimento(r.raw_text ?? "", r.subject ?? ""));
          if (esiti.includes("basta")) {
            const ora = new Date().toISOString();
            await supabase.from("marketing_contacts")
              .update({ optout_email: true, optout_at: ora, optout_reason: "basta così (risposta)" })
              .eq("id", contactId).eq("company_id", item.company_id);
            const { error: errSup } = await supabase.from("email_suppressions").upsert(
              { company_id: item.company_id, email: indirizzoN, reason: "unsubscribe", notes: "Ha risposto «basta così» al nutrimento" },
              { onConflict: "company_id,email_normalized,reason" },
            );
            if (errSup) throw errSup;
            // Esce da tutti i flussi di nutrimento, non solo da questo.
            const { data: altri } = await supabase.from("automation_enrollments")
              .select("id, flow_id").eq("company_id", item.company_id).eq("entity_id", item.entity_id)
              .in("status", ["active", "waiting", "paused"]);
            const idsFlussi = [...new Set(((altri ?? []) as Array<{ flow_id: string }>).map((a) => a.flow_id))];
            if (idsFlussi.length) {
              const { data: flussiN } = await supabase.from("automation_flows").select("id, config_json").in("id", idsFlussi);
              const nutrimenti = new Set(((flussiN ?? []) as Array<{ id: string; config_json: any }>)
                .filter((x) => x.config_json?.nutrimento === true).map((x) => x.id));
              for (const a of (altri ?? []) as Array<{ id: string; flow_id: string }>) {
                if (!nutrimenti.has(a.flow_id) || a.id === item.enrollment_id) continue;
                await supabase.from("automation_enrollments").update({ status: "canceled", updated_at: ora }).eq("id", a.id);
                await supabase.from("automation_queue")
                  .update({ status: "cancelled", last_error: "fermata: ha risposto «basta così»", updated_at: ora })
                  .eq("enrollment_id", a.id).eq("status", "pending");
                await completeExecutionRun(supabase, a.id, "completed");
              }
            }
            motivo = "ha risposto «basta così»";
          } else if (esiti.includes("meno")) {
            const tags: string[] = Array.isArray(contact.tags) ? contact.tags : [];
            if (!tags.includes(TAG_NUTRIMENTO_MENO)) {
              const { error: errTag } = await supabase.from("marketing_contacts")
                .update({ tags: [...tags, TAG_NUTRIMENTO_MENO] }).eq("id", contactId).eq("company_id", item.company_id);
              if (errTag) throw errTag;
            }
          }
        }
      }

      // «Si ferma solo se diventa cliente» (19/09/2026, nurturing di Marketing
      // Edile): il flusso ignora risposte e schede spostate e si chiude appena
      // il contatto ha un'opportunità vinta nella pipeline scelta. Un cliente
      // che riceve email di vendita pensa che non stiamo guardando i suoi numeri.
      if (imp.pipelineCliente) {
        let { data: vinta, error } = await supabase.from("marketing_opportunities")
          .select("id").eq("company_id", item.company_id).eq("contact_id", contactId)
          .eq("pipeline_id", imp.pipelineCliente).not("won_at", "is", null)
          .is("deleted_at", null).limit(1).maybeSingle();
        if (error) throw error;
        vinta = await filterCommercialEvidence(supabase,item.company_id,item.id,"marketing_opportunities",vinta);
        if (vinta) motivo = "il contatto è diventato cliente";
      }

      const indirizzo = imp.stopOnReply && !motivo ? String(contact.email ?? "").trim().toLowerCase() : "";

      if (!motivo && indirizzo) {
        let { data: risposta, error } = await supabase.from("email_inbox")
          .select("id").eq("company_id", item.company_id)
          .ilike("from_email", indirizzo)
          .gt("received_at", iscr.created_at)
          .limit(1).maybeSingle();
        if (error) throw error;
        risposta = await filterCommercialEvidence(supabase,item.company_id,item.id,"email_inbox",risposta);
        if (risposta) motivo = "il contatto ha risposto";
      }

      // Risposta su WhatsApp Locale (19/09/2026): i numeri della piattaforma
      // passano dal gateway, quindi i messaggi in arrivo li vediamo. Chi
      // risponde su WhatsApp esce dalla sequenza come chi risponde all'email.
      if (!motivo && imp.stopOnReply && item.company_id === OPENWA_PLATFORM_COMPANY_ID) {
        const { data: suWhatsApp, error } = await supabase.from("openwa_messages")
          .select("id").eq("contact_id", contactId).eq("direction", "inbound")
          .gt("created_at", iscr.created_at)
          .limit(1).maybeSingle();
        if (error) throw error;
        if (suWhatsApp) motivo = "il contatto ha risposto su WhatsApp";
      }
      if (!motivo && imp.stopOnReply) {
        const { data: replied, error } = await supabase.rpc("commercial_automation_whatsapp_reply", {
          p_company_id: item.company_id, p_queue_id: item.id, p_contact_id: contactId, p_since: iscr.created_at,
        });
        if (error || typeof replied !== "boolean") throw new Error("Verifica risposta WhatsApp non disponibile");
        if (replied) motivo = "il contatto ha risposto su WhatsApp";
      }

      // La scheda andata avanti a mano (19/09/2026). WhatsApp e prenotazioni
      // spesso passano da canali che il CRM non vede (il telefono di chi
      // vende, un calendario esterno): quando qualcuno prende in mano il
      // contatto sposta la sua scheda oltre la prima fase, e da lì la
      // sequenza automatica si ferma. La creazione della scheda non conta.
      if (!motivo && imp.stopOnReply) {
        let { data: opps, error } = await supabase.from("marketing_opportunities")
          .select("id").eq("company_id", item.company_id).eq("contact_id", contactId)
          .is("deleted_at", null).limit(20);
        if (error) throw error;
        opps = await filterCommercialEvidence(supabase,item.company_id,item.id,"marketing_opportunities",opps);
        const idsOpp = ((opps ?? []) as Array<{ id: string }>).map((o) => o.id);
        if (idsOpp.length) {
          let { data: ingressi, error } = await supabase.from("marketing_opportunity_stage_history")
            .select("id, stage_id, entered_at").in("opportunity_id", idsOpp)
            .gt("entered_at", iscr.created_at).limit(50);
          if (error) throw error;
        ingressi = await filterCommercialEvidence(supabase,item.company_id,item.id,"marketing_opportunity_stage_history",ingressi);
          const righe = (ingressi ?? []) as Array<{ stage_id: string; entered_at: string | null }>;
          const fasi = [...new Set(righe.map((r) => r.stage_id))];
          if (fasi.length) {
            const { data: st, error } = await supabase.from("marketing_pipeline_stages")
              .select("id, position").in("id", fasi);
            if (error) throw error;
            const posizioni = new Map(((st ?? []) as Array<{ id: string; position: number | null }>).map((x) => [x.id, x.position]));
            if (schedaAndataAvanti(righe, posizioni, iscr.created_at)) {
              motivo = "la scheda del contatto è andata avanti nella pipeline";
            }
          }
        }
      }
      if (!motivo) return false;

      // Si chiude l'iscrizione e si annulla tutta la coda residua, non solo il
      // passo corrente. Lo stato è «canceled»: «stopped» (usato dal 05/09) non
      // è fra quelli ammessi da automation_enrollments_status_check, l'UPDATE
      // falliva in silenzio e l'iscrizione restava «active» per sempre.
      await supabase.from("automation_enrollments")
        .update({ status: "canceled", updated_at: new Date().toISOString() })
        .eq("id", item.enrollment_id);
      await supabase.from("automation_queue")
        .update({ status: "cancelled", last_error: `fermata: ${motivo}`, updated_at: new Date().toISOString() })
        .eq("enrollment_id", item.enrollment_id).eq("status", "pending");
      // Fermarsi perché il contatto ha risposto è una fine regolare: anche
      // l'esecuzione si chiude, altrimenti resta «in corso» nell'elenco.
      await completeExecutionRun(supabase, item.enrollment_id, "completed");
      console.log(`[process-automation] iscrizione ${item.enrollment_id} fermata: ${motivo}`);
      return true;
    } catch (e) {
      // Do not contact somebody while we cannot verify their latest reply.
      console.warn("[process-automation] controllo risposta fallito:", (e as Error).message);
      return "retry";
    }
  }

  for (const item of items) {
    try {
      // Pausing/removing an individual enrollment in the history must also
      // stop its already-pending steps, independently of stop_on_reply.
      // A failed read is not proof that the enrollment is active: leave the
      // item pending for the next tick and never contact its recipient.
      const { data: enrollment, error: enrollmentStateError } = await supabase
        .from("automation_enrollments").select("status")
        .eq("id", item.enrollment_id).eq("company_id", item.company_id)
        .eq("flow_id", item.flow_id).maybeSingle();
      if (enrollmentStateError) {
        console.error(`Queue item ${item.id}: stato iscrizione non disponibile`, enrollmentStateError);
        continue;
      }
      if (!enrollment || !["active", "waiting"].includes(enrollment.status)) {
        const paused = enrollment?.status === "paused";
        // Il motivo per cui il passo si è fermato resta leggibile anche durante la pausa.
        const prima = String(item.last_error ?? "").trim();
        const motivoPausa = !prima || prima.startsWith("iscrizione in pausa") ? prima || "iscrizione in pausa" : `iscrizione in pausa · ${prima}`;
        const { error: stateWriteError } = await supabase.from("automation_queue")
          .update(paused
            ? { execute_at: new Date(Date.now() + 5 * 60000).toISOString(), last_error: motivoPausa, updated_at: now }
            : { status: "cancelled", last_error: "iscrizione non attiva", updated_at: now })
          .eq("id", item.id).eq("status", "pending");
        if (stateWriteError) console.error(`Queue item ${item.id}: aggiornamento stato fallito`, stateWriteError);
        continue;
      }

      // Flusso in bozza/archiviato/eliminato: il passo si CONGELA — non si
      // esegue e non si annulla. L'iscrizione resta «active» e il passo si
      // rimanda di pochi minuti: quando riattivi (ri-pubblichi) il flusso, al
      // primo giro utile il lead riprende da dove era. «Mettere in bozza» =
      // pausa, non stop definitivo (28/09/2026). Un passo ancora in attesa
      // mantiene la sua scadenza finché non arriva, così il tempo residuo non
      // si perde.
      if (item.flow_id && !flussiPubblicati.has(item.flow_id)) {
        await supabase.from("automation_queue")
          .update({ execute_at: new Date(Date.now() + 5 * 60000).toISOString(), last_error: "flusso in bozza: in pausa (congelato)", updated_at: now })
          .eq("id", item.id).eq("status", "pending");
        continue;
      }

      const commercialGuard = await commercialQueueGuard(supabase, item.company_id, item.id);
      if (!commercialGuard.allowed) {
        const cancelled = await supabase.from("automation_queue").update({status:"cancelled",last_error:"Accesso alla risorsa commerciale revocato",updated_at:now}).eq("id",item.id).eq("status","pending");
        if (cancelled.error) throw cancelled.error;
        continue;
      }
      item._commercial_render_fence=await commercialRenderFence(supabase,item.company_id,item.id);
      item.context_json = {...item.context_json, _commercial_scope:commercialGuard.scope, payload:await commercialFlowPayload(supabase,item.company_id,item.flow_id,commercialGuard.scope,item.context_json?.payload??{})};
      // La transizione atomica copia la catena sorgente. Includi il nuovo flusso
      // anche quando il primo nodo avvia immediatamente un altro flusso.
      const ingresso = item.context_json.source_queue_id && !catenaDi(item.context_json.payload).includes(item.flow_id);
      if (ingresso) {
        item.context_json.payload = { ...item.context_json.payload, _catena: allungaCatena(item.context_json.payload, item.flow_id) };
      }
      const replyCheck = await fermaSeHaRisposto(item);
      if (replyCheck === "retry") {
        const { error } = await supabase.from("automation_queue")
          .update({ execute_at: new Date(Date.now() + 5 * 60000).toISOString(), last_error: "Controllo risposta non disponibile: riprovo prima di inviare", updated_at: now })
          .eq("id", item.id).eq("status", "pending");
        if (error) throw error;
        continue;
      }
      if (replyCheck === true) {
        await supabase.from("automation_queue")
          .update({ status: "cancelled", updated_at: now }).eq("id", item.id).eq("status", "pending");
        continue;
      }

      // Presa in carico ATOMICA (19/09/2026): solo se la riga è ancora
      // «pending». Il cron gira ogni minuto e un giro lento si sovrappone al
      // successivo: prima tutti e due eseguivano gli stessi passi (email doppie,
      // tag doppi, opportunità doppie — visto 13–15/09 e 19/09 in collaudo).
      const passo = await prendiInCarico(supabase, "automation_queue", item.id, "status", "pending",
        { status: "processing", updated_at: now, ...(ingresso ? { context_json: item.context_json } : {}) });
      if (passo.errore) console.error(`Queue item ${item.id}: presa in carico fallita:`, passo.errore);
      if (!passo.presa) continue; // l'ha già preso un altro giro (o l'UPDATE è fallito)

      // Ripete solo la lettura. Nessuna azione è stata ancora eseguita.
      const { data: node, error: nodeErr } = await supabase
        .from("automation_nodes")
        .select("*")
        .eq("id", item.current_node_id)
        .eq("flow_id", item.flow_id)
        .eq("company_id", item.company_id)
        .maybeSingle();

      if (nodeErr) {
        const message = `Lettura del nodo temporaneamente indisponibile: ${nodeErr.message}`;
        const attempts = (item.attempts ?? 0) + 1;
        if (attempts >= (item.max_attempts ?? 3)) throw new Error(message);

        const { error } = await supabase.from("automation_queue").update({
          status: "pending",
          attempts,
          execute_at: new Date(Date.now() + attempts * 60000).toISOString(),
          last_error: message,
          updated_at: new Date().toISOString(),
        }).eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
        if (error) console.error(`Queue item ${item.id}: rinvio non confermato:`, error.message);
        continue;
      }

      if (!node) throw new Error("Nodo dell’automazione non trovato");

      // Resolve policy before reservations, delays or provider work.
      const policyDecision = await checkOperationsExecution(supabase, item, node);
      let approvalToken: string | null = null;
      if (policyDecision.allowed && policyDecision.requiresApproval) {
        const approval = await prepareOperationsApproval(supabase, item.company_id, item.id, policyDecision.approvalLevelsTotal);
        if (approval.state !== "approved") {
          const pending = approval.state === "pending";
          if (!pending) {
            await supabase.from("automation_enrollments").update({ status: "paused", updated_at: now })
              .eq("id", item.enrollment_id).eq("company_id", item.company_id);
          }
          const { error } = await supabase.from("automation_queue").update({ status: "pending", last_error: pending
            ? "In attesa di conferma Operations OS: nessun effetto eseguito"
            : `Conferma Operations OS ${approval.state}: riesame manuale richiesto, nessun reinvio`,
            execute_at: new Date(Date.now() + 60000).toISOString(), updated_at: now })
            .eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
          if (error) throw error;
          continue;
        }
      }
      // Esito deciso da una protezione (consenso, tetto per persona): il passo non viene eseguito.
      // deno-lint-ignore no-explicit-any
      let protezioneEsito: any = null;
      // Execute the node
      if (policyDecision.allowed && node.node_type === "action") {
        const actionId = node.config_json?.item_id || node.config_json?.action_type;
        if (["invia_email", "send_email"].includes(actionId) && item.context_json?._email_delay_queue_id !== item.id) {
          const delayMs = automationEmailDelayMs(node.config_json);
          if (delayMs > 0) {
            const { error } = await supabase.from("automation_queue").update({ status: "pending", execute_at: new Date(Date.now() + delayMs).toISOString(), context_json: { ...item.context_json, _email_delay_queue_id: item.id }, updated_at: new Date().toISOString() }).eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
            if (error) throw error;
            continue;
          }
        }
        const { data: windowSettings, error: windowError } = await supabase.from("automation_flows")
          .select("time_window_active, time_window_from, time_window_to, time_window_sabato, time_window_domenica, timezone, config_json")
          .eq("id", item.flow_id).eq("company_id", item.company_id).maybeSingle();
        if (windowError) throw windowError;
        const allowedAt = dentroLaFinestra(new Date(), windowSettings);
        if (allowedAt.getTime() > Date.now() + 1000) {
          const { error } = await supabase.from("automation_queue").update({ status: "pending", execute_at: allowedAt.toISOString(), updated_at: new Date().toISOString() }).eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
          if (error) throw error;
          continue;
        }

        // Incasso scaduto (18/12/2026): prima di OGNI passo si rilegge la scadenza. Se nel frattempo
        // è stata pagata, annullata o non c'è più, l'automazione si ferma: niente solleciti a chi ha pagato.
        if (item.entity_type === "scadenza" && node.node_type === "action") {
          const { data: scadenza, error: scadErr } = await supabase.from("scadenze")
            .select("amount, paid_amount, status").eq("id", item.entity_id).eq("company_id", item.company_id).maybeSingle();
          const esitoIncasso = incassoDaFermare(scadenza, scadErr);
          if (esitoIncasso === "saldato") protezioneEsito = { success: false, error: MOTIVO_INCASSO_SALDATO, fermaIscrizione: MOTIVO_INCASSO_SALDATO, output: { saltato: "incasso_saldato" } };
          // Se non si riesce a leggere non si sollecita alla cieca: si riprova fra un quarto d'ora.
          else if (esitoIncasso === "illeggibile") protezioneEsito = { success: false, defer: true, deferMinutes: 15, output: { rinviato: "incasso_non_verificabile" } };
        }

        // Solleciti su fattura e preventivo (18/12/2026): stessa regola. Chi ha pagato o ha già
        // risposto non riceve il messaggio successivo.
        if (!protezioneEsito && node.node_type === "action") {
          const sollecito = await sollecitoDaFermare(supabase, item, new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date()));
          if (sollecito.esito === "fermo") protezioneEsito = { success: false, error: sollecito.motivo, fermaIscrizione: sollecito.motivo, output: { saltato: "sollecito_non_piu_dovuto" } };
          else if (sollecito.esito === "illeggibile") protezioneEsito = { success: false, defer: true, deferMinutes: 15, output: { rinviato: "sollecito_non_verificabile" } };
        }

        // Consenso e tetto per persona (18/12/2026). Valgono per i messaggi alla persona iscritta
        // (contatto), non per le notifiche al team né per i documenti di una commessa.
        const canalePersona = (item.entity_type ?? "contact") === "contact" ? canaleVersoPersona(node.config_json) : null;
        if (!protezioneEsito && canalePersona && passoChiedeConsenso(node.config_json)) {
          const { data: chi, error: chiErr } = await supabase.from("marketing_contacts")
            .select("marketing_consent").eq("id", item.entity_id).eq("company_id", item.company_id).maybeSingle();
          // Il consenso che non si riesce a leggere non è un consenso: il passo non parte.
          if (chiErr || consensoMancante(node.config_json, chi)) {
            protezioneEsito = { success: false, error: "Messaggio non inviato: " + MOTIVO_SENZA_CONSENSO, fermaIscrizione: MOTIVO_SENZA_CONSENSO, output: { saltato: "consenso" } };
          }
        }
        if (canalePersona && !protezioneEsito) {
          const tetto = tettoPersona(windowSettings?.config_json as Record<string, unknown> | null, canalePersona);
          const invii = tetto > 0 ? await inviiAllaPersona(supabase, item.company_id, String(item.entity_id), canalePersona) : null;
          const esitoTetto = invii ? valutaTetto(invii, tetto) : null;
          if (esitoTetto?.oltre) {
            // Rinvio, non errore: il messaggio parte quando la persona esce dal tetto delle 24 ore.
            protezioneEsito = {
              success: false, defer: true, deferMinutes: esitoTetto.riprovaTraMinuti,
              error: `In attesa: questa persona ha già ricevuto ${esitoTetto.inviati} messaggi ${canalePersona} dalle automazioni nelle ultime 24 ore (tetto ${esitoTetto.tetto}).`,
              output: { rinviato: "tetto_persona", canale: canalePersona, inviati: esitoTetto.inviati, tetto: esitoTetto.tetto },
            };
          }
        }

        // Freno agli invii (08/10/2026): oltre il tetto al minuto per azienda e canale il passo aspetta il minuto
        // dopo, senza contare come rinvio. Una raffica di centinaia di messaggi aveva bloccato il database.
        const canaleFreno = protezioneEsito ? null : canaleDelFreno(actionId);
        if (canaleFreno) {
          const { data: posto, error: frenoErr } = await supabase.rpc("freno_invii_prenota", {
            p_company_id: item.company_id,
            p_canale: canaleFreno,
            p_limite: LIMITE_AL_MINUTO[canaleFreno],
          });
          // Legacy keeps its previous fallback; governed OS never sends while its quota cannot be verified.
          if (policyDecision.governed && (frenoErr || typeof posto !== "boolean")) {
            const { error } = await supabase.from("automation_queue")
              .update({ status: "pending", last_error: "Quota invii Operations OS non verificabile: nessun invio eseguito", execute_at: riprovaDopoFreno(Date.now()).toISOString(), updated_at: now })
              .eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
            if (error) throw error;
            continue;
          }
          if (frenoErr) console.warn(`Freno invii non disponibile (${canaleFreno}): ${frenoErr.message}`);
          if (!frenoErr && posto === false) {
            const { error } = await supabase.from("automation_queue")
              .update({ status: "pending", execute_at: riprovaDopoFreno(Date.now()).toISOString(), updated_at: new Date().toISOString() })
              .eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
            if (error) throw error;
            continue;
          }
        }
      }
      // Una conferma si consuma solo se il passo parte davvero.
      if (!protezioneEsito && policyDecision.allowed && policyDecision.requiresApproval) {
        approvalToken = crypto.randomUUID();
        const receipt = await claimOperationsApproval(supabase, item.company_id, item.id, approvalToken, policyDecision.approvalLevelsTotal);
        if (!receipt.claimed) throw new Error("Conferma già consumata o non più valida: nessuna azione eseguita.");
        // Ephemeral server receipt only; never read this authority from context_json/payload.
        item._operations_approved_source = receipt.snapshot!.source;
        item._operations_actor_id = receipt.snapshot!.actor_id;
        item._operations_approval_token = approvalToken;
        item._operations_verify = () => assertOperationsApproval(supabase, item.company_id, item.id, approvalToken!);
        node.config_json = receipt.snapshot!.node_config;
        if (receipt.snapshot!.sender?.id) node.config_json = { ...node.config_json, modello_whatsapp_numero: receipt.snapshot!.sender.id };
      }
      let result: any;
      try {
        result = protezioneEsito ? protezioneEsito : policyDecision.allowed
          ? await executeNode(supabase, node, item)
          : { success: false, operationsPolicyBlocked: true, error: policyDecision.reason };
        // Passo verso il cliente senza destinatario (es. appuntamento senza contatto, commessa senza
        // cliente collegato): si salta e si va avanti, con il motivo scritto nel registro.
        result = await saltaSeSenzaContatto(result, item.entity_type, node.config_json,
          () => resolveAutomationRecord(supabase, "contact", item.entity_id, item.company_id, item));
      } catch (error) {
        if (!approvalToken) throw error;
        result = { success: false, error: error instanceof Error ? error.message : String(error) };
      }
      if (approvalToken) {
        try { await finishOperationsApproval(supabase, item.company_id, item.id, approvalToken, result); }
        catch (error) { result = { success: false, error: error instanceof Error ? error.message : String(error) }; }
        // A consumed receipt is never silently retried after uncertain or failed execution.
        if (!result.success) result = { ...result, defer: false, manualReviewRequired: false, operationsPolicyBlocked: true };
      }

      // Rinvii di questo passo, compreso questo: oltre 48 il passo fallisce.
      const ctx = item.context_json || {};
      const deferCount = (ctx._defer_count || 0) + 1;
      const rinviato = !result.success && result.defer && deferCount <= 48;

      // Log execution. Un passo rinviato (WhatsApp fuori dalle fasce del passo,
      // numeri tutti occupati) va come «skipped», non «error»: riparte da solo.
      // Contato fra gli errori accendeva il rosso nell'elenco (19/09/2026).
      // Oltre il tetto dei rinvii invece è un errore vero.
      await supabase.from("automation_execution_log").insert({
        flow_id: item.flow_id,
        company_id: item.company_id,
        enrollment_id: item.enrollment_id,
        node_id: node.id,
        node_type: node.node_type,
        status: result.success ? "success" : rinviato || result.fermaIscrizione ? "skipped" : "error",
        input_json: { entity_id: item.entity_id, config: node.config_json },
        output_json: result.output || {},
        error_message: result.error || null,
      });

      // «Continua anche se questo passo non riesce» (config_json.continua_se_fallisce,
      // 05/10/2026). Di norma un passo che fallisce chiude l'intera iscrizione: nei
      // flussi dei lead un'email che non parte fermava anche il WhatsApp e l'avvio
      // dei messaggi successivi. Sul singolo passo si può scegliere che l'errore
      // resti scritto (log + coda) ma la catena vada avanti sugli altri canali.
      // È una scelta del flusso, mai un comportamento imposto a tutti.
      if(result.manualReviewRequired===true){
        await pauseCommercialEmailReview(supabase,item,String(result.error||"Consegna email da verificare"));
        continue;
      }
      // A policy denial must never follow "continue on error" into later effects.
      if (result.operationsPolicyBlocked === true) {
        const { error: pauseError } = await supabase.from("automation_enrollments")
          .update({ status: "paused", updated_at: now }).eq("id", item.enrollment_id)
          .eq("flow_id", item.flow_id).eq("company_id", item.company_id);
        if (pauseError) throw pauseError;
        const { error: queueError } = await supabase.from("automation_queue")
          .update({ status: "pending", last_error: result.error, execute_at: new Date(Date.now() + 5 * 60000).toISOString(), updated_at: now })
          .eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
        if (queueError) throw queueError;
        continue;
      }
      const continuaComunque = node.config_json?.continua_se_fallisce === true;
      const proseguiDopoFallimento = async (errore: string) => {
        await queueNextNodes(supabase, item, node, { success: true, output: { saltato_per_errore: errore } });
        await markQueueItem(supabase, item.id, "failed", errore);
        await completeEnrollmentIfIdle(supabase, item);
      };

      if (!result.success && continuaComunque && result.output?.action === "send_email" &&
          result.output.pianoMarketingScaduto === true) {
        await proseguiDopoFallimento(result.error || "Piano marketing scaduto");
        processed++;
        continue;
      }

      if (!result.success && result.fermaIscrizione && continuaComunque) {
        // Disiscritto o indirizzo che rimbalza: l'email non si manda (e non si
        // ritenta), ma il lead resta nella catena per gli altri canali.
        await proseguiDopoFallimento(String(result.error || result.fermaIscrizione));
        processed++;
        continue;
      }

      if (!result.success && result.fermaIscrizione) {
        // Chi si è tolto dalla lista, o ha un indirizzo che rimbalza, esce
        // dalla sequenza (19/09/2026). Non è un guasto: prima si ritentava tre
        // volte e l'iscrizione finiva fra gli errori e nei falliti, una per
        // ogni disiscrizione, in flussi pensati per girare anni.
        const motivo = String(result.fermaIscrizione);
        await supabase.from("automation_queue")
          .update({ status: "cancelled", last_error: `fermata: ${motivo}`, updated_at: now })
          .eq("enrollment_id", item.enrollment_id).in("status", ["pending", "processing"]);
        await supabase.from("automation_enrollments")
          .update({ status: "canceled", updated_at: now })
          .eq("id", item.enrollment_id);
        await completeExecutionRun(supabase, item.enrollment_id, "completed");
        continue;
      }

      if (!result.success && result.defer) {
        // Back-pressure: esito transiente (pool WhatsApp Locale saturo / fuori
        // finestra oraria / throttle). Rinvia SENZA consumare i tentativi, così
        // il messaggio attende la capacità invece di fallire in pochi minuti.
        // Cap a 48 rinvii (~2 giorni a 1h) per evitare loop infiniti.
        if (deferCount > 48 && continuaComunque) {
          await proseguiDopoFallimento(result.error || "Rinviato troppe volte (pool saturo)");
        } else if (deferCount > 48) {
          await markQueueItem(supabase, item.id, "failed", result.error || "Rinviato troppe volte (pool saturo)");
          await supabase.from("automation_enrollments").update({ status: "failed", updated_at: now }).eq("id", item.enrollment_id);
          await completeExecutionRun(supabase, item.enrollment_id, "error", result.error || "Pool saturo");
        } else {
          const deferMs = Math.max(1, result.deferMinutes ?? 60) * 60000;
          await supabase
            .from("automation_queue")
            .update({ status: "pending", execute_at: new Date(Date.now() + deferMs).toISOString(), last_error: result.error, context_json: { ...ctx, _defer_count: deferCount }, updated_at: now })
            .eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
        }
        // Rinviato NON vuol dire fatto (19/09/2026). Senza questo `continue` il
        // passo, appena rimesso in coda, veniva segnato «completed» qui sotto e
        // il flusso andava avanti come se il WhatsApp fosse partito: fuori
        // orario il messaggio non partiva mai. Visto nel collaudo del PDF.
        continue;
      } else if (!result.success) {
        // Retry logic
        const attempts = item.attempts + 1;
        if (result.permanentFailure !== true && attempts < item.max_attempts) {
          const retryAt = new Date(Date.now() + attempts * 60000).toISOString();
          await supabase
            .from("automation_queue")
            .update({ status: "pending", attempts, execute_at: retryAt, last_error: result.error, updated_at: now })
            .eq("id", item.id).eq("company_id", item.company_id).eq("status", "processing");
        } else if (continuaComunque) {
          // Tentativi finiti: l'errore resta scritto, ma l'iscrizione non muore.
          await proseguiDopoFallimento(result.error || "Errore dopo i tentativi");
          processed++;
        } else {
          // Permanent failure — write to dead letter queue before marking failed
          await markQueueItem(supabase, item.id, "failed", result.error);
          // Chiudi con onestà: prima l'iscrizione restava "active" e la run
          // "running" PER SEMPRE dopo un fallimento definitivo (status 'failed'
          // ammesso dal CHECK, migration 20271214000000).
          await supabase
            .from("automation_enrollments")
            .update({ status: "failed", updated_at: now })
            .eq("id", item.enrollment_id);
          await completeExecutionRun(supabase, item.enrollment_id, "error", result.error || "Fallimento dopo max tentativi");
          await supabase.from("automation_dead_letter").insert({
            flow_id: item.flow_id,
            company_id: item.company_id,
            enrollment_id: item.enrollment_id,
            node_id: item.current_node_id,
            node_type: node?.node_type || "unknown",
            entity_id: item.entity_id,
            entity_type: item.entity_type,
            context_json: item.context_json || {},
            error_message: result.error || "Unknown error after max retries",
            attempts,
            first_failed_at: item.created_at || now,
            last_failed_at: now,
          }).then(() => {}).catch((dlErr: any) => {
            console.error("Dead letter insert failed:", dlErr?.message);
          });
        }
        continue;
      }

      // If node type is "goal" or "end_automation", complete enrollment.
      // item_id incluso: il builder salva l'id catalogo lì, non in action_type.
      if (
        (node.node_type === "goal" && result.output?.reached === true) ||
        node.config_json?.action_type === "end_automation" ||
        node.config_json?.item_id === "end_automation"
      ) {
        await markQueueItem(supabase, item.id, "completed");
        // In test mode 'canceled': 'completed' bloccherebbe il futuro
        // arruolamento reale del contatto (blockedStatuses).
        const doneStatus = item.context_json?.payload?.test_mode || item.context_json?.payload?.dry_run
          ? "canceled" : "completed";
        await supabase
          .from("automation_enrollments")
          .update({ status: doneStatus, updated_at: now })
          .eq("id", item.enrollment_id);
        // Complete the execution run
        await completeExecutionRun(supabase, item.enrollment_id, "completed");
        continue;
      }

      // Mark current item as done only after queuing next nodes.
      // Keep the current step processing until its successors exist. Otherwise
      // a parallel leaf can close the enrollment in the gap before insertion.
      await queueNextNodes(supabase, item, node, result);
      await markQueueItem(supabase, item.id, "completed");
      await completeEnrollmentIfIdle(supabase, item);

      processed++;
    } catch (err: any) {
      console.error(`Queue item ${item.id} error:`, err);
      await markQueueItem(supabase, item.id, "failed", err.message);
      await supabase.from("automation_enrollments")
        .update({ status: "failed", updated_at: now })
        .eq("id", item.enrollment_id).eq("company_id", item.company_id)
        .in("status", ["active", "waiting"]);
      await completeExecutionRun(supabase, item.enrollment_id, "error", err.message);
      // Write uncaught exception to dead letter queue
      await supabase.from("automation_dead_letter").insert({
        flow_id: item.flow_id,
        company_id: item.company_id,
        enrollment_id: item.enrollment_id,
        node_id: item.current_node_id,
        node_type: "unknown",
        entity_id: item.entity_id,
        entity_type: item.entity_type,
        context_json: item.context_json || {},
        error_message: `Uncaught exception: ${err.message}`,
        attempts: item.attempts + 1,
        first_failed_at: item.created_at || now,
        last_failed_at: now,
      }).then(() => {}).catch((dlErr: any) => {
        console.error("Dead letter insert (catch) failed:", dlErr?.message);
      });
    }
  }

  return jsonResponse({ processed });
}

// ────────────────────────────────────────────────────
// EXECUTE NODE
// ────────────────────────────────────────────────────
async function executeNode(supabase: any, node: AutomationNode, queueItem: any) {
  // One queue-bound database for every action, condition, split and delay. The
  // SQL adapter resolves actor/scope from this persisted queue, not node config.
  supabase=await createCommercialScopedDatabase(supabase,{companyId:queueItem.company_id,queueId:queueItem.id});
  const cfg = node.config_json || {};
  const entityId = queueItem.entity_id;
  const companyId = queueItem.company_id;

  switch (node.node_type) {
    case "delay": {
      const delayed = await executeDelay(cfg, supabase, entityId, companyId, queueItem);
      queueItem.context_json = solariaAfterDelay(cfg, companyId, queueItem.context_json, delayed);
      return delayed;
    }

    case "condition":
      return await executeCondition(supabase, cfg, entityId, companyId, queueItem);

    case "split":
      return await executeSplit(supabase, cfg, node, queueItem);

    case "action":
      return await executeActionSafe(supabase, cfg, entityId, companyId, queueItem);

    case "goal": {
      const result = await executeCondition(supabase, {
        condition_field: String(cfg.variabile ?? "").replace(/^\{\{\s*|\s*\}\}$/g, ""),
        condition_operator: cfg.operatore, condition_value: cfg.valore,
      }, entityId, companyId, queueItem);
      return { success: result.success, output: { ...result.output, reached: result.branch === "yes" } };
    }

    case "trigger":
    case "note":
    case "end":
      return { success: true, output: { passthrough: true } };

    default:
      return { success: false, error: `Tipo di nodo non supportato: ${node.node_type}` };
  }
}

// ── Delay ──
// Minuti-del-giorno correnti e weekday (0=Dom) in Europe/Rome: il "fino alle
// 09:00" dell'utente è ora italiana, non UTC del runtime.
function romeNowParts(at: Date): { minutesOfDay: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome", hour12: false,
    weekday: "short", hour: "2-digit", minute: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const h = parseInt(get("hour"), 10) % 24;
  const m = parseInt(get("minute"), 10);
  return { minutesOfDay: h * 60 + m, weekday: wd < 0 ? at.getUTCDay() : wd };
}

/** Anno, mese, giorno e giorno della settimana di un istante, a Roma. */
function romeGiorno(at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome", year: "numeric", month: "numeric", day: "numeric", weekday: "short",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    anno: parseInt(get("year"), 10),
    mese: parseInt(get("month"), 10),
    giorno: parseInt(get("day"), 10),
    giornoSettimana: wd < 0 ? at.getUTCDay() : wd,
  };
}

/** Fascia d'invio di un passo «WhatsApp Locale» aziendale. */
function fasciaWhatsAppLocale(cfg: Record<string, any>) {
  return {
    inizio: parseOraMinuti(String(cfg.finestra_inizio ?? ""), 8 * 60),
    fine: parseOraMinuti(String(cfg.finestra_fine ?? ""), 20 * 60),
  };
}

/** La fascia del WhatsApp Locale che segue questa attesa, passando per le condizioni. */
async function fasciaDopoAttesa(supabase: any, queueItem: any): Promise<{ inizio: number; fine: number } | null> {
  if (!queueItem?.flow_id || !queueItem?.current_node_id) return null;
  let da = [queueItem.current_node_id];
  for (let passo = 0; passo < 4 && da.length; passo++) {
    const { data: archi, error } = await supabase.from("automation_connections").select("to_node_id")
      .eq("flow_id", queueItem.flow_id).in("from_node_id", da);
    if (error) throw error;
    const ids = (archi ?? []).map((a: any) => a.to_node_id);
    if (!ids.length) return null;
    const { data: nodi, error: erroreNodi } = await supabase.from("automation_nodes").select("id, node_type, config_json")
      .eq("flow_id", queueItem.flow_id).in("id", ids);
    if (erroreNodi) throw erroreNodi;
    const locale = (nodi ?? []).find((n: any) => n.node_type === "action" &&
      ["invia_whatsapp_locale_azienda", "send_company_whatsapp_locale"].includes(n.config_json?.action_type ?? n.config_json?.item_id));
    if (locale) return fasciaWhatsAppLocale(locale.config_json);
    da = (nodi ?? []).filter((n: any) => n.node_type === "condition").map((n: any) => n.id);
  }
  return null;
}

/** Attesa fino a N ore prima; se cade dopo la chiusura della fascia, si parte la sera stessa. */
async function attesaPromemoria(supabase: any, queueItem: any, bersaglioMs: number): Promise<number> {
  const fascia = await fasciaDopoAttesa(supabase, queueItem);
  const anticipo = fascia ? anticipoEntroLaFascia(romeNowParts(new Date(bersaglioMs)).minutesOfDay, fascia) : 0;
  return Math.max(0, bersaglioMs - anticipo * 60_000 - Date.now());
}

async function executeDelay(
  cfg: Record<string, any>,
  supabase?: any,
  entityId?: string,
  companyId?: string,
  queueItem?: any,
) {
  const invalidDelay = delayConfigErrors(cfg);
  if (invalidDelay.length) return { success: false, error: invalidDelay.join(" ") };
  // ── Attesa ANCORATA all'appuntamento ────────────────────────────────────
  // "24 ore prima della chiamata" non era esprimibile: le attese erano tutte
  // relative al passo precedente, quindi un promemoria finiva a caso rispetto
  // alla data vera. Con `delay_tipo: "prima_appuntamento"` + `delay_ore` si
  // aspetta fino a N ore prima dell'appuntamento del contatto.
  //
  // Se l'appuntamento non c'e' o e' gia' passato di quella soglia, si va
  // avanti subito invece di bloccare l'iscrizione per sempre: un promemoria in
  // ritardo e' inutile, uno che blocca la sequenza e' dannoso.
  if (cfg.delay_tipo === "prima_appuntamento" && supabase && entityId && companyId) {
    const oreConfigurate = cfg.delay_ore ?? cfg.ore;
    const ore = oreConfigurate == null || String(oreConfigurate).trim() === "" ? 24 : Number(oreConfigurate);
    if (!Number.isFinite(ore) || ore < 0) return { success: false, error: "Le ore prima dell’appuntamento devono essere un numero maggiore o uguale a zero" };
    try {
      const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
      // L'appuntamento che ha fatto partire il flusso, se l'evento lo porta
      // (05/11/2026). Prima si prendeva sempre il primo appuntamento futuro del
      // contatto: con una chiamata e uno showroom in calendario, i promemoria
      // dello showroom si allineavano alla chiamata.
      const appuntamentoEvento = String(queueItem?.context_json?.payload?.appointment_id ?? "");
      if (UUID_RE.test(appuntamentoEvento)) {
        const { data: proprio, error: erroreProprio } = await supabase
          .from("appointments")
          .select("appointment_date, appointment_time, status")
          .eq("id", appuntamentoEvento).eq("company_id", companyId)
          .maybeSingle();
        if (erroreProprio) throw erroreProprio;
        if (proprio?.appointment_date) {
          const annullato = ["cancelled", "canceled", "annullato"].includes(String(proprio.status ?? "").toLowerCase());
          if (annullato || String(proprio.appointment_date) < oggi) {
            // Annullato o passato: non si aspetta un appuntamento che non c'è.
            // La condizione dopo l'attesa («è ancora valido?») ferma i promemoria.
            return {
              success: true,
              output: { delay_ms: 0, execute_at: new Date().toISOString(), ancorata_a: annullato ? "appuntamento_annullato" : "appuntamento_passato" },
              isDelay: true,
              delayMs: 0,
            };
          }
          const quando = romaVersoUtc(String(proprio.appointment_date), String(proprio.appointment_time ?? "09:00").slice(0, 5));
          const attesa = await attesaPromemoria(supabase, queueItem, quando.getTime() - ore * 3_600_000);
          return {
            success: true,
            output: { delay_ms: attesa, execute_at: new Date(Date.now() + attesa).toISOString(), ancorata_a: "appuntamento_evento" },
            isDelay: true,
            delayMs: attesa,
          };
        }
        // Appuntamento cancellato dal database: si ripiega sul prossimo del contatto.
      }
      const { data: app, error } = await supabase
        .from("appointments")
        .select("appointment_date, appointment_time")
        .eq("contact_id", entityId).eq("company_id", companyId)
        .gte("appointment_date", oggi)
        .not("status", "in", '("cancelled","canceled","annullato")')
        .order("appointment_date", { ascending: true })
        .order("appointment_time", { ascending: true })
        .limit(1).maybeSingle();
      if (error) throw error;
      if (app?.appointment_date) {
        // Data e ora sono italiane (colonne senza fuso). Lette come UTC, d'estate
        // il promemoria «1 ora prima» partiva un'ora DOPO l'inizio.
        const quando = romaVersoUtc(String(app.appointment_date), String(app.appointment_time ?? "09:00").slice(0, 5));
        const bersaglio = quando.getTime() - ore * 3_600_000;
        const attesa = await attesaPromemoria(supabase, queueItem, bersaglio);
        return {
          success: true,
          output: { delay_ms: attesa, execute_at: new Date(Date.now() + attesa).toISOString(), ancorata_a: "appuntamento" },
          isDelay: true,
          delayMs: attesa,
        };
      }
    } catch (e) {
      console.warn("[process-automation] attesa prima_appuntamento non calcolata:", (e as Error).message);
      return { success: false, error: "Impossibile leggere l’appuntamento: l’attesa non può essere saltata" };
    }
    // Nessun appuntamento futuro: si prosegue subito.
    return {
      success: true,
      output: { delay_ms: 0, execute_at: new Date().toISOString(), ancorata_a: "appuntamento_assente" },
      isDelay: true,
      delayMs: 0,
    };
  }

  // Schema del BUILDER (DelayConfigPanel): delay_tipo 'attendi'|'fino_a',
  // delay_durata + delay_unita (minuti|ore|giorni|settimane), delay_orario
  // 'HH:MM', delay_giorni_settimana [0..6] (0=Dom). PRIMA il motore leggeva
  // solo giorni/ore/minuti (schema catalogo) → OGNI attesa configurata dal
  // builder cadeva nel default di 1 ora ("aspetta 3 giorni" = 1 ora).
  let delayMs = 0;
  let minutiBersaglio: number | null = null;

  if (cfg.delay_tipo === "fino_a") {
    if (typeof cfg.delay_orario !== "string" || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(cfg.delay_orario)) {
      return { success: false, error: "L’orario dell’attesa deve essere valido (00:00–23:59)" };
    }
    // Prossima occorrenza dell'orario (ora italiana): oggi se futuro, sennò domani.
    const [th, tm] = cfg.delay_orario.split(":").map((n: string) => parseInt(n, 10));
    const targetMin = th * 60 + tm;
    minutiBersaglio = targetMin;
    const now = new Date();
    const day = now.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
    const clock = `${String(th).padStart(2, "0")}:${String(tm).padStart(2, "0")}`;
    let target = romaVersoUtc(day, clock);
    if (target.getTime() <= now.getTime()) {
      const tomorrow = new Date(`${day}T12:00:00Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      target = romaVersoUtc(tomorrow.toISOString().slice(0, 10), clock);
    }
    delayMs = target.getTime() - now.getTime();
  } else if (cfg.delay_durata != null || cfg.delay_unita) {
    const durata = Math.max(1, parseInt(cfg.delay_durata) || 1);
    const MS: Record<string, number> = { secondi: 1_000, minuti: 60_000, ore: 3_600_000, giorni: 86_400_000, settimane: 604_800_000 };
    delayMs = durata * (MS[String(cfg.delay_unita)] ?? 86_400_000);
  }

  // Schema catalogo giorni/ore/minuti (nodi creati da template o a mano)
  if (delayMs <= 0) {
    const giorni = parseInt(cfg.giorni) || 0;
    const ore = parseInt(cfg.ore) || 0;
    const minuti = parseInt(cfg.minuti) || 0;
    delayMs = giorni * 86400000 + ore * 3600000 + minuti * 60000;
  }
  // Retro-compat con il vecchio schema delay_value/delay_unit
  if (delayMs <= 0 && (cfg.delay_value != null || cfg.delay_unit != null)) {
    const value = parseInt(cfg.delay_value) || 1;
    const unit = cfg.delay_unit || "hours";
    delayMs = unit === "days" ? value * 86400000
      : unit === "minutes" ? value * 60000
      : value * 3600000;
  }
  if (delayMs <= 0) delayMs = 3600000; // default difensivo: 1 ora

  // «Meno» (19/10/2026, nutrimento quotidiano v12): chi ha risposto «meno» ha il
  // tag del ritmo ridotto e riceve al massimo un'email a settimana. L'attesa non
  // scende sotto i 7 giorni; gli invii restano nello stesso ordine.
  if (typeof cfg.delay_ritmo_settimanale_tag === "string" && cfg.delay_ritmo_settimanale_tag && supabase && entityId && companyId) {
    const { data: c } = await supabase.from("marketing_contacts").select("tags")
      .eq("id", entityId).eq("company_id", companyId).maybeSingle();
    const tags: string[] = Array.isArray(c?.tags) ? c.tags : [];
    if (tags.includes(cfg.delay_ritmo_settimanale_tag)) delayMs = Math.max(delayMs, 7 * 86_400_000);
  }

  // "Solo in questi giorni": se l'attesa atterra su un giorno non consentito,
  // slitta di 24h alla volta fino al primo giorno attivo (stessa ora).
  // Dal 19/09/2026 anche per settimana dell'anno: «il martedì della settimana
  // 6» (delay_settimane_anno) o «ogni martedì tranne quelle 9»
  // (delay_settimane_escluse), per le email a data fissa del broadcast
  // EdiliziaInCloud. Vedi _shared/attesaCalendario.ts.
  const regole = {
    giorni: Array.isArray(cfg.delay_giorni_settimana)
      ? cfg.delay_giorni_settimana.filter((d: unknown) => typeof d === "number")
      : [],
    settimane: leggiSettimane(cfg.delay_settimane_anno),
    settimaneEscluse: leggiSettimane(cfg.delay_settimane_escluse),
    // Ferie a date esatte (MM-GG/MM-GG): in quei giorni non parte niente.
    periodiEsclusi: leggiPeriodi(cfg.delay_periodi_esclusi),
  };
  const conRegole = (regole.giorni.length > 0 && regole.giorni.length < 7)
    || regole.settimane.length > 0 || regole.settimaneEscluse.length > 0 || regole.periodiEsclusi.length > 0;
  if (conRegole) {
    // Un anno e una settimana: la settimana 6 dell'anno prossimo ci sta sempre.
    let guard = 0;
    while (!giornoAmmesso(romeGiorno(new Date(Date.now() + delayMs)), regole) && guard < 372) {
      delayMs += 86_400_000;
      guard++;
    }
    // Saltando giorni si può attraversare il cambio dell'ora legale: «le 8:30»
    // diventerebbero le 7:30 o le 9:30. Si rimette l'orario scelto.
    if (minutiBersaglio !== null && guard > 0) {
      const scarto = minutiBersaglio - romeNowParts(new Date(Date.now() + delayMs)).minutesOfDay;
      if (Math.abs(scarto) === 60) delayMs += scarto * 60_000;
    }
    if (!giornoAmmesso(romeGiorno(new Date(Date.now() + delayMs)), regole)) {
      return { success: false, error: "Nessun giorno consentito trovato nei prossimi 372 giorni" };
    }
  }

  return {
    success: true,
    output: { delay_ms: delayMs, execute_at: new Date(Date.now() + delayMs).toISOString() },
    isDelay: true,
    delayMs,
  };
}

// ── Condition (If/Else) ──
async function executeCondition(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string, queueItem?: any) {
  const invalidCondition = conditionConfigErrors(cfg);
  if (invalidCondition.length) return { success: false, error: invalidCondition.join(" ") };
  // Il BUILDER (ConditionConfigPanel) salva: `condizioni` = array di
  // {campo:"contatto.email", operatore:"uguale", valore} + `operatore_logico`
  // AND|OR. PRIMA il motore leggeva SOLO condition_field/operator/value →
  // ogni nodo Se/Altrimenti creato dal builder valutava undefined e finiva
  // SEMPRE sul ramo "no". Ora: array + logica + operatori italiani + campi
  // con prefisso entità. Il vecchio schema resta supportato (fallback).
  type Row = { campo?: string; variabile?: string; operatore?: string; valore?: unknown };
  const rows: Row[] = Array.isArray(cfg.condizioni) && cfg.condizioni.length > 0
    ? cfg.condizioni
    : (cfg.condition_field || cfg.variabile
      ? [{ campo: String(cfg.condition_field ?? cfg.variabile), operatore: String(cfg.condition_operator ?? cfg.operatore ?? "equals"), valore: cfg.condition_value ?? cfg.valore }]
      : []);
  if (rows.length === 0) {
    return { success: true, output: { branch: "no", reason: "Nessuna condizione configurata" }, branch: "no" };
  }
  const logic: "AND" | "OR" = cfg.operatore_logico === "OR" ? "OR" : "AND";

  // Risolve il record per prefisso campo (cache per non rifare le query).
  // contatto.* → il contatto (entityId); opportunita.*/appuntamento.* → il più
  // recente del contatto; ordine.*/ticket.* → il record se l'entità del flusso
  // È quell'oggetto (trigger operativi); calendario.* → oggi, ora italiana
  // (anno, mese, giorno, giorno_settimana 0=Dom, settimana_iso).
  const cache: Record<string, any> = {};
  // conteggio.* → conteggi e somme sul contatto (elenco chiuso, _shared/automationConteggi.ts).
  // Si calcolano prima: se uno non si riesce a contare il passo fallisce, non sceglie un ramo.
  const conteggi = await calcolaConteggi(supabase, rows.map((r) => r.campo ?? r.variabile), companyId, entityId, queueItem);
  if ("errore" in conteggi) return { success: false, error: conteggi.errore };
  cache.conteggio = conteggi.valori;
  const load = async (prefix: string) => {
    if (prefix in cache) return cache[prefix];
    // segnale.* → i numeri arrivati con l'evento (soglia, margine, residuo, giorni…).
    const row = prefix === "segnale" ? (queueItem?.context_json?.payload ?? {})
      : prefix === "calendario" ? calendarioDelGiorno(romeGiorno(new Date()))
      : await resolveAutomationRecord(supabase, prefix, entityId, companyId, queueItem);
    cache[prefix] = row;
    return row;
  };

  const evalRow = async (r: Row): Promise<boolean> => {
    const raw = String(r.campo ?? r.variabile ?? "").trim().replace(/^\{\{\s*|\s*\}\}$/g, "");
    if (!raw) return false;
    const dot = raw.indexOf(".");
    const prefix = dot > 0 ? raw.slice(0, dot) : "contatto";
    const field = dot > 0 ? raw.slice(dot + 1) : raw;
    const customId = customFieldId(raw);
    const reply = solariaReplyValue(cfg, companyId, raw, queueItem);
    const rec = customId || reply.handled ? null : await load(prefix);
    const actual = reply.handled ? reply.value : customId ? await readAutomationCustomField(supabase, companyId, entityId, queueItem, customId) : rec ? rec[field] : undefined;
    const operator = String(r.operatore ?? "uguale");
    if (eOperatoreData(operator)) return confrontoConOggi(actual, operator);
    const aliases: Record<string, string> = { uguale: "equals", diverso: "not_equals", contiene: "contains",
      non_contiene: "not_contains", inizia_con: "starts_with", finisce_con: "ends_with", vuoto: "is_empty", non_vuoto: "is_not_empty",
      maggiore: "gt", minore: "lt", maggiore_uguale: "gte", minore_uguale: "lte" };
    return evaluateAutomationFilters({ conditions: [{ field, operator: aliases[operator] ?? operator, value: r.valore }] }, { [field]: actual });
  };

  const details: Array<{ campo?: string; ok: boolean }> = [];
  let result: boolean;
  if (logic === "AND") {
    result = true;
    for (const r of rows) {
      const ok = await evalRow(r);
      details.push({ campo: r.campo, ok });
      if (!ok) { result = false; break; }
    }
  } else {
    result = false;
    for (const r of rows) {
      const ok = await evalRow(r);
      details.push({ campo: r.campo, ok });
      if (ok) { result = true; break; }
    }
  }

  return { success: true, output: { branch: result ? "yes" : "no", logic, conditions: details }, branch: result ? "yes" : "no" };
}

// ── Split ──
async function executeSplit(supabase: any, cfg: Record<string, any>, node: AutomationNode, queueItem: any) {
  // Da 2 a 5 rami con le percentuali dell'editor ("60,40", "40,30,30"). Prima
  // si leggeva solo il primo numero e si sceglieva tra "a" e "b": con tre call
  // center il terzo non riceveva mai nessuno. La regola sta in _shared/splitRami.
  const percentuali = leggiPercentuali(cfg);

  if (modalitaSplit(cfg) === "equilibrato") {
    try {
      const conteggi = await contaRamiDiOggi(supabase, node, queueItem, percentuali.length);
      const branch = ramoEquilibrato(percentuali, conteggi.valori);
      return {
        success: true,
        output: { branch, modalita: "equilibrato", contati: conteggi.base, conteggi: conteggi.valori, percentuali },
        branch,
      };
    } catch (err: any) {
      // Meglio un lead assegnato a sorte che un lead fermo.
      console.error("[split equilibrato] conteggio fallito, si tira a sorte:", err?.message ?? err);
    }
  }

  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  // Diviso per 2^32, non per 0xFFFFFFFF: cosi' il numero resta sotto 100.
  const rand = (arr[0] / 0x100000000) * 100;
  const branch = ramoPerNumero(percentuali, rand);

  return { success: true, output: { branch, random: rand, percentuali }, branch };
}

/**
 * Quanto ha già ricevuto oggi ogni ramo dello split equilibrato.
 *
 * Se ogni ramo porta a un "Crea opportunità" con una persona (call center o
 * venditore), si contano le opportunità di oggi di quella persona. Se i rami
 * creano tutti nella STESSA pipeline, si conta solo quella: lo split divide
 * quella pipeline, e le opportunità di un'altra non devono spostare la quota
 * (BeMade, 19/09/2026: «Nuovo 50% Antonella, 50% Venusia». Contando tutta
 * l'azienda, il Restauro di Venusia faceva pendere il Nuovo verso Antonella:
 * 12 a 5 a metà giornata). Se le pipeline sono diverse si conta tutta
 * l'azienda, come prima. Senza persone si contano le scelte di questo nodo.
 */
async function contaRamiDiOggi(supabase: any, node: AutomationNode, queueItem: any, rami: number) {
  const inizio = inizioGiornoRoma(new Date()).toISOString();

  const { data: archi, error: archiErr } = await supabase
    .from("automation_connections")
    .select("label, to_node_id")
    .eq("flow_id", queueItem.flow_id)
    .eq("from_node_id", node.id);
  if (archiErr) throw new Error(`archi: ${archiErr.message}`);

  const idDestinazioni = (archi ?? []).map((a: any) => a.to_node_id).filter(Boolean);
  const { data: destinazioni, error: destErr } = idDestinazioni.length
    ? await supabase.from("automation_nodes").select("id, config_json").in("id", idDestinazioni)
    : { data: [], error: null };
  if (destErr) throw new Error(`nodi: ${destErr.message}`);
  const cfgPerNodo = new Map<string, Record<string, any>>((destinazioni ?? []).map((n: any) => [n.id, n.config_json ?? {}]));

  const persone: Array<{ colonna: "call_center_id" | "assigned_to"; id: string } | null> = [];
  const pipelineDeiRami: Array<string | null> = [];
  for (let i = 0; i < rami; i++) {
    const arco = (archi ?? []).find((a: any) => arcoDelRamo(a.label, letteraRamo(i)));
    const dest = arco ? cfgPerNodo.get(arco.to_node_id) : undefined;
    pipelineDeiRami.push(dest?.pipeline_id ? String(dest.pipeline_id) : null);
    if (dest?.call_center_id) persone.push({ colonna: "call_center_id", id: String(dest.call_center_id) });
    else if (dest?.assegnato_a) persone.push({ colonna: "assigned_to", id: String(dest.assegnato_a) });
    else persone.push(null);
  }

  if (persone.every(Boolean)) {
    const pipelineComune = pipelineDeiRami.every((p) => p && p === pipelineDeiRami[0]) ? pipelineDeiRami[0] : null;
    let query = supabase
      .from("marketing_opportunities")
      .select("call_center_id, assigned_to")
      .eq("company_id", queueItem.company_id)
      .is("deleted_at", null)
      .gte("created_at", inizio);
    if (pipelineComune) query = query.eq("pipeline_id", pipelineComune);
    const { data: opp, error } = await query;
    if (error) throw new Error(`opportunità: ${error.message}`);
    const valori = persone.map((p) => (opp ?? []).filter((o: any) => o[p!.colonna] === p!.id).length);

    // L'opportunità nasce al passo dopo, un minuto più tardi, e Meta consegna i
    // lead a gruppi (alle 20:57 del 16/09 otto insieme): contando solo le
    // opportunità, tutto il gruppo andava alla stessa persona. Si aggiungono le
    // scelte di questo nodo il cui passo successivo non è ancora avvenuto.
    const da = new Date(Math.max(Date.parse(inizio), Date.now() - 30 * 60_000)).toISOString();
    const { data: scelte, error: scelteErr } = await supabase
      .from("automation_execution_log")
      .select("enrollment_id, output_json, created_at")
      .eq("node_id", node.id)
      .eq("status", "success")
      .gte("created_at", da);
    if (scelteErr) throw new Error(`scelte recenti: ${scelteErr.message}`);
    const idScelte = (scelte ?? []).map((r: any) => r.enrollment_id).filter(Boolean);
    if (idScelte.length) {
      const { data: passiDopo, error: dopoErr } = await supabase
        .from("automation_execution_log")
        .select("enrollment_id, created_at")
        .in("enrollment_id", idScelte)
        .eq("node_type", "action")
        .gte("created_at", da);
      if (dopoErr) throw new Error(`passi successivi: ${dopoErr.message}`);
      // Conta solo un'azione venuta DOPO la scelta: una fatta prima dello split
      // non dice che l'opportunità è nata.
      for (const r of scelte ?? []) {
        const fatta = (passiDopo ?? []).some((a: any) => a.enrollment_id === r.enrollment_id && a.created_at > r.created_at);
        if (fatta) continue;
        const i = String(r.output_json?.branch ?? "").charCodeAt(0) - 97;
        if (i >= 0 && i < valori.length) valori[i]++;
      }
    }
    return { base: pipelineComune ? "persone_pipeline" : "persone", valori };
  }

  const { data: scelte, error } = await supabase
    .from("automation_execution_log")
    .select("output_json")
    .eq("node_id", node.id)
    .eq("status", "success")
    .gte("created_at", inizio);
  if (error) throw new Error(`registro: ${error.message}`);
  const valori = Array.from({ length: rami }, (_, i) =>
    (scelte ?? []).filter((r: any) => r.output_json?.branch === letteraRamo(i)).length);
  return { base: "rami", valori };
}

// ── Action (safe wrapper with error boundary) ──
async function executeActionSafe(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string, queueItem?: any) {
  try {
    return await executeAction(supabase, cfg, entityId, companyId, queueItem);
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.error(`[executeActionSafe] unhandled error for action_type=${cfg.action_type}:`, msg);
    return { success: false, error: `Unhandled exception in action "${cfg.action_type}": ${msg}` };
  }
}

function queueSafeId(cfg: Record<string, any>, queueItem?: any): string {
  const raw = queueItem?.id ?? cfg.queue_item_id ?? cfg.id ?? cfg.node_id ?? crypto.randomUUID();
  return String(raw).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

// ── Helpers per azioni di PIATTAFORMA ──
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A che cosa resta attaccata un'attività creata da un flusso: al contatto, o
 * all'opportunità/commessa/ticket/costo che l'ha fatto partire.
 */
function collegamentiDelFlusso(entityType: string | null | undefined, entityId: unknown) {
  const id = UUID_RE.test(String(entityId)) ? String(entityId) : null;
  const tipo = entityType || "contact";
  return {
    contact_id: id && tipo === "contact" ? id : null,
    opportunity_id: id && tipo === "opportunity" ? id : null,
    order_id: id && tipo === "order" ? id : null,
    ticket_id: id && tipo === "ticket" ? id : null,
    cost_id: id && tipo === "cost" ? id : null,
  };
}


/** Esegue una promise best-effort ingoiando qualsiasi errore (rollback/side-effects). */
async function swallow(p: Promise<unknown>): Promise<void> {
  try { await p; } catch { /* ignore */ }
}

/** Password temporanea robusta per il provisioning automatico. */
function generateTempPassword(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  const base = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, "").slice(0, 20);
  return `${base}aA1!`;
}

/**
 * Guardia allowlist per le azioni di piattaforma più sensibili: l'autore del
 * flusso (automation_flows.created_by) deve essere un super_admin in allowlist
 * (_shared/auth.ts). Fail-closed: senza autore certo → false.
 */
async function flowAuthorIsAllowedSuperAdmin(supabase: any, flowId: string | undefined): Promise<boolean> {
  if (!flowId) return false;
  const { data: flow, error: flowError } = await supabase
    .from("automation_flows")
    .select("created_by")
    .eq("id", flowId)
    .eq("company_id", PLATFORM_ADMIN_COMPANY_ID)
    .maybeSingle();
  if (flowError || !flow?.created_by) return false;
  const { data: role, error: roleError } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", flow.created_by).eq("role", "super_admin").maybeSingle();
  if (roleError || !role) return false;
  const email = await resolveUserEmail(supabase, flow.created_by);
  return isSuperAdminEmailAllowed(email);
}

// ── Action ──
async function executeAction(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string, queueItem?: any) {
  // ── Normalize Italian action IDs to internal handler IDs ──
  const ACTION_ALIASES: Record<string, string> = {
    crea_task: "create_task",
    aggiorna_task: "update_task",
    invia_email: "send_email",
    invia_whatsapp: "send_whatsapp",
    invia_whatsapp_locale: "send_whatsapp_locale",
    invia_whatsapp_locale_azienda: "send_company_whatsapp_locale",
    invia_sms: "send_sms",
    invia_notifica_inapp: "send_notification",
    notifica_interna: "internal_notification",
    aggiorna_punteggio: "update_contact_score",
    aggiungi_tag: "add_tag",
    rimuovi_tag: "remove_tag",
    crea_opportunita: "create_opportunity",
    sposta_opportunita: "move_opportunity",
    assegna_agente: "assign_user",
    aggiorna_campo: "update_field",
    chiama_webhook: "webhook_out",
    esegui_agente_ai: "send_ai_message",
    chiama_ai: "call_with_ai_agent",
  };

  // ── Normalize Italian config field names to internal names ──
  function normalizeConfig(actionType: string, raw: Record<string, any>): Record<string, any> {
    const c = { ...raw };
    // Task fields
    if (c.titolo && !c.task_title) c.task_title = c.titolo;
    // «media» nell'editor delle automazioni è la «normale» delle attività: con l'altro nome la scheda non la riconosce.
    if (c.priorita && !c.task_priority) c.task_priority = c.priorita === "media" ? "normale" : c.priorita;
    if (c.note && !c.task_notes) c.task_notes = c.note;
    if (c.descrizione && !c.task_notes) c.task_notes = c.descrizione;
    if (c.scadenza_giorni != null && c.task_due_days == null) c.task_due_days = c.scadenza_giorni;
    if (c.assegnato_a && !c.task_assigned_to) c.task_assigned_to = c.assegnato_a;
    // Notification fields
    if (c.titolo && !c.notification_title) c.notification_title = c.titolo;
    if (c.testo && !c.notification_message) c.notification_message = c.testo;
    // invia_notifica_inapp: il catalogo salva user_id, l'executor legge
    // notification_recipient — senza ponte il destinatario scelto era ignorato.
    if (c.user_id && !c.notification_recipient) c.notification_recipient = c.user_id;
    // aggiorna_task: il catalogo salva `stato`, l'executor legge task_status.
    if (c.stato && !c.task_status) c.task_status = c.stato;
    // Email fields
    if (c.destinatario && !c.email_to) c.email_to = c.destinatario;
    if (c.oggetto && !c.email_subject) c.email_subject = c.oggetto;
    if (c.corpo && !c.email_body) c.email_body = c.corpo;
    // Modello salvato scelto nel builder: oggetto e testo si leggono da
    // email_templates al momento dell'invio (vedi executeSendEmail).
    if (c.modello_id && !c.template_id) c.template_id = c.modello_id;
    // Mittente dal builder (EmailConfigPanel scrive da_nome/da_email:
    // prima erano ignorati e si usava sempre il default di piattaforma)
    if (c.da_nome && !c.from_name) c.from_name = c.da_nome;
    if (c.da_email && !c.from_email) c.from_email = c.da_email;
    // WhatsApp fields
    if (c.numero && !c.whatsapp_to) c.whatsapp_to = c.numero;
    if (c.messaggio && !c.whatsapp_body && !c.whatsapp_text) c.whatsapp_text = c.messaggio;
    // SMS fields
    if (c.numero && !c.sms_to) c.sms_to = c.numero;
    if (c.testo && !c.sms_body && !c.message) c.sms_body = c.testo;
    // Tag fields
    if (c.tags && !c.tag_name) c.tag_name = Array.isArray(c.tags) ? c.tags[0] : c.tags;
    // Opportunity fields
    if (c.nome && !c.opportunity_name) c.opportunity_name = c.nome;
    if (c.valore && !c.opportunity_value) c.opportunity_value = c.valore;
    // Webhook fields
    if (c.url && !c.webhook_url) c.webhook_url = c.url;
    return c;
  }

  // Il flow-builder salva l'id catalogo in `item_id`: usalo come fallback se
  // `action_type` non è impostato (nodi creati a mano, non da template).
  const rawActionType = cfg.action_type ?? cfg.item_id;
  const actionType = ACTION_ALIASES[rawActionType] || rawActionType;
  let ncfg = normalizeConfig(actionType, cfg);

  // Defensive compatibility for old queued test runs: simulate EVERY action.
  const testMode = queueItem?.context_json?.payload?.test_mode === true
    || queueItem?.context_json?.payload?.dry_run === true;
  if (testMode) {
    return { success: true, output: { action: actionType, simulated: true, test_mode: true } };
  }
  if (!queueItem?.id || !await commercialActionAllowed(supabase, companyId, queueItem.id, ncfg)) {
    return { success: false, error: "Azione non autorizzata nell’ambito commerciale corrente" };
  }
  if(!Object.prototype.hasOwnProperty.call(queueItem,"_commercial_render_fence"))queueItem._commercial_render_fence=await commercialRenderFence(supabase,companyId,queueItem.id);
  if (solariaSkipOutgoing(cfg, companyId, queueItem?.context_json, actionType === "send_company_whatsapp_locale" ? "send_whatsapp_locale" : actionType)) {
    return { success: true, output: { action: actionType, skipped: true, reason: "Promemoria già passato: politica originale di salto comunicazioni" } };
  }
  // «Domani», «tra due ore»: vero solo se l'appuntamento c'è ancora ed è davvero allora.
  const campoTesto = actionType === "send_sms" ? "sms_body" : "whatsapp_text";
  const testoPromemoria = String(ncfg[campoTesto] || (actionType === "send_sms" ? ncfg.message : ncfg.messaggio) || "");
  const appuntamentoPromemoria = String(queueItem?.context_json?.payload?.appointment_id ?? "");
  // Già in coda: il testo resta quello, la coda rifiuta un secondo testo per lo stesso passo.
  let testoInCoda: string | null = null;
  const promemoria = ["send_company_whatsapp_locale", "send_whatsapp", "send_sms"].includes(actionType) &&
    UUID_RE.test(appuntamentoPromemoria) && testoCheScade(testoPromemoria);
  if (promemoria && actionType === "send_company_whatsapp_locale") {
    const { data: inCoda, error: erroreCoda } = await supabase.from("company_openwa_jobs").select("body")
      .eq("company_id", companyId).eq("source_key", `automation:${queueItem.id}:${queueItem.current_node_id ?? "send"}`).maybeSingle();
    if (erroreCoda) return { success: false, error: "Coda WhatsApp Locale non leggibile: il promemoria non è partito" };
    testoInCoda = inCoda?.body ?? null;
  }
  if (promemoria && testoInCoda === null) {
    const { data: app, error: erroreApp } = await supabase.from("appointments")
      .select("appointment_date, appointment_time, status").eq("id", appuntamentoPromemoria).eq("company_id", companyId).maybeSingle();
    if (erroreApp) return { success: false, error: "Impossibile leggere l’appuntamento: il promemoria non è partito" };
    if (!app) return { success: true, output: { action: actionType, skipped: true, reason: "Promemoria non inviato: appuntamento eliminato" } };
    if (app.appointment_date) {
      const ora = String(app.appointment_time ?? "09:00").slice(0, 5);
      const adesso = new Date();
      const esito = preparaPromemoria({
        testo: testoPromemoria,
        appuntamento: { data: String(app.appointment_date), ora, stato: app.status, inizioMs: romaVersoUtc(String(app.appointment_date), ora).getTime() },
        adessoMs: adesso.getTime(),
        oggi: adesso.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }),
        minutiOra: romeNowParts(adesso).minutesOfDay,
        fascia: actionType === "send_company_whatsapp_locale" ? fasciaWhatsAppLocale(ncfg) : null,
        modificabile: actionType !== "send_whatsapp",
      });
      if (esito.tipo === "salta") return { success: true, output: { action: actionType, skipped: true, reason: `Promemoria non inviato: ${esito.motivo}` } };
      if (esito.tipo === "aspetta") return { success: false, defer: true, deferMinutes: esito.minuti, error: "Promemoria fuori dalla fascia d’invio: parte alla riapertura" };
      ncfg = { ...ncfg, [campoTesto]: esito.testo };
    }
  }
  if (isSolariaCompat(cfg, companyId) && ["wait_for_event", "squadd_drip"].includes(actionType)) {
    queueItem.context_json = { ...(queueItem.context_json ?? {}), _solaria_skip_outgoing: false };
  }
  // Opt-in bridge for the reviewed Squadd migration; other tenants use the unchanged paths.
  const migrated = await runSolariaAction({
    db: supabase, cfg: ncfg, companyId, entityId, queue: queueItem,
    contact: () => resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem),
    resolveText: (text: string, contact: any) => resolveContactText(supabase, text, contact, companyId, { queueItem, entityId, strict: true }),
  });
  if (migrated) return migrated;
  // These senders resolve text themselves (including HTML escaping); do not pre-expand unescaped values.
  const ownsTextResolver=new Set(["send_email","send_sms","send_whatsapp","send_whatsapp_locale","send_company_whatsapp_locale","send_ai_message","internal_notification"]);
  try { if(!ownsTextResolver.has(actionType)) ncfg = await resolveAutomationCustomConfig(supabase, ncfg, companyId, entityId, queueItem); }
  catch (error) { return {success:false,error:error instanceof Error ? error.message : "Variabile personalizzata non disponibile"}; }
  const checkedCfg = isSolariaCompat(cfg, companyId) && ["wait_for_event"].includes(String(cfg.action_type ?? cfg.item_id)) && solariaTimeoutValid(cfg, companyId, Number(cfg.timeout_days))
    ? { ...cfg, timeout_days: Math.ceil(Number(cfg.timeout_days)) } : cfg;
  const invalidAction = actionConfigErrors(checkedCfg);
  if (invalidAction.length) return { success: false, error: invalidAction.join(" ") };

  // ── LEAD RECUPERATO DALLO STORICO ──
  // Un modulo compilato settimane fa e importato solo ora entra in pipeline
  // (crea opportunità, tag, campi: serve lavorarlo), ma NON deve avvisare
  // nessuno né scrivere al contatto: il 12/09/2026 un recupero ha mandato 91
  // notifiche «Nuovo lead» in un'ora e mezza per richieste vecchie fino a tre
  // settimane, e avrebbe scritto «ti ricontattiamo subito» a chi aspettava da
  // venti giorni.
  const leadArretrato = queueItem?.context_json?.payload?.arretrato === true;
  const AZIONI_CHE_CONTATTANO = new Set([
    "send_email", "send_whatsapp", "send_whatsapp_locale", "send_company_whatsapp_locale", "send_sms",
    "send_notification", "internal_notification", "send_ai_message", "call_with_ai_agent",
  ]);
  if (leadArretrato && AZIONI_CHE_CONTATTANO.has(actionType)) {
    const giorni = Number(queueItem?.context_json?.payload?.giorni_ritardo ?? 0);
    return {
      success: true,
      output: {
        action: actionType,
        saltata: "lead recuperato dallo storico",
        giorni_ritardo: giorni,
      },
    };
  }

  // ── LEAD DI PROVA ──
  // L'automazione gira per intero (opportunità, tag, avvisi ai colleghi), ma non
  // scrive né telefona al contatto finto: quel numero può essere di un estraneo.
  if (azioneVersoIlContatto(actionType, ncfg)) {
    const contattoDiProva = await resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem).catch(() => null);
    if (eLeadDiProva(contattoDiProva?.meta_lead_id)) {
      return { success: true, output: { action: actionType, saltata: "lead di prova: nessun messaggio al contatto" } };
    }
  }

  // ── SEPARAZIONE AREA (azioni) ──
  // Le azioni di PIATTAFORMA girano SOLO se il flusso appartiene alla
  // platform-admin company; le azioni esclusive AZIENDA (ordini/preventivi/
  // cantieri/assistenza/fatturazione) NON girano nel contesto piattaforma.
  const isPlatformCtx = isPlatformCompany(companyId);
  if (PLATFORM_ACTION_IDS.has(rawActionType)) {
    if (!isPlatformCtx) {
      return { success: false, error: `Azione di piattaforma "${rawActionType}" non eseguibile in un contesto azienda` };
    }
  } else if (COMPANY_ONLY_ACTION_IDS.has(rawActionType) && isPlatformCtx) {
    return { success: false, error: `Azione azienda "${rawActionType}" non eseguibile nel contesto piattaforma` };
  }

  // Payload del trigger (chiavi namespacing es. "azienda.id") + resolver {{var}}.
  // Usati dalle azioni di piattaforma per risolvere i placeholder.
  const pPayload: Record<string, any> = (queueItem?.context_json?.payload as Record<string, any>) || {};
  const entityPrefix: Record<string, string> = { contact: "contatto", opportunity: "opportunita", appointment: "appuntamento", order: "ordine", quote: "preventivo", invoice: "fattura", task: "task", ticket: "ticket" };
  const sourceType = queueItem?.entity_type || "contact";
  pPayload[`${sourceType}.id`] ??= entityId;
  if (entityPrefix[sourceType]) pPayload[`${entityPrefix[sourceType]}.id`] ??= entityId;
  for (const [kind, prefix] of Object.entries(entityPrefix)) {
    if (pPayload[`${kind}_id`]) pPayload[`${prefix}.id`] ??= pPayload[`${kind}_id`];
  }
  // Chiavi derivate "nome completo": se il trigger non le emette, le ricaviamo da
  // first_name+last_name (es. contatto.full_name) e da nome+cognome (nome_completo),
  // così {{contatto.full_name}} / {{nome_completo}} si risolvono sempre.
  const setFullName = (firstKey: string, lastKey: string, targetKey: string) => {
    if (pPayload[targetKey] != null && String(pPayload[targetKey]).trim() !== "") return;
    const full = [pPayload[firstKey], pPayload[lastKey]]
      .filter((x) => x != null && String(x).trim() !== "")
      .map((x) => String(x).trim())
      .join(" ")
      .trim();
    if (full) pPayload[targetKey] = full;
  };
  for (const k of Object.keys(pPayload)) {
    const m = k.match(/^(.+)\.first_name$/);
    if (m) setFullName(`${m[1]}.first_name`, `${m[1]}.last_name`, `${m[1]}.full_name`);
  }
  setFullName("nome", "cognome", "nome_completo");
  setFullName("first_name", "last_name", "full_name");
  const rv = (s: any, html = false): any =>
    typeof s === "string"
      ? s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m: string, k: string) => {
          // Chiave esatta, poi fallback sull'ultimo segmento: i template usano
          // {{costo.importo}} ma gli emettitori DB mettono chiavi PIATTE
          // (importo, descrizione…) nel payload.
          // Never replace an unresolved qualified ID with the ID of a different entity.
          const platformKey = isPlatformCtx && /^(azienda|piano|trial|crediti|pausa|abbonamento|nuovo_account|cs_task|fattura)\./.test(k);
          const v = pPayload[k] ?? (k.endsWith(".id") || platformKey ? undefined : pPayload[k.split(".").pop() as string]);
          return v == null ? "" : html ? escapeEmailValue(v) : String(v);
        })
      : s;
  const subjectCompanyId: string = (pPayload["azienda.id"] as string) || (sourceType === "company" ? entityId : "");
  let platformActor: string | null = null;
  if (PLATFORM_ACTION_IDS.has(rawActionType) && ["crea_cs_task", "aggiungi_nota_azienda"].includes(rawActionType)) {
    const { data: author, error } = await supabase.from("automation_flows").select("created_by").eq("id", queueItem?.flow_id).eq("company_id", PLATFORM_ADMIN_COMPANY_ID).maybeSingle();
    if (error || !author?.created_by) return { success: false, error: "Autore del flusso non determinabile" };
    platformActor = author.created_by;
  }
  if (PLATFORM_ACTION_IDS.has(rawActionType) && (cfg.assegnato_a || cfg.assegna_cs)) {
    const assignedId = cfg.assegnato_a || cfg.assegna_cs;
    if (!UUID_RE.test(String(assignedId))) return { success: false, error: "Assegnatario piattaforma non valido" };
    const { data: staff, error } = await supabase.from("user_roles").select("user_id").eq("user_id", assignedId).in("role", ["super_admin", "platform_support", "platform_sales"]).limit(1).maybeSingle();
    if (error || !staff) return { success: false, error: "Assegnatario non appartenente al team piattaforma" };
  }
  if (PLATFORM_ACTION_IDS.has(rawActionType) && !["crea_account_azienda", "invia_notifica_team_admin", "invia_whatsapp_locale"].includes(rawActionType)) {
    if (!UUID_RE.test(subjectCompanyId) || subjectCompanyId === PLATFORM_ADMIN_COMPANY_ID) return { success: false, error: "Azienda destinataria mancante o non valida: collega prima l’account al flusso." };
    const { data: target, error: targetError } = await supabase.from("companies").select("id, name, email, status").eq("id", subjectCompanyId).maybeSingle();
    if (targetError || !target) return { success: false, error: targetError?.message || "Azienda destinataria non trovata" };
    for (const field of ["name", "email", "status"]) pPayload[`azienda.${field}`] ??= target[field];
  }
  if (PLATFORM_ACTION_IDS.has(rawActionType) && rawActionType !== "invia_whatsapp_locale") {
    for (const value of Object.values(cfg)) if (typeof value === "string") {
      for (const token of value.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) if (rv(token[0]) === "") {
        return { success: false, error: `Variabile non disponibile per questa azione: ${token[1]}` };
      }
    }
  }
  const SYSTEM_USER_ID = "00000000-0000-0000-0000-000000000000";
  async function selectedCustomer() {
    const explicit = typeof ncfg.cliente_id === "string" && ncfg.cliente_id.trim() !== "";
    const id = explicit ? rv(ncfg.cliente_id) : null;
    if (explicit && (!id || !UUID_RE.test(id))) throw new Error("Il cliente configurato non contiene un ID valido");
    return explicit
      ? resolveAutomationRecord(supabase, "contact", id, companyId, { entity_type: "contact" })
      : resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem);
  }

  switch (actionType) {
    // ── Cross-automazione (stile GHL): passa/togli l'entità tra flussi ──
    case "iscrivi_in_automazione": {
      const targetFlowId = String(ncfg.flow_id ?? "");
      if (!targetFlowId || targetFlowId === "__tutte__") return { success: false, error: "Nessuna automazione di destinazione configurata" };
      if (targetFlowId === queueItem?.flow_id) return { success: false, error: "Un'automazione non può iscrivere in se stessa" };
      // Giro chiuso (A iscrive in B, B iscrive in A): la catena viaggia con l'iscrizione.
      const catenaFinQui = catenaDi(queueItem?.context_json?.payload).includes(String(queueItem?.flow_id))
        ? catenaDi(queueItem?.context_json?.payload) : allungaCatena(queueItem?.context_json?.payload, String(queueItem?.flow_id));
      if (catenaBloccata({ _catena: catenaFinQui }, targetFlowId)) {
        return { success: true, output: { skipped: "l'automazione di destinazione ha già fatto parte di questo giro: non si riparte in tondo" } };
      }
      // Anche senza policy commerciali il database della coda vede solo il flusso sorgente.
      // La RPC verifica il destinatario e accoda una sola iscrizione sotto lock.
      const result = await commercialWorkflowTransition(supabase, {
        companyId, queueId: queueItem.id, action: "start", targetFlowId,
        startNodeId: ncfg.nodo_partenza || null,
      });
      return { success: true, output: { automazione: targetFlowId, ...result } };
    }

    case "rimuovi_da_automazione": {
      const target = String(ncfg.flow_id ?? "");
      if (!target) return { success: false, error: "Nessuna automazione configurata" };
      const result = await commercialWorkflowTransition(supabase, {
        companyId, queueId: queueItem.id, action: "stop", targetFlowId: target === "__tutte__" ? null : target,
      });
      return { success: true, output: result };
    }

    case "add_tag": {
      // Il builder salva `tags` come ARRAY (multi-select): prima veniva
      // applicato solo il primo. Applica tutti i tag configurati.
      const tags: string[] = (Array.isArray(ncfg.tags) ? ncfg.tags : [ncfg.tag_name])
        .filter((t: unknown): t is string => typeof t === "string" && t.trim() !== "");
      if (tags.length === 0) return { success: false, error: "No tag_name configured" };
      // Il contatto DEVE esistere: `.single()` con maybeSingle-like silenzioso
      // faceva partire una update su zero righe e il nodo dichiarava comunque
      // successo. Su Suntech i 7 lead risultavano taggati nel Registro e nel
      // CRM avevano tags vuoti: un'azione che mente è peggio di una che fallisce.
      const { data: contact, error: readErr } = await supabase
        .from("marketing_contacts")
        .select("tags")
        .eq("id", entityId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (readErr) return { success: false, error: `Lettura contatto fallita: ${readErr.message}` };
      if (!contact) return { success: false, error: "Contatto non trovato per questa azienda" };
      const currentTags: string[] = contact?.tags || [];
      const merged = [...new Set([...currentTags, ...tags])];
      if (merged.length !== currentTags.length) {
        const { data: righe, error: upErr } = await supabase
          .from("marketing_contacts")
          .update({ tags: merged })
          .eq("id", entityId)
          .eq("company_id", companyId)
          .select("id");
        if (upErr) return { success: false, error: `Tag non salvati: ${upErr.message}` };
        if (!righe || righe.length === 0) {
          return { success: false, error: "Tag non salvati: nessuna riga aggiornata" };
        }
      }
      return { success: true, output: { action: "add_tag", tags, applied: merged } };
    }

    case "remove_tag": {
      const tags: string[] = (Array.isArray(ncfg.tags) ? ncfg.tags : [ncfg.tag_name])
        .filter((t: unknown): t is string => typeof t === "string" && t.trim() !== "");
      if (tags.length === 0) return { success: false, error: "No tag_name configured" };
      const { data: contact, error: readErr } = await supabase
        .from("marketing_contacts")
        .select("tags")
        .eq("id", entityId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (readErr) return { success: false, error: `Lettura contatto fallita: ${readErr.message}` };
      if (!contact) return { success: false, error: "Contatto non trovato per questa azienda" };
      const currentTags: string[] = contact?.tags || [];
      const { error: upErr } = await supabase
        .from("marketing_contacts")
        .update({ tags: currentTags.filter((t: string) => !tags.includes(t)) })
        .eq("id", entityId)
        .eq("company_id", companyId);
      if (upErr) return { success: false, error: `Tag non rimossi: ${upErr.message}` };
      return { success: true, output: { action: "remove_tag", tags } };
    }

    case "update_field": {
      const field = automationNativeField(String(ncfg.tabella ?? "contacts"), ncfg.field_name || ncfg.campo);
      const value = ncfg.field_value ?? ncfg.valore;
      if (!field) return { success: false, error: "No field_name configured" };
      if (customFieldId(field)) {
        try { return await writeAutomationCustomField(supabase, companyId, entityId, queueItem, String(ncfg.tabella ?? "contacts"), customFieldId(field)!, value); }
        catch (error) { return {success:false,error:error instanceof Error ? error.message : "Campo personalizzato non salvato"}; }
      }
      // Il catalogo espone `tabella` (contatto/opportunità/ticket/task/ordine/
      // fattura): PRIMA veniva ignorata e si scriveva SEMPRE su
      // marketing_contacts. Whitelist → niente tabelle arbitrarie.
      const TABLE_MAP: Record<string, string> = {
        contacts: "marketing_contacts",
        opportunities: "marketing_opportunities",
        tickets: "tickets",
        tasks: "tasks",
        orders: "orders",
        invoices: "invoices",
      };
      const requested = String(ncfg.tabella ?? "contacts");
      const table = TABLE_MAP[requested];
      if (!table) return { success: false, error: `Tabella non supportata: ${requested}` };
      if (!(AUTOMATION_NATIVE_FIELDS[requested] ?? []).includes(field)) return {success:false,error:"Campo non aggiornabile con questa azione. Usa l’azione dedicata o un campo personalizzato."};
      if (["id", "company_id", "created_by"].includes(field)) return { success: false, error: "Questo campo non è modificabile da un’automazione" };
      const target = await resolveAutomationRecord(supabase, requested, entityId, companyId, queueItem);
      if (!target?.id) return { success: false, error: "Nessun record collegato trovato da aggiornare per questa azienda" };
      if(requested==="invoices"&&!["draft","bozza"].includes(String(target.status??target.stato??"")))return {success:false,error:"Una fattura già emessa non è modificabile da questa azione."};
      const { data: updatedRows, error: ufErr } = await supabase
        .from(table)
        .update({ [field]: rv(value) })
        .eq("id", target.id)
        .eq("company_id", companyId).select("id");
      if (ufErr) return { success: false, error: `update_field su ${table}: ${ufErr.message}` };
      if (!updatedRows?.length) return { success: false, error: "Nessun record trovato da aggiornare per questa azienda" };
      return { success: true, output: { action: "update_field", table, field, value } };
    }

    case "assign_user": {
      const strategia = ncfg.strategia || "specifico";
      let userId: string | null = null;

      if (strategia === "round_robin" || strategia === "meno_carico") {
        let candidates: string[] = Array.isArray(ncfg.agenti_ids)
          ? ncfg.agenti_ids.filter((x: any) => typeof x === "string" && x)
          : [];
        // retro-compat: se non è stata configurata la lista, usa l'agente singolo
        if (candidates.length === 0 && (ncfg.agente_id || ncfg.assign_to_user_id)) {
          candidates = [ncfg.agente_id || ncfg.assign_to_user_id];
        }
        if (candidates.length === 0) {
          return { success: false, error: "Nessun agente candidato per l'assegnazione (configura gli agenti tra cui distribuire)" };
        }
        if (candidates.length === 1) {
          userId = candidates[0];
        } else if (strategia === "round_robin") {
          // rotazione atomica per (flow_id, node_id)
          let idx = 0;
          const flowId = queueItem?.flow_id;
          const nodeId = queueItem?.current_node_id;
          if (flowId && nodeId) {
            const { data: rr } = await supabase.rpc("automation_assign_next", {
              p_flow_id: flowId, p_node_id: nodeId, p_n: candidates.length,
            });
            if (typeof rr === "number") idx = ((rr % candidates.length) + candidates.length) % candidates.length;
          }
          userId = candidates[idx];
        } else {
          // meno_carico: agente con meno opportunità aperte
          const { data: opps } = await supabase
            .from("marketing_opportunities")
            .select("assigned_to")
            .eq("company_id", companyId)
            .eq("status", "open")
            .in("assigned_to", candidates);
          const counts: Record<string, number> = {};
          for (const c of candidates) counts[c] = 0;
          for (const o of (opps ?? [])) {
            if (o.assigned_to && counts[o.assigned_to] != null) counts[o.assigned_to]++;
          }
          userId = candidates.reduce((best, c) => (counts[c] < counts[best] ? c : best), candidates[0]);
        }
      } else {
        userId = ncfg.assign_to_user_id || ncfg.agente_id || null;
      }

      if (!userId) return { success: false, error: "No assign_to_user_id configured" };
      const targetType = automationEntityType(ncfg.entity_type || "contact");
      const targetTable = ({ contact: "marketing_contacts", opportunity: "marketing_opportunities", ticket: "tickets", task: "tasks" } as Record<string, string>)[targetType];
      if (!targetTable) return { success: false, error: "Tipo di assegnazione non supportato" };
      const target = await resolveAutomationRecord(supabase, targetType, entityId, companyId, queueItem);
      if (!target) return { success: false, error: "Record da assegnare non trovato per questa azienda" };
      // Stessa storia di add_tag: l'esito della scrittura non veniva letto e il
      // nodo diceva "assegnato" comunque. E `assigned_to` era uno dei 13 campi
      // che il trigger fire_marketing_automation rifiutava (fix db87a5a5d):
      // ogni assegnazione automatica di un lead a un venditore falliva in
      // silenzio, e nel CRM il lead restava senza titolare.
      const { data: righeAss, error: assErr } = await supabase
        .from(targetTable)
        .update({ assigned_to: userId })
        .eq("id", target.id)
        .eq("company_id", companyId)
        .select("id");
      if (assErr) return { success: false, error: `Assegnazione non salvata: ${assErr.message}` };
      if (!righeAss || righeAss.length === 0) {
        return { success: false, error: "Assegnazione non salvata: contatto non trovato per questa azienda" };
      }
      return { success: true, output: { action: "assign_user", userId, strategia } };
    }

    case "create_opportunity": {
      // Variabili in nome/valore/fonte: PRIMA i campi contatto (resolveContactText
      // gestisce {{contatto.X}}/{{contact.X}} + campi personalizzati), POI il
      // payload del trigger (rv). L'ordine conta: rv() azzera i token che non
      // conosce, quindi se girasse per primo cancellerebbe {{contatto.full_name}}.
      const oppContact = await selectedCustomer();
      if (!oppContact?.id) return { success: false, error: "Contatto collegato non trovato per questa azienda" };
      const resolveOppText = async (s: unknown): Promise<string> => {
        if (s == null || s === "") return "";
        const withContact = await resolveContactText(supabase, String(s), oppContact, companyId, { queueItem, entityId, strict: true });
        return rv(withContact);
      };
      const name = nomeOpportunitaPulito(await resolveOppText(ncfg.opportunity_name));
      if (!name.trim()) return { success: false, error: "Nome dell’opportunità mancante o variabile non disponibile" };
      const rawValue = ncfg.opportunity_value == null || ncfg.opportunity_value === "" ? "0" : await resolveOppText(ncfg.opportunity_value);
      const value = Number(rawValue.replace(",", "."));
      if (rawValue.trim() === "" || !Number.isFinite(value) || value < 0) return { success: false, error: "Valore dell’opportunità non valido o variabile non disponibile" };
      const pipelineId = rv(ncfg.pipeline_id);
      const stageId = rv(ncfg.stage_id || ncfg.stage);
      if (!UUID_RE.test(String(pipelineId ?? ""))) return { success: false, error: "Seleziona una pipeline valida" };
      const { data: pipeline, error: pipelineError } = await supabase.from("marketing_pipelines")
        .select("id").eq("id", pipelineId).eq("company_id", companyId).maybeSingle();
      if (pipelineError) return { success: false, error: pipelineError.message };
      if (!pipeline) return { success: false, error: "Pipeline non trovata per questa azienda" };
      if (stageId) {
        const { data: stage, error: stageError } = await supabase.from("marketing_pipeline_stages")
          .select("id").eq("id", stageId).eq("company_id", companyId).eq("pipeline_id", pipelineId).maybeSingle();
        if (stageError) return { success: false, error: stageError.message };
        if (!stage) return { success: false, error: "Fase non trovata nella pipeline selezionata" };
      }

      const fonte = await resolveOppText(ncfg.fonte);
      if (queueItem?.flow_id) {
        const { data: settings, error: settingsError } = await supabase.from("automation_flows")
          .select("allow_multiple_opportunities").eq("id", queueItem.flow_id).eq("company_id", companyId).maybeSingle();
        if (settingsError) return { success: false, error: settingsError.message };
        if (!settings) return { success: false, error: "Impostazioni del flusso non disponibili" };
        if (settings.allow_multiple_opportunities === false) {
          const { data: open, error: openError } = await supabase.from("marketing_opportunities")
            .select("id, pipeline_id").eq("company_id", companyId).eq("contact_id", oppContact.id)
            .eq("status", "open").is("deleted_at", null).order("updated_at", { ascending: false }).limit(1).maybeSingle();
          if (openError) return { success: false, error: openError.message };
          if (open && open.pipeline_id !== pipelineId) return { success: true, output: {
            action: "create_opportunity", opportunity_id: open.id, skipped: true,
            reason: "Il contatto ha già un’opportunità aperta in un’altra pipeline; più opportunità non consentite",
          } };
        }
      }

      // ── CREA O AGGIORNA ──
      // Il contatto ha già un'opportunità aperta in questa pipeline (ha fatto
      // di nuovo richiesta): non se ne crea un'altra e quella aperta resta
      // dov'è, di chi la sta seguendo. Fino al 18/09/2026 tornava invece nella
      // fase del flusso e cambiava di mano a ogni nuova compilazione: in BeMade
      // i contatti classificati «Non risponde» si ritrovavano in «Da Chiamare».
      if (pipelineId && UUID_RE.test(String(oppContact.id))) {
        const { data: esistente, error: existingError } = await supabase
          .from("marketing_opportunities")
          .select("id, name, stage_id, assigned_to, call_center_id, tags")
          .eq("company_id", companyId)
          .eq("contact_id", oppContact.id)
          .eq("pipeline_id", pipelineId)
          .eq("status", "open")
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existingError) return { success: false, error: existingError.message };

        if (esistente) {
          const adesso = new Date().toISOString();
          // La scheda NON si muove e non cambia di mano: chi l'ha classificata
          // («Non risponde 3», «Standby», un appuntamento fissato) ha deciso, e
          // una nuova compilazione del modulo non ribalta quella decisione —
          // con i caroselli Meta la stessa persona compila più volte. Si segna
          // solo che è di nuovo viva: badge «Di nuovo», nota e avviso.
          // Il venditore e il call center del flusso entrano solo se la scheda
          // non è di nessuno (BeMade 18/09: prima se la palleggiavano).
          const patch: Record<string, unknown> = { last_activity_at: adesso, updated_at: adesso };
          if (!esistente.assigned_to && ncfg.assegnato_a) patch.assigned_to = ncfg.assegnato_a;
          if (!esistente.call_center_id && ncfg.call_center_id) patch.call_center_id = ncfg.call_center_id;
          if (leadArretrato) patch.tags = tagsUniti(esistente.tags, ["lead-recuperato"]);

          const { error: errAggiorna } = await supabase
            .from("marketing_opportunities")
            .update(patch)
            .eq("id", esistente.id)
            .eq("company_id", companyId);
          if (errAggiorna) return { success: false, error: errAggiorna.message };

          const idFasi = [esistente.stage_id, stageId].filter(Boolean);
          const idPersone = [patch.assigned_to, patch.call_center_id].filter(Boolean);
          const [fasiRes, personeRes, flussoRes] = await Promise.all([
            idFasi.length ? supabase.from("marketing_pipeline_stages").select("id, name").in("id", idFasi) : Promise.resolve({ data: [] }),
            idPersone.length ? supabase.from("profiles").select("id, first_name, last_name").in("id", idPersone) : Promise.resolve({ data: [] }),
            queueItem?.flow_id ? supabase.from("automation_flows").select("name").eq("id", queueItem.flow_id).maybeSingle() : Promise.resolve({ data: null }),
          ]);
          const nomeFase = (id: unknown): string | null =>
            ((fasiRes.data ?? []) as Array<{ id: string; name: string }>).find((f) => f.id === id)?.name ?? null;
          const nomePersona = (id: unknown): string | null => {
            const p = ((personeRes.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).find((x) => x.id === id);
            return p ? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || null : null;
          };
          const faseOra = nomeFase(esistente.stage_id);

          // Nota sulla scheda: chi apre l'opportunità capisce perché è tornata qui.
          await supabase.from("marketing_contact_notes").insert({
            company_id: companyId,
            contact_id: oppContact.id,
            opportunity_id: esistente.id,
            content: testoNotaAggiornamento({
              flusso: (flussoRes.data as { name?: string } | null)?.name ?? null,
              fasePrima: faseOra,
              faseFlusso: nomeFase(stageId),
              venditore: patch.assigned_to ? nomePersona(patch.assigned_to) : null,
              callCenter: patch.call_center_id ? nomePersona(patch.call_center_id) : null,
              arretrato: leadArretrato,
            }),
            created_by: null,
            automatica: true,
          });

          // Avviso a chi la segue adesso. Non per un lead recuperato dallo storico.
          if (!leadArretrato) {
            const destinatari = personeDaAvvisare([
              (patch.assigned_to as string | undefined) ?? esistente.assigned_to,
              (patch.call_center_id as string | undefined) ?? esistente.call_center_id,
            ]);
            if (destinatari.length > 0) {
              await supabase.from("notifications").insert(destinatari.map((uid) => ({
                company_id: companyId,
                user_id: uid,
                type: "lead_ripresentato",
                title: `${String(esistente.name || "Un cliente").slice(0, 80)} ha fatto di nuovo richiesta`,
                body: `La scheda resta dov'è, in «${faseOra ?? "prima fase"}»: decidi tu se richiamarlo.`,
                entity_type: "marketing_opportunity",
                entity_id: esistente.id,
                action_url: `/azienda/marketing/opportunita?pipeline=${pipelineId}&apri=${esistente.id}`,
              })));
            }
          }

          return {
            success: true,
            output: {
              action: "update_opportunity",
              opportunity_id: esistente.id,
              name: esistente.name,
              fase: faseOra,
              spostata: false,
              riassegnata: Boolean(patch.assigned_to || patch.call_center_id),
            },
          };
        }
      }

      const insertData: any = {
        name,
        value,
        contact_id: oppContact.id,
        company_id: companyId,
        status: "open",
      };
      if (pipelineId) insertData.pipeline_id = pipelineId;
      if (stageId) insertData.stage_id = stageId;
      if (ncfg.assegnato_a) insertData.assigned_to = ncfg.assegnato_a;
      if (ncfg.call_center_id) insertData.call_center_id = ncfg.call_center_id;
      if (fonte) insertData.source = fonte.slice(0, 100);

      // Lead recuperato dallo storico: si scrive sull'opportunità da quanto
      // aspetta, altrimenti in pipeline è indistinguibile da una richiesta di
      // oggi e il commerciale richiama come se fosse appena arrivata.
      if (leadArretrato) {
        const giorni = Number(queueItem?.context_json?.payload?.giorni_ritardo ?? 0);
        insertData.tags = ["lead-recuperato"];
        insertData.notes = giorni > 0
          ? `Richiesta compilata ${giorni} giorni fa e recuperata ora dallo storico di Facebook: non è un contatto di oggi.`
          : "Richiesta recuperata dallo storico di Facebook: non è un contatto di oggi.";
      }

      const { data: creata, error } = await supabase
        .from("marketing_opportunities")
        .insert(insertData)
        .select("id")
        .maybeSingle();
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "create_opportunity", name, opportunity_id: creata?.id ?? null } };
    }

    case "move_opportunity": {
      const stageId = rv(ncfg.target_stage_id || ncfg.stage_id || ncfg.stage);
      if (!UUID_RE.test(String(stageId ?? ""))) return { success: false, error: "Seleziona una fase valida" };
      if((await commercialDatabaseMode(supabase)).restricted){
        const explicit=ncfg.opportunita_id?rv(ncfg.opportunita_id):null;
        const recordId=explicit||(queueItem?.entity_type==="opportunity"?entityId:pPayload.opportunity_id);
        if(!UUID_RE.test(String(recordId??"")))return {success:false,error:"Seleziona un’opportunità esplicita per la transizione riservata"};
        const result=await commercialWorkflowTransition(supabase,{companyId,queueId:queueItem.id,action:"move",opportunityId:recordId,targetStageId:stageId});
        if(!result.context_json||typeof result.context_json!=="object"||Array.isArray(result.context_json))throw new Error("Contesto della transizione non disponibile");
        // enqueueNextNodes persists this in-memory context: keep the atomic SQL scope.
        queueItem.context_json=result.context_json;
        queueItem.commercial_pipeline_id=result.scope?.pipeline_id??null;
        queueItem.commercial_calendar_id=result.scope?.calendar_id??null;
        queueItem.commercial_opportunity_id=result.scope?.opportunity_id??null;
        return {success:true,output:{action:"move_opportunity",stageId,opportunity_ids:[result.opportunity_id]}};
      }
      const { data: fase, error: phaseError } = await supabase.from("marketing_pipeline_stages")
        .select("pipeline_id").eq("id", stageId).eq("company_id", companyId).maybeSingle();
      if (phaseError) throw phaseError;
      if (!fase?.pipeline_id) return { success: false, error: "Fase non trovata per questa azienda" };
      const explicit = ncfg.opportunita_id ? rv(ncfg.opportunita_id) : null;
      if (ncfg.opportunita_id && !UUID_RE.test(String(explicit ?? ""))) return { success: false, error: "L’opportunità configurata non contiene un ID valido" };
      const recordId = explicit || (queueItem?.entity_type === "opportunity" ? entityId : pPayload.opportunity_id);
      let moveQ = supabase.from("marketing_opportunities")
        .update({ pipeline_id: fase.pipeline_id, stage_id: stageId, stage_changed_at: new Date().toISOString() })
        .eq("company_id", companyId).is("deleted_at", null);
      if (recordId) moveQ = moveQ.eq("id", recordId);
      else {
        const contact = await resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem);
        if (!contact?.id) return { success: false, error: "Contatto collegato non trovato" };
        moveQ = moveQ.eq("contact_id", contact.id).eq("status", "open").eq("pipeline_id", fase.pipeline_id);
      }
      const { data: movedRows, error: moveErr } = await moveQ.select("id");
      if (moveErr) return { success: false, error: moveErr.message };
      if (!movedRows?.length) return { success: false, error: "Nessuna opportunità trovata nella pipeline selezionata" };
      return { success: true, output: { action: "move_opportunity", stageId, opportunity_ids: movedRows.map((r: any) => r.id) } };
    }
    case "create_task": {
      // rv(): risolve i {{placeholder}} dal payload (prima titolo/note
      // uscivano letterali sui trigger operativi, es. {{costo.descrizione}}).
      // task_due_days (builder: scadenza_giorni) → due_date; prima era ignorato.
      const hasDueDays = ncfg.task_due_days != null && String(ncfg.task_due_days).trim() !== "";
      const dueDays = Number(ncfg.task_due_days);
      if (hasDueDays && (!Number.isInteger(dueDays) || dueDays < 0)) {
        return { success: false, error: "La scadenza deve essere un numero intero di giorni, maggiore o uguale a zero" };
      }
      // en-CA = YYYY-MM-DD; timezone esplicita: le edge fn girano in UTC ma la
      // scadenza deve cadere sul giorno ITALIANO (convenzione anti UTC-drift).
      const dueDate = hasDueDays
        ? new Date(Date.now() + dueDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" })
        : null;
      if (queueItem?._operations_verify) await queueItem._operations_verify();
      const { error } = await supabase.from("tasks").insert({
        company_id: companyId,
        title: rv(ncfg.task_title || "Attività automatica"),
        notes: rv(ncfg.task_notes || null),
        priority: ncfg.task_priority || "normale",
        category: ncfg.task_category || "generale",
        assigned_to: await resolveTaskAssignee(supabase, ncfg.task_assigned_to, entityId, companyId, queueItem?.flow_id),
        due_date: dueDate,
        status: "da_fare",
        // Collega il task a CIÒ CHE HA FATTO PARTIRE IL FLUSSO: prima il task
        // nasceva "orfano" e non compariva da nessuna parte, e un flusso
        // partito da un'opportunità o da una commessa non lasciava traccia
        // nella scheda. Guard UUID: le entity dei trigger cron sono stringhe
        // sintetiche ("cron:..."). Il contatto dell'opportunità lo aggiunge il
        // database (trigger trg_attivita_contatto_dell_opportunita).
        ...collegamentiDelFlusso(queueItem?.entity_type, entityId),
        created_by: queueItem?._operations_actor_id || "00000000-0000-0000-0000-000000000000",
      });
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "create_task", title: ncfg.task_title } };
    }

    case "update_task": {
      // Aggiorna il task GIUSTO: se l'entità del flusso È un task (trigger
      // task_creato/task_scaduto) usa direttamente quell'id; altrimenti il
      // task più recente COLLEGATO al contatto. Prima prendeva il task più
      // recente di TUTTA l'azienda, ignorando l'entità del flusso.
      let taskId: string | null = ncfg.task_id ? rv(String(ncfg.task_id)) : null;
      if (ncfg.task_id && !taskId) return { success: false, error: "La variabile del task non contiene un ID valido" };
      if (taskId) {
        if (!UUID_RE.test(taskId)) return { success: false, error: "ID attività non valido" };
      } else if (queueItem?.entity_type === "task") {
        taskId = entityId;
      } else {
        const { data: existingTask } = await supabase
          .from("tasks")
          .select("id")
          .eq("company_id", companyId)
          .eq("contact_id", entityId)
          .not("status", "in", "(completata,completato,completed,done,fatto,annullata)")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        taskId = existingTask?.id ?? null;
      }

      if (!taskId) return { success: false, error: "Nessuna attività trovata da aggiornare per questa entità" };

      const updateData: Record<string, any> = {};
      if (ncfg.task_title) updateData.title = rv(ncfg.task_title);
      if (ncfg.task_notes) updateData.notes = rv(ncfg.task_notes);
      if (ncfg.task_priority) updateData.priority = ncfg.task_priority;
      if (ncfg.task_assigned_to) {
        const resolvedAssignee = await resolveTaskAssignee(supabase, ncfg.task_assigned_to, entityId, companyId, queueItem?.flow_id);
        if (resolvedAssignee) updateData.assigned_to = resolvedAssignee;
      }
      if (ncfg.task_status) {
        const chiusura = await chiusuraAttivita(supabase, companyId, taskId, String(ncfg.task_status));
        if (chiusura.errore) return { success: false, error: chiusura.errore };
        updateData.status = ncfg.task_status;
        updateData.completed_at = chiusura.completed_at;
      }
      if (ncfg.task_due_days != null && String(ncfg.task_due_days).trim() !== "") {
        // Giorno ITALIANO, non UTC (convenzione anti UTC-drift, come create_task).
        const days = Number(ncfg.task_due_days);
        if (!Number.isInteger(days) || days < 0) return { success: false, error: "La scadenza deve essere un numero intero di giorni, maggiore o uguale a zero" };
        updateData.due_date = new Date(Date.now() + days * 86_400_000)
          .toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
      }

      if (!Object.keys(updateData).length) return { success: false, error: "Scegli almeno un campo dell’attività da aggiornare" };
      const { data: updatedTasks, error } = await supabase.from("tasks").update(updateData).eq("id", taskId).eq("company_id", companyId).select("id");
      if (error) return { success: false, error: error.message };
      if (!updatedTasks?.length) return { success: false, error: "Attività non trovata per questa azienda" };
      return { success: true, output: { action: "update_task", task_id: taskId, updated: Object.keys(updateData) } };
    }

    case "internal_notification": {
      // "Notifica interna" (stile GHL): avvisa il TEAM (non il contatto) via
      // email / notifica in-app / SMS, con messaggio personalizzabile con le
      // variabili del contatto che ha attivato il flusso.
      const tipo = String(ncfg.tipo || "email");
      const scaduta = sourceType === "invoice" && pPayload.giorni_scaduta != null && !isPlatformCtx;
      let dettaglio = "";
      if (scaduta) {
        const {data: fattura,error} = await supabase.from("invoices")
          .select("id,invoice_number,status,document_type,due_date,total,paid_amount,client_company_name,client_email")
          .eq("company_id",companyId).eq("id",entityId).is("deleted_at",null).maybeSingle();
        if (error) return {success:false,error:"Verifica fattura non disponibile"};
        const oggi = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());
        const [rate, note] = await Promise.all([
          supabase.from("scadenze_saldi_operativi").select("amount,paid_amount,status,due_date,piano_nc_da_verificare")
            .eq("company_id",companyId).eq("invoice_id",entityId).eq("direction","entrata").eq("is_previsionale",false),
          supabase.from("invoices").select("total").eq("company_id",companyId).eq("credited_invoice_id",entityId)
            .in("document_type",["credit_note","nota_credito","TD04","TD08"]).is("deleted_at",null)
            .not("status","in","(draft,bozza,cancelled,canceled,annullata,rejected)")
        ]);
        if (rate.error || note.error) return {success:false,error:"Impossibile verificare rate e note di credito"};
        const avviso = fattura && avvisoScadenza(fattura,oggi,rate.data??[],(note.data??[]).map((n:{total:number})=>n.total));
        if (!avviso) return {success:true,output:{skipped:"fattura non più scaduta o non disponibile"}};
        pPayload["contatto.full_name"] = avviso.cliente;
        pPayload["contatto.email"] = avviso.email;
        pPayload["contatto.phone"] = "";
        dettaglio = avviso.riepilogo;
      }
      const { data: notifContact } = scaduta ? {data:null} : await supabase
        .from("marketing_contacts")
        .select("*")
        .eq("id", entityId)
        .eq("company_id", companyId)
        .maybeSingle();
      const resolveNotifText = async (s: unknown): Promise<string> => {
        if (typeof s !== "string" || s === "") return "";
        const withContact = notifContact ? await resolveContactText(supabase, s, notifContact, companyId) : s;
        // «Ciao {{contatto.first_name}},» col nome vuoto: niente «Ciao ,».
        return senzaSpazioPrimaDellaVirgola(rv(withContact));
      };
      const testoNotifica = (await resolveNotifText(ncfg.messaggio || ncfg.testo)).trim();
      const messaggio = dettaglio ? [dettaglio, testoNotifica.split("\n").filter(r=>!/^\s*(Telefono|Email):\s*$/i.test(r)).join("\n").trim()].filter(Boolean).join("\n\n") : testoNotifica;
      if (!messaggio) return { success: false, error: "Nessun messaggio configurato" };
      // Oggetto di ripiego: "Notifica automazione" non dice ne' cosa e' successo
      // ne' a chi, e in casella e' indistinguibile da qualsiasi altra. Col nome
      // del contatto si capisce al volo se aprirla adesso.
      const nomeContattoNotifica = [notifContact?.first_name, notifContact?.last_name]
        .filter((x) => typeof x === "string" && x.trim() !== "")
        .map((x) => String(x).trim())
        .join(" ")
        .trim();
      const oggetto = (await resolveNotifText(ncfg.oggetto)).trim()
        || (nomeContattoNotifica
          ? `Avviso su ${nomeContattoNotifica}`
          : "Avviso da un'automazione");

      let teamUserIds: string[] = (Array.isArray(ncfg.destinatari_utenti) ? ncfg.destinatari_utenti : [])
        .filter((x: unknown): x is string => typeof x === "string" && x.trim() !== "");
      teamUserIds = (await Promise.all(teamUserIds.map(async id => await commercialRecipientAllowed(supabase,companyId,queueItem.id,id) ? id : null))).filter((id): id is string => !!id);
      // Arbitrary external addresses cannot prove resource access.
      if (queueItem.context_json?._commercial_scope && String(ncfg.destinatari_extra ?? "").trim()) return {success:false,error:"Le notifiche riservate richiedono destinatari aziendali autorizzati"};
      const extras: string[] = String(ncfg.destinatari_extra ?? "")
        .split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

      if (tipo === "app") {
        if (teamUserIds.length === 0) return { success: false, error: "Seleziona almeno un utente del team" };
        const { error: inErr } = await supabase.from("lifecycle_notifications").insert({
          company_id: companyId,
          notification_type: "automation",
          notification_date: null,
          title: oggetto,
          message: messaggio,
          metadata: { _commercial_scope:queueItem?.context_json?._commercial_scope, entity_id: entityId, automation: true, recipient_type: "specific_users", user_ids: teamUserIds },
        });
        if (inErr) return { success: false, error: inErr.message };
        return { success: true, output: { action: "internal_notification", tipo, recipients: teamUserIds.length } };
      }

      // Recapiti (email/telefono) degli utenti del team selezionati
      let teamProfiles: Array<{ id: string; email: string | null; phone: string | null }> = [];
      if (teamUserIds.length > 0) {
        const { data } = await supabase
          .from("profiles")
          .select("id, email, phone")
          .in("id", teamUserIds)
          .eq("company_id", companyId);
        teamProfiles = data ?? [];
      }

      if (tipo === "email") {
        if((await commercialDatabaseMode(supabase)).restricted)return {success:false,error:"Le notifiche email esterne richiedono un canale commerciale compatibile"};
        const recipients = [...new Set([
          ...extras.filter((e) => e.includes("@")),
          ...teamProfiles.map((p) => p.email).filter((e): e is string => !!e),
        ])];
        if (recipients.length === 0) return { success: false, error: "Nessun destinatario email configurato" };
        const escapeNotif = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

        // Dati azienda per intestazione + footer con indirizzo fisico reale:
        // un indirizzo postale nel footer è un requisito di deliverability
        // (linee guida Gmail bulk / CAN-SPAM) e riduce la probabilità spam.
        const { data: companyRow } = await supabase
          .from("companies")
          .select("name, business_name, legal_address, operational_address")
          .eq("id", companyId)
          .maybeSingle();
        const nomeAzienda = (companyRow?.business_name || companyRow?.name || "La tua azienda").trim();
        const mittenteNome = escapeNotif(nomeAzienda);
        // "…di Best Infissi S.r.l.." — il punto della ragione sociale e quello
        // della frase si sommavano. Togliamo il nostro se c'e' gia' il loro.
        const mittenteNomeFrase = mittenteNome.replace(/\.$/, "");
        const indirizzoAzienda = escapeNotif(companyRow?.legal_address || companyRow?.operational_address || "");
        // Il pulsante porta alla scheda di CHI ha fatto scattare il flusso, non
        // a una lista: chi apre la mail dal telefono deve trovarsi davanti la
        // persona da chiamare, non doverla cercare.
        const linkScheda = notifContact?.id
          ? `https://app.ediliziaincloud.com/azienda/marketing/contatti/${notifContact.id}`
          : "https://app.ediliziaincloud.com/azienda/attivita";
        const testoPulsante = notifContact?.id ? "Apri la scheda del contatto" : "Apri in Edilizia in Cloud";
        // Anteprima in casella: senza, i client mostrano le prime parole del
        // corpo o il nome dell'azienda, che non dicono nulla di utile.
        const preheader = escapeNotif(
          (messaggio.split("\n").find((l) => l.trim() !== "") ?? "").trim().slice(0, 140),
        );
        const bodyLines = messaggio
          .split("\n")
          .map((l) => `<p style="margin:0 0 10px;line-height:1.55;color:#1f2937">${conLinkCliccabili(escapeNotif(l)) || "&nbsp;"}</p>`)
          .join("");
        const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="it"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="color-scheme" content="light"/></head>
<body style="margin:0;padding:0;background:#f4f5f7;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;height:0;width:0;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0;"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb;">
      <tr><td style="padding:20px 28px;border-bottom:1px solid #eef0f2;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#111827;">${mittenteNome}</td></tr>
      <tr><td style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif;font-size:15px;">${bodyLines}</td></tr>
      <tr><td style="padding:8px 28px 28px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#111827" style="border-radius:8px;">
          <a href="${linkScheda}" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${testoPulsante}</a>
        </td></tr></table>
      </td></tr>
      <tr><td style="padding:16px 28px 22px;border-top:1px solid #eef0f2;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#8a94a3;">
        Notifica automatica del flusso di lavoro di ${mittenteNomeFrase}.${indirizzoAzienda ? `<br/>${indirizzoAzienda}` : ""}<br/>
        Inviata tramite Edilizia in Cloud.
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
        // Sempre da Elastic Email (decisione 16/07 per le aziende, 23/12/2026
        // anche per i nostri avvisi: da Resend escono solo le email di accesso,
        // vedi _shared/canaleEmail.ts). Mittente risolto PER AZIENDA (dominio
        // custom se verificato, altrimenti fallback mkt.*); scalano i crediti
        // email dell'azienda come ogni invio marketing.
        // Niente pixel/unsubscribe: i destinatari sono il team, non i lead.
        // Le automazioni NOSTRE non usano il dominio custom della piattaforma:
        // da mkt.ediliziaincloud.com (no-reply, nessun MX) gli avvisi finivano in
        // spam su Gmail (22/09/2026). Escono dal mittente condiviso, lo stesso
        // dell'email del mattino.
        const avvisoDiPiattaforma = companyId === OPENWA_PLATFORM_COMPANY_ID;
        try {
          const provider = await loadProviderSettings("marketing");
          if (!provider.apiKey) {
            return { success: false, error: "Provider email marketing non configurato" };
          }
          const notifSender = avvisoDiPiattaforma
            ? null
            : await resolveSender(companyId, "marketing", supabase).catch(() => null);
          // Il mittente condiviso del marketing è quello di riserva verificato su
          // Elastic (mkt.eic-mail.com). provider.fromDefault è noreply@ediliziaincloud.it,
          // che Elastic rifiuta: il secondo tentativo falliva sempre e gli avvisi delle
          // aziende finivano su Resend (135 in trenta giorni, visto il 22/12/2026).
          const mittenteCondiviso =
            (await resolveSender(null, "marketing", supabase, { senzaSuffisso: true }).catch(() => null))?.from
              ?? provider.fromDefault;

          let deductedNotifCost = 0;
          try {
            const { data: priceSetting } = await supabase
              .from("platform_settings")
              .select("value")
              .eq("key", "credits_email_price_per_email")
              .maybeSingle();
            const costPerEmail = parseFloat(priceSetting?.value || "0.003");
            const totalCost = costPerEmail * recipients.length;
            await deductEmailCredits(companyId, totalCost, {
              description: `Notifica automazione: ${oggetto}`,
              metadata: { entity_id: entityId, automation: true, internal_notification: true, recipients: recipients.length },
            });
            deductedNotifCost = totalCost;
          } catch (creditErr) {
            // Non blocca: la notifica al team è più importante del contatore.
            console.warn(
              `[internal_notification] deduzione crediti fallita per ${companyId}:`,
              creditErr instanceof Error ? creditErr.message : creditErr,
            );
          }

          // Catena di ripiego sul MITTENTE. Una notifica interna persa non si
          // recupera: il team non sa nemmeno che c'era un lead. Prima di
          // arrendersi si riprova con mittenti via via meno "belli" ma piu'
          // probabili.
          //
          // Serve perche' un dominio custom puo' risultare verificato da noi
          // (SPF/DKIM a posto in company_email_domains) ed essere comunque
          // rifiutato dal provider — visto in prod: Elastic Email rispondeva
          // 'From email address: "no-reply@mkt.ediliziaincloud.com" not
          // allowed.' e 18 notifiche lead di fila sono sparite senza che
          // nessuno se ne accorgesse per un mese.
          //
          //   1. mittente dell'azienda (dominio custom)   → il caso normale
          //   2. mittente marketing condiviso              → stesso provider e stessi crediti
          //
          // Un terzo gradino su Resend non c'è più (23/12/2026, deciso dal
          // titolare): se Elastic non consegna l'email resta «failed» nel
          // registro, con la risposta del provider, e la vede il controllo salute.
          //
          // Chi riceve deve leggere PRIMA il nome dell'azienda, sempre — anche
          // quando ripieghiamo su un indirizzo condiviso di piattaforma. Cambia
          // solo il nome visualizzato: l'indirizzo resta uno da cui siamo
          // autorizzati a spedire, ed e' esattamente il senso del "via".
          // Senza questo, ogni ripiego arrivava firmato "Edilizia in Cloud" e
          // il destinatario non capiva di quale azienda fosse il lead.
          const conNomeAzienda = (mittente: string): string => {
            const indirizzo = (mittente.match(/<([^>]+)>/)?.[1] ?? mittente).trim();
            const nome = nomeAzienda.replace(/["\\<>,]/g, " ").replace(/\s+/g, " ").trim();
            if (!nome || !indirizzo.includes("@")) return mittente;
            return `"${nome} via Edilizia in Cloud" <${indirizzo}>`;
          };

          let r = await sendViaProviderWithFailover("marketing", provider, {
            // «Azienda via Edilizia in Cloud» serve a chi riceve il lead di un
            // cliente; per i nostri avvisi diventerebbe «Edilizia in Cloud via
            // Edilizia in Cloud», quindi si usa il mittente di piattaforma.
            from: notifSender?.from ?? (avvisoDiPiattaforma ? mittenteCondiviso : conNomeAzienda(mittenteCondiviso)),
            replyTo: notifSender?.replyTo,
            to: recipients,
            subject: oggetto,
            html,
          }, {
            domain: notifSender?.domain ?? provider.domain ?? undefined,
            stream: "marketing",
            beforeAttempt:()=>assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence),
            disableNativeTracking: true,
            // Notifica operativa interna: classe transactional su Elastic Email
            // (niente footer unsubscribe bulk, consegna in inbox migliore),
            // pur restando sul provider/crediti marketing dell'azienda.
            elasticTransactionalClass: true,
          });
          let ripiego: string | null = null;
          // Perché il mittente dell'azienda è stato rifiutato, con le parole del
          // provider: resta accanto all'email uscita dal mittente condiviso.
          const rifiuto = (esito: unknown): string =>
            JSON.stringify((esito as any)?.body ?? (esito as any)?.error ?? "").slice(0, 300);
          const motivoRipiego: string | null = r.ok ? null : rifiuto(r);

          // 2. Il mittente dell'azienda e' stato rifiutato: riprova col condiviso.
          if (!r.ok && notifSender?.from && notifSender.from !== mittenteCondiviso) {
            console.warn(
              `[internal_notification] mittente azienda rifiutato (${notifSender.from}), riprovo col condiviso:`,
              JSON.stringify((r as any).body ?? (r as any).error ?? ""),
            );
            r = await sendViaProviderWithFailover("marketing", provider, {
              from: conNomeAzienda(mittenteCondiviso),
              to: recipients,
              subject: oggetto,
              html,
            }, {
              domain: provider.domain ?? undefined,
              stream: "marketing",
              beforeAttempt:()=>assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence),
            disableNativeTracking: true,
              elasticTransactionalClass: true,
            });
            if (r.ok) ripiego = "mittente_condiviso";
          }

          await logEmailDelivery(supabase, {
            company_id: companyId,
            recipient: recipients.join(", "),
            subject: oggetto,
            template_name: "automation_internal_notification",
            status: r.ok ? "sent" : "failed",
            provider: r.providerUsed ?? provider.provider,
            stream: avvisoDiPiattaforma ? "transactional" : "marketing",
            from_email: soloIndirizzo(ripiego === "mittente_condiviso" ? mittenteCondiviso : notifSender?.from ?? mittenteCondiviso),
            provider_id: r.providerMessageId ?? null,
            error_message: r.ok ? undefined : JSON.stringify(r.body),
            cost_eur: 0,
            charged_eur: deductedNotifCost,
            metadata: {
              entity_id: entityId, automation: true, internal_notification: true,
              ...(ripiego ? { ripiego, ...(motivoRipiego ? { ripiego_motivo: motivoRipiego } : {}) } : {}),
            },
          });

          if (!r.ok) {
            if (deductedNotifCost > 0) {
              await addEmailCredits(companyId, deductedNotifCost, "refund", {
                description: `Rimborso notifica automazione fallita: ${oggetto}`,
                metadata: { entity_id: entityId, automation: true, internal_notification: true },
                adminClient: supabase,
              }).catch((refundErr) => {
                console.error("[internal_notification] rimborso crediti fallito:", refundErr);
              });
            }
            return { success: false, error: `Invio email fallito: ${(r as any).error ?? (r as any).status ?? "provider"}` };
          }
        } catch (e) {
          return { success: false, error: e instanceof Error ? e.message : String(e) };
        }
        return { success: true, output: { action: "internal_notification", tipo, recipients: recipients.length } };
      }

      if (tipo === "sms") {
        if((await commercialDatabaseMode(supabase)).restricted)return {success:false,error:"Le notifiche SMS esterne richiedono un canale commerciale compatibile"};
        const numbers = [...new Set([
          ...extras.filter((e) => !e.includes("@")),
          ...teamProfiles.map((p) => p.phone).filter((t): t is string => !!t),
        ])];
        if (numbers.length === 0) return { success: false, error: "Nessun numero destinatario configurato" };
        const supabaseUrl2 = Deno.env.get("SUPABASE_URL")!;
        const cronKey2 = Deno.env.get("INTERNAL_CRON_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        let sent = 0;
        const errors: string[] = [];
        for (const to of numbers) {
          try {
            await assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence);
            const smsRes = await fetch(`${supabaseUrl2}/functions/v1/telnyx-proxy`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-cron-secret": cronKey2 },
              body: JSON.stringify({ action: "send_sms", company_id: companyId, payload: { to, body: messaggio, contact_id: null } }),
            });
            const smsResult = await smsRes.json();
            if (!smsRes.ok || smsResult?.error) errors.push(`${to}: ${smsResult?.error || smsRes.status}`);
            else sent++;
          } catch (e) {
            errors.push(`${to}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        if (sent === 0) return { success: false, error: errors.join("; ").slice(0, 400) || "Invio SMS fallito" };
        return { success: true, output: { action: "internal_notification", tipo, recipients: sent, errors: errors.length ? errors : undefined } };
      }

      return { success: false, error: `Tipo notifica non supportato: ${tipo}` };
    }

    case "send_notification": {
      // Insert real notification into lifecycle_notifications.
      // rv(): risolve i {{placeholder}} dal payload del trigger (prima il
      // titolo usciva letterale, es. "Costo anomalo: €{{costo.importo}}").
      const title = rv(ncfg.notification_title || "Notifica automazione");
      const message = rv(ncfg.notification_message || "");
      const recipient = ncfg.notification_recipient || "assigned";

      // Determine which company users should receive the notification
      let targetUserIds: string[] = [];
      if (recipient === "assigned") {
        const { data: contact } = await supabase
          .from("marketing_contacts")
          .select("assigned_to")
          .eq("id", entityId)
          .eq("company_id", companyId)
          .maybeSingle();
        if (contact?.assigned_to) targetUserIds = [contact.assigned_to];
      } else if (recipient === "all_admins") {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id")
          .eq("company_id", companyId);
        if (profiles) {
          const { data: adminRoles } = await supabase
            .from("user_roles")
            .select("user_id")
            .eq("role", "company_admin")
            .in("user_id", profiles.map((p: any) => p.id));
          if (adminRoles) targetUserIds = adminRoles.map((r: any) => r.user_id);
        }
      } else {
        // Specific user ID
        targetUserIds = [recipient];
      }

      targetUserIds = (await Promise.all(targetUserIds.map(async id => await commercialRecipientAllowed(supabase,companyId,queueItem.id,id) ? id : null))).filter((id): id is string => !!id);
      if (!targetUserIds.length) return {success:true,output:{action:"send_notification",recipients:0}};
      // Insert notification. notification_date=NULL: l'indice unico
      // (company, type, date) serve ai digest lifecycle 1/giorno — con la
      // data di default la SECONDA notifica di automazione del giorno
      // collideva (duplicate key) e il nodo andava in retry-loop. I NULL
      // sono distinti nell'indice → nessun limite (migration 20271128000000).
      const { error: notifErr } = await supabase.from("lifecycle_notifications").insert({
        company_id: companyId,
        notification_type: "automation",
        notification_date: null,
        title,
        message,
        // user_ids nel metadata: lifecycle_notifications non ha una colonna
        // destinatario — senza questi id la scelta assegnatario/admin/specifico
        // era puramente cosmetica (notifica sempre company-wide).
        metadata: { _commercial_scope:queueItem?.context_json?._commercial_scope, entity_id: entityId, automation: true, recipient_type: ncfg.notification_recipient, user_ids: targetUserIds },
      });
      if (notifErr) return { success: false, error: notifErr.message };
      return { success: true, output: { action: "send_notification", title, recipients: targetUserIds.length } };
    }

    case "update_contact_score": {
      const mode = ncfg.score_mode || "add";
      const value = Number(ncfg.score_value ?? 0);
      if (!Number.isFinite(value) || !["set", "add", "subtract"].includes(mode)) return { success: false, error: "Punteggio o operazione non validi" };
      const { data: contact, error: readError } = await supabase.from("marketing_contacts").select("score")
        .eq("id", entityId).eq("company_id", companyId).maybeSingle();
      if (readError || !contact) return { success: false, error: readError?.message || "Contatto non trovato" };
      const score = mode === "set" ? value : mode === "subtract" ? Math.max(0, Number(contact.score || 0) - value) : Number(contact.score || 0) + value;
      const { data: rows, error } = await supabase.from("marketing_contacts").update({ score })
        .eq("id", entityId).eq("company_id", companyId).select("id");
      if (error || !rows?.length) return { success: false, error: error?.message || "Punteggio non aggiornato" };
      return { success: true, output: { action: "update_contact_score", mode, value, score } };
    }

    case "send_whatsapp": {
      return await executeSendWhatsApp(supabase, ncfg, entityId, companyId, queueItem);
    }

    case "send_company_whatsapp_locale": {
      if(isPlatformCtx)return {success:false,error:"Azione riservata alle aziende"};
      if(!queueItem?.id||!queueItem?.flow_id)return {success:false,error:"Sorgente automazione non disponibile"};
      const {data:flow,error:flowError}=await supabase.from("automation_flows").select("created_by,status,deleted_at").eq("id",queueItem.flow_id).eq("company_id",companyId).maybeSingle();
      if(flowError||!flow?.created_by||flow.status!=="published"||flow.deleted_at)return {success:false,error:"Automazione aziendale non pubblicata o autore non disponibile"};
      const contact=await resolveAutomationRecord(supabase,"contact",entityId,companyId,queueItem);
      if(!contact?.id)return {success:false,error:"Contatto non disponibile nell’azienda"};
      const text=testoInCoda??senzaSpazioPrimaDellaVirgola(await resolveContactText(supabase,ncfg.whatsapp_text||ncfg.messaggio||"",contact,companyId,{queueItem,entityId}));
      try {
        const job=await enqueueCompanyOpenWa(supabase,{
          companyId,sessionId:String(ncfg.sessione_locale||""),contactId:contact.id,actorId:flow.created_by,text,mediaId:ncfg.allegato_locale?.id??null,
          sourceKey:`automation:${queueItem.id}:${queueItem.current_node_id??"send"}`,
          purpose:ncfg.finalita==="transactional"?"transactional":"marketing",
          windowStart:ncfg.finestra_inizio||"08:00",windowEnd:ncfg.finestra_fine||"20:00",timezone:"Europe/Rome",
          flowId:queueItem.flow_id,enrollmentId:queueItem.enrollment_id??null,sourceQueueId:queueItem.id,commercialRenderFence:queueItem._commercial_render_fence,
        });
        const output={action:"send_company_whatsapp_locale",provider:"openwa",session_id:ncfg.sessione_locale,job_id:job.id,status:job.status};
        if(job.status==="sent") {
          const sent=await supabase.from("company_openwa_messages").select("id,created_at").eq("company_id",companyId).eq("request_id",job.id).eq("session_id",String(ncfg.sessione_locale)).eq("direction","outbound").maybeSingle();
          if(sent.error||!sent.data?.id||!sent.data.created_at)return {success:false,error:"Conferma temporale dell’invio Locale non disponibile"};
          return {success:true,output:{...output,sent_at:sent.data.created_at,message_row_id:sent.data.id}};
        }
        // I primi dieci controlli ogni minuto, poi ogni mezz'ora: chi compila il
        // modulo di sera aspetta la fascia del mattino, e a un minuto l'uno i 48
        // rinvii finivano in meno di un'ora chiudendo il flusso in errore.
        if(["queued","paused","processing"].includes(job.status))return {success:false,defer:true,deferMinutes:Number(queueItem.context_json?._defer_count??0)<10?1:30,output,error:"Invio WhatsApp Locale in coda: attendo l’esito prima del passo successivo"};
        return {success:false,manualReviewRequired:job.status==="unknown",output,error:job.status==="unknown"?"Esito WhatsApp Locale incerto: verifica manuale richiesta":"Invio WhatsApp Locale annullato o fallito"};
      } catch(e){return {success:false,error:(e as Error).message||"Accodamento WhatsApp Locale non riuscito"};}
    }

    case "send_whatsapp_locale": {
      return await executeSendWhatsAppLocale(supabase, ncfg, entityId, companyId, queueItem);
    }

    case "send_email": {
      return await executeSendEmail(supabase, ncfg, entityId, companyId, queueItem);
    }

    case "send_sms": {
      // Get contact (telefono + dati per la personalizzazione)
      const smsContact = await resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem);

      // Numero esplicito dal builder (campo "numero"): prima era IGNORATO e
      // si inviava sempre al telefono del contatto.
      const smsOverrideTo = typeof ncfg.sms_to === "string" && ncfg.sms_to.trim() !== "" && !ncfg.sms_to.includes("{{")
        ? ncfg.sms_to.trim()
        : null;
      if (!smsOverrideTo && !smsContact?.phone) {
        return { success: false, error: "Contatto senza numero di telefono" };
      }
      // Consenso: l'opt-out vale quando si scrive AL CONTATTO.
      if (!smsOverrideTo && (smsContact.optout_sms || smsContact.opt_out)) {
        return { success: false, error: "Contact has opted out of SMS" };
      }

      // Personalizza il testo SMS (prima era inviato grezzo, con i {{...}} letterali).
      const smsBody = await resolveContactText(
        supabase,
        ncfg.sms_body || ncfg.message || "Messaggio automatico",
        smsContact,
        companyId,
        { queueItem, entityId, strict: true },
      );
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const cronKey = Deno.env.get("INTERNAL_CRON_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

      try {
        const smsRes = await fetch(`${supabaseUrl}/functions/v1/telnyx-proxy`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-cron-secret": cronKey,
          },
          body: JSON.stringify({
            action: "send_sms",
            commercialQueueId:queueItem.id,commercialRenderFence:queueItem._commercial_render_fence,
            company_id: companyId,
            payload: {
              to: smsOverrideTo ?? smsContact.phone,
              body: smsBody,
              contact_id: smsOverrideTo ? null : smsContact.id,
            },
          }),
        });
        const smsResult = await smsRes.json();
        if(smsResult?.commercial_delivery_unknown===true)return {success:false,manualReviewRequired:true,output:{action:"send_sms",held:true,requires_review:true},error:"Consegna SMS non confermata: verifica il messaggio esistente prima di riprovare"};
        if (!smsRes.ok || smsResult?.error) {
          return { success: false, error: smsResult?.error || `HTTP ${smsRes.status}` };
        }
        return { success: true, output: { action: "send_sms", message_id: smsResult?.message_id } };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }

    case "send_ai_message": {
      try {
        const aiContact = await resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem);

        if (!aiContact) return { success: false, error: "Contatto non trovato" };

        let agentPrompt = "";
        if (ncfg.agent_id) {
          const agentId = rv(String(ncfg.agent_id));
          if (!UUID_RE.test(agentId)) return { success: false, error: "ID dell’agente AI non valido" };
          // Prima la tabella vecchia, poi `ai_agents_v2`: gli agenti creati
          // dalla pagina Agenti AI stanno solo lì, e fino al 10/11/2026 qui si
          // guardava soltanto `ai_agents` — vuota su tutta la piattaforma.
          // Il Bagno Group aveva messo in «DVS 4 · Bot AI su WhatsApp» l'id di
          // «Giusy — WhatsApp DVS»: tre esecuzioni, tre «Agente AI non trovato
          // per questa azienda» il 30/10/2026, e il nodo è stato tolto.
          const { data: agenteVecchio, error: agentError } = await supabase.from("ai_agents")
            .select("id, system_prompt").eq("id", agentId).eq("company_id", companyId).maybeSingle();
          if (agentError) return { success: false, error: agentError.message };
          let agent = agenteVecchio;
          if (!agent) {
            const { data: agenteV2, error: erroreV2 } = await supabase.from("ai_agents_v2")
              .select("id, system_prompt").eq("id", agentId).eq("company_id", companyId).maybeSingle();
            if (erroreV2) return { success: false, error: erroreV2.message };
            agent = agenteV2;
          }
          if (!agent) return { success: false, error: "Agente AI non trovato per questa azienda" };
          agentPrompt = String(agent.system_prompt ?? "").trim();
          if (!agentPrompt) return { success: false, error: "L’agente AI non ha istruzioni configurate" };
        }
        const aiPrompt = await resolveContactText(supabase, ncfg.ai_prompt || ncfg.prompt || "Scrivi un messaggio di follow-up.", aiContact, companyId, { queueItem, entityId, strict: true });
        const aiTone = ncfg.ai_tone || "professional";
        const aiLanguage = ncfg.ai_language || "it";
        const aiMaxLength = parseInt(ncfg.ai_max_length) || 500;
        const aiChannel = ncfg.ai_channel || "email";
        if (!["email", "whatsapp", "sms"].includes(aiChannel)) return { success: false, error: "Canale AI non supportato" };

        const toneMap: Record<string, string> = {
          professional: "professionale e cortese",
          friendly: "amichevole e informale",
          formal: "formale e istituzionale",
        };
        const langMap: Record<string, string> = { it: "italiano", en: "inglese" };

        const systemPrompt = `${agentPrompt || "Sei un assistente marketing."}
Genera un messaggio per il canale "${aiChannel}". Questa azione genera solo testo: non dichiarare di aver prenotato o modificato dati.
Tono: ${toneMap[aiTone] || aiTone}. Lingua: ${langMap[aiLanguage] || aiLanguage}.
Lunghezza massima: ${aiMaxLength} caratteri.
${aiChannel === "email" ? "Genera subject (max 60 char) e body separati. Formato:\nSUBJECT: ...\nBODY: ..." : "Genera solo il testo del messaggio."}
Non usare markdown. Non aggiungere saluti generici se non richiesto.`;

        const userPrompt = `Contatto: ${aiContact.first_name} ${aiContact.last_name}
Email: ${aiContact.email || "N/A"}, Telefono: ${aiContact.phone || "N/A"}
Azienda: ${aiContact.company_name || "N/A"}, Score: ${aiContact.score || 0}
Tags: ${(aiContact.tags || []).join(", ") || "nessuno"}

Istruzione: ${aiPrompt}`;

        const aiResult = await aiRouterComplete({
          supabase,
          taskKey: "automation_message_generate",
          companyId,
          userId: null,
          idempotencyKey: `automation_message_generate_${companyId}_${entityId}_${queueSafeId(ncfg, queueItem)}`,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          params: { max_tokens: 1024, temperature: 0.35 },
        });

        const generatedText = aiResult.content || "";
        if (!generatedText) return { success: false, error: "AI non ha generato testo" };

        // 3. Dispatch to channel
        if (aiChannel === "email") {
          let subject = "Messaggio automatico";
          let body = generatedText;
          const subjectMatch = generatedText.match(/SUBJECT:\s*(.+?)(?:\n|$)/i);
          const bodyMatch = generatedText.match(/BODY:\s*([\s\S]+)/i);
          if (subjectMatch) subject = subjectMatch[1].trim();
          if (bodyMatch) body = bodyMatch[1].trim();

          return await executeSendEmail(supabase, { ...ncfg, oggetto: subject, corpo: body, email_subject: subject, email_body: body }, entityId, companyId, queueItem, queueItem?.flow_id);
        } else if (aiChannel === "whatsapp") {
          return await executeSendWhatsApp(supabase, { ...ncfg, messaggio: generatedText, whatsapp_body: generatedText }, entityId, companyId, queueItem);
        } else if (aiChannel === "sms") {
          // Same consent and recipient checks as a normal SMS; never a bypass.
          return await executeAction(supabase, { ...ncfg, action_type: "send_sms", testo: generatedText, sms_body: generatedText, message: generatedText }, entityId, companyId, queueItem);
        }

        return { success: true, output: { action: "send_ai_message", channel: aiChannel, generated: true } };
      } catch (aiErr: any) {
        console.error("[send_ai_message] error:", aiErr);
        return { success: false, error: aiErr.message };
      }
    }

    case "remove_from_automation": {
      const targetFlowId = ncfg.target_flow_id;
      if (!targetFlowId) return { success: false, error: "No target_flow_id configured" };
      const result = await commercialWorkflowTransition(supabase, {
        companyId, queueId: queueItem.id, action: "stop", targetFlowId,
      });
      return { success: true, output: { action: "remove_from_automation", target_flow_id: targetFlowId, removed_count: result.iscrizioni_rimosse } };
    }

    case "wait_for_event": {
      const timeoutDays = solariaWaitTimeoutDays(ncfg, companyId);
      if (!ncfg.await_event || !solariaTimeoutValid(ncfg, companyId, timeoutDays)) return { success: false, error: "Scegli l’evento e un timeout intero tra 1 e 365 giorni" };
      const localWait=ncfg.await_event==="company_whatsapp_locale_message_received";
      const metaWait=ncfg.await_event==="company_whatsapp_meta_message_received";
      const previous=queueItem?.context_json?.payload??{};
      const receipt=queueItem?.context_json?.whatsapp_last_send;
      if(receipt && ["meta","openwa"].includes(receipt.provider)) {
        previous["risultato.provider"]=receipt.provider; previous["risultato.session_id"]=receipt.session_id;
        previous["risultato.sent_at"]=receipt.sent_at; previous["risultato.message_row_id"]=receipt.message_id; previous["risultato.sender_graph_id"]=receipt.sender_graph_id;
      }
      const sessionForWait=localWait?String(ncfg.sessione_locale || (previous["risultato.provider"]==="openwa"?previous["risultato.session_id"]:"") || "")
        :metaWait?String((previous["risultato.provider"]==="meta"?previous["risultato.session_id"]:"") || (previous.provider==="meta"?previous.wa_number_id||previous.session_id:"") || ""):"";
      // A standalone Meta wait historically listens for the next Meta reply
      // on any company number. Without a persisted sender it remains a future
      // legacy wait; never invent a number or a historical send lower bound.
      const legacyMetaSender=metaWait && previous["risultato.provider"]==="meta" && /^[0-9]{5,32}$/.test(String(previous["risultato.sender_graph_id"]??"")) && UUID_RE.test(String(previous["risultato.message_row_id"]??""))
        ? String(previous["risultato.sender_graph_id"]) : null;
      const boundProviderWait=localWait || (metaWait && (UUID_RE.test(sessionForWait) || !!legacyMetaSender));
      if(localWait) {
        if(!UUID_RE.test(sessionForWait))return {success:false,error:"Scegli il numero WhatsApp Locale da cui attendere la risposta"};
        const own=await supabase.from("company_openwa_sessions").select("id").eq("id",sessionForWait).eq("company_id",companyId).is("revoked_at",null).maybeSingle();
        if(own.error||!own.data)return {success:false,error:"Numero Locale non disponibile nell’azienda"};
      }
      const afterSent=boundProviderWait&&previous["risultato.provider"]===(localWait?"openwa":"meta")&&(!!legacyMetaSender||previous["risultato.session_id"]===sessionForWait)?previous["risultato.sent_at"]:null;
      const sentMessage=afterSent?previous["risultato.message_row_id"]:null;
      const waitStarted=typeof afterSent==="string"&&Number.isFinite(Date.parse(afterSent))?afterSent:new Date().toISOString();
      // This action puts the enrollment in a "waiting" state
      // The actual waiting is handled by setting a delayed queue item
      // When the awaited event fires, processTriggerEvents will check for waiting enrollments
      return {
        success: true,
        output: { action: "wait_for_event", waiting: true, await_event: ncfg.await_event, timeout_days: timeoutDays,
          ...((localWait||metaWait)?{await_provider:localWait?"openwa":"meta",await_session_id:sessionForWait||null,await_sender_graph_id:legacyMetaSender,wait_started_at:waitStarted,sent_message_id:sentMessage||null,provider_wait_bound:boundProviderWait}:{}) },
        isWaiting: true,
        awaitEvent: ncfg.await_event,
        timeoutDays,
      };
    }

    case "webhook_out": {
      const url = rv(ncfg.webhook_url);
      if (!url) return { success: false, error: "No webhook_url configured" };

      // SSRF protection
      try {
        automationWebhookUrl(url);
      } catch (urlError: any) {
        return { success: false, error: urlError.message || "URL webhook non valido" };
      }

      // Il catalogo espone `metodo` (POST/PUT/PATCH/GET) e `headers` (JSON):
      // PRIMA erano ignorati (sempre POST, niente header custom).
      const method = ["GET", "POST", "PUT", "PATCH"].includes(String(ncfg.metodo ?? "").toUpperCase())
        ? String(ncfg.metodo).toUpperCase()
        : "POST";
      const extraHeaders: Record<string, string> = {};
      try {
        const h = typeof ncfg.headers === "string" ? JSON.parse(ncfg.headers) : ncfg.headers;
        if (h && typeof h === "object" && !Array.isArray(h)) {
          for (const [k, v] of Object.entries(h)) {
            if (typeof v === "string" && k.length <= 100 && v.length <= 500) extraHeaders[k] = v;
          }
        }
      } catch { return { success: false, error: "Gli header del webhook devono essere un oggetto JSON valido" }; }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);
      try {
        await assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence);
        const resp = await fetch(url, {
          method,
          redirect: "error",
          headers: { "Content-Type": "application/json", ...extraHeaders },
          body: method === "GET" ? undefined : JSON.stringify({ entity_id: entityId, company_id: companyId, config: ncfg }),
          signal: controller.signal,
        });
        const text = await resp.text();
        return { success: resp.ok, output: { action: "webhook_out", method, status: resp.status, body: text.slice(0, 500) }, error: resp.ok ? undefined : `HTTP ${resp.status}` };
      } catch (e: any) {
        return { success: false, error: e.message };
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // ── 6 New cross-domain handlers (FLOW-EXT-04) ──

    case "crea_bozza_ordine": {
      // Colonne REALI di orders (prima: title/contact_id/notes inesistenti →
      // errore Postgres a ogni esecuzione). Dati cliente denormalizzati dal
      // contatto del flusso, come fa crea_cantiere.
      const title = rv(ncfg.titolo || ncfg.task_title || "Nuovo ordine automatico");
      const importo = Number(String(rv(ncfg.importo ?? 0)).replace(",", "."));
      if (!Number.isFinite(importo) || importo < 0 || (ncfg.importo && String(rv(ncfg.importo)).trim() === "")) return { success: false, error: "Importo non valido o variabile non disponibile" };
      const ordContact = await selectedCustomer();
      if (!ordContact) return { success: false, error: "Cliente non trovato per questa azienda" };
      const ordClientName = ordContact
        ? [ordContact.first_name, ordContact.last_name].filter(Boolean).join(" ").trim()
        : "";
      // Come ogni commessa: numero progressivo, stato iniziale, autore (chi ha creato il flusso) e una rata.
      const { data: ordStato } = await supabase
        .from("order_statuses").select("id").eq("company_id", companyId)
        .order("is_default", { ascending: false }).order("position", { ascending: true })
        .limit(1).maybeSingle();
      const { data: ordFlow } = await supabase
        .from("automation_flows").select("created_by").eq("id", queueItem?.flow_id).maybeSingle();
      const { data: ordCodice } = await supabase.rpc("prossimo_numero_commessa", { p_company_id: companyId });
      const ordIva = Number(rv(ncfg.iva ?? 22));
      const ordAliquota = Number.isFinite(ordIva) && ordIva >= 0 && ordIva <= 100 ? ordIva : 22;
      const { data, error } = await supabase.from("orders").insert({
        company_id: companyId,
        description: ncfg.note ? `${title} — ${rv(String(ncfg.note))}` : title,
        total_amount: importo,
        vat_rate: ordAliquota,
        status: "bozza",
        order_code: typeof ordCodice === "string" ? ordCodice : null,
        current_status_id: ordStato?.id ?? null,
        created_by: ordFlow?.created_by ?? null,
        customer_id: ordContact?.customer_profile_id || null,
        client_name: ordClientName || null,
        client_email: ordContact?.email || null,
        client_phone: ordContact?.phone || null,
      }).select("id").single();
      if (error) return { success: false, error: error.message };
      if (importo > 0 && data?.id) {
        const { error: rataErr } = await supabase.from("order_installments").insert({
          order_id: data.id,
          position: 0,
          label: "Saldo",
          type: "balance",
          amount: Math.round(importo * (100 + ordAliquota)) / 100,
          is_paid: false,
        });
        if (rataErr) return { success: true, output: { action: "crea_bozza_ordine", ordine_id: data.id, avviso: `Rata non creata: ${rataErr.message}` } };
      }
      return { success: true, output: { action: "crea_bozza_ordine", ordine_id: data?.id } };
    }

    case "crea_bozza_preventivo": {
      // quotes richiede quote_number (RPC generate_quote_number) e created_by
      // NOT NULL (chi ha creato il flusso). Prima l'insert falliva SEMPRE.
      const title = rv(ncfg.titolo || "Nuovo preventivo automatico");
      const { data: qNum } = await supabase.rpc("generate_quote_number", { p_company_id: companyId });
      const { data: qFlow } = await supabase
        .from("automation_flows").select("created_by").eq("id", queueItem?.flow_id).maybeSingle();
      if (!qFlow?.created_by) return { success: false, error: "Flusso senza creatore: impossibile intestare il preventivo" };
      const qContact = await selectedCustomer();
      if (!qContact) return { success: false, error: "Cliente non trovato per questa azienda" };
      const { data, error } = await supabase.from("quotes").insert({
        company_id: companyId,
        quote_number: qNum || `AUTO-${crypto.randomUUID().slice(0, 8)}`,
        title,
        status: "bozza",
        contact_id: qContact.id,
        client_name: qContact ? ([qContact.first_name, qContact.last_name].filter(Boolean).join(" ").trim() || null) : null,
        client_email: qContact?.email || null,
        client_phone: qContact?.phone || null,
        client_company: qContact?.company_name || null,
        validity_days: parseInt(String(ncfg.validita_giorni)) || 30,
        created_by: qFlow.created_by,
        assigned_to: ncfg.assegnato_a && UUID_RE.test(String(ncfg.assegnato_a)) ? ncfg.assegnato_a : null,
      }).select("id").single();
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "crea_bozza_preventivo", preventivo_id: data?.id } };
    }

    case "crea_cantiere": {
      // Un "cantiere"/commessa è un record della tabella `orders` (order_type='cliente').
      // Rispecchia il path ufficiale preventivo→cantiere (migration converti_preventivo_cantiere
      // + RPC sr_converti_in_ordine): customer_id nullable, dati cliente denormalizzati nei
      // campi client_*, status testuale 'confermato'.
      const nome = rv(ncfg.nome || "Cantiere automatico");
      const importo = Number(String(rv(ncfg.importo ?? 0)).replace(",", "."));
      if (!Number.isFinite(importo) || importo < 0 || (ncfg.importo && String(rv(ncfg.importo)).trim() === "")) return { success: false, error: "Importo non valido o variabile non disponibile" };

      // Arricchisci dai dati del contatto marketing (entity del flow), se disponibile.
      const cantiereContact = await selectedCustomer();
      if (!cantiereContact) return { success: false, error: "Cliente non trovato per questa azienda" };

      const clientName = cantiereContact
        ? [cantiereContact.first_name, cantiereContact.last_name].filter(Boolean).join(" ").trim() || null
        : null;

      // `customer_id` referenzia profiles(id): l'entity del flow è un marketing_contact,
      // quindi usa il profilo collegato se esiste, altrimenti lascia null (i dati cliente
      // restano nei campi client_*). Mai assegnare l'id del contatto a customer_id (FK su profiles).
      const customerId = cantiereContact?.customer_profile_id || null;

      // data_inizio = giorni da oggi (default catalogo: 7)
      const parsedStart = parseInt(String(ncfg.data_inizio));
      const startOffsetDays = Number.isFinite(parsedStart) ? Math.max(parsedStart, 0) : 7;
      const workStart = new Date(Date.now() + startOffsetDays * 86400000);

      const cantierePayload: Record<string, any> = {
        company_id: companyId,
        description: nome,
        total_amount: importo,
        balance_amount: importo,
        order_type: "cliente",
        status: "confermato",
        customer_id: customerId,
        client_name: clientName,
        client_email: cantiereContact?.email || null,
        client_phone: cantiereContact?.phone || null,
        client_company: cantiereContact?.company_name || null,
        client_address: cantiereContact?.address || null,
        // Giorno ITALIANO, non UTC (convenzione anti UTC-drift).
        work_start_date: workStart.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }),
        internal_notes: "Cantiere aperto automaticamente da un'automazione.",
      };
      // user_select → id profilo/utente valido; assigned_to ha FK su profiles ON DELETE SET NULL.
      if (ncfg.responsabile_id) cantierePayload.assigned_to = ncfg.responsabile_id;

      const { data, error } = await supabase
        .from("orders")
        .insert(cantierePayload)
        .select("id")
        .single();
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "crea_cantiere", cantiere_id: data?.id, nome } };
    }

    case "crea_appuntamento": {
      const configuredContact = ncfg.contact_id ? rv(String(ncfg.contact_id)) : null;
      if (ncfg.contact_id && (!configuredContact || !UUID_RE.test(configuredContact))) {
        return { success: false, error: "Il contatto dell’appuntamento non contiene un ID valido" };
      }
      const appointmentContact = await resolveAutomationRecord(supabase, "contact",
        configuredContact || entityId, companyId, configuredContact ? { entity_type: "contact" } : queueItem);
      if (!appointmentContact?.id) return { success: false, error: "Contatto non trovato per questa azienda" };
      const calendarId = ncfg.calendario_id ? rv(String(ncfg.calendario_id)) : null;
      if (ncfg.calendario_id && (!calendarId || !UUID_RE.test(calendarId))) {
        return { success: false, error: "Il calendario non contiene un ID valido" };
      }
      if (calendarId) {
        const { data: calendar, error: calendarError } = await supabase.from("marketing_calendars")
          .select("id, is_active").eq("id", calendarId).eq("company_id", companyId).maybeSingle();
        if (calendarError) return { success: false, error: calendarError.message };
        if (!calendar || calendar.is_active === false) return { success: false, error: "Calendario non disponibile per questa azienda" };
      }
      // Fascia scelta sul WhatsApp («15-16»): l'appuntamento nasce direttamente
      // nel calendario scelto, nel primo slot libero della fascia. Giorno e ora
      // restano nel payload per la conferma al cliente ({{giorno_chiamata}}).
      if (ncfg.modo === "da_fascia_messaggio") {
        if (!calendarId) return { success: false, error: "Scegli il calendario in cui fissare la chiamata" };
        try {
          const c = await fissaChiamataDaFascia(supabase, {
            companyId, calendarId, contactId: appointmentContact.id,
            requestKey:queueItem?.id?`queue:${queueItem.id}`:undefined, messaggio: String(pPayload.message ?? ""), titolo: ncfg.titolo ? rv(String(ncfg.titolo)) : undefined,
          });
          pPayload.giorno_chiamata = c.giornoEsteso;
          pPayload.ora_chiamata = c.ora;
          return { success: true, output: { action: "crea_appuntamento", appuntamento_id: c.appointmentId, giorno: c.giorno, ora: c.ora, esistente: c.esistente } };
        } catch (e) {
          return { success: false, error: e instanceof Error ? e.message : String((e as any)?.message ?? e) };
        }
      }
      const title = rv(ncfg.titolo || "Appuntamento automatico");
      const appointmentTime = ncfg.orario || "10:00";
      if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(appointmentTime))) return { success: false, error: "Orario dell’appuntamento non valido" };
      const giorniDaOggi = ncfg.giorni_da_oggi == null || ncfg.giorni_da_oggi === "" ? 1 : Number(ncfg.giorni_da_oggi);
      if (!Number.isInteger(giorniDaOggi) || giorniDaOggi < 0) return { success: false, error: "I giorni devono essere un intero da zero in su" };
      // Giorno ITALIANO, non UTC (convenzione anti UTC-drift).
      const appointmentDateStr = new Date(Date.now() + giorniDaOggi * 86_400_000)
        .toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
      if(calendarId){
        const booking=await prenotaSuCalendario(supabase,{calendarId,companyId,dataIso:appointmentDateStr,ora:String(appointmentTime),contactId:appointmentContact.id,opportunityId:null,titolo:title,descrizione:"Creato dall’automazione",tipo:ncfg.tipo||"in_sede",requestKey:queueItem?.id?`queue:${queueItem.id}`:undefined});
        return booking.ok?{success:true,output:{action:"crea_appuntamento",appuntamento_id:booking.appointmentId,esistente:booking.duplicate??false}}:{success:false,error:booking.messaggio};
      }
      const { data, error } = await supabase.from("appointments").insert({
        company_id: companyId,
        title,
        contact_id: appointmentContact.id,
        calendar_id: calendarId,
        appointment_date: appointmentDateStr,
        appointment_time: appointmentTime,
        appointment_type: ncfg.tipo || "in_sede",
        assigned_to: ncfg.assegnato_a || null,
        status: "confermato",
        created_by: "00000000-0000-0000-0000-000000000000",
      }).select("id").single();
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "crea_appuntamento", appuntamento_id: data?.id } };
    }

    case "crea_ticket": {
      // Colonne/enum reali di tickets (prima: description/contact_id
      // inesistenti + status "open" e priority "media" fuori enum → falliva
      // sempre). customer_id solo se esplicito e uuid (FK, l'entity del
      // flusso è un marketing_contact, non un customer).
      const oggetto = rv(ncfg.oggetto || "Ticket automatico");
      const TICKET_PRIORITY = new Set(["bassa", "normale", "alta", "urgente"]);
      const ticketPriority = TICKET_PRIORITY.has(String(ncfg.priorita)) ? String(ncfg.priorita) : "normale";
      const { data, error } = await supabase.from("tickets").insert({
        company_id: companyId,
        subject: oggetto,
        descrizione: ncfg.descrizione ? rv(String(ncfg.descrizione)) : null,
        priority: ticketPriority,
        customer_id: ncfg.cliente_id && UUID_RE.test(String(ncfg.cliente_id)) ? ncfg.cliente_id : null,
        status: "aperto",
        fonte: "api",
      }).select("id").single();
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "crea_ticket", ticket_id: data?.id } };
    }

    case "crea_fattura": {
      const importo = Number(String(rv(ncfg.importo ?? 0)).replace(",", "."));
      if (!Number.isFinite(importo) || importo < 0 || (ncfg.importo && String(rv(ncfg.importo)).trim() === "")) return { success: false, error: "Importo non valido o variabile non disponibile" };
      const scadenzaGiorni = ncfg.scadenza_giorni == null || String(ncfg.scadenza_giorni).trim() === "" ? 30 : Number(ncfg.scadenza_giorni);
      if (!Number.isInteger(scadenzaGiorni) || scadenzaGiorni < 0) return { success: false, error: "La scadenza deve essere un numero intero di giorni, maggiore o uguale a zero" };
      // Giorno ITALIANO, non UTC (convenzione anti UTC-drift).
      const scadenzaStr = new Date(Date.now() + scadenzaGiorni * 86_400_000)
        .toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
      // Colonne reali di invoices (prima: contact_id/total_amount/description
      // inesistenti e client_company_name NOT NULL mancante → falliva sempre).
      const invContact = await selectedCustomer();
      if (!invContact) return { success: false, error: "Cliente non trovato per questa azienda" };
      const invClientName = invContact
        ? ([invContact.first_name, invContact.last_name].filter(Boolean).join(" ").trim())
        : "";
      const { data, error } = await supabase.from("invoices").insert({
        company_id: companyId,
        client_id: invContact.id,
        client_company_name: invContact?.company_name || invClientName || "Cliente",
        client_email: invContact?.email || null,
        subtotal: importo,
        total: importo,
        notes: rv(String(ncfg.descrizione ?? "Fattura automatica")),
        due_date: scadenzaStr,
        status: "draft",
      }).select("id").single();
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "crea_fattura", fattura_id: data?.id } };
    }

    case "end_automation":
      return { success: true, output: { action: "end_automation" } };

    case "attendi":
      // Nodo "Attendi" creato per errore come AZIONE (dialog AI o inserimento
      // dal catalogo sbagliato): prima cadeva nel default "Not implemented"
      // e l'attesa non avveniva mai (il flusso proseguiva subito). Delega la
      // semantica al delay: queueNextNodes gestisce result.isDelay.
      return await executeDelay(ncfg, supabase, entityId, companyId, queueItem);

    case "sync_google":
      return await executeSyncGoogle(supabase, ncfg, entityId, companyId);

    case "sync_meta_lead":
      return await executeSyncMetaLead(supabase, ncfg, entityId, companyId);

    case "call_with_ai_agent": {
      if((await commercialDatabaseMode(supabase)).restricted)return {success:false,error:"Le chiamate AI non sono disponibili per canali commerciali riservati"};
      await assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence);
      const aiAgentId = ncfg.ai_agent_id;
      if (!aiAgentId) return { success: false, error: "No ai_agent_id configured" };
      try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const resp = await fetch(`${supabaseUrl}/functions/v1/initiate-outbound-call`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceKey}`,
          },
          // company_id + user_id sono obbligatori sul ramo service di
          // initiate-outbound-call: senza company_id la ricerca agente falliva.
          body: JSON.stringify({ agent_id: aiAgentId, contact_id: entityId, company_id: companyId, user_id: SYSTEM_USER_ID }),
        });
        const result = await resp.json();
        if (!resp.ok) return { success: false, error: result?.error || `HTTP ${resp.status}` };
        return { success: true, output: { action: "call_with_ai_agent", agent_id: aiAgentId, ...result } };
      } catch (e: any) {
        return { success: false, error: e.message };
      }
    }

    case "vai_a": {
      // Salta a un nodo specifico del flow invece di seguire gli archi del grafo.
      // Il vero accodamento è gestito da queueNextNodes (result.isJump), con validazione
      // del nodo destinazione e backstop anti-loop.
      const targetNodeId = ncfg.target_node_id;
      if (!targetNodeId) return { success: false, error: "No target_node_id configured" };
      return {
        success: true,
        output: { action: "vai_a", target_node_id: String(targetNodeId), label: ncfg.label || null },
        isJump: true,
        jumpToNodeId: String(targetNodeId),
      };
    }

    case "drip_sequenza": {
      // Sequenza a goccia: accoda i nodi successori N volte a intervalli crescenti.
      // L'accodamento temporizzato è gestito da queueNextNodes (result.isDrip).
      const intervalHours = ncfg.intervallo_ore == null || ncfg.intervallo_ore === "" ? 24 : Number(ncfg.intervallo_ore);
      const count = ncfg.num_messaggi == null || ncfg.num_messaggi === "" ? 1 : Number(ncfg.num_messaggi);
      if (!Number.isFinite(intervalHours) || intervalHours <= 0 || !Number.isInteger(count) || count < 1 || count > 20) {
        return { success: false, error: "La sequenza richiede un intervallo positivo e da 1 a 20 messaggi" };
      }
      return {
        success: true,
        output: { action: "drip_sequenza", num_messaggi: count, intervallo_ore: intervalHours, label: ncfg.label || null },
        isDrip: true,
        dripCount: count,
        dripIntervalMs: intervalHours * 3600000,
      };
    }

    // ═══════════════════════════════════════════════════════════════════
    // AZIONI DI PIATTAFORMA (solo area superadmin)
    // La guardia di contesto sopra garantisce isPlatformCtx === true qui.
    // Le 3 più sensibili richiedono in più l'autore super_admin in allowlist.
    // ═══════════════════════════════════════════════════════════════════
    case "invia_email_admin_azienda": {
      let to = String(rv(ncfg.email_to) || rv(cfg.destinatario) || "").trim();
      if (!to) {
        const admin = await platformCompanyAdmin(supabase, subjectCompanyId);
        to = admin?.email || "";
      }
      if (!to) return { success: false, error: "Email admin azienda non determinabile" };
      const subject = rv(cfg.oggetto), body = rv(cfg.corpo, true);
      if (!subject?.trim() || emailContentEmpty(body)) return { success: false, error: "Completa oggetto e corpo dell’email piattaforma" };
      const branded = await brandEmailBody(supabase, PLATFORM_ADMIN_COMPANY_ID, body, subject);
      const res = await sendEmailUnified({
        companyId: subjectCompanyId,
        stream: "transactional",
        platformSender: true,
        skipCredits: true,
        to,
        subject,
        html: branded.html,
        text: branded.text,
        adminClient: supabase,
        metadata: { source: "platform_automation", action: "invia_email_admin_azienda" },
      });
      if (!res?.ok) return { success: false, error: `Invio email fallito (status ${res?.status ?? "?"})` };
      return { success: true, output: { action: "invia_email_admin_azienda", to } };
    }

    case "crea_cs_task": {
      if (!rv(cfg.titolo)?.trim()) return { success: false, error: "Titolo CS task mancante" };
      const PRIO: Record<string, string> = { urgente: "urgent", alta: "high", media: "medium", bassa: "low" };
      let dueDate: string | null = null;
      const dueDays = cfg.scadenza_giorni != null && cfg.scadenza_giorni !== "" ? Number(cfg.scadenza_giorni) : NaN;
      if (!Number.isNaN(dueDays)) {
        // Giorno ITALIANO, non UTC (convenzione anti UTC-drift).
        dueDate = new Date(Date.now() + dueDays * 86_400_000)
          .toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
      }
      const { data, error } = await supabase.from("cs_tasks").insert({
        company_id: subjectCompanyId,
        title: rv(cfg.titolo) || "CS Task",
        description: rv(cfg.descrizione) || null,
        priority: PRIO[String(cfg.priorita)] || "medium",
        status: "open",
        task_type: "automation",
        due_date: dueDate,
        assigned_to: UUID_RE.test(String(cfg.assegnato_a || "")) ? cfg.assegnato_a : null,
        created_by: platformActor,
      }).select("id").maybeSingle();
      if (error) return { success: false, error: error.message };
      if (!data?.id) return { success: false, error: "CS task non registrato: nessun ID restituito" };
      return { success: true, output: { action: "crea_cs_task", "cs_task.id": data?.id } };
    }

    case "cambia_piano_azienda": {
      if (!(await flowAuthorIsAllowedSuperAdmin(supabase, queueItem?.flow_id))) {
        return { success: false, error: "Autorizzazione super_admin (allowlist) richiesta per cambiare piano" };
      }
      const planRef = String(rv(cfg.nuovo_piano) || "").trim();
      if (!planRef) return { success: false, error: "Piano non specificato" };
      const plan = await platformSubscriptionPlan(supabase, planRef);
      if (!plan?.id) return { success: false, error: `Piano "${planRef}" non trovato` };
      const { data: author, error: authorError } = await supabase.from("automation_flows").select("created_by").eq("id", queueItem?.flow_id).eq("company_id", PLATFORM_ADMIN_COMPANY_ID).maybeSingle();
      if (authorError || !author?.created_by) return { success: false, error: "Autore del cambio piano non determinabile" };
      const response = await changeCompanyPlan(supabase, author.created_by, { company_id: subjectCompanyId, new_plan_id: plan.id, ...(cfg.motivo ? { motivo: rv(cfg.motivo) } : {}) });
      const result = await response.json();
      if (!response.ok || !result.success) return { success: false, error: result.error || "Cambio piano fallito" };
      return { success: true, output: { action: "cambia_piano_azienda", plan: plan.slug, ...result } };
    }

    case "aggiungi_nota_azienda": {
      const content = rv(cfg.testo) || "";
      if (!content) return { success: false, error: "Nota vuota" };
      const { error } = await supabase.from("company_notes").insert({
        company_id: subjectCompanyId,
        author_id: platformActor,
        content,
      });
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "aggiungi_nota_azienda" } };
    }

    case "invia_notifica_team_admin": {
      const message = rv(cfg.messaggio);
      if (!message?.trim()) return { success: false, error: "Messaggio notifica piattaforma mancante" };
      const { data: admins, error: adminsError } = await supabase.from("user_roles").select("user_id").eq("role", "super_admin");
      if (adminsError) return { success: false, error: adminsError.message };
      const ids: string[] = Array.from(new Set((admins || []).map((r: any) => r.user_id).filter(Boolean)));
      if (ids.length === 0) {
        return { success: false, error: "Nessun super_admin destinatario trovato" };
      }
      if (cfg.canale === "email") {
        let notified = 0;
        for (const uid of ids) {
          const email = await resolveUserEmail(supabase, uid);
          if (!email) return { success: false, error: "Email di un destinatario superadmin mancante", output: { notified } };
          const branded = await brandEmailBody(supabase, PLATFORM_ADMIN_COMPANY_ID, escapeEmailValue(message), "Notifica piattaforma");
          const sent = await sendEmailUnified({ companyId: PLATFORM_ADMIN_COMPANY_ID, stream: "transactional", platformSender: true, skipCredits: true, to: email, subject: "Notifica piattaforma", html: branded.html, text: branded.text, adminClient: supabase, metadata: { source: "platform_automation", action: "invia_notifica_team_admin" } });
          if (!sent?.ok) return { success: false, error: "Invio notifica email fallito", output: { notified } };
          notified++;
        }
        return { success: true, output: { action: "invia_notifica_team_admin", notified, channel: "email" } };
      }
      const rows = ids.map((uid) => ({
        company_id: PLATFORM_ADMIN_COMPANY_ID,
        user_id: uid,
        type: "platform_automation",
        title: String(message).slice(0, 120),
        body: message,
        entity_type: "company",
        entity_id: UUID_RE.test(String(subjectCompanyId)) ? subjectCompanyId : null,
      }));
      const { error } = await supabase.from("notifications").insert(rows);
      if (error) return { success: false, error: error.message };
      return { success: true, output: { action: "invia_notifica_team_admin", notified: ids.length } };
    }

    case "crea_account_azienda": {
      if (!(await flowAuthorIsAllowedSuperAdmin(supabase, queueItem?.flow_id))) {
        return { success: false, error: "Autorizzazione super_admin (allowlist) richiesta per il provisioning" };
      }
      const email = String(rv(cfg.email) || pPayload["contatto.email"] || pPayload["azienda.email"] || "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { success: false, error: "Email admin non valida per il provisioning" };
      const name = String(rv(cfg.nome) || pPayload["azienda.name"] || pPayload["contatto.company_name"] || `Azienda ${email.split("@")[0]}`).slice(0, 120);
      const planRef = String(rv(cfg.piano) || "").trim();
      let planId: string | null = null;
      let trialDays = cfg.trial_giorni == null || cfg.trial_giorni === "" ? null : Number(cfg.trial_giorni);
      if (planRef) {
        const plan = await platformSubscriptionPlan(supabase, planRef);
        if (!plan?.id) return { success: false, error: "Piano per il nuovo account non trovato" };
        planId = plan.id;
        trialDays ??= Number(plan.trial_days ?? 0);
      }
      if (!planId) return { success: false, error: "Seleziona un piano valido prima di creare l’account" };
      trialDays ??= 0;
      if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 90) return { success: false, error: "Durata del trial non valida" };
      const trialEndsAt = trialDays > 0 ? new Date(Date.now() + trialDays * 86400000).toISOString() : null;
      const password = generateTempPassword();
      const { data: authData, error: authErr } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
      if (authErr || !authData?.user?.id) return { success: false, error: `Creazione utente fallita: ${authErr?.message || "unknown"}` };
      const newUserId = authData.user.id;
      const { data: companyRow, error: compErr } = await supabase.from("companies").insert({
        name, email, sector: "altro",
        status: trialDays > 0 ? "trial" : "active",
        trial_ends_at: trialEndsAt,
        subscription_plan_id: planId,
      }).select("id").single();
      if (compErr || !companyRow?.id) {
        await swallow(supabase.auth.admin.deleteUser(newUserId));
        return { success: false, error: `Creazione azienda fallita: ${compErr?.message || "unknown"}` };
      }
      const newCompanyId = companyRow.id;
      const phases = await creaFasiCommessa(supabase, newCompanyId, "altro");
      if (phases.errore) {
        await swallow(supabase.from("companies").delete().eq("id", newCompanyId));
        await swallow(supabase.auth.admin.deleteUser(newUserId));
        return { success: false, error: `Configurazione fasi commessa fallita: ${phases.errore}` };
      }
      const { error: profErr } = await supabase.from("profiles").insert({
        id: newUserId, email, first_name: "Admin", last_name: name, company_id: newCompanyId,
      });
      if (profErr) {
        await swallow(supabase.from("companies").delete().eq("id", newCompanyId));
        await swallow(supabase.auth.admin.deleteUser(newUserId));
        return { success: false, error: `Creazione profilo fallita: ${profErr.message}` };
      }
      const { error: roleError } = await supabase.from("user_roles").insert({ user_id: newUserId, role: "company_admin" });
      if (roleError) {
        await swallow(supabase.from("companies").delete().eq("id", newCompanyId));
        await swallow(supabase.auth.admin.deleteUser(newUserId));
        return { success: false, error: `Assegnazione ruolo fallita: ${roleError.message}` };
      }
      await emitPlatformEvent(supabase, PLATFORM_EVENTS.COMPANY_CREATED, { entityId: newCompanyId, entityType: "company", payload: { "azienda.id": newCompanyId, "azienda.name": name, "azienda.email": email, "azienda.piano": planRef, "azienda.created_at": new Date().toISOString() } });
      if (cfg.invia_credenziali !== "no") {
        const { data: link, error: linkError } = await supabase.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo: "https://app.ediliziaincloud.com/reset-password" } });
        if (linkError || !link?.properties?.action_link) return { success: false, error: "Account creato, ma generazione link di accesso fallita: reinvia l’accesso dalla gestione azienda.", output: { "nuovo_account.id": newCompanyId, "nuovo_account.email_admin": email } };
        const sent = await sendEmailUnified({
          companyId: newCompanyId, stream: "transactional", to: email,
          platformSender: true, skipCredits: true,
          subject: "Il tuo account EdiliziaInCloud è pronto",
          templateName: "welcome", // porta il link per scegliere la password: è un'email di accesso, esce da Resend
          html: `<p>Benvenuto, ${escapeEmailValue(name)}.</p><p>Il tuo account è pronto. <a href="${escapeEmailValue(link.properties.action_link)}">Imposta la password e accedi</a>.</p><p>Il link è personale: non condividerlo.</p>`,
          adminClient: supabase, metadata: { source: "platform_automation", action: "crea_account_azienda" },
        });
        if (!sent?.ok) return { success: false, error: "Account creato, ma invio email fallito: non ricreare l’account, reinvia l’accesso dalla gestione azienda.", output: { "nuovo_account.id": newCompanyId, "nuovo_account.email_admin": email } };
      }
      return { success: true, output: { action: "crea_account_azienda", "nuovo_account.id": newCompanyId, "nuovo_account.email_admin": email } };
    }

    case "invia_fattura": {
      if (!(await flowAuthorIsAllowedSuperAdmin(supabase, queueItem?.flow_id))) {
        return { success: false, error: "Autorizzazione super_admin (allowlist) richiesta per fatturare" };
      }
      const importo = Number(String(rv(cfg.importo) ?? "").replace(",", "."));
      if (cfg.importo == null || cfg.importo === "" || !Number.isFinite(importo) || importo < 0) return { success: false, error: "Importo fattura non valido" };
      const scadenzaGiorni = cfg.scadenza_giorni == null || cfg.scadenza_giorni === "" ? 30 : Number(cfg.scadenza_giorni);
      const now = new Date();
      const periodEnd = new Date(now.getTime() + scadenzaGiorni * 86400000);
      if (!queueItem?.id) return { success: false, error: "Identificativo esecuzione mancante: impossibile registrare un addebito senza duplicati" };
      const synthId = `manual_automation_${queueItem.id}`;
      const { data: existing, error: readError } = await supabase.from("subscription_invoices").select("id, company_id, amount_due, status").eq("stripe_invoice_id", synthId).maybeSingle();
      if (readError) return { success: false, error: readError.message };
      if (existing && (existing.company_id !== subjectCompanyId || Number(existing.amount_due) !== Math.round(importo * 100))) return { success: false, error: "Addebito già presente con azienda o importo differente: verifica manualmente" };
      const { data, error } = existing ? { data: existing, error: null } : await supabase.from("subscription_invoices").insert({
        company_id: subjectCompanyId,
        stripe_invoice_id: synthId,
        amount_due: Math.round(importo * 100),
        amount_paid: 0,
        currency: "eur",
        status: "open",
        period_start: now.toISOString(),
        period_end: periodEnd.toISOString(),
        due_date: periodEnd.toISOString(),
      }).select("id").maybeSingle();
      if (error) return { success: false, error: error.message };
      if (!data?.id) return { success: false, error: "Addebito non registrato: nessun ID restituito" };
      if (existing?.status === "paid") return { success: true, output: { action: "invia_fattura", "fattura.id": data.id, "fattura.numero": synthId, already_paid: true } };
      if (cfg.invia_email !== "no") {
        const { data: comp, error: emailError } = await supabase.from("companies").select("email").eq("id", subjectCompanyId).maybeSingle();
        if (emailError) return { success: false, error: "Addebito registrato, ma lettura destinatario fallita", output: { "fattura.id": data.id } };
        const to = String(pPayload["azienda.email"] || comp?.email || "").trim();
        if (!to) return { success: false, error: "Addebito registrato, ma email destinataria mancante", output: { "fattura.id": data?.id } };
        if (to) {
          const sent = await sendEmailUnified({
            companyId: subjectCompanyId, stream: "transactional", to,
            platformSender: true, skipCredits: true,
            subject: "Nuovo addebito EdiliziaInCloud",
            html: `<p>${escapeEmailValue(rv(cfg.descrizione) || "Addebito abbonamento")}</p><p>Importo: € ${importo.toFixed(2)}</p><p>Questa comunicazione non è una fattura fiscale.</p>`,
            adminClient: supabase, metadata: { source: "platform_automation", action: "invia_fattura" },
          });
          if (!sent?.ok) return { success: false, error: "Addebito registrato, ma invio email fallito", output: { "fattura.id": data?.id } };
        }
      }
      return { success: true, output: { action: "invia_fattura", "fattura.id": data?.id, "fattura.numero": synthId } };
    }

    case "attiva_onboarding": {
      const selected = String(cfg.sequenza ?? "standard");
      let templates = supabase.from("onboarding_templates").select("id");
      if (UUID_RE.test(selected)) templates = templates.eq("id", selected);
      else if (selected === "standard" || selected === "") templates = templates.eq("is_default", true);
      else templates = templates.eq("name", selected); // Legacy names must match a real template.
      const { data: tpl, error: templateError } = await templates.order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (templateError) return { success: false, error: templateError.message };
      if (!tpl?.id) {
        return { success: false, error: "La sequenza onboarding selezionata non esiste: scegli un template reale" };
      }
      const { data: existing, error: existingError } = await supabase.from("company_onboarding").select("id, template_id, status").eq("company_id", subjectCompanyId).maybeSingle();
      if (existingError) return { success: false, error: existingError.message };
      if (existing) {
        if (existing.template_id !== tpl.id) return { success: false, error: "L’azienda ha già una sequenza onboarding diversa: modifica il percorso dalla scheda azienda, senza perdere i progressi" };
        if (cfg.assegna_cs) {
          const { error } = await supabase.from("company_onboarding").update({ assigned_cs: cfg.assegna_cs }).eq("id", existing.id).eq("company_id", subjectCompanyId);
          if (error) return { success: false, error: error.message };
        }
        return { success: true, output: { action: "attiva_onboarding", already_active: true, template_id: tpl.id, "onboarding.id": existing.id, status: existing.status } };
      }
      const { data: created, error } = await supabase.from("company_onboarding").insert({
        company_id: subjectCompanyId,
        template_id: tpl.id,
        assigned_cs: UUID_RE.test(String(cfg.assegna_cs || "")) ? cfg.assegna_cs : null,
        status: "in_progress",
      }).select("id").single();
      if (error) {
        // A race must be retried and re-read, not reported as a matching sequence.
        return { success: false, error: error.message };
      }
      if (!created?.id) return { success: false, error: "Onboarding non registrato: nessun ID restituito" };
      return { success: true, output: { action: "attiva_onboarding", template_id: tpl.id, "onboarding.id": created.id } };
    }

    default:
      // Prima: success:true con "Not implemented yet". Un'azione sconosciuta
      // veniva contata come riuscita, il flusso proseguiva e il Registro
      // mostrava tutto verde: e' il meccanismo che ha tenuto nascosti per mesi
      // i trigger che non arruolavano. Fallire e' l'unico modo per accorgersene.
      return {
        success: false,
        error: `Azione "${actionType}" non riconosciuta dal motore: il nodo non e' stato eseguito.`,
      };
  }
}

// ────────────────────────────────────────────────────
// QUEUE NEXT NODES
// ────────────────────────────────────────────────────
/**
 * Finestra oraria del flusso: sposta un invio dentro l'orario consentito.
 *
 * `time_window_active` + `time_window_from/to` erano tre colonne che
 * l'interfaccia salvava e che il motore non leggeva mai: una sequenza
 * impostata "dalle 9 alle 18" mandava lo stesso alle tre di notte. Su email
 * commerciali un orario sbagliato non e' solo maleducazione — abbassa aperture
 * e alza le segnalazioni di spam.
 *
 * Se l'orario calcolato cade prima dell'apertura, si sposta all'apertura dello
 * stesso giorno; se cade dopo la chiusura, all'apertura del giorno dopo. Non si
 * anticipa mai un invio: al massimo si ritarda.
 *
 * Dal 22/09/2026 sabato e domenica possono avere una regola propria
 * (time_window_sabato / time_window_domenica: chiuso, o una fascia): il
 * «Flusso Appuntamenti» manda di giorno, il sabato solo la mattina, mai la
 * domenica. Senza regola valgono come gli altri giorni, come prima.
 */
function minutiDelGiorno(at: Date, tz: string): number {
  try {
    const p = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hour12: false, hour: "2-digit", minute: "2-digit",
    }).formatToParts(at);
    const g = (t: string) => parseInt(p.find((x) => x.type === t)?.value ?? "0", 10);
    return (g("hour") % 24) * 60 + g("minute");
  } catch {
    return at.getUTCHours() * 60 + at.getUTCMinutes();
  }
}

/** 1 = lunedì … 7 = domenica, nel fuso del flusso. */
function giornoDellaSettimana(at: Date, tz: string): number {
  const ripiego = ((at.getUTCDay() + 6) % 7) + 1;
  try {
    const g = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at);
    return ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[g] ?? ripiego;
  } catch {
    return ripiego;
  }
}

function orarioInMinuti(v: unknown, difetto: number): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? ""));
  if (!m) return difetto;
  return (parseInt(m[1], 10) % 24) * 60 + parseInt(m[2], 10);
}

function dentroLaFinestra(quando: Date, flusso: Record<string, any> | null): Date {
  if (!flusso || flusso.time_window_active !== true) return quando;
  const tz = fusoDelFlusso(flusso.timezone);
  const apre = orarioInMinuti(flusso.time_window_from, 9 * 60);
  const chiude = orarioInMinuti(flusso.time_window_to, 18 * 60);
  // Finestra incoerente (chiusura <= apertura): si ignora invece di bloccare
  // la sequenza per sempre.
  if (chiude <= apre) return quando;

  const avanti = minutiAllApertura(minutiDelGiorno(quando, tz), giornoDellaSettimana(quando, tz), {
    apre, chiude, sabato: flusso.time_window_sabato, domenica: flusso.time_window_domenica,
  });
  if (avanti <= 0) return quando;
  // The delay above is in WALL-CLOCK minutes. A weekend can cross DST,
  // so adding that duration directly to UTC would open one hour early/late.
  const wallMinute = (at: Date) => {
    const day = at.toLocaleDateString("en-CA", { timeZone: tz });
    return Date.parse(day + "T00:00:00Z") / 60000 + minutiDelGiorno(at, tz);
  };
  const wanted = wallMinute(quando) + avanti;
  let candidate = new Date(Math.floor(quando.getTime() / 60000) * 60000 + avanti * 60000);
  for (let attempt = 0; attempt < 4; attempt++) {
    const offset = wanted - wallMinute(candidate);
    if (offset === 0) return candidate;
    candidate = new Date(candidate.getTime() + offset * 60000);
  }
  // A non-existent local opening (e.g. 02:30 during spring DST): never send
  // outside the window. Find the first valid minute after that transition.
  for (let minute = 0; minute < 8 * 1440; minute++) {
    if (candidate >= quando && minutiAllApertura(minutiDelGiorno(candidate, tz), giornoDellaSettimana(candidate, tz), {
      apre, chiude, sabato: flusso.time_window_sabato, domenica: flusso.time_window_domenica,
    }) === 0) return candidate;
    candidate = new Date(candidate.getTime() + 60000);
  }
  throw new Error("Nessuna finestra oraria valida nei prossimi otto giorni");
}

async function completeEnrollmentIfIdle(supabase: any, queueItem: any) {
  // A leaf ends one branch, not every scheduled drip or parallel branch.
  // Call only AFTER the current step is final and its successors are queued.
  const { data: outstanding, error } = await supabase.from("automation_queue")
    .select("id").eq("enrollment_id", queueItem.enrollment_id)
    .eq("company_id", queueItem.company_id).eq("flow_id", queueItem.flow_id)
    .in("status", ["pending", "processing", "waiting"]).limit(1);
  if (error) throw error;
  if (outstanding?.length) return;
  const doneStatus = queueItem?.context_json?.payload?.test_mode || queueItem?.context_json?.payload?.dry_run
    ? "canceled" : "completed";
  const { data: closed, error: closeError } = await supabase.from("automation_enrollments")
    .update({ status: doneStatus, updated_at: new Date().toISOString() })
    .eq("id", queueItem.enrollment_id).eq("company_id", queueItem.company_id)
    .eq("flow_id", queueItem.flow_id).in("status", ["active", "waiting"]).select("id");
  if (closeError) throw closeError;
  if (closed?.length) await completeExecutionRun(supabase, queueItem.enrollment_id, "completed");
}

async function queueNextNodes(supabase: any, queueItem: any, node: AutomationNode, result: any) {
  const nextContext = automationNextContext(queueItem.context_json, result.output);
  if (result.isWaiting && result.output?.provider_wait_bound === true && ["company_whatsapp_locale_message_received", "company_whatsapp_meta_message_received"].includes(String(result.awaitEvent))) {
    const { error } = await supabase.rpc("commercial_automation_begin_whatsapp_wait", {
      p_company_id: queueItem.company_id, p_queue_id: queueItem.id,
      p_fence: queueItem._commercial_render_fence,
      p_wait: { ...result.output, timeout_days: result.timeoutDays },
    });
    if (error) throw error;
    return;
  }
  const enqueue = async (row: Record<string, unknown>) => {
    const { error } = await supabase.from("automation_queue").insert(row);
    if (error) throw error;
  };
  // ── vai_a (Go To): salta a un nodo specifico ignorando gli archi del grafo ──
  // Va prima del controllo "nessuna connessione": un nodo vai_a può non avere archi uscenti.
  if (result.isJump && result.jumpToNodeId) {
    // Il nodo destinazione deve esistere e appartenere a questo flow.
    const { data: targetNode } = await supabase
      .from("automation_nodes")
      .select("id")
      .eq("id", result.jumpToNodeId)
      .eq("flow_id", queueItem.flow_id)
      .maybeSingle();

    if (!targetNode) {
      await supabase
        .from("automation_enrollments")
        .update({ status: "completed", updated_at: new Date().toISOString() })
        .eq("id", queueItem.enrollment_id);
      await completeExecutionRun(supabase, queueItem.enrollment_id, "error", `vai_a: nodo destinazione ${result.jumpToNodeId} non trovato nel flow`);
      return;
    }

    // Backstop anti-loop: limita il numero totale di salti per iscrizione.
    const jumpCount = (Number(queueItem.context_json?._jump_count) || 0) + 1;
    if (jumpCount > 200) {
      await supabase
        .from("automation_enrollments")
        .update({ status: "completed", updated_at: new Date().toISOString() })
        .eq("id", queueItem.enrollment_id);
      await completeExecutionRun(supabase, queueItem.enrollment_id, "error", "vai_a: limite massimo di salti raggiunto (possibile loop nel flow)");
      return;
    }

    await enqueue({
      enrollment_id: queueItem.enrollment_id,
      flow_id: queueItem.flow_id,
      company_id: queueItem.company_id,
      current_node_id: result.jumpToNodeId,
      entity_id: queueItem.entity_id,
      entity_type: queueItem.entity_type,
      status: "pending",
      execute_at: new Date().toISOString(),
      context_json: { ...nextContext, _jump_count: jumpCount, jumped_from: node.id },
    });
    return;
  }

  // Get all connections from this node
  const { data: connections, error: connectionError } = await supabase
    .from("automation_connections")
    .select("*")
    .eq("flow_id", queueItem.flow_id)
    .eq("from_node_id", node.id);
  if (connectionError) throw connectionError;

  if (!connections || connections.length === 0) {
    // The worker checks ALL remaining branches after marking this step final.
    return;
  }

  // For branching nodes, filter connections by branch label
  let nextConns = connections;
  if (result.branch && (node.node_type === "condition" || node.node_type === "split")) {
    if (node.node_type === "split") {
      // executeSplit restituisce la lettera del ramo ("a", "b", "c"…); gli archi
      // sono etichettati "A", "B", "C" oppure "A: 60%".
      nextConns = connections.filter((c: AutomationConnection) => arcoDelRamo(c.label, result.branch));
    } else {
      // condition branches: il motore produce "yes"/"no", ma il builder salva
      // gli archi come "Sì"/"No" (i flussi AI/legacy come yes/no) → PRIMA il
      // match falliva su OGNI condizione disegnata nel builder e il flusso
      // terminava lì. Normalizza il label prima del confronto.
      const normBranch = (l: string | null) => {
        const v = String(l ?? "").trim().toLowerCase();
        if (v === "sì" || v === "si" || v === "yes" || v === "vero" || v === "true") return "yes";
        if (v === "no" || v === "falso" || v === "false") return "no";
        return v;
      };
      nextConns = connections.filter((c: AutomationConnection) => normBranch(c.label) === result.branch);
    }
    if (nextConns.length === 0) {
      // FIX ROUTING: il vecchio fallback "segui TUTTE le connessioni" faceva
      // proseguire il flusso sul ramo SBAGLIATO quando il ramo perdente non
      // aveva archi in uscita (es. condizione "no" che semplicemente finisce
      // lì → il contatto seguiva comunque il ramo "yes"). Ora: fallback SOLO
      // se nessun arco ha label (flussi legacy non etichettati); se i label
      // esistono ma il ramo non ha uscite, il flusso termina qui.
      const anyLabeled = connections.some((c: AutomationConnection) => !!c.label);
      if (!anyLabeled) {
        nextConns = connections;
      } else {
        // No output for this branch. Other branches may still be running.
        return;
      }
    }
  }

  // Handle wait_for_event: create a "waiting" queue item with timeout
  if (result.isWaiting) {
    const companyWaitScope=["company_whatsapp_locale_message_received","company_whatsapp_meta_message_received"].includes(String(result.awaitEvent))
      ? {await_provider:result.output?.await_provider,await_session_id:result.output?.await_session_id,wait_started_at:result.output?.wait_started_at}:{};
    const timeoutMs = (result.timeoutDays || 7) * 86400000;
    const timeoutAt = new Date(Date.now() + timeoutMs).toISOString();

    // Update enrollment status to "waiting"
    await supabase
      .from("automation_enrollments")
      .update({ status: "waiting", updated_at: new Date().toISOString() })
      .eq("id", queueItem.enrollment_id);

    // Crea l'item "waiting" con timeout. Rami: label "timeout" se presente;
    // FALLBACK sugli archi SENZA label (il builder disegna un solo arco non
    // etichettato → prima NESSUN item veniva creato e il flusso restava
    // bloccato in waiting per sempre, anche se l'evento arrivava).
    const timeoutConns = nextConns.filter((c: AutomationConnection) => c.label === "timeout");
    const waitConns = timeoutConns.length > 0
      ? timeoutConns
      : nextConns.filter((c: AutomationConnection) => !c.label);

    if (waitConns.length === 0) {
      // Nessuna uscita: attesa "terminale" — su timeout l'iscrizione si chiude.
      await enqueue({
        enrollment_id: queueItem.enrollment_id,
        flow_id: queueItem.flow_id,
        company_id: queueItem.company_id,
        current_node_id: node.id,
        entity_id: queueItem.entity_id,
        entity_type: queueItem.entity_type,
        status: "waiting",
        execute_at: timeoutAt,
        context_json: { ...nextContext, ...companyWaitScope, branch: "timeout", terminal_wait: true, await_event: result.awaitEvent, waiting_for: result.awaitEvent, wait_node_id: node.id },
      });
    } else {
      for (const conn of waitConns) {
        await enqueue({
          enrollment_id: queueItem.enrollment_id,
          flow_id: queueItem.flow_id,
          company_id: queueItem.company_id,
          current_node_id: conn.to_node_id,
          entity_id: queueItem.entity_id,
          entity_type: queueItem.entity_type,
          status: "waiting",
          execute_at: timeoutAt,
          context_json: { ...nextContext, ...companyWaitScope, branch: conn.label || "timeout", await_event: result.awaitEvent, waiting_for: result.awaitEvent, wait_node_id: node.id },
        });
      }
    }
    return;
  }

  // ── drip_sequenza: accoda i nodi successori `dripCount` volte a intervalli crescenti ──
  if (result.isDrip) {
    const count = result.dripCount || 1;
    const intervalMs = result.dripIntervalMs || 86400000;
    for (const conn of nextConns) {
      for (let step = 0; step < count; step++) {
        const executeAt = new Date(Date.now() + step * intervalMs).toISOString();
        await enqueue({
          enrollment_id: queueItem.enrollment_id,
          flow_id: queueItem.flow_id,
          company_id: queueItem.company_id,
          current_node_id: conn.to_node_id,
          entity_id: queueItem.entity_id,
          entity_type: queueItem.entity_type,
          status: "pending",
          execute_at: executeAt,
          context_json: { ...nextContext, branch: conn.label, drip_step: step + 1, drip_total: count },
        });
      }
    }
    return;
  }

  // Impostazioni del flusso: servono per la finestra oraria. Una sola lettura
  // per accodamento, non una per collegamento.
  const { data: flussoImp, error: windowError } = await supabase
    .from("automation_flows")
    .select("time_window_active, time_window_from, time_window_to, time_window_sabato, time_window_domenica, timezone")
    .eq("id", queueItem.flow_id)
    .eq("company_id", queueItem.company_id)
    .maybeSingle();
  if (windowError) throw windowError;
  if (!flussoImp) throw new Error("Impostazioni del flusso non disponibili per accodare il passo successivo");

  for (const conn of nextConns) {
    const grezzo = result.isDelay
      ? new Date(Date.now() + (result.delayMs || 0))
      : new Date();
    const executeAt = dentroLaFinestra(grezzo, flussoImp).toISOString();

    await enqueue({
      enrollment_id: queueItem.enrollment_id,
      flow_id: queueItem.flow_id,
      company_id: queueItem.company_id,
      current_node_id: conn.to_node_id,
      entity_id: queueItem.entity_id,
      entity_type: queueItem.entity_type,
      status: "pending",
      execute_at: executeAt,
      context_json: { ...nextContext, branch: conn.label },
    });
  }
}

// ────────────────────────────────────────────────────
// FILTER EVALUATION (basic)
// ────────────────────────────────────────────────────
function evaluateFilters(filters: any, payload: Record<string, any>, timeZone = "Europe/Rome"): boolean {
  return evaluateAutomationFilters(filters, payload, { timeZone });
}

// ────────────────────────────────────────────────────
// PROCESS TRIGGER EVENTS (from DB triggers)
// ────────────────────────────────────────────────────
async function processTriggerEvents(supabase: any) {
  // Timeouts must progress even on a quiet day with no incoming events.
  await processWaitingTimeouts(supabase);
  // Reconcile provider waits even when their reply event was consumed before
  // the wait existed. This path never calls the general trigger dispatcher.
  const { data: providerWaits, error: providerWaitError } = await supabase.rpc("commercial_automation_wait_candidates", {
    p_timeout: false, p_limit: 100,
  });
  if (providerWaitError) throw providerWaitError;
  for (const wait of providerWaits ?? []) {
    const { error } = await supabase.rpc("commercial_automation_whatsapp_wait", { p_company_id: wait.company_id, p_wait_id: wait.id, p_timeout: false });
    if (error) throw error;
  }
  const { data: events, error: eventReadError } = await supabase.rpc("commercial_automation_trigger_candidates", { p_limit: 100 });
  if (eventReadError) throw eventReadError;

  if (!events || events.length === 0) return;

  for (const evt of events) {
    // Presa in carico ATOMICA (19/09/2026): due giri sovrapposti leggevano lo
    // stesso evento e arruolavano/eseguivano due volte. Si segna subito come
    // preso; se la gestione fallisce si rimette in coda per il giro dopo.
    const token = crypto.randomUUID();
    const lease = async (operation: "claim" | "renew" | "finish" | "retry") => {
      const { data, error } = await supabase.rpc(`commercial_automation_trigger_${operation}`, { p_company: evt.company_id, p_event: evt.id, p_token: token });
      if (error) throw error;
      return data === true;
    };
    if (!await lease("claim")) continue;
    const guard = async () => { if (!await lease("renew")) throw new Error("Presa in carico dell’evento scaduta o revocata"); };
    try {
      // Check if any enrollments are waiting for this event
      const direct = await supabase.rpc("commercial_automation_trigger_is_direct", { p_company: evt.company_id, p_event: evt.id });
      if (direct.error) throw direct.error;
      if (direct.data !== true) await resolveWaitingEnrollments(supabase, evt, guard);

      await guard();
      await handleTrigger(supabase, {
        trigger_event: evt.trigger_event,
        company_id: evt.company_id,
        entity_id: evt.entity_id,
        entity_type: evt.entity_type,
        payload: evt.payload,
        source_event_id: evt.id,
        _triggerLeaseGuard: guard,
        _triggerLeaseToken: token,
      });

      if (!await lease("finish")) throw new Error("Esito dell’evento non confermato: presa in carico scaduta");
    } catch (err: any) {
      if(err instanceof CommercialScopeDenied) { await lease("finish");continue; } // Quarantine is a permanent final outcome.
      console.error(`Trigger event ${evt.id} error:`, err);
      // Keep the event and its original causal timestamp, but back off so a
      // complete batch of permanent failures cannot starve healthy triggers.
      await lease("retry");
    }
  }

}

// ────────────────────────────────────────────────────
// RESOLVE WAITING ENROLLMENTS (wait_for_event)
// ────────────────────────────────────────────────────
async function canResumeAutomationEnrollment(supabase: any, item: any): Promise<boolean> {
  const { data, error } = await supabase.from("automation_enrollments").select("status")
    .eq("id", item.enrollment_id).eq("company_id", item.company_id).eq("flow_id", item.flow_id).maybeSingle();
  if (error) throw error;
  return !!data && ["active", "waiting"].includes(data.status);
}

async function resolveWaitingEnrollments(supabase: any, evt: any, leaseGuard?: () => Promise<void>) {
  // Select matching runnable waits before the batch limit. Drain with a
  // stable keyset: closing the first page changes its rows, and marking the
  // source event processed must not discard matching waits beyond that page.
  let after: string | null = null;
  for (;;) {
    await leaseGuard?.();
    const { data: waitingItems, error: waitingError }: { data: any[] | null; error: unknown } = await supabase.rpc("commercial_automation_event_wait_candidates", {
      p_company: evt.company_id, p_entity: evt.entity_id, p_event: evt.trigger_event,
      p_after: after, p_limit: 100,
    });
    if (waitingError) throw waitingError;
    if (!waitingItems?.length) return;
    after = waitingItems[waitingItems.length - 1].id;

  for (const item of waitingItems) {
    const awaitEvent = item.context_json?.waiting_for || item.context_json?.await_event;
    if (awaitEvent !== evt.trigger_event) continue;
    if (item.context_json?.whatsapp_wait_source_id && ["company_whatsapp_locale_message_received", "company_whatsapp_meta_message_received"].includes(String(awaitEvent))) {
      const { error } = await supabase.rpc("commercial_automation_whatsapp_wait", {
        p_company_id: item.company_id, p_wait_id: item.id, p_timeout: false,
      });
      if (error) throw error;
      continue;
    }
    const eventScope = await resolveCommercialEventScope(supabase, {companyId:evt.company_id,entityType:evt.entity_type||"contact",entityId:evt.entity_id,payload:evt.payload||{},sourceEventId:evt.id});
    const queueGuard = await commercialQueueGuard(supabase,item.company_id,item.id);
    // A denied queue still reaches the transactional resolver so a matching
    // permanently revoked registration is finalized, never revived on regrant.
    if (queueGuard.allowed && !sameCommercialScope(queueGuard.scope,eventScope)) continue;
    if (!matchesCompanyWhatsappWait(item.context_json??{},evt)) continue;
    if (!await canResumeAutomationEnrollment(supabase, item)) continue;
    // Claim, successor inserts, sibling cancellation and enrollment completion
    // commit together. Errors leave the original wait retryable after a crash.
    await leaseGuard?.();
    const { error: transitionError } = await supabase.rpc("commercial_automation_resolve_wait", {
      p_company: item.company_id, p_wait: item.id, p_event: evt.id, p_timeout: false,
    });
    if (transitionError) throw transitionError;
  }
    if (waitingItems.length < 100) return;
  }
}

async function failWaitingTransition(supabase: any, item: any, error: unknown) {
  // A partially-enqueued branch must not be retried blindly (duplicate sends).
  console.error("[automation wait transition]", item.id, error);
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
  await markQueueItem(supabase, item.id, "failed", message);
  const { data, error: writeError } = await supabase.from("automation_enrollments")
    .update({ status: "failed", updated_at: new Date().toISOString() })
    .eq("id", item.enrollment_id).eq("company_id", item.company_id).eq("flow_id", item.flow_id)
    .in("status", ["active", "waiting"]).select("id");
  if (writeError) throw writeError;
  if (data?.length) await completeExecutionRun(supabase, item.enrollment_id, "error", message);
  const now = new Date().toISOString();
  const { error: deadLetterError } = await supabase.from("automation_dead_letter").insert({
    flow_id: item.flow_id, company_id: item.company_id, enrollment_id: item.enrollment_id,
    node_id: item.current_node_id, node_type: "action", entity_id: item.entity_id, entity_type: item.entity_type,
    context_json: item.context_json ?? {}, error_message: `Attesa non ripresa: ${message}`,
    attempts: (item.attempts ?? 0) + 1, first_failed_at: item.created_at ?? now, last_failed_at: now,
  });
  if (deadLetterError) console.error("Unable to record waiting transition error:", deadLetterError.message);
}

// ────────────────────────────────────────────────────
// PROCESS WAITING TIMEOUTS
// ────────────────────────────────────────────────────
async function processWaitingTimeouts(supabase: any) {
  const { data: timedOut, error: timeoutReadError } = await supabase.rpc("commercial_automation_wait_candidates", {
    p_timeout: true, p_limit: 50,
  });
  if (timeoutReadError) throw timeoutReadError;
  for (const item of timedOut ?? []) {
    if (item.context_json?.whatsapp_wait_source_id && ["company_whatsapp_locale_message_received", "company_whatsapp_meta_message_received"].includes(String(item.context_json?.waiting_for || item.context_json?.await_event))) {
      const { error } = await supabase.rpc("commercial_automation_whatsapp_wait", { p_company_id: item.company_id, p_wait_id: item.id, p_timeout: true });
      if (error) throw error;
      continue;
    }
    if (!await canResumeAutomationEnrollment(supabase, item)) continue;
    const { error } = await supabase.rpc("commercial_automation_resolve_wait", {
      p_company: item.company_id, p_wait: item.id, p_event: null, p_timeout: true,
    });
    if (error) throw error;
  }
}

// ────────────────────────────────────────────────────
// SEND EMAIL (real provider integration)
// ────────────────────────────────────────────────────
/**
 * Mittente scelto nelle Impostazioni dell'automazione (sender_name,
 * sender_email): letto al massimo una volta al minuto per flusso, non a ogni
 * email. Un errore di lettura non ferma l'invio: si usa l'ultimo valore noto.
 */
const mittentiDeiFlussi = new Map<string, { valore: { sender_name: string | null; sender_email: string | null } | null; letto: number }>();

async function mittenteDelFlusso(supabase: any, flowId: unknown, companyId: string) {
  if (typeof flowId !== "string" || !UUID_RE.test(flowId)) return null;
  const inCache = mittentiDeiFlussi.get(flowId);
  if (inCache && Date.now() - inCache.letto < 60_000) return inCache.valore;
  const { data, error } = await supabase
    .from("automation_flows")
    .select("sender_name, sender_email")
    .eq("id", flowId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) return inCache?.valore ?? null;
  const valore = data ? { sender_name: data.sender_name ?? null, sender_email: data.sender_email ?? null } : null;
  if (mittentiDeiFlussi.size > 500) mittentiDeiFlussi.clear();
  mittentiDeiFlussi.set(flowId, { valore, letto: Date.now() });
  return valore;
}

/**
 * I domini collegati dall'azienda: letti al massimo una volta al minuto. Se la
 * lettura fallisce non si ammette nessun dominio (l'email parte comunque, dal
 * mittente dell'azienda): meglio quello che un mittente non controllato.
 */
const dominiDelleAziende = new Map<string, { righe: any[]; letto: number }>();

async function dominiCollegati(supabase: any, companyId: string): Promise<any[]> {
  const inCache = dominiDelleAziende.get(companyId);
  if (inCache && Date.now() - inCache.letto < 60_000) return inCache.righe;
  const { data, error } = await supabase
    .from("company_email_domains")
    .select("domain, is_active, ee_spf_verified, ee_dkim_verified, resend_status, sg_cname_1_valid, sg_cname_2_valid, sg_cname_3_valid")
    .eq("company_id", companyId);
  if (error) return [];
  if (dominiDelleAziende.size > 500) dominiDelleAziende.clear();
  dominiDelleAziende.set(companyId, { righe: data ?? [], letto: Date.now() });
  return data ?? [];
}

function pianoMarketingScaduto(provider: string, status: number, body: unknown): boolean {
  return provider === "elastic_email" && status === 400 &&
    typeof body === "object" && body !== null && "MessageID" in body &&
    body.MessageID === "plan_expired_for_campaign";
}

async function executeSendEmail(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string, queueItem?: any, idFlusso: unknown = queueItem?.flow_id) {
  // A transport failure after provider handoff is not proof of rejection.
  let providerMayHaveAccepted = false;
  const uncertain = () => ({
    success: false, manualReviewRequired: true,
    output: { action: "send_email", held: true, requires_review: true },
    error: "Consegna email non confermata: verifica il registro prima di riprovare",
  });
  try {
    if(!queueItem?.id)throw new Error("Coda automazione richiesta");
    if(!Object.prototype.hasOwnProperty.call(queueItem,"_commercial_render_fence"))queueItem._commercial_render_fence=await commercialRenderFence(supabase,companyId,queueItem.id);
    cfg = normalizeAutomationEmailConfig(cfg);
    // Automazione su una COMMESSA (benvenuto, fattura, data di posa, saldo):
    // l'entità è l'ordine, non un contatto marketing. Prima si cercava l'id
    // dell'ordine fra i contatti e ogni invio falliva «Contact has no email».
    const suCommessa = queueItem?.entity_type === "order";
    const commessa = suCommessa ? await caricaContestoCommessa(supabase, entityId, companyId) : null;
    if (suCommessa && !commessa) {
      return { success: false, error: "Commessa non trovata (o di un'altra azienda)" };
    }

    let contact: any;
    if (commessa) {
      contact = commessa.contatto;
    } else {
      contact = await resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem);
    }
    const conVariabili = (t: string, html = false) => (commessa ? sostituisciVariabiliCommessa(t, html ? Object.fromEntries(Object.entries(commessa.variabili).map(([key, value]) => [key, escapeEmailValue(value)])) : commessa.variabili) : t);
    const resolveEmailText = (text: string, html = false) => resolveContactText(supabase, conVariabili(text, html), contact, companyId, { queueItem, entityId, html, strict: true });

    if (!contact?.email && !(typeof cfg.email_to === "string" && cfg.email_to.trim())) {
      return { success: false, error: commessa ? "Il cliente della commessa non ha un indirizzo email" : "Contact has no email address" };
    }
    contact ??= { id: entityId, email: "", first_name: "", last_name: "" };
    // L'opt-out marketing vale per i contatti: al cliente di una commessa si
    // scrive per il lavoro in corso (email di servizio).
    if (!commessa && (contact.unsubscribed || contact.optout_email || contact.opt_out)) {
      return { success: false, error: "Contact has opted out of email", fermaIscrizione: "il contatto si è tolto dalla lista email" };
    }

    // Stream: le email di commessa sono di servizio, non promozionali.
    const stream = cfg.stream || (commessa ? "transactional" : "marketing");
    // Casella dell'azienda scelta nel nodo: l'email parte da lì (e resta nella
    // sua posta inviata) invece che dal dominio di piattaforma.
    if (cfg.casella_id && !UUID_RE.test(String(cfg.casella_id))) return { success: false, error: "ID della casella email non valido: scegli nuovamente il mittente" };
    const casellaId = cfg.casella_id || null;
    // `stream` dice che email è (consenso, crediti, disiscrizione). A spedire è
    // sempre Elastic, anche per quelle di servizio: da Resend escono solo le
    // email di accesso (_shared/canaleEmail.ts, 23/12/2026).
    const settings = await loadProviderSettings("marketing");
    const opzioniProvider = {
      stream: "marketing" as const,
      disableNativeTracking: true,
      elasticTransactionalClass: stream === "transactional" ? true : undefined,
    };

    if (!casellaId && !settings.apiKey) {
      return { success: false, error: "No API key configured for marketing email provider" };
    }

    // Destinatario override (campo "destinatario" del builder, con supporto
    // {{placeholder}}): PRIMA era ignorato e si inviava sempre al contatto.
    // Default (vuoto o uguale) = email del contatto, comportamento invariato.
    let toAddress: string = contact?.email ?? "";
    if (typeof cfg.email_to === "string" && cfg.email_to.trim() !== "") {
      const resolvedTo = (await resolveEmailText(cfg.email_to)).trim();
      if (resolvedTo && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(resolvedTo)) {
        toAddress = resolvedTo;
      } else {
        return { success: false, error: "Il destinatario configurato non è un indirizzo email valido" };
      }
    }
    if (!toAddress) {
      return { success: false, error: "Nessun indirizzo email a cui scrivere" };
    }
    const toAddresses = emailAddressList(toAddress);
    if (toAddresses.length !== 1) return { success: false, error: "Configura un solo destinatario principale valido" };
    toAddress = toAddresses[0];
    const cc = emailAddressList(await resolveEmailText(String(cfg.cc ?? ""))).filter(address => address !== toAddress);
    // Tracking, replies and opt-out must belong to the actual recipient, not
    // to a different source contact whose variables happen to be used here.
    let recipientContact = contact;
    if (!commessa && toAddress !== String(contact.email ?? "").trim().toLowerCase()) {
      const { data: recipients, error } = await supabase.from("marketing_contacts").select("id, email, unsubscribed, optout_email, opt_out")
        .eq("company_id", companyId).is("deleted_at", null).ilike("email", toAddress.replace(/[\\%_]/g, "\\$&")).limit(2);
      if (error) throw error;
      if (stream === "marketing" && recipients?.length !== 1) return { success: false, error: "Il destinatario marketing deve corrispondere a un solo contatto dell’azienda, per gestire consenso e disiscrizione" };
      recipientContact = recipients?.length === 1 ? recipients[0] : null;
      if (recipientContact?.unsubscribed || recipientContact?.optout_email || recipientContact?.opt_out) return { success: false, error: "Il destinatario scelto non vuole ricevere email" };
    }
    if (!casellaId && cc.length && stream === "marketing" && ["elastic_email", "elasticemail"].includes(settings.provider)) {
      return { success: false, error: "Il canale marketing di sistema non supporta CC. Per inviare copie usa una casella aziendale collegata." };
    }
    if (cc.length) {
      const { data: ccContacts, error } = await supabase.from("marketing_contacts").select("email, unsubscribed, optout_email, opt_out")
        .eq("company_id", companyId).in("email", cc);
      if (error) throw error;
      if (ccContacts?.some((recipient: any) => recipient.unsubscribed || recipient.optout_email || recipient.opt_out)) return { success: false, error: "Un destinatario in CC non vuole ricevere email" };
    }

    const suppressed = await getSuppressedEmailMap(
      supabase,
      [toAddress, ...cc],
      companyId,
      stream,
    );
    if ([toAddress, ...cc].some(address => suppressed.has(normalizeEmailAddress(address)))) {
      return { success: false, error: "Contact is suppressed for this email stream", fermaIscrizione: "l'indirizzo email rimbalza o ci ha segnalati come spam" };
    }

    // Build email content
    let html = cfg.email_body || cfg.html || "";
    let subject = cfg.email_subject || cfg.subject || "";

    // ── Modello salvato ────────────────────────────────────────────────────
    // Il nodo può puntare a un modello dell'azienda invece di portarsi dietro
    // il testo: così una sequenza di dieci email si corregge in un posto solo.
    // Il modello VINCE sul testo del nodo (che resta come copia di scorta se
    // il modello è stato cancellato nel frattempo).
    if (cfg.template_id) {
      const { data: modello, error: templateError } = await supabase
        .from("email_templates")
        .select("subject, html_content")
        .eq("id", cfg.template_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (templateError) throw templateError;
      if (modello?.html_content) {
        html = modello.html_content;
        subject = modello.subject || subject;
      } else {
        return { success: false, error: "Modello email non trovato (o di un'altra azienda)" };
      }
    }

    // ── TEST A/B ───────────────────────────────────────────────────────────
    // Si attiva da solo quando esiste una variante B: un oggetto alternativo
    // (`oggetto_b`) e/o un corpo alternativo (`corpo_b`). Si spegne con
    // `ab_attivo: false`.
    //
    // La scelta è DETERMINISTICA su (contatto + nodo), non casuale, per due
    // motivi concreti: se l'invio viene ritentato la persona riceve la stessa
    // variante invece di due email diverse, e ogni email della sequenza fa il
    // suo test indipendente invece di trascinarsi la scelta della prima.
    const oggettoB = cfg.oggetto_b ?? cfg.email_subject_b ?? null;
    const corpoB = cfg.corpo_b ?? cfg.email_body_b ?? null;
    let variante: "A" | "B" | null = null;
    if (!cfg.template_id && cfg.ab_attivo !== false && (oggettoB || corpoB)) {
      // Seme = contatto + oggetto A (quello di partenza, prima di sostituirlo):
      // identifica l'email dentro la sequenza senza dipendere dall'id del nodo,
      // che a questo punto del motore non è disponibile.
      const seme = `${contact.id}:${cfg.email_subject ?? cfg.oggetto ?? cfg.subject ?? ""}`;
      let h = 0;
      for (let i = 0; i < seme.length; i++) h = ((h << 5) - h + seme.charCodeAt(i)) | 0;
      variante = Math.abs(h) % 2 === 0 ? "A" : "B";
      if (variante === "B") {
        if (oggettoB) subject = String(oggettoB);
        if (corpoB) html = String(corpoB);
      }
    }

    // Personalizzazione completa: {{contatto.X}} (picker IT), {{contact.X}} (EN),
    // nomi nudi e CAMPI PERSONALIZZATI. Anche l'oggetto viene personalizzato.
    // Le variabili di commessa ({{commessa.x}}, {{cliente.x}}, {{azienda.x}})
    // vanno per prime: le altre regole non le conoscono.
    if (!String(subject).trim() || emailContentEmpty(html)) return { success: false, error: "Compila oggetto e corpo dell’email prima dell’invio" };
    html = await resolveEmailText(String(html), true);
    subject = await resolveEmailText(String(subject));
    const unresolved = [...emailTokens(subject), ...emailTokens(html).filter(key => key !== "unsubscribe_url")];
    if (unresolved.length) return { success: false, error: `Variabili email non disponibili: ${Array.from(new Set(unresolved)).join(", ")}` };
    if (!subject.trim() || emailContentEmpty(html)) return { success: false, error: "Oggetto o testo risultano vuoti dopo la compilazione delle variabili" };
    subject = subject.replace(/[\r\n]/g, " ");
    // «Ciao {{contatto.first_name}},» con il nome vuoto usciva «Ciao ,».
    html = senzaSpazioPrimaDellaVirgola(html);
    subject = senzaSpazioPrimaDellaVirgola(subject);
    const branded = await brandEmailBody(supabase, companyId, html, subject);
    html = branded.html;

    // Fattura della commessa in allegato (nodo «allega la fattura»): l'ultima
    // caricata in «Fatture e pagamenti» (vedi scegliFatturaDaAllegare). Se
    // manca, non si manda un'email che dice «in allegato la fattura» senza fattura.
    let fattura: { file_name: string; file_url: string; file_type: string | null; file_size: number | null } | null = null;
    if (cfg.allega_fattura_commessa === true || cfg.allega_fattura_commessa === "true") {
      if (!commessa) {
        return { success: false, error: "«Allega la fattura» funziona solo sulle automazioni di commessa" };
      }
      fattura = commessa.fattura;
      if (!fattura) {
        return { success: false, error: "Nessuna fattura nei documenti della commessa: caricala nella cartella «Fatture e pagamenti» e rilancia" };
      }
    }

    // Mittente: prima il passo, poi le Impostazioni dell'automazione, campo per
    // campo (vedi _shared/mittenteAutomazione.ts). Tutto vuoto = come prima.
    const mittenteScelto = mittenteDelPasso(cfg, await mittenteDelFlusso(supabase, idFlusso, companyId));
    // Dal provider (condiviso fra le aziende) si spedisce solo dai domini che
    // QUESTA azienda ha collegato e verificato: vedi mittenteAutomazione.ts.
    // Dalla casella collegata l'indirizzo è quello della casella, non questo.
    const mittente = casellaId || !mittenteScelto.email
      ? mittenteScelto
      : soloDominiDellAzienda(mittenteScelto, dominiAmmessi(await dominiCollegati(supabase, companyId), "marketing"));
    if (mittenteScelto.email && !mittente.email && !casellaId) {
      console.warn(`[process-automation] mittente ${mittenteScelto.email} scartato: il dominio non è fra quelli verificati dell'azienda ${companyId}`);
    }

    if (casellaId) {
      // Anche dalla casella collegata, un'email a un contatto deve poter dire
      // «esci qui»: prima {{unsubscribe_url}} restava scritto così nel testo
      // (19/09/2026, sequenza «Download Risorse — PDF Vendita» che parte da
      // info@ perché il canale marketing è scaduto).
      if (!commessa && recipientContact && /\{\{\s*unsubscribe_url\s*\}\}/.test(html)) {
        const urlUscita = await appendTrackingSig(
          `${Deno.env.get("SUPABASE_URL")!}/functions/v1/email-tracking?type=automation_unsub&rid=${recipientContact.id}&co=${companyId}`,
          { co: companyId, rid: recipientContact.id, type: "automation_unsub" },
        );
        html = html.replace(/\{\{\s*unsubscribe_url\s*\}\}/g, () => urlUscita);
      }
      if (emailTokens(html).length) return { success: false, error: "Il link di disiscrizione richiede un destinatario marketing identificato" };
      return await inviaDaCasellaAzienda(supabase, {
        casellaId, companyId, toAddress, subject, html,
        commercialQueueId:queueItem.id,commercialRenderFence:queueItem._commercial_render_fence,
        cc,
        fattura,
        orderId: commessa ? entityId : null,
        // «Da nome» del nodo (o delle Impostazioni): senza, il nome è quello
        // del profilo di chi ha collegato la casella (e «flo.andriciuc Admin»
        // non passava il filtro). L'indirizzo resta quello della casella.
        fromName: mittente.nome,
      });
    }

    // Inject tracking pixel and unsubscribe link for marketing emails.
    // SEC: link firmati HMAC (vedi emailTrackingSignature.ts). L'URL di unsub
    // firmato è riusato sotto nell'header List-Unsubscribe per coerenza.
    let automationUnsubUrl = "";
    if (stream === "marketing") {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const openPixelUrl = await appendTrackingSig(
        `${supabaseUrl}/functions/v1/email-tracking?type=automation_open&rid=${recipientContact.id}&co=${companyId}`,
        { co: companyId, rid: recipientContact.id, type: "automation_open" },
      );
      automationUnsubUrl = await appendTrackingSig(
        `${supabaseUrl}/functions/v1/email-tracking?type=automation_unsub&rid=${recipientContact.id}&co=${companyId}`,
        { co: companyId, rid: recipientContact.id, type: "automation_unsub" },
      );
      const trackingPixel = `<img src="${openPixelUrl}" width="1" height="1" style="display:none" alt="" />`;

      // Inject pixel before </body> or at end
      if (html.includes("</body>")) {
        html = html.replace("</body>", `${trackingPixel}</body>`);
      } else {
        html += trackingPixel;
      }

      // Inject unsubscribe link if placeholder exists
      html = html.replace(/\{\{\s*unsubscribe_url\s*\}\}/g, () => automationUnsubUrl);
    }
    if (emailTokens(html).length) return { success: false, error: "Il link di disiscrizione è disponibile soltanto per email marketing" };

    const safeFromName = sanitizeFromName(mittente.nome);
    // Solo il nome, senza indirizzo: va sull'indirizzo dell'azienda (prima il
    // nome veniva scartato e restava quello dell'azienda).
    const resolvedSender = mittente.email
      ? null
      : await resolveSender(companyId, "marketing", supabase, { nome: safeFromName, senzaSuffisso: stream === "transactional" }).catch(() => null);
    // Reply GHL-style: Reply-To = indirizzo unico del contatto (attivo solo se
    // email_reply_domain è configurato) → la risposta rientra nel CRM in
    // tempo reale via edge email-inbound-reply, senza caselle collegate.
    // Il cliente di una commessa non è un contatto CRM: risponde all'azienda.
    const routeReplyTo = commessa || !recipientContact ? null : await getReplyAddress(supabase, companyId, recipientContact.id, queueItem?.context_json?._commercial_scope ?? null);
    const fromAddress = mittente.email
      ? safeFromName ? `${safeFromName} <${mittente.email}>` : mittente.email
      : resolvedSender?.from ?? settings.fromDefault;
    const providerDomain = mittente.email
      ? mittente.email.split("@").pop() ?? null
      : resolvedSender?.domain ?? settings.domain ?? null;

    // Validate/download attachments before charging: a missing file must not consume credits.
    const allegatiProvider = fattura ? [await scaricaAllegatoBase64(supabase, fattura)] : undefined;
    if (!queueItem?.id || !await commercialActionAllowed(supabase,companyId,queueItem.id,cfg)) return {success:false,error:"Accesso commerciale revocato prima dell’invio"};
    const messaggio = {
      from: fromAddress,
      replyTo: routeReplyTo ?? resolvedSender?.replyTo,
      to: [toAddress],
      cc: cc.length ? cc : undefined,
      subject,
      html,
      attachments: allegatiProvider,
      headers: stream === "marketing"
        ? {
            // SEC: stesso URL di unsub firmato HMAC iniettato nel corpo.
            "List-Unsubscribe": `<${automationUnsubUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : undefined,
    };
    if((await commercialDatabaseMode(supabase)).restricted){
      return await executeCommercialPlatformEmail(supabase,{companyId,queueId:queueItem.id,renderFence:queueItem._commercial_render_fence,message:{...messaggio,stream,domain:providerDomain??undefined}},{
        price:async()=>{const {data,error}=await supabase.from("platform_settings").select("value").eq("key","credits_email_price_per_email").maybeSingle();if(error)throw error;return data?.value==null?0.003:Number(data.value);},
        charge:async(cost,metadata)=>{const result=await supabase.rpc("commercial_automation_email_charge",{p_company_id:companyId,p_queue_id:queueItem.id,p_outbox_id:metadata.outbox_id,p_attempt_id:metadata.attempt_id,p_cost:cost});if(result.error||result.data?.charged!==true||result.data?.refunded!==false)throw new Error("Addebito email non confermato");return result.data;},
        refund:async(_cost,metadata)=>{const result=await supabase.rpc("commercial_automation_email_refund",{p_company_id:companyId,p_queue_id:queueItem.id,p_outbox_id:metadata.outbox_id,p_attempt_id:metadata.attempt_id});if(result.error||result.data?.refunded!==true)throw new Error("Rimborso email non confermato");return result.data;},
        send:(message,options)=>sendViaProviderWithFailover("marketing",settings,message,{...options,...opzioniProvider}),
      });
    }
    // Deduct 1 credit for marketing emails (1 credit = cost per email from platform_settings)
    let deductedEmailCost = 0;
    if (stream === "marketing") {
      try {
        // Get price per email from platform_settings
        const { data: priceSetting } = await supabase
          .from("platform_settings")
          .select("value")
          .eq("key", "credits_email_price_per_email")
          .maybeSingle();
        const costPerEmail = parseFloat(priceSetting?.value || "0.003");

        await deductEmailCredits(companyId, costPerEmail, {
          description: queueItem?.context_json?._commercial_scope ? "Email del canale riservato" : `Automazione email: ${subject}`,
          metadata: { contact_id: contact.id, stream, automation: true },
        });
        deductedEmailCost = costPerEmail;
      } catch (creditErr: any) {
        console.warn(`Credit deduction failed for company ${companyId}:`, creditErr.message);
        return { success: false, error: "Credito email non disponibile: invio non eseguito" };
      }
    }

    const operationKey = `automation-${companyId}-${queueItem.id}`;
    providerMayHaveAccepted = true;
    let result = await sendViaProviderWithFailover("marketing", settings, messaggio, {
      ...opzioniProvider,
      idempotencyKey: operationKey,
      domain: providerDomain ?? undefined,
      beforeAttempt:()=>assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence),
    });

    // Mittente rifiutato dal provider (Elastic: «From email address: "…" not
    // allowed»): l'indirizzo non è abilitato, ritentarlo non serve e il
    // contatto resterebbe senza email. Si riprova UNA volta col mittente di
    // piattaforma, tenendo il nome di chi scrive e l'indirizzo per le
    // risposte, come fa da sempre l'avviso interno. Vedi
    // mittenteRifiutatoDalProvider in _shared/sequenzaContatto.ts.
    // Il mittente di piattaforma è quello di riserva del marketing, verificato
    // su Elastic: settings.fromDefault (noreply@ediliziaincloud.it) non lo è, e
    // il secondo tentativo veniva rifiutato come il primo.
    let mittenteDiRipiego: string | null = null;
    const condiviso = !result.ok && mittenteRifiutatoDalProvider(result.status, result.body)
      ? (await resolveSender(null, "marketing", supabase, { senzaSuffisso: true }).catch(() => null))?.from ?? settings.fromDefault
      : null;
    if (condiviso && soloIndirizzo(fromAddress) !== soloIndirizzo(condiviso)) {
      const diRiserva = mittenteDiRiserva(safeFromName || resolvedSender?.fromName, condiviso);
      console.warn(`[process-automation] mittente ${soloIndirizzo(fromAddress)} rifiutato dal provider (${result.status}): riprovo da ${soloIndirizzo(diRiserva)}`);
      const secondoTentativo = await sendViaProviderWithFailover("marketing", settings, { ...messaggio, from: diRiserva }, {
        ...opzioniProvider,
        idempotencyKey: operationKey + "-sender",
        domain: settings.domain ?? undefined,
        beforeAttempt:()=>assertCommercialRenderFence(supabase,companyId,queueItem.id,queueItem._commercial_render_fence),
      });
      mittenteDiRipiego = diRiserva;
      result = secondoTentativo;
    }

    if (!result.ok && (!result.status || result.status >= 500 || result.status === 408 || result.status === 409)) {
      // Fermo in attesa di una persona: nel registro deve esserci, il messaggio manda lì a guardare.
      await logEmailDelivery(supabase, {
        company_id: companyId, recipient: toAddress, subject, template_name: "automation_send", status: "failed",
        provider: result.providerUsed ?? settings.provider, stream, provider_id: result.providerMessageId ?? null,
        error_message: `Consegna non confermata dal provider (${result.status || "nessuna risposta"}): potrebbe essere partita`,
        cost_eur: 0, charged_eur: 0, from_email: soloIndirizzo(mittenteDiRipiego ?? fromAddress),
        metadata: { _commercial_scope: queueItem?.context_json?._commercial_scope, contact_id: contact.id, automation: true, esito_incerto: true },
      });
      return uncertain();
    }
    providerMayHaveAccepted = result.ok;
    if (!result.ok && deductedEmailCost > 0) {
      await addEmailCredits(companyId, deductedEmailCost, "refund", {
        description: queueItem?.context_json?._commercial_scope ? "Rimborso email del canale riservato" : `Rimborso automazione email fallita: ${subject}`,
        metadata: { contact_id: contact.id, stream, automation: true, provider_status: result.status },
        adminClient: supabase,
      }).catch((refundErr) => {
        console.error("[process-automation] email refund failed:", refundErr);
      });
    }

    // Mirror to unified email_delivery_log for SuperAdmin P&L/audit
    await logEmailDelivery(supabase, {
      company_id: companyId,
      recipient: toAddress,
      subject,
      template_name: "automation_send",
      status: result.ok ? "sent" : "failed",
      provider: result.providerUsed ?? settings.provider,
      stream,
      provider_id: result.providerMessageId ?? null,
      error_message: result.ok ? undefined : JSON.stringify(result.body),
      cost_eur: 0,
      charged_eur: 0,
      // La variante finisce nel registro: senza, un test A/B produce due
      // email diverse e nessun modo di sapere quale ha reso di piu'.
      from_email: soloIndirizzo(mittenteDiRipiego ?? fromAddress),
      metadata: {
        _commercial_scope:queueItem?.context_json?._commercial_scope, contact_id: contact.id, automation: true,
        // Da quale mittente è partita davvero: senza, capire perché un invio
        // è stato rifiutato (o da dove è uscito) voleva dire indovinare.
        from_address: mittenteDiRipiego ?? fromAddress,
        ...(mittenteDiRipiego ? { ripiego_mittente: soloIndirizzo(fromAddress) } : {}),
        // Il modello usato: Conversazioni ci legge il testo dell'email
        // (il registro degli invii tiene solo l'oggetto).
        ...(cfg.template_id ? { template_id: String(cfg.template_id) } : {}),
        ...(commessa ? { order_id: entityId, allegato: fattura?.file_name ?? null } : {}),
        ...(variante ? { ab_variant: variante } : {}),
      },
    });

    // Riprovare subito non rinnova il piano. Conserva il rifiuto dopo log e rimborso.
    const provider = result.providerUsed ?? settings.provider;
    if (!result.ok && pianoMarketingScaduto(provider, result.status, result.body)) {
      return {
        success: false,
        permanentFailure: true,
        error: "Piano marketing Elastic Email scaduto (plan_expired_for_campaign)",
        output: { action: "send_email", provider, status: result.status, pianoMarketingScaduto: true },
      };
    }

    // Fire-and-forget auto-topup check after marketing send
    if (stream === "marketing") {
      try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
        fetch(`${supabaseUrl}/functions/v1/auto-topup-check`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${anonKey}`,
          },
          body: JSON.stringify({ company_id: companyId }),
        }).catch(() => { /* intentionally ignored */ });
      } catch { /* intentionally ignored */ }
    }

    // Provider occupato o giù: si riprova tra mezz'ora (fino a un giorno)
    // invece di chiudere l'iscrizione. Vedi invioEmailDaRimandare.
    if (!result.ok && invioEmailDaRimandare(result.status, stream)) {
      return {
        success: false,
        defer: true,
        deferMinutes: MINUTI_RINVIO_EMAIL,
        error: `Provider returned ${result.status}: invio rimandato di ${MINUTI_RINVIO_EMAIL} minuti`,
      };
    }

    return {
      success: result.ok,
      output: { action: "send_email", provider: result.providerUsed ?? settings.provider, status: result.status },
      permanentFailure: !result.ok && [400, 401, 403, 422].includes(result.status),
      error: result.ok ? undefined : `Provider returned ${result.status}`,
    };
  } catch (err: any) {
    if (providerMayHaveAccepted) return uncertain();
    return { success: false, error: err.message };
  }
}

// ────────────────────────────────────────────────────
// EMAIL DI COMMESSA: contesto, allegato, casella dell'azienda
// ────────────────────────────────────────────────────

/** Cliente, variabili e fattura di una commessa, per le email di servizio. */
async function caricaContestoCommessa(supabase: any, orderId: string, companyId: string) {
  if (!UUID_RE.test(String(orderId))) return null;
  const { data: ordine } = await supabase
    .from("orders")
    .select("id, company_id, customer_id, current_status_id, order_code, description, total_amount, deposit_amount, balance_amount, expected_date, work_start_date, indirizzo_lavori, work_address, client_name, client_email, client_phone")
    .eq("id", orderId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (!ordine) return null;

  const [clienteRes, aziendaRes, anagraficaRes, faseRes, fileRes] = await Promise.all([
    ordine.customer_id
      ? supabase.from("profiles").select("id, first_name, last_name, email, phone").eq("id", ordine.customer_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("companies").select("name, business_name, email, phone, bank_iban").eq("id", companyId).maybeSingle(),
    supabase.from("anagrafica_azienda").select("ragione_sociale, iban_principale, intestatario_conto, telefono, email").eq("company_id", companyId).maybeSingle(),
    ordine.current_status_id
      ? supabase.from("order_statuses").select("name").eq("id", ordine.current_status_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("order_attachments")
      .select("id, folder_id, file_name, file_url, file_type, file_size, created_at")
      .eq("order_id", orderId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const cliente = clienteRes.data as { id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null } | null;
  const azienda = aziendaRes.data as Record<string, string | null> | null;
  const anagrafica = anagraficaRes.data as Record<string, string | null> | null;

  const variabili = costruisciVariabiliCommessa({
    ordine,
    cliente,
    fase: (faseRes.data as { name?: string } | null)?.name ?? null,
    azienda: {
      nome: anagrafica?.ragione_sociale || azienda?.business_name || azienda?.name || null,
      email: anagrafica?.email || azienda?.email || null,
      telefono: anagrafica?.telefono || azienda?.phone || null,
      iban: anagrafica?.iban_principale || azienda?.bank_iban || null,
      intestatario_conto: anagrafica?.intestatario_conto || null,
    },
  });

  const folderIds=[...new Set((fileRes.data??[]).map((file:any)=>file.folder_id).filter((id:unknown):id is string=>typeof id==='string'&&UUID_RE.test(id)))];
  const folders=folderIds.length?await supabase.from("order_document_folders").select("id,nome").eq("company_id",companyId).in("id",folderIds):{data:[]};
  if(folders.error)throw new Error("Cartelle dei documenti non disponibili");
  const folderNames=new Map<string,string>((folders.data??[]).map((folder:any):[string,string]=>[String(folder.id),String(folder.nome??"")]));
  const file = ((fileRes.data ?? []) as Array<Record<string, any>>).map((f) => ({
    file_name: String(f.file_name ?? ""),
    file_url: String(f.file_url ?? ""),
    file_type: (f.file_type as string | null) ?? null,
    file_size: (f.file_size as number | null) ?? null,
    created_at: String(f.created_at ?? ""),
    cartella: folderNames.get(f.folder_id)??null,
  })).filter((f) => f.file_url);

  return {
    // Forma «contatto» per le regole di personalizzazione esistenti ({{nome}}…).
    contatto: {
      id: cliente?.id ?? ordine.id,
      email: variabili["cliente.email"] || null,
      first_name: variabili["cliente.nome"],
      last_name: variabili["cliente.cognome"],
      phone: variabili["cliente.telefono"],
      address: variabili["commessa.indirizzo"],
    },
    variabili,
    fattura: scegliFatturaDaAllegare(file),
  };
}

/** «a@b.it, c@d.it» → indirizzi validi, senza doppioni. */
function listaEmail(raw: string): string[] {
  return Array.from(new Set(
    raw.split(/[,;\s]+/).map((s) => s.trim()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)),
  ));
}

async function scaricaAllegatoBase64(
  supabase: any,
  f: { file_name: string; file_url: string; file_type: string | null },
): Promise<{ filename: string; content: string; type: string }> {
  const { data, error } = await supabase.storage.from("order-attachments").download(f.file_url);
  if (error || !data) throw new Error(`Non riesco a leggere la fattura «${f.file_name}»: ${error?.message ?? "file mancante"}`);
  const buf = new Uint8Array(await data.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 1024) bin += String.fromCharCode(...buf.subarray(i, i + 1024));
  return { filename: f.file_name, content: btoa(bin), type: f.file_type || "application/pdf" };
}

/**
 * Invio dalla casella collegata dall'azienda (Impostazioni › Posta): riga in
 * email_outbox intestata al proprietario della casella, poi email-send, lo
 * stesso percorso dei solleciti. L'email resta nella posta inviata vera.
 */
async function pauseCommercialEmailReview(supabase:any,item:any,error:string){
  const now=new Date().toISOString();
  const paused=await supabase.from("automation_enrollments").update({status:"paused",updated_at:now}).eq("id",item.enrollment_id).eq("company_id",item.company_id).eq("flow_id",item.flow_id).in("status",["active","waiting"]);
  if(paused.error)throw paused.error;
  const pending=await supabase.from("automation_queue").update({status:"pending",execute_at:new Date(Date.now()+5*60000).toISOString(),last_error:error,updated_at:now}).eq("id",item.id).eq("company_id",item.company_id).eq("status","processing");
  if(pending.error)throw pending.error;
}

async function inviaDaCasellaAzienda(supabase: any, p: {
  casellaId: string;
  companyId: string;
  toAddress: string;
  subject: string;
  html: string;
  cc: string[];
  fattura: { file_name: string; file_url: string; file_type: string | null; file_size: number | null } | null;
  orderId: string | null;
  fromName?: string | null;
  commercialQueueId?:string;commercialRenderFence?:unknown;
}) {
  const { data: conn } = await supabase
    .from("email_oauth_connections")
    .select("id, user_id, company_id, status, email_address")
    .eq("id", p.casellaId)
    .maybeSingle();
  if (!conn || conn.company_id !== p.companyId) {
    return { success: false, error: "Casella email non trovata (o di un'altra azienda)" };
  }
  if (conn.status !== "active") {
    return { success: false, error: `La casella ${conn.email_address} non è collegata: ricollegala da Impostazioni › Posta` };
  }

  const draft={
    oauth_connection_id: conn.id,
    to_emails: [p.toAddress],cc_emails:p.cc,subject:p.subject,body_html:p.html,
    commercial_render_fence:p.commercialRenderFence,
    // eslint-disable-next-line no-control-regex -- no header control characters
    from_name: p.fromName ?p.fromName.replace(/[\x00-\x1F\x7F]/g,"").trim().slice(0,78)||null:null,
    attachments:p.fattura?[{filename:p.fattura.file_name,mime:p.fattura.file_type||"application/pdf",size:p.fattura.file_size??undefined,storage_path:p.fattura.file_url,bucket:"order-attachments"}]:[],
  };
  const restricted=(await commercialDatabaseMode(supabase)).restricted;
  const result=restricted
    ? await supabase.rpc("commercial_automation_email_outbox",{p_company_id:p.companyId,p_queue_id:p.commercialQueueId,p_input:draft})
    : await supabase.from("email_outbox").insert({...draft,company_id:p.companyId,user_id:conn.user_id,commercial_source_queue_id:p.commercialQueueId??null,status:"draft"}).select("id").maybeSingle();
  const ob=result.data;
  if(result.error||!ob?.id)return {success:false,error:`Coda email: ${result.error?.message??"riga non creata"}`};
  if(restricted){
    if(ob.status==="sent")return {success:true,output:{action:"send_email",via:"casella",casella:conn.email_address,outbox_id:ob.id,alreadySent:true}};
    if(ob.commercial_delivery_unknown!==false||!["draft","queued","failed"].includes(ob.status))return {success:false,manualReviewRequired:true,output:{action:"send_email",outbox_id:ob.id,held:true,requires_review:true},error:"Consegna email non confermata: verifica l’invio esistente prima di riprovare"};
  }

  const daVerificare = () => { return {success:false,manualReviewRequired:true,output:{action:"send_email",outbox_id:ob.id,held:true,requires_review:true},error:"Consegna email non confermata: verifica l’invio esistente prima di riprovare"}; };
  let res: Response;
  let body: { ok?: boolean; error?: string; commercial_delivery_unknown?: boolean };
  try {
    res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/email-send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
      body: JSON.stringify({ outbox_id: ob.id }),
    });
    body = await res.json();
  } catch {
    return daVerificare();
  }
  if (body?.commercial_delivery_unknown || typeof body?.ok !== "boolean" || (body.ok && !res.ok)) {
    return daVerificare();
  }
  const ok = res.ok && body.ok === true;

  await logEmailDelivery(supabase, {
    company_id: p.companyId,
    recipient: p.toAddress,
    subject: p.subject,
    template_name: "automation_send",
    status: ok ? "sent" : "failed",
    provider: `casella:${conn.email_address}`,
    stream: "transactional",
    provider_id: null,
    error_message: ok ? undefined : body.error ?? `email-send ${res.status}`,
    cost_eur: 0,
    charged_eur: 0,
    metadata: { automation: true, outbox_id: ob.id, order_id: p.orderId, allegato: p.fattura?.file_name ?? null },
  });

  return {
    success: ok,
    output: { action: "send_email", via: "casella", casella: conn.email_address, outbox_id: ob.id },
    error: ok ? undefined : `Invio dalla casella ${conn.email_address} non riuscito: ${body.error ?? res.status}`,
  };
}

// ────────────────────────────────────────────────────
// SEND WHATSAPP (real Meta API integration)
// ────────────────────────────────────────────────────
// WhatsApp Locale (canale non-ufficiale OpenWA): SOLO automazioni della piattaforma.
// Guardia di sicurezza multi-tenant: i numeri del pool NON vanno mai esposti alle
// automazioni delle aziende clienti.
async function executeSendWhatsAppLocale(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string, queueItem?: any) {
  if (companyId !== OPENWA_PLATFORM_COMPANY_ID) {
    return { success: false, error: "WhatsApp Locale è disponibile solo per le automazioni della piattaforma." };
  }
  const { data: contact, error: contactError } = await supabase
    .from("marketing_contacts")
    .select("id, phone, first_name, last_name, tags, optout_whatsapp")
    .eq("id", entityId)
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .single();
  if (contactError) return { success: false, error: "Contatto WhatsApp Locale non disponibile nell’area piattaforma" };
  if (!contact?.phone) return { success: false, error: "Contatto senza numero di telefono" };
  if (contact.optout_whatsapp) return { success: false, error: "Contatto in opt-out WhatsApp" };

  // «Ciao {{contatto.first_name}},» col nome vuoto: niente «Ciao ,».
  const resolvedText = senzaSpazioPrimaDellaVirgola(
    await resolveContactText(supabase, cfg.whatsapp_text || "", contact, companyId, { queueItem, entityId }),
  );
  if (!resolvedText) return { success: false, error: "Nessun testo configurato per il messaggio WhatsApp Locale" };

  // Qualche minuto a caso sopra l'apertura: i messaggi rimasti in coda nel
  // weekend non partono tutti allo stesso minuto del lunedì.
  const sparpaglia = (minuti: number) => minuti + 1 + Math.floor(Math.random() * 15);

  // Fasce orarie del passo (es. "8-12, 14-20"), in aggiunta alla finestra
  // generale dei numeri: fuori fascia si rinvia all'inizio della prossima.
  const attesaFascia = minutiAllaFascia(romeMinuti(), leggiFasceOrarie(cfg.fasce_orarie));
  if (attesaFascia > 0) {
    return { success: false, defer: true, deferMinutes: sparpaglia(attesaFascia), error: `Fuori dalle fasce orarie del passo (${cfg.fasce_orarie})` };
  }

  // Numero mittente scelto nel passo: parte sempre da lì (niente rotazione).
  const numeroScelto = typeof cfg.numero_mittente === "string" && /^[0-9a-f-]{36}$/i.test(cfg.numero_mittente)
    ? cfg.numero_mittente
    : null;

  const res = await sendOpenWaMessage(supabase, {
    contactId: contact.id,
    to: contact.phone,
    text: resolvedText,
    contactTags: contact.tags ?? [],
    numberId: numeroScelto,
    // In un'automazione i tempi li decide il flusso: le attese e le fasce del
    // passo qui sopra. La finestra generale dei numeri resta per gli invii a
    // freddo delle campagne. Florin, 19/09/2026: chi chiede il PDF alle 2 di
    // notte riceve subito il W1, non il mattino dopo (né il lunedì).
    bypassQuietHours: true,
  });
  if (!res.ok) {
    // 409 = esito TRANSIENTE (nessun numero disponibile: cap/warm-up/throttle
    // esauriti, numero scelto scollegato, o fuori finestra oraria). Non è un
    // errore vero: chiedi al motore di rinviare senza consumare i tentativi
    // (back-pressure sul pool). Fuori orario si rinvia all'apertura.
    if (res.status === 409) {
      const minuti = res.motivo === "fuori_orario" && res.riapreTraMinuti ? sparpaglia(res.riapreTraMinuti) : 60;
      return { success: false, defer: true, deferMinutes: minuti, error: res.error };
    }
    if (res.status === 0 || res.status === 408 || (res.status ?? 0) >= 500) {
      return { success: false, manualReviewRequired: true, error: "Esito WhatsApp Locale incerto: verifica manuale richiesta" };
    }
    return { success: false, permanentFailure: res.status === 400, error: res.error ?? "Invio WhatsApp Locale fallito" };
  }
  return { success: true, output: { action: "send_whatsapp_locale", numero_id: res.numberId ?? null } };
}

async function executeSendWhatsApp(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string, queueItem?: any) {
  // Il passo «Invia WhatsApp» (24/09/2026). Prima: solo testo libero (il
  // modello scelto non esisteva nel builder), chiamata diretta a Meta senza
  // credito né finestra delle 24 ore, e il testo generato dal passo AI
  // (whatsapp_body) ignorato. Ora l'invio passa da whatsapp-send, come da
  // Conversazioni: credito, carta, add-on, finestra delle 24 ore per il testo
  // libero, e il messaggio registrato sul contatto (Conversazioni, scheda).
  const contact = await resolveAutomationRecord(supabase, "contact", entityId, companyId, queueItem);
  if (!contact) return { success: false, error: "Contatto non trovato per questa azienda" };
  if (queueItem?._operations_approved_source && (queueItem._operations_approved_source.id !== contact.id || queueItem._operations_approved_source.phone !== contact.phone)) {
    return { success: false, error: "Destinatario cambiato dopo l’approvazione: nessun messaggio inviato." };
  }
  // Data e ora sono quelle dell'appuntamento che ha fatto partire il flusso, non del
  // primo appuntamento futuro del contatto. I flussi migrati di Solaria in più si
  // fermano se quel dato non si legge (strict).
  const resolveWhatsAppText = (text: string) => resolveContactText(supabase, text, contact, companyId,
    { queueItem, entityId, strict: isSolariaCompat(cfg, companyId) });
  const recipient = cfg.whatsapp_to ? await resolveWhatsAppText(String(cfg.whatsapp_to)) : contact.phone;
  if (!recipient) {
    return { success: false, error: "Contatto senza numero di telefono" };
  }
  const to = numeroWhatsApp(recipient);
  if (!to) {
    return { success: false, permanentFailure: true, error: "Numero di telefono configurato non valido per WhatsApp" };
  }
  let recipientContact = contact;
  if (to !== numeroWhatsApp(contact.phone)) {
    const { data: recipients, error } = await supabase.from("marketing_contacts").select("id, optout_whatsapp, opt_out")
      .eq("company_id", companyId).is("deleted_at", null).in("phone", [String(recipient), to, `+${to}`]).limit(2);
    if (error) throw error;
    if (recipients?.length !== 1) return { success: false, error: "Il destinatario WhatsApp deve corrispondere a un solo contatto di questa azienda, per verificarne le preferenze." };
    recipientContact = recipients[0];
  }
  if (recipientContact.optout_whatsapp || recipientContact.opt_out) {
    return { success: false, error: "Il destinatario ha chiesto di non ricevere messaggi WhatsApp" };
  }

  const nomeModello: string = String(cfg.modello_whatsapp || cfg.whatsapp_template || "").trim();
  let richiesta: Record<string, unknown>;
  let descrizione: string;

  if (nomeModello) {
    // Modello approvato: si legge a ogni invio (numero, lingua, variabili),
    // come il modello salvato delle email.
    let q = supabase
      .from("wa_meta_templates")
      .select("template_name, template_language, status, wa_number_id, variable_mapping, variables_count")
      .eq("company_id", companyId)
      .eq("template_name", nomeModello);
    if (cfg.modello_whatsapp_numero) q = q.eq("wa_number_id", cfg.modello_whatsapp_numero);
    if (cfg.modello_whatsapp_lingua || cfg.whatsapp_language) q = q.eq("template_language", cfg.modello_whatsapp_lingua || cfg.whatsapp_language);
    const { data: righe } = await q.limit(1);
    const modello = righe?.[0];
    if (!modello) {
      return { success: false, error: `Il modello WhatsApp «${nomeModello}» non c'è più tra quelli del numero: scegline un altro nel passo.` };
    }
    const statoModello = String(modello.status).toUpperCase();
    if (statoModello === "PENDING" || statoModello === "IN_APPEAL") {
      // Meta sta ancora esaminando il modello: il lead aspetta e si riprova tra un'ora, non fallisce.
      return { success: false, defer: true, deferMinutes: 60, error: `Il modello WhatsApp «${nomeModello}» è ancora in revisione da Meta: riprovo tra un'ora.` };
    }
    if (statoModello !== "APPROVED") {
      return { success: false, error: `Il modello WhatsApp «${nomeModello}» non è approvato da Meta (stato: ${modello.status}).` };
    }

    // Campi personalizzati usati dal modello, e testi fissi scritti nel passo
    // (con le variabili del flusso risolte).
    const idPersonalizzati = campiPersonalizzatiDelModello(modello.variable_mapping);
    const personalizzati: Record<string, string> = {};
    if (idPersonalizzati.length) {
      const { data: valoriCf } = await supabase
        .from("marketing_contact_field_values")
        .select("field_id, value")
        .eq("contact_id", contact.id)
        .in("field_id", idPersonalizzati);
      for (const v of valoriCf ?? []) personalizzati[v.field_id] = v.value ?? "";
    }
    const fissi: Record<string, string> = {};
    for (const [n, t] of Object.entries((cfg.modello_whatsapp_valori ?? {}) as Record<string, unknown>)) {
      if (typeof t === "string" && t.trim()) fissi[n] = await resolveWhatsAppText(t);
    }
    const { valori, mancanti } = valoriDelModello(
      modello.variables_count ?? 0, modello.variable_mapping, contact, personalizzati, fissi,
    );
    if (mancanti.length) {
      const elenco = mancanti.map((m) => `{{${m.posizione}}} (${m.campo})`).join(", ");
      return { success: false, error: `Il modello «${nomeModello}» non si può inviare: mancano ${elenco}. Meta rifiuta i modelli con una variabile vuota.` };
    }

    richiesta = {
      company_id: companyId,
      wa_number_id: modello.wa_number_id,
      to,
      contact_id: recipientContact.id,
      template: { name: modello.template_name, language: modello.template_language, variables: valori },
    };
    descrizione = `Messaggio WhatsApp automatico: modello «${nomeModello}»`;
  } else {
    // Testo libero: il testo del passo, o quello scritto dal passo AI.
    const testo = await resolveWhatsAppText(cfg.whatsapp_body || cfg.whatsapp_text || "");
    if (!testo) {
      return { success: false, error: "Nessun testo configurato per il messaggio WhatsApp" };
    }
    richiesta = {
      company_id: companyId,
      wa_number_id: cfg.modello_whatsapp_numero || (await numeroWhatsAppPredefinito(supabase, companyId)),
      to,
      contact_id: recipientContact.id,
      text: testo,
    };
    descrizione = "Messaggio WhatsApp automatico inviato";
  }

  richiesta.operationsApprovalToken=queueItem?._operations_approval_token;
  richiesta.commercialQueueId=queueItem?.id;
  richiesta.commercialRenderFence=queueItem?._commercial_render_fence;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
    body: JSON.stringify(richiesta),
  }).catch(() => null);
  if (!res || res.status === 408 || res.status >= 500) {
    return { success: false, manualReviewRequired: true, error: "Esito WhatsApp Meta incerto: verifica manuale richiesta" };
  }
  const esito = await res.json().catch(() => ({})) as { success?: boolean; meta_message_id?: string; error?: string; code?: string; message?: string;commercial_delivery_unknown?:boolean };
  if(queueItem?.id&&(esito.commercial_delivery_unknown===true||['delivery_unknown','operation_unknown','operation_in_progress'].includes(esito.code??'')))return {success:false,manualReviewRequired:true,output:{action:'send_whatsapp',held:true,requires_review:true},error:'Consegna WhatsApp non confermata: verifica il messaggio esistente prima di riprovare'};
  if (!res.ok || !esito.success) {
    return { success: false, permanentFailure: res.status === 403, error: erroreInvioWhatsApp(res.status, esito) };
  }

  await supabase.from("marketing_contact_activities").insert({
    contact_id: recipientContact.id,
    company_id: companyId,
    activity_type: "message_sent",
    description: descrizione,
    metadata: { channel: "whatsapp", status: "sent", meta_message_id: esito.meta_message_id ?? null, modello: nomeModello || null },
  });

  const proof = await supabase.from("whatsapp_messages").select("id,created_at,wa_number_id,from_phone")
    .eq("company_id", companyId).eq("wa_message_id", esito.meta_message_id).eq("direction", "outbound").maybeSingle();
  if (proof.error || !proof.data?.id || !proof.data.created_at) {
    return { success: false, manualReviewRequired: true, error: "Conferma dell’invio Meta non disponibile" };
  }
  return { success: true, output: { whatsapp_message_id: esito.meta_message_id, modello: nomeModello || null,
    provider: "meta", session_id: proof.data.wa_number_id ?? null, sender_graph_id: proof.data.wa_number_id ? null : String(proof.data.from_phone ?? "").replace(/[^0-9]/g, ""), sent_at: proof.data.created_at, message_row_id: proof.data.id } };
}

/** Il numero WhatsApp da cui scrive l'azienda quando il passo non lo dice. */
async function numeroWhatsAppPredefinito(supabase: any, companyId: string): Promise<string | null> {
  const { data } = await supabase
    .from("ai_whatsapp_numbers")
    .select("id")
    .eq("company_id", companyId)
    .eq("stato", "active")
    .eq("webhook_verified", true)
    .not("access_token_encrypted", "is", null)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

/** Perché whatsapp-send non ha inviato, detto a chi legge il registro del flusso. */
function erroreInvioWhatsApp(status: number, esito: { error?: string; code?: string; message?: string }): string {
  if (esito.code === "window_closed") {
    return "Il cliente non scrive da più di 24 ore: il testo libero non parte, serve un modello approvato da Meta.";
  }
  if (esito.code === "payment_method_required") return "Manca un metodo di pagamento valido per l'azienda.";
  if (status === 402) return esito.message || "Credito WhatsApp esaurito.";
  if (status === 403) return esito.message || esito.error || "WhatsApp non attivo per questa azienda.";
  return esito.error || esito.message || `Invio WhatsApp non riuscito (${status}).`;
}

/**
 * Risolve i placeholder nei contenuti dei messaggi (email/WhatsApp/SMS) usando i
 * dati del contatto + i CAMPI PERSONALIZZATI. Accetta TUTTI i formati che il
 * picker del builder può inserire:
 *   • {{contatto.X}}  (italiano, formato standard del picker)
 *   • {{contact.X}}   (inglese, retro-compatibilità)
 *   • {{X}}           (nome nudo: first_name, full_name, ecc.)
 *   • {{contact.<campo_personalizzato>}}  (via marketing_contact_field_values)
 * Fail-safe: non lancia mai; le variabili sconosciute diventano stringa vuota
 * (coerente con il resolver rv() di piattaforma).
 */
/**
 * Variabili dell'APPUNTAMENTO per le email delle automazioni.
 *
 * I flussi di pre-appuntamento e no-show parlano di giorno, ora e telefono:
 * senza questi, righe come "Confermato: {{giorno}} alle {{ora}}" arrivavano al
 * cliente stampate letteralmente. Il contatto da solo non basta, e il payload
 * del trigger non arriva fino al nodo email.
 *
 * Si legge l'appuntamento VERO al momento dell'invio, non una fotografia presa
 * al trigger: fra il trigger e l'email possono passare giorni, e se il cliente
 * sposta l'orario deve arrivargli quello nuovo. Si preferisce il prossimo
 * appuntamento futuro; se non ce n'è, l'ultimo passato (è il caso del no-show).
 *
 * Sconosciute o mancanti restano stringa vuota, mai il segnaposto grezzo.
 */
/** Dove vive la pagina pubblica «sposta o disdici» (/appuntamento/:token). */
const APP_ORIGINE_PUBBLICA = "https://app.ediliziaincloud.com";

const MESI_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const GIORNI_IT = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

async function variabiliAppuntamento(
  supabase: any,
  contactId: string,
  companyId: string,
  appointmentId?: string,
): Promise<Record<string, string>> {
  const vuoto = { giorno: "", data: "", ora: "", ora_fine: "", titolo: "", luogo: "", link_riprogramma: "", link_sposta: "", link_call: "" };
  if (!contactId && !appointmentId) return vuoto;

  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const base = () => supabase.from("appointments")
    .select("*")
    .eq(appointmentId ? "id" : "contact_id", appointmentId || contactId).eq("company_id", companyId);

  let { data: app, error } = appointmentId ? await base().maybeSingle() : await base()
    .not("status", "in", '("cancelled","canceled","annullato")')
    .gte("appointment_date", oggi).order("appointment_date", { ascending: true }).order("appointment_time", { ascending: true }).limit(1).maybeSingle();
  if (error) throw error;
  if (!app && !appointmentId) {
    const r = await base().not("status", "in", '("cancelled","canceled","annullato")').order("appointment_date", { ascending: false }).order("appointment_time", { ascending: false }).limit(1).maybeSingle();
    if (r.error) throw r.error;
    app = r.data;
  }
  if (!app?.appointment_date) return vuoto;

  const [aa, mm, gg] = String(app.appointment_date).split("-").map(Number);
  const d = new Date(aa, mm - 1, gg);
  const ora = String(app.appointment_time ?? "").slice(0, 5);

  return {
    ...Object.fromEntries(EMAIL_RECORD_FIELDS.appointment.filter(k => Object.prototype.hasOwnProperty.call(app, k)).map(k => [k, String(app[k] ?? "")])),
    date: String(app.appointment_date),
    time: ora,
    giorno: GIORNI_IT[d.getDay()] ?? "",
    data: `${gg} ${MESI_IT[mm - 1] ?? ""}`,
    ora,
    ora_fine: String(app.appointment_end_time ?? "").slice(0, 5),
    titolo: app.title ?? "",
    luogo: app.meeting_url || app.formatted_address || "",
    // La pagina «sposta o disdici» dell'appuntamento. Prima era il link della
    // videochiamata: chi cliccava «sposta» entrava nella call.
    link_riprogramma: app.manage_token ? urlGestione(APP_ORIGINE_PUBBLICA, app.manage_token) : "",
    link_sposta: app.manage_token ? urlGestione(APP_ORIGINE_PUBBLICA, app.manage_token) : "",
    link_call: app.meeting_url ?? "",
  };
}

async function resolveContactText(
  supabase: any,
  text: string,
  contact: Record<string, any>,
  companyId: string,
  options: { queueItem?: any; entityId?: string; html?: boolean; strict?: boolean } = {},
): Promise<string> {
  if (!text) return text ?? "";
  let out = String(text);
  const contactId = contact?.id;

  // I campi standard hanno precedenza: un custom chiamato "Email" non deve
  // sovrascrivere contatto.email e cambiare il destinatario dell'automazione.
  const fullName = [contact?.first_name, contact?.last_name]
    .filter((x) => x != null && String(x).trim() !== "")
    .map((x) => String(x).trim())
    .join(" ")
    .trim();
  const map: Record<string, string> = {
    id: contact?.id != null ? String(contact.id) : "",
    first_name: contact?.first_name ?? "",
    last_name: contact?.last_name ?? "",
    full_name: fullName,
    name: fullName,
    email: contact?.email ?? "",
    phone: contact?.phone ?? "",
    city: contact?.city ?? "",
    province: contact?.province ?? "",
    region: contact?.region ?? "",
    regione: contact?.region ?? "",
    address: contact?.address ?? "",
    indirizzo: contact?.address ?? "",
    postal_code: contact?.postal_code ?? "",
    cap: contact?.postal_code ?? "",
    company_name: contact?.company_name ?? "",
    contact_company: contact?.company_name ?? "",
    source: contact?.source ?? "",
    tags: Array.isArray(contact?.tags) ? contact.tags.join(", ") : contact?.tags ?? "",
    created_at: contact?.created_at ?? "",
    date_of_birth: contact?.date_of_birth ?? "",
    // Alias italiani mancanti: i testi scritti da chi fa marketing usano la
    // parola italiana, e senza questi righe come "{{provincia}}" uscivano
    // stampate così com'erano dentro l'email.
    nome: contact?.first_name ?? "",
    cognome: contact?.last_name ?? "",
    provincia: contact?.province ?? "",
    citta: contact?.city ?? "",
    telefono: contact?.phone ?? "",
    // Il numero come lo vuole wa.me, per il link che apre la chat dal
    // telefono (notifiche «manda questo WhatsApp a …»).
    telefono_whatsapp: numeroWhatsApp(contact?.phone),
    azienda: contact?.company_name ?? "",
    // Il nome da usare nel saluto: «Danilo», oppure niente quando nel campo
    // nome c'è la ragione sociale (93% dei contatti dell'outreach). Prima usciva
    // «Ciao BONADIMAN SERRAMENTI SRL,» — 25/09/2026. Vuoto = «Ciao,».
    nome_saluto: nomeSaluto({ first_name: contact?.first_name, company_name: contact?.company_name }),
    // «Rossi Serramenti» al posto di «ROSSI SERRAMENTI S.R.L.».
    azienda_breve: nomeAzienda(contact?.company_name),
  };
  // Gli altri campi del contatto elencati nel dizionario di sistema (attribuzione
  // campagna, consensi, punteggi, date…): erano nel dizionario ma non si
  // risolvevano, e uscivano stampati come {{contact.attr_campaign}}.
  for (const campo of EMAIL_RECORD_FIELDS.contact) {
    if (Object.prototype.hasOwnProperty.call(map, campo)) continue;
    const valore = contact?.[campo];
    map[campo] = valore == null ? "" : Array.isArray(valore) ? valore.join(", ") : String(valore);
  }

  // Appuntamento: si legge solo se il testo lo nomina davvero, per non fare
  // una query in più su ogni email che non ne ha bisogno.
  if (/\{\{\s*(appuntamento\.|appointment\.|giorno|data|ora|ora_fine|titolo|luogo|link_riprogramma|link_sposta|link_call)/.test(out)) {
    try {
      const appointmentId = options.queueItem?.entity_type === "appointment" ? options.entityId : options.queueItem?.context_json?.payload?.appointment_id;
      const app = await variabiliAppuntamento(supabase, contactId, companyId, appointmentId);
      for (const [k, v] of Object.entries(app)) {
        if (["giorno", "data", "ora", "ora_fine", "titolo", "luogo", "link_riprogramma", "link_sposta", "link_call"].includes(k)) map[k] = v;
        map[`appuntamento.${k}`] = v;
        map[`appointment.${k}`] = v;
      }
    } catch (error) { if (options.strict) throw error; }
  }
  const tokens = emailTokens(out);
  if (tokens.some(k => /^(azienda\.|system\.company_name$)/.test(k))) {
    const { data: company, error } = await supabase.from("companies").select("name, business_name, email, phone").eq("id", companyId).maybeSingle();
    if (error && options.strict) throw error;
    if (!company && options.strict) throw new Error("Dati azienda non disponibili per le variabili email");
    const companyName = company?.business_name || company?.name || "";
    Object.assign(map, { "azienda.name": companyName, "azienda.nome": companyName, "system.company_name": companyName, "azienda.email": company?.email ?? "", "azienda.phone": company?.phone ?? "", "azienda.telefono": company?.phone ?? "" });
  }
  map["system.today"] = new Date().toLocaleDateString("it-IT", { timeZone: "Europe/Rome" });
  const records = new Map<string, any>();
  // Le chiavi col punto scritte dal segnale (es. rapportino.stato dei rapportini di cantiere)
  // vincono sul record omonimo: lo stesso prefisso indica anche i rapportini di intervento, che
  // cercati con l'id della commessa darebbero un valore vuoto o di un altro documento.
  const payloadSegnale = options.queueItem?.context_json?.payload ?? {};
  for (const token of tokens) {
    const [prefix, field, extra] = token.split(".");
    const type = EMAIL_PREFIX_TYPES[prefix];
    if (Object.prototype.hasOwnProperty.call(payloadSegnale, token)) continue;
    if (extra || !type || ["contact", "appointment"].includes(type) || !EMAIL_RECORD_FIELDS[type]?.includes(field)) continue;
    if (!records.has(type)) records.set(type, await resolveAutomationRecord(supabase, type, options.entityId || contactId, companyId, options.queueItem));
    const record = records.get(type);
    if (!record && options.strict) throw new Error(`Dati mancanti per la variabile ${token}`);
    map[token] = record?.[field] == null ? "" : String(record[field]);
  }
  // Retain already-saved event variables without inventing a value from an
  // unrelated entity (the old last-segment fallback mixed up IDs and names).
  const eventPayload = options.queueItem?.context_json?.payload ?? {};
  for (const token of tokens) {
    if (Object.prototype.hasOwnProperty.call(map, token)) continue;
    if (Object.prototype.hasOwnProperty.call(eventPayload, token)) map[token] = String(eventPayload[token] ?? "");
    else {
      const [prefix, field] = token.split(".");
      if (EMAIL_PREFIX_TYPES[prefix] === "contact" && Object.prototype.hasOwnProperty.call(map, field)) continue;
      if (EMAIL_PREFIX_TYPES[prefix] === eventPayload._automation_record_type && Object.prototype.hasOwnProperty.call(eventPayload, field)) map[token] = String(eventPayload[field] ?? "");
    }
  }
  const formatValue = (value: unknown) => options.html ? escapeEmailValue(value) : String(value ?? "");
  // Qualified keys are resolved as qualified keys, never as a field of another entity.
  out = out.replace(/\{\{\s*([\w.-]+\.[\w.-]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(map, key) ? formatValue(map[key]) : match);
  // {{contatto.X}} / {{contact.X}} → valore mappato; gli sconosciuti restano visibili.
  out = out.replace(/\{\{\s*(?:contatto|contact)\.(\w+)\s*\}\}/g, (match, k: string) =>
    Object.prototype.hasOwnProperty.call(map, k) ? formatValue(map[k]) : match);
  // Nomi nudi: l'elenco si costruisce dalle chiavi DISPONIBILI invece di essere
  // scritto a mano. Prima era una lista fissa di dieci nomi inglesi, quindi ogni
  // alias nuovo (provincia, giorno, ora...) restava stampato nel testo anche se
  // il valore c'era. Le chiavi con il punto restano fuori: le gestisce la regola
  // sopra. I token speciali come {{unsubscribe_url}}, non essendo nella mappa,
  // non vengono toccati.
  const nudi = Object.keys(map).filter((k) => !k.includes("."));
  if (nudi.length) {
    const alternanza = nudi
      .sort((a, b) => b.length - a.length) // i più lunghi prima: "first_name" non finisce spezzato
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    out = out.replace(
      new RegExp(`\\{\\{\\s*(${alternanza})\\s*\\}\\}`, "g"),
      (_m, k: string) => formatValue(map[k]),
    );
  }
  // I custom mantengono gli alias legacy non ambigui. Per nomi coincidenti
  // con campi standard si usa l'identificatore stabile proposto dal picker.
  if (out.includes("{{") && contactId) {
    try {
      const resolver = await loadContactCustomFieldResolver(supabase, companyId, [contactId], [out], { strict: options.strict });
      out = applyContactCustomFields(out, contactId, resolver, options.html ? escapeEmailValue : undefined);
    } catch (error) { if (options.strict) throw error; }
  }
  return out;
}

// ────────────────────────────────────────────────────
// HELPERS
// ────────────────────────────────────────────────────

/**
 * Il builder salva l'assegnatario dei task come SENTINELLA
 * ("contatto_owner" / "utente_corrente" / "specifico") oppure come uuid.
 * tasks.assigned_to è una FK uuid su profiles: senza risoluzione l'insert
 * falliva appena l'utente toccava il select.
 */
async function resolveTaskAssignee(
  supabase: any,
  raw: unknown,
  entityId: string,
  companyId: string,
  flowId?: string,
): Promise<string | null> {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return null;
  if (UUID_RE.test(v)) return v;
  if (v === "contatto_owner") {
    const { data } = await supabase
      .from("marketing_contacts")
      .select("assigned_to")
      .eq("id", entityId)
      .eq("company_id", companyId)
      .maybeSingle();
    return data?.assigned_to ?? null;
  }
  // "utente_corrente" / "specifico" (senza picker) → chi ha creato il flusso
  if (flowId) {
    const { data } = await supabase
      .from("automation_flows")
      .select("created_by")
      .eq("id", flowId)
      .maybeSingle();
    return data?.created_by ?? null;
  }
  return null;
}

async function completeExecutionRun(supabase: any, enrollmentId: string, status: "completed" | "error", errorMessage?: string) {
  try {
    const now = new Date();
    // Find the running execution run for this enrollment
    const { data: run } = await supabase
      .from("flow_execution_runs")
      .select("id, started_at")
      .eq("enrollment_id", enrollmentId)
      .eq("status", "running")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!run) return;

    const durationMs = now.getTime() - new Date(run.started_at).getTime();

    // Count executed nodes from execution log
    const { count } = await supabase
      .from("automation_execution_log")
      .select("id", { count: "exact", head: true })
      .eq("enrollment_id", enrollmentId);

    await supabase
      .from("flow_execution_runs")
      .update({
        status,
        ended_at: now.toISOString(),
        duration_ms: durationMs,
        nodes_executed: count ?? 0,
        error_message: errorMessage ?? null,
      })
      .eq("id", run.id);
  } catch (err: any) {
    console.error("completeExecutionRun error:", err.message);
  }
}

async function markQueueItem(supabase: any, id: string, status: string, error?: string) {
  const { error: writeError } = await supabase
    .from("automation_queue")
    .update({ status, last_error: error || null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (writeError) throw writeError;
}

function jsonResponse(data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...secureHeaders },
  });
}

// ────────────────────────────────────────────────────
// SYNC GOOGLE CALENDAR
// ────────────────────────────────────────────────────
async function executeSyncGoogle(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string) {
  const syncAction = cfg.sync_action || "sync_event";

  if (syncAction === "sync_contact") {
    // Google Calendar doesn't have a contact sync concept — log and succeed
    console.log(`[sync_google] sync_contact for entity=${entityId} — logged (no GCal contact API)`);
    return { success: true, output: { action: "sync_google", sync_action: "sync_contact", logged: true } };
  }

  // sync_event: find the most recent appointment for this contact, then push to Google Calendar
  const { data: appointment } = await supabase
    .from("appointments")
    .select("*")
    .eq("contact_id", entityId)
    .eq("company_id", companyId)
    .order("appointment_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!appointment) {
    return { success: true, output: { action: "sync_google", sync_action: "sync_event", skipped: true, reason: "No appointment found for contact" } };
  }

  // Connessione Google: prima quella di chi ha l'appuntamento, poi una
  // qualunque dell'azienda. Prima si cercavano le colonne calendar_id e
  // is_active, che non esistono: la query falliva e l'azione rispondeva
  // sempre «nessuna connessione».
  const utenteAppuntamento = appointment.assigned_to ?? appointment.created_by ?? null;
  const { data: connessioni } = await supabase
    .from("google_calendar_connections")
    .select("id, user_id")
    .eq("company_id", companyId)
    .eq("status", "connected")
    .limit(50);
  const elenco = (connessioni ?? []) as Array<{ id: string; user_id: string }>;
  const gcalConn = elenco.find((c) => c.user_id === utenteAppuntamento) ?? elenco[0];

  if (!gcalConn) {
    return { success: false, error: "No active Google Calendar connection for this company" };
  }

  // google-calendar-sync ha verify_jwt: la chiamata passa dal database, che
  // manda il segreto interno e la chiave per il gateway.
  const { error: svegliaErr } = await supabase.rpc("calendario_esterno_sveglia", {
    p_funzione: "google-calendar-sync",
    p_action: "push-event",
    p_body: { appointmentId: appointment.id, companyId, userId: gcalConn.user_id },
  });
  if (svegliaErr) {
    return { success: false, error: `Google Calendar sync error: ${svegliaErr.message}` };
  }

  return { success: true, output: { action: "sync_google", sync_action: "sync_event", appointment_id: appointment.id, queued: true } };
}

// ────────────────────────────────────────────────────
// SYNC META LEAD
// ────────────────────────────────────────────────────
async function executeSyncMetaLead(supabase: any, cfg: Record<string, any>, entityId: string, companyId: string) {
  const syncAction = cfg.sync_action || "resync_lead";

  if (syncAction === "sync_contact") {
    console.log(`[sync_meta_lead] sync_contact for entity=${entityId} — logged`);
    return { success: true, output: { action: "sync_meta_lead", sync_action: "sync_contact", logged: true } };
  }

  // resync_lead: call meta-process-leads to re-process leads for this company
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // Get the Meta config for this company
  const { data: metaConfig } = await supabase
    .from("meta_ad_accounts")
    .select("id, ad_account_id")
    .eq("company_id", companyId)
    .limit(1)
    .maybeSingle();

  if (!metaConfig) {
    return { success: true, output: { action: "sync_meta_lead", sync_action: "resync_lead", skipped: true, reason: "No Meta ad account configured" } };
  }

  try {
    const resp = await fetch(`${supabaseUrl}/functions/v1/meta-process-leads`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        action: "process",
        companyId,
        adAccountId: metaConfig.ad_account_id,
      }),
    });

    const text = await resp.text();
    let body: any;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }

    if (!resp.ok) {
      return { success: false, error: `Meta lead sync failed: HTTP ${resp.status}`, output: body };
    }

    return { success: true, output: { action: "sync_meta_lead", sync_action: "resync_lead", meta_response: body } };
  } catch (e: any) {
    return { success: false, error: `Meta lead sync error: ${e.message}` };
  }
}
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
