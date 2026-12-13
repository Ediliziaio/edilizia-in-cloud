import {ZoneFoto,useRenderHistory} from "@/components/render/ZoneFoto";
import type {RenderBox} from "../../../shared/render-quality/regions";
import { salvaConfigurazioneSessione } from "@/lib/render/salvaConfigurazioneSessione";
import { jsonPayload } from "@/lib/jsonPayload";
import { useState, useRef, useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import {
  Upload, Image as ImageIcon, Loader2, Zap,
  CheckCircle2, Download, Share2, RefreshCw, ImagePlus, Camera,
} from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { ZonaFotoMobile } from "@/components/render/ZonaFotoMobile";
import { MandaRenderMobile } from "@/components/render/MandaRenderMobile";

import { TettoConfigForm, DEFAULT_TETTO_CONFIG } from "@/components/render-tetto/TettoConfigForm";
import { RenderWizardHeader } from "@/components/render/RenderWizardHeader";
import { RenderCreditsWidget } from "@/components/render/RenderCreditsWidget";
import { RenderCreditGate } from "@/components/render/RenderCreditGate";
import { BeforeAfterSlider } from "@/components/render/BeforeAfterSlider";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { RenderResultRefinementPanel } from "@/components/render/RenderResultRefinementPanel";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";
import { preloadImage } from "@/lib/render/preloadImage";
import { downloadRenderImage } from "@/lib/render/downloadRenderImage";
import type { ConfigurazioneTetto } from "@/modules/render-tetto/lib/types";
import {
  getEdgeFunctionAuthHeaders,
  resolveEdgeFunctionErrorMessage,
} from "@/modules/render/lib/edgeFunctionClient";
import { uploadRenderOriginal } from "@/lib/render/renderStorage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// ── Types ────────────────────────────────────────────────────────────────────
type Step = 1 | 2 | 3 | 4;

interface PollState {
  dots: number;
  elapsedSec: number;
  status: string;
}

// ── Polling config ───────────────────────────────────────────────────────────
const POLL_INTERVALS = [3000, 5000, 8000, 12000, 15000];
const MAX_POLL_SEC = 420;

function isIdleTimeoutMessage(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("idle timeout") || normalized.includes("timeout limit") || normalized.includes("150s");
}

const TETTO_TIPS = [
  "L'AI riconosce la geometria del tetto dalla foto e applica la nuova copertura preservando luci e ombre.",
  "Più la foto è nitida e in piano, più il render risulterà realistico.",
  "Puoi rigenerare il render con piccoli ritocchi senza dover ricaricare la foto.",
  "Una volta pronto, potrai scaricarlo o inviarlo direttamente al cliente via WhatsApp.",
];

// ═══════════════════════════════════════════════════════════════════════════════
export default function RenderTettoNew() {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  // ── Step state ────────────────────────────────────────────────────────────
  const [step, setStep] = useState<Step>(1);

  // ── Step 1: Photo ─────────────────────────────────────────────────────────
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [, setPhotoPath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── CRM linking ───────────────────────────────────────────────────────────
  const [contactId, setContactId] = useState<string | null>(null);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);

  // ── Session ───────────────────────────────────────────────────────────────
  const [sessionId, setSessionId] = useState<string | null>(null);

  // ── Step 2: Config ────────────────────────────────────────────────────────
  const [config, setConfig, resetConfig, historyControls] = useRenderHistory<ConfigurazioneTetto & {zone_foto?:RenderBox[]}>(DEFAULT_TETTO_CONFIG);

  // ── Step 3: Processing ────────────────────────────────────────────────────
  const [generating, setGenerating] = useState(false);
  const [pollState, setPollState] = useState<PollState>({ dots: 0, elapsedSec: 0, status: "pending" });
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dotsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollCountRef = useRef(0);
  const elapsedRef = useRef(0);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
      if (dotsIntervalRef.current) clearInterval(dotsIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (photoPreview?.startsWith("blob:")) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  // ── Step 4: Result ────────────────────────────────────────────────────────
  const [resultUrls, setResultUrls] = useState<string[]>([]);

  // ── File handling ─────────────────────────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error(t("File troppo grande (max 20 MB)"));
      return;
    }
    resetConfig(c=>({...c,zone_foto:undefined}));
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setSessionId(null);
    setPhotoPath(null);
  };

  // ── Step 1 -> 2: upload ───────────────────────────────────────────────────
  const goToStep2 = useCallback(async () => {
    if (!photo || !companyId || !user) return;
    setUploading(true);
    try {
      const ext = photo.name.split(".").pop() ?? "jpg";
      const path = `${companyId}/${Date.now()}_tetto_original.${ext}`;
      const { storagePath } = await uploadRenderOriginal({
        bucket: "tetto-originals",
        path,
        file: photo,
      });
      setPhotoPath(storagePath);

      const { data: sess, error: sessErr } = await supabase
        .from("render_tetto_sessions")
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
      setStep(2);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Upload foto fallito"));
    } finally {
      setUploading(false);
    }
  }, [photo, companyId, user, config, contactId, opportunityId, t]);

  // ── Polling helpers ───────────────────────────────────────────────────────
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
        toast.error(t("Timeout: il render sta impiegando troppo tempo. Riprova più tardi."));
        setStep(2);
        return;
      }

      const { data: sess } = await supabase
        .from("render_tetto_sessions")
        .select("status, result_urls, error_message")
        .eq("id", sid)
        .single();

      const s = sess as { status: string; result_urls: string[] | null; error_message?: string | null } | null;

      if (s?.status === "completed" && s.result_urls?.length) {
        stopPolling();
        // Pre-load to avoid CDN propagation race causing empty <img>.
        await preloadImage(s.result_urls[0]);
        setResultUrls(s.result_urls);
        setGenerating(false);
        queryClient.invalidateQueries({ queryKey: ["render-tetto-sessions", companyId] });
        queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
        setStep(4);
        return;
      }

      if (s?.status === "failed") {
        stopPolling();
        setGenerating(false);
        toast.error(s.error_message || t("Render fallito. Riprova."));
        setStep(2);
        return;
      }

      setPollState(prev => ({ ...prev, status: s?.status ?? "processing" }));
      const intervalIdx = Math.min(pollCountRef.current, POLL_INTERVALS.length - 1);
      pollCountRef.current += 1;
      pollRef.current = setTimeout(poll, POLL_INTERVALS[intervalIdx]);
    };

    poll();
  }, [companyId, queryClient, stopPolling, t]);

  // ── Step 2 -> 3: start render ─────────────────────────────────────────────
  const startRender = useCallback(async () => {
    if (!sessionId || !companyId) return;
    if (generating) return;
    setGenerating(true);
    setResultUrls([]);
    setStep(3);
    pollCountRef.current = 0;
    elapsedRef.current = 0;
    setPollState({ dots: 0, elapsedSec: 0, status: "pending" });

    try {
    const salvataggio = await salvaConfigurazioneSessione({
      tabella: "render_tetto_sessions", sessionId, companyId, config: config,
    });
    if (salvataggio.ok === false) {
      setGenerating(false);
      setStep(2);
      toast.error(salvataggio.messaggio);
      return;
    }

    let targetWidth: number | undefined;
    let targetHeight: number | undefined;
    if (photo) {
      try {
        const img = new window.Image();
        img.src = photoPreview ?? "";
        await new Promise<void>(res => { img.onload = () => res(); img.onerror = () => res(); });
        targetWidth = img.naturalWidth || undefined;
        targetHeight = img.naturalHeight || undefined;
      } catch { /* ignore */ }
    }

    startPolling(sessionId);

    const headers = await getEdgeFunctionAuthHeaders();
    const { data: fnData, error: fnErr } = await supabase.functions.invoke("generate-roof-render", {
      body: {
        session_id: sessionId,
        config: jsonPayload(config),
        ...(targetWidth && targetHeight ? { target_width: targetWidth, target_height: targetHeight } : {}),
      },
      headers,
    });

    if (fnErr || fnData?.error) {
      const msg = await resolveEdgeFunctionErrorMessage({
        error: fnErr,
        data: fnData,
        fallback: t("Generazione fallita"),
      });
      if (isIdleTimeoutMessage(msg)) {
        toast.info(t("Render avviato: continuo a controllare lo stato in automatico."));
        return;
      }
      stopPolling();
      setGenerating(false);
      if (msg.includes("insufficient_credits")) {
        toast.error(t("Crediti render insufficienti. Acquista nuovi crediti."));
      } else {
        toast.error(msg);
      }
      setStep(2);
      return;
    }

    if (fnData?.result_url || fnData?.result_urls) {
      const urls: string[] = fnData.result_urls ?? (fnData.result_url ? [fnData.result_url] : []);
      stopPolling();
      if (urls[0]) await preloadImage(urls[0]);
      setResultUrls(urls);
      setGenerating(false);
      queryClient.invalidateQueries({ queryKey: ["render-tetto-sessions", companyId] });
      queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
      setStep(4);
      return;
    }
    } catch (err) {
      stopPolling();
      setGenerating(false);
      setStep(2);
      toast.error(err instanceof Error ? err.message : t("Render fallito"));
    }
  }, [sessionId, companyId, config, photo, photoPreview, queryClient, startPolling, stopPolling, generating, t]);

  // ── Download result ───────────────────────────────────────────────────────
  const downloadResult = useCallback(async () => {
    const url = resultUrls[0];
    if (!url) return;
    try {
      await downloadRenderImage(url, `render_tetto_${Date.now()}.png`);
    } catch {
      toast.error(t("Download fallito. Tieni premuto sull'immagine per salvarla."));
    }
  }, [resultUrls, t]);

  // ── WhatsApp share ────────────────────────────────────────────────────────
  const shareWhatsApp = useCallback(() => {
    const url = resultUrls[0];
    if (!url) return;
    const text = encodeURIComponent(`Ecco come apparirà il tetto con la nuova copertura!\n${url}`);
    window.open(`https://wa.me/?text=${text}`, "_blank");
  }, [resultUrls]);

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════

  const isMobile = useIsMobile();
  const nuovoRender = () => {
    setStep(1);
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoPath(null);
    setSessionId(null);
    setResultUrls([]);
    resetConfig(DEFAULT_TETTO_CONFIG);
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
    <div ref={radiceRef} className="space-y-6 max-w-2xl mx-auto pb-12 scroll-mt-3 max-md:space-y-3">
      <RenderWizardHeader
        onBack={() => {
          if (step === 1 || step === 4) navigate("/azienda/render/tetto");
          else if (step === 2) setStep(1);
          else if (step === 3 && !generating) setStep(2);
        }}
        eyebrow={t("Render copertura tetto fotorealistico")}
        title={t("Stessa casa, stesso tetto, nuova copertura")}
        mobileTitle={t("Render Tetto")}
        description={t("L'AI sostituisce solo la copertura del tetto preservando struttura, prospettiva, luci e contorno della foto originale.")}
        badgeLabel={t("Render AI — Tetti")}
        stepLabels={[t("Foto"), t("Configura"), t("Elaborazione"), t("Risultati")]}
        currentStep={step}
        accent="red"
      />
      {/* Telefono: il saldo non occupa una riga (se finisce, avvisa il RenderCreditGate). */}
      <div className="flex justify-end max-md:hidden">
        <RenderCreditsWidget />
      </div>

      {/* FIX P2.5 + P5.1: banner pre-wizard su saldo crediti */}
      <RenderCreditGate>{null}</RenderCreditGate>

      {/* ══════════════════════════════════════════════════════════════════════
          STEP 1 — Foto
      ══════════════════════════════════════════════════════════════════════ */}
      {step === 1 && (
        <div className="space-y-4 max-md:space-y-3">
          {isMobile && !photoPreview ? (
            <>
              <ZonaFotoMobile
                onScegli={() => fileRef.current?.click()}
                suggerimento={t("Frontale o dall'alto, con tutto il tetto visibile")}
                accento="red"
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />
            </>
          ) : (
          <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
            <CardHeader className="max-md:hidden">
              <CardTitle className="text-base flex items-center gap-2">
                <Upload className="h-4 w-4" />
                {t("Foto del tetto attuale")}
              </CardTitle>
            </CardHeader>
            <CardContent className="max-md:p-0">
              {photoPreview ? (
                <div className="relative rounded-lg overflow-hidden">
                  <img loading="lazy"
                    src={photoPreview}
                    alt={t("Foto caricata")}
                    className="w-full max-h-80 object-cover"
                  />
                  {/* Telefono: una pastiglia leggera sulla foto invece del bottone pieno. */}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="absolute top-3 right-3 gap-1.5 max-md:right-2 max-md:top-2 max-md:h-8 max-md:rounded-full max-md:bg-black/55 max-md:px-3 max-md:text-[13px] max-md:text-white max-md:backdrop-blur-sm max-md:hover:bg-black/65"
                    onClick={() => {
                      setPhoto(null);
                      setPhotoPreview(null);
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5 max-md:hidden" />
                    <Camera className="hidden h-3.5 w-3.5 max-md:block" />
                    {t("Cambia foto")}
                  </Button>
                </div>
              ) : (
                <div
                  className="border-2 border-dashed border-muted-foreground/30 rounded-xl p-12 flex flex-col items-center gap-4 cursor-pointer hover:border-red-500/50 transition-colors"
                  onClick={() => fileRef.current?.click()}
                >
                  <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center">
                    <ImageIcon className="h-8 w-8 text-red-400" />
                  </div>
                  <div className="text-center">
                    <p className="font-semibold">{t("Carica foto del tetto")}</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      {t("JPG, PNG, WEBP - Max 20 MB - Foto frontale o aerea")}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" type="button">
                    {t("Sfoglia file")}
                  </Button>
                </div>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />
            </CardContent>
          </Card>
          )}

          <RenderCrmLinker
            contactId={contactId}
            opportunityId={opportunityId}
            onContactChange={setContactId}
            onOpportunityChange={setOpportunityId}
          />

          {/* Telefono: compare con la foto (prima era un bottone spento). */}
          {(!isMobile || photo) && (
          <Button
            className="w-full bg-red-600 hover:bg-red-700"
            size="lg"
            disabled={!photo || uploading}
            onClick={goToStep2}
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t("Caricamento...")}
              </>
            ) : (
              t("Continua con la configurazione")
            )}
          </Button>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          STEP 2 — Configurazione
      ══════════════════════════════════════════════════════════════════════ */}
      {step === 2 && (
        <div className="space-y-4 max-md:space-y-3">
          {photoPreview && <ZoneFoto moduleId="tetto" key={photoPreview} url={photoPreview} zones={config.zone_foto}
            onChange={zone_foto=>setConfig(c=>({...c,zone_foto}))} history={historyControls} disabled={generating}/>}

          <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
            <CardHeader className="max-md:hidden">
              <CardTitle className="text-base">{t("Configurazione nuova copertura")}</CardTitle>
            </CardHeader>
            <CardContent className="max-md:p-0">
              <TettoConfigForm value={config} onChange={setConfig} />
            </CardContent>
          </Card>

          <Button
            className="w-full bg-red-600 hover:bg-red-700"
            size="lg"
            onClick={startRender}
          >
            <Zap className="h-4 w-4 mr-2" />
            {t("Genera render tetto")}
          </Button>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          STEP 3 — Elaborazione
      ══════════════════════════════════════════════════════════════════════ */}
      {step === 3 && (
        <RenderProcessingCard
          photoPreview={photoPreview}
          elapsedSec={pollState.elapsedSec}
          dots={pollState.dots}
          accent="red"
          tips={TETTO_TIPS.map((tip) => t(tip))}
          subjectLabel={t("L'AI sta elaborando il render del tetto")}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          STEP 4 — Risultato
      ══════════════════════════════════════════════════════════════════════ */}
      {step === 4 && resultUrls.length > 0 && (
        <div className="space-y-4 max-md:space-y-3">
          <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
            <CardContent className="py-4 max-md:p-0">
              {/* Telefono: parla l'immagine. */}
              <div className="flex items-center gap-2 mb-4 max-md:hidden">
                <CheckCircle2 className="h-5 w-5 text-green-600" />
                <span className="font-semibold text-green-700">{t("Render completato!")}</span>
              </div>

              {photoPreview ? (
                <BeforeAfterSlider
                  beforeSrc={photoPreview}
                  afterSrc={resultUrls[0]}
                  beforeLabel={t("Prima")}
                  afterLabel={t("Dopo")}
                />
              ) : (
                <div className="rounded-lg overflow-hidden">
                  <img loading="lazy"
                    src={resultUrls[0]}
                    alt={t("Render tetto")}
                    className="w-full object-cover"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Telefono: nuovo render a icona e «Manda al cliente» (l'immagine, non un link). */}
          {isMobile && (
            <div className="flex gap-2">
              <Button variant="outline" className="w-11 shrink-0 px-0" onClick={nuovoRender} aria-label={t("Nuovo render")}>
                <ImagePlus className="h-4 w-4" />
              </Button>
              <MandaRenderMobile resultUrl={resultUrls[0]} nomeFile="render-tetto" className="min-w-0 flex-1" />
            </div>
          )}

          <div className="flex gap-2 max-md:hidden">
            <Button variant="outline" className="flex-1 gap-2" onClick={downloadResult}>
              <Download className="h-4 w-4" />
              {t("Download")}
            </Button>
            <Button variant="outline" className="flex-1 gap-2" onClick={shareWhatsApp}>
              <Share2 className="h-4 w-4" />
              WhatsApp
            </Button>
          </div>

          <RenderResultRefinementPanel
            config={config}
            noteValue={config.note_libere ?? ""}
            onNoteChange={(note) => setConfig((current) => ({ ...current, note_libere: note }))}
            onEditChoices={() => setStep(2)}
            onRegenerate={startRender}
            disabled={generating}
            regenerateLabel={t("Genera nuova variante tetto")}
          />

          <Button
            className="w-full bg-red-600 hover:bg-red-700 max-md:hidden"
            onClick={nuovoRender}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            {t("Nuovo render tetto")}
          </Button>
        </div>
      )}
    </div>
  );
}
