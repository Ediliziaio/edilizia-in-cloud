import { assertSmsSend, assertSmsStatus, SmsActionDenied, SmsAuthorizationUnavailable } from "../_shared/authorizationSms.ts";
import {runCommercialSmsOperation,commercialSmsBodyHash,CommercialSmsProviderRejected} from "../_shared/commercialSmsDelivery.ts";
import {assertCommercialMessageSend,commercialMessageColumns,commercialManualMessageColumns,CommercialMessageDenied} from '../_shared/commercialMessaging.ts';
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decrypt, encrypt, getEncryptionKey } from "../_shared/encryption.ts";
import { getCompanyBillingConfig } from "../_shared/billingConfig.ts";

import { getCorsHeaders } from "../_shared/headers.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
import { amministraAzienda } from "../_shared/amministraAzienda.ts";
const TELNYX_BASE = "https://api.telnyx.com/v2";

/** Confronto timing-safe per stringhe (prevenzione timing attack su secret) */
function timingSafeEqual(a: string, b: string): boolean {
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

/**
 * L'utente è amministratore della sua azienda? (21/09/2026 — «Numeri di
 * telefono»: comprare o rilasciare un numero costa un canone mensile vero;
 * prima nessuna funzione lo controllava, e chiunque aprisse la pagina delle
 * impostazioni poteva farlo. Florin: «solo chi è amministratore può farlo».)
 */
// deno-lint-ignore no-explicit-any
async function isCompanyAdmin(admin: any, userId: string): Promise<boolean> {
  const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", userId);
  return (roles ?? []).some((r: { role: string }) => r.role === "company_admin");
}

// deno-lint-ignore no-explicit-any
async function isSuperAdmin(admin: any, userId: string): Promise<boolean> {
  const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", userId);
  return (roles ?? []).some((r: { role: string }) => r.role === "super_admin");
}

serveConMetriche("telnyx-proxy", async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    let isServiceCall = false;
    let companyId: string | null = null;
    let userId: string | null = null;

    // SEC-015: verifica autenticazione in ordine di preferenza
    const cronSecret = Deno.env.get("INTERNAL_CRON_SECRET");
    const requestCronSecret = req.headers.get("x-cron-secret");

    if (requestCronSecret !== null) {
      // 1) Service call via INTERNAL_CRON_SECRET (metodo preferito)
      if (!cronSecret || !timingSafeEqual(requestCronSecret, cronSecret)) {
        return json({ error: "Unauthorized" }, 401);
      }
      isServiceCall = true;
    } else {
      // 2) Bearer token: JWT utente oppure service role key (backward compat)
      const authHeader = req.headers.get("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return json({ error: "Unauthorized" }, 401);
      }

      const token = authHeader.replace("Bearer ", "");

      // Backward compat: service role key come Bearer (timing-safe)
      if (timingSafeEqual(token, serviceRoleKey)) {
        isServiceCall = true;
      } else {
        // JWT utente normale
        const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
          global: { headers: { Authorization: authHeader } },
        });
        const { data: { user }, error: userErr } = await userClient.auth.getUser();
        if (userErr || !user) return json({ error: "Unauthorized" }, 401);
        userId = user.id;

        const { data: profile } = await adminClient
          .from("profiles")
          .select("company_id")
          .eq("id", user.id)
          .single();

        companyId = profile?.company_id;
        if (!companyId) return json({ error: "Nessuna azienda associata" }, 403);
      }
    }

    const body = await req.json();
    const { action, payload } = body;

    if (!isServiceCall && ["send_sms", "get_sms_status"].includes(action) && body.company_id && userId) {
      // The requested tenant is checked against the real user/membership by a
      // service-only RPC; source/sender checks below remain authoritative.
      if (action === "send_sms") await assertSmsSend(adminClient, body.company_id, userId);
      companyId = body.company_id;
    }
    // Per service call il company_id arriva nel body
    if (isServiceCall && body.company_id) {
      companyId = body.company_id;
    }

    const encKey = getEncryptionKey();

    // Handle save_settings before loading telnyx settings (chicken-egg)
    if (action === "save_settings") {
      // SICUREZZA: solo super_admin può sovrascrivere le credenziali Telnyx
      // platform-wide. Prima mancava il check → qualunque utente autenticato
      // poteva ribaltare le chiavi della piattaforma.
      if (!isServiceCall) {
        // Serve user.id per verificare il ruolo
        const authHeader = req.headers.get("Authorization");
        if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
        const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
          global: { headers: { Authorization: authHeader } },
        });
        const { data: { user } } = await userClient.auth.getUser();
        if (!user) return json({ error: "Unauthorized" }, 401);
        const { data: roleRow } = await adminClient
          .from("user_roles")
          .select("role")
          .eq("user_id", user.id)
          .eq("role", "super_admin")
          .maybeSingle();
        if (!roleRow) {
          return json({ error: "Solo super_admin può modificare le impostazioni Telnyx" }, 403);
        }
      }

      const upsertData: Record<string, unknown> = {
        messaging_profile_id: payload.messaging_profile_id || null,
        connection_id: payload.connection_id || null,
        is_active: payload.is_active ?? true,
        updated_at: new Date().toISOString(),
      };
      if (payload.api_key) {
        upsertData.api_key_encrypted = await encrypt(payload.api_key, encKey);
      }
      if (payload.webhook_signing_secret) {
        upsertData.webhook_signing_secret_encrypted = await encrypt(payload.webhook_signing_secret, encKey);
      }

      if (payload.existing_id) {
        const { error: updErr } = await adminClient
          .from("telnyx_settings")
          .update(upsertData)
          .eq("id", payload.existing_id);
        if (updErr) return json({ error: `Update Telnyx: ${updErr.message}` }, 500);
      } else {
        if (!upsertData.api_key_encrypted) {
          return json({ error: "API Key obbligatoria per la prima configurazione" }, 400);
        }
        const { error: insErr } = await adminClient.from("telnyx_settings").insert(upsertData);
        if (insErr) return json({ error: `Insert Telnyx: ${insErr.message}` }, 500);
      }
      return json({ success: true });
    }

    // Load Telnyx settings (tabella). Fallback ai secret di ambiente quando la
    // tabella non è popolata: stessa identità Telnyx usata dalle funzioni SMS,
    // così l'acquisto/ricerca numeri funziona anche senza riga in telnyx_settings.
    const { data: tableSettings } = await adminClient
      .from("telnyx_settings")
      .select("*")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    const envApiKey = Deno.env.get("TELNYX_API_KEY") ?? "";
    const telnyxSettings = tableSettings ?? (envApiKey ? {
      api_key_encrypted: null as string | null,
      messaging_profile_id: Deno.env.get("TELNYX_MESSAGING_PROFILE_ID") ?? null,
      connection_id: Deno.env.get("TELNYX_WEBRTC_CONNECTION_ID") ?? null,
    } : null);

    if (!telnyxSettings) {
      return json({ error: "Telnyx non configurato. Configurare le credenziali nelle impostazioni piattaforma o il secret TELNYX_API_KEY." }, 500);
    }

    const apiKey = telnyxSettings.api_key_encrypted
      ? await decrypt(telnyxSettings.api_key_encrypted, encKey)
      : envApiKey;
    if (!apiKey) return json({ error: "Chiave API Telnyx non valida" }, 500);

    let result: unknown;

    switch (action) {
      case "list_available_numbers": {
        const country = payload?.country_code || "IT";
        const prefix = payload?.prefix || "";
        const limit = payload?.limit || 20;

        const params = new URLSearchParams({
          "filter[country_code]": country,
          "filter[limit]": String(limit),
          "filter[features][]": "sms",
        });
        if (prefix) params.set("filter[national_destination_code]", prefix);

        const res = await telnyxFetch(`/available_phone_numbers?${params}`, "GET", apiKey);
        result = { numbers: res?.data || [] };
        break;
      }

      case "buy_number": {
        if (!payload?.phone_number) throw new Error("phone_number richiesto");

        // ── SOLO L'AMMINISTRATORE (21/09/2026) ──
        // Comprare un numero apre un canone mensile vero. Prima bastava
        // aprire la pagina Telefonia (nessun controllo qui né nella riga
        // che scriveva su virtual_phone_numbers): ristretto all'amministratore,
        // come chiesto da Florin. Le service-call interne restano consentite.
        if (!isServiceCall && userId && !(await isCompanyAdmin(adminClient, userId))) {
          return json({ error: "Solo un amministratore dell'azienda può acquistare un numero." }, 403);
        }

        // ── GATE NORMATIVO (server-side, non aggirabile dalla UI) ──
        // Un'azienda può acquistare un numero SOLO se i suoi dati normativi sono
        // APPROVATI: così la titolarità/responsabilità è sua. Le service-call
        // interne (automazioni) restano consentite.
        if (!isServiceCall && companyId) {
          const { data: comp } = await adminClient
            .from("company_telephony_compliance")
            .select("stato")
            .eq("company_id", companyId)
            .maybeSingle();
          if (comp?.stato !== "approvato") {
            return json({
              error: "Acquisto bloccato: i Dati normativi dell'azienda non sono ancora approvati. Completali in Impostazioni → Telefonia.",
            }, 403);
          }
        }

        const orderBody: Record<string, unknown> = {
          phone_numbers: [{ phone_number: payload.phone_number }],
        };
        if (telnyxSettings.messaging_profile_id) {
          orderBody.messaging_profile_id = telnyxSettings.messaging_profile_id;
        }
        if (telnyxSettings.connection_id) {
          orderBody.connection_id = telnyxSettings.connection_id;
        }

        const res = await telnyxFetch("/number_orders", "POST", apiKey, orderBody);

        // Save to ai_agent_phone_numbers if agent_id provided
        if (payload.agent_id && companyId) {
          await adminClient.from("ai_agent_phone_numbers").insert({
            agent_id: payload.agent_id,
            company_id: companyId,
            phone_number: payload.phone_number,
            provider: "telnyx",
            telnyx_phone_id: res?.data?.phone_numbers?.[0]?.id || null,
            monthly_cost_eur: payload.monthly_cost || 0,
            label: payload.label || null,
            telnyx_connection_id: telnyxSettings.connection_id || null,
          });
        }

        result = { order: res?.data, phone_number: payload.phone_number };
        break;
      }

      case "list_numbers": {
        // L'account Telnyx è uno solo per tutta la piattaforma: qui escono i
        // numeri di TUTTE le aziende. Lo usa solo la prova di connessione delle
        // impostazioni piattaforma (26/09/2026: prima bastava aver fatto login).
        if (!isServiceCall && !(userId && await isSuperAdmin(adminClient, userId))) {
          return json({ error: "Solo il super admin può elencare i numeri della piattaforma." }, 403);
        }
        const params = new URLSearchParams({ "page[size]": "100" });
        const res = await telnyxFetch(`/phone_numbers?${params}`, "GET", apiKey);
        result = { numbers: res?.data || [] };
        break;
      }

      case "release_number": {
        if (!payload?.phone_number_id) throw new Error("phone_number_id richiesto");

        // Solo l'amministratore DELL'AZIENDA A CUI IL NUMERO APPARTIENE
        // (26/09/2026). L'account Telnyx è uno per tutta la piattaforma: prima
        // bastava essere amministratore di un'azienda qualsiasi per rilasciare
        // il numero di un'altra, conoscendone l'id. Il numero si riconosce dalle
        // righe che lo registrano (virtual_phone_numbers, ai_agent_phone_numbers).
        let aziendaDelNumero: string | null = null;
        if (!isServiceCall) {
          const [{ data: virtuali }, { data: agenti }] = await Promise.all([
            adminClient.from("virtual_phone_numbers").select("company_id").eq("telnyx_phone_id", payload.phone_number_id),
            adminClient.from("ai_agent_phone_numbers").select("company_id").eq("telnyx_phone_id", payload.phone_number_id),
          ]);
          const proprietarie = [...new Set(
            [...(virtuali ?? []), ...(agenti ?? [])]
              .map((r: { company_id: string | null }) => r.company_id)
              .filter((c: string | null): c is string => !!c),
          )];
          if (proprietarie.length !== 1) {
            return json({ error: "Numero non trovato fra quelli della tua azienda." }, 404);
          }
          aziendaDelNumero = proprietarie[0];
          if (!userId || !(await amministraAzienda(adminClient, userId, aziendaDelNumero))) {
            return json({ error: "Solo un amministratore dell'azienda può rilasciare un numero." }, 403);
          }
        }

        await telnyxFetch(`/phone_numbers/${payload.phone_number_id}`, "DELETE", apiKey);

        // Remove from local DB (solo le righe dell'azienda del numero, se si sa)
        if (payload.phone_number_id) {
          let cancella = adminClient
            .from("ai_agent_phone_numbers")
            .delete()
            .eq("telnyx_phone_id", payload.phone_number_id);
          const azienda = aziendaDelNumero ?? companyId;
          if (azienda) cancella = cancella.eq("company_id", azienda);
          await cancella;
        }

        result = { success: true };
        break;
      }

      case "send_sms": {
        if (!payload?.to || !payload?.body) throw new Error("to e body richiesti");

        // Check billing override for SMS
        if (companyId) {
          const smsBilling = await getCompanyBillingConfig(adminClient, companyId, "sms");
          if (!smsBilling.isEnabled) {
            return json({ error: "Servizio SMS disabilitato per questa azienda" }, 403);
          }
        }

        const from = payload.from || null;

        // If no from number, find a company number
        let fromNumber = from;
        if (!fromNumber && companyId) {
          const { data: phoneNum } = await adminClient
            .from("ai_agent_phone_numbers")
            .select("phone_number")
            .eq("company_id", companyId)
            .eq("provider", "telnyx")
            .limit(1)
            .maybeSingle();
          fromNumber = phoneNum?.phone_number;
        }

        if (!fromNumber) throw new Error("Nessun numero mittente disponibile");
        if(!companyId)return json({error:"Azienda richiesta"},400);
        fromNumber=String(fromNumber).trim();
        const senderOwned=async()=>{const r=await adminClient.from("ai_agent_phone_numbers").select("phone_number").eq("company_id",companyId).eq("provider","telnyx").eq("phone_number",fromNumber).maybeSingle();return !r.error&&!!r.data;};
        if(!await senderOwned())return json({error:"Numero mittente non disponibile per questa azienda"},403);

        const smsBody: Record<string, unknown> = {
          from: fromNumber,
          to: payload.to.replace(/[^0-9+]/g, ""),
          text: payload.body,
          type: "SMS",
        };
        if (telnyxSettings.messaging_profile_id) {
          smsBody.messaging_profile_id = telnyxSettings.messaging_profile_id;
        }

        if(!companyId) return json({error:"Azienda richiesta"},400);
        const commercialInput={companyId,channel:'sms' as const,queueId:body.commercialQueueId,renderFence:body.commercialRenderFence,opportunityId:body.commercialOpportunityId,calendarId:body.commercialCalendarId,replyToId:payload.reply_to_id,contactId:payload.contact_id,to:payload.to,actorId:userId,internal:isServiceCall};
        if (!isServiceCall && userId) await assertSmsSend(adminClient, companyId, userId);
        const commercial=await assertCommercialMessageSend(adminClient,commercialInput);
        const beforeSend=async()=>{if(!isServiceCall&&userId)await assertSmsSend(adminClient,companyId!,userId);if(!await senderOwned())throw new CommercialMessageDenied();return await assertCommercialMessageSend(adminClient,commercialInput);};
        const delivery=body.commercialQueueId&&isServiceCall
          ? await runCommercialSmsOperation(adminClient,{companyId,queueId:body.commercialQueueId,renderFence:body.commercialRenderFence,to:payload.to,bodyHash:await commercialSmsBodyHash(smsBody),providerBody:smsBody},beforeSend,(restricted)=>telnyxFetch("/messages","POST",apiKey,smsBody,restricted?15000:undefined))
          : await (async()=>{await beforeSend();const response=await telnyxFetch("/messages","POST",apiKey,smsBody);return {kind:"sent" as const,providerId:response?.data?.id??null,response,duplicate:false,restricted:false};})();
        if(delivery.kind!=="sent")return json({error:delivery.error,operation_id:delivery.operationId,commercial_delivery_unknown:delivery.kind==="held",requires_review:delivery.kind==="held"},delivery.kind==="held"?409:502);

        // A replay of a durable provider receipt must not create another CRM log.
        if (companyId&&!delivery.duplicate&&!delivery.restricted) {
          await adminClient.from("sms_logs").insert({
            company_id: companyId,
            contact_id: commercial.contactId,
            ...commercialMessageColumns(commercial.scope),...commercialManualMessageColumns(commercialInput),
            commercial_source_queue_id:body.commercialQueueId??null,
            commercial_reply_to_id:payload.reply_to_id??null,
            direction: "outbound",
            from_number: fromNumber,
            to_number: payload.to,
            body: payload.body,
            status: "queued",
            telnyx_message_id: delivery.providerId || null,
            automation_id: payload.automation_id || null,
          });
        }

        result = { success: true, message_id: delivery.providerId, already_sent:delivery.duplicate };
        break;
      }

      case "get_sms_status": {
        if (!payload?.message_id) throw new Error("message_id richiesto");
        if (!isServiceCall && userId) {
          if (!companyId) return json({ error: "Azienda richiesta" }, 400);
          await assertSmsStatus(adminClient, companyId, userId, payload.message_id);
        }
        const res = await telnyxFetch(`/messages/${payload.message_id}`, "GET", apiKey);
        result = res?.data || {};
        break;
      }

      default:
        return json({ error: `Azione non supportata: ${action}` }, 400);
    }

    return json(result);
  } catch (err: unknown) {
    if(err instanceof SmsActionDenied || err instanceof SmsAuthorizationUnavailable)return json({error:err.message},err instanceof SmsActionDenied?403:503);
    if(err instanceof CommercialMessageDenied)return json({error:err.message},403);
    const message = err instanceof Error ? err.message : "Errore interno";
    console.error("telnyx-proxy error:", message);
    return json({ error: message }, 500);
  }
});

// --- Helpers ---

async function telnyxFetch(path: string, method: string, apiKey: string, body?: unknown, timeoutMs?:number) {
  const opts: RequestInit = {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
  };
  if (body && method !== "GET") opts.body = JSON.stringify(body);

  const controller=timeoutMs?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):undefined;
  if(controller)opts.signal=controller.signal;
  try{
    const res = await fetch(`${TELNYX_BASE}${path}`, opts);
    if (!res.ok) {
      const text = await res.text();
      throw (res.status>=400&&res.status<500&&![408,409,425].includes(res.status) ? new CommercialSmsProviderRejected(`Telnyx API error ${res.status}: ${text}`) : new Error(`Telnyx API error ${res.status}: ${text}`));
    }
    if (res.status === 204) return null;
    return await res.json();
  }finally{if(timer!==undefined)clearTimeout(timer);}
}
