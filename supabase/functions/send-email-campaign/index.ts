import {
  assertMarketingCampaign,
  assertMarketingRecipient,
} from "../_shared/authorizationMarketingEmail.ts";
import {
  EmailActionDenied,
  emailAuthorizationResponse,
  EmailAuthorizationUnavailable,
} from "../_shared/authorizationEmail.ts";
import { EmailAttemptStopped } from "../_shared/emailProvider.ts";
import { campaignAttachments } from "../_shared/campaignAttachments.ts";
import { campaignCost } from "../_shared/campaignCost.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  loadProviderSettings, sanitizeFromName,
  sendViaProviderWithFailover,
} from "../_shared/emailProvider.ts";
import { addEmailCredits, deductEmailCredits } from "../_shared/emailCredits.ts";
import { getCompanyBillingConfig } from "../_shared/billingConfig.ts";
import { checkPaymentMethod, PAYMENT_METHOD_REQUIRED_MESSAGE } from "../_shared/requirePaymentMethod.ts";
import { checkMarketingDomainGate } from "../_shared/marketingDomainGate.ts";
import { logEmailDelivery } from "../_shared/email-log.ts";
import { resolveSender } from "../_shared/resolveSender.ts";
import { getReplyAddressMap } from "../_shared/replyRoutes.ts";
import {
  getSuppressedEmailMap,
  isValidEmailAddress,
  normalizeEmailAddress,
} from "../_shared/emailSuppression.ts";

import { getCorsHeaders } from "../_shared/headers.ts";
import {
  applyContactCustomFields,
  loadContactCustomFieldResolver,
} from "../_shared/contactCustomFields.ts";
import { appendTrackingSig, trackingSigSuffix } from "../_shared/emailTrackingSignature.ts";

import { stillEligible, sentIds, linkEmail, personalizeBody, htmlValue } from "./policy.ts";
function parseJsonObject(value: unknown): Record<string, any> {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

import { screenAddresses, fetchCampaignContacts } from "./audience.ts";

/** Chi ha ricevuto la campagna originale e non l'ha aperta, a pagine da mille. */
async function fetchDestinatariReinvio(
  adminClient: any,
  campagnaOriginale: string,
): Promise<{ contacts: any[]; error: { message: string } | null }> {
  const PAGE_SIZE = 1000;
  const contacts: any[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await adminClient
      .rpc("email_destinatari_reinvio", { p_campagna: campagnaOriginale })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { contacts, error };
    contacts.push(...((data ?? []) as any[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { contacts, error: null };
}

async function claimCampaignOutboxJob(
  adminClient: any,
  job: {
    companyId: string;
    campaignId: string;
    contactId: string;
    recipient: string;
    subject: string;
    html: string;
    fromAddress: string;
    providerDomain: string | null;
    headers: Record<string, string>;
    metadata: Record<string, unknown>;
    idempotencyKey: string;
  },
): Promise<{ id: string | null; shouldSend: boolean; attempts: number; maxAttempts: number;
  }> {
  const { data: existing } = await adminClient
    .from("email_outbox")
    .select("id, status, attempts, max_attempts, lease_until")
    .eq("idempotency_key", job.idempotencyKey)
    .maybeSingle();

  if (existing?.status === "sent") {
    return { id: existing.id, shouldSend: false, attempts: existing.attempts ?? 0, maxAttempts: existing.max_attempts ?? 5 };
  }

  const nextAttempts = Number(existing?.attempts ?? 0) + 1;
  const leaseUntil = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const payload = {
    company_id: job.companyId,
    stream: "marketing",
    campaign_id: job.campaignId,
    contact_id: job.contactId,
    recipient: job.recipient,
    subject: job.subject,
    html: job.html,
    template_name: "campaign_send",
    sender_from: job.fromAddress,
    provider_domain: job.providerDomain,
    headers: job.headers,
    metadata: job.metadata,
    status: "processing",
    attempts: nextAttempts,
    max_attempts: Number(existing?.max_attempts ?? 5),
    lease_until: leaseUntil,
    locked_by: "send-email-campaign",
    scheduled_at: new Date().toISOString(),
    idempotency_key: job.idempotencyKey,
  };

  if (!existing?.id) {
    const { data, error } = await adminClient
      .from("email_outbox")
      .insert(payload)
      .select("id, attempts, max_attempts")
      .single();
    if (error) {
      console.error("[send-email-campaign] email_outbox insert error:", error);
      // 23505 = violazione UNIQUE su idempotency_key → un'invocazione
      // concorrente ha già in carico questo destinatario: NON inviare (prima
      // shouldSend=true vanificava l'idempotenza e produceva email doppie).
      // Altri errori (transitori) restano shouldSend=true: meglio un raro
      // duplicato che un'email persa.
      const isDuplicate = (error as { code?: string }).code === "23505";
      return { id: null, shouldSend: !isDuplicate, attempts: nextAttempts, maxAttempts: 5 };
    }
    return { id: data.id, shouldSend: true, attempts: data.attempts ?? nextAttempts, maxAttempts: data.max_attempts ?? 5 };
  }

  const { data, error } = await adminClient
    .from("email_outbox")
    .update(payload)
    .eq("id", existing.id)
    .neq("status", "sent")
    .select("id, attempts, max_attempts")
    .maybeSingle();
  if (error) {
    console.error("[send-email-campaign] email_outbox claim error:", error);
  }
  return {
    id: data?.id ?? existing.id,
    shouldSend: true,
    attempts: data?.attempts ?? nextAttempts,
    maxAttempts: data?.max_attempts ?? Number(existing?.max_attempts ?? 5),
  };
}

async function finishCampaignOutboxJob(
  adminClient: any,
  job: {
    id: string | null;
    ok: boolean;
    provider: string;
    providerMessageId?: string | null;
    errorMessage?: string | null;
    attempts: number;
    maxAttempts: number;
    companyId: string;
    campaignId: string;
    recipient: string;
    subject: string;
    metadata: Record<string, unknown>;
  },
) {
  if (!job.id) return;
  const dead = !job.ok && job.attempts >= job.maxAttempts;
  await adminClient
    .from("email_outbox")
    .update({
      status: job.ok ? "sent" : dead ? "dead" : "failed",
      provider: job.provider,
      provider_message_id: job.providerMessageId ?? null,
      last_error: job.errorMessage ?? null,
      lease_until: null,
      locked_by: null,
      sent_at: job.ok ? new Date().toISOString() : null,
    })
    .eq("id", job.id);

  if (dead) {
    await adminClient.from("email_dead_letter").insert({
      outbox_id: job.id,
      company_id: job.companyId,
      stream: "marketing",
      campaign_id: job.campaignId,
      recipient: job.recipient,
      subject: job.subject,
      attempts: job.attempts,
      last_error: job.errorMessage ?? "Provider failure",
      payload: job.metadata,
    });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const isServiceRoleCall = authHeader === `Bearer ${serviceRoleKey}`;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = isServiceRoleCall
      ? { data: { user: null }, error: null }
      : await supabase.auth.getUser();
    if (!isServiceRoleCall && (userError || !user)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const { campaignId } = body;

    if (!campaignId) {
      return new Response(
        JSON.stringify({ error: "Parametro mancante: campaignId" }),
        { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Fetch campaign
    const { data: campaign, error: campError } = await adminClient
      .from("email_campaigns")
      .select("*")
      .eq("id", campaignId)
      .single();

    if (campError || !campaign) {
      return new Response(
        JSON.stringify({ error: "Campagna non trovata" }),
        { status: 404, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    // Verify caller belongs to the campaign's company (or is super_admin)
    const { data: callerRoles } = isServiceRoleCall
      ? { data: [] }
      : await adminClient
          .from("user_roles")
          .select("role")
          .eq("user_id", user!.id);
    const isSuperAdmin = (callerRoles || []).some((r: any) => r.role === "super_admin");

    if (!isServiceRoleCall && !isSuperAdmin) {
      const { data: callerProfile } = await adminClient
        .from("profiles")
        .select("company_id")
        .eq("id", user!.id)
        .maybeSingle();

      if (!callerProfile || callerProfile.company_id !== campaign.company_id) {
        // A new company-scope grant may belong to a real active MCA actor.
        // Membership alone never substitutes for the persisted campaign source.
        const authority = await assertMarketingCampaign(
          adminClient,
          campaign.company_id,
          campaign.id,
          user!.id,
          async () => {
            const { data, error } = await supabase.from("email_campaigns")
              .select("id").eq("id", campaign.id).eq(
                "company_id",
                campaign.company_id,
              ).maybeSingle();
            if (error) throw error;
            return data?.id === campaign.id;
          },
        );
        if (!authority.sourceRequired) throw new EmailActionDenied();
      }
    }

    if (campaign.status === "sent" || campaign.status === "completed" || (campaign.status === "sending" && !isServiceRoleCall)) {
      return new Response(
        JSON.stringify({ error: "Campagna già inviata o in fase di invio" }),
        { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    const companyId = campaign.company_id;

    // Gate "carta obbligatoria": blocca l'invio email se l'azienda non ha un metodo di pagamento valido.
    const pmCheck = await checkPaymentMethod(adminClient, companyId);
    if (!pmCheck.allowed) {
      return new Response(
        JSON.stringify({ error: pmCheck.message ?? PAYMENT_METHOD_REQUIRED_MESSAGE, code: "payment_method_required" }),
        { status: 402, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    // Gate anti-spam "dominio proprio obbligatorio": senza un dominio email
    // verificato dell'azienda le campagne marketing non partono — ogni tenant
    // invia con la SUA reputazione, mai con quella condivisa della piattaforma.
    const domainGate = await checkMarketingDomainGate(adminClient, companyId);
    if (!domainGate.allowed) {
      return new Response(
        JSON.stringify({ error: domainGate.reason, code: "marketing_domain_required" }),
        { status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json",
          },
        },
      );
    }

    const authorizeCampaign = async () => {
      await assertMarketingCampaign(
        adminClient,
        companyId,
        campaign.id,
        user?.id ?? null,
        isServiceRoleCall ? undefined : async () => {
          const { data, error } = await supabase.from("email_campaigns").select(
            "id",
          ).eq("id", campaign.id).eq("company_id", companyId).maybeSingle();
          if (error) throw error;
          return data?.id === campaign.id;
        },
      );
    };
    await authorizeCampaign();
    // The real campaign log is also the evidence for an interrupted retry.
    // Never call a previous uncertain provider attempt a confirmed success.
    const {data:unverified,error:unverifiedError}=await adminClient.from("email_logs").select("id").eq("campaign_id",campaign.id).eq("company_id",companyId).contains("metadata",{email_authorization_delivery:"uncertain"}).limit(1);
    if(unverifiedError)throw new EmailAuthorizationUnavailable();
    if(unverified?.length)return new Response(JSON.stringify({error:"Esito di consegna da verificare prima di ritentare questa campagna.",code:"email_delivery_uncertain"}),{status:409,headers:{...getCorsHeaders(req),"Content-Type":"application/json"}});
    const attachmentRequest = [body.attachments,body.attachment_paths,body.files].some(value=>Array.isArray(value)?value.length>0:value!=null);
    if(attachmentRequest){
      const authority=await assertMarketingCampaign(adminClient,companyId,campaign.id,user?.id??null,isServiceRoleCall?undefined:async()=>{
        const {data,error}=await supabase.from("email_campaigns").select("id").eq("id",campaign.id).eq("company_id",companyId).maybeSingle();
        if(error)throw error;return data?.id===campaign.id;
      });
      if(authority.sourceRequired)return new Response(JSON.stringify({error:"Gli allegati non sono disponibili per questa operazione."}),{status:400,headers:{...getCorsHeaders(req),"Content-Type":"application/json"}});
    }

    // Mark campaign as sending with optimistic locking. This blocks duplicate
    // browser submits while still allowing cron/service-role resume from sending.
    const { data: sendingLock, error: sendingLockError } = await adminClient
      .from("email_campaigns")
      .update({ status: "sending", sent_at: new Date().toISOString() })
      .eq("id", campaignId)
      .eq("status", campaign.status)
      .eq("updated_at", campaign.updated_at)
      .select("id")
      .maybeSingle();
    if (sendingLockError) {
      return new Response(
        JSON.stringify({ error: "Impossibile bloccare la campagna: " + sendingLockError.message }),
        { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }
    if (!sendingLock) {
      return new Response(
        JSON.stringify({ error: "Campagna già presa in carico da un altro processo" }),
        { status: 409, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    if (campaign.reinvio_di) {
      const original = await adminClient.from("email_campaigns").select("id")
        .eq("company_id", companyId).eq("id",campaign.reinvio_di).maybeSingle();
      if (original.error || !original.data || campaign.reinvio_di === campaignId) {
        await adminClient.from("email_campaigns").update({status:"failed"})
          .eq("id",campaignId).eq("company_id",companyId);
        return Response.json({error:"Campagna originale non disponibile"},
          {status:409,headers:getCorsHeaders(req)});
      }
    }

    let brandName = "";
    if ([campaign.html_content, campaign.ab_html_content_b, campaign.subject, campaign.ab_subject_b, campaign.preview_text]
      .some(value => /\{\{\s*company\.name\s*\}\}/.test(value ?? ""))) {
      const brand = await adminClient.from("companies").select("name").eq("id",companyId).single();
      if (brand.error || !brand.data?.name) {
        await adminClient.from("email_campaigns").update({status:"failed"}).eq("id", campaignId);
        return Response.json({error:"Nome azienda non disponibile"}, {status:409,headers:getCorsHeaders(req)});
      }
      brandName = brand.data.name;
    }

    // Load provider settings
    const settings = await loadProviderSettings("marketing");
    if (!settings.apiKey) {
      await adminClient.from("email_campaigns").update({ status: "failed" }).eq("id", campaignId);
      return new Response(
        JSON.stringify({ error: "API Key del provider email marketing non configurata" }),
        { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    // Reinvio a chi non ha aperto (email_prepara_reinvii, 25/09/2026): i
    // destinatari sono quelli della campagna originale che non l'hanno aperta,
    // non il segmento.
    const { contacts, error: contactsError } = campaign.reinvio_di
      ? await fetchDestinatariReinvio(adminClient, campaign.reinvio_di)
      : await fetchCampaignContacts(
        adminClient,
        companyId,
        campaign.segment_json,
        campaign.recipient_filter,
      );
    if (contactsError) {
      await adminClient.from("email_campaigns").update({ status: "failed" }).eq("id", campaignId);
      return new Response(
        JSON.stringify({ error: "Errore nel recupero dei contatti: " + contactsError.message }),
        { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    const { unique: rawRecipients } = screenAddresses(contacts);
    const suppressedEmails = await getSuppressedEmailMap(
      adminClient,
      rawRecipients.map((c: any) => c.email),
      companyId,
      "marketing", true,
    ).catch(() => null);
    if (!suppressedEmails) {
      await adminClient.from("email_campaigns").update({status:"failed"})
        .eq("company_id",companyId).eq("id",campaignId).eq("status","sending");
      return Response.json({error:"Elenco esclusioni non disponibile. Invio interrotto."},
        {status:503,headers:getCorsHeaders(req)});
    }
    let recipients = rawRecipients.filter((c: any) => !suppressedEmails.has(normalizeEmailAddress(c.email)));

    // Idempotenza best-effort: se una funzione viene ritentata dopo timeout,
    // non reinvia ai contatti già loggati come consegnati per la stessa campagna.
    let alreadySentContactIds: Set<string>;
    try {
      alreadySentContactIds = await sentIds((from,to) => adminClient
        .from("email_logs")
        .select("contact_id")
        .eq("company_id", companyId)
        .eq("campaign_id", campaignId)
        .in("status", ["delivered", "sent", "opened", "clicked"])
        .order("id").range(from,to));
    } catch {
      await adminClient.from("email_campaigns").update({status:"failed"})
        .eq("company_id",companyId).eq("id",campaignId).eq("status","sending");
      return Response.json({error:"Storico invii non disponibile. Invio interrotto."},
        {status:503,headers:getCorsHeaders(req)});
    }
    const alreadySentCount = alreadySentContactIds.size;
    recipients = recipients.filter((c: any) => !alreadySentContactIds.has(c.id));

    if (recipients.length === 0 && alreadySentCount === 0) {
      await adminClient.from("email_campaigns").update({
        status: "failed",
        failed_count: 0,
        sent_count: 0,
        total_recipients: rawRecipients.length,
        completed_at: new Date().toISOString(),
      }).eq("id", campaignId);
      return new Response(
        JSON.stringify({ error: "Nessun destinatario trovato", sent: 0 }),
        { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    if (recipients.length === 0 && alreadySentCount > 0) {
      await adminClient.from("email_campaigns").update({
        status: "sent",
        sent_count: alreadySentCount,
        failed_count: 0,
        total_recipients: alreadySentCount,
        completed_at: new Date().toISOString(),
      }).eq("id", campaignId);
      return new Response(
        JSON.stringify({ success: true, sent: alreadySentCount, failed: 0, total: alreadySentCount, resumed: true }),
        { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    // Check billing overrides for email service
    const [config, quota] = await Promise.all([
      getCompanyBillingConfig(adminClient, companyId, "email", true).catch(() => null),
      adminClient.rpc("get_company_email_quota", { p_company_id: companyId }),
    ]);
    const pricing = quota.error ? null : campaignCost(quota.data, companyId, recipients.length);
    if (!config || !pricing || !config.isEnabled || pricing.blocked) {
      await adminClient.from("email_campaigns").update({status:"failed"})
        .eq("company_id",companyId).eq("id",campaignId).eq("status","sending");
      const unavailable = !config || !pricing;
      return Response.json({error: unavailable ? "Tariffa email non disponibile" : "Invio email disabilitato"},
        {status: unavailable ? 503 : 403, headers:getCorsHeaders(req)});
    }
    // Build from address — priority chain:
    //   1. campaign.sender_email (explicit override set on the campaign itself)
    //   2. company_email_preferences + resolveSender (dominio marketing scelto)
    // Nessun fallback al dominio della piattaforma per le campagne.
    //
    // ANTI-SPOOFING: l'override sender_email è accettato SOLO se il suo
    // dominio è verificato+attivo per QUESTA azienda (company_email_domains).
    // Senza questo check un tenant potrebbe inviare come il dominio
    // verificato di un'altra azienda (l'account Elastic Email è condiviso)
    // o come un dominio arbitrario.
    let customDomainForCampaign: string | null = null;
    let providerDomainForCampaign: string | null = null;
    let fromAddress: string;
    let campaignReplyTo: string | undefined;
    let senderOverrideAllowed = false;
    if (campaign.sender_email?.includes("@")) {
      const overrideDomain = campaign.sender_email.split("@").pop()!.toLowerCase();
      const { data: ownedDomain } = await adminClient
        .from("company_email_domains")
        .select("id")
        .eq("company_id", companyId)
        .eq("domain", overrideDomain)
        .eq("ee_spf_verified", true)
        .eq("ee_dkim_verified", true)
        .eq("is_active", true)
        .maybeSingle();
      senderOverrideAllowed = Boolean(ownedDomain) && isValidEmailAddress(campaign.sender_email);
    }
    const rejectSender = async () => {
      await adminClient.from("email_campaigns").update({status:"failed"})
        .eq("id",campaignId).eq("company_id",companyId).eq("status","sending");
      return Response.json({error:"Seleziona un mittente del dominio marketing verificato"},
        {status:403,headers:getCorsHeaders(req)});
    };
    if (campaign.sender_email && !senderOverrideAllowed) return await rejectSender();
    if (campaign.sender_email && senderOverrideAllowed) {
      const safeSenderName = sanitizeFromName(campaign.sender_name);
      fromAddress = safeSenderName
        ? `${safeSenderName} <${campaign.sender_email}>`
        : campaign.sender_email;
      providerDomainForCampaign = campaign.sender_email.includes("@")
        ? campaign.sender_email.split("@").pop() ?? null
        : null;
      customDomainForCampaign = providerDomainForCampaign;
    } else {
      try {
        const sender = await resolveSender(companyId, "marketing", adminClient);
        if (!sender.usingCustomDomain) return await rejectSender();
        fromAddress = sender.from;
        campaignReplyTo = sender.replyTo;
        providerDomainForCampaign = sender.domain;
        if (sender.usingCustomDomain) {
          customDomainForCampaign = sender.domain;
        }
      } catch {
        return await rejectSender();
      }
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    let sentCount = alreadySentCount;
    let failedCount = 0;
    let uncertainCount = 0;
    let authorizationStop:
      | EmailActionDenied
      | EmailAuthorizationUnavailable
      | null = null;

    // A/B Testing: split recipients
    const isAbTest = campaign.ab_test_enabled && campaign.ab_subject_b;
    const abSplitPercent = Math.max(10, Math.min(90, campaign.ab_split_percent ?? 50));

    let recipientsA: any[] = recipients;
    let recipientsB: any[] = [];

    if (isAbTest) {
      // Fisher-Yates shuffle for uniform distribution
      const shuffled = [...recipients];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      const splitIdx = Math.round(shuffled.length * (abSplitPercent / 100));
      recipientsA = shuffled.slice(0, splitIdx);
      recipientsB = shuffled.slice(splitIdx);
    }

    // Campi personalizzati contatto → variabili {{ contact.<key> }} (fail-safe).
    // Risolve nelle email le variabili dei custom field mostrate dalla pagina
    // /azienda/impostazioni/campi-personalizzati, prima non sostituite all'invio.
    const customFieldResolver = await loadContactCustomFieldResolver(
      adminClient,
      companyId,
      recipients.map((c: any) => c.id),
      [campaign.html_content, campaign.ab_html_content_b],
    );

    // Reply GHL-style: indirizzo di risposta unico per contatto (una sola
    // upsert set-based). Mappa vuota se email_reply_domain non è configurato
    // → resta il Reply-To classico dell'azienda.
    const replyRoutes = await getReplyAddressMap(
      adminClient,
      companyId,
      recipients.map((c: any) => c.id),
    );

    // Send emails in parallel batches (BUG-08: was 5, increased to avoid timeout on large lists)
    const downloadedFiles = await campaignAttachments(campaign.company_id, campaign.attachment_manifest, async key => {
      const { data,error } = await adminClient.storage.from("campaign-attachments").download(key);
      if (error) throw error;
      return data;
    }).catch(() => null);
    if (!downloadedFiles) {
      await adminClient.from("email_campaigns").update({status:"failed"}).eq("id",campaignId).eq("company_id",companyId);
      return Response.json({error:"Verifica gli allegati prima di riprovare"},{status:409,headers:getCorsHeaders(req)});
    }
    const attachments = downloadedFiles;
    const emailCost = pricing.total;
    if (emailCost > 0) {
      try {
        await deductEmailCredits(companyId, emailCost, {
          description: `Campagna: ${campaign.name}`,
          campaignId,
          adminClient,
        });
      } catch (creditError: any) {
        await adminClient.from("email_campaigns").update({ status: "failed" }).eq("id", campaignId);
        return new Response(
          JSON.stringify({ error: "Crediti insufficienti: " + creditError.message }),
          { status: 402, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
        );
      }
    }

    const bytesPerSend = attachments.reduce((sum,file)=>sum+file.content.length,0);
    const capacity = bytesPerSend ? Math.floor(8*1024*1024/bytesPerSend) : 100;
    const BATCH_SIZE = Math.max(1, Math.min(Math.floor(Number(Deno.env.get("EMAIL_MARKETING_BATCH_SIZE")) || 50), 100, capacity));

    async function sendToContact(contact: any, abVariant?: string) {
      let claimedOutbox: { id: string | null; attempts: number; maxAttempts: number;
      } | null = null;
      try {
        // Determine subject based on variant
        const rawSubject = abVariant === "B" && campaign.ab_subject_b
          ? campaign.ab_subject_b
          : campaign.subject || "Senza oggetto";

        const emailSubject = personalizeBody(rawSubject, contact, brandName, false).replace(/[\r\n]+/g, " ");

        // Determine HTML content based on variant
        let html = abVariant === "B" && campaign.ab_html_content_b
          ? campaign.ab_html_content_b
          : campaign.html_content || "<p>Nessun contenuto</p>";

        if (campaign.preview_text) {
          const preview = '<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">' +
            htmlValue(campaign.preview_text).replace(/&#123;&#123;([^&]+)&#125;&#125;/g, "{{$1}}") + "</div>";
          html = /<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>/i, (tag: string) => tag + preview) : preview + html;
        }
        html = personalizeBody(html, contact, brandName);
        html = applyContactCustomFields(html, contact.id, customFieldResolver, htmlValue);

        // Inject UTM parameters before click-tracking wraps links (BUG-07)
        if (campaign.utm_tracking) {
          const utmParams = `utm_source=email&utm_medium=email&utm_campaign=${
            encodeURIComponent(campaign.name || "")
          }`;
          html = html.replace(/href="(https?:\/\/[^"]+)"/g,
            (_m: string, linkUrl: string) => {
              const sep = linkUrl.includes("?") ? "&" : "?";
              return `href="${linkUrl}${sep}${utmParams}"`;
            },
          );
        }

        // Add tracking pixel (SEC: firmato HMAC — vedi emailTrackingSignature.ts)
        const trackingPixelUrl = await appendTrackingSig(
          `${supabaseUrl}/functions/v1/email-tracking?type=open&cid=${campaignId}&rid=${contact.id}&co=${companyId}`,
          { co: companyId, rid: contact.id, cid: campaignId, type: "open" },
        );
        html +=
          `<img src="${trackingPixelUrl}" width="1" height="1" style="display:none" alt="" />`;

        // Add unsubscribe link (SEC: firmato HMAC)
        const unsubUrl = await appendTrackingSig(
          `${supabaseUrl}/functions/v1/email-tracking?type=unsub&cid=${campaignId}&rid=${contact.id}&co=${companyId}`,
          { co: companyId, rid: contact.id, cid: campaignId, type: "unsub" },
        );
        const suffix = campaign.track_clicks
          ? await trackingSigSuffix({ co: companyId, rid: contact.id, cid: campaignId, type: "click" })
          : "";
        html = linkEmail(html, unsubUrl, campaign.track_clicks
          ? url => `${supabaseUrl}/functions/v1/email-tracking?type=click&cid=${campaignId}&rid=${contact.id}&co=${companyId}&url=${encodeURIComponent(url)}${suffix}`
          : null);
        const unsubHeader = `<${unsubUrl}>`;
        const headers = {
          "List-Unsubscribe": unsubHeader,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        };
        const outbox = await claimCampaignOutboxJob(adminClient, {
          companyId,
          campaignId,
          contactId: contact.id,
          recipient: contact.email,
          subject: emailSubject,
          html,
          fromAddress,
          providerDomain: providerDomainForCampaign ?? customDomainForCampaign ?? settings.domain ?? null,
          headers,
          metadata: { ab_variant: abVariant ?? null, contact_id: contact.id },
          idempotencyKey:
            `campaign:${campaignId}:contact:${contact.id}:variant:${
              abVariant ?? "A"
            }`,
        });
        claimedOutbox = outbox;
        if (!outbox.shouldSend) {
          return true;
        }

        const result = await sendViaProviderWithFailover("marketing", settings, {
          from: fromAddress,
          replyTo: replyRoutes.get(contact.id) ?? campaignReplyTo,
          to: [contact.email],
          subject: emailSubject,
          html,
          attachments,
          headers,
        }, {
          domain: providerDomainForCampaign ?? customDomainForCampaign ?? settings.domain,
          stream: "marketing",
          disableNativeTracking: true,
            beforeAttempt: async () => {
              if (authorizationStop) throw authorizationStop;
              await authorizeCampaign();
              await assertMarketingRecipient(
                adminClient,
                companyId,
                campaign.id,
                contact.id,
                contact.email,
                user?.id ?? null,
              );
            },
          },
        );
        const providerUsed = result.providerUsed ?? settings.provider;
        const providerError = result.ok ? null : JSON.stringify(result.body);

        await finishCampaignOutboxJob(adminClient, {
          id: outbox.id,
          ok: result.ok,
          provider: providerUsed,
          providerMessageId: result.providerMessageId ?? null,
          errorMessage: providerError,
          attempts: outbox.attempts,
          maxAttempts: outbox.maxAttempts,
          companyId,
          campaignId,
          recipient: contact.email,
          subject: emailSubject,
          metadata: { ab_variant: abVariant ?? null, contact_id: contact.id },
        });

        // Log the send with A/B variant (email_logs tracks campaign open/click)
        await adminClient.from("email_logs").insert({
          campaign_id: campaignId,
          contact_id: contact.id,
          company_id: companyId,
          status: result.ok ? "delivered" : "failed",
          provider: providerUsed,
          provider_message_id: result.providerMessageId || null,
          stream: "marketing",
          event_timestamp: new Date().toISOString(),
          error_message: providerError,
          ...(abVariant ? { ab_variant: abVariant } : {}),
        });

        // Also mirror into the unified email_delivery_log for SuperAdmin
        // dashboards, audit trail and P&L reporting.
        await logEmailDelivery(adminClient, {
          company_id: companyId,
          recipient: contact.email,
          subject: emailSubject,
          template_name: "campaign_send",
          status: result.ok ? "sent" : "failed",
          provider: providerUsed,
          stream: "marketing",
          campaign_id: campaignId,
          provider_id: result.providerMessageId ?? null,
          error_message: providerError ?? undefined,
          cost_eur: 0,
          charged_eur: 0,
          metadata: { ab_variant: abVariant ?? null, contact_id: contact.id },
        });

        return result.ok;
      } catch (err: any) {
        const reason = err instanceof EmailAttemptStopped ? err.original : err;
        if (
          reason instanceof EmailActionDenied ||
          reason instanceof EmailAuthorizationUnavailable
        ) {
          authorizationStop = reason;
          // A timeout may already have reached the first provider. Do not mark
          // it as certainly unsent or refund that recipient on a stopped retry.
          if (err instanceof EmailAttemptStopped && err.uncertain) {
            const {error}=await adminClient.from("email_logs").insert({campaign_id:campaignId,contact_id:contact.id,company_id:companyId,status:"failed",provider:settings.provider,stream:"marketing",event_timestamp:new Date().toISOString(),error_message:err.message,metadata:{email_authorization_delivery:"uncertain"},...(abVariant?{ab_variant:abVariant}:{})});
            if(error)authorizationStop=new EmailAuthorizationUnavailable();
            return null;
          }
        }
        await adminClient.from("email_logs").insert({
          campaign_id: campaignId,
          contact_id: contact.id,
          company_id: companyId,
          status: "failed",
          provider: settings.provider,
          stream: "marketing",
          event_timestamp: new Date().toISOString(),
          error_message: err.message,
          ...(abVariant ? { ab_variant: abVariant } : {}),
        });
        const fallbackSubject = abVariant === "B" && campaign.ab_subject_b ? campaign.ab_subject_b : campaign.subject || "Senza oggetto";
        if (claimedOutbox?.id) {
          await finishCampaignOutboxJob(adminClient, {
            id: claimedOutbox.id,
            ok: false,
            provider: settings.provider,
            errorMessage: err.message,
            attempts: claimedOutbox.attempts,
            maxAttempts: claimedOutbox.maxAttempts,
            companyId,
            campaignId,
            recipient: contact.email,
            subject: fallbackSubject,
            metadata: { ab_variant: abVariant ?? null, contact_id: contact.id, provider_exception: true },
          });
        }
        await logEmailDelivery(adminClient, {
          company_id: companyId,
          recipient: contact.email,
          subject: fallbackSubject,
          template_name: "campaign_send",
          status: "failed",
          provider: settings.provider,
          stream: "marketing",
          campaign_id: campaignId,
          error_message: err.message,
          cost_eur: 0,
          charged_eur: 0,
          metadata: { ab_variant: abVariant ?? null, contact_id: contact.id, provider_exception: true },
        });
        return false;
      }
    }

    // Refresh permissions in bulk before each dispatch, including delayed resends.
    let excluded = 0;
    let interrupted = false;
    for (const [group, variant] of [[recipientsA, isAbTest ? "A" : undefined], [recipientsB,"B"]] as const) {
      for (let i=0; i<group.length; i+=BATCH_SIZE) {
        if (authorizationStop || interrupted) break;
        const batch = group.slice(i, i+BATCH_SIZE);
        const allowed = await Promise.all([
          adminClient.from("marketing_contacts").select("id,email")
            .eq("company_id",companyId).in("id",batch.map(c=>c.id))
            .is("deleted_at",null).eq("unsubscribed",false).not("optout_email","is",true),
          getSuppressedEmailMap(adminClient,batch.map(c=>c.email),companyId,"marketing",true),
        ]).then(([fresh,blocked])=>{
          if (fresh.error || !fresh.data) return null;
          return stillEligible(batch,fresh.data,blocked);
        }).catch(()=>null);
        if (!allowed) {
          interrupted=true;
          failedCount=recipients.length-(sentCount-alreadySentCount)-excluded;
          break;
        }
        excluded+=batch.length-allowed.length;
        const results=await Promise.all(allowed.map(c=>sendToContact(c,variant)));
        for(const ok of results) {
          if(ok === null) uncertainCount++;
          else if(ok) sentCount++;
          else failedCount++;
        }
      }
      if(interrupted) break;
    }

    const refundableCount = authorizationStop || interrupted
      ? Math.max(0, recipients.length - (sentCount - alreadySentCount) - uncertainCount)
      : failedCount + excluded;
    const failedRefund = pricing.refund(refundableCount);
    let refundedFailedCost = 0;
    if (failedRefund > 0) {
      await addEmailCredits(companyId, failedRefund, "refund", {
        description: `Rimborso invii falliti campagna: ${campaign.name}`,
        metadata: { campaign_id: campaignId, failed_recipients: refundableCount, stream: "marketing" },
        adminClient,
      }).then(() => {
        refundedFailedCost = failedRefund;
      }).catch((refundErr) => {
        console.error("[send-email-campaign] failed-send refund error:", refundErr);
      });
    }

    // Update campaign status
    await adminClient
      .from("email_campaigns")
      .update({
        status: authorizationStop
          ? "failed"
          : interrupted || !sentCount ? "failed" : "sent",
        sent_count: sentCount,
        failed_count: failedCount,
        credits_used: Math.max(0, emailCost - refundedFailedCost),
        completed_at: new Date().toISOString(),
        total_recipients: recipients.length + alreadySentCount - excluded,
      })
      .eq("id", campaignId);

    if (authorizationStop) {
      return emailAuthorizationResponse(authorizationStop, getCorsHeaders(req));
    }

    return new Response(
      JSON.stringify({ success: !interrupted && sentCount > 0, sent: sentCount, failed: failedCount, excluded,
        total: recipients.length + alreadySentCount - excluded,
        error: interrupted ? "Invio interrotto durante il controllo delle esclusioni" :
          !sentCount ? "Nessuna email inviata" : undefined }),
      { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    if (
      err instanceof EmailActionDenied ||
      err instanceof EmailAuthorizationUnavailable
    ) return emailAuthorizationResponse(err, getCorsHeaders(req));
    return new Response(
      JSON.stringify({ error: err.message || "Errore interno" }),
      { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
    );
  }
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
