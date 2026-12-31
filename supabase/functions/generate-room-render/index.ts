import { leggiDirezione, regiaVisiva } from "../../../shared/planimetrie/direzioneTour.ts";
import {regionPrompt} from "../../../shared/render-quality/regions.ts";
import {renderEvidence} from "../../../shared/render-quality/verdict.ts";
// 23/11/2026: ripubblicata per i nuovi campioni di finitura in shared/planimetrie/finiture.ts.
// 22/12/2026: ripubblicata per shared/planimetrie/geometria.ts (i muri che non combaciano non inclinano più le stanze).
// 23/12/2026: ripubblicata per shared/planimetrie/verificaDocumento.ts (le conferme dei riquadri con una lettera sola e del davanzale).
import { rifiutaRenderStanza } from "../../../shared/render-planimetria/controlloRender.ts";
import { validaColoriStanza } from "../../../shared/render-room/colours.ts";
import { applicaMaterialiProgetto, vincoloInfissiProgetto } from "../../../shared/planimetrie/materialiProgetto.ts";
import { caricaTavoleMateriali } from "./materiali.ts";
// generate-room-render — Edge Function EiC
// Campioni pittura dell'editor e tavole visive condivise: salvia e sabbia.
// Render Stanza (Room/Interiors) AI — Provider unificato OpenRouter + fallback
// Prompt Engine stanza-v1.0.0
// Dalla pianta arrivano anche le finiture della stanza (pavimento, pareti, rivestimento): vedi righeFiniture.

import { requireAuth } from "../_shared/auth.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";
import { renderAIConsentito } from "../_shared/renderAINegato.ts";
import { captureRealCost } from "../_shared/renderCost.ts";
import { prepareInputImage } from "../_shared/renderImage.ts";
import {
  describeFormatMismatch,
  detectImageDimensions,
} from "../_shared/imageDimensions.ts";
import { editImage } from "../_shared/ai-provider/image.ts";
import type { ImageReferenceInput } from "../_shared/ai-provider/image.ts";
import { loadCatalogReferences } from "../_shared/renderCatalogReferences.ts";
import { buildSharedReferenceLegend, fetchSharedReferenceImages } from "../_shared/renderReferenceFetch.ts";
import { collectRoomReferenceImages } from "../../../shared/render-references/roomReferences.ts";
import { callVisionQa, QA_BLOCCO_RICOMPOSIZIONE_RESTYLING } from "../_shared/ai-provider/visionQa.ts";
import { buildRoomPrompt } from "../../../shared/render-room/stanzaPromptBuilder.ts";
import { contrattoModificheQaStanza, qualitaImmagineStanza, vincoloColoriSoffitto, vincoloSostituzionePavimento } from "../../../shared/render-room/roomRenderConfig.ts";
import { rewriteDomainPrompt } from "../_shared/ai-provider/domainRewriter.ts";
import { ROOM_REWRITER_PROFILE } from "../_shared/ai-provider/roomRewriterProfile.ts";
import type { RoomPhotoMeta } from "../../../shared/render-room/types.ts";
import { bloccoModelliInquadrati, bloccoPartenza3D, bloccoPianta, correzionePianta, righeQaPianta } from "../../../shared/render-planimetria/prompt.ts";
import { caricaPiantaDelRender } from "./pianta.ts";

// ── CORS ─────────────────────────────────────────────────────────────────────
const corsHeaders = {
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
    headers: { ...corsHeaders, "Content-Type": "application/json" },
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

  promise.catch((err) => {
    console.error("[generate-room-render] background fallback error:", err);
  });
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

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  let terminaLavoro: ((message: string | null) => Promise<void>) | undefined;
  const requestStartedAt = Date.now();

  try {
    const auth = await requireAuth(req, corsHeaders);
    const supabase = auth.supabaseAdmin;
    const user = { id: auth.userId };

    const body = await req.json();
    const { session_id, target_width, target_height } = body;
    let config = body.config;
    if (!session_id) throw new Error("session_id required");

    // Get session
    const { data: session, error: sessErr } = await supabase
      .from("render_stanza_sessions")
      .select("*")
      .eq("id", session_id)
      .single();
    if (sessErr || !session) throw new Error("Session not found");

    const companyId = session.company_id;

    // FIX P1.3: ownership check impersonation-aware. In precedenza il file
    // assumeva che chiunque con il session_id potesse avviare il render: una
    // vulnerabilità tenant. Ora controlliamo esplicitamente tramite helper
    // che rispetta super_admin + active_impersonations + profiles.company_id.
    const allowed = await canAccessCompany(
      supabase,
      user.id,
      companyId as string,
    ) && await renderAIConsentito(
      supabase,
      user.id,
      companyId as string,
    );
    if (!allowed) {
      throw new Error("forbidden: accesso negato alla sessione render stanza");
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
    // PLANIMETRIE (fase 5b): se il render parte da una stanza della pianta, misure,
    // porte e finestre si rileggono dal database PRIMA del credito: un riferimento
    // rotto ferma la richiesta senza scalare nulla.
    const pianta = await caricaPiantaDelRender(
      supabase,
      companyId as string,
      (session.config as Record<string, unknown> | null)?.planimetria ?? (config as Record<string, unknown> | null)?.planimetria,
      (entry) => console.log(JSON.stringify({ fn: "generate-room-render", session_id, ...entry })),
    );

    if (pianta) config = applicaMaterialiProgetto(config || session.config, pianta.materiali);

    validaColoriStanza(config || session.config);
    const materialBoards = await caricaTavoleMateriali(supabase, companyId as string, config || session.config);

    // ── F1-parity (audit 16/07) — CLAIM ATOMICO prima del deduct ─────────
    // Il guard read-then-act ("status === processing → accepted") lasciava
    // passare due invocation simultanee → doppio addebito. Il claim generico
    // (whitelist tabelle verticali) serializza con FOR UPDATE.
    const { data: claim, error: claimErr } = await supabase.rpc("claim_render_stanza_lavoro", {
      _company_id: companyId,
      _session_id: session_id,
    });
    if (claimErr) throw new Error(`Presa in carico non riuscita: ${claimErr.message}`);
    if (!claim?.claimed) return acceptedRenderResponse(session_id);
    const presoIl = claim.preso_il;
    if (typeof presoIl !== "string") throw new Error("Presa in carico del render incompleta");

    terminaLavoro = async (message) => {
      const { error } = await supabase.rpc("termina_render_stanza_lavoro", {
        _company_id: companyId,
        _session_id: session_id,
        _preso_il: presoIl,
        _errore: message,
      });
      if (error) console.error("Chiusura del tentativo stanza non confermata:", error.message);
    };

    const aggiornaTentativo = (patch: Record<string, unknown>) => supabase
      .from("render_stanza_sessions").update(patch)
      .eq("id", session_id).eq("company_id", companyId)
      .eq("status", "processing").eq("processing_started_at", presoIl);

    const { data: addebito, error: erroreAddebito } = await supabase.rpc("addebita_render_stanza_lavoro", {
      _company_id: companyId,
      _session_id: session_id,
      _preso_il: presoIl,
      _user_id: user.id,
    });
    if (addebito?.status === "insufficient") throw new Error("insufficient_credits");
    if (erroreAddebito || addebito?.status !== "ok") throw new Error("Addebito del credito render non confermato.");

    const renderJob = (async () => {
      const prepared = await prepareInputImage({
        supabase,
        bucket: "stanza-originals",
        originalPath: session.original_photo_url,
        hintWidth: target_width,
        hintHeight: target_height,
      });
      const imageUrl = prepared.url;
      if (!imageUrl) {
        throw new Error("Cannot get signed URL for original photo");
      }

      // Build prompt with the production room prompt engine. This replaces the
      // old flat descriptive prompt with a scene inventory + replacement manifest,
      // and reuses the floor rules when room-floor replacement is active.
      const cfg = config || session.config;
      const photoMeta: RoomPhotoMeta = {
        width: prepared.effective_width ?? target_width ?? null,
        height: prepared.effective_height ?? target_height ?? null,
        orientation: (prepared.effective_width && prepared.effective_height)
          ? prepared.effective_width > prepared.effective_height
            ? "landscape"
            : prepared.effective_width < prepared.effective_height
            ? "portrait"
            : "square"
          : null,
      };
      const {
        systemPrompt,
        userPrompt,
        promptVersion,
        blocks,
        normalizedConfig,
        validation,
      } = buildRoomPrompt(cfg, session.config_snapshot, photoMeta);
      let fullPrompt = `${systemPrompt}\n\n${userPrompt}`;

      // META-PROMPT REWRITER (stesso path di qualita' degli infissi): un LLM
      // testuale riscrive il config in prosa breve, che i modelli immagine
      // rendono meglio dei blocchi di regole. Fallback silenzioso al prompt a
      // blocchi qui sopra se fallisce. Applicato PRIMA dello store, cosi'
      // prompt_used riflette cio' che e' stato davvero mandato al modello.
      // Il rewriter legge le regole gia' scritte dal builder (manifest, preservazioni):
      // quelle di QUESTO render. Prima riceveva session.config_snapshot, che al primo
      // render e' vuoto e a una variante e' il manifest della configurazione precedente.
      try {
        const meta = await rewriteDomainPrompt(
          {
            config: { config: cfg, analisi: normalizedConfig },
            metadata: {
              task_kind: "render_prompt_rewrite",
              company_id: companyId as string,
              session_id,
            },
          },
          ROOM_REWRITER_PROFILE,
        );
        if (meta) {
          fullPrompt = [
            "You are an expert photorealistic Italian interior-restyling render artist. Edit the source photo as instructed below. Output a clean photograph-quality result.",
            meta.userPrompt,
            "Avoid: cartoon, painterly, fake CGI, dollhouse view, warped geometry, invented windows/doors, floating catalog objects.",
          ].join("\n\n");
          console.log(JSON.stringify({
            lvl: "info", fn: "generate-room-render", session_id,
            msg: "meta_prompt_active", rewriter_model: meta.modelUsed,
            rewriter_latency_ms: meta.latencyMs, prose_length: meta.userPrompt.length,
          }));
        } else {
          console.warn(JSON.stringify({
            lvl: "warn", fn: "generate-room-render", session_id,
            msg: "meta_prompt_fallback_to_blocks",
          }));
        }
      } catch (e) {
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-room-render", session_id,
          msg: "meta_prompt_rewriter_threw", error: String((e as Error)?.message ?? e),
        }));
      }

      const projectWindowsLock = vincoloInfissiProgetto(cfg?.infissi_progetto);
      if (projectWindowsLock) fullPrompt += `\n\n${projectWindowsLock}`;
      const floorReplacementLock = vincoloSostituzionePavimento(cfg);
      if (floorReplacementLock) fullPrompt = `${fullPrompt}\n\n${floorReplacementLock}`;
      const ceilingColourLock = vincoloColoriSoffitto(cfg);
      if (ceilingColourLock) fullPrompt = `${fullPrompt}\n\n${ceilingColourLock}`;

      // Foto prodotto del catalogo dell'azienda: dichiarate qui perche' nella stanza
      // il prompt viene salvato PRIMA di generare, quindi la legenda va appesa ora.
      const massimoCampioni = pianta?.immagine ? 3 : 4;
      const campioniMateriali = materialBoards?.slice(0, massimoCampioni) ?? [];
      let catalogReferences: ImageReferenceInput[] = [...campioniMateriali];
      if (campioniMateriali.length) fullPrompt = `${fullPrompt}\n\n${buildSharedReferenceLegend(campioniMateriali, 2)}`;
      // CATALOGO RENDER — le foto dei prodotti dell'azienda scelte nel wizard
      // diventano immagini di riferimento per il modello, con una legenda appesa
      // DOPO la prosa (come le liste di preservazione).
      try {
        if (!materialBoards) {
        const catalogo = await loadCatalogReferences({
          supabase,
          companyId: companyId as string,
          assetIds: (cfg as Record<string, unknown> | null)?.catalogo_reference_ids,
          log: (entry) => console.log(JSON.stringify({ fn: "generate-room-render", session_id, ...entry })),
        });
        if (catalogo.references.length > 0) {
          catalogReferences = catalogo.references.slice(0, massimoCampioni);
          const legenda = catalogReferences.length === catalogo.references.length ? catalogo.legend : buildSharedReferenceLegend(catalogReferences, 2);
          fullPrompt = `${fullPrompt}\n\n${legenda}`;
        }
        if (catalogo.missing.length > 0) {
          console.warn(JSON.stringify({
            lvl: "warn", fn: "generate-room-render", session_id,
            msg: "catalog_references_mancanti", mancanti: catalogo.missing,
          }));
        }
        }
      } catch (catErr) {
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-room-render", session_id,
          msg: "catalog_references_threw", error: String((catErr as Error)?.message ?? catErr),
        }));
      }

      // Dalla vista del 3D: l'immagine di partenza non e' una foto. Va detto PRIMA di
      // tutto il resto, perche' il modello legge "edit the source photo".
      if (pianta?.partenza === "vista_3d") {
        fullPrompt = `${bloccoPartenza3D()}\n\n${fullPrompt}`;
      }

      // RIFERIMENTI CONDIVISI (libreria uguale per tutti): foto del pavimento, del
      // rivestimento pareti e dell'illuminazione a binario, solo per i sistemi attivi. Entrano negli slot lasciati
      // liberi dal catalogo dell'azienda (al massimo 4 immagini in tutto) e PRIMA dello
      // store, perche' prompt_used deve contenere la legenda che il modello legge.
      try {
        const refsCondivise = materialBoards ? [] : collectRoomReferenceImages(cfg);
        // Uno slot resta alla pianta della stanza, se c'e': conta piu' di un campione.
        const slotLiberi = 4 - catalogReferences.length - (pianta?.immagine ? 1 : 0);
        if (refsCondivise.length > 0 && slotLiberi > 0) {
          const fetched = await fetchSharedReferenceImages(
            refsCondivise.slice(0, slotLiberi),
            (entry) => console.log(JSON.stringify({ fn: "generate-room-render", session_id, ...entry })),
          );
          if (fetched.references.length > 0) {
            // Image 1 = foto da modificare; le condivise seguono quelle del catalogo.
            const primaCondivisa = 2 + catalogReferences.length;
            catalogReferences = [...catalogReferences, ...fetched.references];
            fullPrompt = `${fullPrompt}\n\n${buildSharedReferenceLegend(fetched.references, primaCondivisa)}`;
          }
        }
      } catch (refErr) {
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-room-render", session_id,
          msg: "shared_references_threw", error: String((refErr as Error)?.message ?? refErr),
        }));
      }

      // PLANIMETRIE: misure vere e aperture della stanza, con la sua pianta allegata
      // come ultima immagine (se c'e' posto: al massimo 4 riferimenti).
      if (pianta) {
        let immaginePianta: number | null = null;
        if (pianta.immagine && catalogReferences.length < 4) {
          immaginePianta = 2 + catalogReferences.length;
          catalogReferences = [...catalogReferences, pianta.immagine];
        } else if (pianta.immagine) {
          console.warn(JSON.stringify({
            lvl: "warn", fn: "generate-room-render", session_id,
            msg: "pianta_immagine_senza_posto", riferimenti: catalogReferences.length,
          }));
        }
        fullPrompt = `${fullPrompt}\n\n${bloccoPianta(pianta.vincoli, {
          partenza: pianta.partenza,
          inquadrate: pianta.inquadrate,
          immaginePianta,
          interventi: cfg,
        })}`;
      }

      if (pianta?.partenza === "vista_3d") {
        const modelli = bloccoModelliInquadrati(pianta.modelliInquadrati);
        if (modelli) fullPrompt += `\n\n${modelli}`;
        fullPrompt += "\n\nFINAL INVENTORY CONTRACT — render the existing items visible in Image 1 at their source footprints and scale. Match each visible part of a cabinet, sanitary fixture or appliance to its own outline. Keep out-of-frame items out of frame. Do not furnish empty adjoining rooms visible through doorways. Material and style panels never authorize new furniture. Explicit user additions or full furniture replacement may override the visible inventory.";
        if (pianta.inventario.mobile_tv) fullPrompt += " If a media cabinet and TV are visible in the source, preserve their visible parts as one paired unit.";
      }
      if (pianta?.materiali.pavimento || pianta?.materiali.infissi) fullPrompt += "\n\nPROJECT MATERIALS TAKE PRIORITY over ready-made style descriptions. Keep the selected common floor and window material/finish identical across rooms; never replace them to match a style example.";

      // Store prompt
      const { data: promptSalvato, error: errorePrompt } = await aggiornaTentativo({
        prompt_used: fullPrompt,
        prompt_version: promptVersion,
        prompt_char_count: fullPrompt.length,
        prompt_blocks: blocks,
        config_snapshot: {
          ...normalizedConfig,
          prompt_validation: validation,
          input_image_meta: prepared.meta,
          ...(pianta ? { planimetria: pianta.traccia } : {}),
        },
      })
        .select("id").maybeSingle();
      if (errorePrompt || !promptSalvato) throw new Error("Il tentativo del render non è più attivo.");

      // ── Call provider unificato ──────────────────────────────────────────────
      const imgResp = await fetchWithTimeout(imageUrl, {}, 30_000);
      if (!imgResp.ok) {
        throw new Error(
          `Impossibile leggere la foto originale (${imgResp.status})`,
        );
      }
      const imgBlob = await imgResp.blob();

      // RETE DI SICUREZZA SUL FORMATO. Le dimensioni della sorgente arrivano
      // solo da target_width/target_height nel body: il frontend le calcola da
      // img.naturalWidth, ma le invia solo se l'immagine si e' caricata. Se
      // mancano, pickOpenAISize non ha nulla su cui decidere e produce un
      // 1024x1024 quadrato da una foto landscape — il modello ricompone la
      // scena per riempire il quadrato e perde soffitto, aperture e
      // inquadratura. Qui le ricaviamo dai byte, come fa gia' il render bagno.
      let srcW = prepared.effective_width ?? target_width ?? undefined;
      let srcH = prepared.effective_height ?? target_height ?? undefined;
      if (!srcW || !srcH) {
        try {
          const probe = new Uint8Array(await imgBlob.slice(0, 65536).arrayBuffer());
          const dim = detectImageDimensions(probe);
          if (dim) {
            srcW = dim.width;
            srcH = dim.height;
            console.log(JSON.stringify({
              lvl: "info", fn: "generate-room-render", session_id,
              msg: "source_dimensions_detected_from_bytes", width: srcW, height: srcH,
            }));
          }
        } catch (_e) { /* niente: si resta sul default */ }
      }

      // F1-parity (audit 16/07) — Budget deadline-aware: il timeout fisso
      // 180s (con retry interni) superava il cap 150s dell'isolate →
      // sessione zombie + credito perso. 1 tentativo per tier, timeout
      // dal budget residuo.
      const STANZA_BUDGET_MS = 140_000;
      const jobStartMs = requestStartedAt;
      const jobElapsed = () => Date.now() - jobStartMs;
      const qualita = qualitaImmagineStanza(cfg);
      const qualitaAlta = qualita === "high";
      const generateCandidate = (prompt: string, soloProviderDiretto = false) => {
        const remaining = STANZA_BUDGET_MS - jobElapsed() - 20_000;
        if (remaining < 10_000) throw new Error("Tempo disponibile esaurito: riprova il render. Il credito viene restituito.");
        const soloDiretto = soloProviderDiretto || qualitaAlta;
        const perAttemptTimeout = Math.min(remaining, Math.max(10_000, Math.min(qualitaAlta ? 110_000 : 75_000, Math.floor(remaining / (soloDiretto ? 1 : 2)))));
        return editImage({
          prompt,
          sourceImageBlob: imgBlob,
          effectiveWidth: srcW,
          effectiveHeight: srcH,
          openaiQuality: qualita,
          timeoutMs: perAttemptTimeout,
          directProviderOnly: soloDiretto,
          maxRetries: 0,
          referenceImages: catalogReferences.length > 0 ? catalogReferences : undefined,
          metadata: {
            task_kind: "render_image_edit",
            company_id: companyId as string,
            session_id,
          },
        });
      };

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
      const regionRules=regionPrompt(cfg);
      if(regionRules) fullPrompt+="\n\n"+regionRules;
      let providerResult: Awaited<ReturnType<typeof generateCandidate>>;
      try {
        providerResult = await generateCandidate(fullPrompt, true);
      } catch (primoErr) {
        if (qualitaAlta || pianta) throw primoErr;
        console.warn(JSON.stringify({
          lvl: "warn", fn: "generate-room-render", session_id,
          msg: "provider_diretto_fallito_si_passa_alla_catena",
          error: String((primoErr as Error)?.message ?? primoErr).substring(0, 200),
          nota: "il formato potrebbe non essere rispettato dal fallback",
        }));
        providerResult = await generateCandidate(fullPrompt, false);
      }
      let generationAttempts = 1;

      // ── QA VISION stanza (audit 16/07) ──────────────────────────────────
      // I difetti tipici del restyling stanza: mobili DUPLICATI (due divani,
      // due letti nella stessa camera), porte/finestre inventate o sparite,
      // prospettiva cambiata. Check ~€0.002, 1 retry correttivo budget-gated.
      // Le foto restano compatibili; i render vincolati alla pianta richiedono un QA positivo.
      let renderNonConforme = false;
      const tour = pianta?.partenza === "vista_3d" && cfg.regia_tour === true;
      let shot: ReturnType<typeof leggiDirezione>;
      let qaAudit: { checks?:import("../../../shared/render-quality/criteria.ts").Checks; checked: boolean; pass: boolean; model: string; issues: Array<{ category: string; detail: string }> } | null = null;
      const contestoQa = { daPianta: !!pianta, materiali: !!materialBoards, da3D: pianta?.partenza === "vista_3d" };
      const riferimentiQa = [...campioniMateriali, ...(pianta?.immagine ? [pianta.immagine] : [])];
      try {
        const qaPrompt = [
          pianta?.partenza === "vista_3d" ? "You inspect whether a floorplan render faithfully preserves the source geometry and the identity and position of every visible furniture item. Photorealism and styling do not excuse moved, swapped or invented objects." : "You are a LENIENT quality inspector for an interior room restyling render.",
          pianta?.partenza === "vista_3d"
            ? "Image 1 = SOURCE: a 3D model of the real room, possibly with selected finish textures from the chosen viewpoint. Image 2 = CANDIDATE render (the same room as a photograph, with finishes/furniture per brief)."
            : "Image 1 = SOURCE photo of the real room. Image 2 = CANDIDATE render (same room, new finishes/furniture per brief).",
          `Customer furniture request: ${JSON.stringify(cfg.arredo ?? {})}. Customer brief: ${String(cfg.note_libere ?? "").replace(/[\r\n]/g, " ").slice(0, 3000)}`,
          ...contrattoModificheQaStanza(cfg),
          ...(pianta?.partenza === "vista_3d" ? [`AUTHORITATIVE FURNITURE INVENTORY from the saved floorplan for this room: ${JSON.stringify(pianta.inventario)}. The Italian item mobile_tv means an EXISTING LOW MEDIA CABINET AND TV SCREEN. Its cabinet is not an unrequested addition. It can look plainer or be partly hidden in the 3D source. Check additional furniture against this inventory as well as the visible blocks, not the photo style panels.`] : []),
          "Marble and marble-effect porcelain can have delicate, low-contrast grey veins. PASS when that material identity is present; do not demand the same vein intensity, vein placement or warm/cool lighting as the sample. The exact selected colour overrides the sample background colour.",
          ...(ceilingColourLock ? [ceilingColourLock] : []),
          'Answer STRICT JSON only: {"pass": boolean, "issues": [{"category": string, "detail": string}]}.',
          ...(tour ? [regiaVisiva] : []),
          "Fail ONLY on clear, unambiguous violations:",
          ...(campioniMateriali.length ? [`Images 3 through ${2 + campioniMateriali.length} are the selected-material boards. Compare the CANDIDATE with each panel only on its named target.`, "- selected_material_mismatch: an explicitly selected wallpaper motif, floor/wood grain, cladding, furniture material, curtain, ceiling or fixture is clearly missing or substituted by a different one. Respect explicit colour overrides and dimensions; do not fail for minor lighting differences."] : []),
          ...(pianta?.immagine ? [`Image ${3 + campioniMateriali.length} is the saved floor plan, viewed from above. Use it to verify the wall arrangement and openings together with the SOURCE viewpoint. Do not expect hidden doors or windows to appear in the candidate view.`] : []),
          "- duplicated_furniture: the candidate shows TWO of a fixture that exists once (two beds in one bedroom, two identical sofas, two dining tables).",
          "- invented_openings: windows or doors added, removed or relocated compared to the source walls.",
          "- geometry_change: camera angle, perspective or crop clearly different from the source.",
          "- unrealistic_scale: furniture rendered at impossible size for the room.",
          ...QA_BLOCCO_RICOMPOSIZIONE_RESTYLING,
          ...(pianta ? righeQaPianta(pianta.vincoli, { partenza: pianta.partenza, inquadrate: pianta.inquadrate }) : []),
          ...(pianta?.modelliInquadrati.length ? [
            bloccoModelliInquadrati(pianta.modelliInquadrati),
            "- selected_material_mismatch: flag a clear change of model or mounting visibly contradicted by Image 1, such as a floor pedestal added below a wall-hung toilet or a vessel placed on an inset countertop. Ignore small lighting differences and details hidden in the source. Honour explicit replacement requests for that item.",
          ] : []),
          pianta?.partenza === "vista_3d" ? "PASS only when visible items keep their identities and source positions, openings and selected materials are preserved, and no unrequested furniture or rug appears. Use supplied image coordinates to distinguish different objects. Compare what is visible at the edges without guessing the hidden part. A toilet swapped with a washing machine, a shifted bed or a missing desk is a geometry_change even when the total count matches. Explicitly requested additions, full furniture replacement, ceiling details and colour overrides remain allowed." : materialBoards ? "When in doubt, PASS. Fail only clear geometry violations or clear substitutions of the selected material/pattern/fixture shown in the boards. An intentional colour override from the brief is allowed." : "When in doubt, PASS. Style and furniture CHANGES are expected and fine — only duplications, invented openings and geometry breaks fail.",
        regionRules,
        ].join("\n");

        const sourceBytes = new Uint8Array(await imgBlob.arrayBuffer());
        const sourceDataUrl = `data:${
          imgBlob.type || "image/jpeg"
        };base64,${bytesToBase64(sourceBytes)}`;

        let checkRetry = false;
        const qaResult = await callVisionQa({
          requireExplicitPass: true,
          sourceImageDataUrl: sourceDataUrl,
          candidateImageDataUrl: providerResult.imageDataUrl,
          qaPrompt,
          referenceImages: riferimentiQa.length ? riferimentiQa : undefined,
          ...(qualitaAlta ? { models: ["anthropic/claude-sonnet-4.5", "anthropic/claude-haiku-4.5"] } : {}),
          timeoutMs: Math.max(1_000, Math.min(18_000, STANZA_BUDGET_MS - jobElapsed() - 8_000)),
          metadata: {
            task_kind: "render_image_qa",
            company_id: companyId as string,
            session_id,
          },
        });

        const qaIssues = (qaResult.issues ?? []).map((raw) => {
          if (typeof raw === "string") return { category: "unspecified", detail: raw };
          const r = raw as { category?: string; detail?: string };
          return { category: r.category ?? "unspecified", detail: r.detail ?? "" };
        });

        renderNonConforme = rifiutaRenderStanza({ ...qaResult, issues: qaIssues }, contestoQa);
        if (tour) shot = leggiDirezione(qaResult.rawResponse?.content);
        qaAudit = { checks:qaResult.checks, checked: qaResult.checked, pass: qaResult.pass, model: qaResult.modelUsed, issues: qaIssues };
        if (qaResult.checked && !qaResult.pass && qaIssues.length > 0 && jobElapsed() < (qualitaAlta ? 40_000 : 95_000)) {
          console.log(JSON.stringify({
            fn: "generate-room-render",
            msg: "qa_failed_retry_corrective",
            session_id,
            qa_model: qaResult.modelUsed,
            issues: qaIssues.map((i) => i.category),
            // il testo, non solo la categoria: senza non si distingue un
            // difetto vero da un falso positivo, e ogni falso positivo costa
            // una generazione
            dettagli: qaIssues.map((i) => `${i.category}: ${i.detail}`.substring(0, 300)),
          }));
          const correctedPrompt = `${fullPrompt}

[QC FAILURE — MANDATORY CORRECTIONS]
The previous attempt failed quality control with these violations:
${qaIssues.map((i) => `- ${i.category}: ${i.detail}`).join("\n")}
Regenerate applying the FULL brief. ABSOLUTE rules: never duplicate furniture (one bed, one sofa, one table unless the source shows more), never add/remove/move windows or doors, keep the exact source camera and crop. Fix every violation listed above.${pianta ? ` ${correzionePianta(pianta.vincoli)}` : ""}`;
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
          const formatoAtteso = srcW && srcH ? { width: srcW, height: srcH } : null;
          const primoDim = detectImageDimensions(
            dataUrlToBytes(primoTentativo.imageDataUrl).bytes,
          );
          const primoFormatoOk = !describeFormatMismatch(formatoAtteso, primoDim);
          try {
            const retryResult = await generateCandidate(correctedPrompt, true);
            generationAttempts += 1;
            const retryDim = detectImageDimensions(
              dataUrlToBytes(retryResult.imageDataUrl).bytes,
            );
            const retryMismatch = describeFormatMismatch(formatoAtteso, retryDim);
            if (retryMismatch && primoFormatoOk) {
              console.warn(JSON.stringify({
                lvl: "warn", fn: "generate-room-render", session_id,
                msg: "qa_retry_scartato_formato_peggiore",
                motivo: retryMismatch,
                primo: primoDim ? `${primoDim.width}x${primoDim.height}` : null,
                retry: retryDim ? `${retryDim.width}x${retryDim.height}` : null,
              }));
              providerResult = primoTentativo;
            } else {
              providerResult = retryResult;
              checkRetry = true;

            }
          } catch (retryErr) {
            console.warn(JSON.stringify({
              lvl: "warn", fn: "generate-room-render", session_id,
              msg: "qa_retry_fallito_si_tiene_il_primo",
              error: String((retryErr as Error)?.message ?? retryErr).substring(0, 200),
            }));
            providerResult = primoTentativo;
          }
        } else if (qaResult.checked && qaResult.pass) {
          // Finora il QA promosso non lasciava traccia: l'unico modo per
          // sapere che era passato era l'ASSENZA della riga di bocciatura.
          // Silenzio = successo e' una pessima proprieta' da verificare.
          console.log(JSON.stringify({
            fn: "generate-room-render",
            msg: "qa_passed_first_attempt",
            session_id,
            qa_model: qaResult.modelUsed,
          }));
        } else if (qaResult.checked && !qaResult.pass) {
          console.warn(JSON.stringify({
            fn: "generate-room-render",
            msg: "qa_failed_retry_skipped_budget",
            session_id,
            issues: qaIssues.map((i) => i.category),
            elapsed_ms: jobElapsed(),
          }));
        }
        if (checkRetry) {
          qaAudit = null;
          const verifica = await callVisionQa({ requireExplicitPass: true, sourceImageDataUrl: sourceDataUrl, candidateImageDataUrl: providerResult.imageDataUrl, qaPrompt, referenceImages: riferimentiQa.length ? riferimentiQa : undefined, timeoutMs: Math.max(1_000, Math.min(18_000, STANZA_BUDGET_MS - jobElapsed() - 8_000)), metadata: { task_kind: "render_image_qa", company_id: companyId as string, session_id } });
          if (tour) shot = leggiDirezione(verifica.rawResponse?.content);
          qaAudit = { checks:verifica.checks, checked: verifica.checked, pass: verifica.pass, model: verifica.modelUsed, issues: verifica.issues.map((issue) => typeof issue === "string" ? { category: "unspecified", detail: issue } : issue) };
          renderNonConforme = rifiutaRenderStanza(qaAudit, contestoQa, true);
        }

      } catch (qaErr) {
        console.warn(
          "[generate-room-render] QA vision error (ignored):",
          qaErr instanceof Error ? qaErr.message : String(qaErr),
        );
      }
      // Il candidato finale deve avere un controllo positivo: anche un errore del QA ferma i render da pianta.
      renderNonConforme = renderNonConforme || rifiutaRenderStanza(qaAudit, contestoQa);
      if (pianta && srcW && srcH) {
        const dimensioni = detectImageDimensions(dataUrlToBytes(providerResult.imageDataUrl).bytes);
        if (!dimensioni || describeFormatMismatch({ width: srcW, height: srcH }, dimensioni)) {
          throw new Error("Il render ha un’inquadratura con proporzioni diverse dalla vista di partenza. Il credito viene restituito.");
        }
      }
      if (renderNonConforme) {
        // Campione rifiutato conservato PRIVATO per distinguere un difetto reale da un falso positivo QA.
        let rejectedPath: string | null = null;
        try {
          const rejected = dataUrlToBytes(providerResult.imageDataUrl);
          const path = `${companyId}/qa/${session_id}-${crypto.randomUUID()}.${rejected.extension}`;
          const { error } = await supabase.storage.from("stanza-originals").upload(path, rejected.bytes, { contentType: rejected.mimeType, upsert: false });
          if (!error) rejectedPath = path;
        } catch { /* La diagnostica non deve impedire il rimborso. */ }
        const { data: current } = await supabase.from("render_stanza_sessions").select("config_snapshot").eq("id", session_id).eq("company_id", companyId).single();
        await aggiornaTentativo({ config_snapshot: { ...(current?.config_snapshot ?? {}), qa_audit: qaAudit, qa_rejected_path: rejectedPath } });
        throw new Error(pianta ? (!qaAudit?.checked ? "Il controllo di porte, finestre e materiali non è disponibile: il render non è stato consegnato. Il credito viene restituito." : "Il render non rispetta la pianta o i materiali scelti: riprova. Il credito viene restituito.") : "Il render non ha rispettato i campioni o gli arredi richiesti: riprova. Il credito viene restituito.");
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
      // Ogni variante ha un URL immutabile: riusare lo stesso percorso lascia
      // nel browser/CDN la foto della generazione precedente.
      const resultPath =
        `${companyId}/${session_id}_${crypto.randomUUID()}_result.${uploadPayload.extension}`;
      const { error: uploadErr } = await supabase.storage
        .from("stanza-results")
        .upload(resultPath, uploadPayload.bytes, {
          contentType: uploadPayload.mimeType,
          upsert: false,
        });
      if (uploadErr) {
        throw new Error(`Upload result failed: ${uploadErr.message}`);
      }

      const { data: publicUrl } = supabase.storage
        .from("stanza-results")
        .getPublicUrl(resultPath);
      const resultImageUrl = publicUrl.publicUrl;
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

      // ── Update session as completed ──────────────────────────────────────────
      const { data: completato, error: erroreSalvataggio } = await aggiornaTentativo({
        status: "completed",
        error_message: null,
        result_urls: [resultImageUrl],
        processing_completed_at: new Date().toISOString(),
        provider_key: providerKey,
        cost_real: costReal,
        cost_billed: costBilled,
        config_snapshot: {
          ...normalizedConfig,
          prompt_validation: validation,
          input_image_meta: prepared.meta,
          ...(shot && qaAudit?.pass ? { movimento_tour: shot } : {}),
          provider_model_used: modelUsed,
          render_evidence:renderEvidence(requestStartedAt,catalogReferences), qa_audit: qaAudit,
          provider_attempts: providerResult.attempts,
          generation_attempts: generationAttempts,
          ...(pianta ? { planimetria: pianta.traccia } : {}),
        },
      })
        .select("id").maybeSingle();
      if (erroreSalvataggio) throw new Error("Il risultato del render non è stato confermato. Riprova.");
      if (!completato) {
        await supabase.storage.from("stanza-results").remove([resultPath]);
        throw new Error("Il risultato appartiene a un tentativo ormai sostituito.");
      }

      // Il credito è già associato al tentativo nel ledger.

      // Update provider stats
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
          result_url: resultImageUrl,
          result_urls: [resultImageUrl],
          provider: providerKey,
          model: modelUsed,
          attempts: providerResult.attempts,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    })().catch(async (jobErr: unknown) => {
      const message = jobErr instanceof Error ? jobErr.message : String(jobErr);
      console.error("generate-room-render background error:", message);
      await terminaLavoro?.(message);
    });

    runInBackground(renderJob);
    return acceptedRenderResponse(session_id);
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    const message = err instanceof Error ? err.message : String(err);
    console.error("generate-room-render error:", message);

    try {
      await terminaLavoro?.(message === "insufficient_credits" ? null : message);
    } catch (chiusura) {
      console.error("Chiusura del tentativo stanza non riuscita:", chiusura);
    }

    return new Response(
      JSON.stringify({ error: message }),
      {
        status: message.includes("insufficient_credits") ? 402 : message.startsWith("forbidden:") ? 403 : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
