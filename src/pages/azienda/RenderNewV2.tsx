import { ConfrontoCampioni } from "@/components/render/ConfrontoCampioni";
import { ReferenceThumb } from "@/components/render/ReferenceThumb";
import { QualitaRender } from "@/components/render/QualitaRender";
import { jsonPayload } from "@/lib/jsonPayload";
import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AppWindow,
  CheckCircle2,
  History,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePaymentGateStore } from "@/store/paymentGateStore";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { AzioniRisultato, ConfrontoRender, ErroreRender } from "@/components/render/guscio/EsitoRender";
import { FotoRender, InizioRender } from "@/components/render/guscio/FotoRender";
import { GuscioRender, PiedeScelte, RiepilogoScelte, SezioniScelte, type FaseRender, type RigaRiepilogo, type VoceSezione } from "@/components/render/guscio/GuscioRender";
import { useCreditiRender } from "@/components/render/guscio/useCreditiRender";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { RenderResultRefinementPanel } from "@/components/render/RenderResultRefinementPanel";
import {
  WIZARD_CERNIERE_OPTIONS,
  WIZARD_CASS_MATERIALI,
  WIZARD_HANDLE_TYPES,
  WIZARD_HW_COLORS,
  WIZARD_LEGNO,
  WIZARD_PROFILI,
  WIZARD_NODO_OPTIONS,
  WIZARD_RAL,
  WIZARD_TAPP_OPTIONS,
  WIZARD_TAPP_COLORS,
  WIZARD_TRAVERSO_OPTIONS,
  WIZARD_TIPI,
  RAL_FAMILY_LABELS,
  getColorById,
  getRalsByFamily,
  getTappColorsByFamily,
  profileSupportsAsymmetricNode,
  getReferenceImageUrl,
  mapWizardToConfig,
  profileSupportsHiddenHinges,
  type RalFamily,
  type WizardCerniere,
  type WizardHandleType,
  type WizardHw,
  type WizardNodo,
  type WizardProfilo,
  type WizardState,
  type WizardTapp,
  type WizardTraverso,
  type WizardTipo,
} from "@/modules/render/lib/configMapper";
import {
  getEdgeFunctionAuthHeaders,
  resolveEdgeFunctionErrorMessage,
} from "@/modules/render/lib/edgeFunctionClient";
import {
  createFallbackWindowSceneAnalysis,
  normalizeWindowSceneAnalysis,
} from "@/modules/render/lib/windowSceneAnalysis";
import type { WindowPhotoMeta, WindowRenderConfig, WindowSceneAnalysis } from "@/modules/render/lib/types";
import {
  esitoSessioneRender,
  improntaScelte,
  type PrimaDellaCorrezione,
  type RigaSessioneRender,
} from "@/modules/render/lib/correzioneRender";
import { preloadImage } from "@/lib/render/preloadImage";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";

import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore, testoGrezzoErrore } from "@/lib/messaggioErrore";
// v8.6.23 — Polling come SAFETY NET dietro al canale Realtime.
// La Realtime subscription riceve l'evento UPDATE row push istantaneo dal DB
// (latenza <500ms). Il polling è il paracadute se il websocket cade
// (rete instabile, sleep computer, quota Realtime), con intervalli più lenti
// per ridurre carico DB: ~30s costanti. MAX 300s di safety net.
const POLL_INTERVAL_MS = 30_000;
const MAX_POLL_SEC = 300;

const INITIAL_STATE: WizardState = {
  tipo: "",
  profilo: "",
  manigliaCentrale: false,
  coloreInfisso: "",
  tipoManiglia: "q_moderna",
  coloreHw: "cromo",
  cass: false,
  cassMat: "stesso_colore",
  cassCol: "",
  tapp: "no",
  tappCol: "stesso",
  // v8.x — nuovi controlli wizard
  traverso: "auto",
  cerniere: "visibili",
  nodo: "simmetrico",
};

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;

// F3 (audit 16/07) — Snapshot minimale per riprendere il wizard dopo F5.
// La foto NON è serializzabile ma è già sul bucket (photoPath) e l'analisi
// è già in render_sessions.foto_analisi: al resume ricostruiamo da lì.
const RESUME_KEY = "render-wizard-v2-resume";
const RESUME_TTL_MS = 2 * 60 * 60 * 1000; // 2 ore
interface ResumeSnapshot {
  ts: number;
  sessionId: string;
  photoPath: string;
  step: Step;
  state: WizardState;
  notes: string;
  selectedOpeningIds: string[];
  photoMeta: WindowPhotoMeta | null;
  contactId: string | null;
  opportunityId: string | null;
  /** Le scelte non sono più quelle del render già fatto. */
  scelteCambiate?: boolean;
}

export default function RenderNewV2() {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  // Embed mode: usato dal Dialog del wizard preventivo Serramenti per
  // mostrare il builder in iframe senza CompanyLayout (navbar/sidebar).
  // Attivato via `?embed=1` nella URL. Side-effect:
  //   - Postmessage al parent quando il render e' completed -> il parent
  //     puo' chiudere il dialog e auto-importare nel BOM.
  //   - Nascosti i bottoni di navigazione cross-pagina.
  const isEmbed = typeof window !== "undefined"
    && new URLSearchParams(window.location.search).get("embed") === "1";

  const [step, setStep] = useState<Step>(1);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoMeta, setPhotoMeta] = useState<WindowPhotoMeta | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  // v8.5.7 — Rimossa persistenza wizard state in sessionStorage (era v8.4).
  // Causava bug UX: quando l'utente apriva il render, vedeva pre-selezionate
  // le scelte del render PRECEDENTE (colore/aperture/maniglia ecc).
  // Trade-off accettato: F5 dentro al wizard perde le scelte (e perderebbe
  // comunque la foto File non serializzabile). Ogni nuovo render parte pulito.
  // Per ripristinare la persistenza in futuro serve un meccanismo di TTL +
  // distinzione "rientro dopo F5" vs "nuovo render".
  const [state, setState] = useState<WizardState>(INITIAL_STATE);
  const [notes, setNotes] = useState("");

  const [sceneAnalysis, setSceneAnalysis] = useState<WindowSceneAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [selectedOpeningIds, setSelectedOpeningIds] = useState<string[]>([]);

  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [originalSignedUrl, setOriginalSignedUrl] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  // Le scelte con cui è stato fatto il render mostrato (null = non ancora fatto).
  const [scelteDelRender, setScelteDelRender] = useState<string | null>(null);

  const [contactId, setContactId] = useState<string | null>(null);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);
  // F3 (audit 16/07) — Stage REALE dal server (render_sessions.meta.stage via
  // Realtime) mostrato nella ProcessingCard al posto della % simulata.
  const [serverStage, setServerStage] = useState<string | null>(null);
  // F3 — Sessione ripristinabile dopo F5 (v. persistenza sotto): salviamo lo
  // snapshot in sessionStorage e la ripresa avviene SOLO su azione esplicita
  // dell'utente (banner), mai in automatico — era il bug della v8.4 che
  // pre-selezionava le scelte del render precedente.
  const [resumable, setResumable] = useState<ResumeSnapshot | null>(null);

  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedRef = useRef(0);
  const crmPersistedRef = useRef(false);
  // Guard SINCRONO anti doppio-submit (vedi startRender): `generating` è stato
  // React asincrono, startingRef chiude la finestra di race tra due click.
  const startingRef = useRef(false);
  // Durante una correzione: com'era la sessione prima. Il render precedente
  // resta nella riga, e senza questo confronto verrebbe preso per il nuovo.
  const primaDellaCorrezioneRef = useRef<PrimaDellaCorrezione | null>(null);
  // v8.6.23 — Realtime channel: notifica istantanea su UPDATE render_sessions
  // invece di polling 3-15s. Il channel è opaco al type checker quindi
  // usiamo Awaited<ReturnType<...>> non disponibile facilmente → ref unknown.
  const realtimeChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  // v8.6.33 — companyId in ref per evitare stale closure nel callback Realtime.
  // Se l'utente cambia azienda durante un render attivo, queryClient.invalidateQueries
  // deve usare il companyId CORRENTE, non quello catturato al momento della subscribe.
  const companyIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    companyIdRef.current = companyId;
  }, [companyId]);

  // v8.5.7 — Rimossa persistenza in sessionStorage (causava pre-selezione
  // delle scelte del render precedente al nuovo ingresso wizard).
  // Auto-cleanup al mount per gli utenti che hanno ancora sessionStorage
  // residuo dalle versioni v8.4-v8.5.6.
  useEffect(() => {
    try {
      sessionStorage.removeItem("render-wizard-state");
    } catch {
      // Safari private mode / no storage → ignore
    }
  }, []);

  // Removed v8.3.8: l'effect che forzava cerniere=visibili su profili
  // non-compatibili contraddiceva la scelta utente. Le cerniere a scomparsa
  // sono ora liberamente selezionabili (premium architectural upsell) e
  // l'UI mostra un caveat informativo invece di sovrascrivere lo state.

  // v8.6.20 — Cleanup objectURL quando photoPreview cambia.
  // I timer NON vanno chiusi qui (era un bug: se photoPreview cambia per
  // qualunque motivo durante un render, il contatore elapsedSec si
  // congelava e il bar appariva bloccato per minuti).
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  // Cleanup timer SOLO su unmount finale del componente.
  useEffect(() => {
    return () => {
      if (pollRef.current) {
        clearTimeout(pollRef.current);
        pollRef.current = null;
      }
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
      // v8.6.23 — Cleanup Realtime channel su unmount
      if (realtimeChannelRef.current) {
        try {
          void supabase.removeChannel(realtimeChannelRef.current);
        } catch {
          // ignore
        }
        realtimeChannelRef.current = null;
      }
    };
  }, []);

  const renderPreview = useMemo<WindowRenderConfig | null>(() => {
    if (!sceneAnalysis || !state.tipo || !state.profilo || !state.coloreInfisso) return null;
    try {
      return mapWizardToConfig(state, notes, {
        sceneAnalysis,
        selectedOpeningIds,
        photoMeta,
      });
    } catch {
      return null;
    }
  }, [sceneAnalysis, selectedOpeningIds, state, notes, photoMeta]);

  const scelteCambiate = useMemo(
    () => scelteDelRender !== null && scelteDelRender !== improntaScelte(state, selectedOpeningIds, sceneAnalysis),
    [scelteDelRender, state, selectedOpeningIds, sceneAnalysis],
  );

  /** Foto nuova (già letta e alleggerita da `FotoRender`): sessione, lettura e risultato di prima non valgono più. */
  const nuovaFoto = (file: File, meta: WindowPhotoMeta) => {
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoMeta(meta);
    setPhotoPath(null);
    setOriginalSignedUrl(null);
    setSessionId(null);
    setSceneAnalysis(null);
    setSelectedOpeningIds([]);
    setAnalysisError(null);
    setResultUrl(null);
    setScelteDelRender(null);
    setGenerateError(null);
    setResumable(null);
  };

  const startWindowAnalysis = useCallback(async (path: string, sid: string) => {
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const { data: signed } = await supabase.storage
        .from("render-originals")
        .createSignedUrl(path, 300);

      if (!signed?.signedUrl) {
        throw new Error(t("Signed URL non disponibile per l'analisi."));
      }

      const headers = await getEdgeFunctionAuthHeaders();
      const { data, error } = await supabase.functions.invoke("analyze-window-photo", {
        body: { image_url: signed.signedUrl, session_id: sid },
        headers,
      });

      if (error || data?.error) {
        throw new Error(
          await resolveEdgeFunctionErrorMessage({
            error,
            data,
            fallback: t("Analisi ambiente non disponibile."),
          }),
        );
      }

      const normalized = normalizeWindowSceneAnalysis(data?.foto_analisi ?? data, photoMeta);
      setSceneAnalysis(normalized);
      setSelectedOpeningIds(normalized.openings.map((opening) => opening.id));
    } catch (err) {
      const fallback = createFallbackWindowSceneAnalysis(photoMeta);
      setSceneAnalysis(fallback);
      setSelectedOpeningIds(fallback.openings.map((opening) => opening.id));
      setAnalysisError(messaggioErrore(err));
    } finally {
      setAnalysisLoading(false);
    }
  }, [photoMeta, t]);

  // v8.6.31 — Override manuale cassonettoStyle: l'utente può correggere
  // l'analyzer se ha mis-classificato (es. ha detto "internal_monoblocco"
  // ma c'è una scatola esterna). Aggiorna sceneAnalysis locale + persist
  // in render_sessions.foto_analisi.
  const overrideOpeningCassonettoStyle = useCallback(async (
    openingId: string,
    newStyle: "external_box" | "internal_monoblocco" | "absent",
  ) => {
    if (!sceneAnalysis || !sessionId) return;
    // Snapshot per rollback se save fallisce
    const previousAnalysis = sceneAnalysis;
    const nextAnalysis: WindowSceneAnalysis = {
      ...sceneAnalysis,
      openings: sceneAnalysis.openings.map((o) =>
        o.id === openingId
          ? {
              ...o,
              cassonettoStyle: newStyle,
              hasCassonetto: newStyle !== "absent",
              // Quando "absent" forziamo anche hasRollerShutter false coerentemente
              hasRollerShutter: newStyle === "absent" ? false : o.hasRollerShutter,
            }
          : o,
      ),
    };
    // v8.6.33 — UI optimistic update + rollback su errore + toast utente.
    setSceneAnalysis(nextAnalysis);
    try {
      const { error } = await supabase
        .from("render_sessions")
        .update({ foto_analisi: jsonPayload(nextAnalysis) })
        .eq("id", sessionId);
      if (error) throw error;
      // success: nessun toast (override è azione minore, non vogliamo spam)
    } catch (err) {
      // Rollback UI + toast utente con messaggio chiaro in italiano.
      setSceneAnalysis(previousAnalysis);
      console.warn("Override cassonettoStyle persist failed:", err);
      toast.error(t("Modifica non salvata. Controlla la connessione e riprova."));
    }
  }, [sceneAnalysis, sessionId, t]);

  const uploadAndCreateSession = useCallback(async (): Promise<{ sid: string; path: string } | null> => {
    if (!user) {
      toast.error(t("Devi essere autenticato per creare un render."));
      return null;
    }
    if (!companyId) {
      toast.error(t("Azienda non identificata. Ricarica la pagina o riprova."));
      return null;
    }
    if (!photo) {
      toast.error(t("Carica una foto prima di procedere."));
      return null;
    }
    if (sessionId && photoPath) {
      return { sid: sessionId, path: photoPath };
    }

    setUploading(true);
    try {
      const ext = photo.name.split(".").pop() ?? "jpg";
      const path = `${companyId}/${Date.now()}_original.${ext}`;

      const { error: upErr } = await supabase.storage
        .from("render-originals")
        .upload(path, photo, { contentType: photo.type, upsert: true });

      if (upErr) {
        const message = upErr.message ?? "";
        if (/row-level security|permission|policy/i.test(message)) {
          throw new Error(t("Permessi insufficienti per caricare la foto. Verifica l'azienda attiva."));
        }
        if (/not found|bucket/i.test(message)) {
          throw new Error(t("Bucket 'render-originals' non disponibile. Contatta l'assistenza."));
        }
        throw new Error(t("Upload foto fallito: {errore}", { errore: message || t("errore sconosciuto") }));
      }

      const { data: sess, error: sessErr } = await supabase
        .from("render_sessions")
        .insert({
          company_id: companyId,
          created_by: user.id,
          status: "pending",
          original_photo_url: path,
          config: {},
        })
        .select("id")
        .single();

      if (sessErr || !sess) {
        throw new Error(sessErr?.message ?? t("Creazione sessione render fallita."));
      }

      setPhotoPath(path);
      setSessionId(sess.id);
      return { sid: sess.id, path };
    } catch (err) {
      toast.error(messaggioErrore(err));
      return null;
    } finally {
      setUploading(false);
    }
  }, [companyId, photo, photoPath, sessionId, user, t]);

  // v8.5.5 — stopPoll ferma SOLO il timeout di polling. Il contatore tick
  // (elapsedSec) deve continuare a girare durante il polling: era questo
  // il bug "2% bloccato" — startPolling chiamava stopPolling che fermava
  // anche il tick → contatore congelato anche se il render era in corso.
  const stopPoll = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  // stopTick ferma il contatore elapsedSec. Da chiamare quando il render
  // arriva a stato terminale (completed/failed) o reset esplicito.
  const stopTick = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  // v8.6.23 — Stop completo: timer + tick + realtime channel.
  const stopPolling = useCallback(() => {
    stopPoll();
    stopTick();
    if (realtimeChannelRef.current) {
      try {
        void supabase.removeChannel(realtimeChannelRef.current);
      } catch {
        // ignore
      }
      realtimeChannelRef.current = null;
    }
  }, [stopPoll, stopTick]);

  // v8.6.23 — Process unified delle righe render_sessions: gestisce
  // completed/failed/processing/dead-session in un punto solo.
  // Chiamata sia dal polling fallback che dalla Realtime subscription.
  // Ritorna true se ha raggiunto stato terminale (caller deve fermarsi).
  const handleSessionRow = useCallback(async (
    sid: string,
    sess: RigaSessioneRender | null,
  ): Promise<boolean> => {
    // F3 (audit 16/07) — Stage reale dal server (meta.stage) → ProcessingCard.
    const stage = sess?.meta && typeof sess.meta === "object" && "stage" in sess.meta ? sess.meta.stage : null;
    if (typeof stage === "string" && stage) setServerStage(stage);

    const esito = esitoSessioneRender(sess, primaDellaCorrezioneRef.current, Date.now());

    if (esito.stato === "pronto") {
      stopPolling();
      await preloadImage(esito.url);
      setResultUrl(esito.url);
      setGenerating(false);
      // v8.6.33 — usa companyIdRef per evitare stale closure se l'utente
      // cambia azienda mid-render. Il callback Realtime invalida la
      // company CORRENTE, non quella catturata al subscribe.
      const currentCompanyId = companyIdRef.current;
      queryClient.invalidateQueries({ queryKey: ["render-sessions", currentCompanyId] });
      queryClient.invalidateQueries({ queryKey: ["render-gallery", currentCompanyId] });
      if (isEmbed && typeof window !== "undefined" && window.parent !== window) {
        try {
          window.parent.postMessage(
            { type: "sr-render-completed", sessionId: sid },
            window.location.origin,
          );
        } catch {
          // ignore
        }
      }
      return true;
    }

    // Dead session detection (immutato da v8.6.20).
    if (esito.stato === "interrotto") {
      stopPolling();
      setGenerating(false);
      setGenerateError(
        t("Render interrotto sul server dopo {secondi}s (timeout 150s edge function Supabase). Riprova: di solito al secondo tentativo va a buon fine.", { secondi: esito.secondi }),
      );
      return true;
    }

    if (esito.stato === "fallito") {
      const errorMessage = esito.errore || t("Render fallito");
      stopPolling();
      setGenerating(false);
      setGenerateError(errorMessage);
      if (isEmbed && typeof window !== "undefined" && window.parent !== window) {
        try {
          window.parent.postMessage(
            { type: "sr-render-failed", sessionId: sid, error: errorMessage },
            window.location.origin,
          );
        } catch {
          // ignore
        }
      }
      return true;
    }

    return false;
    // v8.6.33 — companyId rimosso dalle deps: ora letto da companyIdRef.current
    // per evitare stale closure su Realtime callback (multi-tenant fix).
  }, [queryClient, stopPolling, isEmbed, t]);

  const startPolling = useCallback((sid: string) => {
    // Cancella solo eventuali poll timeout pendenti.
    stopPoll();

    // v8.6.23 — Realtime subscription: il DB ci spinge l'UPDATE
    // direttamente, latenza <500ms invece dei 0-15s del polling.
    // Cleanup di un eventuale channel precedente prima di sottoscrivere.
    if (realtimeChannelRef.current) {
      try {
        void supabase.removeChannel(realtimeChannelRef.current);
      } catch {
        // ignore
      }
      realtimeChannelRef.current = null;
    }
    const channel = supabase
      .channel(`render-session-${sid}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "render_sessions",
          filter: `id=eq.${sid}`,
        },
        (payload) => {
          void handleSessionRow(sid, payload.new as RigaSessioneRender);
        },
      )
      .subscribe();
    realtimeChannelRef.current = channel;

    // v8.6.23 — Polling come SAFETY NET dietro al Realtime.
    // Intervallo lento (30s costanti) — il Realtime è il path primario.
    // Il polling cattura: (a) la prima query immediata in caso il render
    // sia già completato prima del subscribe; (b) WebSocket caduto;
    // (c) dead-session detection con processing_started_at vecchio.
    const poll = async () => {
      if (elapsedRef.current >= MAX_POLL_SEC) {
        stopPolling();
        setGenerating(false);
        setGenerateError(t("Timeout: il render sta impiegando troppo tempo."));
        return;
      }

      const { data: sess, error: pollError } = await supabase
        .from("render_sessions")
        .select("status, result_urls, error_message, processing_started_at, processing_completed_at, meta")
        .eq("id", sid)
        .single();

      if (pollError) {
        // Non killare la sessione su singolo errore di rete: lascia che il
        // Realtime continui. Riprova al prossimo intervallo.
        pollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
        return;
      }

      const terminal = await handleSessionRow(sid, sess);
      if (terminal) return;

      pollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
    };

    // Primo tick subito (~50ms): cattura il caso in cui il render è già
    // completed (es. retry di una sessione che era stata completata
    // qualche secondo prima del subscribe).
    pollRef.current = setTimeout(poll, 50);
  }, [stopPoll, stopPolling, handleSessionRow, t]);

  // F4 (audit 16/07) — opts.refine: correzione MIRATA del risultato precedente
  // (image-to-image sul render, non rigenerazione da zero). La prima entro
  // 10 minuti è inclusa — la logica free vive nell'edge, che la riconosce dal
  // render ancora presente nella sessione: qui si salva solo la configurazione.
  const startRender = useCallback(async (opts?: { refine?: boolean }) => {
    // v8.6.34 — Guard SINCRONO anti doppio-submit. `generating` è stato React
    // (async): due click ravvicinati nello stesso frame lo leggono entrambi
    // false → partono due generazioni → DOPPIO addebito credito (la edge claim-a
    // il lock in-flight solo DOPO la deduzione). startingRef è sincrono e chiude
    // la finestra a monte; si resetta nel finally.
    if (!sessionId || !companyId || generating || startingRef.current) return;
    startingRef.current = true;
    const correzione = opts?.refine === true && !!resultUrl;

    try {
    let config: WindowRenderConfig;
    try {
      config = mapWizardToConfig(state, notes, {
        sceneAnalysis,
        selectedOpeningIds,
        photoMeta,
      });
    } catch (err) {
      toast.error(messaggioErrore(err));
      return;
    }

    // v8.6.33 — Atomic stop: pulizia COMPLETA (poll + tick + realtime) prima
    // di avviare un nuovo ciclo. Previene race condition se l'utente clicca
    // due volte rapidamente o tenta un retry mentre un ciclo precedente è
    // ancora attivo (tickRef vivo da una sessione precedente).
    stopPolling();

    setGenerating(true);
    setGenerateError(null);
    if (!correzione) setResultUrl(null);
    setServerStage(null);
    elapsedRef.current = 0;
    setElapsedSec(0);

    const salvata = correzione
      ? await supabase
          .from("render_sessions")
          .update({ config: jsonPayload(config) })
          .eq("id", sessionId)
          .select("processing_started_at, processing_completed_at")
          .single()
      : await supabase
          .from("render_sessions")
          .update({
            config: jsonPayload(config),
            status: "pending",
            result_urls: null,
            error_message: null,
          })
          .eq("id", sessionId);

    if (salvata.error) {
      setGenerating(false);
      setGenerateError(t("Salvataggio configurazione fallito. Riprova tra qualche secondo."));
      toast.error(t("Salvataggio configurazione render fallito: {message}", { message: String(salvata.error.message ?? "") }));
      return;
    }
    primaDellaCorrezioneRef.current = correzione ? salvata.data : null;
    if (!correzione) setScelteDelRender(improntaScelte(state, selectedOpeningIds, sceneAnalysis));

    // v8.6.33 — Defensive: se per qualche ragione tickRef è ancora vivo
    // (es. un retry più rapido del cleanup), fermarlo prima di creare il nuovo.
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    tickRef.current = setInterval(() => {
      elapsedRef.current += 1;
      setElapsedSec(elapsedRef.current);
    }, 1000);

    try {
      const headers = await getEdgeFunctionAuthHeaders();
      const { data, error } = await supabase.functions.invoke("generate-render", {
        body: {
          session_id: sessionId,
          qualita_render: state.qualita_render,
          config,
          target_width: photoMeta?.width,
          target_height: photoMeta?.height,
          refine: correzione,
        },
        headers,
      });

      // v8.6.23 — In-flight guard: se la edge function risponde 409
      // already_in_flight, significa che esiste già un background work
      // attivo sulla stessa session (es. doppio click utente). Non è un
      // errore: agganciamoci alla sessione esistente via Realtime/polling
      // invece di mostrare errore.
      if (data?.error === "already_in_flight") {
        startPolling(sessionId);
        return;
      }

      // 402 = gate "carta obbligatoria": apri il dialog "Aggiungi carta" invece
      // di un errore rosso (invoke diretto → non passa dal MutationCache globale).
      if ((error as { context?: { status?: number } } | null)?.context?.status === 402) {
        stopPolling();
        setGenerating(false);
        usePaymentGateStore.getState().show();
        return;
      }
      if (error || data?.error) {
        throw new Error(
          await resolveEdgeFunctionErrorMessage({
            error,
            data,
            fallback: t("Generazione render non riuscita."),
          }),
        );
      }

      // v8.5 — Backward compatible response handling:
      //   data.result_url       → vecchio path sincrono (legacy edge function)
      //   data.status="processing" → nuovo 202 background: parti col polling
      //   nessuno dei due       → fallback prudenziale al polling
      if (data?.result_url) {
        stopPolling();
        await preloadImage(data.result_url as string);
        setResultUrl(data.result_url as string);
        setGenerating(false);
        queryClient.invalidateQueries({ queryKey: ["render-sessions", companyId] });
        queryClient.invalidateQueries({ queryKey: ["render-gallery", companyId] });
        return;
      }

      // 202 Accepted o response senza result: il render gira in background,
      // affidiamoci al polling su render_sessions.
      startPolling(sessionId);
    } catch (err) {
      // v8.4.2 — Fallback resiliente: se l'invoke timeoutta (es. il render
      // sta legittimamente impiegando >240s con QA retry) la edge function
      // probabilmente continua in background. Attiviamo comunque il polling
      // su render_sessions: se la function completa, il polling raccoglie
      // il risultato. Se davvero ha fallito, il polling vedrà status="failed"
      // o timeoutterà a sua volta (MAX_POLL_SEC = 180s).
      const message = testoGrezzoErrore(err);
      const isTimeoutLike = /timeout|aborted|Failed to send a request/i.test(message);
      if (isTimeoutLike && sessionId) {
        console.warn("[render] invoke timed out, falling back to polling");
        startPolling(sessionId);
        // Mostra un messaggio non-bloccante invece di error rosso
        toast.message(t("Il render sta impiegando più tempo del previsto. Attendi..."));
        return;
      }
      stopPolling();
      setGenerating(false);
      setGenerateError(message);
      toast.error(message);
    }
    } finally {
      startingRef.current = false;
    }
  }, [companyId, generating, notes, photoMeta, queryClient, resultUrl, sceneAnalysis, selectedOpeningIds, sessionId, startPolling, stopPolling, state, t]);

  useEffect(() => {
    if (!photoPath || originalSignedUrl) return;
    void (async () => {
      const { data: signed } = await supabase.storage
        .from("render-originals")
        .createSignedUrl(photoPath, 3600);
      if (signed?.signedUrl) setOriginalSignedUrl(signed.signedUrl);
    })();
  }, [originalSignedUrl, photoPath]);

  // F3 (audit 16/07) — PERSISTENZA wizard. Salviamo lo snapshot solo DOPO
  // l'upload (sessionId+photoPath esistono: la foto è già sul bucket).
  // La ripresa è SOLO esplicita via banner — mai automatica (il bug v8.4
  // era proprio l'auto-restore che pre-selezionava le scelte precedenti).
  useEffect(() => {
    if (!sessionId || !photoPath) return;
    try {
      const snap: ResumeSnapshot = {
        ts: Date.now(),
        sessionId,
        photoPath,
        step,
        state,
        notes,
        selectedOpeningIds,
        photoMeta,
        contactId,
        opportunityId,
        scelteCambiate,
      };
      sessionStorage.setItem(RESUME_KEY, JSON.stringify(snap));
    } catch {
      // storage non disponibile (Safari private) → nessuna persistenza
    }
  }, [sessionId, photoPath, step, state, notes, selectedOpeningIds, photoMeta, contactId, opportunityId, scelteCambiate]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(RESUME_KEY);
      if (!raw) return;
      const snap = JSON.parse(raw) as ResumeSnapshot;
      if (!snap?.sessionId || !snap?.photoPath || Date.now() - (snap.ts ?? 0) > RESUME_TTL_MS) {
        sessionStorage.removeItem(RESUME_KEY);
        return;
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Ripristino esplicito di uno snapshot esterno del browser.
      setResumable(snap);
    } catch {
      // snapshot corrotto → ignora
    }
  }, []);

  const resumeSession = useCallback(async () => {
    const snap = resumable;
    if (!snap) return;
    setResumable(null);
    setSessionId(snap.sessionId);
    setPhotoPath(snap.photoPath);
    setState(snap.state ?? INITIAL_STATE);
    setNotes(snap.notes ?? "");
    setSelectedOpeningIds(snap.selectedOpeningIds ?? []);
    setPhotoMeta(snap.photoMeta ?? null);
    setContactId(snap.contactId ?? null);
    setOpportunityId(snap.opportunityId ?? null);

    // Analisi + stato reale della sessione dal DB (fonte di verità).
    const { data: row } = await supabase
      .from("render_sessions")
      .select("status, foto_analisi, result_urls, processing_started_at, processing_completed_at")
      .eq("id", snap.sessionId)
      .maybeSingle();

    let analisi: WindowSceneAnalysis | null = null;
    let aperture = snap.selectedOpeningIds ?? [];
    if (row?.foto_analisi) {
      try {
        analisi = normalizeWindowSceneAnalysis(row.foto_analisi, snap.photoMeta ?? null);
        setSceneAnalysis(analisi);
        if (!aperture.length) {
          aperture = analisi.openings.map((o) => o.id);
          setSelectedOpeningIds(aperture);
        }
      } catch {
        // analisi non ricostruibile → lo step 2 permette il retry
      }
    }

    setStep(((snap.step ?? 2) as Step));

    // Un risultato nella riga c'è anche mentre si corregge o dopo una correzione
    // non riuscita: è il render di prima, e si continua a vedere.
    const giaFatto = Array.isArray(row?.result_urls) ? row.result_urls[0] ?? null : null;
    if (giaFatto) {
      setResultUrl(giaFatto);
      setScelteDelRender(snap.scelteCambiate ? "" : improntaScelte(snap.state ?? INITIAL_STATE, aperture, analisi));
    }

    // Render ancora in corso al momento del refresh → riaggancia il tracking
    // (il render prosegue lato server anche a pagina chiusa).
    if (row?.status === "processing") {
      setStep(7);
      setGenerating(true);
      const startedMs = row.processing_started_at
        ? new Date(row.processing_started_at as string).getTime()
        : Date.now();
      elapsedRef.current = Math.max(0, Math.round((Date.now() - startedMs) / 1000));
      setElapsedSec(elapsedRef.current);
      if (tickRef.current) clearInterval(tickRef.current);
      tickRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSec(elapsedRef.current);
      }, 1000);
      primaDellaCorrezioneRef.current = giaFatto
        ? { processing_started_at: null, processing_completed_at: row.processing_completed_at }
        : null;
      startPolling(snap.sessionId);
    } else if (giaFatto) {
      setStep(7);
    }
    toast.success(t("Sessione ripresa da dove l'avevi lasciata."));
  }, [resumable, startPolling, t]);

  const discardResume = useCallback(() => {
    setResumable(null);
    try {
      sessionStorage.removeItem(RESUME_KEY);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    if (!contactId && !opportunityId && !crmPersistedRef.current) return;
    crmPersistedRef.current = true;
    void supabase
      .from("render_sessions")
      .update({ contact_id: contactId, opportunity_id: opportunityId })
      .eq("id", sessionId);
  }, [contactId, opportunityId, sessionId]);

  // A crediti finiti ci si ferma prima della foto: compilare tutto e scoprirlo in fondo è peggio.
  const { esauriti } = useCreditiRender();
  const vaiAlleScelte = async () => {
    if (sessionId) { setStep(2); return; }
    if (esauriti) {
      toast.error(t("Crediti render esauriti. Ricarica il pacchetto per continuare."), {
        action: {
          label: t("Ricarica"),
          onClick: () => navigate("/azienda/impostazioni/abbonamento?tab=portafoglio"),
        },
      });
      return;
    }
    const created = await uploadAndCreateSession();
    if (!created) return;
    setStep(2);
    void startWindowAnalysis(created.path, created.sid);
  };

  const reset = useCallback(() => {
    stopPolling();
    crmPersistedRef.current = false;

    setStep(1);
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoMeta(null);
    setPhotoPath(null);
    setSessionId(null);
    setState(INITIAL_STATE);
    setNotes("");
    // v8.5.7 — Cleanup sessionStorage residuo da v8.4 (per utenti che
    // hanno ancora dati persistiti dalla vecchia versione). Idempotente.
    try {
      sessionStorage.removeItem("render-wizard-state");
      sessionStorage.removeItem(RESUME_KEY); // F3 — nuovo render = snapshot via
    } catch {
      // sessionStorage non disponibile, ignora
    }
    setResumable(null);
    setServerStage(null);
    setSceneAnalysis(null);
    setSelectedOpeningIds([]);
    setAnalysisLoading(false);
    setAnalysisError(null);
    setResultUrl(null);
    setScelteDelRender(null);
    setOriginalSignedUrl(null);
    setGenerateError(null);
    setGenerating(false);
    setElapsedSec(0);
    setContactId(null);
    setOpportunityId(null);
  }, [stopPolling]);

  // Al passo 7 c'è il riepilogo finché non si genera, poi il render. Con un render già fatto il riepilogo si riapre a richiesta.
  const [riepilogo, setRiepilogo] = useState(false);
  const fase: FaseRender = step === 1 ? "foto" : step === 7 && (generating || (!riepilogo && (resultUrl || generateError))) ? "render" : "scelte";
  const vaiSezione = (id: string) => {
    setStep(Number(id) as Step);
    setRiepilogo(id === "7");
    // Chi torna alle scelte dopo una correzione non riuscita ritrova il render, non il vecchio errore.
    if (resultUrl) setGenerateError(null);
  };
  const vaiFase = (f: FaseRender) => {
    if (f === "foto") setStep(1);
    else if (f === "render") { setStep(7); setRiepilogo(false); }
    else vaiSezione(step === 7 ? "7" : "2");
  };
  // Con un render già fatto si corregge quello; se però sono cambiate le scelte la
  // correzione (che segue solo la nota) le ignorerebbe: si genera un render nuovo.
  const genera = (refine: boolean) => { setStep(7); setRiepilogo(false); void startRender({ refine }); };
  const rigenera = () => genera(!!resultUrl && !scelteCambiate);

  const originale = photoPreview ?? originalSignedUrl;
  const sezioni: VoceSezione[] = [
    { id: "2", nome: "Lettura" },
    { id: "3", nome: "Aperture", bloccata: !sceneAnalysis, modificata: selectedOpeningIds.length > 0 },
    { id: "4", nome: "Infisso", modificata: !!(state.tipo && state.profilo) },
    { id: "5", nome: "Finiture", modificata: !!state.coloreInfisso },
    { id: "6", nome: "Accessori", modificata: state.cass || state.tapp !== "no" },
    { id: "7", nome: "Riepilogo" },
  ];
  const prossima = sezioni.slice(sezioni.findIndex((v) => v.id === String(step)) + 1).find((v) => !v.bloccata);
  const motivo = analysisLoading ? t("Aspetta che finisca la lettura della foto.")
    : !sceneAnalysis ? t("Manca la lettura della foto: riprovala nella prima sezione.")
      : !selectedOpeningIds.length ? t("Scegli almeno un'apertura da cambiare.")
        : !state.tipo || !state.profilo ? t("Scegli tipologia e profilo del nuovo infisso.")
          : !state.coloreInfisso ? t("Scegli il colore del telaio.")
            : !renderPreview ? t("Completa le scelte prima di generare.") : null;
  const contatto = { contactId, opportunityId, onContactChange: setContactId, onOpportunityChange: setOpportunityId };
  const raggiungibili: FaseRender[] = generating ? [] : ["foto", ...(sessionId ? ["scelte" as const] : []), ...(resultUrl || generateError ? ["render" as const] : [])];

  return (
    <GuscioRender
      titolo={t("Render Infissi")}
      icona={AppWindow}
      fase={fase}
      raggiungibili={raggiungibili}
      onFase={vaiFase}
      galleria="/azienda/render/infissi/gallery"
      compatto={isEmbed}
      foto={fase === "render" && resultUrl ? (
        <div className="space-y-2">
          <ConfrontoRender prima={originalSignedUrl ?? photoPreview} dopo={resultUrl} />
          {generating && <p className="text-sm text-muted-foreground">{t("Il render di prima resta qui finché non arriva quello corretto.")}</p>}
        </div>
      ) : (
        <FotoRender
          anteprima={originale}
          meta={photoMeta}
          titolo={t("Foto degli infissi")}
          suggerimento={t("Frontale, con tutta la finestra e un po' di parete intorno")}
          onFoto={nuovaFoto}
          disabled={uploading || fase !== "foto"}
        />
      )}
    >
      {fase === "foto" && (
        <>
          {resumable && !photo && (
            <RipresaRender
              photoPath={resumable.photoPath}
              onRiprendi={() => void resumeSession()}
              onRicomincia={discardResume}
            />
          )}
          <InizioRender
            titolo={t("Stessa casa, stessa foto, nuovi infissi")}
            consigli={[
              t("Frontale, con tutta la finestra e un po' di parete intorno"),
              t("Di giorno, con le tende aperte"),
              t("Muri, arredi e luce restano quelli della foto"),
            ]}
            pronto={!!originale}
            inCorso={uploading}
            onAvanti={() => void vaiAlleScelte()}
          />
        </>
      )}

      {fase === "scelte" && (
        <>
          <SezioniScelte voci={sezioni} scelta={String(step)} onCambia={vaiSezione} />
          {step === 2 && (
            <StepAnalysis
              analysis={sceneAnalysis}
              loading={analysisLoading}
              error={analysisError}
              onRetry={() => {
                if (photoPath && sessionId) void startWindowAnalysis(photoPath, sessionId);
              }}
              transomChoice={state.traverso}
              onTransomChange={(v) => setState((current) => ({ ...current, traverso: v }))}
              onCassonettoStyleChange={overrideOpeningCassonettoStyle}
            />
          )}
          {step === 3 && sceneAnalysis && (
            <StepTargeting analysis={sceneAnalysis} selectedOpeningIds={selectedOpeningIds} onChange={setSelectedOpeningIds} />
          )}
          {step === 4 && <StepInfisso state={state} setState={setState} />}
          {step === 5 && <StepFiniture state={state} setState={setState} />}
          {step === 6 && (
            <StepAccessori state={state} setState={setState} sceneAnalysis={sceneAnalysis} selectedOpeningIds={selectedOpeningIds} />
          )}
          {step === 7 && (
            <>
              <QualitaRender value={state.qualita_render} onChange={(qualita_render) => setState((old) => ({ ...old, qualita_render }))} />
              <RiepilogoScelte righe={riepilogoInfissi(state, sceneAnalysis, selectedOpeningIds, t)} onVai={vaiSezione} />
              <div className="space-y-1.5">
                <Label htmlFor="note-render">{t("Note per il render")}</Label>
                <Textarea
                  id="note-render"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={t("Es. tende e radiatore identici, profilo minimal…")}
                  className="min-h-[88px]"
                />
              </div>
              <RenderCrmLinker {...contatto} />
            </>
          )}
          <PiedeScelte
            onIndietro={() => (step === 2 ? setStep(1) : vaiSezione(sezioni.slice(0, step - 2).filter((v) => !v.bloccata).at(-1)?.id ?? "2"))}
            avanti={prossima && { nome: prossima.nome, onClick: () => vaiSezione(prossima.id) }}
            onGenera={() => genera(false)}
            inCorso={generating}
            motivo={motivo}
          />
        </>
      )}

      {fase === "render" && (
        <>
          {generating && (
            <RenderProcessingCard
              elapsedSec={elapsedSec}
              serverStage={serverStage}
              accent="orange"
              subjectLabel={t("L'AI sostituisce gli infissi mantenendo l'ambiente originale")}
              tips={[
                t("L'AI individua le aperture target e preserva intatti gli elementi non selezionati."),
                t("Più la foto è frontale e ben illuminata, più il render risulterà fedele."),
                t("Una volta pronto, potrai confrontare prima/dopo e collegare il render al CRM."),
              ]}
            />
          )}
          {generateError && !generating && (
            <ErroreRender
              titolo={resultUrl ? t("Correzione non riuscita: il render di prima è rimasto") : undefined}
              messaggio={generateError}
              onRiprova={rigenera}
              onScelte={() => vaiSezione("7")}
            />
          )}
          {resultUrl && !generating && (
            <AzioniRisultato
              prima={originalSignedUrl ?? photoPreview}
              dopo={resultUrl}
              nome="render-infissi"
              titolo={t("Render Infissi")}
              contatto={contatto}
              sessioneInfissi={sessionId}
              dopoErrore={!!generateError}
              onNuovo={reset}
            >
              {/* La nota corregge il render appena fatto, non riparte da zero: la prima correzione entro 10 minuti è inclusa. */}
              <RenderResultRefinementPanel
                compatto
                config={renderPreview}
                noteValue={notes}
                onNoteChange={setNotes}
                onEditChoices={() => vaiSezione("7")}
                onRegenerate={rigenera}
                regenerateLabel={scelteCambiate ? t("Genera variante") : t("Correggi questo render")}
                regenerateNote={scelteCambiate
                  ? t("Hai cambiato le scelte: si genera un render nuovo e si usa un credito.")
                  : t("La prima correzione entro 10 minuti è inclusa.")}
              />
            </AzioniRisultato>
          )}
        </>
      )}
    </GuscioRender>
  );
}

/** Il riepilogo con le stesse parole dei pulsanti: prima erano regole del prompt, in inglese. */
function riepilogoInfissi(s: WizardState, analisi: WindowSceneAnalysis | null, aperture: string[], t: (frase: string) => string): RigaRiepilogo[] {
  const nome = (opzioni: readonly { id: string; label: string }[], id: string) => { const o = opzioni.find((x) => x.id === id); return o ? t(o.label) : null; };
  const unisci = (...parti: (string | null | undefined | false)[]) => parti.filter(Boolean).join(" · ") || null;
  const scelte = analisi?.openings.filter((o) => aperture.includes(o.id)) ?? [];
  const dueAnte = s.tipo === "F2A" || s.tipo === "PF2A";
  return [
    { sezione: "3", nome: t("Aperture"), valore: unisci(scelte.map((o) => o.label).join(", ")) },
    { sezione: "4", nome: t("Infisso"), valore: unisci(nome(WIZARD_TIPI, s.tipo), nome(WIZARD_PROFILI, s.profilo), dueAnte && s.nodo !== "simmetrico" && nome(WIZARD_NODO_OPTIONS, s.nodo ?? "")) ?? t("Da scegliere") },
    { sezione: "5", nome: t("Colore"), valore: getColorById(s.coloreInfisso)?.nome ?? t("Da scegliere") },
    { sezione: "5", nome: t("Maniglia"), valore: unisci(nome(WIZARD_HANDLE_TYPES, s.tipoManiglia), WIZARD_HW_COLORS.find((h) => h.id === s.coloreHw)?.nome) },
    { sezione: "6", nome: t("Cassonetto"), valore: s.cass ? nome(WIZARD_CASS_MATERIALI, s.cassMat) : null },
    { sezione: "6", nome: t("Tapparella"), valore: s.tapp === "no" ? null : nome(WIZARD_TAPP_OPTIONS, s.tapp) },
    { sezione: "6", nome: t("Cerniere"), valore: nome(WIZARD_CERNIERE_OPTIONS, s.cerniere ?? "") },
  ];
}

/**
 * «Hai un render lasciato a metà». Telefono: una riga come un elemento di
 * elenco — miniatura della foto, passo, «Riprendi» e una X per ricominciare
 * (toglie solo il promemoria: la sessione resta nella galleria).
 */
function RipresaRender({ photoPath, onRiprendi, onRicomincia }: { photoPath: string; onRiprendi: () => void; onRicomincia: () => void }) {
  const t = useT();
  const [miniatura, setMiniatura] = useState<string | null>(null);

  useEffect(() => {
    if (!photoPath) return;
    let attivo = true;
    void supabase.storage
      .from("render-originals")
      .createSignedUrl(photoPath, 600)
      .then(({ data }) => {
        if (attivo && data?.signedUrl) setMiniatura(data.signedUrl);
      });
    return () => {
      attivo = false;
    };
  }, [photoPath]);

  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-orange-200 bg-orange-50 p-2 dark:border-orange-500/40 dark:bg-orange-500/10">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-orange-100 text-orange-600 dark:bg-orange-500/20">
        {miniatura ? <img src={miniatura} alt="" className="h-full w-full object-cover" /> : <History className="h-5 w-5" />}
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="truncate font-semibold">{t("Hai un render lasciato a metà")}</div>
        <div className="truncate text-xs text-muted-foreground">{t("Foto e scelte sono salvate.")}</div>
      </div>
      <Button size="sm" variant="outline" onClick={onRiprendi}>{t("Riprendi")}</Button>
      <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-muted-foreground" onClick={onRicomincia} aria-label={t("Ricomincia da capo")}>
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

function StepAnalysis({
  analysis,
  loading,
  error,
  onRetry,
  transomChoice,
  onTransomChange,
  onCassonettoStyleChange,
}: {
  analysis: WindowSceneAnalysis | null;
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
  // v8.6.17 — Decisione traverso inline (se rilevato in foto)
  transomChoice?: WizardTraverso;
  onTransomChange?: (v: WizardTraverso) => void;
  // v8.6.31 — Override manuale cassonettoStyle (definito nel padre RenderNewV2)
  onCassonettoStyleChange: (openingId: string, style: "external_box" | "internal_monoblocco" | "absent") => void;
}) {
  const t = useT();
  const openings = analysis?.openings ?? [];
  return (
    <div className="space-y-5 max-md:space-y-3">
          {loading ? (
            <div className="mt-6 rounded-2xl border border-dashed bg-slate-50 p-8 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-orange-500" />
              <div className="mt-3 text-base font-semibold">{t("Analisi in corso…")}</div>
              <div className="mt-1 text-sm text-muted-foreground">
                {t("Stiamo identificando aperture, contorni e accessori da trattare con precisione.")}
              </div>
            </div>
          ) : analysis ? (
            <div className="mt-5 space-y-4 max-md:mt-0 max-md:space-y-3">
              {error && (
                <div className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">{t("Analisi AI parziale: abbiamo attivato una fallback analysis per non bloccarti. Dettaglio: {error}", { error: String(error ?? "") })}</div>
              )}

              {/* Telefono: aperture, ambiente e vista su una riga; la luce (testo libero
                  dell'AI) e la lettura della scena restano al computer. */}
              <div className={cn("grid gap-3 grid-cols-2 xl:grid-cols-4 max-md:gap-2", onRetry ? "max-md:grid-cols-[1fr_1fr_1fr_auto]" : "max-md:grid-cols-3")}>
                <MetricCard label={t("Aperture visibili")} labelBreve={t("Aperture")} value={String(analysis.estimatedOpeningsVisible)} />
                <MetricCard
                  label={t("Ambiente percepito")}
                  labelBreve={t("Ambiente")}
                  value={AMBIENTE_IT[analysis.environmentType] ? t(AMBIENTE_IT[analysis.environmentType]) : analysis.environmentType.replace(/_/g, " ")}
                />
                <MetricCard label={t("Vista")} value={VISTA_IT[analysis.viewMode] ? t(VISTA_IT[analysis.viewMode]) : analysis.viewMode} />
                <MetricCard label={t("Luce")} value={analysis.lightingDirection} className="max-md:hidden" />
                {onRetry && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onRetry}
                    aria-label={t("Rianalizza la foto")}
                    className="hidden h-auto w-10 px-0 max-md:flex"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="rounded-2xl border bg-slate-50 p-4 max-md:hidden">
                <div className="text-sm font-semibold">{t("Lettura scena")}</div>
                <div className="mt-2 text-sm text-muted-foreground">{analysis.environmentSummary}</div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {analysis.untouchedElements.slice(0, 8).map((item) => (
                    <Badge key={item} variant="outline" className="bg-white">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 xl:grid-cols-2 max-md:gap-2">
                {openings.map((opening) => (
                  <Card key={opening.id} className="border-slate-200">
                    <CardContent className="space-y-3 p-4 max-md:space-y-2 max-md:p-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-500/10 font-bold text-orange-600 max-md:h-7 max-md:w-7 max-md:text-[13px]">
                            {opening.label}
                          </div>
                          <div>
                            <div className="font-semibold max-md:text-[13px]">{opening.typeCurrent.replace(/_/g, " ")}</div>
                            <div className="text-xs text-muted-foreground max-md:text-[11px]">{opening.approximatePlacement}</div>
                          </div>
                        </div>
                        <Badge variant="outline" className="max-md:text-[11px]">{t("{sashCount} ante", { sashCount: String(opening.sashCount ?? "") })}</Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {/* v8.6.31 — cassonetto override: click sul badge per cambiare lo stile rilevato. */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className={cn(
                                // tap-compact: sul telefono la regola dei 44px gonfiava la pastiglia (e con lei le altre della riga).
                                "tap-compact inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition hover:bg-muted/60 max-md:py-1 max-md:text-[11px]",
                                opening.cassonettoStyle === "internal_monoblocco"
                                  ? "border-blue-200 bg-blue-50 text-blue-700"
                                  : opening.hasCassonetto
                                    ? "border-border bg-muted/30 text-foreground"
                                    : "border-dashed border-border bg-background text-muted-foreground",
                              )}
                              title={t("Click per correggere lo stile cassonetto rilevato")}
                            >
                              {opening.hasCassonetto
                                ? opening.cassonettoStyle === "internal_monoblocco"
                                  ? t("cassonetto (monoblocco a scomparsa)")
                                  : opening.cassonettoStyle === "external_box"
                                    ? t("cassonetto (scatola esterna)")
                                    : t("cassonetto")
                                : t("no cassonetto")}
                              <span className="opacity-60">▾</span>
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="text-xs">
                            <DropdownMenuItem
                              onClick={() => onCassonettoStyleChange(opening.id, "external_box")}
                            >
                              <span className={cn("mr-2", opening.cassonettoStyle === "external_box" && "font-bold")}>
                                {opening.cassonettoStyle === "external_box" ? "✓" : " "}
                              </span>
                              {t("Scatola esterna (sporgente sopra il telaio)")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => onCassonettoStyleChange(opening.id, "internal_monoblocco")}
                            >
                              <span className={cn("mr-2", opening.cassonettoStyle === "internal_monoblocco" && "font-bold")}>
                                {opening.cassonettoStyle === "internal_monoblocco" ? "✓" : " "}
                              </span>
                              {t("Monoblocco a scomparsa (incassato)")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => onCassonettoStyleChange(opening.id, "absent")}
                            >
                              <span className={cn("mr-2", (!opening.hasCassonetto || opening.cassonettoStyle === "absent") && "font-bold")}>
                                {(!opening.hasCassonetto || opening.cassonettoStyle === "absent") ? "✓" : " "}
                              </span>
                              {t("Nessun cassonetto")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        {opening.hasRollerShutter && <MiniBadge text="tapparella" />}
                        {opening.hasBelt && <MiniBadge text={t("cinghia visibile")} intent="warning" />}
                        {opening.hasCurtains && <MiniBadge text="tende" />}
                        {opening.radiatorNearby && <MiniBadge text={t("radiatore vicino")} />}
                        {opening.hasSill && <MiniBadge text="davanzale" />}
                        {opening.hasGrates && <MiniBadge text="grate" />}
                        {opening.hasHorizontalTransom && (
                          <MiniBadge text={t("traverso orizzontale")} intent="info" />
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground max-md:text-[11px]">
                        {opening.materialPerceived} · {opening.colorPerceived}
                      </div>

                      {/* v8.6.17 — Decisione TRAVERSO inline.
                          Se rilevato un traverso orizzontale, l'utente sceglie
                          subito qui (vs scrollare fino a Step 6 Accessori).
                          La scelta si propaga a state.traverso → BLOCK D
                          transomRule nel prompt finale. */}
                      {opening.hasHorizontalTransom && transomChoice && onTransomChange && (
                        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
                          <div className="text-xs font-semibold text-blue-900">
                            {t("⚙️ Hai rilevato un **traverso orizzontale**. Cosa fare?").split("**").map((pezzo, i) => (i % 2 ? <strong key={i}>{pezzo}</strong> : pezzo))}
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={transomChoice === "mantieni" ? "scelta" : "outline"}
                              onClick={() => onTransomChange("mantieni")}
                              className="text-xs h-8"
                            >
                              {t("✓ Mantieni traverso")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={transomChoice === "rimuovi" ? "scelta" : "outline"}
                              onClick={() => onTransomChange("rimuovi")}
                              className="text-xs h-8"
                            >
                              {t("✗ Rimuovi (vetro unico)")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={transomChoice === "auto" ? "scelta" : "outline"}
                              onClick={() => onTransomChange("auto")}
                              className="text-xs h-8"
                            >
                              {t("Decido dopo")}
                            </Button>
                          </div>
                          {transomChoice === "rimuovi" && (
                            <div className="mt-2 text-[11px] text-blue-800">
                              {t("Il nuovo serramento avrà **ante a tutta altezza** con vetro unico — look contemporaneo.").split("**").map((pezzo, i) => (i % 2 ? <strong key={i}>{pezzo}</strong> : pezzo))}
                            </div>
                          )}
                          {transomChoice === "mantieni" && (
                            <div className="mt-2 text-[11px] text-blue-800">
                              {t("Il traverso verrà preservato nel render (look classico).")}
                            </div>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          ) : error ? (
            // v8.4 — Empty/error state con CTA esplicita: niente piu' schermata
            // vuota quando l'analisi fallisce senza fallback.
            <div className="mt-6 rounded-2xl border border-red-300 bg-red-50 p-6 text-center">
              <div className="text-base font-semibold text-red-900">{t("Analisi non riuscita")}</div>
              <div className="mt-2 text-sm text-red-800">{t("Non siamo riusciti a leggere la scena. {error}", { error: String(error ?? "") })}</div>
              <div className="mt-4 flex justify-center gap-2">
                {onRetry && (
                  <Button onClick={onRetry} variant="default" className="gap-2">
                    {t("Riprova analisi")}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-dashed bg-slate-50 p-8 text-center text-sm text-muted-foreground">
              {t("In attesa di una foto da analizzare. Torna alla foto per caricarla.")}
            </div>
          )}
    </div>
  );
}

function StepTargeting({
  analysis,
  selectedOpeningIds,
  onChange,
}: {
  analysis: WindowSceneAnalysis;
  selectedOpeningIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useT();
  const allIds = analysis.openings.map((opening) => opening.id);
  const allSelected = selectedOpeningIds.length === allIds.length;

  const toggle = (id: string) => {
    if (selectedOpeningIds.includes(id)) {
      const next = selectedOpeningIds.filter((item) => item !== id);
      // v8.6.33 — Feedback esplicito se l'utente prova a deselezionare l'ultima
      // apertura: altrimenti il click sembra "non fare nulla" = bug percepito.
      if (next.length === 0) {
        toast.info(t("Almeno un'apertura deve restare selezionata per generare il render."));
        return;
      }
      onChange(next);
      return;
    }
    onChange([...selectedOpeningIds, id]);
  };

  return (
    <div className="space-y-5 max-md:space-y-3">
          {/* Telefono: le due scelte affiancate, con le etichette corte. */}
          <div className="flex flex-wrap gap-2 max-md:flex-nowrap">
            <Button
              type="button"
              variant={allSelected ? "scelta" : "outline"}
              className={"max-md:flex-1 max-md:px-2 max-md:text-[13px]"}
              onClick={() => onChange(allIds)}
            >
              <span className="max-md:hidden">{t("Applica a tutte le aperture visibili")}</span>
              <span className="md:hidden">{t("Tutte")}</span>
            </Button>
            <Button type="button" variant="outline" className="max-md:flex-1 max-md:px-2 max-md:text-[13px]" onClick={() => onChange(allIds.slice(0, 1))}>
              <span className="max-md:hidden">{t("Solo apertura principale")}</span>
              <span className="md:hidden">{t("Solo la principale")}</span>
            </Button>
          </div>

          <div className="grid gap-3 xl:grid-cols-2 max-md:gap-2">
            {analysis.openings.map((opening) => {
              const checked = selectedOpeningIds.includes(opening.id);
              return (
                <button
                  key={opening.id}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggle(opening.id)}
                  className={cn(
                    "rounded-2xl border p-4 text-left transition max-md:rounded-xl max-md:p-3",
                    checked ? "border-orange-500 bg-orange-50" : "border-slate-300 bg-white shadow-sm hover:border-orange-400 hover:shadow",
                  )}
                >
                  <div className="flex items-start gap-3 max-md:gap-2">
                    <SelectionMark checked={checked} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold max-md:text-[13px]">{t("Apertura {label}", { label: String(opening.label ?? "") })}</div>
                        <Badge variant={checked ? "default" : "outline"}>{checked ? t("Target") : t("Intatta")}</Badge>
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground max-md:mt-0.5 max-md:text-[11px]">{t("{typeCurrent} · {sashCount} ante · {approximatePlacement}", { typeCurrent: opening.typeCurrent.replace(/_/g, " "), sashCount: String(opening.sashCount ?? ""), approximatePlacement: String(opening.approximatePlacement ?? "") })}</div>
                      <div className="mt-3 flex flex-wrap gap-2 max-md:mt-2 max-md:gap-1.5">
                        {opening.hasBelt && <MiniBadge text={t("cinghia da gestire")} intent="warning" />}
                        {opening.hasCassonetto && (
                          <MiniBadge
                            text={
                              opening.cassonettoStyle === "internal_monoblocco"
                                ? t("cassonetto (monoblocco)")
                                : opening.cassonettoStyle === "external_box"
                                  ? t("cassonetto (scatola)")
                                  : t("cassonetto")
                            }
                            intent={opening.cassonettoStyle === "internal_monoblocco" ? "info" : undefined}
                          />
                        )}
                        {opening.hasCurtains && <MiniBadge text="tende" />}
                        {opening.radiatorNearby && <MiniBadge text={t("radiatore vicino")} />}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
    </div>
  );
}

function StepInfisso({
  state,
  setState,
}: {
  state: WizardState;
  setState: React.Dispatch<React.SetStateAction<WizardState>>;
}) {
  const t = useT();
  return (
    <div className="space-y-5 max-md:space-y-3">
          <div>
            <SectionTitle primo>{t("Tipologia apertura")}</SectionTitle>
            <div className="grid gap-3 grid-cols-2 max-md:grid-cols-2 max-md:gap-2">
              {WIZARD_TIPI.map((option) => (
                <ChoiceCard
                  key={option.id}
                  title={t(option.label)}
                  desc={t(option.desc)}
                  selected={state.tipo === option.id}
                  onClick={() => setState((current) => ({ ...current, tipo: option.id as WizardTipo }))}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionTitle>{t("Famiglia profilo")}</SectionTitle>
              <ConfrontoCampioni
                title={t("Famiglia profilo")}
                options={WIZARD_PROFILI.map(option => ({
                  value: option.id, label: t(option.label),
                  photo: { folder: "profiles", filename: option.referenceImage },
                }))}
                value={state.profilo}
                onChange={profilo => setState(current => ({ ...current, profilo: profilo as WizardProfilo }))}
              />
            </div>
            <div className="grid gap-3 grid-cols-2 xl:grid-cols-3 max-md:gap-2">
              {WIZARD_PROFILI.map((option) => (
                <ChoiceCard
                  key={option.id}
                  title={t(option.label)}
                  desc={t(option.desc)}
                  profileImage={option.referenceImage}
                  selected={state.profilo === option.id}
                  onClick={() => setState((current) => ({ ...current, profilo: option.id as WizardProfilo }))}
                />
              ))}
            </div>
          </div>

          {state.profilo && (state.tipo === "F2A" || state.tipo === "PF2A") && (
            <div className="space-y-2">
              <SectionTitle>{t("Configurazione nodo centrale (solo 2 ante)")}</SectionTitle>
              <div className="grid gap-3 md:grid-cols-3 max-md:grid-cols-2 max-md:gap-2">
                {WIZARD_NODO_OPTIONS.map((option) => {
                  const supportsAsymmetric = profileSupportsAsymmetricNode(state.profilo as WizardProfilo);
                  const disabled = option.id !== "simmetrico" && !supportsAsymmetric;
                  return (
                    <ChoiceCard
                      key={option.id}
                      title={`${t(option.label)}${"upsell" in option && option.upsell ? " · premium" : ""}`}
                      desc={disabled ? t("Disponibile su PVC, alluminio, minimal o legno-alluminio.") : t(option.desc)}
                      selected={state.nodo === option.id}
                      disabled={disabled}
                      onClick={() => setState((current) => ({
                        ...current,
                        nodo: option.id as WizardNodo,
                        // backward-compat: tiene allineato il vecchio flag
                        manigliaCentrale: option.id === "maniglia_centrale",
                      }))}
                    />
                  );
                })}
              </div>
            </div>
          )}
    </div>
  );
}

function StepFiniture({
  state,
  setState,
}: {
  state: WizardState;
  setState: React.Dispatch<React.SetStateAction<WizardState>>;
}) {
  const t = useT();
  const [tab, setTab] = useState<"ral" | "legno">("ral");
  // v8.3 — colorList rimosso: la griglia colori ora usa getRalsByFamily / WIZARD_LEGNO direttamente.
  const handleOptions = useMemo(
    () => state.tipo === "SCORR"
      ? WIZARD_HANDLE_TYPES.filter((item) => item.id === "alzante")
      : WIZARD_HANDLE_TYPES.filter((item) => item.id !== "alzante"),
    [state.tipo],
  );

  useEffect(() => {
    if (!handleOptions.some((item) => item.id === state.tipoManiglia)) {
      setState((current) => ({
        ...current,
        tipoManiglia: (handleOptions[0]?.id ?? "q_moderna") as WizardHandleType,
      }));
    }
  }, [handleOptions, setState, state.tipoManiglia]);

  return (
    <div className="space-y-5 max-md:space-y-3">
          <div>
            <SectionTitle primo>{t("Finitura telaio")}</SectionTitle>
            <div className="mb-3 flex overflow-hidden rounded-lg border">
              {(["ral", "legno"] as const).map((item, index) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setTab(item)}
                  className={cn(
                    "flex-1 px-3 py-2 text-xs font-bold transition",
                    tab === item ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-slate-50 text-slate-700 hover:bg-slate-100",
                    index > 0 && "border-l",
                  )}
                >
                  {item === "ral" ? t("Colori RAL") : t("Effetti legno")}
                </button>
              ))}
            </div>

            {tab === "legno" && (
              <div className="mb-3 rounded-2xl border border-orange-200 bg-orange-50/70 p-3 text-sm text-slate-700">
                {t("Le anteprime sono foto reali dei campioni del fornitore. Il render AI usa anche la descrizione materica del colore (venatura, finitura, tono caldo/freddo) non solo il nome commerciale.")}
              </div>
            )}

            {/* v8.3 — Mazzetta colori RAL raggruppata per famiglia, con foto reali */}
            {tab === "ral" ? (
              <div className="space-y-4">
                {(["bianchi", "grigi", "marroni", "blu", "rossi", "premium"] as const).map((family) => {
                  const colors = getRalsByFamily(family as RalFamily);
                  if (!colors.length) return null;
                  return (
                    <div key={family}>
                      <div className="mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground max-md:mb-1.5 max-md:text-[11px] max-md:tracking-wide">
                        {t(RAL_FAMILY_LABELS[family as RalFamily])}
                      </div>
                      {/* Telefono: quattro campioni per riga (erano due quadrati da 160px: 5.461px di pagina). */}
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-5 max-sm:grid-cols-4 max-sm:gap-1.5">
                        {colors.map((c) => (
                          <ColorSwatch
                            key={c.id}
                            color={c}
                            selected={state.coloreInfisso === c.id}
                            onClick={() => setState((current) => ({ ...current, coloreInfisso: c.id }))}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-5 max-sm:grid-cols-4 max-sm:gap-1.5">
                {WIZARD_LEGNO.map((c) => (
                  <ColorSwatch
                    key={c.id}
                    color={c}
                    selected={state.coloreInfisso === c.id}
                    onClick={() => setState((current) => ({ ...current, coloreInfisso: c.id }))}
                  />
                ))}
              </div>
            )}
          </div>

          <div>
            <SectionTitle>{t("Tipologia maniglia")}</SectionTitle>
            {/* v8.6.13 — Warning UX se DK Vasistas selezionata su tipo non
                anta-ribalta. La DK e' specifica per finestre Dreh-Kipp,
                potrebbe non essere appropriata per un battente puro. */}
            {state.tipoManiglia === "dk_vasistas" && state.tipo !== "" &&
              !["F1A", "F2A"].includes(state.tipo) && (
              <div className="mb-3 rounded-xl border border-orange-300 bg-orange-50 px-4 py-2 text-xs text-orange-900">
                {t("⚠️ La maniglia")} <strong>DK Vasistas</strong> {t("è cilindrica e tipica delle finestre")} <em>anta-ribalta</em> {t("(Dreh-Kipp). Verifica che il serramento target sia anta-ribalta; per battente puro o portafinestra usa una maniglia standard.")}
              </div>
            )}
            <div className="grid gap-3 xl:grid-cols-2 max-md:gap-2">
              {handleOptions.map((handleType) => {
                // v8.3 — foto reale della maniglia se disponibile, altrimenti SVG fallback.
                const opt = handleType as typeof handleType & { referenceImage?: string | null };
                const previewUrl = opt.referenceImage ? getReferenceImageUrl(opt.referenceImage) : null;
                const selected = state.tipoManiglia === handleType.id;
                // v8.6.13 — Badge "Consigliata" se match con profilo selezionato
                const recommended = getRecommendedHandleForProfile(state.profilo) === handleType.id;
                return (
                  <button
                    key={handleType.id}
                    type="button"
                    onClick={() => setState((current) => ({ ...current, tipoManiglia: handleType.id as WizardHandleType }))}
                    className={cn(
                      "relative rounded-2xl border-2 p-3 text-left transition flex gap-3 max-md:items-center max-md:rounded-xl max-md:p-2 max-md:gap-2.5",
                      selected ? "border-orange-500 bg-orange-50" : "border-slate-300 bg-white shadow-sm hover:border-orange-400 hover:shadow",
                    )}
                  >
                    {recommended && !selected && (
                      <div className="absolute -top-2 -right-2 z-10 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">
                        {t("Consigliata")}
                      </div>
                    )}
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50 border max-md:h-14 max-md:w-14">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt={t(handleType.label)}
                          loading="lazy"
                          className="h-full w-full object-contain transition-[filter] duration-200"
                          // v8.6.13 — Live preview combinata: applica filter
                          // dinamico in base alla finitura hardware selezionata.
                          style={{ filter: getHardwareFinishFilter(state.coloreHw) }}
                        />
                      ) : (
                        <HandlePreview kind={handleType.family} finish={WIZARD_HW_COLORS.find((item) => item.id === state.coloreHw)?.hex ?? "#C0C0C0"} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold max-md:text-[13px]">{t(handleType.label)}</div>
                      <div className="mt-1 text-xs text-muted-foreground max-md:mt-0.5 max-md:line-clamp-1 max-md:text-[11px]">{t(handleType.desc)}</div>
                      {!previewUrl && (
                        <div className="mt-1 text-[10px] italic text-orange-600 max-md:hidden">{t("Anteprima generica")}</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <SectionTitle>{t("Finitura maniglie e cerniere")}</SectionTitle>
            {/* Telefono: tre per riga, colore e nome (la frase uguale su ogni scheda resta al computer). */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 max-sm:grid-cols-3 max-sm:gap-2">
              {WIZARD_HW_COLORS.map((hardware) => (
                <button
                  key={hardware.id}
                  type="button"
                  onClick={() => setState((current) => ({ ...current, coloreHw: hardware.id as WizardHw }))}
                  className={cn(
                    "rounded-2xl border p-3 text-left transition max-sm:min-w-0 max-sm:rounded-xl max-sm:p-2",
                    state.coloreHw === hardware.id ? "border-orange-500 bg-orange-50" : "border-slate-300 bg-white shadow-sm hover:border-orange-400 hover:shadow",
                  )}
                >
                  <div className="h-11 rounded-xl border max-sm:h-8 max-sm:rounded-lg" style={{ background: hardware.hex }} />
                  <div className="mt-2 text-sm font-semibold max-sm:mt-1 max-sm:truncate max-sm:text-[11px]">{hardware.nome}</div>
                  <div className="mt-1 text-xs text-muted-foreground max-sm:hidden">
                    {t("La finitura si applica a maniglia e cerniere visibili.")}
                  </div>
                </button>
              ))}
            </div>
          </div>
    </div>
  );
}

function StepAccessori({
  state,
  setState,
  sceneAnalysis,
  selectedOpeningIds,
}: {
  state: WizardState;
  setState: React.Dispatch<React.SetStateAction<WizardState>>;
  sceneAnalysis: WindowSceneAnalysis | null;
  selectedOpeningIds: string[];
}) {
  const t = useT();
  const targetOpenings = sceneAnalysis?.openings.filter((opening) => selectedOpeningIds.includes(opening.id)) ?? [];
  const hasVisibleManualBelt = targetOpenings.some((opening) => opening.hasBelt || opening.hasBeltBox);
  const hasNoVisibleCurtain = targetOpenings.some((opening) =>
    opening.hasRollerShutter && opening.rollerCurtainState !== "partially_lowered" && opening.rollerCurtainState !== "fully_lowered",
  );
  const isDoorWindow = state.tipo === "PF1A" || state.tipo === "PF2A" || state.tipo === "PF3A";
  const hasDetectedTransom = targetOpenings.some((opening) => opening.hasHorizontalTransom);
  const hasCompositionChange = targetOpenings.some((opening) => opening.sashCount !== Number(String(state.tipo).match(/\d/)?.[0] ?? opening.sashCount));
  const hiddenHingesSupported = profileSupportsHiddenHinges(state.profilo as WizardProfilo);
  const infissoColor = getColorById(state.coloreInfisso);

  return (
    <div className="space-y-5 max-md:space-y-3">
          <div className="space-y-3">
            <SectionTitle primo>{t("Cassonetto")}</SectionTitle>
            <button
              type="button"
              aria-pressed={state.cass}
              onClick={() => setState((current) => ({ ...current, cass: !current.cass }))}
              className={cn(
                "flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition max-md:items-center max-md:rounded-xl max-md:p-3",
                state.cass ? "border-orange-500 bg-orange-50" : "border-slate-300 bg-white shadow-sm hover:border-orange-400 hover:shadow",
              )}
            >
              <SelectionMark checked={state.cass} />
              <div>
                <div className="font-semibold max-md:text-[13px]">{t("Sostituisci il cassonetto")}</div>
                <div className="mt-1 text-sm text-muted-foreground max-md:hidden">
                  {t("Cambia anche il cassonetto sopra l'infisso.")}
                </div>
              </div>
            </button>

            {state.cass && (
              <div className="grid gap-3 grid-cols-2 max-md:grid-cols-2 max-md:gap-2">
                {WIZARD_CASS_MATERIALI.map((option) => (
                  <ChoiceCard
                    key={option.id}
                    title={t(option.label)}
                    desc={t(option.desc)}
                    selected={state.cassMat === option.id}
                    onClick={() => setState((current) => ({ ...current, cassMat: option.id as typeof current.cassMat }))}
                  />
                ))}
              </div>
            )}

            {state.cass && state.cassMat === "colore_custom" && (
              <div className="rounded-2xl border bg-slate-50 p-4">
                <div className="mb-3 text-sm font-semibold">{t("Colore cassonetto personalizzato")}</div>
                <div className="space-y-3">
                  {(["bianchi", "grigi", "marroni", "verdi", "blu", "rossi", "premium"] as RalFamily[]).map((family) => {
                    const colors = getRalsByFamily(family);
                    if (colors.length === 0) return null;
                    return (
                      <div key={family}>
                        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          {t(RAL_FAMILY_LABELS[family])}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {colors.map((color) => (
                            <button
                              key={color.id}
                              type="button"
                              title={color.nome}
                              onClick={() => setState((current) => ({ ...current, cassCol: color.id }))}
                              className={cn(
                                "h-10 w-10 rounded-lg border-2 border-white shadow-sm transition",
                                state.cassCol === color.id ? "ring-2 ring-orange-500 ring-offset-1" : "hover:ring-1 hover:ring-orange-300",
                              )}
                              style={{ background: color.hex }}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {state.cassCol && (() => {
                  const selected = WIZARD_RAL.find((c) => c.id === state.cassCol);
                  return selected ? (
                    <div className="mt-3 text-xs text-slate-600">
                      {t("Selezionato:")} <strong>{selected.nome}</strong>
                      {selected.code ? t(" (RAL {code})", { code: String(selected.code ?? "") }) : ""}
                    </div>
                  ) : null;
                })()}
              </div>
            )}

            {state.cass && state.cassMat === "stesso_colore" && infissoColor && (
              <div className="rounded-xl border bg-slate-50 px-4 py-3 text-sm text-muted-foreground">
                {t("Cassonetto coordinato in")} <strong>{infissoColor.nome}</strong>.
              </div>
            )}
          </div>

          <div className="space-y-3">
            <SectionTitle>{t("Tapparella / oscurante")}</SectionTitle>
            <div className="grid gap-3 md:grid-cols-3 max-md:grid-cols-2 max-md:gap-2">
              {WIZARD_TAPP_OPTIONS.map((option) => (
                <ChoiceCard
                  key={option.id}
                  title={t(option.label)}
                  desc={t(option.desc)}
                  selected={state.tapp === option.id}
                  onClick={() => setState((current) => ({ ...current, tapp: option.id as WizardTapp }))}
                />
              ))}
            </div>

            {(state.tapp === "motorizzate" || state.tapp === "nuove") && (
              <div className="rounded-2xl border bg-slate-50 p-4">
                <div className="mb-3 text-sm font-semibold">{t("Colore tapparella")}</div>
                <div className="mb-4">
                  <button
                    type="button"
                    onClick={() => setState((current) => ({ ...current, tappCol: "stesso" }))}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs font-semibold transition",
                      state.tappCol === "stesso" ? "border-orange-500 bg-orange-50 text-orange-700" : "border-border bg-white hover:border-orange-300",
                    )}
                  >
                    {t("Stesso colore infisso")}
                  </button>
                </div>
                <div className="space-y-3">
                  {(["bianchi", "grigi", "marroni", "verdi", "blu", "rossi", "premium"] as RalFamily[]).map((family) => {
                    const colors = getTappColorsByFamily(family);
                    if (colors.length === 0) return null;
                    return (
                      <div key={family}>
                        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          {t(RAL_FAMILY_LABELS[family])}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {colors.map((color) => (
                            <button
                              key={color.id}
                              type="button"
                              title={color.nome}
                              onClick={() => setState((current) => ({ ...current, tappCol: color.id }))}
                              className={cn(
                                "h-10 w-10 rounded-lg border-2 border-white shadow-sm transition",
                                state.tappCol === color.id ? "ring-2 ring-orange-500 ring-offset-1" : "hover:ring-1 hover:ring-orange-300",
                              )}
                              style={{ background: color.hex }}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {state.tappCol && state.tappCol !== "stesso" && (() => {
                  const selected = WIZARD_TAPP_COLORS.find((c) => c.id === state.tappCol)
                    ?? WIZARD_RAL.find((c) => c.id === state.tappCol);
                  return selected ? (
                    <div className="mt-3 text-xs text-slate-600">
                      {t("Selezionato:")} <strong>{selected.nome}</strong>
                    </div>
                  ) : null;
                })()}
              </div>
            )}

            {state.tapp === "motorizzate" && hasVisibleManualBelt && (
              <div className="rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
                {t("Rilevata cinghia manuale su almeno una apertura target: il prompt imporrà rimozione cinghia, placca/avvolgitore e ripristino parete senza lasciare tracce del vecchio sistema.")}
              </div>
            )}

            {(state.tapp === "motorizzate" || state.tapp === "nuove") && hasNoVisibleCurtain && (
              <div className="rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-800">
                {t("Nella foto non si vede una tapparella abbassata: il render la manterrà aperta e nascosta nel cassonetto, evitando fasce colorate artificiali sopra il vetro.")}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <SectionTitle>{t("Cerniere")}</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2 max-md:grid-cols-2 max-md:gap-2">
              {WIZARD_CERNIERE_OPTIONS.map((option) => (
                <ChoiceCard
                  key={option.id}
                  title={`${t(option.label)}${"upsell" in option && option.upsell ? " · premium" : ""}`}
                  desc={t(option.desc)}
                  selected={state.cerniere === option.id}
                  onClick={() =>
                    setState((current) => ({ ...current, cerniere: option.id as WizardCerniere }))
                  }
                />
              ))}
            </div>
            {state.cerniere === "scomparsa" && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                {t("Il render userà cerniere a scomparsa: lato telaio pulito, senza cilindri o placche visibili.")}
                {!hiddenHingesSupported && (
                  <span className="mt-1 block text-xs text-emerald-800">
                    {t("Nota tecnica: su profili PVC/legno classici le cerniere a scomparsa sono un upsell architettonico — il render le forzerà comunque come da richiesta.")}
                  </span>
                )}
              </div>
            )}
          </div>

          {isDoorWindow && (
            <div className="space-y-3">
              <SectionTitle>{t("Traverso portafinestra")}</SectionTitle>
              <div className="grid gap-3 grid-cols-2 max-md:grid-cols-2 max-md:gap-2">
                {WIZARD_TRAVERSO_OPTIONS.map((option) => (
                  <ChoiceCard
                    key={option.id}
                    title={t(option.label)}
                    desc={t(option.desc)}
                    selected={state.traverso === option.id}
                    onClick={() => setState((current) => ({ ...current, traverso: option.id as WizardTraverso }))}
                  />
                ))}
              </div>
              {hasDetectedTransom && (
                <div className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                  {t("La foto sembra avere un traverso orizzontale: scegli se mantenerlo o pulire la composizione.")}
                </div>
              )}
            </div>
          )}

          {hasCompositionChange && (
            <div className="rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
              {t("Hai scelto una composizione diversa dalla foto: il render cambierà solo ante e vetri del serramento, mantenendo foro murario, soglia, pareti e contesto invariati.")}
            </div>
          )}
    </div>
  );
}

function MetricCard({
  label,
  labelBreve,
  value,
  className,
}: {
  label: string;
  /** Telefono: l'etichetta intera non sta in un terzo di schermo. */
  labelBreve?: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={cn("rounded-2xl border bg-slate-50 p-4 max-md:min-w-0 max-md:rounded-lg max-md:px-2.5 max-md:py-2", className)}>
      <div className="text-xs uppercase tracking-[0.14em] text-muted-foreground max-md:truncate max-md:text-[11px] max-md:normal-case max-md:tracking-normal">
        {labelBreve ? (
          <>
            <span className="max-md:hidden">{label}</span>
            <span className="md:hidden">{labelBreve}</span>
          </>
        ) : (
          label
        )}
      </div>
      <div className="mt-2 text-lg font-semibold capitalize max-md:mt-0 max-md:truncate max-md:text-[13px]">{value}</div>
    </div>
  );
}

// L'analisi AI restituisce codici inglesi («bathroom», «exterior»): prima si
// vedevano così, grezzi, anche sul computer.
const AMBIENTE_IT: Record<string, string> = {
  living_room: "soggiorno",
  kitchen: "cucina",
  bedroom: "camera",
  bathroom: "bagno",
  staircase: "vano scala",
  office: "ufficio",
  facade: "facciata",
  balcony: "balcone",
  interior_generic: "interno",
  exterior_generic: "esterno",
  mixed: "misto",
  unknown: "non chiaro",
};
const VISTA_IT: Record<string, string> = {
  interior: "interna",
  exterior: "esterna",
  mixed: "mista",
  unknown: "non chiara",
};
// v8.3 — Card colore con foto reference reale.
// Fallback al gradient CSS se la foto non c'è o non carica (no UI rotta).
function ColorSwatch({
  color,
  selected,
  onClick,
}: {
  color: {
    id: string;
    nome: string;
    hex: string;
    referenceImage?: string | null;
    code?: string | null;
    family?: string;
    touch?: string;
    upsell?: boolean;
  };
  selected: boolean;
  onClick: () => void;
}) {
  const previewUrl = color.referenceImage ? getReferenceImageUrl(color.referenceImage) : null;
  const [imgError, setImgError] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative flex flex-col justify-start overflow-hidden rounded-2xl border-2 transition-all text-left max-sm:min-w-0 max-sm:rounded-lg",
        selected
          ? "border-orange-500 ring-2 ring-orange-200"
          : "border-slate-300 bg-white shadow-sm hover:border-orange-400 hover:shadow",
      )}
      title={color.nome}
    >
      <div className="aspect-square w-full overflow-hidden bg-slate-100 max-sm:aspect-[4/3]">
        {previewUrl && !imgError ? (
          <img
            src={previewUrl}
            alt={color.nome}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform group-hover:scale-105"
          />
        ) : (
          <div className="h-full w-full" style={getFrameFinishPreviewStyle(color)} />
        )}
      </div>
      <div className="bg-white px-2 py-1.5 max-sm:px-1 max-sm:py-1">
        <div className="flex items-center gap-1 max-sm:hidden">
          {color.code && (
            <span className="text-[10px] font-mono text-muted-foreground">{color.code}</span>
          )}
          {color.upsell && (
            <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 text-[8px] font-bold text-white">
              TOUCH
            </span>
          )}
        </div>
        <div className="truncate text-xs font-semibold max-sm:line-clamp-2 max-sm:whitespace-normal max-sm:text-[11px] max-sm:leading-tight">{color.nome}</div>
      </div>
      {selected && (
        <div className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-orange-500 text-white shadow max-sm:right-1 max-sm:top-1 max-sm:h-5 max-sm:w-5">
          <CheckCircle2 className="h-4 w-4 max-sm:h-3.5 max-sm:w-3.5" />
        </div>
      )}
    </button>
  );
}

function getFrameFinishPreviewStyle(color: { hex: string; grad?: string; grain?: string; accent?: string }) {
  if ("grad" in color && color.grad) {
    return {
      backgroundImage: [
        "linear-gradient(140deg, rgba(255,255,255,0.16), rgba(255,255,255,0) 42%, rgba(0,0,0,0.08) 100%)",
        `repeating-linear-gradient(102deg, ${color.grain ?? "rgba(90,60,30,0.25)"} 0px, ${color.grain ?? "rgba(90,60,30,0.25)"} 2px, transparent 2px, transparent 11px)`,
        `repeating-linear-gradient(8deg, ${color.accent ?? "rgba(255,255,255,0.12)"} 0px, ${color.accent ?? "rgba(255,255,255,0.12)"} 7px, transparent 7px, transparent 18px)`,
        color.grad,
      ].join(", "),
      backgroundBlendMode: "soft-light, multiply, screen, normal",
    } as const;
  }

  return { background: color.hex } as const;
}

// v8.6.13 — Helper UX: maniglia consigliata in base al profilo selezionato.
// Match estetico tipico del mercato italiano residenziale/architettonico.
function getRecommendedHandleForProfile(profilo: string): string | null {
  switch (profilo) {
    case "pvc":
      // PVC residenziale: curva morbida, look classico-moderno coerente
      return "curva_morbida";
    case "alluminio":
    case "minimal":
      // Alluminio/minimal: look architettonico, maniglia tecnica
      return "q_moderna";
    case "legno":
    case "legno_alluminio":
      // Legno: ergonomica con curva morbida, più caldo
      return "toulon";
    default:
      return null;
  }
}

// v8.6.13 — Helper UX: simula la finitura selezionata applicando CSS filter
// alle foto delle maniglie (che sono fotografate tutte in inox spazzolato).
// Live preview: l'utente vede istantaneamente come apparirebbe la maniglia
// Squadrata in Oro PVD vs Nero Opaco vs Bronzo, ecc.
function getHardwareFinishFilter(coloreHwId: string): string {
  switch (coloreHwId) {
    case "nero_opaco":
      return "brightness(0.25) contrast(1.4) saturate(0)";
    case "oro":
      return "sepia(1) hue-rotate(-10deg) saturate(2.5) brightness(1.05)";
    case "bronzo":
      return "sepia(0.85) hue-rotate(-15deg) saturate(1.4) brightness(0.78) contrast(1.05)";
    case "cromo":
      return "brightness(1.12) contrast(1.08) saturate(0.7)";
    case "titanio":
      return "brightness(0.82) saturate(0.35) hue-rotate(180deg)";
    case "inox":
    default:
      return "none"; // la foto sorgente È inox spazzolato
  }
}

function HandlePreview({ kind, finish }: { kind: string; finish: string }) {
  const metalStyle = {
    background: `linear-gradient(180deg, rgba(255,255,255,0.9), ${finish} 52%, rgba(0,0,0,0.16))`,
  } as const;

  if (kind === "pomolo") {
    return (
      <div className="flex items-center gap-3">
        <div className="h-8 w-8 rounded-full border shadow-sm" style={metalStyle} />
        <div className="h-1.5 w-10 rounded-full border shadow-sm" style={metalStyle} />
      </div>
    );
  }

  if (kind === "rosetta") {
    return (
      <div className="relative flex h-12 w-20 items-center justify-center">
        <div className="absolute left-4 h-8 w-8 rounded-lg border shadow-sm" style={metalStyle} />
        <div className="absolute left-9 h-1.5 w-10 rounded-full border shadow-sm" style={metalStyle} />
      </div>
    );
  }

  if (kind === "curva") {
    return (
      <div className="relative flex h-12 w-20 items-center justify-center">
        <div className="absolute left-6 h-8 w-2 rounded-full border shadow-sm" style={metalStyle} />
        <div className="absolute left-8 top-[18px] h-2 w-9 rounded-full border shadow-sm" style={{ ...metalStyle, transform: "rotate(-18deg)" }} />
      </div>
    );
  }

  if (kind === "alzante") {
    return (
      <div className="relative flex h-12 w-20 items-center justify-center">
        <div className="absolute left-7 h-9 w-3 rounded-md border shadow-sm" style={metalStyle} />
        <div className="absolute left-10 top-[16px] h-2 w-6 rounded-sm border shadow-sm" style={metalStyle} />
      </div>
    );
  }

  if (kind === "squadrata") {
    return (
      <div className="relative flex h-12 w-20 items-center justify-center">
        <div className="absolute left-6 h-8 w-2 rounded-sm border shadow-sm" style={metalStyle} />
        <div className="absolute left-8 top-[18px] h-2 w-10 rounded-sm border shadow-sm" style={metalStyle} />
      </div>
    );
  }

  return (
    <div className="relative flex h-12 w-20 items-center justify-center">
      <div className="absolute left-6 h-8 w-2 rounded-full border shadow-sm" style={metalStyle} />
      <div className="absolute left-8 top-[18px] h-2 w-10 rounded-full border shadow-sm" style={metalStyle} />
    </div>
  );
}

function SectionTitle({ children, primo = false }: { children: React.ReactNode; primo?: boolean }) {
  // Separatore sopra ogni sezione: le scelte di un blocco non si confondono
  // con quelle del blocco precedente.
  // La prima non ha niente sopra da cui separarsi. Telefono: 13px come il resto del testo.
  return (
    <div
      className={cn(
        "flex-1 border-t pb-2 pt-4 text-sm font-semibold max-md:pb-1.5 max-md:pt-3 max-md:text-[13px]",
        primo && "border-t-0 pt-0 max-md:pt-0",
      )}
    >
      {children}
    </div>
  );
}

function SelectionMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition",
        checked ? "segno-marchio border-orange-500 bg-orange-500 text-white" : "border-slate-300 bg-white text-transparent",
      )}
    >
      <CheckCircle2 className="h-3.5 w-3.5" />
    </span>
  );
}

function ChoiceCard({
  title,
  profileImage,
  desc,
  selected,
  disabled = false,
  onClick,
}: {
  title: string;
  profileImage?: string;
  desc: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        // Telefono: due per riga, solo il nome (la descrizione resta al computer).
        "relative flex flex-col justify-start rounded-2xl border p-4 pr-10 text-left transition max-md:min-w-0 max-md:rounded-xl max-md:px-2.5 max-md:py-2.5 max-md:pr-7",
        disabled
          ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 opacity-70"
          : selected
            ? "border-orange-500 bg-orange-50 ring-1 ring-orange-300"
            : "border-slate-300 bg-white shadow-sm hover:border-orange-400 hover:shadow",
      )}
    >
      {/* Indicatore radio: dice a colpo d'occhio che la scheda e' una scelta,
          anche quando il bordo si vede poco. */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute right-3 top-3 flex h-4 w-4 items-center justify-center rounded-full border-2 max-md:right-2 max-md:top-2.5",
          selected ? "border-orange-500 bg-orange-500" : "border-slate-300 bg-white",
        )}
      >
        {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
      </span>
      {profileImage && (
        <div className="mb-2 h-24 overflow-hidden rounded-lg bg-white max-md:h-16">
          <ReferenceThumb key={profileImage} photo={{ folder:"profiles", filename:profileImage }} alt="" className="object-contain" />
        </div>
      )}
      <div className="text-sm font-semibold max-md:text-[13px] max-md:leading-tight">{title}</div>
      <div className="mt-1 text-sm text-muted-foreground max-md:hidden">{desc}</div>
    </button>
  );
}

function MiniBadge({
  text,
  intent = "neutral",
}: {
  text: string;
  intent?: "neutral" | "warning" | "info";
}) {
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-1 text-[11px] font-semibold",
        intent === "warning" && "bg-orange-100 text-orange-700",
        intent === "info" && "bg-blue-100 text-blue-700",
        intent === "neutral" && "bg-slate-100 text-slate-700",
      )}
    >
      {text}
    </span>
  );
}
