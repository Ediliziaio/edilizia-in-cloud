// v8.6.59 — Restituisce il metodo di pagamento default (brand + last4 + exp)
// del customer Stripe associato alla company corrente. Usato dalla card
// "Metodo di pagamento" nel tab Pagamenti della dashboard abbonamento.
//
// Risposta:
//   { hasMethod: false }                                     → nessuna carta
//   { hasMethod: true, brand: "visa", last4: "1374",
//     expMonth: 12, expYear: 2027, funding: "credit" }       → carta presente
//
// Mai esporre token o chiavi: solo dati safe-to-show.

import Stripe from "https://esm.sh/stripe@18.5.0";
import { eAbbonamentoDelPiano } from "../_shared/statoAbbonamentoStripe.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

interface PaymentMethodResponse {
  hasMethod: boolean;
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
  funding?: string;
  type?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  const corsH = getCorsHeaders(req);
  try {
    const stripeKey = await getPlatformSetting("stripe_secret_key", "STRIPE_SECRET_KEY");
    if (!stripeKey) return errorResponse("Stripe non configurato", 400, corsH);

    const { userId, supabaseAdmin } = await requireAuth(req, corsH);

    let body: { company_id?: unknown } = {};
    try {
      body = (await req.json()) ?? {};
    } catch {
      body = {};
    }
    const richiesta = body.company_id;
    if (richiesta !== undefined && (typeof richiesta !== "string" || !UUID.test(richiesta))) {
      return errorResponse("Azienda non valida", 400, corsH);
    }

    // L'azienda su cui si sta lavorando, con le stesse regole di customer-portal. Prima si leggeva sempre quella del
    // profilo: chi gestisce più aziende vedeva la carta di un'altra, e bastava un profilo qualsiasi per leggerla.
    const supabaseUtente = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: {
        Authorization: req.headers.get("Authorization") ?? "",
        ...(richiesta ? { "x-azienda-scheda": richiesta } : {}),
      } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: companyId, error: aziendaError } = await supabaseUtente.rpc("get_effective_company_id");
    if (aziendaError) return errorResponse("Impossibile verificare l’azienda. Riprova.", 503, corsH);
    if (typeof companyId !== "string" || !companyId) return errorResponse("Azienda non trovata", 404, corsH);
    if (companyId === "00000000-0000-0000-0000-000000000000" || (richiesta && companyId !== richiesta)) {
      return errorResponse("Accesso all’azienda non autorizzato", 403, corsH);
    }
    const { data: adminAzienda, error: adminError } = await supabaseUtente.rpc("can_manage_company_people", { p_company_id: companyId });
    if (adminError) return errorResponse("Impossibile verificare i permessi. Riprova.", 503, corsH);
    let amministra = adminAzienda === true;
    if (!amministra) {
      // Area Produttori: il suo amministratore, sull'azienda del proprio profilo.
      const { data: profile } = await supabaseAdmin.from("profiles").select("company_id").eq("id", userId).single();
      if (companyId === profile?.company_id) {
        const { data: ruoli } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", userId);
        amministra = (ruoli ?? []).some((r: { role: string }) => r.role === "produttore_admin");
      }
    }
    if (!amministra) return errorResponse("Solo un amministratore dell'azienda può vedere il metodo di pagamento", 403, corsH);

    const { data: company } = await supabaseAdmin
      .from("companies")
      .select("stripe_customer_id")
      .eq("id", companyId)
      .single();

    if (!company?.stripe_customer_id) {
      const payload: PaymentMethodResponse = { hasMethod: false };
      return jsonResponse(payload, 200, corsH);
    }

    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });

    // Recupera customer per leggere invoice_settings.default_payment_method
    const customer = await stripe.customers.retrieve(company.stripe_customer_id);
    if (customer.deleted) {
      return jsonResponse({ hasMethod: false } as PaymentMethodResponse, 200, corsH);
    }

    // 1) Il metodo dell'abbonamento in corso vince su quello del cliente: è quello che Stripe addebita davvero.
    let defaultPmId: string | null = null;
    const abbonamenti = await stripe.subscriptions.list({ customer: company.stripe_customer_id, status: "all", limit: 10 });
    const inCorso = abbonamenti.data.find((a: Stripe.Subscription) =>
      ["active", "trialing", "past_due"].includes(a.status) && eAbbonamentoDelPiano(a));
    const delPiano = inCorso?.default_payment_method;
    if (delPiano) defaultPmId = typeof delPiano === "string" ? delPiano : delPiano.id;
    const invSettings = (customer as Stripe.Customer).invoice_settings;
    if (!defaultPmId && invSettings?.default_payment_method) {
      defaultPmId =
        typeof invSettings.default_payment_method === "string"
          ? invSettings.default_payment_method
          : invSettings.default_payment_method.id;
    }

    // 2) Se nessun default, prendi il primo PaymentMethod tipo card disponibile
    if (!defaultPmId) {
      const methods = await stripe.paymentMethods.list({
        customer: company.stripe_customer_id,
        type: "card",
        limit: 1,
      });
      if (methods.data.length > 0) {
        defaultPmId = methods.data[0].id;
      }
    }

    if (!defaultPmId) {
      return jsonResponse({ hasMethod: false } as PaymentMethodResponse, 200, corsH);
    }

    const pm = await stripe.paymentMethods.retrieve(defaultPmId);
    // Il piano si può pagare anche con addebito SEPA: prima risultava «nessuna carta».
    if (pm.type === "sepa_debit" && pm.sepa_debit) {
      return jsonResponse({ hasMethod: true, type: pm.type, last4: pm.sepa_debit.last4 ?? undefined } as PaymentMethodResponse, 200, corsH);
    }
    if (pm.type !== "card" || !pm.card) {
      return jsonResponse({ hasMethod: false } as PaymentMethodResponse, 200, corsH);
    }

    const response: PaymentMethodResponse = {
      hasMethod: true,
      brand: pm.card.brand,
      last4: pm.card.last4,
      expMonth: pm.card.exp_month,
      expYear: pm.card.exp_year,
      funding: pm.card.funding,
      type: pm.type,
    };
    return jsonResponse(response, 200, corsH);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("stripe-payment-method error:", err);
    return errorResponse((err as Error).message, 500, corsH);
  }
});
