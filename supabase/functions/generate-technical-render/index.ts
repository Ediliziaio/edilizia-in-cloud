import {renderEvidence} from "../../../shared/render-quality/verdict.ts";
import {regionPrompt} from "../../../shared/render-quality/regions.ts";
import {qualityAudit,checkBrief} from "../../../shared/render-quality/verdict.ts";
import { parametriQualitaRender, qualitaImmagineRender, tempoQaRender } from "../../../shared/render-quality/quality.ts";
// generate-technical-render — Edge Function EiC
// Generic production backend for technical render modules:
// ristrutturazioni, pavimenti-esterni, giardini, porte-blindate, porte-interne.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { rewriteDomainPrompt } from "../_shared/ai-provider/domainRewriter.ts";
import { TECHNICAL_REWRITER_PROFILE } from "../_shared/ai-provider/technicalRewriterProfile.ts";
import { detectImageDimensions } from "../_shared/imageDimensions.ts";
import { requireAuth } from "../_shared/auth.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";
import { renderAIConsentito } from "../_shared/renderAINegato.ts";
import { deductRenderCreditSafe } from "../_shared/renderCreditDeduct.ts";
import { captureRealCost } from "../_shared/renderCost.ts";
import { prepareInputImage } from "../_shared/renderImage.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { editImage } from "../_shared/ai-provider/image.ts";
import type { ImageReferenceInput } from "../_shared/ai-provider/image.ts";
import { loadCatalogReferences } from "../_shared/renderCatalogReferences.ts";
import { callVisionQa, QA_BLOCCO_RICOMPOSIZIONE } from "../_shared/ai-provider/visionQa.ts";
import { buildInteriorDoorPrompt } from "../../../shared/render-interior-door/interiorDoorPromptBuilder.ts";
import { buildSecurityDoorPrompt } from "../../../shared/render-security-door/securityDoorPromptBuilder.ts";
import { buildGardenPrompt } from "../../../shared/render-garden/gardenPromptBuilder.ts";
import { buildExteriorFloorPrompt } from "../../../shared/render-exterior-floor/exteriorFloorPromptBuilder.ts";
import { bridgeTechnicalConfig } from "../../../shared/render-technical/bridge.ts";
import { collectTechnicalReferenceImages } from "../../../shared/render-technical/referenceImages.ts";
import { buildSharedReferenceLegend, fetchSharedReferenceImages } from "../_shared/renderReferenceFetch.ts";

type TechnicalModuleId =
  | "ristrutturazioni"
  | "pavimenti-esterni"
  | "giardini"
  | "porte-blindate"
  | "porte-interne";

const MODULE_IDS: TechnicalModuleId[] = [
  "ristrutturazioni",
  "pavimenti-esterni",
  "giardini",
  "porte-blindate",
  "porte-interne",
];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

declare const EdgeRuntime:
  | { waitUntil?: (promise: Promise<unknown>) => void }
  | undefined;

function runInBackground(promise: Promise<unknown>) {
  if (
    typeof EdgeRuntime !== "undefined" &&
    typeof EdgeRuntime?.waitUntil === "function"
  ) {
    EdgeRuntime.waitUntil(promise);
    return;
  }

  promise.catch((err) => {
    console.error(
      "[generate-technical-render] background fallback error:",
      err,
    );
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

const MODULE_RULES: Record<TechnicalModuleId, {
  label: string;
  mission: string;
  sceneInventory: string[];
  targetMap: string[];
  buildability: string[];
  specification: string[];
  negative: string[];
}> = {
  ristrutturazioni: {
    label: "Renovation orchestration",
    mission:
      "surgical photorealistic renovation orchestration of only the visible and compatible systems in the same photographed scene",
    sceneInventory: [
      "classify the photo first: bathroom, room, kitchen-room, facade, roof, outdoor or mixed compatible scene",
      "do not combine domains that cannot coexist in this single photo",
      "read architecture shell, openings, fixed functional anchors, visible surfaces, movable objects, context, light and shadows",
    ],
    targetMap: [
      "global target zones must distinguish primary, secondary, untouched, forbidden and ambiguous zones",
      "every active domain must have a visible target zone",
      "systems outside the visible photo must be excluded rather than hallucinated",
    ],
    buildability: [
      "resolve domain dependencies before visual editing: demolition/removal first, surfaces second, openings/fixtures third, furniture/accessories later, decor last",
      "preserve geometry when a system is color-only or refinish-only",
      "if unresolved conflict remains, do not force an impossible hybrid final scene",
    ],
    specification: [
      "produce one coherent final renovated scene, not stacked prompts",
      "coordinate materials, finishes, target zones and preservation rules across all active systems",
      "remove old/new hybrid states completely where a system is replaced",
    ],
    negative: [
      "do not generate bathroom plus roof, interior plus exterior facade, or other incompatible single-photo combinations",
      "do not invent systems outside the photographed scope",
      "do not change non-target architecture, openings, crop or perspective",
    ],
  },
  "pavimenti-esterni": {
    label: "Exterior flooring",
    mission:
      "surgical photorealistic exterior flooring replacement on the same photographed property",
    sceneInventory: [
      "read patio, terrace, path, driveway, pool edge, steps, thresholds, lawn, deck, facade and visible level changes",
      "identify current paving pattern, joints, borders, wear, slope impression and drainage cues",
      "preserve house, openings, non-target garden, pool basin, pergola and outdoor furniture",
    ],
    targetMap: [
      "target surface map must specify exact front/back/left/right limits and adjacent surfaces to preserve",
      "include thresholds, steps, pool coping, occluded zones and crisp material transition lines",
      "do not spread new material onto walls, doors, lawn, pool water or non-target deck",
    ],
    buildability: [
      "new surface thickness must align with doors, thresholds, steps and existing ground plane",
      "show plausible slope/runoff behavior for outdoor use",
      "large slabs need sparse joints, deck needs board direction/open gaps, pavers need stable modular pattern",
    ],
    specification: [
      "material must read as exterior-grade and installable, not indoor texture pasted outside",
      "remove all old paving grid, grout or texture ghosts when replacing",
      "build clean perimeter cuts, borders, coping and junctions",
    ],
    negative: [
      "do not create floating pavement or impossible threshold heights",
      "do not change pool basin unless explicitly requested",
      "do not leave hybrid old/new paving states",
    ],
  },
  giardini: {
    label: "Garden redesign",
    mission:
      "surgical photorealistic garden redesign on the same photographed property",
    sceneInventory: [
      "read lawn, existing beds, hedges, trees, paths, hardscape, pool/pergola if present, fences, walls, furniture and view corridors",
      "preserve house, facade, non-target hardscape, pool/pergola, important trees, sky and neighboring context",
      "identify visual scale, maintenance level, sun/shadow and passage routes",
    ],
    targetMap: [
      "target zones must distinguish main lawn, perimeter beds, border-house zones, poolside green zones, paths, relax areas and untouched zones",
      "maintain no-plant zones around doors, paths, pool water, technical passages and visual corridors",
      "keep breathing space; do not overfill the garden",
    ],
    buildability: [
      "planting envelope must control plausible heights, density, distances from facade/windows/paths/pool/pergola and maintenance intent",
      "trees must be scaled to the visible garden and cast coherent shadows",
      "hedges must screen realistically without becoming artificial green walls unless explicitly intended",
    ],
    specification: [
      "selected garden style must appear through plant palette, density, borders, materials and path logic",
      "declutter removes only superfluous objects and never empties the garden unnaturally",
      "paths and ground covers must follow useful circulation, not random curves",
    ],
    negative: [
      "do not add random nursery-catalog plants",
      "do not invent pools, pergolas or luxury resort staging",
      "do not block windows, doors, paths or pool coping with vegetation unless selected",
    ],
  },
  "porte-blindate": {
    label: "Security door replacement",
    mission:
      "surgical photorealistic security door replacement on the same photographed entrance",
    sceneInventory: [
      "read entrance side, target opening, existing door, frame/casing, wall, floor, skirting, threshold, adjacent switches/intercom/furniture and light",
      "preserve surrounding walls, floor, skirting, corridor/facade context and all non-target fixtures",
      "detect whether the visible side is internal, external, landing or villa entrance",
    ],
    targetMap: [
      "target opening map must distinguish leaf, frame, casing, threshold, sidelights/transom if selected and adjacent preserved wall/floor areas",
      "new system must occupy the existing opening unless an explicit plausible side-light/transom conversion is selected",
      "intervention limits must be clean: no spill onto adjacent walls or floor",
    ],
    buildability: [
      "door proportions, frame thickness, handle/knob/pull-bar scale, defender and peephole must be plausible",
      "rasomuro requires minimal casing and flush-wall logic; double leaf and side-light require opening plausibility",
      "threshold and floor junction must look installed, not pasted",
    ],
    specification: [
      "remove old door, old frame ghosts, incompatible glass/panels and trim remnants completely when replacing",
      "visible-side finish must match the photographed side; do not mix internal/external panels illogically",
      "make the door look solid, premium and security-grade without turning it into a technical diagram",
    ],
    negative: [
      "do not move the doorway or redesign the entrance",
      "do not create impossible sidelights, oversized hardware or hybrid old/new frames",
      "do not alter non-target walls, floors or fixtures",
    ],
  },
  "porte-interne": {
    label: "Interior door replacement",
    mission:
      "surgical photorealistic interior door replacement on the same photographed room/interior",
    sceneInventory: [
      "read room type, target doorway, existing door, wall, floor, skirting, ceiling, nearby furniture, switches, radiators and light",
      "preserve surrounding walls, floor, skirting, ceiling, non-target furniture and adjacent visible room",
      "detect available wall space for sliding systems and ceiling relation for full-height doors",
    ],
    targetMap: [
      "target opening map must distinguish leaf, frame/casing, threshold/passage, wall-sliding area if needed and preserved adjacent surfaces",
      "external sliding rail can appear only if wall space is plausibly free",
      "pocket sliding must not show an external rail and must remove old swing-door traces",
    ],
    buildability: [
      "door type must be compatible with opening width, height, ceiling, skirting and nearby objects",
      "flush doors require minimal/no casing; glazed doors require realistic glass, frame and privacy behavior",
      "handles, hinges and hardware must be correctly scaled and positioned",
    ],
    specification: [
      "remove old door and incompatible frame/casing when replacing",
      "finish-only changes preserve exact geometry and opening mechanism",
      "opening mechanism must be readable: hinged, pocket sliding, wall sliding, folding, flush or glazed, never mixed",
    ],
    negative: [
      "do not redesign the room or move the doorway",
      "do not create sliding doors without available wall space",
      "do not leave old trim, swing traces or hybrid mechanisms",
    ],
  },
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function bullets(lines: Array<string | null | undefined>): string {
  return lines.filter((line): line is string => Boolean(line && line.trim()))
    .map((line) => `- ${line}`).join("\n");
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

function looksLikeStructuredDoorConfig(
  config: Record<string, unknown>,
): boolean {
  const interventi = (config as { interventi?: unknown }).interventi;
  const apertura = (config as { apertura?: unknown }).apertura;
  return Array.isArray(interventi) && interventi.length > 0 &&
    typeof apertura === "object" && apertura !== null &&
    typeof (config as { door_type?: unknown }).door_type === "string";
}

/**
 * Adatta il risultato di una libreria di prompt ricca (giardini, pavimenti
 * esterni, porte) alla forma che il resto di questa edge si aspetta.
 * Le quattro librerie ritornano la stessa struttura: systemPrompt, userPrompt,
 * promptVersion, blocks, validation {isValid, missingSections,
 * missingBusinessRules, warnings?}, normalizedConfig. Cambia solo il nome del
 * campo che descrive la mappa dei target.
 */
function adattaRisultatoRicco(
  built: {
    systemPrompt: string;
    userPrompt: string;
    promptVersion: string;
    blocks: Record<string, string>;
    validation: {
      isValid: boolean;
      missingSections: string[];
      missingBusinessRules: string[];
      warnings?: string[];
    };
    normalizedConfig: Record<string, unknown>;
  },
  chiaveTargetMap: string,
) {
  return {
    systemPrompt: built.systemPrompt,
    userPrompt: built.userPrompt,
    finalPrompt: `${built.systemPrompt}\n\n${built.userPrompt}`,
    promptVersion: built.promptVersion,
    // La configurazione ricca da cui e' nato il prompt: le foto di riferimento
    // si scelgono da QUESTA, cosi' il loro gating e' quello del prompt.
    configRicca: (built.normalizedConfig.legacy_config ?? null) as Record<string, unknown> | null,
    promptPayload: {
      scene_analysis: built.normalizedConfig.scene_analysis,
      target_map: built.normalizedConfig[chiaveTargetMap],
      replacement_manifest: built.normalizedConfig.replacement_manifest,
      validation: {
        is_valid: built.validation.isValid,
        warnings: built.validation.warnings ?? [],
        errors: [
          ...built.validation.missingSections.map((section) =>
            `Missing section: ${section}`
          ),
          ...built.validation.missingBusinessRules.map((rule) =>
            `Missing rule: ${rule}`
          ),
        ],
        required_blocks: Object.keys(built.blocks),
        missing_blocks: [] as string[],
      },
      blocks: built.blocks,
    },
  };
}

function leggiAnalisiEFoto(config: Record<string, unknown>) {
  const rawAnalysis = (config as { scene_analysis?: unknown }).scene_analysis;
  const photoMeta = (config as {
    photo_meta?: {
      width?: number;
      height?: number;
      orientation?: "portrait" | "landscape" | "square" | "unknown";
    };
  }).photo_meta ?? null;
  return { rawAnalysis, photoMeta };
}

function buildRichDoorPrompt(
  moduleType: "porte-interne" | "porte-blindate",
  config: Record<string, unknown>,
) {
  const { rawAnalysis, photoMeta } = leggiAnalisiEFoto(config);
  if (moduleType === "porte-interne") {
    const built = buildInteriorDoorPrompt(config, rawAnalysis, photoMeta);
    return adattaRisultatoRicco(
      built as unknown as Parameters<typeof adattaRisultatoRicco>[0],
      "target_opening_map",
    );
  }
  const built = buildSecurityDoorPrompt(config, rawAnalysis, photoMeta);
  return adattaRisultatoRicco(
    built as unknown as Parameters<typeof adattaRisultatoRicco>[0],
    "target_opening_map",
  );
}

/**
 * La configurazione generica della pagina (preset + testo libero) viene
 * tradotta nella configurazione ricca del modulo e passata alla libreria di
 * prompt dedicata. Prima di questo, giardini e pavimenti esterni finivano
 * SEMPRE nella tabella generica di regole qui sotto, e le porte ci finivano
 * ogni volta che la config non era gia' strutturata — cioe' sempre, perche' la
 * pagina non ha un form porta. Quattro librerie di prompt con i test verdi che
 * non raggiungevano mai il modello.
 */
function buildBridgedPrompt(
  moduleType: "giardini" | "pavimenti-esterni" | "porte-interne" | "porte-blindate",
  config: Record<string, unknown>,
) {
  const { rawAnalysis, photoMeta } = leggiAnalisiEFoto(config);
  const ricca = bridgeTechnicalConfig(moduleType, config);
  if (moduleType === "giardini") {
    const built = buildGardenPrompt(ricca, rawAnalysis, photoMeta);
    return adattaRisultatoRicco(
      built as unknown as Parameters<typeof adattaRisultatoRicco>[0],
      "target_zones_map",
    );
  }
  if (moduleType === "pavimenti-esterni") {
    const built = buildExteriorFloorPrompt(ricca, rawAnalysis, photoMeta);
    return adattaRisultatoRicco(
      built as unknown as Parameters<typeof adattaRisultatoRicco>[0],
      "target_surface_map",
    );
  }
  return buildRichDoorPrompt(moduleType, ricca);
}

function buildTechnicalPrompt(args: {
  moduleType: TechnicalModuleId;
  config: Record<string, unknown>;
}) {
  const { moduleType, config } = args;
  if (
    (moduleType === "porte-interne" || moduleType === "porte-blindate") &&
    looksLikeStructuredDoorConfig(config)
  ) {
    return buildRichDoorPrompt(moduleType, config);
  }
  if (
    moduleType === "giardini" || moduleType === "pavimenti-esterni" ||
    moduleType === "porte-interne" || moduleType === "porte-blindate"
  ) {
    return buildBridgedPrompt(moduleType, config);
  }
  // Solo "ristrutturazioni" resta sulla tabella generica: la sua libreria vive
  // in src/modules e non e' importabile dall'edge.
  const rules = MODULE_RULES[moduleType];
  const interventionPreset = text(
    config.interventionPreset,
    "technical_render",
  );
  const targetArea = text(
    config.targetArea,
    "visible target area in the uploaded photo",
  );
  const materialOrSystem = text(
    config.materialOrSystem,
    "selected technical system",
  );
  const colorAndFinish = text(
    config.colorAndFinish,
    "selected color and finish",
  );
  const technicalDetails = text(
    config.technicalDetails,
    "follow all selected technical details",
  );
  const preserveNotes = text(
    config.preserveNotes,
    "preserve all non-target elements",
  );
  const intensity = text(config.intensity, "media");

  const sceneAnalysis = {
    module_type: moduleType,
    label: rules.label,
    preset: interventionPreset,
    single_photo_scope: true,
    scene_inventory_required: rules.sceneInventory,
  };

  const targetMap = {
    target_area: targetArea,
    target_rules: rules.targetMap,
    untouched_context: preserveNotes,
  };

  const replacementManifest = {
    action: interventionPreset,
    material_or_system: materialOrSystem,
    color_and_finish: colorAndFinish,
    intensity,
    additions: ["add only selected visible systems/details"],
    removals: [
      "remove incompatible old elements and ghost traces only when the selected intervention requires replacement",
    ],
    replacements: [`apply ${materialOrSystem} to ${targetArea}`],
    preserve_exactly: preserveNotes.split(",").map((item) => item.trim())
      .filter(Boolean),
    technical_details: technicalDetails,
  };

  const blocks: Record<string, string> = {
    A: `[BLOCK A - MISSION]\nYou are a professional image-editing renderer for ${rules.mission}. Mandatory: same property/room, same camera angle, same perspective, same image dimensions, same photographed context, no artistic reinterpretation and no different-scene generation.`,
    B: `[BLOCK B - EXISTING SCENE INVENTORY]\nInfer the photographed scene carefully before editing.\n${
      bullets(rules.sceneInventory)
    }`,
    C: `[BLOCK C - TARGET MAP]\nTarget area: ${targetArea}\n${
      bullets(rules.targetMap)
    }`,
    D: `[BLOCK D - BUILDABILITY / COMPATIBILITY ENVELOPE]\n${
      bullets(rules.buildability)
    }\nSelected intensity: ${intensity}`,
    E: `[BLOCK E - REPLACEMENT MANIFEST]\nPreset/action: ${interventionPreset}\nSystem/material: ${materialOrSystem}\nColor/finish: ${colorAndFinish}\nTechnical details: ${technicalDetails}\nPreserve exactly: ${preserveNotes}`,
    F: `[BLOCK F - TECHNICAL SPECIFICATION]\n${bullets(rules.specification)}`,
    G: `[BLOCK G - INTEGRATION AND RESTORATION RULES]\nAll new elements must be physically integrated into the original scene. Rebuild junctions, edges, contact shadows and surface continuity cleanly. Remove incompatible old traces completely. Do not leave hybrid old/new states.`,
    H: `[BLOCK H - PROPERTY / ROOM INTEGRITY]\nPreserve non-target architecture, openings, surrounding surfaces, furniture/objects, sky/context where visible, crop, perspective, proportions and lighting direction. ${preserveNotes}`,
    I: `[BLOCK I - PHOTOREALISM RULES]\nRealistic materials, realistic scale, contact occlusion, shadows, reflections and installation details. Avoid pasted overlays, warped geometry, fake CGI showroom look and decorative inventions unrelated to the selected intervention.`,
    J: `[BLOCK J - NEGATIVE CONSTRAINTS]\n${
      bullets(rules.negative)
    }\n- do not show prompt text or technical notes in the image\n- do not alter non-target systems\n- do not invent unrelated luxury staging or extra products`,
    K: `[BLOCK K - QUALITY BAR]\nProfessional commercial renovation visualization, high-trust same-scene realism, selected system clearly recognizable, technically plausible and suitable for sales/preventivi.`,
  };

  const userPrompt = Object.values(blocks).slice(1).join("\n\n");
  const finalPrompt = `${blocks.A}\n\n${userPrompt}`;
  const requiredBlocks = [
    "A",
    "B",
    "C",
    "D",
    "E",
    "F",
    "G",
    "H",
    "I",
    "J",
    "K",
  ] as const;
  const missingBlocks = requiredBlocks.filter((key) =>
    !blocks[key]?.includes(`[BLOCK ${key}`)
  );
  const validation = {
    is_valid: missingBlocks.length === 0,
    warnings: [] as string[],
    errors: missingBlocks.map((key) => `Missing or malformed BLOCK ${key}`),
    required_blocks: Object.keys(blocks),
    missing_blocks: missingBlocks,
  };

  return {
    systemPrompt: blocks.A,
    userPrompt,
    finalPrompt,
    promptVersion: `technical-${moduleType}-v1.0.0`,
    configRicca: null as Record<string, unknown> | null,
    promptPayload: {
      scene_analysis: sceneAnalysis,
      target_map: targetMap,
      replacement_manifest: replacementManifest,
      validation,
      blocks,
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  let supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  let currentSessionId: string | null = null;
  let refundableCompanyId: string | null = null;
  let requestUserId: string | null = null;
  let refundableVertical = "technical";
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
    currentSessionId = session_id ?? null;

    if (!session_id) {
      return jsonResponse({
        error: "validation_error",
        message: "session_id is required",
      }, 400);
    }

    const { data: session, error: sessionErr } = await supabase
      .from("render_technical_sessions")
      .select("*")
      .eq("id", session_id)
      .single();

    if (sessionErr || !session) {
      return jsonResponse({
        error: "not_found",
        message: "Sessione render non trovata",
      }, 404);
    }
    refundableCompanyId = session.company_id as string;

    const moduleType = session.module_type as TechnicalModuleId;
    refundableVertical = moduleType;
    if (!MODULE_IDS.includes(moduleType)) {
      return jsonResponse({
        error: "validation_error",
        message: "Modulo render tecnico non supportato",
      }, 400);
    }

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
      return jsonResponse({
        error: "forbidden",
        message: "Accesso negato alla sessione render",
      }, 403);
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
        _table: "render_technical_sessions",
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
        _reason_meta: { source: "stale_takeover", edge_fn: "generate-technical-render" },
      });
    }

    const deductResult = await deductRenderCreditSafe(supabase, {
      companyId: session.company_id as string,
      sessionId: session_id,
      userId,
      reasonMeta: {
        vertical: moduleType,
        edge_fn: "generate-technical-render",
      },
      logTag: "generate-technical-render",
    });

    if (deductResult.status === "insufficient") {
      await supabase.rpc("release_render_vertical_session", {
        _table: "render_technical_sessions",
        _session_id: session_id,
      });
      return jsonResponse({
        error: "insufficient_credits",
        message: "Crediti render insufficienti",
      }, 402);
    }
    creditDeducted = true;

    const renderJob = (async () => {
      const originalPath = session.original_photo_url as string;
      if (!originalPath) throw new Error("Foto originale mancante");

      const prepared = await prepareInputImage({
        supabase,
        bucket: "render-originals",
        originalPath,
        hintWidth: target_width ?? null,
        hintHeight: target_height ?? null,
      });

      const rawConfig =
        (config || (session.config as Record<string, unknown>) || {}) as Record<
          string,
          unknown
        >;
      const costruito = buildTechnicalPrompt({ moduleType, config: rawConfig });
      const { userPrompt, promptVersion, promptPayload } = costruito;
      let finalPrompt = costruito.finalPrompt;

      // META-PROMPT REWRITER: l'ultimo verticale senza prosa. I prompt ricchi
      // dei moduli tecnici sono i piu' lunghi (11-14 000 caratteri). Il
      // compattatore riceve le parole del cliente (config generica) piu' il
      // payload dell'adattatore. Fallback silenzioso e loggato sui blocchi.
      try {
        const meta = await rewriteDomainPrompt(
          {
            config: { module_type: moduleType, config: rawConfig, ...promptPayload },
            metadata: { task_kind: "render_prompt_rewrite", company_id: session.company_id as string, session_id },
          },
          TECHNICAL_REWRITER_PROFILE,
        );
        if (meta) {
          const preserva = String((rawConfig as { preserveNotes?: unknown }).preserveNotes ?? "").trim();
          finalPrompt = [
            "You are an expert photorealistic Italian renovation render artist. Edit the source photo as instructed below. Output a clean photograph-quality result.",
            meta.userPrompt,
            preserva ? `Preserve EXACTLY as photographed, as listed by the customer: ${preserva}.` : "",
            "Avoid: cartoon, painterly, fake CGI, AI restyling, warped geometry, hybrid old/new state, changes outside the target, swatch rectangles, invented objects.",
          ].filter(Boolean).join("\n\n");
          console.log(JSON.stringify({ lvl: "info", fn: "generate-technical-render", session_id, msg: "meta_prompt_active", rewriter_model: meta.modelUsed, rewriter_latency_ms: meta.latencyMs, prose_length: meta.userPrompt.length }));
        } else {
          console.warn(JSON.stringify({ lvl: "warn", fn: "generate-technical-render", session_id, msg: "meta_prompt_fallback_to_blocks" }));
        }
      } catch (e) {
        console.warn(JSON.stringify({ lvl: "warn", fn: "generate-technical-render", session_id, msg: "meta_prompt_rewriter_threw", error: String((e as Error)?.message ?? e) }));
      }

      if (!promptPayload.validation.is_valid) {
        const missing = promptPayload.validation.errors?.join(", ") ||
          "blocchi obbligatori mancanti";
        console.error("[generate-technical-render] prompt validation failed:", {
          moduleType,
          session_id,
          missing_blocks: promptPayload.validation.missing_blocks,
        });
        throw new Error(`Prompt tecnico non valido: ${missing}`);
      }

      const imgResp = await fetchWithTimeout(prepared.url, {}, 30_000);
      if (!imgResp.ok) {
        throw new Error(
          `Impossibile leggere la foto originale (${imgResp.status})`,
        );
      }
      const imgBlob = await imgResp.blob();
      let effectiveWidth = prepared.effective_width ?? target_width ?? undefined;
      let effectiveHeight = prepared.effective_height ?? target_height ??
        undefined;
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
              lvl: "info", fn: "generate-technical-render", session_id,
              msg: "source_dimensions_detected_from_bytes",
              width: dim.width, height: dim.height,
            }));
          }
        } catch (_e) { /* formato non riconosciuto: si prosegue col default */ }
      }

      // F1-parity (audit 16/07) — budget deadline-aware, 1 tentativo per tier.
      const TECH_BUDGET_MS = 140_000;
      const jobStartMs = requestStartedAt;
      const jobElapsed = () => Date.now() - jobStartMs;
      // Foto prodotto del catalogo dell'azienda (scelte nel wizard, max 4):
      // riempite PRIMA del primo tentativo e allegate al modello come reference.
      let productCount=0;
      let catalogReferences: ImageReferenceInput[] = [];
      // Foto condivise davvero allegate («cartella/file»): finiscono nello snapshot
      // della sessione, per poter dire dopo il render quale foto ha guidato il modello.
      let riferimentiCondivisi: string[] = [];
      const generateCandidate = (prompt: string, soloProviderDiretto = false) => {
        const remaining = TECH_BUDGET_MS - jobElapsed() - 20_000;
        const qualityParams = parametriQualitaRender(body, requestStartedAt, soloProviderDiretto);
        return editImage({
          prompt,
          sourceImageBlob: imgBlob,
          effectiveWidth,
          effectiveHeight,

          ...qualityParams,

          maxRetries: 0,
          referenceImages: catalogReferences.length > 0 ? catalogReferences : undefined,
          metadata: {
            task_kind: "render_image_edit",
            company_id: session.company_id as string,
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
      // CATALOGO RENDER — le foto dei prodotti dell'azienda scelte nel wizard
      // diventano immagini di riferimento per il modello, con una legenda appesa
      // DOPO la prosa (come le liste di preservazione).
      try {
        const catalogo = await loadCatalogReferences({
          supabase,
          companyId: session.company_id as string,
          assetIds: (rawConfig as Record<string, unknown> | null)?.catalogo_reference_ids,
          log: (entry) => console.log(JSON.stringify({ fn: "generate-technical-render", session_id, ...entry })),
        });
        if (catalogo.references.length > 0) {
          productCount=catalogo.references.length;
          catalogReferences = catalogo.references;
          finalPrompt = `${finalPrompt}\n\n${catalogo.legend}`;
        }
        if (catalogo.missing.length > 0) {
          console.warn(JSON.stringify({
            lvl: "warn", fn: "generate-technical-render", session_id,
            msg: "catalog_references_mancanti", mancanti: catalogo.missing,
          }));
        }
      } catch (catErr) {
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-technical-render", session_id,
          msg: "catalog_references_threw", error: String((catErr as Error)?.message ?? catErr),
        }));
      }

      // RIFERIMENTI CONDIVISI (libreria uguale per tutti: forma della porta,
      // materia della pavimentazione; dal 05/10/2026 anche i nove tipi di porta
      // interna, gradini e bordi dei pavimenti esterni, siepe, camminamento e
      // segnapasso del giardino). Ogni modulo legge SOLO le proprie tabelle
      // (shared/render-technical/referenceImages.ts) e le sceglie dalla config
      // ricca da cui e' nato il prompt. Entrano negli slot lasciati liberi dal
      // catalogo dell'azienda: al massimo 4 immagini in tutto. Il secondo
      // tentativo (QA) le riceve anche lui: generateCandidate legge
      // catalogReferences al momento della chiamata.
      try {
        const refsCondivise = collectTechnicalReferenceImages(moduleType, costruito.configRicca);
        const slotLiberi = 4 - catalogReferences.length;
        if (refsCondivise.length > 0 && slotLiberi > 0) {
          const fetched = await fetchSharedReferenceImages(
            refsCondivise.slice(0, slotLiberi),
            (entry) => console.log(JSON.stringify({ fn: "generate-technical-render", session_id, module: moduleType, ...entry })),
          );
          if (fetched.references.length > 0) {
            // Image 1 = foto da modificare; le condivise seguono quelle del catalogo.
            const primaCondivisa = 2 + catalogReferences.length;
            catalogReferences = [...catalogReferences, ...fetched.references];
            finalPrompt = `${finalPrompt}\n\n${buildSharedReferenceLegend(fetched.references, primaCondivisa)}`;
            const mancanti = new Set(fetched.missing.map((m) => m.url));
            riferimentiCondivisi = refsCondivise.slice(0, slotLiberi)
              .filter((r) => !mancanti.has(r.url))
              .map((r) => `${r.folder}/${r.filename}`);
          }
        }
      } catch (refErr) {
        console.warn(JSON.stringify({ lvl: "warn", fn: "generate-technical-render", session_id, msg: "shared_references_threw", error: String((refErr as Error)?.message ?? refErr) }));
      }

      finalPrompt = [finalPrompt, vincoloFonte3d(rawConfig),regionPrompt(rawConfig)].filter(Boolean).join("\n\n");
      let providerResult: Awaited<ReturnType<typeof generateCandidate>>;
      try {
        providerResult = await generateCandidate(finalPrompt, true);
      } catch (primoErr) {
        if (highQuality) throw primoErr;
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-technical-render", session_id,
          msg: "provider_diretto_fallito_si_passa_alla_catena",
          error: String((primoErr as Error)?.message ?? primoErr).substring(0, 200),
          nota: "il formato potrebbe non essere rispettato dal fallback",
        }));
        providerResult = await generateCandidate(finalPrompt, false);
      }

      let deliveredAudit: ReturnType<typeof qualityAudit> | null = null;
    // ── QA VISION technical (audit 16/07) — generica multi-modulo ──────
      // (ristrutturazioni, giardini, porte, pavimenti esterni): duplicazioni,
      // aperture inventate/spostate, prospettiva cambiata, oggetti inventati.
      try {
        const qaPrompt = [
          "You are a LENIENT quality inspector for a renovation visualization render.",
          "Image 1 = SOURCE photo of the real space. Image 2 = CANDIDATE render (same space renovated per brief).",
          'Answer STRICT JSON only: {"pass": boolean, "issues": [{"category": string, "detail": string}]}.',
          "Fail ONLY on clear, unambiguous violations:",
          "- duplicated_elements: TWO of an element that exists once (two identical doors on one opening, duplicated fixtures or furniture).",
          "- invented_openings: windows or doors added, removed or relocated compared to the source.",
          "- geometry_change: camera angle, perspective or crop clearly different from the source.",
          "- invented_objects: structures, furniture or people in neither the source photo nor the brief.",
          ...QA_BLOCCO_RICOMPOSIZIONE,
          "Also fail clear selected_feature_mismatch. Accept authorised differences from the source only when consistent with the selected operation. Do not guess hidden details.",
          checkBrief(moduleType,rawConfig),
          regionPrompt(rawConfig),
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
            company_id: session.company_id as string,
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
            fn: "generate-technical-render",
            msg: "qa_failed_retry_corrective",
            session_id,
            module: moduleType,
            issues: qaIssues.map((i) => i.category),
          }));
          const primoTentativo = providerResult;
          // Il retry va anch'esso sul solo provider diretto. Se finisse su OpenRouter
          // tornerebbe un quadrato, e un retry che rompe il formato consegna un render
          // peggiore di quello che stava correggendo — pagandolo. Se il diretto non ce
          // la fa, si tiene il primo tentativo senza spendere altro.
          try {
            providerResult = await generateCandidate(`${finalPrompt}

[QC FAILURE — MANDATORY CORRECTIONS]
The previous attempt failed quality control with these violations:
${qaIssues.map((i) => `- ${i.category}: ${i.detail}`).join("\n")}
Regenerate applying the FULL brief. ABSOLUTE rules: never duplicate elements, same openings in the same positions, same camera and crop, no invented objects. Fix every violation listed above.`, true);
            deliveredAudit=null;
            if(tempoQaRender(requestStartedAt)>1500){
              const finalCheck=await inspectImage(providerResult.imageDataUrl).catch(()=>null);
              if(finalCheck) deliveredAudit=qualityAudit(finalCheck,2);
            }
          } catch (retryErr) {
            console.warn(JSON.stringify({
              lvl: "warn", fn: "generate-technical-render", session_id,
              msg: "qa_retry_fallito_si_tiene_il_primo",
              error: String((retryErr as Error)?.message ?? retryErr).substring(0, 200),
            }));
            providerResult = primoTentativo;
          }
        } else if (qaResult.checked && qaResult.pass) {
          // Il QA promosso non lasciava traccia: si deduceva dall'ASSENZA della
          // riga di bocciatura. Silenzio = successo e' una pessima proprieta'.
          console.log(JSON.stringify({
            fn: "generate-technical-render",
            msg: "qa_passed_first_attempt",
            session_id,
            qa_model: qaResult.modelUsed,
          }));
        } else if (qaResult.checked && !qaResult.pass) {
          console.warn(JSON.stringify({
            fn: "generate-technical-render",
            msg: "qa_failed_retry_skipped_budget",
            session_id,
            issues: qaIssues.map((i) => i.category),
            elapsed_ms: jobElapsed(),
          }));
        }
      } catch (qaErr) {
        console.warn(
          "[generate-technical-render] QA vision error (ignored):",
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
        `${session.company_id}/${moduleType}/${session_id}/render_${moduleType}_${Date.now()}.${uploadPayload.extension}`;
      const { error: uploadErr } = await supabase.storage.from("render-results")
        .upload(resultPath, uploadPayload.bytes, {
          contentType: uploadPayload.mimeType,
          upsert: true,
        });
      if (uploadErr) {
        throw new Error(`Errore upload risultato: ${uploadErr.message}`);
      }

      const { data: publicUrlData } = supabase.storage.from("render-results")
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
        .from("render_technical_sessions")
        .update({
          status: "completed",
          result_urls: [resultUrl],
          prompt_used: finalPrompt,
          prompt_version: promptVersion,
          prompt_char_count: finalPrompt.length,
          provider_key: providerKey,
          cost_real: costReal,
          cost_billed: costBilled,
          scene_analysis: promptPayload.scene_analysis,
          target_map: promptPayload.target_map,
          replacement_manifest: promptPayload.replacement_manifest,
          validation_result: promptPayload.validation,
          config_snapshot: {
            ...rawConfig,
            render_evidence:renderEvidence(requestStartedAt,catalogReferences,productCount,(rawConfig as {catalogo_reference_ids?:unknown})?.catalogo_reference_ids), qa_audit:deliveredAudit,
            technical_render_payload: promptPayload,
            input_image_meta: prepared.meta,
            provider_model_used: modelUsed,
            provider_attempts: providerResult.attempts,
            riferimenti_condivisi: riferimentiCondivisi,
          },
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
        result_urls: [resultUrl],
        provider: providerKey,
        model: modelUsed,
        attempts: providerResult.attempts,
        prompt_version: promptVersion,
        prompt_char_count: finalPrompt.length,
      });
    })().catch(async (jobErr: unknown) => {
      const msg = jobErr instanceof Error ? jobErr.message : String(jobErr);
      console.error("[generate-technical-render] background error:", msg);
      await supabase.rpc("refund_render_credit_all", {
        _company_id: session.company_id as string,
        _session_id: session_id,
        _reason_meta: {
          vertical: moduleType,
          edge_fn: "generate-technical-render",
          error: msg.substring(0, 500),
        },
      });
      await supabase
        .from("render_technical_sessions")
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
    console.error("[generate-technical-render] error:", msg);
    if (currentSessionId) {
      if (creditDeducted && refundableCompanyId) {
        await supabase.rpc("refund_render_credit_all", {
        _company_id: refundableCompanyId,
        _session_id: currentSessionId,
        _reason_meta: {
            vertical: refundableVertical,
            edge_fn: "generate-technical-render",
            error: msg.substring(0, 500),
          },
      });
      }
      await supabase
        .from("render_technical_sessions")
        .update({
          status: "failed",
          error_message: msg,
          processing_completed_at: new Date().toISOString(),
        })
        .eq("id", currentSessionId);
    }
    return jsonResponse({ error: "render_failed", message: msg }, 500);
  }
});
import { vincoloFonte3d } from "../../../shared/render-planimetria/fonte3d.ts";
