// deno-lint-ignore-file no-explicit-any
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EmailActionDenied, EmailAuthorizationUnavailable } from "./authorizationEmail.ts";
import {
  loadProviderSettings,
  sendViaProvider,
  sendViaProviderWithFailover,
  EmailSendResult,
  rifiutoEmailCerto,
  EmailAttemptStopped,
} from "./emailProvider.ts";
import { addEmailCredits, deductEmailCredits } from "./emailCredits.ts";
import { logEmailDelivery } from "./email-log.ts";
import { canaleProvider } from "./canaleEmail.ts";
import { resolveSender } from "./resolveSender.ts";
import {
  getSuppressedEmailMap,
  normalizeRecipientList,
  normalizeEmailAddress,
} from "./emailSuppression.ts";

export type EmailStream = "marketing" | "transactional";

export interface UnifiedEmailArgs {
  /** Server-owned permission recheck, after native source authorization. */
  beforeAttempt?: () => Promise<void>;
  /** Persisted booking effect lease, resolved server-side immediately before sending. */
  commercialEffectId?: string;
  commercialEffectLease?: string;
  commercialQueueId?: string;
  /** NULL means platform-level email (no per-company billing / logging company_id). */
  companyId: string | null;
  stream: EmailStream;
  to: string | string[];
  subject: string;
  html: string;
  /** Optional plain-text alternative. Callers using templates should pass the text version. */
  text?: string;
  /** Semantic template identifier — stored in `email_delivery_log.template_type`. */
  templateName?: string;
  /** Link log row to a campaign (marketing stream). */
  campaignId?: string;
  replyTo?: string;
  attachments?: { filename: string; content: string; type: string }[];
  /** Provider-specific headers, e.g. List-Unsubscribe for marketing sends. */
  headers?: Record<string, string>;
  /** Force-skip wallet deduction even when over quota (e.g. password reset). */
  skipCredits?: boolean;
  /** Admin client. If not provided, one is built from env. */
  adminClient?: SupabaseClient;
  /** Freeform metadata persisted on each log row. */
  metadata?: Record<string, unknown>;
  /** Tiene l'invio sullo stesso provider. Resend usa la chiave anche nei tentativi interni. */
  idempotencyKey?: string;
  /**
   * Pre-resolved sender. When provided, the internal `company_email_domains`
   * lookup is skipped and these values are used verbatim.
   * L'indirizzo deve stare su un dominio verificato sul provider da cui l'email
   * esce davvero (vedi `_shared/canaleEmail.ts`): notifiche.… solo per le email
   * di accesso, che partono da Resend. Per scrivere a nome della piattaforma
   * basta `platformSender`.
   */
  senderOverride?: {
    from: string;
    replyTo?: string;
    customDomainId?: string | null;
    customDomain?: string | null;
    usingCustomDomain?: boolean;
    /** Provenance string persisted in the log metadata (e.g. "platform_default", "custom_domain_transactional"). */
    source?: string;
  };
  /**
   * Per-mailbox SMTP override (Outreach cold mailboxes with provider='smtp').
   * When provided, the send goes out via this mailbox's own SMTP server instead
   * of the Elastic Email / provider-with-failover path. Suppression checks and
   * delivery logging still apply. Does NOT require the EE apiKey to be set.
   */
  mailboxOverride?: { host: string; port: number; secure: boolean; username: string; password: string };
  /**
   * Email della PIATTAFORMA verso il cliente (benvenuto, ricevuta abbonamento,
   * solleciti di sistema). `companyId` resta valorizzato per il log, ma il
   * mittente NON deve essere quello del tenant: senza questo flag il cliente
   * riceve da "<nome della sua stessa azienda> via EdiliziaInCloud", cioè da
   * se stesso. Bug reale visto in produzione il 27/07/2026.
   */
  platformSender?: boolean;
  /**
   * Email di servizio (stream transazionale: regole di soppressione e conteggi
   * restano quelli) spedita però dal provider del marketing, con la classe
   * transazionale di Elastic Email. Dal 23/12/2026 è la regola per TUTTE le
   * email di servizio che non sono di accesso (vedi `_shared/canaleEmail.ts`):
   * questo flag serve solo a forzarla.
   * Niente tracciamento dei link: il link della videochiamata resta quello vero.
   * Senza senderOverride il mittente si risolve sul canale marketing (dominio
   * verificato su Elastic dell'azienda, altrimenti quello di riserva del
   * marketing), senza «via EdiliziaInCloud» (07/11/2026): notifiche.… non è
   * verificato su Elastic.
   */
  viaMarketingProvider?: boolean;
}

export interface UnifiedEmailResult extends EmailSendResult {
  /** Last log row id (one row per recipient is written). */
  deliveryLogId?: string;
  /** Wallet balance before deduction, if applicable. */
  creditsBefore?: number;
  /** Wallet balance after deduction, if applicable. */
  creditsAfter?: number;
  /** Total amount billed to the wallet (0 if within plan quota or free). */
  chargedEur?: number;
  overQuota?: boolean;
  isFree?: boolean;
  /** Effective monthly cap at send time (−1 = unlimited). */
  effectiveLimit?: number;
  /** Emails sent this month before this send. */
  sentThisMonth?: number;
}

function adminClientOrBuild(c?: SupabaseClient): SupabaseClient {
  return c ?? createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

/**
 * I metadati della riga di registro: i nomi dei file allegati, poi quelli del chiamante.
 *
 * Nasce dal censimento del 30/11/2026 (`docs/pdf-unico-per-documento.md`): `metadata.allegati`
 * lo scriveva una funzione sola, quindi «quali invii hanno davvero un allegato» non era una
 * domanda che il registro potesse rispondere — ed è così che l'email della fattura è partita
 * senza il PDF per mesi senza che nessuno lo vedesse. Qui lo scrive il mittente comune, per
 * tutti. Chi passa già un `allegati` suo vince (i metadati del chiamante arrivano dopo).
 */
export function metadatiRegistro(
  args: Pick<UnifiedEmailArgs, "attachments" | "metadata">,
): Record<string, unknown> {
  const nomi = (args.attachments ?? [])
    .map((a) => a?.filename)
    .filter((n): n is string => typeof n === "string" && n.length > 0);
  return { ...(nomi.length ? { allegati: nomi } : {}), ...args.metadata };
}

/**
 * Unified send pipeline — the single entry point used by every edge function
 * that emits email. Responsibilities:
 *
 *   1. Load provider config for the given stream
 *   2. Resolve the company's effective quota / pricing via RPC
 *   3. If company is over quota and not flagged free → deduct from wallet
 *      (fails 402 with a logged failure row if insufficient)
 *   4. Send via provider (with 429 backoff inside `sendViaProvider`)
 *   5. Write ONE log row per recipient to `email_delivery_log`
 *
 * Never throws for logging failures. Always returns an `EmailSendResult`
 * extended with billing/quota context so callers can surface the info.
 */
export async function sendEmailUnified(args: UnifiedEmailArgs): Promise<UnifiedEmailResult> {
  const admin = adminClientOrBuild(args.adminClient);
  if(args.commercialEffectId){
    const checked=await admin.rpc("commercial_booking_effect_validate",{p_id:args.commercialEffectId,p_token:args.commercialEffectLease});
    if(checked.error||!checked.data?.appointment) return {ok:false,status:403,body:{error:"Prenotazione o permessi modificati: invio sospeso"}};
    const a=checked.data.appointment;
    args={...args,metadata:{...args.metadata,appointment_id:a.id,_commercial_scope:{pipeline_id:a.commercial_pipeline_id??null,calendar_id:a.calendar_id??null,opportunity_id:a.opportunity_id??null}}};
  }
  if(args.commercialQueueId){
    const checked=await admin.rpc("commercial_automation_queue_guard",{p_company_id:args.companyId,p_queue_id:args.commercialQueueId});
    if(checked.error||checked.data?.allowed!==true) return {ok:false,status:403,body:{error:"Accesso commerciale revocato: invio sospeso"}};
    args={...args,metadata:{...args.metadata,_commercial_scope:checked.data.scope}};
  }
  // Ogni riga di registro di questo invio, riuscito o no, porta i nomi degli allegati.
  const metaRegistro = metadatiRegistro(args);
  const normalized = normalizeRecipientList(args.to);
  let recipients = normalized.valid;

  // ── 1. Provider settings ─────────────────────────────────────────────────
  // Per mailboxOverride (casella SMTP propria) l'apiKey EE non serve: l'invio
  // non passa dal provider-with-failover. In quel caso non blocchiamo qui.
  // Da Resend escono solo le email di accesso; il resto, anche di servizio, da
  // Elastic (vedi canaleEmail.ts). Lo stream logico resta args.stream.
  const streamProvider = canaleProvider(args);
  const servizioDaElastic = args.stream === "transactional" && streamProvider === "marketing";
  const settings = await loadProviderSettings(streamProvider);
  if (!settings.apiKey && !args.mailboxOverride) {
    return {
      ok: false,
      status: 500,
      body: { error: `No provider configured for stream '${args.stream}'.` },
    };
  }

  for (const invalid of normalized.invalid) {
    await logEmailDelivery(admin, {
      company_id:    args.companyId,
      recipient:     String(invalid ?? ""),
      subject:       args.subject,
      template_name: args.templateName,
      status:        "failed",
      provider:      settings.provider,
      stream:        args.stream,
      campaign_id:   args.campaignId ?? null,
      error_message: "Indirizzo email non valido",
      cost_eur:      0,
      charged_eur:   0,
      metadata:      { invalid_recipient: true, ...metaRegistro },
    });
  }

  if (recipients.length > 0) {
    const suppressed = await getSuppressedEmailMap(admin, recipients, args.companyId, args.stream);
    if (suppressed.size > 0) {
      const sendable: string[] = [];
      for (const r of recipients) {
        const hit = suppressed.get(normalizeEmailAddress(r));
        if (!hit) {
          sendable.push(r);
          continue;
        }
        await logEmailDelivery(admin, {
          company_id:    args.companyId,
          recipient:     r,
          subject:       args.subject,
          template_name: args.templateName,
          status:        "failed",
          provider:      settings.provider,
          stream:        args.stream,
          campaign_id:   args.campaignId ?? null,
          error_message: `Destinatario in suppression list (${hit.reason})`,
          cost_eur:      0,
          charged_eur:   0,
          metadata: {
            suppressed: true,
            suppression_reason: hit.reason,
            suppression_company_id: hit.companyId,
            ...metaRegistro,
          },
        });
      }
      recipients = sendable;
    }
  }

  if (recipients.length === 0) {
    return {
      ok: false,
      status: 409,
      body: {
        error: "Nessun destinatario inviabile",
        invalid: normalized.invalid.length,
      },
    };
  }

  const recipientCount = recipients.length;

  // ── 2. Quota resolution ──────────────────────────────────────────────────
  let isFree = false;
  let overQuota = false;
  let pricePerEmail = 0;
  let effectiveLimit = 0;
  let sentThisMonth = 0;

  if (args.companyId) {
    try {
      const { data, error } = await admin.rpc("get_company_email_quota", {
        p_company_id: args.companyId,
      });
      if (!error && data) {
        const q = data as Record<string, any>;
        isFree         = Boolean(q.is_free);
        overQuota      = Boolean(q.over_quota);
        pricePerEmail  = Number(q.effective_price_eur ?? 0);
        effectiveLimit = Number(q.effective_limit ?? 0);
        sentThisMonth  = Number(q.sent_this_month ?? 0);
      }
    } catch {
      /* best-effort only; proceed with defaults */
    }
  }

  // ── 3. Wallet deduction when over quota ──────────────────────────────────
  let creditsBefore: number | undefined;
  let creditsAfter: number | undefined;
  let chargedTotal = 0;
  const shouldCharge =
    !!args.companyId &&
    !args.skipCredits &&
    !isFree &&
    overQuota &&
    pricePerEmail > 0;

  if (shouldCharge) {
    chargedTotal = pricePerEmail * recipientCount;
    try {
      const res = await deductEmailCredits(args.companyId!, chargedTotal, {
        description: `${args.stream}:${args.templateName ?? "unknown"} (over-quota ${recipientCount}x)`,
        campaignId:  args.campaignId,
        metadata: {
          over_quota: true,
          recipients: recipientCount,
          stream: args.stream,
          template_name: args.templateName ?? null,
          ...metaRegistro,
        },
        adminClient: admin,
      });
      creditsBefore = res.balanceBefore;
      creditsAfter  = res.balanceAfter;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Log one failure row per recipient for accurate reporting
      for (const r of recipients) {
        await logEmailDelivery(admin, {
          company_id:    args.companyId,
          recipient:     r,
          subject:       args.subject,
          template_name: args.templateName,
          status:        "failed",
          provider:      settings.provider,
          stream:        args.stream,
          campaign_id:   args.campaignId ?? null,
          error_message: `Insufficient credits: ${msg}`,
          cost_eur:      0,
          charged_eur:   0,
          metadata:      { insufficient_credits: true, ...metaRegistro },
        });
      }
      // Una riga nel log non la legge nessuno: dal lato azienda il preventivo
      // risulta inviato e il cliente non riceve niente. Chi amministra
      // l'azienda riceve un avviso (uno al giorno, non uno per email respinta).
      await admin.rpc("avvisa_crediti_email_esauriti", {
        p_company_id: args.companyId,
        p_dettaglio: args.templateName ?? args.stream,
      }).then(
        () => {},
        (e: unknown) => console.warn("[sendEmailUnified] avviso crediti fallito:", e),
      );
      return {
        ok: false,
        status: 402,
        body: { error: "Crediti email insufficienti", details: msg },
        overQuota,
        isFree,
        effectiveLimit,
        sentThisMonth,
      };
    }
  }

  // ── 3b. Resolve custom sender domain ─────────────────────────────────────
  // Priority: `senderOverride` (when passed by `send-transactional-v2` etc.)
  // → verified + active row in `company_email_domains` (Sprint 7 single-domain)
  // → platform default from provider settings.
  let fromAddress = settings.fromDefault;
  let customDomain: string | null = null;
  let providerDomain: string | null = null;
  let customDomainId: string | null = null;
  let senderSource = "platform_default";
  let effectiveReplyTo = args.replyTo;
  let usingCustomDomain = false;

  if (args.senderOverride) {
    fromAddress        = args.senderOverride.from;
    customDomain       = args.senderOverride.customDomain ?? null;
    providerDomain     = args.senderOverride.customDomain ?? null;
    customDomainId     = args.senderOverride.customDomainId ?? null;
    usingCustomDomain  = Boolean(args.senderOverride.usingCustomDomain);
    senderSource       = args.senderOverride.source ?? "override";
    effectiveReplyTo   = args.senderOverride.replyTo ?? effectiveReplyTo;
  } else if ((!args.companyId || args.platformSender) && streamProvider === "marketing") {
    // Email di piattaforma dal provider del marketing (08/11/2026): il mittente
    // va risolto sul canale marketing, sul suo dominio di riserva verificato su
    // Elastic (email_marketing_fallback_subdomain, mkt.eic-mail.com). Prima
    // restava settings.fromDefault, cioè «noreply@ediliziaincloud.it», che
    // Elastic rifiuta («From email address … not allowed»): la prova dell'email
    // del mattino è fallita così. Vale anche con platformSender (23/12/2026):
    // l'azienda resta nel registro, a scrivere è la piattaforma.
    try {
      const resolved = await resolveSender(null, "marketing", admin, { senzaSuffisso: true });
      fromAddress = resolved.from;
      providerDomain = resolved.domain;
      senderSource = resolved.source;
      effectiveReplyTo = effectiveReplyTo ?? resolved.replyTo;
    } catch {
      /* best-effort: resta il mittente di sempre */
    }
  } else if (args.companyId && !args.platformSender) {
    try {
      // Dal provider del marketing il mittente deve stare su un dominio
      // verificato lì: si risolve sul canale marketing, ma come email di
      // servizio (senza suffisso). Lo stream logico resta args.stream.
      const resolved = servizioDaElastic
        ? await resolveSender(args.companyId, "marketing", admin, { senzaSuffisso: true })
        : await resolveSender(args.companyId, args.stream, admin);
      fromAddress = resolved.from;
      providerDomain = resolved.domain;
      customDomain = resolved.usingCustomDomain ? resolved.domain : null;
      customDomainId = resolved.customDomainId ?? null;
      usingCustomDomain = resolved.usingCustomDomain;
      senderSource = resolved.source;
      effectiveReplyTo = effectiveReplyTo ?? resolved.replyTo;
    } catch {
      /* best-effort: fall back to platform default */
    }
  }

  // ── 4. Send via provider ─────────────────────────────────────────────────
  const providerHeaders: Record<string, string> = {
    ...(args.headers ?? {}),
    "X-EIC-Stream": args.stream,
  };
  if (args.companyId) providerHeaders["X-EIC-Company-ID"] = args.companyId;
  if (args.templateName) providerHeaders["X-EIC-Template"] = args.templateName;
  const unsubscribeUrl = args.metadata?.unsubscribe_url;
  if (
    args.stream === "marketing" &&
    typeof unsubscribeUrl === "string" &&
    unsubscribeUrl.startsWith("http") &&
    !providerHeaders["List-Unsubscribe"]
  ) {
    providerHeaders["List-Unsubscribe"] = `<${unsubscribeUrl}>`;
    providerHeaders["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  let result: EmailSendResult;
  let refundedAfterProviderFailure = false;
  async function refundFailedSend(reason: string): Promise<boolean> {
    if (!shouldCharge || chargedTotal <= 0 || !args.companyId) return false;
    try {
      await addEmailCredits(args.companyId, chargedTotal, "refund", {
        description: `Rimborso invio email fallito: ${args.stream}:${args.templateName ?? "unknown"}`,
        metadata: {
          provider_failure: true,
          reason,
          recipients: recipientCount,
          stream: args.stream,
          template_name: args.templateName ?? null,
          ...metaRegistro,
        },
        adminClient: admin,
      });
      return true;
    } catch (refundErr) {
      console.error("[sendEmailUnified] refund after provider failure failed:", refundErr);
      return false;
    }
  }

  try {
    if (args.mailboxOverride) {
      // Invio via SMTP per-casella (Outreach cold mailbox provider='smtp').
      result = await sendViaProvider("smtp", "", {
        from: fromAddress, to: recipients, subject: args.subject, html: args.html, text: args.text,
        replyTo: effectiveReplyTo, attachments: args.attachments, headers: providerHeaders,
      }, { smtp: args.mailboxOverride, stream: args.stream, beforeAttempt: args.beforeAttempt });
    } else {
      result = await sendViaProviderWithFailover(streamProvider, settings, {
        from:    fromAddress,
        to:      recipients,
        subject: args.subject,
        html:    args.html,
        text:    args.text,
        replyTo: effectiveReplyTo,
        attachments: args.attachments,
        headers: providerHeaders,
      }, {
        domain: providerDomain ?? customDomain ?? settings.domain ?? undefined,
        stream: streamProvider,
        disableNativeTracking: streamProvider === "marketing",
        elasticTransactionalClass: servizioDaElastic ? true : undefined,
        idempotencyKey: args.idempotencyKey,
        beforeAttempt: args.beforeAttempt,
      });
    }
  } catch (e) {
    const stopped = e instanceof EmailAttemptStopped ? e : null;
    const reason = stopped ? stopped.original : e;
    const authorizationFailure = !stopped?.uncertain && (reason instanceof EmailActionDenied || reason instanceof EmailAuthorizationUnavailable);
    const msg = reason instanceof Error ? reason.message : String(reason);
    if ((!args.idempotencyKey || authorizationFailure) && !stopped?.uncertain) refundedAfterProviderFailure = await refundFailedSend(msg);
    for (const r of recipients) {
      await logEmailDelivery(admin, {
        company_id:    args.companyId,
        recipient:     r,
        subject:       args.subject,
        template_name: args.templateName,
        status:        "failed",
        provider:      settings.provider,
        stream:        args.stream,
        campaign_id:   args.campaignId ?? null,
        from_email:    fromAddress,
        error_message: msg,
        cost_eur:      0,
        charged_eur:   shouldCharge && !refundedAfterProviderFailure ? pricePerEmail : 0,
        metadata: {
          provider_exception: true,
          refunded_after_provider_failure: refundedAfterProviderFailure,
          sender_source:       senderSource,
          custom_domain_id:    customDomainId,
          using_custom_domain: usingCustomDomain,
          ...metaRegistro,
        },
      });
    }
    return {
      ok: false,
      status: authorizationFailure ? reason instanceof EmailActionDenied ? 403 : 503 : 500,
      body: { error: msg, ...(authorizationFailure ? { email_authorization: "stopped" } : {}) },
      overQuota,
      isFree,
      effectiveLimit,
      sentThisMonth,
      chargedEur: refundedAfterProviderFailure ? 0 : chargedTotal,
    };
  }

  if (!result.ok && (!args.idempotencyKey || rifiutoEmailCerto(result))) {
    const providerFailureReason = typeof result.body === "object"
      ? JSON.stringify(result.body)
      : String(result.body ?? `HTTP ${result.status}`);
    refundedAfterProviderFailure = await refundFailedSend(providerFailureReason);
  }

  // ── 5. Log outcome per recipient ─────────────────────────────────────────
  let lastLogId: string | undefined;
  const providerError = result.ok
    ? undefined
    : (typeof result.body === "object"
        ? JSON.stringify(result.body)
        : String(result.body));

  for (const r of recipients) {
    const { id } = await logEmailDelivery(admin, {
      company_id:    args.companyId,
      recipient:     r,
      subject:       args.subject,
      template_name: args.templateName,
      status:        result.ok ? "sent" : "failed",
      provider:      result.providerUsed ?? settings.provider,
      stream:        args.stream,
      campaign_id:   args.campaignId ?? null,
      from_email:    fromAddress,
      provider_id:   result.providerMessageId ?? null,
      error_message: providerError,
      cost_eur:      0,
      charged_eur:   result.ok && shouldCharge
        ? pricePerEmail
        : !result.ok && shouldCharge && !refundedAfterProviderFailure
          ? pricePerEmail
          : 0,
      metadata: {
        over_quota: overQuota,
        is_free: isFree,
        refunded_after_provider_failure: !result.ok ? refundedAfterProviderFailure : false,
        template_name: args.templateName ?? null,
        custom_domain: customDomain,
        custom_domain_id: customDomainId,
        using_custom_domain: usingCustomDomain,
        sender_source: senderSource,
        from_address: fromAddress,
        ...metaRegistro,
      },
    });
    if (id) lastLogId = id;
  }

  return {
    ...result,
    deliveryLogId: lastLogId,
    creditsBefore,
    creditsAfter: refundedAfterProviderFailure ? creditsBefore : creditsAfter,
    chargedEur: result.ok ? chargedTotal : refundedAfterProviderFailure ? 0 : chargedTotal,
    overQuota,
    isFree,
    effectiveLimit,
    sentThisMonth,
  };
}
