import { getCorsHeaders } from "../_shared/headers.ts";
import { requireAuth, requireRole, isInternalRequest } from "../_shared/auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { leggiImpostazioniPiattaformaEsito } from "../_shared/getPlatformSetting.ts";
import {
  erroreProviderPiuFresco,
  esitoCloudflare,
  esitoEmailConProve,
  esitoPostaUscita,
  type ProveInvii,
  type RispostaCloudflare,
} from "../_shared/saluteIntegrazioni.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
interface IntegrationResult {
  name: string;
  status: "healthy" | "degraded" | "down" | "unconfigured";
  last_seen: string | null;
  response_ms: number | null;
  error: string | null;
  metadata?: Record<string, unknown> | null;
}

type EmailProvider =
  | "elastic_email"
  | "sendgrid"
  | "brevo"
  | "resend";

type EmailProbeResult = {
  status: IntegrationResult["status"];
  response_ms: number | null;
  error: string | null;
};

async function pingWithLatency(url: string, options?: RequestInit): Promise<{ ok: boolean; status: number; latency_ms: number; error?: string }> {
  const start = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000), ...options });
    return { ok: res.ok, status: res.status, latency_ms: Date.now() - start };
  } catch (e) {
    return { ok: false, status: 0, latency_ms: Date.now() - start, error: (e as Error).message };
  }
}

/** Una chiamata in lettura all'API di Cloudflare, ridotta a ciò che serve per decidere. */
async function chiamaCloudflare(
  percorso: string,
  token: string,
  opzioni: { timeoutMs?: number; ritenta?: boolean } = {},
): Promise<RispostaCloudflare & { ms: number }> {
  const timeoutMs = opzioni.timeoutMs ?? 5000;
  const inizio = Date.now();
  const unTentativo = async (): Promise<RispostaCloudflare> => {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4${percorso}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const corpo = await res.json().catch(() => null) as { success?: boolean; result?: { status?: string } } | null;
      return {
        http: res.status,
        success: corpo?.success,
        statoToken: typeof corpo?.result?.status === "string" ? corpo.result.status : null,
      };
    } catch (e) {
      return { http: 0, erroreRete: (e as Error).message };
    }
  };

  let esito = await unTentativo();
  // Un secondo tentativo solo quando non ha risposto nessuno (timeout o rete):
  // un HTTP qualsiasi è già una risposta e va preso per buona la prima volta.
  // Il 13/11/2026 Cloudflare ha risposto in 2.691 ms invece dei soliti 250, la
  // chiamata a Pages ha sbattuto sui 5 secondi ed è partita un'email che
  // parlava di token scaduto. Non era il token: era il fornitore lento.
  if (esito.http === 0 && opzioni.ritenta) {
    await new Promise((r) => setTimeout(r, 1000));
    esito = await unTentativo();
  }
  return { ...esito, ms: Date.now() - inizio };
}

const EMAIL_PROVIDER_LABELS: Record<EmailProvider, string> = {
  elastic_email: "Elastic Email",
  sendgrid: "SendGrid",
  brevo: "Brevo",
  resend: "Resend",
};

function normalizeEmailProvider(value: string | undefined, fallback: EmailProvider): EmailProvider {
  switch ((value || "").trim().toLowerCase()) {
    case "elasticemail":
    case "elastic_email":
      return "elastic_email";
    case "sendgrid":
      return "sendgrid";
    case "sendinblue":
    case "brevo":
      return "brevo";
    case "resend":
      return "resend";
    default:
      return fallback;
  }
}

function classifyEmailProbe(ping: Awaited<ReturnType<typeof pingWithLatency>>): EmailProbeResult {
  if (ping.ok || [400, 405, 409, 415, 422].includes(ping.status)) {
    return { status: "healthy", response_ms: ping.latency_ms, error: null };
  }
  if ([401, 403, 429].includes(ping.status)) {
    return {
      status: "degraded",
      response_ms: ping.latency_ms,
      error: ping.error || `HTTP ${ping.status}`,
    };
  }
  return {
    status: "down",
    response_ms: ping.latency_ms,
    error: ping.error || `HTTP ${ping.status}`,
  };
}

async function probeEmailProvider(
  provider: EmailProvider,
  apiKey: string,
  stream: "marketing" | "transactional",
  domain?: string | null,
): Promise<EmailProbeResult> {
  if (!apiKey) {
    return {
      status: "unconfigured",
      response_ms: null,
      error: "API key not configured",
    };
  }

  switch (provider) {
    case "elastic_email": {
      const endpoint = stream === "marketing"
        ? "https://api.elasticemail.com/v4/emails"
        : "https://api.elasticemail.com/v4/emails/transactional";
      const ping = await pingWithLatency(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-ElasticEmail-ApiKey": apiKey,
        },
        body: "{}",
      });
      return classifyEmailProbe(ping);
    }

    case "sendgrid": {
      const ping = await pingWithLatency("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: "{}",
      });
      return classifyEmailProbe(ping);
    }

    case "brevo": {
      const ping = await pingWithLatency("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": apiKey,
        },
        body: "{}",
      });
      return classifyEmailProbe(ping);
    }

    case "resend": {
      const ping = await pingWithLatency("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: "{}",
      });
      return classifyEmailProbe(ping);
    }
  }
}

serveConMetriche("check-api-health", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    // Due chiamanti legittimi, un solo controllo di salute.
    //
    // Prima questa funzione accettava soltanto un JWT di super_admin: era
    // quindi impossibile pianificarla, e infatti nessun cron la chiamava.
    // Risultato: integration_health_log si popolava solo quando qualcuno
    // apriva la pagina a mano — il monitoraggio delle integrazioni esisteva
    // ma non girava. Ora accetta anche il segreto interno usato dagli altri
    // job pianificati.
    let admin;
    if (isInternalRequest(req)) {
      admin = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        { auth: { autoRefreshToken: false, persistSession: false } },
      );
    } else {
      const auth = await requireAuth(req, getCorsHeaders(req));
      await requireRole(auth.supabaseAdmin, auth.userId, ["super_admin"], getCorsHeaders(req));
      admin = auth.supabaseAdmin;
    }
    const isSuperAdmin = true;

    // Read platform_settings keys
    const settingsKeys = [
      "stripe_secret_key",
      "meta_app_id",
      "meta_app_secret",
      "email_marketing_api_key",
      "email_marketing_provider",
      "email_marketing_domain",
      "email_marketing_failover_providers",
      "email_transactional_api_key",
      "email_transactional_provider",
      "email_transactional_domain",
      "email_transactional_failover_providers",
      "email_provider_webhook_secret",
      "email_resend_webhook_secret",
      "elevenlabs_api_key",
      "whatsapp_verify_token",
      "telnyx_api_key",
      "gocardless_access_token",
      "google_maps_api_key",
      "openai_api_key",
      "render_gemini_api_key",
      "gemini_api_key",
      "cloudflare_api_token",
      "cloudflare_account_id",
    ];

    // I segreti dal 19/09/2026 stanno nel Vault. `nonLette`: chiavi che il Vault non ha restituito per un guasto, non assenti.
    const { valori, nonLette } = await leggiImpostazioniPiattaformaEsito(settingsKeys);
    const settingsMap: Record<string, string> = {};
    for (const [chiave, valore] of Object.entries(valori)) {
      if (valore) settingsMap[chiave] = valore;
    }

    const results: IntegrationResult[] = [];
    const now = new Date().toISOString();

    // ── Supabase ─────────────────────────────────────────────────────────
    const supabaseStarted = Date.now();
    const { error: supabasePingError } = await admin
      .from("companies")
      .select("id", { head: true, count: "exact" })
      .limit(1);
    results.push({
      name: "supabase",
      status: supabasePingError ? "down" : "healthy",
      last_seen: now,
      response_ms: Date.now() - supabaseStarted,
      error: supabasePingError?.message ?? null,
    });

    // ── Stripe ────────────────────────────────────────────────────────────
    const stripeKey = settingsMap["stripe_secret_key"] || Deno.env.get("STRIPE_SECRET_KEY");
    if (stripeKey) {
      const ping = await pingWithLatency("https://api.stripe.com/v1/balance", {
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      results.push({
        name: "stripe",
        status: ping.ok ? "healthy" : ping.status === 401 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      // Una chiave non letta non è una chiave che manca: senza la riga, Integrazioni direbbe «Manca la chiave».
      const nonLetta = nonLette.includes("stripe_secret_key");
      results.push({ name: "stripe", status: nonLetta ? "down" : "unconfigured", last_seen: null, response_ms: null, error: nonLetta ? "Chiave non leggibile dal Vault" : "API key not configured" });
    }

    // ── OpenAI ────────────────────────────────────────────────────────────
    const openaiKey = settingsMap["openai_api_key"] || Deno.env.get("OPENAI_API_KEY");
    if (openaiKey) {
      const ping = await pingWithLatency("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${openaiKey}` },
      });
      results.push({
        name: "openai",
        status: ping.ok ? "healthy" : ping.status === 401 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      results.push({ name: "openai", status: "unconfigured", last_seen: null, response_ms: null, error: "API key not configured" });
    }

    // ── Gemini Render AI ─────────────────────────────────────────────────
    const geminiKey =
      settingsMap["render_gemini_api_key"] ||
      settingsMap["gemini_api_key"] ||
      Deno.env.get("RENDER_GEMINI_API_KEY") ||
      Deno.env.get("GEMINI_API_KEY") ||
      Deno.env.get("GOOGLE_AI_API_KEY");
    if (geminiKey) {
      const ping = await pingWithLatency(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${geminiKey}`
      );
      results.push({
        name: "gemini",
        status: ping.ok ? "healthy" : ping.status === 400 || ping.status === 401 || ping.status === 403 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      results.push({ name: "gemini", status: "unconfigured", last_seen: null, response_ms: null, error: "Render AI key not configured" });
    }

    // ── Cloudflare ───────────────────────────────────────────────────────
    // Prima si chiedeva GET /accounts/{id}, che vuole un permesso che il nostro
    // token non ha e non deve avere: 403 a ogni giro, mai verde una volta. Ora
    // si chiede se il token è valido e se arriva ai domini del progetto Pages,
    // che è ciò per cui lo usiamo (regole in _shared/saluteIntegrazioni.ts).
    const cloudflareToken = settingsMap["cloudflare_api_token"] || Deno.env.get("CLOUDFLARE_API_TOKEN");
    const cloudflareAccountId = settingsMap["cloudflare_account_id"] || Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
    if (cloudflareToken) {
      const progetto = Deno.env.get("CLOUDFLARE_PROJECT_NAME") ?? "edilizia-in-cloud";
      const verificaUtente = await chiamaCloudflare("/user/tokens/verify", cloudflareToken);
      const valido = verificaUtente.http === 200 && verificaUtente.statoToken === "active";
      const verificaAccount = !valido && cloudflareAccountId
        ? await chiamaCloudflare(`/accounts/${cloudflareAccountId}/tokens/verify`, cloudflareToken)
        : null;
      // Pages è la chiamata più lenta delle tre e l'unica che decide l'esito:
      // più tempo e un secondo tentativo, così un rallentamento di Cloudflare
      // non diventa un avviso di guasto.
      const pages = cloudflareAccountId
        ? await chiamaCloudflare(
            `/accounts/${cloudflareAccountId}/pages/projects/${progetto}/domains`,
            cloudflareToken,
            { timeoutMs: 10000, ritenta: true },
          )
        : null;
      const esito = esitoCloudflare({ verificaUtente, verificaAccount, pages, progetto });
      results.push({
        name: "cloudflare",
        status: esito.status,
        last_seen: now,
        response_ms: verificaUtente.ms,
        error: esito.error,
        metadata: {
          token_http: verificaUtente.http,
          token_account_http: verificaAccount?.http ?? null,
          pages_http: pages?.http ?? null,
          progetto_pages: progetto,
        },
      });
    } else {
      results.push({ name: "cloudflare", status: "unconfigured", last_seen: null, response_ms: null, error: "API token not configured" });
    }

    // ── Email providers (stream-aware, provider-aware) ─────────────────────
    const webhookSecretSource = Deno.env.get("WEBHOOK_SECRET")
      ? "env"
      : settingsMap["email_provider_webhook_secret"]
        ? "platform_settings"
        : "missing";
    const webhookSecretConfigured = webhookSecretSource !== "missing";
    const resendSigningConfigured = Boolean(
      Deno.env.get("RESEND_WEBHOOK_SECRET") || settingsMap["email_resend_webhook_secret"],
    );
    const parseProviderList = (raw: string | undefined) =>
      (raw || "")
        .replace(/^\[/, "")
        .replace(/\]$/, "")
        .replace(/"/g, "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

    const emailStreams = {
      marketing: {
        provider: normalizeEmailProvider(
          settingsMap["email_marketing_provider"],
          "elastic_email",
        ),
        apiKey:
          settingsMap["email_marketing_api_key"] ||
          Deno.env.get("EMAIL_MARKETING_API_KEY") ||
          "",
        domain: settingsMap["email_marketing_domain"] || null,
      },
      transactional: {
        provider: normalizeEmailProvider(
          settingsMap["email_transactional_provider"],
          "resend",
        ),
        apiKey:
          settingsMap["email_transactional_api_key"] ||
          Deno.env.get("EMAIL_TRANSACTIONAL_API_KEY") ||
          "",
        domain: settingsMap["email_transactional_domain"] || null,
      },
    } as const;

    const sondaMarketing = await probeEmailProvider(
      emailStreams.marketing.provider,
      emailStreams.marketing.apiKey,
      "marketing",
      emailStreams.marketing.domain,
    );
    // La sonda manda un corpo vuoto: un piano scaduto non lo vede, perché il
    // provider risponde prima «mancano i destinatari». Le prove stanno negli
    // invii veri: quante email sono uscite dal canale di riserva, e quante da
    // questo (regole in _shared/saluteIntegrazioni.ts).
    let proveMarketing: ProveInvii | null = null;
    try {
      const daIeri = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const providerMarketing = emailStreams.marketing.provider;
      const [ripieghi, riuscite, ultimoRiuscito, ultimoErrore, ultimoRipiego] = await Promise.all([
        admin.from("email_delivery_log").select("id", { head: true, count: "exact" })
          .gte("sent_at", daIeri).eq("metadata->>ripiego", "stream_transazionale"),
        admin.from("email_delivery_log").select("id", { head: true, count: "exact" })
          .gte("sent_at", daIeri).eq("stream", "marketing").eq("provider", providerMarketing).eq("status", "sent"),
        admin.from("email_delivery_log").select("sent_at")
          .eq("stream", "marketing").eq("provider", providerMarketing).eq("status", "sent")
          .order("sent_at", { ascending: false }).limit(1).maybeSingle(),
        admin.from("email_delivery_log").select("sent_at, error_message")
          .eq("stream", "marketing").eq("provider", providerMarketing).eq("status", "failed")
          .order("sent_at", { ascending: false }).limit(1).maybeSingle(),
        // Il motivo del ripiego, scritto da process-automation accanto
        // all'email uscita dalla riserva: è la risposta più fresca del provider.
        admin.from("email_delivery_log").select("sent_at, motivo:metadata->>ripiego_motivo")
          .eq("metadata->>ripiego", "stream_transazionale").not("metadata->>ripiego_motivo", "is", null)
          .order("sent_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (!ripieghi.error && !riuscite.error) {
        const fallito = ultimoErrore.data as { sent_at?: string; error_message?: string } | null;
        const ripiego = ultimoRipiego.error ? null : ultimoRipiego.data as { sent_at?: string; motivo?: string } | null;
        const piuFresco = erroreProviderPiuFresco(
          { testo: fallito?.error_message ?? null, il: fallito?.sent_at ?? null },
          { testo: ripiego?.motivo ?? null, il: ripiego?.sent_at ?? null },
        );
        proveMarketing = {
          ripieghi24h: ripieghi.count ?? 0,
          riuscite24h: riuscite.count ?? 0,
          ultimoRiuscito: (ultimoRiuscito.data as { sent_at?: string } | null)?.sent_at ?? null,
          ultimoErrore: piuFresco.testo,
          ultimoErroreIl: piuFresco.il,
        };
      }
    } catch (errProve) {
      console.warn("[check-api-health] prove degli invii marketing non leggibili:", (errProve as Error).message);
    }
    const marketingProbe: EmailProbeResult = {
      ...sondaMarketing,
      ...esitoEmailConProve({ status: sondaMarketing.status, error: sondaMarketing.error }, proveMarketing),
    };
    const transactionalProbe = await probeEmailProvider(
      emailStreams.transactional.provider,
      emailStreams.transactional.apiKey,
      "transactional",
      emailStreams.transactional.domain,
    );

    results.push({
      name: "email_marketing",
      status: marketingProbe.status,
      last_seen: marketingProbe.status === "unconfigured" ? null : now,
      response_ms: marketingProbe.response_ms,
      error: marketingProbe.error,
      metadata: {
        provider: emailStreams.marketing.provider,
        provider_label: EMAIL_PROVIDER_LABELS[emailStreams.marketing.provider],
        stream: "marketing",
        webhook_secret_configured: webhookSecretConfigured,
        webhook_secret_source: webhookSecretSource,
        sonda: sondaMarketing.status,
        ripieghi_24h: proveMarketing?.ripieghi24h ?? null,
        riuscite_24h: proveMarketing?.riuscite24h ?? null,
      },
    });
    results.push({
      name: "email_transactional",
      status: transactionalProbe.status,
      last_seen: transactionalProbe.status === "unconfigured" ? null : now,
      response_ms: transactionalProbe.response_ms,
      error: transactionalProbe.error,
      metadata: {
        provider: emailStreams.transactional.provider,
        provider_label: EMAIL_PROVIDER_LABELS[emailStreams.transactional.provider],
        stream: "transactional",
        webhook_secret_configured: webhookSecretConfigured,
        webhook_secret_source: webhookSecretSource,
      },
    });

    // ── Email outbox health ───────────────────────────────────────────────
    // `email_outbox` è la posta in uscita delle caselle collegate (OAuth). I suoi
    // stati sono draft, queued, sending, sent, failed: `processing`, `dead` e
    // `suppressed` non esistono e si contavano sempre a zero.
    //
    // Qui si contano le righe; il verdetto e il perché stanno in
    // `esitoPostaUscita` (_shared/saluteIntegrazioni.ts), dove si prova.
    // Un errore della query non viene più letto come «sana»: senza il dato non
    // si certifica nulla.
    const ORA_IN_MS = 60 * 60 * 1000;
    let emailOutbox: Record<string, unknown> | null = null;
    try {
      const countStatus = async (status: string, dopo?: string) => {
        let q = admin
          .from("email_outbox")
          .select("id", { head: true, count: "exact" })
          .eq("status", status);
        if (dopo) q = q.gte("updated_at", dopo);
        const { count, error } = await q;
        if (error) throw error;
        return count ?? 0;
      };
      const da24Ore = new Date(Date.now() - 24 * ORA_IN_MS).toISOString();
      const [
        queued,
        sending,
        failed,
        failedUltime24h,
        oldestReady,
      ] = await Promise.all([
        countStatus("queued"),
        countStatus("sending"),
        countStatus("failed"),
        countStatus("failed", da24Ore),
        admin
          .from("email_outbox")
          .select("scheduled_for, created_at")
          .in("status", ["queued", "sending"])
          .order("scheduled_for", { ascending: true, nullsFirst: true })
          .limit(1)
          .maybeSingle(),
      ]);
      if (oldestReady.error) throw oldestReady.error;
      const oldestAt = oldestReady.data?.scheduled_for ?? oldestReady.data?.created_at ?? null;
      const esito = esitoPostaUscita({
        queued,
        sending,
        failed,
        failedUltime24h,
        inCodaDa: oldestAt,
      });
      emailOutbox = {
        queued,
        sending,
        failed,
        failedUltime24h,
        oldestReadyAt: oldestAt,
        oldestReadyAgeMinutes: esito.attesaMinuti,
      };
      results.push({
        name: "email_outbox",
        status: esito.status,
        last_seen: now,
        response_ms: null,
        error: esito.error,
        metadata: emailOutbox,
      });
    } catch (outboxErr) {
      emailOutbox = {
        available: false,
        error: outboxErr instanceof Error ? outboxErr.message : String(outboxErr),
      };
      results.push({
        name: "email_outbox",
        status: "degraded",
        last_seen: null,
        response_ms: null,
        error: "Stato della posta in uscita non leggibile: il controllo non ha potuto verificare la coda",
        metadata: emailOutbox,
      });
    }

    // ── ElevenLabs ────────────────────────────────────────────────────────
    const elevenKey = settingsMap["elevenlabs_api_key"] || Deno.env.get("ELEVENLABS_API_KEY");
    if (elevenKey) {
      const ping = await pingWithLatency("https://api.elevenlabs.io/v1/user", {
        headers: { "xi-api-key": elevenKey },
      });
      results.push({
        name: "elevenlabs",
        status: ping.ok ? "healthy" : ping.status === 401 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      results.push({ name: "elevenlabs", status: "unconfigured", last_seen: null, response_ms: null, error: "API key not configured" });
    }

    // ── Telnyx ────────────────────────────────────────────────────────────
    const telnyxKey = settingsMap["telnyx_api_key"] || Deno.env.get("TELNYX_API_KEY");
    if (telnyxKey) {
      const ping = await pingWithLatency("https://api.telnyx.com/v2/balance", {
        headers: { Authorization: `Bearer ${telnyxKey}` },
      });
      results.push({
        name: "telnyx",
        status: ping.ok ? "healthy" : ping.status === 401 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      results.push({ name: "telnyx", status: "unconfigured", last_seen: null, response_ms: null, error: "API key not configured" });
    }

    // ── GoCardless ────────────────────────────────────────────────────────
    const gcToken = settingsMap["gocardless_access_token"] || Deno.env.get("GOCARDLESS_ACCESS_TOKEN");
    if (gcToken) {
      const ping = await pingWithLatency("https://api.gocardless.com/creditors", {
        headers: {
          Authorization: `Bearer ${gcToken}`,
          "GoCardless-Version": "2015-07-06",
        },
      });
      results.push({
        name: "gocardless",
        status: ping.ok ? "healthy" : ping.status === 401 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      results.push({ name: "gocardless", status: "unconfigured", last_seen: null, response_ms: null, error: "Token not configured" });
    }

    // ── WhatsApp (Meta) ───────────────────────────────────────────────────
    const metaAppId = settingsMap["meta_app_id"] || Deno.env.get("META_APP_ID");
    const metaAppSecret = settingsMap["meta_app_secret"] || Deno.env.get("META_APP_SECRET");
    if (metaAppId && metaAppSecret) {
      // La stessa versione delle altre funzioni Meta: la v18.0 scritta qui è
      // spenta da gennaio 2026 (Meta rispondeva con la più vecchia ancora viva).
      const versioneMeta = Deno.env.get("META_API_VERSION") || "v21.0";
      const ping = await pingWithLatency(
        `https://graph.facebook.com/${versioneMeta}/${metaAppId}?fields=id,name&access_token=${metaAppId}|${metaAppSecret}`
      );
      results.push({
        name: "meta_whatsapp",
        status: ping.ok ? "healthy" : ping.status === 401 ? "degraded" : "down",
        last_seen: now,
        response_ms: ping.latency_ms,
        error: ping.ok ? null : (ping.error || `HTTP ${ping.status}`),
      });
    } else {
      results.push({ name: "meta_whatsapp", status: "unconfigured", last_seen: null, response_ms: null, error: "Meta credentials not configured" });
    }

    // ── Google Maps ───────────────────────────────────────────────────────
    const mapsKey = settingsMap["google_maps_api_key"] || Deno.env.get("GOOGLE_MAPS_API_KEY");
    const mapsNonLetta = !mapsKey && nonLette.includes("google_maps_api_key");
    results.push({
      name: "google_maps",
      status: mapsKey ? "healthy" : mapsNonLetta ? "down" : "unconfigured",
      last_seen: mapsKey ? now : null,
      response_ms: null,
      error: mapsKey ? null : mapsNonLetta ? "Chiave non leggibile dal Vault" : "API key not configured",
    });

    // ── Persist results to integration_health_log (super_admin only) ──────
    if (isSuperAdmin) {
      const rows = results
        .filter((r) => r.status !== "unconfigured")
        .map((r) => ({
          integration_name: r.name,
          company_id: null,
          status: r.status,
          response_ms: r.response_ms,
          error_message: r.error,
          checked_at: now,
        }));

      if (rows.length > 0) {
        await admin.from("integration_health_log" as never).insert(rows as never);
      }
    }

    // ── Legacy compatibility: also return flat boolean map ─────────────────
    const legacy = {
      whatsapp: results.find((r) => r.name === "meta_whatsapp")?.status === "healthy",
      googlemaps: results.find((r) => r.name === "google_maps")?.status === "healthy",
      meta: results.find((r) => r.name === "meta_whatsapp")?.status === "healthy",
      email: marketingProbe.status === "healthy",
      email_marketing: marketingProbe.status === "healthy",
      email_transactional: transactionalProbe.status === "healthy",
      elevenlabs: results.find((r) => r.name === "elevenlabs")?.status === "healthy",
      openai: results.find((r) => r.name === "openai")?.status === "healthy",
      gemini: results.find((r) => r.name === "gemini")?.status === "healthy",
      cloudflare: results.find((r) => r.name === "cloudflare")?.status === "healthy",
      supabase: results.find((r) => r.name === "supabase")?.status === "healthy",
    };

    return new Response(
      JSON.stringify({
        integrations: results,
        email_streams: {
          marketing: {
            provider: emailStreams.marketing.provider,
            providerLabel: EMAIL_PROVIDER_LABELS[emailStreams.marketing.provider],
            status: marketingProbe.status,
            responseMs: marketingProbe.response_ms,
            error: marketingProbe.error,
            webhookSecretConfigured,
            webhookSecretSource,
            failoverProviders: parseProviderList(settingsMap["email_marketing_failover_providers"]),
          },
          transactional: {
            provider: emailStreams.transactional.provider,
            providerLabel: EMAIL_PROVIDER_LABELS[emailStreams.transactional.provider],
            status: transactionalProbe.status,
            responseMs: transactionalProbe.response_ms,
            error: transactionalProbe.error,
            webhookSecretConfigured,
            webhookSecretSource,
            failoverProviders: parseProviderList(settingsMap["email_transactional_failover_providers"]),
          },
        },
        email_webhook: {
          secretConfigured: webhookSecretConfigured,
          secretSource: webhookSecretSource,
          resendSigningConfigured,
        },
        email_outbox: emailOutbox,
        ...legacy,
      }),
      { headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("check-api-health error:", error);
    return new Response(
      JSON.stringify({ error: (error as Error).message }),
      { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
    );
  }
});
