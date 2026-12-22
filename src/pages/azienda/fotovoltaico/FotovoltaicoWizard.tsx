import { FaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";
import { statoDocumentoFv, useFirmeFvRichieste } from "@/hooks/useFirmeFvRichieste";
import { PassoFacoltativo } from "@/components/moduli/PassoFacoltativo";
import { clientePrivatoFv } from "../../../../supabase/functions/_shared/fvDetrazione";
import {stimaKit} from "@/lib/fotovoltaico/stimaKit";
import {VerificaListinoFv} from "@/components/fotovoltaico/VerificaListinoFv";
import {testoListino,unitaFv,tariffaOrariaFv,posaDaListino} from "../../../../supabase/functions/_shared/fvListino";
import {separaExtraKit} from "@/lib/fotovoltaico/extraKit";
import { posaRapidaMappa } from "@/components/fotovoltaico/tetto/geometriaRotazione";
import {compattaPosaFv, disponiModuliAutomaticamente} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import {leggiKitFv} from "../../../../supabase/functions/_shared/fvKitSchede";
import {DistintaProva,distintaProva,imponibileProva,type RigaProva} from "@/components/fotovoltaico/DistintaProva";
import { FvKitProdotti } from "@/components/fotovoltaico/FvKitProdotti";
import { ControlloFotovoltaico } from "@/components/fotovoltaico/ControlloFotovoltaico";
import { analisiNelPdfFv, conAnalisiNelPdfFv } from "@/lib/fotovoltaico/analisiNelPdf";
import { finanziamentoSelezionatoFv } from "@/lib/fotovoltaico/finanziamentoSelezionato";
import { proiezioneSpesaFv } from "@/lib/fotovoltaico/proiezioneSpesa";
import { UniformSelect } from "@/components/ui/uniform-select";
import {FvEconomiaAzienda} from "@/components/fotovoltaico/economiaAzienda/FvEconomiaAzienda";
import {creaSnapshotEconomia,riferimentoClienteEconomia,snapshotEconomiaValido} from "../../../../supabase/functions/_shared/fvEconomiaAzienda";
/**
 * Wizard 8-step creazione progetto Fotovoltaico (§31).
 * Layout v2 — replica mockup HTML con tab orizzontale sticky, page header,
 * cards a barra arancione, callout a colori, footer sticky con auto-save.
 *
 * Step 1 — Cliente
 * Step 2 — Immobile (indirizzo + geocoding)
 * Step 3 — Consumi (kWh, profilo, tariffa, ISEE/reddito)
 * Step 4 — Tetto (Solar API / PVGIS / Manuale)
 * Step 5 — Configurazione impianto (componenti dal listino)
 * Step 6 — Anteprima finanziaria espansa (KPI + sensitivity + what-if)
 * Step 7 — Vista impresa (BOM + manodopera + margine)
 * Step 8 — Generazione PDF + emissione
 */

import { DatiFiscaliCliente, SceltaTipoCliente } from "@/components/preventivatore/DatiFiscaliCliente";
import { lazy, Suspense, useState, useMemo, useEffect, useRef, useCallback, type ComponentProps } from "react";
import { ModelloDelPreventivo } from "@/components/preventivatore/ModelloDelPreventivo";
import { Cointestatario } from "@/components/preventivatore/Cointestatario";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { EnergyQuoteImport } from "@/components/sopralluoghi/EnergyQuoteImport";
import { applyEnergyFvImport, energySurveyOrigin } from "@/lib/surveys/energyQuote";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useBundlesList, type Bundle } from "@/hooks/useBundles";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import type { IndirizzoTrovato } from "@/lib/indirizzi/ricercaIndirizzi";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sun,
  Sparkles,
  Loader2,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  FileText,
  Award,
  RefreshCw,
  X,
  Copy,
  Home,
  Building2,
  Plus,
  Wallet,
  CheckCircle2, ChevronDown, Eye,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SelezionaCliente } from "@/components/preventivatore/SelezionaCliente";
import { tipoDaScelta } from "@/lib/preventivatore/selezionaCliente";
import { useAggiornaContattoDalPreventivo } from "@/lib/preventivatore/aggiornaContatto";
import {
  useProgetto,
  useAggiornaProgetto,
  useProfiliAutoconsumo,
  useArticoliFv,
  useComponentiProgetto,
  useListinoPerFv,
  useUpsertComponenti,
  useUpsertManodopera,
  useUpsertServizi,
  useTariffeFv,
  useManodoperaProgetto,
  useServiziProgetto,
  useTabelleFinanziamentoFv,
  useTopFinanziamentiFv,
  useTemplatePdf,
  useServiziCatalogo,
  useDuplicaProgetto,
  type FvTariffaAziendale,
  type FvTabellaFinanziamento,
  type FvRigaFinanziamento,
} from "@/lib/fotovoltaico/queries";
import { useDiscountRules } from "@/hooks/useDiscountRules";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { evaluateDiscountRules, classifyDiscount } from "@/lib/serramenti/discountRules";
import { parseDecimalIT, formatDecimalIT } from "@/lib/parseDecimalIT";
import {
  ALIQUOTE_IVA_FV,
  aliquotaIvaFv,
  ivaSuggeritaPerTipologia,
  mancaPrezzoDiVendita,
  percentualeIvaFv,
} from "@/lib/fotovoltaico/importoPreventivo";
import type {
  FvArchetipo,
  FvProfiloAutoconsumoCodice,
  FvTariffaTipo,
} from "@/lib/fotovoltaico/tipi";
import {
  FvTabBar,
  FvPageHeader,
  FvPanelTitle,
  FvCard,
  FvKpi,
  FvCallout,
  FvChip,
  FvFooter,
  FvTabPane,
} from "@/lib/fotovoltaico/wizardUI";
import {
  calcolaFvNoleggioOperativo,
  calcolaFvEconomicsGuard,
  calcolaFvCommercialReadiness,
  shouldSuggestFvAccumulo,
} from "@/lib/fotovoltaico/preventivatore";
import { toast } from "sonner";
// Refactor 2026-05-10: CassaCumulataChart estratto in
// src/components/fotovoltaico/CassaCumulataChart.tsx (-142 righe)
import { CondizioniDelPreventivoCard } from "@/components/moduli/CondizioniDelPreventivoCard";
import { CassaCumulataChart } from "@/components/fotovoltaico/CassaCumulataChart";
import { FvConfrontoVarianti } from "@/components/fotovoltaico/FvConfrontoVarianti";
import { FvLayoutTetto } from "@/components/fotovoltaico/FvLayoutTetto";
import { FvPianoTetto } from "@/components/fotovoltaico/FvPianoTetto";
import { misureModulo } from "../../../../supabase/functions/_shared/fvPianoTetto";
import { FvSimulatoreInterattivo } from "@/components/fotovoltaico/FvSimulatoreInterattivo";
import { FvDimensionamentoStringhe } from "@/components/fotovoltaico/FvDimensionamentoStringhe";
import { inputBaseDaContesto, type ContestoVariantiVicine } from "@/lib/fotovoltaico/varianti";
import { derivaSpecModuloDaPotenza } from "@/lib/fotovoltaico/catalogoProdotti";
import { righeComponentiFv } from "@/lib/fotovoltaico/componentiConfigurazione";
import { problemiConfigurazioneFv, tipoServizioFv } from "@/lib/fotovoltaico/configurazioneValidation";
import { fvConfigurationPayload } from "@/lib/fotovoltaico/configurazioneAtomica";
import { useConfigurazioneAtomica } from "@/lib/fotovoltaico/useConfigurazioneAtomica";
import { consentiPreventivoConversazionale } from "@/lib/preventivi/quoteRollout";
import { servizioDaCatalogo } from '@/lib/fotovoltaico/servizioDaCatalogo';
const FvConversationalAi=lazy(()=>import('@/components/fotovoltaico/FotovoltaicoConversationalAiDialog'));
import { economiaOffertaFv, anteprimaFotovoltaico, stimaProduzioneFv } from "@/lib/fotovoltaico/anteprima";
// F16: ricostruisce l'etichetta orientamento (es. "S 180°") dall'azimut numerico
// salvato in DB (fv_progetti.azimut_tetto) all'idratazione del progetto.
import { etichettaAzimut } from "@/lib/fotovoltaico/tetto";
import type { FvDisegnoPreventivoProps } from "@/components/fotovoltaico/FvDisegnoPreventivo";
import FvEditorTetto from "@/components/fotovoltaico/tetto/FvEditorTetto";
import { datiDalDisegno } from "@/lib/fotovoltaico/disegnoPreventivo";
import { leggiDisegnoCommerciale, pannelliDaRivedere, type DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";

import { cambiaModalitaProgettazione, preventivoSenzaMappa, validaDatiTettoFv } from "../../../../supabase/functions/_shared/fvModalitaProgettazione";
import { leggiPiano } from "../../../../supabase/functions/_shared/fvPianoTetto";
import { aggiornaConsumiAggiuntiviFv } from "../../../../supabase/functions/_shared/fvBollette";
import { FvLetturaRapida } from "@/components/fotovoltaico/FvLetturaRapida";
import { FvBolletteConsumi } from "@/components/fotovoltaico/FvBolletteConsumi";
import { FvMappaTetto } from "@/components/fotovoltaico/FvMappaTetto";
import { spostaPinTettoFv } from "@/lib/fotovoltaico/spostaPinTetto";
import { FvProfiloEnergetico, FvScenariEnergia } from "@/components/fotovoltaico/FvScenariEnergia";
import { FvSuggerimentoPannelli } from "@/components/fotovoltaico/FvSuggerimentoPannelli";
import { leggiAnalisiConsumi, problemiConsumiFv, riepilogoBollette } from "../../../../supabase/functions/_shared/fvBollette";
import { resaMappaFv } from "../../../../supabase/functions/_shared/fvMappa";

// MP-MKT-001: TOTAL_STEPS + TABS estratti in ./FotovoltaicoWizard/constants.ts
// Bugfix: i range coordinate Italia (ITALIA_LAT/LNG_*) sono usati in
// stepValidation (case 2) e in Step2Immobile (aria-invalid + callout) ma dopo
// l'estrazione in constants.ts non erano più importati → ReferenceError a
// runtime (crash navigando allo Step 2, soprattutto in modifica con coordinate
// valorizzate, dove gli short-circuit `lat != null && lat < ITALIA_LAT_MIN`
// arrivano a leggere la costante inesistente).
import {
  TOTAL_STEPS, TABS,
  ITALIA_LAT_MIN, ITALIA_LAT_MAX, ITALIA_LNG_MIN, ITALIA_LNG_MAX,
} from "./FotovoltaicoWizard/constants";

// MP-MKT-001: WizardData/PersistedDraft → ./FotovoltaicoWizard/types.ts
//   coordinate Italia + helpers di validazione + persistenza locale draft
//   → ./FotovoltaicoWizard/helpers.ts
import type { WizardData } from "./FotovoltaicoWizard/types";
import {
  isCoordinataItalia, profiloPrivato,
  loadPersistedDraft, savePersistedDraft, clearPersistedDraft,
} from "./FotovoltaicoWizard/helpers";

// MP-MKT-001: INITIAL estratto in ./FotovoltaicoWizard/constants.ts
import { INITIAL, PAGAMENTO_PRESETS } from "./FotovoltaicoWizard/constants";
import { Button } from "@/components/ui/button";
import {
  AnteprimaMobile, AnteprimaVeloce, BottoneTotale, CorpoPreventivatore, PannelloAnteprima,
  BORDI_GUSCIO, STICKY_ALTO, useAnteprimaNascosta,
} from "@/components/preventivatore";
import { formattaEuro, type VistaAnteprima } from "@/lib/preventivatore/anteprima";
import { useColonnaAnteprimaVisibile, useModalitaAnteprima } from "@/components/preventivatore/useModalitaAnteprima";
import { PdfVeroFotovoltaico } from "@/components/fotovoltaico/PdfVeroFotovoltaico";
import { usePermissions } from "@/hooks/usePermissions";
import { usePuoVedereImpresa } from "@/components/preventivatore/usePuoVedereImpresa";
import type { FvTemplate } from "@/components/fotovoltaico/FotovoltaicoTemplateEditor";
import { useSupportoModelloPreventivo } from "@/hooks/useSupportoModelliPreventivo";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { creaModelloPreventivo, interventiDelModulo, interventoDelModulo, leggiModelloPreventivo } from "@/lib/moduli/modelloPreventivo";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const formatEur = (n: number) =>
  Number.isFinite(n) ? `€ ${n.toLocaleString(intlCampo(), { maximumFractionDigits: 0 })}` : "—";

/** Le frasi inglesi che supabase-js usa quando il server risponde con un errore o non risponde: a chi compila non dicono niente. */
const ERRORI_GENERICI_DEL_SERVER: Array<[RegExp, string]> = [
  [/non-2xx status code/i, "Il server ha risposto con un errore. Riprova fra qualche istante."],
  [/failed to send a request to the edge function/i, "Il server non risponde: controlla la connessione e riprova."],
  [/relay error invoking the edge function/i, "Il server non risponde: riprova fra qualche istante."],
];

function describeError(e: unknown): string {
  let msg: string;
  if (e instanceof Error) msg = e.message;
  else if (typeof e === "object" && e !== null) {
    const obj = e as { message?: string; error?: string };
    msg = obj.message ?? obj.error ?? "Errore sconosciuto. Riprova fra qualche istante.";
  } else msg = String(e ?? "Errore sconosciuto");
  return ERRORI_GENERICI_DEL_SERVER.find(([frase]) => frase.test(msg))?.[1] ?? msg;
}

const MODALITA_FINANZIAMENTO = ["cash", "rate", "zero", "noleggio","leasing"] as const;

/** La scelta di finanziamento salvata su fv_progetti, nei campi del wizard. */
function finanziamentoSalvato(progetto: unknown): Partial<WizardData> {
  const p = progetto as {
    modalita_pagamento?: unknown;
    scenario_finanziamento?: string | null;
    finanziamento_durata_mesi?: number | null;
    finanziamento_tabella_id?: string | null;
  };
  const modalita = MODALITA_FINANZIAMENTO.find((m) => m === p.scenario_finanziamento);
  if (p.modalita_pagamento == null || !modalita) return {};
  return {
    finanziamento_modalita: modalita,
    durata_mesi_scelta: p.finanziamento_durata_mesi ?? INITIAL.durata_mesi_scelta,
    tabella_finanziamento_id: p.finanziamento_tabella_id ?? null,
  };
}

/** I dati del tetto come colonne di fv_progetti (l'ombreggiamento a parte). */
function campiTetto(d: WizardData) {
  return {
    riferimento_tetto: d.riferimento_tetto ?? null,
    layout_overlay: d.layout_overlay,
    fonte_dati_tetto: d.fonte_dati_tetto,
    qualita_dati_tetto: d.qualita_dati_tetto,
    ore_sole_annue: d.ore_sole_annue,
    superficie_tetto_disponibile_mq: d.superficie_tetto_disponibile_mq,
    numero_pannelli_max: d.numero_pannelli_max,
    potenza_max_kwp: d.potenza_max_kwp,
  };
}

// Un altro progetto sullo stesso percorso (per esempio dopo «Duplica») è un
// wizard nuovo: senza chiave React teneva lo stato del progetto di prima. /nuovo
// non cambia indirizzo quando crea la bozza, quindi la chiave non cambia a metà.
import {posaMilano} from "@/components/fotovoltaico/tetto/ProvaOmbreLocale";
const ModelloLocaleFV=lazy(()=>import("@/components/fotovoltaico/FvTemplatePreviewDialog"));

export default function FotovoltaicoWizardPerProgetto() {
  const { id } = useParams<{ id?: string }>();
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const [params] = useSearchParams();
  return <FotovoltaicoWizard key={`${user?.id}:${companyId}:${id ?? 'nuovo'}:${params.get('modello') ?? ''}`} />;
}

function FotovoltaicoWizard() {
  const t = useT();
  const { id } = useParams<{ id?: string }>();
  // Company effettiva del frontend (multi-azienda): serve a creare il progetto
  // sotto l'azienda selezionata nello switcher, non sotto la primaria del profilo.
  const effectiveCompanyId = useEffectiveCompanyId();
  const atomicConfiguration = useConfigurazioneAtomica();
  const localConversationalAi = consentiPreventivoConversazionale(effectiveCompanyId);
  const [conversationOpen,setConversationOpen]=useState(false);
  const [conversationRevision,setConversationRevision]=useState(0);
  const navigate = useNavigate();
  const { user, effectiveCompany } = useAuth();

  // ── Riprendi bozza (solo su /nuovo): ultima bozza DB dell'utente, con i
  // dati principali. Risolve il flusso "esco → torno → devo reinserire tutto":
  // la bozza vera sta in DB, non nel draft locale.
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  // Emissione senza prezzo di vendita: si chiede, non si blocca.
  const [senzaPrezzo, setSenzaPrezzo] = useState<{ totale: number } | null>(null);
  const { data: ultimaBozza } = useQuery({
    queryKey: ["fv-ultima-bozza", effectiveCompanyId, user?.id],
    enabled: !id && !!effectiveCompanyId && !!user?.id,
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: row, error } = await (supabase as any)
        .from("fv_progetti")
        .select("id, numero, indirizzo, comune, updated_at, cliente:marketing_contacts(first_name, last_name)")
        .eq("company_id", effectiveCompanyId!)
        .eq("created_by", user!.id)
        .eq("stato", "bozza")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      if (error) return null;
      return row as {
        id: string; numero: string | null; indirizzo: string | null; comune: string | null;
        updated_at: string | null;
        cliente: { first_name: string | null; last_name: string | null } | null;
      } | null;
    },
  });
  const [searchParams] = useSearchParams();
  // Pre-link da CRM/Opportunità: ?contact_id=… (eventualmente con &opportunity_id=…).
  // Permette il flow "Crea preventivo Fotovoltaico" dal dialog opportunità/contatto,
  // precompilando l'anagrafica cliente (Step 1). Replica il pattern di SerramentiWizard.
  const urlContactId = searchParams.get("contact_id");
  // Opportunità CRM di provenienza: aggancia il progetto FV all'opportunità
  // (fv_progetti.opportunita_crm_id) alla creazione, in parità con SerramentiWizard.
  const urlOpportunityId = searchParams.get("opportunity_id");
  // ?modello=… : il preventivo nasce da un intervento della libreria («Aggiunta
  // accumulo», «Manutenzione e verifica»…). Il modello si congela alla creazione
  // del progetto e il PDF usa quello (lib/moduli/modelloPreventivo).
  const requestedModel = searchParams.get("modello");
  const modelloRichiesto = interventoDelModulo("fotovoltaico", requestedModel);
  const modelSupport = useSupportoModelloPreventivo("fotovoltaico");

  // Restore draft da localStorage al primo render (solo per progetti nuovi
  // o quando il browser è stato chiuso a metà). Se il progetto è già firmato,
  // il draft viene scartato dal merge con progettoEsistente.
  const provaLocale=import.meta.env.DEV && !id && searchParams.get("simulazione")==="milano";
  const draftScope = !provaLocale && user?.id && effectiveCompanyId ? `${user.id}:${effectiveCompanyId}:${requestedModel ?? 'generale'}` : null;
  const initialDraft = useMemo(() => draftScope ? loadPersistedDraft(id ?? null, draftScope) : null, [id, draftScope]);

  const [step, setStep] = useState(provaLocale || initialDraft?.step===4 ? 5 : initialDraft?.step ?? 1);
  // Merge con INITIAL: i draft salvati prima dell'aggiunta di nuovi campi
  // (prodotti_extra, sconto_tipo/valore) non li contengono → senza merge
  // `data.prodotti_extra` sarebbe undefined a runtime.
  const [data, setData] = useState<WizardData>(
    provaLocale ? {...INITIAL,cliente_nome:"Mario",cliente_cognome:"Rossi",indirizzo:"Piazza Duca d’Aosta 1",comune:"Milano",provincia:"MI",cap:"20124",latitudine:45.4863,longitudine:9.2045,consumo_annuo_kwh:5100,...datiDalDisegno(posaMilano,500)} : initialDraft ? { ...INITIAL, ...initialDraft.data } : INITIAL,
  );
  const [progettoId, setProgettoId] = useState<string | null>(id ?? null);
  const [salvando, setSalvando] = useState(false);
  const [analizzandoTetto, setAnalizzandoTetto] = useState(false);
  const versioneAnalisiTetto = useRef(0);
  const [calcolandoFinanziario, setCalcolandoFinanziario] = useState(false);
  const [scenarioFin, setScenarioFin] = useState<Record<string, unknown> | null>(null);
  const [scenarioErr, setScenarioErr] = useState<string | null>(null);
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(
    new Set(initialDraft?.completedSteps ?? []),
  );
  const [autoSaveState, setAutoSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    initialDraft ? "saved" : "idle",
  );
  const [lastSaveAt, setLastSaveAt] = useState<Date | null>(
    initialDraft ? new Date(initialDraft.savedAt) : null,
  );

  // Lock atomico anti double-click su goNext (B1). Usa useRef per evitare
  // re-render e leggere il valore sincronicamente dentro l'handler.
  const navigationLock = useRef<boolean>(false);

  // Notifica draft restored.
  // Fix #1 Sprint 3: salviamo l'ID del toast in modo da poterlo dismissare
  // esplicitamente al click "Ricomincia" (evita il loop di rispawn dopo
  // che il reload re-trigga il useEffect con draft ancora presente per
  // un breve istante).
  const restoredToastShown = useRef(false);
  useEffect(() => {
    if (initialDraft && !id && !restoredToastShown.current) {
      restoredToastShown.current = true;
      const toastId = toast.info(t("Bozza ripristinata dal salvataggio locale"), {
        description: t("Hai dati non salvati dall'ultima sessione."),
        action: {
          label: t("Ricomincia"),
          onClick: () => {
            // Cancella draft + dismiss toast + reload
            clearPersistedDraft(null, draftScope);
            toast.dismiss(toastId);
            window.location.reload();
          },
        },
        closeButton: true, // X per chiudere il toast senza ricominciare
        duration: 8000,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Anti-race / unmount guard ────────────────────────────────────────────
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Guardia hydration: id del progetto già caricato dal DB nel form. Evita che
  // i refetch di useProgetto (nessuno staleTime + invalidate dopo ogni
  // aggiornaProgetto) re-idratino il form sovrascrivendo le modifiche live
  // dell'utente ("i dati inseriti non vengono riportati"). Si idrata UNA volta
  // per ogni progetto aperto in modifica.
  const hydratedProjectIdRef = useRef<string | null>(null);
  // Version belongs to the data loaded into this editor, not the latest
  // background refetch. Only our own successful saves may advance it.
  const configurationVersionRef=useRef<{projectId:string;updatedAt:string}|null>(null);

  // ─── Pre-popola anagrafica cliente da CRM (?contact_id=…) ──────────────────
  // Quando il wizard è aperto da un'opportunità/contatto del CRM, precompila
  // i campi cliente dello Step 1 con i dati del contatto. Replica il pattern
  // di SerramentiWizard. Si esegue UNA SOLA VOLTA, solo per progetto NUOVO
  // (senza id in URL) e solo se i campi cliente sono ancora vuoti — così non
  // sovrascrive mai dati già inseriti dall'utente o ripristinati dal draft.
  // Best-effort: in caso di errore fa console.warn e prosegue (no-op).
  const didPrefillFromUrlRef = useRef(false);
  useEffect(() => {
    if (id) return; // solo progetto nuovo
    if (didPrefillFromUrlRef.current) return;
    if (!urlContactId) return;
    // Non sovrascrivere se l'anagrafica è già popolata (utente o draft locale).
    if (data.cliente_nome.trim() || data.cliente_cognome.trim() || data.cliente_id) return;
    didPrefillFromUrlRef.current = true;
    (async () => {
      try {
        const { data: c } = await supabase
          .from("marketing_contacts")
          .select("id, first_name, last_name, email, phone, company_name, fiscal_code, vat_number")
          .eq("id", urlContactId)
          .maybeSingle();
        if (!c || !mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          // Non sovrascrivere eventuali valori già presenti (difesa extra).
          cliente_id: prev.cliente_id ?? c.id,
          cliente_nome: prev.cliente_nome || (c.first_name ?? ""),
          cliente_cognome: prev.cliente_cognome || (c.last_name ?? ""),
          cliente_email: prev.cliente_email || (c.email ?? ""),
          cliente_telefono: prev.cliente_telefono || (c.phone ?? ""),
          cliente_tipo: prev.cliente_ragione_sociale || prev.cliente_partita_iva ? prev.cliente_tipo : (c.company_name?.trim() || c.vat_number?.trim() ? "azienda" : prev.cliente_tipo),
          cliente_ragione_sociale: prev.cliente_ragione_sociale || (c.company_name?.trim() ?? ""),
          cliente_codice_fiscale: prev.cliente_codice_fiscale || (c.fiscal_code?.trim() ?? ""),
          cliente_partita_iva: prev.cliente_partita_iva || (c.vat_number?.trim() ?? ""),
        }));
      } catch (e) {
        console.warn("[fotovoltaico] prefill cliente da URL fallito", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, urlContactId]);

  // ─── Queries ──────────────────────────────────────────────────────────────
  const { data: profili = [] } = useProfiliAutoconsumo();
  const { data: pannelli = [], isLoading: pannelliLoading } = useArticoliFv("pannello");
  const { data: inverter = [], isLoading: inverterLoading } = useArticoliFv("inverter");
  const { data: accumuli = [] } = useArticoliFv("accumulo");
  // Banner Step 5: catalogo FV vuoto (query concluse, 0 pannelli e 0 inverter)
  // → il listino non è ancora stato collegato al preventivatore.
  const catalogoFvVuoto =
    !pannelliLoading && !inverterLoading && pannelli.length === 0 && inverter.length === 0;
  const { data: tariffeFv = [] } = useTariffeFv();
  // Kit/offerte FV: i bundle con fv_kwp valorizzato (indipendente dal vertical
  // dell'azienda, che può essere "generico" pur avendo il modulo FV). Filtro in Step5.
  const { bundles: kitFvBundles } = useBundlesList();
  const { data: fvTemplate } = useTemplatePdf();
  const { data: serviziCatalogo = [] } = useServiziCatalogo();
  const { data: progettoEsistente, refetch: rileggiProgetto } = useProgetto(progettoId ?? undefined);
  const { richieste: firmeFv, ignota: firmaIgnota } = useFirmeFvRichieste(progettoEsistente?.company_id, progettoId ?? null);
  const modelloSalvato = useMemo<{ snapshot: ReturnType<typeof leggiModelloPreventivo>; error: string | null }>(() => {
    try { return { snapshot: progettoEsistente ? leggiModelloPreventivo("fotovoltaico", progettoEsistente.modello_snapshot, progettoEsistente.company_id) : null, error: null }; }
    catch (error) { return { snapshot: null, error: error instanceof Error ? error.message : "Modello non valido" }; }
  }, [progettoEsistente]);
  const intervento = progettoId ? interventoDelModulo("fotovoltaico", modelloSalvato.snapshot?.modelId) : modelloRichiesto;
  // Il modello del documento: quello congelato nel preventivo, se è nato da un intervento della libreria,
  // altrimenti quello aziendale di oggi — lo stesso che userà fv-genera-pdf.
  const modelloDelDocumento = (modelloSalvato.snapshot?.template as { condizioni_legali_testo?: string | null; condizioni_legali_attivo?: boolean | null; condizioni_modello_id?: string | null } | undefined)
    ?? fvTemplate ?? null;
  const { data: manodoperaEsistente } = useManodoperaProgetto(progettoId ?? undefined);
  const { data: serviziEsistente } = useServiziProgetto(progettoId ?? undefined);
  // Componenti già salvati: servono per ri-idratare i "Prodotti extra"
  // (categoria='altro', esclusa la voce-kit) in modifica, così sopravvivono
  // al flusso delete+insert dello Step 5.
  const { data: componentiEsistenti } = useComponentiProgetto(progettoId ?? undefined);
  // An existing configured draft must reopen its saved configuration without
  // forcing another save/roof analysis just to reach the AI entry point.
  const navigableSteps=useMemo(()=>{
    if(id && progettoEsistente?.id===id && Number(progettoEsistente.potenza_kwp)>0 && componentiEsistenti?.length)
      return new Set([...completedSteps,1,2,3,4,5]);
    return completedSteps;
  },[id,progettoEsistente,componentiEsistenti,completedSteps]);

  // Sprint 4: tabelle finanziamento per importo target del progetto
  // Il prezzo appena calcolato (scenarioFin) prima di quello riletto dal DB, che
  // resta vecchio fino al prossimo refetch: tabelle e rata vanno sul prezzo vero.
  const prezzoCalcolato = (scenarioFin?.costi as { prezzo_vendita_iva_inclusa?: number } | undefined)
    ?.prezzo_vendita_iva_inclusa;
  const investimentoCorrente = prezzoCalcolato ?? progettoEsistente?.prezzo_vendita_iva_inclusa ?? null;
  const { data: tabelleFinanziamento = [] } = useTabelleFinanziamentoFv(
    investimentoCorrente ? Number(investimentoCorrente) : undefined,
  );
  const { data: topFinanziamenti = [] } = useTopFinanziamentiFv(
    investimentoCorrente ? Number(investimentoCorrente) : null,
    data.durata_mesi_scelta,
  );

  const aggiornaProgetto = useAggiornaProgetto({onVersion:(projectId,updatedAt)=>{configurationVersionRef.current={projectId,updatedAt};}});
  const upsertComponenti = useUpsertComponenti();
  const upsertManodopera = useUpsertManodopera();
  const upsertServizi = useUpsertServizi();

  // ─── Read-only mode ──────────────────────────────────────────────────────
  // Stati 'firmato' e 'annullato' sono immutabili: si può solo consultare.
  // Stato 'emesso' permette consultazione + rigenerazione PDF, no edit dati.
  const solaLettura = useMemo(() => {
    if (!progettoEsistente) return false;
    const stato = (progettoEsistente as { stato?: string }).stato;
    return stato === "firmato" || stato === "annullato" || stato === "emesso";
  }, [progettoEsistente]);

  const [distinta,setDistinta]=useState<RigaProva[]>([]);
  const readOnlyMode=provaLocale||solaLettura;
  const readOnlyReason = useMemo(() => {
    if (!progettoEsistente) return null;
    const stato = (progettoEsistente as { stato?: string }).stato;
    if (stato === "firmato")
      return t("Progetto firmato dal cliente. I dati non sono più modificabili. Puoi clonarlo per creare una nuova versione.");
    if (stato === "annullato")
      return t("Progetto annullato. Sola consultazione.");
    if (stato === "emesso")
      return t("Preventivo emesso. Per modificare clona il progetto e crea una nuova versione.");
    return null;
  }, [progettoEsistente, t]);

  // Carica progetto esistente nello state in MODIFICA. La verità è il DB:
  // sovrascrive sempre il draft locale (eventualmente stale/vuoto) al primo
  // arrivo della riga. Vincoli importanti:
  //  - SOLO per progetti aperti in modifica (URL :id == riga caricata): in
  //    creazione il form è la fonte autorevole, non va idratato dalla riga
  //    appena creata (che contiene solo i dati dello Step 1).
  //  - UNA SOLA VOLTA per id: useProgetto non ha staleTime e viene invalidata
  //    dopo ogni aggiornaProgetto → senza la guardia ogni refetch re-idraterebbe
  //    il form annullando le modifiche in corso dell'utente.
  useEffect(() => {
    if (!progettoEsistente || !progettoId) return;
    // Idrata solo la riga corrispondente all'id aperto in modifica (non una
    // riga creata a runtime durante il flow "nuovo").
    if (id == null || progettoEsistente.id !== id) return;
    // Già idratato questo progetto: non sovrascrivere le modifiche live.
    if (hydratedProjectIdRef.current === progettoEsistente.id) return;
    hydratedProjectIdRef.current = progettoEsistente.id;
    configurationVersionRef.current={projectId:progettoEsistente.id,updatedAt:progettoEsistente.updated_at};
    const cli = progettoEsistente as {
      cliente_id?: string | null;
      cliente_nome?: string | null; cliente_cognome?: string | null;
      cliente_telefono?: string | null; cliente_email?: string | null;
      cointestatario_nome?: string | null; cointestatario_cognome?: string | null; cointestatario_codice_fiscale?: string | null;
      cointestatario_email?: string | null; cointestatario_telefono?: string | null;
      cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null; cliente_codice_univoco?: string | null;
      cliente?: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null } | null;
    };
    setData((d) => ({
      ...d,
      archetipo: progettoEsistente.archetipo,
      // Ripristino Fase 1: snapshot sul progetto, con fallback al contatto CRM collegato.
      cliente_id: cli.cliente_id ?? null,
      cliente_nome: cli.cliente_nome || cli.cliente?.first_name || "",
      cliente_cognome: cli.cliente_cognome || cli.cliente?.last_name || "",
      cliente_telefono: cli.cliente_telefono || cli.cliente?.phone || "",
      cliente_email: cli.cliente_email || cli.cliente?.email || "",
      cointestatario_nome: cli.cointestatario_nome ?? "",
      cointestatario_cognome: cli.cointestatario_cognome ?? "",
      cointestatario_codice_fiscale: cli.cointestatario_codice_fiscale ?? "",
      economia_azienda:(progettoEsistente as unknown as {economia_azienda?:WizardData["economia_azienda"]}).economia_azienda,
      cliente_tipo: cli.cliente_tipo === "azienda" || cli.cliente_tipo === "pa" ? cli.cliente_tipo : "privato",
      cliente_codice_univoco: cli.cliente_codice_univoco ?? "",
      cliente_ragione_sociale: cli.cliente_ragione_sociale ?? "",
      cliente_codice_fiscale: cli.cliente_codice_fiscale ?? "",
      cliente_partita_iva: cli.cliente_partita_iva ?? "",
      cointestatario_email: cli.cointestatario_email ?? "",
      cointestatario_telefono: cli.cointestatario_telefono ?? "",
      indirizzo: progettoEsistente.indirizzo,
      comune: progettoEsistente.comune ?? "",
      provincia: progettoEsistente.provincia ?? "",
      cap: progettoEsistente.cap ?? "",
      regione: progettoEsistente.regione ?? "",
      popolazione_comune: progettoEsistente.popolazione_comune,
      latitudine: progettoEsistente.latitudine,
      longitudine: progettoEsistente.longitudine,
      tipologia_immobile: progettoEsistente.tipologia_immobile ?? "residenziale",
      superficie_immobile_mq: progettoEsistente.superficie_immobile_mq,
      prima_casa: progettoEsistente.prima_casa ?? true,
      consumo_annuo_kwh: progettoEsistente.consumo_annuo_kwh,
      analisi_consumi: leggiAnalisiConsumi(progettoEsistente.analisi_consumi),
      riferimento_tetto: progettoEsistente.riferimento_tetto ?? null,
      costo_kwh_attuale: progettoEsistente.costo_kwh_attuale ?? 0.32,
      tariffa_tipo: progettoEsistente.tariffa_tipo ?? "monoraria",
      profilo_consumo: (progettoEsistente.profilo_consumo as FvProfiloAutoconsumoCodice) ?? "misto",
      isee: progettoEsistente.isee,
      numero_figli: progettoEsistente.numero_figli ?? 0,
      reddito_annuo_dichiarato: progettoEsistente.reddito_annuo_dichiarato,
      fonte_dati_tetto: (progettoEsistente.fonte_dati_tetto as never) ?? "solar_api",
      qualita_dati_tetto: progettoEsistente.qualita_dati_tetto,
      imagery_date: progettoEsistente.imagery_date,
      tetto_mock: progettoEsistente.qualita_dati_tetto === "mock",
      ore_sole_annue: progettoEsistente.ore_sole_annue,
      superficie_tetto_disponibile_mq: progettoEsistente.superficie_tetto_disponibile_mq,
      numero_pannelli_max: progettoEsistente.numero_pannelli_max,
      potenza_max_kwp: progettoEsistente.potenza_max_kwp,
      // F16: ridrata geometria tetto persistita. azimut_tetto in DB è numerico
      // (gradi) → ricostruisco l'etichetta UI; inclinazione/layout passano diretti.
      azimut_tetto:
        progettoEsistente.azimut_tetto != null
          ? etichettaAzimut(Number(progettoEsistente.azimut_tetto))
          : null,
      inclinazione_tetto: progettoEsistente.inclinazione_tetto ?? null,
      layout_tetto:
        (progettoEsistente.layout_tetto as WizardData["layout_tetto"]) ?? null,
      perdita_ombreggiamento_pct: progettoEsistente.perdita_ombreggiamento_pct ?? 0,
      numero_pannelli_scelti: progettoEsistente.numero_pannelli_scelti ?? 16,
      potenza_kwp: progettoEsistente.potenza_kwp ?? 8.64,
      con_accumulo: progettoEsistente.con_accumulo ?? false,
      capacita_accumulo_kwh: progettoEsistente.capacita_accumulo_kwh ?? 0,
      con_wallbox: progettoEsistente.con_wallbox ?? false,
      con_ottimizzatori: progettoEsistente.con_ottimizzatori ?? false,
      kit_bundle_id: (progettoEsistente as { kit_bundle_id?: string | null }).kit_bundle_id ?? null,
      kit_nome: (progettoEsistente as { kit_nome?: string | null }).kit_nome ?? null,
      kit_prezzo: (progettoEsistente as { kit_prezzo?: number | null }).kit_prezzo ?? null,
      prezzo_vendita_manuale:
        (progettoEsistente as { prezzo_vendita_manuale?: number | null }).prezzo_vendita_manuale != null
          ? Number((progettoEsistente as { prezzo_vendita_manuale?: number | null }).prezzo_vendita_manuale)
          : null,
      iva_aliquota: aliquotaIvaFv((progettoEsistente as { iva_aliquota?: number | string | null }).iva_aliquota),
      layout_overlay:
        (progettoEsistente as { layout_overlay?: WizardData["layout_overlay"] })
          .layout_overlay ?? null,
      modalita_pagamento:
        (progettoEsistente as { modalita_pagamento?: WizardData["modalita_pagamento"] })
          .modalita_pagamento ?? INITIAL.modalita_pagamento,
      // Le condizioni contrattuali decise per questo preventivo (ultima fase).
      condizioni_nel_pdf: (progettoEsistente as { condizioni_nel_pdf?: boolean | null }).condizioni_nel_pdf ?? null,
      condizioni_testo: (progettoEsistente as { condizioni_testo?: string | null }).condizioni_testo ?? null,
      contratto_valori: (progettoEsistente as { contratto_valori?: unknown }).contratto_valori ?? null,
      condizioni_origine: (progettoEsistente as { condizioni_origine?: unknown }).condizioni_origine ?? null,
      // Sconto commerciale persistito (Step 6): ri-idrata tipo + valore.
      sconto_tipo:
        ((progettoEsistente as { sconto_tipo?: "pct" | "importo" | null }).sconto_tipo ?? "pct"),
      sconto_valore:
        (progettoEsistente as { sconto_valore?: number | null }).sconto_valore != null
          ? Number((progettoEsistente as { sconto_valore?: number | null }).sconto_valore)
          : null,
      // Finanziamento scelto: si salvava ma al riaprire tornava «rate, 84 mesi»,
      // e «Avanti» in Fase 6 sovrascriveva la scelta. modalita_pagamento la scrive
      // solo la Fase 6: senza, scenario_finanziamento è il 'cash' predefinito.
      ...finanziamentoSalvato(progettoEsistente),
    }));
    // Marca tutti gli step "passati" del progetto come completati.
    // Un progetto già emesso ha tutti gli 8 step completati.
    const stato = (progettoEsistente as { stato?: string }).stato;
    if (stato && stato !== "bozza") {
      setCompletedSteps(new Set([1, 2, 3, 4, 5, 6, 7, 8]));
    } else if (progettoEsistente.consumo_annuo_kwh != null) {
      setCompletedSteps(new Set([1, 2, 3]));
    }
  }, [progettoEsistente, progettoId, id]);

  // Pre-popola tariffa_installazione_id leggendo dalla manodopera esistente
  // (il dato non è in fv_progetti ma in fv_manodopera_progetto.tariffa_id).
  useEffect(() => {
    if (manodoperaEsistente && manodoperaEsistente.length > 0) {
      const primaRiga = manodoperaEsistente[0] as { tariffa_id?: string | null };
      if (primaRiga.tariffa_id) {
        setData((d) =>
          d.tariffa_installazione_id ? d : { ...d, tariffa_installazione_id: primaRiga.tariffa_id! },
        );
      }
    }
  }, [manodoperaEsistente]);

  // Ri-idrata i "Prodotti extra" dalle righe fv_componenti_progetto salvate
  // (categoria='altro', esclusa la voce-kit che ha unita_misura='kit').
  // UNA volta per progetto: senza guardia il refetch post-save (replace:true)
  // sovrascriverebbe le modifiche live dell'utente (es. extra appena rimossi).
  const extrasHydratedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!progettoId || !componentiEsistenti || componentiEsistenti.length === 0) return;
    if (extrasHydratedRef.current === progettoId) return;
    const extras = componentiEsistenti.filter(
      (c) => c.categoria === "altro" && c.unita_misura !== "kit",
    );
    extrasHydratedRef.current = progettoId;
    if (extras.length === 0) return;
    setData((d) =>
      d.prodotti_extra.length > 0
        ? d
        : {
            ...d,
            prodotti_extra: extras.map((c) => ({
              uid: crypto.randomUUID(),
              listino_id: null as string | null,
              descrizione: c.descrizione,
              quantita: Number(c.quantita) || 1,
              unita_misura: unitaFv(c.unita_misura),
              prezzo_vendita: Number(c.prezzo_unitario_vendita) || 0,
              prezzo_acquisto:
                c.prezzo_unitario_netto != null ? Number(c.prezzo_unitario_netto) : null,
            })),
          },
    );
  }, [componentiEsistenti, progettoId]);

  // Pannello, inverter e accumulo scelti vivono nelle righe dei componenti:
  // senza ripristinarli, riaprendo una bozza la Fase 5 chiedeva di nuovo i
  // modelli («Seleziona un modello di pannello dal listino»).
  const modelliHydratedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!progettoId || !componentiEsistenti || componentiEsistenti.length === 0) return;
    if (modelliHydratedRef.current === progettoId) return;
    modelliHydratedRef.current = progettoId;
    const articoloDi = (categoria: string) =>
      componentiEsistenti.find((c) => c.categoria === categoria && c.articolo_id)?.articolo_id ?? null;
    setData((d) => ({
      ...d,
      pannello_id: d.pannello_id ?? articoloDi("pannello"),
      inverter_id: d.inverter_id ?? articoloDi("inverter"),
      accumulo_id: d.accumulo_id ?? articoloDi("accumulo"),
    }));
  }, [componentiEsistenti, progettoId]);

  // Ri-idrata manodopera + servizi dalle tabelle (bozza), una volta per progetto,
  // così l'editor Fase 5 mostra le righe salvate. Guard ref anti-clobber del refetch.
  const manodoperaHydratedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!progettoId || !manodoperaEsistente) return;
    if (manodoperaHydratedRef.current === progettoId) return;
    manodoperaHydratedRef.current = progettoId;
    setData((d) =>
      d.manodopera_righe.length > 0
        ? d
        : {
            ...d,
            manodopera_righe: manodoperaEsistente.map((m) => ({
              tariffa_id: (m as { tariffa_id?: string | null }).tariffa_id ?? null,
              descrizione: m.descrizione,
              ore: Number(m.ore) || 0,
              tariffa_oraria_netta: Number(m.tariffa_oraria_netta) || 0,
              tariffa_oraria_vendita: Number(m.tariffa_oraria_vendita) || 0,
            })),
          },
    );
  }, [manodoperaEsistente, progettoId]);

  const serviziHydratedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!progettoId || !serviziEsistente) return;
    if (serviziHydratedRef.current === progettoId) return;
    serviziHydratedRef.current = progettoId;
    setData((d) =>
      d.servizi_righe.length > 0
        ? d
        : {
            ...d,
            servizi_righe: serviziEsistente.map((s) => ({
              tipo: (s as { tipo?: string }).tipo ?? "altro",
              descrizione: s.descrizione,
              quantita: Number((s as { quantita?: number }).quantita) || 1,
              prezzo_netto: Number((s as { prezzo_netto?: number }).prezzo_netto) || 0,
              prezzo_vendita: Number((s as { prezzo_vendita?: number }).prezzo_vendita) || 0,
              note_operative: (s as { note_operative?: string | null }).note_operative ?? null,
            })),
          },
    );
  }, [serviziEsistente, progettoId]);

  // Persistenza locale: salva draft ad ogni cambio di state, ma non quando
  // siamo in read-only (il DB è già la verità).
  // Fix #9 Sprint 3: debounce 800ms per evitare localStorage thrashing
  // ad ogni keystroke (su slow devices il json.stringify del draft completo
  // può diventare un collo di bottiglia con form lunghi).
  useEffect(() => {
    if (readOnlyMode || !draftScope) return;
    const timer = setTimeout(() => {
      savePersistedDraft(progettoId, {
        step,
        data,
        completedSteps: Array.from(completedSteps),
      }, draftScope);
    }, 800);
    return () => clearTimeout(timer);
  }, [step, data, completedSteps, progettoId, readOnlyMode, draftScope]);

  // beforeunload guard: avvisa se l'utente refresha/chiude con dati non salvati
  useEffect(() => {
    if (readOnlyMode) return;
    const handler = (e: BeforeUnloadEvent) => {
      // Mostra il warning solo se stiamo davvero modificando qualcosa
      if (autoSaveState === "saving" || step > 1) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [readOnlyMode, autoSaveState, step]);

  const datiCorrentiTetto = useRef(data);
  useEffect(() => { datiCorrentiTetto.current = data; }, [data]);

  const update = <K extends keyof WizardData>(k: K, v: WizardData[K]) => {
    if (readOnlyMode) {
      // F14a: dedup del toast — un singolo gesto (es. slider) chiama update()
      // più volte di fila; senza id si accumulerebbero N toast identici.
      toast.error(t("Progetto in sola lettura. Clona per creare una nuova versione."), {
        id: "fv-readonly",
      });
      return;
    }
    if (["layout_overlay","numero_pannelli_scelti","pannello_id","analisi_consumi","riferimento_tetto","consumo_annuo_kwh","costo_kwh_attuale","profilo_consumo"].includes(k)) setScenarioFin(null);
    // Confermare la stessa posizione dopo la scelta del modulo non deve
    // annullare la richiesta in corso né cancellare la resa già calcolata.
    if (k === "riferimento_tetto") {
      const pin = (v as WizardData["riferimento_tetto"])?.posizione;
      const prima = data.riferimento_tetto?.posizione;
      if (pin && prima && pin.lat === prima.lat && pin.lng === prima.lng) {
        setData(d => ({ ...d, riferimento_tetto: v as WizardData["riferimento_tetto"] }));
        return;
      }
    }
    const faldeCambiate = k === "layout_overlay" && JSON.stringify(leggiDisegnoCommerciale(v)?.mappa?.falde ?? null) !== JSON.stringify(leggiDisegnoCommerciale(data.layout_overlay)?.mappa?.falde ?? null);
    if (k === "riferimento_tetto" || faldeCambiate || ((k === "latitudine" || k === "longitudine") && data[k] !== v)) {
      versioneAnalisiTetto.current += 1;
      setAnalizzandoTetto(false);
      setScenarioFin(null);
    }
    setData((d) => {
      if (k === "riferimento_tetto") return spostaPinTettoFv(d,v as WizardData["riferimento_tetto"]);
      if(d.analisi_consumi&&k==="consumo_annuo_kwh"&&typeof v==="number"&&v>0){const a=d.analisi_consumi,evitabili=a.correzioni.costiEvitabiliAnnui;return{...d,[k]:v,analisi_consumi:aggiornaConsumiAggiuntiviFv({...a,correzioni:{...a.correzioni,consumoAnnuo:v}},v),...(evitabili!=null?{costo_kwh_attuale:evitabili/v}:{})};}
      if(d.analisi_consumi&&k==="costo_kwh_attuale"){const c={...d.analisi_consumi.correzioni};if(typeof v==="number"&&v>=0&&d.consumo_annuo_kwh)c.costiEvitabiliAnnui=v*d.consumo_annuo_kwh;else delete c.costiEvitabiliAnnui;return{...d,[k]:v,analisi_consumi:{...d.analisi_consumi,correzioni:c}};}
      const localitaCambiata = (k === "latitudine" || k === "longitudine") && d[k] !== v;
      if (!localitaCambiata) {
        const disegno = leggiDisegnoCommerciale(d.layout_overlay);
        if (k === "kit_bundle_id" && v && disegno) return { ...d, [k]: v, layout_overlay: cambiaModalitaProgettazione(disegno, true) };
        if (k === "layout_overlay") {
          const ripreso = leggiDisegnoCommerciale(v);
          const watt = Number(pannelli.find(p => p.id === d.pannello_id)?.potenza_w);
          if (ripreso && !d.kit_bundle_id) {
            const geometriaCambiata = JSON.stringify(ripreso.mappa?.falde ?? null) !== JSON.stringify(disegno?.mappa?.falde ?? null);
            // Il popup può essere stato aperto prima della risposta PVGIS.
            const precedente = disegno?.mappa;
            const piano = ripreso.mappa && precedente?.solare?.length && !geometriaCambiata &&
              precedente.origine.lat === ripreso.mappa.origine.lat && precedente.origine.lng === ripreso.mappa.origine.lng
              ? { ...ripreso, mappa: { ...ripreso.mappa, solare: precedente.solare } }
              : ripreso;
            return { ...d,[k]:v, ...(watt>0?datiDalDisegno(piano,watt):{}),...(piano.mappa?{ore_sole_annue:resaMappaFv(piano)?.ore??(geometriaCambiata?null:d.ore_sole_annue)}:{}) };
          }
        }
        if (k === "pannello_id" && disegno) {
          const articolo = pannelli.find(p => p.id === v);
          return { ...d, [k]: v, layout_overlay: { ...disegno, modulo: misureModulo(articolo) } };
        }
        return { ...d, [k]: v };
      }
      // Un altro indirizzo richiede una nuova stima. Non riutilizzare resa,
      // geometria o disegno del tetto precedente per il nuovo edificio.
      return { ...d, [k]: v, ore_sole_annue: null, superficie_tetto_disponibile_mq: null,
        numero_pannelli_max: null, potenza_max_kwp: null, qualita_dati_tetto: null,
        imagery_date: null, layout_tetto: null, azimut_tetto: null, inclinazione_tetto: null, tetto_mock: false,
        riferimento_tetto: null, layout_overlay: preventivoSenzaMappa(d.layout_overlay) ? { modalita: "senza_mappa" as const } : null };
    });
  };

  // ─── Validazione step (con bound checks) ─────────────────────────────────
  // Restituisce { valido: boolean, motivo?: string } per dare feedback puntuale.
  const stepValidation = useMemo((): { valido: boolean; motivo?: string } => {
    switch (step) {
      case 1: {
        if (!data.cliente_nome.trim()) return { valido: false, motivo: "Nome obbligatorio" };
        if (!data.cliente_cognome.trim()) return { valido: false, motivo: "Cognome obbligatorio" };
        if (!data.cliente_telefono.trim() && !data.cliente_email.trim())
          return { valido: false, motivo: "Inserisci almeno cellulare o email" };
        return { valido: true };
      }
      case 2: {
        // Niente è obbligatorio, nemmeno l'indirizzo (Florin, 22/12/2026): si chiede solo quando si calcola la resa.
        // Coordinate: consigliate per la stima solare (Solar API/PVGIS) ma NON bloccano
        // l'avanzamento — con l'autocomplete si compilano da sole; se il geocoding non le
        // trova l'utente può proseguire e rifinirle dopo. Se PRESENTI, devono essere in Italia.
        if (data.latitudine != null && data.longitudine != null && !isCoordinataItalia(data.latitudine, data.longitudine))
          return {
            valido: false,
            motivo: `Coordinate fuori Italia (range valido: lat ${ITALIA_LAT_MIN}-${ITALIA_LAT_MAX}, lng ${ITALIA_LNG_MIN}-${ITALIA_LNG_MAX})`,
          };
        return { valido: true };
      }
      case 3: {
        const problemi=problemiConsumiFv(data.analisi_consumi,data.consumo_annuo_kwh,data.costo_kwh_attuale);
        if(problemi.length)return{valido:false,motivo:problemi[0]};
        if (data.consumo_annuo_kwh == null || data.consumo_annuo_kwh < 500)
          return { valido: false, motivo: "Consumo annuo minimo 500 kWh" };
        return { valido: true };
      }
      case 5: {
        const sito = validaDatiTettoFv(data);
        if (!(Number(data.ore_sole_annue) > 0) && (data.latitudine == null || data.longitudine == null))
          return { valido: false, motivo: t("Per la resa serve l'indirizzo (fase Immobile) oppure le ore di sole scritte a mano in Impianto · Posa sul tetto") };
        if (!sito.valido) return sito;
        const issues = problemiConfigurazioneFv(data);
        return issues.length ? { valido: false, motivo: issues[0] } : { valido: true };
      }
      case 6:
        return scenarioFin != null
          ? { valido: true }
          : { valido: false, motivo: "Esegui il calcolo finanziario per proseguire" };
      case 7:
        return progettoId
          ? { valido: true }
          : { valido: false, motivo: "Progetto non ancora creato" };
      case 8:
        return progettoId
          ? { valido: true }
          : { valido: false, motivo: "Progetto non disponibile" };
      default:
        return { valido: false, motivo: "Step sconosciuto" };
    }
  }, [step, data, scenarioFin, progettoId, t]);

  const stepValido = stepValidation.valido;

  // ─── Helpers di stato auto-save ────────────────────────────────────────────
  const markSaved = useCallback(() => {
    if (!mountedRef.current) return;
    setAutoSaveState("saved");
    setLastSaveAt(new Date());
  }, []);

  /** Il modello dell'intervento scelto, da congelare nel progetto (null senza ?modello=). */
  const modelloDaCongelare = async () => {
    if (!requestedModel) return null;
    if (!modelloRichiesto || !modelSupport.supported || !effectiveCompanyId) {
      throw new Error("Il salvataggio di questo intervento deve essere attivato nel database. Nessuna offerta generica è stata creata.");
    }
    if (fvTemplate === undefined) throw new Error("Attendi il caricamento del modello aziendale prima di creare il preventivo.");
    return costruisciModelloFv(modelloRichiesto);
  };
  /** Il modello dell'azienda per l'intervento, com'è adesso, pronto da congelare nel preventivo. */
  const costruisciModelloFv = async (modelloRichiesto: { id: string }) => {
    if (!effectiveCompanyId) throw new Error("Azienda non disponibile: ricarica la pagina.");
    const [{ createFullFvTemplate, isFullFvModuleId }, { loadLocalFvTemplate }, { sincronizzaModelliAzienda }] = await Promise.all([
      import("@/lib/moduli-vendita/fullFvModules"), import("@/lib/moduli-vendita/localFvTemplates"),
      import("@/lib/moduli-vendita/archivioModelli"),
    ]);
    if (!isFullFvModuleId(modelloRichiesto.id)) throw new Error("Questo intervento non ha un modello completo. Nessuna offerta generica è stata creata.");
    // Il modello personalizzato è dell'azienda: può averlo salvato un collega da
    // un altro computer. Se il database non risponde resta la copia di questo browser.
    await sincronizzaModelliAzienda(effectiveCompanyId).catch((): void => undefined);
    const source = loadLocalFvTemplate(effectiveCompanyId, modelloRichiesto.id)?.template
      ?? createFullFvTemplate((fvTemplate ?? {}) as FvTemplate, effectiveCompanyId, modelloRichiesto.id);
    return creaModelloPreventivo("fotovoltaico", effectiveCompanyId, modelloRichiesto.id, source);
  };

  // ─── Step 2 → onboarding cliente (crea progetto in DB) ────────────────────
  // Il server chiede un titolo di almeno tre lettere: è il nome del cliente.
  const puoCreareBozza = `${data.cliente_nome} ${data.cliente_cognome}`.trim().length >= 3;
  const handleSalvaStep2 = async (): Promise<boolean> => {
    if (!puoCreareBozza) return false;
    // La posizione vale solo intera: una coordinata sola non dice dov'è l'impianto.
    const conPosizione = data.latitudine != null && data.longitudine != null;
    setSalvando(true);
    setAutoSaveState("saving");
    try {
      const titolo = `${data.cliente_nome} ${data.cliente_cognome}`.trim();
      if (!progettoId) {
        const modello_snapshot = await modelloDaCongelare();
        const { data: result, error } = await supabase.functions.invoke(
          "fv-onboarding-cliente",
          {
            body: {
              // Company effettiva (multi-azienda): il progetto va creato sotto
              // l'azienda dello switcher, altrimenti il salvataggio consumi
              // (filtrato per la company effettiva) non lo troverebbe.
              company_id: effectiveCompanyId ?? undefined,
              titolo,
              // Snapshot recapiti cliente: così la bozza ripristina la Fase 1
              // anche senza contatto CRM collegato (inserimento manuale) o su un
              // altro dispositivo (dove il draft localStorage non esiste).
              cliente_nome: data.cliente_nome || null,
              cliente_cognome: data.cliente_cognome || null,
              cliente_telefono: data.cliente_telefono || null,
              cliente_email: data.cliente_email || null,
              cointestatario_nome: data.cointestatario_nome || null,
              cointestatario_cognome: data.cointestatario_cognome || null,
              cointestatario_codice_fiscale: data.cointestatario_codice_fiscale || null,
              cliente_tipo: data.cliente_tipo,
              ...(data.cliente_tipo==="azienda"?{scenario_finanziamento:data.economia_azienda?.parametri.modo??data.finanziamento_modalita}:{}),
              cliente_ragione_sociale: data.cliente_ragione_sociale || null,
              cliente_codice_fiscale: data.cliente_codice_fiscale || null,
              cliente_partita_iva: data.cliente_partita_iva || null,
              cliente_codice_univoco: data.cliente_codice_univoco || null,
          cointestatario_email: data.cointestatario_email || null,
          cointestatario_telefono: data.cointestatario_telefono || null,
              // Link CRM: aggancia il contatto e l'opportunità di provenienza
              // alla creazione del progetto (parità con SerramentiWizard). Senza
              // questi due campi il preventivo FV non risultava collegato.
              cliente_id: data.cliente_id ?? null,
              opportunita_crm_id: urlOpportunityId ?? null,
              // Il modello dell'intervento nasce col progetto: mai un preventivo
              // «di modello» salvato senza il suo modello.
              modello_snapshot,
              archetipo: data.archetipo,
              indirizzo: data.indirizzo,
              comune: data.comune || undefined,
              provincia: data.provincia || undefined,
              cap: data.cap || undefined,
              regione: data.regione || undefined,
              popolazione_comune: data.popolazione_comune ?? undefined,
              latitudine: conPosizione ? data.latitudine : null,
              longitudine: conPosizione ? data.longitudine : null,
              tipologia_immobile: data.tipologia_immobile,
              superficie_immobile_mq: data.superficie_immobile_mq ?? undefined,
              prima_casa: data.prima_casa,
              senza_mappa: preventivoSenzaMappa(data.layout_overlay),
              consumo_annuo_kwh: data.consumo_annuo_kwh ?? 3500,
              costo_kwh_attuale: data.costo_kwh_attuale,
              tariffa_tipo: data.tariffa_tipo,
              profilo_consumo: data.profilo_consumo,
              isee: data.isee ?? undefined,
              numero_figli: data.numero_figli,
              reddito_annuo_dichiarato: data.reddito_annuo_dichiarato ?? undefined,
            },
          }
        );
        // Il messaggio vero sta nel corpo della risposta: `error.message` e' sempre la frase inglese generica.
        if (error) throw new Error(await edgeErrorMessage(error, "Creazione del preventivo non riuscita"));
        const newId = (result as { progetto_id?: string } | null)?.progetto_id;
        // Difesa: se la edge function risponde senza progetto_id non avanziamo
        // con id undefined (gli step successivi farebbero no-op silenziosi).
        if (!newId) throw new Error("Risposta del server priva di progetto_id");
        if (!mountedRef.current) return false;
        setProgettoId(newId);
        // La bozza ora vive in DB: il draft locale "nuovo" (pre-creazione) va
        // rimosso, altrimenti al prossimo /nuovo verrebbe ripristinato quello
        // stale/quasi vuoto invece della vera bozza (bug "ripristina non
        // riprende la bozza").
        clearPersistedDraft(null, draftScope);
        toast.success(t("Progetto creato — continua con i consumi"));
      } else {
        await aggiornaProgetto.mutateAsync({
          id: progettoId,
          patch: {
            // Snapshot recapiti cliente (aggiornati se l'utente li modifica).
            cliente_id: data.cliente_id ?? null,
            cliente_nome: data.cliente_nome || null,
            cliente_cognome: data.cliente_cognome || null,
            cliente_telefono: data.cliente_telefono || null,
            cliente_email: data.cliente_email || null,
            cointestatario_nome: data.cointestatario_nome || null,
            cointestatario_cognome: data.cointestatario_cognome || null,
            cointestatario_codice_fiscale: data.cointestatario_codice_fiscale || null,
            cliente_tipo: data.cliente_tipo,
              ...(data.cliente_tipo==="azienda"?{scenario_finanziamento:data.economia_azienda?.parametri.modo??data.finanziamento_modalita}:{}),
            cliente_ragione_sociale: data.cliente_ragione_sociale || null,
            cliente_codice_fiscale: data.cliente_codice_fiscale || null,
            cliente_partita_iva: data.cliente_partita_iva || null,
            cliente_codice_univoco: data.cliente_codice_univoco || null,
          cointestatario_email: data.cointestatario_email || null,
          cointestatario_telefono: data.cointestatario_telefono || null,
            titolo: `${data.cliente_nome} ${data.cliente_cognome}`.trim() || undefined,
            archetipo: data.archetipo,
            indirizzo: data.indirizzo,
            comune: data.comune,
            provincia: data.provincia,
            cap: data.cap,
            regione: data.regione,
            popolazione_comune: data.popolazione_comune,
            latitudine: data.latitudine,
            longitudine: data.longitudine,
            tipologia_immobile: data.tipologia_immobile,
            superficie_immobile_mq: data.superficie_immobile_mq,
            prima_casa: data.prima_casa,
          } as never,
        });
      }
      if (!mountedRef.current) return false;
      markSaved();
      goTo(3, { markCompleted: true });
      return true;
    } catch (e) {
      if (!mountedRef.current) return false;
      setAutoSaveState("error");
      toast.error(t("Salvataggio non riuscito: {e}", { e: String(describeError(e) ?? "") }));
      return false;
    } finally {
      if (mountedRef.current) setSalvando(false);
    }
  };

  // ─── Step 3 → salva consumi ──────────────────────────────────────────────
  const handleSalvaStep3 = async () => {
    if (!progettoId) {
      // Nessun progetto creato (es. Fase 1 non salvata correttamente): niente
      // return silenzioso — "Avanti" sembrava non funzionare. Dai feedback + recupera.
      toast.error(t("Completa la Fase 1 (Cliente) e premi Avanti per creare il progetto, poi prosegui."));
      goTo(1);
      return;
    }
    setSalvando(true);
    setAutoSaveState("saving");
    try {
      await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          analisi_consumi: data.analisi_consumi ?? null,
          consumo_annuo_kwh: data.consumo_annuo_kwh,
          costo_kwh_attuale: data.costo_kwh_attuale,
          tariffa_tipo: data.tariffa_tipo,
          profilo_consumo: data.profilo_consumo,
          isee: data.isee,
          numero_figli: data.numero_figli,
          reddito_annuo_dichiarato: data.reddito_annuo_dichiarato,
        } as never,
      });
      if (!mountedRef.current) return;
      markSaved();
      goTo(5, { markCompleted: true });
    } catch (e) {
      if (!mountedRef.current) return;
      setAutoSaveState("error");
      toast.error(t("Salvataggio consumi: {e}", { e: String(describeError(e) ?? "") }));
    } finally {
      if (mountedRef.current) setSalvando(false);
    }
  };

  // ─── Step 4 → analisi tetto ───────────────────────────────────────────────
  const handleAnalizzaTetto = async (fonteRichiesta?: "solar_api" | "pvgis") => {
    // F14b: in sola lettura l'analisi è disabilitata — esci subito senza
    // invocare le edge function né scrivere sul progetto.
    if (readOnlyMode) return;
    if (data.latitudine == null || data.longitudine == null) return;
    const versione = ++versioneAnalisiTetto.current;
    setAnalizzandoTetto(true);
    try {
      let result: Record<string, unknown> | null = null;
      // Fonte realmente usata: se la Solar API fallisce, ripieghiamo su PVGIS
      // così l'analisi tetto restituisce SEMPRE dei dati (niente vicolo cieco).
      const fonteScelta = fonteRichiesta ?? data.fonte_dati_tetto;
      let fonteEffettiva: "solar_api" | "pvgis" = fonteScelta === "pvgis" ? "pvgis" : "solar_api";

      const chiamaPvgis = async (): Promise<Record<string, unknown>> => {
        const disegno=leggiDisegnoCommerciale(data.layout_overlay),mappa=disegno?.mappa,coordinate=data.riferimento_tetto?.posizione??mappa?.origine??{lat:data.latitudine,lng:data.longitudine};
        if(mappa?.falde.length){
          const solare:NonNullable<typeof mappa.solare>=[];
          for(let i=0;i<mappa.falde.length;i+=3){const gruppo=await Promise.all(mappa.falde.slice(i,i+3).map(async f=>{
            const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),25000);
            try{const {data:r,error}=await supabase.functions.invoke("fv-pvgis-fetch",{body:{lat:coordinate.lat,lng:coordinate.lng,kwp:1,tilt:f.inclinazione,azimuth_solar:f.azimut},signal:controller.signal});
              if(error)throw Error(await edgeErrorMessage(error,"Stima della falda non disponibile"));
              if(r?._mock)throw Error("PVGIS non disponibile: inserisci una stima tecnica manuale oppure riprova.");
              const ore=Number(r?.ore_sole_annue_equivalenti),mensili=r?.produzione_mensile_kwh as unknown;
              if(!(ore>0&&ore<=4000)||!Array.isArray(mensili)||mensili.length!==12||!mensili.every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=0))throw Error("PVGIS non ha restituito una stima completa della falda.");
              const totale=mensili.reduce((a,b)=>a+b,0);if(!(totale>0))throw Error("Produzione mensile della falda non disponibile.");
              return{faldaId:f.id,ore,pesiMensili:mensili.map(x=>x/totale)};
            }finally{clearTimeout(timeout);}
          }));solare.push(...gruppo);}
          const piano={...disegno,mappa:{...mappa,solare}},resa=resaMappaFv(piano);if(!resa)throw Error("Stima delle falde non valida.");fonteEffettiva="pvgis";
          return{fonte:"pvgis",ore_sole_annue_equivalenti:resa.ore,layout_analizzato:piano};
        }
        const { data: r, error } = await supabase.functions.invoke("fv-pvgis-fetch", {
          body: { lat: coordinate.lat, lng: coordinate.lng, kwp: data.potenza_kwp > 0 ? data.potenza_kwp : 1 },
        });
        if (error) throw new Error(await edgeErrorMessage(error, "Dati PVGIS non disponibili"));
        if (r?._mock) throw new Error(t("PVGIS non disponibile. Riprova o inserisci una stima tecnica manuale."));
        fonteEffettiva = "pvgis";
        return r as Record<string, unknown>;
      };

      if (fonteScelta === "solar_api") {
        try {
          const { data: r, error } = await supabase.functions.invoke("fv-solar-api-fetch", {
            body: { lat: data.riferimento_tetto?.posizione.lat??data.latitudine, lng: data.riferimento_tetto?.posizione.lng??data.longitudine, progetto_id: progettoId },
          });
          if (error) throw new Error(await edgeErrorMessage(error, "Dati Solar API non disponibili"));
          const sr = r as Record<string, unknown>;
          // La Solar API risponde 200 con `error` quando l'edificio non è coperto
          // o l'API rifiuta la richiesta → fallback automatico a PVGIS.
          if (sr?.error) throw new Error(String(sr.message ?? sr.error));
          result = sr;
          fonteEffettiva = "solar_api";
        } catch (solarErr) {
          if (!mountedRef.current || versione !== versioneAnalisiTetto.current) return;
          toast.message(t("Solar API non disponibile per questo edificio — uso PVGIS"), {
            description: describeError(solarErr),
          });
          result = await chiamaPvgis();
        }
      } else if (fonteScelta === "pvgis") {
        result = await chiamaPvgis();
      }

      if (!mountedRef.current || versione !== versioneAnalisiTetto.current) return;
      if (!result) {
        toast.error(t("Nessun dato dal servizio. Prova un'altra fonte o usa l'inserimento manuale."));
        return;
      }

      let layoutAnalizzato=leggiDisegnoCommerciale(result.layout_analizzato);
      // La stima aggiorna l'irraggiamento, conservando le modifiche alla posa fatte durante la richiesta.
      const posaCorrente=leggiDisegnoCommerciale(datiCorrentiTetto.current.layout_overlay);
      if(layoutAnalizzato?.mappa&&posaCorrente?.mappa)layoutAnalizzato={...posaCorrente,mappa:{...posaCorrente.mappa,solare:layoutAnalizzato.mappa.solare}};
      const ore =
        (layoutAnalizzato?resaMappaFv(layoutAnalizzato)?.ore:null) ??
        (result.ore_sole_annue as number) ??
        (result.ore_sole_annue_equivalenti as number) ??
        null;
      const isMock = result._mock === true;
      if(layoutAnalizzato)setData(d=>({...d,layout_overlay:layoutAnalizzato}));
      const qualitaTetto = isMock ? "mock" : ((result.qualita as string) ?? null);

      // PVGIS misura l'irraggiamento, non la capienza del tetto. Nessun
      // massimo fittizio ricavato da 60 m² o da un pannello standard da 540 W.
      const positivo = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
      const numMax = fonteEffettiva === "solar_api" ? positivo(result.numero_pannelli_max) : null;
      const kwpMax = fonteEffettiva === "solar_api" ? positivo(result.potenza_max_kwp) : null;
      const supTetto = fonteEffettiva === "solar_api" ? positivo(result.superficie_tetto_disponibile_mq) : null;

      // F16: layout/azimut/inclinazione — la Solar API fornisce sia l'etichetta
      // ("S 180°") sia il valore numerico in gradi. Teniamo l'etichetta nello
      // stato locale (UI) ma persistiamo il numero (colonna numeric in DB).
      const layoutTetto =
        fonteEffettiva === "solar_api"
          ? ((result.layout_suggerito as WizardData["layout_tetto"]) ?? null)
          : null;
      const azimutDeg =
        fonteEffettiva === "solar_api"
          ? ((result.azimut_dominante_deg as number) ?? null)
          : null;
      const inclinazioneDeg =
        fonteEffettiva === "solar_api"
          ? ((result.tilt_dominante_deg as number) ?? null)
          : null;

      update("ore_sole_annue", ore);
      update("numero_pannelli_max", numMax);
      update("potenza_max_kwp", kwpMax);
      update("superficie_tetto_disponibile_mq", supTetto);
      update("fonte_dati_tetto", fonteEffettiva);
      update("qualita_dati_tetto", qualitaTetto);
      update("imagery_date", (result.imagery_date as string) ?? null);
      // Cattura il layout reale dei pannelli (solo Solar API lo fornisce): oggi
      // veniva scartato; ora alimenta la vista "Disposizione reale dei pannelli".
      update("layout_tetto", layoutTetto);
      // Orientamento prevalente reale della falda (azimut + pendenza) da Solar API.
      // Etichetta in stato locale; valore numerico persistito in DB.
      update(
        "azimut_tetto",
        azimutDeg != null ? etichettaAzimut(azimutDeg) : null,
      );
      update("inclinazione_tetto", inclinazioneDeg);

      if (progettoId) await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          fonte_dati_tetto: fonteEffettiva,
          ore_sole_annue: ore,
          superficie_tetto_disponibile_mq: supTetto,
          layout_overlay: layoutAnalizzato??datiCorrentiTetto.current.layout_overlay,
          numero_pannelli_max: numMax,
          potenza_max_kwp: kwpMax,
          qualita_dati_tetto: qualitaTetto,
          imagery_date: (result.imagery_date as string) ?? null,
          // F16: persisti geometria reale del tetto (vedi migrazione
          // 20271021000000_fv_progetti_dati_tetto.sql).
          azimut_tetto: azimutDeg,
          inclinazione_tetto: inclinazioneDeg,
          layout_tetto: layoutTetto,
          // Ombreggiamento vicino (frazione 0..1): persistito con gli altri campi
          // dello Step 4 così sopravvive a reload e arriva al motore di calcolo.
          perdita_ombreggiamento_pct: data.perdita_ombreggiamento_pct ?? 0,
        } as never,
      });

      if (!mountedRef.current || versione !== versioneAnalisiTetto.current) return;
      markSaved();
      // Fix #16 Sprint 3: traccia se i dati sono mock per warning persistente
      update("tetto_mock", isMock);
      // F10: toast difensivo contro null + nota quando la geometria è stimata.
      const oreTxt = ore != null ? t("{n} h sole/anno", { n: ore.toFixed(0) }) : t("ore sole non disponibili");
      const maxTxt = numMax != null ? t("max {n} pannelli", { n: numMax }) : t("geometria da definire");
      const stimaTxt = isMock ? ` ${t("(dati dimostrativi)")}` : "";
      toast.success(t("Tetto analizzato: {oreTxt} · {maxTxt}{stimaTxt}", { oreTxt, maxTxt, stimaTxt }));
    } catch (e) {
      if (!mountedRef.current || versione !== versioneAnalisiTetto.current) return;
      toast.error(
        t("Analisi tetto fallita: {e}. Puoi cambiare fonte o passare a \"Manuale\".", { e: String(describeError(e) ?? "") }),
      );
    } finally {
      if (mountedRef.current && versione === versioneAnalisiTetto.current) setAnalizzandoTetto(false);
    }
  };

  // ─── Step 5 → configurazione + componenti ─────────────────────────────────
  // ─── Step 4 → salva i dati del tetto ─────────────────────────────────────
  // «Avanti» passava alla Fase 5 senza salvare: i valori scritti a mano non
  // arrivavano al calcolo, che si fermava per le ore di sole mancanti o usava
  // quelli di un'analisi fatta prima.
  const handleSalvaStep5 = async (opts?: { skipNav?: boolean }) => {
    if (!progettoId) return;
    if (!opts?.skipNav) setSalvando(true);
    setAutoSaveState("saving");
    try {
      const issues = problemiConfigurazioneFv(data, { pannelli, inverter, accumuli });
      if (issues.length) throw new Error(issues.join('. '));
      if (!opts?.skipNav) {
        const sito = validaDatiTettoFv(data);
        if (!sito.valido) throw new Error(sito.motivo);
      }
      const sitoPatch = {...campiTetto(data), perdita_ombreggiamento_pct:data.perdita_ombreggiamento_pct ?? 0};
      if (localConversationalAi) {
        const expected=configurationVersionRef.current;
        const result=await atomicConfiguration.mutateAsync(fvConfigurationPayload(data, { pannelli, inverter, accumuli }, {
          companyId: effectiveCompanyId!, projectId: progettoId, updatedAt: expected?.projectId===progettoId?expected.updatedAt:'',
        }));
        configurationVersionRef.current={projectId:progettoId,updatedAt:result.updatedAt};
        // La RPC salva già geometria e pin. Aggiorna solo i campi solari esterni alla RPC.
        const {layout_overlay, riferimento_tetto, ...solare} = sitoPatch;
        await aggiornaProgetto.mutateAsync({id:progettoId,patch:solare as never});
      } else {
      await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          numero_pannelli_scelti: data.numero_pannelli_scelti,
          potenza_kwp: data.potenza_kwp,
          con_accumulo: data.con_accumulo,
          capacita_accumulo_kwh: data.capacita_accumulo_kwh,
          con_wallbox: data.con_wallbox,
          con_ottimizzatori: data.con_ottimizzatori,
          kit_bundle_id: data.kit_bundle_id,
          kit_nome: data.kit_nome,
          kit_prezzo: data.kit_prezzo,
          // Prezzo di vendita libero: solo in configurazione manuale. Un kit ha
          // già il suo prezzo chiavi-in-mano → azzera l'eventuale override.
          prezzo_vendita_manuale: data.kit_bundle_id ? null : data.prezzo_vendita_manuale,
          iva_aliquota: aliquotaIvaFv(data.iva_aliquota),
          ...sitoPatch,
          analisi_consumi: data.analisi_consumi ?? null,

        } as never,
      });

      // Componenti dal listino: le righe le decide `righeComponentiFv`, le stesse che
      // l'anteprima a destra mostra a chi prepara il preventivo.
      const comp = righeComponentiFv(data, { pannelli, inverter, accumuli });

      await upsertComponenti.mutateAsync({
        progetto_id: progettoId,
        righe: comp,
        replace: true,
      });

      // ── Manodopera e servizi: righe scelte/editate dal commerciale ──────
      // Fonte unica = lo stato del wizard (data.manodopera_righe / servizi_righe),
      // pre-popolato dai default d'anagrafica ma sempre modificabile. Per un kit
      // chiavi-in-mano sono vuote a meno che il commerciale non aggiunga extra.
      await upsertManodopera.mutateAsync({
        progetto_id: progettoId,
        replace: true,
        righe: data.manodopera_righe.map((r, i) => {
          const vendita = Number(r.tariffa_oraria_vendita) || 0;
          const netto = Number(r.tariffa_oraria_netta) || 0;
          return {
            tariffa_id: r.tariffa_id,
            descrizione: r.descrizione || "Manodopera",
            ore: Number(r.ore) || 0,
            tariffa_oraria_netta: netto,
            tariffa_oraria_vendita: vendita,
            margine_pct: vendita > 0 ? (vendita - netto) / vendita : 0,
            ordinamento: i + 1,
          };
        }),
      });
      await upsertServizi.mutateAsync({
        progetto_id: progettoId,
        replace: true,
        righe: data.servizi_righe.map((r, i) => ({
          tipo: tipoServizioFv(r.tipo),
          descrizione: r.descrizione || "Servizio",
          quantita: Number(r.quantita) || 1,
          prezzo_netto: Number(r.prezzo_netto) || 0,
          prezzo_vendita: Number(r.prezzo_vendita) || 0,
          ordinamento: i + 1,
          note_operative: r.note_operative ?? null,
        })),
      });
      }

      if (!mountedRef.current) return;
      markSaved();
      // Fix #4 Sprint 3: invalida scenarioFin precedente — la configurazione è
      // cambiata (tariffa/componenti/accumulo), il calcolo finanziario va rifatto.
      setScenarioFin(null);
      setScenarioErr(null);
      autoCalcRequested.current = null;
      if (!opts?.skipNav) goTo(6, { markCompleted: true });
    } catch (e) {
      if (!mountedRef.current) return;
      setAutoSaveState("error");
      toast.error(t("Salvataggio configurazione: {e}", { e: String(describeError(e) ?? "") }));
      if (opts?.skipNav) throw e; // in generazione: propaga per non emettere importi stantii
    } finally {
      if (!opts?.skipNav && mountedRef.current) setSalvando(false);
    }
  };

  // ─── Step 6 → calcolo finanziario ─────────────────────────────────────────
  const handleCalcolaFinanziario = useCallback(async (opts?: { silent?: boolean }): Promise<Record<string, unknown> | null> => {
    if (!progettoId) return null;
    setCalcolandoFinanziario(true);
    setScenarioErr(null);
    try {
      // Persisti sconto + prezzo di vendita LIBERO a corpo PRIMA del calcolo:
      // l'edge legge sconto_tipo/valore e prezzo_vendita_manuale dalla riga
      // fv_progetti (clamp sconto + override "a corpo" server-side). Così gli
      // importi finali sono coerenti anche se il calcolo parte fuori dal percorso
      // lineare Step5→Step6 (es. Ricalcola dalla card sconto in Fase 5).
      if (!readOnlyMode) {
        const scontoAttivo = data.sconto_valore != null && data.sconto_valore > 0;
        await aggiornaProgetto.mutateAsync({
          id: progettoId,
          versioneAttesa: configurationVersionRef.current?.projectId === progettoId ? configurationVersionRef.current.updatedAt : undefined,
          patch: {
            sconto_tipo: scontoAttivo ? data.sconto_tipo : null,
            sconto_valore: scontoAttivo ? data.sconto_valore : null,
            prezzo_vendita_manuale: data.kit_bundle_id ? null : (data.prezzo_vendita_manuale ?? null),
            // L'IVA scelta: il calcolo la legge dalla riga (prima restava sempre il 10%).
            iva_aliquota: aliquotaIvaFv(data.iva_aliquota),
            // L'ombreggiamento cambiato dopo l'analisi del tetto: senza, il calcolo usava quello vecchio.
            perdita_ombreggiamento_pct: data.perdita_ombreggiamento_pct ?? 0,
          } as never,
        });
      }
      const primaDelCalcolo = configurationVersionRef.current;
      const { data: result, error } = await supabase.functions.invoke(
        "fv-calcolo-finanziario",
        { body: { progetto_id: progettoId, versione_attesa: !readOnlyMode && primaDelCalcolo?.projectId === progettoId ? primaDelCalcolo.updatedAt : undefined } },
      );
      // Il messaggio vero (es. «Progetto non trovato») sta nel corpo della risposta, non in `error.message`.
      if (error) throw new Error(await edgeErrorMessage(error, "Calcolo non riuscito"));
      if (!mountedRef.current) return null;
      const versione = result?.versione_progetto;
      if (versione?.id === progettoId && versione.updated_at && configurationVersionRef.current === primaDelCalcolo) {
        configurationVersionRef.current = { projectId: progettoId, updatedAt: versione.updated_at };
      }
      setScenarioFin(result as Record<string, unknown>);
      setCompletedSteps((s) => new Set(s).add(6));
      // Nota clamp server-side: se lo sconto richiesto superava le regole
      // aziendali, l'edge lo ha limitato — avvisa il venditore.
      const costiRes = (result as { costi?: { sconto_limitato?: boolean; sconto_eur_applicato?: number } } | null)
        ?.costi;
      if (costiRes?.sconto_limitato) {
        toast.warning(
          t("Sconto oltre il massimo consentito dalle regole aziendali: applicato {valore}.", { valore: formatEur(costiRes.sconto_eur_applicato ?? 0) }),
        );
      }
      if (!opts?.silent) toast.success(t("Calcolo finanziario completato"));
      return (result as Record<string, unknown>) ?? null;
    } catch (e) {
      if (!mountedRef.current) return null;
      const msg = describeError(e);
      setScenarioErr(msg);
      toast.error(t("Calcolo finanziario fallito: {msg}", { msg: String(msg ?? "") }));
      return null;
    } finally {
      if (mountedRef.current) setCalcolandoFinanziario(false);
    }
    // aggiornaProgetto escluso dalle deps (identità instabile di useMutation);
    // le dipendenze dati sono progettoId + sconto + prezzo libero correnti.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progettoId, readOnlyMode, data.sconto_tipo, data.sconto_valore, data.prezzo_vendita_manuale, data.kit_bundle_id, data.iva_aliquota, localConversationalAi]);

  // Auto-calcolo entrando nello step 6
  const autoCalcRequested = useRef<string | null>(null);

  // Fix #7 Sprint 3: reset auto-calc + scenario quando progettoId cambia
  // (es. utente apre URL diretto di un progetto diverso senza unmount).
  useEffect(() => {
    autoCalcRequested.current = null;
    setScenarioFin(null);
    setScenarioErr(null);
  }, [progettoId]);

  useEffect(() => {
    if (
      step === 6 &&
      progettoId &&
      !scenarioFin &&
      !scenarioErr &&
      !calcolandoFinanziario &&
      autoCalcRequested.current !== progettoId
    ) {
      autoCalcRequested.current = progettoId;
      void handleCalcolaFinanziario();
    }
  }, [step, progettoId, scenarioFin, scenarioErr, calcolandoFinanziario, handleCalcolaFinanziario]);

  // ─── Step 6 → salva finanziamento scelto su fv_progetti (Sprint 4) ───────
  // Persiste tabella + durata + rata + TAEG/TAN reali per l'edge function PDF.
  // Best-effort: se non c'è tabella scelta (cash o no top match), salva solo
  // i campi base e null per le FK.
  const handleSalvaStep6 = async () => {
    if (!progettoId) return;
    setSalvando(true);
    setAutoSaveState("saving");
    try {
      if(data.cliente_tipo==="azienda"){
        const e=data.economia_azienda;if(!e?.snapshot||!effectiveCompanyId||investimentoCorrente==null)throw new Error("Conferma il calcolo azienda prima di proseguire.");
        const input={companyId:effectiveCompanyId,clienteRiferimento:riferimentoClienteEconomia(data),imponibile:Math.round(Number(investimentoCorrente)/(1+aliquotaIvaFv(data.iva_aliquota))*100)/100,iva:aliquotaIvaFv(data.iva_aliquota),produzioneAnnua:Math.round(Number(scenarioFin?.produzione_annua_kwh??stimaProduzioneFv(data))*100)/100,parametri:e.parametri};
        if(!snapshotEconomiaValido(e.snapshot,input))throw new Error("Prezzo, produzione o condizioni sono cambiati: conferma di nuovo il calcolo azienda.");
        const snapshot=creaSnapshotEconomia(input,e.snapshot.creato);
        await aggiornaProgetto.mutateAsync({id:progettoId,patch:{economia_azienda:{parametri:e.parametri,snapshot},scenario_finanziamento:e.parametri.modo,finanziamento_rata_eur:(e.parametri.modo==="noleggio"||e.parametri.modo==="leasing")?snapshot.risultato.canoneMensileEquivalente:e.parametri.modo==="rate"?e.parametri.rataFinanziamento:null,finanziamento_durata_mesi:e.parametri.modo==="leasing"?e.parametri.leasing?.durataMesi??null:e.parametri.modo==="noleggio"?e.parametri.durataNoleggioMesi:e.parametri.modo==="rate"?e.parametri.durataFinanziamentoMesi:null,finanziamento_totale_dovuto_eur:snapshot.risultato.totalePagamenti,finanziamento_tabella_id:null,finanziamento_tan:null,finanziamento_taeg:null} as never});
        if(!mountedRef.current)return;markSaved();goTo(7,{markCompleted:true});return;
      }
      const scelta = data.finanziamento_modalita === "rate"
        ? finanziamentoSelezionatoFv(data.tabella_finanziamento_id, topFinanziamenti, data.durata_mesi_scelta)
        : null;
      const tabId = scelta?.id ?? null;
      const tabRata = scelta?.rata ?? null;
      let rataEur: number | null = null;
      let taegPct: number | null = null;
      let tanPct: number | null = null;
      let totaleDovuto: number | null = null;
      // La durata che si salva è quella su cui è fatta la rata (il noleggio la porta fra 36 e 144 mesi).
      let durataMesi: number | null = data.durata_mesi_scelta;
      if (data.finanziamento_modalita === "rate" && tabRata) {
        rataEur = tabRata.importo_rata;
        taegPct = tabRata.taeg;
        tanPct = tabRata.tan;
        totaleDovuto = tabRata.importo_totale_dovuto;
      } else if (data.finanziamento_modalita === "zero" && data.durata_mesi_scelta) {
        const inv = Number(investimentoCorrente) || 0;
        // Al centesimo: a tasso zero «rata × rate = prezzo». Arrotondata all'euro, 60 rate da
        // 12.345,67 € uscivano da 206 € (12.360 in tutto, 14 € in più del prezzo).
        rataEur = Math.round((inv / data.durata_mesi_scelta) * 100) / 100;
        taegPct = 0;
        tanPct = 0;
        totaleDovuto = inv;
      } else if (data.finanziamento_modalita === "noleggio") {
        const scenarioC = scenarioFin as Record<string, unknown> | null;
        const scenarioCosti = scenarioC?.costi as
          | { prezzo_vendita_netto?: number; prezzo_vendita_iva_inclusa?: number }
          | undefined;
        const invNetto =
          Number(scenarioCosti?.prezzo_vendita_netto) ||
          Math.round((Number(progettoEsistente?.prezzo_vendita_iva_inclusa) || 0) / (1 + aliquotaIvaFv(data.iva_aliquota)));
        const risparmioAnno1 =
          Number(scenarioC?.risparmio_bolletta_eur ?? 0) +
          Number(scenarioC?.ricavi_rid_eur ?? 0);
        const rental = calcolaFvNoleggioOperativo({
          archetipo: data.archetipo,
          investimentoNetto: invNetto,
          risparmioAnno1,
          durataMesi: data.durata_mesi_scelta ?? Number(fvTemplate?.noleggio_durata_default_mesi ?? 84),
          manutenzioneAnnua: Number(fvTemplate?.manutenzione_annua_eur ?? 0),
          aliquotaRisparmioFiscale: Number(fvTemplate?.noleggio_aliquota_fiscale_pct ?? 0.24),
          fattoreCanone:
            fvTemplate?.noleggio_fattore_default == null
              ? null
              : Number(fvTemplate.noleggio_fattore_default),
        });
        if (!rental.eligible) {
          throw new Error("Il noleggio operativo FV e' disponibile solo per aziende, condomini o CER.");
        }
        rataEur = rental.canone_mensile;
        taegPct = 0;
        tanPct = 0;
        totaleDovuto = Math.round(rental.canone_mensile * rental.durata_mesi * 100) / 100;
        // Con 24 mesi richiesti il canone è calcolato su 36: il PDF scriveva «canone × 24 mesi»,
        // un canone che in 24 mesi non copre l'impianto.
        durataMesi = rental.durata_mesi;
      }
      // Validazione antiusura ARERA: TAEG > 25% blocca (soglia conservativa)
      if (taegPct != null && taegPct > 25) {
        throw new Error(
          `TAEG ${taegPct.toFixed(2)}% supera la soglia ARERA antiusura (~25%). Verifica la tabella finanziamento.`,
        );
      }
      await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          scenario_finanziamento: data.finanziamento_modalita,
          finanziamento_tabella_id: data.finanziamento_modalita === "rate" ? tabId : null,
          finanziamento_durata_mesi:
            data.finanziamento_modalita === "cash" ? null : durataMesi,
          finanziamento_rata_eur: rataEur,
          finanziamento_taeg: taegPct,
          finanziamento_tan: tanPct,
          finanziamento_totale_dovuto_eur: totaleDovuto,
          modalita_pagamento: data.modalita_pagamento,
          // Sconto commerciale (già persistito da handleCalcolaFinanziario,
          // ribadito qui per coprire modifiche post-calcolo senza ricalcolo).
          sconto_tipo: data.sconto_valore != null && data.sconto_valore > 0 ? data.sconto_tipo : null,
          sconto_valore: data.sconto_valore != null && data.sconto_valore > 0 ? data.sconto_valore : null,
        } as never,
      });
      if (!mountedRef.current) return;
      markSaved();
      goTo(7, { markCompleted: true });
    } catch (e) {
      if (!mountedRef.current) return;
      setAutoSaveState("error");
      toast.error(t("Salvataggio finanziamento: {e}", { e: String(describeError(e) ?? "") }));
    } finally {
      if (mountedRef.current) setSalvando(false);
    }
  };

  // ─── Step 8 → genera preventivo + emetti ─────────────────────────────────
  // Fix #13 (Sprint 3 cleanup): in v2 il template HTML è UNICO per tutti e 3
  // i tipi (vendita/tecnico/mobile) — generare 3 versioni in parallelo
  // significava 3 invocazioni edge function che si overwrite stesso path
  // nello storage. Ora generiamo SOLO la versione "vendita" configurabile.
  // Tecnico/Mobile saranno template differenziati in W2.
  const handleGeneraEdEmetti = async (opts?: { confermaSenzaPrezzo?: boolean }) => {
    if (!progettoId) return;
    // Guard sola-lettura: un progetto firmato/emesso/annullato ha tutti gli step
    // "completati" → la tab bar consente di arrivare allo Step 8. Senza questo
    // guard, "Genera ed emetti" riscriverebbe stato="emesso" (regredendo un
    // firmato) e rigenererebbe il PDF.
    if (readOnlyMode) {
      toast.info(t("Progetto in sola lettura: clonalo per generare una nuova versione."));
      return;
    }
    setSalvando(true);
    try {
      // Importi sempre coerenti col configurato: ri-salva la Fase 5 (kit/componenti/
      // manodopera/servizi/prezzo libero) e ricalcola PRIMA di generare. Il PDF legge
      // esclusivamente il denormalizzato fv_progetti.prezzo_vendita_iva_inclusa, che
      // solo il calcolo finanziario aggiorna: senza questo passo, saltare da Fase 5 a
      // Fase 8 (tab-bar, progetto già completato) emetterebbe prezzo/sconto vecchi.
      const rataSalvata = async () => {
        const { data: riga } = await supabase
          .from("fv_progetti" as never)
          .select("finanziamento_rata_eur")
          .eq("id", progettoId)
          .maybeSingle();
        return Number((riga as { finanziamento_rata_eur?: number | null } | null)?.finanziamento_rata_eur) || 0;
      };
      if (data.cliente_tipo !== "azienda" && data.finanziamento_modalita === "rate") {
        try { finanziamentoSelezionatoFv(data.tabella_finanziamento_id, topFinanziamenti, data.durata_mesi_scelta); }
        catch (e) { goTo(6); throw e; }
      }
      const rataPrima = await rataSalvata();
      await handleSalvaStep5({ skipNav: true });
      if (!mountedRef.current) return;
      const recalc = await handleCalcolaFinanziario({ silent: true });
      if (!mountedRef.current) return;
      if (!recalc) return; // errore di calcolo già segnalato: non emettere importi stantii
      // Niente kit, niente prezzo a corpo e componenti a 0 € (listino vuoto): il
      // totale sarebbe di sole pratiche e posa. Si chiede prima di emettere.
      const costiRecalc = (recalc as {
        costi?: { costo_componenti_vendita?: number | null; prezzo_vendita_iva_inclusa?: number | null };
      }).costi;
      if (
        !opts?.confermaSenzaPrezzo &&
        mancaPrezzoDiVendita({
          kit_bundle_id: data.kit_bundle_id,
          prezzo_vendita_manuale: data.prezzo_vendita_manuale,
          costo_componenti_vendita: costiRecalc?.costo_componenti_vendita ?? null,
        })
      ) {
        setSenzaPrezzo({ totale: Number(costiRecalc?.prezzo_vendita_iva_inclusa) || 0 });
        return;
      }
      // Il prezzo è cambiato e il calcolo ha tolto la rata, che era su quello
      // vecchio: il PDF avrebbe mostrato la rata vecchia accanto al prezzo nuovo.
      if (rataPrima > 0 && (await rataSalvata()) === 0) {
        if (!mountedRef.current) return;
        toast.warning(t("Il prezzo è cambiato: conferma di nuovo il finanziamento prima di emettere."));
        goTo(6);
        return;
      }
      // Le condizioni contrattuali decise qui valgono per il documento che si emette adesso: si scrivono prima
      // di generarlo, perché la funzione le legge dal progetto.
      await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          condizioni_nel_pdf: data.condizioni_nel_pdf,
          condizioni_testo: data.condizioni_testo,
          contratto_valori: data.contratto_valori,
          ...(data.condizioni_origine ? { condizioni_origine: data.condizioni_origine } : {}),
        } as never,
      });
      if (!mountedRef.current) return;
      const { data: result, error } = await supabase.functions.invoke(
        "fv-genera-pdf",
        {
          body: {
            progetto_id: progettoId,
            tipo: "vendita",
            layout_pannelli: data.layout_tetto ?? null,
            azimut: data.azimut_tetto ?? null,
            inclinazione_tetto: data.inclinazione_tetto ?? null,
          },
        },
      );
      if (error) throw new Error(await edgeErrorMessage(error, "Generazione del preventivo non riuscita"));
      if (!result || (result as { url?: string }).url === undefined) {
        throw new Error("Il server non ha restituito un URL valido per il preventivo.");
      }

      // Marca progetto emesso solo dopo successo conferma
      await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          stato: "emesso",
          emesso_il: new Date().toISOString(),
        } as never,
      });

      if (!mountedRef.current) return;
      // Pulisci draft locale: progetto è emesso, niente più bozze locali
      clearPersistedDraft(progettoId, draftScope);
      clearPersistedDraft(null, draftScope);
      toast.success(t("Preventivo emesso! Apri la scheda 'Preventivo' per visualizzarlo."));
      navigate(`/azienda/marketing/fotovoltaico/${progettoId}`);
    } catch (e) {
      if (!mountedRef.current) return;
      toast.error(t("Generazione preventivo: {e}", { e: String(describeError(e) ?? "") }));
    } finally {
      if (mountedRef.current) setSalvando(false);
    }
  };

  // ─── Helpers nav ──────────────────────────────────────────────────────────
  /**
   * Naviga al passo target. Se markCompleted=true, marca lo step *corrente*
   * come completato prima di muoversi.
   */
  const goTo = useCallback(
    (target: number, opts?: { markCompleted?: boolean }) => {
      const nextCompleted = opts?.markCompleted ? new Set(completedSteps).add(step) : completedSteps;
      if (opts?.markCompleted) {
        setCompletedSteps(nextCompleted);
      }
      const safe = Math.max(1, Math.min(TOTAL_STEPS, target));
      // Flush SINCRONO della bozza: senza, un refresh entro ~800ms dal click su
      // "Avanti" cadrebbe nella finestra del debounce e perderebbe l'ultimo input.
      if (!readOnlyMode) {
        if (draftScope) savePersistedDraft(progettoId, { step: safe, data, completedSteps: Array.from(nextCompleted) }, draftScope);
      }
      setStep(safe);
      // scroll to top of content: scorre <main> (altezza bloccata), non la finestra
      document.getElementById("main-content")?.scrollTo?.({ top: 0, behavior: "smooth" });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [step, completedSteps, readOnlyMode, progettoId, data, draftScope],
  );

  // Il React Compiler non è nella build: la regola è solo del lint, e il passaggio a t() le ha fatto perdere
  // il filo su goTo. La memoizzazione a mano resta quella che funziona.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const goPrev = useCallback(() => goTo(step === 5 ? 3 : step - 1), [step, goTo]);
  // goNext non è memoizzato: dipende dagli handler salva* che catturano data
  // freschi a ogni render — un useCallback con deps complete forzerebbe ricreazione
  // a ogni keystroke nei form, peggiorando le performance.
  //
  // Bug B1 fix: navigationLock (useRef) è atomico e sincrono. Un secondo click
  // arrivato mentre il primo è in volo viene scartato silenziosamente. Il lock
  // si rilascia in finally, garantito anche su errore.
  const goNext = async () => {
    if (navigationLock.current) {
      // Click duplicato: ignora silenziosamente
      return;
    }
    navigationLock.current = true;
    try {
      if (step === 1) {
        goTo(2, { markCompleted: true });
        return;
      }
      if (step === 2) {
        await handleSalvaStep2();
        return;
      }
      if (step === 3) {
        await handleSalvaStep3();
        return;
      }
      if (step === 5) {
        await handleSalvaStep5();
        return;
      }
      if (step === 6) {
        await handleSalvaStep6();
        return;
      }
      if (step === 7) {
        goTo(8, { markCompleted: true });
        return;
      }
      // Step 8 — non c'è next, c'è solo "Emetti"
    } finally {
      // Rilascia il lock dopo un breve delay per evitare race su transizioni
      // di step (l'UI potrebbe non aver ancora rimosso il disabled).
      setTimeout(() => {
        navigationLock.current = false;
      }, 200);
    }
  };

  const handleSaveDraft = useCallback(async (): Promise<boolean> => {
    if (!progettoId) {
      toast.info(t("Compila e salva la fase 2 (immobile) per creare il progetto bozza."));
      return false;
    }
    if (step === 5 && (localConversationalAi || leggiDisegnoCommerciale(data.layout_overlay))) {
      try { await handleSalvaStep5({skipNav:true});return true; } catch { return false; }
    }
    setSalvando(true);
    setAutoSaveState("saving");
    try {
      // Salva campi base del progetto.
      // F15: persisti TUTTI i campi editati nel wizard, non solo un sottoinsieme
      // (prima consumi/config; ora anche immobile/fiscali/opzioni) — altrimenti
      // "Salva bozza" perdeva tariffa/profilo/ISEE/wallbox ecc. al refresh.
      await aggiornaProgetto.mutateAsync({
        id: progettoId,
        patch: {
          // condizioni contrattuali di questo preventivo (ultima fase)
          condizioni_nel_pdf: data.condizioni_nel_pdf,
          condizioni_testo: data.condizioni_testo,
          contratto_valori: data.contratto_valori,
          ...(data.condizioni_origine ? { condizioni_origine: data.condizioni_origine } : {}),
          // immobile
          tipologia_immobile: data.tipologia_immobile,
          superficie_immobile_mq: data.superficie_immobile_mq,
          popolazione_comune: data.popolazione_comune,
          // consumi + fiscali
          consumo_annuo_kwh: data.consumo_annuo_kwh,
          costo_kwh_attuale: data.costo_kwh_attuale,
          tariffa_tipo: data.tariffa_tipo,
          profilo_consumo: data.profilo_consumo,
          isee: data.isee,
          numero_figli: data.numero_figli,
          reddito_annuo_dichiarato: data.reddito_annuo_dichiarato,
          // tetto: ombreggiamento vicino (frazione 0..1) — persistito anche qui
          // così "Salva bozza" non lo perde al refresh.
          perdita_ombreggiamento_pct: data.perdita_ombreggiamento_pct ?? 0,
          // configurazione + opzioni
          numero_pannelli_scelti: data.numero_pannelli_scelti,
          potenza_kwp: data.potenza_kwp,
          con_accumulo: data.con_accumulo,
          capacita_accumulo_kwh: data.capacita_accumulo_kwh,
          con_wallbox: data.con_wallbox,
          con_ottimizzatori: data.con_ottimizzatori,
          // cliente e indirizzo (Fase 1-2)
          cliente_id: data.cliente_id ?? null,
          cliente_nome: data.cliente_nome || null,
          cliente_cognome: data.cliente_cognome || null,
          cliente_telefono: data.cliente_telefono || null,
          cliente_email: data.cliente_email || null,
          cointestatario_nome: data.cointestatario_nome || null,
          cointestatario_cognome: data.cointestatario_cognome || null,
          cointestatario_codice_fiscale: data.cointestatario_codice_fiscale || null,
          cliente_tipo: data.cliente_tipo,
              ...(data.cliente_tipo==="azienda"?{scenario_finanziamento:data.economia_azienda?.parametri.modo??data.finanziamento_modalita}:{}),
          cliente_ragione_sociale: data.cliente_ragione_sociale || null,
          cliente_codice_fiscale: data.cliente_codice_fiscale || null,
          cliente_partita_iva: data.cliente_partita_iva || null,
          cliente_codice_univoco: data.cliente_codice_univoco || null,
          cointestatario_email: data.cointestatario_email || null,
          cointestatario_telefono: data.cointestatario_telefono || null,
          titolo: `${data.cliente_nome} ${data.cliente_cognome}`.trim() || undefined,
          archetipo: data.archetipo,
          indirizzo: data.indirizzo,
          comune: data.comune,
          provincia: data.provincia,
          cap: data.cap,
          regione: data.regione,
          latitudine: data.latitudine,
          longitudine: data.longitudine,
          prima_casa: data.prima_casa,
          // tetto scritto a mano (Fase 4)
          ...campiTetto(data),
          // kit, prezzo libero e sconto (Fase 5). Il finanziamento no: la rata
          // la calcola solo la Fase 6, e una modalità salvata senza rata la
          // contraddirebbe.
          kit_bundle_id: data.kit_bundle_id,
          kit_nome: data.kit_nome,
          kit_prezzo: data.kit_prezzo,
          prezzo_vendita_manuale: data.kit_bundle_id ? null : data.prezzo_vendita_manuale,
          iva_aliquota: aliquotaIvaFv(data.iva_aliquota),
          layout_overlay: data.layout_overlay,
          analisi_consumi: data.analisi_consumi ?? null,
          riferimento_tetto: data.riferimento_tetto ?? null,
          sconto_tipo: data.sconto_valore != null && data.sconto_valore > 0 ? data.sconto_tipo : null,
          sconto_valore: data.sconto_valore != null && data.sconto_valore > 0 ? data.sconto_valore : null,
        } as never,
      });

      // Manodopera e servizi sono salvati dallo Step 5 (righe editate dal
      // commerciale nello stato): qui non ri-generiamo/sovrascriviamo nulla.

      if (!mountedRef.current) return true;
      markSaved();
      toast.success(t("Bozza salvata"));
      return true;
    } catch (e) {
      if (!mountedRef.current) return false;
      setAutoSaveState("error");
      toast.error(t("Salvataggio bozza: {e}", { e: String(describeError(e) ?? "") }));
      return false;
    } finally {
      if (mountedRef.current) setSalvando(false);
    }
  }, [progettoId, data, aggiornaProgetto, markSaved, manodoperaEsistente, tariffeFv, upsertManodopera, localConversationalAi, step, handleSalvaStep5]);

  // «Duplica» e «Clona»: nuova bozza con numero nuovo e versione + 1, anche da
  // un preventivo emesso o firmato. Prima i due pulsanti mostravano un avviso e
  // basta, mentre cinque messaggi dicevano di clonare per correggere.
  const duplicaProgetto = useDuplicaProgetto();
  const handleDuplica = async () => {
    if (!progettoId || duplicaProgetto.isPending) return;
    try {
      const nuovoId = await duplicaProgetto.mutateAsync(progettoId);
      toast.success(t("Progetto duplicato: stai lavorando sulla nuova versione"));
      navigate(`/azienda/marketing/fotovoltaico/${nuovoId}/modifica`);
    } catch (e) {
      toast.error(t("Duplicazione non riuscita: {e}", { e: String(describeError(e) ?? "") }));
    }
  };

  // ─── Header info ──────────────────────────────────────────────────────────
  // F11: il campo reale su FvProgetto è `numero` (non `numero_progetto`),
  // altrimenti l'header mostrava sempre "Progetto fotovoltaico" senza codice.
  const numero = (progettoEsistente as { numero?: string } | undefined)?.numero;
  // Il codice c'è già nel badge sopra il titolo (07/11/2026): il titolo dice per chi è, il sottotitolo dove.
  const nomeCliente = [data.cliente_nome, data.cliente_cognome].filter(Boolean).join(" ").trim();
  const titoloHeader = progettoId
    ? nomeCliente || t("Progetto {numero}", { numero: numero ?? t("fotovoltaico") })
    : modelloRichiesto ? t("Nuovo preventivo · {titolo}", { titolo: modelloRichiesto.title }) : t("Nuovo progetto fotovoltaico");
  const subtitleHeader = progettoId && nomeCliente
    ? data.indirizzo || t("Indirizzo dell'impianto da scrivere nella fase 2")
    : nomeCliente || data.indirizzo
      ? `${nomeCliente}${data.indirizzo ? `${nomeCliente ? " · " : ""}${data.indirizzo}` : ""}`
      : t("Compila la fase 1 per iniziare");

  const lastSaveText = lastSaveAt
    ? t("Ultima modifica {valore}", { valore: lastSaveAt.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" }) })
    : undefined;

  // ─── Anteprima live a destra ─────────────────────────────────────────────
  // Il preventivo come lo vede il cliente (o l'impresa, con costi e margine), che si
  // ricalcola a ogni modifica: righe come le salva la Fase 5, prezzo come lo calcola il
  // server (`lib/fotovoltaico/anteprima`). «Impresa» solo a chi può vedere i margini.
  const permessi = usePermissions();
  const puoVedereImpresa = permessi.canViewMargins || permessi.canViewCosts;
  const [vistaAnteprima, setVistaAnteprima] = useState<VistaAnteprima>("cliente");
  const [anteprimaNascosta, impostaAnteprimaNascosta] = useAnteprimaNascosta();
  // A destra il documento vero, di serie (07/11/2026), appena il progetto esiste: si rifà a ogni salvataggio.
  const [modalitaAnteprima, impostaModalitaAnteprima] = useModalitaAnteprima();
  const colonnaAnteprimaVisibile = useColonnaAnteprimaVisibile();
  const conDocumentoVero = !!progettoId && modalitaAnteprima === "pdf";
  const [anteprimaMobileAperta, setAnteprimaMobileAperta] = useState(false);
  const { data: regoleSconto = [] } = useDiscountRules();
  const vistaImpresa = puoVedereImpresa && vistaAnteprima === "impresa";
  const datiAnteprima = useMemo(
    () => anteprimaFotovoltaico(data, {
      emittente: effectiveCompany?.name ?? null,
      numero: numero ?? null,
      listino: { pannelli, inverter, accumuli },
      regoleSconto,
      // Prima della Fase 5 potenza e moduli sono quelli di partenza, non una scelta: contano
      // la fase, o un componente già scelto (si torna indietro, o si riapre un progetto).
      impiantoConfigurato: step >= 5 || completedSteps.has(5) || Boolean(data.pannello_id || data.inverter_id || data.kit_bundle_id),
      scenario: scenarioFin,
      conImpresa: puoVedereImpresa,
    }),
    [data, effectiveCompany?.name, numero, pannelli, inverter, accumuli, regoleSconto, step, completedSteps, scenarioFin, puoVedereImpresa],
  );
  const propostaLocale=useMemo(()=>provaLocale&&data.kit_bundle_id
    ?stimaKit(kitFvBundles.find(k=>k.id===data.kit_bundle_id),[...pannelli,...inverter,...accumuli]):[],
    [provaLocale,data.kit_bundle_id,kitFvBundles,pannelli,inverter,accumuli]);
  const manualeLocale=useMemo(()=>{
    if(distinta.length)return distinta;
    if(provaLocale && !data.kit_bundle_id && !data.pannello_id && data.numero_pannelli_scelti>0)
      return [{nome:"Pannello fotovoltaico 500 Wp · esempio",unita:"pz",quantita:data.numero_pannelli_scelti,prezzo:150},
        {nome:"Inverter trifase · esempio",unita:"pz",quantita:1,prezzo:1800}];
    if(!provaLocale||data.kit_bundle_id||!data.pannello_id)return [];
    return righeComponentiFv(data,{pannelli,inverter,accumuli}).map(r=>{
      const articolo=[...pannelli,...inverter,...accumuli].find(a=>a.id===r.articolo_id) as {listino_family_id?:string;descrizione_estesa?:string;immagine_url?:string}|undefined;
      return {id:articolo?.listino_family_id,nome:r.descrizione,dettaglio:articolo?.descrizione_estesa,unita:r.unita_misura,quantita:r.quantita,prezzo:r.prezzo_unitario_vendita,foto:articolo?.immagine_url,categoria:r.categoria};
    });
  },[distinta,provaLocale,data,pannelli,inverter,accumuli]);
  const totaleTesto = datiAnteprima.totaleDocumento != null ? formattaEuro(datiAnteprima.totaleDocumento, 2) : null;

  // Stato display nell'header
  const statoHeader = provaLocale ? t("Simulazione locale") : readOnlyMode
    ? (progettoEsistente as { stato?: string } | undefined)?.stato === "firmato"
      ? t("Firmato")
      : (progettoEsistente as { stato?: string } | undefined)?.stato === "annullato"
        ? t("Annullato")
        : t("PDF pronto")
    : progettoId
      ? t("In compilazione")
      : t("Bozza");

  if (modelloSalvato.error || (!id && requestedModel && !modelloRichiesto)) return <div role="alert" className="space-y-3 p-6"><h1 className="text-xl font-semibold">{t("Intervento non disponibile")}</h1><p>{modelloSalvato.error ?? t("Il tipo di intervento richiesto non è riconosciuto.")}</p><Button onClick={() => navigate("/azienda/marketing/preventivi?tab=moduli&area=fotovoltaico")}>{t("Scegli un intervento")}</Button></div>;

  return (
    // A filo coi bordi del contenitore che scorre (<main> ha 12/24 px di spazio): barra e
    // piede fissi restano a filo, senza la fessura in cui passavano i campi.
    <div className={`preventivo-touch flex min-h-full flex-col bg-slate-50 ${BORDI_GUSCIO}`}>
      {(step <= 5 || energySurveyOrigin(data.qualita_dati_tetto)) && <EnergyQuoteImport companyId={effectiveCompanyId} module="fotovoltaico" disabled={readOnlyMode} originId={energySurveyOrigin(data.qualita_dati_tetto)} imported={!!energySurveyOrigin(data.qualita_dati_tetto)} listino={{pannelli,inverter,accumuli}} onApply={(detail,rows,prices,selection)=>{const next=applyEnergyFvImport(data,detail,effectiveCompanyId||"",{pannelli,inverter,accumuli},selection,rows,prices);setData(next);}}/>}
      <FvPageHeader
        numero={numero ?? null}
        stato={statoHeader}
        title={titoloHeader}
        subtitle={subtitleHeader}
        lastModified={lastSaveText}
        actions={
          <>
            {/* Lo stesso menu di stato degli altri preventivatori, da ogni passo. Nell'ultimo c'è già il riquadro completo.
                Anche a documento emesso: la fase della trattativa non tocca il preventivo. */}
            {(step !== 8 || readOnlyMode) && effectiveCompanyId && progettoId && permessi.canEditPreventivi && !permessi.solaLettura && progettoEsistente &&
              !["firmato", "annullato"].includes(progettoEsistente.stato ?? "") &&
              <FaseCommerciale compatto companyId={effectiveCompanyId} id={progettoId} modulo="fv" status={statoDocumentoFv(progettoEsistente.stato, firmeFv?.get(progettoId), firmaIgnota)} disabilitato={salvando} />}
            {!readOnlyMode && progettoEsistente && (
              <ModelloDelPreventivo
                tabella="fv_progetti"
                interventi={interventiDelModulo("fotovoltaico").map((i) => ({ id: i.id, title: i.title }))}
                progetto={progettoEsistente}
                snapshot={modelloSalvato.snapshot}
                costruisci={(_companyId, m) => costruisciModelloFv(m)}
                onVersion={(updated) => {
                  if (updated.updated_at) configurationVersionRef.current = { projectId: updated.id, updatedAt: updated.updated_at };
                }}
                onAggiornato={rileggiProgetto}
              />
            )}
            <button
              type="button"
              onClick={() => {
                if (readOnlyMode) { navigate("/azienda/marketing/preventivi"); return; }
                if (progettoId) {
                  // Diceva «salvata» senza salvare: l'autosave è solo nel browser.
                  // Ora salva davvero ed esce solo se il salvataggio riesce.
                  void handleSaveDraft().then((salvata) => {
                    if (salvata) navigate("/azienda/marketing/preventivi");
                  });
                  return;
                }
                const dirty = Boolean(data.cliente_nome || data.cliente_cognome || data.indirizzo);
                if (!dirty) { navigate("/azienda/marketing/preventivi"); return; }
                // Dati inseriti ma nessuna bozza DB ancora: chiedi cosa fare
                setExitDialogOpen(true);
              }}
              aria-label={readOnlyMode ? t("Chiudi") : t("Salva e chiudi")}
              className="px-3 py-1.5 text-sm font-semibold text-slate-500 hover:text-slate-700 inline-flex items-center gap-1.5 max-md:px-2.5"
            >
              <X className="h-4 w-4" /> <span className="max-md:hidden">{readOnlyMode ? t("Chiudi") : t("Salva e chiudi")}</span>
            </button>
            {progettoId && (
              <button
                type="button"
                onClick={() => void handleDuplica()}
                disabled={duplicaProgetto.isPending}
                aria-label={t("Duplica")}
                className="px-3 py-1.5 text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg bg-white hover:bg-slate-50 inline-flex items-center gap-1.5 max-md:px-2.5"
              >
                <Copy className="h-4 w-4" /> <span className="max-md:hidden">{t("Duplica")}</span>
              </button>
            )}
          </>
        }
        chips={
          <>
            <FvChip variant={readOnlyMode ? "yellow" : "green"}>
              {readOnlyMode ? "🔒" : <Sun className="h-3 w-3" />}
              {readOnlyMode ? t("Sola lettura") : (progettoId && intervento?.title) || t("Fotovoltaico")}
            </FvChip>
            {readOnlyMode && intervento && <span>{intervento.title}</span>}
          </>
        }
      />
      {intervento && !progettoId && !modelSupport.supported && (
        <p role="alert" className="mx-3 my-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm sm:mx-6">
          {modelSupport.isLoading ? t("Verifica del salvataggio…") : t("Attendi l’attivazione del database prima di compilare.")}
        </p>
      )}

      {/* ── Riprendi bozza: su /nuovo, se esiste una bozza DB dell'utente ── */}
      <AlertDialog open={Boolean(!id && !progettoId && !requestedModel && ultimaBozza && !resumeDismissed && !readOnlyMode)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Hai un preventivo in bozza")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <p className="mb-2">{t("Vuoi riprendere da dove eri rimasto?")}</p>
                <div className="rounded-lg border bg-slate-50 p-3 text-sm text-slate-700 space-y-0.5">
                  <p className="font-semibold text-slate-900">{ultimaBozza?.numero ?? t("Bozza")}</p>
                  {(ultimaBozza?.cliente?.first_name || ultimaBozza?.cliente?.last_name) && (
                    <p>{[ultimaBozza?.cliente?.first_name, ultimaBozza?.cliente?.last_name].filter(Boolean).join(" ")}</p>
                  )}
                  {(ultimaBozza?.indirizzo || ultimaBozza?.comune) && (
                    <p>{[ultimaBozza?.indirizzo, ultimaBozza?.comune].filter(Boolean).join(", ")}</p>
                  )}
                  {ultimaBozza?.updated_at && (
                    <p className="text-xs text-muted-foreground">{t("Ultima modifica {valore}", { valore: new Date(ultimaBozza.updated_at).toLocaleString(intlCampo(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) })}</p>
                  )}
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setResumeDismissed(true)}>
              {t("Nuovo da zero")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => navigate(`/azienda/marketing/fotovoltaico/${ultimaBozza!.id}`)}>
              {t("Riprendi bozza")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Uscita con dati non ancora in DB: salva bozza? ── */}
      <AlertDialog open={senzaPrezzo != null} onOpenChange={(open) => { if (!open) setSenzaPrezzo(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Manca il prezzo di vendita")}</AlertDialogTitle>
            <AlertDialogDescription>{t("I componenti non hanno un prezzo nel listino e non hai scritto un prezzo a corpo: il preventivo uscirebbe a {valore}, solo pratiche e posa.", { valore: formatEur(senzaPrezzo?.totale ?? 0) })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setSenzaPrezzo(null);
                goTo(5);
                window.setTimeout(() => document.getElementById("fv-prezzo-manuale")?.focus(), 300);
              }}
            >
              {t("Scrivi il prezzo")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setSenzaPrezzo(null);
                void handleGeneraEdEmetti({ confermaSenzaPrezzo: true });
              }}
            >
              {t("Emetti così")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={exitDialogOpen} onOpenChange={setExitDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Salvare come bozza?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {puoCreareBozza
                ? t("I dati inseriti verranno salvati come bozza: la ritroverai nella lista preventivi e al prossimo \"Nuovo preventivo\".")
                : t("Per salvare la bozza sul server serve almeno il nome del cliente. I dati inseriti restano comunque memorizzati su questo dispositivo e verranno ripresi al prossimo accesso.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Continua a compilare")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-slate-500 hover:bg-slate-600"
              onClick={() => {
                clearPersistedDraft(null, draftScope);
                navigate("/azienda/marketing/preventivi");
              }}
            >
              {t("Esci senza salvare")}
            </AlertDialogAction>
            {puoCreareBozza && (
              <AlertDialogAction
                onClick={async () => {
                  // Prima usciva con «Bozza salvata» anche quando il salvataggio falliva.
                  if (!(await handleSalvaStep2())) return;
                  clearPersistedDraft(null, draftScope);
                  toast.success(t("Bozza salvata — la ritrovi tra i preventivi"));
                  navigate("/azienda/marketing/preventivi");
                }}
              >
                {t("Salva bozza ed esci")}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Banner read-only (B5/F4 + Sprint3 #21: CTA azioni disponibili) */}
      {provaLocale && effectiveCompanyId && <VerificaListinoFv azienda={effectiveCompanyId}/>}
      {provaLocale && <div className="bg-amber-50 px-4 py-2 text-sm">Simulazione locale · Milano Centrale · geometria e dati di esempio · nessun salvataggio</div>}
      {readOnlyMode && readOnlyReason && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-3 text-sm text-amber-900 flex items-start gap-3 flex-wrap">
          <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <div className="flex-1 min-w-[260px]">
            <strong>{t("Modalità sola lettura ·")} </strong>
            {readOnlyReason}
            <span className="block text-xs text-amber-800/80 mt-0.5">
              {t("Cosa puoi fare: scaricare il preventivo PDF, consultare i dettagli, oppure clonare il progetto per crearne una nuova versione modificabile.")}
            </span>
          </div>
          {progettoId && (
            <div className="flex gap-3 items-center">
              <button
                type="button"
                onClick={() => void handleDuplica()}
                disabled={duplicaProgetto.isPending}
                className="text-xs font-semibold text-amber-900 underline hover:no-underline whitespace-nowrap"
              >
                {t("⎘ Clona")}
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(`/azienda/marketing/fotovoltaico/${progettoId}`)
                }
                className="text-xs font-semibold text-amber-900 underline hover:no-underline whitespace-nowrap"
              >
                {t("Vai al dettaglio →")}
              </button>
            </div>
          )}
        </div>
      )}

      <FvTabBar
        tabs={TABS}
        current={step}
        completed={navigableSteps}
        className={STICKY_ALTO}
        totale={distinta.length?{valore:formatEur(imponibileProva(distinta)*(1+aliquotaIvaFv(data.iva_aliquota)))}:totaleTesto ? { valore: totaleTesto } : null}
        destra={
          <>
            {/* Sotto i 1280 px non c'è la colonna: l'anteprima si apre da qui. */}
            <Button variant="outline" size="sm" className="h-6 gap-1 px-2 text-xs xl:hidden" onClick={() => setAnteprimaMobileAperta(true)} aria-label={t("Apri l'anteprima")} title={t("Apri l'anteprima")}>
              <Eye className="h-3.5 w-3.5" /> {t("Anteprima")}
            </Button>
            {/* Computer: se l'hai nascosta, da qui torna. */}
            {anteprimaNascosta && (
              <Button variant="outline" size="sm" className="hidden h-6 gap-1 px-2 text-xs xl:inline-flex" onClick={() => impostaAnteprimaNascosta(false)}>
                <Eye className="h-3.5 w-3.5" /> {t("Mostra anteprima")}
              </Button>
            )}
          </>
        }
        onSelect={(n) => {
          // Tornare INDIETRO è sempre consentito (n <= step): una fase già vista
          // si può sempre rivedere/correggere. In avanti solo verso fasi completate
          // o la fase immediatamente successiva (validazione su "Avanti" invariata).
          const isClickable =
            n <= step || navigableSteps.has(n) || n === (step === 3 ? 5 : step + 1);
          if (!isClickable) {
            toast.info(
              t("Completa la fase {step} prima di passare alla fase {n}.", { step: String(step ?? ""), n: String(n ?? "") }),
              { duration: 3000 },
            );
            return;
          }
          // Avanti di una fase via stepper → passa da goNext (valida + SALVA + crea
          // il progetto), come il bottone "Avanti". Senza, saltando avanti con lo
          // stepper il progetto non veniva creato (progettoId null → "Avanti" delle
          // fasi successive falliva). Indietro / fasi già completate → goTo libero.
          if (n === (step === 3 ? 5 : step + 1) && !navigableSteps.has(n)) {
            void goNext();
          } else {
            goTo(n);
          }
        }}
      />

      <CorpoPreventivatore
        anteprimaNascosta={anteprimaNascosta}
        className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-8 pt-7 pb-28 max-md:pt-4"
        anteprima={
          <PannelloAnteprima
            modalita={conDocumentoVero ? "pdf" : "veloce"}
            onModalita={impostaModalitaAnteprima}
            pdfDisponibile={!!progettoId}
            vista={vistaAnteprima}
            onVista={setVistaAnteprima}
            puoVedereImpresa={puoVedereImpresa}
            onNascondi={() => impostaAnteprimaNascosta(true)}
            nota={conDocumentoVero
              ? t("Il documento vero, come lo riceve il cliente: si rifà dopo ogni salvataggio (passando alla fase dopo).")
              : progettoId
                ? t("Bozza visiva: cliente, impianto, righe e prezzo sono quelli del preventivo. Il documento vero è in «PDF vero».")
                : t("Bozza visiva: il documento vero compare qui appena il progetto è salvato.")}
          >
            {provaLocale?<Suspense fallback={null}><ModelloLocaleFV layoutTetto={data.layout_overlay} manuale={manualeLocale} kitDemo={manualeLocale.length&&!distinta.length?{id:"",nome:"Configurazione manuale",servizi:data.servizi_righe,kwp:data.potenza_kwp,kwh:data.con_accumulo?data.capacita_accumulo_kwh:0,iva:percentualeIvaFv(data.iva_aliquota),totale:!data.pannello_id?Math.round((150*data.numero_pannelli_scelti+1800)*(1+aliquotaIvaFv(data.iva_aliquota))*100)/100:datiAnteprima.totaleDocumento??0}:distinta.length?{id:"",nome:"Impianto su misura",kwp:distinta[0].quantita*.5,kwh:distinta[2].quantita*16,iva:percentualeIvaFv(data.iva_aliquota),totale:Math.round(imponibileProva(distinta)*(1+aliquotaIvaFv(data.iva_aliquota))*100)/100}:data.kit_bundle_id?{id:data.kit_bundle_id,nome:data.kit_nome||"Kit",kwp:Number(data.potenza_kwp),kwh:Number(data.capacita_accumulo_kwh),iva:percentualeIvaFv(data.iva_aliquota),totale:datiAnteprima.totaleDocumento??0,extra:data.prodotti_extra,stima:propostaLocale}:undefined} affiancato open onOpenChange={()=>{}} form={(fvTemplate??{}) as Record<string,unknown>} companyId={effectiveCompanyId} companyName={effectiveCompany?.name} logoUrl={effectiveCompany?.logo_url} coloriAzienda={effectiveCompany}/></Suspense>:conDocumentoVero ? (
              <PdfVeroFotovoltaico
                progettoId={progettoId!}
                versione={String(lastSaveAt?.getTime() ?? 0)}
                extra={{ layout_pannelli: data.layout_tetto ?? null, azimut: data.azimut_tetto ?? null, inclinazione_tetto: data.inclinazione_tetto ?? null }}
                attivo={colonnaAnteprimaVisibile && !anteprimaNascosta}
              />
            ) : (
              <AnteprimaVeloce dati={datiAnteprima} vista={vistaImpresa ? "impresa" : "cliente"} />
            )}
          </PannelloAnteprima>
        }
      >
        <FvTabPane keyValue={step}>
          {step === 1 && <Step1Cliente data={data} update={update} />}
          {step === 2 && <Step2Immobile data={data} update={update} />}
          {step === 3 && (
            <Step3Consumi data={data} update={update} profili={profili as never} progettoId={progettoId} readOnlyMode={readOnlyMode} onIndirizzoFornitura={indirizzo=>{update("indirizzo",indirizzo);update("latitudine",null);update("longitudine",null);goTo(2);toast.info(t("Indirizzo di fornitura proposto: seleziona il risultato per confermare la posizione."));}} />
          )}
          {step === 5 && (<>
            {localConversationalAi && progettoId && !readOnlyMode && <Button type="button" variant="outline" className="mb-4 rounded-full border-orange-300" onClick={()=>setConversationOpen(true)}>{t("Apri Silvio AI · configura l’impianto")}</Button>}
            {conversationOpen && localConversationalAi && progettoId && effectiveCompanyId && !readOnlyMode && <Suspense fallback={<p role="status">{t("Apro Silvio AI…")}</p>}><FvConversationalAi companyId={effectiveCompanyId} companyName={effectiveCompany?.name??''} projectId={progettoId} numero={progettoEsistente?.numero??'Bozza locale'} data={data}
              createdAt={progettoEsistente?.created_at} projectVersion={progettoEsistente?.updated_at}
              modelTitle={intervento?.title}
              template={(modelloSalvato.snapshot?.template??fvTemplate??{}) as Record<string,unknown>}
              catalogue={{pannelli,inverter,accumuli,kits:kitFvBundles as unknown as Array<Record<string,unknown>>,labour:tariffeFv.filter(tariffaOrariaFv) as unknown as Array<Record<string,unknown>>,services:serviziCatalogo as unknown as Array<Record<string,unknown>>}}
              onClose={()=>setConversationOpen(false)} onApply={next=>{setData(next);setConversationRevision(n=>n+1);setScenarioFin(null);autoCalcRequested.current=null;}}/></Suspense>}
            {provaLocale&&effectiveCompanyId&&new URLSearchParams(location.search).has("distinta")&&<div className="mb-3">
              {distinta.length?<><Button variant="outline" type="button" onClick={()=>setDistinta([])}>Torna alla scelta del kit</Button><DistintaProva righe={distinta} onChange={setDistinta}/></>:<Button type="button" variant="outline" onClick={async()=>{try{setDistinta(await distintaProva(effectiveCompanyId))}catch(e){toast.error(e instanceof Error?e.message:"Catalogo non disponibile")}}}>Prova manuale · 12 pannelli, inverter e accessori</Button>}
            </div>}
            <div hidden={!!distinta.length}><Step5Configurazione
              sito={{progettoId,analizzando:analizzandoTetto,onAnalizza:handleAnalizzaTetto}}
              iniziaDalTetto={provaLocale || initialDraft?.step===4}
              provaKit={provaLocale}
              companyId={progettoEsistente?.company_id ?? effectiveCompanyId ?? undefined}
              key={`configurazione-${conversationRevision}`}
              data={data}
              update={provaLocale ? (k,v)=>setData(d=>{
                const piano=leggiDisegnoCommerciale(d.layout_overlay);
                if(k==="kit_bundle_id"&&v&&piano)return {...d,[k]:v,layout_overlay:cambiaModalitaProgettazione(piano,true)};
                if(k==="numero_pannelli_scelti"&&piano&&piano.pannelli.length!==v&&typeof v==="number"&&v>0&&v<=100)return {...d,[k]:v,layout_overlay:disponiModuliAutomaticamente(piano,v)};
                return {...d,[k]:v};
              }) : update}
              readOnlyMode={readOnlyMode}
              pannelli={pannelli as never}
              inverter={inverter as never}
              accumuli={accumuli as never}
              tariffeFv={tariffeFv}
              kitFv={kitFvBundles}
              serviziCatalogoCount={serviziCatalogo.length}
              serviziCatalogo={serviziCatalogo}
              catalogoFvVuoto={catalogoFvVuoto}
              scenario={scenarioFin}
              calcolando={calcolandoFinanziario}
              onRicalcola={() => {
                autoCalcRequested.current = null; // permette retry
                void handleCalcolaFinanziario();
              }}
            /></div>
          </>)}
          {step === 6 && (
            <Step6Finanziario
              readOnlyMode={readOnlyMode}
              imponibileCorrente={investimentoCorrente!=null?Number(investimentoCorrente)/(1+aliquotaIvaFv(data.iva_aliquota)):null}
              data={data}
              update={update}
              scenario={scenarioFin}
              calcolando={calcolandoFinanziario}
              error={scenarioErr}
              tabelleFinanziamento={tabelleFinanziamento}
              topFinanziamenti={topFinanziamenti}
              fvTemplate={fvTemplate}
              onRicalcola={() => {
                autoCalcRequested.current = null; // permette retry
                void handleCalcolaFinanziario();
              }}
            />
          )}
          {step === 7 && progettoId && (
            <Step7VistaImpresa progettoId={progettoId} scenario={scenarioFin} />
          )}
          {step === 8 && (
            <>
            {effectiveCompanyId && progettoId && permessi.canEditPreventivi && !permessi.solaLettura && !readOnlyMode &&
              !["firmato", "annullato"].includes(progettoEsistente?.stato ?? "") &&
              <FaseCommerciale companyId={effectiveCompanyId} id={progettoId} modulo="fv" status={statoDocumentoFv(progettoEsistente?.stato, firmeFv?.get(progettoId), firmaIgnota)} disabilitato={salvando} />}
            {effectiveCompanyId && progettoId && user && <ControlloFotovoltaico
              companyId={effectiveCompanyId} progettoId={progettoId} utente={user.id}
              abilitato={permessi.canEditPreventivi && !readOnlyMode && !salvando}
              cliente={data.cliente_ragione_sociale || [data.cliente_nome, data.cliente_cognome].filter(Boolean).join(" ")}
              email={data.cliente_email} totale={Number(investimentoCorrente)} iva={data.iva_aliquota}
              giorni={Number((modelloDelDocumento as {scadenza_validita_preventivo_giorni?:number}|null)?.scadenza_validita_preventivo_giorni ?? 30)}
              modello={modelloSalvato.snapshot?.modelId ? "Fotovoltaico · " + modelloSalvato.snapshot.modelId : undefined} />}
            <Step8Genera
              onEmetti={() => void handleGeneraEdEmetti()}
              salvando={salvando}
              readOnly={readOnlyMode}
              analisiDisponibile={!!modelloSalvato.snapshot && !!data.analisi_consumi && (modelloSalvato.snapshot.template as { pdf_blocchi?: { modulo_intervento?: string } })?.pdf_blocchi?.modulo_intervento === "nuovo"}
              analisiAttiva={analisiNelPdfFv((modelloSalvato.snapshot?.template ?? fvTemplate ?? {}) as Record<string, unknown>)}
              onAnalisi={async (attiva) => {
                if (!progettoId || !modelloSalvato.snapshot || readOnlyMode) return;
                setSalvando(true);
                try {
                  await aggiornaProgetto.mutateAsync({ id: progettoId, patch: { modello_snapshot: { ...modelloSalvato.snapshot, template: conAnalisiNelPdfFv(modelloSalvato.snapshot.template, attiva) } } as never });
                  await rileggiProgetto();
                  markSaved();
                } catch (e) { toast.error(describeError(e)); }
                finally { setSalvando(false); }
              }}
              data={data}
              update={update}
              condizioniDelModello={typeof modelloDelDocumento?.condizioni_legali_testo === "string" ? modelloDelDocumento.condizioni_legali_testo : null}
              modelloCondizioniId={typeof modelloDelDocumento?.condizioni_modello_id === "string" ? modelloDelDocumento.condizioni_modello_id : null}
              condizioniSpenteNelModello={modelloDelDocumento?.condizioni_legali_attivo === false}
            />
            </>
          )}
        </FvTabPane>
      </CorpoPreventivatore>

      <FvFooter
        autoSaveState={autoSaveState}
        lastSaveText={lastSaveText}
        avviso={!stepValido && step < TOTAL_STEPS && !readOnlyMode ? stepValidation.motivo : undefined}
        onPrev={goPrev}
        onSaveDraft={progettoId && !readOnlyMode ? handleSaveDraft : undefined}
        onNext={step < TOTAL_STEPS && !readOnlyMode ? goNext : undefined}
        prevDisabled={step === 1}
        nextDisabled={!stepValido || analizzandoTetto || calcolandoFinanziario}
        nextLabel={step === 7 ? t("Vai a generazione") : t("Avanti")}
        saving={salvando}
        telefono={<BottoneTotale valore={totaleTesto ?? "—"} onClick={() => setAnteprimaMobileAperta(true)} />}
      />

      {/* Sotto i 1280 px non c'è la colonna: l'anteprima sale dal basso. */}
      <AnteprimaMobile aperta={anteprimaMobileAperta} onApertaChange={setAnteprimaMobileAperta}>
        <PannelloAnteprima modalita={conDocumentoVero ? "pdf" : "veloce"} onModalita={impostaModalitaAnteprima}
          pdfDisponibile={!!progettoId} vista={vistaAnteprima} onVista={setVistaAnteprima} puoVedereImpresa={puoVedereImpresa}>
          {conDocumentoVero ? <PdfVeroFotovoltaico progettoId={progettoId!}
            versione={String(lastSaveAt?.getTime() ?? 0)}
            extra={{ layout_pannelli: data.layout_tetto ?? null, azimut: data.azimut_tetto ?? null, inclinazione_tetto: data.inclinazione_tetto ?? null }}
            attivo={anteprimaMobileAperta} />
            : <AnteprimaVeloce dati={datiAnteprima} vista={vistaImpresa ? "impresa" : "cliente"} />}
        </PannelloAnteprima>
      </AnteprimaMobile>
    </div>
  );
}

// ============================================================================
// STEP 1 — CLIENTE
// ============================================================================
export function Step1Cliente({
  data,
  update,
}: {
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
}) {
  const tr = useT();
  // I dati cambiati qui tornano al contatto collegato (07/11/2026). L'indirizzo del FV è quello dell'impianto,
  // non del cliente: al contatto non si manda.
  useAggiornaContattoDalPreventivo(data.cliente_id, {
    nome: data.cliente_nome, cognome: data.cliente_cognome, email: data.cliente_email, telefono: data.cliente_telefono,
    codiceFiscale: data.cliente_codice_fiscale, partitaIva: data.cliente_partita_iva, ragioneSociale: data.cliente_ragione_sociale,
  });

  return (
    <>
      <FvPanelTitle
        step={1}
        totalSteps={TABS.length}
        title={tr("Dati del cliente")}
        subtitle={
          <>
            {tr("Anagrafica e contatti del committente. Collega un contatto dal")}{" "}
            <strong>{tr("CRM EiC")}</strong> {tr("per compilare i dati in automatico.")}
          </>
        }
      />

      {/* Contatti del CRM e, per chi ha la sezione, clienti: un popup coi dati principali (07/11/2026). */}
      <SelezionaCliente
        className="mb-3"
        collegatoId={data.cliente_id}
        onScegli={(c) => {
          // Un contatto si collega al preventivo; un cliente ne compila i dati senza collegarlo.
          update("cliente_id", c.origine === "contatto" ? c.id : null);
          update("cliente_nome", c.nome ?? "");
          update("cliente_cognome", c.cognome ?? "");
          update("cliente_email", c.email ?? "");
          update("cliente_telefono", c.telefono ?? "");
          const tipo = tipoDaScelta(c);
          update("cliente_tipo", tipo);
          if(tipo!=="azienda"&&data.finanziamento_modalita==="leasing")update("finanziamento_modalita","cash");
          if (tipo === "azienda" && data.archetipo !== "pmi") update("archetipo", "pmi");
          update("cliente_ragione_sociale", c.ragioneSociale ?? "");
          update("cliente_codice_fiscale", c.codiceFiscale ?? "");
          update("cliente_partita_iva", c.partitaIva ?? "");
        }}
        onScollega={() => update("cliente_id", null)}
      />

      {/* Prima privato, azienda o Pubblica Amministrazione, poi nome e cognome (30/10/2026). */}
      <SceltaTipoCliente valore={data.cliente_tipo} onChange={(t) => {
        update("cliente_tipo", t);
        // La tipologia segue il tipo di cliente (07/11/2026): un'azienda o un ente non è «Privato — prima casa».
        if (t !== "privato" && data.archetipo !== "pmi") update("archetipo", "pmi");
        if(t!=="azienda"&&data.finanziamento_modalita==="leasing")update("finanziamento_modalita","cash");
        if (t === "privato" && data.archetipo === "pmi") update("archetipo", profiloPrivato(data.prima_casa));
      }} />
      {/* Anagrafica e contatti affiancati, il cointestato sotto su tutta la riga (07/11/2026). */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <FvCard title={tr("Anagrafica")}>
          {/* Telefono: nome e cognome affiancati. */}
          <div className="grid grid-cols-2 gap-3 mb-3 max-sm:gap-2">
            <div>
              <Label>{tr("Nome *")}</Label>
              <Input
                value={data.cliente_nome}
                onChange={(e) => update("cliente_nome", e.target.value)}
                placeholder={tr("Mario")}
                autoComplete="given-name"
              />
            </div>
            <div>
              <Label>{tr("Cognome *")}</Label>
              <Input
                value={data.cliente_cognome}
                onChange={(e) => update("cliente_cognome", e.target.value)}
                placeholder={tr("Rossi")}
                autoComplete="family-name"
              />
            </div>
          </div>
          <div>
            <Label>{tr("Tipologia / Archetipo *")}</Label>
            {/* Prima o seconda casa si chiede una volta sola, nel passo Immobile: è quella risposta a decidere la detrazione. */}
            <Select value={data.archetipo === "privato_seconda" ? "privato_prima" : data.archetipo}
              onValueChange={(v) => update("archetipo", v === "privato_prima" ? profiloPrivato(data.prima_casa) : v as FvArchetipo)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="privato_prima">{tr("Privato")}</SelectItem>
                <SelectItem value="privato_isee">{tr("Privato — ISEE basso (Reddito Energetico)")}</SelectItem>
                <SelectItem value="pmi">{tr("PMI / Partita IVA")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {/* I dati fiscali nella stessa scheda (07/11/2026): prima restavano soli nella colonna di destra. */}
          <div className="mt-3">
            <DatiFiscaliCliente
              form={{ cliente_tipo: data.cliente_tipo, cliente_ragione_sociale: data.cliente_ragione_sociale,
                cliente_codice_fiscale: data.cliente_codice_fiscale, cliente_partita_iva: data.cliente_partita_iva, cliente_codice_univoco: data.cliente_codice_univoco }}
              onChange={(campo, valore) => campo === "cliente_tipo" ? update("cliente_tipo", valore === "azienda" || valore === "pa" ? valore : "privato") : update(campo, valore ?? "")}
            />
          </div>
        </FvCard>
        <FvCard title={tr("Contatti")}>
          <div className="grid sm:grid-cols-2 gap-3 mb-3">
            <div>
              <Label>{tr("Cellulare *")}</Label>
              <Input
                type="tel"
                value={data.cliente_telefono}
                onChange={(e) => update("cliente_telefono", e.target.value)}
                placeholder="+39 345 1234567"
                autoComplete="tel"
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                value={data.cliente_email}
                onChange={(e) => update("cliente_email", e.target.value)}
                placeholder="mario.rossi@example.it"
                autoComplete="email"
              />
            </div>
          </div>
          <div className="max-md:hidden">
            <FvCallout variant="info">
              {tr("* Almeno uno tra")} <strong>{tr("cellulare")}</strong> {tr("ed")} <strong>{tr("email")}</strong> {tr("è obbligatorio per inviare il preventivo.")}
            </FvCallout>
          </div>
        </FvCard>
        <div className="lg:col-span-2">
          <Cointestatario
            form={{
              cointestatario_nome: data.cointestatario_nome, cointestatario_cognome: data.cointestatario_cognome,
              cointestatario_codice_fiscale: data.cointestatario_codice_fiscale,
              cointestatario_email: data.cointestatario_email, cointestatario_telefono: data.cointestatario_telefono,
            }}
            onChange={(campo, valore) => update(campo, valore ?? "")}
          />
        </div>
      </div>
    </>
  );
}

// ============================================================================
// STEP 2 — IMMOBILE
// ============================================================================
export function Step2Immobile({
  data,
  update,
}: {
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
}) {
  const t = useT();
  const [geoLoading, setGeoLoading] = useState(false);
  // Ultimo indirizzo geocodificato con successo — evita richieste duplicate
  // quando il blur scatta senza che l'utente abbia cambiato il testo.
  const lastGeocodedRef = useRef<string>("");
  // Le coordinate trovate da sole restano chiuse; mancanti o fuori Italia si vedono sempre. Chi le scrive a mano
  // le tiene aperte, altrimenti il campo sparirebbe mentre digita.
  const [coordinateAperte, setCoordinateAperte] = useState(false);
  const [coordinateDaControllare, setCoordinateDaControllare] = useState(false);
  const coordinateValide = isCoordinataItalia(data.latitudine, data.longitudine);
  const mostraCoordinate = !coordinateValide || coordinateAperte || coordinateDaControllare;
  const coordinateTrovate = () => { setCoordinateAperte(false); setCoordinateDaControllare(false); };
  const scriviCoordinata = (campo: "latitudine" | "longitudine", testo: string) => {
    setCoordinateAperte(true);
    setCoordinateDaControllare(false);
    update(campo, testo ? Number(testo) : null);
  };
  const scegliAbitazione = (primaCasa: boolean) => {
    update("prima_casa", primaCasa);
    if (data.archetipo === "privato_prima" || data.archetipo === "privato_seconda") update("archetipo", profiloPrivato(primaCasa));
  };

  // ── Indirizzo con la ricerca di tutta l'app (CampoIndirizzo): suggerimenti mentre
  //    digiti; alla scelta comune/prov/CAP/coordinate si compilano da soli (niente
  //    click su "Trova coordinate").
  const sceltoIndirizzo = (a: IndirizzoTrovato) => {
    update("indirizzo", a.etichetta);
    if (a.citta) update("comune", a.citta);
    if (a.provincia) update("provincia", a.provincia);
    if (a.cap) update("cap", a.cap);
    if (a.lat != null) update("latitudine", Math.round(a.lat * 1e6) / 1e6);
    if (a.lng != null) update("longitudine", Math.round(a.lng * 1e6) / 1e6);
    lastGeocodedRef.current = a.etichetta;
    if (a.lat != null && a.lng != null) coordinateTrovate(); else setCoordinateDaControllare(true);
  };

  // Geocoding indirizzo→coordinate (edge fv-geocode). Se non configurato,
  // l'utente resta sull'inserimento manuale (fallback graceful).
  // silent=true: invocato in automatico al blur del campo indirizzo —
  // niente toast d'errore per non disturbare mentre si compila.
  const cercaCoordinate = async (silent = false) => {
    const indirizzo = [data.indirizzo, data.comune, data.provincia, data.cap]
      .filter(Boolean)
      .join(", ")
      .trim();
    if (indirizzo.length < 4) {
      if (!silent) toast.error(t("Inserisci prima l'indirizzo"));
      return;
    }
    if (silent && indirizzo === lastGeocodedRef.current) return;
    setGeoLoading(true);
    try {
      const { data: r, error } = await supabase.functions.invoke("fv-geocode", {
        body: { indirizzo },
      });
      if (error) throw new Error(await edgeErrorMessage(error, "Servizio di ricerca indirizzi non raggiungibile"));
      const res = r as {
        lat?: number; lng?: number; comune?: string | null;
        provincia?: string | null; cap?: string | null;
        regione?: string | null; in_italia?: boolean;
      };
      if (res?.lat == null || res?.lng == null) {
        setCoordinateDaControllare(true);
        if (!silent) toast.error(t("Indirizzo non trovato. Inserisci lat/lng manualmente."));
        return;
      }
      lastGeocodedRef.current = indirizzo;
      coordinateTrovate();
      update("latitudine", Math.round(res.lat * 1e6) / 1e6);
      update("longitudine", Math.round(res.lng * 1e6) / 1e6);
      // La risposta del geocoder è autorevole: compila sempre i campi che
      // restituisce (l'utente può comunque correggerli a mano dopo).
      if (res.comune) update("comune", res.comune);
      if (res.provincia) update("provincia", res.provincia);
      if (res.cap) update("cap", res.cap);
      if (res.regione) update("regione", res.regione);
      toast.success(
        res.comune
          ? t("Trovato: {comune} — coordinate impostate", { comune: `${res.comune}${res.provincia ? ` (${res.provincia})` : ""}` })
          : t("Coordinate trovate: {lat}, {lng}", { lat: res.lat.toFixed(5), lng: res.lng.toFixed(5) }),
      );
    } catch (e) {
      // Le coordinate rimaste potrebbero essere dell'indirizzo di prima: si fanno vedere.
      setCoordinateDaControllare(true);
      if (!silent) {
        toast.error(t("Geocoding non disponibile ({e}). Inserisci lat/lng a mano.", { e: String(describeError(e) ?? "") }));
      }
    } finally {
      setGeoLoading(false);
    }
  };

  // Auto-geocoding al blur del campo indirizzo: i campi comune/prov/CAP/
  // coordinate si compilano da soli senza dover cliccare il bottone.
  const handleIndirizzoBlur = () => {
    if (geoLoading) return;
    if ((data.indirizzo ?? "").trim().length >= 8) {
      void cercaCoordinate(true);
    }
  };

  return (
    <>
      <FvPanelTitle
        step={2}
        totalSteps={TABS.length}
        title={t("Immobile")}
        subtitle={
          <>
            {t("Indirizzo dove sarà installato l'impianto. Scegli un")} <strong>{t("suggerimento")}</strong> {t("mentre digiti e comune, provincia, CAP e coordinate (per Solar API/PVGIS) si compilano da soli.")}
          </>
        }
      />

      <div className="grid lg:grid-cols-2 gap-4">
        <FvCard title={t("Indirizzo impianto")}>
          <div className="mb-3"><PassoFacoltativo /></div>
          <div className="mb-3">
            <Label htmlFor="fv-indirizzo">{t("Indirizzo completo")}</Label>
            <CampoIndirizzo
              id="fv-indirizzo"
              placeholder={t("Inizia a digitare: Via Roma 12, Milano…")}
              value={data.indirizzo}
              onChange={(v) => update("indirizzo", v)}
              onScegli={sceltoIndirizzo}
              onBlur={handleIndirizzoBlur}
            />
            <p className="mt-1 text-[11px] text-muted-foreground max-md:hidden">
              {t("Scegli un suggerimento: comune, provincia, CAP e coordinate si compilano da soli.")}
            </p>
          </div>
          {/* Telefono: comune, provincia e CAP su una riga; coordinate affiancate. */}
          <div className="grid grid-cols-12 gap-3 mb-3 sm:grid-cols-3 max-sm:gap-2">
            <div className="col-span-5 sm:col-span-1">
              <Label>{t("Comune")}</Label>
              <Input
                value={data.comune}
                onChange={(e) => update("comune", e.target.value)}
                placeholder={t("Milano")}
              />
            </div>
            <div className="col-span-3 sm:col-span-1">
              <Label><span className="max-sm:hidden">{t("Prov. (sigla)")}</span><span className="sm:hidden">{t("Prov.")}</span></Label>
              <Input
                maxLength={2}
                value={data.provincia}
                onChange={(e) => update("provincia", e.target.value.toUpperCase())}
                placeholder="MI"
              />
            </div>
            <div className="col-span-4 sm:col-span-1">
              <Label>CAP</Label>
              <Input
                value={data.cap}
                onChange={(e) => update("cap", e.target.value)}
                placeholder="20100"
              />
            </div>
          </div>
          {coordinateValide && !coordinateDaControllare && (
            <button
              type="button"
              aria-expanded={mostraCoordinate}
              aria-controls="fv-coordinate"
              onClick={() => setCoordinateAperte((aperte) => !aperte)}
              className="flex min-h-11 w-full items-center gap-2 text-left text-sm text-slate-600 md:min-h-9"
            >
              <span className="font-medium">{t("Coordinate")}</span>
              <span className="min-w-0 truncate text-xs text-muted-foreground">{data.latitudine}, {data.longitudine}</span>
              <ChevronDown aria-hidden="true" className={`ml-auto h-4 w-4 shrink-0 transition-transform ${mostraCoordinate ? "rotate-180" : ""}`} />
            </button>
          )}
          {coordinateDaControllare && coordinateValide && (
            <p role="status" className="mb-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              {t("Non ho trovato la posizione di questo indirizzo. Controlla le coordinate: servono a stimare quanto sole prende il tetto.")}
            </p>
          )}
          <div id="fv-coordinate" hidden={!mostraCoordinate}>
          <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
            <div>
              <Label htmlFor="fv-latitudine">{t("Latitudine")} <span className="font-normal text-muted-foreground max-sm:hidden">{t("(consigliata)")}</span></Label>
              <Input
                type="number"
                step="0.000001"
                id="fv-latitudine"
                value={data.latitudine ?? ""}
                onChange={(e) => scriviCoordinata("latitudine", e.target.value)}
                placeholder="45.4642"
                aria-invalid={
                  data.latitudine != null &&
                  (data.latitudine < ITALIA_LAT_MIN || data.latitudine > ITALIA_LAT_MAX)
                }
              />
            </div>
            <div>
              <Label htmlFor="fv-longitudine">{t("Longitudine")} <span className="font-normal text-muted-foreground max-sm:hidden">{t("(consigliata)")}</span></Label>
              <Input
                type="number"
                step="0.000001"
                id="fv-longitudine"
                value={data.longitudine ?? ""}
                onChange={(e) => scriviCoordinata("longitudine", e.target.value)}
                placeholder="9.1900"
                aria-invalid={
                  data.longitudine != null &&
                  (data.longitudine < ITALIA_LNG_MIN || data.longitudine > ITALIA_LNG_MAX)
                }
              />
            </div>
          </div>
          </div>
          {data.latitudine != null &&
            data.longitudine != null &&
            !isCoordinataItalia(data.latitudine, data.longitudine) && (
              <div className="mt-3">
                <FvCallout variant="error" title={t("Coordinate fuori Italia")}>
                  {t("Range valido: lat")} <strong>{ITALIA_LAT_MIN}–{ITALIA_LAT_MAX}</strong>{t(", lng")}{" "}
                  <strong>{ITALIA_LNG_MIN}–{ITALIA_LNG_MAX}</strong>{t(". Solar API e PVGIS sono ottimizzati per il territorio italiano.")}
                </FvCallout>
              </div>
            )}
        </FvCard>

        <FvCard title={t("Caratteristiche edificio")}>
          <div className="mb-3">
            <Label>{t("Tipologia")}</Label>
            <Select
              value={data.tipologia_immobile}
              onValueChange={(v) => {
                update("tipologia_immobile", v);
                // IVA di partenza dal tipo di immobile: si cambia in Fase 5.
                update("iva_aliquota", ivaSuggeritaPerTipologia(v));
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="residenziale">{t("Residenziale")}</SelectItem>
                <SelectItem value="capannone">{t("Capannone")}</SelectItem>
                <SelectItem value="ufficio">{t("Ufficio")}</SelectItem>
                <SelectItem value="agricolo">{t("Agricolo")}</SelectItem>
                <SelectItem value="altro">{t("Altro")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {data.tipologia_immobile === "residenziale" && !clientePrivatoFv(data) ? (
            <FvCallout variant="tip" title={t("Detrazione casa solo per i privati · IVA {iva_aliquota}%", { iva_aliquota: String(percentualeIvaFv(data.iva_aliquota) ?? "") })}>
              <span className="max-md:hidden">{t("Il cliente è un'azienda, un ente o una partita IVA: nel calcolo la detrazione IRPEF 50%/36% non c'è. L'aliquota IVA si cambia nella Fase 5.")}</span>
            </FvCallout>
          ) : data.tipologia_immobile === "residenziale" ? (
            <>
              <div className="mt-3">
                <Label className="mb-2 block font-medium">{t("Tipo di abitazione")}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => scegliAbitazione(true)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-3 text-sm transition-colors ${
                      data.prima_casa
                        ? "border-orange-500 bg-orange-50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <Home className={`h-5 w-5 ${data.prima_casa ? "text-orange-500" : "text-slate-400"}`} />
                    <span className={`font-semibold ${data.prima_casa ? "text-orange-700" : "text-slate-600"}`}>
                      {t("Prima casa")}
                    </span>
                    <span className="text-xs font-bold text-emerald-600">{t("Detrazione 50%")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => scegliAbitazione(false)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-3 text-sm transition-colors ${
                      !data.prima_casa
                        ? "border-orange-500 bg-orange-50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <Building2 className={`h-5 w-5 ${!data.prima_casa ? "text-orange-500" : "text-slate-400"}`} />
                    <span className={`font-semibold ${!data.prima_casa ? "text-orange-700" : "text-slate-600"}`}>
                      {t("Seconda casa")}
                    </span>
                    <span className="text-xs font-bold text-amber-600">{t("Detrazione 36%")}</span>
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground max-md:hidden">
                  {t("Detrazione IRPEF spalmata in 10 anni · plafond €96.000 · prima casa max €48.000 recuperati · seconda casa max €34.560")}{" "}
                  {t("Il 50% spetta a chi è proprietario, o usufruttuario, della casa dove abita.")}
                </p>
              </div>
              <div className="mt-3">
                <FvCallout variant="tip" title={t("IVA del preventivo: {iva_aliquota}%", { iva_aliquota: String(percentualeIvaFv(data.iva_aliquota) ?? "") })}>
                  <span className="max-md:hidden">{t("Per le abitazioni si applica di norma il 10%. L'aliquota si cambia nella Fase 5, accanto al prezzo di vendita.")}</span>
                </FvCallout>
              </div>
            </>
          ) : (
            <FvCallout variant="tip" title={t("Detrazione abitativa non applicabile · IVA {iva_aliquota}%", { iva_aliquota: String(percentualeIvaFv(data.iva_aliquota) ?? "") })}>
              <span className="max-md:hidden">{t("Per capannoni, uffici e immobili non residenziali l'IVA è di norma al 22%: l'aliquota si cambia nella Fase 5. La detrazione IRPEF 50%/36% è riservata agli immobili residenziali.")}</span>
            </FvCallout>
          )}
          {/* Non entrano nei conti: chiusi, ma quello che c'è già scritto si legge dalla riga. */}
          <details className="group mt-3 border-t border-slate-200 pt-1">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-600 md:min-h-9">
              <span className="shrink-0 font-medium">{t("Altri dati facoltativi")}</span>
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {[
                  data.superficie_immobile_mq != null && `${data.superficie_immobile_mq.toLocaleString(intlCampo())} m²`,
                  data.popolazione_comune != null && t("{n} abitanti", { n: data.popolazione_comune.toLocaleString(intlCampo()) }),
                ].filter(Boolean).join(" · ") || t("superficie e abitanti del comune")}
              </span>
              <ChevronDown aria-hidden="true" className="ml-auto h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <div className="grid gap-3 pt-2 sm:grid-cols-2">
              <div>
                <Label htmlFor="fv-superficie">{t("Superficie (m²)")}</Label>
                <Input
                  id="fv-superficie"
                  type="number"
                  value={data.superficie_immobile_mq ?? ""}
                  onChange={(e) =>
                    update("superficie_immobile_mq", e.target.value ? Number(e.target.value) : null)
                  }
                  placeholder="120"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">{t("Resta nella scheda del preventivo: non cambia i conti.")}</p>
              </div>
              <div>
                <Label htmlFor="fv-abitanti">{t("Abitanti del comune")}</Label>
                <Input
                  id="fv-abitanti"
                  type="number"
                  value={data.popolazione_comune ?? ""}
                  onChange={(e) =>
                    update("popolazione_comune", e.target.value ? Number(e.target.value) : null)
                  }
                  placeholder={t("es. 1.350.000 per Milano")}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">{t("Serve solo all'avviso sulle comunità energetiche, sotto i 50.000 abitanti.")}</p>
              </div>
            </div>
          </details>
        </FvCard>
      </div>
    </>
  );
}

// ============================================================================
// STEP 3 — CONSUMI
// ============================================================================
export function Step3Consumi({
  data,
  update,
  profili,
  progettoId, readOnlyMode = false, onIndirizzoFornitura,
}: {
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  profili: Array<{ codice: string; nome_visualizzato: string; emoji: string | null }>;
  progettoId?: string | null; readOnlyMode?: boolean; onIndirizzoFornitura?: (indirizzo:string)=>void;
}) {
  const t = useT();

  return (
    <>
      <FvPanelTitle
        step={3}
        totalSteps={TABS.length}
        title={t("Consumi elettrici attuali")}
        subtitle={t("Leggi i kWh dal PDF oppure inseriscili a mano. Verifica il prezzo al netto dei costi fissi.")}
      />

      {!data.analisi_consumi && <fieldset disabled={readOnlyMode} className="min-w-0">
      <FvLetturaRapida onUsa={n=>update("consumo_annuo_kwh",n)} />
      <div className="mt-3 grid gap-4">
        <FvCard title={t("Dati per la simulazione")}>
          {/* Telefono: i campi a coppie, come al computer. */}
          <div className="grid grid-cols-2 gap-3 mb-3 max-sm:gap-2">
            <div>
              <Label>{t("Consumo annuo kWh *")}</Label>
              <Input
                type="number"
                value={data.consumo_annuo_kwh ?? ""}
                onChange={(e) =>
                  update("consumo_annuo_kwh", e.target.value ? Number(e.target.value) : null)
                }
                placeholder={t("es. 3500")}
              />
              <p className="text-xs text-slate-500 mt-1 max-md:hidden">
                {t("Usa il totale degli ultimi 12 mesi.")}
              </p>
            </div>
            <div>
              <Label>{t("Costo evitabile €/kWh")}</Label>
              <Input
                type="number"
                step="0.001"
                value={data.costo_kwh_attuale ?? ""}
                onChange={(e) => {
                  // F12: campo vuoto → null (non 0, che falsava spesa/payback);
                  // valori non finiti scartati.
                  const n = Number(e.target.value);
                  update(
                    "costo_kwh_attuale",
                    e.target.value === "" ? null : Number.isFinite(n) ? n : null,
                  );
                }}
                placeholder="0.32"
              />
            </div>
          </div>
          <details><summary className="cursor-pointer text-sm text-slate-600">{t("Tariffa e profilo")}</summary><div className="mt-3 grid grid-cols-2 gap-3 max-sm:gap-2">
            <div>
              <Label>{t("Tipo tariffa")}</Label>
              <Select
                value={data.tariffa_tipo}
                onValueChange={(v) => update("tariffa_tipo", v as FvTariffaTipo)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="monoraria">{t("Monoraria")}</SelectItem>
                  <SelectItem value="bioraria">{t("Bioraria F1/F2")}</SelectItem>
                  <SelectItem value="trioraria">{t("Trioraria F1/F2/F3")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t("Profilo consumo")}</Label>
              <Select
                value={data.profilo_consumo}
                onValueChange={(v) =>
                  update("profilo_consumo", v as FvProfiloAutoconsumoCodice)
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {profili.map((p) => (
                    <SelectItem key={p.codice} value={p.codice}>
                      {p.emoji} {p.nome_visualizzato}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          </details>
        </FvCard>

      </div>
      </fieldset>}
      <details open={!!data.analisi_consumi} className="my-3 rounded-xl border bg-white p-3">
        <summary className="cursor-pointer text-sm font-medium">{t("Analisi completa · foto, più bollette e spese")}</summary>
        {!progettoId && <p className="my-2 text-sm text-amber-800">{t("Salva cliente e immobile per caricare i documenti. Per un PDF con testo puoi usare la lettura rapida.")}</p>}
      <FvBolletteConsumi consumoManuale={data.consumo_annuo_kwh} costoManuale={data.costo_kwh_attuale} progettoId={progettoId} value={data.analisi_consumi??null} azienda={data.cliente_tipo==="azienda"} modificabile={!readOnlyMode} onChange={a=>update("analisi_consumi",a)} onApplica={r=>{update("consumo_annuo_kwh",r.consumo);update("costo_kwh_attuale",r.costoEvitabile);}} onIndirizzo={indirizzo=>onIndirizzoFornitura?.(indirizzo)}/>
      </details>
      <FvProfiloEnergetico consumoAnnuo={data.consumo_annuo_kwh} value={data.analisi_consumi??null} azienda={data.cliente_tipo==="azienda"} modificabile={!readOnlyMode} onChange={a=>update("analisi_consumi",a)}/>

    </>
  );
}

// ============================================================================
// STEP 4 — TETTO
// ============================================================================
export function Step4Tetto({
  attivo=true, simulazione=false,
  data,
  update,
  analizzando,
  onAnalizza,
  readOnlyMode,
}: {
  progettoId?: string | null;
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  analizzando: boolean;
  attivo?:boolean;
  simulazione?:boolean;

  onAnalizza: (fonte?: "solar_api" | "pvgis") => void;
  readOnlyMode: boolean;
}) {
  const t = useT();
  const senzaMappa = preventivoSenzaMappa(data.layout_overlay);
  const pianoTetto = leggiDisegnoCommerciale(data.layout_overlay);



  const localitaRichiesta = useRef<string | null>(null);
  useEffect(() => {
    if (simulazione || readOnlyMode || analizzando || data.latitudine == null || data.longitudine == null) return;
    const mappa=leggiDisegnoCommerciale(data.layout_overlay)?.mappa;
    const localita = `${data.riferimento_tetto?.posizione.lat??data.latitudine}:${data.riferimento_tetto?.posizione.lng??data.longitudine}:${JSON.stringify(mappa?.falde??[])}`;
    if (data.ore_sole_annue != null && data.ore_sole_annue > 0) {
      localitaRichiesta.current = null;
      return;
    }
    if (localitaRichiesta.current === localita) return;
    localitaRichiesta.current = localita;
    onAnalizza("pvgis");
  }, [simulazione, senzaMappa, readOnlyMode, analizzando, data.latitudine, data.longitudine, data.riferimento_tetto, data.layout_overlay, data.ore_sole_annue, onAnalizza]);
  const [visitato, setVisitato] = useState(attivo);
  useEffect(()=>{if(attivo)setVisitato(true)},[attivo]);
  if(!attivo && !visitato) return null;
  return (
    <>
      {senzaMappa && (
        <FvCard title={t("Stima solare senza mappa")}>
          <p className="mb-4 text-sm text-slate-600">{t("Scegli numero e modello dei pannelli nella fase Impianto. La capienza del tetto resta da verificare con il sopralluogo.")}</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-slate-700" aria-live="polite">
              <strong>{data.comune || data.indirizzo || t("Località da completare nella fase Immobile")}</strong>
              <p className="mt-1">{analizzando ? t("Calcolo della stima solare dalla località…") : data.ore_sole_annue != null && data.ore_sole_annue > 0
                ? data.fonte_dati_tetto === "manuale" ? t("Stima solare inserita manualmente.") : t("Stima solare disponibile per questa località.")
                : t("La stima solare viene ricavata automaticamente dall’indirizzo dell’impianto.")}</p>
            </div>
            <Button type="button" variant="outline" disabled={readOnlyMode || analizzando || data.latitudine == null || data.longitudine == null}
              onClick={() => onAnalizza("pvgis")}>
              {analizzando ? t("Calcolo in corso…") : t("Ricalcola dalla località")}
            </Button>
          </div>
          {(data.latitudine == null || data.longitudine == null) && <p className="mt-3 text-xs text-slate-500">{t("Senza indirizzo la stima solare non si calcola da sola: aggiungilo nella fase Immobile oppure scrivi qui sotto le ore a mano.")}</p>}
          <p className="mt-3 text-xs text-slate-500">{t("La stima automatica assume orientamento sud e inclinazione di 30°. Nessuna vista satellitare o disposizione dei pannelli viene inserita nel documento.")}</p>
          <details className="mt-4 border-t border-slate-200 pt-3" open={data.latitudine == null || data.longitudine == null || undefined}>
            <summary className="cursor-pointer text-sm font-medium text-slate-600">{t("Impostazioni avanzate · dato solare manuale")}</summary>
            <div className="mt-3 max-w-sm">
              <Label htmlFor="fv-ore-senza-mappa">{t("Ore equivalenti annue")}</Label>
              <Input id="fv-ore-senza-mappa" type="number" min={1} step="any" disabled={readOnlyMode || analizzando}
                value={data.ore_sole_annue ?? ""} placeholder={t("es. 1450")}
                onChange={(e) => {
                  update("ore_sole_annue", e.target.value ? Number(e.target.value) : null);
                  update("fonte_dati_tetto", "manuale");
                  update("qualita_dati_tetto", "manual");
                }} />
              <p className="mt-1 text-xs text-slate-500">{t("Solo per sostituire la stima automatica con un dato tecnico verificato. Le perdite dell’impianto sono applicate nel calcolo.")}</p>
            </div>
          </details>
        </FvCard>
      )}
      {!senzaMappa && <details className="mb-4 rounded-2xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-medium text-slate-600">{t("Origine dei dati e opzioni della stima solare")}</summary><FvCard title={t("Sorgente dati")} className="mt-3">
        {/* Telefono: le tre sorgenti in una fila di tasselli piccoli, senza descrizioni. */}
        <div className="grid grid-cols-3 gap-3 max-sm:gap-2">
          <SourceTile
            active={data.fonte_dati_tetto === "solar_api"}
            onClick={() => update("fonte_dati_tetto", "solar_api")}
            disabled={readOnlyMode}
            icon={<Sparkles className="h-5 w-5 text-orange-500" />}
            title={t("Google Solar API")}
            titleBreve="Google"
            description={t("Potenziale solare del tetto, dove coperto. Foto e quote nel pannello della mappa.")}
            badge={t("Consigliato")}
          />
          <SourceTile
            active={data.fonte_dati_tetto === "pvgis"}
            onClick={() => update("fonte_dati_tetto", "pvgis")}
            disabled={readOnlyMode}
            icon={<Sun className="h-5 w-5 text-amber-500" />}
            title={t("PVGIS (JRC EU)")}
            titleBreve="PVGIS"
            description={t("Dati irradiazione gratuiti europei. Niente geometria del tetto.")}
          />
          <SourceTile
            active={data.fonte_dati_tetto === "manuale"}
            onClick={() => update("fonte_dati_tetto", "manuale")}
            disabled={readOnlyMode}
            icon={<FileText className="h-5 w-5 text-slate-500" />}
            title={t("Manuale")}
            description={t("Inserisci tu i parametri se le altre fonti non rispondono.")}
          />
        </div>

        {data.fonte_dati_tetto !== "manuale" && (
          <button
            type="button"
            onClick={() => onAnalizza()}
            disabled={analizzando || readOnlyMode}
            className="mt-4 w-full px-5 py-3 text-sm font-bold rounded-lg text-white bg-gradient-to-br from-orange-500 to-eic-amber shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {analizzando ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("Stiamo analizzando il tetto…")}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {t("Analizza tetto ora")}
              </>
            )}
          </button>
        )}
      </FvCard></details>}


      {!senzaMappa && data.fonte_dati_tetto === "manuale" && (
        <FvCard title={t("Parametri manuali")} className="mt-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <Label>{t("Ore sole annue")}</Label>
              <Input
                type="number"
                value={data.ore_sole_annue ?? ""}
                onChange={(e) =>
                  update("ore_sole_annue", e.target.value ? Number(e.target.value) : null)
                }
                placeholder={t("es. 1450")}
              />
            </div>
            <div>
              <Label>{t("Numero pannelli max (facoltativo)")}</Label>
              <Input
                type="number"
                value={data.numero_pannelli_max ?? ""}
                onChange={(e) => {
                  // Campi COLLEGATI (pannello rif. 540 W): prima si poteva
                  // scrivere "8 kWp e 100 pannelli" — incoerenza che finiva
                  // in offerta. Modificando uno, l'altro si allinea.
                  const n = e.target.value ? Number(e.target.value) : null;
                  update("numero_pannelli_max", n);
                  update("potenza_max_kwp", n ? Math.round(n * 540) / 1000 : null);
                }}
              />
            </div>
            <div>
              <Label>{t("Potenza max kWp")}</Label>
              <Input
                type="number"
                step="0.01"
                value={data.potenza_max_kwp ?? ""}
                onChange={(e) => {
                  const kwp = e.target.value ? Number(e.target.value) : null;
                  update("potenza_max_kwp", kwp);
                  update("numero_pannelli_max", kwp ? Math.max(1, Math.round((kwp * 1000) / 540)) : null);
                }}
              />
              <p className="text-[11px] text-muted-foreground mt-1 max-md:hidden">
                {t("Collegata al n° pannelli (modulo di riferimento 540 W)")}
              </p>
            </div>
          </div>
        </FvCard>
      )}

      {!senzaMappa && !pianoTetto?.falde.length && data.ore_sole_annue != null && data.ore_sole_annue > 0 && (
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <FvKpi
            label={t("Sup. utilizzabile")}
            value={
              data.superficie_tetto_disponibile_mq
                ? data.superficie_tetto_disponibile_mq.toFixed(0)
                : "—"
            }
            unit="m²"
          />
          <FvKpi
            label={t("Pannelli max")}
            value={data.numero_pannelli_max ?? "—"}
            unit="pz"
            variant="orange"
          />
          <FvKpi
            label={t("Potenza max")}
            value={data.potenza_max_kwp?.toFixed(1) ?? "—"}
            unit="kWp"
            variant="navy"
          />
          <FvKpi
            label={t("Ore sole/anno")}
            value={data.ore_sole_annue?.toFixed(0) ?? "—"}
            unit="h"
            variant="green"
          />
        </div>
      )}

      {data.ore_sole_annue != null && data.ore_sole_annue > 0 && (
        <>
          <FvCallout variant="info" title={t("Stima solare disponibile")} >
            <span className="max-md:hidden">
            {t("Dati acquisiti dalla sorgente")} <strong>{data.fonte_dati_tetto === "solar_api" ? t("Google Solar API") : data.fonte_dati_tetto === "pvgis" ? "PVGIS" : t("manuale")}</strong>.
            {data.qualita_dati_tetto && <> {t("Qualità dati:")} <strong>{data.qualita_dati_tetto}</strong>.</>}
            {data.imagery_date && <> {t("Immagine satellitare del")} <strong>{data.imagery_date}</strong>.</>}
            {data.azimut_tetto && (
              <> {t("Orientamento prevalente:")} <strong>{data.azimut_tetto}</strong>
                {data.inclinazione_tetto != null && <> {t("· inclinazione")} <strong>{data.inclinazione_tetto}°</strong></>}.</>
            )}
            {" "}{t("Procedi alla configurazione impianto per dimensionare l'investimento.")}
            </span>
          </FvCallout>
          {/* Fix #16 Sprint 3: warning persistente se dati sono mock dev */}
          {data.tetto_mock && (
            <FvCallout variant="warn" title={t("Dati stimati (modalità sviluppo)")}>
              {t("Stima generata da modello statistico Italia perché la chiave Google Solar API non è configurata. I numeri sono ragionevoli per Milano/Roma/Napoli ma")}{" "}
              <strong>{t("non rappresentano una misura reale")}</strong> {t("del tetto specifico del cliente. L'amministratore può configurare la chiave reale in")} <em>{t("Admin → FV Modulo → API & Secrets")}</em>.
            </FvCallout>
          )}

          {/* Ombreggiamento da ostacoli vicini (alberi/edifici adiacenti).
              Lo slider/Select MOSTRA la percentuale ma SALVA la frazione 0..1.
              Default 0 = "Nessuno" → nessun impatto sui progetti esistenti. */}
          <details className="mt-4 rounded-2xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-medium text-slate-600">{t("Ombre vicine e verifiche del tetto")}</summary><FvCard title={t("Ombreggiamento da ostacoli vicini")} className="mt-3">
            <div className="grid sm:grid-cols-2 gap-3 items-start">
              <div>
                <Label>{t("Ombra da alberi o edifici vicini (opzionale)")}</Label>
                <Select
                  value={String(Math.round((data.perdita_ombreggiamento_pct ?? 0) * 100))}
                  onValueChange={(v) =>
                    update("perdita_ombreggiamento_pct", Number(v) / 100)
                  }
                  disabled={readOnlyMode}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">{t("Nessuno")}</SelectItem>
                    <SelectItem value="5">{t("Leggero — 5%")}</SelectItem>
                    <SelectItem value="10">{t("Moderato — 10%")}</SelectItem>
                    <SelectItem value="15">{t("Sensibile — 15%")}</SelectItem>
                    <SelectItem value="20">{t("Marcato — 20%")}</SelectItem>
                    <SelectItem value="30">{t("Forte — 30%")}</SelectItem>
                    <SelectItem value="40">{t("Molto forte — 40%")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed sm:pt-6 max-md:hidden">
                {t("L'orizzonte e le colline sono già considerati nei dati di irradiazione: indica qui")} <strong>{t("solo")}</strong> {t("le ombre ravvicinate (un albero alto, un edificio adiacente) che riducono la produzione. Riduce la stima di produzione del valore scelto.")}
              </p>
            </div>
          </FvCard></details>

          {!senzaMappa && <FvLayoutTetto panels={data.layout_tetto} className="mt-3" />}
        </>
      )}
    </>
  );
}

function SourceTile({
  active,
  onClick,
  icon,
  title,
  titleBreve,
  description,
  badge,
  disabled = false,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  /** Telefono: il nome nel tassello piccolo. */
  titleBreve?: string;
  description: string;
  badge?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`relative text-left rounded-xl border-2 p-4 transition-all disabled:opacity-50 disabled:cursor-not-allowed max-sm:px-2 max-sm:py-2.5 max-sm:text-center ${
        active
          ? "border-orange-500 bg-orange-50 shadow-sm"
          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      {badge && active && (
        <span className="absolute -top-2.5 right-3 bg-orange-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wider shadow-sm max-sm:hidden">
          {badge}
        </span>
      )}
      <div className="flex items-center gap-2 mb-1 max-sm:mb-0 max-sm:flex-col max-sm:gap-1">
        {icon}
        <span className="font-bold text-sm text-slate-900 max-sm:text-xs">
          <span className="max-sm:hidden">{title}</span>
          <span className="sm:hidden">{titleBreve ?? title}</span>
        </span>
      </div>
      <p className="text-xs text-slate-500 leading-relaxed max-sm:hidden">{description}</p>
    </button>
  );
}

// ============================================================================
// STEP 5 — CONFIGURAZIONE
// ============================================================================
/**
 * Sconto commerciale (Fase 5): editor % / € con verdetto di AUTORIZZAZIONE live
 * sulle discount_rules aziendali (sconto max, soglia approvazione admin, margine
 * minimo). Il clamp definitivo è server-side nell'edge fv-calcolo-finanziario.
 * La base prezzo arriva dallo scenario se già calcolato; per un kit usa il
 * prezzo del kit, così il verdetto in % è affidabile anche prima del calcolo.
 * Non si mostra quando è impostato un prezzo di vendita libero a corpo (che
 * bypassa lo sconto).
 */
export function FvScontoCard({
  data,
  update,
  readOnlyMode,
  prezzoLive,
  scenario,
  calcolando,
  onRicalcola,
}: {
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  readOnlyMode: boolean;
  prezzoLive?: ReturnType<typeof economiaOffertaFv>["prezzo"];
  scenario: Record<string, unknown> | null;
  calcolando: boolean;
  onRicalcola: () => void;
}) {
  const t = useT();
  const { data: discountRules = [] } = useDiscountRules();
  // Il margine dopo lo sconto è un numero interno: lo vede solo chi può vedere costi e margini.
  const puoVedereImpresa = usePuoVedereImpresa();
  const [scontoInput, setScontoInput] = useState<string>(() =>
    data.sconto_valore != null ? String(data.sconto_valore).replace(".", ",") : "",
  );
  // Ri-sincronizza l'input se il valore cambia da fuori (idratazione bozza).
  useEffect(() => {
    setScontoInput(data.sconto_valore != null ? String(data.sconto_valore).replace(".", ",") : "");
  }, [data.sconto_valore]);

  const costi = (scenario?.costi ?? null) as {
    costi_incompleti?: boolean;
    costo_totale_netto?: number;
    prezzo_pieno_netto?: number;
    sconto_eur_applicato?: number;
    sconto_limitato?: boolean;
    prezzo_vendita_netto?: number;
  } | null;

  // Base = prezzo netto PIENO pre-sconto: dallo scenario se calcolato, altrimenti
  // dal prezzo del kit (chiavi in mano). Manuale non ancora calcolato → 0.
  const baseFromScenario = costi
    ? (costi.prezzo_pieno_netto ?? ((costi.prezzo_vendita_netto ?? 0) + (costi.sconto_eur_applicato ?? 0)))
    : null;
  const baseFromKit = data.kit_bundle_id && data.kit_prezzo != null ? data.kit_prezzo : null;
  const prezzoPienoNetto = prezzoLive?.prezzoPieno ?? baseFromScenario ?? baseFromKit ?? 0;
  const hasBase = prezzoPienoNetto > 0;
  const costoTotaleNetto = prezzoLive?.costoNetto ?? costi?.costo_totale_netto ?? 0;
  const hasCosto = prezzoLive ? !prezzoLive.costiIncompleti : costi?.costo_totale_netto != null && !costi.costi_incompleti;

  const scontoValoreNum = data.sconto_valore ?? 0;
  const scontoAttivo = scontoValoreNum > 0;
  const scontoEurRichiesto = scontoAttivo
    ? (data.sconto_tipo === "pct" ? (prezzoPienoNetto * scontoValoreNum) / 100 : scontoValoreNum)
    : 0;
  // % richiesta: diretta per lo sconto in %, ricavata dalla base per l'importo €.
  const scontoPctRichiesto = data.sconto_tipo === "pct"
    ? scontoValoreNum
    : (hasBase ? (scontoValoreNum / prezzoPienoNetto) * 100 : null);

  const discountEval = evaluateDiscountRules(discountRules, {
    importo: prezzoPienoNetto,
    tipoLavoro: "fotovoltaico",
  });
  const discountVerdict = scontoPctRichiesto != null
    ? classifyDiscount(scontoPctRichiesto, discountEval)
    : "ok";
  const scontoCapEur = (prezzoPienoNetto * discountEval.scontoMaxPct) / 100;
  const scontoApplicatoLive = prezzoLive?.scontoApplicato ?? (hasBase ? Math.min(scontoEurRichiesto, scontoCapEur) : scontoEurRichiesto);
  const prezzoNettoScontatoLive = prezzoLive?.imponibile ?? Math.max(0, prezzoPienoNetto - scontoApplicatoLive);
  const margineLiveEur = prezzoNettoScontatoLive - costoTotaleNetto;
  const margineLivePct = prezzoNettoScontatoLive > 0 ? (margineLiveEur / prezzoNettoScontatoLive) * 100 : 0;
  const scontoServerApplicato = costi?.sconto_eur_applicato ?? 0;
  const scontoDaRicalcolare = hasBase && Math.abs(scontoApplicatoLive - scontoServerApplicato) > 0.005;

  const RicalcolaBtn = (
    <button
      type="button"
      onClick={onRicalcola}
      disabled={calcolando}
      className="shrink-0 px-3 py-1.5 text-xs font-bold rounded-lg text-white bg-gradient-to-br from-orange-500 to-eic-amber shadow hover:shadow-md transition-all inline-flex items-center gap-1.5 disabled:opacity-60"
    >
      {calcolando ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
      {t("Ricalcola")}
    </button>
  );

  return (
    <FvCard title={t("Sconto commerciale")}>
      <p className="text-xs text-slate-500 mb-3 max-md:hidden">
        {t("Applica uno sconto e verifica subito se rientra nelle")} <strong>{t("regole aziendali")}</strong> {t("o se richiede")} <strong>{t("autorizzazione")}</strong>{t(". Il limite viene comunque applicato al calcolo.")}
      </p>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <div>
          <Label className="text-xs text-slate-500 mb-1 block">{t("Tipo di sconto")}</Label>
          <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden">
            <button
              type="button"
              disabled={readOnlyMode}
              onClick={() => update("sconto_tipo", "pct")}
              className={`px-4 py-2 text-sm font-semibold transition-colors ${
                data.sconto_tipo === "pct" ? "bg-orange-500 text-white" : "bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              %
            </button>
            <button
              type="button"
              disabled={readOnlyMode}
              onClick={() => update("sconto_tipo", "importo")}
              className={`px-4 py-2 text-sm font-semibold transition-colors border-l border-slate-300 ${
                data.sconto_tipo === "importo" ? "bg-orange-500 text-white" : "bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              €
            </button>
          </div>
        </div>
        <div className="w-40">
          <Label className="text-xs text-slate-500 mb-1 block">
            {data.sconto_tipo === "pct" ? t("Sconto (%)") : t("Sconto (€)")}
          </Label>
          <Input
            inputMode="decimal"
            value={scontoInput}
            disabled={readOnlyMode}
            onChange={(e) => {
              setScontoInput(e.target.value);
              const v = e.target.value.trim() === "" ? null : Math.max(0, parseDecimalIT(e.target.value));
              update("sconto_valore", v);
            }}
            placeholder={data.sconto_tipo === "pct" ? t("es. 5") : t("es. 500")}
            className={`h-10 ${
              discountVerdict === "blocked"
                ? "border-red-400 focus-visible:ring-red-400"
                : discountVerdict === "approve"
                  ? "border-amber-400 focus-visible:ring-amber-400"
                  : ""
            }`}
          />
        </div>
        <div className="text-xs text-slate-500 pb-2">
          {t("Regole aziendali: sconto max")} <strong>{discountEval.scontoMaxPct.toFixed(1)}%</strong>
          {discountEval.approvaOltrePct != null && (
            <> {t("· approvazione oltre")} <strong>{discountEval.approvaOltrePct.toFixed(1)}%</strong></>
          )}
          {discountEval.isFallback && <> {t("· (nessuna regola: fallback 10%)")}</>}
        </div>
      </div>

      {/* Verdetto di autorizzazione */}
      {scontoAttivo && scontoPctRichiesto != null && discountVerdict === "ok" && (
        <p className="text-xs text-emerald-700 mb-3 flex items-center gap-1.5">
          {t("✓ Sconto")} {scontoPctRichiesto.toFixed(1)}{t("% entro le regole —")} <strong>{t("autorizzato")}</strong>
          {puoVedereImpresa && hasCosto && hasBase && (
            <> {t("· margine post-sconto")} <strong>{margineLivePct.toFixed(1)}%</strong> ({formattaEuro(margineLiveEur, 2)})</>
          )}
        </p>
      )}
      {scontoAttivo && scontoPctRichiesto != null && discountVerdict === "approve" && (
        <p className="text-xs text-amber-700 mb-3 flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {t("Sconto")} {scontoPctRichiesto.toFixed(1)}{t("% oltre soglia")} {discountEval.approvaOltrePct?.toFixed(1)}{t("%: richiede")} <strong>{t("approvazione admin")}</strong>.
        </p>
      )}
      {scontoAttivo && scontoPctRichiesto != null && discountVerdict === "blocked" && (
        <p className="text-xs text-red-600 mb-3 flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {t("Sconto")} {scontoPctRichiesto.toFixed(1)}{t("% oltre il massimo consentito (")}{discountEval.scontoMaxPct.toFixed(1)}{t("%): verrà limitato a")} {discountEval.scontoMaxPct.toFixed(1)}%{hasBase && <> (≈ {formatEur(scontoCapEur)})</>}.
        </p>
      )}
      {scontoAttivo && scontoPctRichiesto == null && (
        <p className="text-xs text-slate-500 mb-3">
          {t("Per validare l'autorizzazione di uno sconto in € serve il prezzo base: premi")}
          <strong> {t("Ricalcola")}</strong> {t("qui sotto oppure imposta lo sconto in %.")}
        </p>
      )}
      {costi?.sconto_limitato && !scontoDaRicalcolare && (
        <p className="text-xs text-amber-700 mb-3">
          {t("⚠ Lo sconto richiesto superava le regole: il calcolo ha applicato")}{" "}
          <strong>{formatEur(scontoServerApplicato)}</strong>.
        </p>
      )}

      {/* Riepilogo prezzo (quando la base è nota) */}
      {hasBase ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-sm">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs text-slate-500">{t("Prezzo pieno (netto)")}</div>
            <div className="font-extrabold text-slate-900 tabular-nums">{formattaEuro(prezzoPienoNetto, 2)}</div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs text-slate-500">{t("Sconto applicato")}</div>
            <div className="font-extrabold text-slate-900 tabular-nums">
              −{formattaEuro(scontoApplicatoLive, 2)}
              {scontoApplicatoLive > 0 && (
                <span className="text-xs font-medium text-slate-500 ml-1">
                  ({((scontoApplicatoLive / prezzoPienoNetto) * 100).toFixed(1)}%)
                </span>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-orange-50 border border-orange-200 p-3">
            <div className="text-xs text-orange-700">{t("Prezzo netto scontato")}</div>
            <div className="font-extrabold text-orange-800 tabular-nums">{formattaEuro(prezzoNettoScontatoLive, 2)}</div>
          </div>
          {puoVedereImpresa && (hasCosto ? (
            <div className={`rounded-lg border p-3 ${margineLiveEur >= 0 ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
              <div className={`text-xs ${margineLiveEur >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{t("Margine post-sconto")}</div>
              <div className={`font-extrabold tabular-nums ${margineLiveEur >= 0 ? "text-emerald-800" : "text-rose-700"}`}>
                {formattaEuro(margineLiveEur, 2)}
                <span className="text-xs font-medium ml-1">({margineLivePct.toFixed(1)}%)</span>
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">{t("Margine post-sconto")}</div>
              <div className="text-xs text-slate-400 pt-1">{(prezzoLive?.costiIncompleti ?? costi?.costi_incompleti) ? t("Non disponibile: mancano i costi d'acquisto") : t("Calcola per vederlo")}</div>
            </div>
          ))}
        </div>
      ) : (
        scontoAttivo && !readOnlyMode && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">{puoVedereImpresa ? t("Prezzo scontato e margine: calcola lo scenario per vederli.") : t("Prezzo scontato: calcola lo scenario per vederlo.")}</p>
            {RicalcolaBtn}
          </div>
        )
      )}

      {scontoDaRicalcolare && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
          <p className="text-xs text-blue-900">
            {t("Sconto modificato: premi")} <strong>{t("Ricalcola")}</strong> {t("per applicarlo a IVA, rata, payback e a tutti i numeri del preventivo.")}
          </p>
          {!readOnlyMode && RicalcolaBtn}
        </div>
      )}
    </FvCard>
  );
}

export function Step5Configurazione({
  sito, iniziaDalTetto=false,
  provaKit=false,
  companyId,
  data,
  update,
  readOnlyMode,
  pannelli,
  inverter,
  accumuli,
  tariffeFv,
  kitFv,
  serviziCatalogoCount,
  serviziCatalogo,
  catalogoFvVuoto,
  scenario,
  calcolando,
  onRicalcola,
  EditorDisegno = FvEditorTetto,
}: {
  companyId?: string;
  sito?: Pick<Parameters<typeof Step4Tetto>[0],"progettoId"|"analizzando"|"onAnalizza">;
  iniziaDalTetto?: boolean;
  provaKit?:boolean;
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  readOnlyMode: boolean;
  pannelli: Array<Record<string, unknown>>;
  inverter: Array<Record<string, unknown>>;
  accumuli: Array<Record<string, unknown>>;
  tariffeFv: FvTariffaAziendale[];
  kitFv: Bundle[];
  serviziCatalogoCount: number;
  serviziCatalogo: Array<Record<string, unknown>>;
  catalogoFvVuoto: boolean;
  scenario: Record<string, unknown> | null;
  calcolando: boolean;
  onRicalcola: () => void;
  EditorDisegno?: React.ComponentType<FvDisegnoPreventivoProps>;
}) {
  const tr = useT();
  // Il costo d'acquisto dei prodotti extra lo vede (e lo scrive) solo chi può vedere costi e margini.
  const puoVedereImpresa = usePuoVedereImpresa();
  // Prodotti extra: ricerca live sull'INTERO listino generale (article_families).
  const [extraSearch, setExtraSearch] = useState("");
  const [numeroPosa, setNumeroPosa] = useState(data.numero_pannelli_scelti);
  const [bozzaMappa,setBozzaMappa]=useState<DisegnoCommercialeFv|null>(null);
  const [mappaAperta, setMappaAperta] = useState(false);
  const [pinBozza,setPinBozza] = useState<WizardData["riferimento_tetto"]>(null);
  const conCoordinate = data.latitudine != null && data.longitudine != null;
  const [disegnoAperto, setDisegnoAperto] = useState(false);
  const [disegnoBozza, setDisegnoBozza] = useState<DisegnoCommercialeFv | null>(null);
  const [geometriaInAttesa,setGeometriaInAttesa]=useState<DisegnoCommercialeFv|null>(null);
  const { data: regoleDisegno = [] } = useDiscountRules();
  const disegnoAttuale = leggiDisegnoCommerciale(data.layout_overlay);
  const daRivedereAttuali = disegnoAttuale ? pannelliDaRivedere(disegnoAttuale).length : 0;
  const articoloDisegno=pannelli.find(p=>p.id===data.pannello_id);
  const wattDisegno = data.kit_bundle_id ? data.potenza_kwp*1000/Math.max(1,data.numero_pannelli_scelti) : Number(articoloDisegno?.potenza_w ?? (provaKit && data.numero_pannelli_scelti>0 ? data.potenza_kwp*1000/data.numero_pannelli_scelti : 0));
  const misureCatalogo=misureModulo(articoloDisegno), misureConfermate=disegnoBozza?.modulo??disegnoAttuale?.modulo;
  const moduloDisegno=misureConfermate??misureCatalogo;
  if (geometriaInAttesa && wattDisegno > 0 && !readOnlyMode) {
    setDisegnoBozza({...geometriaInAttesa, modulo: misureModulo(articoloDisegno)});
    setGeometriaInAttesa(null);
    setDisegnoAperto(true);
  }
  const problemiDisegno = disegnoBozza ? pannelliDaRivedere(disegnoBozza) : [];
  const posaKitValida = !!disegnoBozza?.pannelli.length && !problemiDisegno.length &&
    disegnoBozza.pannelli.length === data.numero_pannelli_scelti && wattDisegno > 0;
  const datiDisegno = disegnoBozza && wattDisegno > 0 ? { ...data, ...datiDalDisegno(disegnoBozza, wattDisegno, data.prodotti_extra) } : data;
  const { prezzo: prezzoLive, haQualcosaDaSommare } = useMemo(() =>
    economiaOffertaFv(data, { listino: { pannelli, inverter, accumuli }, regoleSconto: regoleDisegno, impiantoConfigurato: true }),
    [data, pannelli, inverter, accumuli, regoleDisegno]);
  const [obiettivoMargine, setObiettivoMargine] = useState("");
  const obiettivo = Number(obiettivoMargine.replace(",", "."));
  const nettoObiettivo = /^\d{1,2}([.,]\d{1,2})?$/.test(obiettivoMargine) && obiettivo < 100
    ? Math.ceil(prezzoLive.costoNetto * 10000 / (100 - obiettivo) - 1e-8) / 100
    : null;
  const totaleDisegno = anteprimaFotovoltaico(datiDisegno, { listino: { pannelli, inverter, accumuli }, regoleSconto: regoleDisegno, impiantoConfigurato: true }).totaleDocumento;
  const applicaDisegno = () => {
    if ((readOnlyMode && !provaKit) || !disegnoBozza || problemiDisegno.length || !(wattDisegno > 0)) return;
    const patch = datiDalDisegno(disegnoBozza, wattDisegno, data.prodotti_extra);
    if(patch.prodotti_extra)update("prodotti_extra",patch.prodotti_extra);
    if(pinBozza && disegnoBozza.mappa) update("riferimento_tetto",pinBozza);
    update("layout_overlay", patch.layout_overlay);
    update("numero_pannelli_scelti", patch.numero_pannelli_scelti);
    update("potenza_kwp", patch.potenza_kwp);
    setDisegnoAperto(false);
  };

  // ── Composizione offerta: Kit pronto vs configurazione manuale ──
  // Solo kit con un prezzo: senza, il preventivo usciva a 0 €.
  const kitDisponibili = useMemo(
    () => kitFv.filter((k) => k.attivo && Number(k.fv_kwp) > 0 && Number(k.prezzo_offerta) > 0),
    [kitFv],
  );
  // Filtri catalogo kit (con ~100 kit servono ricerca + filtri).
  const [soloDistinta,filtraDistinta]=useState(false);
  const conDistinta=(k:Bundle)=>!!k.voci?.some(v=>v.family_id||v.prodotto_id);
  const orarie=tariffeFv.filter(tariffaOrariaFv);
  const aMisura=tariffeFv.filter(t=>!tariffaOrariaFv(t));
  const [kitSearch, setKitSearch] = useState("");
  const [kitPotenza, setKitPotenza] = useState<"all" | "s3" | "3_6" | "6_10" | "g10">("all");
  const [kitAccumulo, setKitAccumulo] = useState<"all" | "con" | "senza">("all");
  const [kitSort, setKitSort] = useState<"nome" | "prezzo" | "potenza" | "vicini">("vicini");
  // Catalogo kit in un popup: con ~100 kit l'elenco inline è ingestibile.
  const [kitDialogOpen, setKitDialogOpen] = useState(false);
  const moduliDisegnati = disegnoAttuale?.pannelli.length ?? 0;
  const kitFiltrati = useMemo(() => {
    const q = kitSearch.trim().toLowerCase();
    const arr = kitDisponibili.filter((k) => {
      if(soloDistinta&&!conDistinta(k))return false;
      if (q && !(`${k.nome ?? ""} ${k.descrizione ?? ""}`.toLowerCase().includes(q))) return false;
      const kwp = Number(k.fv_kwp ?? 0);
      if (kitPotenza === "s3" && !(kwp <= 3)) return false;
      if (kitPotenza === "3_6" && !(kwp > 3 && kwp <= 6)) return false;
      if (kitPotenza === "6_10" && !(kwp > 6 && kwp <= 10)) return false;
      if (kitPotenza === "g10" && !(kwp > 10)) return false;
      const acc = Number(k.fv_accumulo_kwh ?? 0);
      if (kitAccumulo === "con" && !(acc > 0)) return false;
      if (kitAccumulo === "senza" && acc > 0) return false;
      return true;
    });
    return [...arr].sort((a, b) => {
      if(kitSort==="vicini"&&conDistinta(a)!==conDistinta(b))return conDistinta(a)?-1:1;
      if (kitSort === "vicini" && moduliDisegnati > 0) {
        const coincide = (k: Bundle) => Number(k.descrizione?.match(/^(\d+) pannelli/i)?.[1]) === moduliDisegnati;
        if (coincide(a) !== coincide(b)) return coincide(a) ? -1 : 1;
      }
      if (kitSort === "vicini" && data.potenza_kwp > 0) {
        const distanza = (k: Bundle) => Number(k.fv_kwp) > 0 ? Math.abs(Number(k.fv_kwp) - data.potenza_kwp) : Infinity;
        const batteria = (k: Bundle) => Math.abs(Number(k.fv_accumulo_kwh ?? 0) - (data.con_accumulo ? data.capacita_accumulo_kwh : 0));
        const diff = distanza(a) - distanza(b) || batteria(a) - batteria(b);
        if (diff) return diff;
      }
      if (kitSort === "prezzo") return Number(a.prezzo_offerta ?? 0) - Number(b.prezzo_offerta ?? 0);
      if (kitSort === "potenza") return Number(a.fv_kwp ?? 0) - Number(b.fv_kwp ?? 0);
      return (a.nome ?? "").localeCompare(b.nome ?? "");
    });
  }, [moduliDisegnati, soloDistinta, kitDisponibili, kitSearch, kitPotenza, kitAccumulo, kitSort, data.potenza_kwp, data.con_accumulo, data.capacita_accumulo_kwh]);
  // La potenza dell'impianto (kWp) = moduli × watt del modello (540 W se non ne è scelto uno), e si
  // ricalcola quando chi compila cambia il numero di moduli o il modello. Prima era un effetto che
  // partiva anche alla riapertura del progetto: se il catalogo dei pannelli arrivava dopo i componenti
  // (normale dopo una ricarica), o non aveva più quel modello, la potenza salvata (5,4 kWp con 12 moduli
  // da 450 W) veniva sostituita da moduli × 540 W (6,48), il 20% in più, e finiva nel calcolo e nel PDF.
  const potenzaDaModuli = (moduli: number, pannelloId: string | null): number => {
    const p = pannelloId ? pannelli.find((x) => (x as { id: string }).id === pannelloId) : undefined;
    const w = Number(p?.potenza_w) > 0 ? Number(p?.potenza_w) : 540;
    return Math.round((moduli * w) / 10) / 100;
  };

  // Configurazione prima del kit: «Rimuovi» la ripristina (prima restavano
  // potenza e accumulo del kit).
  const [primaDelKit, setPrimaDelKit] = useState<{
    conDisegno: boolean;
    manodopera_righe: WizardData["manodopera_righe"];
    servizi_righe: WizardData["servizi_righe"];
    prezzo_vendita_manuale: WizardData["prezzo_vendita_manuale"];
    potenza_kwp: number;
    numero_pannelli_scelti: number;
    con_accumulo: boolean;
    capacita_accumulo_kwh: number;
  } | null>(null);
  const [conflittoKit,conflitto]=useState<{kit:Bundle;quantita?:number;inclusi:WizardData["prodotti_extra"];rimasti:WizardData["prodotti_extra"]}|null>(null);
  const [kitInCaricamento,caricaKit]=useState(false);
  const confermaKit=async(k:Bundle)=>{
    if(kitInCaricamento)return;
    caricaKit(true);
    try{
      const voci=companyId?await leggiKitFv(supabase,companyId,k.id):[];
      const moduli=voci.filter(v=>/\b(pannell[oi]|modul[oi]|titan)\b/i.test(v.nome)&&/\d{3}\s*w(p)?\b/i.test(v.nome));
      const quantita=moduli.reduce((n,v)=>n+Number(v.quantita),0);
      const suggeriti=!voci.length?stimaKit(k,pannelli)[0]:undefined;
      const n=Number.isSafeInteger(quantita)&&quantita>0?quantita:suggeriti?.id?suggeriti.quantita:undefined;
      const verifica=separaExtraKit(data.prodotti_extra,voci);
      if(verifica.inclusi.length){conflitto({kit:k,quantita:n,...verifica});setKitDialogOpen(false);return}
      applicaKit(k,n);
      setKitDialogOpen(false);
      cambiaFase(1);
    }catch{toast.error(tr("Verifica del kit non riuscita. Riprova senza modificare la configurazione."))}
    finally{caricaKit(false)}
  };
  const applicaKit = (k: Bundle,quantita?:number) => {
    if (!data.kit_bundle_id) {
      setPrimaDelKit({
        conDisegno: !!leggiDisegnoCommerciale(data.layout_overlay),
        manodopera_righe: data.manodopera_righe,
        servizi_righe: data.servizi_righe,
        prezzo_vendita_manuale: data.prezzo_vendita_manuale,
        potenza_kwp: data.potenza_kwp,
        numero_pannelli_scelti: data.numero_pannelli_scelti,
        con_accumulo: data.con_accumulo,
        capacita_accumulo_kwh: data.capacita_accumulo_kwh,
      });
    }
    setDisegnoBozza(null);
    update("kit_bundle_id", k.id);
    update("kit_nome", k.nome);
    update("kit_prezzo", k.prezzo_offerta ?? null);
    if (k.fv_kwp != null) {
      update("potenza_kwp", Number(k.fv_kwp));
      // Moduli dalla potenza del pannello scelto; 540 W solo se non ce n'è uno.
      const wpPannello = Number(pannelli.find((p) => p.id === data.pannello_id)?.potenza_w) || 540;
      update("numero_pannelli_scelti", quantita??Math.max(1, Math.round((Number(k.fv_kwp) * 1000) / wpPannello)));
    }
    const acc = Number(k.fv_accumulo_kwh ?? 0);
    update("con_accumulo", acc > 0);
    update("capacita_accumulo_kwh", acc);
    // Kit chiavi in mano: il prezzo comprende tutto → azzera manodopera/servizi
    // e l'eventuale prezzo libero a corpo (il kit ha già il suo prezzo).
    update("manodopera_righe", []);
    update("servizi_righe", []);
    update("prezzo_vendita_manuale", null);
  };

  const rimuoviKit = () => {
    setDisegnoBozza(null);
    update("kit_bundle_id", null);
    update("kit_nome", null);
    update("kit_prezzo", null);
    const prima = primaDelKit;
    if (prima) {
      update("potenza_kwp", prima.potenza_kwp);
      update("numero_pannelli_scelti", prima.numero_pannelli_scelti);
      update("con_accumulo", prima.con_accumulo);
      update("capacita_accumulo_kwh", prima.capacita_accumulo_kwh);
      update("manodopera_righe", prima.manodopera_righe);
      update("servizi_righe", prima.servizi_righe);
      update("prezzo_vendita_manuale", prima.prezzo_vendita_manuale);
      if (prima.conDisegno && preventivoSenzaMappa(data.layout_overlay) && data.layout_overlay.piano_precedente) {
        update("layout_overlay", cambiaModalitaProgettazione(data.layout_overlay, false));
      }
      setPrimaDelKit(null);
    } else {
      // Dopo una ricarica la configurazione di prima non c'è più: la potenza torna moduli × watt, non resta quella del kit.
      update("potenza_kwp", potenzaDaModuli(data.numero_pannelli_scelti, data.pannello_id));
    }
  };
  const { data: listinoExtra = [], isFetching: cercaExtra, isError: erroreExtra, refetch: riprovaExtra } = useListinoPerFv(extraSearch);

  const aggiungiExtra = (l: { testoPdf?:string|null; unita?:string|null; id: string; nome: string | null; descrizione: string | null; prezzo: number | null; prezzo_acquisto: number | null }) => {
    if (data.prodotti_extra.some(ex => ex.listino_id === l.id)) return;
    update("prodotti_extra", [
      ...data.prodotti_extra,
      {
        uid: crypto.randomUUID(),
        listino_id: l.id,
        descrizione: testoListino(l.nome,l.testoPdf ?? l.descrizione) || "Prodotto listino",
        unita_misura: unitaFv(l.unita),
        quantita: 1,
        prezzo_vendita: l.prezzo ?? 0,
        prezzo_acquisto: l.prezzo_acquisto,
      },
    ]);
    setExtraSearch("");
  };

  const aggiungiExtraLibero = (nome?: string) => {
    update("prodotti_extra", [
      ...data.prodotti_extra,
      {
        uid: crypto.randomUUID(),
        listino_id: null,
        descrizione: nome?.trim() || "",
        quantita: 1,
        prezzo_vendita: 0,
        prezzo_acquisto: null,
      },
    ]);
    setExtraSearch("");
  };

  const aggiornaExtra = (
    idx: number,
    patch: Partial<WizardData["prodotti_extra"][number]>,
  ) => {
    update(
      "prodotti_extra",
      data.prodotti_extra.map((ex, i) => (i === idx ? { ...ex, ...patch } : ex)),
    );
  };

  const rimuoviExtra = (idx: number) => {
    update("prodotti_extra", data.prodotti_extra.filter((_, i) => i !== idx));
  };

  // ── Manodopera & Servizi editabili dal commerciale ──────────────────────────
  const oreDefaultManodopera = () => Math.max(1, Math.ceil(data.numero_pannelli_scelti * 0.5 + 8));
  const aggiungiManodoperaDaTariffa = (t: FvTariffaAziendale) => {
    update("manodopera_righe", [
      ...data.manodopera_righe,
      {
        tariffa_id: t.id,
        descrizione: `${testoListino(t.nome,t.descrizione)}`,
        ore: oreDefaultManodopera(),
        tariffa_oraria_netta: Number(t.prezzo_costo),
        tariffa_oraria_vendita: Number(t.prezzo_vendita),
      },
    ]);
  };
  const aggiungiManodoperaLibera = () => {
    update("manodopera_righe", [
      ...data.manodopera_righe,
      { tariffa_id: null, descrizione: "", ore: 1, tariffa_oraria_netta: 0, tariffa_oraria_vendita: 0 },
    ]);
  };
  const aggiornaManodopera = (idx: number, patch: Partial<WizardData["manodopera_righe"][number]>) => {
    update("manodopera_righe", data.manodopera_righe.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };
  const rimuoviManodopera = (idx: number) => {
    update("manodopera_righe", data.manodopera_righe.filter((_, i) => i !== idx));
  };

  const aggiungiServizioDaCatalogo = (s: Record<string, unknown>) => {
    try { update('servizi_righe',[...data.servizi_righe,servizioDaCatalogo(s,1)]); }
    catch(error){toast.error((error as Error).message);}
  };
  const aggiungiServizioLibero = () => {
    update("servizi_righe", [
      ...data.servizi_righe,
      { tipo: "altro", descrizione: "", quantita: 1, prezzo_netto: 0, prezzo_vendita: 0, note_operative: null },
    ]);
  };
  const aggiornaServizio = (idx: number, patch: Partial<WizardData["servizi_righe"][number]>) => {
    update("servizi_righe", data.servizi_righe.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };
  const rimuoviServizio = (idx: number) => {
    update("servizi_righe", data.servizi_righe.filter((_, i) => i !== idx));
  };

  // Auto-suggerimento accumulo (5 kWh per profili serali/misti).
  const suggerisciAccumulo = shouldSuggestFvAccumulo(data.profilo_consumo);

  // ore_sole_annue è LORDO (ore di picco): si applica il derate di sistema PR×perdite
  // (~0.7565), coerente col motore finanziario, non solo PR (0.85). La stessa cifra
  // sta nell'anteprima a destra (lib/fotovoltaico/anteprima).
  const stimaProducibilita = stimaProduzioneFv(data);
  const listinoCompleto = Boolean(
    data.pannello_id && data.inverter_id && (!data.con_accumulo || data.accumulo_id),
  );
  const readiness = calcolaFvCommercialReadiness({
    consumo_annuo_kwh: data.consumo_annuo_kwh,
    costo_kwh_attuale: data.costo_kwh_attuale,
    potenza_kwp: data.potenza_kwp,
    potenza_max_kwp: data.potenza_max_kwp,
    numero_pannelli_scelti: data.numero_pannelli_scelti,
    numero_pannelli_max: data.numero_pannelli_max,
    produzione_annua_stimata_kwh: stimaProducibilita || null,
    con_accumulo: data.con_accumulo,
    capacita_accumulo_kwh: data.capacita_accumulo_kwh,
    listinoCompleto,
    tariffaInstallazioneConfigurata: Boolean(data.tariffa_installazione_id),
    tettoMock: data.tetto_mock,
    senzaMappa: preventivoSenzaMappa(data.layout_overlay),
    disposizioneCommerciale: !!leggiDisegnoCommerciale(data.layout_overlay),
  });
  const readinessVariant =
    readiness.status === "blocked"
      ? "error"
      : readiness.status === "review"
        ? "warn"
        : "success";
  const readinessLabel =
    readiness.status === "blocked"
      ? tr("Blocchi da correggere")
      : readiness.status === "review"
        ? tr("Da rivedere")
        : tr("Pronto offerta");

  // Specifiche modulo derivate dal pannello scelto (catalogo) → dimensionamento stringhe
  const pannelloSelStringhe = pannelli.find((p) => (p as { id?: string }).id === data.pannello_id);
  const moduloSpecStringhe = derivaSpecModuloDaPotenza(
    pannelloSelStringhe ? Number((pannelloSelStringhe as { potenza_w?: number }).potenza_w) || 540 : 540,
  );

  const [faseImpianto,mostraFase]=useState(iniziaDalTetto ? 2 : 0);
  const passi=["Kit o manuale","Prodotti","Posa sul tetto","Prezzo e IVA"];
  const apriPianoPosa = (confermato?:DisegnoCommercialeFv, mappa=false) => {
    if(!confermato) setPinBozza(data.riferimento_tetto ?? null);
    setMappaAperta(mappa);
    setBozzaMappa(null);

    const ripreso = confermato ?? leggiDisegnoCommerciale(cambiaModalitaProgettazione(data.layout_overlay, false)) ?? geometriaInAttesa;
    if (!confermato) setNumeroPosa(data.numero_pannelli_scelti || 1);
    if (confermato && !confermato.pannelli.length) {
      const base = {...confermato, modulo:moduloDisegno};
      setDisegnoBozza(posaRapidaMappa(base,numeroPosa));
      setDisegnoAperto(true);
      return;
    }
    const ridisponi = ripreso && (data.kit_bundle_id || (confermato && !ripreso.pannelli.length)) && ripreso.pannelli.length !== data.numero_pannelli_scelti;
    setDisegnoBozza(ridisponi ? disponiModuliAutomaticamente(ripreso,data.numero_pannelli_scelti) : ripreso);
    setDisegnoAperto(true);
  };
  const cambiaFase=(i:number)=>{
    mostraFase(i);
    requestAnimationFrame(()=>document.getElementById("fv-passi-impianto")?.scrollIntoView?.({block:"start"}));
  };
  return (
    <>
      <div id="fv-passi-impianto" className="mb-4 scroll-mt-24 rounded-xl border bg-white p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{data.kit_nome||tr("Impianto su misura")}</h2>
          {faseImpianto<2 && (!readOnlyMode||provaKit||disegnoAttuale) && <Button type="button" className="ml-auto" size="sm" variant="outline" onClick={()=>apriPianoPosa(undefined,conCoordinate && !disegnoAttuale)}>{tr("Tetto e pannelli")}</Button>}
          <span className="text-sm font-medium text-emerald-800">{data.potenza_kwp} kWp · {data.con_accumulo?data.capacita_accumulo_kwh+" kWh":tr("Senza accumulo")}</span>
        </div>
        <nav className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 sm:grid-cols-4">
          {passi.map((nome,i)=><button type="button" key={nome} aria-current={faseImpianto===i?"step":undefined} onClick={()=>cambiaFase(i)} className={"rounded-md px-2 py-2 text-sm font-medium "+(faseImpianto===i?"bg-emerald-800 text-white":"text-slate-700 hover:bg-white")}>{i+1}. {tr(nome)}</button>)}
        </nav>
      </div>
      <div hidden={faseImpianto!==0}>
      {/* Catalogo FV vuoto: il listino non è ancora stato collegato al
          preventivatore (0 pannelli e 0 inverter in articoli_native). */}
      {catalogoFvVuoto && (
        <div className="mb-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
          <div className="flex-1 text-sm text-amber-900">
            <strong>{tr("Nessun componente nel catalogo FV.")}</strong>{" "}
            {tr("I prodotti del tuo listino non sono ancora stati collegati al preventivatore.")}
          </div>
          <Link
            to="/azienda/marketing/fotovoltaico/componenti"
            className="inline-flex items-center gap-1.5 shrink-0 px-4 py-2 text-sm font-semibold rounded-lg text-white bg-amber-600 hover:bg-amber-700 transition-colors"
          >
            {tr("Collega il listino al preventivatore")}
          </Link>
        </div>
      )}

      {/* ── Composizione offerta: scelta esplicita Kit pronto vs manuale ── */}
      {(kitDisponibili.length > 0 || data.kit_bundle_id) && (
        <div className="mb-4">
          <FvCard title={tr("Come vuoi comporre l’impianto?")}>
            <div className="space-y-3">
                {data.kit_bundle_id ? (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 p-4">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900">{data.kit_nome ?? tr("Kit selezionato")}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          {data.potenza_kwp.toLocaleString(intlCampo())} kWp
                        </span>
                        {data.con_accumulo && data.capacita_accumulo_kwh > 0 && (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700">
                            {data.capacita_accumulo_kwh.toLocaleString(intlCampo())} kWh
                          </span>
                        )}
                        {data.kit_prezzo != null && (
                          <span className="text-[11px] font-bold text-emerald-700">{formattaEuro(data.kit_prezzo,2)} + IVA</span>
                        )}
                      </div>
                    </div>
                    {(!readOnlyMode || provaKit) && (
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => setKitDialogOpen(true)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300"
                        >
                          {tr("Cambia kit")}
                        </button>
                        <button type="button" onClick={()=>{rimuoviKit();cambiaFase(1)}} className="rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold">
                          {primaDelKit ? tr("Ripristina configurazione manuale") : tr("Passa alla configurazione manuale")}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex-1 min-w-48">
                      <p className="font-semibold">{tr("Configurazione manuale")}</p>
                      <p className="text-xs text-muted-foreground">{tr("Scegli i singoli prodotti oppure parti da un kit a prezzo definito.")}</p>
                    </div>
                    <Button type="button" disabled={readOnlyMode && !provaKit} onClick={() => setKitDialogOpen(true)}>
                      {tr("Scegli un kit")} · {kitDisponibili.length}
                    </Button>
                  </div>
                )}
                {data.kit_bundle_id && <p className="text-xs text-muted-foreground">{tr("Il prezzo include manodopera e pratiche. Puoi aggiungere prodotti extra e applicare uno sconto.")}</p>}

                <Dialog open={!!conflittoKit} onOpenChange={v=>{if(!v)conflitto(null)}}>
                  <DialogContent>
                    <DialogHeader><DialogTitle>Prodotti già inclusi nel kit</DialogTitle>
                    <DialogDescription>Queste quantità sono già comprese nel prezzo del kit. Le altre voci restano nel preventivo.</DialogDescription></DialogHeader>
                    {conflittoKit&&<><ul>{conflittoKit.inclusi.map((v,i)=><li className="border-b py-2 text-sm" key={i}>{v.quantita} × {v.descrizione} · {formatEur(v.prezzo_vendita*v.quantita)} + IVA</li>)}</ul>
                    <Button type="button" onClick={()=>{applicaKit(conflittoKit.kit,conflittoKit.quantita);update("prodotti_extra",conflittoKit.rimasti);conflitto(null);cambiaFase(1)}}>Usa il kit senza doppioni</Button>
                    <Button type="button" variant="outline" onClick={()=>{applicaKit(conflittoKit.kit,conflittoKit.quantita);conflitto(null);cambiaFase(1)}}>Mantieni come quantità aggiuntive</Button>
                    <Button type="button" variant="ghost" onClick={()=>conflitto(null)}>Annulla</Button></>}
                  </DialogContent>
                </Dialog>
                {/* Popup catalogo kit: filtri + griglia. Un click applica e chiude. */}
                <Dialog open={kitDialogOpen} onOpenChange={v=>{if(!kitInCaricamento)setKitDialogOpen(v)}}>
                  <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col">
                    <DialogHeader>
                      <DialogTitle>{tr("Scegli un kit pronto")}</DialogTitle>
                      <DialogDescription>
                        {tr("Il kit sostituisce prezzo manuale, manodopera e servizi. Puoi ripristinarli prima di uscire da questa fase.")}
                      </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={kitSearch}
                        onChange={(e) => setKitSearch(e.target.value)}
                        placeholder={tr("Cerca kit o marca…")}
                        className="flex-1 min-w-[180px] rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      />
                      <UniformSelect value={kitPotenza} onChange={(e) => setKitPotenza(e.target.value as typeof kitPotenza)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">
                        <option value="all">{tr("Tutte le potenze")}</option>
                        <option value="s3">{tr("≤ 3 kWp")}</option>
                        <option value="3_6">{tr("3–6 kWp")}</option>
                        <option value="6_10">{tr("6–10 kWp")}</option>
                        <option value="g10">{tr("> 10 kWp")}</option>
                      </UniformSelect>
                      <UniformSelect value={kitAccumulo} onChange={(e) => setKitAccumulo(e.target.value as typeof kitAccumulo)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">
                        <option value="all">{tr("Con o senza accumulo")}</option>
                        <option value="con">{tr("Con accumulo")}</option>
                        <option value="senza">{tr("Senza accumulo")}</option>
                      </UniformSelect>
                      <UniformSelect value={kitSort} onChange={(e) => setKitSort(e.target.value as typeof kitSort)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">
                        <option value="vicini">{data.potenza_kwp > 0 ? tr("Più vicini all’impianto") : tr("Ordine iniziale")}</option>
                        <option value="nome">{tr("Ordina: nome")}</option>
                        <option value="prezzo">{tr("Ordina: prezzo")}</option>
                        <option value="potenza">{tr("Ordina: potenza")}</option>
                      </UniformSelect>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                      <label className="flex items-center gap-1"><input type="checkbox" checked={soloDistinta} onChange={e=>filtraDistinta(e.target.checked)}/> Solo con prodotti ({kitDisponibili.filter(conDistinta).length})</label>
                      <span>{tr("{n} di {n2} kit", { n: kitFiltrati.length, n2: kitDisponibili.length })}
                        {kitSort === "vicini" && data.potenza_kwp > 0 && <> · {tr("Prima con prodotti, poi per potenza e accumulo")} · {data.potenza_kwp} kWp / {data.con_accumulo ? data.capacita_accumulo_kwh : 0} kWh</>}
                      </span>
                      {(soloDistinta || kitSearch || kitPotenza !== "all" || kitAccumulo !== "all") && <button type="button" className="shrink-0 font-medium text-blue-700" onClick={()=>{filtraDistinta(false); setKitSearch(""); setKitPotenza("all"); setKitAccumulo("all");}}>{tr("Azzera filtri")}</button>}
                    </div>
                    <div className="-mx-1 overflow-y-auto px-1">
                      {kitFiltrati.length === 0 ? (
                        <p className="py-10 text-center text-sm text-slate-500">{tr("Nessun kit corrisponde ai filtri.")}</p>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 pb-2 sm:grid-cols-2 lg:grid-cols-3">
                          {kitFiltrati.map((k) => {
                            const selected = data.kit_bundle_id === k.id;
                            return (
                              <button
                                key={k.id}
                                type="button"
                                disabled={kitInCaricamento||(readOnlyMode && !provaKit)}
                                onClick={() => void confermaKit(k)}
                                className={`relative text-left rounded-xl border-2 p-4 transition-all ${
                                  selected
                                    ? "border-emerald-400 bg-emerald-50 shadow-md"
                                    : "border-slate-200 bg-white hover:border-orange-300 hover:shadow-sm"
                                }`}
                              >
                                {selected && (
                                  <CheckCircle2 className="absolute right-3 top-3 h-5 w-5 text-emerald-600" />
                                )}
                                <p className="pr-6 text-sm font-semibold text-slate-900">{k.nome}</p>
                                {moduliDisegnati > 0 && Number(k.descrizione?.match(/^(\d+) pannelli/i)?.[1]) === moduliDisegnati &&
                                  <p className="text-xs text-slate-600">{moduliDisegnati} pannelli come in pianta · verifica le dimensioni</p>}
                                <span className={conDistinta(k)?"text-xs text-emerald-700":"text-xs text-amber-800"}>{conDistinta(k)?"Distinta prodotti disponibile":k.descrizione?.match(/^\d+ pannelli/i)?"Composizione da verificare":"Solo prezzo · nessun prodotto collegato"}</span>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                    {Number(k.fv_kwp).toLocaleString(intlCampo())} kWp
                                  </span>
                                  {Number(k.fv_accumulo_kwh ?? 0) > 0 && (
                                    <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700">
                                      {Number(k.fv_accumulo_kwh).toLocaleString(intlCampo())} kWh
                                    </span>
                                  )}
                                </div>
                                {k.prezzo_offerta != null && (
                                  <p className="mt-2 text-lg font-extrabold text-slate-900">
                                    {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Number(k.prezzo_offerta))}
                                    <span className="ml-1 text-[11px] font-semibold text-slate-500">+ IVA</span>
                                  </p>
                                )}
                                <p className="mt-1 text-[11px] text-slate-400">{selected ? tr("Selezionato") : tr("Click per applicare")}</p>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </DialogContent>
                </Dialog>
            </div>
          </FvCard>
        </div>
      )}

      {!data.kit_bundle_id&&<Button type="button" variant="outline" onClick={()=>cambiaFase(1)}>Configura a mano · pannelli, inverter e accumulo</Button>}
      </div>
      <div hidden={faseImpianto!==1}>
      {data.kit_bundle_id && companyId && <FvKitProdotti azienda={companyId} kit={data.kit_bundle_id} stima={stimaKit(kitFv.find(k=>k.id===data.kit_bundle_id),[...pannelli,...inverter,...accumuli])}/>}
      <div className={data.kit_bundle_id ? "hidden" : "grid lg:grid-cols-2 gap-4"}>
        <FvCard title={tr("Quantità e capacità")}>
          <div className="space-y-4">
            {data.kit_bundle_id && (
              <FvCallout variant="info" title={tr("Definito dal kit")}>
                {tr("Potenza, accumulo e numero moduli arrivano dal kit")}{" "}
                <strong>{data.kit_nome}</strong>{tr(". Rimuovi il kit (riquadro in alto) per configurare manualmente.")}
              </FvCallout>
            )}
            <div className={data.kit_bundle_id ? "opacity-60 pointer-events-none" : ""}>
              <div className="flex items-center justify-between mb-2">
                <Label htmlFor="fv-numero-pannelli">{tr("Numero pannelli")}</Label>
                <Input id="fv-numero-pannelli" type="number" min={1} step={1}
                  className="w-28 text-right font-bold text-orange-600"
                  disabled={!!data.kit_bundle_id || (readOnlyMode&&!provaKit) || (!!leggiDisegnoCommerciale(data.layout_overlay)&&!provaKit)}
                  value={data.numero_pannelli_scelti || ""}
                  onChange={(e) => {
                    const moduli = e.target.value ? Number(e.target.value) : 0;
                    update("numero_pannelli_scelti", moduli);
                    update("potenza_kwp", potenzaDaModuli(moduli, data.pannello_id));
                  }} />
              </div>
              <input
                type="range"
                aria-label={tr("Regola il numero di pannelli")}
                min={1}
                max={Math.max(data.numero_pannelli_max ?? 60, data.numero_pannelli_scelti, 1)}
                value={data.numero_pannelli_scelti}
                onChange={(e) => {
                  const moduli = Number(e.target.value);
                  update("numero_pannelli_scelti", moduli);
                  update("potenza_kwp", potenzaDaModuli(moduli, data.pannello_id));
                }}
                disabled={!!data.kit_bundle_id || (readOnlyMode&&!provaKit) || (!!leggiDisegnoCommerciale(data.layout_overlay)&&!provaKit)}
                className="w-full accent-orange-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                {leggiDisegnoCommerciale(data.layout_overlay) && !provaKit ? tr("Quantità collegata al disegno: aggiungi o rimuovi i pannelli nella tavola.") : data.numero_pannelli_max
                  ? tr("Capienza indicata: {numero_pannelli_max} pannelli. Da confermare sul posto.", { numero_pannelli_max: String(data.numero_pannelli_max ?? "") })
                  : tr("Capienza del tetto da verificare. Puoi inserire direttamente il numero di pannelli, anche oltre la scala del cursore.")}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <Label>{tr("Accumulo (kWh)")}</Label>
                <span className="text-orange-600 font-bold text-lg tabular-nums">
                  {data.con_accumulo ? data.capacita_accumulo_kwh : 0}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(20,data.capacita_accumulo_kwh||0)}
                step={0.1}
                value={data.con_accumulo ? data.capacita_accumulo_kwh : 0}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v === 0) {
                    update("con_accumulo", false);
                    update("capacita_accumulo_kwh", 0);
                    update("accumulo_id",null);
                  } else {
                    update("con_accumulo", true);
                    update("capacita_accumulo_kwh", v);
                  }
                }}
                disabled={!!data.accumulo_id || !!data.kit_bundle_id || (readOnlyMode&&!provaKit)}
                className="w-full accent-orange-500"
              />
            </div>
          </div>

          {!data.analisi_consumi && suggerisciAccumulo && data.capacita_accumulo_kwh < 5 && !data.accumulo_id && (
            <div className="max-md:hidden">
              <FvCallout variant="tip" title={tr("Suggerimento accumulo")}>
                {tr("Profilo consumo")} <strong>{data.profilo_consumo}</strong>{tr(": con accumulo")} <strong>{tr("5 kWh")}</strong> {tr("sposti l'energia prodotta a mezzogiorno verso le 18-22h, raggiungi il")} <strong>{tr("70% di autoconsumo")}</strong> e migliori il payback di 1-2 anni.
              </FvCallout>
            </div>
          )}
        </FvCard>

        <FvCard title={tr("Pannello, inverter e batteria")}>
          <div className="space-y-3">
            <div>
              <Label htmlFor="fv-modello-pannello">{tr("Modello pannello")}</Label>
              <Select
                value={data.pannello_id ?? ""}
                onValueChange={(v) => {
                  update("pannello_id", v || null);
                  update("potenza_kwp", potenzaDaModuli(data.numero_pannelli_scelti, v || null));
                }}
                disabled={!!data.kit_bundle_id || (readOnlyMode&&!provaKit)}
              >
                <SelectTrigger id="fv-modello-pannello" aria-label={tr("Modello pannello")}>
                  <SelectValue placeholder={tr("Seleziona pannello…")} />
                </SelectTrigger>
                <SelectContent>
                  {pannelli.length === 0 ? (
                    <SelectItem value="__none__" disabled>
                      {tr("Nessun pannello in listino")}
                    </SelectItem>
                  ) : (
                    pannelli.map((p) => (
                      <SelectItem
                        key={(p as { id: string }).id}
                        value={(p as { id: string }).id}
                      >
                        {p.descrizione as string} ({p.potenza_w as number}W)
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{tr("Inverter")}</Label>
              <Select
                value={data.inverter_id ?? ""}
                onValueChange={(v) => update("inverter_id", v || null)}
                disabled={!!data.kit_bundle_id || (readOnlyMode&&!provaKit)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr("Seleziona inverter…")} />
                </SelectTrigger>
                <SelectContent>
                  {inverter.length === 0 ? (
                    <SelectItem value="__none__" disabled>
                      {tr("Nessun inverter")}
                    </SelectItem>
                  ) : (
                    inverter.map((p) => (
                      <SelectItem
                        key={(p as { id: string }).id}
                        value={(p as { id: string }).id}
                      >
                        {p.descrizione as string}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              {data.inverter_id && inverter.some(a=>a.id===data.inverter_id && !(Number(a.potenza_kw)>0)) && <p role="status" className="mt-1 text-xs text-amber-800">Potenza inverter assente nel listino. Verifica la scheda tecnica prima di confermare la compatibilità.</p>}
            </div>
            <div>
              <Label>{tr("Accumulo (opzionale)")}</Label>
              <Select
                value={data.accumulo_id ?? "__none__"}
                onValueChange={(v) => {
                  if (v === "__none__") {
                    update("accumulo_id", null);
                    update("con_accumulo", false);
                    update("capacita_accumulo_kwh", 0);
                  } else {
                    update("accumulo_id", v);
                    update("con_accumulo", true);
                    const acc = accumuli.find((x) => (x as { id: string }).id === v);
                    update("capacita_accumulo_kwh", (acc?.capacita_kwh as number) ?? 5);
                  }
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{tr("Nessun accumulo")}</SelectItem>
                  {accumuli.map((p) => (
                    <SelectItem
                      key={(p as { id: string }).id}
                      value={(p as { id: string }).id}
                    >
                      {p.descrizione as string} ({p.capacita_kwh as number} {tr("kWh)")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

          </div>
        </FvCard>
      </div>
      {!data.kit_bundle_id&&<details className="mt-3 rounded-xl border bg-white p-3"><summary className="cursor-pointer text-sm font-medium">Manodopera e servizi · {data.manodopera_righe.length+data.servizi_righe.length} voci</summary>
      <div className="mt-2 space-y-3">
            {/* ── Manodopera & Servizi: righe scelte dal commerciale ── */}
            {data.kit_bundle_id && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <strong>{tr("Kit chiavi in mano:")}</strong> {tr("il prezzo del kit comprende tutto. Manodopera e pratiche non vengono aggiunte. Puoi comunque inserire voci extra qui sotto se un caso lo richiede.")}
              </div>
            )}
            {!data.kit_bundle_id && !readOnlyMode && data.manodopera_righe.length === 0 && data.servizi_righe.length === 0 && (
              <p className="text-xs text-slate-400">
                {tr("Nessuna voce impostata. Aggiungi manodopera e servizi solo se servono, con i pulsanti qui sotto.")}
              </p>
            )}

            {aMisura.length>0 && (!readOnlyMode||provaKit) && <div>
              <Label>Posa a quantità</Label>
              <Select value="" onValueChange={id=>{
                const t=aMisura.find(r=>r.id===id);
                if(t)update("servizi_righe",[...data.servizi_righe,posaDaListino(t)]);
              }}>
                <SelectTrigger aria-label="Aggiungi posa dal listino"><SelectValue placeholder="Scegli una lavorazione dal listino"/></SelectTrigger>
                <SelectContent>{aMisura.map(t=><SelectItem key={t.id} value={t.id}>{t.nome} · {formattaEuro(t.prezzo_vendita,2)} / {unitaFv(t.unita_fatturazione||t.unita)}</SelectItem>)}</SelectContent>
              </Select>
            </div>}
            {/* MANODOPERA */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
                <Label className="whitespace-nowrap">{tr("Manodopera")}</Label>
                {!readOnlyMode && (
                  <div className="flex items-center gap-2">
                    <Select value="" onValueChange={(v) => { const t = tariffeFv.find((x) => x.id === v); if (t) aggiungiManodoperaDaTariffa(t); }}>
                      <SelectTrigger className="tap-compact h-8 w-auto gap-1 text-xs"><SelectValue placeholder={tr("+ Da tariffa")} /></SelectTrigger>
                      <SelectContent>
                        {orarie.length === 0 && <SelectItem value="__none__" disabled>{tr("Nessuna tariffa oraria attiva per il fotovoltaico")}</SelectItem>}
                        {orarie.map((t) => (
                          <SelectItem key={t.id} value={t.id}>{t.nome} — {Number(t.prezzo_vendita).toFixed(2)}€/{t.unita}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <button type="button" onClick={aggiungiManodoperaLibera} className="tap-compact whitespace-nowrap text-xs font-semibold text-orange-600">{tr("+ Voce libera")}</button>
                  </div>
                )}
              </div>
              {data.manodopera_righe.length === 0 ? (
                <p className="text-xs text-slate-400">{tr("Nessuna manodopera. Aggiungi una voce (da tariffa o libera) se serve.")}</p>
              ) : (
                <div className="space-y-2">
                  {/* Il costo segue il prezzo finché sono uguali: con «costo || prezzo» restava la prima cifra digitata (1500 → costo 1). */}
                  {data.manodopera_righe.map((r, idx) => (
                    // La descrizione su una riga e «ore × tariffa» sotto quando la carta è stretta (telefono, o con la colonna dell'anteprima): in una riga sola usciva dalla carta.
                    <div key={idx} className="flex flex-wrap items-center gap-2">
                      <input value={r.descrizione} onChange={(e) => aggiornaManodopera(idx, { descrizione: e.target.value })} placeholder={tr("Descrizione")} disabled={readOnlyMode} className="min-w-[11rem] flex-1 rounded border border-slate-200 px-2 py-1 text-sm max-md:basis-full" />
                      <div className="flex items-center gap-2 max-md:w-full">
                        <input type="number" min={0} value={r.ore} onChange={(e) => aggiornaManodopera(idx, { ore: Number(e.target.value) })} title={tr("Ore")} disabled={readOnlyMode} className="w-16 rounded border border-slate-200 px-2 py-1 text-sm" />
                        <span className="text-xs text-slate-400">h ×</span>
                        <input type="number" min={0} value={r.tariffa_oraria_vendita} onChange={(e) => { const v = Number(e.target.value); aggiornaManodopera(idx, { tariffa_oraria_vendita: v, tariffa_oraria_netta: r.tariffa_oraria_netta === r.tariffa_oraria_vendita ? v : r.tariffa_oraria_netta }); }} title={tr("€/h vendita")} disabled={readOnlyMode} className="w-20 rounded border border-slate-200 px-2 py-1 text-sm" />
                        <span className="text-xs text-slate-400">€/h</span>
                        {!readOnlyMode && <button type="button" onClick={() => rimuoviManodopera(idx)} className="tap-compact px-1 text-slate-400 hover:text-red-500 max-md:ml-auto" title={tr("Rimuovi")}>✕</button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* SERVIZI E PRATICHE */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
                <Label className="whitespace-nowrap"><span className="max-md:hidden">{tr("Servizi e pratiche")}</span><span className="md:hidden">{tr("Servizi")}</span></Label>
                {!readOnlyMode && (
                  <div className="flex items-center gap-2">
                    <Select value="" onValueChange={(v) => { const s = serviziCatalogo.find((x) => String(x.id) === v); if (s) aggiungiServizioDaCatalogo(s); }}>
                      <SelectTrigger className="tap-compact h-8 w-auto gap-1 whitespace-nowrap text-xs"><SelectValue placeholder={tr("+ Dal catalogo")} /></SelectTrigger>
                      <SelectContent>
                        {serviziCatalogo.length === 0 && <SelectItem value="__none__" disabled>{tr("Catalogo servizi vuoto")}</SelectItem>}
                        {serviziCatalogo.map((s) => (
                          // L'importo qui è il costo del servizio (prezzo_netto_default): lo vede solo chi può vedere costi e margini.
                          <SelectItem key={String(s.id)} value={String(s.id)}>{String(s.descrizione ?? tr("Servizio"))}{puoVedereImpresa ? ` — ${Number(s.prezzo_netto_default ?? 0).toFixed(0)}€` : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <button type="button" onClick={aggiungiServizioLibero} className="tap-compact whitespace-nowrap text-xs font-semibold text-orange-600">{tr("+ Voce libera")}</button>
                  </div>
                )}
              </div>
              {data.servizi_righe.length === 0 ? (
                <p className="text-xs text-slate-400">{tr("Nessun servizio/pratica. Aggiungi dal tuo catalogo o come voce libera.")}</p>
              ) : (
                <div className="space-y-2">
                  {data.servizi_righe.map((r, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2">
                      <input value={r.descrizione} onChange={(e) => aggiornaServizio(idx, { descrizione: e.target.value })} placeholder={tr("Descrizione servizio")} disabled={readOnlyMode&&!provaKit} className="min-w-[11rem] flex-1 rounded border border-slate-200 px-2 py-1 text-sm max-md:min-w-0" />
                      <div className="flex items-center gap-2 max-md:contents">
                        <input aria-label="Quantità lavorazione" type="number" className="w-20 rounded border px-2 py-1 text-sm" disabled={readOnlyMode&&!provaKit} min={0.01} step={r.note_operative==="Unità di misura: pz"?1:0.01} value={r.quantita||""} onChange={e=>aggiornaServizio(idx,{quantita:Math.max(0, r.note_operative==="Unità di misura: pz"?Math.round(Number(e.target.value)):Math.round(Number(e.target.value)*100)/100)})}/>
                        <span className="text-xs">{r.note_operative?.startsWith("Unità di misura: ") ? r.note_operative.split(": ")[1] : ""} ×</span>
                        <input type="number" step="0.01" min={0} value={r.prezzo_vendita} onChange={(e) => { const v = Number(e.target.value); aggiornaServizio(idx, { prezzo_vendita: v }); }} title={tr("Prezzo vendita")} disabled={readOnlyMode&&!provaKit} className="w-24 rounded border border-slate-200 px-2 py-1 text-sm" />
                        <span className="text-xs text-slate-400">€ = {formattaEuro(r.quantita*r.prezzo_vendita,2)}</span>
                        {(!readOnlyMode||provaKit) && <button type="button" onClick={() => rimuoviServizio(idx)} className="tap-compact px-1 text-slate-400 hover:text-red-500" title={tr("Rimuovi")}>✕</button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>


      </div></details>}
      {/* ─── Prodotti extra dal listino ─────────────────────────────────────
          Ricerca live sull'INTERO listino generale (article_families): caldaia,
          clima, colonnina, … Le righe vengono salvate in fv_componenti_progetto
          con categoria='altro' insieme ai componenti principali e sommate
          automaticamente nel riepilogo economico dello Step 6. */}
      <div className="mt-4">
        <FvCard title={tr("Completa la fornitura")}>
          {(!readOnlyMode || provaKit) && (
            <div className="mb-4 space-y-3" onKeyDown={e => {
              if (e.key === "Escape" && extraSearch) { e.stopPropagation(); setExtraSearch(""); }
            }}>
              {[
                ["Materiali", "Cavo", "Quadro", "Struttura", "Protezione", "Ottimizzatore"],
                ["Optional", "Wallbox", "Climatizzatore", "Pompa di calore"],
              ].map(([gruppo, ...termini]) => (
                <div key={gruppo} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-20 text-xs font-medium text-slate-600">{gruppo}</span>
                  {termini.map(t => <button key={t} type="button" aria-pressed={extraSearch === t}
                    className="rounded-md border px-2.5 py-1 text-xs hover:bg-slate-50 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-900"
                    onClick={() => setExtraSearch(extraSearch === t ? "" : t)}>{t}</button>)}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Input className="min-w-0 flex-1 basis-52" aria-label="Cerca nel listino"
                  placeholder="Cerca per nome, codice o descrizione" value={extraSearch}
                  onChange={e => setExtraSearch(e.target.value)} />
                {extraSearch && <button type="button" className="text-xs text-slate-600" onClick={()=>setExtraSearch("")}>Cancella</button>}
                <button type="button" className="rounded-md border px-3 py-2 text-xs font-medium hover:bg-slate-50"
                  onClick={()=>aggiungiExtraLibero(extraSearch.trim() || undefined)}>+ Prodotto libero</button>
              </div>
              {extraSearch.trim() && <div className="overflow-hidden rounded-lg border bg-white">
                <div role="status" className="flex items-center justify-between bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  {erroreExtra ? "Listino non disponibile" : cercaExtra ? "Ricerca in corso…" : !listinoExtra.length ? "Nessun prodotto trovato. Prova un altro termine." : listinoExtra.length >= 40 ? "Primi 40 risultati · Affina la ricerca" : listinoExtra.length + " risultati"}
                  {erroreExtra ? <button type="button" onClick={()=>void riprovaExtra()}>Riprova</button> : <span>Prezzi IVA esclusa</span>}
                </div>
                <div className="max-h-72 divide-y overflow-y-auto overscroll-contain">
                  {!erroreExtra && listinoExtra.map(l=>{
                    const presente = data.prodotti_extra.find(ex=>ex.listino_id===l.id);
                    const testo = l.testoPdf || l.descrizione;
                    return <div key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-slate-50">
                      <div className="min-w-0 break-words text-sm font-medium">{l.nome || l.codice || "Prodotto"}{l.codice && l.nome && <span className="ml-2 text-xs font-normal text-slate-500">{l.codice}</span>}</div>
                      <span className="text-right text-sm font-semibold tabular-nums">{l.prezzo != null ? formattaEuro(l.prezzo,2) : "Da definire"} <span className="text-xs font-normal text-slate-500">/ {unitaFv(l.unita)}</span></span>
                      <div className="min-w-0 break-words text-xs text-slate-600">{testo && testo !== l.nome && <details><summary className="cursor-pointer">Descrizione</summary>{testo}</details>}</div>
                      <button type="button" disabled={!!presente} aria-label={(presente ? "Già aggiunto " : "Aggiungi ") + l.nome}
                        onClick={()=>aggiungiExtra(l)} className="justify-self-end rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:bg-slate-100 disabled:text-slate-600">
                        {presente ? "Già aggiunto · " + presente.quantita + " " + unitaFv(l.unita) : "+ Aggiungi"}
                      </button>
                    </div>;
                  })}
                </div>
              </div>}
            </div>
          )}

          {data.prodotti_extra.length === 0 ? (
            <p className="text-xs text-slate-400">{tr("Nessun prodotto extra aggiunto.")}</p>
          ) : (
            <div className="space-y-2">
              {data.prodotti_extra.map((ex, idx) => (
                <div
                  key={ex.uid ?? `extra-${idx}`}
                  className="grid grid-cols-12 gap-2 items-end rounded-lg border border-slate-200 bg-slate-50/60 p-2.5"
                >
                  <div className="col-span-12 min-[1700px]:col-span-5">
                    <Label className="text-[11px] text-slate-500">{tr("Descrizione")}</Label>
                    <textarea rows={2} aria-label="Descrizione del prodotto nel PDF"
                      value={ex.descrizione}
                      disabled={readOnlyMode&&!provaKit}
                      onChange={(e) => aggiornaExtra(idx, { descrizione: e.target.value })}
                      className="w-full rounded-md border p-2 text-sm bg-white resize-y"
                    />
                  </div>
                  <div className="col-span-3 min-[1700px]:col-span-2">
                    <Label className="text-[11px] text-slate-500">{tr("Quantità ·")} {ex.unita_misura ?? tr("pz")}</Label>
                    <Input
                      type="number"
                      min={["m","mq","m²","mc","m³","kg","l","h","km"].includes(ex.unita_misura??"") ? 0.01 : 1}
                      step={["m","mq","m²","mc","m³","kg","l","h","km"].includes(ex.unita_misura??"") ? 0.01 : 1}
                      value={ex.quantita}
                      disabled={readOnlyMode&&!provaKit}
                      onChange={(e) =>
                        aggiornaExtra(idx, { quantita: ["m","mq","m²","mc","m³","kg","l","h","km"].includes(ex.unita_misura??"") ? Math.max(0.01, Math.round((Number(e.target.value) || 0.01)*100)/100) : Math.max(1, Math.round(Number(e.target.value) || 1)) })
                      }
                      className="h-9 text-sm bg-white"
                    />
                  </div>
                  <div className="col-span-4 min-[1700px]:col-span-2">
                    <Label className="text-[11px] text-slate-500">{tr("Vendita € (unit.)")}</Label>
                    <div className="flex gap-1 items-center">
                      <Input
                        key={`pv-${ex.uid ?? idx}-${ex.prezzo_vendita === 0 ? "gratis" : "paid"}`}
                        inputMode="decimal"
                        defaultValue={ex.prezzo_vendita === 0 ? "" : ex.prezzo_vendita || ""}
                        disabled={readOnlyMode&&!provaKit}
                        onBlur={(e) => {
                          const v = Math.max(0, parseDecimalIT(e.target.value));
                          aggiornaExtra(idx, { prezzo_vendita: v });
                          // Campo non controllato: l'eco va scritta nel DOM,
                          // altrimenti resta a video il testo digitato e chi
                          // scrive "1.500" non vede mai cosa è stato capito.
                          e.target.value = v > 0 ? formatDecimalIT(v) : "";
                        }}
                        className="h-9 text-sm bg-white min-w-0"
                        placeholder={ex.prezzo_vendita === 0 ? tr("Gratis") : "0,00"}
                      />
                      {(!readOnlyMode||provaKit) && (
                        <button
                          type="button"
                          title={ex.prezzo_vendita === 0 ? tr("Prodotto gratuito") : tr("Imposta come gratuito")}
                          onClick={() => aggiornaExtra(idx, { prezzo_vendita: 0 })}
                          className={`shrink-0 rounded px-1.5 py-1 text-[10px] font-medium transition-colors ${
                            ex.prezzo_vendita === 0
                              ? "bg-green-100 text-green-700"
                              : "bg-slate-100 text-slate-400 hover:bg-green-50 hover:text-green-600"
                          }`}
                        >
                          {tr("Gratis")}
                        </button>
                      )}
                    </div>
                  </div>
                  {puoVedereImpresa && (
                    <div className="col-span-4 min-[1700px]:col-span-2">
                      <Label className="text-[11px] text-slate-500">{tr("Acquisto € (margine)")}</Label>
                      <Input
                        inputMode="decimal"
                        defaultValue={ex.prezzo_acquisto ?? ""}
                        disabled={readOnlyMode&&!provaKit}
                        onBlur={(e) => {
                          const vuoto = e.target.value.trim() === "";
                          const v = vuoto ? null : Math.max(0, parseDecimalIT(e.target.value));
                          aggiornaExtra(idx, { prezzo_acquisto: v });
                          e.target.value = v != null && v > 0 ? formatDecimalIT(v) : "";
                        }}
                        className="h-9 text-sm bg-white"
                        placeholder="—"
                      />
                    </div>
                  )}
                  <div className="col-span-1 flex items-center justify-end gap-1 pb-1">
                    {(!readOnlyMode||provaKit) && (
                      <button
                        type="button"
                        onClick={() => rimuoviExtra(idx)}
                        className="text-slate-400 hover:text-red-500 transition-colors"
                        aria-label={tr("Rimuovi prodotto extra")}
                        title={tr("Rimuovi")}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="col-span-11 text-[11px] text-slate-500 -mt-1">
                    {ex.prezzo_vendita === 0
                      ? <span className="text-green-600 font-medium">{tr("Gratuito (incluso nel preventivo)")}</span>
                      : <>{tr("Totale riga:")} <strong>{formattaEuro((Number(ex.prezzo_vendita) || 0) * (ex.quantita || 1),2)}</strong></>
                    }
                  </div>
                </div>
              ))}
              <p className="text-xs text-slate-500 text-right">
                {tr("Totale prodotti extra:")}{" "}
                <strong className="text-slate-700">
                  {formatEur(
                    data.prodotti_extra.reduce(
                      (s, ex) => s + (Number(ex.prezzo_vendita) || 0) * (ex.quantita || 1),
                      0,
                    ),
                  )}
                </strong>
              </p>
            </div>
          )}
        </FvCard>
      </div>
      <details className="mt-3 rounded-xl border bg-white p-3"><summary className="cursor-pointer text-sm font-medium">Opzioni della simulazione energetica</summary>
      <p className="text-xs text-slate-500">Queste impostazioni non aggiungono prodotti al prezzo.</p>
            <div className="my-3 text-sm flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox" disabled={readOnlyMode&&!provaKit}
                  checked={data.con_wallbox}
                  onChange={(e) => update("con_wallbox", e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                />
                <span>{tr("Prevedi ricarica auto")}</span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox" disabled={readOnlyMode&&!provaKit}
                  checked={data.con_ottimizzatori}
                  onChange={(e) => update("con_ottimizzatori", e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                />
                <span>{tr("Ottimizzatori per ombreggiamento (PR +3%)")}</span>
              </label>
            </div>
      </details></div>
      <div hidden={faseImpianto!==2}>
      <section className="mb-3 rounded-xl border bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-semibold">{data.indirizzo || tr("Tetto dell’immobile")} · {data.comune}</h3>
            <p className="text-sm text-slate-600">{disegnoAttuale ? disegnoAttuale.falde.length+(disegnoAttuale.falde.length===1?" falda · ":" falde · ")+disegnoAttuale.pannelli.length+" pannelli" : conCoordinate ? tr("Posiziona il pin, traccia le falde e disponi i pannelli.") : tr("Puoi continuare senza mappa o disegnare il tetto con le misure rilevate.")}</p>
          </div>
          {provaKit && conCoordinate && <Button type="button" variant="outline" onClick={()=>{setNumeroPosa(data.numero_pannelli_scelti || 1);setPinBozza(null);setBozzaMappa(null);setDisegnoBozza(null);setMappaAperta(true);setDisegnoAperto(true)}}>Prova da un tetto vuoto</Button>}
          <div className="flex flex-wrap gap-2">
            {disegnoAttuale ? <Button type="button" variant="ghost" size="sm" disabled={readOnlyMode&&!provaKit} onClick={()=>update("layout_overlay",cambiaModalitaProgettazione(data.layout_overlay,true))}>{tr("Escludi il disegno dal PDF")}</Button> :
              <Button type="button" size="sm" variant="outline" aria-pressed={preventivoSenzaMappa(data.layout_overlay)} disabled={readOnlyMode&&!provaKit} onClick={()=>update("layout_overlay",cambiaModalitaProgettazione(data.layout_overlay,!preventivoSenzaMappa(data.layout_overlay)))}>{tr("Preventivo senza mappa")}</Button>}
            <Button type="button" size="sm" disabled={readOnlyMode&&!provaKit&&!disegnoAttuale}
              onClick={()=>apriPianoPosa(undefined, conCoordinate && !disegnoAttuale && !geometriaInAttesa && !leggiDisegnoCommerciale(cambiaModalitaProgettazione(data.layout_overlay,false)))}>
              {disegnoAttuale ? readOnlyMode && !provaKit ? tr("Visualizza disposizione pannelli") : tr("Modifica disposizione pannelli") : data.kit_bundle_id?tr("Simula posa del kit"):tr("Disegna il tetto")}
            </Button>
          </div>
        </div>
        {!!daRivedereAttuali && <p role="alert" className="mt-2 text-xs text-amber-700">{tr("{daRivedereAttuali} pannelli da riposizionare dopo le modifiche. Apri il disegno prima di salvare o generare il PDF.", { daRivedereAttuali: String(daRivedereAttuali ?? "") })}</p>}
        {!provaKit && !data.kit_bundle_id && !data.pannello_id && <p className="mt-2 text-[11px] text-slate-400">{tr("Puoi preparare ora il tetto con dimensioni indicative. Seleziona poi il pannello dal listino per confermare potenza, quantità e prezzo.")}</p>}
        {data.kit_bundle_id && <p role="status" className="mt-2 text-xs text-slate-600">
          {disegnoAttuale?.pannelli.length
            ? disegnoAttuale.pannelli.length !== data.numero_pannelli_scelti
              ? "Quantità diversa dal kit. Riapri la disposizione prima di generare il PDF."
              : "Posa confermata · " + disegnoAttuale.pannelli.length + " pannelli. Verifica la pagina Piano di posa nel modello PDF."
            : "Disegna la posa e confermala per inserirla nella pagina Piano di posa del PDF."}
        </p>}
      </section>
      {sito && !readOnlyMode && !provaKit && !(Number(data.ore_sole_annue)>0) && data.latitudine != null && data.longitudine != null && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          {sito.analizzando ? tr("Calcolo della stima solare dalla località…") : <>
            {tr("La stima solare viene ricavata automaticamente dall’indirizzo dell’impianto.")}
            <Button type="button" size="sm" variant="outline" onClick={()=>sito.onAnalizza("pvgis")}>{tr("Riprova")}</Button>
          </>}
        </div>
      )}
      {sito && <Step4Tetto {...sito} attivo={faseImpianto===2} data={data} update={update} readOnlyMode={readOnlyMode && !provaKit}
        simulazione={provaKit}/>}
      <Dialog open={disegnoAperto} onOpenChange={setDisegnoAperto}>
        <DialogContent className="fv-roof-dialog w-[calc(100vw-2rem)] max-w-[1480px] max-h-[96dvh] flex flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="px-5 py-3 border-b shrink-0 pr-12">
            <DialogTitle>{tr("Piano di posa dei pannelli")}</DialogTitle>
            <DialogDescription>{data.kit_nome || (wattDisegno>0 ? tr("Configurazione manuale") : tr("Misure indicative · Scegli il pannello per verificare la posa e calcolare il prezzo"))}</DialogDescription>
          </DialogHeader>
          <div className="fv-roof-dialog-content min-h-0 overflow-y-auto px-4 py-3">
          <EditorDisegno mappaAttiva={mappaAperta} chiudiMappa={()=>{
            if(bozzaMappa) apriPianoPosa(bozzaMappa);
            else setMappaAperta(false);
          }} apriMappa={conCoordinate?()=>{if(disegnoBozza?.pannelli.length && !data.kit_bundle_id)setNumeroPosa(disegnoBozza.pannelli.length);setBozzaMappa(null);setMappaAperta(true)}:undefined}
            companyId={companyId}
            consentiCapannone={data.tipologia_immobile === "capannone" || data.archetipo === "industriale_grande"}
            value={disegnoBozza}
            modulo={moduloDisegno}
            potenzaModuloW={wattDisegno>0?wattDisegno:0}
            nomeModulo={String(pannelli.find(p => p.id === data.pannello_id)?.descrizione || (provaKit?"Modulo simulato · 500 Wp":tr("Scegli il pannello dal listino")))}
            localita={data.latitudine!=null&&data.longitudine!=null?{lat:data.latitudine,lng:data.longitudine}:null}
            riepilogoProposta={p=>{if(!(wattDisegno>0))return{kwp:0,totale:null};const d={...data,...datiDalDisegno(p,wattDisegno,data.prodotti_extra)};return{kwp:d.potenza_kwp,produzione:data.tetto_mock || (p.mappa && !resaMappaFv(p)) ? null : stimaProduzioneFv(d),consumo:data.consumo_annuo_kwh,costo:data.costo_kwh_attuale,ombra:data.perdita_ombreggiamento_pct,totale:anteprimaFotovoltaico(d,{listino:{pannelli,inverter,accumuli},regoleSconto:regoleDisegno,impiantoConfigurato:true}).totaleDocumento??null};}}
            quantitaIniziale={numeroPosa}
            modificabile={!readOnlyMode||provaKit}
            onChange={setDisegnoBozza} />
          {mappaAperta && conCoordinate && <>
          <FvMappaTetto industriale={data.tipologia_immobile === "capannone" || data.archetipo === "industriale_grande"}
            posaRapida={{numero:numeroPosa,cambia:setNumeroPosa,fisso:!!data.kit_bundle_id || !!disegnoBozza?.pannelli.length}}
            progettoId={sito?.progettoId} ricerca={{lat:data.latitudine!,lng:data.longitudine!}}
            indirizzo={data.indirizzo} riferimento={pinBozza??null} piano={bozzaMappa ?? disegnoBozza}
            modificabile={!readOnlyMode||provaKit} onPosizione={setPinBozza}
            onChange={setBozzaMappa} onConferma={p=>apriPianoPosa(p)}/>
          <Button type="button" variant="ghost" onClick={()=>setDisegnoAperto(false)}>{tr("Annulla")}</Button>
          </>}
          </div>
          {!mappaAperta && <div className="fv-roof-dialog-footer shrink-0 border-t bg-white px-5 py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500" aria-label={tr("Riepilogo disposizione")}>
              <span><strong className="text-slate-900">{disegnoBozza?.pannelli.length ?? 0}</strong> {tr("pannelli")}</span>
              <span><strong className="text-slate-900">{disegnoBozza && wattDisegno>0 ? formatDecimalIT(datiDisegno.potenza_kwp) : tr("Da definire")}</strong> kWp</span>
              <span>{tr("Totale IVA inclusa")} <strong className="text-slate-900">{disegnoBozza && wattDisegno>0 && totaleDisegno != null ? formattaEuro(totaleDisegno, 2) : tr("In attesa del pannello")}</strong></span>
            </div>
            {data.prezzo_vendita_manuale != null && data.prezzo_vendita_manuale > 0 && <p className="text-[11px] text-slate-500 mt-1">{tr("È mantenuto il prezzo a corpo della configurazione.")}</p>}
            {data.kit_bundle_id&&disegnoBozza&&<p role="status" className="my-2 text-sm">Posa di prova · {disegnoBozza.pannelli.length} disegnati su {data.numero_pannelli_scelti} previsti. {disegnoBozza.pannelli.length!==data.numero_pannelli_scelti?"Quantità da verificare.":""}</p>}
            {!!problemiDisegno.length && <p role="alert" className="text-xs text-amber-700 mt-2">{tr("Riposiziona {n} pannelli evidenziati prima di usare la disposizione.", { n: problemiDisegno.length })}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {(!readOnlyMode || provaKit) && disegnoBozza && !disegnoBozza.industriale && disegnoBozza.pannelli.length > 1 &&
                <Button type="button" variant="outline" className="mr-auto" onClick={()=>{
                  const proposta = compattaPosaFv(disegnoBozza);
                  if(proposta) setDisegnoBozza(proposta);
                  else toast.info("Nessuna griglia centrale disponibile. La disposizione è rimasta invariata.");
                }}>Centra e compatta</Button>}
              <Button type="button" variant="outline" onClick={() => setDisegnoAperto(false)}>{readOnlyMode || data.kit_bundle_id ? tr("Chiudi disposizione") : tr("Annulla")}</Button>
              {data.kit_bundle_id && (!readOnlyMode || provaKit) && (
                <Button type="button" disabled={!posaKitValida} onClick={()=>{
                  if (!posaKitValida || !disegnoBozza) return;
                  if(pinBozza && disegnoBozza.mappa) update("riferimento_tetto",pinBozza);
                  // Il kit mantiene prezzo, quantità e potenza del listino.
                  update("layout_overlay", {...disegnoBozza, vistePdf:{satellite:disegnoBozza.vistePdf?.satellite ?? !!disegnoBozza.mappa, treD:disegnoBozza.vistePdf?.treD ?? !!disegnoBozza.schema3d, pianta:true}});
                  setDisegnoAperto(false);
                }}>Conferma posa del kit per il PDF</Button>
              )}
              {(!readOnlyMode || provaKit) && !data.kit_bundle_id && (wattDisegno>0?<Button type="button" disabled={!disegnoBozza?.pannelli.length || problemiDisegno.length > 0} onClick={applicaDisegno}>{tr("Usa disposizione nel preventivo")}</Button>:<Button type="button" disabled={!disegnoBozza} onClick={()=>{if(pinBozza)update("riferimento_tetto",pinBozza);if(disegnoBozza)update("layout_overlay",disegnoBozza);setGeometriaInAttesa(disegnoBozza);setDisegnoAperto(false);cambiaFase(1);window.setTimeout(()=>document.getElementById("fv-modello-pannello")?.focus(),0);}}>{tr("Conserva e scegli il pannello")}</Button>)}
            </div>
          </div>}
        </DialogContent>
      </Dialog>
      <div hidden={!!data.kit_bundle_id}>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <FvKpi label={tr("Potenza")} value={data.potenza_kwp.toFixed(2)} unit="kWp" variant="orange" />
        <FvKpi
          label={tr("Pannelli")}
          value={
            data.numero_pannelli_scelti > 0
              ? `${data.numero_pannelli_scelti} × ${Math.round((data.potenza_kwp * 1000) / data.numero_pannelli_scelti)}`
              : `${data.numero_pannelli_scelti} × —`
          }
          unit="Wp"
        />
        <FvKpi
          label={tr("Accumulo")}
          value={data.con_accumulo ? data.capacita_accumulo_kwh : 0}
          unit="kWh"
        />
        <FvKpi
          label={tr("Producibilità")}
          value={stimaProducibilita > 0 ? stimaProducibilita.toFixed(0) : "—"}
          unit="kWh/a"
          variant="green"
        />
      </div>

      <FvSuggerimentoPannelli data={data} pannelli={pannelli} modificabile={!readOnlyMode}
        onApplica={patch=>{update("numero_pannelli_scelti",patch.numero_pannelli_scelti);update("potenza_kwp",patch.potenza_kwp);}}/>
      {!data.kit_bundle_id&&<FvScenariEnergia data={data} listino={{pannelli,inverter,accumuli}} regoleSconto={regoleDisegno} modificabile={!readOnlyMode} onLayout={p=>update("layout_overlay",p)} onScenario={patch=>{(Object.keys(patch) as Array<keyof typeof patch>).forEach(k=>update(k,patch[k] as never));}}/>}
      {!preventivoSenzaMappa(data.layout_overlay) && leggiPiano(data.layout_overlay) && data.latitudine != null && data.longitudine != null && <FvPianoTetto lat={data.latitudine} lng={data.longitudine} moduli={data.numero_pannelli_scelti} kwp={data.potenza_kwp} piano={leggiPiano(data.layout_overlay)} onChange={p => update("layout_overlay", p)} modificabile={!readOnlyMode} modulo={misureModulo(pannelli.find(p => p.id === data.pannello_id))} />}

      {!leggiDisegnoCommerciale(data.layout_overlay) && <FvDimensionamentoStringhe numeroModuli={data.numero_pannelli_scelti} modulo={moduloSpecStringhe} className="mb-4" />}

      <div className="mb-4">
        <FvCallout
          variant={readinessVariant}
          title={tr("Controllo operativo prima dell'offerta")}
          action={<FvChip variant={readiness.status === "ready" ? "green" : readiness.status === "review" ? "yellow" : "red"}>{readiness.score}/100</FvChip>}
        >
          <div className="space-y-2">
            <p>
              <strong>{readinessLabel}</strong>: {readiness.nextAction}
            </p>
            {readiness.issues.length > 0 && (
              <ul className="grid gap-1 text-xs md:grid-cols-2">
                {readiness.issues.slice(0, 6).map((issue) => (
                  <li key={issue.code} className="rounded-md bg-white/60 px-2 py-1">
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </FvCallout>
      </div>

      </div>
      </div>
      <div hidden={faseImpianto!==3}>
      {/* ── Prezzo di vendita e IVA ───────────────────────────────────────────
          Senza listino si preventiva lo stesso: il prezzo a corpo scritto qui è il
          prezzo finale (imponibile), sostituisce la somma delle righe e ignora lo
          sconto. L'IVA la sceglie chi prepara il preventivo, anche con un kit. */}
      <div className="mt-4">
        <FvCard title={tr("Prezzo di vendita e IVA")}>
          <div className="grid gap-4 md:grid-cols-3 md:items-start">
            {data.kit_bundle_id ? (
              <div>
                <Label>{tr("Prezzo del kit (imponibile, IVA esclusa)")}</Label>
                <p className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                  {data.kit_prezzo != null ? formattaEuro(data.kit_prezzo,2) : "—"}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{tr("Arriva dal kit scelto.")}</p>
              </div>
            ) : (
              <div>
                <Label htmlFor="fv-prezzo-manuale">{tr("Prezzo a corpo (imponibile, IVA esclusa)")}</Label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">€</span>
                  <Input
                    id="fv-prezzo-manuale"
                    key={`pvm-${data.prezzo_vendita_manuale ?? "auto"}`}
                    inputMode="decimal"
                    defaultValue={data.prezzo_vendita_manuale != null ? String(data.prezzo_vendita_manuale).replace(".", ",") : ""}
                    disabled={readOnlyMode}
                    onBlur={(e) => {
                      const raw = e.target.value.trim();
                      update("prezzo_vendita_manuale", raw === "" ? null : Math.max(0, parseDecimalIT(raw)));
                    }}
                    placeholder={tr("Calcola dal listino")}
                    className="pl-7"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 max-md:hidden">
                  {tr("Senza listino scrivi qui il prezzo:")} <strong>{tr("è il prezzo di vendita finale")}</strong>{tr(", sostituisce la somma delle righe e ignora lo sconto. Vuoto = somma di componenti, manodopera e servizi.")}
                </p>
              </div>
            )}
            <div>
              <Label htmlFor="fv-iva-aliquota">IVA</Label>
              <Select
                value={String(aliquotaIvaFv(data.iva_aliquota))}
                onValueChange={(v) => update("iva_aliquota", aliquotaIvaFv(v))}
                disabled={readOnlyMode}
              >
                <SelectTrigger id="fv-iva-aliquota" className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALIQUOTE_IVA_FV.map((a) => (
                    <SelectItem key={a.valore} value={String(a.valore)}>
                      {a.etichetta} · {a.nota}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] text-slate-500 max-md:hidden">{tr("Vale per tutto il preventivo: totale, PDF e commessa.")}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs text-slate-600">Totale IVA inclusa · {percentualeIvaFv(data.iva_aliquota)}%</p>
              <p className="text-xl font-bold tabular-nums text-emerald-800">
                {haQualcosaDaSommare ? formattaEuro(prezzoLive.totale, 2) : "Da calcolare"}
              </p>
              {prezzoLive.usaPrezzoManuale && !readOnlyMode && (
                <button type="button" className="text-xs underline" onClick={() => update("prezzo_vendita_manuale", null)}>
                  {tr("Torna al prezzo calcolato dal listino")}
                </button>
              )}
            </div>
          </div>
          {haQualcosaDaSommare && (
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t pt-3 text-xs tabular-nums">
              <span>Imponibile <b>{formattaEuro(prezzoLive.imponibile, 2)}</b></span>
              <span>IVA <b>{formattaEuro(prezzoLive.ivaImporto, 2)}</b></span>
              {prezzoLive.scontoLimitato && <span className="text-amber-800">Sconto limitato a {formattaEuro(prezzoLive.scontoApplicato, 2)}</span>}
              {puoVedereImpresa && (prezzoLive.costiIncompleti ?
                <span className="text-amber-800">Costi incompleti · margine non disponibile</span> :
                <span>Costo netto <b>{formattaEuro(prezzoLive.costoNetto, 2)}</b></span>)}
              {puoVedereImpresa && prezzoLive.usaPrezzoManuale && prezzoLive.margineEur != null && (
                <strong className={prezzoLive.margineEur < 0 ? "text-rose-700" : "text-emerald-800"}>
                  Margine {formattaEuro(prezzoLive.margineEur, 2)} · {prezzoLive.marginePct?.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%
                </strong>
              )}
              {puoVedereImpresa && !prezzoLive.costiIncompleti && !data.kit_bundle_id && (
                <div className="flex w-full flex-wrap items-center gap-2 pt-1">
                  <label>Simula margine %
                    <input className="ml-2 w-16 rounded border p-1" inputMode="decimal" placeholder="30"
                      value={obiettivoMargine} onChange={e => setObiettivoMargine(e.target.value.trim())} />
                  </label>
                  <output>{nettoObiettivo != null
                    ? "Imponibile dopo lo sconto da raggiungere " + formattaEuro(nettoObiettivo, 2)
                    : obiettivoMargine ? "Inserisci una percentuale da 0 a 99,99" : "La simulazione lascia invariata l’offerta"}</output>
                </div>
              )}
            </div>
          )}
        </FvCard>
      </div>

      {/* ── Sconto commerciale (Fase 5): scontistica + autorizzazione ──────────
          Non si mostra con un prezzo di vendita libero a corpo: quello è già il
          prezzo finale e bypassa lo sconto. */}
      {!prezzoLive.usaPrezzoManuale && (
        <div className="mt-4">
          <FvScontoCard
            prezzoLive={prezzoLive}
            data={data}
            update={update}
            readOnlyMode={readOnlyMode}
            scenario={scenario}
            calcolando={calcolando}
            onRicalcola={onRicalcola}
          />
        </div>
      )}

      </div>
      <div className="mt-4 flex justify-between border-t pt-3">
        <Button type="button" variant="ghost" disabled={!faseImpianto} onClick={()=>cambiaFase(faseImpianto-1)}>Precedente</Button>
        {faseImpianto<3&&<Button type="button" onClick={()=>cambiaFase(faseImpianto+1)}>Continua · {passi[faseImpianto+1]}</Button>}
      </div>
    </>
  );
}

// ============================================================================
// STEP 6 — ANTEPRIMA FINANZIARIA
// ============================================================================
/**
 * Indicator step-by-step durante calcolo finanziario.
 * Cicla 4 fasi ogni ~700ms per dare percezione di progresso (anche se il
 * calcolo è server-side e dura sempre lo stesso tempo).
 */
function FvCalcoloProgress() {
  const tr = useT();
  const fasi = [
    "Energy flows: produzione, autoconsumo, ceduto rete…",
    "NPV 25 anni + IRR + payback…",
    "Sensitivity ±15% prezzo energia…",
    "What-if: auto elettrica + pompa di calore…",
  ];
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setIdx((i) => (i + 1) % fasi.length), 700);
    return () => clearInterval(t);
  }, [fasi.length]);
  return (
    <p className="text-sm text-slate-500 max-w-md mx-auto min-h-[1.5em] transition-opacity">
      {tr(fasi[idx])}
    </p>
  );
}

/**
 * Sprint 4: Payment toggle (3 modalità). Replica del mockup HTML p.6 — invece
 * di mostrare solo "Cofidis 84m" hardcoded ora il cliente vede 3 opzioni
 * cliccabili (cash/rate/zero) e i KPI sotto si aggiornano live.
 */
function FvPaymentToggle({
  modalita,
  durata,
  topConsigliata,
  noleggioEnabled = true,
  ivaPerc = 10,
  onChange,
}: {
  modalita: "cash" | "rate" | "zero" | "noleggio";
  durata: number;
  topConsigliata: (FvTabellaFinanziamento & { rata: FvRigaFinanziamento }) | null;
  noleggioEnabled?: boolean;
  ivaPerc?: number;
  onChange: (m: "cash" | "rate" | "zero" | "noleggio") => void;
}) {
  const t = useT();
  const baseOpts: Array<{
    key: "cash" | "rate" | "zero" | "noleggio";
    icon: string;
    label: string;
    sub: string;
  }> = [
    { key: "cash", icon: "⚡", label: t("Pagamento immediato"), sub: t("Cash · IVA {ivaPerc}%", { ivaPerc: String(ivaPerc ?? "") }) },
    {
      key: "rate",
      icon: "€",
      label: t("Rateale finanziato"),
      sub: topConsigliata
        ? `${topConsigliata.finanziaria_nome ?? "Top"} · ${durata} mesi · TAEG ${topConsigliata.rata.taeg.toFixed(2)}%`
        : t("{durata} mesi · finanziaria consigliata", { durata: String(durata ?? "") }),
    },
    { key: "zero", icon: "0", label: t("Tasso zero"), sub: t("{durata} rate · 0% interessi", { durata: String(durata ?? "") }) },
    { key: "noleggio", icon: "B2B", label: t("Noleggio azienda"), sub: t("Zero anticipo · canone operativo") },
  ];
  const opts = noleggioEnabled
    ? baseOpts
    : baseOpts.filter((option) => option.key !== "noleggio");
  return (
    // Telefono: le quattro modalità 2×2, piccole.
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-1.5 mb-4 max-sm:gap-1.5">
      {opts.map((o) => {
        const active = o.key === modalita;
        return (
          <button
            key={o.key}
            type="button"
            onClick={() => onChange(o.key)}
            className={`p-3 rounded-lg flex flex-col items-center gap-1 text-center transition-all max-sm:gap-0.5 max-sm:p-2 ${
              active
                ? "bg-white shadow-md text-slate-900 border-2 border-orange-500"
                : "bg-transparent text-slate-500 hover:bg-white/50 border-2 border-transparent"
            }`}
          >
            <span className="text-xl max-sm:text-base">{o.icon}</span>
            <span className="text-sm font-semibold max-sm:text-[13px]">{o.label}</span>
            <span className={`text-[11px] ${active ? "text-orange-700" : "text-slate-400"}`}>
              {o.sub}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ModalitaPagamentoCard — schema di pagamento diretto (acconto / SAL / saldo),
// come negli altri preventivi. Le % delle tranche sommano a 100; gli importi €
// si ricalcolano sul prezzo di vendita IVA inclusa (l'ultima tranche assorbe
// l'arrotondamento per far quadrare il totale). Si affianca al finanziamento.
// ─────────────────────────────────────────────────────────────────────────────
function ModalitaPagamentoCard({
  data,
  update,
  investimento,
  modalita,
  rataPrestito,
  durataMesi,
}: {
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  investimento: number;
  modalita: WizardData["finanziamento_modalita"];
  rataPrestito: number;
  durataMesi: number;
}) {
  const tr = useT();
  const mp =
    data.modalita_pagamento ??
    INITIAL.modalita_pagamento ?? { tranche: [], note: null, anticipo_pct: 0 };

  const cardTitle = (
    <span className="inline-flex items-center gap-2">
      <Wallet className="h-4 w-4 text-orange-500" />
      {tr("Modalità di pagamento")}
    </span>
  );

  // Campo note condiviso da tutte le modalità.
  const noteField = (
    <div className="mt-4">
      <Label className="text-xs text-slate-600">
        {tr("Note / condizioni di pagamento (facoltative)")}
      </Label>
      <textarea
        value={mp.note ?? ""}
        onChange={(e) =>
          update("modalita_pagamento", { ...mp, note: e.target.value || null })
        }
        rows={2}
        placeholder={tr("Es. Acconto tramite bonifico bancario. Saldo a collaudo e allaccio.")}
        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 placeholder:text-slate-400 focus:border-orange-400 focus:outline-none focus:ring-1 focus:ring-orange-400 resize-y"
      />
    </div>
  );

  // ═══ NOLEGGIO operativo: zero anticipo, canone mensile ═══════════════════
  if (modalita === "noleggio") {
    return (
      <FvCard title={cardTitle} action={<FvChip variant="navy">{tr("Noleggio operativo")}</FvChip>} className="mt-4">
        <p className="text-xs text-slate-500 mb-3 max-md:hidden">
          {tr("Nel noleggio operativo il cliente")} <strong>{tr("non versa un anticipo")}</strong>{tr(": paga un canone mensile tutto incluso. Comparirà nel preventivo PDF.")}
        </p>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center gap-x-10 gap-y-2">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Anticipo")}</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">€ 0</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Canone mensile")}</div>
            <div className="text-lg font-bold text-orange-600 tabular-nums">
              {formatEur(rataPrestito)}<span className="text-sm font-medium text-slate-500">/mese</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Durata")}</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">{tr("{n} mesi", { n: String(durataMesi ?? "") })}</div>
          </div>
        </div>
        {noteField}
      </FvCard>
    );
  }

  // ═══ FINANZIATO (rate / tasso zero): anticipo in contanti + resto a rate ══
  if (modalita === "rate" || modalita === "zero") {
    const anticipoPct = Math.max(0, Math.min(100, Number(mp.anticipo_pct) || 0));
    const anticipoEur = Math.round((investimento * anticipoPct) / 100);
    const finanziatoEur = Math.max(0, investimento - anticipoEur);
    // Rata sul capitale residuo: lineare nel capitale (esatto per ammortamento
    // alla francese a parità di TAN/durata e per il tasso zero).
    const rataScalata =
      investimento > 0 ? Math.round(rataPrestito * (finanziatoEur / investimento)) : 0;
    const setAnticipo = (v: number) =>
      update("modalita_pagamento", {
        ...mp,
        anticipo_pct: Math.max(0, Math.min(100, Math.round(v))),
      });
    return (
      <FvCard
        title={cardTitle}
        action={
          <FvChip variant={modalita === "zero" ? "purple" : "green"}>
            {modalita === "zero" ? tr("Tasso zero") : tr("Finanziato a rate")}
          </FvChip>
        }
        className="mt-4"
      >
        <p className="text-xs text-slate-500 mb-3 max-md:hidden">
          {tr("Con il finanziamento il cliente versa un")} <strong>{tr("anticipo in contanti")}</strong>{" "}
          {tr("alla firma e rateizza il resto. Imposta l'anticipo: la rata si ricalcola sul capitale residuo. Comparirà nel preventivo PDF.")}
        </p>

        {/* Anticipo: preset rapidi + input % */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-xs font-medium text-slate-600 mr-1">{tr("Anticipo alla firma:")}</span>
          {[0, 10, 20, 30].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setAnticipo(p)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                anticipoPct === p
                  ? "border-orange-500 bg-orange-50 text-orange-700"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
              }`}
            >
              {p}%
            </button>
          ))}
          <div className="relative w-20">
            <Input
              type="number"
              min={0}
              max={100}
              value={anticipoPct}
              onChange={(e) => setAnticipo(Number(e.target.value) || 0)}
              className="h-8 text-sm pr-6 text-right tabular-nums"
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
          </div>
        </div>

        {/* Riepilogo: anticipo + finanziato + rata */}
        <div className="grid sm:grid-cols-3 gap-2">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Anticipo alla firma")}</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">{formatEur(anticipoEur)}</div>
            <div className="text-[11px] text-slate-400">{tr("{n}% del totale", { n: String(anticipoPct ?? "") })}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Importo finanziato")}</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">{formatEur(finanziatoEur)}</div>
            <div className="text-[11px] text-slate-400">{tr("resto rateizzato")}</div>
          </div>
          <div className="rounded-xl border-2 border-orange-200 bg-orange-50 p-3">
            <div className="text-[11px] uppercase tracking-wide text-orange-600">{tr("Rata mensile")}</div>
            <div className="text-lg font-bold text-orange-700 tabular-nums">
              {formatEur(rataScalata)}<span className="text-xs font-medium">/mese</span>
            </div>
            <div className="text-[11px] text-orange-600/80">
              {durataMesi} {tr("rate")}{anticipoPct > 0 ? tr(" · senza anticipo {rataPrestito}", { rataPrestito: formatEur(rataPrestito) }) : ""}
            </div>
          </div>
        </div>

        <div className="mt-2 text-right text-sm font-bold text-slate-700 tabular-nums">{tr("Totale chiavi in mano · {investimento}", { investimento: formatEur(investimento) })}</div>

        {noteField}
      </FvCard>
    );
  }

  // ═══ CASH (pagamento immediato): acconto / SAL / saldo ════════════════════
  const tranche = mp.tranche;
  const sommaPct = tranche.reduce((s, t) => s + (Number(t.pct) || 0), 0);
  const sumOk = Math.abs(sommaPct - 100) < 0.01;

  // Importi € per tranche: arrotonda al singolo €; se le % quadrano, l'ultima
  // tranche assorbe la differenza così la somma è esattamente l'investimento.
  const importi: number[] = (() => {
    if (investimento <= 0) return tranche.map(() => 0);
    const arr = tranche.map((t) =>
      Math.round((investimento * (Number(t.pct) || 0)) / 100),
    );
    if (sumOk && arr.length > 0) {
      arr[arr.length - 1] += investimento - arr.reduce((s, v) => s + v, 0);
    }
    return arr;
  })();

  const setTranche = (next: Array<{ label: string; pct: number }>) =>
    update("modalita_pagamento", { ...mp, tranche: next });
  const updateRow = (i: number, patch: Partial<{ label: string; pct: number }>) =>
    setTranche(tranche.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  const removeRow = (i: number) =>
    setTranche(tranche.filter((_, idx) => idx !== i));
  const addRow = () =>
    setTranche([...tranche, { label: "Nuova tranche", pct: 0 }]);

  const activePreset = PAGAMENTO_PRESETS.find(
    (p) => JSON.stringify(p.tranche) === JSON.stringify(tranche),
  )?.id;

  return (
    <FvCard
      title={
        <span className="inline-flex items-center gap-2">
          <Wallet className="h-4 w-4 text-orange-500" />
          {tr("Modalità di pagamento")}
        </span>
      }
      action={
        <FvChip variant={sumOk ? "green" : "yellow"}>
          {sumOk ? tr("✓ Totale 100%") : tr("⚠ Totale {n}%", { n: sommaPct.toFixed(0) })}
        </FvChip>
      }
      className="mt-4"
    >
      <p className="text-xs text-slate-500 mb-3 max-md:hidden">
        {tr("Pagamento immediato: come il cliente salda l'importo in contanti (acconto, stati di avanzamento, saldo). Comparirà nel preventivo PDF. Per rateizzare scegli \"Rateale finanziato\" qui sopra.")}
      </p>

      {/* Preset rapidi */}
      <div className="flex flex-wrap gap-2 mb-4">
        {PAGAMENTO_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setTranche(p.tranche.map((t) => ({ ...t })))}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
              activePreset === p.id
                ? "border-orange-500 bg-orange-50 text-orange-700"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Righe tranche */}
      <div className="space-y-2">
        {tranche.map((t, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              value={t.label}
              onChange={(e) => updateRow(i, { label: e.target.value })}
              placeholder={tr("Es. Acconto alla firma")}
              className="flex-1 h-9 text-sm"
            />
            <div className="relative w-20 shrink-0">
              <Input
                type="number"
                min={0}
                max={100}
                value={Number.isFinite(t.pct) ? t.pct : 0}
                onChange={(e) =>
                  updateRow(i, {
                    pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  })
                }
                className="h-9 text-sm pr-6 text-right tabular-nums"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                %
              </span>
            </div>
            <div className="w-28 shrink-0 text-right text-sm font-semibold text-slate-800 tabular-nums">
              {formatEur(importi[i] ?? 0)}
            </div>
            <button
              type="button"
              onClick={() => removeRow(i)}
              disabled={tranche.length <= 1}
              aria-label={tr("Rimuovi tranche")}
              className="shrink-0 p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Aggiungi + totale */}
      <div className="flex items-center justify-between mt-3">
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-dashed border-slate-300 text-slate-600 hover:border-orange-400 hover:text-orange-600"
        >
          <Plus className="h-3.5 w-3.5" />
          {tr("Aggiungi tranche")}
        </button>
        <div
          className={`text-sm font-bold tabular-nums ${
            sumOk ? "text-emerald-600" : "text-amber-600"
          }`}
        >{tr("Totale {sommaPct}% · {investimento}", { sommaPct: sommaPct.toFixed(0), investimento: formatEur(investimento) })}</div>
      </div>

      {!sumOk && (
        <p className="text-[11px] text-amber-600 mt-1.5">
          {tr("La somma delle percentuali deve essere 100% perché gli importi quadrino col totale.")}
        </p>
      )}

      {noteField}
    </FvCard>
  );
}

export function Step6Finanziario(props:Parameters<typeof Step6FinanziarioPrivato>[0]&{imponibileCorrente?:number|null;readOnlyMode?:boolean}){
 if(props.data.cliente_tipo==="azienda")return <FvEconomiaAzienda data={props.data} update={props.update} imponibile={props.imponibileCorrente??null} produzioneAnnua={props.scenario?.produzione_annua_kwh!=null?Number(props.scenario.produzione_annua_kwh):undefined} readOnly={props.readOnlyMode}/>;
 return <Step6FinanziarioPrivato {...props} data={props.data.finanziamento_modalita==="leasing"?{...props.data,finanziamento_modalita:"cash"}:props.data}/>;
}
function Step6FinanziarioPrivato({
  data,
  update,
  scenario,
  calcolando,
  error,
  tabelleFinanziamento,
  topFinanziamenti,
  fvTemplate,
  onRicalcola,
}: {
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  scenario: Record<string, unknown> | null;
  calcolando: boolean;
  error: string | null;
  tabelleFinanziamento: FvTabellaFinanziamento[];
  topFinanziamenti: Array<FvTabellaFinanziamento & { rata: FvRigaFinanziamento }>;
  fvTemplate: Record<string, unknown> | null | undefined;
  onRicalcola: () => void;
}) {
  const tr = useT();
  // Confronto varianti (gap vs Reonic/Autarc): profili autoconsumo per stimare
  // il delta delle varianti con/senza accumulo. Hook prima di ogni early-return.
  const { data: profiliAutoconsumo } = useProfiliAutoconsumo();

  if (calcolando) {
    return (
      <FvCard>
        <div className="py-12 text-center space-y-3">
          <Loader2 className="h-12 w-12 mx-auto animate-spin text-orange-500" />
          <p className="font-semibold text-slate-900">{tr("Sto calcolando il tuo scenario finanziario…")}</p>
          {/* Fix #18 Sprint 3: progress indicator step-by-step (cycling) */}
          <FvCalcoloProgress />
          <p className="text-xs text-slate-400 max-w-md mx-auto mt-3">
            {tr("Tipicamente 2-5 secondi. Se richiede più di 30 secondi prova \"Ricalcola\".")}
          </p>
        </div>
      </FvCard>
    );
  }

  if (error || !scenario) {
    return (
      <FvCard title={tr("Calcolo finanziario")}>
        <FvCallout variant="error" title={error ? tr("Calcolo non riuscito") : tr("Nessun calcolo eseguito")}>
          {error ?? tr("Premi ricalcola per generare lo scenario finanziario completo (NPV, IRR, sensitivity, what-if).")}
        </FvCallout>
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={onRicalcola}
            className="px-5 py-2.5 text-sm font-bold rounded-lg text-white bg-gradient-to-br from-orange-500 to-eic-amber shadow-md hover:shadow-lg transition-all inline-flex items-center gap-2"
          >
            <RefreshCw className="h-4 w-4" />
            {error ? tr("Riprova calcolo") : tr("Calcola scenario")}
          </button>
        </div>
      </FvCard>
    );
  }

  const sens_minus15 = scenario.sensitivity_minus15 as { payback_anni: number | null; npv: number };
  const sens_plus15 = scenario.sensitivity_plus15 as { payback_anni: number | null; npv: number };
  const auto_ev = scenario.scenario_auto_elettrica as {
    payback_anni: number | null;
    npv: number;
    autoconsumo: number;
  };
  const pdc = scenario.scenario_pompa_calore as { payback_anni: number | null; npv: number };
  const incentivi =
    (scenario.incentivi as Array<{
      codice: string;
      nome: string;
      importo_eur: number | null;
    }>) ?? [];
  const costi = scenario.costi as {
    costo_totale_netto?: number;
    prezzo_pieno_netto?: number;
    sconto_eur_applicato?: number;
    sconto_limitato?: boolean;
    prezzo_vendita_netto?: number;
    prezzo_vendita_iva_inclusa: number;
    margine_eur?: number;
    margine_pct?: number;
    costi_incompleti?: boolean;
  };

  const investimento = costi?.prezzo_vendita_iva_inclusa ?? 0;

  const risparmioAnno1 =
    (scenario.risparmio_bolletta_eur as number) + (scenario.ricavi_rid_eur as number);
  const risparmio25Anni = scenario.risparmio_totale_25_anni as number;
  const cassaAnni =
    (scenario.cassa_anno_per_anno as Array<{ anno: number; cumulato: number }>) ?? [];
  // Quello che resta in tasca dopo 25 anni, tolta la spesa: è la cassa a fine vita (la cifra
  // «+25.400 nelle tue tasche» del PDF). Il totale dei risparmi (`risparmio25Anni`) NON toglie
  // l'investimento: chiamarlo «guadagno netto» lo gonfiava di tutto il prezzo dell'impianto.
  const guadagnoNetto25Anni = cassaAnni.length > 0
    ? cassaAnni[cassaAnni.length - 1].cumulato
    : risparmio25Anni - ((scenario.costi as { prezzo_vendita_iva_inclusa?: number } | undefined)?.prezzo_vendita_iva_inclusa ?? 0);
  const detrazione10anni = ((scenario.detrazione_anno_eur as number) ?? 0) * 10;
  const costoNettoReale = investimento - detrazione10anni;
  const risparmioMensile = Math.round(risparmioAnno1 / 12);
  const noleggioScenario = calcolaFvNoleggioOperativo({
    archetipo: data.archetipo,
    investimentoNetto:
      costi?.prezzo_vendita_netto ??
      (costi?.prezzo_vendita_iva_inclusa ? Math.round(costi.prezzo_vendita_iva_inclusa / (1 + aliquotaIvaFv(data.iva_aliquota))) : 0),
    risparmioAnno1,
    durataMesi: data.durata_mesi_scelta ?? Number(fvTemplate?.noleggio_durata_default_mesi ?? 84),
    manutenzioneAnnua: Number(fvTemplate?.manutenzione_annua_eur ?? 0),
    aliquotaRisparmioFiscale: Number(fvTemplate?.noleggio_aliquota_fiscale_pct ?? 0.24),
    fattoreCanone:
      fvTemplate?.noleggio_fattore_default == null
        ? null
        : Number(fvTemplate.noleggio_fattore_default),
  });

  // Sprint 4: calcolo rata REALE basato sul finanziamento scelto dall'utente.
  // - cash: nessuna rata (pagamento immediato)
  // - rate: lookup tabella finanziamento scelta (o suggerita top 1)
  // - zero: investimento diviso durata (TAEG 0)
  const tabellaScelta = data.tabella_finanziamento_id
    ? tabelleFinanziamento.find((t) => t.id === data.tabella_finanziamento_id) ?? null
    : null;
  const topAuto = topFinanziamenti[0] ?? null;
  let rataMensilePrestito: number;
  let rataInfoLabel: string;
  // taegInfoPct riservato per uso futuro (validazione antiusura UI)
  let _taegInfoPct: number | null = null;
  let durataInfoMesi = 0;
  if (data.finanziamento_modalita === "cash") {
    rataMensilePrestito = 0;
    rataInfoLabel = tr("Pagamento immediato");
  } else if (data.finanziamento_modalita === "zero") {
    const dur = data.durata_mesi_scelta ?? 60;
    rataMensilePrestito = Math.round((investimento / dur) * 100) / 100; // al centesimo, come si salva
    durataInfoMesi = dur;
    _taegInfoPct = 0;
    rataInfoLabel = tr("Tasso 0% · {n} mesi", { n: dur });
  } else if (data.finanziamento_modalita === "noleggio") {
    rataMensilePrestito = noleggioScenario.canone_mensile;
    durataInfoMesi = noleggioScenario.durata_mesi;
    _taegInfoPct = 0;
    rataInfoLabel = noleggioScenario.eligible
      ? tr("Noleggio operativo · {n} mesi · manutenzione inclusa", { n: noleggioScenario.durata_mesi })
      : tr("Disponibile per aziende, condomini e CER");
  } else {
    // rate
    const dur = data.durata_mesi_scelta ?? 84;
    durataInfoMesi = dur;
    if (tabellaScelta) {
      // Cerco la rata della tabella selezionata via topFinanziamenti (best-fit)
      const tabRata = topFinanziamenti.find((t) => t.id === tabellaScelta.id)?.rata;
      if (tabRata) {
        rataMensilePrestito = tabRata.importo_rata;
        _taegInfoPct = tabRata.taeg;
        rataInfoLabel = tr("{finanziaria} · {n} mesi · TAEG {taeg}%", { finanziaria: tabellaScelta.finanziaria_nome ?? "", n: dur, taeg: tabRata.taeg.toFixed(2) });
      } else {
        rataMensilePrestito = Math.round((investimento * 1.2) / dur);
        rataInfoLabel = tr("{finanziaria} · {n} mesi (stima)", { finanziaria: tabellaScelta.finanziaria_nome ?? "", n: dur });
      }
    } else if (topAuto) {
      rataMensilePrestito = topAuto.rata.importo_rata;
      _taegInfoPct = topAuto.rata.taeg;
      rataInfoLabel = tr("{finanziaria} · {n} mesi · TAEG {taeg}% (top consigliata)", { finanziaria: topAuto.finanziaria_nome ?? "", n: dur, taeg: topAuto.rata.taeg.toFixed(2) });
    } else {
      rataMensilePrestito = Math.round((investimento * 1.2) / dur);
      rataInfoLabel = tr("{n} mesi · stima generica", { n: dur });
    }
  }
  // Con un anticipo in contanti alla firma (riquadro «Modalità di pagamento») si finanzia solo il
  // resto, e la rata è quella della tabella scalata sul capitale residuo: la stessa del riquadro
  // e del PDF. Prima la rata grande e il «costo netto reale» restavano quelli senza anticipo.
  const finanzia = data.finanziamento_modalita === "rate" || data.finanziamento_modalita === "zero";
  const anticipoPct = finanzia
    ? Math.max(0, Math.min(100, Number(data.modalita_pagamento?.anticipo_pct) || 0))
    : 0;
  const finanziatoEur = Math.max(0, investimento - Math.round((investimento * anticipoPct) / 100));
  const rataMensile =
    finanzia && investimento > 0
      ? Math.round(rataMensilePrestito * (finanziatoEur / investimento))
      : rataMensilePrestito;
  const costoNettoMensile =
    data.finanziamento_modalita === "noleggio"
      ? noleggioScenario.costo_effettivo_mensile
      : Math.max(0, rataMensile - risparmioMensile);
  const templateMarginTarget = Number(fvTemplate?.margine_target_pct ?? 0.35);
  const templateCplMax = Number(fvTemplate?.cpl_max_sostenibile ?? 120);
  const economicsGuard = calcolaFvEconomicsGuard({
    prezzo_vendita_netto: costi?.prezzo_vendita_netto ?? null,
    costo_totale_netto: costi?.costo_totale_netto ?? null,
    margine_eur: costi?.margine_eur ?? null,
    margine_pct: costi?.margine_pct ?? null,
    costi_incompleti: costi?.costi_incompleti ?? false,
    margine_target_pct: Number.isFinite(templateMarginTarget) ? templateMarginTarget : 0.35,
    cpl_max_sostenibile: Number.isFinite(templateCplMax) ? templateCplMax : 120,
    payback_anni: (scenario.payback_anni as number | null) ?? null,
    rata_mensile_eur: rataMensile,
    risparmio_mensile_eur:
      data.finanziamento_modalita === "noleggio"
        ? risparmioMensile + noleggioScenario.beneficio_fiscale_mensile
        : risparmioMensile,
  });
  const economicsVariant =
    economicsGuard.status === "blocked"
      ? "error"
      : economicsGuard.status === "review"
        ? "warn"
        : "success";
  const economicsTitle =
    economicsGuard.status === "blocked"
      ? tr("Offerta non scalabile ancora")
      : economicsGuard.status === "review"
        ? tr("Economia da rivedere")
        : tr("Economia pronta per vendita e campagne");

  // ─── Confronto varianti (stima indicativa client-side) ────────────────────
  const profiloRow =
    (profiliAutoconsumo ?? []).find((p) => p.codice === data.profilo_consumo) ?? null;
  const produzioneAnnua = (scenario.produzione_annua_kwh as number) ?? 0;
  const ctxVarianti: ContestoVariantiVicine | null =
    data.potenza_kwp > 0 && investimento > 0 && produzioneAnnua > 0
      ? {
          bilancio_orario: data.analisi_consumi?{profilo:data.analisi_consumi.profilo,capacitaAccumulo:data.con_accumulo?data.capacita_accumulo_kwh:0,pesiProduzioneMensili:resaMappaFv(data.layout_overlay)?.pesiMensili}:undefined,
          potenza_kwp: data.potenza_kwp,
          investimento_eur: investimento,
          produzione_anno_1_kwh: produzioneAnnua,
          autoconsumo_pct: (scenario.autoconsumo_pct as number) ?? 0,
          consumo_annuo_kwh: data.consumo_annuo_kwh ?? 0,
          // Il prezzo del kWh del cliente (quello del calcolo, se il server lo dice; altrimenti
          // quello della Fase 3): prima, senza questo campo, valeva 0,32 per tutti e il rientro
          // della «configurazione scelta» qui sotto non tornava con quello della scheda.
          costo_kwh_attuale: (scenario.costo_kwh_attuale as number | undefined) ?? data.costo_kwh_attuale ?? 0.32,
          prezzo_rid_kwh: (scenario.prezzo_rid_eur_kwh as number | undefined) ?? 0.1,
          detrazione_annua_eur: (scenario.detrazione_anno_eur as number) ?? 0,
          con_accumulo: data.con_accumulo,
          capacita_accumulo_kwh: data.capacita_accumulo_kwh,
          costo_kwp_base: Number(fvTemplate?.costo_kwp_base ?? 0),
          costo_accumulo_kwh: Number(fvTemplate?.costo_accumulo_kwh ?? 0),
          profilo: profiloRow
            ? {
                autoconsumo_no_accumulo: profiloRow.autoconsumo_no_accumulo,
                autoconsumo_accumulo_5kwh: profiloRow.autoconsumo_accumulo_5kwh,
                autoconsumo_accumulo_10kwh: profiloRow.autoconsumo_accumulo_10kwh,
                autoconsumo_accumulo_15kwh: profiloRow.autoconsumo_accumulo_15kwh,
              }
            : null,
        }
      : null;
  const baseSimulatore = ctxVarianti ? inputBaseDaContesto(ctxVarianti) : null;

  return (
    <>
      <FvPanelTitle
        step={5}
        totalSteps={TABS.length}
        title={tr("Anteprima finanziaria per il cliente")}
        subtitle={
          <>
            {tr("Quello che vedrà il cliente nel preventivo PDF. Cambia modalità di pagamento per simulare gli scenari finanziari.")}
          </>
        }
      />

      {/* Sprint 4: Payment toggle modalità pagamento (cash / rate / zero) */}
      <FvPaymentToggle
        modalita={data.finanziamento_modalita==="leasing"?"cash":data.finanziamento_modalita}
        durata={data.durata_mesi_scelta ?? 84}
        topConsigliata={(tabellaScelta && topFinanziamenti.find((t) => t.id === tabellaScelta.id)) || topAuto}
        noleggioEnabled={fvTemplate?.noleggio_operativo_attivo !== false}
        ivaPerc={percentualeIvaFv(data.iva_aliquota)}
        onChange={(modalita) => update("finanziamento_modalita", modalita)}
      />

      {/* Sprint 4: Modalità rateale dettagli + confronto top 3 finanziarie */}
      {data.finanziamento_modalita === "rate" && (
        <FvCard
          title={tr("Modalità rateale — dettagli e confronto")}
          action={
            tabelleFinanziamento.length > 0 ? (
              <FvChip variant="green">{tr("✓ Configurato in Impostazioni Azienda")}</FvChip>
            ) : (
              <FvChip variant="yellow">{tr("⚠ Nessuna tabella attiva")}</FvChip>
            )
          }
          className="mt-4"
        >
          {tabelleFinanziamento.length === 0 ? (
            <FvCallout variant="warn">
              <strong>{tr("Nessuna tabella finanziamento attiva")}</strong> {tr("per l'importo")}{" "}
              {formatEur(investimento)}{tr(". L'amministratore può caricare nuove tabelle in")}{" "}
              <em>{tr("Impostazioni → Finanziamenti")}</em>.
            </FvCallout>
          ) : (
            <>
              {/* Dropdown durata + finanziaria scelta */}
              <div className="grid sm:grid-cols-2 gap-3 mb-4">
                <div>
                  <Label>{tr("Durata finanziamento")}</Label>
                  <Select
                    value={String(data.durata_mesi_scelta ?? 84)}
                    onValueChange={(v) => update("durata_mesi_scelta", Number(v))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {/* Durate disponibili da unione di tutte le tabelle */}
                      {Array.from(
                        new Set(
                          tabelleFinanziamento.flatMap((t) => t.durate_disponibili),
                        ),
                      )
                        .sort((a, b) => a - b)
                        .map((d) => (
                          <SelectItem key={d} value={String(d)}>{tr("{d} mesi ({valore} anni)", { d: String(d ?? ""), valore: (d / 12).toFixed(0) })}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{tr("Finanziaria scelta")}</Label>
                  <Select
                    value={data.tabella_finanziamento_id ?? "__top__"}
                    onValueChange={(v) =>
                      update("tabella_finanziamento_id", v === "__top__" ? null : v)
                    }
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__top__">
                        {tr("★ Top consigliata (best TAEG)")}
                      </SelectItem>
                      {tabelleFinanziamento.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.finanziaria_nome ?? "—"} · {t.nome_prodotto}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Confronto top 3 con badge "consigliata" */}
              {topFinanziamenti.length > 0 && (
                <div className="space-y-2 mb-3">
                  <div className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                    {tr("Confronto top")} {topFinanziamenti.length} {tr("per importo")} {formatEur(investimento)} ×{" "}
                    {data.durata_mesi_scelta ?? 84} {tr("mesi")}
                  </div>
                  {topFinanziamenti.map((t, i) => {
                    const isSelected =
                      (!data.tabella_finanziamento_id && i === 0) ||
                      data.tabella_finanziamento_id === t.id;
                    return (
                      <div
                        key={t.id}
                        className={`rounded-xl p-3 border-2 transition-all relative ${
                          isSelected
                            ? "border-orange-500 bg-orange-50"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        {i === 0 && (
                          <span className="absolute -top-2 right-3 bg-orange-500 text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                            {tr("★ Consigliata")}
                          </span>
                        )}
                        <div className="flex justify-between items-center">
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 text-sm">
                              {t.finanziaria_nome ?? "—"} · {t.nome_prodotto}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {t.rata.durata_mesi} {tr("mesi · TAEG")}{" "}
                              <strong>{t.rata.taeg.toFixed(2)}%</strong> {tr("· TAN")}{" "}
                              {t.rata.tan.toFixed(2)}%
                              {t.rata.spese_istruttoria
                                ? tr(" · spese istruttoria {spese_istruttoria}", { spese_istruttoria: formatEur(t.rata.spese_istruttoria) })
                                : ""}
                            </div>
                          </div>
                          <div className="text-right shrink-0 ml-3">
                            <div className="text-2xl font-extrabold text-orange-600 tabular-nums">
                              {formatEur(t.rata.importo_rata)}
                            </div>
                            <div className="text-[11px] text-slate-500">/mese</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Riepilogo costo del credito */}
              {(() => {
                const ratiData = topFinanziamenti.find(
                  (t) => t.id === (data.tabella_finanziamento_id ?? topFinanziamenti[0]?.id),
                );
                if (!ratiData) return null;
                const r = ratiData.rata;
                return (
                  <div className="border-t border-slate-200 pt-3 mt-2 overflow-x-auto">
                    <table className="w-full text-sm">
                      <tbody>
                        <tr>
                          <td className="text-slate-600 py-1">{tr("Importo finanziato")}</td>
                          <td className="text-right font-semibold tabular-nums">
                            {formatEur(r.importo_erogato)}
                          </td>
                        </tr>
                        <tr>
                          <td className="text-slate-600 py-1">{tr("Numero rate")}</td>
                          <td className="text-right font-semibold tabular-nums">{tr("{numero_rate} mensili", { numero_rate: String(r.numero_rate ?? "") })}</td>
                        </tr>
                        <tr>
                          <td className="text-slate-600 py-1">{tr("Importo rata")}</td>
                          <td className="text-right font-bold text-orange-600 tabular-nums">
                            {formatEur(r.importo_rata)}/mese
                          </td>
                        </tr>
                        <tr>
                          <td className="text-slate-600 py-1">{tr("Totale dovuto")}</td>
                          <td className="text-right font-semibold tabular-nums">
                            {formatEur(r.importo_totale_dovuto)}
                          </td>
                        </tr>
                        <tr>
                          <td className="text-slate-600 py-1">{tr("Costo del credito")}</td>
                          <td className="text-right font-semibold tabular-nums text-slate-700">
                            {formatEur(r.interessi_cliente ?? r.importo_totale_dovuto - r.importo_erogato)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                );
              })()}

              <FvCallout variant="info" >
                {tr("Calcolato dal")} <strong>{tr("modulo Finanziamenti EiC")}</strong> {tr("con tabelle reali. Il TAEG include spese istruttoria. Validato server-side contro le soglie ARERA antiusura.")}
              </FvCallout>
            </>
          )}
        </FvCard>
      )}

      {/* Tasso zero: la durata si sceglie qui, subito sotto la modalità. */}
      {data.finanziamento_modalita === "zero" && (
        <FvCard title={tr("Tasso zero — durata")} className="mt-4">
          <div className="grid sm:grid-cols-2 gap-3 items-end">
            <div>
              <Label>{tr("Numero di rate")}</Label>
              <Select
                value={String(data.durata_mesi_scelta ?? 60)}
                onValueChange={(v) => update("durata_mesi_scelta", Number(v))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[12, 24, 36, 48, 60, 84, 120].map((d) => (
                    <SelectItem key={d} value={String(d)}>{tr("{n} rate", { n: String(d ?? "") })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-slate-500">{tr("La rata, con l'anticipo, è qui sotto in «Modalità di pagamento».")}</p>
          </div>
        </FvCard>
      )}

      {/* MP: schema di pagamento diretto (acconto / SAL / saldo) — come gli altri preventivi */}
      <ModalitaPagamentoCard
        data={data}
        update={update}
        investimento={investimento}
        modalita={data.finanziamento_modalita}
        rataPrestito={rataMensilePrestito}
        durataMesi={durataInfoMesi || (data.durata_mesi_scelta ?? 84)}
      />

      {/* Controllo economico interno: margine, costo del lead, motivi. Solo a chi può vedere costi e margini. */}
      <FvControlloEconomico guard={economicsGuard} variant={economicsVariant} title={economicsTitle} />

      {/* Confronto varianti — affianca configurazioni alternative (gap vs Reonic/Autarc) */}
      {!data.analisi_consumi&&<FvConfrontoVarianti ctx={ctxVarianti} className="mb-4" />}
      {data.analisi_consumi&&<p className="mb-4 text-sm text-slate-600">{tr("Le configurazioni con quantità, spazio e prezzi del listino si confrontano nella fase Impianto.")}</p>}

      {/* Simulatore interattivo — il cliente muove i parametri e vede i numeri live.
          Telefono: da qui in giù è la presentazione al cliente (grafici a 25 anni, scenari,
          «perché adesso»): la trova nel preventivo; restano i numeri e le scelte. */}
      {baseSimulatore && (
        <FvSimulatoreInterattivo
          key={JSON.stringify(baseSimulatore)}
          base={baseSimulatore}
          potenzaKwp={data.potenza_kwp}
          conAccumulo={data.con_accumulo}
          className="mb-4 max-md:hidden"
        />
      )}

      {/* HERO */}
      <div
        className="relative overflow-hidden rounded-2xl p-6 sm:p-8 text-white shadow-xl mb-4 max-md:hidden"
        style={{ background: "linear-gradient(135deg, #1E3A5F 0%, #2C5184 100%)" }}
      >
        <div
          className="absolute -top-1/2 -right-10 w-3/5 h-[200%] rounded-full pointer-events-none"
          style={{
            background: "radial-gradient(circle, rgba(249,115,22,0.18) 0%, transparent 60%)",
          }}
        />
        <div className="absolute right-8 top-8 text-7xl opacity-10 select-none" aria-hidden>
          ☀
        </div>
        <div className="relative">
          <div className="text-xs uppercase tracking-widest font-semibold mb-2 text-orange-200">
            {tr("★ L'INVESTIMENTO")}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold mb-3 max-w-[80%]">
            {tr("Il tuo impianto fotovoltaico in 25 anni")}
          </h2>
          <div className="flex flex-wrap items-baseline gap-6 sm:gap-8 mt-4">
            <span
              className="text-5xl sm:text-6xl md:text-7xl font-extrabold leading-none tracking-tight"
              style={{
                color: "#F97316",
                textShadow: "0 4px 24px rgba(249,115,22,0.4)",
              }}
            >
              {formatEur(guadagnoNetto25Anni)}
            </span>
            <div className="text-sm space-y-1.5 max-w-xs">
              <div>{tr("guadagno netto in 25 anni vs senza FV")}</div>
              <div>
                {tr("Investimento:")}{" "}
                <strong className="text-orange-200">{formatEur(investimento)}</strong>
              </div>
              {detrazione10anni > 0 && <>
                <div>
                  {tr("Detrazione IRPEF:")}{" "}
                  <strong className="text-orange-200">
                    {formatEur(detrazione10anni)}
                  </strong>{" "}
                  {tr("in 10 anni")}
                </div>
                <div>
                  {tr("Costo netto effettivo:")}{" "}
                  <strong className="text-orange-200">{formatEur(costoNettoReale)}</strong>
                </div>
              </>}
            </div>
          </div>
        </div>
      </div>

      {/* 4 KPI HERO */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <FvKpi label={tr("Investimento")} value={formatEur(investimento)} />
        <FvKpi label={tr("Risparmio anno 1")} value={formatEur(risparmioAnno1)} variant="green" />
        <FvKpi
          label={tr("Payback")}
          value={(scenario.payback_anni as number | null) ?? "—"}
          unit="anni"
          variant="orange"
        />
        <FvKpi label={tr("Risparmio 25 anni")} value={formatEur(risparmio25Anni)} variant="green" />
      </div>

      {/* 3 NUM CARDS — Rata vs Risparmio vs Costo netto reale (Sprint 4: rata REALE) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="rounded-2xl border-2 border-blue-200 bg-gradient-to-br from-blue-50 to-blue-100 p-5 text-center transition-all hover:-translate-y-0.5 hover:shadow-lg">
          <div className="text-xs uppercase tracking-wider font-semibold text-blue-900 mb-1.5">
            {data.finanziamento_modalita === "cash"
              ? tr("Pagamento cash")
              : data.finanziamento_modalita === "zero"
                ? tr("Rata mensile (tasso 0%)")
                : data.finanziamento_modalita === "noleggio"
                  ? tr("Canone operativo")
                  : tr("Rata mensile finanziata")}
          </div>
          <div className="text-3xl font-extrabold text-blue-900 tabular-nums">
            {formatEur(rataMensile)}
          </div>
          <div className="text-xs text-blue-700 mt-1 truncate" title={rataInfoLabel}>
            {rataInfoLabel || `×${durataInfoMesi || 84} mesi`}
          </div>
        </div>
        <div className="rounded-2xl border-2 border-emerald-200 bg-gradient-to-br from-emerald-50 to-emerald-100 p-5 text-center transition-all hover:-translate-y-0.5 hover:shadow-lg">
          <div className="text-xs uppercase tracking-wider font-semibold text-emerald-900 mb-1.5">
            {tr("Risparmio bolletta")}
          </div>
          <div className="text-3xl font-extrabold text-emerald-700 tabular-nums">
            {formatEur(risparmioMensile)}
          </div>
          <div className="text-xs text-emerald-700 mt-1">{tr("ogni mese, primo anno")}</div>
        </div>
        <div className="rounded-2xl border-2 border-orange-300 bg-gradient-to-br from-orange-50 to-orange-200 p-5 text-center relative transition-all hover:-translate-y-0.5 hover:shadow-lg">
          {/* Sul bordo in alto, al centro: nelle carte strette (con la colonna dell'anteprima) in un angolo copriva il titolo. */}
          <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-orange-200 bg-white px-2 py-0.5 text-[9px] font-bold tracking-wider text-orange-700 shadow-sm">
            {tr("★ COSTO REALE")}
          </div>
          <div className="text-xs uppercase tracking-wider font-semibold text-orange-900 mb-1.5">
            {tr("Costo netto reale")}
          </div>
          <div className="text-4xl font-extrabold tabular-nums text-orange-700 animate-fv-pulse-scale">
            {formatEur(costoNettoMensile)}
          </div>
          <div className="text-xs text-orange-800 mt-1">
            {tr("/mese · dopo risparmio")}{data.finanziamento_modalita === "noleggio" ? ` ${tr("e beneficio fiscale")}` : ""}
          </div>
        </div>
      </div>

      {/* Grafico cassa cumulata */}
      {cassaAnni.length > 0 && (
        <FvCard
          className="max-md:hidden"
          title={tr("Cassa cumulata 25 anni")}
          action={
            <div className="flex gap-2">
              <FvChip variant="green">{tr("★ Breakeven anno")} {(scenario.payback_anni as number | null) ?? "—"}</FvChip>
              <FvChip variant="orange">{tr("{guadagnoNetto25Anni} a fine vita", { guadagnoNetto25Anni: formatEur(guadagnoNetto25Anni) })}</FvChip>
            </div>
          }
        >
          <CassaCumulataChart cassa={cassaAnni} payback={scenario.payback_anni as number | null} />
        </FvCard>
      )}

      {/* 13/7: callout capienza IRPEF rimosso su richiesta — la verifica di
          capienza è tema da commercialista del cliente, non entriamo nel merito. */}

      {/* Sensitivity */}
      <FvCard title={tr("Cosa succede se cambia il prezzo dell'energia")} className="mt-4 max-md:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <ScenarioBox
            label={tr("Pessimistico (-15%)")}
            payback={sens_minus15?.payback_anni}
            npv={sens_minus15?.npv}
            icon={<TrendingDown className="h-4 w-4 text-red-600" />}
          />
          <ScenarioBox
            label={tr("Base")}
            payback={scenario.payback_anni as number | null}
            npv={scenario.npv_25_anni as number}
            icon={<Award className="h-4 w-4 text-amber-500" />}
            highlight
          />
          <ScenarioBox
            label={tr("Ottimistico (+15%)")}
            payback={sens_plus15?.payback_anni}
            npv={sens_plus15?.npv}
            icon={<TrendingUp className="h-4 w-4 text-emerald-600" />}
          />
        </div>
      </FvCard>

      {/* What-if scenari */}
      <FvCard title={tr("Se tra 2-3 anni…")} className="mt-4 max-md:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ScenarioBox
            label={tr("…compri auto elettrica")}
            payback={auto_ev?.payback_anni}
            npv={auto_ev?.npv}
            subtitle={tr("autoconsumo {valore}%", { valore: (auto_ev?.autoconsumo * 100 || 0).toFixed(0) })}
          />
          <ScenarioBox
            label={tr("…installi pompa calore")}
            payback={pdc?.payback_anni}
            npv={pdc?.npv}
            subtitle={tr("sostituisci caldaia gas")}
          />
        </div>
      </FvCard>

      {/* Incentivi applicati */}
      {incentivi.length > 0 && (
        <FvCard title={tr("Incentivi considerati nello scenario")} className="mt-4">
          <p className="mb-3 text-sm text-slate-600">{tr("Importi stimati: requisiti, condizioni e capienza fiscale da verificare sul caso concreto.")}</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {incentivi.map((inc) => (
              <div
                key={inc.codice}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="font-semibold text-sm text-slate-900">{inc.nome}</div>
                <div className="text-xl font-bold mt-1 text-orange-600 tabular-nums">
                  {inc.importo_eur != null ? formatEur(inc.importo_eur) : tr("Da verificare")}
                </div>
              </div>
            ))}
          </div>
        </FvCard>
      )}

      {data.finanziamento_modalita === "noleggio" && (
        <FvCard
          title={tr("Noleggio operativo fotovoltaico per aziende")}
          action={
            <FvChip
              variant={
                noleggioScenario.status === "recommended"
                  ? "green"
                  : noleggioScenario.status === "review"
                    ? "yellow"
                    : "red"
              }
            >
              {noleggioScenario.eligible ? "B2B" : tr("Non adatto")}
            </FvChip>
          }
          className="mt-4"
        >
          {!noleggioScenario.eligible ? (
            <FvCallout variant="warn" title={tr("Scenario pensato per aziende")}>
              {noleggioScenario.nextAction}
            </FvCallout>
          ) : (
            <div className="space-y-4">
              <FvCallout
                variant={
                  noleggioScenario.status === "recommended"
                    ? "success"
                    : noleggioScenario.status === "review"
                      ? "warn"
                      : "error"
                }
                title={
                  noleggioScenario.status === "recommended"
                    ? tr("Canone sostenibile per proposta B2B")
                    : tr("Verifica sostenibilità del canone")
                }
              >
                {noleggioScenario.nextAction}
              </FvCallout>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 text-sm">
                <div className="rounded-lg bg-slate-50 border p-3">
                  <div className="text-xs text-slate-500">{tr("Anticipo")}</div>
                  <div className="font-extrabold text-slate-900">{formatEur(noleggioScenario.anticipo_eur)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 border p-3">
                  <div className="text-xs text-slate-500">{tr("Canone")}</div>
                  <div className="font-extrabold text-slate-900">{formatEur(noleggioScenario.canone_mensile)}/mese</div>
                </div>
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
                  <div className="text-xs text-emerald-700">{tr("Risparmio energia")}</div>
                  <div className="font-extrabold text-emerald-800">{formatEur(noleggioScenario.risparmio_mensile)}/mese</div>
                </div>
                <div className="rounded-lg bg-blue-50 border border-blue-200 p-3">
                  <div className="text-xs text-blue-700">{tr("Beneficio fiscale stimato")}</div>
                  <div className="font-extrabold text-blue-800">{formatEur(noleggioScenario.beneficio_fiscale_mensile)}/mese</div>
                </div>
                <div className="rounded-lg bg-orange-50 border border-orange-200 p-3">
                  <div className="text-xs text-orange-700">{tr("Costo effettivo")}</div>
                  <div className="font-extrabold text-orange-800">{formatEur(noleggioScenario.costo_effettivo_mensile)}/mese</div>
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-2 text-xs text-slate-600">
                <div className="rounded-md bg-white border p-2">
                  {tr("Durata:")} <strong>{tr("{n} mesi", { n: String(noleggioScenario.durata_mesi ?? "") })}</strong>
                </div>
                <div className="rounded-md bg-white border p-2">
                  {tr("Manutenzione inclusa stimata:")}{" "}
                  <strong>{formatEur(noleggioScenario.manutenzione_inclusa_mensile)}/mese</strong>
                </div>
                <div className="rounded-md bg-white border p-2">
                  {tr("Copertura canone:")} <strong>{(noleggioScenario.copertura_canone_pct * 100).toFixed(0)}%</strong>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {tr("Stima commerciale: deducibilita e trattamento fiscale vanno confermati con consulente e contratto del provider.")}
              </p>
            </div>
          )}
        </FvCard>
      )}

      {/* Sezione narrativa */}
      <div
        className="rounded-2xl p-6 sm:p-7 border-2 border-orange-300 mt-4 max-md:hidden"
        style={{
          background: "linear-gradient(135deg, #FEF3C7 0%, #FED7AA 50%, #FECACA 100%)",
        }}
      >
        <div className="text-center mb-5">
          <div className="inline-block bg-white text-orange-700 px-4 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase mb-3">
            {tr("★ Perché farlo ADESSO")}
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mb-2 leading-tight">
            {tr("Negli ultimi 10 anni le bollette sono salite del")}{" "}
            <span className="text-orange-600">+240%</span>
          </h2>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-tight">
            {tr("Il tuo stipendio? Solo")} <span className="text-red-600">+11,5%</span>
          </h2>
          <p className="text-sm text-slate-700 mt-3 max-w-xl mx-auto">
            {tr("Dati Codacons + ISTAT. La differenza è una mazzata che peggiora ogni anno. Il fotovoltaico è l'unico modo concreto per")} <strong>{tr("uscire da questa forbice")}</strong>.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
          {[
            {
              val: "+240%",
              lbl: tr("Bolletta luce"),
              sub: tr("2012 → 2022 · Codacons"),
              color: "text-red-600",
            },
            {
              val: "+107%",
              lbl: tr("In soli 5 anni"),
              sub: tr("2019 → 2024 · Confcommercio"),
              color: "text-orange-600",
            },
            {
              val: "+11,5%",
              lbl: tr("Reddito famiglie"),
              sub: tr("Stesso periodo · ISTAT"),
              color: "text-slate-500",
            },
          ].map((k) => (
            <div
              key={k.lbl}
              className="bg-white rounded-xl p-4 text-center shadow-sm transition-transform hover:-translate-y-0.5"
            >
              <div className={`text-4xl font-extrabold leading-none ${k.color}`}>{k.val}</div>
              <div className="text-xs font-bold text-slate-900 mt-2 uppercase tracking-wide">
                {k.lbl}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">{k.sub}</div>
            </div>
          ))}
        </div>
        <div
          className="rounded-xl p-5 text-center text-white relative overflow-hidden"
          style={{ background: "#1E3A5F" }}
        >
          <div
            className="absolute -top-1/3 -right-10 w-1/2 h-[160%] pointer-events-none"
            style={{
              background:
                "radial-gradient(circle, rgba(249,115,22,0.2) 0%, transparent 60%)",
            }}
          />
          <div className="relative text-base sm:text-lg font-bold leading-relaxed">
            {(() => {
              const spesaLetta = data.analisi_consumi ? riepilogoBollette(data.analisi_consumi).spesaAnnua : null;
              const spesaAnnuaAttuale = spesaLetta ??
                (data.consumo_annuo_kwh ?? 0) * (data.costo_kwh_attuale ?? 0);
              const variazione = scenario.inflazione_energia_pct;
              const bollette25Anni = proiezioneSpesaFv(spesaAnnuaAttuale, variazione);
              return bollette25Anni != null ? (
                <>
                  {tr("Spesa stimata in 25 anni senza impianto:")}{" "}
                  <strong className="text-orange-400">~{formatEur(bollette25Anni)}</strong> {tr("di")}{" "}
                  {spesaLetta != null ? tr("bollette") : tr("acquisti di energia, escluse le quote fisse")} {tr("(variazione ipotizzata")} {new Intl.NumberFormat(intlCampo(), { style: "percent", maximumFractionDigits: 2 }).format(variazione as number)}{tr("/anno, come nel calcolo)")}
                  <br />
                </>
              ) : null;
            })()}
            {`${tr("Investimento")} `}<strong className="text-orange-400">{formatEur(investimento)}</strong>.{" "}
            <strong className="text-emerald-400">{tr("Saldo cumulato stimato a 25 anni: {guadagnoNetto25Anni}", { guadagnoNetto25Anni: formatEur(guadagnoNetto25Anni) })}</strong>.
          </div>
          <div className="relative text-sm opacity-85 mt-3">
            {tr("Stima legata a produzione, consumi, tariffe, manutenzione e benefici fiscali effettivamente utilizzabili.")}
          </div>
        </div>
      </div>

      <div className="text-right mt-4">
        <button
          type="button"
          onClick={onRicalcola}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
        >
          <RefreshCw className="h-3 w-3" />
          {tr("Ricalcola")}
        </button>
      </div>
    </>
  );
}

/**
 * Grafico SVG cassa cumulata 25 anni — area negativa rossa, area positiva
 * verde, breakeven marker arancione, end-value badge verde.
 */
// ─────────────────────────────────────────────────────────────────────────────
// CassaCumulataChart (~142 righe) estratto in:
//   src/components/fotovoltaico/CassaCumulataChart.tsx
// Refactor 2026-05-10.
// ─────────────────────────────────────────────────────────────────────────────
function ScenarioBox({
  label,
  payback,
  npv,
  icon,
  highlight,
  subtitle,
}: {
  label: string;
  payback: number | null | undefined;
  npv: number | null | undefined;
  icon?: React.ReactNode;
  highlight?: boolean;
  subtitle?: string;
}) {
  const t = useT();
  return (
    <div
      className={`rounded-xl border p-3.5 transition-all hover:-translate-y-0.5 hover:shadow ${
        highlight ? "bg-amber-50 border-amber-300" : "bg-white border-slate-200"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 uppercase tracking-wide">
        {icon}
        {label}
      </div>
      <div className="mt-2 space-y-0.5">
        <div className="text-sm">
          {t("Payback:")} <strong className="tabular-nums">{payback ?? "—"} {t("anni")}</strong>
        </div>
        <div className="text-sm">
          {t("NPV:")}{" "}
          <strong className="tabular-nums">
            € {(npv ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 0 })}
          </strong>
        </div>
        {subtitle && <div className="text-xs text-slate-500">{subtitle}</div>}
      </div>
    </div>
  );
}

// ============================================================================
// FASE 6 — CONTROLLO ECONOMICO INTERNO
// ============================================================================
/**
 * Il controllo economico della Fase 6 («Economia pronta per vendita e campagne»): margine reale e lordo, costo
 * massimo del lead, e i motivi, che citano il margine sotto il target. Sono numeri interni: li vede solo chi può
 * vedere costi e margini, come l'elenco e la scheda del Fotovoltaico; per gli altri il blocco non c'è.
 */
export function FvControlloEconomico({
  guard,
  variant,
  title,
}: {
  guard: ReturnType<typeof calcolaFvEconomicsGuard>;
  variant: ComponentProps<typeof FvCallout>["variant"];
  title: string;
}) {
  const t = useT();
  const puoVedereImpresa = usePuoVedereImpresa();
  if (!puoVedereImpresa) return null;
  return (
    <div className="mb-4">
      <FvCallout
        variant={variant}
        title={title}
        action={
          <FvChip variant={guard.status === "ready" ? "green" : guard.status === "review" ? "yellow" : "red"}>
            {guard.score}/100
          </FvChip>
        }
      >
        <div className="space-y-3">
          <p>{guard.nextAction}</p>
          {/* Telefono: i margini si guardano dal computer. */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs max-md:hidden">
            <div className="rounded-md bg-white/70 p-2">
              <div className="text-slate-500">{t("Margine reale")}</div>
              <div className="font-bold text-slate-900">
                {guard.metrics.margine_pct != null ? `${(guard.metrics.margine_pct * 100).toFixed(1)}%` : "—"}
                {guard.metrics.margine_target_pct != null && (
                  <span className="font-medium text-slate-500">{" "}{t("/ target {valore}%", { valore: (guard.metrics.margine_target_pct * 100).toFixed(0) })}</span>
                )}
              </div>
            </div>
            <div className="rounded-md bg-white/70 p-2">
              <div className="text-slate-500">{t("Margine lordo")}</div>
              <div className="font-bold text-slate-900">
                {guard.metrics.margine_eur != null ? formatEur(guard.metrics.margine_eur) : "—"}
              </div>
            </div>
            <div className="rounded-md bg-white/70 p-2">
              <div className="text-slate-500">{t("CPL massimo")}</div>
              <div className="font-bold text-slate-900">
                {guard.metrics.cpl_max_sostenibile != null ? formatEur(guard.metrics.cpl_max_sostenibile) : "—"}
              </div>
            </div>
            <div className="rounded-md bg-white/70 p-2">
              <div className="text-slate-500">{t("Rata meno risparmio")}</div>
              <div className="font-bold text-slate-900">
                {guard.metrics.costo_netto_mensile != null ? `${formatEur(guard.metrics.costo_netto_mensile)}/mese` : "—"}
              </div>
            </div>
          </div>
          {guard.issues.length > 0 && (
            <ul className="grid gap-1 text-xs md:grid-cols-2">
              {guard.issues.slice(0, 6).map((issue) => (
                <li key={issue.code} className="rounded-md bg-white/60 px-2 py-1">
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      </FvCallout>
    </div>
  );
}

// ============================================================================
// STEP 7 — VISTA IMPRESA
// ============================================================================
export function Step7VistaImpresa({
  scenario,
}: {
  progettoId: string;
  scenario: Record<string, unknown> | null;
}) {
  const t = useT();
  const puoVedereImpresa = usePuoVedereImpresa();
  const costi = scenario?.costi as
    | {
        costo_totale_netto?: number;
        prezzo_vendita_iva_inclusa?: number;
        margine_eur?: number | null;
        margine_pct?: number | null;
        costi_incompleti?: boolean;
      }
    | undefined;

  // Senza costi d'acquisto (listino senza prezzi, kit, prezzo a corpo) il margine
  // non si conosce: «n.d.» invece di un numero inventato.
  const nd = Boolean(costi?.costi_incompleti);
  const euro = (v: number | null | undefined) =>
    (v ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 0 });

  // Costo diretto e margine sono dell'impresa: senza il permesso la fase resta nel percorso ma non mostra i numeri.
  if (!puoVedereImpresa) {
    return (
      <>
        <FvPanelTitle step={6} totalSteps={TABS.length} title={t("Vista impresa (interna)")} subtitle={t("Costi e margini dell'impresa.")} />
        <FvCallout variant="info" title={t("Vista riservata")}>
          {t("Questa vista è riservata a chi può vedere costi e margini. Per questo preventivo vai avanti alla fase successiva: il cliente non la vede mai.")}
        </FvCallout>
      </>
    );
  }

  return (
    <>
      <FvPanelTitle
        step={6}
        totalSteps={TABS.length}
        title={t("Vista impresa (interna)")}
        subtitle={
          <>
            {t("Marginalità, costi diretti, allocazione cantiere.")} <strong>{t("Solo per il venditore")}</strong> {t("— il cliente non lo vede mai.")}
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <FvKpi
          label={t("Costo diretto")}
          value={nd ? "n.d." : euro(costi?.costo_totale_netto)}
          unit="€"
        />
        <FvKpi
          label={t("Prezzo vendita")}
          value={(costi?.prezzo_vendita_iva_inclusa ?? 0).toLocaleString(intlCampo(), {
            maximumFractionDigits: 0,
          })}
          unit="€"
        />
        <FvKpi
          label={t("Margine €")}
          value={nd || costi?.margine_eur == null ? "n.d." : euro(costi.margine_eur)}
          unit="€"
          variant="green"
        />
        <FvKpi
          label={t("Margine %")}
          value={nd || costi?.margine_pct == null ? "n.d." : `${(costi.margine_pct * 100).toFixed(1)}`}
          unit="%"
          variant="orange"
        />
      </div>

      {nd && (
        <div className="mb-4">
          <FvCallout variant="tip" title={t("Margine non disponibile")}>
            {t("Alcune voci non hanno un costo d'acquisto (listino senza prezzi, kit o prezzo a corpo): il preventivo esce lo stesso, il margine si vedrà caricando i costi nel listino.")}
          </FvCallout>
        </div>
      )}

      {/* Telefono: i numeri sopra bastano; le due spiegazioni restano al computer. */}
      <div className="max-md:hidden">
        <FvCallout variant="info" title={t("Vista riservata venditore + Titolare")}>
          {t("Questa schermata non viene mai esportata né inviata al cliente. I numeri qui sono interni all'impresa: margini, allocazione squadra, costi reali. Il cliente vede solo la fase 6.")}
        </FvCallout>
      </div>

      <FvCard title={t("Modifiche componenti & manodopera")} className="mt-4 max-md:hidden">
        <p className="text-sm text-slate-600 mb-3">
          {t("Per modificare componenti, manodopera o servizi torna alla")} <strong>{t("Fase 5")}</strong>{t(". Le modifiche al margine per singolo componente saranno disponibili nella pagina")} <strong>{t("Dettaglio progetto")}</strong> {t("dopo l'emissione.")}
        </p>
      </FvCard>
    </>
  );
}

// ============================================================================
// STEP 8 — GENERA
// ============================================================================
function Step8Genera({
  onEmetti,
  salvando,
  readOnly = false,
  analisiDisponibile,
  analisiAttiva,
  onAnalisi,
  data,
  update,
  condizioniDelModello,
  modelloCondizioniId,
  condizioniSpenteNelModello,
}: {
  onEmetti: () => void;
  salvando: boolean;
  readOnly?: boolean;
  analisiDisponibile: boolean;
  analisiAttiva: boolean;
  onAnalisi: (attiva: boolean) => Promise<void>;
  data: WizardData;
  update: <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;
  /** Le condizioni del modello dell'azienda: quelle che valgono se il preventivo non ne ha di sue. */
  condizioniDelModello: string | null;
  /** Il modello di «Contratti e condizioni» associato al fotovoltaico (07/11/2026). */
  modelloCondizioniId?: string | null;
  condizioniSpenteNelModello: boolean;
}) {
  const t = useT();
  return (
    <>
      <FvPanelTitle
        step={7}
        totalSteps={TABS.length}
        title={t("Genera preventivo professionale")}
        subtitle={
          <>
            {t("Riepilogo finale e generazione del")} <strong>{t("preventivo HTML configurabile")}</strong> {t("(cover, viste tetto, componenti, produzione, flussi energetici, risparmio, costi futuri, piano economico, cassa 25 anni, CO₂, garanzie, iter pratiche, FAQ, firma). Apribile nel browser e stampabile come PDF con un click.")}
          </>
        }
      />

      {analisiDisponibile && <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-slate-900">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={analisiAttiva} disabled={salvando || readOnly} onChange={e => void onAnalisi(e.target.checked)}/>
        <span><strong className="block">{t("Includi consumi e analisi energetica nel PDF")}</strong>
          <span className="mt-1 block text-slate-600">{t("Bolletta confermata, produzione, flussi di energia e risparmio stimato. La scelta vale per questo preventivo.")}</span></span>
      </label>}

      {/* Il documento con o senza la parte contrattuale, e le condizioni riscritte per questo cliente: la stessa
          scheda degli altri preventivatori. Il documento che va in firma le ha sempre — chi lo prepara chiede a
          fv-genera-pdf di rimetterle. */}
      {!readOnly && (
        <div className="mb-3">
          <CondizioniDelPreventivoCard
            progetto={{ condizioni_nel_pdf: data.condizioni_nel_pdf, condizioni_testo: data.condizioni_testo, contratto_valori: data.contratto_valori,
              condizioni_origine: data.condizioni_origine }}
            datiPreventivo={{ indirizzo: data.indirizzo, comune: data.comune, provincia: data.provincia, cap: data.cap }}
            onChange={(patch) => {
              if ("condizioni_nel_pdf" in patch) update("condizioni_nel_pdf", patch.condizioni_nel_pdf ?? null);
              if ("condizioni_testo" in patch) update("condizioni_testo", patch.condizioni_testo ?? null);
              if ("contratto_valori" in patch) update("contratto_valori", patch.contratto_valori ?? null);
              if ("condizioni_origine" in patch) update("condizioni_origine", patch.condizioni_origine ?? null);
            }}
            testoDelModello={condizioniDelModello}
            modelloAssociatoId={modelloCondizioniId}
            spenteNelModello={condizioniSpenteNelModello}
          />
        </div>
      )}

      <FvCard>
        {/* Telefono: titolo e bottone, senza icona grande né spiegazione. */}
        <div className="py-8 text-center space-y-4 max-md:space-y-3 max-md:py-1">
          <FileText className="h-16 w-16 mx-auto text-orange-500 max-md:hidden" />
          <h3 className="text-xl font-bold text-slate-900 max-md:text-base">
            {t("Pronto a generare il preventivo")}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto max-md:hidden">
            {t("Genereremo un documento")} <strong>{t("print-ready A4")}</strong> {t("con tutti i dati reali del progetto, grafici inline, viste satellitari del tetto, calcoli finanziari completi e pagina firma cliente. Tempo stimato: 5 secondi.")}
          </p>
          <button
            type="button"
            onClick={onEmetti}
            disabled={salvando || readOnly}
            className="px-6 py-3 text-sm font-bold rounded-lg text-white bg-gradient-to-br from-orange-500 to-eic-amber shadow-lg hover:shadow-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2 max-md:w-full max-md:justify-center"
          >
            {salvando ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("Generazione in corso…")}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {t("Genera ed emetti preventivo")}
              </>
            )}
          </button>
          {readOnly && (
            <p className="text-xs text-amber-700 max-w-md mx-auto">
              {t("🔒 Progetto in sola lettura: già emesso/firmato. Clona il progetto per generare una nuova versione del preventivo.")}
            </p>
          )}
        </div>
      </FvCard>

      <div className="max-md:hidden">
        <FvCallout variant="success" title={t("Tutto pronto per la generazione finale")}>
          {t("Il preventivo verrà salvato nello storage e diventa scaricabile dalla scheda")} <strong>{t("Preventivo")}</strong>
          {t("del dettaglio progetto. Potrai aprirlo nel browser (\"Apri preventivo\") oppure stamparlo direttamente in PDF (\"Apri e stampa subito\").")}
        </FvCallout>
      </div>
    </>
  );
}
