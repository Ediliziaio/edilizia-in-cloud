import {ZoneFoto,useRenderHistory} from "@/components/render/ZoneFoto";
import type {RenderBox} from "../../../shared/render-quality/regions";
import { salvaConfigurazioneSessione } from "@/lib/render/salvaConfigurazioneSessione";
import { jsonPayload } from "@/lib/jsonPayload";
import { useState, useRef, useCallback, useEffect, useMemo, type ChangeEvent } from "react";
import { prendiDaPianta } from "@/lib/planimetrie/render/fotoDaPianta";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Upload,
  Loader2,
  Zap,
  CheckCircle2,
  Download,
  Share2,
  RefreshCw,
  Building2,
  PaintbrushVertical,
  ScanSearch,
  ShieldCheck,
  ImagePlus,
  Camera,
  ArrowLeft,
} from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { ZonaFotoMobile } from "@/components/render/ZonaFotoMobile";
import { MandaRenderMobile } from "@/components/render/MandaRenderMobile";

import { RenderWizardHeader } from "@/components/render/RenderWizardHeader";

import { FacciataConfigForm } from "@/components/render-facciata/FacciataConfigForm";
import { DEFAULT_FACCIATA_CONFIG } from "@/components/render-facciata/defaultFacciataConfig";
import { RenderCreditsWidget } from "@/components/render/RenderCreditsWidget";
import { RenderCreditGate } from "@/components/render/RenderCreditGate";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { downloadRenderImage } from "@/lib/render/downloadRenderImage";
import { BeforeAfterSlider } from "@/components/render/BeforeAfterSlider";
import { RenderResultRefinementPanel } from "@/components/render/RenderResultRefinementPanel";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";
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

type Step = 1 | 2 | 3 | 4 | 5;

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

function uniqueStrings(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

export default function RenderFacciataNew() {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const [step, setStep] = useState<Step>(1);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoMeta, setPhotoMeta] = useState<FacciataPhotoMeta | null>(null);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const handleFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 20 * 1024 * 1024) {
        toast.error(t("File troppo grande (max 20 MB)"));
        return;
      }

      if (photoPreview?.startsWith("blob:")) URL.revokeObjectURL(photoPreview);

      const preview = URL.createObjectURL(file);
      resetConfig(c=>({...c,zone_foto:undefined}));
    setPhoto(file);
      setPhotoPreview(preview);
      setPhotoPath(null);
      setPhotoMeta(await readPhotoMeta(file, preview));
      setSessionId(null);
      setAnalysis(null);
      setAnalysisError(null);
      setResultUrls([]);
      setStep(1);
    },
    [photoPreview, t],
  );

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
      setStep(2);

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
        toast.success(t("Analisi facciata completata"));
      } catch (err) {
        const message = err instanceof Error ? err.message : t("Analisi AI facciata fallita");
        setAnalysis(normalizeFacciataSceneAnalysis(null, meta));
        setAnalysisError(message);
        toast.error(t("{message}. Continuo con una lettura assistita di fallback.", { message: String(message ?? "") }));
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
      await runAnalysis(sid, storagePath, meta ?? null);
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
          toast.error(t("Timeout: il render sta impiegando troppo tempo. Riprova."));
          setStep(3);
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
          setStep(5);
          return;
        }

        if (statusRow?.status === "failed") {
          stopPolling();
          setGenerating(false);
          toast.error(statusRow.error_message || t("Render fallito. Ricontrolliamo intervento e vincoli e riproviamo."));
          setStep(3);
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
    setResultUrls([]);
    setStep(4);
    pollCountRef.current = 0;
    elapsedRef.current = 0;
    setPollState({ dots: 0, elapsedSec: 0, status: "pending" });

    const salvataggio = await salvaConfigurazioneSessione({
      tabella: "render_facciata_sessions", sessionId, companyId, config: renderPlan,
    });
    if (salvataggio.ok === false) {
      setGenerating(false);
      setStep(3);
      toast.error(salvataggio.messaggio);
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
      if (msg.includes("insufficient_credits")) {
        toast.error(t("Crediti render insufficienti. Acquista nuovi crediti."));
      } else {
        toast.error(msg);
      }
      setStep(3);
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
      setStep(5);
      return;
    }

    startPolling(sessionId);
  }, [companyId, generating, photoMeta, queryClient, renderPlan, sessionId, startPolling, t]);

  const downloadResult = useCallback(async () => {
    const url = resultUrls[0];
    if (!url) return;
    try {
      await downloadRenderImage(url, `render_facciata_${Date.now()}.png`);
    } catch {
      toast.error(t("Download fallito. Tieni premuto sull'immagine per salvarla."));
    }
  }, [resultUrls, t]);

  const shareWhatsApp = useCallback(() => {
    const url = resultUrls[0];
    if (!url) return;
    const text = encodeURIComponent(`Ecco come apparirà la facciata dopo l'intervento!\n${url}`);
    window.open(`https://wa.me/?text=${text}`, "_blank");
  }, [resultUrls]);

  const rerunAnalysis = useCallback(async () => {
    if (!sessionId || !photoPath) return;
    await runAnalysis(sessionId, photoPath, photoMeta);
  }, [photoMeta, photoPath, runAnalysis, sessionId]);

  const isMobile = useIsMobile();
  const nuovoRender = () => {
    setStep(1);
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoPath(null);
    setPhotoMeta(null);
    setResultUrls([]);
    setSessionId(null);
    setAnalysis(null);
    setAnalysisError(null);
    resetConfig(DEFAULT_FACCIATA_CONFIG);
  };

  // A ogni passo si riparte dalla testata (prima si restava a metà pagina).
  const radiceRef = useRef<HTMLDivElement>(null);
  const primoPassoRef = useRef(true);
  useEffect(() => {
    if (primoPassoRef.current) {
      primoPassoRef.current = false;
      return;
    }
    radiceRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step]);

  return (
    <div ref={radiceRef} className="mx-auto max-w-5xl space-y-6 pb-12 scroll-mt-3 max-md:space-y-3">
      <RenderWizardHeader
        onBack={() => {
          if (step > 1 && step < 5) {
            setStep((step - 1) as Step);
          } else {
            navigate("/azienda/render/facciata");
          }
        }}
        eyebrow={t("Riqualificazione facciata fotorealistica")}
        title={t("Stessa casa, nuova facciata")}
        mobileTitle={t("Render Facciata")}
        description={t("L'AI applica intonaco, colori e finiture mantenendo prospettiva, contorno e arredo urbano della foto originale.")}
        badgeLabel={t("Render AI — Facciate")}
        stepLabels={[t("Foto"), t("Analisi"), t("Configura"), t("Elaborazione"), t("Risultato")]}
        currentStep={step}
        accent="amber"
      />
      {/* Telefono: il saldo non occupa una riga (se finisce, avvisa il RenderCreditGate). */}
      <div className="flex justify-end max-md:hidden">
        <RenderCreditsWidget />
      </div>

      <RenderCreditGate>{null}</RenderCreditGate>

      {step === 1 && (
        <div className="space-y-4 max-md:space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleFileChange}
          />

          {!photoPreview && isMobile ? (
            <ZonaFotoMobile
              onScegli={() => fileRef.current?.click()}
              suggerimento={t("Frontale, con tutta la facciata e un po' di contesto")}
              accento="orange"
            />
          ) : !photoPreview ? (
            <button
              type="button"
              aria-label={t("Carica una foto della facciata")}
              className="block w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => fileRef.current?.click()}
            >
              <Card className="border-2 border-dashed hover:border-orange-400 transition-colors">
                <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-orange-50">
                    <Upload className="h-8 w-8 text-orange-500" />
                  </div>
                  <div>
                    <p className="font-medium">{t("Carica una foto della facciata")}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t("JPG, PNG o WEBP — max 20 MB")}</p>
                  </div>
                </CardContent>
              </Card>
            </button>
          ) : (
            <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
              <CardContent className="p-4 space-y-4 max-md:space-y-3 max-md:p-0">
                <div className="overflow-hidden rounded-lg bg-muted">
                  <img loading="lazy"
                    src={photoPreview}
                    alt={t("Anteprima facciata")}
                    className="max-h-[560px] w-full object-contain"
                  />
                </div>
                <RenderCrmLinker
                  contactId={contactId}
                  opportunityId={opportunityId}
                  onContactChange={setContactId}
                  onOpportunityChange={setOpportunityId}
                />
                {/* Telefono: «Cambia foto» a icona, l'analisi prende il resto della riga. */}
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="max-md:w-11 max-md:shrink-0 max-md:px-0"
                    aria-label={t("Cambia foto")}
                    onClick={() => {
                      setPhoto(null);
                      setPhotoPreview(null);
                      fileRef.current?.click();
                    }}
                  >
                    <Camera className="hidden h-4 w-4 max-md:block" />
                    <span className="max-md:hidden">{t("Cambia foto")}</span>
                  </Button>
                  <Button className="ml-auto bg-orange-600 hover:bg-orange-700 max-md:ml-0 max-md:min-w-0 max-md:flex-1" onClick={goToAnalysis} disabled={uploading}>
                    {uploading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("Upload...")}
                      </>
                    ) : (
                      <>
                        <ScanSearch className="mr-2 h-4 w-4" />
                        {t("Avvia analisi facciata")}
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4 max-md:space-y-3">
          {photoPreview && <ZoneFoto moduleId="facciata" key={photoPreview} url={photoPreview} zones={config.zone_foto}
            onChange={zone_foto=>setConfig(c=>({...c,zone_foto}))} history={historyControls} disabled={generating}/>}
          <Card className="border-orange-200 bg-orange-50/50">
            <CardContent className="py-6 max-md:p-3">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-3">
                  {analyzing ? (
                    <Loader2 className="h-5 w-5 animate-spin text-orange-600" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5 text-green-600" />
                  )}
                  <div>
                    <p className="font-medium max-md:text-[13px]">
                      {analyzing ? t("Sto leggendo edificio, aperture e dettagli") : t("Analisi edificio pronta")}
                    </p>
                    <p className="text-sm text-muted-foreground max-md:hidden">
                      {analyzing
                        ? t("Mi sto portando dietro geometria, contesto, rilievi e zone sensibili prima di configurare il render.")
                        : t("Abbiamo una base strutturata da usare nel wizard e nel prompt finale.")}
                    </p>
                  </div>
                </div>
                {!analyzing && (
                  <Button variant="outline" className="max-md:hidden" onClick={() => setStep(3)}>
                    {t("Continua alla configurazione")}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {analysisError && (
            <Card className="border-amber-200 bg-amber-50/70">
              <CardContent className="py-4 flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-amber-900">{t("Analisi AI parziale")}</p>
                  <p className="mt-1 text-sm text-amber-800">{analysisError}</p>
                </div>
                <Button variant="outline" size="sm" onClick={rerunAnalysis}>
                  {t("Riprova analisi")}
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3 max-md:p-3 max-md:pb-2">
              <CardTitle className="text-sm flex items-center gap-2 max-md:text-[13px]">
                <Building2 className="h-4 w-4 text-orange-600" />
                {t("Scenario letto dalla facciata")}
              </CardTitle>
            </CardHeader>
            {/* Telefono: due per riga, etichette a 11px e valori a 13px. */}
            <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 max-md:grid-cols-2 max-md:gap-2 max-md:p-3 max-md:pt-0">
              <div className="rounded-lg border p-3 max-md:p-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Edificio")}</p>
                <p className="mt-1 font-medium max-md:mt-0.5 max-md:text-[13px]">{analysis?.buildingType ?? t("in lettura...")}</p>
              </div>
              <div className="rounded-lg border p-3 max-md:p-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Stile")}</p>
                <p className="mt-1 font-medium max-md:mt-0.5 max-md:text-[13px]">{analysis?.buildingStyle ?? t("in lettura...")}</p>
              </div>
              <div className="rounded-lg border p-3 max-md:p-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Piani")}</p>
                <p className="mt-1 font-medium max-md:mt-0.5 max-md:text-[13px]">{analysis?.floorsCount ?? "-"}</p>
              </div>
              <div className="rounded-lg border p-3 max-md:p-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Aperture visibili")}</p>
                <p className="mt-1 font-medium max-md:mt-0.5 max-md:text-[13px]">{analysis?.openingsVisible ?? "-"}</p>
              </div>
            </CardContent>
          </Card>

          {/* Telefono: prima la lettura dell'edificio, poi il pulsante pieno per andare avanti. */}
          {!analyzing && isMobile && (
            <Button className="w-full bg-orange-600 hover:bg-orange-700" onClick={() => setStep(3)}>
              {t("Continua alla configurazione")}
            </Button>
          )}
        </div>
      )}

      {step === 3 && renderPlan && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr),360px] max-md:grid-cols-1 max-md:gap-3">
          <FacciataConfigForm config={config} analysis={analysis} onChange={setConfig} />

          {/* Telefono: resta solo la riga dei bottoni (i riquadri sopra sono nascosti, e il loro margine resterebbe). */}
          <div className="space-y-4 xl:sticky xl:top-6 self-start max-md:space-y-0">
            {/* Telefono: riepilogo tecnico e regole del render restano al computer. */}
            <Card className="max-md:hidden">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <PaintbrushVertical className="h-4 w-4 text-orange-600" />
                  {t("Riepilogo tecnico intervento")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Sistemi attivi")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {renderPlan.replacement_manifest.activeSystems.map((item) => (
                      <Badge key={item} variant="secondary">{item.replace(/_/g, " ")}</Badge>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Zone coinvolte")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {renderPlan.replacement_manifest.targetedZones.map((item) => (
                      <Badge key={item} variant="outline">{item}</Badge>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  {renderPlan.replacement_manifest.replacements.slice(0, 5).map((line) => (
                    <div key={line} className="rounded-lg border p-3 text-sm">
                      {line}
                    </div>
                  ))}
                  {renderPlan.replacement_manifest.repaintActions.map((line) => (
                    <div key={line} className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-sm">
                      {line}
                    </div>
                  ))}
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{t("Elementi da preservare")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {uniqueStrings(renderPlan.replacement_manifest.keepExactly).slice(0, 10).map((item) => (
                      <Badge key={item} variant="outline">{item}</Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-emerald-200 bg-emerald-50/60 max-md:hidden">
              <CardContent className="py-4 text-sm text-emerald-950">
                <div className="flex items-center gap-2 font-medium">
                  <ShieldCheck className="h-4 w-4" />
                  {t("Regole che stiamo imponendo al render")}
                </div>
                <p className="mt-2">
                  {t("Stesso edificio, stessa prospettiva, stesso contesto, giunti puliti, transizioni nette e nessun intervento fuori scope.")}
                </p>
              </CardContent>
            </Card>

            {/* Telefono: indietro a icona, «Genera render» che prende il resto. */}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 max-md:w-11 max-md:flex-none max-md:shrink-0 max-md:px-0" onClick={() => setStep(2)} aria-label={t("Indietro")}>
                <ArrowLeft className="hidden h-4 w-4 max-md:block" />
                <span className="max-md:hidden">{t("Indietro")}</span>
              </Button>
              <Button className="flex-1 bg-orange-600 hover:bg-orange-700 max-md:min-w-0" onClick={startRender}>
                <Zap className="mr-2 h-4 w-4" />
                {t("Genera render")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 4 && (
        <RenderProcessingCard
          photoPreview={photoPreview}
          elapsedSec={pollState.elapsedSec}
          dots={pollState.dots}
          accent="amber"
          subjectLabel={t("L'AI sta elaborando il render della facciata")}
        />
      )}

      {step === 5 && resultUrls.length > 0 && (
        <div className="space-y-4 max-md:space-y-3">
          {/* Telefono: parla l'immagine. */}
          <Card className="border-green-200 bg-green-50/30 max-md:hidden">
            <CardContent className="py-4 flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-green-600" />
              <div>
                <p className="font-medium text-green-800">{t("Render completato")}</p>
                <p className="text-sm text-green-700/80">{t("Confronta prima e dopo, scarica o condividi il risultato.")}</p>
              </div>
            </CardContent>
          </Card>

          {photoPreview && (
            <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
              <CardHeader className="pb-2 max-md:hidden">
                <CardTitle className="text-sm">{t("Prima / Dopo")}</CardTitle>
              </CardHeader>
              <CardContent className="max-md:p-0">
                <BeforeAfterSlider
                  beforeUrl={photoPreview}
                  afterUrl={resultUrls[0]}
                  className="rounded-xl"
                />
              </CardContent>
            </Card>
          )}

          {/* Telefono: c'è già «Render AI» nel confronto. */}
          <Card className="max-md:hidden">
            <CardContent className="p-4">
              <img loading="lazy"
                src={resultUrls[0]}
                alt={t("Render facciata")}
                className="max-h-[720px] w-full rounded-lg object-contain"
              />
            </CardContent>
          </Card>

          {renderPlan && (
            <Card className="max-md:hidden">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("Intervento applicato")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{config.tipo_intervento.replace(/_/g, " ")}</Badge>
                  {renderPlan.replacement_manifest.targetedZones.map((item) => (
                    <Badge key={item} variant="outline">{item}</Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Telefono: nuovo render a icona e «Manda al cliente» (l'immagine, non un link). */}
          {isMobile && (
            <div className="flex gap-2">
              <Button variant="outline" className="w-11 shrink-0 px-0" onClick={nuovoRender} aria-label={t("Nuovo render")}>
                <ImagePlus className="h-4 w-4" />
              </Button>
              <MandaRenderMobile resultUrl={resultUrls[0]} nomeFile="render-facciata" className="min-w-0 flex-1" />
            </div>
          )}

          <div className="flex gap-2 max-md:hidden">
            <Button variant="outline" className="flex-1" onClick={shareWhatsApp}>
              <Share2 className="mr-2 h-4 w-4" />
              WhatsApp
            </Button>
            <Button variant="outline" className="flex-1" onClick={downloadResult}>
              <Download className="mr-2 h-4 w-4" />
              {t("Scarica")}
            </Button>
          </div>

          <RenderResultRefinementPanel
            config={config}
            noteValue={config.note_libere ?? ""}
            onNoteChange={(note) => setConfig((current) => ({ ...current, note_libere: note }))}
            onEditChoices={() => setStep(3)}
            onRegenerate={startRender}
            disabled={generating}
            regenerateLabel={t("Genera nuova variante facciata")}
          />

          <Button
            variant="outline"
            className="w-full max-md:hidden"
            onClick={nuovoRender}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            {t("Nuovo render facciata")}
          </Button>
        </div>
      )}
    </div>
  );
}
