import {ZoneFoto,useRenderHistory} from "@/components/render/ZoneFoto";
import type {RenderBox} from "../../../shared/render-quality/regions";
import { jsonPayload } from "@/lib/jsonPayload";
import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Bath, CheckCircle2, Images } from "lucide-react";
import { etichettaAnalisiBagno } from "@/components/render-bagno/etichetteAnalisiBagno";
import { BathroomConfigForm, type BathroomConfig } from "@/components/render-bagno/BathroomConfigForm";
import { DEFAULT_BATHROOM_CONFIG } from "@/components/render-bagno/defaultBathroomConfig";
import { riepilogoBagno, sezioniBagno } from "@/components/render-bagno/sezioniBagno";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";
import { RenderResultRefinementPanel } from "@/components/render/RenderResultRefinementPanel";
import { AzioniRisultato, ConfrontoRender, ErroreRender, type Fallimento } from "@/components/render/guscio/EsitoRender";
import { FotoRender, InizioRender, StatoLettura } from "@/components/render/guscio/FotoRender";
import { GuscioRender, PiedeScelte, RiepilogoScelte, SezioniScelte, type FaseRender } from "@/components/render/guscio/GuscioRender";
import { useContattoSessione } from "@/components/render/guscio/useContattoSessione";
import { preloadImage } from "@/lib/render/preloadImage";
import type { AnalisiBagno } from "@/modules/render-bagno/lib/types";
import { normalizeBathroomSceneAnalysis } from "@/modules/render-bagno/lib/bathroomSceneAnalysis";
import { buildBathroomRenderConfig, ensureBathroomRenderConfig } from "@/modules/render-bagno/lib/bathroomRenderConfig";
import { createRenderOriginalSignedUrl, uploadRenderOriginal } from "@/lib/render/renderStorage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// ── Types ────────────────────────────────────────────────────────────
interface PollState {
  dots: number;
  elapsedSec: number;
  status: string;
}

interface PhotoMeta {
  width: number;
  height: number;
  orientation: "portrait" | "landscape" | "square";
}

// ── Polling intervals (exponential backoff) ──────────────────────────
const POLL_INTERVALS = [3000, 5000, 8000, 12000, 15000];
const MAX_POLL_SEC = 420;

function isIdleTimeoutMessage(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("idle timeout") || normalized.includes("timeout limit") || normalized.includes("150s");
}

async function getFunctionErrorMessage(error: unknown, fallback: string) {
  let errBody: { error?: string; message?: string } | null = null;
  try {
    const ctx = (error as { context?: unknown } | null)?.context;
    if (ctx instanceof Response) errBody = await ctx.json() as { error?: string; message?: string };
  } catch {
    // Parsing best-effort: se il body non e JSON usiamo il messaggio standard.
  }

  return errBody?.error ?? errBody?.message ?? (error as { message?: string } | null)?.message ?? fallback;
}

// ═════════════════════════════════════════════════════════════════════
export default function RenderBagnoNew() {
  const t = useT();
  const [searchParams] = useSearchParams();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  // ── Step state ─────────────────────────────────────────────────────
  const [fase, setFase] = useState<FaseRender>("foto");
  const [sezione, setSezione] = useState("tipo");
  const [fallito, setFallito] = useState<Fallimento | null>(null);

  // ── Step 1: Photo ──────────────────────────────────────────────────
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoMeta, setPhotoMeta] = useState<PhotoMeta | null>(null);
  const [sourceOriginalPath, setSourceOriginalPath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // ── Analysis ───────────────────────────────────────────────────────
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | undefined>();
  const [analisi, setAnalisi] = useState<AnalisiBagno | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  // ── Step 3: Config ─────────────────────────────────────────────────
  const [config, setConfig, resetConfig, historyControls] = useRenderHistory<BathroomConfig & {zone_foto?:RenderBox[]}>(DEFAULT_BATHROOM_CONFIG);
  const hasActiveBathroomChange = useMemo(
    () => Object.values(config.sostituzione).some(Boolean),
    [config.sostituzione],
  );

  // ── Step 4: Processing ─────────────────────────────────────────────
  const [generating, setGenerating] = useState(false);
  const [pollState, setPollState] = useState<PollState>({ dots: 0, elapsedSec: 0, status: "pending" });
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dotsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollCountRef = useRef(0);
  const elapsedRef = useRef(0);

  // ── CRM linking ────────────────────────────────────────────────────
  const [contactId, setContactId] = useState<string | null>(null);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);

  // ── Result ─────────────────────────────────────────────────────────
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  // Render della sessione aperta come template: tenuto a parte da resultUrl,
  // che deve restare null finche' non si genera davvero una nuova variante.
  // Serve a poter riscaricare immagine e PDF del render precedente senza
  // essere costretti a rigenerarlo.
  const [templateResultUrl, setTemplateResultUrl] = useState<string | null>(null);
  const [savedToGallery, setSavedToGallery] = useState(false);
  const [savingGallery, setSavingGallery] = useState(false);

  // ── Cleanup polling al dismount ────────────────────────────────────
  useEffect(() => {
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
      if (dotsIntervalRef.current) clearInterval(dotsIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  useEffect(() => {
    const templateId = searchParams.get("template");
    if (!templateId || !companyId) return;

    let cancelled = false;
    const loadTemplate = async () => {
      try {
        const { data, error } = await supabase
          .from("render_bagno_sessions")
          .select("id, foto_originale_path, foto_originale_url, render_result_url, configurazione, analisi_bagno, contact_id, opportunity_id")
          .eq("id", templateId)
          .eq("company_id", companyId)
          .single();

        if (cancelled) return;
        if (error) throw error;
        if (!data) throw new Error(t("Render non disponibile"));

        const row = data;
        const configurazione = row.configurazione;
        const configObject = configurazione && typeof configurazione === "object" && !Array.isArray(configurazione)
          ? configurazione : null;
        const legacy = configObject?.legacy_config;
        const restoredConfig = configObject?.schema_version === "bathroom_render_v2"
          ? configObject
          : legacy && typeof legacy === "object" && !Array.isArray(legacy) ? legacy : configObject;
        const normalized = restoredConfig
          ? ensureBathroomRenderConfig(restoredConfig, row.analisi_bagno ?? configObject?.scene_analysis)
          : buildBathroomRenderConfig(DEFAULT_BATHROOM_CONFIG, { sceneAnalysis: row.analisi_bagno });

        setConfig(normalized.legacy_config);
        setAnalisi(normalized.scene_analysis);
        setPhotoMeta(
          normalized.photo_meta && normalized.photo_meta.orientation !== "unknown"
            ? normalized.photo_meta as PhotoMeta
            : null,
        );
        setContactId(row.contact_id ?? null);
        setOpportunityId(row.opportunity_id ?? null);
        setSourceOriginalPath(row.foto_originale_path);
        setSessionId(null);
        setResultUrl(null);
        setTemplateResultUrl(row.render_result_url ?? null);
        setSavedToGallery(false);

        let previewUrl = row.foto_originale_url ?? null;
        if (row.foto_originale_path) {
          previewUrl = await createRenderOriginalSignedUrl("bagno-originals", row.foto_originale_path, 3600);
        }

        if (!cancelled) {
          setPhoto(null);
          setPhotoPreview(previewUrl);
          setFase("scelte");
          toast.success(t("Configurazione caricata: puoi modificarla e rigenerare una nuova variante."));
        }
      } catch {
        if (!cancelled) toast.error(t("Non sono riuscito a caricare il render da modificare."));
      }
    };

    void loadTemplate();
    return () => {
      cancelled = true;
    };
  }, [searchParams, companyId]);

  // ── File handling ──────────────────────────────────────────────────
  const nuovaFoto = (file: File, meta: PhotoMeta) => {
    resetConfig((c) => ({ ...c, zone_foto: undefined }));
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoMeta(meta);
    setAnalisi(null);
    setAnalysisError(undefined);
    setSessionId(null);
    setSourceOriginalPath(null);
    setResultUrl(null);
    setTemplateResultUrl(null);
    setFallito(null);
    setSavedToGallery(false);
  };

  const runBathroomAnalysis = useCallback(async (sid: string, imageUrl: string) => {
    setAnalysisLoading(true);
    setAnalysisError(undefined);

    await supabase
      .from("render_bagno_sessions")
      .update({ stato: "analyzing" })
      .eq("id", sid);

    try {
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const token = authSession?.access_token;
      const resp = await supabase.functions.invoke("generate-bathroom-render", {
        body: { action: "analyze", image_url: imageUrl, session_id: sid },
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (resp.error) {
        throw new Error(await getFunctionErrorMessage(resp.error, t("Analisi non riuscita")));
      }

      const analysisData = resp.data?.analisi_bagno || resp.data?.analisi || resp.data;
      if (!analysisData) {
        throw new Error(t("Risposta analisi vuota"));
      }

      setAnalisi(analysisData as AnalisiBagno);

      await supabase
        .from("render_bagno_sessions")
        .update({
          stato: "analysis_done",
          analisi_bagno: analysisData,
        })
        .eq("id", sid);
    } catch (err) {
      setAnalysisError(t("Analisi AI non disponibile: {errore}", { errore: messaggioErrore(err) }));
      await supabase
        .from("render_bagno_sessions")
        .update({ stato: "analysis_done" })
        .eq("id", sid);
    } finally {
      setAnalysisLoading(false);
    }
  }, [t]);

  const retryAnalysis = useCallback(async () => {
    if (!sessionId || !sourceOriginalPath || analysisLoading) return;

    const imageUrl = await createRenderOriginalSignedUrl("bagno-originals", sourceOriginalPath, 300);
    if (!imageUrl) {
      setAnalysisError(t("Non sono riuscito a preparare la foto per una nuova analisi. Puoi procedere manualmente o cambiare foto."));
      return;
    }

    await runBathroomAnalysis(sessionId, imageUrl);
  }, [analysisLoading, runBathroomAnalysis, sessionId, sourceOriginalPath, t]);

  // ── Step 1 -> Step 2: upload + analyze ─────────────────────────────
  const vaiAlleScelte = useCallback(async () => {
    if (!photo || !companyId || !user) return;

    setUploading(true);
    try {
      // 1. Upload foto
      const ext = photo.name.split(".").pop() ?? "jpg";
      const path = `${companyId}/${Date.now()}_bagno_original.${ext}`;
      const { storagePath } = await uploadRenderOriginal({
        bucket: "bagno-originals",
        path,
        file: photo,
      });

      // 2. Crea sessione render_bagno_sessions
      const { data: sess, error: sessErr } = await supabase
        .from("render_bagno_sessions")
        .insert({
          company_id: companyId,
          user_id: user.id,
          stato: "pending",
          foto_originale_path: storagePath,
          configurazione: jsonPayload(config),
          tipo_intervento: config.tipo_intervento,
          contact_id: contactId,
          opportunity_id: opportunityId,
        })
        .select("id")
        .single();
      if (sessErr || !sess) throw new Error(t("Creazione sessione fallita"));
      const sid = (sess as { id: string }).id;
      setSessionId(sid);
      setSourceOriginalPath(storagePath);

      // 3. Signed URL per analisi
      const imageUrl = await createRenderOriginalSignedUrl("bagno-originals", storagePath, 300);

      // Si comincia a scegliere subito: la lettura della foto gira intanto.
      setFase("scelte");

      // 4. Analisi in background (bathroom-specific edge function)
      if (imageUrl) {
        void runBathroomAnalysis(sid, imageUrl);
      } else {
        setAnalysisError(t("Non sono riuscito a preparare la foto per l'analisi. Puoi procedere manualmente."));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Upload foto fallito"));
    } finally {
      setUploading(false);
    }
  }, [photo, companyId, user, config, contactId, opportunityId, runBathroomAnalysis, t]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current);
    if (dotsIntervalRef.current) clearInterval(dotsIntervalRef.current);
    pollRef.current = null;
    dotsIntervalRef.current = null;
  }, []);

  const startPolling = useCallback((sid: string) => {
    stopPolling();
    pollCountRef.current = 0;
    elapsedRef.current = 0;

    dotsIntervalRef.current = setInterval(() => {
      elapsedRef.current += 1;
      setPollState(prev => ({
        ...prev,
        dots: (prev.dots + 1) % 4,
        elapsedSec: elapsedRef.current,
      }));
    }, 1000);

    const poll = async () => {
      if (elapsedRef.current >= MAX_POLL_SEC) {
        stopPolling();
        setGenerating(false);
        setFallito({ messaggio: t("Il render sta impiegando più del previsto."), scaduto: true });
        return;
      }

      const { data: sess } = await supabase
        .from("render_bagno_sessions")
        .select("stato, render_result_url")
        .eq("id", sid)
        .single();

      const s = sess as { stato: string; render_result_url: string | null } | null;

      if (s?.stato === "completato" && s.render_result_url) {
        stopPolling();
        await preloadImage(s.render_result_url);
        setResultUrl(s.render_result_url);
        setGenerating(false);
        queryClient.invalidateQueries({ queryKey: ["render-bagno-sessions", companyId] });
        queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
        queryClient.invalidateQueries({ queryKey: ["render-bagno-gallery", companyId] });
        return;
      }

      if (s?.stato === "errore") {
        stopPolling();
        setGenerating(false);
        setFallito({ messaggio: t("Render fallito. Riprova.") });
        return;
      }

      setPollState(prev => ({ ...prev, status: s?.stato ?? "processing" }));

      const intervalIdx = Math.min(pollCountRef.current, POLL_INTERVALS.length - 1);
      pollCountRef.current += 1;
      pollRef.current = setTimeout(poll, POLL_INTERVALS[intervalIdx]);
    };

    poll();
  }, [companyId, queryClient, stopPolling, t]);

  // ── Step 3 -> Step 4: start render ─────────────────────────────────
  const startRender = useCallback(async () => {
    if (!companyId || !user) return;
    if (!sessionId && !sourceOriginalPath) return;
    if (!hasActiveBathroomChange) {
      toast.error(t("Attiva almeno una modifica al bagno prima di generare il render."));
      return;
    }
    // P1 FIX: guard contro double-click / doppio credit deduction.
    // Se c'è già un render in corso, ignora il click (pulsante "Genera" / "Rigenera").
    if (generating) return;

    setGenerating(true);
    setFallito(null);
    setSavedToGallery(false);
    setFase("render");
    pollCountRef.current = 0;
    elapsedRef.current = 0;
    setPollState({ dots: 0, elapsedSec: 0, status: "pending" });

    try {
    const renderPayload = {...buildBathroomRenderConfig(config, {
      sceneAnalysis: analisi ?? undefined,
      photoMeta,
      notes: config.note_libere,
    }),zone_foto:config.zone_foto};

    let activeSessionId = sessionId;
    if (!activeSessionId && sourceOriginalPath) {
      const { data: newSession, error: createErr } = await supabase
        .from("render_bagno_sessions")
        .insert({
          company_id: companyId,
          user_id: user.id,
          stato: "analysis_done",
          foto_originale_path: sourceOriginalPath,
          configurazione: jsonPayload(renderPayload),
          analisi_bagno: jsonPayload(renderPayload.scene_analysis),
          tipo_intervento: config.tipo_intervento,
          contact_id: contactId,
          opportunity_id: opportunityId,
        })
        .select("id")
        .single();

      if (createErr || !newSession) {
        setGenerating(false);
        setFallito({ messaggio: t("Non sono riuscito a creare la nuova variante del render.") });
        return;
      }

      activeSessionId = (newSession as { id: string }).id;
      setSessionId(activeSessionId);
    }

    if (!activeSessionId) {
      setGenerating(false);
      setFallito({ messaggio: t("Sessione render non disponibile.") });
      return;
    }

    // Save latest config to session
    await supabase
      .from("render_bagno_sessions")
      .update({
        stato: "analysis_done",
        configurazione: jsonPayload(renderPayload),
        analisi_bagno: jsonPayload(renderPayload.scene_analysis),
        tipo_intervento: config.tipo_intervento,
        render_result_url: null,
        render_result_path: null,
      })
      .eq("id", activeSessionId);

    const targetWidth = photoMeta?.width;
    const targetHeight = photoMeta?.height;
    const { data: { session: authSession } } = await supabase.auth.getSession();
    const token = authSession?.access_token;
    startPolling(activeSessionId);

    // Invoke generate-bathroom-render
    const { data: fnData, error: fnErr } = await supabase.functions.invoke(
      "generate-bathroom-render",
      {
        body: {
          session_id: activeSessionId,
          qualita_render: config.qualita_render,
          ...(targetWidth && targetHeight ? { target_width: targetWidth, target_height: targetHeight } : {}),
        },
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );

    if (fnErr || fnData?.error) {
      const msg =
        (fnErr ? await getFunctionErrorMessage(fnErr, t("Generazione fallita")) : undefined) ??
        fnData?.message ??
        fnData?.error ??
        t("Generazione fallita");
      if (isIdleTimeoutMessage(msg)) {
        return;
      }
      stopPolling();
      setGenerating(false);
      setFallito({ messaggio: msg.includes("insufficient_credits") ? t("Crediti render insufficienti. Acquista nuovi crediti.") : msg });
      return;
    }

    // Synchronous result
    if (fnData?.result_url) {
      stopPolling();
      await preloadImage(fnData.result_url);
      setResultUrl(fnData.result_url);
      setGenerating(false);
      queryClient.invalidateQueries({ queryKey: ["render-bagno-sessions", companyId] });
      queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
      queryClient.invalidateQueries({ queryKey: ["render-bagno-gallery", companyId] });
      return;
    }
    } catch (err) {
      stopPolling();
      setGenerating(false);
      setFallito({ messaggio: err instanceof Error ? err.message : t("Render fallito") });
    }
  }, [sessionId, companyId, user, sourceOriginalPath, hasActiveBathroomChange, config, queryClient, generating, startPolling, stopPolling, photoMeta, analisi, contactId, opportunityId, t]);

  // ── Save to gallery ────────────────────────────────────────────────
  const saveToGallery = useCallback(async () => {
    if (!sessionId || !companyId || savedToGallery) return;
    setSavingGallery(true);
    try {
      const { error } = await supabase
        .from("render_bagno_sessions")
        .update({
          salvato_in_galleria: true,
          galleria_titolo: `Render bagno ${new Date().toLocaleDateString("it-IT")}`,
        } )
        .eq("id", sessionId);
      if (error) throw error;
      setSavedToGallery(true);
      toast.success(t("Render salvato in galleria!"));
      queryClient.invalidateQueries({ queryKey: ["render-bagno-gallery", companyId] });
    } catch (err) {
      toast.error(t("Salvataggio fallito: {valore}", { valore: String(err) }));
    } finally {
      setSavingGallery(false);
    }
  }, [sessionId, companyId, savedToGallery, queryClient, t]);

  useContattoSessione("render_bagno_sessions", sessionId, contactId, opportunityId);

  const nuovoRender = () => {
    setFase("foto");
    setSezione("tipo");
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoMeta(null);
    setAnalisi(null);
    setAnalysisError(undefined);
    setSessionId(null);
    setSourceOriginalPath(null);
    setResultUrl(null);
    setTemplateResultUrl(null);
    setFallito(null);
    setSavedToGallery(false);
    resetConfig(DEFAULT_BATHROOM_CONFIG);
  };

  const letto = useMemo(() => (analisi ? normalizeBathroomSceneAnalysis(analisi, photoMeta) : null), [analisi, photoMeta]);
  const voci = sezioniBagno(config);
  const prossima = voci[voci.findIndex((v) => v.id === sezione) + 1];
  const risultato = resultUrl ?? templateResultUrl;
  const contatto = { contactId, opportunityId, onContactChange: setContactId, onOpportunityChange: setOpportunityId };
  const fotoCaricata = !!(sessionId || sourceOriginalPath);
  const raggiungibili: FaseRender[] = generating ? [] : ["foto", ...(fotoCaricata ? ["scelte" as const] : []), ...(risultato || fallito ? ["render" as const] : [])];

  return (
    <GuscioRender
      titolo={t("Render Bagno")}
      icona={Bath}
      fase={fase}
      raggiungibili={raggiungibili}
      onFase={setFase}
      galleria="/azienda/render/bagno/gallery"
      foto={fase === "render" && risultato ? (
        <ConfrontoRender prima={photoPreview} dopo={risultato} />
      ) : (
        <FotoRender
          anteprima={photoPreview}
          meta={photoMeta}
          titolo={t("Foto del bagno attuale")}
          suggerimento={t("Dalla porta, con la luce accesa e tutto il bagno nell'inquadratura")}
          onFoto={nuovaFoto}
          disabled={uploading || fase !== "foto"}
        >
          {fase === "scelte" && photoPreview ? (
            <ZoneFoto grande moduleId="bagno" key={photoPreview} url={photoPreview} zones={config.zone_foto}
              onChange={(zone_foto) => setConfig((c) => ({ ...c, zone_foto }))} history={historyControls} disabled={generating} />
          ) : undefined}
        </FotoRender>
      )}
    >
      {fase === "foto" && (
        <InizioRender
          titolo={t("Stesso bagno, nuove finiture")}
          consigli={[
            t("Dalla porta, con la luce accesa e tutto il bagno nell'inquadratura"),
            t("Telefono dritto, senza zoom"),
            t("Stanza, misure e punto di vista restano quelli della foto"),
          ]}
          pronto={!!photoPreview}
          inCorso={uploading}
          onAvanti={() => (fotoCaricata ? setFase("scelte") : void vaiAlleScelte())}
        >
          <p className="text-xs text-muted-foreground">{t("Hai una pianta del bagno? Il render dal progetto rispetta le misure.")} <Link className="font-medium underline" to={percorsiPlanimetrie.elenco}>{t("Apri le planimetrie")}</Link></p>
        </InizioRender>
      )}

      {fase === "scelte" && (
        <>
          <StatoLettura
            inCorso={analysisLoading}
            errore={analysisError}
            onRiprova={() => void retryAnalysis()}
            pronta={letto && t("Letti nella foto: {ambiente}, doccia {doccia}, vasca {vasca}.", {
              ambiente: t(etichettaAnalisiBagno("ambiente", letto.roomType)),
              doccia: letto.shower.present ? t(etichettaAnalisiBagno("doccia", letto.shower.type)) : t("non rilevata"),
              vasca: letto.bathtub.present ? t(etichettaAnalisiBagno("vasca", letto.bathtub.type)) : t("non rilevata"),
            })}
          />
          <SezioniScelte voci={voci} scelta={sezione} onCambia={setSezione} />
          <BathroomConfigForm value={config} onChange={setConfig} companyId={companyId} sezione={sezione} />
          {sezione === "riepilogo" && (
            <>
              <RiepilogoScelte righe={riepilogoBagno(config, t)} onVai={setSezione} />
              <RenderCrmLinker {...contatto} />
            </>
          )}
          <PiedeScelte
            onIndietro={() => setFase("foto")}
            avanti={prossima && { nome: prossima.nome, onClick: () => setSezione(prossima.id) }}
            onGenera={() => void startRender()}
            inCorso={generating}
            motivo={!hasActiveBathroomChange ? t("Scegli almeno una cosa da cambiare.") : analysisLoading ? t("Aspetta che finisca la lettura della foto.") : null}
          />
        </>
      )}

      {fase === "render" && (
        <>
          {generating && <RenderProcessingCard elapsedSec={pollState.elapsedSec} dots={pollState.dots} accent="orange" subjectLabel={t("L'AI sta elaborando il render del bagno")} />}
          {fallito && !generating && <ErroreRender {...fallito} onRiprova={() => void startRender()} onScelte={() => { setSezione("riepilogo"); setFase("scelte"); }} />}
          {risultato && !generating && (
            <AzioniRisultato prima={photoPreview} dopo={risultato} nome="render-bagno" titolo={t("Render Bagno")} contatto={contatto} dopoErrore={!!fallito} onNuovo={nuovoRender}>
              {resultUrl && (
                <Button variant="outline" className="w-full gap-2" onClick={() => void saveToGallery()} disabled={savedToGallery || savingGallery}>
                  {savedToGallery ? <CheckCircle2 className="h-4 w-4" /> : <Images className="h-4 w-4" />}
                  {savedToGallery ? t("Salvato in galleria") : t("Salva in galleria")}
                </Button>
              )}
              <RenderResultRefinementPanel
                compatto
                config={config}
                noteValue={config.note_libere ?? ""}
                onNoteChange={(note) => setConfig((current) => ({ ...current, note_libere: note }))}
                onEditChoices={() => setFase("scelte")}
                onRegenerate={() => void startRender()}
                disabled={generating}
                regenerateNote={t("Una variante costa 1 credito.")}
              />
            </AzioniRisultato>
          )}
        </>
      )}
    </GuscioRender>
  );
}
