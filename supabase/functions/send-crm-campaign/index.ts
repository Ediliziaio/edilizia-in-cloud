/**
 * send-crm-campaign — IMP-3
 * Invia una campagna email ai contatti marketing filtrati.
 * Chiamata manualmente dal SuperAdmin CRM.
 * Supporta esecuzione parziale: aggiorna sent_count / error_count in real-time.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { appendTrackingSig } from "../_shared/emailTrackingSignature.ts";
import { getSuppressedEmailMap, normalizeEmailAddress } from "../_shared/emailSuppression.ts";
import {
  applyContactCustomFields,
  loadContactCustomFieldResolverCrossCompany,
} from "../_shared/contactCustomFields.ts";

const getErrorMessage = (err: unknown) => err instanceof Error ? err.message : String(err);

interface ContactFilter {
  contact_type?: string;
  tags?: string[];
  source?: string;
  score_min?: number;
  score_max?: number;
}

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsH });

  const supabaseUrl    = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey        = Deno.env.get("SUPABASE_ANON_KEY")!;

  // Auth: solo super_admin
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Non autorizzato" }), {
      status: 401, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: roleRow } = await userClient
    .from("user_roles")
    .select("role")
    .eq("role", "super_admin")
    .maybeSingle();
  if (!roleRow) {
    return new Response(JSON.stringify({ error: "Accesso negato" }), {
      status: 403, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const body = await req.json() as { campaign_id: string };
  const { campaign_id } = body;
  if (!campaign_id) {
    return new Response(JSON.stringify({ error: "campaign_id obbligatorio" }), {
      status: 400, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  // Carica campagna
  const { data: campaign, error: campErr } = await (supabase
    .from("crm_campaigns" as never)
    .select("*")
    .eq("id" as never, campaign_id)
    .single() as unknown as Promise<{
      data: {
        id: string;
        name: string;
        subject: string;
        html_body: string;
        contact_filter: ContactFilter;
        status: string;
      } | null;
      error: { message: string } | null;
    }>);

  if (campErr || !campaign) {
    return new Response(JSON.stringify({ error: campErr?.message ?? "Campagna non trovata" }), {
      status: 404, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  if (!["draft", "scheduled"].includes(campaign.status)) {
    return new Response(JSON.stringify({ error: `Campagna in stato '${campaign.status}', non può essere inviata` }), {
      status: 409, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  // Marca come 'sending' con CAS sullo stato: senza la guardia due invocazioni
  // concorrenti (doppio click/retry) superavano entrambe il check qui sopra e
  // TUTTI i contatti ricevevano l'email due volte.
  const { data: locked, error: lockErr } = await supabase
    .from("crm_campaigns" as never)
    .update({ status: "sending" } as never)
    .eq("id" as never, campaign_id)
    .eq("status" as never, campaign.status as never)
    .select("id")
    .maybeSingle();
  if (lockErr || !locked) {
    return new Response(JSON.stringify({ error: "Campagna già presa in carico da un'altra invocazione" }), {
      status: 409, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  // Costruisce query contatti.
  // GDPR: oltre a `unsubscribed`, escludi `optout_email` — il link "disiscriviti"
  // delle campagne email setta optout_email=true (NON unsubscribed): prima chi
  // si era disiscritto continuava a ricevere le campagne CRM.
  const filter = campaign.contact_filter;
  let contactQuery = supabase
    .from("marketing_contacts")
    .select("id, first_name, last_name, email, company_id")
    .is("deleted_at", null)
    .not("opt_out", "is", true)
    .eq("unsubscribed", false)
    .or("optout_email.is.null,optout_email.eq.false")
    .not("email", "is", null);

  if (filter.contact_type) {
    contactQuery = contactQuery.eq("contact_type", filter.contact_type);
  }
  if (filter.source) {
    contactQuery = contactQuery.eq("source", filter.source);
  }
  if (typeof filter.score_min === "number") {
    contactQuery = contactQuery.gte("score", filter.score_min);
  }
  if (typeof filter.score_max === "number") {
    contactQuery = contactQuery.lte("score", filter.score_max);
  }
  if (filter.tags?.length) {
    contactQuery = contactQuery.overlaps("tags", filter.tags);
  }

  const { data: contacts, error: contactsErr } = await contactQuery;
  if (contactsErr) {
    await (supabase
      .from("crm_campaigns" as never)
      .update({ status: "failed", error_message: contactsErr.message } as never)
      .eq("id" as never, campaign_id) as unknown as Promise<void>);
    return new Response(JSON.stringify({ error: contactsErr.message }), {
      status: 500, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }

  const rawRecipients = (contacts ?? []) as Array<{ id: string; first_name: string; last_name: string | null; email: string; company_id: string | null }>;
  // Soppressioni: globali (company_id IS NULL) + PER-COMPANY dei destinatari.
  // BUGFIX GDPR: prima si controllavano solo le globali, ma l'unsubscribe via
  // link scrive la suppression CON company_id → chi si era disiscritto
  // continuava a ricevere le campagne CRM.
  const gruppi = new Map<string | null, string[]>();
  for (const c of rawRecipients) {
    if (!gruppi.has(c.company_id)) gruppi.set(c.company_id, []);
    gruppi.get(c.company_id)!.push(c.email);
  }
  const suppressed = new Set<string>();
  try {
    for (const [cid, emails] of gruppi) {
      const blocchi = await getSuppressedEmailMap(supabase, emails, cid, "marketing");
      for (const k of blocchi.keys()) suppressed.add(k);
    }
  } catch {
    const messaggio = "Impossibile verificare le esclusioni. Nessun invio effettuato.";
    await supabase.from("crm_campaigns").update({ status: "failed", error_message: messaggio })
      .eq("id", campaign_id).eq("status", "sending");
    return new Response(JSON.stringify({ error: messaggio }), {
      status: 503, headers: { ...corsH, "Content-Type": "application/json" },
    });
  }
  const visti = new Set<string>();
  const recipients = rawRecipients.filter((c) => {
    const email = normalizeEmailAddress(c.email);
    if (!email || suppressed.has(email) || visti.has(email)) return false;
    visti.add(email);
    return true;
  });
  const total = recipients.length;

  // Aggiorna total_contacts
  await (supabase
    .from("crm_campaigns" as never)
    .update({ total_contacts: total } as never)
    .eq("id" as never, campaign_id) as unknown as Promise<void>);

  if (total === 0) {
    await (supabase
      .from("crm_campaigns" as never)
      .update({ status: "sent", sent_at: new Date().toISOString(), sent_count: 0 } as never)
      .eq("id" as never, campaign_id) as unknown as Promise<void>);
    return new Response(
      JSON.stringify({ ok: true, sent: 0, errors: 0, total: 0 }),
      { headers: { ...corsH, "Content-Type": "application/json" } }
    );
  }

  // Risolve i campi personalizzati contatto ({{ contact.<key> }}) cross-azienda.
  const customFieldResolver = await loadContactCustomFieldResolverCrossCompany(
    supabase,
    recipients.map((c) => ({ id: c.id, company_id: c.company_id })),
    [campaign.html_body],
  );

  let sentCount = 0;
  let errorCount = 0;

  // Invia in batch da 20
  // Escape dei valori sostituiti (i campi contatto sono dati non fidati): evita
  // HTML/phishing injection nel corpo email. Il template resta HTML voluto.
  const escapeHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const BATCH_SIZE = 20;
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const batch = recipients.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (c) => {
        if (!c.email) return;
        try {
          let personalizedHtml = campaign.html_body
            .replace(/\{\{nome\}\}/gi, escapeHtml(c.first_name ?? ""))
            .replace(/\{\{cognome\}\}/gi, escapeHtml(c.last_name ?? ""))
            .replace(/\{\{email\}\}/gi, escapeHtml(c.email));
          personalizedHtml = applyContactCustomFields(personalizedHtml, c.id, customFieldResolver);

          // Unsubscribe firmato (HMAC) + header List-Unsubscribe: compliance anti-spam
          // anche per le campagne CRM cross-company (prima del tutto assente).
          const co = c.company_id ?? "";
          const unsubUrl = await appendTrackingSig(
            `${supabaseUrl}/functions/v1/email-tracking?type=unsub&cid=${campaign_id}&rid=${c.id}&co=${co}`,
            { co, rid: c.id, cid: campaign_id, type: "unsub" },
          );
          personalizedHtml = personalizedHtml.replace(/\{\{unsubscribe_url\}\}/g, unsubUrl);

          const { data: attuale, error: errore } = await supabase.from("marketing_contacts")
            .select("company_id,email,deleted_at,unsubscribed,optout_email,opt_out").eq("id", c.id).maybeSingle();
          if (errore || !attuale || attuale.company_id !== c.company_id || attuale.deleted_at ||
              attuale.unsubscribed || attuale.optout_email || attuale.opt_out ||
              normalizeEmailAddress(attuale.email) !== normalizeEmailAddress(c.email)) {
            errorCount++;
            return;
          }
          if (c.company_id && (await getSuppressedEmailMap(supabase, [c.email], c.company_id, "marketing")).size) {
            errorCount++;
            return;
          }
          const result = await sendEmailUnified({
            companyId:    null,
            stream:       "marketing",
            to:           [c.email],
            subject:      campaign.subject,
            html:         personalizedHtml,
            templateName: "crm_campaign",
            skipCredits:  true,
            adminClient:  supabase,
            metadata:     { campaign_id, contact_id: c.id, unsubscribe_url: unsubUrl },
          });
          if (result.ok) {
            sentCount++;
          } else {
            errorCount++;
          }
        } catch (err) {
          errorCount++;
          console.error("[send-crm-campaign] Errore invio contatto", {
            campaign_id,
            contact_id: c.id,
            message:    getErrorMessage(err),
          });
        }
      })
    );
    // Aggiorna progress ogni batch
    await (supabase
      .from("crm_campaigns" as never)
      .update({ sent_count: sentCount, error_count: errorCount } as never)
      .eq("id" as never, campaign_id) as unknown as Promise<void>);
  }

  // Finale
  const finalStatus = errorCount === total ? "failed" : "sent";
  await (supabase
    .from("crm_campaigns" as never)
    .update({
      status: finalStatus,
      sent_at: new Date().toISOString(),
      sent_count: sentCount,
      error_count: errorCount,
      error_message: errorCount > 0 ? `${errorCount} email non inviate` : null,
    } as never)
    .eq("id" as never, campaign_id) as unknown as Promise<void>);

  return new Response(
    JSON.stringify({ ok: true, sent: sentCount, errors: errorCount, total }),
    { headers: { ...corsH, "Content-Type": "application/json" } }
  );
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
