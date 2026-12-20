import { getPlatformSetting } from "./getPlatformSetting.ts";
import { smtpSend, type SmtpConfig } from "./imapSmtpClient.ts";

/**
 * P1-6: sanitizza il display name mittente per RFC 5322.
 *
 * Prima: un fromName del tipo `Edilizia <Rossi>` o `Ditta, S.r.l.`
 * finiva in `${fromName} <${fromEmail}>` producendo header malformati
 * come `Edilizia <Rossi> <noreply@ediliziaincloud.it>`. I provider
 * (Elastic Email, Resend, SendGrid, Brevo) rispondevano 400 "Invalid
 * sender" e la campagna saltava senza feedback chiaro.
 *
 * - Rimuove caratteri di controllo (0x00-0x1F, 0x7F).
 * - Tronca a 78 caratteri (line folding RFC 5322 §2.1.1).
 * - Se contiene `,`, `<`, `>`, `"`, `;`, `@`, `(`, `)`, `\`, `[`, `]`,
 *   `:`, `'` wrappa in quoted-string escapando `\` e `"` (RFC 5322 §3.2.4).
 */
export function sanitizeFromName(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  // eslint-disable-next-line no-control-regex -- P1-6: RFC 5322 richiede strip caratteri di controllo
  const clean = String(raw).replace(/[\x00-\x1F\x7F]/g, "").trim();
  if (!clean) return undefined;
  const truncated = clean.slice(0, 78);
  if (/[,<>"'();:@[\]\\]/.test(truncated)) {
    const escaped = truncated.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${escaped}"`;
  }
  return truncated;
}

export interface EmailSendRequest {
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  attachments?: { filename: string; content: string; type: string }[];
  headers?: Record<string, string>;
}

export interface EmailSendResult {
  ok: boolean;
  status: number;
  body: unknown;
  providerMessageId?: string;
  /** Provider effettivamente usato dopo eventuale failover. */
  providerUsed?: string;
}

export function rifiutoEmailCerto(result: EmailSendResult): boolean {
  const motivo = (result.body as { error?: unknown } | null)?.error;
  return (typeof motivo === "string" && /no provider configured|nessun destinatario/i.test(motivo))
    || (result.status >= 400 && result.status < 500 && ![408, 409, 425].includes(result.status));
}

/**
 * Load provider settings from platform_settings.
 * stream = "marketing" | "transactional"
 *
 * Keys follow the naming convention:
 *   email_marketing_provider, email_marketing_api_key, email_marketing_from_address,
 *   email_marketing_from_name, email_marketing_domain
 *   email_transactional_provider, email_transactional_api_key, ...
 */
export async function loadProviderSettings(stream: "marketing" | "transactional" = "marketing") {
  const prefix = `email_${stream}`;
  const providerDefault = stream === "marketing" ? "elastic_email" : "resend";
  const provider = (await getPlatformSetting(`${prefix}_provider`)) || providerDefault;
  const apiKey = await getPlatformSetting(`${prefix}_api_key`);
  const fromEmail = (await getPlatformSetting(`${prefix}_from_address`)) || "noreply@ediliziaincloud.it";
  const fromNameRaw = await getPlatformSetting(`${prefix}_from_name`);
  const fromName = sanitizeFromName(fromNameRaw); // P1-6
  const domain = await getPlatformSetting(`${prefix}_domain`);

  // Build "from" string: "Name <email>" or just "email"
  const fromDefault = fromName ? `${fromName} <${fromEmail}>` : fromEmail;

  return { provider, apiKey, fromEmail, fromName, domain, fromDefault };
}

type ProviderSettings = Awaited<ReturnType<typeof loadProviderSettings>>;

function parseProviderList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item).trim()).filter(Boolean);
    }
  } catch {
    // CSV fallback sotto
  }
  return trimmed.split(",").map((item) => item.trim()).filter(Boolean);
}

function shouldFailover(status: number): boolean {
  return RETRYABLE_STATUS_CODES.has(status);
}

async function loadProviderSettingsForFallback(
  stream: "marketing" | "transactional",
  provider: string,
  base: ProviderSettings,
): Promise<ProviderSettings | null> {
  const prefix = `email_${stream}_${provider}`;
  const apiKey = await getPlatformSetting(`${prefix}_api_key`);
  if (!apiKey) return null;

  const fromEmail = (await getPlatformSetting(`${prefix}_from_address`)) || base.fromEmail;
  const fromName = sanitizeFromName(await getPlatformSetting(`${prefix}_from_name`)) ?? base.fromName;
  const domain = await getPlatformSetting(`${prefix}_domain`) || base.domain;
  const fromDefault = fromName ? `${fromName} <${fromEmail}>` : fromEmail;

  return { provider, apiKey, fromEmail, fromName, domain, fromDefault };
}

/**
 * Parse "Name <email>" format, returning just the email.
 */
function extractEmail(from: string): string {
  const match = from.match(/<(.+)>/);
  return match ? match[1] : from;
}

/**
 * Parse "Name <email>" format, returning the name sanitized (P1-6).
 */
function extractName(from: string): string | undefined {
  const match = from.match(/^(.+?)\s*</);
  return match ? sanitizeFromName(match[1].trim()) : undefined;
}

const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);
const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number.parseInt(value, 10);
  if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 30_000);
  const dateMs = Date.parse(value);
  if (Number.isFinite(dateMs)) return Math.min(Math.max(dateMs - Date.now(), 0), 30_000);
  return null;
}

function retryDelayMs(response: Response | undefined, attempt: number, baseDelayMs: number): number {
  const retryAfter = parseRetryAfterMs(response?.headers.get("Retry-After") ?? null);
  if (retryAfter != null) return retryAfter;
  const exponential = Math.min(baseDelayMs * Math.pow(2, attempt - 1), 30_000);
  const jitter = Math.floor(Math.random() * 250);
  return exponential + jitter;
}

function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS_CODES.has(status);
}

/**
 * Fetch con timeout + backoff esponenziale su rate-limit, timeout provider,
 * errori 5xx e failure di rete. Evita Edge Function appese su provider lenti.
 */
export class EmailAttemptStopped extends Error {
  constructor(public readonly original: unknown, public readonly uncertain = false) {
    super(original instanceof Error ? original.message : String(original));
  }
}
async function checkAttempt(check?: () => Promise<void>, uncertain = false): Promise<void> {
  try { await check?.(); } catch (error) { throw new EmailAttemptStopped(error, uncertain); }
}
async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxAttempts = 3,
  conservaEsitoIncerto = false,
  beforeAttempt?: () => Promise<void>,
): Promise<Response> {
  let esitoIncerto = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await checkAttempt(beforeAttempt, esitoIncerto);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("email-provider-timeout"), DEFAULT_FETCH_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      esitoIncerto = true;
      if (attempt >= maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, retryDelayMs(undefined, attempt, 1000)));
      continue;
    } finally {
      clearTimeout(timeout);
    }

    esitoIncerto ||= res.status >= 500 || res.status === 408 || res.status === 425;
    if (!isRetryableStatus(res.status) || attempt === maxAttempts) {
      if (conservaEsitoIncerto && esitoIncerto && !res.ok) {
        throw new Error("Esito dell’invio email incerto dopo più risposte del provider.");
      }
      return res;
    }
    await new Promise((r) => setTimeout(r, retryDelayMs(res, attempt, 1000)));
  }
  throw new Error("Nessun tentativo di invio email eseguito.");
}

/**
 * Send an email via the configured provider.
 * Supports: sendgrid, brevo, resend, elastic_email (Mailgun tolto il 07/11/2026: mai configurato)
 */
export async function sendViaProvider(
  provider: string,
  apiKey: string,
  req: EmailSendRequest,
  opts?: {
    beforeAttempt?: () => Promise<void>;
    domain?: string;
    stream?: "marketing" | "transactional";
    disableNativeTracking?: boolean;
    idempotencyKey?: string;
    smtp?: SmtpConfig;
    /**
     * Elastic Email: forza la CLASSE messaggio "transactional" (endpoint
     * /v4/emails/transactional) pur restando sulle credenziali/failover del
     * flusso marketing. Serve alle notifiche operative interne (es. "nuovo
     * lead da contattare") che sono transazionali per natura ma vengono
     * addebitate sui crediti marketing dell'azienda: così non escono come
     * campagna bulk (niente footer unsubscribe auto di EE) e hanno una
     * consegna in inbox migliore. Ininfluente sugli altri provider.
     */
    elasticTransactionalClass?: boolean;
  }
): Promise<EmailSendResult> {
  let url: string;
  let headers: Record<string, string>;
  let body: string;
  let extractId: (json: Record<string, unknown>) => string | undefined = () => undefined;

  const fromEmail = extractEmail(req.from);
  const fromName = extractName(req.from);
  const stream = opts?.stream ?? "transactional";
  const disableNativeTracking = opts?.disableNativeTracking ?? (stream === "marketing");
  const maxAttempts = opts?.idempotencyKey && provider !== "resend" ? 1 : 3;

  switch (provider) {
    case "smtp": {
      if (!opts?.smtp) {
        return { ok: false, status: 500, body: { error: "Config SMTP mancante per la casella" } };
      }
      await checkAttempt(opts.beforeAttempt);
      try {
        const { messageId } = await smtpSend(opts.smtp, {
          from: fromEmail,
          fromName: fromName,
          to: req.to,
          cc: req.cc,
          subject: req.subject,
          bodyHtml: req.html,
          bodyText: req.text ?? null,
          headers: req.replyTo ? { ...req.headers, "Reply-To": req.replyTo } : req.headers,
          attachments: req.attachments?.map(a => ({
            filename: a.filename, mimeType: a.type || "application/octet-stream", contentBase64: a.content,
          })),
        });
        return { ok: true, status: 200, body: { messageId }, providerMessageId: messageId, providerUsed: "smtp" };
      } catch (e) {
        return { ok: false, status: 502, body: { error: e instanceof Error ? e.message : String(e) }, providerUsed: "smtp" };
      }
    }

    case "sendgrid": {
      url = "https://api.sendgrid.com/v3/mail/send";
      headers = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      };
      const fromObj: Record<string, string> = { email: fromEmail };
      if (fromName) fromObj.name = fromName;
      const payload: Record<string, unknown> = {
        personalizations: [{ to: req.to.map((e) => ({ email: e })), ...(req.cc?.length ? { cc: req.cc.map(email => ({ email })) } : {}) }],
        from: fromObj,
        subject: req.subject,
        content: [{ type: "text/html", value: req.html }],
        // Disable native tracking — we handle it ourselves
        tracking_settings: {
          click_tracking: { enable: false },
          open_tracking: { enable: false },
        },
      };
      if (req.text) {
        (payload.content as Array<{ type: string; value: string }>).push({
          type: "text/plain",
          value: req.text,
        });
      }
      if (req.replyTo) payload.reply_to = { email: req.replyTo };
      if (req.headers) {
        (payload.personalizations as Record<string, unknown>[])[0].headers = req.headers;
      }
      if (req.attachments?.length) {
        payload.attachments = req.attachments.map((a) => ({
          content: a.content,
          filename: a.filename,
          type: a.type,
          disposition: "attachment",
        }));
      }
      body = JSON.stringify(payload);
      // SendGrid returns message ID in x-message-id response header — do early return
      const sgRes = await fetchWithRetry(url, { method: "POST", headers, body }, maxAttempts, false, opts?.beforeAttempt);
      const sgMsgId = sgRes.headers.get("x-message-id") || undefined;
      const sgJson = await sgRes.json().catch(() => ({}));
      return {
        ok: sgRes.ok,
        status: sgRes.status,
        body: sgJson,
        providerMessageId: sgMsgId,
        providerUsed: provider,
      };
    }

    case "sendinblue":
    case "brevo": {
      url = "https://api.brevo.com/v3/smtp/email";
      headers = {
        "api-key": apiKey,
        "Content-Type": "application/json",
      };
      const senderObj: Record<string, string> = { email: fromEmail };
      if (fromName) senderObj.name = fromName;
      const payload: Record<string, unknown> = {
        sender: senderObj,
        to: req.to.map((e) => ({ email: e })),
        ...(req.cc?.length ? { cc: req.cc.map(email => ({ email })) } : {}),
        subject: req.subject,
        htmlContent: req.html,
      };
      if (req.text) payload.textContent = req.text;
      if (req.replyTo) payload.replyTo = { email: req.replyTo };
      if (req.headers) payload.headers = req.headers;
      if (req.attachments?.length) {
        payload.attachment = req.attachments.map((a) => ({
          content: a.content,
          name: a.filename,
        }));
      }
      body = JSON.stringify(payload);
      extractId = (json) => json.messageId as string | undefined;
      break;
    }

    case "elastic_email":
    case "elasticemail": {
      // La classe transactional si attiva sia per lo stream transactional puro,
      // sia quando il chiamante lo forza pur usando le credenziali marketing
      // (notifiche operative interne). L'endpoint transactional non appende il
      // footer unsubscribe automatico e migliora la consegna in inbox.
      const elasticTransactional = stream !== "marketing" || opts?.elasticTransactionalClass === true;
      if (req.cc?.length && !elasticTransactional) return { ok: false, status: 400, body: { error: "Le copie CC non sono supportate dal canale marketing Elastic Email: usa una casella collegata o un'email di servizio." }, providerUsed: provider };
      url = elasticTransactional
        ? "https://api.elasticemail.com/v4/emails/transactional"
        : "https://api.elasticemail.com/v4/emails";
      headers = {
        "X-ElasticEmail-ApiKey": apiKey,
        "Content-Type": "application/json",
      };
      const bodyParts: Array<Record<string, string>> = [
        { ContentType: "HTML", Charset: "utf-8", Content: req.html },
      ];
      if (req.text) {
        bodyParts.push({ ContentType: "PlainText", Charset: "utf-8", Content: req.text });
      }
      const content: Record<string, unknown> = {
        From: fromName ? `${fromName} <${fromEmail}>` : fromEmail,
        Subject: req.subject,
        Body: bodyParts,
      };
      if (req.replyTo) content.ReplyTo = req.replyTo;
      if (req.headers) content.Headers = req.headers;
      if (req.attachments?.length) {
        content.Attachments = req.attachments.map((a) => ({
          BinaryContent: a.content,
          Name: a.filename,
          ContentType: a.type,
        }));
      }
      // NB: niente Options.TrackOpens/TrackClicks — Elastic Email rifiuta
      // l'override per-email ("You cannot change the tracking options") sugli
      // account dove il tracking è gestito a livello account. Il tracking
      // EiC (pixel + link firmati) funziona comunque.
      const payload: Record<string, unknown> = elasticTransactional
        ? {
            Recipients: {
              To: req.to.map((e) => e),
              ...(req.cc?.length ? { CC: req.cc } : {}),
            },
            Content: content,
          }
        : {
            Recipients: req.to.map((email) => ({ Email: email })),
            Content: content,
          };
      body = JSON.stringify(payload);
      extractId = (json) =>
        (json as Record<string, unknown>).MessageID as string | undefined ||
        (json as Record<string, unknown>).TransactionID as string | undefined;
      break;
    }

    case "resend":
    default: {
      url = "https://api.resend.com/emails";
      headers = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      };
      if (opts?.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
      const payload: Record<string, unknown> = {
        from: req.from,
        to: req.to,
        ...(req.cc?.length ? { cc: req.cc } : {}),
        subject: req.subject,
        html: req.html,
      };
      if (req.text) payload.text = req.text;
      if (req.replyTo) payload.reply_to = req.replyTo;
      if (req.headers) payload.headers = req.headers;
      if (req.attachments?.length) {
        payload.attachments = req.attachments.map((a) => ({
          content: a.content,
          filename: a.filename,
        }));
      }
      body = JSON.stringify(payload);
      extractId = (json) => json.id as string | undefined;
      break;
    }
  }

  const res = await fetchWithRetry(url, { method: "POST", headers, body }, maxAttempts, Boolean(opts?.idempotencyKey), opts?.beforeAttempt);
  const json = await res.json().catch(() => ({}));

  return {
    ok: res.ok,
    status: res.status,
    body: json,
    providerMessageId: extractId?.(json as Record<string, unknown>),
    providerUsed: provider,
  };
}

/**
 * Invio provider con failover configurabile da platform_settings.
 *
 * Config:
 *   email_marketing_failover_providers = ["brevo","sendgrid"] oppure CSV
 *   email_marketing_brevo_api_key, email_marketing_brevo_from_address, ...
 *   email_transactional_postmark_api_key, ...
 *
 * Il failover parte solo su errori recuperabili (429/timeout/5xx). Un 400
 * resta sul provider primario perché di solito indica payload o destinatario.
 */
export async function sendViaProviderWithFailover(
  stream: "marketing" | "transactional",
  primarySettings: ProviderSettings,
  req: EmailSendRequest,
  opts?: {
    beforeAttempt?:()=>Promise<void>;
    domain?: string;
    stream?: "marketing" | "transactional";
    disableNativeTracking?: boolean;
    elasticTransactionalClass?: boolean;
    idempotencyKey?: string;
  },
): Promise<EmailSendResult> {
  // Un provider di riserva non può sapere se il primo ha già accettato l'email.
  if (opts?.idempotencyKey) {
    await checkAttempt(opts?.beforeAttempt);
    return sendViaProvider(primarySettings.provider, primarySettings.apiKey, req, { ...opts, stream });
  }
  const failoverRaw = await getPlatformSetting(`email_${stream}_failover_providers`);
  const failoverProviders = parseProviderList(failoverRaw)
    .filter((provider) => provider && provider !== primarySettings.provider);

  const candidates: ProviderSettings[] = [primarySettings];
  for (const provider of failoverProviders) {
    const fallback = await loadProviderSettingsForFallback(stream, provider, primarySettings);
    if (fallback?.apiKey) candidates.push(fallback);
  }

  const attempts: Array<{ provider: string; status: number; ok: boolean; error?: string }> = [];
  let lastResult: EmailSendResult | null = null;
  let uncertain = false;

  for (const candidate of candidates) {
    const isPrimary = candidate.provider === primarySettings.provider;
    const candidateReq = isPrimary
      ? req
      : {
          ...req,
          from: candidate.fromDefault,
        };
    const candidateOpts = {
      ...opts,
      stream,
      domain: isPrimary ? opts?.domain : candidate.domain ?? opts?.domain,
    };

    await checkAttempt(opts?.beforeAttempt, uncertain);
    try {
      const result = await sendViaProvider(candidate.provider, candidate.apiKey, candidateReq, candidateOpts);
      const withProvider = { ...result, providerUsed: candidate.provider };
      attempts.push({ provider: candidate.provider, status: result.status, ok: result.ok });
      lastResult = withProvider;
      uncertain ||= !result.ok && (result.status >= 500 || [0,408,425].includes(result.status));
      // Il server SMTP potrebbe aver già accettato il messaggio.
      if ((result.body as { error?: string } | null)?.error === "smtp_acceptance_unknown" ||
          result.ok || !shouldFailover(result.status)) {
        return attempts.length > 1
          ? { ...withProvider, body: { result: withProvider.body, failover_attempts: attempts } }
          : withProvider;
      }
    } catch (err) {
      if (err instanceof EmailAttemptStopped) throw uncertain && !err.uncertain ? new EmailAttemptStopped(err.original,true) : err;
      uncertain = true;
      const message = err instanceof Error ? err.message : String(err);
      attempts.push({ provider: candidate.provider, status: 0, ok: false, error: message });
      lastResult = {
        ok: false,
        status: 0,
        body: { error: message },
        providerUsed: candidate.provider,
      };
    }
  }

  return {
    ...(lastResult ?? {
      ok: false,
      status: 500,
      body: { error: "No email provider available" },
    }),
    body: {
      result: lastResult?.body ?? null,
      failover_attempts: attempts,
    },
  };
}
