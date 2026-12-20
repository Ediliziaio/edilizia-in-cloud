import {regionPrompt} from "../../../shared/render-quality/regions.ts";
import {renderEvidence} from "../../../shared/render-quality/verdict.ts";
import {qualityAudit,checkBrief} from "../../../shared/render-quality/verdict.ts";
import { parametriQualitaRender, qualitaImmagineRender, tempoQaRender } from "../../../shared/render-quality/quality.ts";
// generate-pool-render - Edge Function EiC
// Render Piscine AI - Provider unificato OpenRouter + fallback
// Prompt Engine v1.0 - surgical outdoor pool insertion / replacement

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { rewriteDomainPrompt } from "../_shared/ai-provider/domainRewriter.ts";
import { POOL_REWRITER_PROFILE } from "../_shared/ai-provider/poolRewriterProfile.ts";
import {
  describeFormatMismatch,
  detectImageDimensions,
} from "../_shared/imageDimensions.ts";
import { requireAuth } from "../_shared/auth.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";
import { renderAIConsentito } from "../_shared/renderAINegato.ts";
import { deductRenderCreditSafe } from "../_shared/renderCreditDeduct.ts";
import { captureRealCost } from "../_shared/renderCost.ts";
import { prepareInputImage } from "../_shared/renderImage.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { editImage } from "../_shared/ai-provider/image.ts";
import type { ImageReferenceInput } from "../_shared/ai-provider/image.ts";
import { buildSharedReferenceLegend, fetchSharedReferenceImages } from "../_shared/renderReferenceFetch.ts";
import { collectPoolReferenceImages, type PoolReferenceConfig } from "../../../shared/render-references/poolReferences.ts";
import { callVisionQa, QA_BLOCCO_RICOMPOSIZIONE } from "../_shared/ai-provider/visionQa.ts";
import { asRecord, buildPoolPrompt } from "./poolPrompt.ts";
import { configPerAmbito } from "../../../shared/render-piscine/piscineOperationScope.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

declare const EdgeRuntime:
  | { waitUntil?: (promise: Promise<unknown>) => void }
  | undefined;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function acceptedRenderResponse(sessionId: string) {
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
  promise.catch((err) =>
    console.error("[generate-pool-render] background fallback error:", err)
  );
}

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

function dataUrlToBytes(
  dataUrl: string,
): { bytes: Uint8Array; mimeType: string; extension: string } {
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  let supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  let currentSessionId = "";
  let refundableCompanyId: string | null = null;
  let requestUserId: string | null = null;
  let creditDeducted = false;

  try {
    const auth = await requireAuth(req, CORS);
    supabase = auth.supabaseAdmin;
    const userId = auth.userId;
    requestUserId = userId;

    const body = await req.json().catch(() => ({}));
    const requestStartedAt = Date.now();
    const highQuality = qualitaImmagineRender(body) === "high";
    const { session_id, config, target_width, target_height } = body as {
      session_id?: string;
      config?: Record<string, unknown>;
      target_width?: number;
      target_height?: number;
    };
    currentSessionId = session_id ?? "";

    if (!session_id) {
      return new Response(
        JSON.stringify({
          error: "validation_error",
          message: "session_id is required",
        }),
        {
          status: 400,
          headers: { ...CORS, "Content-Type": "application/json" },
        },
      );
    }

    const { data: session, error: sessionErr } = await supabase
      .from("render_piscine_sessions")
      .select("*")
      .eq("id", session_id)
      .single();

    if (sessionErr || !session) {
      return new Response(
        JSON.stringify({ error: "not_found", message: "Sessione non trovata" }),
        {
          status: 404,
          headers: { ...CORS, "Content-Type": "application/json" },
        },
      );
    }
    refundableCompanyId = session.company_id as string;

    const allowed = await canAccessCompany(
      supabase,
      userId,
      session.company_id as string,
    ) && await renderAIConsentito(
      supabase,
      userId,
      session.company_id as string,
    );
    if (!allowed) {
      return new Response(
        JSON.stringify({
          error: "forbidden",
          message: "Accesso negato alla sessione render piscina",
        }),
        {
          status: 403,
          headers: { ...CORS, "Content-Type": "application/json" },
        },
      );
    }

    const existingResults = Array.isArray(session.result_urls)
      ? session.result_urls
      : [];
    if (session.status === "completed" && existingResults.length) {
      return jsonResponse({
        success: true,
        session_id,
        result_url: existingResults[0],
        result_urls: existingResults,
        already_completed: true,
      });
    }
    // ── F1-parity (audit 16/07) — CLAIM ATOMICO prima del deduct ─────────
    const { data: claimRaw, error: claimErr } = await supabase.rpc(
      "claim_render_vertical_session",
      {
        _table: "render_piscine_sessions",
        _session_id: session_id,
        _stale_seconds: 170,
      },
    );
    if (claimErr) {
      throw new Error(`claim_render_vertical_session failed: ${claimErr.message}`);
    }
    const claim = claimRaw as {
      claimed: boolean;
      reason?: string;
      stale_takeover?: boolean;
    };
    if (!claim?.claimed) {
      return acceptedRenderResponse(session_id);
    }
    if (claim.stale_takeover) {
      await supabase.rpc("refund_render_credit_all", {
        _company_id: session.company_id,
        _session_id: session_id,
        _reason_meta: { source: "stale_takeover", edge_fn: "generate-pool-render" },
      });
    }

    const deductResult = await deductRenderCreditSafe(supabase, {
      companyId: session.company_id as string,
      sessionId: session_id,
      userId,
      reasonMeta: { vertical: "piscine", edge_fn: "generate-pool-render" },
      logTag: "generate-pool-render",
    });

    if (deductResult.status === "insufficient") {
      await supabase.rpc("release_render_vertical_session", {
        _table: "render_piscine_sessions",
        _session_id: session_id,
      });
      return new Response(
        JSON.stringify({
          error: "insufficient_credits",
          message: "Crediti render insufficienti",
        }),
        {
          status: 402,
          headers: { ...CORS, "Content-Type": "application/json" },
        },
      );
    }
    creditDeducted = true;

    const renderJob = (async () => {
      const originalPath = session.original_photo_url as string;
      const prepared = await prepareInputImage({
        supabase,
        bucket: "piscine-originals",
        originalPath,
        hintWidth: target_width ?? null,
        hintHeight: target_height ?? null,
      });
      const imageUrl = prepared.url;
      let effectiveWidth = prepared.effective_width ?? target_width ??
        undefined;
      let effectiveHeight = prepared.effective_height ?? target_height ??
        undefined;

      const rawConfig =
        (config || (session.config as Record<string, unknown>) || {}) as Record<
          string,
          unknown
        >;
      const { systemPrompt, userPrompt, promptVersion, promptPayload } =
        buildPoolPrompt(
          { ...session, config: rawConfig },
          { width: target_width, height: target_height },
        );
      let finalProviderPrompt = `${systemPrompt}\n\n${userPrompt}`;

      // META-PROMPT REWRITER: prosa di 300-450 parole al posto dei blocchi
      // grezzi. Il compattatore legge lo stesso schema della libreria
      // condivisa: legacy_config = config della pagina, piu' il payload del
      // builder (mappa target, envelope, manifest, specifica).
      // Il rewriter «riformula ogni valore» di piscina, finiture e comfort: con
      // «solo bordo» o «solo acqua» riceve solo i campi che l'operazione cambia,
      // altrimenti riscriveva come obiettivi i default del form (gradini d'angolo,
      // tipologia rettangolare…). Nuova piscina e sostituzione: lo stesso oggetto di prima.
      try {
        const meta = await rewriteDomainPrompt(
          {
            config: { legacy_config: configPerAmbito(asRecord(session.config)), ...promptPayload },
            metadata: { task_kind: "render_prompt_rewrite", company_id: session.company_id as string, session_id },
          },
          POOL_REWRITER_PROFILE,
        );
        if (meta) {
          finalProviderPrompt = [
            "You are an expert photorealistic Italian swimming-pool installation render artist. Edit the source photo as instructed below. Output a clean photograph-quality result.",
            meta.userPrompt,
            (() => {
              const raw = asRecord(session.config).elementi_da_preservare;
              const lista = Array.isArray(raw)
                ? (raw as unknown[]).map((v) => String(v).trim()).filter(Boolean)
                : String(raw ?? "").split(/[,;\n]/).map((v) => v.trim()).filter(Boolean);
              return lista.length > 0 ? `Preserve EXACTLY as photographed, as listed by the customer: ${lista.join("; ")}.` : "";
            })(),
            "Avoid: cartoon, painterly, fake CGI, a pasted blue rectangle, floating or tilted water, a second basin, changed house or garden outside the pool zone, swatch rectangles, invented objects.",
          ].filter(Boolean).join("\n\n");
          console.log(JSON.stringify({ lvl: "info", fn: "generate-pool-render", session_id, msg: "meta_prompt_active", rewriter_model: meta.modelUsed, rewriter_latency_ms: meta.latencyMs, prose_length: meta.userPrompt.length }));
        } else {
          console.warn(JSON.stringify({ lvl: "warn", fn: "generate-pool-render", session_id, msg: "meta_prompt_fallback_to_blocks" }));
        }
      } catch (e) {
        console.warn(JSON.stringify({ lvl: "warn", fn: "generate-pool-render", session_id, msg: "meta_prompt_rewriter_threw", error: String((e as Error)?.message ?? e) }));
      }

      const imgResp = await fetchWithTimeout(imageUrl, {}, 30_000);
      if (!imgResp.ok) {
        throw new Error(
          `Impossibile leggere la foto originale (${imgResp.status})`,
        );
      }
      const imgBlob = await imgResp.blob();
      // Rete di sicurezza sul formato: se il client non manda larghezza e altezza
      // e prepareInputImage non le ricava, il selettore della size non ha su cosa
      // decidere e ripiega sul quadrato 1024x1024 — che costringe il modello a
      // ricomporre la scena per riempirlo. Le dimensioni vere si leggono dai primi
      // byte del file, senza decodificare l'immagine.
      if (!effectiveWidth || !effectiveHeight) {
        try {
          const probe = new Uint8Array(await imgBlob.slice(0, 65536).arrayBuffer());
          const dim = detectImageDimensions(probe);
          if (dim) {
            effectiveWidth = dim.width;
            effectiveHeight = dim.height;
            console.log(JSON.stringify({
              lvl: "info", fn: "generate-pool-render", session_id,
              msg: "source_dimensions_detected_from_bytes",
              width: dim.width, height: dim.height,
            }));
          }
        } catch (_e) { /* formato non riconosciuto: si prosegue col default */ }
      }

      // F1-parity (audit 16/07) — budget deadline-aware, 1 tentativo per tier.
      const PISCINE_BUDGET_MS = 140_000;
      const jobStartMs = requestStartedAt;
      const jobElapsed = () => Date.now() - jobStartMs;
      let sharedReferences: ImageReferenceInput[] = [];
      const generateCandidate = (prompt: string, soloProviderDiretto = false) => {
        const remaining = PISCINE_BUDGET_MS - jobElapsed() - 20_000;
        const qualityParams = parametriQualitaRender(body, requestStartedAt, soloProviderDiretto);
        return editImage({
          prompt,
          sourceImageBlob: imgBlob,
          effectiveWidth,
          effectiveHeight,

          ...qualityParams,

          maxRetries: 0,
          referenceImages: sharedReferences.length > 0 ? sharedReferences : undefined,
          metadata: {
            task_kind: "render_image_edit",
            company_id: session.company_id,
            session_id,
          },
        });
      };

      // Il primo tentativo va SOLO sul provider diretto, con tutto il budget.
      // Il secondo tier e' OpenRouter, che riceve la size come semplice testo nel
      // prompt e la ignora: da una foto verticale restituisce un 1024x1024, e per
      // riempire il quadrato il modello inventa scena ai lati — allarga il soggetto
      // e ridisegna quello che ha intorno. Dividere il budget a meta' per tenerlo
      // pronto affamava il provider buono e faceva consegnare proprio quei quadrati.
      // Misurato su infissi (sessione d655a562): diretto abortito a 53s quando ne
      // servivano ~60. Col diretto a budget pieno: 146s -> 58s e formato corretto.
      // RIFERIMENTI CONDIVISI — una foto per ogni elemento che l'operazione cambia
      // (tipologia o bordo — dal 05/10/2026 anche lap pool, plunge, semi-incassata,
      // fuori terra, minipiscina, compatta e sfioro nascosto —, accesso, rivestimento,
      // coping, area, acqua, accessori con la recinzione in vetro; tetto 3), con
      // legenda DOPO la prosa. Si leggono dallo stesso config da cui
      // nasce il prompt: il wizard lo salva piatto (niente legacy_config) e lo
      // rimanda nel body. Prima si leggevano solo operazione e tipologia.
      try {
        const refsCondivise = collectPoolReferenceImages(rawConfig as PoolReferenceConfig);
        if (refsCondivise.length > 0) {
          const fetched = await fetchSharedReferenceImages(refsCondivise, (entry) => console.log(JSON.stringify({ fn: "generate-pool-render", session_id, ...entry })));
          if (fetched.references.length > 0) {
            sharedReferences = fetched.references;
            finalProviderPrompt = `${finalProviderPrompt}\n\n${buildSharedReferenceLegend(fetched.references)}`;
          }
        }
      } catch (refErr) {
        console.warn(JSON.stringify({ lvl: "warn", fn: "generate-pool-render", session_id, msg: "shared_references_threw", error: String((refErr as Error)?.message ?? refErr) }));
      }

      finalProviderPrompt = [finalProviderPrompt, vincoloFonte3d(rawConfig)].filter(Boolean).join("\n\n");
      const regionRules=regionPrompt(rawConfig);
      if(regionRules) finalProviderPrompt+="\n\n"+regionRules;
      let providerResult: Awaited<ReturnType<typeof generateCandidate>>;
      try {
        providerResult = await generateCandidate(finalProviderPrompt, true);
      } catch (primoErr) {
        if (highQuality) throw primoErr;
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-pool-render", session_id,
          msg: "provider_diretto_fallito_si_passa_alla_catena",
          error: String((primoErr as Error)?.message ?? primoErr).substring(0, 200),
          nota: "il formato potrebbe non essere rispettato dal fallback",
        }));
        providerResult = await generateCandidate(finalProviderPrompt, false);
      }

      let deliveredAudit: ReturnType<typeof qualityAudit> | null = null;
    // ── QA VISION piscine (audit 16/07) ────────────────────────────────
      // Difetti tipici: DUE piscine, vasca con geometria/scala impossibile
      // (acqua in salita, bordi deformati), casa/giardino ridisegnati oltre
      // l'area piscina, prospettiva cambiata. 1 retry budget-gated.
      try {
        const qaPrompt = [
          "You are a LENIENT quality inspector for a swimming pool project, including removal.",
          "Image 1 = SOURCE photo of the real garden/outdoor space. Image 2 = CANDIDATE render (same space after the requested operation, including removal if specified).",
          'Answer STRICT JSON only: {"pass": boolean, "issues": [{"category": string, "detail": string}]}.',
          "Fail ONLY on clear, unambiguous violations:",
          "- duplicated_pool: TWO or more pools when the brief asks for one.",
          "- impossible_geometry: water surface not level, pool edges warped, pool floating above ground or clipping through structures.",
          "- non_target_change: the house facade or garden clearly redesigned beyond the pool installation area.",
          "- geometry_change: camera angle, perspective or crop clearly different from the source.",
          "- invented_objects: people, furniture or structures in neither the source nor the brief.",
          ...QA_BLOCCO_RICOMPOSIZIONE,
          "Also fail clear selected_feature_mismatch. Accept authorised differences from the source only when consistent with the selected operation. Do not guess hidden details.",
          checkBrief("pool",rawConfig),
        regionRules,
        ].join("\n");

        const sourceDataUrl = `data:${
          imgBlob.type || "image/jpeg"
        };base64,${bytesToBase64(new Uint8Array(await imgBlob.arrayBuffer()))}`;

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
        const qaResult = await inspectImage(providerResult.imageDataUrl);
        deliveredAudit=qualityAudit(qaResult,1);

        const qaIssues = (qaResult.issues ?? []).map((raw) => {
          if (typeof raw === "string") return { category: "unspecified", detail: raw };
          const r = raw as { category?: string; detail?: string };
          return { category: r.category ?? "unspecified", detail: r.detail ?? "" };
        });

        if (qaResult.checked && !qaResult.pass && qaIssues.length > 0 && jobElapsed() < (highQuality ? 40_000 : 95_000)) {
          console.log(JSON.stringify({
            fn: "generate-pool-render",
            msg: "qa_failed_retry_corrective",
            session_id,
            issues: qaIssues.map((i) => i.category),
          }));
          const primoTentativo = providerResult;
          // Il retry va anch'esso sul solo provider diretto. Se finisse su OpenRouter
          // tornerebbe un quadrato, e un retry che rompe il formato consegna un render
          // peggiore di quello che stava correggendo — pagandolo. Se il diretto non ce
          // la fa, si tiene il primo tentativo senza spendere altro.
          //
          // Vincolare il provider non basta pero' a garantire il formato: il
          // diretto puo' rispondere senza errore e ignorare comunque la size, e
          // un `catch` non intercetta una risposta riuscita ma quadrata. Si
          // misura quindi il formato delle due immagini e si scarta il retry se
          // rompe un formato che il primo tentativo aveva azzeccato.
          const formatoAtteso = effectiveWidth && effectiveHeight
            ? { width: effectiveWidth, height: effectiveHeight }
            : null;
          const primoDim = detectImageDimensions(
            dataUrlToBytes(primoTentativo.imageDataUrl).bytes,
          );
          const primoFormatoOk = !describeFormatMismatch(formatoAtteso, primoDim);
          try {
            const retryResult = await generateCandidate(`${finalProviderPrompt}

[QC FAILURE — MANDATORY CORRECTIONS]
The previous attempt failed quality control with these violations:
${qaIssues.map((i) => `- ${i.category}: ${i.detail}`).join("\n")}
Regenerate applying the FULL brief. ABSOLUTE rules: exactly ONE pool with a perfectly level water surface and straight coherent edges, house and garden untouched outside the installation area, same camera and crop.`, true);
            const retryDim = detectImageDimensions(
              dataUrlToBytes(retryResult.imageDataUrl).bytes,
            );
            const retryMismatch = describeFormatMismatch(formatoAtteso, retryDim);
            if (retryMismatch && primoFormatoOk) {
              console.warn(JSON.stringify({
                lvl: "warn", fn: "generate-pool-render", session_id,
                msg: "qa_retry_scartato_formato_peggiore",
                motivo: retryMismatch,
                primo: primoDim ? `${primoDim.width}x${primoDim.height}` : null,
                retry: retryDim ? `${retryDim.width}x${retryDim.height}` : null,
              }));
              providerResult = primoTentativo;
            } else {
              providerResult = retryResult;
            deliveredAudit=null;
            if(tempoQaRender(requestStartedAt)>1500){
              const finalCheck=await inspectImage(providerResult.imageDataUrl).catch(()=>null);
              if(finalCheck) deliveredAudit=qualityAudit(finalCheck,2);
            }
            }
          } catch (retryErr) {
            console.warn(JSON.stringify({
              lvl: "warn", fn: "generate-pool-render", session_id,
              msg: "qa_retry_fallito_si_tiene_il_primo",
              error: String((retryErr as Error)?.message ?? retryErr).substring(0, 200),
            }));
            providerResult = primoTentativo;
          }
        } else if (qaResult.checked && qaResult.pass) {
          // Il QA promosso non lasciava traccia: si deduceva dall'ASSENZA della
          // riga di bocciatura. Silenzio = successo e' una pessima proprieta'.
          console.log(JSON.stringify({
            fn: "generate-pool-render",
            msg: "qa_passed_first_attempt",
            session_id,
            qa_model: qaResult.modelUsed,
          }));
        } else if (qaResult.checked && !qaResult.pass) {
          console.warn(JSON.stringify({
            fn: "generate-pool-render",
            msg: "qa_failed_retry_skipped_budget",
            session_id,
            issues: qaIssues.map((i) => i.category),
            elapsed_ms: jobElapsed(),
          }));
        }
      } catch (qaErr) {
        console.warn(
          "[generate-pool-render] QA vision error (ignored):",
          qaErr instanceof Error ? qaErr.message : String(qaErr),
        );
      }
      const providerKey = providerResult.providerUsed === "openrouter"
        ? "openrouter_image"
        : "openai";
      const modelUsed = providerResult.modelUsed;
      const providerRawResponse = {
        ...providerResult.rawResponse,
        _provider_used: providerResult.providerUsed,
        _model_used: modelUsed,
        _cost_usd: providerResult.costUsd ?? null,
        _cost_is_estimated: providerResult.costIsEstimated,
        _latency_ms: providerResult.latencyMs,
      };

      const uploadPayload = dataUrlToBytes(providerResult.imageDataUrl);
      const resultPath =
        `${session.company_id}/${session_id}/render_piscine_${Date.now()}.${uploadPayload.extension}`;
      const { error: uploadErr } = await supabase.storage.from(
        "piscine-results",
      ).upload(resultPath, uploadPayload.bytes, {
        contentType: uploadPayload.mimeType,
        upsert: true,
      });
      if (uploadErr) {
        throw new Error(`Errore upload risultato: ${uploadErr.message}`);
      }

      const { data: publicUrlData } = supabase.storage.from("piscine-results")
        .getPublicUrl(resultPath);
      const resultUrl = publicUrlData.publicUrl;
      const capture = await captureRealCost({
        supabase,
        providerKey,
        model: modelUsed,
        rawResponse: providerRawResponse,
        legacyFallbackEur: Number(providerRawResponse._cost_usd ?? 0) > 0
          ? Number(providerRawResponse._cost_usd) * 0.92
          : 0.039,
      });
      const { data: providerConfig } = await supabase
        .from("render_provider_config")
        .select("id, cost_billed_per_render, renders_generated")
        .eq("provider_key", providerKey)
        .maybeSingle();
      const costReal = capture.cost_eur;
      const costBilled = Number(providerConfig?.cost_billed_per_render ?? 0.10);

      await supabase
        .from("render_piscine_sessions")
        .update({
          status: "completed",
          result_urls: [resultUrl],
          prompt_used: finalProviderPrompt,
          prompt_version: promptVersion,
          prompt_char_count: finalProviderPrompt.length,
          provider_key: providerKey,
          cost_real: costReal,
          cost_billed: costBilled,
          config_snapshot: {
            ...rawConfig,
            render_evidence:renderEvidence(requestStartedAt,sharedReferences), qa_audit:deliveredAudit,
            pool_render_payload: promptPayload,
            provider_model_used: modelUsed,
            provider_attempts: providerResult.attempts,
          },
          analisi_piscine: promptPayload.scene_analysis,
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

      return new Response(
        JSON.stringify({
          success: true,
          session_id,
          result_url: resultUrl,
          result_urls: [resultUrl],
          provider: providerKey,
          model: modelUsed,
          attempts: providerResult.attempts,
          prompt_version: promptVersion,
          prompt_char_count: finalProviderPrompt.length,
        }),
        {
          status: 200,
          headers: { ...CORS, "Content-Type": "application/json" },
        },
      );
    })().catch(async (jobErr: unknown) => {
      const msg = jobErr instanceof Error ? jobErr.message : String(jobErr);
      console.error("[generate-pool-render] background error:", msg);
      // F1-parity — refund_all: rimborsa TUTTI i consume scoperti.
      await supabase.rpc("refund_render_credit_all", {
        _company_id: session.company_id,
        _session_id: session_id,
        _reason_meta: {
          vertical: "piscine",
          edge_fn: "generate-pool-render",
          error: msg.substring(0, 500),
          background_failure: true,
        },
      });
      await supabase
        .from("render_piscine_sessions")
        .update({
          status: "failed",
          error_message: msg,
          processing_completed_at: new Date().toISOString(),
        })
        .eq("id", session_id);
    });

    runInBackground(renderJob);
    return acceptedRenderResponse(session_id);
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[generate-pool-render] error:", msg);
    try {
      if (currentSessionId) {
        if (creditDeducted && refundableCompanyId) {
          await supabase.rpc("refund_render_credit_all", {
        _company_id: refundableCompanyId,
        _session_id: currentSessionId,
        _reason_meta: {
              vertical: "piscine",
              edge_fn: "generate-pool-render",
              error: msg.substring(0, 500),
            },
      });
        }
        await supabase.from("render_piscine_sessions").update({
          status: "failed",
          error_message: msg,
        }).eq("id", currentSessionId);
      }
    } catch { /* ignore */ }

    return new Response(
      JSON.stringify({ error: "render_failed", message: msg }),
      {
        status: 500,
        headers: { ...CORS, "Content-Type": "application/json" },
      },
    );
  }
});
import { vincoloFonte3d } from "../../../shared/render-planimetria/fonte3d.ts";
