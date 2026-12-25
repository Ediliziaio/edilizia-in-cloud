/**
 * SerramentiWizard — wizard a 8 step per la creazione/modifica di un preventivo.
 *
 * STEP:
 *  1. Cliente            — anagrafica, indirizzo del cliente e dei lavori (di serie lo stesso)
 *  2. Immobile           — tipo intervento, piano (+ esigenze e contenuti del PDF)
 *  3. Esigenze           — 3 pain bullets (default da template)
 *  4. Serramenti (BOM)   — composizione, materiale, vetro, misure
 *  5. Accessori          — avvolgibili, cassonetti, zanzariere
 *  6. Economia           — forbice min/max, sconto, varianti, finanziamento, ROI
 *  7. Consulenza         — appuntamento, consulente, prossimi passi
 *  8. PDF                — genera HTML preventivo (Wave 4)
 *
 * Fix Wave 3:
 *  - Bug: dopo "Crea e continua" l'utente passa subito a Step 2 (era bloccato su Step 1)
 *  - beforeunload guard
 *
 * Fluidità: il cambio step salva al volo (autosave) e naviga senza modale di
 * conferma "Modifiche non salvate" — coerente col bottone "Salva e continua".
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { PassoFacoltativo } from "@/components/moduli/PassoFacoltativo";
import { StatoCommercialeModulo } from "@/components/moduli/StatoCommercialeModulo";
import { DatiFiscaliCliente, SceltaTipoCliente } from "@/components/preventivatore/DatiFiscaliCliente";
import { useState, useEffect, useId, useMemo, useRef } from "react";
import { Cointestatario } from "@/components/preventivatore/Cointestatario";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSerramentoPDF } from "@/hooks/useSerramentoPDF";
import { useTemplatePdf, useAziendaPerPdf } from "@/lib/serramenti/queries";
import { useColonnaAnteprimaVisibile, useModalitaAnteprima } from "@/components/preventivatore/useModalitaAnteprima";
import { PdfDatiSalvatiGuard } from "@/components/preventivatore/PdfDatiSalvatiGuard";
import { AnteprimaPdfLive } from "@/components/serramenti/AnteprimaPdfLive";
import { Eye, ChevronDown, Copy, GitBranch } from "lucide-react";
import { STATI_LABEL, TRANSIZIONI_STATO } from "@/lib/serramenti/statoLabels";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft, ArrowRight, Save, Loader2, RectangleVertical,
  User, Home,
  Users, Sparkles, Camera, Mic,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  useProgetto, useCreateProgetto, useUpdateProgetto, useDuplicaProgetto,
} from "@/lib/serramenti/queries";
import { SR_WIZARD_STEPS } from "@/types/serramenti";
import type { SrProgettoDetail, SrProgettoRow, SrWizardStep, SrTipoIntervento, SrStatoProgetto } from "@/types/serramenti";
import { SrCard } from "@/lib/serramenti/wizardUI";
import { StepBom } from "@/components/serramenti/StepBom";
import { AnalisiInterventoEditor } from "@/components/serramenti/AnalisiInterventoEditor";
import { StepAccessori } from "@/components/serramenti/StepAccessori";
import { StepEconomia } from "@/components/serramenti/StepEconomia";
import { StepConsulenza } from "@/components/serramenti/StepConsulenza";
import { StepPdf } from "@/components/serramenti/StepPdf";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { StepContenuti } from "@/components/serramenti/StepContenuti";
import { SelezionaClienteDialog } from "@/components/preventivatore/SelezionaCliente";
import { tipoDaScelta, type ClienteScelto } from "@/lib/preventivatore/selezionaCliente";
import { useAggiornaContattoDalPreventivo } from "@/lib/preventivatore/aggiornaContatto";
import { AiSerramentiDraftLauncher } from "@/components/serramenti/AiSerramentiDraftLauncher";
import { conLeModificheDelModulo, confermaSalvate, modificheDaSalvare, segnaModifica, type ModificheInSospeso } from "@/lib/serramenti/modificheInSospeso";
import { detrazioneCambiata, detrazioneDelPreventivo, totaliCambiati, totaliDelPreventivo } from "@/lib/serramenti/righePreventivo";
import { useSerramentiModelSupport } from "@/hooks/useSerramentiModelSupport";
import { SR_OPERATIONAL_MODELS, isSrQuoteModelId, makeSrQuoteModelSnapshot, readSrQuoteModelSnapshot, srModelProjectDefaults, type SrQuoteModelId } from "@/lib/serramenti/quoteModel";
import { ModelloDelPreventivo } from "@/components/preventivatore/ModelloDelPreventivo";
import { findSerramentiTemplateModule } from "@/lib/moduli-vendita/serramentiTemplateModules";
import {
  AnteprimaMobile, AnteprimaVeloce, BarraFasi, BottoneTotale, CorpoPreventivatore, EsigenzeCliente, IndirizzoDeiLavori, PannelloAnteprima,
  BORDI_GUSCIO, PiedePreventivatore, RISERVA_BARRA_INVIO_TELEFONO, StatoDelSalvataggio, STICKY_ALTO, useAnteprimaNascosta, type StatoSalvataggio,
} from "@/components/preventivatore";
import { useIndirizzoLavori } from "@/lib/preventivatore/useIndirizzoLavori";
import { avvisaSalvataggioFallito, type OpzioniAvviso } from "@/lib/preventivatore/salvataggioFallito";
import { anteprimaSerramenti, ESIGENZE_NEL_PDF_SERRAMENTI } from "@/lib/serramenti/anteprima";
import { esigenzeDelPreventivo, leggiEsigenze } from "@/lib/preventivatore/esigenze";
import { ESIGENZE_DI_SERIE_SERRAMENTI } from "@/lib/preventivatore/esigenzeDiSerie";
import { useCostoPosizioneListino } from "@/lib/serramenti/useCostoPosizioneListino";
import { formattaEuro, righeSenzaPrezzo, type VistaAnteprima } from "@/lib/preventivatore/anteprima";
import { usePermissions } from "@/hooks/usePermissions";

/** Telefono: i nomi dei passi nello stepper, corti perché stiano tutti in una riga. */
const ETICHETTA_BREVE_PASSO: Partial<Record<SrWizardStep, string>> = {
  immobile: "Immobile",
  bom: "Offerta",
  accessori_foto: "Foto",
  pdf: "PDF",
};

// MP-MKT-001: compactText/compactAddress/isWizardStepComplete estratti
// in ./SerramentiWizard/helpers.ts
import {
  compactText, isWizardStepComplete,
} from "./SerramentiWizard/helpers";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export default function SerramentiWizard() {
  const tr = useT();
  const telefono = useIsMobile();
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isNew = !id;
  const requestedModel = searchParams.get("modello");
  const modelSupport = useSerramentiModelSupport();
  const { user, effectiveCompany } = useAuth();
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  // Riprendi bozza su "nuovo": ultima bozza propria (l'azienda la scopa la RLS)
  const { data: ultimaBozza } = useQuery({
    queryKey: ["sr-ultima-bozza", user?.id, effectiveCompany?.id],
    enabled: isNew && !!user?.id && !!effectiveCompany?.id,
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: row, error } = await (supabase as any)
        .from("sr_progetti")
        .select("id, code, cliente_nome, cliente_cognome, updated_at")
        .eq("created_by", user!.id)
        // La bozza di QUESTA azienda: chi lavora su più aziende (e il super admin
        // in «Stai visualizzando») si vedeva riproporre quella di un'altra.
        .eq("company_id", effectiveCompany!.id)
        .eq("stato", "bozza")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      if (error) return null;
      return row as {
        id: string; code: string | null; cliente_nome: string | null;
        cliente_cognome: string | null; updated_at: string | null;
      } | null;
    },
  });
  // Pre-link da CRM/Opportunità: ?contact_id=… &opportunity_id=…
  // Permette il flow "Crea preventivo Serramenti" dal dialog opportunità.
  const urlContactId = searchParams.get("contact_id");
  const urlOpportunityId = searchParams.get("opportunity_id");
  // ?ai=1 → flusso "Avvia con Silvio AI" dal primo step: il progetto è appena
  // stato creato, restiamo sul Contatto e apriamo automaticamente l'assistente.
  const urlStartAi = searchParams.get("ai") === "1";

  const [currentStep, setCurrentStep] = useState<SrWizardStep>(() => id && searchParams.get("step") === "pdf" ? "pdf" : "cliente");
  const [notePdfAperte, setNotePdfAperte] = useState(false);
  const notePdfId = useId();
  const [creating, setCreating] = useState(false);

  const { data: detail, isLoading, isError, refetch } = useProgetto(id);
  const updateMut = useUpdateProgetto(id);

  // ─── Anteprima PDF cross-step ──────────────────────────────────────────
  // L'utente può vedere il PDF in qualsiasi momento del wizard, non solo
  // allo Step PDF finale. Riduce sorprese in fase di invio cliente.
  const { previewPDF, isGenerating: isGeneratingPdf } = useSerramentoPDF();
  const { data: pdfTemplate, isLoading: loadingPdfTemplate, isError: templateError } = useTemplatePdf();
  const savedModel = useMemo<{ snapshot: ReturnType<typeof readSrQuoteModelSnapshot>; error: string | null }>(() => {
    try { return { snapshot: detail ? readSrQuoteModelSnapshot(detail.progetto.modello_snapshot, detail.progetto.company_id) : null, error: null }; }
    catch (error) { return { snapshot: null, error: error instanceof Error ? error.message : tr("Modello non leggibile") }; }
  }, [detail]);
  const modelId = isNew ? (isSrQuoteModelId(requestedModel) ? requestedModel : undefined) : savedModel.snapshot?.modelId;
  const modelDefinition = modelId ? findSerramentiTemplateModule(modelId) : null;
  // La stessa anagrafica del passo PDF, dell'azienda del preventivo: qui
  // mancava il logo chiaro e l'anteprima usciva diversa dal PDF scaricato.
  const { data: pdfCompany } = useAziendaPerPdf(detail?.progetto.company_id);

  // Il pannello a destra: la scheda dei dati o il PDF in tempo reale (la scelta resta per la prossima volta).
  // Dal 07/11/2026 di serie è il PDF vero, e la scelta è la stessa in tutti i preventivatori.
  const [modalitaPannello, impostaModalitaPannello] = useModalitaAnteprima();
  const pdfLive = modalitaPannello === "pdf";
  // Sotto i 1280 px la colonna non c'è: lì il PDF non si prepara.
  const colonnaVisibile = useColonnaAnteprimaVisibile();
  const impostaPdfLive = (v: boolean) => impostaModalitaPannello(v ? "pdf" : "veloce");

  // PDF anteprima è disponibile solo se il preventivo è salvato (ha id) e
  // ha almeno 1 serramento o accessorio nel BOM (altrimenti PDF vuoto).
  const hasContent = !!detail && (
    detail.serramenti.length > 0 || detail.accessori.length > 0
  );
  const canPreview = !isNew && hasContent && !isGeneratingPdf;

  // ─── Status workflow ──────────────────────────────────────────────────
  const currentStato: SrStatoProgetto = (detail?.progetto.stato as SrStatoProgetto) ?? "bozza";
  const statoMeta = STATI_LABEL[currentStato];
  const transizioniDisponibili = TRANSIZIONI_STATO[currentStato] ?? [];

  /** Cambia lo stato del preventivo via mutation immediata (no debounce:
   *  azione utente esplicita, feedback subito visibile). */
  const handleChangeStato = async (next: SrStatoProgetto) => {
    if (!id) return;
    try {
      // Patch immediata via update (bypass autosave debounce per UX snappy).
      await updateMut.mutateAsync({ stato: next });
      setLastSavedAt(new Date());
      const label = STATI_LABEL[next].label;
      toast.success(tr("Stato → {label}", { label: tr(label) }));
    } catch (e) {
      toast.error(tr("Impossibile cambiare stato"), {
        description: e instanceof Error ? e.message : tr("Errore sconosciuto"),
      });
    }
  };

  // Auto-expiry: se il preventivo è in stato "consegnato" o "in_valutazione"
  // e la validità è scaduta, proponiamo il flag "scaduto" all'utente.
  // (Non auto-cambiamo silenziosamente per evitare side-effect inattesi.)
  useEffect(() => {
    if (!detail?.progetto) return;
    const { stato, valido_fino_data } = detail.progetto;
    if (stato !== "consegnato" && stato !== "in_valutazione") return;
    if (!valido_fino_data) return;
    const scaduta = new Date(valido_fino_data).getTime() < Date.now();
    if (!scaduta) return;
    // One-shot suggestion via toast, no auto-mutation.
    const dismissKey = `sr-scaduto-toast-${id}`;
    if (sessionStorage.getItem(dismissKey)) return;
    sessionStorage.setItem(dismissKey, "1");
    toast.warning(tr("Preventivo scaduto"), {
      description: tr("La validità è scaduta il {data}. Vuoi marcarlo come \"scaduto\"?", { data: new Date(valido_fino_data).toLocaleDateString(intlCampo()) }),
      duration: 12_000,
      action: {
        label: tr("Marca scaduto"),
        onClick: () => void handleChangeStato("scaduto"),
      },
    });
  }, [detail?.progetto?.stato, detail?.progetto?.valido_fino_data, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const createMut = useCreateProgetto();
  const duplicaMut = useDuplicaProgetto();

  /** Duplica come nuova revisione: crea SR-xxx-r2/r3/... linked al parent.
   *  Naviga al nuovo progetto in stato bozza per editing immediato. */
  const handleDuplicateAsRevision = async () => {
    if (!id || !detail) return;
    try {
      const result = await duplicaMut.mutateAsync(id);
      toast.success(tr("Revisione {n} creata", { n: result.revision_number }), {
        description: tr("Nuovo codice: {codice}. Naviga per modificare.", { codice: result.newCode }),
      });
      navigate(`/azienda/serramenti/${result.newId}/modifica`);
    } catch (err) {
      // Error toast già gestito dal mutation onError
      console.error("[duplicate] failed", err);
    }
  };

  const pendingWrites = useIsMutating({ mutationKey: ["sr-progetto-autosave", id] });

  // Local form state — solo per i campi del progetto stesso
  const [form, setForm] = useState<Partial<SrProgettoRow>>({});
  /** Il modello dell'azienda per l'intervento, com'è adesso, pronto da congelare nel preventivo. */
  const modelloAttualeSr = async (companyId: string, modelId: SrQuoteModelId) => {
    const { loadLiveQuoteModuleTemplate } = await import('@/lib/preventivi/liveQuoteModuleTemplate');
    const source = await loadLiveQuoteModuleTemplate(companyId, 'serramenti', modelId);
    if (source.module !== 'serramenti') throw new Error('Modello Serramenti non disponibile.');
    return makeSrQuoteModelSnapshot(companyId, modelId, source.template);
  };
  const newQuoteInput = async (): Promise<Partial<SrProgettoRow>> => {
    const input = { ...form, tipo_intervento: (form.tipo_intervento as SrTipoIntervento) ?? "sostituzione" };
    if (!requestedModel) return input;
    if (!isSrQuoteModelId(requestedModel) || !modelSupport.supported || !effectiveCompany?.id) {
      throw new Error(tr("Questo modello non è ancora collegato al salvataggio. Usa il preventivatore generale oppure completa l'attivazione."));
    }
    if (loadingPdfTemplate || templateError) throw new Error(tr("Attendi il caricamento del modello aziendale prima di creare il preventivo."));
    const snapshot = await modelloAttualeSr(effectiveCompany.id, requestedModel);
    const definition = findSerramentiTemplateModule(requestedModel)!;
    return { ...srModelProjectDefaults(snapshot), intervento_titolo: definition.title, intervento_sintesi: definition.summary,
      ...input, modello_snapshot: snapshot };
  };
  const [dirty, setDirty] = useState(false);
  /** I campi toccati e non ancora salvati: l'autosave manda solo questi. */
  const modificheRef = useRef<ModificheInSospeso<SrProgettoRow>>(new Map());
  /** I salvataggi partono in fila: uno più vecchio non arriva mai dopo uno più nuovo. */
  const codaSalvataggiRef = useRef<Promise<void>>(Promise.resolve());
  /** I campi che l'utente ha toccato in questa sessione: i soli per cui il modulo comanda sulla copia salvata. */
  const [campiToccati, setCampiToccati] = useState<ReadonlySet<keyof SrProgettoRow>>(() => new Set());
  const segnaToccato = (campo: keyof SrProgettoRow) =>
    setCampiToccati((prima) => (prima.has(campo) ? prima : new Set(prima).add(campo)));
  /** Timestamp ultimo salvataggio riuscito (usato per indicator "Salvato Xs fa"). */
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  /** Tick di refresh ogni 10s per aggiornare il "Salvato Xs fa" in header. */
  const [, setSavedTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSavedTick((x) => x + 1), 10_000);
    return () => clearInterval(t);
  }, []);

  // ─── localStorage backup per crash recovery ─────────────────────────────
  // Ogni onChange scrive in LS i campi toccati prima ancora del save al server.
  // Se l'utente chiude la tab o il browser crasha durante il debounce, al
  // prossimo mount possiamo proporre il restore.
  const LS_KEY = id ? `sr-autosave-progetto-${id}` : null;

  // Sync form con dati server al primo load / cambio progetto.
  // Null-safe contro flicker tra refetch (detail può diventare temporaneamente
  // undefined durante invalidate → poi torna).
  useEffect(() => {
    if (detail?.progetto) {
      setForm(detail.progetto);
      setCampiToccati(new Set());
      modificheRef.current.clear();
      setDirty(false);
      setLastSavedAt(new Date(detail.progetto.updated_at ?? Date.now()));
    }
  }, [detail?.progetto?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Recovery prompt al mount ──────────────────────────────────────────
  // Se LS ha dati per questo progetto più recenti di server (es. user ha
  // chiuso la tab durante un edit), proponiamo il restore.
  const didCheckRecoveryRef = useRef(false);
  useEffect(() => {
    if (didCheckRecoveryRef.current) return;
    if (!LS_KEY || !detail?.progetto) return;
    didCheckRecoveryRef.current = true;
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const cached = JSON.parse(raw) as { modifiche?: Partial<SrProgettoRow>; timestamp: number };
      const serverUpdated = new Date(detail.progetto.updated_at ?? 0).getTime();
      // LS più recente del server di almeno 5 secondi → significa cambio non
      // ancora persistito. Sotto la soglia: probabile residuo già salvato.
      // Una copia senza `modifiche` è il modulo intero salvato dalla versione di
      // prima: recuperarla riporterebbe indietro stato e firma, quindi si scarta.
      const modifiche = cached.modifiche;
      if (modifiche && cached.timestamp > serverUpdated + 5000) {
        const ageMin = Math.round((Date.now() - cached.timestamp) / 60_000);
        toast.info(tr("Trovate modifiche non salvate"), {
          description: ageMin === 0 ? tr("Modifiche di pochi secondi fa. Recuperarle?") : tr("Modifiche di {n} minuto/i fa. Recuperarle?", { n: ageMin }),
          duration: 15_000,
          action: {
            label: tr("Recupera"),
            onClick: () => {
              for (const campo of Object.keys(modifiche) as Array<keyof SrProgettoRow>) {
                segnaModifica(modificheRef.current, campo, modifiche[campo]);
                segnaToccato(campo);
              }
              setForm((prev) => ({ ...prev, ...modifiche }));
              setDirty(true);
              toast.success(tr("Modifiche ripristinate. Salvataggio in corso…"));
            },
          },
          cancel: {
            label: tr("Scarta"),
            onClick: () => {
              if (LS_KEY) localStorage.removeItem(LS_KEY);
            },
          },
        });
      } else {
        // LS obsoleto rispetto a server → pulizia silenziosa.
        localStorage.removeItem(LS_KEY);
      }
    } catch (e) {
      console.warn("[serramenti] LS recovery check failed", e);
    }
  }, [LS_KEY, detail?.progetto?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pre-popola da CRM quando si arriva con ?contact_id=… (eventualmente
  // accompagnato da ?opportunity_id=…). Fa la fetch del contatto e, se
  // disponibile, dell'opportunità per riempire anche il titolo intervento.
  // Si esegue UNA SOLA VOLTA per nuovo preventivo, e solo se form è vuoto.
  const didPrefillFromUrlRef = useRef(false);
  useEffect(() => {
    if (!isNew) return;
    if (didPrefillFromUrlRef.current) return;
    if (!urlContactId && !urlOpportunityId) return;
    didPrefillFromUrlRef.current = true;
    (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sb = (await import("@/integrations/supabase/client")).supabase as any;
        const patch: Partial<SrProgettoRow> = {};
        if (urlContactId) {
          const { data: c } = await sb
            .from("marketing_contacts")
            .select("id, first_name, last_name, email, phone, address, city, province, postal_code, fiscal_code")
            .eq("id", urlContactId)
            .maybeSingle();
          if (c) {
            patch.cliente_id = c.id;
            patch.cliente_nome = c.first_name ?? null;
            patch.cliente_cognome = c.last_name ?? null;
            patch.cliente_email = c.email ?? null;
            patch.cliente_telefono = c.phone ?? null;
            patch.cliente_indirizzo = c.address ?? null;
            patch.cliente_citta = c.city ?? null;
            patch.cliente_provincia = c.province ?? null;
            patch.cliente_cap = c.postal_code ?? null;
            // Un preventivo nuovo parte con i lavori allo stesso indirizzo del cliente.
            patch.cantiere_indirizzo = c.address ?? null;
            patch.cantiere_citta = c.city ?? null;
            patch.cantiere_provincia = c.province ?? null;
            patch.cantiere_cap = c.postal_code ?? null;
            patch.cliente_codice_fiscale = c.fiscal_code ?? null;
            // Privato o azienda, dal contatto (30/10/2026).
            patch.cliente_tipo = c.company_name?.trim() || c.vat_number?.trim() ? "azienda" : "privato";
            patch.cliente_ragione_sociale = c.company_name?.trim() || null;
            patch.cliente_partita_iva = c.vat_number?.trim() || null;
          }
        }
        if (urlOpportunityId) {
          patch.opportunita_id = urlOpportunityId;
          const { data: opp, error: oppError } = await sb
            .from("marketing_opportunities")
            .select("id, name")
            .eq("id", urlOpportunityId)
            .maybeSingle();
          if (oppError) console.warn("[serramenti] opportunità non letta", oppError.message);
          // Solo il nome: le note dell'opportunità sono interne e la sintesi si stampa sul preventivo.
          if (opp?.name) patch.intervento_titolo = opp.name;
        }
        setForm((prev) => ({ ...prev, ...patch }));
        setDirty(Object.keys(patch).length > 0);
      } catch (e) {
        console.warn("[serramenti] prefill from URL failed", e);
      }
    })();
  }, [isNew, urlContactId, urlOpportunityId]);

  // Auto-advance Step 1 → Step 2 dopo creazione iniziale.
  // Si attiva UNA SOLA VOLTA per sessione di editing: subito dopo il primo
  // load del progetto. Su refresh successivi (anche con cliente_nome già
  // popolato) l'utente resta dove sta, e può tornare allo Step 1 liberamente.
  const didAutoAdvanceRef = useRef(false);
  useEffect(() => {
    if (didAutoAdvanceRef.current) return;
    if (!id || !detail?.progetto) return;
    didAutoAdvanceRef.current = true;
    // Flusso "Avvia con Silvio AI": resta sul Contatto, l'assistente si apre da solo.
    if (urlStartAi) return;
    const hasStep1Data = detail.progetto.cliente_nome || detail.progetto.cliente_cognome;
    if (currentStep === "cliente" && hasStep1Data) {
      setCurrentStep("immobile");
    }
    // Volutamente non includiamo detail.progetto in deps: il ref guard sopra
    // garantisce single-fire per sessione → exhaustive-deps non si applica.
  }, [detail?.progetto?.id, id, currentStep]); // eslint-disable-line react-hooks/exhaustive-deps

  const onChange = <K extends keyof SrProgettoRow>(key: K, value: SrProgettoRow[K]) => {
    segnaModifica(modificheRef.current, key, value);
    segnaToccato(key);
    setForm((prev) => ({ ...prev, [key]: value }));
    // LS backup sincrono dei campi toccati: se l'utente chiude la tab prima
    // dell'autosave, al prossimo mount si propone il recupero.
    if (LS_KEY) {
      try {
        const { patch } = modificheDaSalvare(modificheRef.current);
        localStorage.setItem(LS_KEY, JSON.stringify({ modifiche: patch, timestamp: Date.now() }));
      } catch (e) {
        // QuotaExceededError raro ma possibile: best-effort
        console.warn("[serramenti] LS backup failed", e);
      }
    }
    setDirty(true);
  };

  // ─── Autosave debounced ────────────────────────────────────────────────
  // Salvataggio automatico 2 secondi dopo l'ultima modifica, se il progetto
  // esiste (per isNew il primo «Salva» crea l'id). Si salvano solo i campi
  // toccati: rimandare il modulo caricato all'apertura riportava indietro lo
  // stato cambiato dal menu e cancellava la firma arrivata dal cliente.
  const salvaModifiche = (): Promise<void> => {
    const salvataggio = codaSalvataggiRef.current
      .catch(() => {})
      .then(async () => {
        if (modificheRef.current.size === 0) return;
        const { patch, versioni } = modificheDaSalvare(modificheRef.current);
        await updateMut.mutateAsync(patch);
        // Restano da salvare solo i campi cambiati di nuovo mentre si salvava.
        confermaSalvate(modificheRef.current, versioni);
        setLastSavedAt(new Date());
        if (modificheRef.current.size === 0) {
          setDirty(false);
          if (LS_KEY) localStorage.removeItem(LS_KEY);
        }
      });
    codaSalvataggiRef.current = salvataggio;
    return salvataggio;
  };

  useEffect(() => {
    if (isNew || !id || !dirty) return;
    const timer = window.setTimeout(() => {
      // L'errore lo mostra la mutation: i campi restano da salvare e si riprova
      // alla modifica successiva o con «Salva e continua».
      salvaModifiche().catch(() => {});
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [form, dirty, id, isNew]); // eslint-disable-line react-hooks/exhaustive-deps

  // Uscita dalla pagina: l'autosave parte due secondi dopo l'ultima modifica, e lasciando il preventivo prima
  // (la freccia indietro, un altro menu) il suo timer veniva tolto e la modifica restava solo nella copia di
  // recupero del browser. Alla chiusura del wizard si salva quello che resta da salvare.
  const salvaPrimaDiUscireRef = useRef<() => void>(() => {});
  useEffect(() => {
    salvaPrimaDiUscireRef.current = () => {
      if (isNew || !id || modificheRef.current.size === 0) return;
      salvaModifiche().catch(() => {});
    };
  });
  useEffect(() => () => salvaPrimaDiUscireRef.current(), []);

  // Beforeunload guard
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty || pendingWrites > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, pendingWrites]);

  // ─── Totali sul preventivo ─────────────────────────────────────────────
  // Totale, pezzi e m² stanno sulla riga del preventivo: li leggono l'elenco,
  // le opportunità e la pagina del cliente. Seguono le posizioni in qualunque
  // passo si sia; prima si aggiornavano solo aprendo Economia, e l'elenco
  // mostrava «0 pezzi» su preventivi pieni.
  const { iva_percentuale, sconto_percentuale, sconto_importo, prezzo_manuale } = form;
  const totaliCalcolati = useMemo(
    () => (detail ? totaliDelPreventivo(detail, { iva_percentuale, sconto_percentuale, sconto_importo, prezzo_manuale }) : null),
    [detail, iva_percentuale, sconto_percentuale, sconto_importo, prezzo_manuale],
  );
  useEffect(() => {
    // Solo col modulo già allineato al preventivo aperto: prima sembrerebbe tutto cambiato.
    if (isNew || !totaliCalcolati || !form.id || form.id !== detail?.progetto.id) return;
    const cambiati = totaliCambiati(form, totaliCalcolati);
    if (Object.keys(cambiati).length === 0) return;
    // Si scrivono come una modifica del modulo, subito dopo il render, e partono
    // con l'autosave.
    const timer = window.setTimeout(() => {
      for (const campo of Object.keys(cambiati) as Array<keyof typeof cambiati>) {
        onChange(campo, cambiati[campo] as SrProgettoRow[typeof campo]);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [totaliCalcolati, form.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // La detrazione segue il totale in ogni passo: lo step Economia la riscrive solo mentre è aperto, e dopo una
  // modifica delle posizioni da un altro passo restava sul totale di prima (la leggono il PDF, la pagina del
  // cliente e l'elenco). Stesso conto di Economia: totale IVA inclusa, massimale, aliquota scelta.
  useEffect(() => {
    if (isNew || !totaliCalcolati || !form.id || form.id !== detail?.progetto.id) return;
    const calcolata = detrazioneDelPreventivo(form.detrazione_aliquota, totaliCalcolati.totale_max);
    if (!calcolata) return;
    const cambiata = detrazioneCambiata(form, calcolata);
    if (Object.keys(cambiata).length === 0) return;
    const timer = window.setTimeout(() => {
      for (const campo of Object.keys(cambiata) as Array<keyof typeof cambiata>) {
        onChange(campo, cambiata[campo] as SrProgettoRow[typeof campo]);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [totaliCalcolati, form.detrazione_aliquota, form.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Il preventivo come si vede sullo schermo, per ciò che si apre da un pulsante (PDF, invio al cliente): la copia
  // salvata più i campi toccati e non ancora scritti. L'autosave parte due secondi dopo l'ultima modifica e,
  // se il salvataggio fallisce, non parte affatto: il PDF generato dalla sola copia salvata usciva senza la modifica.
  const detailSulloSchermo = useMemo(
    () => (detail ? { ...detail, progetto: conLeModificheDelModulo(detail.progetto, form, campiToccati) } : undefined),
    [detail, form, campiToccati],
  );

  const handlePreviewClick = () => {
    if (!detail) return;
    // Il PDF di quello che si vede, non della copia salvata due secondi fa (vedi sopra).
    void previewPDF({ detail: detailSulloSchermo ?? detail, template: pdfTemplate ?? null, company: pdfCompany ?? null, useFreshTemplate: true });
  };

  const saveProgetto = async (opzioni?: OpzioniAvviso): Promise<boolean> => {
    if (!id) return false;
    try {
      await salvaModifiche();
      return true;
    } catch (e) {
      // L'avviso «Salvataggio fallito» lo dà già la mutation (useUpdateProgetto). Dalla freccia «Esci» lo si rifà con in più
      // «Esci comunque» (stesso id: sostituisce il primo): le modifiche restano a video e nella copia di recupero di questo dispositivo.
      if (opzioni?.esciComunque) avvisaSalvataggioFallito(e, { ...opzioni, conCopiaDiRecupero: true });
      return false;
    }
  };

  // Dalla freccia: un preventivo già creato salva ORA ciò che resta da salvare e si esce solo se il salvataggio riesce (altrimenti
  // si resta qui, con il motivo e le modifiche al sicuro, e l'avviso offre «Esci comunque»: se il salvataggio fosse rifiutato SEMPRE,
  // un account bloccato o un permesso tolto, dal preventivo non si uscirebbe più). Un preventivo nuovo con dati chiede se tenerlo
  // come bozza. La rete di sicurezza per le altre uscite (menu, «indietro» del browser) è salvaPrimaDiUscireRef.
  const esci = async () => {
    if (isNew && dirty) { setExitDialogOpen(true); return; }
    const vaiAllElenco = () => navigate("/azienda/marketing/preventivi");
    if (!isNew && (dirty || pendingWrites > 0)) {
      if (!(await saveProgetto({ esciComunque: vaiAllElenco }))) return;
    }
    vaiAllElenco();
  };

  // ─── Anteprima live a destra ─────────────────────────────────────────────
  // Il preventivo come lo vede il cliente (o l'impresa, con costi e margine), che
  // si ricalcola a ogni tasto. «PDF vero» è il documento definitivo (esiste già:
  // AnteprimaPdfLive). L'impresa la vede solo chi può vedere i margini: la stessa
  // regola dello step Economia.
  const permissions = usePermissions();
  // Da computer lo stato è uno solo, a destra: queste mosse stanno nel suo menu. Vinto, perso e riapri ci sono già.
  const statoInAlto = permissions.canEditPreventivi && !permissions.solaLettura;
  const altreMosse = [
    ...(["accettato", "rifiutato"].includes(currentStato) ? [] : transizioniDisponibili.filter((m) => !["accettato", "rifiutato", "da_consegnare"].includes(m.next)))
      .map((m) => ({ chiave: m.next, nome: tr(m.label), onSelect: () => { void handleChangeStato(m.next); } })),
    ...(currentStato === "archiviato" ? [] : [{ chiave: "archiviato", nome: tr("Archivia"), onSelect: () => { void handleChangeStato("archiviato"); } }]),
  ];
  const puoVedereImpresa = permissions.canViewMargins || permissions.canViewCosts;
  const [vistaAnteprima, setVistaAnteprima] = useState<VistaAnteprima>("cliente");
  const [anteprimaNascosta, impostaAnteprimaNascosta] = useAnteprimaNascosta();
  const [anteprimaMobileAperta, setAnteprimaMobileAperta] = useState(false);
  const vistaImpresa = puoVedereImpresa && vistaAnteprima === "impresa";
  const { costoPosizione } = useCostoPosizioneListino(id, detail, vistaImpresa);
  const datiAnteprima = useMemo(
    () => anteprimaSerramenti(form, detail, {
      emittente: pdfCompany?.ragione_sociale ?? effectiveCompany?.name ?? null,
      costoPosizione: vistaImpresa ? costoPosizione : undefined,
    }),
    [form, detail, pdfCompany?.ragione_sociale, effectiveCompany?.name, vistaImpresa, costoPosizione],
  );
  const totaleTesto = datiAnteprima.totaleDocumento != null ? formattaEuro(datiAnteprima.totaleDocumento, 2) : null;

  // Cambiando passo si riparte dall'alto: il contenitore che scorre è <main>, non la finestra.
  const primoPassoRef = useRef(true);
  useEffect(() => {
    if (primoPassoRef.current) { primoPassoRef.current = false; return; }
    document.getElementById("main-content")?.scrollTo?.({ top: 0 });
  }, [currentStep]);

  /** Formatta "Salvato Xs fa" per l'header. Funzione (non useMemo) perché
   *  Date.now() non è una dependency stabile; il re-render è triggered dal
   *  savedTick interval ogni 10s, e la funzione viene rieseguita inline in JSX. */
  const formatLastSaved = (): string | null => {
    if (!lastSavedAt) return null;
    const seconds = Math.floor((Date.now() - lastSavedAt.getTime()) / 1000);
    if (seconds < 5) return tr("Salvato adesso");
    if (seconds < 60) return tr("Salvato {seconds}s fa", { seconds });
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return tr("Salvato {minutes}min fa", { minutes });
    return tr("Salvato alle {ora}", { ora: lastSavedAt.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" }) });
  };

  const statoSalvataggio: StatoSalvataggio = isNew
    ? "nuovo"
    : (updateMut.isPending || pendingWrites > 0) ? "salvando"
    : dirty ? "modifiche"
    : "salvato";
  const barraPdfCompatta = currentStep === "pdf" && Boolean(id && detail) && statoSalvataggio === "salvato";

  const handleSaveAndContinue = async () => {
    // Caso 1: nuovo progetto — crea passando TUTTO il form, non solo 4 campi.
    // Bug fix: prima i campi cliente_indirizzo/cap/telefono/email/provincia ecc.
    // inseriti nello Step 1 venivano persi alla creazione.
    if (isNew) {
      setCreating(true);
      try {
        const created = await createMut.mutateAsync(await newQuoteInput());
        navigate(`/azienda/serramenti/${created.id}/modifica`, { replace: true });
      } catch (error) {
        toast.error(tr("Preventivo non creato"), { description: error instanceof Error ? error.message : tr("Riprova.") });
      } finally {
        setCreating(false);
      }
      return;
    }

    // Caso 2: progetto esistente — salva e advance
    if (!id) return;
    const ok = await saveProgetto();
    if (!ok) return;
    const idx = SR_WIZARD_STEPS.findIndex((s) => s.key === currentStep);
    if (idx >= 0 && idx < SR_WIZARD_STEPS.length - 1) {
      setCurrentStep(SR_WIZARD_STEPS[idx + 1].key);
    } else {
      toast.success(tr("Preventivo salvato"));
    }
  };

  /** Flusso "Avvia con Silvio AI" dal primo step (preventivo nuovo): crea il
   *  progetto anche con dati minimi e ci ritorna con ?ai=1, così l'assistente
   *  si apre da solo sul Contatto (foto / voce / testo → bozza preventivo). */
  const handleCreateAndStartAi = async () => {
    if (!isNew) return;
    setCreating(true);
    try {
      const created = await createMut.mutateAsync(await newQuoteInput());
      navigate(`/azienda/serramenti/${created.id}/modifica?ai=1`, { replace: true });
    } catch (e) {
      toast.error(tr("Non riesco ad avviare Silvio AI"), {
        description: e instanceof Error ? e.message : tr("Riprova tra qualche secondo."),
      });
    } finally {
      setCreating(false);
    }
  };

  // Click su step — navigazione FLUIDA: con l'autosave attivo salviamo al volo
  // e passiamo allo step richiesto, senza interrompere con un modale "Modifiche
  // non salvate" (attrito inutile: i dati vengono comunque salvati). Coerente
  // col bottone "Salva e continua" del footer. Se il salvataggio fallisce
  // resta sullo step corrente e mostra il toast d'errore.
  const handleStepClick = async (target: SrWizardStep) => {
    if (target === currentStep) return;
    if (isNew) return; // in new mode lo step laterale è disabled
    if (dirty) {
      const ok = await saveProgetto();
      if (!ok) return;
    }
    setCurrentStep(target);
  };

  const handleBack = () => {
    const idx = currentStepIndex;
    if (idx > 0) handleStepClick(SR_WIZARD_STEPS[idx - 1].key);
  };

  const currentStepIndex = useMemo(
    () => SR_WIZARD_STEPS.findIndex((s) => s.key === currentStep),
    [currentStep],
  );

  if (!isNew && isLoading) {
    return (
      <div className="container mx-auto p-4 max-w-4xl space-y-3">
        <Skeleton className="h-12" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  // Error state con retry: prima se la query falliva l'utente vedeva
  // solo l'header del wizard senza children (perche' tutti gli step
  // sono condizionati a `id && detail`) -> percepito come bug/freeze.
  if (!isNew && (isError || (!isLoading && !detail))) {
    return (
      <div className="container mx-auto p-4 max-w-4xl">
        <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-rose-800">
            {tr("Impossibile caricare questo preventivo.")}
          </p>
          <p className="text-xs text-muted-foreground">
            {tr("Il preventivo potrebbe essere stato eliminato o c'è un problema di connessione.")}
          </p>
          <div className="flex items-center gap-2 justify-center flex-wrap">
            <Button size="sm" variant="outline" onClick={() => refetch()} className="gap-1">
              <Loader2 className="h-3.5 w-3.5" /> {tr("Riprova")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate("/azienda/marketing/preventivi")} className="gap-1">
              <ArrowLeft className="h-3.5 w-3.5" /> {tr("Torna ai preventivi")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (savedModel.error || (isNew && requestedModel && !isSrQuoteModelId(requestedModel))) {
    return <div className="mx-auto max-w-3xl space-y-4 p-6" role="alert">
      <h1 className="text-xl font-semibold">{modelSupport.isLoading ? tr("Verifica del modello…") : tr("Collegamento del modello da completare")}</h1>
      <p className="text-sm text-muted-foreground">{savedModel.error ?? tr("Il modello PDF è disponibile nelle impostazioni, ma il salvataggio del modello nel preventivo non è ancora attivo. Nessuna offerta è stata creata.")}</p>
      <Button onClick={() => navigate("/azienda/marketing/preventivi?tab=moduli&area=serramenti")}>{tr("Torna ai modelli")}</Button>
      {isNew && <Button variant="outline" onClick={() => {
        const context = new URLSearchParams();
        for (const key of ["contact_id", "opportunity_id"]) { const value = searchParams.get(key); if (value) context.set(key, value); }
        navigate(`/azienda/serramenti/nuovo?${context}`);
      }}>{tr("Usa il preventivatore generale")}</Button>}
    </div>;
  }

  const modelloDelPreventivo = detail ? (
    <ModelloDelPreventivo
      tabella="sr_progetti"
      interventi={SR_OPERATIONAL_MODELS.map((m) => ({ id: m, title: findSerramentiTemplateModule(m)?.title ?? m }))}
      progetto={detail.progetto}
      snapshot={savedModel.snapshot}
      costruisci={(companyId, m) => modelloAttualeSr(companyId, m.id as SrQuoteModelId)}
      onAggiornato={refetch}
    />
  ) : null;

  const statoSr = <>
              {/* Status badge azionabile: click → dropdown con transizioni
                  consentite. Le azioni cambiano in base allo stato corrente
                  (es. da "consegnato" → Accettato/Rifiutato/In valutazione). */}
              {!isNew && detail && transizioniDisponibili.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      // tap-compact: senza, la regola dei 44px lo gonfiava a un riquadro giallo alto il doppio.
                      className={`${statoInAlto ? "md:hidden" : ""} tap-compact text-[10px] h-5 px-1.5 rounded border inline-flex items-center gap-0.5 hover:opacity-80 transition-opacity max-md:order-2 max-md:h-6 max-md:rounded-full max-md:px-2 max-md:text-[11px] ${statoMeta.className}`}
                      title={tr("Cambia stato preventivo")}
                    >
                      {tr(statoMeta.label)}
                      <ChevronDown className="h-2.5 w-2.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    <div className="px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground font-medium border-b">
                      {tr("Cambia stato")}
                    </div>
                    {transizioniDisponibili.map((t, idx) => (
                      <DropdownMenuItem
                        key={t.next}
                        onClick={() => void handleChangeStato(t.next)}
                        className="text-xs"
                      >
                        {tr(t.label)}
                        {idx === 0 && transizioniDisponibili.length > 2 && (
                          <span className="ml-auto text-[9px] text-muted-foreground">{tr("consigliato")}</span>
                        )}
                      </DropdownMenuItem>
                    ))}
                    {currentStato !== "archiviato" && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => void handleChangeStato("archiviato")}
                          className="text-xs text-muted-foreground"
                        >
                          {tr("Archivia")}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : !isNew && detail ? (
                <Badge variant="outline" className={`${statoInAlto ? "md:hidden" : ""} text-[10px] max-md:order-2 max-md:text-[11px] ${statoMeta.className}`}>
                  {tr(statoMeta.label)}
                </Badge>
              ) : null}
  </>;
  const revisioneSr = <>
              {/* Badge revisione: visibile solo se revision_number > 1
                  (es. "Rev. 2"). Click → toast info su parent_id (utente
                  capisce che esiste una versione precedente). */}
              {!isNew && detail && detail.progetto.revision_number > 1 && (
                <Badge
                  variant="outline"
                  className="text-[10px] border-violet-300 bg-violet-50 text-violet-700 max-md:order-2"
                  title={
                    detail.progetto.parent_id
                      ? tr("Revisione {n} di un preventivo precedente", { n: detail.progetto.revision_number ?? "" })
                      : tr("Revisione {n}", { n: detail.progetto.revision_number ?? "" })
                  }
                >
                  <GitBranch className="h-2.5 w-2.5 mr-0.5" />
                  {tr("Rev.")} {detail.progetto.revision_number}
                </Badge>
              )}
  </>;
  const salvataggioSr = <>
              {(updateMut.isPending || pendingWrites > 0) ? (
                <span className="text-[10px] text-muted-foreground flex items-center gap-1 max-md:order-5 max-md:text-xs md:hidden">
                  <Loader2 className="h-3 w-3 animate-spin" /> {tr("Salvataggio…")}
                </span>
              ) : dirty ? (
                <span className="text-[10px] text-amber-600 max-md:order-5 max-md:text-xs md:hidden" title={tr("Le modifiche verranno salvate automaticamente entro 2 secondi")}>
                  ● {tr("Modifiche non salvate")}
                </span>
              ) : null}
  </>;
  const azioniSr = <>
          {!isNew && detail && <StatoCommercialeModulo companyId={detail.progetto.company_id} modulo="sr" progettoId={detail.progetto.id} statoProgetto={detail.progetto.stato} onCambiato={() => void refetch()} altre={altreMosse} />}
          {modelloDelPreventivo}
          {/* Duplica come revisione: crea copia del preventivo come nuova
              revisione (parent_id linked). Utile per "Cliente vuole 3 offerte
              base/medio/premium" senza ri-creare tutto da zero. */}
          {!isNew && detail && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleDuplicateAsRevision()}
              disabled={duplicaMut.isPending}
              className="hidden md:inline-flex h-9 gap-1.5 border-violet-300 text-violet-700 hover:bg-violet-50"
              title={tr("Crea una nuova revisione del preventivo (es. variante per il cliente)")}
            >
              {duplicaMut.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span className="hidden lg:inline">{tr("Nuova revisione")}</span>
              <span className="lg:hidden">{tr("Rev")}</span>
            </Button>
          )}
          {/* Anteprima PDF veloce: sempre presente nell'header sticky.
              Permette al commerciale di vedere come apparirà il PDF cliente
              SENZA dover navigare allo Step finale. Disable se preventivo
              nuovo (no id) o BOM vuoto (PDF sarebbe inutile). */}
          {!isNew && (
            <Button
              variant="outline"
              size="sm"
              onClick={handlePreviewClick}
              disabled={!canPreview}
              className="hidden lg:inline-flex h-9 gap-1.5 border-orange-300 text-orange-700 hover:bg-orange-50"
              title={
                !hasContent
                  ? tr("Aggiungi almeno un serramento o accessorio per vedere l'anteprima")
                  : isGeneratingPdf
                  ? tr("Generazione PDF in corso...")
                  : tr("Apri anteprima PDF in nuova finestra")
              }
            >
              {isGeneratingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
              <span className="hidden md:inline">{tr("Anteprima PDF")}</span>
              <span className="md:hidden">PDF</span>
            </Button>
          )}
  </>;
  return (
    // -m: il guscio va a bordo pagina (annulla il padding del contenitore che scorre). Al passo PDF da telefono la barra
    // di invio è fissa: sotto il contenuto serve lo spazio per non coprirne la fine.
    <div className={cn("preventivo-touch flex min-h-full flex-col bg-slate-50", BORDI_GUSCIO, barraPdfCompatta && RISERVA_BARRA_INVIO_TELEFONO)}>
      {/* ── Riprendi bozza: su "nuovo", se esiste una bozza propria ── */}
      <AlertDialog open={Boolean(isNew && !requestedModel && ultimaBozza && !resumeDismissed)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Hai un preventivo in bozza")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <p className="mb-2">{tr("Vuoi riprendere da dove eri rimasto?")}</p>
                <div className="rounded-lg border bg-slate-50 p-3 text-sm text-slate-700 space-y-0.5">
                  <p className="font-semibold text-slate-900">{ultimaBozza?.code ?? tr("Bozza")}</p>
                  {(ultimaBozza?.cliente_nome || ultimaBozza?.cliente_cognome) && (
                    <p>{[ultimaBozza?.cliente_nome, ultimaBozza?.cliente_cognome].filter(Boolean).join(" ")}</p>
                  )}
                  {ultimaBozza?.updated_at && (
                    <p className="text-xs text-muted-foreground">{tr("Ultima modifica {data}", { data: new Date(ultimaBozza.updated_at).toLocaleString(intlCampo(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) })}</p>
                  )}
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setResumeDismissed(true)}>{tr("Nuovo da zero")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => navigate(`/azienda/serramenti/${ultimaBozza!.id}/modifica`)}>
              {tr("Riprendi bozza")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Uscita con dati non salvati: salva bozza? ── */}
      <AlertDialog open={exitDialogOpen} onOpenChange={setExitDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Salvare come bozza?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("I dati inseriti verranno salvati come bozza: la ritroverai nella lista e al prossimo \"Nuovo preventivo\".")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Continua a compilare")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-slate-500 hover:bg-slate-600"
              onClick={() => navigate("/azienda/marketing/preventivi")}
            >
              {tr("Esci senza salvare")}
            </AlertDialogAction>
            <AlertDialogAction
              onClick={async () => {
                try {
                  await createMut.mutateAsync(await newQuoteInput());
                  toast.success(tr("Bozza salvata — la ritrovi nella lista"));
                } catch (e) {
                  toast.error(tr("Salvataggio bozza fallito"), { description: e instanceof Error ? e.message : undefined });
                  return;
                }
                navigate("/azienda/marketing/preventivi");
              }}
            >
              {tr("Salva bozza ed esci")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Testata: codice, stato, cliente, salvataggio e azioni. Non è fissa: la barra delle fasi sotto sì. */}
      {telefono ? (
        <div className="px-3 pb-2 pt-3">
          <TestataScheda titolo={isNew ? modelDefinition?.title ?? tr("Nuovo preventivo") : detail?.progetto.code} azioni={azioniSr}
            indietro={{ etichetta: tr("Esci dal preventivo"), onClick: () => { void esci(); }, disabled: statoSalvataggio === "salvando" }}
            sotto={<>
              {statoSr}{revisioneSr}
              {detail?.progetto.cliente_nome && <span className="min-w-0 break-words">{[detail.progetto.cliente_nome, detail.progetto.cliente_cognome].filter(Boolean).join(" ")}</span>}
              {salvataggioSr}
            </>} />
        </div>
      ) : (
      <div className="border-b bg-white">
        <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          {/* Spenta mentre si salva: la freccia aspetta il salvataggio, e ogni clic in più ne metteva un altro in coda. */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => { void esci(); }}
            disabled={statoSalvataggio === "salvando"}
            className="h-10 w-10 shrink-0"
            aria-label={tr("Esci dal preventivo")}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap max-md:gap-y-0.5">
              <RectangleVertical className="h-4 w-4 text-orange-600 max-md:hidden" />
              <span className="font-semibold text-sm max-md:order-1 max-md:text-[15px]">
                {isNew ? modelDefinition?.title ?? tr("Nuovo preventivo") : detail?.progetto.code}
              </span>
              {detail?.progetto.cliente_nome && (
                <Badge variant="outline" className="text-[10px] max-md:order-4 max-md:border-0 max-md:p-0 max-md:text-xs max-md:font-normal max-md:text-muted-foreground">
                  {[detail.progetto.cliente_nome, detail.progetto.cliente_cognome].filter(Boolean).join(" ")}
                </Badge>
              )}
              {statoSr}
              {revisioneSr}
              {!isNew && modelDefinition && (
                <span className="w-0 flex-1 truncate text-xs text-muted-foreground max-lg:hidden" title={modelDefinition.title}>
                  {modelDefinition.title}
                </span>
              )}
              {/* Telefono: codice e stato sulla prima riga, cliente e salvataggio sotto. */}
              <span aria-hidden className="hidden h-0 basis-full max-md:order-3 max-md:block" />
              {/* Da computer il salvataggio lo dice il piede: qui resta solo da telefono, dove il piede non ha lo stato. */}
              {salvataggioSr}
            </div>
          </div>
          {azioniSr}
        </div>
      </div>
      )}
      {modelDefinition && isNew && !modelSupport.supported && (
        <p role="alert" className="mx-3 my-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm sm:mx-6">
          {modelSupport.isLoading ? tr("Verifica del salvataggio…") : tr("Attendi l’attivazione del database prima di compilare.")}
        </p>
      )}

      {/* Fissa in alto, col totale sempre in vista. Da telefono: pillole col nome corto. */}
      <BarraFasi
        className={cn("sticky z-30", STICKY_ALTO)}
        passi={SR_WIZARD_STEPS.map((p) => ({ key: p.key, label: tr(p.label), breve: ETICHETTA_BREVE_PASSO[p.key] ? tr(ETICHETTA_BREVE_PASSO[p.key]!) : undefined }))}
        corrente={currentStep}
        completati={new Set(SR_WIZARD_STEPS.filter((p) => p.key !== currentStep && isWizardStepComplete(p.key, form, detail)).map((p) => p.key))}
        conAvviso={new Set(SR_WIZARD_STEPS.filter((p, idx) => idx < currentStepIndex && (
          (p.key === "cliente" && !isWizardStepComplete("cliente", form, detail))
          || (p.key === "bom" && (!isWizardStepComplete("bom", form, detail) || righeSenzaPrezzo(datiAnteprima) > 0))
        )).map((p) => p.key))}
        bloccati={new Set(isNew ? SR_WIZARD_STEPS.slice(1).map((p) => p.key) : [])}
        onSelect={(key) => void handleStepClick(key as SrWizardStep)}
        totale={totaleTesto ? { valore: totaleTesto } : null}
        destra={
          <>
            {/* Sotto i 1280 px non c'è la colonna: l'anteprima si apre da qui. */}
            <Button variant="outline" size="sm" className={cn("min-h-11 gap-1.5 xl:hidden", barraPdfCompatta ? "md:max-lg:hidden" : "max-lg:hidden")} onClick={() => setAnteprimaMobileAperta(true)} aria-label={tr("Apri l'anteprima")} title={tr("Apri l'anteprima")}>
              <Eye className="h-4 w-4" /> <span className="hidden md:max-lg:inline">{tr("Anteprima")}</span>
            </Button>
            {/* Computer: se l'hai nascosta, da qui torna. */}
            {anteprimaNascosta && (
              <Button variant="outline" size="sm" className="hidden h-8 gap-1.5 xl:inline-flex" onClick={() => impostaAnteprimaNascosta(false)}>
                <Eye className="h-4 w-4" /> {tr("Mostra anteprima")}
              </Button>
            )}
          </>
        }
      />

      <CorpoPreventivatore
        anteprimaNascosta={anteprimaNascosta}
        anteprima={
          <PannelloAnteprima
            modalita={pdfLive && !isNew && detail ? "pdf" : "veloce"}
            onModalita={(m) => impostaPdfLive(m === "pdf")}
            pdfDisponibile={!isNew && !!detail}
            vista={vistaAnteprima}
            onVista={setVistaAnteprima}
            puoVedereImpresa={puoVedereImpresa}
            onNascondi={() => impostaAnteprimaNascosta(true)}
            nota={pdfLive && !isNew && detail
              ? tr("Il documento vero, come lo riceve il cliente: si rifà da solo mentre lavori.")
              : tr("Bozza visiva: cliente, cantiere e righe sono quelli che usano il PDF, il microsito del cliente e l'AI. Per il documento definitivo apri «PDF vero».")}
          >
            {pdfLive && !isNew && detail ? (
              <AnteprimaPdfLive
                attivo={colonnaVisibile && !anteprimaNascosta}
                payload={{
                  detail: { ...detail, progetto: { ...detail.progetto, ...form } as SrProgettoRow },
                  template: pdfTemplate ?? null,
                  company: pdfCompany ?? null,
                }}
              />
            ) : (
              <AnteprimaVeloce dati={datiAnteprima} vista={vistaImpresa ? "impresa" : "cliente"} />
            )}
          </PannelloAnteprima>
        }
      >
            {/* ErrorBoundary granulare per step: se uno step crasha (es. dato
                corrotto), gli altri step restano navigabili e l'utente vede
                un fallback con "Riprova" invece dell'app blank. */}
            <ErrorBoundary title={tr("Errore in questa sezione del preventivo")}>
            {currentStep === "cliente" && (
              <fieldset disabled={Boolean(isNew && requestedModel && !modelSupport.supported)} className="min-w-0">
              <StepCliente
                form={form}
                onChange={onChange}
                progettoId={id}
                detail={detail}
                isNew={isNew}
                creating={creating}
                onStartAi={handleCreateAndStartAi}
                autoOpenAi={urlStartAi && (!requestedModel || modelSupport.supported)}
                onGoToComposition={() => setCurrentStep("bom")}
              />
              </fieldset>
            )}
            {currentStep === "immobile" && (
              <div className="space-y-4">
                {/* Facoltativo: i problemi che il cliente ha detto, a un tocco. In cima perché è la prima cosa che si
                    ascolta; senza scelte il PDF resta quello di sempre. */}
                <EsigenzeCliente
                  className="mb-0"
                  valore={esigenzeDelPreventivo(form)}
                  onChange={(v) => onChange("esigenze", v.map((e) => ({ titolo: e.titolo, descrizione: e.descrizione ?? "" })))}
                  libreria={leggiEsigenze(pdfTemplate?.esigenze_default)}
                  dellaCasa={ESIGENZE_DI_SERIE_SERRAMENTI}
                  nelPdf="in prima pagina, sotto «Le tue esigenze»"
                  massimoNelPdf={ESIGENZE_NEL_PDF_SERRAMENTI}
                />
                <StepImmobile form={form} onChange={onChange} />
                {form.tipo_intervento !== "nuova_costruzione" && (modelId === "finestre" || modelId === "combinato" || !modelId) && <AnalisiInterventoEditor value={form.analisi_intervento} disabled={Boolean(form.firmato_il || form.stato === "accettato")} onChange={v => onChange("analisi_intervento", v)} />}
                {/* "Contenuti PDF" (soluzione, perché noi…) accorpato qui; le esigenze sono nella card in cima. */}
                <StepContenuti form={form} onChange={onChange} senzaEsigenze />
              </div>
            )}
            {currentStep === "bom" && id && detail && (
              <StepBom progettoId={id} detail={detail} modelId={modelId} />
            )}
            {currentStep === "accessori_foto" && id && detail && (
              <StepAccessori progettoId={id} detail={detail} />
            )}
            {currentStep === "economia" && id && detail && (
              <StepEconomia progettoId={id} detail={detail} form={form} onChange={onChange} onVaiAlPasso={(passo) => void handleStepClick(passo)} />
            )}
            {currentStep === "pdf" && id && detail && (
              <div className="space-y-4">
                <PdfDatiSalvatiGuard stato={statoSalvataggio}>
                  <StepPdf
                    progettoId={id}
                    detail={detailSulloSchermo ?? detail}
                    onIndietro={handleBack}
                    onVaiAlPasso={(passo) => void handleStepClick(passo)}
                    onCondizioni={(patch) => { for (const [k, v] of Object.entries(patch)) onChange(k as keyof SrProgettoRow, v as never); }}
                  />
                </PdfDatiSalvatiGuard>
                {/* Appuntamento, prossimi passi e note: facoltativi, quindi sotto e richiusi. Prima stavano in cima e
                    chi arrivava per scaricare il PDF doveva scorrere una pagina di campi che di solito restano vuoti. */}
                <Button type="button" variant="outline" className="min-h-11 w-full justify-between"
                  aria-expanded={notePdfAperte} aria-controls={notePdfId}
                  onClick={() => setNotePdfAperte((aperte) => !aperte)}>
                  <span className="flex min-w-0 items-baseline gap-2 text-left">
                    {tr("Appuntamento e note")}
                    <span className="truncate text-xs font-normal text-muted-foreground max-sm:hidden">{tr("facoltativi: appuntamento col consulente, prossimi passi, note per il cliente")}</span>
                  </span>
                  <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0", notePdfAperte && "rotate-180")} />
                </Button>
                <div id={notePdfId} className={cn(!notePdfAperte && "hidden")}>
                  <StepConsulenza form={form} onChange={onChange} />
                </div>
              </div>
            )}
            </ErrorBoundary>
      </CorpoPreventivatore>

      {/* Piede fisso. Su telefono sopra la barra in basso dell'app; al passo PDF la barra la disegna lo step: indietro · PDF · invia. */}
      <PiedePreventivatore
        className={cn(barraPdfCompatta && "max-md:hidden")}
        stato={<StatoDelSalvataggio stato={statoSalvataggio} testo={statoSalvataggio === "salvato" ? formatLastSaved() : null} />}
        telefono={<BottoneTotale valore={totaleTesto ?? "—"} onClick={() => setAnteprimaMobileAperta(true)} />}
      >
        <Button
          variant="outline"
          onClick={handleBack}
          disabled={currentStepIndex === 0}
          className="min-h-11 max-lg:w-11 max-lg:shrink-0 max-lg:px-0"
        >
          {/* Telefono: solo la freccia, il pulsante principale prende la riga. */}
          <ArrowLeft className="h-4 w-4 mr-1 max-lg:mr-0" /> <span className="max-lg:sr-only">{tr("Indietro")}</span>
        </Button>
        {!isNew && currentStepIndex < SR_WIZARD_STEPS.length - 1 && (
          <Button variant="outline" className="min-h-11 max-sm:px-2.5" onClick={() => { void saveProgetto(); }}
            disabled={statoSalvataggio === "salvando" || creating}>
            {tr("Salva")}
          </Button>
        )}
        <Button
          onClick={handleSaveAndContinue}
          disabled={updateMut.isPending || creating || Boolean(isNew && requestedModel && !modelSupport.supported)}
          aria-label={isNew ? tr("Crea e continua") : currentStepIndex === SR_WIZARD_STEPS.length - 1 ? tr("Salva") : tr("Salva e continua")}
          className="min-h-11 gap-1 bg-orange-500 hover:bg-orange-600 max-sm:px-2.5"
        >
          {(updateMut.isPending || creating) ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : currentStepIndex === SR_WIZARD_STEPS.length - 1 ? (
            <Save className="h-4 w-4" />
          ) : (
            <ArrowRight className="h-4 w-4 max-[380px]:hidden" />
          )}
          <span className="max-lg:hidden">{isNew ? tr("Crea e continua") :
            currentStepIndex === SR_WIZARD_STEPS.length - 1 ? tr("Salva") : tr("Salva e continua")}</span>
          <span className="lg:hidden">{currentStepIndex === SR_WIZARD_STEPS.length - 1 ? tr("Salva") : tr("Avanti")}</span>
        </Button>
      </PiedePreventivatore>

      {/* Sotto i 1280 px non c'è la colonna: l'anteprima sale dal basso. */}
      <AnteprimaMobile aperta={anteprimaMobileAperta} onApertaChange={setAnteprimaMobileAperta}>
        <PannelloAnteprima vista={vistaAnteprima} onVista={setVistaAnteprima} puoVedereImpresa={puoVedereImpresa}>
          <AnteprimaVeloce dati={datiAnteprima} vista={vistaImpresa ? "impresa" : "cliente"} />
        </PannelloAnteprima>
        {!isNew && (
          <Button variant="outline" size="sm" onClick={handlePreviewClick} disabled={!canPreview} className="mt-2 w-full gap-1.5">
            <Eye className="h-4 w-4" /> {tr("Apri il PDF")}
          </Button>
        )}
      </AnteprimaMobile>
    </div>
  );
}

// ─── Step inline (Cliente, Immobile, Esigenze) ──────────────────────────────

function StepCliente({
  form, onChange, progettoId, detail, onGoToComposition,
  isNew, creating, onStartAi, autoOpenAi,
}: {
  form: Partial<SrProgettoRow>;
  onChange: <K extends keyof SrProgettoRow>(key: K, value: SrProgettoRow[K]) => void;
  progettoId?: string;
  detail?: SrProgettoDetail;
  onGoToComposition?: () => void;
  isNew?: boolean;
  creating?: boolean;
  onStartAi?: () => void;
  autoOpenAi?: boolean;
}) {
  const tr = useT();
  const [pickerOpen, setPickerOpen] = useState(false);
  // L'indirizzo del cliente e quello dei lavori: di serie lo stesso, e il secondo segue il primo.
  const indirizzo = useIndirizzoLavori(form, (chiave, valore) => onChange(chiave, valore));
  const detailForAi = detail
    ? ({ ...detail, progetto: { ...detail.progetto, ...form, id:detail.progetto.id, company_id:detail.progetto.company_id,created_at:detail.progetto.created_at,updated_at:detail.progetto.updated_at } as SrProgettoRow })
    : undefined;

  // I dati cambiati qui tornano al contatto collegato, indirizzo del cliente compreso (07/11/2026).
  useAggiornaContattoDalPreventivo(form.cliente_id, {
    nome: form.cliente_nome, cognome: form.cliente_cognome, email: form.cliente_email, telefono: form.cliente_telefono,
    codiceFiscale: form.cliente_codice_fiscale, partitaIva: form.cliente_partita_iva, ragioneSociale: form.cliente_ragione_sociale,
    indirizzo: form.cliente_indirizzo, citta: form.cliente_citta, cap: form.cliente_cap, provincia: form.cliente_provincia,
  });

  // Dal popup «Seleziona cliente» (07/11/2026): un contatto si collega (cliente_id), un cliente compila i dati
  // senza collegarsi. Arrivano anche tipo di cliente e dati fiscali, che prima restavano da riscrivere.
  const handleSelectContact = (c: ClienteScelto) => {
    onChange("cliente_id", c.origine === "contatto" ? c.id : null);
    onChange("cliente_nome", c.nome);
    onChange("cliente_cognome", c.cognome);
    onChange("cliente_email", c.email);
    onChange("cliente_telefono", c.telefono);
    onChange("cliente_tipo", tipoDaScelta(c));
    onChange("cliente_ragione_sociale", c.ragioneSociale);
    onChange("cliente_codice_fiscale", c.codiceFiscale);
    onChange("cliente_partita_iva", c.partitaIva);
    indirizzo.impostaCliente({ indirizzo: c.indirizzo, citta: c.citta, cap: c.cap, provincia: c.provincia });
  };

  return (
    <SrCard
      title={tr("Contatto")}
      description={tr("Collega un contatto CRM o compila i dati cliente. Verranno usati nel PDF, nel microsito e nella bozza AI.")}
      icon={<User className="h-4 w-4" />}
    >
      {/* Silvio AI come prima azione su preventivo NUOVO: crea il progetto e
          apre subito l'assistente (foto/voce/testo → bozza). Su preventivo già
          creato, l'assistente compare nel riquadro più sotto. */}
      {isNew && onStartAi && (
        <div className="mb-3 rounded-md border border-orange-200 bg-gradient-to-r from-orange-50 to-white p-3 max-md:hidden">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-950">
                <Sparkles className="h-4 w-4 text-orange-500" /> {tr("Silvio AI — crea il preventivo")}
              </p>
              <p className="text-xs leading-relaxed text-slate-600 max-md:hidden">
                {tr("Scatta una foto del rilievo, detta a voce o scrivi cosa serve: Silvio prepara la bozza. Premendo qui creiamo il preventivo e l'assistente parte subito.")}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 max-md:hidden">
                <span className="inline-flex items-center gap-1"><Camera className="h-3.5 w-3.5" /> {tr("Foto rilievo")}</span>
                <span className="inline-flex items-center gap-1"><Mic className="h-3.5 w-3.5" /> {tr("Detta a voce")}</span>
                <span className="inline-flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" /> {tr("Testo")}</span>
              </div>
            </div>
            <Button
              size="sm"
              onClick={onStartAi}
              disabled={creating}
              className="shrink-0 gap-1.5 bg-orange-500 hover:bg-orange-600"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {tr("Avvia con Silvio AI")}
            </Button>
          </div>
        </div>
      )}

      {/* Telefono: senza riquadro; da collegare è un solo bottone a tutta riga. */}
      <div className="mb-3 rounded-md border border-slate-200 bg-white px-3 py-2 max-md:border-0 max-md:bg-transparent max-md:p-0">
        <div className="flex flex-row items-center justify-between gap-2">
          <div className={cn("min-w-0", !form.cliente_id && "max-md:hidden")}>
            <p className="text-xs font-semibold text-slate-900">
              {/* Telefono: una riga per titolo e una per il nome, senza spiegazioni. */}
              {form.cliente_id ? <>{tr("Contatto CRM")}<span className="max-md:hidden"> {tr("collegato")}</span></> : tr("Contatto CRM")}
            </p>
            <p className={cn("truncate text-[11px] text-slate-500", !form.cliente_id && "max-md:hidden")}>
              {form.cliente_id
                ? <>{compactText(form.cliente_nome, form.cliente_cognome) || tr("Contatto selezionato")}<span className="max-md:hidden"> · {tr("dati sincronizzati nel preventivo")}</span></>
                : tr("Collega un contatto per compilare anagrafica e recapiti.")}
            </p>
          </div>
          <div className={cn("flex shrink-0 gap-2", !form.cliente_id && "max-md:w-full")}>
            {form.cliente_id && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onChange("cliente_id", null)}
                className="tap-compact h-8 px-2 text-xs text-slate-600 hover:bg-slate-100"
              >
                {tr("Scollega")}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPickerOpen(true)}
              className="tap-compact h-8 gap-1.5 border-slate-200 px-3 text-xs text-slate-700 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 max-md:flex-1"
            >
              <Users className="h-3.5 w-3.5" />
              {form.cliente_id ? tr("Cambia") : tr("Seleziona cliente")}
            </Button>
          </div>
        </div>
      </div>

      <SelezionaClienteDialog
        aperto={pickerOpen}
        onAperto={setPickerOpen}
        collegatoId={form.cliente_id}
        onScegli={(c) => { handleSelectContact(c); setPickerOpen(false); }}
      />

      {progettoId && detailForAi && (
        <div className="mb-3">
          <AiSerramentiDraftLauncher
            progettoId={progettoId}
            detail={detailForAi}
            context="contact"
            autoOpen={autoOpenAi}
            onGoToComposition={onGoToComposition}
          />
        </div>
      )}

      {/* Prima privato, azienda o Pubblica Amministrazione, poi nome e cognome (30/10/2026). */}
      <SceltaTipoCliente className="mb-3" valore={form.cliente_tipo} onChange={(t) => onChange("cliente_tipo", t)} />
      <div className="grid grid-cols-12 gap-3 max-sm:gap-2">
        <div className="col-span-6">
          <Label className="text-xs">{tr("Nome")}</Label>
          <Input
            value={form.cliente_nome ?? ""}
            onChange={(e) => onChange("cliente_nome", e.target.value)}
            placeholder="Paolo"
            className="h-9"
          />
        </div>
        <div className="col-span-6">
          <Label className="text-xs">{tr("Cognome")}</Label>
          <Input
            value={form.cliente_cognome ?? ""}
            onChange={(e) => onChange("cliente_cognome", e.target.value)}
            placeholder="Conti"
            className="h-9"
          />
        </div>
        <div className="col-span-12 md:col-span-6">
          <Label className="text-xs">{tr("Telefono")}</Label>
          <Input
            value={form.cliente_telefono ?? ""}
            onChange={(e) => onChange("cliente_telefono", e.target.value)}
            placeholder="3331234567"
            className="h-9"
          />
        </div>
        <div className="col-span-12 md:col-span-6">
          <Label className="text-xs">Email</Label>
          <Input
            type="email"
            value={form.cliente_email ?? ""}
            onChange={(e) => onChange("cliente_email", e.target.value)}
            placeholder="pconti@email.it"
            className="h-9"
          />
        </div>
        <div className="col-span-12">
          <Label htmlFor="sr-cliente-indirizzo" className="text-xs">{tr("Indirizzo")}</Label>
          {/* La ricerca riempie anche città, CAP e provincia (e i lavori, se seguono il cliente). */}
          <CampoIndirizzo
            id="sr-cliente-indirizzo"
            value={form.cliente_indirizzo ?? ""}
            onChange={(v) => indirizzo.cambiaCliente("indirizzo", v)}
            onScegli={(a) => riempiCampi(a, (campo, valore) => indirizzo.cambiaCliente(campo === "via" ? "indirizzo" : campo, valore))}
            placeholder="Via Tortona 33"
            className="h-9"
          />
        </div>
        <div className="col-span-6 max-sm:col-span-5">
          <Label className="text-xs">{tr("Città")}</Label>
          <Input
            value={form.cliente_citta ?? ""}
            onChange={(e) => indirizzo.cambiaCliente("citta", e.target.value)}
            placeholder="Milano"
            className="h-9"
          />
        </div>
        <div className="col-span-3">
          <Label className="text-xs">CAP</Label>
          <Input
            value={form.cliente_cap ?? ""}
            onChange={(e) => indirizzo.cambiaCliente("cap", e.target.value)}
            placeholder="20121"
            className="h-9 max-sm:px-2"
          />
        </div>
        <div className="col-span-3 max-sm:col-span-4">
          <Label className="text-xs">{tr("Provincia")}</Label>
          <Input
            value={form.cliente_provincia ?? ""}
            onChange={(e) => indirizzo.cambiaCliente("provincia", e.target.value)}
            placeholder="MI"
            maxLength={2}
            className="h-9 uppercase"
          />
        </div>
      </div>

      <DatiFiscaliCliente className="mt-3" form={form} onChange={(campo, valore) => onChange(campo, valore)} />

      <div className="mt-3">
        <Cointestatario form={form} onChange={(campo, valore) => onChange(campo, valore)} />
      </div>

      {/* Dove si fanno i lavori: di serie lo stesso indirizzo del cliente, che segue da solo. Sta qui e non più
          in «Immobile»: chi telefona lo dice insieme al nome. */}
      <IndirizzoDeiLavori
        className="mt-3"
        altrove={indirizzo.altrove}
        onAltrove={indirizzo.scegliAltrove}
        lavori={indirizzo.lavori}
        riassunto={indirizzo.riassunto}
        onScrivi={indirizzo.scriviLavori}
      />
    </SrCard>
  );
}

function StepImmobile({
  form, onChange,
}: {
  form: Partial<SrProgettoRow>;
  onChange: <K extends keyof SrProgettoRow>(key: K, value: SrProgettoRow[K]) => void;
}) {
  const t = useT();
  return (
    <SrCard
      title={t("Intervento")}
      description={t("Che lavoro è e a che piano. L'indirizzo dei lavori si scrive nel passo Contatto.")}
      icon={<Home className="h-4 w-4" />}
    >
      <div className="mb-3"><PassoFacoltativo /></div>
      <div className="grid grid-cols-12 gap-3 max-sm:gap-2">
        <div className="col-span-12 sm:col-span-8">
          <Label className="text-xs">{t("Tipo di intervento")}</Label>
          <Select
            value={form.tipo_intervento ?? "sostituzione"}
            onValueChange={(v) => onChange("tipo_intervento", v as SrTipoIntervento)}
          >
            <SelectTrigger className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sostituzione">{t("Sostituzione")}</SelectItem>
              <SelectItem value="nuova_costruzione">{t("Nuova costruzione")}</SelectItem>
              <SelectItem value="ristrutturazione">{t("Ristrutturazione")}</SelectItem>
              <SelectItem value="manutenzione">{t("Manutenzione")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-12 sm:col-span-4">
          <Label className="text-xs">{t("Piano")}</Label>
          <Input
            value={form.cantiere_piano ?? ""}
            onChange={(e) => onChange("cantiere_piano", e.target.value)}
            placeholder={t("3° con ascensore")}
            className="h-9"
          />
        </div>
        {/* Campo "Sintesi dell'intervento" rimosso intenzionalmente.
            E' generato in automatico da `generateInterventoSintesi` partendo
            dal BOM (serramenti + accessori) e dal tipo intervento. Comparira'
            in alto al PDF — "L'intervento in sintesi". */}
      </div>
    </SrCard>
  );
}
