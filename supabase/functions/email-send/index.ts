import {assertCommercialStorageActor} from '../_shared/commercialStorage.ts';
import { assertEmailDelivery, EmailActionDenied, EmailAuthorizationUnavailable } from '../_shared/authorizationEmail.ts';
import { CommercialEmailRejected, commercialEmailDeliveryUnknown } from '../_shared/commercialEmailDelivery.ts';
import {assertCommercialEmailContext,commercialEmailCopyColumns,CommercialEmailDenied} from '../_shared/commercialEmailContext.ts';
/**
 * email-send — invio email via OAuth Gmail / Outlook
 *
 * Sprint E3.
 *
 * Body: { outbox_id: string }   (consigliato — usa la riga email_outbox)
 *   oppure
 *   { to, cc?, bcc?, subject, body_html?, body_text?,
 *     oauth_connection_id, in_reply_to_id?, thread_id? }
 *
 * Flusso outbox_id:
 *   1. Auth user JWT, verifica ownership outbox row
 *   2. Mark status=sending, attempts++
 *   3. Decrypt tokens via email_oauth_get_decrypted_tokens
 *   4. Refresh access_token se scaduto (logica identica a email-poll-inbox)
 *   5. Build RFC822 (Gmail) o Graph payload (Outlook)
 *   6. POST a provider, raccogli message_id
 *   7. Update outbox: status=sent, sent_at, provider_message_id
 *   8. Inserisce copia nella inbox locale (folder=sent) per coerenza UI
 *
 * Auth: super_admin / company_admin / company_staff con email_oauth_connection
 * di proprietà.
 */
import { credenzialiGmail } from "../_shared/gmailOAuthCredentials.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { smtpSend, buildRFC822, imapAppend, type SmtpAttachment } from "../_shared/imapSmtpClient.ts";
import { getMsOAuthCredentials } from "../_shared/msOAuth.ts";
import { messageIdGmail } from "../_shared/messageIdGmail.ts";
import { conFirma } from "../_shared/firmaEmail.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TOKEN_URL_GMAIL = "https://oauth2.googleapis.com/token";
const TOKEN_URL_OUTLOOK = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

interface DecryptedTokens {
  access_token: string;
  refresh_token: string;
  expires_at: string;
  provider: "gmail" | "outlook";
  email_address: string;
  company_id: string;
  scopes: string[];
}

async function refreshTokenIfNeeded(
  supa: SupabaseClient,
  conn: DecryptedTokens,
  userId: string,
): Promise<string> {
  const expiresAt = new Date(conn.expires_at).getTime();
  if (expiresAt > Date.now() + 5 * 60 * 1000) return conn.access_token;
  if (!conn.refresh_token) throw new Error("refresh_token_missing");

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
    throw new Error(`token_refresh_failed: ${res.status} ${err.substring(0, 200)}`);
  }
  const json = await res.json() as { access_token: string; expires_in: number; refresh_token?: string };
  const newExpiresAt = new Date(Date.now() + json.expires_in * 1000).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supa as any).rpc("email_oauth_upsert_connection", {
    p_company_id: conn.company_id,
    p_user_id: userId,
    p_provider: conn.provider,
    p_email_address: conn.email_address,
    p_access_token: json.access_token,
    p_refresh_token: json.refresh_token ?? null,
    p_expires_at: newExpiresAt,
    p_scopes: conn.scopes,
  });
  return json.access_token;
}

function base64UrlEncode(input: string): string {
  // UTF-8 safe encode
  const bytes = new TextEncoder().encode(input);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// (buildRFC822 ora importato da _shared/imapSmtpClient.ts con supporto attachments)

// ─────────────────────────────────────────────────────────────────────────────
// Gmail send
// ─────────────────────────────────────────────────────────────────────────────

async function sendViaGmail(accessToken: string, rfc822: string, threadIdHint?: string | null): Promise<{ id: string; threadId: string }> {
  const body: Record<string, unknown> = { raw: base64UrlEncode(rfc822) };
  if (threadIdHint) body.threadId = threadIdHint;
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw (res.status<500&&res.status!==408 ? new CommercialEmailRejected(`gmail_send_${res.status}: ${err.substring(0,300)}`) : new Error(`gmail_send_${res.status}: ${err.substring(0,300)}`));
  }
  const sent = await res.json();
  if (!sent?.id) throw new Error("gmail_confirmation_missing");
  return sent as { id: string; threadId: string };
}

// ─────────────────────────────────────────────────────────────────────────────
// Outlook send (Microsoft Graph)
// ─────────────────────────────────────────────────────────────────────────────

interface GraphRecipient { emailAddress: { address: string; name?: string } }
function toRecipients(emails: string[]): GraphRecipient[] {
  return emails.filter(Boolean).map((address) => ({ emailAddress: { address } }));
}

async function sendViaOutlook(
  accessToken: string,
  payload: {
    subject: string;
    bodyHtml?: string | null;
    bodyText?: string | null;
    to: string[];
    cc?: string[];
    bcc?: string[];
    inReplyTo?: string | null;
    attachments?: SmtpAttachment[];
  },
): Promise<{ id: string }> {
  // NOTA (10/09/2026): `payload.inReplyTo` qui non viene usato, e non è una
  // dimenticanza — Microsoft Graph, su /sendMail, accetta solo header
  // `internetMessageHeaders` che iniziano per `x-`: In-Reply-To e References
  // vengono scartati. Per rispondere DENTRO la conversazione serve un'altra
  // strada (`/messages/{id}/createReply`), che richiede l'id del messaggio
  // originale su Outlook. Finché non è implementata, una risposta inviata da
  // EiC arriva come messaggio a sé: parte, si legge, ma non si accoda.
  const contentType = payload.bodyHtml ? "HTML" : "Text";
  const content = payload.bodyHtml || payload.bodyText || "";
  // Microsoft Graph: fileAttachment con @odata.type
  const graphAttachments = (payload.attachments ?? []).map((a) => ({
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: a.filename,
    contentType: a.mimeType,
    contentBytes: a.contentBase64,
  }));
  const message: Record<string, unknown> = {
    subject: payload.subject,
    body: { contentType, content },
    toRecipients: toRecipients(payload.to),
    ccRecipients: payload.cc ? toRecipients(payload.cc) : [],
    bccRecipients: payload.bcc ? toRecipients(payload.bcc) : [],
  };
  if (graphAttachments.length > 0) {
    message.attachments = graphAttachments;
  }
  const res = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw (res.status<500&&res.status!==408 ? new CommercialEmailRejected(`outlook_send_${res.status}: ${err.substring(0,300)}`) : new Error(`outlook_send_${res.status}: ${err.substring(0,300)}`));
  }
  return { id: `outlook-sent-${Date.now()}` };
}

// ─────────────────────────────────────────────────────────────────────────────
// Handler principale
// ─────────────────────────────────────────────────────────────────────────────

interface OutboxRow {
  commercial_queue_dedup?:boolean;
  commercial_delivery_unknown?:boolean;
  from_name?:string|null;
  commercial_source_queue_id?:string|null;
  commercial_pipeline_id?:string|null;
  commercial_calendar_id?:string|null;
  commercial_opportunity_id?:string|null;
  id: string;
  user_id: string;
  company_id: string;
  oauth_connection_id: string | null;
  thread_id: string | null;
  in_reply_to_id: string | null;
  to_emails: string[];
  cc_emails: string[];
  bcc_emails: string[];
  subject: string;
  body_html: string | null;
  body_text: string | null;
  attachments: Array<{ filename: string; size?: number; mime: string; storage_path: string; bucket?: string }> | null;
  status: string;
  attempts: number;
}

async function downloadAttachments(
  supabase: SupabaseClient,
  raw: OutboxRow["attachments"],
  context:{companyId:string;outboxId:string;actorId?:string},
  legacyOwner:string,
): Promise<SmtpAttachment[]> {
  if (!raw || raw.length === 0) return [];
  const result: SmtpAttachment[] = [];
  for (const a of raw) {
    const source=await assertCommercialEmailContext(supabase,context);
    if(source.scope||source.advanced)throw new CommercialEmailDenied(); // Until attachments carry an authoritative same-channel parent proof.
    const actualActor=source.actorId??legacyOwner;if(!actualActor)throw new CommercialEmailDenied();
    await assertCommercialStorageActor(supabase,{actorId:actualActor,bucket:a.bucket??"email-attachments",path:a.storage_path});
    const { data, error } = await supabase.storage
      .from(a.bucket ?? "email-attachments")
      .download(a.storage_path);
    if (error || !data) {
      throw new Error(`attachment_download_failed: ${a.filename} — ${error?.message}`);
    }
    if (typeof a.size === "number" && a.size > 0 && data.size !== a.size) {
      throw new Error("attachment_size_mismatch");
    }
    const buf = new Uint8Array(await data.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 1024) {
      bin += String.fromCharCode(...buf.subarray(i, i + 1024));
    }
    result.push({
      filename: a.filename,
      mimeType: a.mime || "application/octet-stream",
      contentBase64: btoa(bin),
    });
  }
  return result;
}

async function resolveThreadsForUser(userId: string): Promise<void> {
  try {
    await fetch(`${SUPABASE_URL}/functions/v1/email-thread-resolver`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({ user_id: userId, batch_size: 50 }),
    });
  } catch {
    // Best effort: l'email inviata resta salvata anche se il resolver è temporaneamente giù.
  }
}

async function insertSentCopy(
  supabase: SupabaseClient,
  outbox: OutboxRow,
  fromEmail: string,
  providerMessageId: string,
  /**
   * I riferimenti alla conversazione. La copia in «Inviate» nasceva senza:
   * una risposta risultava un messaggio a sé, e chi ricostruisce i fili
   * (email-thread-resolver) non aveva niente da seguire.
   */
  filo?: { inReplyTo: string | null; references: string[]; providerThreadId: string | null },
): Promise<void> {
  const sentAt = new Date().toISOString();
  const messageId = providerMessageId
    ? `sent:${outbox.oauth_connection_id}:${providerMessageId}`
    : `sent:${outbox.id}`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existing } = await (supabase as any)
    .from("email_inbox")
    .select("id")
    .eq("company_id", outbox.company_id)
    .eq("user_id", outbox.user_id)
    .eq("message_id", messageId)
    .maybeSingle();

  const payload = {
    company_id: outbox.company_id,
    ...commercialEmailCopyColumns(outbox),
    user_id: outbox.user_id,
    oauth_connection_id: outbox.oauth_connection_id,
    thread_id: outbox.thread_id,
    in_reply_to: filo?.inReplyTo ?? null,
    references_ids: filo?.references ?? [],
    message_id: messageId,
    provider_message_id: providerMessageId,
    provider_thread_id: filo?.providerThreadId ?? null,
    mailbox_folder: "sent",
    from_email: fromEmail,
    from_name: null,
    to_email: outbox.to_emails.join(", "),
    cc_emails: outbox.cc_emails ?? [],
    bcc_emails: outbox.bcc_emails ?? [],
    subject: outbox.subject,
    received_at: sentAt,
    raw_text: outbox.body_text,
    raw_html: outbox.body_html,
    attachments: outbox.attachments ?? [],
    ai_category: "altro",
    ai_priority: "nessuna",
    status: "archived",
    is_read: true,
    is_archived: true,
    is_trashed: false,
  };

  if (existing?.id) {
    await supabase.from("email_inbox").update(payload).eq("id", existing.id);
  } else {
    await supabase.from("email_inbox").insert(payload);
  }
  await resolveThreadsForUser(outbox.user_id);
}

serveConMetriche("email-send", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // Auth: utente JWT, oppure chiamante interno fidato (service role).
  // L'unico chiamante interno è il motore sequenze (MP-13, edge `email-sequenze-tick`)
  // che in modalità 'automatico' invia una riga outbox senza un utente in sessione.
  // L'ownership in quel caso è già garantita a monte (esecuzione company-scoped +
  // riga outbox costruita dal tick), quindi saltiamo il filtro user_id.
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace("Bearer ", "");
  const isInternal = token.length > 0 && token === SERVICE_ROLE_KEY;
  let userId: string | undefined;
  if (!isInternal) {
    const { data: userRes } = await supabase.auth.getUser(token);
    userId = userRes?.user?.id;
    if (!userId) {
      return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
    }
  }

  let body: { outbox_id?: string } = {};
  try { body = await req.json(); } catch { /* empty */ }

  if (!body.outbox_id) {
    return jsonResponse({ ok: false, error: "outbox_id required" }, 400);
  }

  // 1) Carica outbox row e verifica ownership (saltata per il chiamante interno)
  let outboxQuery = supabase
    .from("email_outbox")
    .select("*")
    .eq("id", body.outbox_id);
  if (!isInternal) outboxQuery = outboxQuery.eq("user_id", userId!);
  const { data: outboxRow, error: loadErr } = await outboxQuery.maybeSingle();
  if (loadErr || !outboxRow) {
    return jsonResponse({ ok: false, error: "Outbox row not found or access denied" }, 404);
  }
  let outbox = outboxRow as OutboxRow;
  const commercialInput={companyId:outbox.company_id,outboxId:outbox.id,actorId:isInternal?undefined:userId};
  let commercialAdvanced=false;
  try{commercialAdvanced=(await assertCommercialEmailContext(supabase,commercialInput)).advanced;}catch{return jsonResponse({ok:false,error:'Fonte email non autorizzata o revocata'},403);}
  try { await assertEmailDelivery(supabase,outbox.company_id,outbox.id); }
  catch(e) { return jsonResponse({ok:false,error:e instanceof Error?e.message:'Verifica email non disponibile'},e instanceof EmailActionDenied?403:503); }

  if (outbox.status === "sent") {
    return jsonResponse({ ok: true, already_sent: true });
  }
  if (outbox.commercial_delivery_unknown) {
    return jsonResponse({ok:false,commercial_delivery_unknown:true,error:"smtp_acceptance_unknown"},409);
  }
  if (outbox.attempts >= 3) {
    return jsonResponse({ ok: false, error: "max_attempts_exceeded" }, 400);
  }
  if (!outbox.oauth_connection_id) {
    return jsonResponse({ ok: false, error: "oauth_connection_id missing" }, 400);
  }

  // Atomic claim returns the locked, fresh draft; concurrent senders cannot reuse a stale body/source snapshot.
  const claimed=await supabase.rpc('commercial_email_claim',{p_company_id:outbox.company_id,p_outbox_id:outbox.id,p_actor_id:isInternal?null:userId});
  if(claimed.error||!claimed.data?.outbox)return jsonResponse({ok:false,error:'Email già in invio o fonte non autorizzata'},409);
  if(claimed.data.already_sent)return jsonResponse({ok:true,already_sent:true});
  outbox=claimed.data.outbox as OutboxRow;
  let providerAttemptStarted=false;
  let oauthSendStarted=false;
  try {
    // 3) Carica info connessione (provider type)
    const { data: connRow } = await supabase
        .from("email_oauth_connections")
        .select("provider, email_address, user_id,company_id, signature_text, signature_html")
        .eq("id", outbox.oauth_connection_id)
        .maybeSingle();
    if (!connRow || connRow.user_id !== outbox.user_id || connRow.company_id!==outbox.company_id) {
      throw new Error("email_connection_not_found_or_not_owned");
    }
    // Ogni email esce firmata, anche quelle di automazioni, sequenze e assistente: chi scrive dall'app
    // la firma l'ha già messa (o tolta apposta) e qui non cambia niente.
    const firmato = conFirma({ html: outbox.body_html, text: outbox.body_text }, connRow);
    outbox = { ...outbox, body_html: firmato.html, body_text: firmato.text };
    const providerType = (connRow?.provider as "gmail" | "outlook" | "imap" | undefined) ?? null;

    // 4) Recupera info reply per threading
    let inReplyToHeader: string | null = null;
    let referencesHeader: string[] = [];
    // Il filo della conversazione lato provider: per Gmail non basta l'header
    // In-Reply-To, serve dire a quale thread appartiene la risposta — altrimenti
    // in casella parte una conversazione nuova accanto a quella vera. Restava
    // sempre null, quindi ogni risposta nasceva orfana.
    let providerThreadId: string | null = null;
    if (outbox.in_reply_to_id) {
      const { data: parent } = await supabase
        .from("email_inbox")
        .select("message_id, references_ids, provider_thread_id")
        .eq("id", outbox.in_reply_to_id).eq('company_id',outbox.company_id)
        .maybeSingle();
      if (parent?.message_id) {
        inReplyToHeader = parent.message_id;
        referencesHeader = [...(parent.references_ids ?? []), parent.message_id];
      }
      if (parent?.provider_thread_id) providerThreadId = parent.provider_thread_id as string;
    }

    // Pre-download attachments (riusato in tutti i branch provider)
    await assertCommercialEmailContext(supabase,commercialInput);
    const smtpAttachments = await downloadAttachments(supabase, outbox.attachments,commercialInput,outbox.user_id);

    // «From: info@ediliziaincloud.com» senza nome è un altro tratto da script:
    // un client di posta scrive «Florin Andriciuc <info@…>». Il nome è quello
    // del profilo di chi invia.
    let fromName: string | null = null;
    // Il nome scelto da chi ha costruito l'automazione («da nome» del nodo
    // email) vince su quello del profilo (19/09/2026).
    const nomeScelto = typeof (outbox as { from_name?: unknown }).from_name === "string"
      ? String(outbox.from_name??'').trim()
      : "";
    if (nomeScelto) fromName = nomeScelto;
    if (!fromName) try {
      const { data: prof } = await supabase
        .from("profiles").select("first_name, last_name").eq("id", outbox.user_id).maybeSingle();
      const nome = [prof?.first_name, prof?.last_name].filter(Boolean).join(" ").trim();
      // Un nome che somiglia a un indirizzo («flo.andriciuc», qualcosa con la
      // chiocciola) o che dice «Admin»/«noreply» non è un nome: nel From
      // sembra un'identità travestita, e i filtri antiphishing lo pesano.
      // Meglio nessun nome che uno così.
      const sembraUnaPersona = nome.length >= 2
        && !/[@.]/.test(nome.replace(/\.\s*$/, ""))
        && !/\b(admin|administrator|noreply|no-reply|test|prova)\b/i.test(nome);
      fromName = sembraUnaPersona ? nome : null;
    } catch { /* senza nome si va avanti lo stesso */ }

    // 5) Branch IMAP/SMTP custom: nessun OAuth, usa password decrypted
    if (providerType === "imap") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await assertCommercialEmailContext(supabase,commercialInput);
      const { data: creds } = await (supabase as any).rpc("email_imap_get_credentials", {
        p_connection_id: outbox.oauth_connection_id,
      });
      if (!creds || creds.length === 0) {
        throw new Error("imap_credentials_not_found");
      }
      const c = creds[0];
      await assertCommercialEmailContext(supabase,commercialInput);
      await assertEmailDelivery(supabase,outbox.company_id,outbox.id);
      providerAttemptStarted=true;
      const sent = await smtpSend(
        {
          host: c.smtp_host,
          port: c.smtp_port,
          secure: c.smtp_secure,
          username: c.imap_username || c.email_address,
          password: c.password,
        },
        {
          from: c.email_address,
          fromName,
          to: outbox.to_emails,
          cc: outbox.cc_emails,
          bcc: outbox.bcc_emails,
          subject: outbox.subject,
          bodyHtml: outbox.body_html,
          bodyText: outbox.body_text,
          inReplyTo: inReplyToHeader,
          references: referencesHeader,
          attachments: smtpAttachments,
        },
      );
      const {error:sentMarkError}=await supabase
        .from("email_outbox")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          provider_message_id: sent.messageId,
        })
        .eq("id", outbox.id);
      if(sentMarkError)throw new Error("provider_accepted_but_local_mark_failed");
      await insertSentCopy(supabase, outbox, c.email_address, sent.messageId,
        { inReplyTo: inReplyToHeader, references: referencesHeader, providerThreadId })
        .catch((e) => console.warn("[email-send] sent copy failed:", e));
      // APPEND nei "Inviati" del server IMAP → l'email compare anche nella webmail
      // del provider (Aruba/Register/…). Best-effort: non blocca l'invio riuscito.
      try {
        const rfc822 = buildRFC822({
          from: c.email_address,
          to: outbox.to_emails,
          cc: outbox.cc_emails,
          bcc: outbox.bcc_emails,
          subject: outbox.subject,
          bodyHtml: outbox.body_html,
          bodyText: outbox.body_text,
          inReplyTo: inReplyToHeader,
          references: referencesHeader,
          messageId: sent.messageId,
          attachments: smtpAttachments,
        });
        await assertCommercialEmailContext(supabase,commercialInput);
        const appendRes = await imapAppend(
          { host: c.imap_host, port: c.imap_port, secure: c.imap_secure, username: c.imap_username || c.email_address, password: c.password },
          rfc822,
        );
        if (!appendRes.ok) console.warn("[email-send] imap APPEND Sent skipped:", appendRes.error);
      } catch (e) {
        console.warn("[email-send] imap APPEND Sent error:", e instanceof Error ? e.message : e);
      }
      return jsonResponse({
        ok: true,
        outbox_id: outbox.id,
        provider_message_id: sent.messageId,
        provider: "imap",
      });
    }

    // 6) Branch OAuth (Gmail/Outlook)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await assertCommercialEmailContext(supabase,commercialInput);
    const { data: tokensData } = await (supabase as any).rpc("email_oauth_get_decrypted_tokens", {
      p_connection_id: outbox.oauth_connection_id,
    });
    if (!tokensData || tokensData.length === 0) {
      throw new Error("tokens_not_found_for_connection");
    }
    const tokens = tokensData[0] as DecryptedTokens;
    await assertCommercialEmailContext(supabase,commercialInput);
    const accessToken = await refreshTokenIfNeeded(supabase, tokens, outbox.user_id);

    let providerMessageId = "";
    let rfcMessageId: string | null = null;
    if (tokens.provider === "gmail") {
      const rfc = buildRFC822({
        gmailApi: true,
        from: tokens.email_address,
        fromName,
        to: outbox.to_emails,
        cc: outbox.cc_emails,
        bcc: outbox.bcc_emails,
        subject: outbox.subject,
        bodyHtml: outbox.body_html,
        bodyText: outbox.body_text,
        inReplyTo: inReplyToHeader,
        references: referencesHeader,
        messageId: `<${crypto.randomUUID()}@edilizia-in-cloud>`,
        attachments: smtpAttachments,
      });
      await assertCommercialEmailContext(supabase,commercialInput);
      await assertEmailDelivery(supabase,outbox.company_id,outbox.id);
      providerAttemptStarted=true;
      oauthSendStarted=true;
      const sent = await sendViaGmail(accessToken, rfc, providerThreadId);
      providerMessageId = sent.id;
      // Chi risponde cita il Message-ID, non l'id di Gmail: serve per riconoscere le risposte.
      rfcMessageId = await messageIdGmail(accessToken, sent.id);
    } else if (tokens.provider === "outlook") {
      await assertCommercialEmailContext(supabase,commercialInput);
      await assertEmailDelivery(supabase,outbox.company_id,outbox.id);
      providerAttemptStarted=true;
      oauthSendStarted=true;
      const sent = await sendViaOutlook(accessToken, {
        subject: outbox.subject,
        bodyHtml: outbox.body_html,
        bodyText: outbox.body_text,
        to: outbox.to_emails,
        cc: outbox.cc_emails,
        bcc: outbox.bcc_emails,
        inReplyTo: inReplyToHeader,
        attachments: smtpAttachments,
      });
      providerMessageId = sent.id;
    } else {
      throw new Error(`unsupported_provider_${tokens.provider}`);
    }

    // 7) Mark sent
    const {error:sentMarkError}=await supabase
      .from("email_outbox")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        provider_message_id: providerMessageId,
        rfc_message_id: rfcMessageId,
      })
      .eq("id", outbox.id);

    if(sentMarkError)throw new Error("provider_accepted_but_local_mark_failed");
    // 8) Copia locale in Inviati: il polling inbound non legge la cartella Sent.
    await insertSentCopy(supabase, outbox, tokens.email_address, providerMessageId,
      { inReplyTo: inReplyToHeader, references: referencesHeader, providerThreadId })
      .catch((e) => console.warn("[email-send] sent copy failed:", e));

    return jsonResponse({
      ok: true,
      outbox_id: outbox.id,
      provider_message_id: providerMessageId,
      provider: tokens.provider,
    });
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    const deliveryUnknown=errMsg==="smtp_acceptance_unknown" || errMsg==="provider_accepted_but_local_mark_failed" || commercialEmailDeliveryUnknown(Boolean(oauthSendStarted||commercialAdvanced||outbox.commercial_queue_dedup||outbox.commercial_pipeline_id||outbox.commercial_calendar_id),providerAttemptStarted,e);
    if(deliveryUnknown){const marked=await supabase.rpc('commercial_mark_email_unknown',{p_company_id:outbox.company_id,p_outbox_id:outbox.id});if(marked.error)console.error('[email-send] uncertain delivery could not be recorded');else if(marked.data?.status==='sent')return jsonResponse({ok:true,already_sent:true,outbox_id:outbox.id});}
    await supabase
      .from("email_outbox")
      .update({
        status: deliveryUnknown?"sending":"failed",
        ...(deliveryUnknown?{commercial_delivery_unknown:true}:{}),
        last_error: (deliveryUnknown?"DELIVERY_UNKNOWN: riconciliazione amministratore necessaria. ":"")+errMsg.slice(0, 850),
      })
      .eq("id", outbox.id);

    // Un invio che fallisce per credenziali dice la stessa cosa che direbbe il
    // polling: la casella non è più collegata. Prima restava «attiva» finché il
    // poller non se ne accorgeva per conto suo, e chi aveva scritto l'email non
    // capiva perché non fosse partita. Ora lo stato si aggiorna subito ed è la
    // funzione del database a decidere se avvisare il proprietario.
    if (/invalid_grant|invalid_client|unauthorized_client|invalid_token|refresh_token_missing|token_refresh_failed|authenticationfailed|authentication failed|authentication unsuccessful|invalid credentials|535 5\.7|534 5\.7/i.test(errMsg)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any).rpc("email_oauth_mark_sync", {
        p_connection_id: outbox.oauth_connection_id,
        p_success: false,
        p_emails_fetched: 0,
        p_error: errMsg.slice(0, 500),
        p_provider_metadata: null,
      }).then(
        () => {},
        (err: unknown) => console.warn("[email-send] mark_sync fallito:", err),
      );
    }
    return jsonResponse({ok:false,commercial_delivery_unknown:deliveryUnknown,error:e instanceof CommercialEmailDenied?'Fonte email revocata':errMsg},e instanceof CommercialEmailDenied||e instanceof EmailActionDenied?403:e instanceof EmailAuthorizationUnavailable?503:500);
  }
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}
