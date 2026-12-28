import {
  cicloDellAbbonamento, disdettaProgrammata, pianoPagato, prezzoCambiato, prezzoDellAbbonamento, type PianoConPrezzi,
} from "../_shared/statoAbbonamentoStripe.ts";
import { verifiedFreeUpgrade } from "../../../shared/freemium.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "npm:stripe@14";
import { ReferralStripeSchemaUnavailable, syncReferralStripeEvent } from "../_shared/referralStripe.ts";
import { corsHeaders, secureHeaders } from "../_shared/headers.ts";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { emitPlatformEvent, PLATFORM_EVENTS } from "../_shared/platformAutomation.ts";
import { stripeInvoiceDeadline } from "../_shared/platformLifecycle.ts";
import { sendPlatformCapiEvent } from "../_shared/capiPlatform.ts";
import { sendSystemEmail, getCompanyAdminContact, formatEur, formatDateIt } from "../_shared/systemEmail.ts";
import { notificaInterna } from "../_shared/notificaInterna.ts";
import { conMetriche } from "../_shared/withMetrics.ts";
import { confermaPagamentoSms, SMS_CHECKOUT_TYPE } from "../_shared/smsCheckout.ts";
import { abbonamentoFinito, registraAbbonamento } from "../_shared/registraAbbonamento.ts";

const APP_BASE = "https://app.ediliziaincloud.com";

// ─── Helpers ───────────────────────────────────────────────

/**
 * Stripe API 2024-12-18+ sposta current_period_start/end su items[0].
 * Fallback su top-level per compatibilità con versioni precedenti.
 */
function getSubscriptionPeriod(sub: any): { start: string | null; end: string | null } {
  const item = sub?.items?.data?.[0];
  const startEpoch = item?.current_period_start ?? sub?.current_period_start ?? null;
  const endEpoch   = item?.current_period_end   ?? sub?.current_period_end   ?? null;
  return {
    start: startEpoch ? new Date(startEpoch * 1000).toISOString() : null,
    end:   endEpoch   ? new Date(endEpoch   * 1000).toISOString() : null,
  };
}

async function logStripeEvent(
  supabase: SupabaseClient,
  eventId: string,
  eventType: string,
  companyId: string | null,
  payload: unknown,
  status = "processed",
  errorMessage: string | null = null
) {
  // Upsert: update if exists (e.g. from 'processing' → 'processed'/'error'), insert if new.
  // processed_at aggiornato a ogni transizione: il claim atomico lo usa per
  // distinguere un 'processing' vivo da uno stantio (owner morto) da reclaimare.
  await supabase.from("stripe_events_log").upsert(
    {
      stripe_event_id: eventId,
      event_type: eventType,
      company_id: companyId,
      payload,
      status,
      error_message: errorMessage,
      processed_at: new Date().toISOString(),
    },
    { onConflict: "stripe_event_id" }
  );
}

async function getCompanyByStripeCustomer(
  supabase: SupabaseClient,
  stripeCustomerId: string
) {
  const { data, error } = await supabase
    .from("companies")
    // `name` serve a TUTTI gli avvisi che questa funzione alimenta: senza,
    // l'avviso di incasso arrivava con "Azienda: —" e oggetto "Incasso 127,00
    // EUR — cliente", e l'email al referrer diceva "Nuova azienda". Il codice
    // scriveva company.name ?? "—" e il fallback copriva il campo mai letto.
    .select("id, name, status, stripe_subscription_status")
    .eq("stripe_customer_id", stripeCustomerId)
    .maybeSingle();
  // Una lettura fallita non è «azienda inesistente»: l'evento verrebbe archiviato come elaborato.
  if (error) throw new Error(`Azienda del cliente Stripe non leggibile: ${error.message}`);
  return data;
}

/** Aggiorna l'azienda; se il database rifiuta, l'evento fallisce e Stripe lo riconsegna. */
async function aggiornaAzienda(supabase: SupabaseClient, companyId: string, modifica: Record<string, unknown>) {
  const { error } = await supabase.from("companies").update(modifica).eq("id", companyId);
  if (error) throw new Error(`Aggiornamento dell'azienda fallito: ${error.message}`);
}

/** L'abbonamento com'è adesso su Stripe. Una risposta d'errore non è un abbonamento. */
async function leggiAbbonamentoStripe(subscriptionId: string, stripeSecretKey: string) {
  const res = await fetch(`https://api.stripe.com/v1/subscriptions/${subscriptionId}`, {
    headers: { Authorization: `Bearer ${stripeSecretKey}` },
  });
  if (!res.ok) throw new Error(`Abbonamento non leggibile da Stripe (${res.status})`);
  return await res.json();
}

async function upsertSubscriptionInvoice(
  supabase: SupabaseClient,
  companyId: string,
  invoice: any,
  stripeCustomerId: string
) {
  const { error } = await supabase.from("subscription_invoices").upsert(
    {
      company_id: companyId,
      stripe_invoice_id: invoice.id,
      stripe_customer_id: stripeCustomerId,
      amount_paid: invoice.amount_paid ?? 0,
      amount_due: invoice.amount_due ?? 0,
      currency: invoice.currency ?? "eur",
      status: invoice.status ?? "draft",
      invoice_url: invoice.hosted_invoice_url ?? null,
      invoice_pdf: invoice.invoice_pdf ?? null,
      due_date: stripeInvoiceDeadline(invoice),
      period_start: invoice.period_start
        ? new Date(invoice.period_start * 1000).toISOString()
        : null,
      period_end: invoice.period_end
        ? new Date(invoice.period_end * 1000).toISOString()
        : null,
      paid_at: invoice.status_transitions?.paid_at
        ? new Date(invoice.status_transitions.paid_at * 1000).toISOString()
        : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "stripe_invoice_id" }
  );
  if (error) throw new Error(`Registrazione fattura Stripe fallita: ${error.message}`);
}

async function handleInvoiceCreated(
  supabase: SupabaseClient,
  invoice: any
) {
  const stripeCustomerId = invoice.customer;
  if (!stripeCustomerId) return;

  const company = await getCompanyByStripeCustomer(supabase, stripeCustomerId);
  if (!company) return;

  await upsertSubscriptionInvoice(supabase, company.id, invoice, stripeCustomerId);
}

// ─── Event Handlers ────────────────────────────────────────

// Salva la carta del customer su company_auto_topup per TUTTI i wallet a consumo
// (email/ai/whatsapp): così l'auto-ricarica usa la stessa carta dell'abbonamento
// o dell'aggiunta-carta, senza pretendere una ricarica manuale separata. Aggiorna
// solo lo stripe_payment_method_id (non tocca soglia/importo/enabled del cliente).
async function saveCardForAutoTopup(
  supabase: SupabaseClient,
  stripeSecretKey: string,
  companyId: string,
  customerId: string | null,
  pmIdHint: string | null,
) {
  if (!companyId) return;
  let pmId = pmIdHint;
  if (!pmId && customerId) {
    try {
      const cRes = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
        headers: { Authorization: `Bearer ${stripeSecretKey}` },
      });
      const cust = await cRes.json();
      const dpm = cust?.invoice_settings?.default_payment_method;
      pmId = typeof dpm === "string" ? dpm : (dpm?.id ?? null);
      if (!pmId) {
        const pmRes = await fetch(
          `https://api.stripe.com/v1/payment_methods?customer=${customerId}&type=card&limit=1`,
          { headers: { Authorization: `Bearer ${stripeSecretKey}` } },
        );
        const pmList = await pmRes.json();
        pmId = pmList?.data?.[0]?.id ?? null;
      }
    } catch (e) {
      console.error("saveCardForAutoTopup: PM resolution failed:", e);
    }
  }
  if (!pmId) return;
  for (const wallet of ["email", "ai", "whatsapp"]) {
    try {
      // tabella non tipizzata nel client → cast (come il resto del codebase)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase.from("company_auto_topup") as any).upsert(
        { company_id: companyId, wallet_type: wallet, stripe_payment_method_id: pmId, payment_method: "stripe" },
        { onConflict: "company_id,wallet_type" },
      );
    } catch (e) {
      console.error(`saveCardForAutoTopup: upsert ${wallet} failed:`, e);
    }
  }
}

// ─── Add-on WhatsApp Business ──────────────────────────────
// Abbonamento a parte dal piano (create-checkout-session, type
// "whatsapp_addon"). Acceso vuol dire un override della chiave "whatsapp" con
// motivo "addon_stripe:<abbonamento>": la stessa fonte che leggono l'app e le
// edge function. Disdirlo, o smettere di pagarlo, spegne solo l'add-on. Prima
// ogni abbonamento del cliente era trattato come il piano: la disdetta di un
// accessorio avrebbe fatto scadere l'intera azienda.

const ADDON_WHATSAPP = "whatsapp_addon";

function motivoAddonWhatsApp(subscriptionId: string): string {
  return `addon_stripe:${subscriptionId}`;
}

/** L'abbonamento è l'add-on WhatsApp? Metadati, poi override registrato, poi Stripe. */
async function eAddonWhatsApp(
  supabase: SupabaseClient,
  companyId: string,
  subscriptionId: string | null | undefined,
  metadata: Record<string, unknown> | null | undefined,
  stripeSecretKey?: string,
): Promise<boolean> {
  if (metadata?.type === ADDON_WHATSAPP) return true;
  if (!subscriptionId) return false;
  const { data: override } = await supabase
    .from("company_feature_overrides")
    .select("id")
    .eq("company_id", companyId)
    .eq("feature_key", "whatsapp")
    .eq("override_reason", motivoAddonWhatsApp(subscriptionId))
    .maybeSingle();
  if (override) return true;
  // Fattura arrivata senza i metadati dell'abbonamento: lo si chiede a Stripe.
  if (metadata == null && stripeSecretKey) {
    try {
      const res = await fetch(`https://api.stripe.com/v1/subscriptions/${subscriptionId}`, {
        headers: { Authorization: `Bearer ${stripeSecretKey}` },
      });
      const sub = await res.json();
      return sub?.metadata?.type === ADDON_WHATSAPP;
    } catch (e) {
      console.error("[stripe-webhook] tipo dell'abbonamento non letto:", (e as Error).message);
    }
  }
  return false;
}

async function attivaAddonWhatsApp(
  supabase: SupabaseClient,
  companyId: string,
  subscriptionId: string,
  prezzoEur: number | null,
) {
  const { data: esistente } = await supabase
    .from("company_feature_overrides")
    .select("access_level, override_reason")
    .eq("company_id", companyId)
    .eq("feature_key", "whatsapp")
    .maybeSingle();
  // Uno sblocco deciso dal super admin resta suo: non diventa un add-on pagato.
  if (esistente?.access_level === "enabled" && !String(esistente.override_reason ?? "").startsWith("addon_stripe:")) {
    console.log(`[STRIPE] add-on WhatsApp ${subscriptionId}: ${companyId} era già sbloccata dal super admin`);
    return;
  }
  const { error } = await supabase.from("company_feature_overrides").upsert(
    {
      company_id: companyId,
      feature_key: "whatsapp",
      access_level: "enabled",
      is_enabled: true,
      expires_at: null,
      override_reason: motivoAddonWhatsApp(subscriptionId),
      price_override: prezzoEur,
      notes: "Add-on WhatsApp Business pagato con Stripe",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "company_id,feature_key" },
  );
  if (error) throw new Error(`attivazione add-on WhatsApp fallita: ${error.message}`);
}

async function disattivaAddonWhatsApp(
  supabase: SupabaseClient,
  companyId: string,
  subscriptionId: string,
  perche: string,
) {
  // Si toglie solo l'override di QUESTO abbonamento: uno sblocco del super
  // admin, o un add-on ricomprato dopo, restano accesi.
  const { data: tolti, error } = await supabase
    .from("company_feature_overrides")
    .delete()
    .eq("company_id", companyId)
    .eq("feature_key", "whatsapp")
    .eq("override_reason", motivoAddonWhatsApp(subscriptionId))
    .select("id");
  if (error) throw new Error(`spegnimento add-on WhatsApp fallito: ${error.message}`);
  if (!tolti?.length) return;
  await supabase.from("subscription_logs").insert({
    company_id: companyId,
    event_type: "addon_whatsapp_spento",
    notes: `Add-on WhatsApp Business spento: ${perche} (${subscriptionId})`,
  });
  console.log(`[STRIPE] add-on WhatsApp spento per ${companyId}: ${perche}`);
}

/** Stato dell'abbonamento dell'add-on → add-on acceso o spento. */
async function aggiornaAddonWhatsApp(
  supabase: SupabaseClient,
  companyId: string,
  subscription: any,
) {
  const stato = String(subscription.status ?? "");
  if (["active", "trialing", "past_due"].includes(stato)) {
    // past_due: Stripe sta ritentando l'addebito, l'add-on resta acceso finché non si arrende.
    const centesimi = subscription.items?.data?.[0]?.price?.unit_amount;
    await attivaAddonWhatsApp(supabase, companyId, subscription.id, typeof centesimi === "number" ? centesimi / 100 : null);
  } else if (["canceled", "unpaid", "incomplete_expired"].includes(stato)) {
    await disattivaAddonWhatsApp(supabase, companyId, subscription.id, `abbonamento ${stato}`);
  }
  // incomplete: il primo pagamento è ancora in corso, si aspetta.
}

// ─── Abbonamento Agenti AI ─────────────────────────────────
// Altro abbonamento a parte dal piano (create-checkout-session, type
// "ai_subscription"), registrato in ai_subscriptions: i suoi eventi aggiornano
// solo quella riga. Aveva lo stesso difetto dell'add-on: disdire gli Agenti AI
// avrebbe fatto scadere l'azienda, un loro rinnovo riscritto il periodo del
// piano, un addebito rifiutato mandato l'azienda nei solleciti.

const ABBONAMENTO_AGENTI_AI = "ai_subscription";

/** L'abbonamento è quello degli Agenti AI? Metadati, poi ai_subscriptions, poi Stripe. */
async function eAbbonamentoAgentiAI(
  supabase: SupabaseClient,
  subscriptionId: string | null | undefined,
  metadata: Record<string, unknown> | null | undefined,
  stripeSecretKey?: string,
): Promise<boolean> {
  if (metadata?.type === ABBONAMENTO_AGENTI_AI) return true;
  if (!subscriptionId) return false;
  // Gli abbonamenti aperti prima che il checkout scrivesse i metadati si
  // riconoscono dalla riga registrata al pagamento.
  const { data: righe, error } = await supabase
    .from("ai_subscriptions")
    .select("id")
    .eq("stripe_subscription_id", subscriptionId)
    .limit(1);
  // Nel dubbio non lo si tratta da piano: l'evento va in errore e Stripe lo riconsegna.
  if (error) throw new Error(`abbonamento Agenti AI non verificabile: ${error.message}`);
  if (righe?.length) return true;
  // Fattura arrivata senza i metadati dell'abbonamento: lo si chiede a Stripe.
  if (metadata == null && stripeSecretKey) {
    try {
      const res = await fetch(`https://api.stripe.com/v1/subscriptions/${subscriptionId}`, {
        headers: { Authorization: `Bearer ${stripeSecretKey}` },
      });
      const sub = await res.json();
      return sub?.metadata?.type === ABBONAMENTO_AGENTI_AI;
    } catch (e) {
      console.error("[stripe-webhook] tipo dell'abbonamento non letto:", (e as Error).message);
    }
  }
  return false;
}

/** Stato Stripe dell'abbonamento → stato in ai_subscriptions (null: resta com'è). */
function statoAgentiAI(statoStripe: string): string | null {
  switch (statoStripe) {
    case "active":
      return "active";
    case "trialing":
      return "trial";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      // incomplete: il primo pagamento è ancora in corso, si aspetta.
      return null;
  }
}

/**
 * Scrive su ai_subscriptions lo stato di QUESTO abbonamento, e nient'altro.
 * Se la riga non c'è ancora (evento arrivato prima del checkout.session.completed)
 * non la si crea qui: la registra il checkout.
 */
async function aggiornaAbbonamentoAgentiAI(
  supabase: SupabaseClient,
  subscriptionId: string,
  campi: { status: string; current_period_end?: string },
) {
  // Filtro sull'abbonamento, non sull'azienda: l'evento tardivo di un
  // abbonamento vecchio non riscrive quello nuovo.
  let aggiornamento = supabase
    .from("ai_subscriptions")
    .update({ ...campi, updated_at: new Date().toISOString() })
    .eq("stripe_subscription_id", subscriptionId);
  // Su Stripe un abbonamento cancellato non si riapre (se ne apre un altro, con
  // un altro id): una fattura o un aggiornamento riconsegnati dopo la disdetta
  // non lo rimettono attivo.
  if (campi.status !== "canceled") aggiornamento = aggiornamento.neq("status", "canceled");
  const { error } = await aggiornamento;
  if (error) throw new Error(`aggiornamento abbonamento Agenti AI fallito: ${error.message}`);
}

async function handleCheckoutCompleted(
  supabase: SupabaseClient,
  session: any,
  stripeSecretKey: string
) {
  const companyId = session.metadata?.company_id;
  const metadataType = session.metadata?.type;

  if (metadataType === SMS_CHECKOUT_TYPE) {
    await confermaPagamentoSms(session, (dati) => supabase.rpc("sms_accredita_checkout", dati));
    return;
  }
  if (!companyId) return;

  if (metadataType === "free_upgrade") {
    if (session.payment_status !== "paid") return;
    if (!stripeSecretKey.startsWith("sk_test_") || !session.subscription || session.livemode !== false) throw new Error("Upgrade non disponibile");
    const result = await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(session.subscription),
      {headers:{Authorization:"Bearer "+stripeSecretKey}});
    if (!result.ok) throw new Error("Abbonamento non verificabile");
    const sub = await result.json();
    if (!verifiedFreeUpgrade(session,sub,session.metadata.price_id)) throw new Error("Abbonamento non coerente");
    const period = getSubscriptionPeriod(sub);
    const {error} = await supabase.rpc("apply_free_upgrade",{
      tenant:companyId, target_plan:session.metadata.plan_id, customer_ref:session.customer,
      subscription_ref:session.subscription, price_ref:session.metadata.price_id,
      starts:period.start, ends:period.end
    });
    if(error) throw error;
    return;
  }

  // ── Setup Card (aggiunta carta senza addebito → sblocca gli strumenti a costo) ──
  if (metadataType === "setup_card") {
    let pmId: string | null = null;
    if (session.setup_intent) {
      try {
        const siRes = await fetch(
          `https://api.stripe.com/v1/setup_intents/${session.setup_intent}`,
          { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
        );
        const si = await siRes.json();
        pmId = si.payment_method ?? null;
      } catch (e) {
        console.error("Failed to read setup_intent:", e);
      }
    }
    // Fallback: se il setup_intent non ha restituito la payment method, prendi
    // l'ultima carta salvata sul customer (così non restiamo senza default).
    if (!pmId && session.customer) {
      try {
        const pmRes = await fetch(
          `https://api.stripe.com/v1/payment_methods?customer=${session.customer}&type=card&limit=1`,
          { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
        );
        const pmList = await pmRes.json();
        pmId = pmList?.data?.[0]?.id ?? null;
      } catch (e) {
        console.error("Failed to list payment methods:", e);
      }
    }
    // Imposta la carta come metodo di pagamento di default del customer (addebiti futuri).
    if (pmId && session.customer) {
      try {
        await fetch(`https://api.stripe.com/v1/customers/${session.customer}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ "invoice_settings[default_payment_method]": pmId }),
        });
      } catch (e) {
        console.error("Failed to set default payment method:", e);
      }
    }
    // Segna payment_method='stripe' SOLO se c'è davvero una carta di default,
    // altrimenti il flag resterebbe disallineato dalla realtà Stripe e il
    // rinnovo fallirebbe pur mostrando "carta a posto".
    await supabase
      .from("companies")
      .update({ payment_method: pmId ? "stripe" : "none" })
      .eq("id", companyId);
    // Unifica la carta anche per l'auto-ricarica crediti (tutti i wallet).
    await saveCardForAutoTopup(supabase, stripeSecretKey, companyId, (session.customer as string | null) ?? null, pmId);
    return;
  }

  // ── Plan Signup (checkout pubblico offerta in trattativa → attiva l'azienda) ──
  // La sessione è mode=subscription: al completamento l'abbonamento è attivo e la
  // carta è agganciata al customer. Sblocchiamo il gate di attivazione dell'azienda.
  if (metadataType === "plan_signup") {
    const planId = session.metadata?.plan_id || null;
    const update: Record<string, unknown> = {
      status: "active",
      payment_method: "stripe",
      trial_ends_at: null,
    };
    if (planId) update.subscription_plan_id = planId;
    await aggiornaAzienda(supabase, companyId, update);

    // Registro abbonamento canonico (pannello Abbonamento, MRR, cancellazione).
    // Una riga per azienda: si aggiorna quella che c'è, o si crea.
    if (planId) {
      const isYearly = session.metadata?.billing_period === "yearly";
      // Rinnovo provvisorio: +1 mese/anno da adesso. Il valore reale arriva subito
      // dopo via customer.subscription.created/updated (extractPeriod da Stripe) e
      // sovrascrive questo; nel frattempo la card Abbonamento mostra già la data.
      // Si parte dalla data della sessione, che è la stessa a ogni riconsegna dell'evento.
      const periodStart = typeof session.created === "number" ? new Date(session.created * 1000) : new Date();
      const periodEnd = new Date(periodStart);
      if (isYearly) periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      else periodEnd.setMonth(periodEnd.getMonth() + 1);
      await registraAbbonamento(supabase, {
        company_id: companyId,
        plan_id: planId,
        billing_period: isYearly ? "yearly" : "monthly",
        status: "active",
        stripe_subscription_id: (session.subscription as string | null) ?? null,
        current_period_start: periodStart.toISOString(),
        current_period_end: periodEnd.toISOString(),
        canceled_at: null,
      }, { periodoProvvisorio: true });
    }

    // Salva la carta come default del customer (pmId null → la funzione la recupera).
    await saveCardForAutoTopup(supabase, stripeSecretKey, companyId, (session.customer as string | null) ?? null, null);

    // Avviso interno: NUOVO CLIENTE PAGANTE. È il fatto che il titolare vuole
    // sapere subito, quindi non passa dal builder delle automazioni.
    try {
      const { data: az } = await supabase
        .from("companies").select("name, business_name, vat_number").eq("id", companyId).maybeSingle();
      const { data: piano } = planId
        ? await supabase.from("subscription_plans").select("name").eq("id", planId).maybeSingle()
        : { data: null };
      const importo = typeof session.amount_total === "number" ? formatEur(session.amount_total / 100) : "—";
      await notificaInterna(supabase, {
        oggetto: `🎉 Nuovo cliente pagante: ${az?.name ?? "azienda"} — ${importo}`,
        sommario: `${az?.business_name || az?.name || "Una nuova azienda"} ha completato l'iscrizione e il primo pagamento.`,
        dettagli: [
          ["Azienda", az?.business_name || az?.name || "—"],
          ["P.IVA", az?.vat_number || "—"],
          ["Piano", piano?.name || "—"],
          ["Periodo", session.metadata?.billing_period === "yearly" ? "Annuale" : "Mensile"],
          ["Importo", importo],
          ["Metodo", "Stripe"],
          ["Data", formatDateIt(new Date())],
        ],
        url: `${APP_BASE}/admin/aziende/${companyId}`,
        urlLabel: "Apri la scheda azienda",
        dedupeKey: `nuovo_cliente:${companyId}`,
      });
    } catch (e) {
      console.warn("[stripe-webhook] avviso interno nuovo cliente fallito:", (e as Error)?.message);
    }
    return;
  }

  // ── Email Credits Purchase ──
  if (metadataType === "email_credits") {
    const amountEur = parseFloat(session.metadata?.amount_eur || "0");
    if (amountEur > 0) {
      const { error: addEmailErr } = await supabase.rpc("add_email_credits_with_log", {
        p_company_id: companyId,
        p_amount: amountEur,
        p_type: "topup",
        p_description: `Acquisto Stripe - €${amountEur}`,
        p_metadata: { stripe_session_id: session.id, payment_intent: session.payment_intent },
      });
      // Soldi già incassati: se l'accredito fallisce NON ingoiare l'errore → l'handler
      // torna 500 e Stripe riconsegna l'evento (idempotente) finché va a buon fine.
      if (addEmailErr) throw new Error(`add_email_credits_with_log failed: ${addEmailErr.message}`);

      if (session.payment_intent) {
        try {
          const piRes = await fetch(
            `https://api.stripe.com/v1/payment_intents/${session.payment_intent}`,
            { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
          );
          const pi = await piRes.json();
          if (pi.payment_method) {
            await supabase
              .from("company_auto_topup")
              .upsert(
                { company_id: companyId, wallet_type: "email", stripe_payment_method_id: pi.payment_method, payment_method: "stripe" },
                { onConflict: "company_id,wallet_type" }
              );
          }
        } catch (e) {
          console.error("Failed to save payment method:", e);
        }
      }
    }
    return;
  }

  // ── WhatsApp Credits Purchase ──
  if (metadataType === "whatsapp_credits") {
    const amountEur = parseFloat(session.metadata?.amount_eur || "0");
    if (amountEur > 0) {
      const { error: addWaErr } = await supabase.rpc("add_whatsapp_credits_with_log", {
        p_company_id: companyId,
        p_amount: amountEur,
        p_type: "topup",
        p_description: `Acquisto Stripe - €${amountEur}`,
        p_metadata: { stripe_session_id: session.id, payment_intent: session.payment_intent },
      });
      if (addWaErr) throw new Error(`add_whatsapp_credits_with_log failed: ${addWaErr.message}`);

      // Salva payment method per auto top-up futuri
      if (session.payment_intent) {
        try {
          const piRes = await fetch(
            `https://api.stripe.com/v1/payment_intents/${session.payment_intent}`,
            { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
          );
          const pi = await piRes.json();
          if (pi.payment_method) {
            await supabase
              .from("company_auto_topup")
              .upsert(
                { company_id: companyId, wallet_type: "whatsapp", stripe_payment_method_id: pi.payment_method, payment_method: "stripe" },
                { onConflict: "company_id,wallet_type" }
              );
          }
        } catch (e) {
          console.error("Failed to save WhatsApp payment method:", e);
        }
      }
    }
    return;
  }

  // ── AI Credits Purchase (one-time top-up) ──
  // Diverso da ai_subscription: e' un acquisto crediti spot, non abbonamento.
  // Accredito atomico via update + insert log.
  if (metadataType === "ai_credits") {
    const amountEur = parseFloat(session.metadata?.amount_eur || "0");
    if (amountEur > 0) {
      // Accredito ATOMICO via RPC (UPDATE in-place con lock): elimina la race
      // read-modify-write su acquisti/retry concorrenti. 'ai_agents' → ai_credits.
      const { error: aiTopupErr } = await supabase.rpc("topup_service_credits", {
        p_service: "ai_agents",
        p_company_id: companyId,
        p_amount: amountEur,
      });
      if (aiTopupErr) throw new Error(`topup_service_credits(ai_agents) failed: ${aiTopupErr.message}`);

      // Log topup
      await supabase.from("ai_credit_topups").insert({
        company_id: companyId,
        amount_eur: amountEur,
        type: "topup",
        status: "completed",
        notes: `Acquisto Stripe - €${amountEur}`,
        payment_ref: session.id,
        payment_method: "stripe",
        processed_at: new Date().toISOString(),
      });

      // Salva payment method per auto top-up
      if (session.payment_intent) {
        try {
          const piRes = await fetch(
            `https://api.stripe.com/v1/payment_intents/${session.payment_intent}`,
            { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
          );
          const pi = await piRes.json();
          if (pi.payment_method) {
            await supabase
              .from("company_auto_topup")
              .upsert(
                { company_id: companyId, wallet_type: "ai", stripe_payment_method_id: pi.payment_method, payment_method: "stripe" },
                { onConflict: "company_id,wallet_type" }
              );
          }
        } catch (e) {
          console.error("Failed to save AI payment method:", e);
        }
      }
    }
    return;
  }

  // ── Render Credits Purchase (one-time, count-based) ──
  // Diverso dagli altri: render_credits e' "count" non "eur".
  // metadata.qty = numero di render acquistati (10/50/100).
  if (metadataType === "render_credits") {
    const qty = parseInt(session.metadata?.qty || "0");
    if (qty > 0) {
      // Accredito ATOMICO render (lock FOR UPDATE + upsert + ledger): elimina la
      // race read-modify-write su retry concorrenti. p_delta = render acquistati.
      const { error: rndErr } = await supabase.rpc("adjust_render_credits_atomic", {
        p_company_id: companyId,
        p_delta: qty,
        p_reason: `Acquisto render via Stripe (${session.id})`,
        p_adjusted_by: null,
      });
      if (rndErr) throw new Error(`adjust_render_credits_atomic failed: ${rndErr.message}`);
    }
    return;
  }

  // ── Add-on WhatsApp Business ──
  if (metadataType === ADDON_WHATSAPP) {
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
    if (!subscriptionId) {
      console.error(`[STRIPE] checkout add-on WhatsApp ${session.id} senza abbonamento`);
      return;
    }
    const prezzo = Number(session.metadata?.price_eur);
    await attivaAddonWhatsApp(supabase, companyId, subscriptionId, Number.isFinite(prezzo) ? prezzo : null);

    // La carta appena usata vale anche per gli strumenti a consumo (gli invii
    // WhatsApp compresi): chi non ne aveva una registrata ora ce l'ha. Un
    // account regalato resta "comped".
    const { data: azienda } = await supabase
      .from("companies")
      .select("payment_method")
      .eq("id", companyId)
      .maybeSingle();
    if (!azienda?.payment_method || azienda.payment_method === "none") {
      await supabase.from("companies").update({ payment_method: "stripe" }).eq("id", companyId);
    }
    await saveCardForAutoTopup(supabase, stripeSecretKey, companyId, (session.customer as string | null) ?? null, null);

    await supabase.from("subscription_logs").insert({
      company_id: companyId,
      event_type: "addon_whatsapp_attivato",
      notes: `Add-on WhatsApp Business attivato (${subscriptionId})`,
    });
    console.log(`[STRIPE] add-on WhatsApp attivo per ${companyId}`);
    return;
  }

  // ── AI Subscription ──
  if (metadataType === "ai_subscription") {
    const stripeSubscriptionId = session.subscription;
    const priceEur = parseFloat(session.metadata?.price_eur || "49");

    await supabase.from("ai_subscriptions").upsert(
      {
        company_id: companyId,
        status: "active",
        stripe_subscription_id: stripeSubscriptionId,
        price_eur: priceEur,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "company_id" }
    );

    // Bonus benvenuto — idempotente: controlliamo se già erogato
    const { data: existingBonus } = await supabase
      .from("ai_credit_topups")
      .select("id")
      .eq("company_id", companyId)
      .eq("type", "bonus")
      .eq("notes", "Bonus benvenuto AI")
      .maybeSingle();

    if (!existingBonus) {
      const { data: bonusSetting } = await supabase
        .from("platform_settings")
        .select("value")
        .eq("key", "ai_welcome_bonus_eur")
        .maybeSingle();
      const bonusEur = parseFloat(bonusSetting?.value || "5");
      if (bonusEur > 0) {
        // Accredito diretto via update atomico
        const { data: credits } = await supabase
          .from("ai_credits")
          .select("balance_eur, total_recharged_eur")
          .eq("company_id", companyId)
          .maybeSingle();
        const newBalance = Number(((credits?.balance_eur ?? 0) + bonusEur).toFixed(4));
        const newRecharged = Number(((credits?.total_recharged_eur ?? 0) + bonusEur).toFixed(4));
        if (credits) {
          await supabase
            .from("ai_credits")
            .update({ balance_eur: newBalance, total_recharged_eur: newRecharged })
            .eq("company_id", companyId);
        } else {
          await supabase.from("ai_credits").insert({
            company_id: companyId,
            balance_eur: bonusEur,
            total_recharged_eur: bonusEur,
          });
        }
        await supabase.from("ai_credit_topups").insert({
          company_id: companyId,
          amount_eur: bonusEur,
          type: "bonus",
          status: "completed",
          notes: "Bonus benvenuto AI",
          processed_at: new Date().toISOString(),
        });
      }
    }
    console.log(`[STRIPE] AI subscription activated for company ${companyId}`);
    return;
  }

  // ── Standard Subscription Purchase ──
  const planId = session.metadata?.plan_id;
  const stripeCustomerId = session.customer;
  const stripeSubscriptionId = session.subscription;

  // Prima si legge l'abbonamento, poi si scrive: se Stripe non risponde l'evento si ripete da capo.
  const sub = planId && stripeSubscriptionId
    ? await leggiAbbonamentoStripe(stripeSubscriptionId, stripeSecretKey) : null;
  // Evento riconsegnato quando l'abbonamento è già stato disdetto: non lo si riattiva.
  if (abbonamentoFinito(sub?.status)) {
    console.log(`[STRIPE] checkout ${session.id}: abbonamento ${stripeSubscriptionId} già finito, non riattivato`);
    return;
  }

  await aggiornaAzienda(supabase, companyId, {
    stripe_customer_id: stripeCustomerId,
    status: "active",
    payment_method: "stripe",
    stripe_subscription_status: "active",
    payment_failure_count: 0,
    dunning_status: "none",
  });

  if (planId && stripeSubscriptionId && sub) {
    const period = getSubscriptionPeriod(sub);
    await registraAbbonamento(supabase, {
      company_id: companyId,
      plan_id: planId,
      status: "active",
      stripe_subscription_id: stripeSubscriptionId,
      billing_period: sub.items?.data?.[0]?.price?.recurring?.interval === "year" ? "yearly" : "monthly",
      current_period_start: period.start,
      current_period_end: period.end,
      // Chi torna dopo una disdetta riusa la stessa riga: la vecchia data la farebbe sembrare ancora disdetta.
      canceled_at: disdettaProgrammata(sub),
    });

    await aggiornaAzienda(supabase, companyId, { subscription_plan_id: planId });
  }

  // Unifica la carta: la stessa carta dell'abbonamento serve all'auto-ricarica crediti.
  await saveCardForAutoTopup(supabase, stripeSecretKey, companyId, (stripeCustomerId as string | null) ?? null, null);

  // Una riga sola nello storico, anche se l'evento viene riconsegnato.
  const notaPagamento = `Pagamento Stripe completato (${stripeSubscriptionId})`;
  const { data: giaScritto } = await supabase.from("subscription_logs").select("id")
    .eq("company_id", companyId).eq("event_type", "payment_completed").eq("notes", notaPagamento).limit(1);
  if (!giaScritto?.length) {
    await supabase.from("subscription_logs").insert({
      company_id: companyId,
      event_type: "payment_completed",
      new_status: "active",
      plan_id: planId || null,
      notes: notaPagamento,
    });
  }
}

async function syncWholesaleInvoice(supabase: SupabaseClient, stripe: Stripe, invoice: Stripe.Invoice) {
  const producerId = invoice.metadata?.produttore_id;
  const period = invoice.metadata?.period;
  if (!producerId || !period || invoice.metadata?.wholesale_key !== `wholesale:${producerId}:${period}`) return;

  // Stripe can deliver payment events out of order. Read the current invoice
  // and keep a paid account closed even if a concurrent older event arrives.
  const current = await stripe.invoices.retrieve(invoice.id);
  const customerId = typeof current.customer === "string" ? current.customer : current.customer?.id;
  let update = supabase.from("produttori_conti_wholesale").update({
    stripe_invoice_id: invoice.id, stripe_status: current.status, updated_at: new Date().toISOString(),
  }).eq("produttore_id", producerId).eq("period", period).eq("stripe_customer_id", customerId ?? "")
    .or(`stripe_invoice_id.is.null,stripe_invoice_id.eq.${invoice.id}`);
  if (current.status !== "paid") update = update.or("stripe_status.is.null,stripe_status.neq.paid");
  const { error } = await update;
  if (error) throw new Error(error.message);
}

async function handleInvoicePaid(
  supabase: SupabaseClient,
  invoice: any,
  stripeSecretKey: string
) {
  const stripeSubscriptionId = invoice.subscription;
  const stripeCustomerId = invoice.customer;
  if (!stripeSubscriptionId) return;

  const company = await getCompanyByStripeCustomer(supabase, stripeCustomerId);
  if (!company) return;

  // Sync invoice to subscription_invoices
  await upsertSubscriptionInvoice(supabase, company.id, invoice, stripeCustomerId);

  // Non riattivare company churned/expired: l'invoice potrebbe essere un credit note
  // tardivo o un rimborso parziale. Lasciamo traccia in subscription_invoices ma
  // non tocchiamo lo stato della company.
  if (company.status === "expired" || company.status === "churned") {
    console.log(`[STRIPE] invoice.paid ignored for ${company.status} company ${company.id}`);
    return;
  }

  const sub = await leggiAbbonamentoStripe(stripeSubscriptionId, stripeSecretKey);

  // Rinnovo dell'add-on WhatsApp: periodo del piano e solleciti non c'entrano.
  const eAddon = await eAddonWhatsApp(supabase, company.id, stripeSubscriptionId, sub?.metadata ?? null);
  // Rinnovo degli Agenti AI: si aggiorna il loro abbonamento, non il piano.
  const eAgentiAI = !eAddon && await eAbbonamentoAgentiAI(supabase, stripeSubscriptionId, sub?.metadata ?? null);
  const period = getSubscriptionPeriod(sub);

  if (eAgentiAI) {
    await aggiornaAbbonamentoAgentiAI(supabase, stripeSubscriptionId, {
      status: "active",
      ...(period.end ? { current_period_end: period.end } : {}),
    });
  } else if (!eAddon) {
    const { error: rinnovoError } = await supabase
      .from("company_subscriptions")
      .update({
        status: "active",
        current_period_start: period.start,
        current_period_end: period.end,
      })
      .eq("company_id", company.id);
    if (rinnovoError) throw new Error(`Rinnovo dell'abbonamento non registrato: ${rinnovoError.message}`);

    // Reset dunning on successful payment
    await aggiornaAzienda(supabase, company.id, {
      stripe_subscription_status: "active",
      payment_failure_count: 0,
      dunning_status: "none",
      last_payment_failure_at: null,
      dunning_started_at: null,
    });
  }

  const descrizioneFattura = eAddon
    ? "Fattura add-on WhatsApp Business pagata"
    : eAgentiAI ? "Fattura abbonamento Agenti AI pagata" : "Fattura Stripe pagata";
  await supabase.from("subscription_logs").insert({
    company_id: company.id,
    event_type: "invoice_paid",
    notes: `${descrizioneFattura} (${invoice.id})`,
  });

  // Email "ricevuta pagamento" all'admin (best-effort, dedup su invoice.id).
  // CTA = hosted_invoice_url Stripe (fattura scaricabile), fallback pagina abbonamento.
  try {
    const contact = await getCompanyAdminContact(supabase, company.id);
    if (contact) {
      let last4 = "····";
      try {
        const chargeId = typeof invoice.charge === "string" ? invoice.charge : null;
        if (chargeId) {
          const chRes = await fetch(`https://api.stripe.com/v1/charges/${chargeId}`, {
            headers: { Authorization: `Bearer ${stripeSecretKey}` },
          });
          const ch = await chRes.json();
          last4 = ch?.payment_method_details?.card?.last4 ?? "····";
        }
      } catch { /* fallback "····" */ }
      await sendSystemEmail(supabase, {
        templateName: "payment_received",
        companyId: company.id,
        to: contact.email,
        userId: contact.userId,
        dedupeKey: `invoice:${invoice.id}`,
        props: {
          recipientName: contact.firstName || "Admin",
          // Senza questo l'oggetto usciva come "Pagamento ricevuto — fattura
          // undefined": il template lo interpola, il webhook non lo passava.
          invoiceNumber: invoice.number || invoice.id || "—",
          amountFormatted: typeof invoice.amount_paid === "number" ? formatEur(invoice.amount_paid / 100) : "—",
          paymentMethod: "Carta",
          last4,
          eventDate: formatDateIt(new Date()),
          ctaUrl: invoice.hosted_invoice_url || `${APP_BASE}/azienda/impostazioni/abbonamento`,
        },
      });
    }
  } catch (e) {
    console.warn("[stripe-webhook] email payment_received fallita:", (e as Error)?.message);
  }

  // Avviso interno: OGNI incasso, anche i rinnovi. Stessa dedupe della ricevuta
  // al cliente (invoice.id), così un riascolto dell'evento Stripe non duplica.
  try {
    await notificaInterna(supabase, {
      oggetto: `💰 Incasso ${typeof invoice.amount_paid === "number" ? formatEur(invoice.amount_paid / 100) : ""} — ${company.name ?? "cliente"}`.trim(),
      sommario: `Pagamento ricevuto da ${company.name ?? "un cliente"}.`,
      dettagli: [
        ["Azienda", company.name ?? "—"],
        ["Importo", typeof invoice.amount_paid === "number" ? formatEur(invoice.amount_paid / 100) : "—"],
        ["Fattura Stripe", invoice.number || invoice.id || "—"],
        ["Data", formatDateIt(new Date())],
      ],
      url: invoice.hosted_invoice_url || `${APP_BASE}/admin/aziende/${company.id}`,
      urlLabel: invoice.hosted_invoice_url ? "Vedi la fattura Stripe" : "Apri la scheda azienda",
      dedupeKey: `incasso:${invoice.id}`,
    });
  } catch (e) {
    console.warn("[stripe-webhook] avviso interno incasso fallito:", (e as Error)?.message);
  }

  // Trigger di PIATTAFORMA: pagamento abbonamento ricevuto (best-effort).
  const cPaid = company as { id: string; name?: string };
  await emitPlatformEvent(supabase, PLATFORM_EVENTS.PAYMENT_RECEIVED, {
    entityId: cPaid.id,
    entityType: "company",
    payload: {
      "azienda.id": cPaid.id,
      "azienda.name": cPaid.name ?? null,
      "pagamento.importo": typeof invoice.amount_paid === "number" ? invoice.amount_paid / 100 : null,
      "pagamento.data": new Date().toISOString(),
      "pagamento.metodo": "stripe",
    },
  });

  // Meta CAPI (pixel piattaforma EiC) — eventi per Custom Audience di
  // remarketing. Subscribe SOLO sul primo abbonamento (billing_reason
  // subscription_create); Purchase su ogni fattura pagata (valore reale).
  // Best-effort + no-op se EIC_CAPI_PIXEL_TOKEN non è configurato.
  // Senza IVA: è il ricavo, e resta confrontabile con le campagne di prima.
  const pagato = typeof invoice.amount_paid === "number" ? invoice.amount_paid : null;
  const valueEur = pagato === null ? undefined : Math.min(pagato, invoice.total_excluding_tax ?? pagato) / 100;
  const capiUser = {
    email: typeof invoice.customer_email === "string" ? invoice.customer_email : undefined,
    external_id: cPaid.id,
  };
  const capiCustom = {
    value: valueEur,
    currency: String(invoice.currency ?? "eur").toUpperCase(),
    content_name: "Abbonamento EiC",
    content_category: "subscription",
  };
  if (invoice.billing_reason === "subscription_create") {
    await sendPlatformCapiEvent("Subscribe", capiUser, capiCustom, `sub-${cPaid.id}-${invoice.id}`);
  }
  await sendPlatformCapiEvent("Purchase", capiUser, capiCustom, `pur-${invoice.id}`);
}

async function handleInvoicePaymentFailed(
  supabase: SupabaseClient,
  invoice: any,
  stripeSecretKey: string
) {
  const stripeCustomerId = invoice.customer;
  if (!stripeCustomerId) return;

  const company = await getCompanyByStripeCustomer(supabase, stripeCustomerId);
  if (!company) return;

  // Sync failed invoice to subscription_invoices
  await upsertSubscriptionInvoice(supabase, company.id, invoice, stripeCustomerId);

  // Add-on WhatsApp non pagato: Stripe ritenta da solo e, se si arrende,
  // l'abbonamento chiude e l'add-on si spegne (handleSubscriptionUpdated o
  // Deleted). Il piano dell'azienda non entra nei solleciti per l'accessorio.
  const subscriptionIdFallita = typeof invoice.subscription === "string" ? invoice.subscription : null;
  if (await eAddonWhatsApp(supabase, company.id, subscriptionIdFallita, invoice.subscription_details?.metadata ?? null, stripeSecretKey)) {
    await supabase.from("subscription_logs").insert({
      company_id: company.id,
      event_type: "payment_failed",
      notes: `Pagamento add-on WhatsApp Business fallito - ${invoice.id}`,
    });
    try {
      await notificaInterna(supabase, {
        oggetto: `⚠️ Add-on WhatsApp non pagato — ${company.name ?? "cliente"}`,
        sommario: `Il rinnovo dell'add-on WhatsApp Business di ${company.name ?? "un cliente"} è stato rifiutato. Stripe ritenta; se si arrende, l'add-on si spegne da solo.`,
        dettagli: [
          ["Azienda", company.name ?? "—"],
          ["Fattura Stripe", invoice.number || invoice.id || "—"],
        ],
        url: `${APP_BASE}/admin/aziende/${company.id}`,
        urlLabel: "Apri la scheda azienda",
        dedupeKey: `addon-whatsapp-non-pagato:${invoice.id}`,
      });
    } catch (e) {
      console.warn("[stripe-webhook] avviso add-on WhatsApp non pagato fallito:", (e as Error)?.message);
    }
    return;
  }

  // Agenti AI non pagati: il loro abbonamento passa a past_due e Stripe ritenta;
  // l'esito finale arriva come aggiornamento o disdetta dell'abbonamento. I
  // solleciti restano per il piano, non per un abbonamento accessorio.
  if (await eAbbonamentoAgentiAI(supabase, subscriptionIdFallita, invoice.subscription_details?.metadata ?? null, stripeSecretKey)) {
    if (subscriptionIdFallita) {
      await aggiornaAbbonamentoAgentiAI(supabase, subscriptionIdFallita, { status: "past_due" });
    }
    await supabase.from("subscription_logs").insert({
      company_id: company.id,
      event_type: "payment_failed",
      notes: `Pagamento abbonamento Agenti AI fallito - ${invoice.id}`,
    });
    try {
      await notificaInterna(supabase, {
        oggetto: `⚠️ Agenti AI non pagati — ${company.name ?? "cliente"}`,
        sommario: `Il rinnovo dell'abbonamento Agenti AI di ${company.name ?? "un cliente"} è stato rifiutato. Stripe ritenta l'addebito; il piano dell'azienda non è toccato.`,
        dettagli: [
          ["Azienda", company.name ?? "—"],
          ["Fattura Stripe", invoice.number || invoice.id || "—"],
        ],
        url: `${APP_BASE}/admin/aziende/${company.id}`,
        urlLabel: "Apri la scheda azienda",
        dedupeKey: `agenti-ai-non-pagati:${invoice.id}`,
      });
    } catch (e) {
      console.warn("[stripe-webhook] avviso Agenti AI non pagati fallito:", (e as Error)?.message);
    }
    return;
  }

  // Increment failure count
  const { data: current } = await supabase
    .from("companies")
    .select("payment_failure_count")
    .eq("id", company.id)
    .single();

  // PERCHE' e' stato rifiutato. Senza questo restava solo "pagamento fallito
  // (tentativo #3)", e carta scaduta, fondi insufficienti e 3D Secure mancante
  // chiedono tre azioni diverse: non distinguerli significa non poter fare
  // niente di utile. L'invoice porta solo l'id del PaymentIntent, il motivo sta
  // dentro il PaymentIntent.
  let motivoRifiuto: string | null = null;
  const piId = typeof invoice.payment_intent === "string" ? invoice.payment_intent : null;
  if (piId && stripeSecretKey) {
    try {
      const piRes = await fetch(`https://api.stripe.com/v1/payment_intents/${piId}`, {
        headers: { Authorization: `Bearer ${stripeSecretKey}` },
      });
      const pi = await piRes.json();
      const err = pi?.last_payment_error;
      if (err) {
        motivoRifiuto = [err.decline_code, err.code, err.message]
          .filter(Boolean).join(" | ").slice(0, 500);
      }
    } catch (e) {
      console.error("[stripe-webhook] motivo rifiuto non recuperato:", (e as Error).message);
    }
  }

  const failureCount = (current?.payment_failure_count || 0) + 1;
  let dunningStatus = "warning"; // 1st failure
  if (failureCount >= 3) dunningStatus = "critical";
  else if (failureCount >= 2) dunningStatus = "escalated";

  const updateData: Record<string, unknown> = {
    payment_failure_count: failureCount,
    dunning_status: dunningStatus,
    stripe_subscription_status: "past_due",
    last_payment_failure_at: new Date().toISOString(),
    last_payment_failure_reason: motivoRifiuto,
  };
  if (failureCount === 1) {
    updateData.dunning_started_at = new Date().toISOString();
  }

  await supabase.from("companies").update(updateData).eq("id", company.id);

  await supabase.from("subscription_logs").insert({
    company_id: company.id,
    event_type: "payment_failed",
    new_status: "past_due",
    notes: `Pagamento fallito (tentativo #${failureCount}) - ${invoice.id}`
      + (motivoRifiuto ? ` — ${motivoRifiuto}` : ""),
  });

  // Trigger dunning immediately — non bloccare: errori non critici
  const cronSecret = Deno.env.get("INTERNAL_CRON_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (cronSecret && supabaseUrl) {
    fetch(`${supabaseUrl}/functions/v1/process-dunning`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-cron-secret": cronSecret,
      },
      body: JSON.stringify({ triggered_by: "stripe_payment_failed", company_id: company.id }),
    }).catch((e) =>
      console.error("[stripe-webhook] Failed to trigger process-dunning:", (e as Error).message)
    );
  }

  // ─── CUSTOMER OS — avviso allo staff: chi, quanto e perché ───────────────
  await avviaWorkflowInterno(supabase, "cfo.payment_failed_alert", "beatrice-cfo-daily", company.id, {
    company_id: company.id,
    invoice_id: invoice.id,
    amount: (invoice.amount_due ?? 0) / 100,
    reason: motivoRifiuto ?? `tentativo n. ${failureCount}`,
    failure_count: failureCount,
    dunning_status: dunningStatus,
    triggered_at: new Date().toISOString(),
  });
}

async function handleSubscriptionDeleted(
  supabase: SupabaseClient,
  subscription: any
) {
  const stripeCustomerId = subscription.customer;
  const company = await getCompanyByStripeCustomer(supabase, stripeCustomerId);
  if (!company) return;

  // Disdetto l'add-on WhatsApp: si spegne l'add-on, l'azienda resta com'è.
  if (await eAddonWhatsApp(supabase, company.id, subscription.id, subscription.metadata ?? {})) {
    await disattivaAddonWhatsApp(supabase, company.id, subscription.id, "abbonamento cancellato");
    return;
  }

  // Disdetti gli Agenti AI: si chiude il loro abbonamento, l'azienda resta com'è.
  // Evento suo nel registro: "subscription_canceled" conterebbe l'azienda tra
  // quelle perse nelle metriche SaaS.
  if (await eAbbonamentoAgentiAI(supabase, subscription.id, subscription.metadata ?? {})) {
    await aggiornaAbbonamentoAgentiAI(supabase, subscription.id, { status: "canceled" });
    await supabase.from("subscription_logs").insert({
      company_id: company.id,
      event_type: "agenti_ai_disdetti",
      notes: `Abbonamento Agenti AI cancellato (${subscription.id})`,
    });
    return;
  }

  await aggiornaAzienda(supabase, company.id, {
    status: "expired",
    stripe_subscription_status: "canceled",
    dunning_status: "churned",
  });

  const { error: disdettaError } = await supabase
    .from("company_subscriptions")
    .update({ status: "canceled", canceled_at: new Date().toISOString() })
    .eq("company_id", company.id);
  if (disdettaError) throw new Error(`Disdetta non registrata: ${disdettaError.message}`);

  await supabase.from("subscription_logs").insert({
    company_id: company.id,
    event_type: "subscription_canceled",
    old_status: company.status,
    new_status: "expired",
    notes: "Abbonamento Stripe cancellato",
  });

  // Trigger di PIATTAFORMA: abbonamento cancellato (best-effort) per builder admin.
  const cCancel = company as { id: string; name?: string };
  await emitPlatformEvent(supabase, PLATFORM_EVENTS.SUBSCRIPTION_CANCELLED, {
    entityId: cCancel.id,
    entityType: "company",
    payload: {
      "azienda.id": cCancel.id,
      "azienda.name": cCancel.name ?? null,
      "abbonamento.piano": null,
      "abbonamento.motivo": "stripe_cancellation",
    },
  });
}

async function handleSubscriptionUpdated(
  supabase: SupabaseClient,
  subscription: any,
  precedente: any = null,
) {
  const stripeCustomerId = subscription.customer;
  const company = await getCompanyByStripeCustomer(supabase, stripeCustomerId);
  if (!company) return;

  // Add-on WhatsApp: segue il suo abbonamento, senza toccare stato e periodo del piano.
  if (await eAddonWhatsApp(supabase, company.id, subscription.id, subscription.metadata ?? {})) {
    await aggiornaAddonWhatsApp(supabase, company.id, subscription);
    return;
  }

  // Agenti AI: stato e rinnovo vanno su ai_subscriptions. Niente di quello che
  // segue vale per loro: stato e periodo del piano, email di disdetta del piano,
  // prova e onboarding.
  if (await eAbbonamentoAgentiAI(supabase, subscription.id, subscription.metadata ?? {})) {
    const stato = statoAgentiAI(String(subscription.status ?? ""));
    if (stato) {
      const periodo = getSubscriptionPeriod(subscription);
      await aggiornaAbbonamentoAgentiAI(supabase, subscription.id, {
        status: stato,
        ...(periodo.end ? { current_period_end: periodo.end } : {}),
      });
    }
    return;
  }

  const stripeStatus = subscription.status; // active, past_due, canceled, unpaid, etc.
  const previousStatus = (company as { stripe_subscription_status?: string })
    .stripe_subscription_status;

  await aggiornaAzienda(supabase, company.id, { stripe_subscription_status: stripeStatus });

  // Il piano segue il prezzo pagato, ma solo quando il prezzo cambia davvero: chi passa a un altro piano dal
  // portale Stripe deve ritrovarselo nell'app, chi rinnova un piano concordato a mano deve tenerselo.
  const prezzoStripe = prezzoDellAbbonamento(subscription);
  let piano: PianoConPrezzi | null = null;
  if (prezzoStripe && prezzoCambiato(subscription, precedente) && /^[\w-]+$/.test(prezzoStripe)) {
    const { data: piani, error: pianiError } = await supabase
      .from("subscription_plans")
      .select("id, name, stripe_price_monthly_id, stripe_price_yearly_id")
      .or(`stripe_price_monthly_id.eq.${prezzoStripe},stripe_price_yearly_id.eq.${prezzoStripe}`);
    if (pianiError) throw new Error(pianiError.message);
    piano = pianoPagato(subscription, (piani ?? []) as PianoConPrezzi[]);
  }

  const period = getSubscriptionPeriod(subscription);
  const ciclo = cicloDellAbbonamento(subscription);
  if (period.end || period.start) {
    const { error: aggiornaError } = await supabase
      .from("company_subscriptions")
      .update({
        status: stripeStatus === "active" ? "active" : stripeStatus,
        current_period_start: period.start,
        current_period_end: period.end,
        // Disdetta a fine periodo: valorizzata finché è in programma, vuota se viene ritirata.
        canceled_at: disdettaProgrammata(subscription),
        ...(ciclo ? { billing_period: ciclo } : {}),
        ...(piano ? { plan_id: piano.id } : {}),
      })
      .eq("company_id", company.id);
    if (aggiornaError) throw new Error(`Aggiornamento dell'abbonamento fallito: ${aggiornaError.message}`);
  }

  if (piano) {
    const { data: cambiata, error: cambioError } = await supabase
      .from("companies")
      .update({ subscription_plan_id: piano.id })
      .eq("id", company.id)
      .or(`subscription_plan_id.is.null,subscription_plan_id.neq.${piano.id}`)
      .select("id");
    if (cambioError) throw new Error(cambioError.message);
    if (cambiata?.length) {
      await supabase.from("subscription_logs").insert({
        company_id: company.id,
        event_type: "plan_changed",
        plan_id: piano.id,
        notes: `Piano cambiato dal portale Stripe: ${piano.name ?? piano.id} (${subscription.id})`,
      });
    }
  }

  // Email "abbonamento cancellato" quando l'utente disdice a fine periodo
  // (cancel_at_period_end=true): il copy dice "continui a usare tutto fino al X"
  // e la CTA riattiva — semantica esatta di questo momento. Dedup su sub+periodo.
  if (subscription.cancel_at_period_end === true && period.end) {
    try {
      const contact = await getCompanyAdminContact(supabase, company.id);
      if (contact) {
        await sendSystemEmail(supabase, {
          templateName: "subscription_cancelled",
          companyId: company.id,
          to: contact.email,
          userId: contact.userId,
          dedupeKey: `subcancel:${subscription.id}:${period.end.slice(0, 10)}`,
          props: {
            recipientName: contact.firstName || "Admin",
            renewalDate: formatDateIt(new Date(period.end)),
            ctaUrl: `${APP_BASE}/azienda/impostazioni/abbonamento`,
          },
        });
      }
    } catch (e) {
      console.warn("[stripe-webhook] email subscription_cancelled fallita:", (e as Error)?.message);
    }
  }

  // Meta CAPI — StartTrial: l'azienda entra in prova (status trialing per la
  // prima volta) → audience di remarketing per chi prova ma non si abbona
  // (win-back). Best-effort + no-op se EIC_CAPI_PIXEL_TOKEN non è configurato.
  if (stripeStatus === "trialing" && previousStatus !== "trialing") {
    const { data: trialCompany } = await supabase
      .from("companies")
      .select("email")
      .eq("id", company.id)
      .maybeSingle();
    const trialEmail = (trialCompany as { email?: string } | null)?.email;
    await sendPlatformCapiEvent(
      "StartTrial",
      { email: typeof trialEmail === "string" ? trialEmail : undefined, external_id: company.id },
      { content_name: "Trial EiC", content_category: "subscription" },
      `trial-${company.id}-${subscription.id}`,
    );
  }

  // ─── CUSTOMER OS — Sofia onboarding kickoff su PRIMA attivazione ────────
  // Trigger SOLO se il vecchio status NON era active (transizione null→active
  // o trial→active, NON re-attivazioni dopo past_due).
  const isFirstActivation =
    stripeStatus === "active" &&
    (!previousStatus || previousStatus === "trialing" || previousStatus === "incomplete");
  if (isFirstActivation) {
    // Sofia scrive una bozza che resta in attesa: al cliente non parte niente.
    await avviaWorkflowInterno(supabase, "onboarding.kickoff_email", "sofia-onboarding", company.id, {
      stripe_subscription_id: subscription.id,
      previous_status: previousStatus ?? null,
      triggered_at: new Date().toISOString(),
    });
  }
}

/**
 * Registra il lavoro di un assistente e lo fa partire. Non lancia e non aspetta la risposta: a Stripe
 * si risponde comunque. Fino al 28/12/2026 il parametro aveva il nome sbagliato (`p_payload`) e
 * l'errore non veniva letto: non partiva niente e nessuno lo sapeva.
 */
async function avviaWorkflowInterno(
  supabase: SupabaseClient,
  workflowKey: string,
  funzione: string,
  companyId: string,
  payload: Record<string, unknown>,
) {
  try {
    const { data: runId, error } = await supabase.rpc("enqueue_customer_workflow", {
      p_workflow_key: workflowKey,
      p_company_id: companyId,
      p_trigger_payload: payload,
      p_triggered_by: "event",
    });
    if (error) {
      console.error(`[stripe-webhook] ${workflowKey} non registrato:`, error.message);
      return;
    }
    const cronSecret = Deno.env.get("INTERNAL_CRON_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!cronSecret || !supabaseUrl) return;
    const giro = fetch(`${supabaseUrl}/functions/v1/${funzione}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-cron-secret": cronSecret },
      body: JSON.stringify({ run_id: runId, workflow_key: workflowKey, company_id: companyId, payload }),
    }).then((r) => {
      if (!r.ok) console.error(`[stripe-webhook] ${workflowKey}: ${funzione} ha risposto ${r.status}`);
    }).catch((e) => console.error(`[stripe-webhook] ${workflowKey}:`, (e as Error).message));
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(giro);
  } catch (e) {
    console.error(`[stripe-webhook] ${workflowKey}:`, (e as Error).message);
  }
}

// ─── Referral Attribution ─────────────────────────────────

async function handleReferralAttribution(
  supabase: SupabaseClient,
  stripeCustomerId: string
) {
  try {
    // Recupera la company con referred_by
    const { data: company } = await supabase
      .from('companies')
      .select('id, referred_by, name')
      .eq('stripe_customer_id', stripeCustomerId)
      .maybeSingle();

    if (!company?.referred_by) return; // Nessun referral da attribuire

    // Verifica che non esista già in referral_companies
    const { data: existing } = await supabase
      .from('referral_companies')
      .select('id')
      .eq('referrer_id', company.referred_by)
      .eq('company_id', company.id)
      .maybeSingle();

    const { data: referrer } = await supabase
      .from('referrers')
      .select('referral_code')
      .eq('id', company.referred_by)
      .maybeSingle();

    if (referrer?.referral_code) {
      const { error } = await supabase.rpc('record_referral_conversion', {
        p_referral_code: referrer.referral_code,
        p_company_id: company.id,
        p_status: 'active',
      });
      if (error) {
        console.error('[stripe-webhook] record_referral_conversion error:', error);
        return;
      }
    }

    if (existing) return; // Già attribuito

    // Aggiorna conversion_rate del referrer
    await supabase.rpc('update_referrer_stats', { p_referrer_id: company.referred_by });

    // Notifica il partner della conversione
    await fetch(
      `${Deno.env.get('SUPABASE_URL')}/functions/v1/send-partner-notification`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-cron-secret': Deno.env.get('INTERNAL_CRON_SECRET') || Deno.env.get('CRON_SECRET') || '',
        },
        body: JSON.stringify({
          type:        'conversion',
          referrer_id: company.referred_by,
          data:        { company_name: company.name || 'Nuova azienda' },
        }),
      }
    ).catch((e) => console.error('[stripe-webhook] Referral notification error:', e));

    console.log(`[stripe-webhook] Referral attribuito: company=${company.id} → referrer=${company.referred_by}`);
  } catch (err) {
    console.error('[stripe-webhook] handleReferralAttribution error:', err);
  }
}

// ─── Main Handler ──────────────────────────────────────────

Deno.serve(conMetriche("stripe-webhook", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const stripeSecretKey = await getPlatformSetting("stripe_secret_key", "STRIPE_SECRET_KEY");
    if (!stripeSecretKey) {
      return new Response(JSON.stringify({ error: "Stripe non configurato" }), {
        status: 400,
        headers: secureHeaders,
      });
    }

    const body = await req.text();

    // ── Signature verification ──
    // SICUREZZA: rifiutiamo SEMPRE se il secret non è configurato. Prima il
    // webhook faceva JSON.parse del body non firmato → un attaccante poteva
    // forgiare `checkout.session.completed` e attivarsi un abbonamento gratis.
    const webhookSecret = await getPlatformSetting("stripe_webhook_secret", "STRIPE_WEBHOOK_SECRET");
    if (!webhookSecret) {
      console.error("[STRIPE] STRIPE_WEBHOOK_SECRET non configurato — reject all");
      return new Response(JSON.stringify({ error: "Webhook secret not configured on server" }), {
        status: 503,
        headers: secureHeaders,
      });
    }

    const signature = req.headers.get("stripe-signature");
    if (!signature) {
      return new Response(JSON.stringify({ error: "Missing stripe-signature header" }), {
        status: 400,
        headers: secureHeaders,
      });
    }

    let event: Stripe.Event;
    // Keep the webhook's configured API version when using the older Stripe SDK.
    const stripe = new Stripe(stripeSecretKey, { apiVersion: "2024-12-18.acacia" as Stripe.LatestApiVersion });
    try {
      // P0-5: in Deno NON usare constructEvent() sync — stripe-node l'ha
      // scritta sopra `require('crypto').createHmac()` che è Node API.
      // Deno espone solo WebCrypto (async), quindi il metodo sync o
      // lancia "subtle is not defined" o degrada silenziosamente in
      // qualche fork buggato. Risultato: la firma del webhook NON veniva
      // effettivamente verificata.
      // constructEventAsync + createSubtleCryptoProvider è la via supportata
      // ufficialmente da Stripe per runtime Deno/Cloudflare Workers.
      event = await stripe.webhooks.constructEventAsync(
        body,
        signature,
        webhookSecret,
        undefined, // tolerance default 300s
        Stripe.createSubtleCryptoProvider(),
      );
    } catch (err) {
      console.error("Stripe webhook signature verification failed:", err);
      return new Response(JSON.stringify({ error: "Invalid webhook signature" }), {
        status: 400,
        headers: secureHeaders,
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);

    // Extract company_id for logging
    const eventObject = event.data?.object;
    const invoiceObject = eventObject && "object" in eventObject && eventObject.object === "invoice"
      ? eventObject as Stripe.Invoice : null;
    const wholesaleInvoice = invoiceObject?.metadata?.produttore_id
      && /^\d{4}-(0[1-9]|1[0-2])$/.test(invoiceObject.metadata?.period ?? "") ? invoiceObject : null;
    const companyId = eventObject && "metadata" in eventObject ? eventObject.metadata?.company_id || null : null;
    const customer = eventObject && "customer" in eventObject ? eventObject.customer : null;
    const customerId = typeof customer === "string" ? customer : customer?.id;

    // ── Idempotency con CLAIM ATOMICO ─────────────────────────────────────
    // Il vecchio pattern SELECT('processed')→UPSERT('processing') aveva una
    // finestra di race: se l'handler supera i ~20s, Stripe ritenta MENTRE il
    // primo tentativo sta ancora girando; entrambi passavano il check e gli
    // accrediti (add_*_credits/topup) venivano eseguiti DUE volte per un solo
    // pagamento. Ora vince chi INSERISCE la riga (ignoreDuplicates): il
    // perdente vede lo stato del vincitore e decide — processed=skip,
    // processing recente=skip (owner vivo), processing stantio >5min o
    // error=reclaim (owner morto/timeout: si può rilavorare in sicurezza).
    const { data: claimed } = await supabase
      .from("stripe_events_log")
      .upsert(
        {
          stripe_event_id: event.id,
          event_type: event.type,
          company_id: companyId,
          payload: event.data,
          status: "processing",
          processed_at: new Date().toISOString(),
        },
        { onConflict: "stripe_event_id", ignoreDuplicates: true },
      )
      .select("id");

    if (!claimed || claimed.length === 0) {
      const { data: existing } = await supabase
        .from("stripe_events_log")
        .select("status, processed_at")
        .eq("stripe_event_id", event.id)
        .maybeSingle();

      if (existing?.status === "processed") {
        console.log(`[STRIPE] Event ${event.id} already processed, skipping`);
        return new Response(JSON.stringify({ received: true, already_processed: true }), {
          headers: secureHeaders,
        });
      }
      if (existing?.status === "processing") {
        const ageMs = existing.processed_at
          ? Date.now() - new Date(existing.processed_at as string).getTime()
          : Number.POSITIVE_INFINITY;
        if (ageMs < 5 * 60 * 1000) {
          console.log(`[STRIPE] Event ${event.id} in lavorazione da ${Math.round(ageMs / 1000)}s: skip retry concorrente`);
          return new Response(JSON.stringify({ received: true, in_progress: true }), {
            headers: secureHeaders,
          });
        }
      }
      // status='error' oppure 'processing' stantio: reclaim esplicito e si rilavora.
      await logStripeEvent(supabase, event.id, event.type, companyId, event.data, "processing");
    }

    // ── Eventi customer-scoped di clienti NON EiC (account Stripe condiviso) ─
    // Lo stesso account Stripe incassa anche altri prodotti AEDIX (es. Pratica
    // Rapida, abbonamenti WhatsApp venduti fuori piattaforma): i loro eventi
    // arrivano qui ma nessuna company ha quel stripe_customer_id. Prima gli
    // handler facevano `if (!company) return` in SILENZIO — impossibile
    // distinguere il rumore cross-prodotto da un VERO cliente EiC sganciato.
    // Ora l'evento è marcato processed con nota 'company_not_found:<cus>':
    // registro auditabile, e un mismatch reale si vede subito.
    const CUSTOMER_SCOPED_EVENTS = [
      "invoice.paid",
      "invoice.payment_failed",
      "invoice.created",
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ];
    if (!wholesaleInvoice && CUSTOMER_SCOPED_EVENTS.includes(event.type) && customerId) {
      let scopedCompany: Awaited<ReturnType<typeof getCompanyByStripeCustomer>>;
      try {
        scopedCompany = await getCompanyByStripeCustomer(supabase, customerId);
      } catch (e) {
        // Segnato «error», non lasciato «processing»: così la riconsegna di Stripe lo rilavora.
        const motivo = (e as Error).message;
        await logStripeEvent(supabase, event.id, event.type, companyId, event.data, "error", motivo);
        return new Response(JSON.stringify({ received: false, error: motivo }), { status: 500, headers: secureHeaders });
      }
      if (!scopedCompany) {
        await logStripeEvent(
          supabase, event.id, event.type, null, event.data,
          "processed", `company_not_found:${customerId}`,
        );
        return new Response(JSON.stringify({ received: true, skipped: "company_not_found" }), {
          headers: secureHeaders,
        });
      }
    }

    // P0-6: traccia esito handler per decidere lo status HTTP di ritorno.
    // Se ritornassimo sempre 200, Stripe considererebbe l'evento "consegnato"
    // anche quando il nostro handler fallisce, e non ritenterebbe mai. Con
    // l'idempotency check qui sopra (`status='processed'`) possiamo tornare
    // 500 in sicurezza: Stripe ritenta con backoff esponenziale e alla
    // riconsegna, se nel frattempo tutto è stato sistemato, l'evento viene
    // processato correttamente; se è già processed, viene skippato.
    let handlerFailed = false;
    let handlerError: string | null = null;

    try {
      if (wholesaleInvoice) {
        await syncWholesaleInvoice(supabase, stripe, wholesaleInvoice);
      } else {
        switch (event.type) {
          case "checkout.session.completed":
            await handleCheckoutCompleted(supabase, event.data.object, stripeSecretKey);
            break;
          case "checkout.session.async_payment_succeeded":
            if ([SMS_CHECKOUT_TYPE,"free_upgrade"].includes(event.data.object.metadata?.type ?? "")) {
              await handleCheckoutCompleted(supabase, event.data.object, stripeSecretKey);
            }
            break;
          case "invoice.paid":
            await handleInvoicePaid(supabase, event.data.object, stripeSecretKey);
            break;
          case "invoice.payment_failed":
            await handleInvoicePaymentFailed(supabase, event.data.object, stripeSecretKey);
            break;
          case "customer.subscription.deleted":
            await handleSubscriptionDeleted(supabase, event.data.object);
            break;
          case "customer.subscription.created": {
            const subscription = event.data.object;
            // Attribuisce il referral al primo abbonamento attivo: quello del
            // piano, non l'add-on WhatsApp o gli Agenti AI comprati dopo.
            if (customerId && subscription.metadata?.type !== ADDON_WHATSAPP && subscription.metadata?.type !== ABBONAMENTO_AGENTI_AI) {
              await handleReferralAttribution(supabase, customerId);
            }
            await handleSubscriptionUpdated(supabase, subscription);
            break;
          }
          case "customer.subscription.updated":
            await handleSubscriptionUpdated(supabase, event.data.object, event.data.previous_attributes);
            break;
          case "invoice.created":
            await handleInvoiceCreated(supabase, event.data.object);
            break;
        }
        try {
          await syncReferralStripeEvent(stripe, supabase, event);
        } catch (error) {
          if (!(error instanceof ReferralStripeSchemaUnavailable)) throw error;
          console.warn("[stripe-webhook] Registro incassi referral non ancora disponibile", event.id);
        }
      }

      await logStripeEvent(supabase, event.id, event.type, companyId, event.data, "processed");
    } catch (handlerErr) {
      handlerFailed = true;
      handlerError = (handlerErr as Error).message;
      console.error(`[STRIPE] Handler error for ${event.type}:`, handlerErr);
      await logStripeEvent(
        supabase, event.id, event.type, companyId, event.data,
        "error", handlerError,
      );
    }

    if (handlerFailed) {
      // Stripe ritenta con backoff: ~3 giorni per eventi critici (invoice.paid,
      // checkout.session.completed). Questo è il comportamento desiderato:
      // vogliamo che l'evento venga riconsegnato finché il nostro handler
      // non lo processa correttamente.
      return new Response(
        JSON.stringify({ received: false, error: handlerError }),
        { status: 500, headers: secureHeaders },
      );
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: secureHeaders,
    });
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 400,
      headers: secureHeaders,
    });
  }
}));
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).

// 24/11/2026: ripubblicata per getCompanyAdminContact (titolare/amministratore, non il primo profilo).
