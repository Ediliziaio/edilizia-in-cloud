// Bot operativo sul WhatsApp Locale (07/12/2026).
//
// Il bot operativo (whatsapp-ai-processor) è nato su Meta: legge le righe di
// whatsapp_messages e risponde con whatsapp-send. Un numero Locale con scopo
// «operativo» ha in ai_whatsapp_numbers una riga gemella (provider 'openwa',
// openwa_session_id = la sessione), creata dal trigger della migrazione
// 20290814100000. Qui stanno i due capi del ponte:
//  - inoltraAlBotOperativo: il messaggio arrivato al numero Locale diventa una
//    riga di whatsapp_messages (foto copiata nel bucket del bot) e sveglia il bot;
//  - inviaDalNumeroLocale: la risposta del bot esce dal gateway del numero
//    Locale invece che da Meta (lo chiama whatsapp-send).
// Il bot non sa da che canale arriva il messaggio.

import { channelAllowed, tenantPhone, validUuid } from "./companyOpenWaPolicy.ts";
import { isCompanyOpenWaSuppressed } from "./companyOpenWaSuppression.ts";
import { OWA_PATHS } from "./openwaPaths.ts";
import {
  idMessaggioLocale,
  type OpzioneLocale,
  opzioniValide,
  rispostaAOpzioni,
  tipoMessaggioLocale,
  tipoMimeBase,
} from "./botLocaleTesto.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

export interface RispostaGateway { ok: boolean; status: number; json: any; text: string }
export type ChiamaGateway = (path: string, init: RequestInit) => Promise<RispostaGateway>;

const DURATA_LINK_SECONDI = 60 * 60 * 24 * 30;
const ESTENSIONI: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
  "audio/ogg": "ogg", "audio/opus": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac",
  "audio/webm": "webm", "audio/wav": "wav", "video/mp4": "mp4",
};

async function dati<T = any>(q: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const r = await q;
  if (r.error) throw new Error(r.error.message ?? "Database non disponibile");
  return r.data;
}

/** Il numero gemello del bot per questa sessione Locale, se è operativa. */
async function gemelloDellaSessione(admin: Admin, companyId: string, sessionId: string) {
  return dati<{ id: string; operational_settings: Record<string, unknown> | null } | null>(
    admin.from("ai_whatsapp_numbers").select("id, operational_settings")
      .eq("company_id", companyId).eq("openwa_session_id", sessionId)
      .eq("provider", "openwa").eq("purpose", "bot_operativo").is("deleted_at", null)
      .maybeSingle(),
  );
}

export interface IngressoLocale {
  session: { id: string; company_id: string; phone: string | null; purpose?: string | null };
  /** Telefono di chi scrive (null se WhatsApp ha mandato solo un LID). */
  phone: string | null;
  providerId: string;
  text: string;
  mediaPath: string | null;
  mediaType: string | null;
}

export type EsitoIngresso =
  | "non_operativo" | "senza_gemello" | "senza_telefono" | "duplicato" | "bot_spento" | "inoltrato";

/**
 * Porta al bot operativo un messaggio arrivato a un numero Locale operativo.
 * Idempotente: lo stesso messaggio del gateway diventa una sola riga
 * (wa_message_id unico), quindi un nuovo tentativo del webhook è sicuro.
 */
export async function inoltraAlBotOperativo(
  admin: Admin,
  input: IngressoLocale,
  avviaBot: (messageId: string) => void = avviaBotOperativo,
): Promise<EsitoIngresso> {
  const { session } = input;
  if (session.purpose !== "operativo") return "non_operativo";
  const gemello = await gemelloDellaSessione(admin, session.company_id, session.id);
  if (!gemello) return "senza_gemello";
  // Senza telefono il bot non sa chi scrive (ruolo, cantieri, permessi).
  if (!input.phone) {
    console.warn(JSON.stringify({ level: "warn", fn: "inoltraAlBotOperativo", msg: "mittente_senza_telefono", session_id: session.id }));
    return "senza_telefono";
  }

  const waMessageId = idMessaggioLocale(session.id, input.providerId);
  const gia = await dati<{ id: string } | null>(
    admin.from("whatsapp_messages").select("id").eq("wa_message_id", waMessageId).maybeSingle(),
  );
  if (gia) return "duplicato";

  let messageType: string = tipoMessaggioLocale(input.mediaPath ? input.mediaType : null);
  let contenuto = input.text;
  const metadata: Record<string, unknown> = {
    canale: "openwa",
    openwa_session_id: session.id,
    ...(input.mediaType ? { mime_type: tipoMimeBase(input.mediaType) } : {}),
  };

  // Risposta scritta a pulsanti/liste mandati dal bot: torna come tocco del pulsante.
  if (messageType === "text" && contenuto.trim()) {
    const ultimo = await dati<{ metadata: unknown; created_at: string } | null>(
      admin.from("whatsapp_messages").select("metadata, created_at")
        .eq("company_id", session.company_id).eq("wa_number_id", gemello.id)
        .eq("to_phone", input.phone).eq("direction", "outbound")
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    );
    const scelta = rispostaAOpzioni(contenuto, opzioniValide(ultimo?.metadata, ultimo?.created_at));
    if (scelta) {
      messageType = "interactive";
      metadata.testo_scritto = contenuto;
      metadata.interactive = { type: "button_reply", button_reply: { id: scelta.id, title: scelta.title } };
      contenuto = scelta.title;
    }
  }

  const id = crypto.randomUUID();
  let mediaStoragePath: string | null = null;
  let mediaUrl: string | null = null;
  if (input.mediaPath) {
    const scaricato = await admin.storage.from("company-openwa-media").download(input.mediaPath);
    if (scaricato.error || !scaricato.data) throw new Error("allegato_locale_non_leggibile");
    // WhatsApp manda i vocali come «audio/ogg; codecs=opus»: senza togliere i
    // parametri il file diventava .bin e la trascrizione lo rifiutava (07/12/2026).
    const tipo = tipoMimeBase(input.mediaType);
    const adesso = new Date();
    const mese = `${adesso.getUTCFullYear()}-${String(adesso.getUTCMonth() + 1).padStart(2, "0")}`;
    mediaStoragePath = `${session.company_id}/${mese}/${id}.${ESTENSIONI[tipo] ?? "bin"}`;
    const caricato = await admin.storage.from("whatsapp-media").upload(
      mediaStoragePath,
      new Uint8Array(await scaricato.data.arrayBuffer()),
      { contentType: tipo, upsert: true },
    );
    if (caricato.error) throw new Error("allegato_bot_non_salvato");
    const firmato = await admin.storage.from("whatsapp-media").createSignedUrl(mediaStoragePath, DURATA_LINK_SECONDI);
    if (firmato.error || !firmato.data?.signedUrl) throw new Error("allegato_bot_senza_link");
    mediaUrl = firmato.data.signedUrl;
  }

  const inserito = await admin.from("whatsapp_messages").insert({
    id,
    company_id: session.company_id,
    wa_number_id: gemello.id,
    wa_message_id: waMessageId,
    direction: "inbound",
    from_phone: input.phone,
    to_phone: tenantPhone(session.phone) ?? "openwa",
    message_type: messageType,
    content_text: contenuto || null,
    media_storage_path: mediaStoragePath,
    media_url: mediaUrl,
    metadata,
    processing_status: "received",
  });
  if (inserito.error) {
    if (inserito.error.code === "23505") return "duplicato";
    throw new Error(inserito.error.message ?? "messaggio_bot_non_salvato");
  }

  // Stessi interruttori del numero Meta (handler bot_operativo del webhook).
  const impostazioni = (gemello.operational_settings ?? {}) as { bot_enabled?: boolean; ai_auto_process?: boolean };
  if (impostazioni.bot_enabled === false || impostazioni.ai_auto_process === false) {
    await dati(admin.from("whatsapp_messages").update({
      processing_status: "processed",
      processing_error: impostazioni.bot_enabled === false ? "bot_spento" : null,
      processed_at: new Date().toISOString(),
    }).eq("id", id).eq("processing_status", "received"));
    return "bot_spento";
  }
  avviaBot(id);
  return "inoltrato";
}

/** Sveglia il bot senza aspettarlo; se la chiamata si perde la riprende whatsapp-ai-recovery. */
export function avviaBotOperativo(messageId: string): void {
  const workerKey = Deno.env.get("INTERNAL_WORKER_KEY") ?? "";
  if (!workerKey) {
    console.error(JSON.stringify({ level: "error", fn: "avviaBotOperativo", msg: "INTERNAL_WORKER_KEY mancante", message_id: messageId }));
    return;
  }
  const chiamata = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-ai-processor`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-cron-secret": Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      "x-internal-worker-key": workerKey,
    },
    body: JSON.stringify({ message_id: messageId }),
  }).then((r) => r.body?.cancel()).catch((e) =>
    console.error(JSON.stringify({ level: "error", fn: "avviaBotOperativo", error: String(e), message_id: messageId }))
  );
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(chiamata);
}

export interface UscitaLocale {
  companyId: string;
  waNumberId: string;
  openwaSessionId: string;
  to: string;
  /** Testo già pronto (i pulsanti sono già diventati testo). */
  testo?: string;
  documento?: { link: string; filename: string; caption?: string };
  opzioni?: OpzioneLocale[];
  /** Come il messaggio compare nel registro del bot. */
  tipoRegistro: "text" | "document" | "interactive" | "template";
}

export type EsitoUscita =
  | { ok: true; messageId: string }
  | { ok: false; status: number; codice: string; errore: string };

/** Manda la risposta del bot dal numero Locale e la registra dove la cerca il bot. */
export async function inviaDalNumeroLocale(admin: Admin, input: UscitaLocale, gateway: ChiamaGateway): Promise<EsitoUscita> {
  const to = tenantPhone(input.to);
  if (!to || !validUuid(input.openwaSessionId)) {
    return { ok: false, status: 400, codice: "destinatario_non_valido", errore: "Numero del destinatario non valido." };
  }
  const session = await dati<{ id: string; provider_session_id: string | null; state: string; phone: string | null } | null>(
    admin.from("company_openwa_sessions").select("id, provider_session_id, state, phone")
      .eq("id", input.openwaSessionId).eq("company_id", input.companyId).is("revoked_at", null).maybeSingle(),
  );
  if (!session?.provider_session_id || session.state !== "connected") {
    return { ok: false, status: 503, codice: "numero_locale_non_collegato", errore: "Il numero WhatsApp Locale non è collegato." };
  }
  const [accesso, azienda] = await Promise.all([
    dati(admin.from("company_openwa_access").select("enabled,suspended").eq("company_id", input.companyId).maybeSingle()),
    dati(admin.from("companies").select("status").eq("id", input.companyId).maybeSingle()),
  ]);
  if (!channelAllowed(accesso as any, azienda as any)) {
    return { ok: false, status: 403, codice: "canale_locale_disabilitato", errore: "WhatsApp Locale sospeso o non attivo per l'azienda." };
  }
  if (await isCompanyOpenWaSuppressed(admin, input.companyId, to)) {
    return { ok: false, status: 403, codice: "destinatario_opposto", errore: "Il destinatario ha chiesto di non ricevere messaggi WhatsApp." };
  }

  const testo = (input.documento?.caption ?? input.testo ?? "").trim();
  if (!input.documento && !testo) {
    return { ok: false, status: 400, codice: "testo_mancante", errore: "Testo del messaggio mancante." };
  }
  const chatId = `${to}@c.us`;
  const riga = await dati<{ id: string }>(
    admin.from("company_openwa_messages").insert({
      company_id: input.companyId,
      session_id: session.id,
      chat_id: chatId,
      direction: "outbound",
      body: testo || null,
      status: "sending",
    }).select("id").single(),
  );

  const percorso = input.documento
    ? OWA_PATHS.sendDocument(session.provider_session_id)
    : OWA_PATHS.sendText(session.provider_session_id);
  const inviato = await gateway(percorso, {
    method: "POST",
    body: JSON.stringify(
      input.documento
        ? { chatId, url: input.documento.link, filename: input.documento.filename, caption: testo || undefined }
        : { chatId, text: testo },
    ),
  });
  const grezzo = inviato.json?.id ?? inviato.json?.messageId ?? inviato.json?.data?.id;
  const providerId = typeof grezzo === "string" && grezzo.trim() ? grezzo : null;
  const stato = inviato.ok && providerId ? "sent" : inviato.status === 0 || inviato.status >= 500 || inviato.ok ? "unknown" : "failed";
  await dati(admin.from("company_openwa_messages").update({
    status: stato,
    provider_msg_id: providerId,
    error: stato === "sent" ? null : "Invio non confermato dal provider",
  }).eq("id", riga.id));
  if (providerId) {
    const ricevute = await admin.rpc("company_openwa_apply_receipts", { p_message: riga.id });
    if (ricevute.error) console.warn(JSON.stringify({ level: "warn", fn: "inviaDalNumeroLocale", msg: "ricevute_non_applicate" }));
  }
  if (stato !== "sent") {
    return stato === "failed"
      ? { ok: false, status: 502, codice: "invio_rifiutato", errore: "Invio rifiutato dal numero WhatsApp Locale." }
      : { ok: false, status: 502, codice: "delivery_unknown", errore: "Esito dell'invio non confermato. Verifica la conversazione prima di riprovare." };
  }

  const registro = await admin.from("whatsapp_messages").insert({
    company_id: input.companyId,
    wa_number_id: input.waNumberId,
    wa_message_id: idMessaggioLocale(session.id, providerId!),
    direction: "outbound",
    from_phone: tenantPhone(session.phone) ?? "openwa",
    to_phone: to,
    message_type: input.tipoRegistro,
    content_text: testo || `[Documento] ${input.documento?.filename ?? ""}`.trim(),
    processing_status: "processed",
    processed_at: new Date().toISOString(),
    metadata: { canale: "openwa", ...(input.opzioni?.length ? { opzioni_locale: input.opzioni } : {}) },
  });
  if (registro.error) {
    console.error(JSON.stringify({ level: "error", fn: "inviaDalNumeroLocale", msg: "registro_non_salvato", error: registro.error.message }));
  }
  return { ok: true, messageId: providerId! };
}
