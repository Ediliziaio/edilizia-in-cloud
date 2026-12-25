import {ZoneFoto,useRenderHistory} from "@/components/render/ZoneFoto";
import type {RenderBox} from "../../../shared/render-quality/regions";
import { salvaConfigurazioneSessione } from "@/lib/render/salvaConfigurazioneSessione";
import { jsonPayload } from "@/lib/jsonPayload";
import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { prendiDaPianta } from "@/lib/planimetrie/render/fotoDaPianta";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import { FacciataConfigForm } from "@/components/render-facciata/FacciataConfigForm";
import { DEFAULT_FACCIATA_CONFIG } from "@/components/render-facciata/defaultFacciataConfig";
import { facciataCambia, riepilogoFacciata, sezioniFacciata } from "@/components/render-facciata/sezioniFacciata";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";
import { RenderResultRefinementPanel } from "@/components/render/RenderResultRefinementPanel";
import { AzioniRisultato, ConfrontoRender, ErroreRender, type Fallimento } from "@/components/render/guscio/EsitoRender";
import { FotoRender, InizioRender, StatoLettura } from "@/components/render/guscio/FotoRender";
import { GuscioRender, PiedeScelte, RiepilogoScelte, SezioniScelte, type FaseRender } from "@/components/render/guscio/GuscioRender";
import { useContattoSessione } from "@/components/render/guscio/useContattoSessione";
import { preloadImage } from "@/lib/render/preloadImage";
import type {
  AnalisiFacciata,
  ConfigurazioneFacciata,
  FacciataPhotoMeta,
  FacciataRenderConfig,
} from "@/modules/render-facciata/lib/types";
import { buildFacciataRenderConfig } from "@/modules/render-facciata/lib/facciataRenderConfig";
import { normalizeFacciataSceneAnalysis } from "@/modules/render-facciata/lib/facciataSceneAnalysis";
import {
  getEdgeFunctionAuthHeaders,
  resolveEdgeFunctionErrorMessage,
} from "@/modules/render/lib/edgeFunctionClient";
import { createRenderOriginalSignedUrl, uploadRenderOriginal } from "@/lib/render/renderStorage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface PollState {
  dots: number;
  elapsedSec: number;
  status: string;
}

const POLL_INTERVALS = [3000, 5000, 8000, 12000, 15000];
const MAX_POLL_SEC = 180;

function readPhotoMeta(file: File, fallbackUrl?: string | null): Promise<FacciataPhotoMeta | null> {
  return new Promise((resolve) => {
    const previewUrl = fallbackUrl ?? URL.createObjectURL(file);
    const image = new window.Image();
    const revokeAfter = fallbackUrl ? null : previewUrl;

    image.onload = () => {
      const width = image.naturalWidth || 0;
      const height = image.naturalHeight || 0;
      if (revokeAfter) URL.revokeObjectURL(revokeAfter);
      if (!width || !height) {
        resolve(null);
        return;
      }
      resolve({
        width,
        height,
        orientation: width === height ? "square" : width > height ? "landscape" : "portrait",
      });
    };

    image.onerror = () => {
      if (revokeAfter) URL.revokeObjectURL(revokeAfter);
      resolve(null);
    };

    image.src = previewUrl;
  });
}

export default function RenderFacciataNew() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const [fase, setFase] = useState<FaseRender>("foto");
  const [sezione, setSezione] = useState("tipo");
  const [fallito, setFallito] = useState<Fallimento | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoMeta, setPhotoMeta] = useState<FacciataPhotoMeta | null>(null);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [contactId, setContactId] = useState<string | null>(null);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);

  const [config, setConfig, resetConfig, historyControls] = useRenderHistory<ConfigurazioneFacciata & {zone_foto?:RenderBox[]}>(DEFAULT_FACCIATA_CONFIG);
  const [analysis, setAnalysis] = useState<AnalisiFacciata | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [pollState, setPollState] = useState<PollState>({
    dots: 0,
    elapsedSec: 0,
    status: "pending",
  });
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dotsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollCountRef = useRef(0);
  const elapsedRef = useRef(0);

  const [resultUrls, setResultUrls] = useState<string[]>([]);

  useEffect(() => {
    return () => {
      if (pollRef.current) {
        clearTimeout(pollRef.current);
        pollRef.current = null;
      }
      if (dotsIntervalRef.current) {
        clearInterval(dotsIntervalRef.current);
        dotsIntervalRef.current = null;
      }
      if (photoPreview?.startsWith("blob:")) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const renderPlan = useMemo<FacciataRenderConfig | null>(() => {
    if (!analysis) return null;
    return {...buildFacciataRenderConfig(config, {
      sceneAnalysis: analysis,
      photoMeta,
      notes: config.note_libere,
    }),zone_foto:config.zone_foto};
  }, [analysis, config, photoMeta]);

  const nuovaFoto = (file: File, meta: FacciataPhotoMeta) => {
    resetConfig((c) => ({ ...c, zone_foto: undefined }));
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoPath(null);
    setPhotoMeta(meta);
    setSessionId(null);
    setAnalysis(null);
    setAnalysisError(null);
    setResultUrls([]);
    setFallito(null);
  };

  // Arrivati dalla pianta («Render esterni»): la vista 3D è già la foto di partenza.
  useEffect(() => {
    const d = prendiDaPianta("facciata");
    if (!d) return;
    const preview = URL.createObjectURL(d.file);
    setPhoto(d.file);
    setPhotoPreview(preview);
    void readPhotoMeta(d.file, preview).then(setPhotoMeta);
    if (d.nota) setConfig((c) => ({ ...c, note_libere: [c.note_libere, d.nota].filter(Boolean).join("\n") }));
  }, []);

  const runAnalysis = useCallback(
    async (sid: string, originalPath: string, meta: FacciataPhotoMeta | null) => {
      setAnalyzing(true);
      setAnalysisError(null);

      try {
        const signedUrl = await createRenderOriginalSignedUrl("facciata-originals", originalPath, 600);

        const headers = await getEdgeFunctionAuthHeaders();
        const { data: fnData, error: fnErr } = await supabase.functions.invoke(
          "generate-facade-render",
          {
            body: {
              action: "analyze",
              session_id: sid,
              image_url: signedUrl,
            },
            headers,
          },
        );

        if (fnErr || fnData?.error) {
          throw new Error(
            await resolveEdgeFunctionErrorMessage({
              error: fnErr,
              data: fnData,
              fallback: t("Analisi AI facciata fallita"),
            }),
          );
        }

        const normalized = normalizeFacciataSceneAnalysis(fnData?.analisi_facciata, meta);
        setAnalysis(normalized);
      } catch (err) {
        const message = err instanceof Error ? err.message : t("Analisi AI facciata fallita");
        setAnalysis(normalizeFacciataSceneAnalysis(null, meta));
        setAnalysisError(message);
      } finally {
        setAnalyzing(false);
      }
    },
    [t],
  );

  const goToAnalysis = useCallback(async () => {
    if (!photo || !companyId || !user) return;

    setUploading(true);
    try {
      const ext = photo.name.split(".").pop() ?? "jpg";
      const path = `${companyId}/${Date.now()}_facciata_original.${ext}`;
      const { storagePath } = await uploadRenderOriginal({
        bucket: "facciata-originals",
        path,
        file: photo,
      });

      const meta = photoMeta ?? (await readPhotoMeta(photo, photoPreview));
      setPhotoMeta(meta);
      setPhotoPath(storagePath);

      const { data: sess, error: sessErr } = await supabase
        .from("render_facciata_sessions")
        .insert({
          company_id: companyId,
          created_by: user.id,
          status: "pending",
          original_photo_url: storagePath,
          config: jsonPayload(config),
          contact_id: contactId,
          opportunity_id: opportunityId,
        })
        .select("id")
        .single();

      if (sessErr || !sess) throw new Error(t("Creazione sessione fallita"));

      const sid = (sess as { id: string }).id;
      setSessionId(sid);
      // Si comincia a scegliere subito: la lettura della foto gira intanto.
      setFase("scelte");
      void runAnalysis(sid, storagePath, meta ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Errore durante il caricamento"));
    } finally {
      setUploading(false);
    }
  }, [companyId, config, contactId, opportunityId, photo, photoMeta, photoPreview, runAnalysis, user, t]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
    if (dotsIntervalRef.current) {
      clearInterval(dotsIntervalRef.current);
      dotsIntervalRef.current = null;
    }
  }, []);

  const startPolling = useCallback(
    (sid: string) => {
      stopPolling();
      pollCountRef.current = 0;
      elapsedRef.current = 0;

      dotsIntervalRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setPollState((prev) => ({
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
          .from("render_facciata_sessions")
          .select("status, result_urls, error_message")
          .eq("id", sid)
          .single();

        const statusRow = sess as {
          status: string;
          result_urls: string[] | null;
          error_message?: string | null;
        } | null;

        if (statusRow?.status === "completed" && statusRow.result_urls?.length) {
          stopPolling();
          if (statusRow.result_urls[0]) await preloadImage(statusRow.result_urls[0]);
          setResultUrls(statusRow.result_urls);
          setGenerating(false);
          queryClient.invalidateQueries({ queryKey: ["render-facciata-sessions", companyId] });
          queryClient.invalidateQueries({ queryKey: ["render-facciata-gallery", companyId] });
          queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
          return;
        }

        if (statusRow?.status === "failed") {
          stopPolling();
          setGenerating(false);
          setFallito({ messaggio: statusRow.error_message || t("Render fallito. Ricontrolliamo intervento e vincoli e riproviamo.") });
          return;
        }

        setPollState((prev) => ({
          ...prev,
          status: statusRow?.status ?? "processing",
        }));

        const intervalIdx = Math.min(pollCountRef.current, POLL_INTERVALS.length - 1);
        pollCountRef.current += 1;
        pollRef.current = setTimeout(poll, POLL_INTERVALS[intervalIdx]);
      };

      poll();
    },
    [companyId, queryClient, stopPolling, t],
  );

  const startRender = useCallback(async () => {
    if (!sessionId || !companyId || !renderPlan || generating) return;

    setGenerating(true);
    setFallito(null);
    setFase("render");
    pollCountRef.current = 0;
    elapsedRef.current = 0;
    setPollState({ dots: 0, elapsedSec: 0, status: "pending" });

    const salvataggio = await salvaConfigurazioneSessione({
      tabella: "render_facciata_sessions", sessionId, companyId, config: renderPlan,
    });
    if (salvataggio.ok === false) {
      setGenerating(false);
      setFallito({ messaggio: salvataggio.messaggio });
      return;
    }

    const headers = await getEdgeFunctionAuthHeaders();
    const { data: fnData, error: fnErr } = await supabase.functions.invoke(
      "generate-facade-render",
      {
        body: {
          session_id: sessionId,
          config: renderPlan,
          ...(photoMeta ? { target_width: photoMeta.width, target_height: photoMeta.height } : {}),
        },
        headers,
      },
    );

    if (fnErr || fnData?.error) {
      const msg = await resolveEdgeFunctionErrorMessage({
        error: fnErr,
        data: fnData,
        fallback: t("Generazione fallita"),
      });
      setGenerating(false);
      setFallito({ messaggio: msg.includes("insufficient_credits") ? t("Crediti render insufficienti. Acquista nuovi crediti.") : msg });
      return;
    }

    if (fnData?.result_url || fnData?.result_urls) {
      const urls: string[] = fnData.result_urls ?? (fnData.result_url ? [fnData.result_url] : []);
      if (urls[0]) await preloadImage(urls[0]);
      setResultUrls(urls);
      setGenerating(false);
      queryClient.invalidateQueries({ queryKey: ["render-facciata-sessions", companyId] });
      queryClient.invalidateQueries({ queryKey: ["render-facciata-gallery", companyId] });
      queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
      return;
    }

    startPolling(sessionId);
  }, [companyId, generating, photoMeta, queryClient, renderPlan, sessionId, startPolling, t]);

  const rerunAnalysis = useCallback(async () => {
    if (!sessionId || !photoPath) return;
    await runAnalysis(sessionId, photoPath, photoMeta);
  }, [photoMeta, photoPath, runAnalysis, sessionId]);

  useContattoSessione("render_facciata_sessions", sessionId, contactId, opportunityId);

  const nuovoRender = () => {
    setFase("foto");
    setSezione("tipo");
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoPath(null);
    setPhotoMeta(null);
    setResultUrls([]);
    setFallito(null);
    setSessionId(null);
    setAnalysis(null);
    setAnalysisError(null);
    resetConfig(DEFAULT_FACCIATA_CONFIG);
  };

  const voci = sezioniFacciata(config);
  const prossima = voci[voci.findIndex((v) => v.id === sezione) + 1];
  const risultato = resultUrls[0] ?? null;
  const contatto = { contactId, opportunityId, onContactChange: setContactId, onOpportunityChange: setOpportunityId };
  const raggiungibili: FaseRender[] = generating ? [] : ["foto", ...(sessionId ? ["scelte" as const] : []), ...(risultato || fallito ? ["render" as const] : [])];

  return (
    <GuscioRender
      titolo={t("Render Facciata")}
      icona={Building2}
      fase={fase}
      raggiungibili={raggiungibili}
      onFase={setFase}
      galleria="/azienda/render/facciata/gallery"
      foto={fase === "render" && risultato ? (
        <ConfrontoRender prima={photoPreview} dopo={risultato} />
      ) : (
        <FotoRender
          anteprima={photoPreview}
          meta={photoMeta}
          titolo={t("Foto della facciata")}
          suggerimento={t("Frontale, con tutta la facciata e un po' di contesto")}
          onFoto={nuovaFoto}
          disabled={uploading || fase !== "foto"}
        >
          {fase === "scelte" && photoPreview ? (
            <ZoneFoto grande moduleId="facciata" key={photoPreview} url={photoPreview} zones={config.zone_foto}
              onChange={(zone_foto) => setConfig((c) => ({ ...c, zone_foto }))} history={historyControls} disabled={generating} />
          ) : undefined}
        </FotoRender>
      )}
    >
      {fase === "foto" && (
        <InizioRender
          titolo={t("Stessa casa, nuova facciata")}
          consigli={[
            t("Frontale, con tutta la facciata e un po' di contesto"),
            t("Di giorno, senza auto o furgoni davanti"),
            t("Prospettiva, finestre e strada restano quelle della foto"),
          ]}
          pronto={!!photoPreview}
          inCorso={uploading}
          onAvanti={() => (sessionId ? setFase("scelte") : void goToAnalysis())}
        />
      )}

      {fase === "scelte" && (
        <>
          <StatoLettura
            inCorso={analyzing}
            errore={analysisError}
            onRiprova={() => void rerunAnalysis()}
            pronta={analysis && t("Letti nella foto: {piani} piani, {aperture} aperture.", { piani: analysis.floorsCount, aperture: analysis.openingsVisible })}
          />
          <SezioniScelte voci={voci} scelta={sezione} onCambia={setSezione} />
          <FacciataConfigForm config={config} analysis={analysis} onChange={setConfig} sezione={sezione} />
          {sezione === "riepilogo" && (
            <>
              <RiepilogoScelte righe={riepilogoFacciata(config, t)} onVai={setSezione} />
              <RenderCrmLinker {...contatto} />
            </>
          )}
          <PiedeScelte
            onIndietro={() => setFase("foto")}
            avanti={prossima && { nome: prossima.nome, onClick: () => setSezione(prossima.id) }}
            onGenera={() => void startRender()}
            inCorso={generating}
            motivo={!facciataCambia(config) ? t("Scegli almeno una cosa da cambiare.") : analyzing ? t("Aspetta che finisca la lettura della foto.") : null}
          />
        </>
      )}

      {fase === "render" && (
        <>
          {generating && <RenderProcessingCard elapsedSec={pollState.elapsedSec} dots={pollState.dots} accent="orange" subjectLabel={t("L'AI sta elaborando il render della facciata")} />}
          {fallito && !generating && <ErroreRender {...fallito} onRiprova={() => void startRender()} onScelte={() => { setSezione("riepilogo"); setFase("scelte"); }} />}
          {risultato && !generating && (
            <AzioniRisultato prima={photoPreview} dopo={risultato} nome="render-facciata" titolo={t("Render facciata")} contatto={contatto} dopoErrore={!!fallito} onNuovo={nuovoRender}>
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
