import { assertWhatsAppAction, assertWhatsAppMetaAttempt, WhatsAppPermissionError } from "../_shared/authorizationWhatsApp.ts";
import { checkSendConsent } from "./consent.ts";
import { assertOperationsSendApproval } from "../_shared/operationsApprovals.ts";
import {commercialWhatsAppOperationKey,assertCommercialMessageSend,commercialMessageColumns,commercialManualMessageColumns,CommercialMessageDenied} from '../_shared/commercialMessaging.ts';
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isTrustedInternalSender, metaSendOutcome } from "./safety.ts";
import { decryptMaybeEncrypted, getEncryptionKey } from "../_shared/encryption.ts";
import { getWhatsAppWindowStatus } from "../_shared/whatsappWindow.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { checkPaymentMethod, PAYMENT_METHOD_REQUIRED_MESSAGE } from "../_shared/requirePaymentMethod.ts";
import { addebitaMessaggioWhatsApp } from "../_shared/whatsappCredits.ts";
import { claimWhatsAppOperation, finishWhatsAppOperation, WhatsAppOperationError, type WhatsAppOperation } from "../_shared/whatsappOperations.ts";
import { canonicalJson } from "../whatsapp-ai-processor/frozenConfirmation.ts";
import { addonWhatsAppAttivo, rispostaAddonWhatsApp } from "../_shared/whatsappAddon.ts";
import { corpoDelModello, lingueDelModello, testoDelModello, valoriDaiComponenti } from "../_shared/modelloWhatsApp.ts";
import { PLATFORM_ADMIN_COMPANY_ID } from "../_shared/platformAutomation.ts";
import { inviaDalNumeroLocale } from "../_shared/botOperativoLocale.ts";
import { type OpzioneLocale, testoDaInterattivo } from "../_shared/botLocaleTesto.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
type SendType = "text" | "interactive" | "template" | "document";
type TemplateLanguageInput = string | { code?: string } | undefined;

interface SendBody {
  commercialQueueId?: string;
  operationsApprovalToken?: string;
  commercialRenderFence?:unknown;
  commercialOpportunityId?: string;
  commercialCalendarId?: string;
  idempotency_key?: string;
  reply_to_id?: string;
  company_id?: string;
  wa_number_id?: string | null;
  to?: string;
  type?: SendType;
  text?: string | { body?: string };
  interactive?: Record<string, unknown>;
  /** Un file (es. il PDF di un preventivo) da un link https: nella finestra delle 24 ore, come il testo. */
  document?: { link?: string; filename?: string; caption?: string };
  template?: {
    name?: string;
    language?: string | { code?: string };
    components?: unknown[];
    variables?: Record<string, unknown>;
  };
  log_message?: boolean;
  /** Il contatto a cui si scrive, se chi invia lo sa (Conversazioni, automazioni). */
  contact_id?: string | null;
}

function inferType(body: SendBody): SendType | null {
  if (body.type) return body.type;
  if (body.template) return "template";
  if (body.interactive) return "interactive";
  if (body.document) return "document";
  if (body.text) return "text";
  return null;
}

function textBody(text: SendBody["text"]): string | null {
  if (typeof text === "string") return text.trim() || null;
  if (text?.body && typeof text.body === "string") return text.body.trim() || null;
  return null;
}

function templateLanguage(language: TemplateLanguageInput) {
  if (typeof language === "string") return { code: language };
  if (language && typeof language === "object" && "code" in language && typeof language.code === "string") {
    return { code: language.code };
  }
  return { code: "it" };
}

/** Il componente «header» con foto/video/PDF da allegare all'invio, o null. */
async function headerMediaDelModello(
  adminClient: SupabaseClient,
  companyId: string,
  waNumberId: string | null,
  nome: string,
  lingua: string,
): Promise<Record<string, unknown> | null> {
  try {
    let q = adminClient
      .from("wa_meta_templates")
      .select("header_format, header_media_url")
      .eq("company_id", companyId)
      .eq("template_name", nome)
      .in("template_language", lingueDelModello(lingua));
    if (waNumberId) q = q.eq("wa_number_id", waNumberId);
    const { data } = await q.limit(1);
    const riga = (data as Array<{ header_format?: string | null; header_media_url?: string | null }> | null)?.[0];
    const formato = String(riga?.header_format ?? "").toUpperCase();
    const link = typeof riga?.header_media_url === "string" ? riga.header_media_url.trim() : "";
    if (!link || !["IMAGE", "VIDEO", "DOCUMENT"].includes(formato)) return null;
    const tipo = formato.toLowerCase(); // image | video | document
    return { type: "header", parameters: [{ type: tipo, [tipo]: { link } }] };
  } catch {
    return null;
  }
}

function variablesToComponents(variables: Record<string, unknown> | undefined) {
  const values = Object.values(variables ?? {}).filter((v) => v !== null && v !== undefined);
  if (values.length === 0) return undefined;
  return [{
    type: "body",
    parameters: values.map((value) => ({ type: "text", text: String(value) })),
  }];
}

/**
 * Il testo del modello inviato, con le variabili sostituite; null se il
 * modello non è tra quelli sincronizzati (vale allora l'etichetta).
 */
async function testoDelModelloInviato(
  adminClient: SupabaseClient,
  companyId: string,
  waNumberId: string | null,
  nome: string,
  lingua: string,
  components: unknown,
): Promise<string | null> {
  try {
    let q = adminClient
      .from("wa_meta_templates")
      .select("components_json")
      .eq("company_id", companyId)
      .eq("template_name", nome)
      .in("template_language", lingueDelModello(lingua));
    if (waNumberId) q = q.eq("wa_number_id", waNumberId);
    const { data } = await q.limit(1).maybeSingle();
    const corpo = corpoDelModello((data as { components_json?: unknown } | null)?.components_json);
    return corpo ? testoDelModello(corpo, valoriDaiComponenti(components)) : null;
  } catch {
    return null;
  }
}

serveConMetriche("whatsapp-send", async (req) => {
  const corsHeaders = getCorsHeaders(req);
  const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: jsonHeaders });
  }

  let providerAttempted = false;
  let operation: WhatsAppOperation | null = null;
  let operationDb: SupabaseClient | null = null;
  try {
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) {
      return new Response(JSON.stringify({ error: "Invio temporaneamente non disponibile" }), { status: 503, headers: jsonHeaders });
    }
    const authHeader = req.headers.get("Authorization") ?? "";
    const cronSecret = req.headers.get("x-cron-secret");
    let isAuthenticated = isTrustedInternalSender(
      authHeader, cronSecret, serviceKey, Deno.env.get("INTERNAL_CRON_SECRET"),
    );

    // Chi arriva col proprio accesso (dall'app) e non da una funzione interna:
    // più sotto si controlla che l'azienda sia la sua.
    let clienteUtente: SupabaseClient | null = null;
    let actualActorId:string|null=null;

    if (!isAuthenticated && authHeader.startsWith("Bearer ")) {
      const token = authHeader.replace("Bearer ", "");
      const supabaseUser = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );
      const { data: { user }, error: authErr } = await supabaseUser.auth.getUser(token);
      isAuthenticated = !authErr && !!user;
      if (isAuthenticated) clienteUtente = supabaseUser;
      if (isAuthenticated) actualActorId=user!.id;
    }

    if (!isAuthenticated) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: jsonHeaders,
      });
    }

    const body = (await req.json()) as SendBody;
    const companyId = body.company_id;
    const to = body.to?.replace(/[^0-9]/g, "") ?? "";
    const type = inferType(body);
    const logMessage = body.log_message !== false;

    if (!companyId || !to || !type) {
      return new Response(
        JSON.stringify({ error: "Parametri mancanti: company_id, to e contenuto sono obbligatori" }),
        { status: 400, headers: jsonHeaders },
      );
    }

    if (!["text", "interactive", "template", "document"].includes(type)) {
      return new Response(
        JSON.stringify({ error: "Tipo non valido. Valori ammessi: text, interactive, template, document" }),
        { status: 400, headers: jsonHeaders },
      );
    }

    // Un utente invia solo per un'azienda a cui ha accesso (24/09/2026).
    // Prima bastava essere collegati: company_id arrivava dal corpo della
    // richiesta così com'era, e con quello si sceglievano numero, token e
    // credito — anche di un'altra azienda. Il controllo gira con l'accesso
    // dell'utente, quindi vale ciò che il database sa di lui: la sua azienda,
    // le aziende a cui è abilitato, il super admin; e mai se è bloccato.
    if (clienteUtente) {
      const [accesso, blocco] = await Promise.all([
        clienteUtente.rpc("user_can_access_company", { p_company_id: companyId }),
        clienteUtente.rpc("utente_bloccato"),
      ]);
      if (accesso.error || accesso.data !== true || blocco.error || blocco.data === true) {
        console.warn(JSON.stringify({
          level: "warn",
          fn: "whatsapp-send",
          msg: "invio rifiutato: azienda non accessibile",
          company_id: companyId,
          errore: accesso.error?.message ?? blocco.error?.message ?? null,
        }));
        return new Response(
          JSON.stringify({ error: "Non puoi inviare messaggi WhatsApp per questa azienda.", code: "forbidden_company" }),
          { status: 403, headers: jsonHeaders },
        );
      }
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      serviceKey,
    );

    if (actualActorId) await assertWhatsAppAction(adminClient, companyId, actualActorId, 2);
    const consent = await checkSendConsent(adminClient, companyId, to,
      typeof body.idempotency_key === "string" && body.idempotency_key.startsWith("wa-care:"));
    if (consent !== "allowed") {
      return new Response(JSON.stringify({ success: false, code: consent === "unavailable" ? "consent_unavailable" : "whatsapp_opt_out" }),
        { status: consent === "unavailable" ? 503 : 403, headers: jsonHeaders });
    }

    const commercialInput={companyId,channel:'whatsapp' as const,queueId:body.commercialQueueId,renderFence:body.commercialRenderFence,opportunityId:body.commercialOpportunityId,calendarId:body.commercialCalendarId,replyToId:body.reply_to_id,contactId:body.contact_id,to,actorId:actualActorId,internal:!clienteUtente};
    const commercial=await assertCommercialMessageSend(adminClient,commercialInput);
    // Gate "carta obbligatoria": blocca l'invio se l'azienda non ha un metodo di pagamento valido.
    // Non per la piattaforma (25/09/2026): i suoi numeri li paga EiC su Meta,
    // non ha una carta da registrare e, come per l'add-on, ne è esente. Prima
    // ogni suo invio da qui si fermava con 402 (payment_method = none).
    if (companyId !== PLATFORM_ADMIN_COMPANY_ID) {
      const pmCheck = await checkPaymentMethod(adminClient, companyId);
      if (!pmCheck.allowed) {
        return new Response(
          JSON.stringify({ error: pmCheck.message ?? PAYMENT_METHOD_REQUIRED_MESSAGE, code: "payment_method_required" }),
          { status: 402, headers: jsonHeaders },
        );
      }
    }

    // Add-on WhatsApp Business: il numero dell'azienda invia solo se il piano
    // lo include, l'add-on è pagato o il super admin l'ha sbloccato. Se la
    // verifica non risponde si invia lo stesso: qui passano notifiche e
    // broadcast già dovuti, e l'add-on non corre a ogni messaggio.
    if (!(await addonWhatsAppAttivo(adminClient, companyId, { seNonVerificabile: "consenti" }))) {
      return rispostaAddonWhatsApp(corsHeaders);
    }

    let phoneNumberId: string | null = null;
    let accessTokenEncrypted: string | null = null;
    let fromPhoneForLog = "";

    if (body.wa_number_id) {
      const { data: waNumber, error: waErr } = await adminClient
        .from("ai_whatsapp_numbers")
        .select("id, numero, phone_number_id, access_token_encrypted, company_id, provider, openwa_session_id")
        .eq("id", body.wa_number_id)
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .maybeSingle();

      if (waErr) {
        return new Response(JSON.stringify({ error: waErr.message }), { status: 400, headers: jsonHeaders });
      }
      // Numero WhatsApp Locale (gemello del bot operativo, 07/12/2026): niente
      // Meta, niente finestra delle 24 ore né modelli approvati, niente credito
      // dei messaggi Meta. Il messaggio esce dal gateway del numero collegato col QR.
      if (waNumber?.provider === "openwa") {
        if (!waNumber.openwa_session_id) {
          return new Response(JSON.stringify({ error: "Numero WhatsApp Locale non collegato" }), { status: 400, headers: jsonHeaders });
        }
        let testo = "";
        let opzioni: OpzioneLocale[] = [];
        if (type === "text") testo = textBody(body.text) ?? "";
        else if (type === "interactive") ({ testo, opzioni } = testoDaInterattivo(body.interactive));
        else if (type === "template" && body.template?.name) {
          const language = templateLanguage(body.template.language);
          const components = body.template.components ?? variablesToComponents(body.template.variables);
          testo = (await testoDelModelloInviato(adminClient, companyId, null, body.template.name, language.code, components)) ?? "";
        }
        const link = typeof body.document?.link === "string" ? body.document.link.trim() : "";
        if (type === "document" && !/^https:\/\//i.test(link)) {
          return new Response(JSON.stringify({ error: "Campo document.link (https) obbligatorio" }), { status: 400, headers: jsonHeaders });
        }
        const esito = await inviaDalNumeroLocale(adminClient, {
          companyId,
          waNumberId: waNumber.id,
          openwaSessionId: waNumber.openwa_session_id,
          to,
          testo,
          opzioni,
          tipoRegistro: type,
          ...(type === "document"
            ? { documento: {
              link,
              filename: (body.document?.filename ?? "").trim().slice(0, 240) || "documento.pdf",
              caption: (body.document?.caption ?? "").trim().slice(0, 1024) || undefined,
            } }
            : {}),
        }, async (path, init) => {
          const cfg = await getOwaConfig();
          return owaFetch(cfg, path, init, 20_000);
        });
        if (!esito.ok) {
          return new Response(JSON.stringify({ success: false, code: esito.codice, error: esito.errore }), { status: esito.status, headers: jsonHeaders });
        }
        return new Response(JSON.stringify({ success: true, meta_message_id: esito.messageId, canale: "openwa" }), { status: 200, headers: jsonHeaders });
      }
      if (!waNumber?.phone_number_id || !waNumber?.access_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Numero WhatsApp non configurato o token mancante" }),
          { status: 400, headers: jsonHeaders },
        );
      }
      phoneNumberId = waNumber.phone_number_id;
      accessTokenEncrypted = waNumber.access_token_encrypted;
      fromPhoneForLog = waNumber.numero ?? phoneNumberId;
    } else {
      const { data: legacyConfig } = await adminClient
        .from("messaging_whatsapp_config")
        .select("phone_number_id, access_token_encrypted")
        .eq("company_id", companyId)
        .eq("is_connected", true)
        .maybeSingle();

      if (!legacyConfig?.phone_number_id || !legacyConfig?.access_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "WhatsApp non configurato per questa azienda" }),
          { status: 400, headers: jsonHeaders },
        );
      }
      phoneNumberId = legacyConfig.phone_number_id;
      accessTokenEncrypted = legacyConfig.access_token_encrypted;
      fromPhoneForLog = legacyConfig.phone_number_id;
    }

    if (!accessTokenEncrypted || !phoneNumberId) {
      return new Response(JSON.stringify({ error: "Credenziali WhatsApp mancanti" }), { status: 400, headers: jsonHeaders });
    }
    const accessToken = await decryptMaybeEncrypted(accessTokenEncrypted, getEncryptionKey());
    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      to,
      type,
    };
    let ticketCitato: string | null = null;
    if (body.reply_to_id != null) {
      if (type !== "text" || !body.wa_number_id ||
        typeof body.reply_to_id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.reply_to_id)) {
        return new Response(JSON.stringify({ error: "Riferimento al messaggio non valido" }), { status: 400, headers: jsonHeaders });
      }
      const { data, error } = await adminClient.from("whatsapp_messages").select("wa_message_id, linked_record_type, linked_record_id")
        .eq("id", body.reply_to_id).eq("company_id", companyId).eq("wa_number_id", body.wa_number_id)
        .eq("from_phone", to).eq("direction", "inbound").maybeSingle();
      if (error || !data?.wa_message_id || !/^wamid\.[A-Za-z0-9_+/=.-]{1,500}$/.test(data.wa_message_id)) {
        return new Response(JSON.stringify({ error: "Il messaggio originale non è disponibile" }), {
          status: error ? 503 : 404, headers: jsonHeaders,
        });
      }
      payload.context = { message_id: data.wa_message_id };
      if (data.linked_record_type === "tickets") ticketCitato = data.linked_record_id;
    }

    let logContent = "";
    if (type === "text") {
      const bodyText = textBody(body.text);
      if (!bodyText) {
        return new Response(JSON.stringify({ error: "Campo text obbligatorio" }), {
          status: 400,
          headers: jsonHeaders,
        });
      }
      // Conformità Customer Service Window (24h): il testo libero è permesso
      // SOLO se il cliente ha scritto negli ultimi 24h. Altrimenti serve un
      // template approvato (Meta rifiuterebbe con errore 131047).
      const win = await getWhatsAppWindowStatus(adminClient, companyId, to, { waNumberId: body.wa_number_id, senderPhone: phoneNumberId });
      if (!win.open) {
        return new Response(
          JSON.stringify({
            error: "Finestra 24h chiusa: per scrivere a questo numero serve un template approvato.",
            code: "window_closed",
          }),
          { status: 422, headers: jsonHeaders },
        );
      }
      payload.text = { body: bodyText };
      logContent = bodyText;
    } else if (type === "document") {
      // Un file da link https (es. il PDF di un preventivo, 27/09/2026). Come il
      // testo libero, solo nella finestra delle 24 ore.
      const link = typeof body.document?.link === "string" ? body.document.link.trim() : "";
      if (!/^https:\/\//i.test(link)) {
        return new Response(JSON.stringify({ error: "Campo document.link (https) obbligatorio" }), {
          status: 400,
          headers: jsonHeaders,
        });
      }
      const win = await getWhatsAppWindowStatus(adminClient, companyId, to, { waNumberId: body.wa_number_id, senderPhone: phoneNumberId });
      if (!win.open) {
        return new Response(
          JSON.stringify({
            error: "Finestra 24h chiusa: per scrivere a questo numero serve un template approvato.",
            code: "window_closed",
          }),
          { status: 422, headers: jsonHeaders },
        );
      }
      const filename = (body.document?.filename ?? "").trim().slice(0, 240) || "documento.pdf";
      const caption = (body.document?.caption ?? "").trim().slice(0, 1024);
      payload.document = caption ? { link, filename, caption } : { link, filename };
      logContent = caption || `[Documento] ${filename}`;
    } else if (type === "interactive") {
      if (!body.interactive?.type || !body.interactive?.body || !body.interactive?.action) {
        return new Response(
          JSON.stringify({ error: "Campi interactive.type, body e action obbligatori" }),
          { status: 400, headers: jsonHeaders },
        );
      }
      const win = await getWhatsAppWindowStatus(adminClient, companyId, to, { waNumberId: body.wa_number_id, senderPhone: phoneNumberId });
      if (!win.open) {
        return new Response(JSON.stringify({ error: "Finestra 24h chiusa: serve un template approvato.", code: "window_closed" }), {
          status: 422, headers: jsonHeaders,
        });
      }
      payload.interactive = body.interactive;
      const interactiveBody = body.interactive.body as { text?: string } | undefined;
      logContent = interactiveBody?.text || JSON.stringify(body.interactive);
    } else if (type === "template") {
      if (!body.template?.name) {
        return new Response(JSON.stringify({ error: "Campo template.name obbligatorio" }), {
          status: 400,
          headers: jsonHeaders,
        });
      }
      const componentiBase = body.template.components ?? variablesToComponents(body.template.variables);
      const language = templateLanguage(body.template.language);
      // Intestazione con foto/video/PDF: Meta a ogni invio vuole il link del
      // media (non l'handle della creazione). Lo prendiamo dalla riga del
      // modello (header_format + header_media_url) e lo mettiamo davanti al
      // corpo. I bottoni non servono all'invio: Meta li disegna dal modello.
      const headerComponent = await headerMediaDelModello(
        adminClient, companyId, body.wa_number_id ?? null, body.template.name, language.code,
      );
      const components = headerComponent
        ? [headerComponent, ...((componentiBase as unknown[]) ?? [])]
        : componentiBase;
      payload.template = {
        name: body.template.name,
        language,
        ...(components && (components as unknown[]).length ? { components } : {}),
      };
      // Nella conversazione si salva il messaggio come lo legge il cliente,
      // non l'etichetta del modello.
      logContent = (await testoDelModelloInviato(
        adminClient, companyId, body.wa_number_id ?? null, body.template.name, language.code, components,
      )) ?? `[Template: ${body.template.name}]`;
    }

    // ── Credito ──────────────────────────────────────────────────────────
    // Qui passano il bot, i promemoria, le notifiche, i report e il primo
    // contatto sui lead: era l'unico percorso che non guardava il saldo.
    // Si addebita PRIMA di consegnare a Meta — vedi _shared/whatsappCredits.ts
    // per il perché — e si rimborsa se il messaggio non parte davvero.
    if (body.idempotency_key != null && (typeof body.idempotency_key !== "string" || !body.idempotency_key.trim() || body.idempotency_key.length > 200)) {
      return new Response(JSON.stringify({ error: "invalid_idempotency_key" }), { status: 400, headers: jsonHeaders });
    }
    await assertOperationsSendApproval(adminClient, companyId, body.commercialQueueId, body.operationsApprovalToken, { to, type, text: logContent, contact_id: body.contact_id, wa_number_id: body.wa_number_id, sender_graph_id: phoneNumberId });
    if (body.idempotency_key?.startsWith("wa-care:")) {
      const gate = await adminClient.rpc("wa_care_ready", {
        p_company: companyId, p_line: body.wa_number_id, p_contact: body.contact_id,
        p_message: body.idempotency_key.slice("wa-care:".length), p_phone: to, p_text: logContent,
      });
      if (gate.error || gate.data !== true) {
        return new Response(JSON.stringify({success:false,code:"care_review_required"}), {status: gate.error ? 503 : 409,headers:jsonHeaders});
      }
    }
    operationDb = adminClient;
    operation = await claimWhatsAppOperation(adminClient, companyId, "send", commercialWhatsAppOperationKey(body.commercialQueueId,body.idempotency_key) ?? crypto.randomUUID(),
      canonicalJson({ payload, number: body.wa_number_id ?? null, phoneNumberId }),
      { ...(commercial.scope?{}:{to,content_text:logContent}), type, wa_number_id: body.wa_number_id ?? null, from_phone: fromPhoneForLog });
    if (operation.replay) return new Response(JSON.stringify(operation.replay), { status: 200, headers: jsonHeaders });
    await assertCommercialMessageSend(adminClient,commercialInput);
    if (actualActorId) await assertWhatsAppMetaAttempt(adminClient, companyId, actualActorId, operation, body.wa_number_id ?? null, phoneNumberId, to);
    const credito = await addebitaMessaggioWhatsApp(
      adminClient,
      companyId,
      commercial.scope?`Messaggio WhatsApp (${type})`:`Messaggio WhatsApp (${type}) verso ${to}`,
      { ...(commercial.scope?{}:{to}), type, wa_number_id: body.wa_number_id ?? null },
      operation,
    );
    if (!credito.consentito) {
      await finishWhatsAppOperation(adminClient, operation, "rejected", { success: false, code: credito.codice });
      return new Response(
        JSON.stringify({
          error: credito.codice ?? "insufficient_credits",
          message: credito.messaggio,
          saldo_eur: credito.saldo,
        }),
        { status: credito.codice === "whatsapp_disabled" ? 403 : 402, headers: jsonHeaders },
      );
    }

    await assertCommercialMessageSend(adminClient,commercialInput);
    if (actualActorId) await assertWhatsAppMetaAttempt(adminClient, companyId, actualActorId, operation, body.wa_number_id ?? null, phoneNumberId, to);
    await assertOperationsSendApproval(adminClient, companyId, body.commercialQueueId, body.operationsApprovalToken, { to, type, text: logContent, contact_id: body.contact_id, wa_number_id: body.wa_number_id, sender_graph_id: phoneNumberId });
    providerAttempted = true;
    const metaRes = await fetch(
      `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25_000),
      },
    );

    const metaResult = await metaRes.json();
    const outcome = metaSendOutcome(metaRes.status, metaResult);
    if (outcome.kind === "rejected") {
      console.error("[whatsapp-send] Meta API error:", metaRes.status, metaResult.error?.code);
      // Il messaggio non è partito: il credito torna indietro.
      await finishWhatsAppOperation(adminClient, operation, "rejected", { success: false, meta_error: commercial.scope?{code:metaResult.error?.code}:metaResult.error ?? null });
      return new Response(
        JSON.stringify({
          error: commercial.scope?"Errore invio WhatsApp":metaResult.error?.message || "Errore invio WhatsApp",
          meta_error: commercial.scope?{code:metaResult.error?.code}:metaResult.error,
        }),
        { status: 502, headers: jsonHeaders },
      );
    }

    if (outcome.kind === "unknown") {
      await finishWhatsAppOperation(adminClient, operation, "unknown", { success: false, code: "delivery_unknown" });
      console.error("[whatsapp-send] Invio con esito sconosciuto; verificare prima di riprovare", { company_id: companyId, status: metaRes.status });
      return new Response(JSON.stringify({
        success: false,
        code: "delivery_unknown",
        error: "Esito dell'invio non confermato. Verifica la conversazione prima di riprovare.",
      }), { status: 502, headers: jsonHeaders });
    }
    const metaMessageId = outcome.messageId;
    await finishWhatsAppOperation(adminClient, operation, "completed", { success: true, meta_message_id: metaMessageId }, metaMessageId);

    if (logMessage || commercial.scope || commercialInput.opportunityId || commercialInput.calendarId) {
      // Il contatto indicato da chi invia vale solo se è di questa azienda;
      // altrimenti lo trova il database dal numero
      // (trg_whatsapp_messages_collega_contatto).
      let contattoId: string | null = commercial.contactId;
      if (body.contact_id) {
        const { data: contatto } = await adminClient
          .from("marketing_contacts")
          .select("id")
          .eq("id", body.contact_id)
          .eq("company_id", companyId)
          .maybeSingle();
        contattoId = (contatto as { id?: string } | null)?.id ?? null;
      }
      const { error: logErr } = await adminClient
        .from("whatsapp_messages")
        .insert({
          company_id: companyId,
          ...commercialMessageColumns(commercial.scope),...commercialManualMessageColumns(commercialInput),
          commercial_source_queue_id:body.commercialQueueId??null,
          commercial_reply_to_id:body.reply_to_id??null,
          wa_number_id: body.wa_number_id ?? null,
          wa_message_id: metaMessageId,
          direction: "outbound",
          from_phone: fromPhoneForLog,
          to_phone: to,
          message_type: type,
          content_text: logContent,
          processing_status: "processed",
          processed_at: new Date().toISOString(),
          ...(ticketCitato ? { linked_record_type: "tickets", linked_record_id: ticketCitato } : {}),
          ...(contattoId ? { contact_id: contattoId } : {}),
        });

      if (logErr) {
        console.error("[whatsapp-send] Log insert error:", logErr);
      }
    }

    return new Response(
      JSON.stringify({ success: true, meta_message_id: metaMessageId }),
      { status: 200, headers: jsonHeaders },
    );
  } catch (err: unknown) {
    if (err instanceof WhatsAppPermissionError) {
      if (operation && operationDb && !operation.replay && !providerAttempted) {
        try { await finishWhatsAppOperation(operationDb, operation, "rejected", { success: false, code: "authorization_changed_before_post" }); } catch { return new Response(JSON.stringify({ error: "Impossibile verificare i permessi" }), { status: 503, headers: jsonHeaders }); }
      }
      return new Response(JSON.stringify({ error: err.message }), { status: err.status, headers: jsonHeaders });
    }
    if(err instanceof CommercialMessageDenied){if(operation&&operationDb&&!operation.replay&&!providerAttempted)await finishWhatsAppOperation(operationDb,operation,"rejected",{success:false,code:'commercial_revoked'});return new Response(JSON.stringify({error:err.message}),{status:403,headers:jsonHeaders});}
    if (operation && operationDb && !operation.replay) {
      try { await finishWhatsAppOperation(operationDb, operation, "unknown", { success: false, code: "delivery_unknown" }); }
      catch { /* Persisted running state blocks a second provider attempt. */ }
    }
    if (err instanceof WhatsAppOperationError) {
      return new Response(JSON.stringify({ success: false, code: err.code,
        error: "Invio già in corso o da verificare. Controlla la conversazione prima di riprovare." }),
        { status: err.code === "operation_store_unavailable" ? 503 : 409, headers: jsonHeaders });
    }
    const message = err instanceof Error ? err.message : "Errore interno del server";
    console.error("[whatsapp-send] Error:", err);
    if (providerAttempted) {
      return new Response(JSON.stringify({
        success: false, code: "delivery_unknown",
        error: "Esito dell'invio non confermato. Verifica la conversazione prima di riprovare.",
      }), { status: 502, headers: jsonHeaders });
    }
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: {
        ...getCorsHeaders(req),
        "Content-Type": "application/json",
      },
    });
  }
});
