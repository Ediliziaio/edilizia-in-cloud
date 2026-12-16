import { mailConsent } from "../_shared/mailConsent.ts";
/**
 * email-poll-inbox — GAP 7b
 *
 * Cron 10min che:
 *   1. Lista connessioni due (RPC email_oauth_list_due_for_poll)
 *   2. Per ogni connection: refresh access_token se necessario
 *   3. Fetcha email NUOVE da Gmail/Outlook (since last_synced_at)
 *   4. Per ogni email: salva in email_inbox con owner personale e account provider
 *   5. Marca sync result via RPC email_oauth_mark_sync
 *
 * Auth: x-cron-secret (env PROACTIVE_CRON_SECRET) o service_role.
 */

import { credenzialiGmail } from "../_shared/gmailOAuthCredentials.ts";
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";

// IMAP support (Sprint E4 — provider non-OAuth)
// 2026-06-15: il parser in _shared ora decodifica Content-Transfer-Encoding
// (base64/quoted-printable) + charset → corpi email leggibili (accenti, HTML).
// Questo import forza il redeploy della funzione per includere il parser aggiornato.
import { imapScaricaNuovi, type ImapMessage } from "../_shared/imapSmtpClient.ts";
import { getMsOAuthCredentials } from "../_shared/msOAuth.ts";

import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
import { emettiEmailRicevuta } from "../_shared/emailRicevutaEvento.ts";
// Tetti per giro (caselle, messaggi, allegati, tempo): tenere ogni giro piccolo
// e certo di finire, così `last_synced_at` avanza e il lavoro resta leggero.
import { LIMITI_POLL, fermaIlGiro, prossimoStalloImap, devoSaltareMessaggio } from "./limiti.ts";
import { pollWindow,saveEmailPage,validOutlookNextLink,decodeMailBase64,mergeStoredFiles,type PollWindow } from "./progresso.ts";
interface ConnectionDue {
  id: string;
  provider: "gmail" | "outlook" | "imap";
  email_address: string;
  company_id?: string | null;
  user_id?: string | null;
  last_synced_at?: string | null;
  sync_from_date?: string | null;
  provider_metadata?: Record<string,unknown> | null;
}

interface DecryptedTokens {
  access_token: string;
  refresh_token: string | null;
  expires_at: string;
  provider: string;
  email_address: string;
  company_id: string;
  user_id?: string | null;
  scopes: string[];
  provider_metadata: Record<string, unknown>;
}

interface NormalizedEmail {
  message_id: string;
  provider_message_id: string | null;
  provider_thread_id: string | null;
  in_reply_to: string | null;
  references_ids: string[];
  from_email: string;
  from_name: string | null;
  to_email: string;
  subject: string;
  text: string;
  html: string | null;
  received_at: string;
  is_read?: boolean;
  attachments?: Array<{ filename: string; mime?: string | null; size?: number | null; storage_path?: string | null }>;
  /**
   * MP-EMAIL-AI-01: header email rilevanti per L1 deterministico.
   * Manteniamo solo i header utili (max 12 chiavi), case-insensitive lowercase.
   */
  headers?: Record<string, string>;
}

/**
 * MP-EMAIL-AI-01: Lista header email salvati in email_inbox.headers JSONB.
 * Necessari per L1 deterministico (rule c): List-Unsubscribe → newsletter,
 * Precedence: bulk → newsletter, Auto-Submitted → notifica, etc.
 */
const L1_RELEVANT_HEADERS = [
  "list-unsubscribe",
  "list-unsubscribe-post",
  "list-id",
  "list-post",
  "list-archive",
  "precedence",
  "auto-submitted",
  "x-auto-response-suppress",
  "return-path",
  "x-mailer",
  "x-spam-status",
  "x-spam-score",
  "x-priority",
  "importance",
  "authentication-results",
  "feedback-id",
];

/**
 * Estrae i header rilevanti per L1 da un array di {name, value} (Gmail format).
 * Limita a 16 chiavi per evitare bloat su email_inbox.
 */
function extractL1Headers(
  headers: Array<{ name: string; value: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of headers) {
    const k = (h.name || "").toLowerCase().trim();
    if (L1_RELEVANT_HEADERS.includes(k) && h.value && !out[k]) {
      // Tronca valori molto lunghi (List-Unsubscribe può avere multi URL)
      out[k] = String(h.value).slice(0, 500);
    }
  }
  return out;
}

interface StoredEmailResult {
  stored: boolean;
  id: string | null;
  needsTriage: boolean;
}

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const GRAPH_API = "https://graph.microsoft.com/v1.0/me";
const TOKEN_URL_GMAIL = "https://oauth2.googleapis.com/token";
const TOKEN_URL_OUTLOOK = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

function decodeBase64Url(data: string): string {
  return new TextDecoder().decode(decodeMailBase64(data,true));
}

// ════════════════════════════════════════════════════════════════════════════
// MP-EMAIL F2 — Allegati documentali (fatture/DDT) → storage per estrazione AI
// Additivo + guardato: se qualcosa fallisce, l'email viene salvata comunque
// (attachments = []), senza mai rompere l'ingestione. Cap per email + per run
// per non sforare i timeout Edge sul poller di produzione. Solo doc (pdf/xml/p7m).
// ════════════════════════════════════════════════════════════════════════════
const ATTACH_BUCKET = "email-attachments"; // stesso bucket letto da email-ai-estrai-allegato
const MAX_ATT_BYTES = 15 * 1024 * 1024; // 15MB per allegato
const MAX_ATT_PER_EMAIL = 5;
const MAX_ATT_PER_RUN = LIMITI_POLL.allegatiPerGiro; // bound globale per giro (CPU/tempo del worker)

interface GmailAttMeta { filename: string; mime: string; size: number; attachmentId: string }

function isDocAttachment(filename: string, mime: string): boolean {
  const f = (filename || "").toLowerCase();
  const m = (mime || "").toLowerCase();
  return /\.(pdf|xml|p7m)$/.test(f) || m.includes("pdf") || m.includes("xml") || m.includes("pkcs7");
}

function decodeBase64UrlToBytes(data: string): Uint8Array {
  return decodeMailBase64(data,true);
}

function sanitizeFilename(name: string): string {
  return (name || "allegato").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "allegato";
}

/**
 * L'ID di un messaggio IMAP è del tipo <abc@server>: Storage rifiuta quei caratteri
 * e l'allegato spariva in silenzio, comprese le fatture che arrivano per email.
 */
function percorsoAllegato(companyId: string, messageId: string, filename: string, byte: number): string {
  // Senza l'ora: lo stesso messaggio riletto a ogni giro creava un file nuovo ogni volta.
  return `${companyId}/${messageId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 150)}/${byte}-${sanitizeFilename(filename)}`;
}

let _attachBucketEnsured = false;
async function ensureAttachBucket(supa: SupabaseClient): Promise<void> {
  if (_attachBucketEnsured) return;
  _attachBucketEnsured = true;
  try {
    // Si crea solo se manca: crearlo a ogni giro riempiva il log di buckets_pkey duplicati.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supa as any).storage.getBucket(ATTACH_BUCKET);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!data) await (supa as any).storage.createBucket(ATTACH_BUCKET, { public: false });
  } catch { /* esiste già → no-op */ }
}

/** Raccoglie ricorsivamente i metadati degli allegati documentali da parti Gmail. */
function collectGmailAttachments(parts: unknown[], out: GmailAttMeta[]): void {
  for (const p of parts as Array<{ mimeType?: string; filename?: string; body?: { attachmentId?: string; size?: number }; parts?: unknown[] }>) {
    const filename = p.filename ?? "";
    const attachmentId = p.body?.attachmentId;
    if (filename && attachmentId && isDocAttachment(filename, p.mimeType ?? "")) {
      if (out.length < MAX_ATT_PER_EMAIL) {
        out.push({ filename, mime: p.mimeType ?? "application/octet-stream", size: p.body?.size ?? 0, attachmentId });
      }
    }
    if (p.parts) collectGmailAttachments(p.parts, out);
  }
}

/**
 * Scarica + carica nel bucket gli allegati doc di un messaggio Gmail.
 * Ritorna lo shape atteso da estrai-allegato: {filename, mime, size, storage_path}.
 * Tutto guardato: errori → allegato saltato (mai eccezione propagata).
 */
async function materializeGmailAttachments(
  supa: SupabaseClient,
  accessToken: string,
  companyId: string,
  providerMessageId: string,
  metas: GmailAttMeta[],
  runCounter: { n: number },
): Promise<Array<{ filename: string; mime: string; size: number; storage_path: string }>> {
  const out: Array<{ filename: string; mime: string; size: number; storage_path: string }> = [];
  for (const meta of metas) {
    if (runCounter.n >= MAX_ATT_PER_RUN) break;
    if (meta.size && meta.size > MAX_ATT_BYTES) continue;
    // Reserve before awaiting: parallel message fetches share this counter.
    runCounter.n++;
    let saved=false;
    try {
      const res = await fetch(`${GMAIL_API}/messages/${providerMessageId}/attachments/${meta.attachmentId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) continue;
      const j = await res.json() as { data?: string; size?: number };
      if (!j.data) continue;
      const bytes = decodeBase64UrlToBytes(j.data);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_ATT_BYTES) continue;
      await ensureAttachBucket(supa);
      const path = percorsoAllegato(companyId, providerMessageId, meta.filename, bytes.byteLength);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const up = await (supa as any).storage.from(ATTACH_BUCKET).upload(path, bytes, {
        contentType: meta.mime || "application/octet-stream", upsert: true,
      });
      if (up.error) continue;
      out.push({ filename: meta.filename, mime: meta.mime, size: bytes.byteLength, storage_path: path });
      saved=true;
    } catch (e) {
      console.warn("[email-poll] attachment materialize failed:", e instanceof Error ? e.message : e);
    } finally {
      if(!saved)runCounter.n--;
    }
  }
  return out;
}

/**
 * materializeImapAttachments — come la variante Gmail, ma i byte sono GIÀ nel
 * messaggio IMAP (base64): decodifica + upload nel bucket. Filtra ai soli
 * allegati documentali (pdf/xml/p7m), rispetta cap per-run e per-file.
 */
async function materializeImapAttachments(
  supa: SupabaseClient,
  companyId: string,
  providerMessageId: string,
  atts: Array<{ filename: string; mime: string; contentBase64: string }>,
  runCounter: { n: number },
): Promise<Array<{ filename: string; mime: string; size: number; storage_path: string }>> {
  const out: Array<{ filename: string; mime: string; size: number; storage_path: string }> = [];
  for (const a of atts) {
    if (runCounter.n >= MAX_ATT_PER_RUN) break;
    if (!isDocAttachment(a.filename, a.mime)) continue;
    try {
      const bytes = decodeMailBase64(a.contentBase64);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_ATT_BYTES) continue;
      await ensureAttachBucket(supa);
      const path = percorsoAllegato(companyId, providerMessageId, a.filename, bytes.byteLength);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const up = await (supa as any).storage.from(ATTACH_BUCKET).upload(path, bytes, {
        contentType: a.mime || "application/octet-stream", upsert: true,
      });
      if (up.error) {
        console.warn("[email-poll] allegato IMAP non salvato:", a.filename, up.error.message);
        continue;
      }
      out.push({ filename: a.filename, mime: a.mime, size: bytes.byteLength, storage_path: path });
      runCounter.n++;
    } catch (e) {
      console.warn("[email-poll] imap attachment materialize failed:", e instanceof Error ? e.message : e);
    }
  }
  return out;
}

function parseReferences(raw: string): string[] {
  return raw
    .split(/\s+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0)
    .slice(-20);
}

function computeSinceTimestamp(conn: ConnectionDue): number {
  const syncFrom = conn.sync_from_date ? new Date(conn.sync_from_date).getTime() : Date.now();
  if (!conn.last_synced_at) return Number.isFinite(syncFrom) ? syncFrom : Date.now();
  const last = new Date(conn.last_synced_at).getTime();
  if (!Number.isFinite(last)) return Number.isFinite(syncFrom) ? syncFrom : Date.now();
  return Math.max(syncFrom, last - 30 * 60 * 1000);
}

// ════════════════════════════════════════════════════════════════════════════
// TOKEN REFRESH
// ════════════════════════════════════════════════════════════════════════════

async function refreshTokenIfNeeded(
  supa: SupabaseClient,
  conn: DecryptedTokens,
  connectionId: string,
  userId: string | null,
): Promise<string> {
  // Se access_token ancora valido per >5min, riusa
  const expiresAt = new Date(conn.expires_at).getTime();
  if (expiresAt > Date.now() + 5 * 60 * 1000) {
    return conn.access_token;
  }
  if (!conn.refresh_token) {
    throw new Error("refresh_token_missing");
  }

  const tokenUrl = conn.provider === "gmail" ? TOKEN_URL_GMAIL : TOKEN_URL_OUTLOOK;
  const { clientId, clientSecret } = conn.provider === "gmail"
    ? { clientId: credenzialiGmail().clientId, clientSecret: credenzialiGmail().clientSecret }
    : await getMsOAuthCredentials();
  if (!clientId || !clientSecret) throw new Error(`${conn.provider}_oauth_not_configured`);

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn.refresh_token,
      grant_type: "refresh_token",
    }).toString(),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`token_refresh_failed: ${res.status} ${err.substring(0, 100)}`);
  }
  const json = await res.json() as { access_token: string; expires_in: number; refresh_token?: string };
  // Salva nuovo access (e refresh se ritornato)
  const newExpiresAt = new Date(Date.now() + json.expires_in * 1000).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supa as any).rpc("email_oauth_upsert_connection", {
    p_company_id: conn.company_id,
    p_user_id: userId,
    p_provider: conn.provider,
    p_email_address: conn.email_address,
    p_access_token: json.access_token,
    p_refresh_token: json.refresh_token ?? null, // null = preserva esistente lato RPC
    p_expires_at: newExpiresAt,
    p_scopes: conn.scopes,
  });
  return json.access_token;
}

// ════════════════════════════════════════════════════════════════════════════
// GMAIL POLL
// ════════════════════════════════════════════════════════════════════════════

async function pollGmail(
  accessToken: string,
  emailAddress: string,
  sinceTimestamp: number,
  /**
   * One bounded provider page. Its cursor is saved only after all writes;
   * first sync and retries use the same persisted time window.
   */
  hardCap = 20,
  /**
   * 2026-05-27 (richiesta utente "sincronizza anche le email inviate"):
   * folder = "inbox" → in:inbox (default, retrocompat)
   * folder = "sent"  → in:sent (cartella inviate Gmail)
   * Permette di sincronizzare entrambe le folder con 2 chiamate separate
   * mantenendo `mailbox_folder` corretto nel DB per il filtro UI.
   */
  folder: "inbox" | "sent" = "inbox",
  /** MP-EMAIL F2: se presente, scarica gli allegati documentali nel bucket. */
  attCtx?: { supa: SupabaseClient; companyId: string; runCounter: { n: number } },
  window?: PollWindow,
): Promise<{emails:NormalizedEmail[];nextToken:string|null}> {
  // Gmail query: recenti, non in spam/trash
  // Pagination continues next run; never discard the tail of a capped query.
  const qSince = Math.floor(sinceTimestamp / 1000); // Unix seconds
  // 2026-05-27: query dinamica per folder. `in:sent` cattura anche le email
  // inviate dall'utente da web/mobile Gmail (non solo quelle via EiC).
  const qParam = encodeURIComponent(`in:${folder} after:${qSince}${window?` before:${Math.ceil(window.untilMs/1000)}`:""}`);

  // 1) One page of the stable window, not an entire mailbox in one invocation.
  const messageIds: string[] = [];
  const pageToken=folder==="inbox"?window?.inboxToken:window?.sentToken;
    const url = `${GMAIL_API}/messages?q=${qParam}&maxResults=${hardCap}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const listRes = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` },signal:AbortSignal.timeout(15_000) });
    if (!listRes.ok) throw new Error(`gmail_list_${listRes.status}`);
    const listJson = await listRes.json() as { messages?: Array<{ id: string }>; nextPageToken?: string };
    if(listJson.messages&&(!Array.isArray(listJson.messages)||listJson.messages.length>hardCap))throw new Error("gmail_invalid_page");
    if (listJson.messages?.length) {
      for (const m of listJson.messages) {
        if(typeof m.id!=="string"||!m.id)throw new Error("gmail_message_without_id");
        messageIds.push(m.id);
        if (messageIds.length >= hardCap) break;
      }
    }
  const nextToken=listJson.nextPageToken??null;
  if(nextToken!==null&&(typeof nextToken!=="string"||!nextToken||nextToken===pageToken))throw new Error("gmail_invalid_pagination");

  if (messageIds.length === 0) return {emails:[],nextToken};

  // Five concurrent detail requests keep memory/CPU and provider quotas bounded.
  const BATCH_SIZE = 5;
  const fetchOne = async (messageId: string): Promise<NormalizedEmail | null> => {
    const msgRes = await fetch(`${GMAIL_API}/messages/${messageId}?format=full`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal:AbortSignal.timeout(15_000),
    });
    if(msgRes.status===404)return null; // Deleted since listing: safe to advance.
    if (!msgRes.ok) throw new Error(`gmail_message_${msgRes.status}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const msg = await msgRes.json() as any;
    const headers = (msg.payload?.headers ?? []) as Array<{ name: string; value: string }>;
    const getHeader = (name: string) => headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
    const fromRaw = getHeader("From");
    const fromMatch = /^(?:"?([^"<]+?)"?\s*)?<?([^\s<>]+@[^\s<>]+)>?$/.exec(fromRaw);
    const fromEmail = fromMatch?.[2] ?? fromRaw;
    const fromName = fromMatch?.[1]?.trim() ?? null;
    let text = "";
    let html: string | null = null;
    const findBody = (parts: unknown[]): { text: string; html: string | null } => {
      let foundText = "";
      let foundHtml: string | null = null;
      for (const p of parts as Array<{ mimeType: string; body?: { data?: string }; parts?: unknown[] }>) {
        if (p.mimeType === "text/plain" && p.body?.data && !foundText) {
          foundText = decodeBase64Url(p.body.data);
        }
        if (p.mimeType === "text/html" && p.body?.data && !foundHtml) {
          foundHtml = decodeBase64Url(p.body.data);
        }
        if (p.parts) {
          const sub = findBody(p.parts);
          if (sub.text && !foundText) foundText = sub.text;
          if (sub.html && !foundHtml) foundHtml = sub.html;
        }
      }
      return { text: foundText, html: foundHtml };
    };
    if (msg.payload?.parts) {
      const body = findBody(msg.payload.parts);
      text = body.text;
      html = body.html;
    } else if (msg.payload?.body?.data) {
      const decoded = decodeBase64Url(msg.payload.body.data);
      if (msg.payload?.mimeType === "text/html") html = decoded;
      else text = decoded;
    }
    if (!text) text = msg.snippet ?? "";
    // MP-EMAIL F2: allegati documentali (pdf/xml/p7m) → storage. Tutto guardato:
    // un errore qui NON deve impedire il salvataggio dell'email.
    let attachments: NormalizedEmail["attachments"] = [];
    if (attCtx && msg.payload?.parts) {
      try {
        const metas: GmailAttMeta[] = [];
        collectGmailAttachments(msg.payload.parts, metas);
        if (metas.length > 0) {
          attachments = await materializeGmailAttachments(
            attCtx.supa, accessToken, attCtx.companyId, msg.id, metas, attCtx.runCounter,
          );
        }
      } catch (e) {
        console.warn("[email-poll] gmail attachments skipped:", e instanceof Error ? e.message : e);
      }
    }
    return {
      message_id: getHeader("Message-ID") || msg.id,
      provider_message_id: msg.id ?? null,
      provider_thread_id: msg.threadId ?? null,
      in_reply_to: getHeader("In-Reply-To") || null,
      references_ids: parseReferences(getHeader("References")),
      from_email: fromEmail,
      from_name: fromName,
      to_email: emailAddress,
      subject: getHeader("Subject"),
      text: text.substring(0, 8000),
      html,
      received_at: msg.internalDate ? new Date(Number(msg.internalDate)).toISOString() : new Date().toISOString(),
      is_read: Array.isArray(msg.labelIds) ? !msg.labelIds.includes("UNREAD") : false,
      // MP-EMAIL-AI-01: header rilevanti L1 deterministico
      headers: extractL1Headers(headers),
      attachments,
    };
  };

  const emails: NormalizedEmail[] = [];
  for (let i = 0; i < messageIds.length; i += BATCH_SIZE) {
    const slice = messageIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(slice.map(fetchOne));
    for (const r of results) {
      if (r) emails.push(r);
    }
  }
  return {emails,nextToken};
}

/**
 * Riconciliazione stato letto/non-letto Gmail → EiC, ANCHE per email vecchie
 * (fuori dalla finestra di re-fetch dei corpi). Risolve: "leggo un'email da un
 * altro strumento → dovrei vederla letta anche qui".
 *
 * Direzione conservativa (solo mark-as-read): se un'email è non-letta nel DB ma
 * NON è più tra le non-lette di Gmail (l'utente l'ha aperta altrove) → la
 * segniamo letta. Non tocchiamo quelle già lette in EiC.
 *
 * SICUREZZA (un bug qui potrebbe segnare letto in massa → guardie forti):
 *  - procede SOLO se la list Gmail va a buon fine (HTTP ok), altrimenti no-op;
 *  - richiede paginazione COMPLETA del set non-letto entro il tetto di pagine
 *    (LIMITI_POLL.reconcilePagine): se eccede, abort senza update, per non agire
 *    su un set parziale (falsi "letti");
 *  - candidati limitati alle non-lette recenti (ultimi 60 giorni).
 * Una risposta vuota MA valida (zero non-lette su Gmail) è legittima: l'utente
 * ha letto tutto altrove → allineiamo.
 *
 * Ritorna il numero di email segnate come lette.
 */
async function reconcileGmailReadState(
  supa: SupabaseClient,
  accessToken: string,
  connectionId: string,
): Promise<number> {
  // 1) ID delle email NON LETTE in inbox su Gmail (chiamata leggera: solo ID).
  const unreadIds = new Set<string>();
  let pageToken: string | null = null;
  let pages = 0;
  do {
    const url = `${GMAIL_API}/messages?q=${encodeURIComponent("in:inbox is:unread")}&maxResults=500${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return 0; // fallimento → no-op (mai update con set parziale)
    const data = (await res.json()) as { messages?: Array<{ id: string }>; nextPageToken?: string };
    for (const m of data.messages ?? []) unreadIds.add(m.id);
    pageToken = data.nextPageToken ?? null;
    // Oltre il tetto di pagine con altre ancora da leggere: set incompleto, si
    // lascia stare (nessun update su un set parziale). È un allineamento
    // best-effort e tenerlo corto lascia CPU al lavoro principale del giro.
    if (++pages >= LIMITI_POLL.reconcilePagine && pageToken) return 0;
  } while (pageToken);

  // 2) Candidati: nostre email non-lette recenti (60 gg) in inbox.
  const cutoffIso = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: localUnread, error } = await (supa as any)
    .from("email_inbox")
    .select("id, provider_message_id")
    .eq("oauth_connection_id", connectionId)
    .eq("is_read", false)
    .eq("mailbox_folder", "inbox")
    .gte("received_at", cutoffIso)
    .limit(LIMITI_POLL.reconcileCandidati);
  if (error || !Array.isArray(localUnread) || localUnread.length === 0) return 0;

  // 3) Da segnare letti: locali-non-letti il cui ID Gmail NON è più tra i non-letti.
  const toMark = (localUnread as Array<{ id: string; provider_message_id: string | null }>)
    .filter((e) => e.provider_message_id && !unreadIds.has(e.provider_message_id))
    .map((e) => e.id);
  if (toMark.length === 0) return 0;

  // Update a batch (evita IN list gigante).
  let marked = 0;
  for (let i = 0; i < toMark.length; i += 200) {
    const slice = toMark.slice(i, i + 200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: updErr } = await (supa as any)
      .from("email_inbox")
      .update({ is_read: true })
      .in("id", slice);
    if (updErr) break;
    marked += slice.length;
  }
  return marked;
}

// ════════════════════════════════════════════════════════════════════════════
// OUTLOOK POLL
// ════════════════════════════════════════════════════════════════════════════

async function pollOutlook(
  accessToken: string,
  emailAddress: string,
  sinceTimestamp: number,
  hardCap = 20,
  window?: PollWindow,
): Promise<{emails:NormalizedEmail[];nextToken:string|null}> {
  // 2026-05-26: paginazione via @odata.nextLink, $top=100 per pagina.
  const sinceIso = new Date(sinceTimestamp).toISOString();
  const params = new URLSearchParams({
    "$filter": `receivedDateTime gt ${sinceIso}${window?` and receivedDateTime lt ${new Date(window.untilMs).toISOString()}`:""}`,
    "$orderby": "receivedDateTime desc",
    "$top": String(hardCap),
    "$select": "id,conversationId,subject,from,toRecipients,ccRecipients,bccRecipients,body,bodyPreview,receivedDateTime,internetMessageId,internetMessageHeaders,isRead,hasAttachments",
  });

  // One page; @odata.nextLink is checkpointed after successful storage.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allMessages: any[] = [];
  // `/me/messages` pesca da TUTTE le cartelle: la posta inviata e quella nel
  // cestino sarebbero finite fra le ricevute. La casella in arrivo è
  // `mailFolders/inbox`, come per Gmail si guarda INBOX.
  const nextUrl=window?.inboxToken??`${GRAPH_API}/mailFolders/inbox/messages?${params.toString()}`;
  if(!validOutlookNextLink(nextUrl))throw new Error("outlook_invalid_pagination_url");
    const res: Response = await fetch(nextUrl, { headers: { Authorization: `Bearer ${accessToken}` },signal:AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`outlook_list_${res.status}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = await res.json() as { value?: any[]; "@odata.nextLink"?: string };
    if(json.value&&(!Array.isArray(json.value)||json.value.length>hardCap))throw new Error("outlook_invalid_page");
    if (json.value?.length) {
      for (const v of json.value) {
        allMessages.push(v);
        if (allMessages.length >= hardCap) break;
      }
    }
  const nextToken=json["@odata.nextLink"]??null;
  if(nextToken!==null&&(!validOutlookNextLink(nextToken)||nextToken===nextUrl))throw new Error("outlook_invalid_pagination");

  if (allMessages.length === 0) return {emails:[],nextToken};

  const emails: NormalizedEmail[] = [];
  for (const m of allMessages) {
    emails.push({
      message_id: m.internetMessageId ?? m.id,
      provider_message_id: m.id ?? null,
      provider_thread_id: m.conversationId ?? null,
      in_reply_to: (m.internetMessageHeaders??[]).find((h:{name?:string})=>h.name?.toLowerCase()==='in-reply-to')?.value??null,
      references_ids: parseReferences((m.internetMessageHeaders??[]).find((h:{name?:string})=>h.name?.toLowerCase()==='references')?.value??''),
      from_email: m.from?.emailAddress?.address ?? "",
      from_name: m.from?.emailAddress?.name ?? null,
      to_email: emailAddress,
      subject: m.subject ?? "",
      text: (m.body?.contentType?.toLowerCase() === "text" ? m.body.content ?? m.bodyPreview ?? "" : m.bodyPreview ?? "").substring(0, 8000),
      html: m.body?.contentType === "html" || m.body?.contentType === "HTML" ? m.body?.content ?? null : null,
      received_at: m.receivedDateTime ?? new Date().toISOString(),
      is_read: !!m.isRead,
    });
  }
  return {emails,nextToken};
}

// ════════════════════════════════════════════════════════════════════════════
// STORAGE + THREADING
// ════════════════════════════════════════════════════════════════════════════

async function storePersonalEmail(
  supa: SupabaseClient,
  conn: Required<Pick<ConnectionDue, "id" | "company_id" | "user_id" | "email_address">> & Pick<ConnectionDue, "provider">,
  email: NormalizedEmail,
  /** 2026-05-27: folder dest (inbox/sent). Setta mailbox_folder nel DB. */
  folder: "inbox" | "sent" = "inbox",
): Promise<StoredEmailResult> {
  if (!conn.user_id || !conn.company_id) {
    throw new Error("connection_missing_owner");
  }

  // 2026-05-26 (audit fix P0-1, P0-2):
  // BUG: il payload precedente forzava is_archived=false, is_trashed=false e
  // is_read=email.is_read su OGNI UPDATE → email archiviate/cestinate
  // dall'utente "ritornavano in inbox" al prossimo sync e l'is_read locale
  // veniva sovrascritto.
  // FIX: leggere lo stato locale e su UPDATE preservare i flag utente.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const existing = await (supa as any)
    .from("email_inbox")
    .select("id, ai_category, status, is_read, is_archived, is_trashed, is_starred, attachments, oauth_connection_id")
    .eq("company_id", conn.company_id)
    .eq("user_id", conn.user_id)
    .eq("message_id", email.message_id)
    .maybeSingle();
  if (existing.error) throw existing.error;

  // Base payload — solo metadata provider-side (mai locale).
  const basePayload = {
    company_id: conn.company_id,
    user_id: conn.user_id,
    oauth_connection_id: conn.id,
    message_id: email.message_id,
    provider_message_id: email.provider_message_id,
    provider_thread_id: email.provider_thread_id,
    in_reply_to: email.in_reply_to,
    references_ids: email.references_ids,
    // 2026-05-27: folder dinamico (inbox/sent). Per UPDATE non viene cambiato
    // (preserva folder già assegnato all'email — il provider Sent può anche
    // contenere risposte da Inbox).
    mailbox_folder: folder,
    from_email: email.from_email || "(sconosciuto)",
    from_name: email.from_name,
    to_email: email.to_email || conn.email_address,
    cc_emails: [],
    bcc_emails: [],
    subject: email.subject || "(senza oggetto)",
    received_at: email.received_at,
    raw_text: email.text,
    raw_html: email.html,
    attachments: email.attachments ?? [],
    // MP-EMAIL-AI-01: header email rilevanti per L1 deterministico (popolato solo da Gmail per ora)
    headers: email.headers ?? null,
  };

  if (existing.data?.id) {
    // UPDATE: aggiorna SOLO i campi provider, preserva i flag utente (is_archived,
    // is_trashed, is_starred). Per is_read scegliamo la posizione conservativa:
    // se l'utente ha già letto in EiC (is_read=true locale) → resta true anche
    // se Gmail lo torna a unread; viceversa se Gmail dice read e locale dice
    // unread, aggiorniamo (l'utente ha letto su mobile).
    const preserveIsRead = existing.data.is_read === true ? true : !!email.is_read;
    // 2026-05-27: rimuovo mailbox_folder dall'UPDATE per non spostare email
    // tra folder. Se Gmail rietichetta una email da Sent a Inbox (es. risposta
    // automatica) preserviamo la classificazione già fatta nel DB EiC.
    const { mailbox_folder: _ignoreFolder, attachments: incoming, ...basePayloadNoFolder } = basePayload;
    void _ignoreFolder;
    const updatePayload = {
      ...basePayloadNoFolder,
      ...(incoming.length && existing.data.oauth_connection_id === conn.id
        ? {attachments:mergeStoredFiles(existing.data.attachments,incoming)} : {}),
      is_read: preserveIsRead,
      // is_archived / is_trashed / is_starred / mailbox_folder: NON tocchiamo,
      // il valore locale viene preservato perché non li includiamo nel payload.
    };
    const { error } = await supa
      .from("email_inbox")
      .update(updatePayload)
      .eq("id", existing.data.id);
    if (error) throw error;
    const needsTriage =
      !existing.data.ai_category ||
      existing.data.ai_category === "pending" ||
      existing.data.status === "new";
    return { stored: false, id: existing.data.id, needsTriage };
  }

  // INSERT: nuova email — flag inizializzati dal provider o default.
  const insertPayload = {
    ...basePayload,
    is_read: !!email.is_read,
    is_archived: false,
    is_trashed: false,
    status: "new",
    ai_category: "pending",
    ai_priority: "nessuna",
  };

  const { data: inserted, error } = await supa
    .from("email_inbox")
    .insert(insertPayload)
    .select("id")
    .maybeSingle();
  if (error) {
    // Compatibilità con il vecchio indice UNIQUE(company_id, message_id):
    // se esiste già una riga legacy senza user_id, la rivendichiamo per l'owner.
    if (String(error.message ?? "").includes("duplicate")) {
      const { data: recovered, error: updateErr } = await supa
        .from("email_inbox")
        .update(insertPayload)
        .eq("company_id", conn.company_id)
        .eq("message_id", email.message_id)
        .is("user_id", null)
        .select("id")
        .maybeSingle();
      if (updateErr) throw updateErr;
      return { stored: true, id: recovered?.id ?? null, needsTriage: true };
    }
    throw error;
  }
  // Se a scrivere è un contatto del CRM, le automazioni possono reagire
  // («Email ricevuta da un contatto»): solo posta in arrivo e recente, vedi
  // _shared/emailRicevutaEvento.ts. Non lancia mai.
  await emettiEmailRicevuta(supa, {
    companyId: conn.company_id,
    fromEmail: email.from_email,
    subject: email.subject,
    testo: email.text,
    html: email.html,
    ricevutaIl: email.received_at,
    cartella: folder,
    casella: conn.email_address,
    emailInboxId: inserted?.id ?? null,
  });
  return { stored: true, id: inserted?.id ?? null, needsTriage: true };
}

function queueTriagePending(companyId: string, limit: number): void {
  const cronSecret = Deno.env.get("PROACTIVE_CRON_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!cronSecret || !supabaseUrl) return;

  const task = fetch(`${supabaseUrl}/functions/v1/email-triage-ai`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-cron-secret": cronSecret,
    },
    body: JSON.stringify({
      mode: "triage_pending",
      company_id: companyId,
      limit: Math.max(1, Math.min(limit, 25)),
    }),
  }).catch((e) => {
    console.warn("[email-poll] triage queue failed:", e);
  });

  const runtime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(task);
}

/**
 * MP-EMAIL-AI-01: triggera la cascata L1 deterministica (costo ZERO)
 * subito dopo il poll. Le email che L1 risolve vengono classificate
 * senza alcuna chiamata AI (regole + cache mittenti).
 *
 * Le rimanenti (L1 miss) restano con categoria=NULL e verranno raccolte
 * dal cron L3 Haiku batch più tardi (ogni 1-2h).
 *
 * Fire-and-forget: errori vengono loggati ma non bloccano il poll.
 */
function queueL1Cascade(companyId: string, limit: number, allowTriage:boolean): void {
  const cronSecret = Deno.env.get("PROACTIVE_CRON_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!cronSecret || !supabaseUrl) return;

  const task = fetch(`${supabaseUrl}/functions/v1/email-ai-l1-classify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-cron-secret": cronSecret,
    },
    body: JSON.stringify({
      mode: "backfill",
      company_id: companyId,
      limit: Math.max(1, Math.min(limit, 100)),
    }),
  }).then(response=>{if(response.ok && allowTriage) queueTriagePending(companyId,limit);}).catch((e) => {
    console.warn("[email-poll] L1 cascade queue failed:", e);
  });

  const runtime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(task);
}

async function resolveThreadsForUser(userId: string, batchSize: number): Promise<void> {
  const url = `${Deno.env.get("SUPABASE_URL")!}/functions/v1/email-thread-resolver`;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ user_id: userId, batch_size: Math.max(20, Math.min(batchSize, 500)) }),
    });
  } catch (e) {
    console.warn("[email-poll] thread resolver failed:", e);
  }
}

// ════════════════════════════════════════════════════════════════════════════
// MAIN
// ════════════════════════════════════════════════════════════════════════════

// A pg_net (i cron) si risponde entro pochi secondi: vedi _shared/rispostaRapidaCron.ts.
/**
 * Recupero una tantum degli allegati IMAP mai salvati: Storage rifiutava i percorsi
 * con <abc@server> e le email entravano senza allegati. A ogni chiamata, una casella
 * e pochi messaggi, dai più recenti; il punto a cui si è arrivati sta in
 * email_recupero_allegati. Tocca solo righe senza allegati.
 */
const RECUPERO_PER_GIRO = 6;
// deno-lint-ignore no-explicit-any
async function recuperaAllegatiImap(supa: any): Promise<Record<string, unknown>> {
  const { data: stato, error: statoErr } = await supa.from("email_recupero_allegati")
    .select("connection_id, cursore, trovati, tentativi").is("finito_at", null).order("connection_id").limit(1).maybeSingle();
  if (statoErr) throw statoErr;
  if (!stato) return { finito: true };
  const aggiorna = (campi: Record<string, unknown>) =>
    supa.from("email_recupero_allegati").update({ ...campi, aggiornato_at: new Date().toISOString() }).eq("connection_id", stato.connection_id);

  const { data: conn } = await supa.from("email_oauth_connections").select("id, company_id, email_address").eq("id", stato.connection_id).maybeSingle();
  const { data: creds } = conn ? await supa.rpc("email_imap_get_credentials", { p_connection_id: conn.id }) : { data: null };
  if (!conn?.company_id || !creds?.length) {
    await aggiorna({ finito_at: new Date().toISOString(), ultimo_errore: "casella o credenziali non trovate" });
    return { connection_id: stato.connection_id, saltata: true };
  }
  const { data: righe, error: righeErr } = await supa.from("email_inbox")
    .select("id, message_id, received_at")
    .eq("oauth_connection_id", conn.id).lt("received_at", stato.cursore).like("message_id", "<%")
    .or("attachments.is.null,attachments.eq.[]").order("received_at", { ascending: false }).limit(RECUPERO_PER_GIRO);
  if (righeErr) throw righeErr;
  if (!righe?.length) {
    await aggiorna({ finito_at: new Date().toISOString() });
    return { connection_id: conn.id, finita: true, trovati: stato.trovati };
  }
  // Un messaggio che fa morire il worker non lascia errori: il tentativo si conta prima.
  // Dopo tre giri fermi sullo stesso punto si supera il messaggio più recente del lotto.
  if (stato.tentativi >= 3) {
    await aggiorna({ cursore: righe[0].received_at, tentativi: 0, ultimo_errore: `saltato ${righe[0].id}` });
    return { connection_id: conn.id, saltato: righe[0].id };
  }
  await aggiorna({ tentativi: stato.tentativi + 1 });
  const c = creds[0];
  const messaggi: ImapMessage[] = await imapScaricaNuovi(
    { host: c.imap_host, port: c.imap_port, secure: c.imap_secure, username: c.imap_username || c.email_address, password: c.password },
    new Date(0), RECUPERO_PER_GIRO, null, true, righe.map((r: { message_id: string }) => r.message_id),
  );
  let trovati = 0;
  const contatore = { n: 0 };
  for (const m of messaggi) {
    if (!m.attachments?.length) continue;
    const allegati = await materializeImapAttachments(supa, conn.company_id, m.messageId, m.attachments, contatore);
    if (allegati.length === 0) continue;
    const { error } = await supa.from("email_inbox").update({ attachments: allegati })
      .eq("oauth_connection_id", conn.id).eq("message_id", m.messageId).or("attachments.is.null,attachments.eq.[]");
    if (error) throw error;
    trovati += allegati.length;
  }
  await aggiorna({ cursore: righe[righe.length - 1].received_at, trovati: stato.trovati + trovati, tentativi: 0, ultimo_errore: null });
  return { connection_id: conn.id, letti: messaggi.length, trovati };
}

serveConMetricheRapida("email-poll-inbox", async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const body = (await req.json().catch(() => ({}))) as { source?: string; connection_id?: string; modo?: string; mailId?: string; fileKey?: string };

  // Auth: x-cron-secret OR service_role bearer OR owner JWT for manual sync.
  const cronSecret = req.headers.get("x-cron-secret");
  const expectedSecret = Deno.env.get("PROACTIVE_CRON_SECRET");
  const authHeader = req.headers.get("Authorization") ?? "";
  const isAuthorizedCron = cronSecret && expectedSecret && cronSecret === expectedSecret;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const isServiceRole = !!serviceKey && authHeader === `Bearer ${serviceKey}`;

  const supa = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let manualUserId: string | null = null;
  if (!isAuthorizedCron && !isServiceRole && authHeader.startsWith("Bearer ")) {
    const { data: userData } = await supa.auth.getUser(authHeader.replace("Bearer ", ""));
    manualUserId = userData?.user?.id ?? null;
  }

  if (!isAuthorizedCron && !isServiceRole && !manualUserId) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401, headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  if (body.modo === "original_files") {
    const headers = { ...cors, "Cache-Control":"private, no-store", "Content-Type":"application/json" };
    if (!manualUserId || typeof body.mailId !== "string")
      return new Response("{}", {status:403, headers});
    try {
      const scoped = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
        {global:{headers:{Authorization:authHeader}}});
      const {data:mail} = await scoped.from("email_inbox")
        .select("company_id,oauth_connection_id,message_id,provider_message_id")
        .eq("id",body.mailId).eq("user_id",manualUserId).maybeSingle();
      if (!mail?.oauth_connection_id) throw Error("missing");
      const {data:conn} = await scoped.from("v_email_oauth_connections_meta")
        .select("id,provider").eq("id",mail.oauth_connection_id).eq("company_id",mail.company_id)
        .eq("user_id",manualUserId).eq("status","active").maybeSingle();
      if (!conn) throw Error("missing");
      const files = await originalFiles(supa,conn,mail,manualUserId);
      if (body.fileKey === undefined)
        return new Response(JSON.stringify({files:files.map(({key,name,size,mime})=>({key,name,size,mime}))}),{headers});
      const file = files.find(item=>item.key===body.fileKey);
      if (!file || file.size > MAX_ATT_BYTES) throw Error("missing");
      const bytes = await file.read();
      if (!bytes.length || bytes.length > MAX_ATT_BYTES || (file.size && bytes.length !== file.size)) throw Error("size");
      return new Response(new Uint8Array(bytes),{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":"attachment"}});
    } catch {
      return new Response('{"error":"original_unavailable"}',{status:422,headers});
    }
  }

  if (body.modo === "recupera_allegati") {
    const ammesso = isAuthorizedCron || isServiceRole;
    const esito = ammesso
      ? await recuperaAllegatiImap(supa).catch(async (e: unknown) => {
        const errore = e instanceof Error ? e.message : String(e);
        console.error("[email-poll] recupero allegati:", errore);
        return { errore };
      })
      : { error: "unauthorized" };
    return new Response(JSON.stringify(esito), { status: ammesso ? 200 : 401, headers: { ...cors, "Content-Type": "application/json" } });
  }

  const summary = {
    connections_checked: 0,
    emails_fetched: 0,
    emails_stored: 0,
    ai_triage_queued: 0,
    reads_reconciled: 0,
    errors: [] as Array<{ connection_id: string; error: string }>,
    // true quando il tetto di tempo del giro ferma le caselle rimaste: le
    // riprende il giro successivo (sono le più indietro nella lista).
    budget_esaurito: false,
    pending_windows: 0,
    // Messaggi di cui si sono lette solo le intestazioni (troppo grandi, o su
    // cui i giri precedenti si fermavano): in Conversazioni c'è la spiegazione.
    messaggi_non_scaricati: 0,
    duration_ms: 0,
  };
  const t0 = Date.now();

  // 1) Lista connessioni: cron usa le due, sync manuale usa solo account dell'utente.
  let due: ConnectionDue[] | null = null;
  let dueErr: { message: string } | null = null;
  if (manualUserId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await (supa as any)
      .from("email_oauth_connections")
      .select("id, provider, email_address, company_id, user_id, last_synced_at, sync_from_date")
      .eq("user_id", manualUserId)
      // Sync MANUALE = intento esplicito di recupero: include anche le caselle in
      // 'error' (>=5 errori consecutivi), altrimenti il pulsante "Aggiorna" non
      // potrebbe mai sbloccarle (deadlock). Al primo sync riuscito mark_sync
      // riporta status a 'active'. Esclusi 'revoked'/'expired' → serve riconnessione.
      .in("status", ["active", "error"])
      .eq("poll_enabled", true)
      .order("created_at", { ascending: false })
      .limit(10);
    due = res.data ?? null;
    dueErr = res.error;
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await (supa as any).rpc("email_oauth_list_due_for_poll", { p_limit: LIMITI_POLL.casellePerGiro });
    due = res.data ?? null;
    dueErr = res.error;
  }
  if (dueErr) {
    return new Response(JSON.stringify({ error: dueErr.message }), {
      status: 500, headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  for (const dueConn of (due ?? []) as ConnectionDue[]) {
    // Tetto per giro: servita almeno una casella, se il tempo è finito ci si
    // ferma e si lascia il resto al giro successivo. Così il giro finisce entro
    // il budget del worker e `mark_sync` fa avanzare il cursore di chi è stato
    // servito, invece di ripartire ogni volta da capo.
    if (fermaIlGiro(t0, Date.now(), summary.connections_checked)) {
      summary.budget_esaurito = true;
      break;
    }
    summary.connections_checked += 1;
    try {
      // Carica sempre il record completo: la RPC storica ritorna solo metadata minimi.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: connFull, error: connErr } = await (supa as any)
        .from("email_oauth_connections")
        .select("id, provider, email_address, company_id, user_id, last_synced_at, sync_from_date, provider_metadata")
        .eq("id", dueConn.id)
        .maybeSingle();
      if (connErr || !connFull) {
        throw new Error(connErr?.message ?? "connection_not_found");
      }
      const conn = connFull as ConnectionDue;
      if (!conn.user_id || !conn.company_id) {
        throw new Error("connection_without_user_or_company");
      }
      if (body.connection_id && body.connection_id !== conn.id) continue;

      const sinceTs = computeSinceTimestamp(conn);
      let emails: NormalizedEmail[] = [];
      let uidPiuAlto = 0;
      let imapPageSize=0;
      let metaImap: Record<string, unknown> = {};
      let metadata = conn.provider_metadata ?? {};
      let mailboxFetched=0;
      const checkpoint = async () => {
        const { error } = await supa.from("email_oauth_connections").update({provider_metadata:metadata})
          .eq("id",conn.id).eq("company_id",conn.company_id!).eq("user_id",conn.user_id!);
        if(error)throw error;
      };
      const connContext = {id:conn.id,company_id:conn.company_id,user_id:conn.user_id,email_address:conn.email_address,provider:conn.provider};
      const savePage = async (page:NormalizedEmail[],folder:"inbox"|"sent"="inbox") => {
        summary.emails_fetched += page.length;
        mailboxFetched+=page.length;
        let triageCandidates=0;
        try {
          await saveEmailPage(page,async(email)=>{
            const r=await storePersonalEmail(supa,connContext,email,folder);
            if(r.stored)summary.emails_stored++;
            if(r.needsTriage)triageCandidates++;
          });
        } finally {
          // A partial storage failure must not strand emails already saved.
          if(triageCandidates>0){
            const allowTriage=await mailConsent(supa,conn.company_id,true);
            queueL1Cascade(conn.company_id!,triageCandidates,allowTriage);
            if(allowTriage)summary.ai_triage_queued+=triageCandidates;
          }
        }
      };

      if (conn.provider === "imap") {
        // Branch IMAP custom (Aruba/Libero/iCloud/...)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: creds } = await (supa as any).rpc("email_imap_get_credentials", {
          p_connection_id: conn.id,
        });
        if (!creds || creds.length === 0) {
          summary.errors.push({ connection_id: conn.id, error: "imap_credentials_not_found" });
          continue;
        }
        const c = creds[0];
        // Da dove ripartire: l'UID dell'ultimo messaggio già portato dentro.
        // Senza cursore si ripescherebbe ogni volta lo stesso periodo, e
        // soprattutto si perderebbero i messaggi letti nel frattempo altrove
        // (Spark, la webmail, il telefono).
        const { data: statoImap } = await (supa as any)
          .from("email_oauth_connections")
          .select("provider_metadata")
          .eq("id", conn.id)
          .maybeSingle();
        metaImap = (statoImap?.provider_metadata as Record<string, unknown> | null) ?? {};
        metadata=metaImap;
        const oldAnchor=Number(metaImap.eic_imap_since_ms);
        const imapSince=Number.isFinite(oldAnchor)&&oldAnchor>0?oldAnchor:sinceTs;
        const ultimoUid = Number(metaImap.last_imap_uid ?? 0);
        // Il segno si scrive PRIMA di scaricare: se questo giro muore (CPU del
        // worker) non lascia errori né avanzamento, e l'unica traccia è il
        // contatore. Dopo imapTentativiPrimaDiSaltare giri morti sullo stesso
        // punto, si legge solo l'intestazione del messaggio che blocca.
        const stallo = prossimoStalloImap(metaImap.imap_stallo, Number.isFinite(ultimoUid) ? ultimoUid : 0, conn.last_synced_at ?? null);
        const saltaMessaggio = devoSaltareMessaggio(stallo);
        metadata={...metadata,eic_imap_since_ms:imapSince,imap_stallo:stallo};
        await checkpoint(); // Preserve first-sync anchor even if storing fails.
        const imapConfig={
            host: c.imap_host,
            port: c.imap_port,
            secure: c.imap_secure,
            username: c.imap_username || c.email_address,
            password: c.password,
          };
        const imapMsgs: ImapMessage[] = await imapScaricaNuovi(
          imapConfig,
          new Date(imapSince),
          saltaMessaggio ? 1 : LIMITI_POLL.imapPerGiro,
          Number.isFinite(ultimoUid) && ultimoUid > 0 ? ultimoUid : null,
          true, // anche i messaggi già letti altrove: qui è un client di posta
          undefined,
          "cursore", // Never jump over old UIDs when checkpointing a capped page.
          { soloIntestazioni: saltaMessaggio },
        );
        // Saltando un messaggio la pagina è di uno solo: la si conta piena, così
        // la finestra resta aperta e il giro dopo riparte dal cursore avanzato.
        imapPageSize=saltaMessaggio&&imapMsgs.length>0?LIMITI_POLL.imapPerGiro:imapMsgs.length;
        for (const m of imapMsgs) {
          const n = parseInt(m.uid, 10);
          if (Number.isFinite(n) && n > uidPiuAlto) uidPiuAlto = n;
        }
        const imapAttRun = { n: 0 };
        emails = [];
        // Current mail remains visible while old UIDs are backfilled. Never
        // checkpoint the high UID of this separate, small recent-head read.
        // Mentre si supera un messaggio che blocca non si legge altro: si isola.
        const recentMsgs=imapSince<Date.now()-3600_000&&!saltaMessaggio
          ? await imapScaricaNuovi(imapConfig,new Date(Date.now()-30*60_000),3,null,true)
          : [];
        const uniqueMsgs=new Map([...recentMsgs,...imapMsgs].map(m=>[m.uid,m]));
        summary.messaggi_non_scaricati += [...uniqueMsgs.values()].filter(m=>m.nonScaricato).length;
        for (const m of uniqueMsgs.values()) {
          const attachments = m.attachments && m.attachments.length
            ? await materializeImapAttachments(supa, conn.company_id!, m.messageId, m.attachments, imapAttRun)
            : [];
          const parsedDate = m.date ? new Date(m.date) : null;
          emails.push({
            message_id: m.messageId,
            from_email: m.from,
            from_name: m.fromName,
            to_email: c.email_address,
            subject: m.subject || "(senza oggetto)",
            text: m.text || "",
            html: m.html, // ora decodificato dal parser (base64/quoted-printable)
            provider_message_id: m.messageId,
            provider_thread_id: null,
            in_reply_to: m.inReplyTo,
            references_ids: m.references ?? [],
            received_at: parsedDate && !isNaN(parsedDate.getTime())
              ? parsedDate.toISOString()
              : new Date().toISOString(),
            attachments,
          });
        }
      } else {
        // Branch OAuth Gmail/Outlook
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: tokensData } = await (supa as any).rpc("email_oauth_get_decrypted_tokens", {
          p_connection_id: conn.id,
        });
        if (!tokensData || tokensData.length === 0) {
          summary.errors.push({ connection_id: conn.id, error: "tokens_not_found" });
          continue;
        }
        const tokens = tokensData[0] as DecryptedTokens;
        const accessToken = await refreshTokenIfNeeded(supa, tokens, conn.id, conn.user_id ?? null);
        const syncFrom=conn.sync_from_date?Date.parse(conn.sync_from_date):0;
        const window=pollWindow(metadata.eic_poll_window,conn.id,conn.provider,sinceTs,
          Number.isFinite(syncFrom)?syncFrom:0,Date.now());
        // Persist the window BEFORE network/decoding: mark_sync advances its
        // scheduling timestamp even on failure, but cannot erase this anchor.
        metadata={...metadata,eic_poll_window:window};
        await checkpoint();
        // First sync (mai sincronizzato) → allineamento più ampio (gmailPrimoGiro).
        // Sync incrementale (già sincronizzata una volta) → solo i messaggi nuovi
        // dopo last_synced_at, con un cap basso (gmailIncrementale) per chiudere
        // il giro entro il budget di CPU del worker: abbastanza ampio da coprire
        // i messaggi di una finestra di polling, e la finestra `since` si
        // sovrappone (last_synced_at - 30 min) così niente resta scoperto al bordo.
        const isFirstSync = !conn.last_synced_at;
        const hardCap = isFirstSync ? LIMITI_POLL.gmailPrimoGiro : LIMITI_POLL.gmailIncrementale;
        // MP-EMAIL F2: contesto allegati condiviso inbox+sent (cap globale per run).
        const attRunCounter = { n: 0 };
        const attCtx = { supa, companyId: conn.company_id!, runCounter: attRunCounter };
        // Historical backfill must not delay current incoming mail. This small
        // head read never advances the historical cursor; duplicates are safe.
        if(window.untilMs<Date.now()-60_000){
          const head={...window,sinceMs:Date.now()-30*60_000,untilMs:Date.now(),inboxToken:null};
          const recent=conn.provider==="gmail"
            ? await pollGmail(accessToken,conn.email_address,head.sinceMs,5,"inbox",attCtx,head)
            : await pollOutlook(accessToken,conn.email_address,head.sinceMs,5,head);
          await savePage(recent.emails);
        }
        if(!window.inboxDone){
          const page=conn.provider === "gmail"
            ? await pollGmail(accessToken,conn.email_address,window.sinceMs,hardCap,"inbox",attCtx,window)
            : await pollOutlook(accessToken,conn.email_address,window.sinceMs,hardCap,window);
          await savePage(page.emails);
          window.inboxToken=page.nextToken;window.inboxDone=page.nextToken===null;
          metadata={...metadata,eic_poll_window:{...window}};
          await checkpoint();
        }

        // 2026-05-27 (richiesta utente): sync parallelo SENT — email inviate
        // dall'utente (da web/mobile Gmail, NON solo via EiC) compaiono nella
        // cartella "Inviate" del portale. Cap dimezzato (500 first / 100 incr.)
        // perché tipicamente uno invia meno di quanto riceve.
        // Outlook sent sync rinviato (Microsoft Graph richiede endpoint diverso).
        if (conn.provider === "gmail") {
          if(!window.sentDone){
            const sentCap = isFirstSync ? LIMITI_POLL.gmailInviatePrimoGiro : LIMITI_POLL.gmailInviateIncrementale;
            const page=await pollGmail(accessToken,conn.email_address,window.sinceMs,sentCap,"sent",attCtx,window);
            await savePage(page.emails,"sent");
            window.sentToken=page.nextToken;window.sentDone=page.nextToken===null;
            metadata={...metadata,eic_poll_window:{...window}};
            await checkpoint();
          }

          // Riconciliazione stato letto/non-letto: allinea is_read alle email
          // aperte da altri strumenti (Gmail web/mobile), anche quelle vecchie
          // fuori dalla finestra di re-fetch. Best-effort: non blocca il sync.
          try {
            if(window.inboxDone&&window.sentDone)
            summary.reads_reconciled += await reconcileGmailReadState(supa, accessToken, conn.id);
          } catch (e) {
            console.warn(`[email-poll] read-state reconcile failed for ${conn.email_address}:`, e instanceof Error ? e.message : e);
          }
        }
        if(!window.inboxDone||!window.sentDone)summary.pending_windows++;
      }

      // IMAP advances its UID only after every fetched message was saved.
      if(conn.provider==="imap"){
        await savePage(emails);
        metadata={...metadata,eic_imap_since_ms:imapPageSize<LIMITI_POLL.imapPerGiro?null:metadata.eic_imap_since_ms};
        if(imapPageSize>=LIMITI_POLL.imapPerGiro)summary.pending_windows++;
      }
      if (mailboxFetched > 0) {
        await resolveThreadsForUser(conn.user_id, mailboxFetched + 20);
      }
      // Mark sync ok
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const marked=await (supa as any).rpc("email_oauth_mark_sync", {
        p_connection_id: conn.id,
        p_success: true,
        p_emails_fetched: mailboxFetched,
        p_error: null,
        // Merge, non sostituzione: `provider_metadata` è di tutti, non solo
        // del cursore IMAP.
        p_provider_metadata: conn.provider==="imap" ? { ...metadata,...(uidPiuAlto>0?{last_imap_uid:uidPiuAlto}:{}) } : null,
      });
      if(marked.error)throw marked.error;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      summary.errors.push({ connection_id: dueConn.id, error: msg });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supa as any).rpc("email_oauth_mark_sync", {
        p_connection_id: dueConn.id,
        p_success: false,
        p_emails_fetched: 0,
        p_error: msg,
        p_provider_metadata: null,
      });
    }
  }

  summary.duration_ms = Date.now() - t0;
  return new Response(JSON.stringify(summary, null, 2), {
    status:summary.errors.length>0?502:200,
    headers: { ...cors, "Content-Type": "application/json" },
  });
});

type OriginalFile = {
  key:string; name:string; mime:string; size:number; read:()=>Promise<Uint8Array>;
};
type GmailPart = {
  filename?:string; mimeType?:string; parts?:GmailPart[];
  body?:{attachmentId?:string;data?:string;size?:number};
};

// Credentials and file selectors come only from the verified mailbox and provider.
async function originalFiles(supa:SupabaseClient, conn:{id:string;provider:string},
  mail:{message_id:string|null;provider_message_id:string|null}, userId:string):Promise<OriginalFile[]> {
  const files:OriginalFile[] = [];
  if (conn.provider === "imap") {
    const id = mail.message_id;
    if (!id || !/^<[^<>\s]{1,512}>$/.test(id)) throw Error("id");
    const {data} = await supa.rpc("email_imap_get_credentials",{p_connection_id:conn.id});
    const c = data?.[0];
    if (!c) throw Error("credentials");
    const messages = await imapScaricaNuovi({
      host:c.imap_host,port:c.imap_port,secure:c.imap_secure,
      username:c.imap_username||c.email_address,password:c.password,
    },new Date(0),1,null,true,[id]);
    const exact = messages.filter(m=>m.messageId===id);
    if (exact.length!==1 || exact[0].nonScaricato) throw Error("missing");
    return exact[0].attachments.map((a,i)=>{
      const encoded = a.contentBase64.replace(/\s/g,"");
      return {key:JSON.stringify([i,a.filename,encoded.length]),name:a.filename,mime:a.mime,
        size:Math.floor(encoded.replace(/=+$/,"").length*3/4),read:async()=>decodeMailBase64(encoded)};
    });
  }
  const id = mail.provider_message_id;
  if (!id || !/^[\w+=/-]+$/.test(id) || !["gmail","outlook"].includes(conn.provider)) throw Error("id");
  const {data} = await supa.rpc("email_oauth_get_decrypted_tokens",{p_connection_id:conn.id});
  if (!data?.[0] || data[0].provider!==conn.provider) throw Error("credentials");
  const token = await refreshTokenIfNeeded(supa,data[0],conn.id,userId);
  const gmail = conn.provider==="gmail";
  const base = (gmail?GMAIL_API:GRAPH_API)+"/messages/"+encodeURIComponent(id);
  async function get(path:string) {
    const res = await fetch(base+path,{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(15000)});
    if (!res.ok) throw Error("provider");
    return res;
  }
  if (gmail) {
    const msg = await (await get("?format=full")).json();
    function visit(part:GmailPart) {
      const body = part.body;
      const key = body?.attachmentId;
      if (part.filename && body && (key || body.data)) {
        files.push({name:part.filename,mime:part.mimeType||"application/octet-stream",size:body.size||0,
          key:key||"inline-"+files.length,read:async()=>{
            const payload = key ? await (await get("/attachments/"+encodeURIComponent(key))).json() : body;
            return decodeMailBase64(payload.data,true);
          }});
      }
      part.parts?.forEach(visit);
    }
    visit(msg.payload);
  } else {
    let path = "/attachments?$select=id,name,contentType,size&$top=100";
    for (let page=0;path;page++) {
      if (page>=5) throw Error("limit");
      const result = await (await get(path)).json();
      for (const a of result.value) {
        if (a["@odata.type"]!=="#microsoft.graph.fileAttachment") continue;
        files.push({key:a.id,name:a.name,mime:a.contentType||"application/octet-stream",size:a.size,
          read:async()=>new Uint8Array(await (await get("/attachments/"+encodeURIComponent(a.id)+"/$value")).arrayBuffer())});
      }
      const next = result["@odata.nextLink"];
      if (next && !next.startsWith(base+"/attachments?")) throw Error("pagination");
      path = next ? next.slice(base.length) : "";
    }
  }
  return files;
}
