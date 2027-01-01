import { campiPreventivoUfficio } from "@/lib/campiPreventivoUfficio";
import { CombinaInterventi } from "@/components/preventivi/modules/CombinaInterventi";
import { contenutoPreventivoCambiato, preventivoInviabile, tornaInBozzaSeModificato } from "@/lib/quoteStatus";
import { righePreventivo } from "@/lib/moduli-vendita/propostaCombinata";
import { useQuoteInputHydration } from "@/hooks/useQuoteInputHydration";
import { unitaCompatibili } from "@/lib/prezzario/confronto";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { ProgressioneVoceEditor, DaCompletarePreventivo, RiepilogoProgressivo } from "@/components/preventivi/ProgressioneVoceEditor";
import { progressioneIniziale, aggiornaProgressioneDaValore, leggiProgressione, progressionePubblica, identitaVoceProgressiva, voceProgressivaInclusa, validaProgressioni, numeroProgressivo } from "@/lib/preventivi/progressioneVoce";
import { leggiProvenienzaPrezzo } from "@/lib/preventivi/provenienzaPrezzo";
import { leggiStatiCostiProgressivi } from "@/hooks/useAnalisiCostiPreventivo";
import { QuoteDescriptionFields } from "@/components/quotes/QuoteDescriptionFields";
import { QuoteMisureRiga } from "@/components/quotes/QuoteMisureRiga";
import { aggiornaMisurePreventivo, descrizioneConMisure, rileggiMisurePreventivo, salvaMisurePreventivo, righeConMisureIncomplete, righePreventivoDaComputo, type MisurePreventivo } from "@/lib/preventivi/misurePreventivo";
import { useModelloComputo } from "@/lib/computo/modelloComputo";
import { SelezionaCliente } from "@/components/preventivatore/SelezionaCliente";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { tipoDaScelta, type ClienteScelto } from "@/lib/preventivatore/selezionaCliente";
import { avvisiDatiFiscali, type TipoCliente } from "@/lib/preventivatore/datiFiscaliCliente";
import { SceltaTipoCliente } from "@/components/preventivatore/DatiFiscaliCliente";
import { QuoteCustomFieldsPanel } from "@/components/shared/QuoteCustomFieldsPanel";
import { QuoteLineKindFields } from "@/components/marketing/preventivi/QuoteLineKindFields";
import { useState, useId, useEffect, useLayoutEffect, useRef, useCallback, useMemo, lazy, Suspense, type SetStateAction } from "react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
const ImportaVociPreventivo = lazy(() => import("@/components/computo/ImportaVociDialog"));
import type { QuoteWizardProjectContext } from '@/components/quotes/dev/QuoteWizardProjectPanel';
const QuoteWizardProjectPanel = lazy(() => import('@/components/quotes/dev/QuoteWizardProjectPanel'));
import { descrizioneCommerciale, prezziVenditaCompleti } from "@/lib/preventivi/configurazioneSemplice";
import { campiContratto, erroriCampiContratto, leggiValoriContratto, valoriConNoti, valoriPerIlDocumento } from '../../../../supabase/functions/_shared/campiContratto';
import { useIsMobile } from "@/hooks/use-mobile";
import { ChiediSeInviato } from "@/components/moduli/ChiediSeInviato";
import { useNavigate, useParams, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { vistaImpresaConsentita } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate, Json } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/formatters";
import { esitoUpdateConGuardia, isConflittoModifica } from "@/lib/concorrenza";
import { queryKeys } from "@/lib/queryKeys";
import { useQuoteTemplates } from "@/hooks/useQuoteTemplates";
import { useGovernanceThresholds } from "@/hooks/useGovernanceThresholds";
import { valutaApprovazionePreventivo } from "@/lib/governance/thresholds";
import {
  useQuoteFormHydration,
  type ExistingQuoteForHydration,
} from "@/hooks/useQuoteFormHydration";
import { emailClientePreventivo } from "@/lib/quotes/emailClientePreventivo";
import { PdfVeroPreventivoClassico, type BozzaPerIlPdf } from "@/components/quotes/PdfVeroPreventivoClassico";
import { PannelloAnteprima } from "@/components/preventivatore/PannelloAnteprima";
import { useColonnaAnteprimaVisibile, useModalitaAnteprima } from "@/components/preventivatore/useModalitaAnteprima";
import { QuoteLivePreviewPanel } from "@/components/quotes/QuoteLivePreviewPanel";
import { ScontoGlobaleField } from "@/components/preventivi/ScontoGlobaleField";
import { QuoteTemplatePreview } from "@/components/quotes/QuoteTemplatePreview";
import { resolveQuoteTemplatePreview } from "@/lib/quoteTemplatePreview";
import AIQuotePanel from "@/components/quotes/AIQuotePanel";
import type { QuoteLivePreviewProps } from "@/components/quotes/QuoteLivePreviewPanel";
import { consentiPreventivoConversazionale } from "@/lib/preventivi/quoteRollout";
const ClassicWizardAiEntry = lazy(() => import("@/components/quotes/ClassicWizardAiEntry"));
import { useListinoCliente } from "@/hooks/useListinoCliente";
import { QuoteAdvisorPanel } from "@/components/quotes/QuoteAdvisorPanel";
import { QuoteRenderPicker } from "@/components/render/QuoteRenderPicker";
import type { QuoteTemplateLayout } from "@/types/quoteTemplate";
import type { QuoteItemPro } from "@/types/quoteItem";
import {
  usePreventivoCosti,
  calcolaTotaliPreventivo,
  espondiBundle,
  useScontiQuantita,
  useBundleProdotti,
  calcolaScontoQuantita,
  importoRiga,
  ivaVoceNuova,
  normalizzaRigaSconto,
  prezzoRigaSconto,
  semaforo,
  subtotaleFinoA,
} from "@/hooks/usePreventivoCosti";
import type { ArticlePro, TariffaPro, BundleConVoci } from "@/hooks/usePreventivoCosti";
import { calcolaPrezzoFamiglia, type GridPoint } from "@/hooks/useFamilyPricing";
import { unitaTariffa } from "@/lib/listino/costoTariffa";
import { rigaCollegataAlProdotto } from "@/lib/preventivi/catalogoPreventivo";
import { allineaRigheAlKm, quantitaInizialeTariffa } from "@/lib/listino/tariffaAlKm";
import { conAssiVisibili } from "@/lib/serramenti/assiCondizionati";
import ApplyBundleDialog from "@/components/marketing/preventivi/ApplyBundleDialog";
import { AddItemDialog } from "@/components/marketing/preventivi/AddItemDialog";
import { areaDaTipoLavoro } from "@/lib/preventivi/areeCatalogoPreventivo";
import { RilievoPosizioniDialog } from "@/components/marketing/preventivi/RilievoPosizioniDialog";
import { QuotePaymentTermsCard } from "@/components/marketing/preventivi/QuotePaymentTermsCard";
import { CronoprogrammaCard } from "@/components/moduli/CronoprogrammaCard";
import { fasiDaStampare, leggiCronoprogramma, type FaseCrono } from "@/lib/preventivi/cronoprogramma";
import { BonusLinesCard } from "@/components/orders/BonusLinesCard";
import { useBonusFiscaliFlags } from "@/hooks/useBonusFiscaliFlags";
import { type BonusLine, serializeBonusLines } from "@/lib/orders/bonusFiscali";
import { type QuotePaymentPhase, recalcPhaseAmounts, paymentPlanError } from "@/lib/preventivi/paymentTerms";
import { readQuoteDraft, serializeQuoteDraft, quoteDraftInputHash, type QuoteDraft } from "@/lib/preventivi/quoteDraft";
import { idAttivitaValido } from "../../../../shared/aiAttivita";
import { useBoundedAutosave, useDraftExitFlush } from "@/hooks/useBoundedAutosave";
import { assertSavedQuoteAmounts } from "@/lib/preventivi/quoteSaveValidation";
import { downloadQuotePdf, fetchQuotePdf } from "@/lib/preventivi/quotePdfDownload";
import { AnteprimaPdfVero } from "@/components/preventivatore/AnteprimaPdfVero";
import { erroreSalvataggioTemporaneo, useQuoteAutosaveRetry } from "@/hooks/useQuoteAutosaveRetry";
import { quoteWriteVersion } from "@/lib/preventivi/quoteWriteVersion";
// Refactor 2026-05-10: ProductSearchDialog estratto in file separato (-316 righe)
import { ProductSearchDialog } from "@/components/marketing/preventivi/ProductSearchDialog";
import { QuoteDiscountControl } from "@/components/preventivi/QuoteDiscountControl";
import { PrezzoPreventivoAMano } from "@/components/preventivi/PrezzoPreventivoAMano";
import { QuoteIvaMista } from "@/components/orders/QuoteIvaMista";
import { IVA_MISTA, calcolaIvaContratto, calcolaQuoteIva, quoteIvaVuote, serializzaIvaMista, cambiaModalitaQuote, type QuoteIvaMista as QuoteIvaMistaDraft } from "@/lib/orders/ivaMista";
import { SceltaRenderDialog, type RenderScelto } from "@/components/preventivi/SceltaRenderDialog";
// mp-preventivi-v2: slider sconto limitato integrato nello step 1 per preventivi esistenti
import { isPreventivatoreUnifiedOn } from "@/lib/featureFlags";
import type { ConfiguredItem } from "@/types/catalogItem";
import { useFamilies } from "@/hooks/useFamilies";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { CondizioniDelPreventivoCard } from "@/components/moduli/CondizioniDelPreventivoCard";
import { haTesto } from "@/lib/preventivi/condizioniDelPreventivo";
import { useCondizioniArchivio } from "@/hooks/useCondizioniArchivio";
import { htmlDelModello, type ModelloCondizioni } from "@/lib/condizioni/archivio";
import { DatiDelContratto } from "@/components/condizioni/DatiDelContratto";
import { useCondizioniFissate } from "@/hooks/useCondizioniFissate";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";


import { GripVertical } from "lucide-react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// MP-MKT-001: templateAssetUrl estratto in ./QuoteBuilder/helpers.ts
import { templateAssetUrl } from "./QuoteBuilder/helpers";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  Trash2,
  Save,
  FileCheck,
  Loader2,
  Eye,
  User,
  Package,
  FileStack,
  Palette,
  ChevronDown,
  MoreVertical,
  StickyNote,
  Ruler,
  Tag,
  Hash,
  Truck,
  Layers,
  TrendingUp,
  AlertTriangle,
  Settings2,
  Lock,
  Sparkles,
  FileSignature,
} from "lucide-react";
import { VociContrattoDialog } from "@/components/marketing/preventivi/VociContrattoDialog";
import { useListinoCommittente } from "@/hooks/useListinoCommittente";
import { clienteDaCollegare, datiClienteDaProfilo, righeDaContratto } from "@/lib/preventivi/preventiviCommittente";
import {
  QuotePageHeader,
  QuoteCard,
  QuoteStepper,
  type QuoteStep,
} from "@/components/marketing/preventivi/ui/builderUI";
import {
  QuoteFinancingPanel,
  type FinancingProposal,
} from "@/components/marketing/preventivi/QuoteFinancingPanel";

// ─── Helper components ────────────────────────────────────────────────────────

function SortableItem({
  id,
  index,
  children,
}: {
  id: string;
  index?: number;
  children: (dragHandle: React.ReactNode) => React.ReactNode;
}) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
  };

  // Drag handle più visibile: numero ordine + grip icon in pill rounded
  const handle = (
    <button
      {...attributes}
      {...listeners}
      className="group/grip cursor-grab active:cursor-grabbing inline-flex items-center gap-1 h-7 px-1.5 rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors touch-none shrink-0"
      tabIndex={-1}
      aria-label={t("Riordina riga")}
      title={t("Trascina per riordinare")}
    >
      <GripVertical className="h-3.5 w-3.5 opacity-60 group-hover/grip:opacity-100" />
      {typeof index === "number" && (
        <span className="text-[10px] font-mono font-semibold tabular-nums">
          {index + 1}
        </span>
      )}
    </button>
  );

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={isDragging ? "shadow-2xl ring-2 ring-primary/40 rounded-lg" : ""}
    >
      {children(handle)}
    </div>
  );
}

// MP-MKT-001: ContactOption + ListinoCategoria estratti in ./QuoteBuilder/types.ts
import type { ContactOption } from "./QuoteBuilder/types";

const CONTACT_SELECT =
  "id, first_name, last_name, email, phone, company_name, address, city, province, postal_code, country, fiscal_code, vat_number";

// ─────────────────────────────────────────────────────────────────────────────
// PRODUCTSEARCHDIALOG (~316 righe) estratto in:
//   src/components/marketing/preventivi/ProductSearchDialog.tsx
// Refactor 2026-05-10 — comportamento identico, solo extract di sub-component.
// ─────────────────────────────────────────────────────────────────────────────
// ─── STEPS ────────────────────────────────────────────────────────────────────

// MP-MKT-001: STEPS estratto in ./QuoteBuilder/constants.ts
import { STEPS } from "./QuoteBuilder/constants";
import { SedeSelect } from "@/components/sedi/SedeSelect";
import { messaggioErrore } from "@/lib/messaggioErrore";

/**
 * Le griglie prezzi delle famiglie «a griglia» scelte dall'AI (05/10/2026):
 * servono a prezzo e costo della misura, come nel configuratore. Stessa
 * lettura del rilievo per posizioni, a pagine perché le griglie sono grandi.
 */
async function caricaGriglieFamiglie(ids: string[]): Promise<Record<string, GridPoint[]>> {
  const perFamiglia: Record<string, GridPoint[]> = {};
  const PAGINA = 1000;
  for (let da = 0; ; da += PAGINA) {
    const { data, error } = await (supabase as never as typeof supabase)
      .from("listino_griglia" as never)
      .select("family_id, valore_x, valore_y, prezzo_vendita, prezzo_acquisto")
      .in("family_id" as never, ids)
      .order("id" as never)
      .range(da, da + PAGINA - 1);
    if (error) throw error;
    const celle = (data ?? []) as Array<{
      family_id: string; valore_x: number; valore_y: number; prezzo_vendita: number; prezzo_acquisto: number | null;
    }>;
    for (const c of celle) {
      (perFamiglia[c.family_id] ??= []).push({
        valore_x: Number(c.valore_x),
        valore_y: Number(c.valore_y),
        prezzo_vendita: Number(c.prezzo_vendita),
        prezzo_acquisto_netto: c.prezzo_acquisto != null ? Number(c.prezzo_acquisto) : 0,
      });
    }
    if (celle.length < PAGINA) break;
  }
  return perFamiglia;
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function QuoteBuilder({ localEditor, areaAdmin = false }: { areaAdmin?: boolean; localEditor?: { initial: QuoteDraft; projectContext?: QuoteWizardProjectContext; onChange: (draft: QuoteDraft) => void; onBack: () => void } } = {}) {
  const tr = useT();
  const formId = useId();
  const localEditorInitial = useRef(localEditor?.initial);
  const localEditorChange = useRef(localEditor?.onChange);
  useEffect(() => { localEditorChange.current = localEditor?.onChange; }, [localEditor?.onChange]);
  const [localEditorReady, setLocalEditorReady] = useState(false);
  // Telefono (<768px): la scelta del modello PDF compare solo se ce n'è più d'uno.
  const isMobile = useIsMobile();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isEdit = !localEditor && !!id;
  const { effectiveCompany, user } = useAuth();
  const permissions = usePermissions();
  const companyId = effectiveCompany?.id;
  const modelloDocumento = useModelloComputo(companyId);
  const contestoQuoteRef = useRef(`${companyId}:${id ?? "nuovo"}`);
  useLayoutEffect(() => {
    const contesto = `${companyId}:${id ?? "nuovo"}`;
    contestoQuoteRef.current = contesto;
    return () => { if (contestoQuoteRef.current === contesto) contestoQuoteRef.current = ""; };
  }, [companyId, id]);
  const { bonusMultipli: bonusMultipliEnabled } = useBonusFiscaliFlags();
  const navigate = useNavigate();
  const listaPreventivi = areaAdmin ? "/admin/marketing/preventivi" : "/azienda/marketing/preventivi";
  const queryClient = useQueryClient();
  // Gate PER-AZIENDA. Vista margini (link "Margini", margini inline legacy) →
  // canViewMargins/Costs; azioni sul preventivo (override PDF) → canEditPreventivi.
  // Prima usava il ruolo GLOBALE, che non cambia con lo switch azienda → un admin
  // multi-azienda vedeva i margini anche dove è solo staff marketing.
  const canViewImpresa = !localEditor && (vistaImpresaConsentita(permissions));
  const progressioneFeatures=useFeatureFlags();
  const canEditCostProgression=canViewImpresa&&!permissions.isLoading&&!permissions.loadError&&!progressioneFeatures.isLoading&&permissions.canViewCosts&&permissions.canViewMargins&&progressioneFeatures.isFeatureEnabled("preventivi_analisi_costi");
  // 20300131025900: un preventivo nuovo è «Creare» (.2), uno esistente «Modificare bozza» (.3).
  const canEditPreventivi = permissions.canEditPreventivi && !azioneNegata(permissions, id ? "can_view_preventivi.3" : "can_view_preventivi.2");
  // #40 Governance — soglie per-azienda (fallback a default su errore/tabella assente).
  const { data: governanceCfg } = useGovernanceThresholds(companyId);

  const [step, setStep] = useState(0);
  const [aiEntryOpened, setAiEntryOpened] = useState(false);
  const [saving, setSaving] = useState(false);

  // Step 3 (Riepilogo): Finanziamento opzionale
  // Persistito su quotes.financing_* (5 campi nullable, snapshot calcolo in JSON).
  const [financingProposal, setFinancingProposal] = useState<FinancingProposal | null>(null);

  // Step 0: Client
  const [contactId, setContactId] = useState<string | null>(null);
  // Sconto concordato col cliente (scheda contatto CRM): si PROPONE, si
  // applica solo al clic. Lettura tollerante: senza tabella, niente banner.
  const { listino: listinoCliente } = useListinoCliente(contactId);
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientCompany, setClientCompany] = useState("");
  const [clientAddress, setClientAddress] = useState("");
  const [clientFiscalCode, setClientFiscalCode] = useState("");
  const [clientVatNumber, setClientVatNumber] = useState("");
  // Privato o azienda: finché non si sceglie, lo dicono ragione sociale e partita IVA (anche quelle del contatto o di un preventivo riaperto).
  const [tipoClienteScelto, setTipoClienteScelto] = useState<TipoCliente | null>(null);
  const tipoCliente: TipoCliente = tipoClienteScelto ?? (clientCompany.trim() || clientVatNumber.trim() ? "azienda" : "privato");
  const [clientCodiceUnivoco, setClientCodiceUnivoco] = useState("");
  const avvisiFiscali = avvisiDatiFiscali({ tipo: tipoCliente, codiceFiscale: clientFiscalCode, partitaIva: clientVatNumber, codiceSdi: clientCodiceUnivoco });
  const [title, setTitle] = useState("Preventivo");
  const [description, setDescription] = useState("");
  const [validityDays, setValidityDays] = useState(30);
  const [notes, setNotes] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentPhases, setPaymentPhases] = useState<QuotePaymentPhase[]>([]);
  // Le fasi del cantiere e quanto durano, come nei preventivatori edili (31/10/2026): escono nel PDF.
  const [cronoprogramma, setCronoprogramma] = useState<FaseCrono[] | null>(null);
  // Ripartizione bonus decisa già in preventivo: la commessa la eredita.
  const [bonusLines, setBonusLines] = useState<BonusLine[]>([]);
  const [selectedRenders, setSelectedRenders] = useState<{ id: string; result_url: string | null; render_type: string; session_table: string }[]>([]);

  // P03: Step 0 extras
  const [tipoLavoro, setTipoLavoro] = useState("");
  const [indirizzoLavori, setIndirizzoLavori] = useState("");
  const [pianoInstallazione, setPianoInstallazione] = useState(0);
  const [kmCantiere, setKmCantiere] = useState(0);
  // Distanza quando il campo ha preso il fuoco, e l'ultima distanza seguita
  // dalle righe al km: servono a riallinearle quando la distanza cambia.
  const kmAlFocusRef = useRef(0);
  const kmRigheRef = useRef<number | null>(null);

  // Commerciale assegnato al preventivo (per provvigioni e regole sconto)
  const [salespersonId, setSalespersonId] = useState<string | null>(null);
  // v8.6.42 — sede operativa per analytics disaggregati
  const [sedeId, setSedeId] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<"not_required" | "pending" | "approved" | "rejected" | "counter_proposed">("not_required");

  // Step 1: Items
  const [items, updateItems] = useState<QuoteItemPro[]>([]);
  // Normalizza al confine di scrittura: nessun secondo render per assegnare
  // identità e stati alle righe appena aggiunte o ripristinate.
  const setItems = useCallback((update: SetStateAction<QuoteItemPro[]>) => {
    updateItems(prev => {
      const next = typeof update === "function" ? update(prev) : update;
      if (!next.some(r => !r.analisi_riga_id)) return next;
      return next.map(r => r.analisi_riga_id ? r : {
        ...r,
        analisi_riga_id: identitaVoceProgressiva(r) || crypto.randomUUID(),
        ...(!r.id && !['nota', 'subtotale', 'sconto'].includes(r.item_category) && !r.progressione_dati ? {
          quantity: r.quantity > 0 ? r.quantity : null,
          unit_price: r.unit_price > 0 ? r.unit_price : null,
          prezzo_acquisto: r.prezzo_acquisto > 0 ? r.prezzo_acquisto : null,
          progressione_dati: progressioneIniziale({
            quantita: r.quantity > 0 ? r.quantity : null,
            vendita: r.unit_price > 0 ? r.unit_price : null,
            ...(canViewImpresa ? { costo: r.prezzo_acquisto > 0 ? r.prezzo_acquisto : null } : {}),
          }),
        } : {}),
      });
    });
  }, [canViewImpresa]);
  const [importaComputo, setImportaComputo] = useState(false);
  const [discountPercent, setDiscountPercent] = useState(0);
  // Prezzo scritto a mano (21/09/2026): sostituisce la somma delle righe per
  // chi usa il builder per il documento ma non carica il listino. L'IVA qui è
  // per riga (aliquote miste): serve un'aliquota esplicita solo per questo caso.
  const [prezzoManuale, setPrezzoManuale] = useState<number | null>(null);
  const [prezzoManualeIvaPct, setPrezzoManualeIvaPct] = useState<number | null>(null);
  // IVA mista a mano sul prezzo dell'offerta: le due quote 10%/22% (come la
  // commessa). null = aliquota unica (prezzoManualeIvaPct).
  const [prezzoManualeIvaMista, setPrezzoManualeIvaMista] = useState<QuoteIvaMistaDraft | null>(null);
  // FASE 11 Serramentisti — Margine Lordo Atteso:
  // provvigione commerciale (%) da sottrarre al margine in preview.
  // Sessione-only, non persistita in DB (preview calcolo per il venditore).
  const [provvigionePct, setProvvigionePct] = useState<number>(0);

  // P03: Search dialog
  const [searchOpen, setSearchOpen] = useState(false);
  const [catalogTarget,setCatalogTarget]=useState<number|null>(null);
  const [misureAperte,setMisureAperte]=useState<ReadonlySet<number>>(()=>new Set());
  const [smaltimentoAsk, setSmaltimentoAsk] = useState<{ parentIdx: number } | null>(null);

  // IMP09: Bundle dialog
  const [bundleOpen, setBundleOpen] = useState(false);
  // Anteprima del PDF VERO (edge generate-quote-pdf), non del mock statico.
  const [scaricato, setScaricato] = useState(0);
  const [anteprimaPdf, setAnteprimaPdf] = useState<{ blob: Blob; path?: string; quoteId: string } | null>(null);
  const [anteprimaLoading, setAnteprimaLoading] = useState(false);
  // Dopo l'anteprima di un preventivo NUOVO si passa in modifica: un secondo
  // salvataggio dalla rotta /nuovo creerebbe un doppione.
  const [pendingEditNavId, setPendingEditNavId] = useState<string | null>(null);
  const [partialQuoteId, setPartialQuoteId] = useState<string | null>(null);
  const newQuoteCompletedRef = useRef(false);
  const draftHandedOffRef = useRef(false);
  // Solo gli id creati da questa istanza possono riprendere il salvataggio
  // parziale usando la versione già verificata, senza creare un doppione.
  const createdQuoteRef = useRef<string | null>(null);
  // Sprint A — Preventivatore Unificato: dialog a 3 stadi dietro feature flag
  // `PREVENTIVATORE_UNIFIED_V1`. Quando ON sostituisce il cluster di 5 bottoni
  // (Listino / Bundle / Serramento / Riga libera / Altro) con un unico
  // entry point "+ Aggiungi voce" che apre la macchina a stati
  // Macrocategoria → Prodotto → Configura.
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [vociContrattoOpen, setVociContrattoOpen] = useState(false);
  const [addItemTab, setAddItemTab] = useState<"prodotti" | "manodopera" | "servizi">("prodotti");
  const preventivatoreUnifiedOn = isPreventivatoreUnifiedOn();

  // Step 2: Documents + PDF settings
  const [selectedMaterials, setSelectedMaterials] = useState<string[]>([]);
  // Ponte render→preventivo: arriva da `?render_url=…` (wizard render) o dal
  // preventivo esistente. Se presente, il PDF esce con la pagina finale
  // "Anteprima render AI".
  const [renderUrl, setRenderUrl] = useState<string | null>(() => isEdit ? null : searchParams.get("render_url"));
  const [renderSessionId, setRenderSessionId] = useState<string | null>(() => isEdit ? null : searchParams.get("render_session_id"));
  // Foto di partenza del render scelto: serve al confronto prima/dopo, che è
  // la cosa che convince il cliente più del render da solo.
  const [renderOriginalUrl, setRenderOriginalUrl] = useState<string | null>(null);
  const [sceltaRenderOpen, setSceltaRenderOpen] = useState(false);

  // Riaprendo un preventivo salvato si conosce la sessione del render ma non la
  // foto di partenza: si recupera, così il confronto prima/dopo c'è anche qui e
  // non solo appena scelto.
  const { data: fotoPartenza } = useQuery({
    queryKey: ["render-foto-partenza", renderSessionId],
    enabled: !!renderSessionId && !renderOriginalUrl,
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("render_sessions")
        .select("original_photo_url")
        .eq("id", renderSessionId!)
        .maybeSingle();
      return (data?.original_photo_url as string | null) ?? null;
    },
  });
  const fotoPrima = renderOriginalUrl ?? fotoPartenza ?? null;
  const [pdfPrezziRiga, setPdfPrezziRiga] = useState(true);
  const [pdfSoloTotale, setPdfSoloTotale] = useState(false);
  const [pdfSconti, setPdfSconti] = useState(false);
  const [pdfImmagini, setPdfImmagini] = useState(true);
  const [pdfSchedeTecniche, setPdfSchedeTecniche] = useState(false);
  const [pdfFirma, setPdfFirma] = useState(true);
  // MP-preventivi-v2: nuovi flag PDF (misure, attributi, note, condizioni, watermark, copia).
  const [pdfMisure, setPdfMisure] = useState(true);
  const [pdfAttributi, setPdfAttributi] = useState(true);
  const [pdfNoteCliente, setPdfNoteCliente] = useState(true);
  const [pdfCondizioni, setPdfCondizioni] = useState(true);
  // Le condizioni contrattuali riscritte per QUESTO preventivo (27/10/2026): null = quelle del modello.
  const [condizioniTesto, setCondizioniTesto] = useState<string | null>(null);
  /** Il contratto scelto per questo preventivo, o la versione fissata quando è partito. */
  const [condizioniOrigine, setCondizioniOrigine] = useState<Record<string, unknown> | null>(null);
  const condizioniFissate = useCondizioniFissate(condizioniOrigine);
  const [pdfWatermarkText, setPdfWatermarkText] = useState<string>("");
  const [pdfCopiaDestinatario, setPdfCopiaDestinatario] = useState<string>("cliente");

  // Template
  const { templates, defaultTemplate } = useQuoteTemplates();
  // Il preventivatore standard deve proporre solo offerte complete. I template
  // di tipo copertina/condizioni/prodotto/sezione sono componenti avanzati e
  // non devono poter diventare, per errore, l'aspetto dell'intero PDF.
  const offerTemplates = useMemo(
    () => templates.filter((template) => ((template.kind as string | undefined) ?? "offerta") === "offerta"),
    [templates],
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});
  // Mobile: lo step Cliente aveva 18 campi in colonna. Pagamento e dettagli lavoro
  // restano disponibili, ma chiusi finché non servono.
  const [dettagliLavoroAperti, setDettagliLavoroAperti] = useState(false);

  // Derive the default until a manual choice or restored quote supplies one.
  const modelloComune = !localEditor && !isEdit && !modelloDocumento.isLoading
    ? modelloDocumento.data?.modello.modelloOffertaId : null;
  const defaultTemplateId = offerTemplates.some(template => template.id === modelloComune)
    ? modelloComune : (defaultTemplate?.id ?? offerTemplates[0]?.id ?? null);
  const effectiveSelectedTemplateId = offerTemplates.some(template => template.id === selectedTemplateId)
    ? selectedTemplateId : defaultTemplateId;
  const selectedTemplate =
    offerTemplates.find((t) => t.id === effectiveSelectedTemplateId) ?? defaultTemplate;
  const [layoutOverride, setLayoutOverride] = useState<QuoteTemplateLayout | null>(null);
  const archivioCondizioni = useCondizioniArchivio();
  const effectiveTemplate = resolveQuoteTemplatePreview(layoutOverride
    ? { ...selectedTemplate, layout: layoutOverride }
    : (selectedTemplate ?? {}), templates, effectiveCompany?.brand_primary_color);
  // Le condizioni che il cliente leggerà: quelle riscritte per questo preventivo, se ci sono, altrimenti quelle
  // del modello. Da qui passano l'anteprima e i campi da compilare ({{…}}), così dicono quello che dirà il PDF.
  // Dal 07/11/2026 il PDF le prende da «Contratti e condizioni» (modello associato all'offerta, poi il
  // predefinito): i campi da compilare ({{contratto.…}}) si leggono dallo STESSO testo, altrimenti il
  // preventivo non chiederebbe un campo che il PDF poi pretende («Completa i dati contrattuali»).
  const dallArchivio = useMemo(() => {
    const perPreventivi = archivioCondizioni.modelli.filter((m) => m.attivo && m.ambito === "preventivo");
    if (condizioniFissate) return htmlDelModello({ clausole: (condizioniFissate.clausole ?? []) as ModelloCondizioni["clausole"] });
    const modello = perPreventivi.find((m) => m.id === effectiveTemplate.condizioni_modello_id)
      ?? perPreventivi.find((m) => m.predefinito) ?? null;
    return modello ? htmlDelModello(modello) : null;
  }, [archivioCondizioni.modelli, effectiveTemplate.condizioni_modello_id, condizioniFissate]);
  const condizioniEffettive = haTesto(condizioniTesto) ? condizioniTesto : (dallArchivio ?? effectiveTemplate.contractual_terms_text);
  // Quando vengono dall'archivio sono un testo solo: i termini legali del modello non si aggiungono (come nel PDF).
  const legaliEffettivi = !haTesto(condizioniTesto) && dallArchivio ? null : effectiveTemplate.legal_terms_text;
  const contractFields = pdfCondizioni ? campiContratto(condizioniEffettive, legaliEffettivi) : [];
  // Nessun campo è obbligatorio: si ferma solo un valore scritto male (una data o un numero impossibile).
  const datiNotiContratto = { cantiere_indirizzo: indirizzoLavori };
  const valoriContratto = valoriConNoti(templateValues, datiNotiContratto);
  const contractErrors = erroriCampiContratto(contractFields, valoriContratto);
  const contractPreviewValues = valoriPerIlDocumento(`${condizioniEffettive ?? ""}\n${legaliEffettivi ?? ""}`, valoriContratto);

  // P03: load impostazioni, tariffe, articoli, categorie
  const {
    impostazioni,
    tariffe,
    articoli,
    categorie,
    calcolaPrezzoProdotto,
    calcolaTariffaAutomatica,
  } = usePreventivoCosti(companyId);
  // Con tariffe al km nel listino la distanza del cantiere serve sempre: è la
  // quantità delle loro righe (05/10/2026).
  const haTariffeAlKm = useMemo(() => tariffe.some((t) => unitaTariffa(t) === "km"), [tariffe]);

  // FASE 7.3: sconti quantità e bundle suggestions
  const { data: scontiQuantita = [] } = useScontiQuantita(companyId);
  const { data: bundles = [] } = useBundleProdotti(companyId);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(new Set());

  // Listino prodotti: usato per le mappe lookup immagini/thumbnail riga (sotto).
  const { families: articleFamilies } = useFamilies();
  // Il rilievo per posizioni ha senso solo per chi vende serramenti.
  const haSerramenti = useMemo(
    () => articleFamilies.some((f) => (f.vertical ?? "").startsWith("serrament")),
    [articleFamilies],
  );
  const [rilievoOpen, setRilievoOpen] = useState(false);

  // MP-preventivi-v2: mappe lookup immagini prodotto (thumbnail riga).
  // Le foto vengono lette dinamicamente dal listino, cosi` se aggiorni
  // l'immagine del prodotto si riflette su tutti i preventivi.
  const articleImageMap = useMemo(() => {
    const m = new Map<string, string | null>();
    articoli.forEach((a) => m.set(a.id, (a as { immagine_url?: string | null }).immagine_url ?? null));
    return m;
  }, [articoli]);
  const familyImageMap = useMemo(() => {
    const m = new Map<string, string | null>();
    articleFamilies.forEach((f) => m.set(f.id, (f as { immagine_url?: string | null }).immagine_url ?? null));
    return m;
  }, [articleFamilies]);
  const resolveItemImage = useCallback(
    (it: QuoteItemPro): string | null => {
      if (it.image_url) return it.image_url;
      if (it.article_template_id) return articleImageMap.get(it.article_template_id) ?? null;
      if (it.family_id) return familyImageMap.get(it.family_id) ?? null;
      return null;
    },
    [articleImageMap, familyImageMap],
  );
  // Lookup assi famiglia: { familyId → { axisCode → { label, valueMap: { valueId → label } } } }
  const familyAxesMap = useMemo(() => {
    const m = new Map<string, Map<string, { label: string; valueMap: Map<string, string> }>>();
    articleFamilies.forEach((f) => {
      const axesMap = new Map<string, { label: string; valueMap: Map<string, string> }>();
      const axes = (f as { axes?: Array<{ codice: string; nome: string; values?: Array<{ id: string; label: string }> }> }).axes ?? [];
      axes.forEach((ax) => {
        const valueMap = new Map<string, string>();
        (ax.values ?? []).forEach((v) => valueMap.set(v.id, v.label));
        axesMap.set(ax.codice, { label: ax.nome, valueMap });
      });
      m.set(f.id, axesMap);
    });
    return m;
  }, [articleFamilies]);
  const formatAxisEntry = useCallback(
    (familyId: string | null | undefined, code: string, valueId: string): { label: string; value: string } => {
      if (!familyId) return { label: code, value: valueId };
      const axes = familyAxesMap.get(familyId);
      const axis = axes?.get(code);
      if (!axis) return { label: code, value: valueId };
      return { label: axis.label, value: axis.valueMap.get(valueId) ?? valueId };
    },
    [familyAxesMap],
  );

  // Applicare i default una sola volta: un refetch non deve cancellare le scelte.
  const pdfDefaultsAppliedRef = useRef(false);
  useEffect(() => {
    if (!pdfDefaultsAppliedRef.current && impostazioni && Object.keys(impostazioni).length > 0 && !isEdit && !modelloDocumento.isLoading) {
      pdfDefaultsAppliedRef.current = true;
      setPdfPrezziRiga(impostazioni.pdf_mostra_prezzi_per_riga ?? true);
      setPdfSoloTotale(modelloDocumento.data?.salvato && modelloDocumento.data.modello.sezioni.lavorazioni === false ? true : impostazioni.pdf_mostra_solo_totale ?? false);
      setPdfSconti(impostazioni.pdf_mostra_sconti ?? false);
      setPdfImmagini(impostazioni.pdf_mostra_immagini ?? true);
      setPdfSchedeTecniche(impostazioni.pdf_includi_schede_tecniche ?? false);
      setPdfFirma(modelloDocumento.data?.salvato ? modelloDocumento.data.modello.mostraFirma && modelloDocumento.data.modello.sezioni.firme : impostazioni.firma_digitale_abilitata ?? true);
      // MP-preventivi-v2: nuovi flag (default da preventivo_impostazioni)
      const imp = impostazioni as Record<string, unknown>;
      setPdfMisure((imp.pdf_mostra_misure as boolean | undefined) ?? true);
      setPdfAttributi((imp.pdf_mostra_attributi as boolean | undefined) ?? true);
      setPdfNoteCliente((imp.pdf_mostra_note_cliente as boolean | undefined) ?? true);
      setPdfCondizioni(modelloDocumento.data?.salvato && modelloDocumento.data.modello.sezioni.contrattuali === false ? false : (imp.pdf_mostra_condizioni as boolean | undefined) ?? true);
      setPdfWatermarkText((imp.pdf_watermark_text as string | undefined) ?? "");
      setPdfCopiaDestinatario((imp.pdf_copia_destinatario as string | undefined) ?? "cliente");
    }
  }, [impostazioni, isEdit, modelloDocumento.isLoading, modelloDocumento.data]);

  // Load contacts
  const { data: contacts = [] } = useQuery({
    queryKey: ["marketing-contacts", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select(CONTACT_SELECT)
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        // Lista d'apertura: i contatti toccati di recente. Il resto si trova
        // scrivendo nel campo (ricerca sul server).
        .order("last_activity_at", { ascending: false, nullsFirst: false })
        .limit(40);
      if (error) throw error;
      return data;
    },
  });

  // Load PDF materials
  const { data: materials = [] } = useQuery({
    queryKey: ["quote-pdf-materials", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_pdf_materials")
        .select("*")
        .eq("company_id", companyId!)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
  });

  // Load existing quote if editing
  const { data: existingQuote, isLoading: quoteLoading, isError: quoteError } = useQuery({
    queryKey: queryKeys.quotes.detail(id),
    enabled: isEdit && !!companyId,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quotes")
        .select(campiPreventivoUfficio)
        .eq("id", id!)
        .eq("company_id", companyId!)
        .single();
      if (error) throw error;
      return { ...data, signature_token: null as string | null, signed_by_ip: null as string | null };
    },
  });

  const { data: existingItemsData, isSuccess: existingItemsLoaded } = useQuery({
    queryKey: [...queryKeys.quotes.items(id),companyId,user?.id,canEditCostProgression],
    enabled: isEdit,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_items")
        .select("*")
        .eq("quote_id", id!)
        .order("sort_order");
      if (error) throw error;
      const stati=canEditCostProgression&&companyId ? await leggiStatiCostiProgressivi(companyId,"preventivo",id!) : {};
      return data?.map(r=>{const extra=r as unknown as {analisi_riga_id?:string;progressione_dati?:unknown};const p=leggiProgressione(extra.progressione_dati),costo=stati[extra.analisi_riga_id??r.id];return p&&costo?{...r,progressione_dati:{...p,costo}}:r;});
    },
  });

  const existingItems = useMemo(() => existingItemsData ?? [], [existingItemsData]);

  const { data: existingAttachmentsData, isSuccess: existingAttachmentsLoaded } = useQuery({
    queryKey: queryKeys.quotes.attachments(id),
    enabled: isEdit,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_pdf_attachments")
        .select("material_id")
        .eq("quote_id", id!)
        .order("sort_order");
      if (error) throw error;
      return data.map((a) => a.material_id);
    },
  });

  const existingAttachments = useMemo(() => existingAttachmentsData ?? [], [existingAttachmentsData]);

  // P1-4: idratazione form delegata a useQuoteFormHydration hook.
  // Prima era un blocco inline di ~50 righe con cast `as unknown as {...}`.
  // Il cast era necessario perché i campi extra (tipo_lavoro, km_cantiere,
  // opzioni PDF, template_layout_override — migration
  // 20260324200*_preventivo_pro_v2) non sono nei types generated Supabase.
  // Ora il tipo QuoteExtraFields è esplicito nel hook e testabile.
  useQuoteFormHydration(existingQuote as ExistingQuoteForHydration | null | undefined, {
    setContactId,
    setClientName,
    setClientEmail,
    setClientPhone,
    setClientCompany,
    setClientAddress,
    setClientFiscalCode,
    setClientVatNumber,
    setClientTipo: setTipoClienteScelto,
    setCronoprogramma: (v: unknown) => setCronoprogramma(leggiCronoprogramma(v)),
    setClientCodiceUnivoco,
    setTitle,
    setDescription,
    setValidityDays,
    setNotes,
    setInternalNotes,
    setDiscountPercent,
    setPrezzoManuale,
    setPrezzoManualeIvaPct,
    setPrezzoManualeIvaMista,
    setSelectedTemplateId,
    setTipoLavoro,
    setIndirizzoLavori,
    setPianoInstallazione,
    setKmCantiere,
    setPdfPrezziRiga,
    setPdfSoloTotale,
    setPdfSconti,
    setPdfImmagini,
    setPdfSchedeTecniche,
    setPdfFirma,
    setLayoutOverride: (value) => setLayoutOverride(
      value === "classic" || value === "modern" || value === "minimal" || value === "bold" ? value : null,
    ),
    setPaymentMethod,
    setPaymentPhases,
    setBonusLines,
  });

  // Una bozza senza email la prende dalla scheda del cliente, dove può essere stata aggiunta dopo.
  const legamiSenzaEmail = isEdit && existingQuote && !existingQuote.client_email && ["bozza", "draft"].includes(existingQuote.status || "")
    ? existingQuote as { customer_id?: string | null; contact_id?: string | null }
    : null;
  const { data: emailDallaScheda } = useQuery({
    queryKey: ["quote-email-scheda", companyId, legamiSenzaEmail?.customer_id ?? null, legamiSenzaEmail?.contact_id ?? null],
    enabled: !!companyId && !!(legamiSenzaEmail?.customer_id || legamiSenzaEmail?.contact_id),
    queryFn: () => emailClientePreventivo(companyId!, legamiSenzaEmail!),
  });
  useEffect(() => {
    if (emailDallaScheda) setClientEmail((scritta) => scritta || emailDallaScheda);
  }, [emailDallaScheda]);

  /**
   * La versione del preventivo che questa pagina ha davanti.
   *
   * Serve a non sovrascrivere il lavoro di un collega: due venditori sullo
   * stesso preventivo è la norma, non un caso limite. Si fissa al primo
   * caricamento e si aggiorna a ogni salvataggio riuscito.
   */
  const versioneCaricataRef = useRef<string | null>(null);

  // Preventivi V2 — hydrate salesperson + approval status (fuori dal hook legacy)
  useEffect(() => {
    if (!existingQuote) return;
    if (versioneCaricataRef.current === null) {
      versioneCaricataRef.current = (existingQuote as { updated_at?: string | null }).updated_at ?? null;
    }
  }, [existingQuote]);
  useQuoteInputHydration(existingQuote, (quote) => {
    if (!quote) return;
    const q = quote as unknown as {
      salesperson_id: string | null;
      approval_status: "not_required" | "pending" | "approved" | "rejected" | "counter_proposed" | null;
      sede_id?: string | null;
    };
    if (q.salesperson_id !== undefined) setSalespersonId(q.salesperson_id);
    if (q.approval_status) setApprovalStatus(q.approval_status);
    // v8.6.42 — hydrate sede_id (analytics per sede)
    if (q.sede_id !== undefined) setSedeId(q.sede_id);
  });

  // MP-preventivi-v2: hydrate PDF override da quote esistente (edit mode)
  useQuoteInputHydration(existingQuote, (quote) => {
    if (!quote || !isEdit) return;
    const q = quote as unknown as Record<string, unknown>;
    const custom = q.custom_field_values as Record<string, unknown> | null;
    setTemplateValues(leggiValoriContratto(custom?._template_values));
    if (q.pdf_mostra_prezzi_per_riga != null) setPdfPrezziRiga(q.pdf_mostra_prezzi_per_riga as boolean);
    if (q.pdf_mostra_solo_totale != null) setPdfSoloTotale(q.pdf_mostra_solo_totale as boolean);
    if (q.pdf_mostra_sconti != null) setPdfSconti(q.pdf_mostra_sconti as boolean);
    if (q.pdf_mostra_immagini != null) setPdfImmagini(q.pdf_mostra_immagini as boolean);
    if (q.pdf_includi_schede_tecniche != null) setPdfSchedeTecniche(q.pdf_includi_schede_tecniche as boolean);
    if (q.pdf_mostra_misure != null) setPdfMisure(q.pdf_mostra_misure as boolean);
    if (q.pdf_mostra_attributi != null) setPdfAttributi(q.pdf_mostra_attributi as boolean);
    if (q.pdf_mostra_note_cliente != null) setPdfNoteCliente(q.pdf_mostra_note_cliente as boolean);
    if (q.pdf_mostra_condizioni != null) setPdfCondizioni(q.pdf_mostra_condizioni as boolean);
    if (typeof q.condizioni_testo === "string" || q.condizioni_testo === null) setCondizioniTesto((q.condizioni_testo as string | null) || null);
    setCondizioniOrigine((q.condizioni_origine ?? null) as Record<string, unknown> | null);
    if (typeof q.pdf_watermark_text === "string") setPdfWatermarkText(q.pdf_watermark_text);
    if (typeof q.pdf_copia_destinatario === "string") setPdfCopiaDestinatario(q.pdf_copia_destinatario);
    if (typeof q.render_url === "string" && q.render_url) {
      setRenderUrl(q.render_url);
      setRenderSessionId((q.render_session_id as string | null) ?? null);
    }

    // Hydrate finanziamento se presente
    if (q.financing_table_id && q.financing_num_installments && q.financing_monthly_rate != null) {
      setFinancingProposal({
        table_id: q.financing_table_id as string,
        amount: Number(q.financing_amount ?? 0),
        num_installments: Number(q.financing_num_installments),
        monthly_rate: Number(q.financing_monthly_rate),
        total_due: Number(q.financing_total_due ?? 0),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        calculation: (q.financing_calculation_json as any) ?? {
          importo_richiesto: Number(q.financing_amount ?? 0),
          numero_rate: Number(q.financing_num_installments),
          modalita: "esatto",
          importo_rata: Number(q.financing_monthly_rate),
          importo_totale_dovuto: Number(q.financing_total_due ?? 0),
        },
      });
    }
  });

  // Edit mode: se il preventivo non si carica (id errato / RLS), non lasciare un form
  // vuoto "fantasma" → avvisa l'utente e torna alla lista (niente dead-end silenzioso).
  useEffect(() => {
    if (isEdit && quoteError) {
      toast.error(tr("Preventivo non trovato o non più accessibile."));
      navigate(listaPreventivi);
    }
  }, [isEdit, quoteError, navigate, tr, listaPreventivi]);

  // Fetch lista commerciali attivi (per picker)
  const { data: salespeople = [] } = useQuery({
    queryKey: ["salespeople-active-for-quote", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salespeople")
        .select("id, first_name, last_name, compensation_mode")
        .eq("company_id", companyId!)
        .eq("is_active", true)
        .order("last_name");
      if (error) throw error;
      return data as Array<{ id: string; first_name: string; last_name: string; compensation_mode: string | null }>;
    },
  });

  const loadedItems = useMemo(() => ({ rows: existingItems, custom: existingQuote?.custom_field_values }),
    [existingItems, existingQuote?.custom_field_values]);
  useQuoteInputHydration(loadedItems, ({ rows, custom }) => {
    if (rows.length > 0) {
      setItems(
        rows.map((i, posizione): QuoteItemPro => {
          // Una riga «Sconto» salvata in positivo (prima del 05/10/2026) torna in negativo.
          return normalizzaRigaSconto<QuoteItemPro>(rileggiMisurePreventivo({
            id: i.id,
            analisi_riga_id:(i as unknown as {analisi_riga_id?:string}).analisi_riga_id??i.id,
            progressione_dati:leggiProgressione((i as unknown as {progressione_dati?:unknown}).progressione_dati),
            provenienza_prezzo:leggiProvenienzaPrezzo((i as unknown as {provenienza_prezzo?:unknown}).provenienza_prezzo),
            item_type: i.item_type === "service" ? "service" : "product",
            item_category: (i.item_category || "prodotto") as QuoteItemPro["item_category"],
            name: i.name,
            description: i.description || "",
            quantity: i.quantity,
            unit_price: i.unit_price,
            discount_percent: i.discount_percent || 0,
            vat_rate: i.vat_rate,
            unit_of_measure: i.unit_of_measure || "pz",
            sort_order: i.sort_order,
            article_template_id: i.article_template_id,
            tariffa_id: i.tariffa_id || null,
            prezzo_acquisto: i.prezzo_acquisto ?? 0,
            mostra_nel_pdf: i.mostra_nel_pdf ?? true,
            is_optional: i.is_optional ?? false,
            misura_x: i.misura_x ?? null,
            misura_y: i.misura_y ?? null,
            family_id: i.family_id ?? null,
            axis_selections: (i.axis_selections as Record<string, string> | null) ?? null,
            // STEP 6 Serramenti Avanzati
            supplier_catalog_id: i.supplier_catalog_id ?? null,
            supplier_product_line_id: i.supplier_product_line_id ?? null,
            computo_voce_id: i.computo_voce_id ?? null,
            // Sprint A §4.9 — Preventivatore Unificato (posa legata).
            // Rileggiamo `parent_item_id` persistito per riabilitare il
            // DELETE cascade + QUANTITY sync anche in modalità edit. Al
            // salvataggio la RPC ricostruisce i legami SOLO dai temp id: dalle
            // righe rilette si rifanno dagli id, o la posa perdeva il prodotto.
            parent_item_id: (i as { parent_item_id?: string | null }).parent_item_id ?? null,
            client_temp_id: i.id,
            parent_temp_id: (i as { parent_item_id?: string | null }).parent_item_id ?? null,
          }, posizione, custom));
        })
      );
    }
  });

  useQuoteInputHydration(existingAttachments, (attachments) => {
    if (attachments.length > 0) setSelectedMaterials(attachments);
  });

  // ── Cliente passato dalla scheda cliente (?customer_id) ───────────────────
  // "Nuovo preventivo" dalla scheda cliente passava l'identificativo del cliente
  // e questa pagina leggeva solo `contact_id`: si arrivava al preventivo vuoto e
  // si ridigitava il cliente da cui si era appena usciti.
  // Un cliente d'anagrafica può avere un contatto marketing collegato
  // (`profiles.marketing_contact_id`) oppure no: nel primo caso selezioniamo
  // quello, nel secondo compiliamo i campi cliente coi suoi dati.
  const customerIdDaUrl = searchParams.get("customer_id");
  const { data: clienteDaUrl } = useQuery({
    queryKey: ["quote-prefill-customer", customerIdDaUrl, companyId],
    enabled: !isEdit && !!customerIdDaUrl && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select(
          "id, first_name, last_name, email, phone, business_name, address, city, province, postal_code, fiscal_code, vat_number, marketing_contact_id"
        )
        .eq("id", customerIdDaUrl!)
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Il committente del preventivo (10/11/2026): quello arrivato dalla scheda o quello salvato. Se ha un contratto
  // in corso, «Dal contratto» mette nel preventivo le voci del suo listino.
  const clienteDelPreventivo = isEdit
    ? ((existingQuote as { customer_id?: string | null } | undefined)?.customer_id ?? null)
    : (clienteDaUrl?.id ?? null);
  // Il cliente o committente dell'anagrafica collegato (14/11/2026): prima si leggeva soltanto e nessun
  // salvataggio scriveva `customer_id`. Ora si sceglie dal popup «Seleziona cliente» (anche per partita IVA),
  // si salva e riaprendo si ritrova. `undefined` = nessuna scelta in questa pagina: vale quello salvato.
  const [customerIdScelto, setCustomerIdScelto] = useState<string | null | undefined>(undefined);
  const customerId = customerIdScelto !== undefined ? customerIdScelto : clienteDelPreventivo;
  const { data: listinoCommittente, isError: erroreListino } = useListinoCommittente(customerId, companyId);
  const vociDalContratto = erroreListino ? [] : listinoCommittente?.tariffe ?? [];

  const applyContact = (c: ContactOption) => {
    setContactId(c.id);
    setClientName(`${c.first_name || ""} ${c.last_name || ""}`.trim());
    setClientEmail(c.email || "");
    setClientPhone(c.phone || "");
    setClientCompany(c.company_name || "");
    setClientFiscalCode(c.fiscal_code || "");
    setClientVatNumber(c.vat_number || "");
    setTipoClienteScelto(null);
    const addressParts = [c.address, c.postal_code, c.city, c.province].filter(Boolean);
    if (addressParts.length > 0) setClientAddress(addressParts.join(", "));
  };
  // Manual selection is an event; URL selections are query data adopted once.
  const handleContactSelect = async (cId: string) => {
    setContactId(cId);
    let c: ContactOption | undefined = contacts.find(x => x.id === cId);
    if (!c && companyId) {
      const { data } = await supabase.from("marketing_contacts").select(CONTACT_SELECT)
        .eq("id", cId).eq("company_id", companyId).maybeSingle();
      c = (data as ContactOption | null) ?? undefined;
    }
    if (c) applyContact(c);
  };
  const prefillContactId = searchParams.get("contact_id") || clienteDaUrl?.marketing_contact_id;
  const { data: prefillContact } = useQuery({
    queryKey: ["quote-prefill-contact", companyId, prefillContactId],
    enabled: !isEdit && customerIdScelto === undefined && !!companyId && !!prefillContactId,
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_contacts").select(CONTACT_SELECT)
        .eq("id", prefillContactId!).eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      return data as ContactOption | null;
    },
  });
  useQuoteInputHydration(prefillContact, (contact) => {
    if (!isEdit && contact && !contactId && customerIdScelto === undefined) applyContact(contact);
  });

  // «Seleziona cliente» (14/11/2026): un contatto del CRM si collega come prima (`contact_id`); un cliente o
  // committente dell'anagrafica si collega con `customer_id` e ne copia i dati. Una scelta toglie l'altra.
  const handleClienteScelto = (scelto: ClienteScelto) => {
    if (scelto.origine === "contatto") {
      setCustomerIdScelto(null);
      void handleContactSelect(scelto.id);
      return;
    }
    setContactId(null);
    setCustomerIdScelto(scelto.id);
    setClientName([scelto.nome, scelto.cognome].filter(Boolean).join(" "));
    setClientEmail(scelto.email ?? "");
    setClientPhone(scelto.telefono ?? "");
    setClientCompany(scelto.ragioneSociale ?? "");
    setClientFiscalCode(scelto.codiceFiscale ?? "");
    setClientVatNumber(scelto.partitaIva ?? "");
    setTipoClienteScelto(tipoDaScelta(scelto));
    const indirizzo = [scelto.indirizzo, scelto.cap, scelto.citta, scelto.provincia].filter(Boolean).join(", ");
    if (indirizzo) setClientAddress(indirizzo);
  };

  useQuoteInputHydration(clienteDaUrl, (cliente) => {
    if (isEdit || !cliente || contactId || customerIdScelto !== undefined || cliente.marketing_contact_id) return;
    const dati = datiClienteDaProfilo(cliente);
    if (dati.clientName) setClientName(dati.clientName);
    if (dati.clientEmail) setClientEmail(dati.clientEmail);
    if (dati.clientPhone) setClientPhone(dati.clientPhone);
    if (dati.clientCompany) setClientCompany(dati.clientCompany);
    if (dati.clientFiscalCode) setClientFiscalCode(dati.clientFiscalCode);
    if (dati.clientVatNumber) setClientVatNumber(dati.clientVatNumber);
    if (dati.clientAddress) setClientAddress(dati.clientAddress);
  });


  // Items management
  // IVA per le righe nuove che non dipendono da un prodotto (un preventivo al
  // 10% non deve nascere con una riga al 22% in mezzo): la più usata tra i
  // prodotti, poi tra le altre voci, poi quella del prezzo scritto a mano,
  // infine 22 (ivaVoceNuova, 05/10/2026).
  const ivaPredefinita = (): number => ivaVoceNuova(items, prezzoManualeIvaPct);
  // Una voce legata a un prodotto (posa automatica, smaltimento) ha l'IVA di
  // quel prodotto: prima prendeva la più usata nel preventivo, e a preventivo
  // vuoto la posa di un serramento al 10% nasceva al 22%.
  const ivaDelProdotto = (prodotto: QuoteItemPro | undefined): number => {
    const iva = prodotto?.vat_rate == null ? NaN : Number(prodotto.vat_rate);
    return prodotto?.item_category === "prodotto" && Number.isFinite(iva) ? iva : ivaPredefinita();
  };

  const addItemPro = (category: string) => {
    setItems((prev) => [
      ...prev,
      {
        item_type: category === "prodotto" ? "product" : "service",
        item_category: category,
        name: "",
        description: "",
        quantity: 1,
        unit_price: 0,
        discount_percent: 0,
        vat_rate: ivaPredefinita(),
        unit_of_measure: category === "posa" ? "corpo" : "pz",
        sort_order: prev.length,
        prezzo_acquisto: 0,
        mostra_nel_pdf: true,
        is_optional: false,
      } as QuoteItemPro,
    ]);
  };

  // Quantità e prezzi della riga nuova di una tariffa (05/10/2026). Al km la
  // quantità sono i km — la distanza del cantiere, se c'è — e il prezzo è
  // quello al km: «45 km × 0,80 €». Prima la riga nasceva «1 × (prezzo ×
  // distanza)», e senza distanza a 0 € senza dirlo.
  const prezziRigaTariffa = (tariffa: TariffaPro) => {
    const { quantita, mancaDistanza } = quantitaInizialeTariffa(tariffa, kmCantiere);
    if (mancaDistanza) {
      toast.info(tr("«{nome}» è al km: scrivi la distanza del cantiere nei dati del preventivo, oppure i km nella quantità della riga.", { nome: String(tariffa.nome ?? "") }));
    }
    // Prezzo e costo di UNA unità (un km, un'ora, il prezzo a corpo): la quantità li moltiplica.
    const unita = calcolaTariffaAutomatica(tariffa, 1, pianoInstallazione);
    return { quantity: quantita, unit_price: unita.prezzo_vendita, prezzo_acquisto: unita.prezzo_acquisto };
  };

  const addTariffa = (tariffa: TariffaPro, category: string, quantita?: number, prezzoVendita?: number) => {
    const riga = prezziRigaTariffa(tariffa);
    setItems((prev) => [
      ...prev,
      {
        item_type: "service",
        item_category: category,
        name: tariffa.nome,
        description: descrizioneCommerciale(tariffa.descrizione),
        quantity: unitaTariffa(tariffa) === "a_corpo" ? 1 : quantita ?? riga.quantity,
        unit_price: prezzoVendita ?? riga.unit_price,
        discount_percent: 0,
        vat_rate: ivaPredefinita(),
        // L'unità con cui la tariffa si conta (unitaTariffa), non la legacy.
        unit_of_measure: unitaTariffa(tariffa),
        sort_order: prev.length,
        article_template_id: null,
        tariffa_id: tariffa.id,
        prezzo_acquisto: riga.prezzo_acquisto,
        mostra_nel_pdf: true,
        is_optional: false,
      } as QuoteItemPro,
    ]);
  };

  const addSmaltimento = (parentIdx: number) => {
    const tariffa = tariffe.find((t) => t.tipo === "smaltimento");
    if (tariffa) {
      const riga = prezziRigaTariffa(tariffa);
      setItems((prev) => [
        ...prev,
        {
          item_type: "service",
          item_category: "smaltimento",
          name: tariffa.nome,
          description: "",
          quantity: riga.quantity,
          unit_price: riga.unit_price,
          discount_percent: 0,
          // Lo smaltimento viene chiesto dopo un prodotto: ne prende l'IVA.
          vat_rate: ivaDelProdotto(items[parentIdx]),
          unit_of_measure: unitaTariffa(tariffa),
          sort_order: prev.length,
          article_template_id: null,
          tariffa_id: tariffa.id,
          prezzo_acquisto: riga.prezzo_acquisto,
          mostra_nel_pdf: true,
          is_optional: false,
          _parentIdx: parentIdx,
        } as QuoteItemPro,
      ]);
    }
    setSmaltimentoAsk(null);
  };

  // Aggiunge righe generate dall'AI nel preventivo
  const aggiungiSezione = async (
    _nomeSezione: string,
    righe: Array<{
      item_category: string;
      nome: string;
      descrizione: string;
      quantita: number;
      unita_misura: string;
      article_template_id: string | null;
      tariffa_id: string | null;
      misure_x_mm: number | null;
      misure_y_mm: number | null;
      unit_price?: number;
      is_posa_di?: string | null;
      // Addendum P2-04: se l'AI ha scelto una famiglia+config, propaga
      // al quote_items per persistenza.
      family_id?: string | null;
      axis_selections?: Record<string, string> | null;
    }>
  ) => {
    // Resolve cost prices and VAT for every row before updating state
    const contestoInserimento = `${companyId}:${id ?? "nuovo"}`;
    const resolved: QuoteItemPro[] = [];
    // Righe con l'IVA presa dal listino (articolo o famiglia): le altre la
    // ricevono in fondo, guardando i prodotti (05/10/2026).
    const ivaDalListino: boolean[] = [];
    const fuoriListino: string[] = [];

    // Famiglie scelte dall'AI e, per quelle a griglia, le celle della griglia.
    const famigliaDi = (familyId: string | null | undefined) =>
      familyId ? articleFamilies.find((f) => f.id === familyId) : undefined;
    const idGriglie = [...new Set(
      righe
        .map((r) => famigliaDi(r.family_id))
        .filter((f): f is NonNullable<typeof f> => f?.modalita_prezzo_base === "griglia")
        .map((f) => f.id),
    )];
    let griglie: Record<string, GridPoint[]> = {};
    if (idGriglie.length > 0) {
      try {
        griglie = await caricaGriglieFamiglie(idGriglie);
      } catch (e) {
        // Senza griglia resta il prezzo dell'AI e il costo manca: il margine lo dice.
        console.warn("[aggiungiSezione] griglie non caricate:", e);
      }
    }

    for (const r of righe) {
      let upv = r.unit_price ?? 0;
      let upa = 0;
      let vat_rate = ivaPredefinita();
      let ivaPropria = false;
      const quantita = r.quantita;
      let unitaRiga = r.unita_misura || "pz";

      const famiglia = famigliaDi(r.family_id);
      if (famiglia) {
        // Riga di famiglia (05/10/2026): IVA della famiglia e costo d'acquisto
        // dal listino, al netto degli sconti fornitore (calcolaPrezzoFamiglia),
        // come nel configuratore. Prima: l'IVA più usata nel preventivo e
        // costo 0, cioè il 100% di margine su quella riga.
        const ivaFamiglia = famiglia.vat_rate == null ? NaN : Number(famiglia.vat_rate);
        if (Number.isFinite(ivaFamiglia)) {
          vat_rate = ivaFamiglia;
          ivaPropria = true;
        }
        // Solo le varianti che si vedono con queste scelte (05/10/2026): una
        // variante «con monoblocco» scelta dall'AI su una finestra senza non
        // deve pesare sul prezzo, come nel configuratore.
        const pricing = calcolaPrezzoFamiglia(
          {
            family: conAssiVisibili(famiglia, r.axis_selections ?? {}),
            selections: r.axis_selections ?? {},
            larghezza_mm: r.misure_x_mm ?? undefined,
            altezza_mm: r.misure_y_mm ?? undefined,
            quantita: r.quantita || 1,
          },
          griglie[famiglia.id],
        );
        if (pricing.fuori_listino) {
          // Misura oltre la griglia: il prezzo dell'AI era quello di una finestra più piccola.
          upv = 0;
          fuoriListino.push(r.nome);
        } else {
          // Misure, griglia e ricarico sul costo: vale il listino di oggi, come
          // per gli articoli a mq/griglia qui sotto (il server prendeva la
          // cella più vicina e non applicava il ricarico).
          const ricalcola =
            famiglia.modalita_prezzo_base === "mq" ||
            famiglia.modalita_prezzo_base === "griglia" ||
            famiglia.prezzo_base_mode === "acquisto_markup";
          if ((ricalcola || upv === 0) && pricing.unit_price_vendita > 0) upv = pricing.unit_price_vendita;
        }
        upa = pricing.unit_price_acquisto;
      } else if (r.article_template_id) {
        const art = articoli.find((a) => a.id === r.article_template_id);
        if (art) {
          vat_rate = art.vat_rate ?? 22;
          ivaPropria = true;
          const mx = r.misure_x_mm ?? undefined;
          const my = r.misure_y_mm ?? undefined;
          const calc = await calcolaPrezzoProdotto(art, r.quantita, mx, my);
          const qty = r.quantita || 1;
          // Addendum P1-02: per modalità che dipendono da misure/listino dinamico
          // (mq/griglia) il calc client è autoritativo; l'upv eventualmente mandato
          // dall'AI potrebbe essere stale o inaccurato (nearest-neighbor vs exact).
          // Per pz/misura_libera invece l'upv AI è la volontà dell'utente.
          const modalita = art.modalita_prezzo ?? "pz";
          const forceRecalc = modalita === "mq" || modalita === "griglia";
          if (forceRecalc || upv === 0) {
            upv = qty > 0 ? calc.prezzo_vendita / qty : calc.prezzo_vendita;
          }
          upa = qty > 0 ? calc.prezzo_acquisto / qty : calc.prezzo_acquisto;
        }
      } else if (r.tariffa_id) {
        const tar = tariffe.find((t) => t.id === r.tariffa_id);
        if (tar) {
          // Quantity was explicitly reviewed in the AI panel: one kilometre
          // must remain one, not silently become the site's default distance.
          unitaRiga = unitaTariffa(tar);
          const qty = quantita || 1;
          const calc = calcolaTariffaAutomatica(tar, qty, pianoInstallazione);
          if (upv === 0) upv = qty > 0 ? calc.prezzo_vendita / qty : calc.prezzo_vendita;
          upa = qty > 0 ? calc.prezzo_acquisto / qty : calc.prezzo_acquisto;
        }
      }

      ivaDalListino.push(ivaPropria);
      resolved.push({
        item_type: r.item_category === "prodotto" ? "product" : "service",
        item_category: r.item_category,
        name: r.nome,
        description: r.descrizione ?? "",
        quantity: quantita,
        unit_price: upv,
        discount_percent: 0,
        vat_rate,
        unit_of_measure: unitaRiga,
        sort_order: 0,
        // Vincolo DB (migration 20260917000012): family_id e article_template_id
        // mutualmente esclusivi. Se AI ha scelto famiglia, zeramo article id.
        article_template_id: r.family_id ? null : (r.article_template_id ?? null),
        tariffa_id: r.tariffa_id ?? null,
        prezzo_acquisto: upa,
        mostra_nel_pdf: true,
        is_optional: false,
        misura_x: r.misure_x_mm ?? null,
        misura_y: r.misure_y_mm ?? null,
        // Addendum P2-04: preserva config famiglia scelta dall'AI.
        family_id: r.family_id ?? null,
        axis_selections: r.axis_selections ?? null,
      } as QuoteItemPro);
    }

    // Le altre righe (posa, trasporto, voci senza listino): la posa di un
    // prodotto (is_posa_di, il nome o l'id del prodotto) ne prende l'IVA; le
    // altre l'IVA delle voci nuove, contando anche i prodotti appena arrivati.
    const ivaAltreVoci = ivaVoceNuova(
      [...items, ...resolved.filter((_, i) => ivaDalListino[i])],
      prezzoManualeIvaPct,
    );
    const chiave = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
    righe.forEach((r, i) => {
      if (ivaDalListino[i]) return;
      let padre = -1;
      if (r.is_posa_di) {
        const rif = chiave(r.is_posa_di);
        padre = righe.findIndex(
          (x, j) => ivaDalListino[j] && [x.nome, x.article_template_id, x.family_id].some((v) => chiave(v) === rif),
        );
        // Riferimento non riconosciuto: il prodotto a listino più vicino sopra la posa.
        for (let j = i - 1; padre < 0 && j >= 0; j--) if (ivaDalListino[j]) padre = j;
      }
      resolved[i] = { ...resolved[i], vat_rate: padre >= 0 ? resolved[padre].vat_rate : ivaAltreVoci };
    });

    if (fuoriListino.length > 0) {
      toast.warning(tr("Misura fuori listino, prezzo da scrivere: {fuoriListino}", { fuoriListino: fuoriListino.join(", ") }));
    }

    if (contestoQuoteRef.current !== contestoInserimento) throw new Error("Preventivo cambiato durante la preparazione delle righe.");
    setItems((prev) => {
      const base = [...(prev as QuoteItemPro[])];
      resolved.forEach((item) => {
        base.push({ ...item, sort_order: base.length });
      });
      return base;
    });
  };

  const addProductFromCatalog = async (
    prodotto: ArticlePro,
    qty = 1,
    mx?: number,
    my?: number
  ) => {
    const { prezzo_vendita, prezzo_acquisto } = await calcolaPrezzoProdotto(
      prodotto,
      qty,
      mx,
      my
    );
    const upv = qty > 0 ? prezzo_vendita / qty : prezzo_vendita;
    if(catalogTarget!==null){
      const target=items[catalogTarget];
      if(!target||!unitaCompatibili(target.unit_of_measure,prodotto.unit_of_measure||"pz")){toast.error(tr("Unità diverse: scegli una voce con la stessa unità."));return;}
      setItems(prev=>prev.map((r,i)=>i===catalogTarget?{...r,unit_price:upv,article_template_id:prodotto.id,progressione_dati:{...(r.progressione_dati??progressioneIniziale({quantita:r.quantity,vendita:r.unit_price})),vendita:{stato:'confermato'}}}:r));
      setCatalogTarget(null);setSearchOpen(false);return;
    }
    const upa = qty > 0 ? prezzo_acquisto / qty : prezzo_acquisto;
    const newItems: QuoteItemPro[] = [...items];
    const newItem: QuoteItemPro = {
      item_type: "product",
      item_category: "prodotto",
      name: prodotto.name,
      description: "",
      quantity: qty,
      unit_price: upv,
      discount_percent: 0,
      vat_rate: prodotto.vat_rate ?? 22,
      unit_of_measure: prodotto.unit_of_measure || "pz",
      sort_order: newItems.length,
      article_template_id: prodotto.id,
      prezzo_acquisto: upa,
      mostra_nel_pdf: true,
      is_optional: false,
      misura_x: mx ?? null,
      misura_y: my ?? null,
    };
    newItems.push(newItem);
    const prodIdx = newItems.length - 1;

    // Auto-posa
    if (
      prodotto.ha_montaggio &&
      prodotto.montaggio_tipo === "separato" &&
      impostazioni.aggiungi_posa_automatica
    ) {
      const tariffa =
        tariffe.find((t) => t.id === prodotto.montaggio_tariffa_id) ??
        tariffe.find((t) => t.tipo === "posa");
      if (tariffa) {
        const { prezzo_vendita: pvP, prezzo_acquisto: paP } =
          calcolaTariffaAutomatica(tariffa, qty, pianoInstallazione);
        const upvP = qty > 0 ? pvP / qty : pvP;
        const upaP = qty > 0 ? paP / qty : paP;
        newItems.push({
          item_type: "service",
          item_category: "posa",
          name: tariffa.nome,
          description: "",
          quantity: qty,
          unit_price: upvP,
          discount_percent: 0,
          // La posa automatica è del prodotto appena aggiunto: stessa IVA.
          vat_rate: newItem.vat_rate,
          unit_of_measure: unitaTariffa(tariffa),
          sort_order: newItems.length,
          article_template_id: null,
          tariffa_id: tariffa.id,
          prezzo_acquisto: upaP,
          mostra_nel_pdf: true,
          is_optional: false,
          _parentIdx: prodIdx,
        });
      }
    }
    setItems(newItems);
    if (impostazioni.chiedi_smaltimento) setSmaltimentoAsk({ parentIdx: prodIdx });
    setSearchOpen(false);
  };

  const updateItem = (index: number, field: keyof QuoteItemPro, value: QuoteItemPro[keyof QuoteItemPro]) => {
    if (localEditor) {
      setItems(items.map((item, i) => {
        if (i !== index) return item;
        const next = { ...item, [field]: value };
        if (field === 'unit_of_measure' && value !== item.unit_of_measure) Object.assign(next, { quantity: 0, unit_price: 0, ai_missing_quantity: true, ai_missing_price: true, is_optional: true });
        if (field === 'quantity') Object.assign(next, { ai_missing_quantity: typeof value !== 'number' || value <= 0 });
        if (field === 'unit_price') Object.assign(next, { ai_missing_price: typeof value !== 'number' || value <= 0 });
        if (next.progressione_dati) {
          if(field==='quantity'||field==='unit_price') next.progressione_dati=aggiornaProgressioneDaValore(next.progressione_dati,field==='quantity'?'quantita':'vendita',value);
          next.is_optional=!voceProgressivaInclusa(next.progressione_dati);
          Object.assign(next,{ai_missing_quantity:next.quantity==null,ai_missing_price:next.unit_price==null});
        } else if (next.quantity <= 0 || next.unit_price <= 0) next.is_optional = true;
        return next;
      }));
      return;
    }
    // Sprint A §4.9 — QUANTITY SYNC posa legata.
    // Se modifichiamo la `quantity` di un item parent (posa_linked), ricalcoliamo
    // in proporzione la quantità di ogni figlio. Rapporto preso dallo stato
    // corrente: `newChild = oldChild × (newParent / oldParent)`. Così la
    // posa resta coerente anche dopo modifiche manuali del figlio.
    const current = items[index];
    // Identifica il parent sia per riga non ancora persistita (client_temp_id)
    // sia per riga riletta dal DB (id). Prima la cascade scattava solo con
    // client_temp_id → modificando la quantità di un parent caricato da un
    // preventivo esistente, i figli posa restavano con la quantità vecchia
    // (incoerente con removeItem, che già gestiva entrambi).
    const parentTempId = current?.client_temp_id ?? null;
    const parentDbId = current?.id ?? null;
    if (
      field === "quantity" &&
      current &&
      (parentTempId || parentDbId) &&
      typeof value === "number" &&
      current.quantity > 0 &&
      value !== current.quantity
    ) {
      const ratio = value / current.quantity;
      setItems(
        items.map((it, i) => {
          if (i === index) return { ...it, [field]: value,progressione_dati:aggiornaProgressioneDaValore(it.progressione_dati,"quantita",value) };
          const isChildByTemp = !!parentTempId && it.parent_temp_id === parentTempId;
          const isChildByDb = !!parentDbId && it.parent_item_id === parentDbId;
          if (isChildByTemp || isChildByDb) {
            return { ...it, quantity: Math.max(0, it.quantity * ratio) };
          }
          return it;
        }),
      );
      return;
    }
    setItems(items.map((it, i) => (i === index ? { ...it, [field]: value,progressione_dati:field==='quantity'||field==='unit_price'?aggiornaProgressioneDaValore(it.progressione_dati,field==='quantity'?'quantita':'vendita',value):it.progressione_dati } : it)));
  };

  const aggiornaMisureRiga = (index: number, misure: MisurePreventivo) => {
    setItems(prev => aggiornaMisurePreventivo(prev, index, misure));
  };

  // Duplica: la copia è una riga NUOVA, con il suo identificativo temporaneo. Teneva
  // quello dell'originale (client_temp_id): cambiando la quantità della copia si
  // scalava la posa legata all'ORIGINALE, e al salvataggio i legami si confondevano
  // (due righe con lo stesso identificativo). Il legame al prodotto di una posa
  // duplicata resta (parent_temp_id / parent_item_id): è un'altra posa dello stesso prodotto.
  const duplicaRiga = (index: number) => {
    const originale = items[index];
    if (!originale) return;
    const copia: QuoteItemPro = {
      ...originale,
      id: undefined,
      client_temp_id: crypto.randomUUID(),
      sort_order: items.length,
    };
    setItems([...items, copia]);
  };

  const removeItem = (index: number) => {
    // Sprint A §4.9 — DELETE CASCADE posa legata (lato client).
    // Se l'item rimosso è un parent (posa_linked), elimino anche i figli.
    // Matching sia su `client_temp_id` (righe non ancora persistite) che su
    // `parent_item_id` (righe che vengono da un quote riletto dal DB).
    const removed = items[index];
    const parentTempId = removed?.client_temp_id ?? null;
    const parentDbId = removed?.id ?? null;
    setItems(
      items.filter((it, i) => {
        if (i === index) return false;
        if (parentTempId && it.parent_temp_id === parentTempId) return false;
        if (parentDbId && it.parent_item_id === parentDbId) return false;
        return true;
      }),
    );
  };

  // FASE 7.3: compute suggestions (sconti quantità applicabili + bundle che contengono prodotti già presenti)
  type ScontoSuggestion = {
    key: string;
    kind: "sconto";
    itemIdx: number;
    productName: string;
    scontoPct: number;
    daQuantita: number;
  };
  type BundleSuggestion = {
    key: string;
    kind: "bundle";
    bundle: BundleConVoci;
    matchedCount: number;
    totalCount: number;
  };
  type Suggestion = ScontoSuggestion | BundleSuggestion;

  const suggestions = useMemo<Suggestion[]>(() => {
    const out: Suggestion[] = [];

    // Sconti quantità: per ogni riga prodotto con article_template_id verifica se c'è una regola applicabile
    // e se lo sconto suggerito è maggiore di quello già sulla riga.
    if (scontiQuantita.length > 0) {
      items.forEach((it, idx) => {
        if (it.item_category !== "prodotto") return;
        if (!it.article_template_id) return;
        const scontoPct = calcolaScontoQuantita(
          it.article_template_id,
          it.quantity,
          scontiQuantita,
        );
        if (scontoPct > (it.discount_percent ?? 0)) {
          // trova la regola migliore per mostrare da_quantita
          const applic = scontiQuantita.filter(
            (r) =>
              r.attivo &&
              r.da_quantita <= it.quantity &&
              (r.prodotto_id === it.article_template_id || r.prodotto_id === null),
          );
          const specific = applic.filter((r) => r.prodotto_id === it.article_template_id);
          const toUse = specific.length > 0 ? specific : applic;
          const best = toUse.reduce((a, b) => (a.sconto_pct >= b.sconto_pct ? a : b));
          const key = `sconto-${idx}-${it.article_template_id}-${scontoPct}`;
          if (!dismissedSuggestions.has(key)) {
            out.push({
              key,
              kind: "sconto",
              itemIdx: idx,
              productName: it.name,
              scontoPct,
              daQuantita: best.da_quantita,
            });
          }
        }
      });
    }

    // Bundle: se ALMENO un prodotto del quote è in un bundle, suggerisci l'intero bundle.
    // Mostra solo se il bundle ha ≥2 voci e non sono tutte già presenti.
    if (bundles.length > 0) {
      const quoteArticleIds = new Set(
        items.map((it) => it.article_template_id).filter((x): x is string => !!x),
      );
      if (quoteArticleIds.size > 0) {
        for (const bundle of bundles) {
          if (!bundle.bundle_voci || bundle.bundle_voci.length < 2) continue;
          const bundleArticleIds = bundle.bundle_voci
            .map((v) => v.prodotto_id)
            .filter((x): x is string => !!x);
          if (bundleArticleIds.length === 0) continue;
          const matched = bundleArticleIds.filter((id) => quoteArticleIds.has(id)).length;
          if (matched >= 1 && matched < bundleArticleIds.length) {
            const key = `bundle-${bundle.id}-${matched}`;
            if (!dismissedSuggestions.has(key)) {
              out.push({
                key,
                kind: "bundle",
                bundle,
                matchedCount: matched,
                totalCount: bundleArticleIds.length,
              });
            }
          }
        }
      }
    }

    return out;
  }, [items, scontiQuantita, bundles, dismissedSuggestions]);

  const applicaScontoSuggestion = (s: ScontoSuggestion) => {
    setItems((prev) =>
      prev.map((it, i) =>
        i === s.itemIdx ? { ...it, discount_percent: s.scontoPct } : it,
      ),
    );
    setDismissedSuggestions((prev) => {
      const next = new Set(prev);
      next.add(s.key);
      return next;
    });
    toast.success(tr("Sconto -{scontoPct}% applicato a {productName}", { scontoPct: String(s.scontoPct ?? ""), productName: String(s.productName ?? "") }));
  };

  const applicaBundleSuggestion = (s: BundleSuggestion) => {
    // Aggiungi SOLO le voci non ancora presenti nel quote
    const quoteArticleIds = new Set(
      items.map((it) => it.article_template_id).filter((x): x is string => !!x),
    );
    const vociDaAggiungere = s.bundle.bundle_voci.filter(
      (v) => v.prodotto_id && !quoteArticleIds.has(v.prodotto_id),
    );
    if (vociDaAggiungere.length === 0) {
      toast.info(tr("Tutte le voci del kit sono già presenti"));
      return;
    }
    const newItems = espondiBundle(
      { id: s.bundle.id, nome: s.bundle.nome, sconto_bundle_pct: s.bundle.sconto_bundle_pct },
      vociDaAggiungere,
      impostazioni.overhead_percentuale ?? 0,
    );
    setItems((prev) => {
      const base = [...prev];
      newItems.forEach((item, idx) => {
        base.push({ ...item, sort_order: base.length + idx });
      });
      return base;
    });
    setDismissedSuggestions((prev) => {
      const next = new Set(prev);
      next.add(s.key);
      return next;
    });
    toast.success(tr("Bundle '{nome}' applicato (-{sconto_bundle_pct}%)", { nome: String(s.bundle.nome ?? ""), sconto_bundle_pct: String(s.bundle.sconto_bundle_pct ?? "") }));
  };

  const ignoraSuggestion = (key: string) => {
    setDismissedSuggestions((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  // DnD sensors
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setItems((prev) => {
      const arr = prev as QuoteItemPro[];
      const oldIdx = arr.findIndex((_, i) => `item-${i}` === active.id);
      const newIdx = arr.findIndex((_, i) => `item-${i}` === over.id);
      return arrayMove(arr, oldIdx, newIdx).map((it, i) => ({ ...it, sort_order: i }));
    });
  };

  /**
   * La versione del preventivo dopo le scritture di questa pagina: righe (trigger
   * dei totali), commissioni e PDF cambiano updated_at. Senza rileggerla il
   * «Salva» successivo si fermava con «Qualcun altro ha salvato».
   */
  const rileggiVersione = useCallback(async (quoteId: string) => {
    const { data, error } = await supabase.from("quotes").select("updated_at").eq("id", quoteId).eq("company_id", companyId!).single();
    if (error) throw error;
    const versione = (data as { updated_at?: string | null } | null)?.updated_at;
    if (versione) versioneCaricataRef.current = versione;
  }, [companyId]);

  // Un solo percorso per salvataggio manuale e automatico.
  const saveInFlightRef = useRef(false);
  const [lastSavedHash, setLastSavedHash] = useState("");
  const lastCloudSavedSnapshotRef = useRef("");
  const ambitoSalvataggio = `${companyId}:${id}`;
  const [erroreBozza, setErroreBozza] = useState<{ ambito: string; tentativo: number | null; messaggio: string } | null>(null);
  const erroreAttuale = erroreBozza?.ambito === ambitoSalvataggio ? erroreBozza : null;
  const autosaveFailed = !!erroreAttuale;

  // Il recupero copre anche la modifica di un preventivo già esistente.
  const quoteDraftKey = companyId && !localEditor ? `quote-draft-${companyId}${isEdit ? `-${id}` : ""}` : null;
  const [recoverableDraft, setRecoverableDraft] = useState<QuoteDraft | null>(null);
  const ambitoRichiestaAi = `${companyId}:${id ?? "nuovo"}`;
  const [propostaAiUsata, setPropostaAiUsata] = useState<{ ambito: string; id: string } | null>(null);
  const aiRichiestaId = propostaAiUsata?.ambito === ambitoRichiestaAi ? propostaAiUsata.id : undefined;
  const [localDraftFailed, setLocalDraftFailed] = useState(false);
  const [localDraftSaved, setLocalDraftSaved] = useState(false);
  const draftCheckedRef = useRef<string | null>(null);
  const draftReadFailedRef = useRef(false);
  const draftSnapshot: QuoteDraft = {
    partialQuoteId,
    aiRichiestaId,
    step, contactId, clientName, clientEmail, clientPhone, clientCompany,
    clientAddress, clientFiscalCode, clientVatNumber, clientCodiceUnivoco, tipoClienteScelto, title, description, validityDays,
    notes, internalNotes, tipoLavoro, indirizzoLavori, pianoInstallazione, kmCantiere,
    salespersonId, sedeId, discountPercent, prezzoManuale, prezzoManualeIvaPct, prezzoManualeIvaMista, provvigionePct,
    items, paymentMethod, paymentPhases, cronoprogramma, bonusLines, selectedRenders, selectedMaterials,
    renderUrl, renderSessionId, renderOriginalUrl, selectedTemplateId: effectiveSelectedTemplateId, templateValues, layoutOverride, financingProposal,
    pdfPrezziRiga, pdfSoloTotale, pdfSconti, pdfImmagini, pdfSchedeTecniche, pdfFirma,
    pdfMisure, pdfAttributi, pdfNoteCliente, pdfCondizioni, pdfWatermarkText, pdfCopiaDestinatario,
    condizioniTesto, condizioniOrigine,
  };
  const draftSerialized = JSON.stringify(draftSnapshot);
  const latestDraftSerializedRef = useRef(draftSerialized);
  useLayoutEffect(() => { latestDraftSerializedRef.current = draftSerialized; }, [draftSerialized]);
  const draftReady = !isEdit || !!existingQuote && existingItemsLoaded && existingAttachmentsLoaded;
  const isDirty = draftReady && (isEdit
    ? !!lastSavedHash && lastSavedHash !== draftSerialized
    : !!(items.length || clientName.trim() || description || notes));
  useEffect(() => {
    if (localEditor) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (isDirty) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [isDirty, localEditor]);
  const previewNotes = [...new Set([notes, localEditor?.projectContext?.generatedNotes].filter(Boolean))].join('\n\n');
  const localPreviewProps = localEditor ? {
    taxPending: !items.some(item => !item.is_optional) || items.some(item => !item.is_optional && item.vat_rate == null),
    totalPending: !items.some(item => !item.is_optional && !['nota', 'subtotale', 'sconto'].includes(item.item_category) && item.quantity > 0 && item.unit_price > 0),
    previewNotice: 'Stessa bozza della chat, solo locale. Il parziale include soltanto le voci confermate; nessun PDF remoto o invio.',
  } : {};

  useEffect(() => {
    if (!draftReady || !quoteDraftKey || draftCheckedRef.current === quoteDraftKey) return;
    // Gli effetti di idratazione di righe e testata devono avere completato
    // il render: il form vuoto iniziale non è una bozza da salvare.
    const timer = setTimeout(() => {
      draftCheckedRef.current = quoteDraftKey;
      draftReadFailedRef.current = false;
      if (isEdit) { setLastSavedHash(draftSerialized); lastCloudSavedSnapshotRef.current = draftSerialized; }
      try {
        const raw = localStorage.getItem(quoteDraftKey);
        setRecoverableDraft(raw ? readQuoteDraft(raw) : null);
      } catch {
        draftReadFailedRef.current = true;
        setLocalDraftFailed(true);
        toast.error(tr("Impossibile leggere la bozza locale"), { description: tr("I dati non vengono cancellati. Conserva questa pagina aperta e salva il preventivo prima di uscire.") });
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [draftReady, quoteDraftKey, draftSerialized, isEdit, tr]);

  const persistLocalDraft = () => {
    if (!draftReady || draftHandedOffRef.current || !quoteDraftKey || recoverableDraft || draftReadFailedRef.current || draftCheckedRef.current !== quoteDraftKey) return;
    const alreadySaved = isEdit ? lastCloudSavedSnapshotRef.current === draftSerialized
      : newQuoteCompletedRef.current && !!lastCloudSavedSnapshotRef.current
        && quoteDraftInputHash(lastCloudSavedSnapshotRef.current) === quoteDraftInputHash(draftSerialized);
    if (alreadySaved) {
      // Anche un annulla/ripristina manuale può riportare tutti i campi alla
      // versione sul server: una vecchia copia sporca non va riproposta.
      try { localStorage.removeItem(quoteDraftKey); setLocalDraftSaved(false); }
      catch { setLocalDraftFailed(true); }
      return;
    }
    const snapshot = JSON.parse(draftSerialized) as QuoteDraft;
    if (!snapshot.clientName?.trim() && !snapshot.items?.length && !snapshot.description && !snapshot.notes) return;
    try {
      localStorage.setItem(quoteDraftKey, serializeQuoteDraft(snapshot));
      setLocalDraftSaved(true);
      setLocalDraftFailed(false);
    } catch { setLocalDraftFailed(true); }
  };

  useDraftExitFlush(persistLocalDraft);

  useBoundedAutosave(draftSerialized, !!quoteDraftKey && draftReady && !saving,
    persistLocalDraft, quoteDraftKey || "", 500, 2_000);

  const clearQuoteDraft = useCallback(() => {
    if (!quoteDraftKey) return;
    try { localStorage.removeItem(quoteDraftKey); setLocalDraftSaved(false); }
    catch { setLocalDraftFailed(true); }
  }, [quoteDraftKey]);

  const openCreatedQuoteWithDraft = (quoteId: string) => {
    if (!companyId) return;
    try {
      const snapshot = JSON.parse(latestDraftSerializedRef.current) as QuoteDraft;
      localStorage.setItem(`quote-draft-${companyId}-${quoteId}`, serializeQuoteDraft({ ...snapshot, partialQuoteId: null }));
      draftHandedOffRef.current = true;
      newQuoteCompletedRef.current = true;
      clearQuoteDraft();
      navigate(`${listaPreventivi}/${quoteId}/modifica`);
    } catch {
      setLocalDraftFailed(true);
      toast.error(tr("Impossibile trasferire la bozza: conserva questa pagina aperta."));
    }
  };

  const restoreQuoteDraft = (provided?: QuoteDraft) => {
    const d = provided ?? recoverableDraft;
    if (!d) return;
    if (d.pdfPrezziRiga !== undefined) pdfDefaultsAppliedRef.current = true;
    if (d.partialQuoteId !== undefined) setPartialQuoteId(d.partialQuoteId);
    if (idAttivitaValido(d.aiRichiestaId)) setPropostaAiUsata({ ambito: ambitoRichiestaAi, id: d.aiRichiestaId });
    if (d.step !== undefined) setStep(d.step);
    if (d.contactId !== undefined) setContactId(d.contactId);
    if (d.clientName !== undefined) setClientName(d.clientName);
    if (d.clientEmail !== undefined) setClientEmail(d.clientEmail);
    if (d.clientPhone !== undefined) setClientPhone(d.clientPhone);
    if (d.clientCompany !== undefined) setClientCompany(d.clientCompany);
    if (d.clientAddress !== undefined) setClientAddress(d.clientAddress);
    if (d.clientFiscalCode !== undefined) setClientFiscalCode(d.clientFiscalCode);
    if (d.clientVatNumber !== undefined) setClientVatNumber(d.clientVatNumber);
    if (d.clientCodiceUnivoco !== undefined) setClientCodiceUnivoco(d.clientCodiceUnivoco);
    if (d.tipoClienteScelto !== undefined) setTipoClienteScelto(d.tipoClienteScelto);
    if (d.title !== undefined) setTitle(d.title);
    if (d.description !== undefined) setDescription(d.description);
    if (d.validityDays !== undefined) setValidityDays(d.validityDays);
    if (d.notes !== undefined) setNotes(d.notes);
    if (d.internalNotes !== undefined) setInternalNotes(d.internalNotes);
    if (d.tipoLavoro !== undefined) setTipoLavoro(d.tipoLavoro);
    if (d.indirizzoLavori !== undefined) setIndirizzoLavori(d.indirizzoLavori);
    if (d.pianoInstallazione !== undefined) setPianoInstallazione(d.pianoInstallazione);
    if (d.kmCantiere !== undefined) setKmCantiere(d.kmCantiere);
    if (d.salespersonId !== undefined) setSalespersonId(d.salespersonId);
    if (d.sedeId !== undefined) setSedeId(d.sedeId);
    if (d.discountPercent !== undefined) setDiscountPercent(d.discountPercent);
    if (d.prezzoManuale !== undefined) setPrezzoManuale(d.prezzoManuale);
    if (d.prezzoManualeIvaPct !== undefined) setPrezzoManualeIvaPct(d.prezzoManualeIvaPct);
    if (d.prezzoManualeIvaMista !== undefined) setPrezzoManualeIvaMista(d.prezzoManualeIvaMista ?? null);
    if (d.provvigionePct !== undefined) setProvvigionePct(d.provvigionePct);
    // Le bozze di prima del 05/10/2026 possono avere righe «Sconto» in positivo.
    if (d.items !== undefined) setItems(d.items.map((it) => normalizzaRigaSconto(it)));
    if (d.paymentMethod !== undefined) setPaymentMethod(d.paymentMethod);
    if (d.paymentPhases !== undefined) setPaymentPhases(d.paymentPhases);
    if (d.cronoprogramma !== undefined) setCronoprogramma(leggiCronoprogramma(d.cronoprogramma));
    if (d.bonusLines !== undefined) setBonusLines(d.bonusLines);
    if (d.selectedRenders !== undefined) setSelectedRenders(d.selectedRenders);
    if (d.selectedMaterials !== undefined) setSelectedMaterials(d.selectedMaterials);
    if (d.renderUrl !== undefined) setRenderUrl(d.renderUrl);
    if (d.renderSessionId !== undefined) setRenderSessionId(d.renderSessionId);
    if (d.renderOriginalUrl !== undefined) setRenderOriginalUrl(d.renderOriginalUrl);
    if (d.selectedTemplateId !== undefined) setSelectedTemplateId(d.selectedTemplateId);
    if (d.templateValues !== undefined) setTemplateValues(d.templateValues);
    if (d.layoutOverride !== undefined) setLayoutOverride(d.layoutOverride);
    if (d.financingProposal !== undefined) setFinancingProposal(d.financingProposal as FinancingProposal | null);
    if (d.pdfPrezziRiga !== undefined) setPdfPrezziRiga(d.pdfPrezziRiga);
    if (d.pdfSoloTotale !== undefined) setPdfSoloTotale(d.pdfSoloTotale);
    if (d.pdfSconti !== undefined) setPdfSconti(d.pdfSconti);
    if (d.pdfImmagini !== undefined) setPdfImmagini(d.pdfImmagini);
    if (d.pdfSchedeTecniche !== undefined) setPdfSchedeTecniche(d.pdfSchedeTecniche);
    if (d.pdfFirma !== undefined) setPdfFirma(d.pdfFirma);
    if (d.pdfMisure !== undefined) setPdfMisure(d.pdfMisure);
    if (d.pdfAttributi !== undefined) setPdfAttributi(d.pdfAttributi);
    if (d.pdfNoteCliente !== undefined) setPdfNoteCliente(d.pdfNoteCliente);
    if (d.pdfCondizioni !== undefined) setPdfCondizioni(d.pdfCondizioni);
    if (d.condizioniTesto !== undefined) setCondizioniTesto(d.condizioniTesto);
    if (d.condizioniOrigine !== undefined) setCondizioniOrigine(d.condizioniOrigine);
    if (d.pdfWatermarkText !== undefined) setPdfWatermarkText(d.pdfWatermarkText);
    if (d.pdfCopiaDestinatario !== undefined) setPdfCopiaDestinatario(d.pdfCopiaDestinatario);
    setRecoverableDraft(null);
    if (!provided) toast.success(tr("Bozza ripristinata"), { description: tr("Ripresi anche modello, pagamenti e impostazioni PDF, se presenti nella bozza.") });
  };

  useEffect(() => {
    if (!localEditorInitial.current) return;
    // Hydration of the existing editor from an externally owned local draft.
    restoreQuoteDraft(localEditorInitial.current);
    setLocalEditorReady(true);
    // The editor hydrates exactly once per mount. Subsequent changes go back to the chat owner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (localEditorReady) localEditorChange.current?.(JSON.parse(draftSerialized) as QuoteDraft);
  }, [draftSerialized, localEditorReady]);

  // Step validation
  const validateStep = (currentStep: number): boolean => {
    switch (currentStep) {
      case 0: {
        if (!clientName.trim()) {
          toast.error(tr("Inserisci il nome del cliente prima di procedere"));
          return false;
        }
        return true;
      }
      case 1: {
        if (righeConMisureIncomplete(items)) { toast.error(tr("Completa le misure o correggi le formule prima di procedere.")); return false; }
        const activeItems = items.filter(
          (i) => !["nota", "subtotale", "sconto"].includes(i.item_category)
        );
        if (activeItems.length === 0) {
          toast.error(tr("Aggiungi almeno un prodotto o servizio"));
          return false;
        }
        const vuoti = activeItems.filter((i) => !i.name.trim());
        if (vuoti.length > 0) {
          toast.error(tr("{n} riga/e senza nome — completale prima di procedere", { n: vuoti.length }));
          return false;
        }
        return true;
      }
      default:
        return true;
    }
  };

  const handleNext = () => {
    if (validateStep(step)) setStep(step + 1);
  };

  // Calculations — sconto globale passato a calcolaTotaliPreventivo
  // in modo che margine_totale_pct sia calcolato sul ricavo netto reale (B2)
  const totaliPro = calcolaTotaliPreventivo(
    items,
    impostazioni.overhead_percentuale ?? 0,
    discountPercent,
    prezzoManuale,
    prezzoManualeIvaPct,
    prezzoManualeIvaMista
  );
  const subtotal = totaliPro.subtotale;
  const discountAmt = Math.round((subtotal - totaliPro.subtotale_netto) * 100) / 100;
  // ⚠️ IVA: `totaliPro.iva_breakdown` è GIÀ al netto dello sconto globale
  // (calcolaTotaliPreventivo ritorna iva_breakdown_netto = iva × (1 - sconto%)).
  // Prima qui la si ri-moltiplicava per (1 - discountPercent/100) → IVA scontata
  // DUE volte (IVA e totale sottostimati, e persistiti a DB). Usare i valori
  // autoritativi della funzione: total = totaliPro.totale, vatAmount = total - netto.
  const total = totaliPro.totale;
  const vatAmount = Math.round((total - totaliPro.subtotale_netto) * 100) / 100;
  // La ripartizione bonus ragiona sull'IMPONIBILE (come orders.total_amount).
  // Le righe del preventivo possono avere aliquote diverse: qui serve solo una
  // media per stimare il lordo dei bonifici, non un dato fiscale.
  const imponibilePreventivo = totaliPro.subtotale_netto;
  // IVA mista a mano sul prezzo dell'offerta: il controllo somma-quote = prezzo,
  // come sul contratto della commessa. L'errore blocca il salvataggio.
  const ivaMistaFiscal = prezzoManuale && prezzoManualeIvaMista
    ? calcolaIvaContratto(prezzoManuale, IVA_MISTA, prezzoManualeIvaMista)
    : null;
  const ivaMistaError = ivaMistaFiscal?.error ?? null;
  // Le righe IVA da mostrare in economia (ripartizione per aliquota).
  const ivaRighe = Object.entries(totaliPro.iva_breakdown)
    .map(([aliquota, valore]) => ({ aliquota: Number(aliquota), valore }))
    .filter((r) => r.valore > 0.0049)
    .sort((a, b) => a.aliquota - b.aliquota);
  const livePreviewProps: QuoteLivePreviewProps = {
    ...localPreviewProps,
    template: haTesto(condizioniTesto)
      ? { ...effectiveTemplate, contractual_terms_text: condizioniTesto, show_contractual_terms: true }
      : effectiveTemplate,
    mergeContext: { contratto: contractPreviewValues },
    companyName: effectiveCompany?.business_name || effectiveCompany?.name || "La tua azienda",
    clientName, clientAddress, title, description, siteAddress: indirizzoLavori, validityDays, items: items.map(r => ({ ...r, description: descrizioneConMisure(r) })),
    showImages: pdfImmagini, imageForItem: resolveItemImage, showMeasurements: pdfMisure,
    subtotal, net: imponibilePreventivo, total, vatBreakdown: totaliPro.iva_breakdown, discountPercent,
    manualPrice: totaliPro.prezzo_manuale, showPrices: pdfPrezziRiga, onlyTotal: pdfSoloTotale, showDiscounts: pdfSconti,
    notes: previewNotes, showNotes: pdfNoteCliente, showConditions: pdfCondizioni, showSignature: pdfFirma,
    paymentMethod, paymentPhases, logoSrc: templateAssetUrl(effectiveTemplate.logo_url), coverSrc: templateAssetUrl(effectiveTemplate.cover_image_url),
  };
  const aliquotaMediaPreventivo =
    imponibilePreventivo > 0 ? ((total / imponibilePreventivo) - 1) * 100 : 22;

  // #40 Governance — valutazione (non bloccante) doppia approvazione sul netto.
  const approvazioneEsito = governanceCfg
    ? valutaApprovazionePreventivo(governanceCfg, totaliPro.subtotale_netto)
    : null;

  const giaMandato = isEdit && tornaInBozzaSeModificato(existingQuote?.status);
  const modificaDaRimandare = giaMandato && contenutoPreventivoCambiato(lastSavedHash, draftSerialized);

  // La testata del preventivo com'è sullo schermo: la salva `handleSave` e la stampa il PDF vero a destra
  // (07/11/2026), così i due non possono dire cose diverse.
  const datiTestata = (status: string): TablesUpdate<"quotes"> => {
    const urlOpportunityId = searchParams.get("opportunity_id") || null;
    const quoteData: TablesUpdate<"quotes"> = {
      company_id: companyId,
      // Accettato o convertito: lo stato non si tocca mai. Già mandato ma non accettato: torna in
      // bozza solo se qualcosa è cambiato davvero, così il vecchio link non firma più prezzi superati.
      ...(isEdit && existingQuote?.status && existingQuote.status !== "bozza" ? (modificaDaRimandare ? { status: "bozza" } : {}) : { status }),
      contact_id: contactId,
      customer_id: customerId,
      ...(isEdit ? {} : { opportunity_id: urlOpportunityId }),
      client_name: clientName || null,
      client_email: clientEmail || null,
      client_phone: clientPhone || null,
      // Un privato non ha ragione sociale né partita IVA, anche se erano state scritte prima di cambiare scelta.
      client_company: tipoCliente !== "privato" ? clientCompany || null : null,
      client_address: clientAddress || null,
      client_fiscal_code: clientFiscalCode || null,
      client_vat_number: tipoCliente !== "privato" ? clientVatNumber || null : null,
      // Il tipo si salva (una Pubblica Amministrazione non si riapre come «Azienda»), col codice univoco dell'ente.
      client_tipo: tipoCliente,
      client_codice_univoco: tipoCliente === "pa" ? clientCodiceUnivoco.replace(/\s+/g, "").toUpperCase() || null : null,
      title,
      description: description || null,
      notes: notes || null,
      internal_notes: internalNotes || null,
      payment_method: paymentMethod || null,
      payment_phases: paymentPhases.length ? recalcPhaseAmounts(paymentPhases, total).map(phase => ({ ...phase })) : null,
      cronoprogramma: cronoprogramma && fasiDaStampare(cronoprogramma).length ? fasiDaStampare(cronoprogramma).map(f => ({ ...f })) : null,
      bonus_lines: bonusLines.length ? serializeBonusLines(bonusLines) : null,
      validity_days: validityDays,
      discount_percent: discountPercent,
      prezzo_manuale: prezzoManuale,
      prezzo_manuale_iva_pct: prezzoManualeIvaPct,
      // IVA mista a mano sul prezzo dell'offerta: si salva solo se le due quote
      // sono valide (stesso formato di orders.vat_breakdown). Altrimenti null =
      // aliquota unica.
      prezzo_manuale_iva_mista:
        prezzoManualeIvaMista && !calcolaQuoteIva(prezzoManualeIvaMista).error
          ? (serializzaIvaMista(prezzoManualeIvaMista) as unknown as Json)
          : null,
      // L'autore resta chi l'ha creato: le notifiche di firma e scadenza vanno a lui.
      ...(isEdit ? {} : { created_by: user?.id }),
      template_id: effectiveSelectedTemplateId || null,
      custom_field_values: {
        ...salvaMisurePreventivo(existingQuote?.custom_field_values, items),
        _template_values: templateValues,
      } as Json,
      tipo_lavoro: tipoLavoro || null,
      indirizzo_lavori: indirizzoLavori || null,
      piano_installazione: pianoInstallazione || null,
      km_cantiere: kmCantiere || null,
      // Costi incompleti (05/10/2026): con una riga venduta senza costo il
      // margine contava zero quel costo, fino al 100%, e quel numero finiva
      // in report, approvazioni e limite di sconto (compute_max_discount).
      // Allora costo, overhead e margine si salvano vuoti: il limite di
      // sconto torna alla sua stima prudente.
      totale_costo_interno: totaliPro.costi_completi ? (totaliPro.costo_totale || null) : null,
      totale_overhead: totaliPro.costi_completi ? (totaliPro.overhead_totale || null) : null,
      margine_totale_percentuale: totaliPro.costi_completi ? (totaliPro.margine_totale_pct || null) : null,
      // Preventivi V2
      salesperson_id: salespersonId,
      sede_id: sedeId,
      render_url: renderUrl,
      render_session_id: renderSessionId,
      margine_pct_snapshot: totaliPro.costi_completi ? (totaliPro.margine_totale_pct ?? null) : null,
      firma_digitale_abilitata: pdfFirma,
      template_layout_override: layoutOverride || null,
      // MP-preventivi-v2: persistenza completa flag PDF (admin-only input).
      pdf_mostra_prezzi_per_riga: pdfPrezziRiga,
      pdf_mostra_solo_totale: pdfSoloTotale,
      pdf_mostra_sconti: pdfSconti,
      pdf_mostra_immagini: pdfImmagini,
      pdf_includi_schede_tecniche: pdfSchedeTecniche,
      pdf_mostra_misure: pdfMisure,
      pdf_mostra_attributi: pdfAttributi,
      pdf_mostra_note_cliente: pdfNoteCliente,
      pdf_mostra_condizioni: pdfCondizioni,
      pdf_watermark_text: pdfWatermarkText || null,
      pdf_copia_destinatario: pdfCopiaDestinatario || null,
      // P1 FIX wave 4: subtotal ora è il LORDO coerente con la UI che mostra:
      //   Subtotale (lordo) - Sconto - IVA = Totale.
      //   Prima salvavamo `subtotal - discountAmt` (netto) causando incoerenza
      //   visiva per l'utente. `total` rimane la grandezza autoritativa per
      //   aggregati/report; i preventivi vecchi continueranno a mostrare il
      //   subtotale "netto" storico ma total è comunque corretto.
      subtotal,
      discount_amount: discountAmt,
      vat_amount: vatAmount,
      total,
      // ── Finanziamento (opzionale) ──
      // Se l'utente disattiva il toggle, financingProposal e' null e tutti
      // i campi vanno a null (rimuove il finanziamento da un preventivo
      // esistente in edit).
      financing_table_id: financingProposal?.table_id ?? null,
      financing_amount: financingProposal?.amount ?? null,
      financing_num_installments: financingProposal?.num_installments ?? null,
      financing_monthly_rate: financingProposal?.monthly_rate ?? null,
      financing_total_due: financingProposal?.total_due ?? null,
      financing_calculation_json: financingProposal ? JSON.parse(JSON.stringify(financingProposal.calculation)) as Json : null,
    };
    // Le condizioni riscritte per questo preventivo: colonna del 27/10/2026, che i tipi generati non conoscono
    // ancora. Si scrive qui, fuori dal corpo tipizzato, invece di aspettare la rigenerazione dei tipi.
    (quoteData as Record<string, unknown>).condizioni_testo = condizioniTesto;
    // Vuoto non si manda: la versione fissata all'invio la scrive il database, e un null la cancellerebbe.
    if (condizioniOrigine) (quoteData as Record<string, unknown>).condizioni_origine = condizioniOrigine;
    // Aperto dalla scheda di un cliente o di un committente: il preventivo resta suo, e compare nel suo storico
    // anche senza email e senza contatto CRM (colonna del 10/11/2026, tipi non ancora rigenerati).
    Object.assign(quoteData as Record<string, unknown>, clienteDaCollegare(isEdit, clienteDaUrl));
    return quoteData;
  };
  // Le righe come le salva `save_quote_items_atomic`: la riga «Sconto» col prezzo negativo (05/10/2026).
  const righeDaSalvare = () => items.map((voce) => normalizzaRigaSconto(voce)).map((it, idx) => ({
    sort_order: idx,
    analisi_riga_id:identitaVoceProgressiva(it)||crypto.randomUUID(),
    progressione_dati:progressionePubblica(it.progressione_dati),
    provenienza_prezzo:it.provenienza_prezzo??null,
    ...(canEditCostProgression&&it.progressione_dati?.costo ? {progressione_costo:it.progressione_dati.costo}:{}),
    client_temp_id: it.client_temp_id ?? null,
    parent_temp_id: it.parent_temp_id ?? null,
    item_type: it.item_type,
    name: it.name,
    description: descrizioneConMisure(it) || null,
    quantity: it.quantity,
    unit_price: it.unit_price,
    discount_percent: it.discount_percent ?? 0,
    vat_rate: it.vat_rate ?? 22,
    unit_of_measure: it.unit_of_measure,
    article_template_id: it.article_template_id ?? null,
    item_category: it.item_category ?? "prodotto",
    tariffa_id: it.tariffa_id ?? null,
    prezzo_acquisto: it.progressione_dati ? it.prezzo_acquisto : it.prezzo_acquisto ?? 0,
    mostra_nel_pdf: it.mostra_nel_pdf ?? true,
    is_optional: it.is_optional ?? false,
    misura_x: it.misura_x ?? null,
    misura_y: it.misura_y ?? null,
    family_id: it.family_id ?? null,
    axis_selections: it.axis_selections ?? null,
    supplier_catalog_id: it.supplier_catalog_id ?? null,
    supplier_product_line_id: it.supplier_product_line_id ?? null,
    // senza, il salvataggio staccava la riga dalla sua voce del computo
    computo_voce_id: it.computo_voce_id ?? null,
  }));

  // Il PDF vero a destra (07/11/2026): la bozza com'è sullo schermo, con gli stessi dati che salva «Salva».
  const [modalitaAnteprima, impostaModalitaAnteprima] = useModalitaAnteprima();
  const colonnaAnteprimaVisibile = useColonnaAnteprimaVisibile(1024);
  const pdfVeroDisponibile = !localEditor && !!companyId;
  const conPdfVero = pdfVeroDisponibile && modalitaAnteprima === "pdf";
  const bozzaPerIlPdf: BozzaPerIlPdf | null = conPdfVero
    ? { quote: datiTestata("bozza") as Record<string, unknown>, items: righeDaSalvare() as Record<string, unknown>[] }
    : null;

  // Save
  const handleSave = async (status: string = "bozza", opts?: { anteprima?: boolean; autosave?: boolean; complete?: boolean }) => {
    if (localEditor) { toast.info(tr("Bozza AI locale: nessuna scrittura nel gestionale e nessun PDF remoto.")); return; }
    if (!companyId || !user) return;
    if (righeConMisureIncomplete(items)) {
      if (!opts?.autosave) toast.error(tr("Completa le misure"), { description: tr("Correggi le misure o le formule evidenziate prima di salvare.") });
      return;
    }
    if (recoverableDraft) {
      toast.error(tr("Scegli se ripristinare o ignorare la bozza prima di salvare."));
      return;
    }
    if ((opts?.anteprima || opts?.complete || status !== 'bozza') && contractErrors.length) {
      toast.error(tr("Controlla i dati del contratto"), { description: contractErrors.slice(0, 3).join(' · ') });
      return;
    }
    if ((opts?.anteprima || opts?.complete || status !== "bozza") && !prezziVenditaCompleti(items, prezzoManuale)) {
      toast.error(tr("Completa i prezzi di vendita"), { description: tr("I costi d’acquisto non sono prezzi cliente. Puoi comunque salvare una bozza.") });
      return;
    }
    if ((opts?.anteprima || opts?.complete || status !== "bozza") && ivaMistaError) {
      toast.error(tr("La ripartizione IVA mista non quadra"), { description: ivaMistaError });
      return;
    }
    if (isEdit && (!existingQuote || !existingItemsLoaded || !existingAttachmentsLoaded)) {
      if (!opts?.autosave) toast.error(tr("Caricamento incompleto"), {
        description: tr("Attendi il caricamento di righe e allegati. Se il problema continua, ricarica la pagina prima di salvare."),
      });
      return;
    }
    const canResumeCreated = !isEdit && !!createdQuoteRef.current && !!versioneCaricataRef.current;
    if (!isEdit && !canResumeCreated && (partialQuoteId || pendingEditNavId)) {
      toast.error(tr("Questo preventivo è già stato creato"), {
        description: tr("Apri la versione salvata per completarla senza creare un duplicato."),
        action: { label: tr("Apri preventivo"), onClick: () => openCreatedQuoteWithDraft((partialQuoteId || pendingEditNavId)!) },
      });
      return;
    }
    // P2 FIX: blocca double-click / submit concorrente.
    // Se c'è già un save in progress ignora chiamata duplicata per evitare
    // la race condition DELETE→INSERT che può perdere righe preventivo.
    if (saveInFlightRef.current) return;
    if (paymentPlanError(paymentPhases)) {
      toast.error(paymentPlanError(paymentPhases)!);
      return;
    }
    persistLocalDraft();
    saveInFlightRef.current = true;
    setSaving(true);
    try {
      // Linka all'opportunità se siamo arrivati con ?opportunity_id=…
      // così il preventivo appare anche nella tab Preventivi dell'opp.
      // In MODIFICA il campo NON si tocca: prima l'update scriveva null e
      // ogni salvataggio cancellava il legame col deal (0 preventivi
      // agganciati in tutto il DB, verificato 2026-08-21).
      const quoteData = datiTestata(status);

      let quoteId = isEdit ? id : canResumeCreated ? createdQuoteRef.current : undefined;

      // La RPC è atomica per le righe, NON per testata + allegati.
      // Controllare ogni risultato: nessun falso successo dopo errori parziali.
      const salvaRigheAtomiche = async (idPreventivo: string) => {
        {
          const payload = righeDaSalvare();
          const problemi=validaProgressioni(payload.map(r=>({id:r.analisi_riga_id,progressione:leggiProgressione(r.progressione_dati)})));
          if(problemi.length)throw new Error(problemi.join(" "));
          const { data: rpcData, error: rpcErr } = await supabase.rpc("save_quote_items_atomic", {
            p_quote_id: idPreventivo,
            p_company_id: companyId,
            p_items: payload,
          });
          if (rpcErr) throw rpcErr;
          versioneCaricataRef.current = await quoteWriteVersion(rpcData, async () => {
            const { data: written, error: versionError } = await supabase.from("quotes")
              .select("updated_at").eq("id", idPreventivo).eq("company_id", companyId).single();
            if (versionError) throw versionError;
            return written.updated_at;
          });
        }
      };

      if (isEdit || canResumeCreated) {
        // L'ordine conta: la testata si aggiorna PRIMA delle righe.
        // `salvaRigheAtomiche` cancella e riscrive tutte le righe, quindi
        // farlo per primo distruggeva il lavoro del collega anche quando poi
        // ci si accorgeva del conflitto. Se la guardia scatta qui, le sue
        // righe sono ancora al loro posto.
        const { data: righeTestata, error } = await supabase
          .from("quotes")
          .update(quoteData)
          .eq("id", quoteId!)
          .eq("company_id", companyId)
          // Se un collega ha salvato mentre questa pagina era aperta,
          // `updated_at` non combacia più e la UPDATE tocca zero righe.
          .eq("updated_at", versioneCaricataRef.current ?? "")
          .select("updated_at");
        if (error) throw error;
        versioneCaricataRef.current = esitoUpdateConGuardia(
          righeTestata as Array<{ updated_at?: string | null }> | null,
          "preventivo",
        );
        await salvaRigheAtomiche(quoteId!);
      } else {
        const { data: numData, error: numErr } = await supabase.rpc("generate_quote_number", {
          p_company_id: companyId,
        });
        // Il numero lo dà solo il database (contatore sotto lock + indice univoco).
        // Prima, se la RPC falliva, qui nasceva un «OFF-<anno>-001» a prescindere:
        // un doppione garantito. Meglio fermarsi e dirlo.
        if (numErr || !numData) throw new Error(numErr?.message || "Impossibile assegnare il numero al preventivo: riprova.");
        const { data, error } = await supabase
          .from("quotes")
          .insert({ ...quoteData, company_id: companyId, quote_number: numData, created_by: user.id })
          .select("id")
          .single();
        if (error) throw error;
        quoteId = data.id;
        createdQuoteRef.current = quoteId!;
        setPartialQuoteId(quoteId!);
        try {
          await salvaRigheAtomiche(quoteId!);
        } catch (eRighe) {
          // Compensazione: la testata appena nata senza le sue righe sarebbe
          // un mezzo preventivo coi totali sbagliati — meglio nessuno.
          // Nel cestino, non cancellata: la cancellazione la concede il database solo agli
          // amministratori, e per gli altri falliva in silenzio lasciando la testata senza righe.
          const { data: tolta, error: cleanupError } = await supabase.from("quotes").update({ deleted_at: new Date().toISOString() }).eq("id", quoteId!).eq("company_id", companyId).select("id");
          if (cleanupError || !tolta?.length) {
            setPendingEditNavId(quoteId!);
            throw new Error("Salvataggio parziale: il preventivo è stato creato, ma le righe non sono state salvate. Aprilo dalla lista prima di riprovare.", { cause: eRighe });
          }
          setPartialQuoteId(null);
          createdQuoteRef.current = null;
          versioneCaricataRef.current = null;
          throw eRighe;
        }
      }

      // Inserire i nuovi allegati prima di rimuovere i vecchi: un errore di
      // caricamento non deve cancellare quelli già collegati al preventivo.
      const { data: currentAttachments, error: attachmentsReadError } = await supabase
        .from("quote_pdf_attachments").select("material_id").eq("quote_id", quoteId!);
      if (attachmentsReadError) throw attachmentsReadError;
      const currentMaterialIds = new Set(currentAttachments.map((a) => a.material_id));
      const materialsToAdd = [...new Set(selectedMaterials)].filter((mId) => !currentMaterialIds.has(mId));
      if (materialsToAdd.length > 0) {
        const { error: attachmentsInsertError } = await supabase.from("quote_pdf_attachments").insert(
          materialsToAdd.map((mId) => ({
            quote_id: quoteId!,
            material_id: mId,
            sort_order: selectedMaterials.indexOf(mId),
          }))
        );
        if (attachmentsInsertError) throw attachmentsInsertError;
      }
      const materialsToRemove = [...currentMaterialIds].filter((mId) => !selectedMaterials.includes(mId));
      if (materialsToRemove.length > 0) {
        const { error: attachmentsDeleteError } = await supabase.from("quote_pdf_attachments")
          .delete().eq("quote_id", quoteId!).in("material_id", materialsToRemove);
        if (attachmentsDeleteError) throw attachmentsDeleteError;
      }

      // Preventivi V2 — calcolo provvigione teorica (non-blocking)
      if (quoteId && salespersonId) {
        try {
          const { error: commissionError } = await supabase.rpc("compute_quote_commission", { p_quote_id: quoteId });
          if (commissionError) throw commissionError;
        } catch (commErr) {
          console.warn("compute_quote_commission failed (non-critical):", commErr);
        }
      }

      const { data: savedQuote, error: savedQuoteError } = await supabase.from("quotes")
        .select("subtotal, discount_amount, vat_amount, total, updated_at")
        .eq("id", quoteId!).eq("company_id", companyId).single();
      if (savedQuoteError) throw savedQuoteError;
      assertSavedQuoteAmounts(savedQuote, { subtotal, discount_amount: discountAmt, vat_amount: vatAmount, total });
      versioneCaricataRef.current = savedQuote.updated_at;
      if (quoteId && aiRichiestaId && aiRichiestaId !== existingQuote?.ai_richiesta_id) {
        try {
          const { data: collegato, error } = await supabase.from("quotes").update({ ai_richiesta_id: aiRichiestaId })
            .eq("id", quoteId).eq("company_id", companyId).eq("updated_at", savedQuote.updated_at)
            .select("updated_at").maybeSingle();
          if (error || !collegato) throw new Error("Collegamento AI non confermato");
          versioneCaricataRef.current = collegato.updated_at;
        } catch {
          console.warn("[preventivi] Collegamento all’attività AI non disponibile");
        }
      }
      setLastSavedHash(draftSerialized);
      lastCloudSavedSnapshotRef.current = draftSerialized;
      setErroreBozza(null);
      const laterInput = quoteDraftInputHash(latestDraftSerializedRef.current) !== quoteDraftInputHash(draftSerialized);
      if (isEdit && !laterInput) clearQuoteDraft();
      if (opts?.autosave) return; // Nessun refetch che possa cancellare input in corso.
      if (laterInput) {
        toast.info(tr("Versione salvata. Le modifiche inserite durante il salvataggio restano da salvare."));
        return;
      }
      if (!isEdit) newQuoteCompletedRef.current = true;
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.detail(quoteId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.items(quoteId) });
      toast.success(isEdit ? tr("Preventivo aggiornato") : tr("Preventivo creato"));
      clearQuoteDraft(); // salvato a DB → la bozza locale non serve più
      if (opts?.anteprima && quoteId) {
        setAnteprimaLoading(true);
        try {
          const { data: pdf, error: ePdf } = await supabase.functions.invoke(
            "generate-quote-pdf",
            { body: { quote_id: quoteId } },
          );
          if (ePdf) throw ePdf;
          const blob = await fetchQuotePdf(pdf?.signed_url);
          setAnteprimaPdf({ blob, path: pdf?.pdf_path, quoteId });
          // Anche il PDF aggiorna il preventivo (percorso e data del file).
          await rileggiVersione(quoteId);
          if (!isEdit) setPendingEditNavId(quoteId);
        } catch (ePrev: unknown) {
          toast.error(tr("Anteprima non riuscita"), {
            description: messaggioErrore(ePrev),
          });
          navigate(`${listaPreventivi}/${quoteId}`);
        } finally {
          setAnteprimaLoading(false);
        }
      } else {
        navigate(`${listaPreventivi}/${quoteId}`);
      }
    } catch (err: unknown) {
      const conflitto = isConflittoModifica(err);
      const temporaneo = opts?.autosave && !conflitto && erroreSalvataggioTemporaneo(err);
      const tentativo = temporaneo ? (erroreAttuale?.tentativo ?? -1) + 1 : null;
      setErroreBozza({
        ambito: ambitoSalvataggio,
        tentativo,
        messaggio: conflitto
          ? "Preventivo modificato da un’altra persona. Ricarica e recupera la bozza locale."
          : temporaneo && tentativo !== null && tentativo < 3
            ? "Bozza locale salvata. Stiamo riprovando a sincronizzarla."
            : "Salvataggio non completato. La bozza resta su questo dispositivo.",
      });
      if (opts?.autosave) return;
      if (isConflittoModifica(err)) {
        // Non è un guasto: è una persona che ha salvato prima di te. Quello
        // che hai scritto resta sullo schermo, così non va perso.
        toast.error(tr("Qualcun altro ha salvato questo preventivo"), {
          description: err.message,
          duration: 10000,
          action: { label: tr("Ricarica"), onClick: () => window.location.reload() },
        });
        return;
      }
      const errMsg = err instanceof Error ? err.message : (err as { message?: string })?.message || "Errore salvataggio";
      toast.error(tr("Salvataggio non completato"), { description: tr("{errMsg} I dati inseriti restano in questa pagina.", { errMsg: String(errMsg ?? "") }), duration: 10000 });
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  // Payload completo e guardia di versione condivisi con il salvataggio manuale.
  const puoSalvareBozza = !!(isEdit && existingQuote && draftReady && lastSavedHash &&
    !recoverableDraft && !saving && canEditPreventivi && clientName.trim() &&
    existingItemsLoaded && existingAttachmentsLoaded && !paymentPlanError(paymentPhases) &&
    !righeConMisureIncomplete(items) &&
    ["bozza", "draft"].includes(existingQuote.status || "") && lastSavedHash !== draftSerialized);
  const salvaAutomaticamente = () => { void handleSave("bozza", { autosave: true }); };
  useBoundedAutosave(draftSerialized, puoSalvareBozza && !autosaveFailed, salvaAutomaticamente, ambitoSalvataggio);
  useQuoteAutosaveRetry(erroreAttuale?.tentativo ?? null, puoSalvareBozza, salvaAutomaticamente, ambitoSalvataggio);

  // ─── Render ───────────────────────────────────────────────────────────────

  const clientReady = !!clientName.trim();
  const productLines = items.filter((item) => !["nota", "subtotale", "sconto"].includes(item.item_category));
  const productsReady = productLines.length > 0 && productLines.every((item) => !!item.name.trim());
  const paymentError = paymentPlanError(paymentPhases);
  const quoteReady = clientReady && productsReady && !paymentError && !righeConMisureIncomplete(items) && prezziVenditaCompleti(items, prezzoManuale) && !ivaMistaError;

  // Prima le voci, poi la definizione del prezzo: stessa sequenza in modifica e riepilogo.
  const priceAndDiscountPanel = productLines.length > 0 ? (
        <Card className="border-orange-200">
          <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-2">
            <CardTitle className="text-base">{tr("Prezzo e sconto")}</CardTitle>
            {/* Telefono no: la spiegazione sotto il titolo. */}
            <p className="text-sm text-muted-foreground max-sm:hidden">{tr("Usa i prezzi dei prodotti oppure concorda un prezzo unico. L'anteprima si aggiorna con i valori applicati.")}</p>
          </CardHeader>
          <CardContent className="space-y-4 max-sm:space-y-3 max-sm:p-3 max-sm:pt-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                {isEdit && id ? <QuoteDiscountControl quoteId={id} currentDiscount={discountPercent} approvalStatus={approvalStatus} onDiscountChange={setDiscountPercent} />
                  : <ScontoGlobaleField id="quote-sconto-globale" value={discountPercent} onCommit={setDiscountPercent} imponibileLordo={subtotal} tipoLavoro={tipoLavoro || "classico"} />}
                {!isEdit && listinoCliente?.attivo && (listinoCliente.sconto_globale_pct ?? 0) > 0 && <p className="text-xs text-muted-foreground">{tr("Sconto concordato nel listino cliente: {sconto_globale_pct}%. Inseriscilo qui per verificarlo con le regole aziendali.", { sconto_globale_pct: String(listinoCliente.sconto_globale_pct ?? "") })}</p>}
                {discountPercent > 0 && <p className="text-xs font-medium text-emerald-700">{tr("Risparmio sul prezzo IVA esclusa: {discountAmt}", { discountAmt: formatCurrency(discountAmt) })}</p>}
              </div>
              <div className="space-y-2">
                <PrezzoPreventivoAMano id="quote-prezzo-manuale" companyId={companyId} value={prezzoManuale} sommaVoci={totaliPro.somma_voci} showDisabledHint onCommit={(v) => {
                  setPrezzoManuale(v);
                  if (v && prezzoManualeIvaPct == null && !prezzoManualeIvaMista) setPrezzoManualeIvaPct(ivaPredefinita());
                  if (!v) { setPrezzoManualeIvaPct(null); setPrezzoManualeIvaMista(null); }
                }} />
                {totaliPro.prezzo_manuale && <div className="space-y-2">
                  {/* Aliquota unica o IVA mista 10%/22% scritte a mano (come la commessa). */}
                  <div className="flex items-center gap-2 text-xs">
                    <button type="button" onClick={() => setPrezzoManualeIvaMista(null)} className={`rounded-full border px-2.5 py-1 font-medium ${!prezzoManualeIvaMista ? "border-primary bg-primary/10 text-primary" : "border-slate-200 text-slate-600"}`}>{tr("Aliquota unica")}</button>
                    <button type="button" onClick={() => { setPrezzoManualeIvaMista(prezzoManualeIvaMista ?? quoteIvaVuote("net")); setPrezzoManualeIvaPct(null); }} className={`rounded-full border px-2.5 py-1 font-medium ${prezzoManualeIvaMista ? "border-primary bg-primary/10 text-primary" : "border-slate-200 text-slate-600"}`}>{tr("IVA mista · 10% e 22%")}</button>
                  </div>
                  {!prezzoManualeIvaMista ? (
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="quote-prezzo-manuale-iva">{tr("IVA sul prezzo manuale (%)")}</Label>
                      <Input id="quote-prezzo-manuale-iva" type="number" min={0} max={100} step={0.5} className="w-20" value={prezzoManualeIvaPct ?? 0} onChange={(e) => setPrezzoManualeIvaPct(Math.min(100, e.target.value.trim() ? Math.max(0, Number(e.target.value)) : null))} />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-slate-500">{tr("Le quote sono:")}</span>
                        {(["net", "gross"] as const).map((m) => (
                          <button key={m} type="button" onClick={() => setPrezzoManualeIvaMista((d) => d ? cambiaModalitaQuote(d, m) : d)} className={`rounded-full border px-2 py-0.5 ${prezzoManualeIvaMista.mode === m ? "border-primary bg-primary/10 text-primary" : "border-slate-200 text-slate-600"}`}>{m === "net" ? tr("IVA esclusa") : tr("IVA inclusa")}</button>
                        ))}
                      </div>
                      <QuoteIvaMista
                        value={prezzoManualeIvaMista}
                        onChange={setPrezzoManualeIvaMista}
                        error={ivaMistaError}
                        onUseTotal={() => { const s = calcolaQuoteIva(prezzoManualeIvaMista!); if (!s.error) setPrezzoManuale(s.net); }}
                      />
                    </div>
                  )}
                </div>}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 text-sm max-sm:px-3 max-sm:py-2 max-sm:text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 max-sm:gap-1">
                <span className="text-slate-500">{tr("Imponibile {imponibilePreventivo} + IVA {vatAmount}", { imponibilePreventivo: formatCurrency(imponibilePreventivo), vatAmount: formatCurrency(vatAmount) })}</span>
                <span className="font-semibold">{tr(totaliPro.progressivo.totaleCompleto?"Totale IVA inclusa":"Subtotale valorizzato IVA inclusa")} <strong className="ml-2 text-lg text-primary">{formatCurrency(total)}</strong></span>
              </div>
              {/* Ripartizione dell'IVA per aliquota: compare quando ci sono più
                  aliquote (IVA mista), così si vede la quota al 10% e al 22%. */}
              {ivaRighe.length > 1 && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600 tabular-nums">
                  {ivaRighe.map((r) => (
                    <span key={r.aliquota}>{tr("IVA {aliquota}%", { aliquota: String(r.aliquota) })}: <strong className="font-medium text-slate-800">{formatCurrency(r.valore)}</strong></span>
                  ))}
                </div>
              )}
              {ivaMistaError && <p className="mt-2 border-t border-amber-200 pt-2 text-xs font-medium text-amber-700">{ivaMistaError}</p>}
            </div>
            {/* Margine per chi lo può vedere (05/10/2026). Con una riga venduta
                senza costo non si mostra: contava zero quel costo, fino al 100%.
                Telefono no: margini e costi si guardano dal computer. */}
            {canViewImpresa && imponibilePreventivo > 0 && (
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm max-sm:hidden ${totaliPro.costi_completi ? "border-slate-200" : "border-amber-300 bg-amber-50/60"}`}>
                <span className="flex items-center gap-1.5 text-slate-600">
                  <TrendingUp className="h-3.5 w-3.5" /> {tr("Margine")}
                </span>
                {totaliPro.costi_completi ? (
                  <span className={`font-semibold tabular-nums ${{ red: "text-red-600", yellow: "text-amber-600", green: "text-emerald-700" }[semaforo(totaliPro.margine_totale_pct, impostazioni.margine_minimo_percentuale ?? 15, impostazioni.margine_target_default ?? 25)]}`}>
                    {totaliPro.margine_totale_pct.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 font-semibold text-amber-700">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {tr("Costi incompleti")}
                    {totaliPro.righe_senza_costo > 0 && ` · ${totaliPro.righe_senza_costo === 1 ? "1 riga senza costo" : `${totaliPro.righe_senza_costo} righe senza costo`}`}
                  </span>
                )}
              </div>
            )}
          </CardContent>
        </Card>
  ) : null;

  // Step config per QuoteStepper (replica look wizard FV)
  const stepperSteps: QuoteStep[] = STEPS.map((s) => ({
    key: s.key,
    label: s.label,
    labelBreve: s.labelBreve,
    icon: <s.icon className="h-4 w-4" />,
  }));

  // Edit mode: mostra un loader mentre il preventivo esistente viene caricato,
  // così l'utente non vede per un istante un form "vuoto" (che sembra nuovo).
  if (isEdit && quoteLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" aria-busy="true">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p>{tr("Caricamento preventivo…")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="preventivo-touch space-y-2 pb-24 [&_label]:text-xs sm:[&_label]:text-sm">
      {localEditor && <p role="note" className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{tr("Stessa bozza della chat, solo su questo browser. Le modifiche tornano a Silvio AI. Le voci incomplete restano opzionali, fuori dal totale. Nessun salvataggio nel gestionale o PDF remoto.")}</p>}
      {/* Recupero bozza locale, anche per un preventivo in modifica. */}
      {paymentError && step === 2 && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{tr("{paymentError} Correggi il piano prima di salvare o aprire il PDF. Le modifiche restano nella pagina.", { paymentError: String(paymentError ?? "") })}</div>}
      {recoverableDraft && (
        // Telefono: una riga («Bozza non salvata» + Ripristina / Ignora).
        <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between max-sm:flex-row max-sm:items-center max-sm:gap-2 max-sm:px-3 max-sm:py-2">
          <div className="flex items-start gap-2 text-sm text-amber-900 max-sm:min-w-0 max-sm:flex-1 max-sm:items-center max-sm:text-xs">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 max-sm:mt-0" />
            <span className="max-sm:hidden">
              {tr("Hai una")} <strong>{tr("bozza non salvata")}</strong> {tr("di un preventivo")}
              {recoverableDraft.savedAt ? tr(" del {valore}", { valore: new Date(recoverableDraft.savedAt).toLocaleString(intlCampo()) }) : ""}{tr(". Vuoi riprenderla?")}
            </span>
            <span className="truncate font-medium sm:hidden">{tr("Bozza non salvata")}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2 max-sm:gap-1">
            <Button size="sm" variant="outline" className="tap-compact h-8 bg-white" onClick={() => restoreQuoteDraft()}>
              {tr("Ripristina")}
            </Button>
            <Button size="sm" variant="ghost" className="tap-compact h-8 max-sm:px-2" onClick={() => { setRecoverableDraft(null); clearQuoteDraft(); }}>
              {tr("Ignora")}
            </Button>
          </div>
        </div>
      )}
      {/* Header (replica FvPageHeader) — telefono: senza riquadro né icona. */}
      <QuotePageHeader compatta
        className="testata-pagina"
        title={localEditor ? tr("Editor classico · bozza AI locale") : isEdit ? tr("Modifica preventivo") : tr("Nuovo preventivo")}
        subtitle={!isEdit && localDraftSaved && !localDraftFailed ? tr("Bozza su questo dispositivo") : undefined}
        leading={<Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg" onClick={() => localEditor ? localEditor.onBack() : navigate(listaPreventivi)}
          aria-label={localEditor ? tr("Torna alla chat") : tr("Torna ai preventivi")} title={localEditor ? tr("Torna alla chat") : tr("Preventivi")}><ArrowLeft className="h-4 w-4" /></Button>}
        actions={
          <>
            {/* Live totals badge */}
            {total > 0 && (
              <div className="hidden md:flex items-center gap-3 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{tr("Subtotale")}</p>
                  <p className="font-semibold tabular-nums text-slate-900">{formatCurrency(subtotal)}</p>
                </div>
                {discountAmt > 0 && (
                  <>
                    <div className="h-6 w-px bg-slate-200" />
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{tr("Sconto")}</p>
                      <p className="font-semibold tabular-nums text-orange-600">-{formatCurrency(discountAmt)}</p>
                    </div>
                  </>
                )}
                <div className="h-6 w-px bg-slate-200" />
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{tr("Totale")}</p>
                  <p className="font-bold tabular-nums text-orange-600">{formatCurrency(total)}</p>
                </div>
              </div>
            )}
            {canViewImpresa && isEdit && id && (
              <Link
                to={`/azienda/marketing/preventivi/${id}/margini`}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors h-9 max-sm:hidden"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                {tr("Margini")}
              </Link>
            )}
          </>
        }
      />

      {(erroreAttuale || localDraftFailed) && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
          {localDraftFailed ? tr("Bozza locale non protetta. Salva prima di uscire.") : erroreAttuale?.messaggio}
        </div>
      )}

      {giaMandato && (
        <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          {tr("Hai già mandato questo preventivo. Se salvi una modifica torna in bozza e il vecchio link non si può più firmare: poi rimandalo al cliente.")}
        </p>
      )}

      {/* Stepper (replica FvTabBar) */}
      <QuoteStepper compatta
        steps={stepperSteps}
        current={step}
        completedSteps={[
          clientReady,
          productsReady,
          quoteReady,
        ]}
        onSelect={setStep}
        allowJumpForward
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="min-w-0 space-y-4">
      {localEditor?.projectContext && <Suspense fallback={<p role="status">{tr("Recupero ipotesi e fasi…")}</p>}><QuoteWizardProjectPanel context={localEditor.projectContext} /></Suspense>}

      {/* ── STEP 0: Cliente ── */}
      {step === 0 && (
        <QuoteCard
          title={tr("Dati cliente")}
          icon={<User className="h-4 w-4" />}
          className="max-sm:p-3"
          titoloSoloDaComputer
        >
          <div className="space-y-5 max-sm:space-y-4">
            {/* Blocco 1: Selezione rapida da contatto — telefono: senza riquadro
                e senza la riga di spiegazione, è il primo campo e basta. */}
            <div className="rounded-lg border bg-muted/30 p-3 max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
              <SelezionaCliente clienteSiCollega
                collegatoId={contactId ?? customerId}
                collegatoOrigine={contactId ? "contatto" : "cliente"}
                collegatoNome={(contactId || customerId) ? (clientCompany || clientName || null) : null}
                etichetta={tr("Cerca contatto o cliente")}
                onScegli={handleClienteScelto}
                onScollega={() => { setContactId(null); setCustomerIdScelto(null); }}
                className="border-0 bg-transparent p-0"
              />
            </div>

            {/* Blocco 2: Anagrafica cliente */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground max-sm:hidden">
                {tr("Anagrafica cliente")}
              </h4>
              {/* Prima privato, azienda o Pubblica Amministrazione, poi il nome (30/10/2026). */}
              <SceltaTipoCliente valore={tipoCliente} onChange={setTipoClienteScelto} />
              {/* Telefono: email e telefono affiancati, il resto a tutta riga. */}
              <div className="grid grid-cols-2 gap-4 max-sm:gap-3">
                <div className="max-md:col-span-2">
                  <Label htmlFor={`${formId}-clientName`}>{tr("Nome cliente *")}</Label>
                  <Input id={`${formId}-clientName`} value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder={tr("Mario Rossi")} />
                </div>
                <div>
                  <Label htmlFor={`${formId}-clientEmail`}>Email</Label>
                  <Input id={`${formId}-clientEmail`} type="email" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} placeholder="mario@example.com" />
                </div>
                <div>
                  <Label htmlFor={`${formId}-clientPhone`}>{tr("Telefono")}</Label>
                  <Input id={`${formId}-clientPhone`} value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} placeholder="+39 333 1234567" />
                </div>
                {/* Privato o azienda (30/10/2026): i dati fiscali stavano in un riquadro chiuso «facoltativi»;
                    ora il privato vede il codice fiscale, l'azienda ragione sociale e partita IVA. */}
                <div className="col-span-2 space-y-3">
                  <div className={`grid grid-cols-1 items-start gap-4 ${tipoCliente === "pa" ? "md:grid-cols-2 lg:grid-cols-4" : tipoCliente !== "privato" ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                    {tipoCliente !== "privato" && <div>
                      <Label htmlFor="quote-client-company">{tipoCliente === "pa" ? tr("Ente") : tr("Ragione sociale")}</Label>
                      <Input id="quote-client-company" value={clientCompany} onChange={(e) => setClientCompany(e.target.value)} placeholder={tipoCliente === "pa" ? tr("Comune di …") : tr("Rossi Costruzioni S.r.l.")} />
                    </div>}
                    {tipoCliente !== "privato" && <div>
                      <Label htmlFor="quote-client-vat">{tipoCliente === "pa" ? tr("Partita IVA (se c'è)") : tr("Partita IVA")}</Label>
                      <Input id="quote-client-vat" inputMode="numeric" className="font-mono" value={clientVatNumber} onChange={(e) => setClientVatNumber(e.target.value)} placeholder={tr("11 cifre")} />
                      {avvisiFiscali.partitaIva && <p role="status" className="mt-1 text-[11px] text-amber-700">{avvisiFiscali.partitaIva}</p>}
                    </div>}
                    <div>
                      <Label htmlFor="quote-client-cf">{tipoCliente === "azienda" ? tr("Codice fiscale (se diverso)") : tr("Codice fiscale")}</Label>
                      <Input id="quote-client-cf" className="font-mono [&:not(:placeholder-shown)]:uppercase" value={clientFiscalCode} onChange={(e) => setClientFiscalCode(e.target.value)} placeholder={tipoCliente === "azienda" ? tr("Di solito uguale alla partita IVA") : tipoCliente === "pa" ? tr("11 cifre dell'ente") : tr("16 caratteri")} />
                      {avvisiFiscali.codiceFiscale && <p role="status" className="mt-1 text-[11px] text-amber-700">{avvisiFiscali.codiceFiscale}</p>}
                    </div>
                    {tipoCliente === "pa" && <div>
                      <Label htmlFor="quote-client-univoco">{tr("Codice univoco ufficio")}</Label>
                      <Input id="quote-client-univoco" className="font-mono [&:not(:placeholder-shown)]:uppercase" maxLength={10} value={clientCodiceUnivoco} onChange={(e) => setClientCodiceUnivoco(e.target.value)} placeholder={tr("6 caratteri (IPA)")} />
                      {avvisiFiscali.codiceSdi && <p role="status" className="mt-1 text-[11px] text-amber-700">{avvisiFiscali.codiceSdi}</p>}
                    </div>}
                  </div>
                </div>
                <div className="col-span-2">
                  <Label htmlFor="quote-client-address">{tr("Indirizzo")}</Label>
                  <CampoIndirizzo id="quote-client-address" value={clientAddress} onChange={setClientAddress} placeholder={tr("Via Roma 1, 20100 Milano (MI)")} />
                </div>
              </div>
            </div>

            {/* Blocco 3: Offerta */}
            <div className="space-y-3 border-t pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {tr("Offerta")}
              </h4>
              {/* Telefono: titolo e validità sulla stessa riga. */}
              <div className="grid grid-cols-3 gap-4 max-sm:gap-3">
                <div className="col-span-2">
                  <Label htmlFor={`${formId}-title`}>{tr("Titolo offerta")}</Label>
                  <Input id={`${formId}-title`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("es. Fornitura e posa serramenti PVC")} />
                </div>
                <div>
                  <Label htmlFor={`${formId}-validity`}><span className="max-sm:hidden">{tr("Validità (giorni)")}</span><span className="sm:hidden">{tr("Validità gg")}</span></Label>
                  <Input
                    id={`${formId}-validity`}
                    type="number"
                    min={1}
                    value={validityDays || ""}
                    onChange={(e) => setValidityDays(Math.max(0, parseInt(e.target.value) || 0))}
                    onBlur={() => { if (!validityDays) setValidityDays(30); }}
                  />
                </div>
                <div className="col-span-3">
                  <Label htmlFor={`${formId}-description`}>{tr("Descrizione")}</Label>
                  <Textarea id={`${formId}-description`} value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
                    placeholder={tr("Breve descrizione dei lavori (appare sul PDF)")} />
                </div>
                <details className="col-span-3 rounded-lg border p-3">
                  <summary className="cursor-pointer text-sm font-medium">{tr("Note per il cliente e per il team")}</summary>
                <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={`${formId}-notes`}>{tr("Note visibili al cliente")}</Label>
                    <Textarea id={`${formId}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={localEditor ? 3000 : undefined}
                      placeholder={tr("Pagamento, tempi consegna, garanzia...")} />
                  </div>
                  <div>
                    <Label htmlFor={`${formId}-internal-notes`}>{tr("Note interne")} <span className="text-muted-foreground font-normal">{tr("(non mostrate al cliente)")}</span></Label>
                    <Textarea id={`${formId}-internal-notes`} value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={2}
                      placeholder={tr("Info riservate per il team")} />
                  </div>
                </div>
                </details>
              </div>
            </div>

            {/* Blocco 3b: Come paga il cliente (firmate dal cliente, riportate in commessa) */}

            {/* Blocco 3c: ripartizione tra bonus edilizi (opt-in azienda). Si decide
                qui perché è quello che il cliente firma; la commessa la eredita. */}
            {bonusMultipliEnabled && (
              <div className="border-t pt-4">
                <BonusLinesCard
                  lines={bonusLines}
                  onChange={setBonusLines}
                  totaleCommessa={imponibilePreventivo}
                  vatRate={aliquotaMediaPreventivo}
                  datiCausale={{
                    cfBeneficiario: clientFiscalCode || null,
                    pivaImpresa: effectiveCompany?.vat_number ?? null,
                  }}
                />
              </div>
            )}

            {/* Blocco 4: Dettagli lavoro */}
            <div className="space-y-3 border-t pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {tr("Dettagli lavoro e assegnazione")}
              </h4>
            {!dettagliLavoroAperti ? (
              <button
                type="button"
                onClick={() => setDettagliLavoroAperti(true)}
                className="flex w-full items-center justify-between rounded-lg border border-dashed px-3 py-3 text-left text-sm max-sm:border-border"
              >
                <span>
                  <span className="font-medium">
                    {tr("Tipo di lavoro, commerciale, sede, indirizzo")}{impostazioni.chiedi_trasporto || haTariffeAlKm ? tr(", distanza") : ""}
                  </span>
                  <span className="block text-xs text-muted-foreground">{tipoLavoro || salespersonId || sedeId || indirizzoLavori || kmCantiere > 0 ? tr("Compilati: tocca per vedere") : tr("Facoltativi: tocca per compilare")}</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <Label>{tr("Tipo di lavoro")}</Label>
                <Select value={tipoLavoro || "__none__"} onValueChange={(v) => setTipoLavoro(v === "__none__" ? "" : v)}>
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Seleziona tipo...")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tr("Nessuno specificato")}</SelectItem>
                    {categorie.map((c) => (
                      <SelectItem key={c.id} value={c.nome}>
                        {c.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2">
                <Label>{tr("Commerciale assegnato")}</Label>
                <Select
                  value={salespersonId ?? "__none__"}
                  onValueChange={(v) => setSalespersonId(v === "__none__" ? null : v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Seleziona commerciale")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tr("Nessuno (provvigione non calcolata)")}</SelectItem>
                    {salespeople.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.first_name} {s.last_name}
                        {s.compensation_mode === "fixed_only" && ` ${tr("— solo fisso")}`}
                        {s.compensation_mode === "fixed_plus_commission" && ` ${tr("— fisso+provv")}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">
                  {tr("La provvigione teorica viene calcolata automaticamente in base alla configurazione del commerciale.")}
                </p>
              </div>
              {/* v8.6.42 — Sede operativa del preventivo (analytics MV) */}
              <div className="md:col-span-2">
                <SedeSelect
                  label={tr("Sede operativa")}
                  placeholder={tr("Sede operativa (opzionale)")}
                  value={sedeId}
                  onChange={setSedeId}
                />
              </div>
              <div className="md:col-span-2">
                <Label htmlFor="quote-work-address">{tr("Indirizzo lavori (se diverso da cliente)")}</Label>
                <CampoIndirizzo
                  id="quote-work-address"
                  value={indirizzoLavori}
                  maxLength={localEditor ? 300 : undefined}
                  onChange={setIndirizzoLavori}
                  placeholder={tr("Via, Città")}
                />
              </div>
              {impostazioni.chiedi_piano_installazione && (
                <div className="md:col-span-2">
                  <Label>{tr("Piano di installazione")}</Label>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {[
                      { v: 0, l: "Piano Terra" },
                      { v: 1, l: "1° Piano" },
                      { v: 2, l: "2° Piano" },
                      { v: 3, l: "3° Piano" },
                      { v: 4, l: "4° Piano" },
                      { v: 5, l: "5°+" },
                    ].map(({ v, l }) => (
                      <button
                        key={v}
                        onClick={() => setPianoInstallazione(v)}
                        className={`px-3 py-1 rounded-full text-sm border transition-colors ${
                          pianoInstallazione === v
                            ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                            : "border-border hover:bg-muted"
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* Anche senza «Chiedi trasporto», se il listino ha tariffe al km:
                  la distanza è la quantità delle loro righe (05/10/2026). */}
              {(impostazioni.chiedi_trasporto || haTariffeAlKm) && (
                <div>
                  <Label>{tr("Distanza cantiere (km)")}</Label>
                  <Input
                    type="number"
                    value={kmCantiere}
                    onFocus={() => {
                      kmAlFocusRef.current = kmCantiere;
                      if (kmCantiere > 0) kmRigheRef.current = kmCantiere;
                    }}
                    onChange={(e) =>
                      setKmCantiere(parseFloat(e.target.value) || 0)
                    }
                    onBlur={() => {
                      // Le righe al km che seguivano la distanza prendono quella nuova
                      // (allineaRigheAlKm); a fine modifica, non a ogni cifra.
                      const prima = kmAlFocusRef.current > 0 ? kmAlFocusRef.current : (kmRigheRef.current ?? 0);
                      if (kmCantiere > 0 && kmCantiere !== prima) {
                        setItems((prev) => allineaRigheAlKm(prev, prima, kmCantiere));
                        kmRigheRef.current = kmCantiere;
                      }
                    }}
                    placeholder="0"
                  />
                </div>
              )}
            </div>
            )}
            </div>
          </div>
        </QuoteCard>
      )}

      {/* ── STEP 1: Prodotti ── */}
      {step === 1 && (
        <div className="flex gap-6 items-start">
          {/* Left: items list */}
          <div className="flex-1 min-w-0 space-y-4">
            {!localEditor && <QuoteCustomFieldsPanel />}
            {!localEditor && canEditPreventivi && permissions.canViewMargins && permissions.canViewCosts && !saving && (
              <CombinaInterventi cliente={clientName} onImport={(rows,level) => {
                setItems(prev=>[...prev,...righePreventivo(rows,level,prev.length)]);
              }} />
            )}
            {/* AI Quote Panel — anche su telefono (testo, voce, foto): generare le
                righe con l'AI dal cantiere è il caso d'uso; lì è compatto. */}
              {companyId && !localEditor && (
              <div>
              {consentiPreventivoConversazionale(companyId) ? <Suspense fallback={<p role="status">{tr("Preparo Silvio AI…")}</p>}><ClassicWizardAiEntry companyId={companyId} draft={draftSnapshot} preview={livePreviewProps} defaultVat={ivaPredefinita()} onApply={(righe, richiestaId) => {
                setItems(righe);
                if (idAttivitaValido(richiestaId)) setPropostaAiUsata({ ambito: ambitoRichiestaAi, id: richiestaId });
              }} autoOpen={searchParams.get('ai') === '1' && !aiEntryOpened} onAutoOpened={() => setAiEntryOpened(true)} /></Suspense> : <AIQuotePanel
                key={`${companyId}:${id ?? "nuovo"}`}
                companyId={companyId}
                tipoLavoro={tipoLavoro}
                pianoInstallazione={pianoInstallazione}
                onRigheGenerate={async (sezioni, richiestaId) => {
                  // One preparation and one state update, including VAT links
                  // across sections. A failure cannot insert half the proposal.
                  await aggiungiSezione("Proposta AI", sezioni.flatMap(sez => sez.righe));
                  if (idAttivitaValido(richiestaId)) setPropostaAiUsata({ ambito: ambitoRichiestaAi, id: richiestaId });
                }}
              />}
              </div>
            )}
            <Card>
              <CardHeader className="max-sm:p-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="max-sm:text-base">{tr("Prodotti e lavori")}</CardTitle>
                  {(erroreListino || listinoCommittente?.avviso) && <p role="status" className="w-full text-sm text-amber-800">
                    {erroreListino ? tr("Listino non disponibile. Riprova prima di usare i prezzi concordati.") : tr(listinoCommittente?.avviso ?? "")}
                  </p>}
                    <DaCompletarePreventivo documento={title||"Preventivo"} voci={items.map((r,i)=>({id:identitaVoceProgressiva(r)||String(i),nome:r.name,progressione:r.progressione_dati}))} vediCosti={canViewImpresa} onApri={(id,campo)=>{const node=document.getElementById('quote-progress-'+id);node?.scrollIntoView?.({block:'center'});node?.querySelector<HTMLElement>('[data-progress-field="'+campo+'"] select')?.focus();}}/>
                  <Button type="button" size="sm" variant="outline" className="max-lg:hidden" onClick={() => addItemPro("nota")}><StickyNote className="mr-2 h-4 w-4" />{tr("Aggiungi descrizione")}</Button>
                  {preventivatoreUnifiedOn ? (
                    // Sprint A: entry point unificato. Le azioni secondarie
                    // (Riga libera/Sconto/Subtotale) sono dentro il dialog
                    // stesso; Nota/Trasporto/Nolo restano accessibili dal
                    // menu "Altro" sottostante per non rompere il flusso
                    // avanzato degli utenti abituati.
                    // Telefono: i tre bottoni su una riga, «Aggiungi prodotti» a riempire.
                    <div className="flex flex-wrap gap-2 max-sm:w-full">
                      <Button size="sm" variant="brand" className="max-sm:min-w-0 max-sm:flex-1" onClick={() => {setAddItemTab("prodotti"); setAddItemOpen(true);}}>
                        <Plus className="h-4 w-4 mr-1" /> {tr("Prodotti")}
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="max-sm:flex-1" onClick={() => {setAddItemTab("manodopera"); setAddItemOpen(true);}}>
                        <Plus className="h-4 w-4 mr-1" /> {tr("Manodopera")}
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="max-sm:flex-1" onClick={() => {setAddItemTab("servizi"); setAddItemOpen(true);}}>
                        <Plus className="h-4 w-4 mr-1" /> {tr("Servizi")}
                      </Button>
                      {vociDalContratto.length > 0 && (
                        <Button type="button" size="sm" variant="outline" className="max-sm:flex-1" onClick={() => setVociContrattoOpen(true)}>
                          <FileSignature className="h-4 w-4 mr-1" /> {tr("Dal contratto")}
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="sm" className="max-sm:w-9 max-sm:shrink-0 max-sm:px-0" aria-label={tr("Altro")}>
                            <ChevronDown className="h-4 w-4 mr-1 max-sm:mr-0" /> <span className="max-sm:hidden">{tr("Altro")}</span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          <DropdownMenuItem onClick={() => addItemPro("posa")}>
                            <Plus className="h-4 w-4 mr-2" /> {tr("Lavorazione libera")}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setBundleOpen(true)}>
                            <Layers className="h-4 w-4 mr-2" /> {tr("Kit")}
                          </DropdownMenuItem>
                          {haSerramenti && (
                            <DropdownMenuItem onClick={() => setRilievoOpen(true)}>
                              <Ruler className="h-4 w-4 mr-2" /> {tr("Rilievo per posizioni")}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => addItemPro("nota")}>
                            <StickyNote className="h-4 w-4 mr-2" /> {tr("Descrizione senza prezzo")}
                          </DropdownMenuItem>
                          {!localEditor && <DropdownMenuItem onClick={() => setImportaComputo(true)}><FileStack className="mr-2 h-4 w-4" />{tr("Importa computo o elenco voci")}</DropdownMenuItem>}
                          {tariffe.filter((t) => t.tipo === "trasporto")
                            .length > 0 && (
                            <DropdownMenuItem
                              onClick={() => {
                                const t = tariffe.find(
                                  (x) => x.tipo === "trasporto"
                                );
                                if (t) addTariffa(t, "trasporto");
                              }}
                            >
                              <Truck className="h-4 w-4 mr-2" /> {tr("Trasporto")}
                            </DropdownMenuItem>
                          )}
                          {tariffe.filter((t) => t.tipo === "nolo").length >
                            0 && (
                            <DropdownMenuItem
                              onClick={() => {
                                const t = tariffe.find(
                                  (x) => x.tipo === "nolo"
                                );
                                if (t) addTariffa(t, "nolo");
                              }}
                            >
                              <Layers className="h-4 w-4 mr-2" /> {tr("Nolo")}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => setSearchOpen(true)} size="sm">
                        <Plus className="h-4 w-4 mr-1" /> {tr("Dal listino")}
                      </Button>
                      {vociDalContratto.length > 0 && (
                        <Button type="button" size="sm" variant="outline" onClick={() => setVociContrattoOpen(true)}>
                          <FileSignature className="h-4 w-4 mr-1" /> {tr("Dal contratto")}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setBundleOpen(true)}
                      >
                        <Layers className="h-4 w-4 mr-1" /> {tr("Kit")}
                      </Button>
                      {/* MP-preventivi-v2: bottone "Serramento" top-level rimosso.
                          Il wizard serramenti e` ora accessibile tramite "Dal listino"
                          → selezione famiglia con assi, cosi` il tool resta generico
                          per tutte le tipologie di aziende. */}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => addItemPro("posa")}
                      >
                        <Plus className="h-4 w-4 mr-1" /> {tr("Lavorazione libera")}
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="sm">
                            <ChevronDown className="h-4 w-4 mr-1" /> {tr("Altro")}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          <DropdownMenuItem onClick={() => addItemPro("nota")}>
                            <StickyNote className="h-4 w-4 mr-2" /> {tr("Descrizione senza prezzo")}
                          </DropdownMenuItem>
                          {!localEditor && <DropdownMenuItem onClick={() => setImportaComputo(true)}><FileStack className="mr-2 h-4 w-4" />{tr("Importa computo o elenco voci")}</DropdownMenuItem>}
                          <DropdownMenuItem
                            onClick={() => addItemPro("sconto")}
                          >
                            <Tag className="h-4 w-4 mr-2" /> {tr("Sconto")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => addItemPro("subtotale")}
                          >
                            <Hash className="h-4 w-4 mr-2" /> {tr("Subtotale")}
                          </DropdownMenuItem>
                          {tariffe.filter((t) => t.tipo === "trasporto")
                            .length > 0 && (
                            <DropdownMenuItem
                              onClick={() => {
                                const t = tariffe.find(
                                  (x) => x.tipo === "trasporto"
                                );
                                if (t) addTariffa(t, "trasporto");
                              }}
                            >
                              <Truck className="h-4 w-4 mr-2" /> {tr("Trasporto")}
                            </DropdownMenuItem>
                          )}
                          {tariffe.filter((t) => t.tipo === "nolo").length >
                            0 && (
                            <DropdownMenuItem
                              onClick={() => {
                                const t = tariffe.find(
                                  (x) => x.tipo === "nolo"
                                );
                                if (t) addTariffa(t, "nolo");
                              }}
                            >
                              <Layers className="h-4 w-4 mr-2" /> {tr("Nolo")}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="max-sm:p-3 max-sm:pt-0">
                {/* FASE 7.3: banner suggerimenti sconti quantità + bundle */}
                {suggestions.length > 0 && (
                  <div className="mb-4 space-y-2">
                    {suggestions.map((s) => (
                      <div
                        key={s.key}
                        className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-900/50 dark:bg-amber-950/30"
                      >
                        <div className="flex-1">
                          {s.kind === "sconto" ? (
                            <>
                              <span className="font-medium text-amber-900 dark:text-amber-200">{tr("Sconto quantità applicabile: -{scontoPct}%", { scontoPct: String(s.scontoPct ?? "") })}</span>
                              <span className="text-amber-800 dark:text-amber-300">
                                {" "}{tr("su")} <b>{s.productName}</b> {tr("(da")} {s.daQuantita} {tr("pz)")}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="font-medium text-amber-900 dark:text-amber-200">{tr("Bundle suggerito: {nome} (-{sconto_bundle_pct}%)", { nome: String(s.bundle.nome ?? ""), sconto_bundle_pct: String(s.bundle.sconto_bundle_pct ?? "") })}</span>
                              <span className="text-amber-800 dark:text-amber-300">{" "}{tr("({matchedCount}/{totalCount} prodotti già presenti)", { matchedCount: String(s.matchedCount ?? ""), totalCount: String(s.totalCount ?? "") })}</span>
                            </>
                          )}
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="default"
                            onClick={() =>
                              s.kind === "sconto"
                                ? applicaScontoSuggestion(s)
                                : applicaBundleSuggestion(s)
                            }
                          >
                            {tr("Applica")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => ignoraSuggestion(s.key)}
                          >
                            {tr("Ignora")}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {items.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground max-sm:py-5">
                    <Package className="h-12 w-12 mx-auto mb-3 opacity-30 max-sm:hidden" />
                    <p className="font-medium max-sm:text-[13px]">{tr("Nessuna voce")}</p>
                    <p className="text-sm max-sm:hidden">
                      {tr("Aggiungi dal listino o crea una riga libera")}
                    </p>
                  </div>
                ) : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={items.map((_, i) => `item-${i}`)}
                      strategy={verticalListSortingStrategy}
                    >
                  <div className="space-y-2">
                    {items.map((item, idx) => {
                      const isChild = rigaCollegataAlProdotto(item);
                      const isNota = item.item_category === "nota";
                      const isSubtotale = item.item_category === "subtotale";
                      const isSconto = item.item_category === "sconto";

                      return (
                        <SortableItem
                          key={`item-${idx}`}
                          id={`item-${idx}`}
                          index={!isChild && !isNota && !isSubtotale && !isSconto ? idx : undefined}
                        >
                          {(dragHandle) => (
                        <div id={"quote-progress-"+(identitaVoceProgressiva(item)||String(idx))}
                          className={`group/row border rounded-lg p-2.5 flex gap-1.5 items-start transition-all hover:border-primary/40 hover:shadow-sm ${
                            isChild
                              ? "ml-6 bg-muted/20 border-dashed"
                              : "bg-card"
                          } ${
                            isNota
                              ? "bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50"
                              : ""
                          } ${
                            isSubtotale
                              ? "border-t-2 border-t-primary/30 bg-muted/30"
                              : ""
                          } ${
                            isSconto
                              ? "bg-orange-50/50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-900/50"
                              : ""
                          }`}
                        >
                          {/* Telefono no: niente trascinamento. */}
                          {!isChild && <span className="contents max-sm:hidden">{dragHandle}</span>}
                          {isChild && (
                            <span className="text-muted-foreground/60 text-xs mr-2 mt-2 shrink-0">
                              └
                            </span>
                          )}
                          {isSubtotale ? (
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-sm">
                                {tr("Subtotale")}
                              </span>
                              <span className="font-bold">
                                {/* Come il PDF: senza le righe opzionali, che non sono nel totale. */}
                                {formatCurrency(subtotaleFinoA(items, idx))}
                              </span>
                              <Button aria-label={tr("Elimina")}
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 md:h-7 md:w-7 text-destructive"
                                onClick={() => removeItem(idx)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ) : isNota ? (
                            <div className="flex items-start gap-2">
                              <StickyNote className="h-4 w-4 text-amber-500 shrink-0" />
                              <QuoteDescriptionFields name={item.name} description={item.description || ""} onChange={(field,value)=>updateItem(idx,field,value)} />
                              <Button aria-label={tr("Elimina")}
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 md:h-7 md:w-7 text-destructive"
                                onClick={() => removeItem(idx)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-2 flex-1">
                              <div className="flex gap-3 items-start">
                                {/* MP-preventivi-v2: thumbnail 48x48 per prodotti con foto */}
                                {!isSconto && !isSubtotale && !isNota && (() => {
                                  const img = resolveItemImage(item);
                                  return (
                                    <div className={`h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted border ${img ? "" : "hidden sm:block"}`}>
                                      {img ? (
                                        <img
                                          src={img}
                                          alt={item.name}
                                          loading="lazy"
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        <div className="flex h-full w-full items-center justify-center">
                                          <Package className="h-5 w-5 text-muted-foreground/50" />
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}
                                <div className="flex-1 min-w-0">
                              {!isSconto && !isNota && !isSubtotale && <ProgressioneVoceEditor voceId={identitaVoceProgressiva(item)||String(idx)} onMisura={()=>setMisureAperte(prev=>new Set([...prev,idx]))} onListino={()=>{setCatalogTarget(idx);setSearchOpen(true);}} unita={item.unit_of_measure} onCostoDaOfferta={(costo,stato)=>setItems(prev=>prev.map((r,i)=>i===idx?{...r,prezzo_acquisto:costo,progressione_dati:{...(r.progressione_dati??progressioneIniziale({quantita:r.quantity,vendita:r.unit_price})),costo:stato}}:r))} value={item.progressione_dati} quantita={item.quantity} vendita={item.unit_price} costo={item.prezzo_acquisto} vediCosti={canEditCostProgression} voci={items.map((r,i)=>({id:identitaVoceProgressiva(r)||String(i),nome:r.name,progressione:r.progressione_dati}))} onChange={p=>setItems(prev=>prev.map((r,i)=>i===idx?{...r,analisi_riga_id:identitaVoceProgressiva(r)||crypto.randomUUID(),progressione_dati:p,is_optional:!voceProgressivaInclusa(p)}:r))}/>}
                              {!isSconto && <QuoteLineKindFields item={item} onChange={patch => setItems(prev => prev.map((r, i) => i === idx ? { ...r, ...patch } : r))} />}
                              {!isSconto && item.unit_price === 0 && <Button type="button" variant="ghost" size="sm" onClick={() => updateItem(idx, "item_category", "nota")}>{tr("Usa come descrizione senza prezzo")}</Button>}
                              {/* Nome a larghezza piena: i campi numerici restano leggibili anche con l'anteprima a destra. */}
                              <div className="grid grid-cols-12 gap-2 items-end">
                                <div className="col-span-12">
                                  <Label className="text-xs max-sm:flex max-sm:items-baseline max-sm:justify-between">
                                    <span>
                                    {tr("Nome")}{" "}
                                    {isSconto && (
                                      <span className="text-red-500">
                                        {tr("(sconto)")}
                                      </span>
                                    )}
                                    </span>
                                    {/* Telefono: il totale della riga sta qui, sotto c'è posto per i campi. */}
                                    <span className={`sm:hidden text-[13px] font-semibold tabular-nums ${isSconto ? "text-red-600" : "text-foreground"}`}>
                                      {importoRiga(item)===null?tr("Da definire"):formatCurrency(importoRiga(item))}
                                    </span>
                                  </Label>
                                  <Input
                                    value={item.name}
                                    onChange={(e) =>
                                      updateItem(idx, "name", e.target.value)
                                    }
                                    placeholder={tr("Nome prodotto/servizio")}
                                    className={isSconto ? "text-red-600" : ""}
                                  />
                                  {/* La descrizione si scrive qui, per ogni riga (14/11/2026): prima si vedeva solo
                                      la prima riga, in corsivo, e non si poteva modificare. Si allarga col testo e
                                      gli a capo vanno nel PDF come scritti. */}
                                  {!isSconto && (
                                    <TestoCheCresce
                                      aria-label={`Descrizione: ${item.name || "riga"}`}
                                      value={item.description ?? ""}
                                      onChange={(e) => updateItem(idx, "description", e.target.value)}
                                      placeholder={tr("Descrizione per il cliente (facoltativa): gli a capo restano nel PDF")}
                                      minRighe={1}
                                      maxLength={20000}
                                      className="mt-1.5 text-sm"
                                    />
                                  )}
                                </div>
                                {/* Da 768px quantità, prezzo, sconto, IVA e totale su una riga (prima solo da 1536):
                                    con 30 voci su tablet la pagina si accorcia di una riga per voce (collaudo 23/11/2026). */}
                                <div className="col-span-6 md:col-span-3 max-sm:col-span-4">
                                  <Label className="text-xs"><span className="max-sm:hidden">{tr("Quantità")}</span><span className="sm:hidden">{tr("Q.tà")}</span></Label>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    min={0}
                                    step={0.01}
                                    aria-label={`Quantità: ${item.name || "riga"}`}
                                    disabled={item.misureComputo?.attive}
                                    value={item.quantity==null || localEditor && (item as QuoteItemPro & { ai_missing_quantity?: boolean }).ai_missing_quantity ? '' : item.quantity}
                                    onChange={(e) =>
                                      updateItem(
                                        idx,
                                        "quantity",
                                        Math.max(0, parseFloat(e.target.value) || 0)
                                      )
                                    }
                                  />
                                </div>
                                {/* Riga di sconto (05/10/2026): si scrive l'importo, si salva in
                                    negativo e il totale scende. Prima il 100 scritto si sommava. */}
                                <div className="col-span-6 md:col-span-3 max-sm:col-span-4">
                                  <Label className="text-xs">{isSconto ? tr("Sconto €") : <><span className="max-sm:hidden">{tr("Prezzo unitario €")}</span><span className="sm:hidden">{tr("Prezzo €")}</span></>}</Label>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    min={0}
                                    step={0.01}
                                    aria-label={isSconto ? tr("Importo sconto: {nome}", { nome: item.name || tr("riga") }) : tr("Prezzo unitario: {nome}", { nome: item.name || tr("riga") })}
                                    value={item.unit_price==null || localEditor && (item as QuoteItemPro & { ai_missing_price?: boolean }).ai_missing_price ? '' : isSconto ? Math.abs(item.unit_price) : item.unit_price}
                                    onChange={(e) => {
                                      const valore = numeroProgressivo(e.target.value);
                                      updateItem(idx, "unit_price", isSconto ? prezzoRigaSconto(valore) : valore);
                                    }}
                                    className={isSconto ? "text-red-600" : ""}
                                  />
                                </div>
                                {!isSconto && <div className="col-span-4 md:col-span-2">
                                  <Label className="text-xs">{tr("Sconto %")}</Label>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    min={0}
                                    max={100}
                                    aria-label={tr("Sconto riga: {nome}", { nome: item.name || tr("riga") })}
                                    value={item.discount_percent}
                                    onChange={(e) =>
                                      updateItem(
                                        idx,
                                        "discount_percent",
                                        Math.min(100, Math.max(0, parseFloat(e.target.value) || 0))
                                      )
                                    }
                                  />
                                </div>}
                                <div className="col-span-4 md:col-span-2">
                                  <Label className="text-xs">{tr("IVA%")}</Label>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    aria-label={`IVA riga: ${item.name || "riga"}`}
                                    value={item.vat_rate ?? ''}
                                    onChange={(e) =>
                                      updateItem(
                                        idx,
                                        "vat_rate",
                                        Math.min(100, Math.max(0, parseFloat(e.target.value) || 0))
                                      )
                                    }
                                  />
                                </div>
                                <div className="col-span-4 md:col-span-2 flex items-end justify-end gap-1 max-sm:col-span-4 max-sm:col-start-9">
                                  <p
                                    className={`font-medium text-sm py-2 max-sm:hidden ${
                                      isSconto ? "text-red-600" : ""
                                    }`}
                                  >
                                    {importoRiga(item)===null || localEditor && ((item as QuoteItemPro & { ai_missing_price?: boolean; ai_missing_quantity?: boolean }).ai_missing_price || (item as QuoteItemPro & { ai_missing_quantity?: boolean }).ai_missing_quantity) ? tr("Da definire") : formatCurrency(importoRiga(item))}
                                  </p>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 max-sm:h-10 max-sm:w-10"
                                        aria-label={tr("Azioni voce: {nome}", { nome: item.name || tr("riga") })}
                                      >
                                        <MoreVertical className="h-4 w-4" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                      <DropdownMenuItem
                                        onClick={() => duplicaRiga(idx)}
                                      >
                                        {tr("Duplica")}
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() =>
                                          updateItem(
                                            idx,
                                            "is_optional",
                                            !item.is_optional
                                          )
                                        }
                                      >
                                        {item.is_optional
                                          ? localEditor ? tr("Conferma e includi nel parziale") : tr("Rimuovi optional")
                                          : tr("Rendi opzionale")}
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() =>
                                          updateItem(
                                            idx,
                                            "mostra_nel_pdf",
                                            !item.mostra_nel_pdf
                                          )
                                        }
                                      >
                                        {item.mostra_nel_pdf
                                          ? tr("Nascondi nel PDF")
                                          : tr("Mostra nel PDF")}
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => removeItem(idx)}
                                        className="text-destructive"
                                      >
                                        {tr("Elimina")}
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </div>
                              {/* MP-preventivi-v2: dettagli riga (misure + assi + descrizione) */}
                              {!isSconto && !isNota && (misureAperte.has(idx) || item.misura_x || item.misura_y || (item.axis_selections && Object.keys(item.axis_selections).length > 0)) && (
                                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                  {(misureAperte.has(idx) || item.misura_x || item.misura_y) && (
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-medium text-foreground/70">{tr("Misure:")}</span>
                                      <Input
                                        type="number"
                                        value={item.misura_x ?? ""}
                                        onChange={(e) => updateItem(idx, "misura_x", e.target.value === "" ? null : parseFloat(e.target.value))}
                                        className="h-7 w-20 text-xs"
                                        placeholder="L"
                                      />
                                      <span>×</span>
                                      <Input
                                        type="number"
                                        value={item.misura_y ?? ""}
                                        onChange={(e) => updateItem(idx, "misura_y", e.target.value === "" ? null : parseFloat(e.target.value))}
                                        className="h-7 w-20 text-xs"
                                        placeholder="H"
                                      />
                                      <span>{tr("mm")}</span>
                                    </div>
                                  )}
                                  {item.axis_selections && Object.entries(item.axis_selections).length > 0 && (
                                    <div className="flex items-center gap-1 flex-wrap">
                                      {Object.entries(item.axis_selections).map(([k, v]) => {
                                        const formatted = formatAxisEntry(item.family_id, k, v);
                                        return (
                                          <Badge key={k} variant="outline" className="text-[10px] font-normal">
                                            {formatted.label}: {formatted.value}
                                          </Badge>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                              </div>
                              </div>
                              {!isNota && !isSconto && !isSubtotale && !localEditor && <QuoteMisureRiga item={item} onChange={m => aggiornaMisureRiga(idx, m)} />}
                              {/* Badges visibili a tutti */}
                              {(item.is_optional || !item.mostra_nel_pdf) && (
                                <div className="flex items-center gap-2 mt-1">
                                  {item.is_optional && (
                                    <Badge variant="outline" className="text-xs">
                                      {tr("Opzionale")}
                                    </Badge>
                                  )}
                                  {!item.mostra_nel_pdf && (
                                    <Badge variant="secondary" className="text-xs">
                                      {tr("Nascosto PDF")}
                                    </Badge>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                          )}
                        </SortableItem>
                      );
                    })}
                  </div>
                    </SortableContext>
                  </DndContext>
                )}


              </CardContent>
            </Card>
          </div>


        </div>
      )}


      {step === 1 && priceAndDiscountPanel}

      {/* Advisor AI facoltativo: richieste solo su azione esplicita. */}
      {step === 1 && (
            // Telefono no: niente assistenti AI dentro il modulo.
            <details className="rounded-xl border p-4 max-sm:hidden"><summary className="cursor-pointer text-sm font-medium">{tr("Consigli commerciali AI (facoltativi)")}</summary>
              <QuoteAdvisorPanel
                contactId={contactId}
                clientName={clientName}
                projectDescription={description || title}
                projectType={tipoLavoro}
                proposedLines={items
                  .filter(
                    (i) =>
                      !["nota", "subtotale", "sconto"].includes(i.item_category) &&
                      !i.is_optional
                  )
                  .map((i) => ({
                    descrizione: i.name,
                    quantita: i.quantity,
                    prezzo_unitario: i.unit_price,
                    importo: importoRiga(i),
                  }))}
                proposedTotal={total}
                proposedMarginPct={
                  // Solo con tutti i costi: con una riga senza costo il margine è gonfiato.
                  totaliPro.costi_completi ? totaliPro.margine_totale_pct : null
                }
              />
            </details>
      )}

      {/* ── STEP 3: Riepilogo ── */}
      {step === 2 && (
        <QuoteCard
          title={tr("Controlla la tua offerta")}
          icon={<FileCheck className="h-4 w-4" />}
          className="max-sm:p-3"
        >
          <div className="space-y-6 max-sm:space-y-4">
                    <RiepilogoProgressivo riepilogo={totaliPro.progressivo} vediCosti={canViewImpresa}/>
            {!prezziVenditaCompleti(items, prezzoManuale) && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <span>{tr("Completa i prezzi di vendita prima di preparare l’offerta. I costi d’acquisto restano interni; puoi salvare una bozza.")}</span>
                <Button size="sm" variant="outline" onClick={() => setStep(1)}>{tr("Completa prezzi")}</Button>
              </div>
            )}
            {(!clientReady || !productsReady) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 max-sm:gap-2 max-sm:p-2.5 max-sm:text-xs">
                <span>{!clientReady ? tr("Inserisci il nome del cliente per preparare il PDF.") : tr("Aggiungi almeno un prodotto o servizio e completa i nomi delle righe.")}</span>
                <Button size="sm" variant="outline" onClick={() => setStep(!clientReady ? 0 : 1)}>{!clientReady ? tr("Completa cliente") : tr("Completa prodotti")}</Button>
              </div>
            )}
            {/* Client summary */}
            {contractFields.length > 0 && <div className="overflow-hidden rounded-lg border [&>section]:border-t-0">
              <DatiDelContratto testo={`${condizioniEffettive ?? ""}\n${legaliEffettivi ?? ""}`} valori={templateValues} preventivo={datiNotiContratto} onChange={setTemplateValues} />
            </div>}
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-orange-500" /> {tr("Cliente")}
              </h4>
              <div className="grid grid-cols-2 gap-2 text-sm rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                <div>
                  <span className="text-slate-500">{tr("Nome:")}</span>{" "}
                  <span className="font-medium">{clientName || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-500">{tr("Email:")}</span>{" "}
                  <span className="font-medium">{clientEmail || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-500">{tr("Azienda:")}</span>{" "}
                  <span className="font-medium">{clientCompany || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-500">{tr("Telefono:")}</span>{" "}
                  <span className="font-medium">{clientPhone || "—"}</span>
                </div>
                {tipoLavoro && (
                  <div className="col-span-2">
                    <span className="text-slate-500">{tr("Tipo di lavoro:")}</span>{" "}
                    <span className="font-medium">{tipoLavoro}</span>
                  </div>
                )}
                {indirizzoLavori && (
                  <div className="col-span-2">
                    <span className="text-slate-500">{tr("Indirizzo lavori:")}</span>{" "}
                    <span className="font-medium">{indirizzoLavori}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Items summary */}
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <Package className="h-3.5 w-3.5 text-orange-500" /> {tr("Prodotti (")}{items.length})
              </h4>
              {items.length > 0 ? (
                <>
                  {/* Desktop: tabella a 4 colonne */}
                  <div className="hidden md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tr("Prodotto")}</TableHead>
                          <TableHead className="text-right">{tr("Qtà")}</TableHead>
                          <TableHead className="text-right">{tr("Prezzo")}</TableHead>
                          <TableHead className="text-right">{tr("Totale")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {items.map((it, index) => (
                          <TableRow key={it.id ?? it.client_temp_id ?? index}>
                            <TableCell>
                              {it.name || "—"}
                              {it.is_optional && (
                                <Badge variant="outline" className="ml-2 text-xs">
                                  {tr("Opzionale")}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {it.quantity}
                            </TableCell>
                            <TableCell className="text-right">
                              {it.unit_price==null?tr("Da definire"):formatCurrency(it.unit_price)}
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {importoRiga(it)===null?tr("Da definire"):formatCurrency(importoRiga(it))}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile: card per riga (niente tabella schiacciata) */}
                  <div className="md:hidden space-y-2">
                    {items.map((it, index) => (
                      <div key={it.id ?? it.client_temp_id ?? index} className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="flex items-start justify-between gap-3">
                          <p className="min-w-0 font-medium text-sm leading-snug">
                            {it.name || "—"}
                            {it.is_optional && (
                              <Badge variant="outline" className="ml-1.5 text-[10px]">
                                {tr("Opzionale")}
                              </Badge>
                            )}
                          </p>
                          <p className="shrink-0 font-semibold text-sm tabular-nums text-slate-900">
                            {importoRiga(it)===null?tr("Da definire"):formatCurrency(importoRiga(it))}
                          </p>
                        </div>
                        <div className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                          {it.quantity} × {it.unit_price==null?tr("Da definire"):formatCurrency(it.unit_price)}
                          {it.discount_percent > 0 ? ` · −${it.discount_percent}%` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{tr("Nessuna voce")}</p>
              )}
            </div>

            {priceAndDiscountPanel}


            {/* #40 Governance — avviso NON bloccante doppia approvazione */}
            {approvazioneEsito?.richiedeApprovazione && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                <div>
                  <p className="font-medium">{tr("Richiede doppia approvazione")}</p>
                  <p className="text-xs mt-0.5">{tr("{motivo} Puoi comunque salvare e inviare: è un controllo di governance, non un blocco.", { motivo: String(approvazioneEsito.motivo ?? "") })}</p>
                </div>
              </div>
            )}

            {/* Documents */}
            {/* Render AI allegati */}

            {selectedMaterials.length > 0 && (
              <div>
                <h3 className="font-medium mb-2">{tr("Documenti allegati ({n})", { n: selectedMaterials.length })}</h3>
                <div className="flex flex-wrap gap-2">
                  {selectedMaterials.map((mId) => {
                    const m = materials.find((x) => x.id === mId);
                    return m ? (
                      <Badge key={mId} variant="secondary">
                        {m.name}
                      </Badge>
                    ) : null;
                  })}
                </div>
              </div>
            )}

            {/* Template / Aspetto Documento — telefono: solo se c'è da scegliere
                (con un modello solo è una sezione senza decisioni), a righe
                senza miniature. */}
            {offerTemplates.length > (isMobile ? 1 : 0) && (
              <div className="border-t pt-4">
                <h3 className="font-medium mb-3 flex items-center gap-2">
                  <Palette className="h-4 w-4" />
                  {tr("Aspetto del Documento")}
                </h3>
                <div className="space-y-4">
                  <div>
                    <Label className="text-sm">{tr("Offerta completa")}</Label>
                    <p className="mt-1 text-xs text-muted-foreground max-sm:hidden">
                      {tr("Copertina, testi, condizioni e stile sono inclusi nello stesso modello.")}
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {offerTemplates.map((tmpl) => {
                          const preview = resolveQuoteTemplatePreview(tmpl, templates, effectiveCompany?.brand_primary_color);
                          return (
                          <button type="button" key={tmpl.id} aria-pressed={effectiveSelectedTemplateId === tmpl.id}
                            onClick={() => { setSelectedTemplateId(tmpl.id); setLayoutOverride(null); }}
                            className={`flex flex-col items-center gap-3 rounded-xl border-2 p-4 text-left transition max-sm:gap-1 max-sm:p-3 ${effectiveSelectedTemplateId === tmpl.id ? "border-orange-500 bg-orange-50/50" : "border-slate-200 bg-slate-50 hover:border-orange-300"}`}>
                            <div className="pointer-events-none max-sm:hidden" aria-hidden="true"><QuoteTemplatePreview template={preview} companyName={effectiveCompany?.name} logoSrc={templateAssetUrl(tmpl.logo_url)} logoLightSrc={effectiveCompany?.brand_logo_dark_url ?? undefined} coverSrc={templateAssetUrl(preview.cover_image_url)} scale={0.25} /></div>
                            <span className="w-full text-sm font-semibold">{tmpl.name}{tmpl.is_default ? ` ${tr("· Predefinito")}` : ""}</span>
                            {tmpl.description && <span className="line-clamp-2 w-full text-xs text-muted-foreground max-sm:hidden">{tmpl.description}</span>}
                          </button>
                          );
                        })}
                    </div>
                  </div>
                  {/* Layout quick-select — su telefono 2 per riga: a 4 le anteprime erano francobolli */}
                  {/* Telefono no: l'impaginazione si ritocca dal computer. */}
                  <details className="rounded-lg border p-3 max-sm:hidden">
                    <summary className="cursor-pointer text-sm">{tr("Cambia solo l'impaginazione")}</summary>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      ["classic", "modern", "minimal", "bold"] as QuoteTemplateLayout[]
                    ).map((layout) => (
                      <button
                        key={layout}
                        onClick={() => setLayoutOverride(layout)}
                        className={`border rounded-lg p-2 text-center text-xs transition-all ${
                          (layoutOverride ?? selectedTemplate?.layout) === layout
                            ? "border-primary ring-1 ring-primary/30 bg-primary/5"
                            : "border-border opacity-60"
                        }`}
                      >
                        <QuoteTemplatePreview
                          template={{ ...selectedTemplate, layout }}
                          companyName={effectiveCompany?.name}
                          logoSrc={templateAssetUrl(selectedTemplate?.logo_url)}
                          logoLightSrc={effectiveCompany?.brand_logo_dark_url ?? undefined}
                          page="detail"
                          scale={0.16}
                        />
                        <span className="capitalize mt-1 block">{layout}</span>
                      </button>
                    ))}
                  </div>
                  </details>

                </div>
              </div>
            )}
          </div>
        </QuoteCard>
      )}

      {/* Opzioni e allegati nello stesso passaggio della revisione finale. */}
      {step === 2 && (
        // Telefono no: opzioni del PDF, render e allegati sono da scrivania.
        <details className="rounded-xl border border-slate-200 bg-white p-4 max-sm:hidden">
          <summary className="cursor-pointer font-medium">{tr("Personalizza PDF e allegati")} <span className="text-xs font-normal text-muted-foreground">{tr("· facoltativo")}{selectedMaterials.length ? tr(" · {n} allegati", { n: selectedMaterials.length }) : ""}</span></summary>
        <div className="mt-4 space-y-4">
            <QuoteRenderPicker
              contactId={contactId}
              selectedRenderIds={selectedRenders.map(r => r.id)}
              onSelectionChange={(renders) => setSelectedRenders(renders)}
            />
          {canEditPreventivi ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings2 className="h-4 w-4" />
                {tr("Contenuto del documento")}
                <Badge variant="secondary" className="ml-2 text-[10px]">{tr("Admin")}</Badge>
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                {tr("Le modifiche qui valgono solo per questo preventivo. I valori di default si configurano in")}{" "}
                <Link to="/azienda/impostazioni/margini#pdf-e-firma" className="underline">{tr("Impostazioni → Modelli preventivi e contratti → Prezzo e margini")}</Link>.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tr("Struttura tabella")}</h4>
                {[
                  { k: "pdfPrezziRiga", v: pdfPrezziRiga, s: setPdfPrezziRiga, l: "Mostra prezzo per ogni riga", h: "Colonne Prezzo/Sconto/IVA sulla riga. Se off: solo Nome+Q.tà+Totale." },
                  { k: "pdfSoloTotale", v: pdfSoloTotale, s: setPdfSoloTotale, l: "Solo totale finale (senza dettaglio righe)", h: "Omette del tutto la tabella prodotti." },
                  { k: "pdfSconti", v: pdfSconti, s: setPdfSconti, l: "Mostra sconti applicati", h: "Colonna sconto e riga sconto globale." },
                ].map(({ k, v, s, l, h }) => (
                  <div key={k} className="flex items-start justify-between gap-4 py-1.5">
                    <div className="flex-1">
                      <Label className="font-normal">{l}</Label>
                      <p className="text-xs text-muted-foreground">{h}</p>
                    </div>
                    <Switch checked={v} onCheckedChange={s} />
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t pt-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tr("Dettagli prodotto")}</h4>
                {[
                  { k: "pdfImmagini", v: pdfImmagini, s: setPdfImmagini, l: "Includi miniature prodotti", h: "Foto 40x40 nella riga (se disponibili in listino)." },
                  { k: "pdfMisure", v: pdfMisure, s: setPdfMisure, l: "Mostra misure (L × H mm)", h: "Sotto al nome per prodotti configurati con misure." },
                  { k: "pdfAttributi", v: pdfAttributi, s: setPdfAttributi, l: "Mostra attributi / varianti", h: 'Es. "Colore: Bianco · Vetro: Doppio".' },
                  { k: "pdfSchedeTecniche", v: pdfSchedeTecniche, s: setPdfSchedeTecniche, l: "Allega schede tecniche PDF", h: "Le schede dei prodotti del listino scelti, e i documenti selezionati sotto." },
                ].map(({ k, v, s, l, h }) => (
                  <div key={k} className="flex items-start justify-between gap-4 py-1.5">
                    <div className="flex-1">
                      <Label className="font-normal">{l}</Label>
                      <p className="text-xs text-muted-foreground">{h}</p>
                    </div>
                    <Switch checked={v} onCheckedChange={s} />
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t pt-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tr("Note & condizioni")}</h4>
                {[
                  { k: "pdfNoteCliente", v: pdfNoteCliente, s: setPdfNoteCliente, l: "Stampa note cliente", h: "Le note compilate nello Step 0 (visibili al cliente)." },
                ].map(({ k, v, s, l, h }) => (
                  <div key={k} className="flex items-start justify-between gap-4 py-1.5">
                    <div className="flex-1">
                      <Label className="font-normal">{l}</Label>
                      <p className="text-xs text-muted-foreground">{h}</p>
                    </div>
                    <Switch checked={v} onCheckedChange={s} />
                  </div>
                ))}
                {/* Il PDF con o senza la parte contrattuale, e le condizioni riscritte per questo cliente: la
                    stessa scheda dei preventivatori edili. In firma le condizioni ci sono sempre, le rimette
                    generate-quote-pdf. */}
                <CondizioniDelPreventivoCard campiAltrove datiPreventivo={datiNotiContratto}
                  progetto={{ condizioni_nel_pdf: pdfCondizioni ? null : false, condizioni_testo: condizioniTesto, condizioni_origine: condizioniOrigine }}
                  onChange={(patch) => {
                    if ("condizioni_nel_pdf" in patch) setPdfCondizioni(patch.condizioni_nel_pdf !== false);
                    if ("condizioni_testo" in patch) setCondizioniTesto(patch.condizioni_testo ?? null);
                    if ("condizioni_origine" in patch) setCondizioniOrigine((patch.condizioni_origine ?? null) as Record<string, unknown> | null);
                  }}
                  testoDelModello={effectiveTemplate.contractual_terms_text}
                  modelloAssociatoId={effectiveTemplate.condizioni_modello_id}
                  spenteNelModello={effectiveTemplate.show_contractual_terms === false}
                />
              </div>

              <div className="space-y-2 border-t pt-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tr("Firma & presentazione")}</h4>
                <div className="flex items-start justify-between gap-4 py-1.5">
                  <div className="flex-1">
                    <Label className="font-normal">{tr("Firma digitale abilitata")}</Label>
                    <p className="text-xs text-muted-foreground">{tr("Il cliente firma online con il codice OTP, dal link che riceve.")}</p>
                  </div>
                  <Switch checked={pdfFirma} onCheckedChange={setPdfFirma} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-1.5">
                  <div>
                    <Label className="font-normal text-sm">{tr("Watermark (opzionale)")}</Label>
                    <Input
                      value={pdfWatermarkText}
                      onChange={(e) => setPdfWatermarkText(e.target.value)}
                      placeholder={tr("es. \"BOZZA\", \"RISERVATO\"")}
                      className="mt-1 h-9"
                    />
                    <p className="text-xs text-muted-foreground mt-1">{tr("Vuoto = nessun watermark.")}</p>
                  </div>
                  <div>
                    <Label className="font-normal text-sm">{tr("Destinatario copia")}</Label>
                    <Select value={pdfCopiaDestinatario || "cliente"} onValueChange={setPdfCopiaDestinatario}>
                      <SelectTrigger className="mt-1 h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cliente">{tr("Copia cliente")}</SelectItem>
                        <SelectItem value="archivio">{tr("Copia archivio")}</SelectItem>
                        <SelectItem value="commerciale">{tr("Copia commerciale")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">{tr("Intestazione visibile nel PDF.")}</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          ) : (
            <Card>
              <CardContent className="p-4 flex items-start gap-3 text-sm text-muted-foreground">
                <Lock className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  {tr("Le impostazioni di generazione PDF sono gestite dall'amministratore. I valori correnti verranno applicati automaticamente al salvataggio.")}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{tr("Documenti Allegati")}</CardTitle>
            </CardHeader>
            <CardContent>
              {materials.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <FileStack className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p>{tr("Nessun materiale disponibile.")}</p>
                  <p className="text-sm">
                    {tr("Carica i PDF in Contenuti Multimediali, poi selezionali qui.")}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {materials.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center gap-3 p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                    >
                      <Checkbox
                        checked={selectedMaterials.includes(m.id)}
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setSelectedMaterials([...selectedMaterials, m.id]);
                          } else {
                            setSelectedMaterials(
                              selectedMaterials.filter((x) => x !== m.id)
                            );
                          }
                        }}
                      />
                      <FileStack className="h-5 w-5 text-muted-foreground shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{m.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.category} — {(m.file_size_bytes / 1024).toFixed(0)}{" "}
                          KB
                        </p>
                      </div>
                    </div>
                  ))}
                  <p className="text-sm text-muted-foreground mt-2">{tr("{n} documenti selezionati", { n: selectedMaterials.length })}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Render nella proposta: prima ci si arrivava SOLO dal wizard render,
              con l'immagine passata nell'indirizzo. Chi apriva un preventivo
              normale non aveva modo di attaccarci un render già fatto. */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                {tr("Render nella proposta")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {renderUrl ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {fotoPrima && (
                      <>
                        <figure className="space-y-1">
                          <img
                            src={fotoPrima}
                            alt={tr("Come è adesso")}
                            loading="lazy"
                            className="h-28 w-40 rounded-lg border object-cover"
                          />
                          <figcaption className="text-center text-[11px] text-muted-foreground">{tr("Adesso")}</figcaption>
                        </figure>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </>
                    )}
                    <figure className="space-y-1">
                      <img
                        src={renderUrl}
                        alt={tr("Anteprima render AI allegato al preventivo")}
                        loading="lazy"
                        className="h-28 w-40 rounded-lg border object-cover"
                      />
                      <figcaption className="text-center text-[11px] text-muted-foreground">{tr("Dopo il lavoro")}</figcaption>
                    </figure>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {tr("Il PDF del preventivo includerà una pagina finale \"Anteprima render AI\" con questa immagine e il disclaimer di legge.")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setSceltaRenderOpen(true)}>
                      <Sparkles className="mr-1 h-4 w-4" />
                      {tr("Cambia render")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setRenderUrl(null);
                        setRenderSessionId(null);
                        setRenderOriginalUrl(null);
                      }}
                    >
                      <Trash2 className="mr-1 h-4 w-4" />
                      {tr("Rimuovi dal preventivo")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    {tr("Un render di come verrà il lavoro, accanto ai numeri. Puoi sceglierne uno fra quelli già fatti, di qualunque verticale.")}
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setSceltaRenderOpen(true)}>
                    <Sparkles className="mr-1 h-4 w-4" />
                    {tr("Scegli un render")}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <SceltaRenderDialog
            open={sceltaRenderOpen}
            onOpenChange={setSceltaRenderOpen}
            contactId={contactId}
            onScegli={(r: RenderScelto) => {
              setRenderUrl(r.url);
              setRenderSessionId(r.sessionId);
              setRenderOriginalUrl(r.originalUrl);
            }}
          />
        </div>
        </details>
      )}

      {/* ── Pannello Finanziamento (Step 3 — Riepilogo) ──────────────────
          Mostrato dopo i totali del preventivo. Toggle off di default per
          backward-compat. Quando attivo, calcola la rata reale dalle
          tabelle finanziarie configurate (eic_tabelle_finanziamento). */}
      {step === 2 && (
        <div className="mt-4">
          <CronoprogrammaCard fasi={cronoprogramma} onChange={setCronoprogramma}
            fasiDelModello={(effectiveTemplate as unknown as { cronoprogramma?: unknown }).cronoprogramma} />
          <QuotePaymentTermsCard
            total={total}
            method={paymentMethod}
            phases={paymentPhases}
            onMethodChange={setPaymentMethod}
            onPhasesChange={setPaymentPhases}
          />
          <QuoteFinancingPanel
            quoteTotal={total}
            value={financingProposal}
            onChange={setFinancingProposal}
          />
        </div>
      )}

      </div>
      {/* Telefono: vuota (anteprima nel passo «Conferma»), ma lasciava una riga di 24px. */}
      <aside className="order-first min-w-0 lg:order-last lg:sticky lg:top-4 max-sm:hidden">
        <div className="hidden lg:block">
          {pdfVeroDisponibile ? (
            <PannelloAnteprima
              modalita={conPdfVero ? "pdf" : "veloce"}
              onModalita={impostaModalitaAnteprima}
              pdfDisponibile
              nota={conPdfVero
                ? tr("Il documento vero, come lo riceve il cliente: si rifà da solo poco dopo ogni modifica.")
                : tr("Bozza visiva: il documento vero è in «PDF vero».")}
            >
              {righeConMisureIncomplete(items) ? <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">{tr("Completa le misure o correggi le formule per aggiornare l'anteprima e salvare.")}</p> : conPdfVero && bozzaPerIlPdf
                ? <PdfVeroPreventivoClassico quoteId={isEdit ? id : null} bozza={bozzaPerIlPdf}
                    // Un preventivo salvato si stampa quando testata e righe sono arrivate: prima uscirebbe a metà.
                    attivo={colonnaAnteprimaVisibile && (!isEdit || (!!existingQuote && existingItemsLoaded))} />
                : <QuoteLivePreviewPanel {...livePreviewProps} />}
            </PannelloAnteprima>
          ) : <QuoteLivePreviewPanel {...livePreviewProps} />}
        </div>
        {/* Telefono no: l'anteprima è il passo «Conferma», il totale sta nella barra in basso. */}
        <details className="rounded-xl border bg-white p-3 lg:hidden max-sm:hidden">
          <summary className="cursor-pointer text-sm font-semibold">{tr("Mostra anteprima live · {total}", { total: formatCurrency(total) })}</summary>
          <div className="mt-3"><QuoteLivePreviewPanel {...livePreviewProps} /></div>
        </details>
      </aside>
      </div>

      {/* Sticky action bar (replica FvFooter) */}
      {/* md:pr-36 riserva lo spazio del FAB Silvio (fixed bottom-6 right-6, z-40):
          senza, il pulsante primario (Avanti/Salva) finiva SOTTO il FAB e il
          click sul 50-80% del CTA apriva Silvio invece di salvare. Su mobile il
          FAB desktop è hidden, quindi il padding è solo md+. */}
      {/* bottom-[84px] su mobile: la bottom-nav mobile (MobileBottomNav, pill
          flottante 80px, md:hidden, z-40) copriva la parte bassa dell'action
          bar — incluso il CTA "Avanti/Salva" → non tappabile su telefono. Da md
          in su la nav non c'è e l'action bar torna a bottom-0. */}
      <div data-ui="piede-preventivatore" data-piede-telefono="fisso" className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-0 left-0 right-0 xl:left-[280px] z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-4 md:pr-36 py-2 sm:py-3 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Stato salvataggio: solo da sm (su mobile è rumore, sotto c'è il totale) */}
            <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-500">
              {saving ? (
                <span className="flex items-center gap-1.5 text-blue-600 font-medium">
                  <Loader2 className="h-3 w-3 animate-spin" /> {tr("Salvataggio…")}
                </span>
              ) : autosaveFailed || localDraftFailed ? (
                <span className="flex items-center gap-1.5 text-red-600 font-medium">
                  <span className="w-2 h-2 rounded-full bg-red-500" /> {tr("Errore salvataggio")}
                </span>
              ) : localEditor ? <span>{tr("Bozza locale condivisa con la chat")}</span> : isEdit ? (
                <span className="flex items-center gap-1.5 text-emerald-600 font-medium">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  {lastSavedHash === draftSerialized ? tr("Modifiche salvate") : tr("Modifiche da salvare")}
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-slate-400">
                  <span className="w-2 h-2 rounded-full bg-slate-300" /> {recoverableDraft ? tr("Bozza da recuperare") : localDraftSaved ? tr("Bozza su questo dispositivo") : tr("Non ancora salvato")}
                </span>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStep(Math.max(0, step - 1))}
              disabled={step === 0}
              className="min-h-11 shrink-0 max-lg:w-11 max-lg:px-0"
              aria-label={tr("Indietro")}
            >
              <ArrowLeft className="size-4 lg:mr-1.5" />
              <span className="hidden lg:inline">{tr("Indietro")}</span>
            </Button>
          </div>

          {/* Totale live per mobile (desktop è nell'header): compatto, non spinge il wrap */}
          {total > 0 && (
            <div className="md:hidden flex items-center shrink-0 text-xs">
              <span className="font-bold text-orange-600 tabular-nums text-sm">
                {formatCurrency(total)}
              </span>
            </div>
          )}

          {/* Telefono: il bottone principale prende il posto che resta. */}
          <div className="flex gap-2 items-center shrink-0 max-sm:flex-1 max-sm:justify-end">
            {localEditor && <Button size="sm" onClick={localEditor.onBack}>{tr("Chat")}</Button>}
            {!localEditor && step === STEPS.length - 1 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSave("bozza", { anteprima: true })}
                disabled={saving || anteprimaLoading || !quoteReady}
                className="min-h-11 max-lg:px-2.5"
                aria-label={tr("Salva e apri PDF")}
              >
                {anteprimaLoading ? (
                  <Loader2 className="h-4 w-4 lg:mr-2 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4 lg:mr-2" />
                )}
                <span className="lg:hidden">PDF</span><span className="hidden lg:inline">{tr("Salva e apri PDF")}</span>
              </Button>
            )}
            {!localEditor && <Button
              variant="ghost"
              size="sm"
              onClick={() => handleSave("bozza")}
              disabled={saving}
              className={`min-h-11 px-2.5 text-slate-600 ${quoteReady && step === STEPS.length - 1 ? "max-lg:hidden" : ""}`}
              aria-label={tr("Salva bozza")}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 lg:mr-2 animate-spin" />
              ) : (
                <Save className="h-4 w-4 max-lg:hidden lg:mr-2" />
              )}
              <span>{tr("Salva")}</span>
            </Button>}
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={handleNext}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-2 text-sm font-bold rounded-lg text-white transition-all bg-gradient-to-br from-orange-500 to-eic-amber shadow-[0_4px_12px_rgba(249,115,22,0.3)] hover:-translate-y-px hover:shadow-[0_6px_16px_rgba(249,115,22,0.4)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 min-h-11 max-sm:flex-1 max-sm:justify-center"
              >
                {tr("Avanti")}<span className="hidden lg:inline"> · {STEPS[step + 1]?.label}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => localEditor ? localEditor.onBack() : handleSave("bozza", { complete: true })}
                disabled={saving || !quoteReady}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-2 text-sm font-bold rounded-lg text-white transition-all bg-gradient-to-br from-emerald-500 to-emerald-600 shadow-[0_4px_12px_rgba(16,185,129,0.3)] hover:-translate-y-px hover:shadow-[0_6px_16px_rgba(16,185,129,0.4)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 min-h-11 max-sm:flex-1 max-sm:justify-center"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileCheck className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">{localEditor ? tr("Torna alla chat") : tr("Salva preventivo")}</span>
                <span className="sm:hidden">{tr("Salva")}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Dialogs ── */}
      <Dialog
        open={!!anteprimaPdf}
        onOpenChange={(o) => {
          if (!o && anteprimaPdf) {
            setAnteprimaPdf(null);
            if (pendingEditNavId) {
              navigate(`${listaPreventivi}/${pendingEditNavId}/modifica`, { replace: true });
              setPendingEditNavId(null);
            }
          }
        }}
      >
        <DialogContent className="flex h-[min(88dvh,58rem)] w-[calc(100%_-_1rem)] max-w-4xl flex-col gap-2 rounded-xl p-3 sm:p-4">
          <DialogHeader className="shrink-0 pr-8 text-left">
            <DialogTitle>{tr("Anteprima PDF")}</DialogTitle>
            <DialogDescription className="sr-only">{tr("Il PDF del preventivo salvato.")}</DialogDescription>
          </DialogHeader>
          {anteprimaPdf && (
            <>
              <AnteprimaPdfVero genera={async () => anteprimaPdf.blob} chiave="preventivo-salvato" attivo
                className="h-auto min-h-0 flex-1 xl:h-auto xl:min-h-0" />
              {scaricato > 0 && companyId && !localEditor && <ChiediSeInviato companyId={companyId} id={anteprimaPdf.quoteId} statoDocumento={existingQuote?.status ?? "bozza"}
                cliente={clientName} titolo={`Preventivo ${existingQuote?.quote_number ?? ""}`.trim()} scaricato={scaricato} />}
              <DialogFooter className="shrink-0">
                <Button type="button" variant="outline" className="min-h-11" onClick={() => void downloadQuotePdf(anteprimaPdf.blob, anteprimaPdf.path).then((ok) => { if (ok) setScaricato((n) => n + 1); }).catch(() => toast.error(tr("Impossibile salvare il PDF. Riprova.")))}>
                  {tr("Scarica PDF")}
                </Button>
                {canEditPreventivi && (!existingQuote || preventivoInviabile(existingQuote.status)) && (
                  <Button type="button" className="min-h-11" onClick={() => navigate(
                    `${listaPreventivi}/${anteprimaPdf.quoteId}`, { state: { apriInvioFirma: true } },
                  )}>
                    {tr("Invia per firma")}
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ProductSearchDialog
        open={searchOpen}
        onClose={() => {setSearchOpen(false);setCatalogTarget(null);}}
        articoli={articoli}
        categorie={categorie}
        calcolaPrezzoProdotto={calcolaPrezzoProdotto}
        onConfirm={addProductFromCatalog}
      />

      {smaltimentoAsk && (
        <Dialog open={true} onOpenChange={() => setSmaltimentoAsk(null)}>
          <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{tr("Smaltimento materiale vecchio?")}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              {tr("Aggiungere una riga per lo smaltimento del materiale esistente?")}
            </p>
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                onClick={() => setSmaltimentoAsk(null)}
              >
                {tr("No grazie")}
              </Button>
              <Button onClick={() => addSmaltimento(smaltimentoAsk.parentIdx)}>
                {tr("Sì, aggiungi")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {importaComputo && <Suspense fallback={<p role="status">{tr("Apro l'importazione…")}</p>}><ImportaVociPreventivo open onOpenChange={setImportaComputo}
        vociPresenti={items.length} massimoVoci={1000} consentiAi={consentiPreventivoConversazionale(companyId)}
        notaDestinazione={tr("Le voci entrano in questo preventivo, con misure modificabili, IVA e sconti per riga.")}
        onAggiungi={voci => { setItems(prev => [...prev, ...righePreventivoDaComputo(voci, ivaPredefinita(), prev.length)]); setImportaComputo(false); }} /></Suspense>}
      {/* FASE 10.4: Apply bundle dialog (famiglie + prodotti + tariffe) */}
      <ApplyBundleDialog
        open={bundleOpen}
        onClose={() => setBundleOpen(false)}
        currentSortOrder={items.length}
        tariffe={tariffe}
        onAddItems={(newItems) => {
          setItems((prev) => {
            const base = [...prev];
            newItems.forEach((item, idx) => {
              base.push({ ...item, sort_order: base.length + idx });
            });
            return base;
          });
        }}
      />


      {/* Il rilievo: venti finestre in una schermata invece di venti wizard.
          Compare solo se l'azienda ha serramenti a listino. */}
      {haSerramenti && (
        <RilievoPosizioniDialog
          open={rilievoOpen}
          onClose={() => setRilievoOpen(false)}
          currentSortOrder={items.length}
          famiglie={articleFamilies}
          onAddItems={(nuovi) => {
            setItems((prev) => {
              const base = [...prev];
              nuovi.forEach((item, idx) => {
                base.push({ ...item, sort_order: base.length + idx });
              });
              return base;
            });
          }}
        />
      )}

      {vociDalContratto.length > 0 && (
        <VociContrattoDialog
          open={vociContrattoOpen}
          onClose={() => setVociContrattoOpen(false)}
          contratto={listinoCommittente?.contratto ?? null}
          tariffe={vociDalContratto}
          onAggiungi={(scelte) => setItems((prev) => [...prev, ...righeDaContratto(scelte, { iva: ivaPredefinita(), ordine: prev.length, contratto: listinoCommittente?.contratto })])}
        />
      )}

      {/* Sprint A — Preventivatore Unificato: dialog 3-stadi dietro feature flag. */}
      {preventivatoreUnifiedOn && (
        <AddItemDialog
          open={addItemOpen}
          initialTab={addItemTab}
          areaSuggerita={areaDaTipoLavoro(tipoLavoro)}
          existingItems={items}
          onClose={() => setAddItemOpen(false)}
          tariffe={tariffe}
          currentSortOrder={items.length}
          quantitaInizialeTariffa={t => quantitaInizialeTariffa(t, kmCantiere).quantita}
          prezzoUnitarioTariffa={t => calcolaTariffaAutomatica(t, 1, pianoInstallazione).prezzo_vendita}
          onAddTariffa={(t, q, prezzo) => { const ammesse = new Set(["posa", "trasporto", "tiro_piano", "smaltimento", "nolo", "pratica"]); addTariffa(t, ammesse.has(t.tipo) ? t.tipo : "posa", q, prezzo); }}
          onAddItems={(configured: ConfiguredItem[]) => {
            // I ConfiguredItem portano già `client_temp_id`/`parent_temp_id`
            // nel loro `quote_item`: li preserviamo as-is in `items` per poi
            // farne il mapping in SAVE (Step 9 — persist `parent_item_id`).
            // Qui ricalcoliamo solo il sort_order in base alla lunghezza
            // corrente, così evitiamo collisioni se il dialog è stato aperto
            // quando `items.length` era diversa.
            setItems((prev) => {
              const base = [...prev];
              configured.forEach((c) => {
                base.push({ ...c.quote_item, sort_order: base.length });
              });
              return base;
            });
          }}
          onAddFreeLine={() => addItemPro("posa")}
          onAddDiscount={() => addItemPro("sconto")}
          onAddSubtotal={() => addItemPro("subtotale")}
        />
      )}
    </div>
  );
}
