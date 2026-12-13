// parse-rapportino-ai — Edge Function EiC
// Riceve audio URL dallo storage, trascrive con Whisper (OpenAI),
// poi estrae dati strutturati con GPT-4o mini.
//
// Input JSON: { audio_url, audio_path, order_id?, duration_sec }
// Output JSON: { trascrizione, dati_estratti, rapportino_id }

import { normalizeVoiceProposal, type DatiEstratti } from "../../../shared/campo/voiceProposal.ts";
import { registerSafetyAlert } from "./safetyAlert.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchWithTimeout } from "../_shared/fetchWithTimeout.ts";
import { requireCompanyAccess } from "../_shared/auth.ts";
import { chargeAndLogDirect, estimateWhisperCostUsd } from "../_shared/ai-provider/directApi.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { creditDecisionResponse, precheckCreditoAudio } from "../_shared/quoteCreditGuard.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";

// Rate limiting: max 20 rapportini/giorno per operaio
const MAX_RAPPORTINI_GIORNO = 20;

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-azienda-scheda",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface RequestPayload {
  company_id?: string;
  operation_id?: string;
  work_day?: string;
  audio_sha256?: string;
  audio_url?: string;
  audio_path?: string;
  order_id?: string | null;
  duration_sec?: number;
}

const EXTRACTION_PROMPT = `Sei un assistente che estrae dati strutturati da trascrizioni vocali
di operai edili italiani che descrivono il loro lavoro giornaliero.

ATTENZIONE: l'operaio potrebbe parlare in italiano, rumeno, albanese, arabo o altre lingue.
Se non in italiano: TRADUCI mentalmente e estrai i dati in italiano.

Dalla trascrizione, estrai ESCLUSIVAMENTE un JSON con questi campi:
{
  "ore_lavorate": numero (ore decimali, es 8 o 7.5),
  "lavorazione": stringa breve descrive tipo lavoro,
  "materiali": array di {nome: string, quantita: number, unita: string},
  "team_presenti": array di nomi/ruoli operai presenti in cantiere,
  "note": stringa con osservazioni generali,
  "sicurezza_alert": {
    "rilevato": boolean,
    "tipo": "near_miss" | "infortunio" | "dpi_mancante" | "ponteggio_non_a_norma" | "altro" | null,
    "descrizione": "string descrittiva | null",
    "gravita": "bassa" | "media" | "alta" | null
  },
  "incidenti_segnalati": array di stringhe (eventi imprevisti, danni, ritardi),
  "qualita_auto_valutazione": "ottima" | "buona" | "da_rivedere" | null,
  "lingua_originale": "it" | "ro" | "sq" | "ar" | "en" | "altro"
}

REGOLE CRITICHE:
- Se l'operaio dice cose tipo "quasi mi cadeva", "mi sono fatto male", "ponteggio traballa", "senza casco" → sicurezza_alert.rilevato=true
- Se dice "abbiamo finito ma c'è un problema" → incidenti_segnalati
- Materiali: solo quelli ESPLICITAMENTE menzionati con quantità (es. "ho usato 20 sacchi cemento")
- Rispondi SOLO con il JSON, senza markdown, senza testo extra
- Se un campo non è chiaro nella trascrizione, usa null (non ometter la chiave)`;

/** Tetto alla durata dichiarata dal client, usata solo se Whisper non dà la sua. */
const DURATA_DICHIARATA_MAX_SEC = 15 * 60;

async function transcribeAudio(audioBytes: Uint8Array, mimeType: string, misura?: { durata: number | null }): Promise<string> {
  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY non configurata");
  }

  const form = new FormData();
  const audioBuffer = audioBytes.buffer.slice(
    audioBytes.byteOffset,
    audioBytes.byteOffset + audioBytes.byteLength,
  ) as ArrayBuffer;
  const blob = new Blob([audioBuffer], { type: mimeType });
  const ext = mimeType.includes("mp4") || mimeType.includes("m4a") ? "m4a" : "webm";
  form.append("file", blob, `audio.${ext}`);
  form.append("model", "whisper-1");
  form.append("language", "it");
  // verbose_json: la durata la misura Whisper (15/11/2026: prima si addebitava
  // sulla durata mandata dal client).
  form.append("response_format", "verbose_json");

  // P2-5: Whisper può essere lento (file audio lunghi). Timeout 60s.
  const response = await fetchWithTimeout("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: form,
    timeoutMs: 60_000,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Whisper error ${response.status}: ${errText}`);
  }

  const grezzo = await response.text();
  let corpo: { text?: string; duration?: number } = { text: grezzo };
  try {
    const j = JSON.parse(grezzo);
    if (j && typeof j === "object" && typeof j.text === "string") corpo = j;
  } catch { /* formato testo */ }
  if (misura && typeof corpo.duration === "number" && corpo.duration > 0) misura.durata = corpo.duration;
  return (corpo.text ?? "").trim();
}

async function extractStructuredData(
  trascrizione: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  companyId: string,
  userId: string,
  orderContext?: string,
  sourceKey?: string | null,
): Promise<DatiEstratti> {
  if (!trascrizione || trascrizione.length < 5) return {};

  // Migrato ad aiRouter (task rapportino_parse → deepseek-v3.1) — charged + ledger
  try {
    const { aiRouterComplete } = await import("../_shared/aiRouter.ts");
    const userMessage = orderContext
      ? `CONTESTO COMMESSA: ${orderContext}\n\nTRASCRIZIONE OPERAIO:\n${trascrizione}`
      : trascrizione;
    const idempotencyKey = await buildStableAiIdempotencyKey("rapportino_parse", [
      companyId,
      userId,
      sourceKey ?? null,
      orderContext ?? null,
      trascrizione,
    ]);

    const result = await aiRouterComplete({
      supabase: supabaseAdmin,
      taskKey: "rapportino_parse",
      messages: [
        { role: "system", content: EXTRACTION_PROMPT },
        { role: "user", content: userMessage },
      ],
      params: { temperature: 0.1, max_tokens: 1500 },
      responseFormat: { type: "json_object" },
      companyId,
      userId,
      idempotencyKey,
    });
    try {
      return normalizeVoiceProposal({ dati_estratti: JSON.parse(result.content) }).dati_estratti;
    } catch {
      console.warn("[parse-rapportino] JSON parse failed", {
        content_length: result.content?.length ?? 0,
      });
      return {};
    }
  } catch (err) {
    console.error("[parse-rapportino] aiRouter error", err instanceof Error ? err.message : String(err));
    return {};
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  // ─── Auth ──
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const jwt = authHeader.slice(7);
  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(jwt);

  if (authError || !user) {
    return jsonResponse({ error: "Invalid token" }, 401);
  }

  // Recupera company_id dal profilo
  const { data: profile, error: profError } = await supabaseAdmin
    .from("profiles")
    .select("company_id, first_name, last_name")
    .eq("id", user.id)
    .single();

  if (profError || !profile) {
    return jsonResponse({ error: "Profilo non trovato" }, 403);
  }

  const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {global:{headers:{Authorization:authHeader,...(req.headers.get("x-azienda-scheda")?{"x-azienda-scheda":req.headers.get("x-azienda-scheda")!}:{})}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:effectiveCompany,error:companyError}=await userClient.rpc("get_effective_company_id");
  if(companyError || !effectiveCompany)return jsonResponse({error:"Azienda corrente non verificabile"},403);
  const companyId = effectiveCompany as string;
  if (!companyId) {
    return jsonResponse({ error: "Nessuna azienda associata" }, 400);
  }
  await requireCompanyAccess(supabaseAdmin, user.id, companyId, corsHeaders);
  // ─── Parse body ──
  let payload: RequestPayload;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  if(payload.company_id && payload.company_id!==companyId)return jsonResponse({error:"Azienda non corrispondente"},403);
  if(!payload.operation_id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.operation_id) || !payload.work_day || !/^\d{4}-\d{2}-\d{2}$/.test(payload.work_day) || !payload.audio_sha256 || !/^[a-f0-9]{64}$/.test(payload.audio_sha256))return jsonResponse({error:"Identità durevole della registrazione mancante"},400);
  if (!payload.audio_path) {
    return jsonResponse({ error: "audio_path mancante" }, 400);
  }
  if (!payload.audio_path.startsWith(`${user.id}/`)) {
    return jsonResponse({ error: "audio_path fuori scope utente" }, 403);
  }
  if (!payload.duration_sec || payload.duration_sec < 3 || payload.duration_sec>180) {
    return jsonResponse({ error: "Registrazione troppo breve" }, 400);
  }

  let verifiedOrderId: string | null = null;
  if (payload.order_id) {
    const { data: orderCheck, error: orderCheckError } = await supabaseAdmin
      .from("orders")
      .select("id")
      .eq("id", payload.order_id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (orderCheckError || !orderCheck) {
      return jsonResponse({ error: "Commessa non accessibile per questa azienda" }, 403);
    }
    verifiedOrderId = orderCheck.id as string;
  }

  const manifest={audio_path:payload.audio_path,audio_sha256:payload.audio_sha256,duration_sec:payload.duration_sec};
  const {data:receipt,error:receiptError}=await userClient.rpc("campo_voce_ricevuta",{p_company:companyId,p_operation:payload.operation_id});
  if(receiptError)return jsonResponse({error:"Ricevuta vocale non verificabile"},403);
  if(receipt?.stato==="completed"){
    if(receipt.order_id!==verifiedOrderId || receipt.giorno!==payload.work_day || receipt.manifest?.audio_path!==manifest.audio_path || receipt.manifest?.audio_sha256!==manifest.audio_sha256 || receipt.manifest?.duration_sec!==manifest.duration_sec)return jsonResponse({error:"Operazione già usata con dati diversi"},409);
    return jsonResponse(receipt.result);
  }
  if(receipt?.stato!=="new")return jsonResponse({error:"Elaborazione già presa in carico: esito da verificare, nessun altro consumo avviato",operation_id:payload.operation_id},409);
  // 07/11/2026: carta e abbonamento PRIMA di Whisper, come le altre funzioni AI.
  // Senza, un'azienda senza carta faceva spendere OpenAI alla piattaforma.
  const pagamento = await gateAiPayment(supabaseAdmin, companyId, corsHeaders);
  if (pagamento) return pagamento;
  // 08/11/2026: anche il saldo, prima di scaricare l'audio e di chiamare Whisper:
  // con il credito a zero il costo di OpenAI restava alla piattaforma.
  const credito = await precheckCreditoAudio(supabaseAdmin, companyId);
  if (!credito.ok) return creditDecisionResponse(credito, corsHeaders);

  // Rate limiting: conta rapportini oggi
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const { count: todayCount } = await supabaseAdmin
    .from("rapportini_vocali")
    .select("id", { count: "exact", head: true })
    .eq("operaio_id", user.id)
    .gte("created_at", todayStart.toISOString());

  if ((todayCount ?? 0) >= MAX_RAPPORTINI_GIORNO) {
    return jsonResponse(
      { error: `Limite giornaliero raggiunto (${MAX_RAPPORTINI_GIORNO} rapportini)` },
      429,
    );
  }


  const {data:claim,error:claimError}=await userClient.rpc("campo_voce_avvia",{p_company:companyId,p_operation:payload.operation_id,p_order:verifiedOrderId,p_giorno:payload.work_day,p_manifest:manifest});
  if(claimError)return jsonResponse({error:"Registrazione non autorizzata o già modificata"},403);
  if(claim?.stato==="completed")return jsonResponse(claim.result);
  if(claim?.stato!=="claimed" || !claim.claim_token)return jsonResponse({error:"Registrazione già presa in carico: nessuna seconda trascrizione"},409);
  // ─── Download audio dallo storage ──
  const { data: audioBlob, error: downloadError } = await supabaseAdmin.storage
    .from("campo-audio")
    .download(payload.audio_path);

  if (downloadError || !audioBlob) {
    return jsonResponse(
      { error: "Impossibile scaricare l'audio dallo storage" },
      500,
    );
  }

  const audioBytes = new Uint8Array(await audioBlob.arrayBuffer());
  const mimeType = audioBlob.type || "audio/webm";

  const actualHash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",audioBytes))].map(n=>n.toString(16).padStart(2,"0")).join("");
  if(!audioBytes.length || !/^audio\//.test(mimeType) || audioBytes.length>10*1024*1024 || actualHash!==payload.audio_sha256)return jsonResponse({error:"Audio diverso dalla registrazione dichiarata"},409);
  const {data:providerClaim,error:providerError}=await userClient.rpc("campo_voce_provider_avvia",{p_company:companyId,p_operation:payload.operation_id,p_claim:claim.claim_token});
  if(providerError || providerClaim!==true)return jsonResponse({error:"Presa in carico non più valida: nessun consumo avviato"},409);
  // ─── Trascrizione ──
  let trascrizione = "";
  const misura: { durata: number | null } = { durata: null };
  try {
    trascrizione = await transcribeAudio(audioBytes, mimeType, misura);
  } catch (err) {
    console.error("Trascrizione fallita", err);
    // Non bloccante: salva comunque il rapportino in bozza
    return jsonResponse({error:"Trascrizione con esito non confermato: registrazione conservata, nessun retry automatico"},502);
  }
  if (trascrizione) {
    await chargeAndLogDirect({
      supabase: supabaseAdmin,
      company_id: companyId,
      task_kind: "parse_rapportino",
      model_used: "openai/whisper-1",
      // Durata misurata da Whisper; quella dichiarata solo come ripiego, con un
      // tetto (un rapportino a voce non dura più di 15 minuti).
      cost_usd_real: estimateWhisperCostUsd(misura.durata ?? (Math.min(Math.max(Number(payload.duration_sec) || 0, 0), DURATA_DICHIARATA_MAX_SEC) || null)),
      cost_is_estimated: misura.durata === null,
      metadata: {
        user_id: user.id,
        persona_key: "capocantiere",
        audio_path: payload.audio_path,
        audio_seconds: misura.durata ?? payload.duration_sec,
        audio_seconds_dichiarati: payload.duration_sec,
        file_size_bytes: audioBytes.byteLength,
        operation: "rapportino_audio_transcription",
      },
    });
  }

  // ─── Carica context commessa per arricchire estrazione ──
  let orderContext = "";
  if (verifiedOrderId) {
    try {
      const { data: order } = await supabaseAdmin
        .from("orders")
        .select("order_code, client_name, client_company, tipo_lavoro, indirizzo_lavori, work_description")
        .eq("id", verifiedOrderId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (order) {
        orderContext = `Commessa ${order.order_code} per ${order.client_name ?? order.client_company} — Tipo: ${order.tipo_lavoro ?? "n/d"} — Indirizzo: ${order.indirizzo_lavori ?? "n/d"} — Descrizione: ${(order.work_description ?? "").slice(0, 200)}`;
      }
    } catch { /* best-effort */ }
  }

  // ─── Estrazione dati strutturati ──
  const datiEstratti = trascrizione
    ? await extractStructuredData(
      trascrizione,
      supabaseAdmin,
      companyId,
      user.id,
      orderContext,
      payload.audio_path,
    )
    : {};

  // ─── Salva bozza su DB ──
  const { data: urlData } = supabaseAdmin.storage
    .from("campo-audio")
    .getPublicUrl(payload.audio_path);

  const {data:completed,error:completeError}=await userClient.rpc("campo_voce_concludi",{p_company:companyId,p_operation:payload.operation_id,p_claim:claim.claim_token,p_result:{trascrizione,dati_estratti:datiEstratti,audio_url:urlData.publicUrl}});
  if(completeError || !completed)return jsonResponse({error:"Salvataggio non confermato: verifica la ricevuta prima di riprovare"},409);
  // ─── Trigger sicurezza alert se rilevato ──
  const safetyAlertStatus = await registerSafetyAlert(datiEstratti.sicurezza_alert?.rilevato === true, async () => {
      const sa = datiEstratti.sicurezza_alert!;
      const sevMap: Record<string, "critical" | "warning" | "info"> = {
        alta: "critical", media: "warning", bassa: "info",
      };
      return await supabaseAdmin.rpc("silvio_create_alert", {
        p_company_id: companyId,
        p_alert_type: "safety_incident",
        p_severity: sevMap[sa.gravita ?? "media"] ?? "warning",
        p_title: `Sicurezza ${sa.tipo ?? "evento"}: ${profile.first_name ?? "operaio"} ${profile.last_name ?? ""}`.trim(),
        p_message: `${sa.descrizione ?? "Evento sicurezza segnalato in rapportino vocale"}.${orderContext ? " Commessa: " + orderContext.slice(0, 100) : ""}`,
        p_dedup_key: `safety:${companyId}:${user.id}:${payload.operation_id}:${sa.tipo ?? "altro"}`,
        p_target_user_id: null,
        p_cta_label: "Apri rapportino",
        p_cta_action: null,
        p_cta_payload: { rapportino_user_id: user.id, order_id: payload.order_id },
        p_source_type: "rapportino_vocale",
        p_source_id: verifiedOrderId,
        p_source_meta: { tipo: sa.tipo, gravita: sa.gravita },
        p_expires_at: null,
      });
  });
  if (safetyAlertStatus === "failed") console.warn("[parse-rapportino] safety alert not registered");

  // Only service_role records whether the actual alert RPC returned a receipt.
  const {data:finalResult,error:alertReceiptError}=await supabaseAdmin.rpc("campo_voce_avviso_stato",{p_company:companyId,p_user:user.id,p_operation:payload.operation_id,p_claim:claim.claim_token,p_stato:safetyAlertStatus});
  return jsonResponse(alertReceiptError ? completed : finalResult);

});
