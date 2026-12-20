import {regionPrompt} from "../../../shared/render-quality/regions.ts";
import {renderEvidence} from "../../../shared/render-quality/verdict.ts";
import {qualityAudit,checkBrief} from "../../../shared/render-quality/verdict.ts";
import { parametriQualitaRender, qualitaImmagineRender, tempoQaRender } from "../../../shared/render-quality/quality.ts";
// generate-bathroom-render — Edge Function EiC
// Render Bagno AI — pipeline unificata via OpenRouter + fallback OpenAI.

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import { requireAuth } from "../_shared/auth.ts";
import {
  describeFormatMismatch,
  detectImageDimensions,
  expectedOutputSize,
  orientationFromDimensions,
} from "../_shared/imageDimensions.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";
import { renderAIConsentito } from "../_shared/renderAINegato.ts";
import { deductRenderCreditSafe } from "../_shared/renderCreditDeduct.ts";
import { captureRealCost } from "../_shared/renderCost.ts";
import { prepareInputImage } from "../_shared/renderImage.ts";
import { editImage } from "../_shared/ai-provider/image.ts";
import type { ImageReferenceInput } from "../_shared/ai-provider/image.ts";
import { loadCatalogReferences } from "../_shared/renderCatalogReferences.ts";
import { buildSharedReferenceLegend, fetchSharedReferenceImages } from "../_shared/renderReferenceFetch.ts";
import { collectBathroomReferenceImages } from "../../../shared/render-references/bathroomReferences.ts";
import { callVisionQa, QA_BLOCCO_RICOMPOSIZIONE, QA_BLOCCO_RICOMPOSIZIONE_RESTYLING } from "../_shared/ai-provider/visionQa.ts";
import { analyzeScene } from "../_shared/ai-provider/sceneAnalysis.ts";
import { buildBathroomPrompt } from "../../../shared/render-bathroom/bathroomPromptBuilder.ts";
import { bathroomQaContext } from "../../../shared/render-bathroom/bathroomQa.ts";
import { rewriteDomainPrompt } from "../_shared/ai-provider/domainRewriter.ts";
import { BATHROOM_REWRITER_PROFILE } from "../_shared/ai-provider/bathroomRewriterProfile.ts";
import { normalizeBathroomSceneAnalysis } from "../../../shared/render-bathroom/bathroomSceneAnalysis.ts";
import type { BathroomPhotoMeta } from "../../../shared/render-bathroom/types.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const JSON_HEADERS = { ...CORS, "Content-Type": "application/json" };

type BathroomSessionRow = {
  id: string;
  company_id: string;
  stato: string | null;
  foto_originale_path: string | null;
  configurazione: Record<string, unknown> | null;
  analisi_bagno: Record<string, unknown> | null;
  tipo_intervento: string | null;
  render_result_url: string | null;
  provider_key: string | null;
  prompt_version: string | null;
};

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 120_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

declare const EdgeRuntime:
  | { waitUntil?: (promise: Promise<unknown>) => void }
  | undefined;

function acceptedRenderResponse(sessionId: string): Response {
  return jsonResponse({
    success: true,
    accepted: true,
    session_id: sessionId,
    status: "processing",
  }, 202);
}

function runInBackground(promise: Promise<unknown>) {
  if (
    typeof EdgeRuntime !== "undefined" &&
    typeof EdgeRuntime?.waitUntil === "function"
  ) {
    EdgeRuntime.waitUntil(promise);
    return;
  }

  promise.catch((err) => {
    console.error("[generate-bathroom-render] background fallback error:", err);
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}

function dataUrlToBytes(dataUrl: string): {
  bytes: Uint8Array;
  mimeType: string;
  extension: string;
} {
  const match = dataUrl.match(
    /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/,
  );
  if (!match) {
    throw new Error("Formato immagine provider non valido");
  }

  const mimeType = match[1];
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  const extension = mimeType.includes("png")
    ? "png"
    : mimeType.includes("webp")
    ? "webp"
    : mimeType.includes("jpeg") || mimeType.includes("jpg")
    ? "jpg"
    : "png";

  return { bytes, mimeType, extension };
}

async function downloadImageAsInlineData(imageUrl: string): Promise<{
  mimeType: string;
  base64: string;
  bytes: Uint8Array;
}> {
  const imgResp = await fetchWithTimeout(imageUrl, {}, 30_000);
  if (!imgResp.ok) {
    throw new Error(`Impossibile scaricare l'immagine (${imgResp.status})`);
  }

  const mimeType =
    (imgResp.headers.get("content-type") || "image/jpeg").split(";")[0] ||
    "image/jpeg";
  const imgBuffer = await imgResp.arrayBuffer();

  if (imgBuffer.byteLength === 0) {
    throw new Error("L'immagine originale risulta vuota");
  }

  return {
    mimeType,
    base64: arrayBufferToBase64(imgBuffer),
    bytes: new Uint8Array(imgBuffer),
  };
}





async function loadBathroomSession(
  supabase: SupabaseClient,
  sessionId: string,
): Promise<BathroomSessionRow | null> {
  const { data: session } = await supabase
    .from("render_bagno_sessions")
    .select(
      "id, company_id, stato, foto_originale_path, configurazione, analisi_bagno, tipo_intervento, render_result_url, provider_key, prompt_version",
    )
    .eq("id", sessionId)
    .maybeSingle();

  return session as BathroomSessionRow | null;
}

async function runBathroomAnalysis(params: {
  supabase: SupabaseClient;
  userId: string;
  imageUrl: string;
  sessionId?: string;
}): Promise<Record<string, unknown>> {
  const { supabase, userId, imageUrl, sessionId } = params;
  let companyId: string | null = null;

  if (sessionId) {
    const session = await loadBathroomSession(supabase, sessionId);
    if (!session) {
      throw new Error("Sessione render bagno non trovata");
    }
    companyId = session.company_id;

    const allowed = await canAccessCompany(
      supabase,
      userId,
      session.company_id,
    ) && await renderAIConsentito(
      supabase,
      userId,
      session.company_id,
    );
    if (!allowed) {
      throw new Error("Accesso negato alla sessione render bagno");
    }

    await supabase
      .from("render_bagno_sessions")
      .update({ stato: "analyzing" })
      .eq("id", sessionId);
  }

  const { mimeType, base64, bytes } = await downloadImageAsInlineData(imageUrl);
  const dimensions = detectImageDimensions(bytes);
  const photoMeta: BathroomPhotoMeta | null = dimensions
    ? {
      width: dimensions.width,
      height: dimensions.height,
      orientation: orientationFromDimensions(
        dimensions.width,
        dimensions.height,
      ),
    }
    : null;

  const analyzePrompt =
    `Analyze this bathroom photo and return ONLY one raw JSON object.

Required schema:
{
  "room_type": "bathroom|ensuite|powder_room|wet_room|laundry_bath|unknown",
  "estimated_size": "short grounded string",
  "estimated_ceiling_height": "short grounded string",
  "layout_type": "linear_single_wall|opposed_walls|corner_shower|bathtub_alcove|compact_rectangular|split_zones|unknown",
  "camera_perspective": "short grounded string",
  "camera_angle": "short grounded string",
  "colori_dominanti": ["string"],
  "wall_tiles": {
    "description": "string",
    "effect": "string",
    "format": "string",
    "laying_pattern": "string",
    "grout_color": "string",
    "coverage": "string"
  },
  "floor": {
    "description": "string",
    "effect": "string",
    "format": "string",
    "laying_pattern": "string",
    "grout_color": "string"
  },
  "shower": {
    "present": true,
    "type": "walk_in|nicchia_box|frontale_box|angolare|semicircolare|generic_box|unknown|none",
    "position": "left_wall|right_wall|back_wall|center|corner_left|corner_right|under_window|unknown",
    "enclosure_type": "string",
    "glass_type": "string",
    "tray_type": "string",
    "frame_finish": "string",
    "notes": "string"
  },
  "bathtub": {
    "present": false,
    "type": "freestanding_ovale|freestanding_rettangolare|back_to_wall|incassata|angolare|generic_built_in|unknown|none",
    "position": "left_wall|right_wall|back_wall|center|corner_left|corner_right|under_window|unknown",
    "faucet_type": "string",
    "screen_present": false,
    "notes": "string"
  },
  "vanity": {
    "present": true,
    "type": "wall_hung|floor_standing|console|unknown|none",
    "position": "left_wall|right_wall|back_wall|center|corner_left|corner_right|under_window|unknown",
    "basin_type": "string",
    "basin_count": 1,
    "mirror_present": true,
    "mirror_type": "string",
    "notes": "string"
  },
  "sanitary_ware": {
    "wc_present": true,
    "wc_type": "wall_hung|back_to_wall|floor_standing|unknown|none",
    "bidet_present": true,
    "bidet_type": "wall_hung|back_to_wall|floor_standing|unknown|none",
    "position": "left_wall|right_wall|back_wall|center|corner_left|corner_right|under_window|unknown",
    "notes": "string"
  },
  "lighting": {
    "type": "natural|ceiling_spots|pendant|mirror_backlit|wall_sconces|mixed|unknown",
    "direction": "string",
    "temperature": "string",
    "notes": "string"
  },
  "mirror_present": true,
  "towel_warmer_present": false,
  "towel_warmer_type": "string",
  "window_present": true,
  "window_position": "left_wall|right_wall|back_wall|center|corner_left|corner_right|under_window|unknown",
  "niche_present": false,
  "partition_present": false,
  "preserve_rigidly": ["string"],
  "demolition_sensitive_areas": ["string"],
  "stato_conservazione": "buono|discreto|da_ristrutturare",
  "note_analisi": "string",

  "tipo_stanza": "legacy string",
  "dimensione_stimata": "legacy string",
  "altezza_stimata": "legacy string",
  "piastrelle_parete_attuali": "legacy string",
  "pavimento_attuale": "legacy string",
  "presenza_doccia": true,
  "tipo_doccia": "legacy string or null",
  "presenza_vasca": false,
  "presenza_mobile": true,
  "tipo_mobile": "legacy string or null",
  "sanitari_tipo": "legacy string or null",
  "rubinetteria_attuale": "legacy string or null",
  "illuminazione_attuale": "legacy string or null",
  "note": "legacy short note"
}

Rules:
- This is the SAME real bathroom photo, not a design moodboard.
- Be concrete and visually grounded.
- If uncertain, use safe strings like "unknown" or "not identified", but still fill the schema.
- Focus on layout, current shower/tub state, vanity, sanitary positions, surfaces and rigid preservation anchors.
- Return ONLY raw JSON, no markdown.`;

  const analysisResult = await analyzeScene({
    systemPrompt:
      "You are a senior bathroom renovation visual analyst. Return only grounded JSON. Do not invent hidden elements.",
    userPrompt: analyzePrompt,
    imageDataUrl: `data:${mimeType};base64,${base64}`,
    metadata: {
      task_kind: "render_scene_analysis",
      company_id: companyId,
      session_id: sessionId ?? null,
    },
    // 1200 token non bastavano: lo schema v2 dell'analisi bagno chiede decine di
    // campi (wallTiles, floor, shower, vanity, sanitaryWare, lighting,
    // preserveRigidly, demolitionSensitiveAreas...) e la risposta veniva
    // TRONCATA a meta' — JSON non chiuso, parse fallito, modello scartato.
    // Visto in prod: claude-haiku, primo della chain, tagliato su
    // "camera_perspective": "fro". Ogni analisi pagava un modello sprecato.
    maxOutputTokens: 3000,
    timeoutMs: 90_000,
  });
  const analysis = normalizeBathroomSceneAnalysis(
    analysisResult.parsed,
    photoMeta,
  ) as unknown as Record<string, unknown>;

  if (sessionId) {
    await supabase
      .from("render_bagno_sessions")
      .update({
        stato: "analysis_done",
        analisi_bagno: analysis,
      })
      .eq("id", sessionId);
  }

  return analysis;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS });
  }

  let supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  let user = { id: "" };
  let refundableSessionId: string | null = null;
  let refundableCompanyId: string | null = null;
  let creditDeducted = false;

  try {
    const auth = await requireAuth(req, CORS);
    supabase = auth.supabaseAdmin;
    user = { id: auth.userId };

    const body = await req.json().catch(() => ({}));
    const requestStartedAt = Date.now();
    const highQuality = qualitaImmagineRender(body) === "high";
    const {
      action,
      session_id,
      image_url,
      target_width,
      target_height,
    } = body as {
      action?: string;
      session_id?: string;
      image_url?: string;
      target_width?: number;
      target_height?: number;
    };

    if (action === "analyze") {
      if (!image_url) {
        return jsonResponse(
          {
            error: "validation_error",
            message: "image_url is required for analyze",
          },
          400,
        );
      }

      // Senza sessione non c'è azienda: niente analisi gratis su un URL qualsiasi (15/11/2026).
      if (!session_id) {
        return jsonResponse({ error: "validation_error", message: "session_id is required for analyze" }, 400);
      }
      try {
        const analysis = await runBathroomAnalysis({
          supabase,
          userId: user.id,
          imageUrl: image_url,
          sessionId: session_id,
        });

        return jsonResponse({
          success: true,
          analisi_bagno: analysis,
          provider: "openrouter",
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);

        if (session_id) {
          await supabase
            .from("render_bagno_sessions")
            // il motivo resta in sessione: prima finiva solo nei log
            .update({ stato: "analysis_done", error_message: `analisi: ${message.substring(0, 480)}` })
            .eq("id", session_id);
        }

        return jsonResponse(
          { error: "analysis_failed", message },
          502,
        );
      }
    }

    if (!session_id) {
      return jsonResponse(
        { error: "validation_error", message: "session_id is required" },
        400,
      );
    }
    refundableSessionId = session_id;

    const session = await loadBathroomSession(supabase, session_id);
    if (!session) {
      return jsonResponse(
        { error: "not_found", message: "Sessione non trovata" },
        404,
      );
    }
    refundableCompanyId = session.company_id;

    const allowed = await canAccessCompany(
      supabase,
      user.id,
      session.company_id,
    ) && await renderAIConsentito(
      supabase,
      user.id,
      session.company_id,
    );
    if (!allowed) {
      return jsonResponse(
        {
          error: "forbidden",
          message: "Accesso negato alla sessione render bagno",
        },
        403,
      );
    }

    if (session.stato === "completato" && session.render_result_url) {
      return jsonResponse({
        success: true,
        session_id,
        result_url: session.render_result_url,
        provider: session.provider_key,
        prompt_version: session.prompt_version,
        already_completed: true,
      });
    }
    // ── F1-parity (audit 16/07) — CLAIM ATOMICO come per gli infissi ──────
    // Il vecchio guard read-then-act ("stato === processing → accepted")
    // lasciava passare due invocation simultanee → doppio deduct + doppio
    // costo provider. Il claim serializza con FOR UPDATE: una sola vince.
    const { data: bagnoClaimRaw, error: bagnoClaimErr } = await supabase.rpc(
      "claim_render_bagno_session",
      { _session_id: session_id, _stale_seconds: 170 },
    );
    if (bagnoClaimErr) {
      throw new Error(`claim_render_bagno_session failed: ${bagnoClaimErr.message}`);
    }
    const bagnoClaim = bagnoClaimRaw as {
      claimed: boolean;
      reason?: string;
      stale_takeover?: boolean;
    };
    if (!bagnoClaim?.claimed) {
      // In-flight legittimo: il client si aggancia alla sessione in corso.
      return acceptedRenderResponse(session_id);
    }
    if (bagnoClaim.stale_takeover) {
      // Tentativo morto (isolate killata): rimborsa il consume orfano PRIMA
      // del nuovo deduct, o l'utente paga 2 crediti per 1 render.
      await supabase.rpc("refund_render_credit_all", {
        _company_id: session.company_id,
        _session_id: session_id,
        _reason_meta: { source: "stale_takeover", edge_fn: "generate-bathroom-render" },
      });
    }

    const deductResult = await deductRenderCreditSafe(supabase, {
      companyId: session.company_id,
      sessionId: session_id,
      userId: user.id,
      reasonMeta: { vertical: "bagno", edge_fn: "generate-bathroom-render" },
      logTag: "generate-bathroom-render",
    });

    if (deductResult.status === "insufficient") {
      // Rilascia il claim: la sessione torna disponibile dopo la ricarica.
      await supabase.rpc("release_render_bagno_session", { _session_id: session_id });
      return jsonResponse(
        {
          error: "insufficient_credits",
          message: "Crediti render insufficienti",
        },
        402,
      );
    }
    creditDeducted = true;

    await supabase
      .from("render_bagno_sessions")
      .update({ provider_key: "openrouter_image" })
      .eq("id", session_id);

    const renderJob = (async () => {
      const originalPath = session.foto_originale_path;
      if (!originalPath) {
        throw new Error("Foto originale della sessione mancante");
      }

      const prepared = await prepareInputImage({
        supabase,
        bucket: "bagno-originals",
        originalPath,
        hintWidth: target_width,
        hintHeight: target_height,
      });

      const originalImage = await downloadImageAsInlineData(prepared.url);
      const sourceDimensions = Number.isFinite(Number(target_width)) &&
          Number.isFinite(Number(target_height)) &&
          Number(target_width) > 0 && Number(target_height) > 0
        ? {
          width: prepared.effective_width ?? Number(target_width),
          height: prepared.effective_height ?? Number(target_height),
        }
        : detectImageDimensions(originalImage.bytes);

      const photoMetaForPrompt: BathroomPhotoMeta | null = sourceDimensions
        ? {
          width: sourceDimensions.width,
          height: sourceDimensions.height,
          orientation: orientationFromDimensions(
            sourceDimensions.width,
            sourceDimensions.height,
          ),
        }
        : null;

      const { systemPrompt, userPrompt, promptVersion, normalizedConfig } =
        buildBathroomPrompt(
          (session.configurazione || {}) as Record<string, unknown>,
          session.analisi_bagno || {},
          photoMetaForPrompt,
        );

      const sourceImageBlob = new Blob([
        originalImage.bytes.buffer.slice(
          originalImage.bytes.byteOffset,
          originalImage.bytes.byteOffset + originalImage.bytes.byteLength,
        ) as ArrayBuffer,
      ], {
        type: originalImage.mimeType || "image/jpeg",
      });
      // F1-parity (audit 16/07) — Budget deadline-aware: il vecchio timeout
      // fisso 180s per tentativo (con 3 retry interni) superava DA SOLO il
      // cap 150s dell'isolate → morte a metà, sessione zombie, credito perso.
      // Ora: 1 tentativo per tier, timeout ricavato dal budget residuo.
      const BAGNO_BUDGET_MS = 140_000;
      const jobStartMs = requestStartedAt;
      const jobElapsed = () => Date.now() - jobStartMs;
      // Foto prodotto del catalogo dell'azienda (scelte nel wizard, max 4):
      // riempite piu' sotto, PRIMA del primo tentativo, e passate al modello
      // come immagini di riferimento etichettate.
      let productCount=0;
      let catalogReferences: ImageReferenceInput[] = [];
      // Categorie dei prodotti del catalogo davvero allegati: la foto generica dello
      // stesso elemento (es. il mobile) non va mandata insieme a quella dell'azienda.
      let categorieCatalogo: string[] = [];
      const generateCandidate = (prompt: string, soloProviderDiretto = false) => {
        const remaining = BAGNO_BUDGET_MS - jobElapsed() - 20_000;
        const qualityParams = parametriQualitaRender(body, requestStartedAt, soloProviderDiretto);
        return editImage({
          prompt,
          sourceImageBlob,
          effectiveWidth: sourceDimensions?.width ?? undefined,
          effectiveHeight: sourceDimensions?.height ?? undefined,

          ...qualityParams,

          maxRetries: 0,
          referenceImages: catalogReferences.length > 0 ? catalogReferences : undefined,
          metadata: {
            task_kind: "render_image_edit",
            company_id: session.company_id,
            session_id,
          },
        });
      };

      let composedPrompt = `${systemPrompt}\n\n${userPrompt}`;

      // META-PROMPT REWRITER (stesso path di qualita' degli infissi): un LLM
      // testuale riscrive il config in prosa breve, che i modelli immagine
      // rendono meglio dei blocchi di regole. Se fallisce, si resta sul prompt
      // a blocchi qui sopra (fallback silenzioso). Il prompt effettivo viene
      // salvato in render_bagno_sessions.prompt_usato per poter debuggare cosa
      // e' stato davvero mandato al modello.
      try {
        const meta = await rewriteDomainPrompt(
          {
            config: {
              configurazione: session.configurazione ?? {},
              analisi_bagno: session.analisi_bagno ?? {},
            },
            metadata: {
              task_kind: "render_prompt_rewrite",
              company_id: session.company_id,
              session_id,
            },
          },
          BATHROOM_REWRITER_PROFILE,
        );
        if (meta) {
          composedPrompt = [
            "You are an expert photorealistic Italian bathroom-renovation render artist. Edit the source photo as instructed below. Output a clean photograph-quality result.",
            meta.userPrompt,
            "Avoid: cartoon, painterly, fake CGI, AI restyling, warped geometry, swatch rectangles, invented objects, extra or moved sanitary fixtures.",
          ].join("\n\n");
          try {
            await supabase
              .from("render_bagno_sessions")
              .update({ prompt_usato: composedPrompt })
              .eq("id", session_id);
          } catch (_saveErr) { /* non bloccare il render */ }
          console.log(JSON.stringify({
            lvl: "info", fn: "generate-bathroom-render", session_id,
            msg: "meta_prompt_active", rewriter_model: meta.modelUsed,
            rewriter_latency_ms: meta.latencyMs, prose_length: meta.userPrompt.length,
          }));
        } else {
          console.warn(JSON.stringify({
            lvl: "warn", fn: "generate-bathroom-render", session_id,
            msg: "meta_prompt_fallback_to_blocks",
          }));
        }
      } catch (e) {
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-bathroom-render", session_id,
          msg: "meta_prompt_rewriter_threw", error: String((e as Error)?.message ?? e),
        }));
      }

            // Il primo tentativo va SOLO sul provider diretto, con tutto il budget.
      //
      // Dividere il tempo a meta' per finanziare il secondo tier sembra
      // prudente, ma il secondo tier e' OpenRouter — che riceve la size come
      // semplice testo nel prompt e la ignora, restituendo un 1024x1024. Da una
      // foto verticale il quadrato costringe il modello a inventare scena ai
      // lati: allarga il soggetto e ridisegna quello che ha intorno. Si stava
      // quindi togliendo tempo al provider buono per pagare un ripiego che
      // rovina il render.
      // Misurato su infissi (sessione d655a562): diretto abortito a 53s quando
      // ne servivano ~60, quadrato consegnato con QA a zero segnalazioni.
      // Col diretto a budget pieno: 146s -> 58s e formato corretto.
      // CATALOGO RENDER — le foto dei prodotti dell'azienda scelte nel wizard
      // diventano immagini di riferimento per il modello, con una legenda
      // appesa DOPO la prosa (come le liste di preservazione). Il prompt
      // salvato deve restare uguale a quello mandato: si riscrive prompt_usato.
      try {
        const catalogo = await loadCatalogReferences({
          supabase,
          companyId: session.company_id as string,
          // Il wizard salva il payload v2: i campi del form (sostituzione, doccia,
          // catalogo_reference_ids…) stanno sotto `legacy_config`, non al livello alto.
          // Leggere `session.configurazione` dava sempre undefined: nessuna foto del
          // catalogo dell'azienda (e nessuna condivisa, vedi sotto) arrivava al modello.
          assetIds: (normalizedConfig.legacy_config as { catalogo_reference_ids?: unknown } | undefined)?.catalogo_reference_ids,
          log: (entry) => console.log(JSON.stringify({ fn: "generate-bathroom-render", session_id, ...entry })),
        });
        if (catalogo.references.length > 0) {
          productCount=catalogo.references.length;
          catalogReferences = catalogo.references;
          categorieCatalogo = catalogo.assets.map((a) => a.categoria);
          composedPrompt = `${composedPrompt}\n\n${catalogo.legend}`;
          try {
            await supabase
              .from("render_bagno_sessions")
              .update({ prompt_usato: composedPrompt })
              .eq("id", session_id);
          } catch (_saveErr) { /* non bloccare il render */ }
        }
        if (catalogo.missing.length > 0) {
          console.warn(JSON.stringify({
            lvl: "warn", fn: "generate-bathroom-render", session_id,
            msg: "catalog_references_mancanti", mancanti: catalogo.missing,
          }));
        }
      } catch (catErr) {
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-bathroom-render", session_id,
          msg: "catalog_references_threw", error: String((catErr as Error)?.message ?? catErr),
        }));
      }

      // RIFERIMENTI CONDIVISI (libreria uguale per tutti: tipo e tessitura reali;
      // dal 05/10/2026 anche termoarredo, nicchia e scarico della doccia, parete
      // sopravasca e luci).
      // Entrano solo negli slot lasciati liberi dal catalogo dell'azienda: al
      // massimo 4 immagini in tutto, e la foto del prodotto dell'azienda vince.
      // Il collector le restituisce gia' in ordine di priorita' (struttura →
      // superfici grandi → dettagli, vedi bathroomReferences.ts): il taglio agli
      // slot liberi tiene le piu' importanti.
      try {
        const refsCondivise = collectBathroomReferenceImages((normalizedConfig.legacy_config ?? {}) as unknown as Record<string, unknown>, { categorieCatalogo });
        const slotLiberi = 4 - catalogReferences.length;
        if (refsCondivise.length > 0) {
          console.log(JSON.stringify({
            fn: "generate-bathroom-render", session_id, msg: "shared_references_scelte",
            slot_liberi: Math.max(0, slotLiberi),
            scelte: refsCondivise.map((r) => r.label.split(":")[0]),
          }));
        }
        if (refsCondivise.length > 0 && slotLiberi > 0) {
          const fetched = await fetchSharedReferenceImages(
            refsCondivise.slice(0, slotLiberi),
            (entry) => console.log(JSON.stringify({ fn: "generate-bathroom-render", session_id, ...entry })),
          );
          if (fetched.references.length > 0) {
            // Image 1 = foto da modificare; le condivise seguono quelle del catalogo.
            const primaCondivisa = 2 + catalogReferences.length;
            catalogReferences = [...catalogReferences, ...fetched.references];
            composedPrompt = `${composedPrompt}\n\n${buildSharedReferenceLegend(fetched.references, primaCondivisa)}`;
          }
        }
      } catch (refErr) {
        console.warn(JSON.stringify({ lvl: "warn", fn: "generate-bathroom-render", session_id, msg: "shared_references_threw", error: String((refErr as Error)?.message ?? refErr) }));
      }

      const regionRules=regionPrompt(session.configurazione);
      if(regionRules) composedPrompt+="\n\n"+regionRules;
      try {
        await supabase.from("render_bagno_sessions").update({ prompt_usato: composedPrompt }).eq("id", session_id);
      } catch (_saveErr) { /* non bloccare il render */ }
      let renderResult: Awaited<ReturnType<typeof generateCandidate>>;
      try {
        renderResult = await generateCandidate(composedPrompt, true);
      } catch (primoErr) {
        if (highQuality) throw primoErr;
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-bathroom-render", session_id,
          msg: "provider_diretto_fallito_si_passa_alla_catena",
          error: String((primoErr as Error)?.message ?? primoErr).substring(0, 200),
          nota: "il formato potrebbe non essere rispettato dal fallback",
        }));
        renderResult = await generateCandidate(composedPrompt, false);
      }
      let generationAttempts = 1;

      // Il render esce sempre in una delle tre size OpenAI, mai nelle
      // proporzioni esatte della foto: confrontarlo con la SORGENTE lo dichiara
      // sbagliato quasi sempre. Una foto 4:3 (1.333) contro il suo contenitore
      // 1536x1024 (1.5) sfora la soglia dell'8% e faceva scattare una seconda
      // generazione completa su ogni bagno in 4:3, senza che ci fosse nulla da
      // correggere. Il termine di paragone giusto e' la size richiesta.
      const formatoAtteso = expectedOutputSize(
        sourceDimensions?.width,
        sourceDimensions?.height,
      );
      let uploadPayload = dataUrlToBytes(renderResult.imageDataUrl);
      const firstAttemptDimensions = detectImageDimensions(uploadPayload.bytes);
      const firstMismatch = describeFormatMismatch(
        formatoAtteso,
        firstAttemptDimensions,
      );

      if (firstMismatch) {
        if (highQuality && jobElapsed() >= 40_000) throw new Error("Formato del render non rispettato: riprova. Il credito viene restituito.");
        composedPrompt = `${composedPrompt}

[FORMAT CORRECTION]
The previous attempt was not acceptable because of ${firstMismatch}.
Regenerate the image keeping EXACT same orientation, framing, crop, visible room size, and apparent camera distance as the source photo.
The bathroom must occupy the same image area as the source. No zooming out, no zooming in, no padding, no crop change.`;
        renderResult = await generateCandidate(composedPrompt);
        generationAttempts = 2;
        uploadPayload = dataUrlToBytes(renderResult.imageDataUrl);
      }

      let deliveredAudit: ReturnType<typeof qualityAudit> | null = null;
    // ── QA VISION anti-duplicati (audit 16/07) ─────────────────────────
      // Il difetto n.1 dei render bagno è la violazione dei CONTEGGI: due
      // water, la vasca rimasta dopo la conversione in doccia, un secondo
      // mobile. Il check vision costa ~€0.002 (Claude Haiku) contro €0.05+
      // di un render inutilizzabile consegnato al cliente. 1 retry max,
      // budget-gated. Graceful: se il provider vision fallisce, il render
      // passa comunque (callVisionQa ritorna {checked:false}).
      try {
        // Cosa è stato ordinato e quali violazioni cercare (shared/render-bathroom/bathroomQa.ts).
        const { wallHungSelected, tubToShower, showerToTub, modificheAutorizzate } =
          bathroomQaContext(normalizedConfig);

        const qaPrompt = [
          regionRules,
          "You are a LENIENT quality inspector for a bathroom renovation render.",
          "Image 1 = SOURCE photo of the real bathroom. Image 2 = CANDIDATE render.",
          modificheAutorizzate.length > 0
            ? "AUTHORISED CHANGES — the customer ordered these. A difference here is the requested work and must NEVER be reported under any category:\n" +
              modificheAutorizzate.map((r) => `- ${r}`).join("\n")
            : "",
          'Answer STRICT JSON only: {"pass": boolean, "issues": [{"category": string, "detail": string}]}.',
          "Fail ONLY on clear, unambiguous violations of these categories:",
          "- duplicated_wc: the candidate shows TWO OR MORE toilets (a real bathroom has exactly one).",
          "- duplicated_fixture: two bathtubs, two showers, or two vanity/basin units.",
          tubToShower
            ? "- leftover_bathtub: the old bathtub is still visible even though it must be REPLACED by the new shower (tub-to-shower conversion)."
            : "",
          showerToTub
            ? "- leftover_shower: the old shower is still visible even though it must be REPLACED by the new bathtub."
            : "",
          wallHungSelected
            ? "- wallhung_violation: the WC has a floor pedestal, monobloc base or exposed external cistern despite the selected WALL-HUNG WC."
            : "",
          "- invented_objects: fixtures, windows or furniture that are in neither the source photo nor the renovation brief. Small decorative props — a plant, towels, bottles, a soap dish — are STYLING, not invented objects: never report them. A mirror, radiator or light that sits where the source had one and is merely restyled or back-lit is a REPLACEMENT, not an invention.",
          String(session.tipo_intervento ?? "") === "restyling_completo"
            // Su un restyling completo il modello riprende la stanza da un punto
            // leggermente piu' centrale e la vista esce un po' piu' larga: e' lo
            // scarto fisiologico del contenitore, non un cambio di geometria.
            // Sessione ebf4aa78: layout fedele (vasca a sinistra al posto della
            // doccia, WC e bidet al centro, lavabo a destra) bocciato per
            // "camera changed substantially". Qui la geometria e' violata solo
            // se la stanza e' vista da un'ALTRA parete/angolo o se l'ordine
            // sinistra-destra dei sanitari e' cambiato.
            ? "- geometry_change: the room is seen from a clearly DIFFERENT wall or corner, or the LEFT-TO-RIGHT ORDER of shower/tub, WC, bidet and vanity along the walls has changed. A modestly wider or more central view of the SAME room from the SAME side is expected on a full restyling and is NOT a geometry change."
            : "- geometry_change: camera angle, perspective or crop clearly different from the source.",
          // Su un restyling completo il layout cambia per definizione (vasca al
          // posto della doccia, mobile nuovo): il blocco generico "ogni oggetto
          // deve esserci ancora" bocciava il lavoro ordinato (85c7d727:
          // "dramatically expanded space, vanity repositioned"). L'ancora giusta
          // e' l'architettura (pareti, aperture, soffitto, camera), come su
          // stanza. Per gli interventi leggeri resta il blocco generico.
          ...(String(session.tipo_intervento ?? "") === "restyling_completo"
            ? QA_BLOCCO_RICOMPOSIZIONE_RESTYLING
            : QA_BLOCCO_RICOMPOSIZIONE),
          "When in doubt, PASS. Minor styling differences are fine.",
          checkBrief("bathroom",normalizedConfig.legacy_config),
        ].filter(Boolean).join("\n");

        const sourceBuf = originalImage.bytes.buffer.slice(
          originalImage.bytes.byteOffset,
          originalImage.bytes.byteOffset + originalImage.bytes.byteLength,
        ) as ArrayBuffer;
        const sourceDataUrl = `data:${
          originalImage.mimeType || "image/jpeg"
        };base64,${arrayBufferToBase64(sourceBuf)}`;

        const inspectImage = (image:string) => callVisionQa({
          requireExplicitPass:true,
          timeoutMs: tempoQaRender(requestStartedAt),
          sourceImageDataUrl: sourceDataUrl,
          candidateImageDataUrl: image,
          qaPrompt,
          metadata: {
            task_kind: "render_image_qa",
            company_id: session.company_id,
            session_id,
          },
        });
        const qaResult = await inspectImage(renderResult.imageDataUrl);
        deliveredAudit=qualityAudit(qaResult,1);

        const qaIssues = (qaResult.issues ?? []).map((raw) => {
          if (typeof raw === "string") return { category: "unspecified", detail: raw };
          const r = raw as { category?: string; detail?: string };
          return { category: r.category ?? "unspecified", detail: r.detail ?? "" };
        });

        // Il retry parte solo se ha budget per riuscire davvero. Con la soglia
        // precedente (95s) gli restavano ~30s — il minimo consentito — e il
        // modello diretto andava in timeout nel 50% dei casi (misurato: 5 abort
        // su 10 render), finendo sul fallback che non rispetta il formato.
        // A 75s restano ~45s: o si fa, o si tiene la prima immagine.
        const budgetPerRetry = BAGNO_BUDGET_MS - jobElapsed() - 20_000;
        // Su un restyling completo il QA (Haiku) ha bocciato 4 render su 4 della
        // stessa configurazione con motivazioni false ("vasca al centro della
        // stanza" — era contro la parete; "bidet = secondo water"), e i retry
        // sono usciti peggiori o sono stati scartati dalla guardia sul formato:
        // solo costo (~0.08 EUR, +40-100s) senza beneficio. Qui il QA resta
        // ATTIVO ma CONSULTIVO: il verdetto viene loggato per la misura, il
        // primo tentativo viene consegnato. Per gli interventi leggeri il retry
        // resta, perche' li' le bocciature colgono difetti veri.
        const qaConsultivo = String(session.tipo_intervento ?? "") === "restyling_completo";
        if (!qaConsultivo && qaResult.checked && !qaResult.pass && qaIssues.length > 0 && budgetPerRetry >= (highQuality ? 100_000 : 45_000)) {
          console.log(JSON.stringify({
            fn: "generate-bathroom-render",
            msg: "qa_failed_retry_corrective",
            session_id,
            qa_model: qaResult.modelUsed,
            issues: qaIssues.map((i) => i.category),
            // il testo, non solo la categoria: e' cio' che ha permesso di capire
            // che la bocciatura colpiva il lavoro ordinato
            dettagli: qaIssues.map((i) => `${i.category}: ${i.detail}`.substring(0, 300)),
          }));
          composedPrompt = `${composedPrompt}

[QC FAILURE — MANDATORY CORRECTIONS]
The previous attempt failed quality control with these violations:
${qaIssues.map((i) => `- ${i.category}: ${i.detail}`).join("\n")}
Regenerate applying the FULL brief. The FIXTURE COUNT CONTRACT is ABSOLUTE: exactly ONE toilet, no duplicated fixtures, no leftover bathtub or shower after a conversion, no invented objects. Fix every violation listed above.`;
          // Il retry puo' PEGGIORARE: se il modello diretto va in timeout, la
          // catena ripiega su OpenRouter che non rispetta il formato e
          // restituisce un quadrato. Visto in prod: prima immagine 1536x1024
          // corretta, retry correttivo -> 1024x1024, e il quadrato sostituiva
          // quella buona. Si tiene il ritentativo solo se non rompe il formato.
          const primoTentativo = renderResult;
          const primoPayload = uploadPayload;
          const primoDim = detectImageDimensions(primoPayload.bytes);
          const primoOk = !describeFormatMismatch(formatoAtteso, primoDim);

          // Vincolato al diretto se il primo formato era giusto: un retry che
          // torna quadrato viene comunque scartato dalla guardia — pagarlo e'
          // inutile (visto in prod su 85c7d727: retry 1024x1024 scartato).
          const retryResult = await generateCandidate(composedPrompt, primoOk);
          generationAttempts += 1;
          const retryPayload = dataUrlToBytes(retryResult.imageDataUrl);
          const retryDim = detectImageDimensions(retryPayload.bytes);
          const retryMismatch = describeFormatMismatch(formatoAtteso, retryDim);

          if (retryMismatch && primoOk) {
            console.warn(JSON.stringify({
              fn: "generate-bathroom-render",
              msg: "qa_retry_scartato_formato_peggiore",
              session_id,
              motivo: retryMismatch,
              primo: primoDim ? `${primoDim.width}x${primoDim.height}` : null,
              retry: retryDim ? `${retryDim.width}x${retryDim.height}` : null,
            }));
            renderResult = primoTentativo;
            uploadPayload = primoPayload;
          } else {
            renderResult = retryResult;
            uploadPayload = retryPayload;
            deliveredAudit=null;
            if(tempoQaRender(requestStartedAt)>1500){
              const finalCheck=await inspectImage(renderResult.imageDataUrl).catch(()=>null);
              if(finalCheck) deliveredAudit=qualityAudit(finalCheck,2);
            }
          }
        } else if (qaConsultivo && qaResult.checked && !qaResult.pass) {
          console.warn(JSON.stringify({
            fn: "generate-bathroom-render",
            msg: "qa_consultivo_restyling_nessun_retry",
            session_id,
            qa_model: qaResult.modelUsed,
            issues: qaIssues.map((i) => i.category),
            dettagli: qaIssues.map((i) => `${i.category}: ${i.detail}`.substring(0, 300)),
          }));
        } else if (qaResult.checked && qaResult.pass) {
          // Il QA promosso non lasciava traccia: si deduceva dall'ASSENZA della
          // riga di bocciatura. Silenzio = successo e' una pessima proprieta'.
          console.log(JSON.stringify({
            fn: "generate-bathroom-render",
            msg: "qa_passed_first_attempt",
            session_id,
            qa_model: qaResult.modelUsed,
          }));
        } else if (qaResult.checked && !qaResult.pass) {
          console.warn(JSON.stringify({
            fn: "generate-bathroom-render",
            msg: "qa_failed_retry_skipped_budget",
            session_id,
            issues: qaIssues.map((i) => i.category),
            elapsed_ms: jobElapsed(),
          }));
        }
      } catch (qaErr) {
        // La QA non deve MAI far fallire un render riuscito.
        console.warn(
          "[generate-bathroom-render] QA vision error (ignored):",
          qaErr instanceof Error ? qaErr.message : String(qaErr),
        );
      }

      const resultPath =
        `${session.company_id}/${session_id}/render_bagno_${Date.now()}.${uploadPayload.extension}`;

      const { error: uploadErr } = await supabase.storage
        .from("bagno-results")
        .upload(resultPath, uploadPayload.bytes, {
          contentType: uploadPayload.mimeType,
          upsert: true,
        });

      if (uploadErr) {
        throw new Error(`Upload risultato fallito: ${uploadErr.message}`);
      }

      const { data: publicUrlData } = supabase.storage
        .from("bagno-results")
        .getPublicUrl(resultPath);

      const resultUrl = publicUrlData.publicUrl;
      const providerKey = renderResult.providerUsed === "openrouter"
        ? "openrouter_image"
        : "openai";
      const modelUsed = renderResult.modelUsed;
      const providerRawResponse = {
        ...renderResult.rawResponse,
        _provider_used: renderResult.providerUsed,
        _model_used: renderResult.modelUsed,
        _cost_usd: renderResult.costUsd ?? null,
        _cost_is_estimated: renderResult.costIsEstimated,
        _latency_ms: renderResult.latencyMs,
      };
      const capture = await captureRealCost({
        supabase,
        providerKey,
        model: modelUsed,
        rawResponse: providerRawResponse,
        legacyFallbackEur: renderResult.costUsd
          ? renderResult.costUsd * 0.92
          : 0.039,
      });
      const costReal = capture.cost_eur * generationAttempts;
      const { data: providerConfig } = await supabase
        .from("render_provider_config")
        .select("id, cost_billed_per_render, renders_generated")
        .eq("provider_key", providerKey)
        .maybeSingle();
      const costBilled = Number(providerConfig?.cost_billed_per_render ?? 0.10);

      await supabase
        .from("render_bagno_sessions")
        .update({
          stato: "completato",
          configurazione:{...session.configurazione,render_evidence:renderEvidence(requestStartedAt,catalogReferences,productCount,(normalizedConfig.legacy_config as {catalogo_reference_ids?:unknown})?.catalogo_reference_ids), qa_audit:deliveredAudit},
          error_message: null,
          render_result_path: resultPath,
          render_result_url: resultUrl,
          prompt_usato: composedPrompt,
          prompt_version: promptVersion,
          provider_key: providerKey,
          model_used: modelUsed,
          cost_real: costReal,
          cost_billed: costBilled,
          processing_completed_at: new Date().toISOString(),
        })
        .eq("id", session_id);

      if (providerConfig?.id) {
        await supabase
          .from("render_provider_config")
          .update({
            renders_generated: Number(providerConfig.renders_generated ?? 0) +
              1,
          })
          .eq("id", providerConfig.id);
      }

      return jsonResponse({
        success: true,
        session_id,
        result_url: resultUrl,
        provider: providerKey,
        model: modelUsed,
        attempts: generationAttempts,
        prompt_version: promptVersion,
      });
    })().catch(async (jobErr: unknown) => {
      const message = jobErr instanceof Error ? jobErr.message : String(jobErr);
      console.error("[generate-bathroom-render] background error:", message);
      // F1-parity — refund_all: rimborsa TUTTI i consume scoperti della
      // sessione (v1 si bloccava se esisteva già un refund di un ciclo prima).
      await supabase.rpc("refund_render_credit_all", {
        _company_id: session.company_id,
        _session_id: session_id,
        _reason_meta: {
          vertical: "bagno",
          edge_fn: "generate-bathroom-render",
          error: message.substring(0, 500),
          background_failure: true,
        },
      });
      await supabase
        .from("render_bagno_sessions")
        .update({
          stato: "errore",
          error_message: message.substring(0, 500),
          processing_completed_at: new Date().toISOString(),
        })
        .eq("id", session_id);
    });

    runInBackground(renderJob);
    return acceptedRenderResponse(session_id);
  } catch (err) {
    if (err instanceof Response) return err;
    const message = err instanceof Error ? err.message : String(err);
    console.error("[generate-bathroom-render] error:", message);

    try {
      const body = await req.clone().json().catch(() => ({}));
      const sid = (body as { session_id?: string }).session_id;

      if (sid) {
        if (creditDeducted && refundableCompanyId && refundableSessionId) {
          await supabase.rpc("refund_render_credit_all", {
            _company_id: refundableCompanyId,
            _session_id: refundableSessionId,
            _reason_meta: {
              vertical: "bagno",
              edge_fn: "generate-bathroom-render",
              error: message.substring(0, 500),
            },
          });
        }
        await supabase
          .from("render_bagno_sessions")
          .update({
            stato: "errore",
            processing_completed_at: new Date().toISOString(),
          })
          .eq("id", sid);
      }
    } catch {
      // no-op
    }

    return jsonResponse(
      { error: "render_failed", message },
      500,
    );
  }
});
