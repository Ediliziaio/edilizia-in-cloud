import { isValidHttpsUrl } from "@/lib/ads/httpsUrl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowRightCircle,
  BadgeEuro,
  Check,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Copy,
  Euro,
  FileText,
  Film,
  Filter,
  Image as ImageIcon,
  Info,
  Loader2,
  Megaphone,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { CampaignPageField } from "@/components/ads/CampaignPageField";
import { selectCampaignPage, type CampaignPage } from "../../../../supabase/functions/_shared/metaAdsPublicationSafety";
import { MetaIntegrationWizard } from "@/components/integrations/MetaIntegrationWizard";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BOTTONE_NUOVO, RICERCA_BARRA, TENDINA_STATO_BARRA, TestataScheda } from "@/components/orders/TestataScheda";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  buildMetaPublishRequest,
  draftToCampaignRow,
  metaCampaignToDraft,
  type AdsCampaignStatus,
  type AdsLocalCampaignDraft,
} from "@/lib/ads/campaignState";
import { cn } from "@/lib/utils";
import { edgeErrorDetail } from "@/lib/edgeFunctionError";
import { metaCampaignKeys, useMetaCampaigns } from "@/hooks/useMetaCampaigns";
import { useGoogleAdsCampaigns } from "@/hooks/useGoogleAdsCampaigns";
import { useGoogleAdsStats } from "@/hooks/useGoogleAdsStats";
import { useAdsAi, type VideoScript, type VideoScriptStyle } from "@/hooks/useAdsAi";
import { useAdSpendGuard, type AdSpendGuardConfig } from "@/hooks/useAdSpendGuard";
import { useMetaPixelConfig } from "@/hooks/useMetaPixelConfig";
import { AdsBotChatPanel } from "@/components/ads/AdsBotChatPanel";
import { PerformanceCharts } from "@/components/ads/PerformanceCharts";
import { useMetaInsights } from "@/hooks/useMetaInsights";
import { PendingApprovalsBanner } from "@/components/ads/PendingApprovalsBanner";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCampaignLeads } from "@/hooks/useCampaignLeads";
import { ABTestDialog } from "@/components/ads/ABTestDialog";
import { AutomationRulesEditor } from "@/components/ads/AutomationRulesEditor";
import { AdsCrmAttributionPanel } from "@/components/ads/AdsCrmAttributionPanel";
import { useAdsNotifications } from "@/hooks/useAdsNotifications";
import { AdsOnboardingTour } from "@/components/ads/AdsOnboardingTour";
import { ProviderChoiceDialog } from "@/components/ads/ProviderChoiceDialog";
import { MetaTargetingPanel } from "@/components/ads/MetaTargetingPanel";
import { QuickStartCampaign } from "@/components/ads/QuickStartCampaign";
import { CampaignCopyEditor } from "@/components/ads/CampaignCopyEditor";
import { MetaLeadFormBuilder, META_FORM_DEFAULTS } from "@/components/ads/MetaLeadFormBuilder";
import { AdMediaUploader } from "@/components/ads/AdMediaUploader";
import { AdVideoUploader } from "@/components/ads/AdVideoUploader";
import { OfferBuilderPanel } from "@/components/ads/OfferBuilderPanel";
import { VideoAIStudio } from "@/components/ads/VideoAIStudio";
import type { Integration, MetaAsset } from "@/types/integrations";
import type { MetaConversionPixelRow } from "@/types/metaAds";
import type { GoogleAdsAccountRow, GoogleAdsCampaignRow } from "@/types/googleAds";
import {
  buildAdsAttributionMetrics,
  isAdsAttributedContact,
  type AdsAttributionProvider,
  type AdsAttributionMetrics,
} from "@/lib/ads/crmAttribution";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore, testoGrezzoErrore } from "@/lib/messaggioErrore";

type AdsTab = "campagne" | "creativita" | "pubblici" | "impostazioni";
type CampaignStatus = AdsCampaignStatus;
type ViewMode = "list" | "wizard" | "quickstart" | "detail";
type CreativeFormat = "image" | "video" | "carousel" | "story";
type CreativeAngle = "problem" | "social_proof" | "before_after" | "urgency" | "incentive" | "authority" | "retargeting";
type AudienceStrategy = "advantage_plus" | "manual" | "retargeting" | "lookalike";
type GenderTarget = "all" | "men" | "women";

interface CampaignAdSet {
  id: string;
  name: string;
  angle: string;
  audienceStrategy: AudienceStrategy;
  zone: string;
  radiusKm: number;
  dailyBudget: number;
  minDailyBudget: number;
  maxDailyBudget: number;
  audience: string;
  excludedAudiences: string;
  ageRange: string;
  gender: GenderTarget;
  languages: string;
  optimizationEvent: "lead" | "qualified_lead" | "message" | "landing_page_view";
  placementStrategy: string;
}

interface CampaignCreative {
  id: string;
  format: CreativeFormat;
  angle?: CreativeAngle;
  title: string;
  hook: string;
  goal: string;
  prompt: string;
}

interface OfferStrategyState {
  averageTicketEur?: number;
  averageMarginPct?: number;
  maxSustainableCplEur?: number;
  serviceArea?: string;
  commercialCapacity?: string;
  idealCustomer?: string;
  urgency?: string;
  seasonality?: string;
}

interface CampaignRow {
  id: string;
  name: string;
  objective: string;
  status: CampaignStatus;
  platform: "meta" | "google";
  budgetCents: number;
  spentCents: number;
  leads: number;
  opportunities: number;
  jobs: number;
  revenueCents: number;
  roas: number;
  adSets?: number;
  ads?: number;
  googleChannel?: BuilderState["googleChannel"];
  targetCplCents?: number;
  source: "meta" | "google" | "local";
  /** Riferimento al draft locale completo (se source==='local'). */
  draftRef?: LocalCampaignDraft;
  metaCampaignId?: string | null;
  googleCampaignId?: string | null;
  publishError?: string | null;
}

/**
 * La bozza, con il builderState tipizzato: stesso tipo della libreria, non una
 * copia. Le due versioni divergenti mescolate fra loro sono ciò che ha lasciato
 * passare la pubblicazione rotta.
 */
type LocalCampaignDraft = AdsLocalCampaignDraft<BuilderState>;

interface BuilderState {
  pageMetaId?: string;
  pageId?: string;
  /** Piattaforma pubblicitaria: 'meta' (Facebook/Instagram) o 'google' (Search/Display/PMax). */
  platform: "meta" | "google";
  /** Solo per Google: canale (SEARCH/DISPLAY/VIDEO/PERFORMANCE_MAX) */
  googleChannel?: "SEARCH" | "DISPLAY" | "VIDEO" | "PERFORMANCE_MAX";
  templateId: string;
  name: string;
  objective: string;
  conversionPlace: "instant_form" | "landing_page" | "dual";
  offer: string;
  budgetMode: "campaign" | "adset";
  dailyBudget: number;
  zone: string;
  radiusKm: number;
  ageMin: number;
  ageMax: number;
  gender: GenderTarget;
  languages: string;
  excludedLocations: string;
  interests: string;
  advantageAudience: boolean;
  customAudienceSource: string;
  lookalikeSource: string;
  lookalikePercent: number;
  formIntent: "volume" | "higher_intent";
  requiredFields: string;
  qualityQuestion: string;
  privacyUrl: string;
  followUp: string;
  landingUrl: string;
  cta: string;
  imagePrompt: string;
  copyBrief: string;
  copyVariants: string[];
  adSets: CampaignAdSet[];
  creatives: CampaignCreative[];
  targetCpl: number;
  targetOpportunityRate: number;
  testDurationDays: number;
  pauseRule: string;
  scaleRule: string;
  offerStrategy?: OfferStrategyState;
  /**
   * Meta targeting avanzato — opzionali per backward-compat con bozze
   * pre-2026-05. Quando presenti, hanno la precedenza su `zone`/`interests`.
   */
  metaGeoLocations?: import("@/types/metaAds").MetaGeoLocationPick[];
  metaInterestTags?: import("@/types/metaAds").MetaSearchResult[];
  metaExcludedInterestTags?: import("@/types/metaAds").MetaSearchResult[];
  metaLocaleTags?: import("@/types/metaAds").MetaSearchResult[];
  metaPlacements?: import("@/types/metaAds").MetaPlacementsConfig;
  /**
   * Copy strutturato — 3 blocchi separati (titoli/descrizioni/hook).
   * `copyVariants` legacy resta sincronizzato con `copyDescriptions`.
   */
  copyTitles?: string[];
  copyDescriptions?: string[];
  copyHooks?: string[];
  /** Asset selezionati dalla libreria ad_media (immagini/video) */
  selectedMediaIds?: string[];
  /** Meta Lead Form strutturato — sostituisce i campi flat dello step 3 */
  metaLeadForm?: import("@/components/ads/MetaLeadFormBuilder").MetaLeadFormState;
}

const TABS: Array<{ value: AdsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: "campagne", label: "Campagne", icon: Megaphone },
  { value: "creativita", label: "Immagini e testi", icon: Wand2 },
  // "Pubblici" prometteva una gestione dei pubblici che non c'è: la scheda
  // spiega quali pubblici usare e quando, ed è questo che deve dire il nome.
  { value: "pubblici", label: "Guida ai pubblici", icon: Target },
  { value: "impostazioni", label: "Impostazioni", icon: Settings },
];

const CREATIVE_ANGLE_PRESETS: Array<{
  angle: CreativeAngle;
  label: string;
  format: CreativeFormat;
  title: string;
  hook: string;
  goal: string;
}> = [
  {
    angle: "problem",
    label: "Problema",
    format: "image",
    title: "Problema evidente",
    hook: "Mostra il problema che il cliente riconosce subito",
    goal: "Capire se il dolore iniziale genera lead piu motivati.",
  },
  {
    angle: "before_after",
    label: "Prima/dopo",
    format: "carousel",
    title: "Prima/dopo",
    hook: "Trasformazione visibile e risultato finale",
    goal: "Fermare lo scroll con prova visiva del cambiamento.",
  },
  {
    angle: "social_proof",
    label: "Prova sociale",
    format: "video",
    title: "Cliente soddisfatto",
    hook: "Risultato reale, fiducia e contesto locale",
    goal: "Misurare se fiducia e referenze aumentano gli appuntamenti.",
  },
  {
    angle: "urgency",
    label: "Urgenza",
    format: "story",
    title: "Urgenza qualificata",
    hook: "Periodo, scadenza o problema da risolvere ora",
    goal: "Separare curiosi da clienti con tempistiche concrete.",
  },
  {
    angle: "incentive",
    label: "Incentivo",
    format: "image",
    title: "Incentivo preventivo",
    hook: "Sopralluogo, check o consulenza inclusa",
    goal: "Capire se l'incentivo riduce CPL senza abbassare qualita lead.",
  },
  {
    angle: "authority",
    label: "Autorità",
    format: "video",
    title: "Tecnico esperto",
    hook: "Spiegazione breve, materiali, metodo e garanzie",
    goal: "Aumentare fiducia quando la scelta e tecnica o ad alto ticket.",
  },
  {
    angle: "retargeting",
    label: "Retargeting",
    format: "carousel",
    title: "Secondo contatto",
    hook: "Risposta a obiezione per chi ti ha gia visto",
    goal: "Recuperare visitatori e lead tiepidi con messaggio piu specifico.",
  },
];

function buildDefaultAdSets(input: Pick<BuilderState, "zone" | "radiusKm" | "interests" | "dailyBudget" | "gender" | "languages">): CampaignAdSet[] {
  const primaryBudget = Math.max(8, Math.round(input.dailyBudget * 0.6));
  const secondaryBudget = Math.max(6, input.dailyBudget - primaryBudget);
  return [
    {
      id: "adset-local-intent",
      name: "Pubblico locale caldo",
      angle: "Persone in zona con interesse diretto al lavoro",
      audienceStrategy: "advantage_plus",
      zone: input.zone,
      radiusKm: input.radiusKm,
      dailyBudget: primaryBudget,
      minDailyBudget: Math.max(6, Math.round(primaryBudget * 0.75)),
      maxDailyBudget: Math.max(10, Math.round(primaryBudget * 1.35)),
      audience: input.interests,
      excludedAudiences: "Clienti già chiusi negli ultimi 180 giorni, lead duplicati, dipendenti e fornitori",
      ageRange: "28-65",
      gender: input.gender,
      languages: input.languages,
      optimizationEvent: "qualified_lead",
      placementStrategy: "Advantage+ placements, esclusi posizionamenti a bassa qualità dopo test",
    },
    {
      id: "adset-retargeting",
      name: "Retargeting e prove sociali",
      angle: "Chi ha già visto sito, pagina, video o contatti CRM non chiusi",
      audienceStrategy: "retargeting",
      zone: input.zone,
      radiusKm: Math.max(10, Math.min(40, input.radiusKm)),
      dailyBudget: secondaryBudget,
      minDailyBudget: Math.max(5, Math.round(secondaryBudget * 0.7)),
      maxDailyBudget: Math.max(8, Math.round(secondaryBudget * 1.4)),
      audience: "Visitatori sito, engagement pagina, lead aperti, clienti simili",
      excludedAudiences: "Clienti già chiusi, opportunità perse per prezzo non sostenibile",
      ageRange: "25-65",
      gender: input.gender,
      languages: input.languages,
      optimizationEvent: "lead",
      placementStrategy: "Feed, Story e Reels con creatività verticali dedicate",
    },
  ];
}

function buildDefaultCreatives(input: Pick<BuilderState, "copyBrief" | "imagePrompt">): CampaignCreative[] {
  const brief = input.copyBrief || "campagna edilizia locale";
  return ["problem", "before_after", "social_proof"].map((angle) =>
    buildCreativeFromAngle(angle as CreativeAngle, brief, input.imagePrompt),
  );
}

function buildCreativeFromAngle(angle: CreativeAngle, brief: string, imagePrompt: string): CampaignCreative {
  const preset = CREATIVE_ANGLE_PRESETS.find((item) => item.angle === angle) ?? CREATIVE_ANGLE_PRESETS[0];
  const promptByAngle: Record<CreativeAngle, string> = {
    problem: imagePrompt || `Immagine realistica per ${brief}: mostra il problema prima dell'intervento, contesto casa italiana, bisogno chiaro e CTA preventivo.`,
    social_proof: `Video verticale per ${brief}: cliente o tecnico locale, risultato reale, prova di fiducia, dettaglio lavoro e CTA appuntamento.`,
    before_after: `Carosello Meta Ads per ${brief}: slide prima, causa problema, intervento, risultato dopo, CTA richiesta preventivo.`,
    urgency: `Story/Reel per ${brief}: apertura su urgenza concreta, rischio di aspettare, disponibilita limitata e CTA rapida.`,
    incentive: `Immagine per ${brief}: evidenzia sopralluogo/check/consulenza inclusa senza sembrare sconto aggressivo.`,
    authority: `Video tecnico breve per ${brief}: esperto spiega metodo, materiali, garanzie e prossimo passo per preventivo serio.`,
    retargeting: `Carosello retargeting per ${brief}: obiezione frequente, risposta concreta, prova, invito a fissare appuntamento.`,
  };

  return {
    id: `creative-${angle}`,
    format: preset.format,
    angle,
    title: preset.title,
    hook: preset.hook,
    goal: preset.goal,
    prompt: promptByAngle[angle],
  };
}

/**
 * Costruisce un MetaLeadFormState iniziale a partire da BuilderState legacy
 * (privacyUrl, qualityQuestion, requiredFields stringa). Permette migrazione
 * fluida delle bozze pre-2026-05-22 al nuovo lead form builder.
 */
function buildInitialLeadForm(state: BuilderState): import("@/components/ads/MetaLeadFormBuilder").MetaLeadFormState {
  const base = { ...META_FORM_DEFAULTS };
  if (state.privacyUrl) base.privacyPolicyUrl = state.privacyUrl;
  if (state.formIntent === "volume") base.formType = "MORE_VOLUME";
  if (state.formIntent === "higher_intent") base.formType = "HIGHER_INTENT";
  // Se l'utente aveva una qualifying question legacy, aggiungila al default
  if (state.qualityQuestion?.trim() && !base.questions.some((q) => q.kind === "custom" && (q as { label: string }).label === state.qualityQuestion.trim())) {
    base.questions = [
      ...base.questions,
      {
        kind: "custom",
        key: `legacy_${Date.now()}`,
        type: "short_answer",
        label: state.qualityQuestion.trim(),
      },
    ];
  }
  // Use offer come intro body se presente
  if (state.offer) {
    base.introBody = state.offer.slice(0, 600);
  }
  // Customizza thank-you se è una lead-gen edilizia
  if (state.offer?.toLowerCase().includes("sopralluogo") || state.offer?.toLowerCase().includes("preventivo")) {
    base.thankYouHeadline = "Grazie! Ti contattiamo entro 24h";
    base.thankYouBody = "Abbiamo ricevuto la tua richiesta. Un nostro tecnico ti chiamerà per fissare il sopralluogo.";
  }
  return base;
}

const DEFAULT_BUILDER: BuilderState = {
  platform: "meta",
  googleChannel: undefined,
  templateId: "serramenti",
  name: "Serramenti - Lead zona locale",
  objective: "OUTCOME_LEADS",
  conversionPlace: "instant_form",
  offer: "Sopralluogo gratuito e preventivo chiaro per sostituire gli infissi senza sorprese.",
  budgetMode: "adset",
  dailyBudget: 25,
  zone: "Monza e Brianza",
  radiusKm: 25,
  ageMin: 28,
  ageMax: 65,
  gender: "all",
  languages: "Italiano",
  excludedLocations: "Zone fuori raggio operativo, comuni dove non fate sopralluoghi, clienti già acquisiti",
  interests: "ristrutturazione casa, infissi, arredamento, detrazioni fiscali",
  advantageAudience: true,
  customAudienceSource: "Visitatori sito, engagement pagina Facebook/Instagram, lead CRM non chiusi, liste clienti lavorabili",
  lookalikeSource: "Clienti chiusi negli ultimi 12 mesi con valore commessa sopra la media",
  lookalikePercent: 2,
  formIntent: "higher_intent",
  requiredFields: "Nome, telefono, comune, tipo intervento, urgenza",
  qualityQuestion: "Quando vorresti fare il lavoro?",
  privacyUrl: "",
  followUp: "Crea lead CRM, assegna al commerciale e invia WhatsApp entro 5 minuti.",
  // Vuoto di proposito: la pagina di atterraggio la mette l'azienda.
  // Il valore di prima puntava alla demo di Edilizia in Cloud e sarebbe
  // finito negli annunci di chi non la cambiava.
  landingUrl: "",
  cta: "GET_QUOTE",
  imagePrompt: "Foto realistica di infissi moderni installati in una casa italiana luminosa, prima/dopo elegante, logo aziendale discreto, tono premium.",
  copyBrief: "Sostituzione infissi con consulenza, sopralluogo e preventivo chiaro per famiglie nella zona.",
  copyVariants: [
    "Vuoi cambiare infissi senza sorprese? Ti aiutiamo a scegliere materiali, detrazioni e posa con un preventivo chiaro prima di iniziare.",
    "Infissi nuovi, casa più silenziosa e consumi più bassi. Prenota una consulenza locale e scopri la soluzione adatta alla tua abitazione.",
    "Hai finestre vecchie o spifferi? In 30 minuti capiamo misure, esigenze e budget. Ricevi una proposta semplice e confrontabile.",
    "Dal sopralluogo alla posa: gestiamo tutto noi, con tempi chiari e materiali certificati. Richiedi il tuo preventivo serramenti.",
    "Non scegliere gli infissi solo dal prezzo. Ti mostriamo pro e contro di PVC, alluminio e legno-alluminio per evitare errori costosi.",
  ],
  adSets: [],
  creatives: [],
  targetCpl: 25,
  targetOpportunityRate: 35,
  testDurationDays: 5,
  pauseRule: "Pausa un annuncio se dopo 2.5x CPL target non genera lead qualificati o se i lead non rispondono al primo contatto.",
  scaleRule: "Aumenta budget del 15-20% ogni 48 ore solo se CPL, tasso opportunità e tempi di risposta restano stabili.",
  offerStrategy: {
    averageTicketEur: 3500,
    averageMarginPct: 30,
    maxSustainableCplEur: 35,
    serviceArea: "Monza e Brianza, sopralluoghi entro 25 km",
    commercialCapacity: "10-15 lead/settimana, risposta entro 5 minuti",
    idealCustomer: "Proprietario casa, lavoro entro 90 giorni, budget definito",
    urgency: "Da qualificare con domanda su tempistica e stato del lavoro",
    seasonality: "Picchi primavera/autunno; test leggero nei mesi più lenti",
  },
  // Meta targeting avanzato — default vuoti, popolati dall'utente nel wizard.
  metaGeoLocations: [],
  metaInterestTags: [],
  metaExcludedInterestTags: [],
  metaLocaleTags: [],
  metaPlacements: { automatic: true },
  // Copy strutturato 3-blocchi (popolato da CampaignCopyEditor)
  copyTitles: [],
  copyDescriptions: [],
  copyHooks: [],
  selectedMediaIds: [],
};

DEFAULT_BUILDER.adSets = buildDefaultAdSets(DEFAULT_BUILDER);
DEFAULT_BUILDER.creatives = buildDefaultCreatives(DEFAULT_BUILDER);

const OPZIONI_EURO: Intl.NumberFormatOptions = {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
  // "always" esiste nei browser (ES2023) ma non nelle definizioni ES2022 del progetto
  useGrouping: "always" as unknown as boolean,
};

function formatEuro(cents: number) {
  // Guardia NaN/Infinity: una divisione anomala a monte mostrava "€NaN" nei KPI
  if (!Number.isFinite(cents)) return "—";
  return new Intl.NumberFormat(intlCampo(), OPZIONI_EURO).format(cents / 100);
}

/** Clamp numeric input nel range Meta consentito. */
function clampMetaBudget(value: number): number {
  if (!Number.isFinite(value)) return 5;
  return Math.max(5, Math.min(500, Math.round(value * 100) / 100));
}

function clampMetaRadius(value: number): number {
  if (!Number.isFinite(value)) return 10;
  // Meta locale awareness: 1-80km (oltre è treated come "national")
  return Math.max(1, Math.min(80, Math.round(value)));
}

function statusLabel(status: CampaignStatus) {
  const labels: Record<CampaignStatus, string> = {
    active: "Attiva",
    paused: "In pausa",
    draft: "Bozza",
    review: "In revisione",
    published: "Pubblicata",
    error: "Errore",
  };
  return labels[status];
}

function statusClass(status: CampaignStatus) {
  const classes: Record<CampaignStatus, string> = {
    active: "border-emerald-200 bg-emerald-50 text-emerald-700",
    paused: "border-amber-200 bg-amber-50 text-amber-700",
    draft: "border-slate-200 bg-slate-50 text-slate-600",
    review: "border-blue-200 bg-blue-50 text-blue-700",
    published: "border-emerald-200 bg-emerald-50 text-emerald-700",
    error: "border-red-200 bg-red-50 text-red-700",
  };
  return classes[status];
}

function platformLabel(platform: CampaignRow["platform"]) {
  return platform === "google" ? "Google Ads" : "Meta Ads";
}

function platformBadgeClass(platform: CampaignRow["platform"]) {
  return platform === "google"
    ? "whitespace-nowrap border-amber-200 bg-amber-50 text-[10px] font-semibold text-amber-800"
    : "whitespace-nowrap border-blue-200 bg-blue-50 text-[10px] font-semibold text-blue-700";
}

function structurePrimary(campaign: CampaignRow) {
  if (campaign.platform === "google") {
    return `${campaign.adSets ?? 1} grupp${(campaign.adSets ?? 1) === 1 ? "o" : "i"} annunci`;
  }
  return `${campaign.adSets ?? 1} ad set`;
}

function structureSecondary(campaign: CampaignRow) {
  if (campaign.platform === "google") {
    const channel = campaign.googleChannel ?? campaign.draftRef?.builderState?.googleChannel ?? "SEARCH";
    return `${channel} · ${campaign.ads ?? 1} asset/ads`;
  }
  return `${campaign.ads ?? 1} ads`;
}

function objectiveLabel(objective: string) {
  const labels: Record<string, string> = {
    OUTCOME_LEADS: "Richieste preventivo",
    OUTCOME_TRAFFIC: "Visite al sito",
    OUTCOME_AWARENESS: "Farti conoscere",
    OUTCOME_ENGAGEMENT: "Interazioni",
  };
  return labels[objective] ?? "Campagna";
}

function budgetModeLabel(mode: BuilderState["budgetMode"]) {
  return mode === "adset" ? "budget per pubblico" : "budget unico campagna";
}

function splitList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeLookup(value: string | number | null | undefined) {
  return String(value ?? "").trim().toLowerCase();
}

function audienceStrategyLabel(strategy: AudienceStrategy) {
  const labels: Record<AudienceStrategy, string> = {
    advantage_plus: "Advantage+ suggerito",
    manual: "Manuale controllato",
    retargeting: "Retargeting",
    lookalike: "Lookalike",
  };
  return labels[strategy];
}

function genderLabel(gender: GenderTarget) {
  const labels: Record<GenderTarget, string> = {
    all: "Tutti",
    men: "Uomini",
    women: "Donne",
  };
  return labels[gender];
}

function optimizationEventLabel(event: CampaignAdSet["optimizationEvent"]) {
  const labels: Record<CampaignAdSet["optimizationEvent"], string> = {
    lead: "Lead",
    qualified_lead: "Lead qualificato",
    message: "Messaggio",
    landing_page_view: "Visita landing",
  };
  return labels[event];
}

function getCampaignDailyBudget(state: BuilderState) {
  if (state.budgetMode === "adset" && state.adSets.length > 0) {
    return state.adSets.reduce((sum, adSet) => sum + Math.max(0, adSet.dailyBudget), 0);
  }
  return state.dailyBudget;
}

function getAdMatrixSize(state: BuilderState) {
  return state.adSets.length * Math.max(1, state.creatives.length);
}

function getBudgetPerAd(state: BuilderState) {
  const ads = getAdMatrixSize(state);
  if (!ads) return 0;
  return getCampaignDailyBudget(state) / ads;
}

function getReadinessItems(state: BuilderState) {
  // Resolve current state — preferisce v2 (nuovi campi strutturati) con fallback v1 legacy
  const lf = state.metaLeadForm;
  const v2GeoCount = (state.metaGeoLocations?.filter((g) => !g.excluded).length ?? 0);
  const v1GeoOk = state.zone.trim().length >= 2;
  const totalFieldsCount = lf
    ? lf.questions.length
    : splitList(state.requiredFields).length;
  const privacyOk = isValidHttpsUrl(lf?.privacyPolicyUrl) || isValidHttpsUrl(state.privacyUrl);
  const qualifyingQuestionExists = lf
    ? lf.questions.some((q) => q.kind === "custom")
    : state.qualityQuestion.trim().length >= 8;
  const hasV2Copy = (state.copyDescriptions?.length ?? 0) > 0;
  const copyDescriptions = hasV2Copy ? (state.copyDescriptions ?? []) : state.copyVariants;
  const budgetPerAd = getBudgetPerAd(state);

  return [
    {
      title: "Promessa chiara",
      ok: state.offer.trim().length >= 40,
      fix: "Scrivi cosa ottiene il cliente e perché dovrebbe lasciare il contatto.",
    },
    {
      title: "Zona realistica",
      ok: (v2GeoCount > 0 || v1GeoOk) && state.ageMin <= state.ageMax,
      fix: "Aggiungi almeno 1 città/regione nel pannello pubblico, con raggio sostenibile per sopralluoghi.",
    },
    {
      title: "Controlli Meta impostati",
      ok:
        (state.languages.trim().length >= 2 || (state.metaLocaleTags?.length ?? 0) > 0) &&
        !!state.gender,
      fix: "Definisci lingua, eventualmente genere ed esclusioni per non sprecare budget.",
    },
    {
      title: "Budget test sensato",
      ok: getCampaignDailyBudget(state) >= 10,
      fix: "Sotto 10 euro/giorno Meta impara troppo lentamente.",
    },
    {
      title: "Gruppi pubblico strutturati",
      ok: state.adSets.length >= 2 && state.adSets.every((adSet) => adSet.name.trim() && adSet.dailyBudget >= 5 && (state.advantageAudience || adSet.audience.trim())),
      fix: "Prepara almeno due gruppi: controlli business forti su zona/esclusioni e interessi solo se servono davvero.",
    },
    {
      title: "Modulo snello",
      ok: totalFieldsCount > 0 && totalFieldsCount <= 8,
      fix: "Tieni pochi campi (3-7 ideali) e sposta la qualificazione in una domanda mirata.",
    },
    {
      title: "Privacy pronta",
      ok: privacyOk,
      fix: "Usa un link privacy HTTPS verificabile prima del lancio.",
    },
    {
      title: "Qualificazione lead",
      ok: qualifyingQuestionExists,
      fix: "Aggiungi almeno 1 domanda custom (es. tempistica, tipo immobile, budget) per filtrare i lead.",
    },
    {
      title: "Follow-up immediato",
      ok: state.followUp.trim().length >= 20,
      fix: "Prevedi CRM, task o WhatsApp entro pochi minuti dal lead.",
    },
    {
      title: "Copy pronti",
      ok: copyDescriptions.length >= 3 && copyDescriptions.every((c) => c.trim().length >= 35),
      fix: "Prepara almeno 3 descrizioni copy diverse per testare angoli di vendita.",
    },
    {
      title: "Creatività chiara",
      ok: state.imagePrompt.trim().length >= 40,
      fix: "Descrivi immagine/video con contesto, formato e prova visiva del lavoro.",
    },
    {
      title: "Mix creatività",
      ok: state.creatives.length >= 3 && ["image", "video", "carousel"].every((format) => state.creatives.some((creative) => creative.format === format)),
      fix: "Servono almeno immagine, video e carosello per capire cosa genera lead migliori.",
    },
    {
      title: "Matrice annunci sostenibile",
      ok: getAdMatrixSize(state) <= 18 && budgetPerAd >= 1.5,
      fix: "Non creare troppi annunci rispetto al budget: meglio pochi test leggibili e decisioni rapide.",
    },
    {
      title: "Regole performance",
      ok: state.targetCpl > 0 && state.targetOpportunityRate >= 15 && state.testDurationDays >= 3 && state.pauseRule.trim().length >= 20 && state.scaleRule.trim().length >= 20,
      fix: "Imposta CPL target, tasso opportunità e regole per pausare/scalare senza andare a sensazione.",
    },
  ];
}

function getReadinessScore(state: BuilderState) {
  const items = getReadinessItems(state);
  const passed = items.filter((item) => item.ok).length;
  return {
    items,
    passed,
    total: items.length,
    score: Math.round((passed / items.length) * 100),
  };
}

function getPublishQa(
  draft: LocalCampaignDraft,
  meta: ReturnType<typeof useMetaConnection>,
  pixelConfig: MetaConversionPixelRow | null | undefined,
  /** Soglia oltre la quale serve l'ok del titolare, in centesimi. 0 = nessuna. */
  sogliaApprovazioneCent = 0,
) {
  const state = draft.builderState;
  const blockers: string[] = [];

  if (!state) {
    return { blockers: ["Stato builder mancante: riapri il wizard e salva la bozza."] };
  }

  const readiness = getReadinessScore(state);
  const lf = state.metaLeadForm;
  const privacyOk = isValidHttpsUrl(lf?.privacyPolicyUrl) || isValidHttpsUrl(state.privacyUrl);
  const landingNeedsUtm = state.conversionPlace === "landing_page" || state.conversionPlace === "dual";
  const landingHasUtm =
    !landingNeedsUtm ||
    /[?&]utm_(source|medium|campaign)=/i.test(state.landingUrl) ||
    state.landingUrl.trim() === "";
  const pixelTested = Boolean(
    pixelConfig?.last_event_at ||
      (pixelConfig?.pixel_events_last_24h ?? 0) > 0 ||
      (pixelConfig?.capi_events_last_24h ?? 0) > 0,
  );
  // Il Pixel serve SOLO quando la gente esce da Facebook: la conversione
  // avviene sul sito e va rimandata indietro a Meta. Con il modulo nativo il
  // contatto si compila dentro Facebook e la conversione la registra Meta da
  // sola — chiederlo lì bloccava campagne che non ne hanno bisogno.
  const pixelObbligatorio = landingNeedsUtm;

  const checks = [
    { ok: meta.integration?.status === "connected", message: "Meta non collegato." },
    { ok: meta.adAccounts.length > 0, message: "Account pubblicitario assente." },
    // Deve esserci ESATTAMENTE un account selezionato: con un utente agenzia
    // (decine di account di altri clienti) pubblicare su adAccounts[0]
    // alfabetico rischia l'account sbagliato. 0 → nessuna scelta; >1 → ambiguo.
    { ok: meta.selectedAdAccounts.length === 1, message: "Seleziona l'account pubblicitario prima di pubblicare (selezionane uno solo)." },
    { ok: !selectCampaignPage(meta.pages, state).error, message: selectCampaignPage(meta.pages, state).error ?? "Pagina Facebook non disponibile." },
    {
      ok: !pixelObbligatorio || Boolean(pixelConfig?.pixel_id),
      message: "La campagna porta al sito: senza Pixel non sai chi chiede il preventivo. Configuralo in Impostazioni.",
    },
    {
      ok: !pixelObbligatorio || pixelTested,
      message: "Il Pixel non ha ancora ricevuto nessun evento: fai una prova prima di pubblicare.",
    },
    { ok: privacyOk, message: "Privacy URL HTTPS mancante." },
    { ok: landingHasUtm, message: "Landing senza UTM: aggiungi utm_source, utm_medium o utm_campaign." },
    { ok: getCampaignDailyBudget(state) >= 10 && getBudgetPerAd(state) >= 1.5, message: "Budget non coerente con la matrice annunci." },
    { ok: state.creatives.length >= 3 && state.imagePrompt.trim().length >= 40, message: "Creativita non completa o non approvata." },
    { ok: state.followUp.trim().length >= 20, message: "Follow-up CRM non pronto." },
    { ok: readiness.score >= 80, message: "Checklist lancio sotto 80/100." },
    // Il tetto di spesa rifiuta la pubblicazione sopra soglia senza l'ok del
    // titolare: meglio dirlo qui che far arrivare l'errore da Meta.
    {
      ok:
        sogliaApprovazioneCent <= 0 ||
        getCampaignDailyBudget(state) * 100 <= sogliaApprovazioneCent ||
        Boolean(draft.approvedAt),
      message: `Budget sopra ${Math.round(sogliaApprovazioneCent / 100)} €/giorno: mandala in revisione e fatti dare l'ok dal titolare.`,
    },
  ];

  blockers.push(...checks.filter((check) => !check.ok).map((check) => check.message));
  return { blockers };
}

function getGooglePublishQa(
  draft: LocalCampaignDraft,
  google: ReturnType<typeof useGoogleAdsConnection>,
) {
  const state = draft.builderState;
  const blockers: string[] = [];

  if (!state) {
    return { blockers: ["Stato builder mancante: riapri il wizard e salva la bozza."] };
  }

  const landingNeedsUtm = state.conversionPlace === "landing_page" || state.conversionPlace === "dual";
  const landingHasGoogleUtm =
    !landingNeedsUtm ||
    /[?&]utm_source=(google|google_ads|adwords)/i.test(state.landingUrl) ||
    /[?&]utm_medium=(cpc|ppc|paid_search)/i.test(state.landingUrl);
  const hasSearchIntent =
    state.googleChannel !== "SEARCH" ||
    splitList(state.interests).length > 0 ||
    state.copyBrief.toLowerCase().includes("keyword") ||
    state.copyBrief.toLowerCase().includes("parole chiave");
  const hasEnoughAssets =
    state.googleChannel === "PERFORMANCE_MAX"
      ? state.copyVariants.length >= 5 && state.creatives.length >= 3
      : state.copyVariants.length >= 3;

  const checks = [
    { ok: google.integration?.status === "connected", message: "Google Ads non collegato." },
    { ok: google.accounts.length > 0, message: "Nessun Customer ID Google Ads selezionato." },
    { ok: isValidHttpsUrl(state.privacyUrl), message: "Privacy URL HTTPS non valido (host malformato o mancante)." },
    { ok: landingHasGoogleUtm, message: "Landing senza UTM Google: usa utm_source=google e utm_medium=cpc." },
    { ok: getCampaignDailyBudget(state) >= 10, message: "Budget giornaliero troppo basso per Google Ads." },
    { ok: hasSearchIntent, message: "Mancano keyword/intenti di ricerca per il canale Search." },
    { ok: hasEnoughAssets, message: "Asset Google insufficienti: servono piu titoli, descrizioni e creatività." },
    { ok: false, message: "Pubblicazione Google Ads API non ancora abilitata: serve Developer Token e OAuth Google Ads." },
  ];

  blockers.push(...checks.filter((check) => !check.ok).map((check) => check.message));
  return { blockers };
}

function buildCopyVariants(state: BuilderState): string[] {
  const focus = state.copyBrief.trim() || "campagna edilizia locale";
  const zone = state.zone.trim() || "la tua zona";
  const offer = state.offer.trim() || "un preventivo chiaro";
  return [
    `${focus}: ${offer}. Campagna locale su ${zone}, pensata per richieste qualificate e sopralluoghi veri.`,
    `Hai bisogno di capire costi, tempi e materiali prima di iniziare? Richiedi ${offer.toLowerCase()} e parla con un tecnico della tua zona.`,
    `Non lasciare che il prezzo sia l'unico criterio. Ti aiutiamo a valutare soluzione, posa e detrazioni con una proposta semplice da confrontare.`,
    `Dal primo contatto al sopralluogo: percorso guidato, tempi chiari e preventivo senza sorprese. Ideale per chi vuole decidere con serenità.`,
    `La differenza non è il like: è la commessa chiusa. Messaggio diretto, prova di fiducia e modulo pensato per capire urgenza e zona.`,
  ];
}

function useMetaConnection(companyId: string | undefined, enabled: boolean) {
  const { data: integration, isLoading: integrationLoading } = useQuery({
    queryKey: ["ads-manager-beta", "meta-integration", companyId],
    queryFn: async () => {
      if (!companyId) return null;
      const { data, error } = await supabase
        .from("integrations")
        .select("*")
        .eq("company_id", companyId)
        .eq("provider", "meta")
        .maybeSingle();
      if (error) throw error;
      return data as Integration | null;
    },
    enabled: enabled && !!companyId,
    staleTime: 60_000,
  });

  const { data: assets = [], isLoading: assetsLoading } = useQuery({
    queryKey: ["ads-manager-beta", "meta-assets", companyId, integration?.id],
    queryFn: async () => {
      if (!companyId || !integration?.id) return [];
      const { data, error } = await supabase
        .from("meta_assets")
        .select("*")
        .eq("company_id", companyId)
        .eq("integration_id", integration.id)
        .order("asset_name");
      if (error) throw error;
      return (data ?? []) as MetaAsset[];
    },
    enabled: enabled && !!companyId && !!integration?.id,
    staleTime: 60_000,
  });

  // Ad account: preferisci SEMPRE i selezionati. Un utente Meta "agenzia"
  // porta decine di account di altri clienti: senza questo filtro
  // adAccounts[0] (alfabetico) farebbe creare campagne sull'account sbagliato.
  const adAccountAssets = assets.filter((asset) => asset.asset_type === "ad_account");
  const selectedAdAccounts = adAccountAssets.filter((asset) => asset.selected);

  return {
    integration,
    assets,
    isLoading: integrationLoading || assetsLoading,
    pages: assets.filter((asset) => asset.asset_type === "page" && asset.selected),
    // Nessun ripiego su "tutti": sarebbero gli account degli altri clienti
    // dell'agenzia. Senza una scelta la pagina chiede di configurarlo.
    adAccounts: selectedAdAccounts,
    // Solo gli account esplicitamente selezionati: la QA di pubblicazione
    // esige che ce ne sia ESATTAMENTE uno, così non si pubblica mai
    // sull'account di un altro cliente (agenzia con più account).
    selectedAdAccounts,
    // Lista completa (selected e non) per il picker dell'account: la RLS
    // la restituisce intera solo agli admin.
    allAdAccounts: adAccountAssets,
    businesses: assets.filter((asset) => asset.asset_type === "business"),
  };
}

function useGoogleAdsConnection(companyId: string | undefined, enabled: boolean) {
  const { data: integration, isLoading: integrationLoading } = useQuery({
    queryKey: ["ads-manager-beta", "google-ads-integration", companyId],
    queryFn: async () => {
      if (!companyId) return null;
      const { data, error } = await supabase
        .from("integrations")
        .select("*")
        .eq("company_id", companyId)
        .eq("provider", "google_ads")
        .maybeSingle();
      if (error) throw error;
      return data as Integration | null;
    },
    enabled: enabled && !!companyId,
    staleTime: 60_000,
  });

  const { data: accounts = [], isLoading: accountsLoading } = useQuery({
    queryKey: ["ads-manager-beta", "google-ads-accounts", companyId, integration?.id],
    queryFn: async () => {
      if (!companyId) return [];
      try {
        const { data, error } = await (supabase as any)
          .from("google_ads_accounts")
          .select("*")
          .eq("company_id", companyId)
          .order("selected", { ascending: false })
          .order("customer_name", { ascending: true });
        if (error) {
          const msg = String(error.message ?? error);
          if (msg.includes("does not exist") || msg.includes("schema cache") || msg.includes("relation")) {
            return [];
          }
          throw error;
        }
        return (data ?? []) as GoogleAdsAccountRow[];
      } catch {
        return [];
      }
    },
    enabled: enabled && !!companyId,
    staleTime: 60_000,
  });

  const selectedAccount = accounts.find((account) => account.selected) ?? accounts[0] ?? null;

  return {
    integration,
    accounts,
    selectedAccount,
    isLoading: integrationLoading || accountsLoading,
  };
}

interface BusinessContactRow {
  id: string;
  source?: string | null;
  source_campaign_id?: string | null;
  attr_source?: string | null;
  attr_medium?: string | null;
  attr_campaign?: string | null;
  attr_content?: string | null;
  meta_campaign_id?: string | null;
  meta_adset_id?: string | null;
  meta_ad_id?: string | null;
  google_campaign_id?: string | null;
  google_ad_group_id?: string | null;
  google_ad_id?: string | null;
  gclid?: string | null;
  wbraid?: string | null;
  gbraid?: string | null;
  created_at?: string | null;
}

interface BusinessOpportunityRow {
  id: string;
  contact_id?: string | null;
  status?: string | null;
  value?: number | string | null;
}

interface BusinessAppointmentRow {
  id: string;
  contact_id?: string | null;
  status?: string | null;
}

interface BusinessCostRow {
  spend_amount?: number | string | null;
  source?: string | null;
  campaign_name?: string | null;
}

function useAdsCampaignBusinessMetrics(companyId: string | undefined, campaigns: CampaignRow[]) {
  const campaignSignature = useMemo(
    () =>
      campaigns
        .map((campaign) =>
          [
            campaign.id,
            campaign.platform,
            campaign.name,
            campaign.metaCampaignId ?? "",
            campaign.googleCampaignId ?? "",
          ].join(":"),
        )
        .join("|"),
    [campaigns],
  );

  const query = useQuery({
    queryKey: ["ads-campaign-business-metrics", companyId, campaignSignature],
    queryFn: async () => {
      if (!companyId || campaigns.length === 0) {
        return {
          contacts: [] as BusinessContactRow[],
          opportunities: [] as BusinessOpportunityRow[],
          appointments: [] as BusinessAppointmentRow[],
          costs: [] as BusinessCostRow[],
        };
      }
      const contacts = await fetchBusinessContacts(companyId);
      const contactIds = contacts.map((contact) => contact.id).filter(Boolean);
      const [opportunities, appointments, costs] = await Promise.all([
        fetchBusinessOpportunities(companyId, contactIds),
        fetchBusinessAppointments(companyId, contactIds),
        fetchBusinessCosts(companyId),
      ]);
      return { contacts, opportunities, appointments, costs };
    },
    enabled: !!companyId && campaigns.length > 0,
    staleTime: 30_000,
  });

  return useMemo(() => {
    const contacts = query.data?.contacts ?? [];
    const opportunities = query.data?.opportunities ?? [];
    const appointments = query.data?.appointments ?? [];
    const costs = query.data?.costs ?? [];
    const byCampaign = new Map<string, AdsAttributionMetrics>();

    for (const campaign of campaigns) {
      const terms = buildCampaignTermsForRow(campaign);
      const matchedContacts = contacts.filter((contact) => matchesCampaignContact(contact, campaign.platform, terms));
      const contactIds = new Set(matchedContacts.map((contact) => contact.id));
      const matchedOpportunities = opportunities.filter(
        (opportunity) => opportunity.contact_id && contactIds.has(opportunity.contact_id),
      );
      const matchedAppointments = appointments.filter(
        (appointment) => appointment.contact_id && contactIds.has(appointment.contact_id),
      );
      const costSpendCents = costs
        .filter((cost) => matchesCampaignCost(cost, campaign.platform, terms))
        .reduce((sum, cost) => sum + Math.round(Number(cost.spend_amount ?? 0) * 100), 0);
      const won = matchedOpportunities.filter((opportunity) => isWonStatusValue(opportunity.status)).length;
      const revenueCents = matchedOpportunities
        .filter((opportunity) => isWonStatusValue(opportunity.status))
        .reduce((sum, opportunity) => sum + Math.round(Number(opportunity.value ?? 0) * 100), 0);

      byCampaign.set(
        campaign.id,
        buildAdsAttributionMetrics({
          spendCents: campaign.spentCents || costSpendCents,
          leads: matchedContacts.length,
          opportunities: matchedOpportunities.length,
          appointments: matchedAppointments.filter((appointment) => !isCancelledStatusValue(appointment.status)).length,
          won,
          revenueCents,
        }),
      );
    }

    const totals = Array.from(byCampaign.values()).reduce(
      (acc, metrics) =>
        buildAdsAttributionMetrics({
          spendCents: acc.spendCents + metrics.spendCents,
          leads: acc.leads + metrics.leads,
          opportunities: acc.opportunities + metrics.opportunities,
          appointments: acc.appointments + metrics.appointments,
          won: acc.won + metrics.won,
          revenueCents: acc.revenueCents + metrics.revenueCents,
        }),
      buildAdsAttributionMetrics({}),
    );

    return {
      byCampaign,
      totals,
      isLoading: query.isLoading,
    };
  }, [campaigns, query.data, query.isLoading]);
}

function toLocalCampaignDraft(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accetta bozze con qualunque forma di builderState (Meta, Google, legacy)
  draft: Omit<AdsLocalCampaignDraft<any>, "status"> & { status?: CampaignStatus | "archived" },
): LocalCampaignDraft {
  return {
    ...draft,
    // una bozza archiviata torna in elenco come bozza, come fa metaCampaignToDraft
    status: !draft.status || draft.status === "archived" ? "draft" : draft.status,
    builderState: draft.builderState as BuilderState | undefined,
  };
}

function googleCampaignToDraft(campaign: GoogleAdsCampaignRow): LocalCampaignDraft {
  const rawBuilderState = (campaign.builder_state ?? {}) as Record<string, unknown>;
  const builderState = {
    ...DEFAULT_BUILDER,
    ...rawBuilderState,
    platform: "google",
    googleChannel: normalizeGoogleChannel(campaign.advertising_channel),
  } as BuilderState;
  const adSets = Array.isArray(builderState.adSets) ? builderState.adSets.length : 0;
  const creatives = Array.isArray(builderState.creatives) ? builderState.creatives.length : 0;
  const targetCplCents =
    typeof builderState.targetCpl === "number"
      ? builderState.targetCpl * 100
      : campaign.target_cpa_micros
        ? Math.round(campaign.target_cpa_micros / 10_000)
        : 0;

  return {
    id: campaign.id,
    name: campaign.name,
    objective: typeof rawBuilderState.objective === "string" ? rawBuilderState.objective : "OUTCOME_LEADS",
    status: campaign.status === "archived" ? "draft" : (campaign.status as CampaignStatus),
    budgetCents: campaign.daily_budget_cents ?? 0,
    zone:
      typeof builderState.zone === "string" && builderState.zone.trim()
        ? builderState.zone
        : campaign.geo_targets?.[0]?.name ?? "-",
    adSets: adSets || 1,
    ads: Math.max(1, adSets * Math.max(1, creatives)),
    targetCplCents,
    createdAt: campaign.created_at,
    updatedAt: campaign.updated_at,
    copyVariants: Array.isArray(builderState.copyVariants) ? builderState.copyVariants : [],
    imagePrompt: typeof builderState.imagePrompt === "string" ? builderState.imagePrompt : "",
    builderState,
    integrationId: campaign.integration_id,
    googleCampaignId: campaign.google_campaign_id,
    googleAccountId: campaign.google_account_id,
    publishError: campaign.publish_error,
  };
}

function normalizeGoogleChannel(channel: string): BuilderState["googleChannel"] {
  if (channel === "DISPLAY" || channel === "VIDEO" || channel === "PERFORMANCE_MAX") return channel;
  return "SEARCH";
}

async function fetchBusinessContacts(companyId: string): Promise<BusinessContactRow[]> {
  const fullSelect =
    "id, source, source_campaign_id, attr_source, attr_medium, attr_campaign, attr_content, meta_campaign_id, meta_adset_id, meta_ad_id, google_campaign_id, google_ad_group_id, google_ad_id, gclid, wbraid, gbraid, created_at";
  const fallbackSelect =
    "id, source, source_campaign_id, attr_source, attr_medium, attr_campaign, attr_content, created_at";
  try {
    const { data, error } = await (supabase as any)
      .from("marketing_contacts")
      .select(fullSelect)
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(2000);
    if (!error) return (data ?? []) as BusinessContactRow[];
    const msg = String(error.message ?? error);
    if (!msg.includes("schema cache") && !msg.includes("does not exist") && !msg.includes("column")) throw error;

    const fallback = await (supabase as any)
      .from("marketing_contacts")
      .select(fallbackSelect)
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(2000);
    if (fallback.error) throw fallback.error;
    return (fallback.data ?? []) as BusinessContactRow[];
  } catch {
    return [];
  }
}

async function fetchBusinessOpportunities(companyId: string, contactIds: string[]): Promise<BusinessOpportunityRow[]> {
  if (contactIds.length === 0) return [];
  try {
    const { data, error } = await (supabase as any)
      .from("marketing_opportunities")
      .select("id, contact_id, status, value")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .in("contact_id", contactIds)
      .limit(2000);
    if (error) throw error;
    return (data ?? []) as BusinessOpportunityRow[];
  } catch {
    return [];
  }
}

async function fetchBusinessAppointments(companyId: string, contactIds: string[]): Promise<BusinessAppointmentRow[]> {
  if (contactIds.length === 0) return [];
  try {
    const { data, error } = await (supabase as any)
      .from("appointments")
      .select("id, contact_id, status")
      .eq("company_id", companyId)
      .in("contact_id", contactIds)
      .limit(2000);
    if (error) throw error;
    return (data ?? []) as BusinessAppointmentRow[];
  } catch {
    return [];
  }
}

async function fetchBusinessCosts(companyId: string): Promise<BusinessCostRow[]> {
  try {
    const { data, error } = await (supabase as any)
      .from("campaign_costs")
      .select("spend_amount, source, campaign_name")
      .eq("company_id", companyId)
      .limit(1000);
    if (error) throw error;
    return (data ?? []) as BusinessCostRow[];
  } catch {
    return [];
  }
}

function buildCampaignTermsForRow(campaign: CampaignRow) {
  return [
    campaign.id,
    campaign.name,
    campaign.metaCampaignId,
    campaign.googleCampaignId,
    campaign.draftRef?.builderState?.name,
  ]
    .map(normalizeLookup)
    .filter((term, index, terms) => term.length >= 3 && terms.indexOf(term) === index);
}

function matchesCampaignContact(
  contact: BusinessContactRow,
  provider: AdsAttributionProvider,
  campaignTerms: string[],
) {
  if (campaignTerms.length === 0 || !isAdsAttributedContact(contact, provider)) return false;
  const values = [
    contact.source_campaign_id,
    contact.attr_campaign,
    contact.attr_content,
    contact.source,
    contact.meta_campaign_id,
    contact.meta_adset_id,
    contact.meta_ad_id,
    contact.google_campaign_id,
    contact.google_ad_group_id,
    contact.google_ad_id,
  ].map(normalizeLookup);
  return campaignTerms.some((term) =>
    values.some((value) => value.length >= 3 && (value.includes(term) || (value.length >= 8 && term.includes(value)))),
  );
}

function matchesCampaignCost(cost: BusinessCostRow, provider: AdsAttributionProvider, campaignTerms: string[]) {
  if (campaignTerms.length === 0) return false;
  const source = normalizeLookup(cost.source);
  if (provider === "meta" && source && !/(meta|facebook|instagram|paid_social)/.test(source)) return false;
  if (provider === "google" && source && !/(google|adwords|paid_search|cpc|ppc)/.test(source)) return false;
  const values = [cost.campaign_name, cost.source].map(normalizeLookup);
  return campaignTerms.some((term) =>
    values.some((value) => value.length >= 3 && (value.includes(term) || (value.length >= 8 && term.includes(value)))),
  );
}

function isWonStatusValue(status: string | null | undefined) {
  const value = normalizeLookup(status);
  return value === "won" || value === "closed_won" || value === "vinto";
}

function isCancelledStatusValue(status: string | null | undefined) {
  const value = normalizeLookup(status);
  return value === "cancelled" || value === "canceled" || value === "annullato";
}

export default function AdsManagerBeta() {
  const t = useT();
  const { effectiveCompany, role } = useAuth();
  const companyId = effectiveCompany?.id;
  const companyName = effectiveCompany?.name ?? "La tua azienda";
  const isAdmin = role === "company_admin" || role === "super_admin";
  // Picker account pubblicitario: serve quando l'utente Meta (agenzia) ha più
  // account e bisogna scegliere quello dell'azienda. Solo admin (RLS enforced).
  const [adAccountPickerOpen, setAdAccountPickerOpen] = useState(false);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const mode = searchParams.get("mode");
  const editId = searchParams.get("edit");
  const detailId = searchParams.get("detail");
  // Platform scelta nel ProviderChoiceDialog (Meta vs Google) prima del wizard.
  const initialPlatformFromUrl = (searchParams.get("platform") as "meta" | "google" | null) ?? undefined;
  const initialGoogleChannelFromUrl =
    (searchParams.get("googleChannel") as "SEARCH" | "DISPLAY" | "VIDEO" | "PERFORMANCE_MAX" | null) ?? undefined;

  // BUG FIX: le query di connessione erano gated su isDemoCompany (invertito):
  // giravano SOLO per la Demo Azienda, quindi ogni azienda REALE vedeva
  // "non collegato" anche con Meta/Google Ads attivi. Devono girare sempre.
  const meta = useMetaConnection(companyId, true);
  const google = useGoogleAdsConnection(companyId, true);
  const pixel = useMetaPixelConfig(companyId);
  const googleStats = useGoogleAdsStats();

  // Realtime: ascolta autopause + status changes campaign → toast
  useAdsNotifications(companyId);

  // Data layer: prova DB (meta_campaigns), fallback automatico localStorage
  const {
    campaigns: dbCampaigns,
    saveDraft: saveDraftDb,
    updateDraft: updateDraftDb,
    updateStatus: updateCampaignStatus,
    deleteDraft: deleteDraftDb,
    isLoading: campaignsLoading,
  } = useMetaCampaigns(companyId);

  const {
    campaigns: googleDbCampaigns,
    saveDraft: saveGoogleDraftDb,
    updateDraft: updateGoogleDraftDb,
    updateStatus: updateGoogleCampaignStatus,
    deleteDraft: deleteGoogleDraftDb,
    findCampaign: findGoogleDbCampaign,
    isLoading: googleCampaignsLoading,
  } = useGoogleAdsCampaigns(companyId);

  // Wrapper di compatibilità con la vecchia API (drafts/saveDraft/etc.)
  // Adatta MetaCampaignRow → LocalCampaignDraft per riusare i componenti esistenti
  const metaDrafts: LocalCampaignDraft[] = useMemo(
    () =>
      dbCampaigns.map((c) => toLocalCampaignDraft(metaCampaignToDraft(c))),
    [dbCampaigns],
  );
  const googleDrafts: LocalCampaignDraft[] = useMemo(
    () => googleDbCampaigns.map((campaign) => toLocalCampaignDraft(googleCampaignToDraft(campaign))),
    [googleDbCampaigns],
  );
  const drafts: LocalCampaignDraft[] = useMemo(
    () => [...metaDrafts, ...googleDrafts],
    [metaDrafts, googleDrafts],
  );

  const saveDraft = useCallback(
    async (state: BuilderState): Promise<LocalCampaignDraft> => {
      if (state.platform === "google") {
        const result = await saveGoogleDraftDb({
          builder_state: state as unknown as Record<string, unknown>,
          name: state.name.trim() || "Campagna Google senza nome",
          advertising_channel: state.googleChannel ?? "SEARCH",
          daily_budget_cents: getCampaignDailyBudget(state) * 100,
        });
        return toLocalCampaignDraft(googleCampaignToDraft(result));
      }
      const result = await saveDraftDb({
        builder_state: state as unknown as Record<string, unknown>,
        name: state.name.trim() || "Campagna Meta senza nome",
        objective: state.objective,
        daily_budget_cents: getCampaignDailyBudget(state) * 100,
      });
      // Result può essere MetaCampaignRow o LegacyDraft (dal fallback)
      if ("builder_state" in result) {
        return toLocalCampaignDraft(metaCampaignToDraft(result));
      }
      return toLocalCampaignDraft(result);
    },
    [saveDraftDb, saveGoogleDraftDb],
  );

  const updateDraft = useCallback(
    async (id: string, state: BuilderState): Promise<void> => {
      if (state.platform === "google") {
        await updateGoogleDraftDb({
          id,
          builder_state: state as unknown as Record<string, unknown>,
          name: state.name.trim() || "Campagna Google senza nome",
          advertising_channel: state.googleChannel ?? "SEARCH",
          daily_budget_cents: getCampaignDailyBudget(state) * 100,
        });
        return;
      }
      await updateDraftDb({
        id,
        builder_state: state as unknown as Record<string, unknown>,
        name: state.name.trim() || "Campagna Meta senza nome",
        objective: state.objective,
        daily_budget_cents: getCampaignDailyBudget(state) * 100,
      });
    },
    [updateDraftDb, updateGoogleDraftDb],
  );

  const removeDraft = useCallback(
    async (id: string): Promise<void> => {
      if (findGoogleDbCampaign(id)) {
        await deleteGoogleDraftDb(id);
        return;
      }
      await deleteDraftDb(id);
    },
    [deleteDraftDb, deleteGoogleDraftDb, findGoogleDbCampaign],
  );

  const findDraft = useCallback(
    (id: string): LocalCampaignDraft | null => {
      return drafts.find((draft) => draft.id === id) ?? null;
    },
    [drafts],
  );

  const canPublishToMeta = Boolean(
    companyId && meta.integration?.status === "connected" && meta.adAccounts.length > 0,
  );

  const requestReview = useCallback(
    async (draft: LocalCampaignDraft) => {
      if (draft.builderState?.platform === "google") {
        await updateGoogleCampaignStatus({
          id: draft.id,
          status: "review",
          publish_error: null,
        });
        toast.success(t("Campagna Google inviata in revisione"), {
          description: t("Resta separata da Meta e usa il flusso Google Ads."),
        });
        return;
      }
      await updateCampaignStatus({
        id: draft.id,
        status: "review",
        publish_error: null,
      });
      toast.success(t("Campagna inviata in revisione"), {
        description: t("Ora compare nel flusso approvazioni del titolare."),
      });
    },
    [updateCampaignStatus, updateGoogleCampaignStatus],
  );

  // Il tetto di spesa dell'azienda: serve al pannello dei numeri e al
  // controllo che precede la pubblicazione, quindi si legge prima di entrambi.
  const { config: spendGuardConfig } = useAdSpendGuard(companyId);

  const [isPublishing, setIsPublishing] = useState(false);
  const publishingRef = useRef(false);
  const publishDraft = useCallback(
    async (draft: LocalCampaignDraft) => {
      if (publishingRef.current) return;
      if (!companyId) throw new Error("no_company_id");
      if (draft.builderState?.platform === "google") {
        throw new Error("Google Ads live richiede OAuth Google Ads e Developer Token: completa il collegamento in Impostazioni.");
      }
      const publishQa = getPublishQa(draft, meta, pixel.config, spendGuardConfig.campaign_approval_threshold_cents);
      if (publishQa.blockers.length > 0) {
        throw new Error(`QA pre-pubblicazione: ${publishQa.blockers[0]}`);
      }
      publishingRef.current = true;
      setIsPublishing(true);
      try {
        const request = buildMetaPublishRequest({
          companyId,
          // La bozza da pubblicare: mancava, e siccome il controllo tipi va in
          // OOM su questo file nessuno se n'era accorto. La pubblicazione
          // falliva SEMPRE con un errore illeggibile prima ancora di parlare
          // con Meta — ecco perché nessuno era mai riuscito a mandare online
          // una campagna.
          draft,
          // getPublishQa garantisce selectedAdAccounts.length === 1: usiamo
          // l'account SELEZIONATO, non adAccounts[0] (alfabetico → poteva
          // essere quello di un altro cliente).
          adAccountAsset: meta.selectedAdAccounts[0],
          dryRun: false,
        });
        const { data, error } = await supabase.functions.invoke<{
          success?: boolean;
          error?: string;
          detail?: string;
          campaign_id?: string;
          meta_campaign_id?: string;
          errors?: string[];
          avvisi?: string[];
        }>("meta-ads-create-campaign", {
          body: request,
        });
        // Con un 4xx supabase-js dà solo «non-2xx status code»: la frase vera
        // (account non scelto, permesso mancante…) sta nel `detail` del corpo.
        if (error) throw new Error(await edgeErrorDetail(error, "Pubblicazione non riuscita"));
        if (data?.error || data?.success === false) {
          const detail = data?.detail ?? data?.errors?.join(", ") ?? data?.error ?? "publish_failed";
          throw new Error(detail);
        }
        await queryClient.invalidateQueries({ queryKey: metaCampaignKeys.byCompany(companyId) });
        await queryClient.invalidateQueries({ queryKey: ["meta-pending-approvals", companyId] });
        toast.success(t("Campagna creata su Meta, in pausa"), {
          description: [
            "Meta ha creato campagna, ad set e annunci senza attivarli.",
            ...(data?.avvisi ?? []),
          ].join(" "),
        });
      } finally {
        publishingRef.current = false;
        setIsPublishing(false);
      }
    },
    [companyId, meta, pixel.config, queryClient, spendGuardConfig.campaign_approval_threshold_cents],
  );

  /**
   * Pausa e riattivazione su Meta.
   *
   * I due pulsanti c'erano già nell'elenco ma mostravano solo un avviso:
   * «azione non attiva in Beta locale». La funzione lato server esiste da
   * sempre e nessuno la chiamava, quindi una campagna online si poteva fermare
   * solo entrando in Gestione Inserzioni di Meta.
   */
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const toggleCampaignStatus = useCallback(
    async (campaign: CampaignRow) => {
      if (!companyId) return;
      if (campaign.platform !== "meta" || !campaign.metaCampaignId) {
        toast.info(t("Disponibile solo per le campagne Meta già pubblicate"));
        return;
      }
      const spegni = campaign.status === "active";
      setTogglingId(campaign.id);
      try {
        const { data, error } = await supabase.functions.invoke<{
          success?: boolean;
          error?: string;
          detail?: string;
        }>("meta-ads-update-campaign", {
          body: {
            company_id: companyId,
            campaign_id: campaign.id,
            action: spegni ? "pause" : "activate",
          },
        });
        if (error) throw new Error(await edgeErrorDetail(error, "aggiornamento_fallito"));
        if (data?.error || data?.success === false) {
          throw new Error(data?.detail ?? data?.error ?? "aggiornamento_fallito");
        }
        await queryClient.invalidateQueries({ queryKey: metaCampaignKeys.byCompany(companyId) });
        toast.success(spegni ? t("Campagna messa in pausa") : t("Campagna online"), {
          description: spegni
            ? t("Meta ha smesso di mostrare gli annunci: la spesa si ferma.")
            : t("Meta ha ripreso a mostrare gli annunci."),
        });
      } catch (err) {
        const messaggio = testoGrezzoErrore(err);
        toast.error(spegni ? t("Non sono riuscito a mettere in pausa") : t("Non sono riuscito ad attivare"), {
          description:
            messaggio === "forbidden_activate"
              ? t("Solo il titolare può mandare online una campagna.")
              : messaggio,
        });
      } finally {
        setTogglingId(null);
      }
    },
    [companyId, queryClient],
  );

  const view: ViewMode =
    mode === "quickstart"
      ? "quickstart"
      : mode === "create" || (mode === "edit" && editId)
      ? "wizard"
      : detailId
      ? "detail"
      : "list";

  // Telefono: solo le campagne. Immagini e testi, guida ai pubblici e
  // impostazioni (collegamenti, Pixel, limiti di spesa) si fanno dal computer o dal tablet.
  const isMobile = useIsMobile();
  const activeTab: AdsTab = TABS.some((tab) => tab.value === requestedTab) && !isMobile
    ? (requestedTab as AdsTab)
    : "campagne";

  // Provider choice dialog — si apre quando l'utente clicca "Crea Campagna".
  // Forza scelta esplicita Meta vs Google PRIMA del wizard, perché i due
  // flussi sono completamente diversi (lead form Meta vs keyword Google).
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);
  const openWizardNew = () => setProviderDialogOpen(true);

  // Dopo conferma scelta nel dialog → entra nel wizard (advanced) o nel
  // QuickStart (quick AI brief parser).
  const handleProviderConfirmed = useCallback(
    (
      platform: "meta" | "google",
      googleChannel?: "SEARCH" | "DISPLAY" | "VIDEO" | "PERFORMANCE_MAX",
      setupMode?: "quick" | "advanced",
    ) => {
      const effectiveMode = setupMode ?? "advanced";
      const params: Record<string, string> = {
        mode: effectiveMode === "quick" ? "quickstart" : "create",
        platform,
      };
      if (platform === "google" && googleChannel) {
        params.googleChannel = googleChannel;
      }
      setSearchParams(params);
    },
    [setSearchParams],
  );

  const openWizardEdit = (id: string) => setSearchParams({ mode: "edit", edit: id });
  const openDetail = (id: string) => setSearchParams({ detail: id });
  const backToList = (tab: AdsTab = "campagne") => setSearchParams({ tab });

  const googleSpendByCampaign = useMemo(() => {
    const map = new Map<string, number>();
    for (const campaign of googleStats.campaigns) {
      const spendCents = Math.round(Number(campaign.spend ?? 0) * 100);
      if (campaign.campaign_id) map.set(normalizeLookup(campaign.campaign_id), spendCents);
      map.set(normalizeLookup(campaign.campaign_name), spendCents);
    }
    return map;
  }, [googleStats.campaigns]);

  const draftRows: CampaignRow[] = useMemo(
    () =>
      drafts.map((draft) => {
        const base = draftToCampaignRow(draft);
        const platform = draft.builderState?.platform ?? "meta";
        const googleSpend =
          platform === "google"
            ? googleSpendByCampaign.get(normalizeLookup(draft.googleCampaignId)) ??
              googleSpendByCampaign.get(normalizeLookup(draft.name)) ??
              0
            : 0;
        const spentCents = googleSpend || base.spentCents;
        return {
          ...base,
          platform,
          spentCents,
          revenueCents: 0,
          roas: 0,
          googleChannel: platform === "google" ? draft.builderState?.googleChannel : undefined,
          draftRef: draft,
          googleCampaignId: draft.googleCampaignId,
        };
      }),
    [drafts, googleSpendByCampaign],
  );

  const businessMetrics = useAdsCampaignBusinessMetrics(companyId, draftRows);
  const realCampaigns = useMemo(
    () =>
      draftRows.map((campaign) => {
        const metrics = businessMetrics.byCampaign.get(campaign.id);
        if (!metrics) return campaign;
        return {
          ...campaign,
          spentCents: metrics.spendCents || campaign.spentCents,
          leads: metrics.leads,
          opportunities: metrics.opportunities,
          jobs: metrics.won,
          revenueCents: metrics.revenueCents,
          roas: metrics.roas,
        };
      }),
    [draftRows, businessMetrics.byCampaign],
  );
  // Le campagne di esempio sono state tolte: con numeri finti ("Attiva",
  // spesa, lead) mescolati ai propri, chi apriva la pagina non capiva più
  // quali fossero le sue.
  const allCampaigns = realCampaigns;

  const monthlySpend = realCampaigns.reduce((sum, c) => sum + c.spentCents, 0);
  const totalLeads = realCampaigns.reduce((sum, c) => sum + c.leads, 0);
  const totalJobs = realCampaigns.reduce((sum, c) => sum + c.jobs, 0);
  const totalRevenue = realCampaigns.reduce((sum, c) => sum + c.revenueCents, 0);
  const costPerLead = totalLeads ? monthlySpend / totalLeads : 0;
  const costPerJob = totalJobs ? monthlySpend / totalJobs : 0;
  const roas = monthlySpend ? totalRevenue / monthlySpend : 0;
  const monthlyCap = spendGuardConfig.monthly_cap_cents;
  const spendPct = monthlyCap > 0 ? Math.min(100, Math.round((monthlySpend / monthlyCap) * 100)) : 0;

  // Modulo aperto a tutte le aziende: il gate è il permesso
  // canViewMarketingDashboard. Ogni azienda collega i propri account
  // Meta e Google e vede soltanto i propri dati.

  // ---- QUICK START (AI brief parser, 60s) ----
  if (view === "quickstart") {
    return (
      <div className="min-h-screen bg-slate-50/70">
        <QuickStartCampaign
          companyId={companyId}
          companyName={companyName}
          // `city` su Company non esiste (sono operational_city / legal_city):
          // la citta' arrivava sempre vuota e l'AI preparava una campagna
          // locale senza sapere dove lavora l'azienda.
          companyCity={effectiveCompany?.operational_city ?? effectiveCompany?.legal_city ?? null}
          onCancel={() => backToList()}
          onConfirm={async (parsed) => {
            // Costruisci BuilderState a partire dal risultato AI
            const seeded: BuilderState = {
              ...DEFAULT_BUILDER,
              platform: (initialPlatformFromUrl ?? "meta") as "meta" | "google",
              googleChannel:
                initialPlatformFromUrl === "google" ? (initialGoogleChannelFromUrl ?? "SEARCH") : undefined,
              name: parsed.name,
              objective: parsed.objective,
              offer: parsed.offer,
              dailyBudget: parsed.dailyBudget,
              ageMin: parsed.ageMin,
              ageMax: parsed.ageMax,
              gender: parsed.gender,
              cta: parsed.cta,
              zone: parsed.suggestedCities[0] ?? DEFAULT_BUILDER.zone,
              interests: parsed.suggestedInterests.join(", "),
              copyBrief: parsed.offer,
              copyVariants: [parsed.copy, ...parsed.hooks].slice(0, 5).filter(Boolean),
              imagePrompt: `Foto realistica per campagna "${parsed.name}". ${parsed.offer}`,
            };
            seeded.adSets = buildDefaultAdSets(seeded);
            seeded.creatives = buildDefaultCreatives(seeded);
            try {
              const draft = await saveDraft(seeded);
              toast.success(t("Bozza creata in 60 secondi!"), {
                description: t("{name} è in PAUSED — revisionala e pubblica quando vuoi.", { name: String(draft.name ?? "") }),
              });
              openDetail(draft.id);
            } catch (err) {
              toast.error(t("Errore salvataggio"), { description: String((err as Error).message ?? err) });
            }
          }}
          onCustomize={(parsed) => {
            // Apri il wizard pieno con i campi precompilati via sessionStorage
            try {
              sessionStorage.setItem("ads_quickstart_seed", JSON.stringify(parsed));
            } catch { /* ignore */ }
            setSearchParams({
              mode: "create",
              platform: initialPlatformFromUrl ?? "meta",
              ...(initialPlatformFromUrl === "google" && initialGoogleChannelFromUrl
                ? { googleChannel: initialGoogleChannelFromUrl }
                : {}),
            });
          }}
        />
      </div>
    );
  }

  // ---- WIZARD (create / edit) ----
  if (view === "wizard") {
    const editingDraft = editId ? findDraft(editId) : null;
    const initialState = editingDraft?.builderState ?? null;

    return (
      <div className="min-h-screen bg-slate-50/70">
        <WizardHeader
          editing={!!editingDraft}
          draftName={editingDraft?.name}
          onCancel={() => backToList()}
        />
        <main className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6">
          <ConnectionPill
            meta={meta}
            google={google}
            pixelConfig={pixel.config}
            onPickAdAccount={isAdmin ? () => setAdAccountPickerOpen(true) : undefined}
          />
          <MetaIntegrationWizard
            open={adAccountPickerOpen}
            onOpenChange={setAdAccountPickerOpen}
            integration={meta.integration ?? null}
            initialStep="ad_account"
            onComplete={() => { queryClient.invalidateQueries({ queryKey: ["ads-manager-beta"] }); }}
          />
          <div className="mt-5">
            <CampaignBuilderTab
              companyName={companyName}
              companyId={companyId}
              metaPages={meta.pages}
              initialState={initialState}
              initialPlatform={initialPlatformFromUrl}
              initialGoogleChannel={initialGoogleChannelFromUrl}
              isEditing={!!editingDraft}
              onCancel={() => backToList()}
              onSaveDraft={async (state) => {
                const destination = state.platform === "meta" ? selectCampaignPage(meta.pages, state) : null;
                if (destination?.page) state = { ...state, pageMetaId: destination.page.asset_id, pageId: undefined };
                try {
                  if (editingDraft) {
                    await updateDraft(editingDraft.id, state);
                    toast.success(t("Bozza aggiornata"), {
                      description: t("{nome} salvata. Se era già approvata, le modifiche richiedono un nuovo ok.", { nome: state.name || t("Campagna") }),
                    });
                    openDetail(editingDraft.id);
                  } else {
                    const draft = await saveDraft(state);
                    toast.success(t("Bozza campagna salvata"), {
                      description: t("{name} è pronta per revisione prima della pubblicazione.", { name: String(draft.name ?? "") }),
                    });
                    openDetail(draft.id);
                  }
                } catch (err) {
                  console.error("[AdsManagerBeta] save failed", err);
                  toast.error(t("Errore salvataggio"), {
                    description: String((err as Error).message ?? err),
                  });
                }
              }}
            />
          </div>
        </main>
        {/* AdsBot context-aware: passa wizard step + platform */}
        <AdsBotChatPanel
          companyId={companyId}
          context={{
            platform: editingDraft?.builderState?.platform ?? "meta",
            selected_campaign_id: editingDraft?.id,
          }}
        />
      </div>
    );
  }

  // ---- DETAIL (view + edit campaign + adsets + ads) ----
  if (view === "detail" && detailId) {
    const draft = findDraft(detailId);
    if (!draft) {
      // Draft eliminato o non trovato → torna alla lista
      return (
        <div className="min-h-screen bg-slate-50/70 p-6">
          <Card className="mx-auto max-w-xl">
            <CardHeader>
              <CardTitle>{t("Bozza non trovata")}</CardTitle>
              <CardDescription>
                {t("La campagna che stai cercando è stata eliminata o non esiste.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={() => backToList()}>{t("Torna alle campagne")}</Button>
            </CardContent>
          </Card>
        </div>
      );
    }
    const draftPlatform = draft.builderState?.platform ?? "meta";
    const publishQa =
      draftPlatform === "google" ? getGooglePublishQa(draft, google) : getPublishQa(draft, meta, pixel.config, spendGuardConfig.campaign_approval_threshold_cents);
    return (
      <div className="min-h-screen bg-slate-50/70">
        <DetailHeader
          draft={draft}
          onBack={() => backToList()}
          onEdit={() => openWizardEdit(draft.id)}
          onRequestReview={() => requestReview(draft)}
          onPublish={() => publishDraft(draft)}
          isPublishing={isPublishing}
          canPublish={draftPlatform === "meta" && canPublishToMeta && publishQa.blockers.length === 0}
          publishBlockers={publishQa.blockers}
          destinationSummary={draftPlatform === "meta" ? `Pagina: ${selectCampaignPage(meta.pages, draft.builderState ?? {}).page?.asset_name ?? "da scegliere"} · Account: ${meta.selectedAdAccounts[0]?.asset_name ?? "da scegliere"}` : undefined}
          onDelete={async () => {
            try {
              await removeDraft(draft.id);
              toast.success(t("Bozza eliminata"));
              backToList();
            } catch (err) {
              toast.error(t("Errore eliminazione"), {
                description: String((err as Error).message ?? err),
              });
            }
          }}
        />
        <main className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6">
          <CampaignDetailEditor
            draft={draft}
            companyName={companyName}
            companyId={companyId}
            onUpdate={async (state) => {
              try {
                await updateDraft(draft.id, state);
              } catch (err) {
                toast.error(t("Errore aggiornamento"), {
                  description: String((err as Error).message ?? err),
                });
              }
            }}
            onEditFull={() => openWizardEdit(draft.id)}
            onCreateVariant={async (variantState) => {
              try {
                const newDraft = await saveDraft(variantState);
                openDetail(newDraft.id);
              } catch (err) {
                toast.error(t("Errore creazione variante"), {
                  description: String((err as Error).message ?? err),
                });
              }
            }}
          />
        </main>
        <AdsBotChatPanel
          companyId={companyId}
          context={{
            selected_campaign_id: draft.id,
            platform: draft.builderState?.platform ?? "meta",
          }}
        />
      </div>
    );
  }

  // ---- LIST (default) ----
  return (
    <div className="min-h-screen bg-slate-50/70">
      {/* Provider scelta — Meta vs Google — prima del wizard */}
      <ProviderChoiceDialog
        open={providerDialogOpen}
        onOpenChange={setProviderDialogOpen}
        onConfirm={handleProviderConfirmed}
      />
      <ListHeader onCreate={openWizardNew} />
      <main className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6 max-sm:px-0 max-sm:pb-4 max-sm:pt-0">
        <ConnectionPill
          meta={meta}
          google={google}
          pixelConfig={pixel.config}
          onPickAdAccount={isAdmin ? () => setAdAccountPickerOpen(true) : undefined}
        />
        <MetaIntegrationWizard
          open={adAccountPickerOpen}
          onOpenChange={setAdAccountPickerOpen}
          integration={meta.integration ?? null}
          initialStep="ad_account"
          onComplete={() => { queryClient.invalidateQueries({ queryKey: ["ads-manager-beta"] }); }}
        />

        <Tabs
          value={activeTab}
          onValueChange={(value) => setSearchParams({ tab: value })}
          className="mt-5 max-sm:mt-3"
        >
          <div className="overflow-x-auto pb-2 max-sm:hidden">
            <TabsList className="h-auto min-w-max justify-start gap-1">
              {TABS.map((tab) => {
                const Icon = tab.icon;
                return (
                  <TabsTrigger key={tab.value} value={tab.value} className="h-7 gap-1.5 rounded-lg px-3 py-0 text-xs">
                    <Icon className="h-3.5 w-3.5" />
                    {t(tab.label)}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          {/* Banner approvazioni titolare (visibile solo se ci sono campagne in review) */}
          <div className="mt-4 max-sm:mt-0 max-sm:[&:not(:empty)]:mb-3">
            <PendingApprovalsBanner companyId={companyId} onOpenCampaign={openDetail} />
          </div>

          <TabsContent value="campagne" className="mt-4 max-sm:mt-0">
            <CampaignsHomeView
              campaigns={allCampaigns}
              draftsCount={draftRows.length}
              spendPct={spendPct}
              monthlySpend={monthlySpend}
              monthlyCap={monthlyCap}
              totalLeads={totalLeads}
              totalJobs={totalJobs}
              totalRevenue={totalRevenue}
              costPerLead={costPerLead}
              costPerJob={costPerJob}
              roas={roas}
              isLoading={
                allCampaigns.length === 0 &&
                (campaignsLoading || googleCampaignsLoading || businessMetrics.isLoading)
              }
              onCreate={openWizardNew}
              onOpenCampaign={(c) => {
                if (c.source === "local") openDetail(c.id);
                else toast.info(t("Anteprima campagna {platform} — disponibile dopo il collegamento live", { platform: String(platformLabel(c.platform) ?? "") }));
              }}
              onRemoveDraft={async (id) => {
                try {
                  await removeDraft(id);
                } catch (err) {
                  toast.error(t("Errore eliminazione"), {
                    description: String((err as Error).message ?? err),
                  });
                }
              }}
              onToggleStatus={toggleCampaignStatus}
              togglingId={togglingId}
            />
          </TabsContent>

          <TabsContent value="creativita" className="mt-4">
            <CreativeStudioTab companyId={companyId} />
          </TabsContent>

          <TabsContent value="pubblici" className="mt-4">
            <AudiencesTab onUseInWizard={openWizardNew} />
          </TabsContent>

          <TabsContent value="impostazioni" className="mt-4">
            <SettingsTab meta={meta} google={google} companyId={companyId} pixelConfig={pixel.config} />
          </TabsContent>
        </Tabs>
      </main>
      <AdsBotChatPanel companyId={companyId} />
      <AdsOnboardingTour companyId={companyId} />
    </div>
  );
}

function ListHeader({ onCreate }: { onCreate: () => void }) {
  const t = useT();
  // Telefono: solo la testata comune, senza fascia; le campagne si creano dal computer o dal tablet.
  if (useIsMobile()) return <div className="pb-3"><TestataScheda titolo={t("Pubblicità")} icona={Megaphone} /></div>;
  return (
    <div className="border-b bg-white">
      <div className="mx-auto flex max-w-[1500px] flex-col gap-4 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        {/* Titolo a 24px come nelle altre pagine (era 30) e senza le due
            righe di spiegazione sotto. */}
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-950">{t("Pubblicità")}</h1>
        </div>
        <Button onClick={onCreate} size="sm" className={cn(BOTTONE_NUOVO, "shrink-0")}>
          <Plus />
          {t("Nuova campagna")}
        </Button>
      </div>
    </div>
  );
}

function WizardHeader({
  editing,
  draftName,
  onCancel,
}: {
  editing: boolean;
  draftName?: string;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <div className="border-b bg-white">
      <div className="mx-auto flex max-w-[1500px] items-center gap-3 px-4 py-4 sm:px-6">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <ArrowLeft className="h-4 w-4" />
          {t("Torna alle campagne")}
        </Button>
        <div className="ml-2 min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-slate-500">
            {editing ? t("Modifica campagna") : t("Nuova campagna guidata")}
          </p>
          <p className="truncate text-base font-semibold text-slate-950">
            {editing ? draftName ?? t("Bozza") : t("Crea una campagna Ads passo passo")}
          </p>
        </div>
      </div>
    </div>
  );
}

function DetailHeader({
  draft,
  onBack,
  onEdit,
  onRequestReview,
  onPublish,
  isPublishing = false,
  canPublish = false,
  publishBlockers = [],
  destinationSummary,
  onDelete,
}: {
  draft: LocalCampaignDraft;
  onBack: () => void;
  onEdit: () => void;
  onRequestReview?: () => Promise<void> | void;
  onPublish?: () => Promise<void> | void;
  isPublishing?: boolean;
  canPublish?: boolean;
  publishBlockers?: string[];
  destinationSummary?: string;
  onDelete: () => void;
}) {
  const t = useT();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const status = draft.status ?? "draft";
  const canRequestReview = status === "draft" || status === "error";
  const handlePublish = async () => {
    if (!onPublish) return;
    try {
      await onPublish();
    } catch (err) {
      toast.error(t("Pubblicazione bloccata"), {
        description: String((err as Error).message ?? err),
      });
    }
  };
  return (
    <div className="border-b bg-white">
      <div className="mx-auto flex max-w-[1500px] flex-col gap-3 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
            {t("Indietro")}
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={statusClass(status)}>
                {statusLabel(status)}
              </Badge>
              <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">
                {objectiveLabel(draft.objective)}
              </Badge>
            </div>
            <h1 className="mt-1 truncate text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              {draft.name}
            </h1>
            <p className="text-xs text-slate-500">{t("{zone} · {budgetCents}/giorno · {adSets} gruppi · {ads} annunci", { zone: String(draft.zone ?? ""), budgetCents: formatEuro(draft.budgetCents), adSets: String(draft.adSets ?? ""), ads: String(draft.ads ?? "") })}</p>
            {destinationSummary && <p className="mt-1 break-words text-xs text-slate-600">{destinationSummary}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRequestReview && onRequestReview && (
            <Button variant="outline" onClick={() => void onRequestReview()}>
              <ShieldCheck className="h-4 w-4" />
              {t("Invia in approvazione")}
            </Button>
          )}
          {onPublish && (
            <Button
              onClick={() => void handlePublish()}
              disabled={!canPublish || isPublishing}
              title={!canPublish ? publishBlockers[0] ?? t("Completa la QA pre-pubblicazione") : undefined}
            >
              {isPublishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Rocket className="h-4 w-4" />
              )}
              {isPublishing ? t("Creazione in corso…") : t("Crea su Meta in pausa")}
            </Button>
          )}
          <Button variant="outline" onClick={onEdit}>
            <Pencil className="h-4 w-4" />
            {t("Modifica completa")}
          </Button>
          <Button variant="outline" onClick={() => setConfirmOpen(true)}>
            <Trash2 className="h-4 w-4" />
            {t("Elimina")}
          </Button>
        </div>
        {onPublish && <p className="w-full text-xs text-slate-600">{t("La campagna nasce in pausa. La attivi solo dopo il controllo finale.")}</p>}
        {onPublish && publishBlockers.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 lg:max-w-md">
            <p className="font-semibold">{t("Prima di creare la campagna")}</p>
            <p className="mt-1">{publishBlockers.slice(0, 2).join(" · ")}</p>
          </div>
        )}
      </div>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare questa bozza?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("La bozza «{name}» verrà rimossa definitivamente. Non potrai recuperarla.", { name: String(draft.name ?? "") })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onDelete();
                setConfirmOpen(false);
              }}
            >
              {t("Elimina bozza")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * ConnectionPill — versione SUPER COMPATTA del vecchio ConnectionStrip.
 *
 * Una sola riga inline che mostra lo stato connessione Meta + 1 azione.
 * Tutta la versione "verbose" è stata spostata nel SettingsTab > setupBlocks
 * per evitare ridondanza con i badge nell'header.
 */
/**
 * La striscia «pronto a pubblicare».
 *
 * Prima qui c'erano due pastiglie con lo stato grezzo delle integrazioni: chi
 * apriva la pagina leggeva «ad account da configurare» e non sapeva dove
 * andare. Ora i passaggi sono numerati, ognuno dice cosa manca e porta al
 * posto giusto; quando sono tutti a posto la striscia si riduce a una riga
 * verde e smette di occupare spazio.
 */
function ConnectionPill({
  meta,
  google,
  pixelConfig,
  onPickAdAccount,
}: {
  meta: ReturnType<typeof useMetaConnection>;
  google: ReturnType<typeof useGoogleAdsConnection>;
  pixelConfig: MetaConversionPixelRow | null | undefined;
  /** Presente solo per admin con più ad account: apre il picker. */
  onPickAdAccount?: () => void;
}) {
  const t = useT();
  const metaConnected = meta.integration?.status === "connected";
  const contoScelto = meta.selectedAdAccounts.length === 1;
  const paginaOk = meta.pages.length > 0;
  const pixelMesso = Boolean(pixelConfig?.pixel_id);
  const pixelProvato = Boolean(
    pixelConfig?.last_event_at ||
      (pixelConfig?.pixel_events_last_24h ?? 0) > 0 ||
      (pixelConfig?.capi_events_last_24h ?? 0) > 0,
  );
  const googleConnected = google.integration?.status === "connected";
  const googleReady = googleConnected && google.accounts.length > 0;
  const isMobile = useIsMobile();

  const passi = [
    {
      titolo: t("Collega Facebook"),
      fatto: metaConnected,
      manca: "Serve l'accesso al tuo account Meta.",
      fattoDetail: "account Meta collegato",
      // Senza questo non si pubblica niente.
      obbligatorio: true,
      azione: { label: t("Collega"), href: "/azienda/impostazioni/lead-forms" },
    },
    {
      titolo: t("Scegli conto e pagina"),
      fatto: metaConnected && contoScelto && paginaOk,
      manca: !contoScelto
        ? meta.adAccounts.length === 0
          ? "Nessun conto pubblicitario trovato."
          : "Scegli un solo conto pubblicitario."
        : "Collega la pagina Facebook da cui escono gli annunci.",
      fattoDetail: `${meta.selectedAdAccounts[0]?.asset_name ?? "conto attivo"} · ${meta.pages.length} ${meta.pages.length === 1 ? "pagina" : "pagine"}`,
      obbligatorio: true,
      azione: onPickAdAccount && metaConnected
        ? { label: t("Configura Meta"), onClick: onPickAdAccount }
        : { label: t("Configura"), href: "/azienda/impostazioni/lead-forms" },
    },
    {
      titolo: t("Attiva il Pixel"),
      fatto: pixelMesso && pixelProvato,
      // Il Pixel NON serve per le campagne con il modulo dentro Facebook: lì
      // la conversione la registra Meta. Serve quando mandi la gente sulla
      // tua landing o sul tuo sito, perché quella conversione avviene fuori.
      manca: pixelMesso
        ? "Configurato, ma non ha ancora ricevuto eventi: fai una prova."
        : "Solo se mandi la gente sul tuo sito. Con il modulo dentro Facebook non serve.",
      fattoDetail: "eventi in arrivo",
      obbligatorio: false,
      azione: { label: t("Configura"), href: "?tab=impostazioni#pixel-config" },
    },
  ];

  // Il conteggio in cima parla solo di quello che impedisce di pubblicare.
  const mancanti = passi.filter((p) => !p.fatto && p.obbligatorio);
  const facoltativiDaFare = passi.filter((p) => !p.fatto && !p.obbligatorio);
  const caricamento = meta.isLoading;

  if (!caricamento && mancanti.length === 0 && facoltativiDaFare.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm max-sm:px-3 max-sm:py-2 max-sm:text-[13px]">
        <Check className="h-4 w-4 shrink-0 text-emerald-600" />
        <span className="font-semibold text-emerald-900">{t("Tutto pronto: puoi pubblicare.")}</span>
        <span className="text-emerald-800/80 max-sm:hidden">
          {meta.selectedAdAccounts[0]?.asset_name ?? t("conto Meta")} {t("· Pixel attivo")}
          {googleReady ? ` ${t("· Google Ads collegato")}` : ""}
        </span>
      </div>
    );
  }

  // Telefono: una riga sola; i collegamenti (Facebook, conto, Pixel) si fanno dal computer o dal tablet.
  if (isMobile) {
    if (caricamento) return null;
    if (mancanti.length === 0) {
      return (
        <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[13px] font-semibold text-emerald-900">
          <Check className="h-4 w-4 shrink-0 text-emerald-600" />
          {t("Puoi pubblicare")}
        </p>
      );
    }
    return (
      <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[13px] text-amber-900">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
        <span className="min-w-0">
          <span className="font-semibold">
            {mancanti.length === 1 ? t("Manca 1 passaggio per pubblicare") : t("Mancano {n} passaggi per pubblicare", { n: mancanti.length })}
          </span>
          <span className="block text-[11px] text-amber-800/80">{t("si imposta da computer o tablet")}</span>
        </span>
      </p>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">
          {caricamento
            ? t("Controllo i collegamenti…")
            : mancanti.length === 0
              ? t("Puoi pubblicare")
              : mancanti.length === 1
                ? t("Manca 1 passaggio per pubblicare")
                : t("Mancano {n} passaggi per pubblicare", { n: mancanti.length })}
        </p>
        {!caricamento && (
          <span className="text-xs text-slate-500">
            {mancanti.length === 0
              ? t("Il Pixel serve solo per le campagne che portano al tuo sito.")
              : t("Puoi preparare le campagne intanto: restano in bozza.")}
          </span>
        )}
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {passi.map((passo, i) => (
          <li
            key={passo.titolo}
            className={cn(
              "flex items-start gap-3 rounded-lg border p-3",
              passo.fatto ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-slate-50/60",
            )}
          >
            <span
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                passo.fatto ? "bg-emerald-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-300",
              )}
            >
              {caricamento ? <Loader2 className="h-3 w-3 animate-spin" /> : passo.fatto ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-900">
                {passo.titolo}
                {!passo.obbligatorio && !passo.fatto && (
                  <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 max-md:text-[11px]">
                    {t("facoltativo")}
                  </span>
                )}
              </p>
              <p className="truncate text-xs text-slate-600">{passo.fatto ? passo.fattoDetail : passo.manca}</p>
              {!passo.fatto && !caricamento && (
                passo.azione.onClick ? (
                  <button
                    type="button"
                    onClick={passo.azione.onClick}
                    className="mt-1 text-xs font-semibold text-orange-700 underline underline-offset-2"
                  >
                    {passo.azione.label}
                  </button>
                ) : (
                  <Link
                    to={passo.azione.href!}
                    className="mt-1 inline-block text-xs font-semibold text-orange-700 underline underline-offset-2"
                  >
                    {passo.azione.label}
                  </Link>
                )
              )}
            </div>
          </li>
        ))}
      </ol>
      {!googleReady && (
        <p className="mt-3 text-xs text-slate-500">
          {t("Vuoi anche Google?")}{" "}
          <Link to="/azienda/impostazioni/integrazioni" className="font-semibold text-slate-700 underline underline-offset-2">
            {t("Collega Google Ads")}
          </Link>{" "}
          {t("— facoltativo, Facebook e Instagram bastano per partire.")}
        </p>
      )}
    </div>
  );
}

function CampaignsHomeView({
  campaigns,
  draftsCount,
  spendPct,
  monthlySpend,
  monthlyCap,
  totalLeads,
  totalJobs,
  totalRevenue,
  costPerLead,
  costPerJob,
  roas,
  isLoading = false,
  onCreate,
  onOpenCampaign,
  onRemoveDraft,
  onToggleStatus,
  togglingId,
}: {
  campaigns: CampaignRow[];
  draftsCount: number;
  spendPct: number;
  monthlySpend: number;
  monthlyCap: number;
  totalLeads: number;
  totalJobs: number;
  totalRevenue: number;
  costPerLead: number;
  costPerJob: number;
  roas: number;
  isLoading?: boolean;
  onCreate: () => void;
  onOpenCampaign: (campaign: CampaignRow) => void;
  onRemoveDraft: (id: string) => void;
  onToggleStatus: (campaign: CampaignRow) => void;
  togglingId: string | null;
}) {
  return (
    <div className="space-y-4">
      <KpiBar
        monthlySpend={monthlySpend}
        monthlyCap={monthlyCap}
        spendPct={spendPct}
        totalLeads={totalLeads}
        totalJobs={totalJobs}
        totalRevenue={totalRevenue}
        costPerLead={costPerLead}
        costPerJob={costPerJob}
        roas={roas}
        draftsCount={draftsCount}
      />

      <AdsBotPanel draftsCount={draftsCount} totalLeads={totalLeads} />

      <CampaignsList
        campaigns={campaigns}
        draftsCount={draftsCount}
        isLoading={isLoading}
        onCreate={onCreate}
        onOpenCampaign={onOpenCampaign}
        onRemoveDraft={onRemoveDraft}
        onToggleStatus={onToggleStatus}
        togglingId={togglingId}
      />
    </div>
  );
}

/**
 * I numeri del mese, ridotti a quelli su cui l'imprenditore decide davvero.
 *
 * Prima erano cinque riquadri, due schede di previsione e tre pulsanti AI:
 * troppa roba per una pagina che deve dire in tre secondi «quanto spendo,
 * quante richieste arrivano, quanto mi costa ognuna, quanto rende». Il resto
 * si vede dentro la singola campagna.
 */
function KpiBar({
  monthlySpend,
  monthlyCap,
  spendPct,
  totalLeads,
  totalJobs,
  totalRevenue,
  costPerLead,
  costPerJob,
  roas,
  draftsCount,
}: {
  monthlySpend: number;
  monthlyCap: number;
  spendPct: number;
  totalLeads: number;
  totalJobs: number;
  totalRevenue: number;
  costPerLead: number;
  costPerJob: number;
  roas: number;
  draftsCount: number;
}) {
  const t = useT();
  const isEmpty = monthlySpend === 0 && totalLeads === 0 && draftsCount === 0;

  // Soglie edilizia: una richiesta qualificata costa 30-50 €, sopra 70 € c'è
  // qualcosa da rivedere. L'avviso compare solo con almeno 100 € spesi.
  const cplAlto = monthlySpend >= 10000 && totalLeads > 0 && costPerLead > 7000;
  const pocheRichieste = monthlySpend >= 30000 && totalLeads <= 2;

  const oggi = new Date();
  const giorno = oggi.getDate();
  const giorniMese = new Date(oggi.getFullYear(), oggi.getMonth() + 1, 0).getDate();
  const previsione = giorno > 0 ? Math.round((monthlySpend / giorno) * giorniMese) : 0;
  const sforaIlTetto = monthlyCap > 0 && previsione > monthlyCap;
  const vicinoAlTetto = monthlyCap > 0 && spendPct >= 75 && spendPct < 100;
  const tettoRaggiunto = monthlyCap > 0 && spendPct >= 100;

  return (
    <Card className={cn(isEmpty && "border-dashed bg-white/60")}>
      <CardContent className="px-3 py-2.5 max-sm:p-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-2">
          <KpiItem
            icon={BadgeEuro}
            tone="blue"
            label={t("Spesa del mese")}
            value={formatEuro(monthlySpend)}
            detail={monthlyCap > 0 ? `limite ${formatEuro(monthlyCap)}` : "nessun limite impostato"}
          />
          <KpiItem
            icon={Users}
            tone="orange"
            label={t("Richieste ricevute")}
            value={String(totalLeads)}
            detail={totalLeads > 0 ? "dal mese in corso" : "nessuna richiesta ancora"}
          />
          <KpiItem
            icon={Target}
            tone="green"
            label={t("Costo per richiesta")}
            value={costPerLead ? formatEuro(costPerLead) : "—"}
            detail={totalLeads > 0 ? "media del mese" : "serve almeno una richiesta"}
          />
          <KpiItem
            icon={Euro}
            tone="violet"
            label={t("Lavori chiusi")}
            value={totalJobs ? formatEuro(totalRevenue) : "—"}
            detail={
              totalJobs > 0
                ? `${totalJobs} ${totalJobs === 1 ? "lavoro" : "lavori"} · ${roas.toFixed(1)}€ ogni € speso${costPerJob ? ` · ${formatEuro(costPerJob)} a lavoro` : ""}`
                : "presi dalle opportunità vinte nel CRM"
            }
          />
        </div>

        {monthlyCap > 0 && (
          <div className="mt-4 max-sm:mt-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">
                {tettoRaggiunto
                  ? t("Limite mensile raggiunto: le campagne si fermano da sole.")
                  : vicinoAlTetto
                    ? t("Restano {valore} prima del limite.", { valore: formatEuro(monthlyCap - monthlySpend) })
                    : t("Disponibili {valore} questo mese.", { valore: formatEuro(monthlyCap - monthlySpend) })}
              </span>
              <span className="font-semibold text-slate-700">
                {formatEuro(monthlySpend)} / {formatEuro(monthlyCap)}
              </span>
            </div>
            <Progress
              value={spendPct}
              className="h-2 bg-slate-100"
              indicatorClassName={cn(tettoRaggiunto ? "bg-red-500" : vicinoAlTetto ? "bg-amber-500" : "bg-orange-500")}
            />
            {monthlySpend > 0 && sforaIlTetto && (
              <p className="mt-2 text-xs text-red-700">{t("Di questo passo chiuderai il mese a circa {previsione}: {valore} oltre il limite.", { previsione: formatEuro(previsione), valore: formatEuro(previsione - monthlyCap) })}</p>
            )}
          </div>
        )}

        {(cplAlto || pocheRichieste) && (
          <div
            className={cn(
              "mt-4 flex flex-wrap items-center gap-3 rounded-lg border p-3",
              cplAlto ? "border-red-200 bg-red-50/60" : "border-amber-200 bg-amber-50/60",
            )}
          >
            <p className={cn("min-w-0 flex-1 text-sm", cplAlto ? "text-red-900" : "text-amber-900")}>
              <span className="font-semibold">
                {cplAlto
                  ? t("Ogni richiesta ti costa {costPerLead}.", { costPerLead: formatEuro(costPerLead) })
                  : t("{totalLeads} richieste con {monthlySpend} spesi.", { totalLeads: String(totalLeads ?? ""), monthlySpend: formatEuro(monthlySpend) })}
              </span>{" "}
              <span className="max-sm:hidden">
                {cplAlto
                  ? t("In edilizia si sta fra 30 e 50 €: conviene rivedere pubblico, testo o pagina di atterraggio.")
                  : t("Può essere il pubblico troppo stretto, la creatività debole o la pagina che non convince.")}
              </span>
            </p>
            <ChiediASilvio
              label={t("Cosa faccio?")}
              prompt={
                cplAlto
                  ? `Ogni richiesta mi costa ${(costPerLead / 100).toFixed(2)} € (in edilizia l'obiettivo è 30-50 €). Questo mese ho speso ${(monthlySpend / 100).toFixed(0)} € e ricevuto ${totalLeads} richieste. Dimmi le tre cause più probabili e cosa faccio nei prossimi 7 giorni.`
                  : `Sto spendendo ${(monthlySpend / 100).toFixed(0)} € al mese in pubblicità ma ho solo ${totalLeads} richieste. Aiutami a capire se è il pubblico, il testo o la pagina, e quale leva tirare per prima.`
              }
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Pulsante che apre Silvio con una domanda già scritta. */
function ChiediASilvio({ label, prompt }: { label: string; prompt: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft: prompt } }))}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-orange-800 shadow-sm transition hover:border-orange-300 hover:bg-orange-50"
    >
      <Sparkles className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

function KpiItem({
  icon: Icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  detail: string;
  tone: "blue" | "orange" | "green" | "violet";
}) {
  const tones = {
    blue: "bg-blue-50 text-blue-700",
    orange: "bg-orange-50 text-orange-700",
    green: "bg-emerald-50 text-emerald-700",
    violet: "bg-violet-50 text-violet-700",
  };
  return (
    // Telefono: nome e cifra, senza icona né riga di dettaglio.
    <div className="flex items-start gap-3 max-sm:min-w-0">
      <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg max-sm:hidden", tones[tone])}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-slate-500 max-sm:truncate max-sm:text-[11px]">{label}</p>
        <p className="truncate text-lg font-bold tracking-tight text-slate-950 max-sm:text-base">{value}</p>
        <p className="truncate text-[11px] text-slate-500 max-sm:hidden">{detail}</p>
      </div>
    </div>
  );
}

/**
 * Il consiglio del momento, una riga sola.
 *
 * Era una scheda arancione grande quanto i numeri, che ripeteva «crea una
 * campagna» accanto al pulsante che fa già quello. Adesso parla solo quando ha
 * qualcosa da dire e non ruba spazio alla lista.
 */
function AdsBotPanel({
  draftsCount,
  totalLeads,
}: {
  draftsCount: number;
  totalLeads: number;
  onCreate?: () => void;
}) {
  // Senza campagne parla l'area vuota della lista: qui tacerebbe due volte.
  if (draftsCount === 0) return null;

  const testo =
    totalLeads > 0
      ? "Stanno arrivando richieste: lascia correre 3-5 giorni prima di alzare il budget, così i numeri sono veri."
      : draftsCount === 1
        ? "Apri la campagna e completa la lista di controllo: a 80 su 100 sei pronto a mandarla online."
        : "Hai più bozze: porta online per prima quella con il punteggio di prontezza più alto, le altre restano ferme.";

  return (
    // Telefono: il consiglio resta al computer.
    <div className="flex items-start gap-2.5 rounded-lg border border-orange-100 bg-orange-50/50 px-3.5 py-2.5 max-sm:hidden">
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
      <p className="text-sm text-slate-700">{testo}</p>
    </div>
  );
}

/**
 * L'elenco delle campagne: la cosa per cui si apre questa pagina.
 *
 * La tabella aveva undici colonne — struttura, CPL obiettivo, vendite,
 * fatturato, ROAS — e tre filtri sempre accesi anche con due campagne in
 * elenco. Restano le sei informazioni su cui si decide; il resto vive nella
 * scheda della singola campagna. I filtri compaiono solo quando servono
 * davvero.
 */
function CampaignsList({
  campaigns,
  draftsCount,
  isLoading = false,
  onCreate,
  onOpenCampaign,
  onRemoveDraft,
  onToggleStatus,
  togglingId,
}: {
  campaigns: CampaignRow[];
  draftsCount: number;
  isLoading?: boolean;
  onCreate: () => void;
  onOpenCampaign: (campaign: CampaignRow) => void;
  onRemoveDraft: (id: string) => void;
  /** Mette in pausa o riattiva su Meta. Assente = azione non disponibile. */
  onToggleStatus: (campaign: CampaignRow) => void;
  togglingId: string | null;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | CampaignStatus>("all");
  const [platformFilter, setPlatformFilter] = useState<"all" | "meta" | "google">("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmDeleteCampaign = useMemo(
    () => campaigns.find((c) => c.id === confirmDeleteId),
    [campaigns, confirmDeleteId],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<CampaignStatus, number> = {
      draft: 0, review: 0, published: 0, active: 0, paused: 0, error: 0,
    };
    for (const c of campaigns) {
      if (counts[c.status] !== undefined) counts[c.status] += 1;
    }
    return counts;
  }, [campaigns]);

  const availableStatuses = useMemo(
    () =>
      (Object.entries(statusCounts) as [CampaignStatus, number][])
        .filter(([, n]) => n > 0)
        .map(([st]) => st),
    [statusCounts],
  );

  // I filtri appaiono solo quando c'è qualcosa da filtrare: con tre campagne
  // e un solo stato erano tre controlli che non toglievano niente di mezzo.
  const mostraRicerca = campaigns.length > 5;
  const mostraFiltroStato = availableStatuses.length > 1;
  const mostraFiltroPiattaforma =
    campaigns.some((c) => c.platform === "meta") && campaigns.some((c) => c.platform === "google");
  const haFiltri = mostraRicerca || mostraFiltroStato || mostraFiltroPiattaforma;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (platformFilter !== "all" && c.platform !== platformFilter) return false;
      if (!term) return true;
      const haystack = `${c.name} ${objectiveLabel(c.objective)} ${statusLabel(c.status)} ${
        c.source === "local" ? "bozza" : c.platform
      }`.toLowerCase();
      return haystack.includes(term);
    });
  }, [campaigns, search, statusFilter, platformFilter]);

  const isEmpty = campaigns.length === 0;
  const isFilteredEmpty = !isEmpty && filtered.length === 0;

  return (
    <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
      <CardHeader className="pb-3 max-sm:px-0 max-sm:pb-2 max-sm:pt-1">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between max-sm:gap-2">
          <div>
            <CardTitle className="text-lg max-sm:text-sm">{t("Le tue campagne")}</CardTitle>
            <CardDescription className="max-sm:hidden">
              {isEmpty
                ? t("Qui compariranno le campagne che crei.")
                : `${campaigns.length} in elenco${draftsCount > 0 ? `, ${draftsCount} ancora da pubblicare` : ""}. Clicca una riga per aprirla.`}
            </CardDescription>
          </div>
          {haFiltri && (
            <div className="flex flex-col gap-2 sm:flex-row">
              {mostraRicerca && (
                <div className={cn(RICERCA_BARRA, "max-sm:w-full")}>
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="h-8 pl-8 text-xs"
                    placeholder={t("Cerca una campagna")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              )}
              {mostraFiltroStato && (
                <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}>
                  <SelectTrigger className={cn(TENDINA_STATO_BARRA, "max-sm:hidden")}><SelectValue placeholder={t("Stato")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti gli stati ({n})", { n: campaigns.length })}</SelectItem>
                    {availableStatuses.map((status) => (
                      <SelectItem key={status} value={status}>
                        {statusLabel(status)} ({statusCounts[status]})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {mostraFiltroPiattaforma && (
                <Select value={platformFilter} onValueChange={(v) => setPlatformFilter(v as typeof platformFilter)}>
                  <SelectTrigger className="h-8 w-full text-xs sm:w-40 max-sm:hidden"><SelectValue placeholder={t("Canale")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti i canali")}</SelectItem>
                    <SelectItem value="meta">{t("Facebook e Instagram")}</SelectItem>
                    <SelectItem value="google">Google</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="max-sm:p-0">
        {isLoading ? (
          <div className="flex items-center justify-center gap-3 py-10 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("Carico le campagne…")}
          </div>
        ) : isEmpty ? (
          <EmptyCampaigns onCreate={onCreate} />
        ) : isFilteredEmpty ? (
          <div className="rounded-xl border border-dashed bg-slate-50 p-8 text-center">
            <Search className="mx-auto mb-2 h-6 w-6 text-slate-400" />
            <p className="text-sm font-semibold text-slate-700">{t("Nessun risultato")}</p>
            <p className="mt-1 text-xs text-slate-500">{t("Cambia ricerca o filtro.")}</p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-hidden rounded-xl border bg-white lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Campagna")}</TableHead>
                    <TableHead>{t("Stato")}</TableHead>
                    <TableHead className="text-right">{t("Budget al giorno")}</TableHead>
                    <TableHead className="text-right">{t("Speso")}</TableHead>
                    <TableHead className="text-right">{t("Richieste")}</TableHead>
                    <TableHead className="text-right">{t("Costo per richiesta")}</TableHead>
                    <TableHead className="text-right">{t("Azioni")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((campaign) => {
                    const costoRichiesta = campaign.leads > 0 ? campaign.spentCents / campaign.leads : 0;
                    const inCorso = togglingId === campaign.id;
                    const online = campaign.status === "active";
                    const puoAccendere = Boolean(campaign.metaCampaignId) && campaign.platform === "meta";
                    return (
                      <TableRow
                        key={campaign.id}
                        className="cursor-pointer transition-colors hover:bg-slate-50/70"
                        onClick={() => onOpenCampaign(campaign)}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-slate-950">{campaign.name}</p>
                            <Badge variant="outline" className={platformBadgeClass(campaign.platform)}>
                              {platformLabel(campaign.platform)}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500">{objectiveLabel(campaign.objective)}</p>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={statusClass(campaign.status)}>
                            {statusLabel(campaign.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {formatEuro(campaign.budgetCents)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatEuro(campaign.spentCents)}</TableCell>
                        <TableCell className="text-right tabular-nums">{campaign.leads || "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {costoRichiesta ? formatEuro(costoRichiesta) : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                            {puoAccendere && (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      disabled={inCorso}
                                      aria-label={online ? t("Metti in pausa") : t("Manda online")}
                                      onClick={() => onToggleStatus(campaign)}
                                    >
                                      {inCorso ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : online ? (
                                        <Pause className="h-4 w-4" />
                                      ) : (
                                        <Play className="h-4 w-4 text-emerald-600" />
                                      )}
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {online ? t("Metti in pausa su Meta") : t("Manda online su Meta")}
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" aria-label={t("Apri")} onClick={() => onOpenCampaign(campaign)}>
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t("Apri e modifica")}</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                            {campaign.source === "local" && !campaign.metaCampaignId && (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button size="icon" variant="ghost" aria-label={t("Elimina")} onClick={() => setConfirmDeleteId(campaign.id)}>
                                      <Trash2 className="h-4 w-4 text-red-500" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>{t("Elimina la bozza")}</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Telefono: una riga per campagna (canale, budget, richieste), stato e pausa/online a destra. */}
            <div className="elenco-telefono divide-y overflow-hidden rounded-xl border bg-white sm:hidden">
              {filtered.map((campaign) => {
                const inCorso = togglingId === campaign.id;
                const online = campaign.status === "active";
                const puoAccendere = Boolean(campaign.metaCampaignId) && campaign.platform === "meta";
                return (
                  <div key={campaign.id} className="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onOpenCampaign(campaign)}
                      className="tap-compact min-w-0 flex-1 py-0.5 text-left"
                    >
                      <p className="truncate text-[13px] font-semibold leading-tight text-slate-950">{campaign.name}</p>
                      <p className="mt-0.5 truncate text-[11px] leading-tight text-slate-500">
                        {platformLabel(campaign.platform)} · {formatEuro(campaign.budgetCents)}/g · {campaign.leads || 0}{" "}
                        {campaign.leads === 1 ? t("richiesta") : t("richieste")}
                      </p>
                    </button>
                    <Badge variant="outline" className={cn("shrink-0 px-1.5 text-[11px]", statusClass(campaign.status))}>
                      {statusLabel(campaign.status)}
                    </Badge>
                    {puoAccendere && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="tap-compact h-9 w-9 shrink-0"
                        disabled={inCorso}
                        aria-label={online ? t("Metti in pausa") : t("Manda online")}
                        onClick={() => onToggleStatus(campaign)}
                      >
                        {inCorso ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : online ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4 text-emerald-600" />
                        )}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="grid gap-3 lg:hidden max-sm:hidden">
              {filtered.map((campaign) => {
                const costoRichiesta = campaign.leads > 0 ? campaign.spentCents / campaign.leads : 0;
                const inCorso = togglingId === campaign.id;
                const online = campaign.status === "active";
                const puoAccendere = Boolean(campaign.metaCampaignId) && campaign.platform === "meta";
                return (
                  <div key={campaign.id} className="rounded-xl border bg-white p-4">
                    <button type="button" onClick={() => onOpenCampaign(campaign)} className="block w-full text-left">
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-slate-950">{campaign.name}</p>
                            <Badge variant="outline" className={platformBadgeClass(campaign.platform)}>
                              {platformLabel(campaign.platform)}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500">{objectiveLabel(campaign.objective)}</p>
                        </div>
                        <Badge variant="outline" className={statusClass(campaign.status)}>
                          {statusLabel(campaign.status)}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-4 gap-2 text-sm">
                        <MiniStat label={t("Budget/g")} value={formatEuro(campaign.budgetCents)} />
                        <MiniStat label={t("Speso")} value={formatEuro(campaign.spentCents)} />
                        <MiniStat label={t("Richieste")} value={String(campaign.leads || 0)} />
                        <MiniStat label={t("Costo/rich.")} value={costoRichiesta ? formatEuro(costoRichiesta) : "—"} />
                      </div>
                    </button>
                    {puoAccendere && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-3 w-full"
                        disabled={inCorso}
                        onClick={() => onToggleStatus(campaign)}
                      >
                        {inCorso ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : online ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                        {online ? t("Metti in pausa") : t("Manda online")}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>

      <AlertDialog open={!!confirmDeleteId} onOpenChange={(open) => !open && setConfirmDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare questa bozza?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("La bozza «{name}» verrà rimossa definitivamente.", { name: String(confirmDeleteCampaign?.name ?? "") })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDeleteId) onRemoveDraft(confirmDeleteId);
                setConfirmDeleteId(null);
              }}
            >
              {t("Elimina bozza")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function EmptyCampaigns({ onCreate }: { onCreate: () => void }) {
  const t = useT();
  return (
    // Telefono: due righe; la prima campagna si crea dal computer o dal tablet.
    <div className="rounded-2xl border-2 border-dashed bg-gradient-to-br from-white via-slate-50 to-orange-50/50 p-10 text-center max-sm:rounded-xl max-sm:border max-sm:bg-white max-sm:bg-none max-sm:px-3 max-sm:py-4">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-400 to-orange-600 text-white shadow-md max-sm:hidden">
        <Rocket className="h-7 w-7" />
      </div>
      <p className="text-lg font-bold text-slate-950 max-sm:hidden">{t("Crea la tua prima campagna")}</p>
      <p className="hidden text-[13px] font-semibold text-slate-900 max-sm:block">{t("Nessuna campagna")}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 max-sm:hidden">
        {t("Ti guido passo passo: scegli il lavoro che vuoi vendere, io preparo offerta, pubblico, testo e modulo. Niente va online finché non lo dici tu.")}
      </p>
      <p className="mt-0.5 hidden text-[11px] text-slate-500 max-sm:block">{t("si crea da computer o tablet")}</p>
      <div className="mt-5 flex justify-center max-sm:hidden">
        <Button onClick={onCreate} size="lg">
          <Plus className="h-4 w-4" />
          {t("Inizia")}
        </Button>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-2">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="font-semibold text-slate-950">{value}</p>
    </div>
  );
}

function CampaignBuilderTab({
  onSaveDraft,
  onCancel,
  companyName,
  companyId,
  initialState,
  metaPages = [],
  initialPlatform,
  initialGoogleChannel,
  isEditing = false,
}: {
  onSaveDraft: (state: BuilderState) => Promise<void> | void;
  onCancel: () => void;
  companyName?: string;
  companyId?: string;
  initialState?: BuilderState | null;
  metaPages?: (CampaignPage & { asset_name?: string })[];
  /** Se aperto da ProviderChoiceDialog, forza la piattaforma scelta. */
  initialPlatform?: "meta" | "google";
  initialGoogleChannel?: "SEARCH" | "DISPLAY" | "VIDEO" | "PERFORMANCE_MAX";
  isEditing?: boolean;
}) {
  const tr = useT();
  const [step, setStep] = useState(1);
  const [savingDraft, setSavingDraft] = useState(false);
  const saveBusy = useRef(false);
  const save = async () => {
    if (saveBusy.current) return;
    saveBusy.current = true; setSavingDraft(true);
    try { await onSaveDraft(state); } finally { saveBusy.current = false; setSavingDraft(false); }
  };
  const [state, setState] = useState<BuilderState>(() => {
    const base = initialState ?? DEFAULT_BUILDER;
    if (initialPlatform && !initialState) {
      return {
        ...base,
        platform: initialPlatform,
        googleChannel: initialPlatform === "google" ? (initialGoogleChannel ?? "SEARCH") : undefined,
        conversionPlace: initialPlatform === "google" ? "landing_page" : base.conversionPlace,
      };
    }
    return base;
  });
  const totalDailyBudget = getCampaignDailyBudget(state);
  const dailyBudgetCents = totalDailyBudget * 100;
  const overApprovalLimit = totalDailyBudget > 30;
  const readiness = getReadinessScore(state);

  // Validazione per step (atomica) — utile sia per gating della navigation che per next button.
  const stepValidity = useMemo(() => {
    // STEP 1: offerta + nome + obiettivo
    const pageChoice = selectCampaignPage(metaPages, state);
    const pageValid = state.platform !== "meta" || metaPages.length === 0 || !pageChoice.error;
    const v1 = state.name.trim().length >= 3 && state.offer.trim().length >= 12 && !!state.objective && pageValid;

    // STEP 2: pubblico — supporta ENTRAMBI i percorsi (v1 zone string, v2 metaGeoLocations[])
    const hasV2Geo = (state.metaGeoLocations?.filter((g) => !g.excluded).length ?? 0) > 0;
    const hasV1Geo = state.zone.trim().length >= 2;
    const hasGeo = hasV2Geo || hasV1Geo;
    const v2 =
      hasGeo &&
      state.ageMin <= state.ageMax &&
      // Lingua: o legacy `languages` string, o `metaLocaleTags[]` ha almeno 1
      (state.languages.trim().length >= 2 || (state.metaLocaleTags?.length ?? 0) > 0) &&
      state.adSets.length > 0 &&
      state.adSets.every(
        (adSet) =>
          adSet.name.trim().length >= 2 && adSet.dailyBudget >= 5 && (state.advantageAudience || adSet.audience.trim().length >= 3),
      );

    // STEP 3: modulo — supporta ENTRAMBI (v1 requiredFields string + privacyUrl, v2 metaLeadForm)
    const lf = state.metaLeadForm;
    const v2Form = lf && lf.questions.length >= 2 && isValidHttpsUrl(lf.privacyPolicyUrl);
    const v1Form =
      state.requiredFields.trim().length >= 8 &&
      isValidHttpsUrl(state.privacyUrl);
    const v3 = (v2Form || v1Form) && state.followUp.trim().length >= 10;

    // STEP 4: copy — supporta ENTRAMBI (v1 copyVariants, v2 copyTitles/copyDescriptions/copyHooks)
    const hasV2Copy = (state.copyTitles?.length ?? 0) > 0 || (state.copyDescriptions?.length ?? 0) > 0 || (state.copyHooks?.length ?? 0) > 0;
    const v2CopyOk = hasV2Copy && (
      (state.copyTitles ?? []).every((t) => !t || t.trim().length >= 5) &&
      (state.copyDescriptions ?? []).every((d) => !d || d.trim().length >= 20) &&
      (state.copyHooks ?? []).every((h) => !h || h.trim().length >= 10)
    );
    const v1CopyOk = state.copyVariants.length > 0 && state.copyVariants.every((copy) => copy.trim().length >= 20);
    const v4 =
      (v2CopyOk || v1CopyOk) &&
      state.imagePrompt.trim().length >= 20 &&
      state.creatives.length > 0 &&
      state.creatives.every((creative) => creative.prompt.trim().length >= 20);

    const v5 = readiness.score >= 60;
    return { 1: v1, 2: v2, 3: v3, 4: v4, 5: v5 } as Record<number, boolean>;
  }, [state, readiness.score, metaPages]);

  /** Quale step è raggiungibile via click sull'indicator: tutti i precedenti devono essere ok. */
  const canJumpTo = (target: number) => {
    if (target <= step) return true;
    for (let s = 1; s < target; s += 1) {
      if (!stepValidity[s]) return false;
    }
    return true;
  };

  const isStepValid = stepValidity[step] === true || step === 5;

  const update = <K extends keyof BuilderState>(key: K, value: BuilderState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const updateAdSet = <K extends keyof CampaignAdSet>(id: string, key: K, value: CampaignAdSet[K]) => {
    setState((prev) => ({
      ...prev,
      adSets: prev.adSets.map((adSet) => (adSet.id === id ? { ...adSet, [key]: value } : adSet)),
    }));
  };

  const addAdSet = () => {
    setState((prev) => ({
      ...prev,
      adSets: [
        ...prev.adSets,
        {
          id: `adset-${Date.now()}`,
          name: `Pubblico test ${prev.adSets.length + 1}`,
          angle: "Nuovo angolo da validare",
          audienceStrategy: prev.adSets.length >= 2 ? "lookalike" : "manual",
          zone: prev.zone,
          radiusKm: prev.radiusKm,
          dailyBudget: 8,
          minDailyBudget: 6,
          maxDailyBudget: 14,
          audience: prev.interests,
          excludedAudiences: "Clienti già chiusi, lead duplicati, pubblico non lavorabile",
          ageRange: `${prev.ageMin}-${prev.ageMax}`,
          gender: prev.gender,
          languages: prev.languages,
          optimizationEvent: "qualified_lead",
          placementStrategy: "Feed, Story e Reels con creatività coerenti",
        },
      ],
    }));
  };

  const removeAdSet = (id: string) => {
    setState((prev) => ({ ...prev, adSets: prev.adSets.filter((adSet) => adSet.id !== id) }));
  };

  const updateCreative = <K extends keyof CampaignCreative>(id: string, key: K, value: CampaignCreative[K]) => {
    setState((prev) => ({
      ...prev,
      creatives: prev.creatives.map((creative) => (creative.id === id ? { ...creative, [key]: value } : creative)),
    }));
  };

  const addCreative = (format: CreativeFormat, angle?: CreativeAngle) => {
    const labels: Record<CreativeFormat, string> = {
      image: "Nuova immagine",
      video: "Nuovo video",
      carousel: "Nuovo carosello",
      story: "Nuova story/reel",
    };
    setState((prev) => ({
      ...prev,
      creatives: [
        ...prev.creatives,
        angle
          ? { ...buildCreativeFromAngle(angle, prev.copyBrief || prev.offer, prev.imagePrompt), id: `creative-${angle}-${Date.now()}` }
          : {
              id: `creative-${format}-${Date.now()}`,
              format,
              title: labels[format],
              hook: "Hook da testare",
              goal: "Capire se questo formato porta lead piu qualificati.",
              prompt: format === "carousel"
                ? `Carosello per ${prev.copyBrief}: problema, errore comune, soluzione, prova, CTA.`
                : `${labels[format]} per ${prev.copyBrief}: mostra problema, risultato e invito a richiedere preventivo.`,
            },
      ],
    }));
  };

  const removeCreative = (id: string) => {
    setState((prev) => ({ ...prev, creatives: prev.creatives.filter((creative) => creative.id !== id) }));
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Rocket className="h-5 w-5 text-orange-600" />
                {tr("Nuova campagna guidata")}
              </CardTitle>
              <CardDescription>
                {tr("Semplice per l'imprenditore, solida per Meta: offerta, pubblico, modulo lead, creatività e controllo prima del lancio.")}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={onCancel}>
              {tr("Chiudi")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <ReadinessBanner readiness={readiness} />

          <div className="mb-6 grid gap-2 sm:grid-cols-5">
            {["Offerta", "Pubblico", "Modulo", "Creatività", "Revisione"].map((label, index) => {
              const current = index + 1;
              const active = current === step;
              const done = current < step && stepValidity[current];
              const reachable = canJumpTo(current);
              return (
                <button
                  key={label}
                  type="button"
                  disabled={!reachable}
                  onClick={() => reachable && setStep(current)}
                  title={!reachable ? tr("Completa prima gli step precedenti") : undefined}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border p-3 text-left transition",
                    active
                      ? "border-orange-300 bg-orange-50"
                      : done
                      ? "border-emerald-200 bg-emerald-50"
                      : reachable
                      ? "border-slate-200 bg-white hover:border-slate-300"
                      : "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold",
                      active
                        ? "segno-marchio bg-orange-500 text-white"
                        : done
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-500",
                    )}
                  >
                    {done ? <Check className="h-4 w-4" /> : current}
                  </span>
                  <span className="text-sm font-semibold">{label}</span>
                </button>
              );
            })}
          </div>

          {step === 1 && state.platform === "meta" && (
            <div className="mb-5"><CampaignPageField pages={metaPages}
              value={selectCampaignPage(metaPages, state).page?.asset_id ?? state.pageMetaId ?? state.pageId}
              onChange={(pageMetaId) => setState((previous) => ({ ...previous, pageMetaId, pageId: undefined }))} /></div>
          )}
          {step === 1 && (
            <div className="space-y-5">
              {/* PLATFORM RECAP — la scelta è già stata fatta nel ProviderChoiceDialog */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex items-center gap-2 text-sm">
                  <Badge
                    variant="outline"
                    className={cn(
                      "border-2 px-2.5 py-1",
                      state.platform === "meta"
                        ? "border-blue-300 bg-blue-50 text-blue-800"
                        : "border-amber-300 bg-amber-50 text-amber-800",
                    )}
                  >
                    {state.platform === "meta" ? (
                      <>{tr("📘 Meta Ads (Facebook + Instagram)")}</>
                    ) : (
                      <>
                        {tr("🟧 Google Ads")}
                        {state.googleChannel && state.googleChannel !== "SEARCH" && (
                          <> · {state.googleChannel}</>
                        )}
                      </>
                    )}
                  </Badge>
                  <span className="text-xs text-slate-500">{tr("Piattaforma scelta")}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onCancel()}
                  className="text-xs text-slate-600"
                >
                  {tr("Cambia piattaforma →")}
                </Button>
              </div>
              {/* OFFERTA AI — sostituisce il vecchio TemplateSelector statico.
                  L'AI legge il profilo aziendale (companies) e propone 3 offerte
                  candidate costruite sui 7 parametri di un'offerta vincente. */}
              <OfferBuilderPanel
                companyId={companyId}
                segmentHint={state.templateId}
                currentOffer={state.offer}
                onChooseOffer={(ad) => {
                  setState((prev) => {
                    const next: BuilderState = {
                      ...prev,
                      // L'annuncio scelto popola lo state
                      offer: ad.primary_text,
                      cta: ad.cta as BuilderState["cta"],
                      copyBrief: ad.primary_text,
                      imagePrompt: ad.image_prompt || prev.imagePrompt,
                    };
                    // Hook → copyHooks[0]
                    if (ad.hook) {
                      next.copyHooks = [ad.hook, ...(prev.copyHooks ?? []).filter((h) => h !== ad.hook)].slice(0, 5);
                    }
                    // Title → copyTitles[0]
                    if (ad.title) {
                      next.copyTitles = [ad.title, ...(prev.copyTitles ?? []).filter((t) => t !== ad.title)].slice(0, 5);
                    }
                    // Primary text → copyDescriptions[0]
                    if (ad.primary_text) {
                      next.copyDescriptions = [ad.primary_text, ...(prev.copyDescriptions ?? []).filter((d) => d !== ad.primary_text)].slice(0, 5);
                    }
                    // Ricostruisci ad sets coerenti
                    next.adSets = buildDefaultAdSets(next);
                    return next;
                  });
                  toast.success(tr("Annuncio {framework} applicato", { framework: String(ad.framework ?? "") }), {
                    description: tr("Hook, titolo e descrizione sono già in 'Creatività' (step 4). Continua per pubblico."),
                  });
                }}
              />
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={tr("Nome campagna")}>
                  <Input aria-label={tr("Nome campagna")} value={state.name} onChange={(event) => update("name", event.target.value)} placeholder={tr("Es. Serramenti - Lead Milano")} />
                </Field>
                <Field label={tr("Cosa vuoi ottenere?")}>
                  <Select value={state.objective} onValueChange={(value) => update("objective", value)}>
                    <SelectTrigger aria-label={tr("Cosa vuoi ottenere?")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="OUTCOME_LEADS">{tr("Richieste preventivo")}</SelectItem>
                      <SelectItem value="OUTCOME_TRAFFIC">{tr("Visite al sito")}</SelectItem>
                      <SelectItem value="OUTCOME_AWARENESS">{tr("Farti conoscere")}</SelectItem>
                      <SelectItem value="OUTCOME_ENGAGEMENT">{tr("Messaggi e interazioni")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field label={tr("Offerta / motivo per lasciare il contatto")}>
                <Textarea aria-label={tr("Offerta / motivo per lasciare il contatto")}
                  value={state.offer}
                  onChange={(event) => update("offer", event.target.value)}
                  className="min-h-20"
                  placeholder={tr("Es. sopralluogo gratuito, preventivo entro 48h, guida detrazioni, consulenza tecnica...")}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={tr("Come vuoi ricevere i contatti?")}>
                  <Select value={state.conversionPlace} onValueChange={(value: BuilderState["conversionPlace"]) => update("conversionPlace", value)}>
                    <SelectTrigger aria-label={tr("Come vuoi ricevere i contatti?")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {getConversionPlaceOptions(state.platform).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {/*
                    Detto qui, dove si sceglie: con il modulo dentro Facebook
                    la conversione la registra Meta e il Pixel non serve. Se
                    mandi la gente sul tuo sito la conversione avviene fuori,
                    e senza Pixel non torna indietro a nessuno.
                  */}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {state.conversionPlace === "instant_form"
                      ? tr("Il contatto si compila dentro Facebook: non serve il Pixel.")
                      : tr("La gente esce da Facebook: serve il Pixel sul sito, altrimenti non sai chi ha chiesto il preventivo.")}
                  </p>
                </Field>
                <Field label={tr("Indirizzo del sito (URL)")}>
                  <Input aria-label={tr("Indirizzo del sito (URL)")}
                    value={state.landingUrl}
                    onChange={(event) => update("landingUrl", event.target.value)}
                    placeholder="https://..."
                    disabled={state.conversionPlace === "instant_form"}
                  />
                  {state.conversionPlace === "instant_form" && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {tr("Non serve: il modulo è dentro Facebook.")}
                    </p>
                  )}
                </Field>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={tr("Come gestire il budget")}>
                  <Select value={state.budgetMode} onValueChange={(value: BuilderState["budgetMode"]) => update("budgetMode", value)}>
                    <SelectTrigger aria-label={tr("Come gestire il budget")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="adset">{tr("Budget per pubblico (consigliato)")}</SelectItem>
                      <SelectItem value="campaign">{tr("Budget unico campagna")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={tr("Budget giornaliero")}>
                  <div className="flex items-center gap-3">
                    <Input aria-label={tr("Budget giornaliero")}
                      type="number"
                      min={5}
                      max={500}
                      value={state.dailyBudget}
                      onChange={(event) => {
                        const dailyBudget = Number(event.target.value || 0);
                        setState((prev) => {
                          const next = { ...prev, dailyBudget };
                          return { ...next, adSets: buildDefaultAdSets(next) };
                        });
                      }}
                    />
                    <span className="whitespace-nowrap text-sm text-slate-500">{tr("euro/giorno")}</span>
                  </div>
                </Field>
              </div>
              {overApprovalLimit && (
                <Alert className="border-amber-200 bg-amber-50">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  <AlertTitle>{tr("Serve approvazione titolare")}</AlertTitle>
                  <AlertDescription>
                    {tr("Sopra 30 euro/giorno la campagna rimane in bozza/PAUSED finché il titolare non conferma il lancio.")}
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {step === 2 && state.platform === "meta" && (
            <div className="space-y-5">
              <div className="grid gap-3 md:grid-cols-3">
                <GuidanceCard title={tr("Locale prima")} body={tr("Per edilizia e serramenti parti da città/provincia e raggio realistico, poi allarghi solo se i lead diventano opportunità.")} />
                <GuidanceCard title={tr("Non stringere troppo")} body={tr("Interessi utili sì, ma troppi vincoli riducono il bacino e impediscono all'algoritmo di imparare.")} />
                <GuidanceCard title={tr("Usa dati reali")} body={tr("Clienti già chiusi, lead buoni e visitatori sito alimentano retargeting e lookalike.")} />
              </div>
              {/* === META TARGETING PANEL — multi-luogo, interests reali, placements === */}
              <MetaTargetingPanel
                companyId={companyId}
                value={{
                  geoLocations: state.metaGeoLocations ?? [],
                  interestTags: state.metaInterestTags ?? [],
                  excludedInterestTags: state.metaExcludedInterestTags ?? [],
                  localeTags: state.metaLocaleTags ?? [],
                  placements: state.metaPlacements ?? { automatic: true },
                  ageMin: state.ageMin,
                  ageMax: state.ageMax,
                  gender: state.gender,
                  advantageAudience: state.advantageAudience,
                }}
                onChange={(next) => {
                  setState((prev) => {
                    const merged: BuilderState = {
                      ...prev,
                      ...(next.ageMin !== undefined ? { ageMin: next.ageMin } : {}),
                      ...(next.ageMax !== undefined ? { ageMax: next.ageMax } : {}),
                      ...(next.gender !== undefined ? { gender: next.gender } : {}),
                      ...(next.advantageAudience !== undefined ? { advantageAudience: next.advantageAudience } : {}),
                      ...(next.geoLocations !== undefined ? { metaGeoLocations: next.geoLocations } : {}),
                      ...(next.interestTags !== undefined ? { metaInterestTags: next.interestTags } : {}),
                      ...(next.excludedInterestTags !== undefined ? { metaExcludedInterestTags: next.excludedInterestTags } : {}),
                      ...(next.localeTags !== undefined ? { metaLocaleTags: next.localeTags } : {}),
                      ...(next.placements !== undefined ? { metaPlacements: next.placements } : {}),
                    };
                    // Sync legacy fields (zone, interests, languages) per backward-compat
                    // con codice che legge ancora la stringa.
                    if (next.geoLocations !== undefined) {
                      const firstIncluded = next.geoLocations.find((g) => !g.excluded);
                      merged.zone = firstIncluded?.name ?? "";
                      if (firstIncluded?.radius_km) merged.radiusKm = firstIncluded.radius_km;
                    }
                    if (next.interestTags !== undefined) {
                      merged.interests = next.interestTags.map((t) => t.name).join(", ");
                    }
                    if (next.localeTags !== undefined && next.localeTags.length > 0) {
                      merged.languages = next.localeTags.map((l) => l.name).join(", ");
                    }
                    // Ricostruisci ad-set di default coerenti
                    merged.adSets = buildDefaultAdSets(merged);
                    return merged;
                  });
                }}
              />

              <AudienceControlsPanel state={state} setState={setState} />
              <AdSetPlanner
                adSets={state.adSets}
                totalBudget={totalDailyBudget}
                onAdd={addAdSet}
                onRemove={removeAdSet}
                onUpdate={updateAdSet}
              />
            </div>
          )}

          {step === 2 && state.platform === "google" && (
            <div className="space-y-5">
              <Alert className="border-amber-200 bg-amber-50">
                <Info className="h-4 w-4 text-amber-700" />
                <AlertTitle>{tr("Targeting Google Ads")}</AlertTitle>
                <AlertDescription className="text-xs">
                  {tr("Google lavora su intenti di ricerca, asset e segnali. Search usa keyword e negative keyword; Performance Max usa asset group, audience signal e conversioni CRM.")}
                </AlertDescription>
              </Alert>
              <div className="grid gap-3 md:grid-cols-3">
                <GuidanceCard title={tr("Intento prima del volume")} body={tr("Parti da ricerche con bisogno esplicito: preventivo, costo, vicino a me, sostituzione, ristrutturazione.")} />
                <GuidanceCard title={tr("Esclusioni forti")} body={tr("Blocca ricerche da fai-da-te, lavoro, gratis, tutorial, materiale usato e zone non servite.")} />
                <GuidanceCard title={tr("Offline conversion")} body={tr("Lead, appuntamento e vendita vanno rimandati a Google Ads per far imparare Smart Bidding sul valore reale.")} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={tr("Zona principale")}>
                  <Input aria-label={tr("Zona principale")} value={state.zone} onChange={(e) => setState((p) => ({ ...p, zone: e.target.value }))} placeholder={tr("Es. Milano, Monza, Brianza")} />
                </Field>
                <Field label={tr("Lingue")}>
                  <Input aria-label={tr("Lingue")} value={state.languages} onChange={(e) => setState((p) => ({ ...p, languages: e.target.value }))} placeholder={tr("Italiano")} />
                </Field>
              </div>
              <Field label={tr("Keyword (separate da virgola)")}>
                <Textarea aria-label={tr("Keyword (separate da virgola)")}
                  value={state.interests}
                  onChange={(e) => setState((p) => ({ ...p, interests: e.target.value }))}
                  className="min-h-24"
                  placeholder={tr("Es. \"ristrutturazione bagno Milano\", \"preventivo infissi Brianza\", \"sostituzione finestre\"")}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={tr("Keyword negative / ricerche da escludere")}>
                  <Textarea aria-label={tr("Keyword negative / ricerche da escludere")}
                    value={state.customAudienceSource}
                    onChange={(e) => setState((p) => ({ ...p, customAudienceSource: e.target.value }))}
                    className="min-h-20"
                    placeholder={tr("gratis, fai da te, lavoro, tutorial, materiale usato, ikea...")}
                  />
                </Field>
                <Field label={tr("Segnali audience / PMax")}>
                  <Textarea aria-label={tr("Segnali audience / PMax")}
                    value={state.lookalikeSource}
                    onChange={(e) => setState((p) => ({ ...p, lookalikeSource: e.target.value }))}
                    className="min-h-20"
                    placeholder={tr("Clienti migliori, liste CRM, visitatori sito, categorie interessate, brand competitor...")}
                  />
                </Field>
              </div>
            </div>
          )}

          {/* LEGACY UI nascosta — vecchio step 2 lasciato come fallback (non usato per nuove campagne).
              Mantenuto nel source per riferimento storico ma reso effettivamente
              dead code via `LEGACY_LOGIC_ENABLED` (constant false alla compile). */}
          { }
          {(false as boolean) && step === 2 && (
            <div className="space-y-5">
              <div className="grid gap-3 md:grid-cols-3">
                <GuidanceCard title={tr("Locale prima")} body={tr("Per edilizia e serramenti parti da città/provincia e raggio realistico, poi allarghi solo se i lead diventano opportunità.")} />
                <GuidanceCard title={tr("Non stringere troppo")} body={tr("Interessi utili sì, ma troppi vincoli riducono il bacino e impediscono all'algoritmo di imparare.")} />
                <GuidanceCard title={tr("Usa dati reali")} body={tr("Clienti già chiusi, lead buoni e visitatori sito alimentano retargeting e lookalike.")} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={tr("Zona principale")}>
                  <Input aria-label={tr("Zona principale")}
                    value={state.zone}
                    onChange={(event) => {
                      const zone = event.target.value;
                      setState((prev) => ({
                        ...prev,
                        zone,
                        adSets: prev.adSets.map((adSet) => ({ ...adSet, zone })),
                      }));
                    }}
                  />
                </Field>
                <Field label={tr("Raggio km")}>
                  <Input aria-label={tr("Raggio km")}
                    type="number"
                    min={1}
                    max={80}
                    value={state.radiusKm}
                    onChange={(event) => {
                      const radiusKm = Number(event.target.value || 0);
                      setState((prev) => ({
                        ...prev,
                        radiusKm,
                        adSets: prev.adSets.map((adSet) => ({ ...adSet, radiusKm })),
                      }));
                    }}
                  />
                </Field>
              </div>
              <div className="grid gap-4 md:grid-cols-4">
                <Field label={tr("Eta minima")}>
                  <Input aria-label={tr("Eta minima")}
                    type="number"
                    min={18}
                    max={65}
                    value={state.ageMin}
                    onChange={(event) => {
                      const ageMin = Number(event.target.value || 0);
                      setState((prev) => ({
                        ...prev,
                        ageMin,
                        adSets: prev.adSets.map((adSet) => ({ ...adSet, ageRange: `${ageMin}-${prev.ageMax}` })),
                      }));
                    }}
                  />
                </Field>
                <Field label={tr("Eta massima")}>
                  <Input aria-label={tr("Eta massima")}
                    type="number"
                    min={18}
                    max={65}
                    value={state.ageMax}
                    onChange={(event) => {
                      const ageMax = Number(event.target.value || 0);
                      setState((prev) => ({
                        ...prev,
                        ageMax,
                        adSets: prev.adSets.map((adSet) => ({ ...adSet, ageRange: `${prev.ageMin}-${ageMax}` })),
                      }));
                    }}
                  />
                </Field>
                <Field label={tr("Genere")}>
                  <Select
                    value={state.gender}
                    onValueChange={(value: GenderTarget) => {
                      setState((prev) => ({
                        ...prev,
                        gender: value,
                        adSets: prev.adSets.map((adSet) => ({ ...adSet, gender: value })),
                      }));
                    }}
                  >
                    <SelectTrigger aria-label={tr("Genere")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tr("Tutti")}</SelectItem>
                      <SelectItem value="men">{tr("Uomini")}</SelectItem>
                      <SelectItem value="women">{tr("Donne")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={tr("Lingua")}>
                  <Input aria-label={tr("Lingua")}
                    value={state.languages}
                    onChange={(event) => {
                      const languages = event.target.value;
                      setState((prev) => ({
                        ...prev,
                        languages,
                        adSets: prev.adSets.map((adSet) => ({ ...adSet, languages })),
                      }));
                    }}
                    placeholder={tr("Italiano")}
                  />
                </Field>
              </div>
              <AudienceControlsPanel state={state} setState={setState} />
              <Field label={tr("Interessi e segnali")}>
                <Textarea aria-label={tr("Interessi e segnali")}
                  value={state.interests}
                  onChange={(event) => {
                    const interests = event.target.value;
                    setState((prev) => ({
                      ...prev,
                      interests,
                      adSets: prev.adSets.map((adSet, index) => (index === 0 ? { ...adSet, audience: interests } : adSet)),
                    }));
                  }}
                  className="min-h-24"
                />
              </Field>
              <AdSetPlanner
                adSets={state.adSets}
                totalBudget={totalDailyBudget}
                onAdd={addAdSet}
                onRemove={removeAdSet}
                onUpdate={updateAdSet}
              />
              <button
                type="button"
                onClick={() => update("advantageAudience", !state.advantageAudience)}
                className={cn("flex w-full items-center justify-between rounded-xl border p-4 text-left", state.advantageAudience ? "border-blue-200 bg-blue-50" : "border-slate-200 bg-white")}
              >
                <div>
                  <p className="font-semibold text-slate-950">{tr("Advantage+ audience")}</p>
                  <p className="text-sm text-slate-600">{tr("Consenti a Meta di espandere il pubblico quando trova utenti simili.")}</p>
                </div>
                <Badge variant="outline" className={state.advantageAudience ? "border-blue-200 bg-white text-blue-700" : "border-slate-200 text-slate-500"}>
                  {state.advantageAudience ? tr("Attivo") : tr("Disattivo")}
                </Badge>
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <Alert className="border-emerald-200 bg-emerald-50">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <AlertTitle>{tr("Modulo di contatto — come Meta Lead Ads")}</AlertTitle>
                <AlertDescription>
                  {tr("Configura il form esattamente come appare a chi clicca l'annuncio: tipologia, campi pre-compilati Meta, domande qualificanti, privacy e schermata \"grazie\".")}
                </AlertDescription>
              </Alert>

              <MetaLeadFormBuilder
                value={state.metaLeadForm ?? buildInitialLeadForm(state)}
                onChange={(next) => {
                  setState((prev) => ({
                    ...prev,
                    metaLeadForm: next,
                    // Sync legacy fields per backward-compat con codice ad/serializer
                    formIntent: next.formType === "MORE_VOLUME" ? "volume" : "higher_intent",
                    privacyUrl: next.privacyPolicyUrl,
                    requiredFields: next.questions
                      .map((q) => q.kind === "prefilled" ? q.key.toLowerCase() : (q as { label: string }).label)
                      .join(", "),
                    qualityQuestion: next.questions.find((q) => q.kind === "custom")?.label
                      ? (next.questions.find((q) => q.kind === "custom") as { label: string }).label
                      : prev.qualityQuestion,
                  }));
                }}
                defaultOffer={state.offer}
                defaultCompanyName={companyName}
              />

              <div className="rounded-2xl border bg-white p-4">
                <h3 className="text-sm font-semibold text-slate-950">{tr("Follow-up automatico")}</h3>
                <p className="mb-2 text-xs text-slate-500">
                  {tr("Cosa succede sul tuo CRM appena arriva un lead da questo modulo.")}
                </p>
                <Textarea
                  value={state.followUp}
                  onChange={(event) => update("followUp", event.target.value)}
                  className="min-h-20"
                  placeholder={tr("Es. Crea lead CRM, assegna al commerciale, invia WhatsApp entro 5 minuti.")}
                />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              {/* Brief — usato come input per AI */}
              <Field label={tr("Brief per il copy AI (cosa vuoi comunicare)")}>
                <Textarea aria-label={tr("Brief per il copy AI (cosa vuoi comunicare)")}
                  value={state.copyBrief}
                  onChange={(event) => update("copyBrief", event.target.value)}
                  className="min-h-20"
                  placeholder={tr("Es. Sopralluogo gratuito, posa certificata, detrazioni fiscali incluse.")}
                />
              </Field>

              {/* === 3-BLOCK COPY EDITOR (titoli + descrizioni + hook) === */}
              <CampaignCopyEditor
                companyId={companyId}
                brief={state.copyBrief || state.offer}
                segment={state.templateId}
                zone={state.zone}
                offer={state.offer}
                value={{
                  titles: state.copyTitles ?? [],
                  descriptions: state.copyDescriptions ?? state.copyVariants ?? [],
                  hooks: state.copyHooks ?? [],
                }}
                onChange={(next) => {
                  setState((prev) => ({
                    ...prev,
                    copyTitles: next.titles,
                    copyDescriptions: next.descriptions,
                    copyHooks: next.hooks,
                    // Sync legacy copyVariants per backward-compat con codice ad
                    copyVariants: next.legacyCopyVariants ?? next.descriptions,
                  }));
                }}
              />

              {/* === ASSET MEDIA — collega creatività dalla libreria === */}
              <div className="rounded-2xl border bg-white p-4">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-950">{tr("🎨 Asset visivi")}</h4>
                    <p className="text-[11px] text-slate-500">
                      {tr("Carica o genera immagini/video nella scheda")} <strong>{tr("Creatività")}</strong>{tr(". Verranno usati come asset per gli annunci.")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      // Naviga al tab Creatività mantenendo bozza state in sessionStorage
                      try {
                        sessionStorage.setItem("ads_wizard_resume", "1");
                      } catch { /* ignore */ }
                      window.open("/azienda/marketing/pubblicita?tab=creativita", "_blank");
                    }}
                  >
                    {tr("Apri Creatività ↗")}
                  </Button>
                </div>
                <Field label={tr("Prompt immagine/video (per generazione AI nello studio)")}>
                  <Textarea aria-label={tr("Prompt immagine/video (per generazione AI nello studio)")}
                    value={state.imagePrompt}
                    onChange={(event) => update("imagePrompt", event.target.value)}
                    className="min-h-20"
                    placeholder={tr("Es. Foto realistica di infissi moderni in casa luminosa italiana, prima/dopo elegante.")}
                  />
                </Field>
              </div>

              <CreativeMixPlanner
                creatives={state.creatives}
                onAdd={addCreative}
                onRemove={removeCreative}
                onUpdate={updateCreative}
              />
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <Alert className="border-blue-200 bg-blue-50">
                <Info className="h-4 w-4 text-blue-700" />
                <AlertTitle>{tr("Controllo prima del lancio")}</AlertTitle>
                <AlertDescription>
                  {tr("Salviamo una bozza locale pronta per review. In produzione gli oggetti Meta nasceranno in PAUSED e andranno attivati solo dopo i test.")}
                </AlertDescription>
              </Alert>
              <PerformanceRulesPanel state={state} setState={setState} />
              <div className="rounded-xl border bg-white p-4">
                <CampaignTree state={state} />
              </div>
              <LaunchChecklist readiness={readiness} />
              <div className="grid gap-3 md:grid-cols-3">
                <MiniStat label={tr("Budget/giorno")} value={formatEuro(dailyBudgetCents)} />
                <MiniStat label={tr("Gruppi pubblico")} value={String(state.adSets.length)} />
                <MiniStat label={tr("Creatività")} value={`${state.creatives.length} formati`} />
              </div>
            </div>
          )}

          {step === 1 && (
            <OfferStrategyCheck
              state={state}
              onChange={(offerStrategy) => update("offerStrategy", offerStrategy)}
            />
          )}

          <div className="mt-6 flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center">
            <Button variant="outline" disabled={step === 1} onClick={() => setStep((prev) => Math.max(1, prev - 1))}>
              {tr("Indietro")}
            </Button>
            <div className="flex-1" />
            {step < 5 ? (
              <Button disabled={!isStepValid} onClick={() => setStep((prev) => Math.min(5, prev + 1))}>
                {tr("Continua")}
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={() => void save()} disabled={savingDraft || readiness.score < 40}>
                {savingDraft ? tr("Salvataggio…") : isEditing ? tr("Salva modifiche") : tr("Salva bozza")}
                <Check className="h-4 w-4" />
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="h-fit xl:sticky xl:top-5">
        <CardHeader>
          <CardTitle className="text-lg">{tr("Anteprima esperienza cliente")}</CardTitle>
          <CardDescription>{tr("Annuncio e modulo lead visti con gli occhi di chi deve chiedere un preventivo.")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border bg-slate-50 p-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-950">{tr("Prontezza lancio")}</p>
              <Badge variant="outline" className={readiness.score >= 80 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}>
                {readiness.score}/100
              </Badge>
            </div>
            <Progress value={readiness.score} className="h-2 bg-white" indicatorClassName={readiness.score >= 80 ? "bg-emerald-600" : "bg-orange-500"} />
            <p className="mt-2 text-xs text-slate-500">{tr("{passed}/{total} controlli superati prima della pubblicazione.", { passed: String(readiness.passed ?? ""), total: String(readiness.total ?? "") })}</p>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b p-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                {(companyName ?? "Azienda").trim().charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{companyName ?? tr("La tua azienda")}</p>
                <p className="text-xs text-slate-500">{tr("Sponsorizzato")}</p>
              </div>
            </div>
            <div className="p-3">
              {/* Preview: prefer copyHooks[0] (stop-scroll) + copyDescriptions[0] (corpo) */}
              {state.copyHooks?.[0] && (
                <p className="mb-1 text-sm font-bold leading-tight text-slate-950">
                  {state.copyHooks[0]}
                </p>
              )}
              <p className="text-sm leading-relaxed text-slate-900">
                {state.copyDescriptions?.[0] ?? state.copyVariants[0] ?? state.offer}
              </p>
            </div>
            <div className="flex aspect-[4/3] items-center justify-center bg-gradient-to-br from-slate-800 to-orange-500 text-white">
              <div className="text-center">
                <ImageIcon className="mx-auto mb-2 h-8 w-8" />
                <p className="text-sm font-semibold">{tr("Creatività AI")}</p>
                <p className="mx-auto mt-1 max-w-[240px] text-xs text-white/75">{state.imagePrompt}</p>
              </div>
            </div>
            <div className="flex items-center justify-between border-t p-3">
              <div className="min-w-0">
                {/* Headline = primo titolo se presente, altrimenti nome campagna */}
                <p className="truncate text-sm font-semibold">{state.copyTitles?.[0] ?? state.name}</p>
                <p className="text-xs text-slate-500">{objectiveLabel(state.objective)}</p>
              </div>
              <Button size="sm" variant="secondary">
                {state.cta === "GET_QUOTE" ? tr("Preventivo") : state.cta === "WHATSAPP_MESSAGE" ? "WhatsApp" : tr("Scopri")}
              </Button>
            </div>
          </div>
          <CampaignStructurePreview state={state} />
          <LeadFormPreview state={state} />
        </CardContent>
      </Card>
    </div>
  );
}

function OfferStrategyCheck({
  state,
  onChange,
}: {
  state: BuilderState;
  onChange: (offerStrategy: OfferStrategyState) => void;
}) {
  const t = useT();
  const strategy = state.offerStrategy ?? {};
  const averageTicket = Number(strategy.averageTicketEur ?? 0);
  const averageMargin = Number(strategy.averageMarginPct ?? 0);
  const maxCpl = Number(strategy.maxSustainableCplEur ?? 0);
  const grossMarginEur = averageTicket > 0 && averageMargin > 0 ? (averageTicket * averageMargin) / 100 : 0;
  const breakEvenLeadToSalePct = grossMarginEur > 0 && maxCpl > 0 ? (maxCpl / grossMarginEur) * 100 : 0;
  const checks = [
    averageTicket > 0,
    averageMargin > 0,
    maxCpl > 0,
    (strategy.serviceArea ?? state.zone).trim().length >= 3,
    (strategy.commercialCapacity ?? "").trim().length >= 8,
    (strategy.idealCustomer ?? "").trim().length >= 8,
    (strategy.urgency ?? "").trim().length >= 5,
    (strategy.seasonality ?? "").trim().length >= 5,
  ];
  const readyCount = checks.filter(Boolean).length;
  const score = Math.round((readyCount / checks.length) * 100);

  const setStrategy = <K extends keyof OfferStrategyState>(key: K, value: OfferStrategyState[K]) => {
    onChange({ ...strategy, [key]: value });
  };

  return (
    <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-950">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            {t("Strategia offerta")}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {t("Check economico non vincolante: aiuta a capire se la campagna puo reggere CPL, appuntamenti e vendita.")}
          </p>
        </div>
        <Badge
          variant="outline"
          className={score >= 75 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}
        >{t("{readyCount}/{n} segnali", { readyCount: String(readyCount ?? ""), n: checks.length })}</Badge>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Field label={t("Ticket medio vendita")}>
          <Input aria-label={t("Ticket medio vendita")}
            type="number"
            min={0}
            value={strategy.averageTicketEur ?? ""}
            onChange={(event) => setStrategy("averageTicketEur", Math.max(0, Number(event.target.value || 0)))}
            placeholder="3500"
          />
        </Field>
        <Field label={t("Margine medio %")}>
          <Input aria-label={t("Margine medio %")}
            type="number"
            min={0}
            max={100}
            value={strategy.averageMarginPct ?? ""}
            onChange={(event) => setStrategy("averageMarginPct", Math.max(0, Number(event.target.value || 0)))}
            placeholder="30"
          />
        </Field>
        <Field label={t("CPL massimo sostenibile")}>
          <Input aria-label={t("CPL massimo sostenibile")}
            type="number"
            min={0}
            value={strategy.maxSustainableCplEur ?? ""}
            onChange={(event) => setStrategy("maxSustainableCplEur", Math.max(0, Number(event.target.value || 0)))}
            placeholder={String(state.targetCpl || 25)}
          />
        </Field>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field label={t("Zona servibile")}>
          <Input aria-label={t("Zona servibile")}
            value={strategy.serviceArea ?? state.zone}
            onChange={(event) => setStrategy("serviceArea", event.target.value)}
            placeholder={t("Comuni/province dove puoi lavorare davvero")}
          />
        </Field>
        <Field label={t("Capacita commerciale")}>
          <Input aria-label={t("Capacita commerciale")}
            value={strategy.commercialCapacity ?? ""}
            onChange={(event) => setStrategy("commercialCapacity", event.target.value)}
            placeholder={t("Lead/settimana e tempo massimo di risposta")}
          />
        </Field>
        <Field label={t("Cliente ideale")}>
          <Textarea aria-label={t("Cliente ideale")}
            value={strategy.idealCustomer ?? ""}
            onChange={(event) => setStrategy("idealCustomer", event.target.value)}
            className="min-h-20"
            placeholder={t("Tipo immobile, budget, urgenza, decisore, zona")}
          />
        </Field>
        <div className="grid gap-4">
          <Field label={t("Urgenza")}>
            <Input aria-label={t("Urgenza")}
              value={strategy.urgency ?? ""}
              onChange={(event) => setStrategy("urgency", event.target.value)}
              placeholder={t("Subito, 30 giorni, 90 giorni, solo preventivo")}
            />
          </Field>
          <Field label={t("Stagionalita")}>
            <Input aria-label={t("Stagionalita")}
              value={strategy.seasonality ?? ""}
              onChange={(event) => setStrategy("seasonality", event.target.value)}
              placeholder={t("Mesi forti/deboli e vincoli operativi")}
            />
          </Field>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <MiniStat label={t("Margine lordo stimato")} value={grossMarginEur > 0 ? formatEuro(grossMarginEur * 100) : "—"} />
        <MiniStat label={t("Lead → vendita break-even")} value={breakEvenLeadToSalePct > 0 ? `${breakEvenLeadToSalePct.toFixed(1)}%` : "—"} />
        <MiniStat label={t("CPL target wizard")} value={formatEuro(state.targetCpl * 100)} />
      </div>
    </div>
  );
}

function ReadinessBanner({ readiness }: { readiness: ReturnType<typeof getReadinessScore> }) {
  const t = useT();
  const missing = readiness.items.filter((item) => !item.ok);
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? missing : missing.slice(0, 2);

  return (
    <div className="mb-5 rounded-2xl border bg-white p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-950">{t("Semaforo pre-lancio")}</p>
          <p className="text-sm text-slate-600">
            {readiness.score >= 80
              ? t("La campagna è pronta per una revisione finale prima del live.")
              : `${missing.length} controll${missing.length === 1 ? "o" : "i"} ancora da sistemare prima di pubblicare o aumentare il budget.`}
          </p>
        </div>
        <div className="min-w-[220px]">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="text-slate-500">{t("Prontezza")}</span>
            <span className="font-bold text-slate-950">{readiness.score}/100</span>
          </div>
          <Progress
            value={readiness.score}
            className="h-2 bg-slate-100"
            indicatorClassName={readiness.score >= 80 ? "bg-emerald-600" : "bg-orange-500"}
          />
        </div>
      </div>
      {missing.length > 0 && (
        <>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {visible.map((item) => (
              <div key={item.title} className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-sm font-semibold text-amber-900">{item.title}</p>
                <p className="text-xs leading-relaxed text-amber-800">{item.fix}</p>
              </div>
            ))}
          </div>
          {missing.length > 2 && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 h-7 px-2 text-xs"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? t("Mostra meno") : t("Mostra altri {n} controlli da sistemare", { n: missing.length - 2 })}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function LeadFormPreview({ state }: { state: BuilderState }) {
  const t = useT();
  const lf = state.metaLeadForm;
  // Preferisci metaLeadForm.questions; fallback su requiredFields stringa legacy
  const questions = lf
    ? lf.questions.map((q) => {
        if (q.kind === "prefilled") {
          const labels: Record<string, string> = {
            FULL_NAME: "Nome completo", EMAIL: "Email", PHONE: "Telefono",
            FIRST_NAME: "Nome", LAST_NAME: "Cognome", CITY: "Città", ZIP: "CAP",
            STREET_ADDRESS: "Indirizzo", STATE: "Provincia", COUNTRY: "Stato",
            DATE_OF_BIRTH: "Data nascita", GENDER: "Genere",
          };
          return { label: labels[q.key] ?? q.key, kind: "prefilled" as const, options: undefined as string[] | undefined };
        }
        const c = q as { label: string; options?: string[]; type: string };
        return { label: c.label, kind: "custom" as const, options: c.options };
      })
    : splitList(state.requiredFields).map((f) => ({
        label: f,
        kind: "prefilled" as const,
        options: undefined as string[] | undefined,
      }));
  const introBody = lf?.introBody ?? state.offer;
  const introHeadline = lf?.introHeadline;
  const qualifying = lf?.questions.find((q) => q.kind === "custom") as { label: string; options?: string[] } | undefined;
  const formTypeLabel = lf
    ? (lf.formType === "MORE_VOLUME" ? "Volume - più rapido" : "Higher Intent - revisione pre-invio")
    : (state.formIntent === "higher_intent" ? "Con revisione prima dell'invio" : "Veloce, meno passaggi");
  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-950">
            {state.platform === "google" ? t("Destinazione lead Google") : t("Modulo lead Meta")}
          </p>
          <p className="text-xs text-slate-500">{formTypeLabel}</p>
        </div>
        <Badge
          variant="outline"
          className={state.platform === "google"
            ? "border-amber-200 bg-amber-50 text-amber-700"
            : "border-blue-200 bg-blue-50 text-blue-700"}
        >
          {conversionPlaceLabel(state.conversionPlace, state.platform)}
        </Badge>
      </div>
      {introHeadline && (
        <p className="mb-1 text-sm font-semibold text-slate-900">{introHeadline}</p>
      )}
      <p className="rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">{introBody}</p>
      <p className="mt-3 text-[10px] font-semibold uppercase text-slate-500 max-md:text-[11px]">{t("Campi del modulo ({n})", { n: questions.length })}</p>
      <div className="mt-1 grid gap-1.5">
        {questions.slice(0, 8).map((field, i) => (
          <div
            key={`${field.label}-${i}`}
            className={cn(
              "flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium",
              field.kind === "custom" ? "border-violet-200 bg-violet-50 text-violet-900" : "border-slate-200 bg-slate-50 text-slate-700",
            )}
          >
            <span className="truncate">{field.label}</span>
            <span className="text-[9px] text-slate-500 max-md:text-[11px]">
              {field.kind === "custom" ? t("custom") : t("auto")}
              {field.options?.length ? t(" · {n} opz", { n: field.options.length }) : ""}
            </span>
          </div>
        ))}
        {questions.length > 8 && (
          <p className="text-[10px] text-slate-500 max-md:text-[11px]">{t("+ {n} altri campi", { n: questions.length - 8 })}</p>
        )}
      </div>
      {qualifying && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-xs font-semibold uppercase text-emerald-700">{t("Qualificazione")}</p>
          <p className="mt-1 text-sm text-emerald-900">{qualifying.label}</p>
          {qualifying.options && qualifying.options.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {qualifying.options.slice(0, 4).map((opt) => (
                <Badge key={opt} variant="outline" className="border-emerald-300 bg-white text-[9px] text-emerald-700 max-md:text-[11px]">
                  {opt}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="mt-3 rounded-xl border bg-white p-3">
        <p className="text-xs font-semibold uppercase text-slate-500">{t("Follow-up")}</p>
        <p className="mt-1 text-sm text-slate-700">{state.followUp}</p>
      </div>
    </div>
  );
}

function CampaignStructurePreview({ state }: { state: BuilderState }) {
  const t = useT();
  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-950">{t("Struttura test")}</p>
        <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-700">{t("{n} gruppi · {n2} creatività", { n: state.adSets.length, n2: state.creatives.length })}</Badge>
      </div>
      <div className="space-y-2">
        {state.adSets.slice(0, 3).map((adSet) => (
          <div key={adSet.id} className="rounded-xl bg-slate-50 p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-950">{adSet.name}</p>
                <p className="text-xs text-slate-500">{adSet.angle}</p>
              </div>
              <span className="whitespace-nowrap text-xs font-semibold text-slate-700">{formatEuro(adSet.dailyBudget * 100)}/g</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {state.creatives.map((creative) => (
          <Badge key={creative.id} variant="outline" className="border-orange-200 bg-orange-50 text-orange-700">
            {creativeFormatLabel(creative.format)}
          </Badge>
        ))}
      </div>
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p className="text-xs font-semibold uppercase text-slate-500">{t("Matrice controllata")}</p>
        <p className="mt-1 text-sm font-semibold text-slate-950">{t("{state} ads potenziali · {valore}/giorno per ad", { state: String(getAdMatrixSize(state) ?? ""), valore: formatEuro(Math.round(getBudgetPerAd(state) * 100)) })}</p>
        <p className="mt-1 text-xs text-slate-500">
          {t("Se il budget per ad è troppo basso, riduci creatività o pubblici prima di scalare.")}
        </p>
      </div>
    </div>
  );
}

function PerformanceRulesPanel({
  state,
  setState,
}: {
  state: BuilderState;
  setState: React.Dispatch<React.SetStateAction<BuilderState>>;
}) {
  const t = useT();
  return (
    <div className="rounded-2xl border bg-white p-4">
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-950">{t("Performance max: regole prima del budget")}</p>
          <p className="text-xs leading-relaxed text-slate-500">
            {t("Il sistema deve decidere con numeri semplici: costo lead, qualità opportunità e tempo di risposta commerciale.")}
          </p>
        </div>
        <Badge variant="outline" className="w-fit border-emerald-200 bg-emerald-50 text-emerald-700">
          {t("Anti-spreco attivo")}
        </Badge>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label={t("CPL target")}>
          <div className="flex items-center gap-2">
            <Input aria-label={t("CPL target")}
              type="number"
              min={1}
              value={state.targetCpl}
              onChange={(event) => updateBuilderState(setState, "targetCpl", Number(event.target.value || 0))}
            />
            <span className="text-sm text-slate-500">{t("euro")}</span>
          </div>
        </Field>
        <Field label={t("Tasso opportunità target")}>
          <div className="flex items-center gap-2">
            <Input aria-label={t("Tasso opportunità target")}
              type="number"
              min={1}
              max={100}
              value={state.targetOpportunityRate}
              onChange={(event) => updateBuilderState(setState, "targetOpportunityRate", Number(event.target.value || 0))}
            />
            <span className="text-sm text-slate-500">%</span>
          </div>
        </Field>
        <Field label={t("Durata test minimo")}>
          <div className="flex items-center gap-2">
            <Input aria-label={t("Durata test minimo")}
              type="number"
              min={3}
              max={14}
              value={state.testDurationDays}
              onChange={(event) => updateBuilderState(setState, "testDurationDays", Number(event.target.value || 0))}
            />
            <span className="text-sm text-slate-500">{t("giorni")}</span>
          </div>
        </Field>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field label={t("Regola pausa")}>
          <Textarea aria-label={t("Regola pausa")} value={state.pauseRule} onChange={(event) => updateBuilderState(setState, "pauseRule", event.target.value)} className="min-h-20" />
        </Field>
        <Field label={t("Regola scaling")}>
          <Textarea aria-label={t("Regola scaling")} value={state.scaleRule} onChange={(event) => updateBuilderState(setState, "scaleRule", event.target.value)} className="min-h-20" />
        </Field>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function GuidanceCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border bg-white p-3">
      <p className="text-sm font-semibold text-slate-950">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">{body}</p>
    </div>
  );
}

function AudienceControlsPanel({
  state,
  setState,
}: {
  state: BuilderState;
  setState: React.Dispatch<React.SetStateAction<BuilderState>>;
}) {
  const t = useT();
  const addInterest = (signal: string) => {
    setState((prev) => {
      const current = splitList(prev.interests);
      if (current.map((item) => item.toLowerCase()).includes(signal.toLowerCase())) return prev;
      const interests = [...current, signal].join(", ");
      return {
        ...prev,
        interests,
        adSets: prev.adSets.map((adSet, index) => (index === 0 ? { ...adSet, audience: interests } : adSet)),
      };
    });
  };

  return (
    <div className="rounded-2xl border bg-white p-4">
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-950">{t("Controlli pubblico Meta")}</p>
          <p className="text-xs leading-relaxed text-slate-500">
            {t("Località, età e lingua restano controlli rigidi. Gli interessi sono segnali: se Advantage+ è attivo, Meta può espandere oltre i suggerimenti quando trova lead migliori.")}
          </p>
        </div>
        <Badge variant="outline" className="w-fit border-blue-200 bg-blue-50 text-blue-700">
          {state.advantageAudience ? t("Advantage+ attivo") : t("Pubblico stretto")}
        </Badge>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Field label={t("Escludi zone non lavorabili")}>
          <Textarea aria-label={t("Escludi zone non lavorabili")}
            value={state.excludedLocations}
            onChange={(event) => updateBuilderState(setState, "excludedLocations", event.target.value)}
            className="min-h-20"
            placeholder={t("Comuni lontani, zone dove non fai sopralluoghi, aree a basso margine...")}
          />
        </Field>
        <Field label={t("Sorgenti retargeting")}>
          <Textarea aria-label={t("Sorgenti retargeting")}
            value={state.customAudienceSource}
            onChange={(event) => updateBuilderState(setState, "customAudienceSource", event.target.value)}
            className="min-h-20"
            placeholder={t("Visitatori sito, video viewers, engagement Instagram, lead CRM...")}
          />
        </Field>
        <Field label={t("Base lookalike")}>
          <Textarea aria-label={t("Base lookalike")}
            value={state.lookalikeSource}
            onChange={(event) => updateBuilderState(setState, "lookalikeSource", event.target.value)}
            className="min-h-20"
            placeholder={t("Clienti migliori, commesse chiuse, preventivi accettati...")}
          />
        </Field>
        <Field label={t("Ampiezza lookalike")}>
          <div className="flex items-center gap-3">
            <Input aria-label={t("Ampiezza lookalike")}
              type="number"
              min={1}
              max={10}
              value={state.lookalikePercent}
              onChange={(event) => updateBuilderState(setState, "lookalikePercent", Number(event.target.value || 1))}
            />
            <span className="whitespace-nowrap text-sm text-slate-500">{t("% simili")}</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {t("1-2% è più simile ai clienti migliori; 5-10% scala di più ma perde precisione.")}
          </p>
        </Field>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Segnali rapidi per edilizia")}</p>
        <div className="flex flex-wrap gap-2">
          {[
            "ristrutturazione casa",
            "prima casa",
            "risparmio energetico",
            "detrazioni fiscali",
            "arredo bagno",
            "infissi",
            "fotovoltaico",
            "mutuo casa",
            "interior design",
          ].map((signal) => (
            <Button key={signal} type="button" size="sm" variant="outline" onClick={() => addInterest(signal)}>
              <Plus className="h-3.5 w-3.5" />
              {signal}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

function updateBuilderState<K extends keyof BuilderState>(
  setState: React.Dispatch<React.SetStateAction<BuilderState>>,
  key: K,
  value: BuilderState[K],
) {
  setState((prev) => ({ ...prev, [key]: value }));
}

function AdSetPlanner({
  adSets,
  totalBudget,
  onAdd,
  onRemove,
  onUpdate,
}: {
  adSets: CampaignAdSet[];
  totalBudget: number;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onUpdate: <K extends keyof CampaignAdSet>(id: string, key: K, value: CampaignAdSet[K]) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-3 rounded-2xl border bg-slate-50 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-950">{t("Gruppi pubblico / Ad Set")}</p>
          <p className="text-xs text-slate-500">
            {t("Una campagna può testare più pubblici: freddo locale, retargeting, lookalike, urgenza o zona diversa.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline" className="border-blue-200 bg-white text-blue-700">{t("Totale {valore}/giorno", { valore: formatEuro(totalBudget * 100) })}</Badge>
          <Button type="button" size="sm" variant="outline" onClick={onAdd}>
            <Plus className="h-4 w-4" />
            {t("Aggiungi pubblico")}
          </Button>
        </div>
      </div>
      <div className="grid gap-3">
        {adSets.map((adSet, index) => (
          <div key={adSet.id} className="rounded-xl border bg-white p-4">
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Badge variant="outline" className="w-fit border-slate-200 bg-slate-50 text-slate-700">{t("Gruppo {index}", { index: index + 1 })}</Badge>
              <Button type="button" size="sm" variant="ghost" disabled={adSets.length <= 1} onClick={() => onRemove(adSet.id)}>
                {t("Rimuovi")}
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={t("Nome gruppo")}>
                <Input aria-label={t("Nome gruppo")} value={adSet.name} onChange={(event) => onUpdate(adSet.id, "name", event.target.value)} />
              </Field>
              <Field label={t("Angolo di test")}>
                <Input aria-label={t("Angolo di test")} value={adSet.angle} onChange={(event) => onUpdate(adSet.id, "angle", event.target.value)} />
              </Field>
              <Field label={t("Strategia pubblico")}>
                <Select value={adSet.audienceStrategy} onValueChange={(value: AudienceStrategy) => onUpdate(adSet.id, "audienceStrategy", value)}>
                  <SelectTrigger aria-label={t("Strategia pubblico")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="advantage_plus">{t("Advantage+ suggerito")}</SelectItem>
                    <SelectItem value="manual">{t("Manuale controllato")}</SelectItem>
                    <SelectItem value="retargeting">{t("Retargeting")}</SelectItem>
                    <SelectItem value="lookalike">{t("Lookalike")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("Zona")}>
                <Input aria-label={t("Zona")} value={adSet.zone} onChange={(event) => onUpdate(adSet.id, "zone", event.target.value)} />
              </Field>
              <Field label={t("Budget gruppo")}>
                <div className="flex items-center gap-3">
                  <Input aria-label={t("Budget gruppo")}
                    type="number"
                    min={5}
                    max={500}
                    value={adSet.dailyBudget}
                    onChange={(event) => onUpdate(adSet.id, "dailyBudget", clampMetaBudget(Number(event.target.value || 0)))}
                  />
                  <span className="whitespace-nowrap text-sm text-slate-500">{t("euro/giorno")}</span>
                </div>
              </Field>
              <Field label={t("Limite automatico min/max")}>
                <div className="grid grid-cols-2 gap-2">
                  <Input aria-label={t("Budget minimo automatico del gruppo")} type="number" min={1} value={adSet.minDailyBudget} onChange={(event) => onUpdate(adSet.id, "minDailyBudget", Number(event.target.value || 0))} />
                  <Input aria-label={t("Budget massimo automatico del gruppo")} type="number" min={1} value={adSet.maxDailyBudget} onChange={(event) => onUpdate(adSet.id, "maxDailyBudget", Number(event.target.value || 0))} />
                </div>
              </Field>
              <Field label={t("Raggio km (max 80)")}>
                <Input aria-label={t("Raggio km (max 80)")}
                  type="number"
                  min={1}
                  max={80}
                  value={adSet.radiusKm}
                  onChange={(event) => onUpdate(adSet.id, "radiusKm", clampMetaRadius(Number(event.target.value || 0)))}
                />
              </Field>
              <Field label={t("Età")}>
                <Input aria-label={t("Età")} value={adSet.ageRange} onChange={(event) => onUpdate(adSet.id, "ageRange", event.target.value)} placeholder={t("Es. 28-65")} />
              </Field>
              <Field label={t("Genere")}>
                <Select value={adSet.gender} onValueChange={(value: GenderTarget) => onUpdate(adSet.id, "gender", value)}>
                  <SelectTrigger aria-label={t("Genere")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti")}</SelectItem>
                    <SelectItem value="men">{t("Uomini")}</SelectItem>
                    <SelectItem value="women">{t("Donne")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("Evento ottimizzazione")}>
                <Select value={adSet.optimizationEvent} onValueChange={(value: CampaignAdSet["optimizationEvent"]) => onUpdate(adSet.id, "optimizationEvent", value)}>
                  <SelectTrigger aria-label={t("Evento ottimizzazione")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="qualified_lead">{t("Lead qualificato")}</SelectItem>
                    <SelectItem value="lead">Lead</SelectItem>
                    <SelectItem value="message">{t("Messaggio")}</SelectItem>
                    <SelectItem value="landing_page_view">{t("Visita landing")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("Lingue")}>
                <Input aria-label={t("Lingue")} value={adSet.languages} onChange={(event) => onUpdate(adSet.id, "languages", event.target.value)} placeholder={t("Italiano")} />
              </Field>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Field label={t("Segnali pubblico")}>
                <Textarea aria-label={t("Segnali pubblico")} value={adSet.audience} onChange={(event) => onUpdate(adSet.id, "audience", event.target.value)} className="min-h-20" />
              </Field>
              <Field label={t("Esclusioni pubblico")}>
                <Textarea aria-label={t("Esclusioni pubblico")} value={adSet.excludedAudiences} onChange={(event) => onUpdate(adSet.id, "excludedAudiences", event.target.value)} className="min-h-20" />
              </Field>
              <Field label={t("Posizionamenti")}>
                <Textarea aria-label={t("Posizionamenti")} value={adSet.placementStrategy} onChange={(event) => onUpdate(adSet.id, "placementStrategy", event.target.value)} className="min-h-20" />
              </Field>
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-3">
                <p className="text-xs font-semibold uppercase text-blue-700">{t("Sintesi Meta")}</p>
                <p className="mt-1 text-sm text-blue-950">
                  {audienceStrategyLabel(adSet.audienceStrategy)} · {genderLabel(adSet.gender)} · {optimizationEventLabel(adSet.optimizationEvent)}
                </p>
                <p className="mt-1 text-xs text-blue-800">
                  {t("Mantieni almeno 3-5 giorni di test prima di giudicare, salvo errori evidenti su qualità lead.")}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function creativeFormatLabel(format: CreativeFormat) {
  const labels: Record<CreativeFormat, string> = {
    image: "Immagine",
    video: "Video",
    carousel: "Carosello",
    story: "Story/Reel",
  };
  return labels[format];
}

function creativeAngleLabel(angle: CreativeAngle) {
  return CREATIVE_ANGLE_PRESETS.find((preset) => preset.angle === angle)?.label ?? angle;
}

function CreativeMixPlanner({
  creatives,
  onAdd,
  onRemove,
  onUpdate,
}: {
  creatives: CampaignCreative[];
  onAdd: (format: CreativeFormat, angle?: CreativeAngle) => void;
  onRemove: (id: string) => void;
  onUpdate: <K extends keyof CampaignCreative>(id: string, key: K, value: CampaignCreative[K]) => void;
}) {
  const t = useT();
  const formats: CreativeFormat[] = ["image", "video", "carousel", "story"];
  const coveredAngles = new Set(creatives.map((creative) => creative.angle).filter(Boolean));
  return (
    <div className="space-y-3 rounded-2xl border bg-slate-50 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-950">{t("Mix creatività")}</p>
          <p className="text-xs text-slate-500">
            {t("Non testare solo una foto: prepara formati diversi per capire cosa genera lead qualificati.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {formats.map((format) => (
            <Button key={format} type="button" size="sm" variant="outline" onClick={() => onAdd(format)}>
              <Plus className="h-4 w-4" />
              {creativeFormatLabel(format)}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {CREATIVE_ANGLE_PRESETS.map((preset) => {
          const covered = coveredAngles.has(preset.angle);
          return (
            <button
              key={preset.angle}
              type="button"
              onClick={() => onAdd(preset.format, preset.angle)}
              className={cn(
                "rounded-lg border px-3 py-2 text-left text-xs transition",
                covered
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-white text-slate-600 hover:border-orange-200 hover:bg-orange-50",
              )}
            >
              <span className="font-semibold">{t(preset.label)}</span>
              <span className="mt-0.5 block opacity-75">{covered ? t("coperto") : creativeFormatLabel(preset.format)}</span>
            </button>
          );
        })}
      </div>
      <div className="grid gap-3">
        {creatives.map((creative) => (
          <div key={creative.id} className="rounded-xl border bg-white p-4">
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline" className="w-fit border-orange-200 bg-orange-50 text-orange-700">
                  {creativeFormatLabel(creative.format)}
                </Badge>
                {creative.angle && (
                  <Badge variant="outline" className="w-fit border-blue-200 bg-blue-50 text-blue-700">
                    {creativeAngleLabel(creative.angle)}
                  </Badge>
                )}
              </div>
              <Button type="button" size="sm" variant="ghost" disabled={creatives.length <= 1} onClick={() => onRemove(creative.id)}>
                {t("Rimuovi")}
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={t("Nome creatività")}>
                <Input aria-label={t("Nome creatività")} value={creative.title} onChange={(event) => onUpdate(creative.id, "title", event.target.value)} />
              </Field>
              <Field label={t("Angolo")}>
                <Select value={creative.angle ?? ""} onValueChange={(value) => onUpdate(creative.id, "angle", value as CreativeAngle)}>
                  <SelectTrigger aria-label={t("Angolo")}>
                    <SelectValue placeholder={t("Seleziona angolo")} />
                  </SelectTrigger>
                  <SelectContent>
                    {CREATIVE_ANGLE_PRESETS.map((preset) => (
                      <SelectItem key={preset.angle} value={preset.angle}>
                        {t(preset.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="mt-3">
              <Field label={t("Hook")}>
                <Input aria-label={t("Hook")} value={creative.hook} onChange={(event) => onUpdate(creative.id, "hook", event.target.value)} />
              </Field>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Field label={t("Obiettivo del test")}>
                <Textarea aria-label={t("Obiettivo del test")} value={creative.goal} onChange={(event) => onUpdate(creative.id, "goal", event.target.value)} className="min-h-20" />
              </Field>
              <Field label={t("Prompt operativo")}>
                <Textarea aria-label={t("Prompt operativo")} value={creative.prompt} onChange={(event) => onUpdate(creative.id, "prompt", event.target.value)} className="min-h-20" />
              </Field>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function getConversionPlaceOptions(platform: BuilderState["platform"]) {
  if (platform === "google") {
    return [
      { value: "landing_page" as const, label: "Landing page con GCLID - migliore attribuzione" },
      { value: "instant_form" as const, label: "Lead form Google - più volume" },
      { value: "dual" as const, label: "Landing + form Google" },
    ];
  }

  return [
    { value: "instant_form" as const, label: "Modulo Meta nativo - più fluido da mobile" },
    { value: "landing_page" as const, label: "Landing page" },
    { value: "dual" as const, label: "Modulo Meta + landing" },
  ];
}

function conversionPlaceLabel(place: BuilderState["conversionPlace"], platform: BuilderState["platform"] = "meta") {
  const labels: Record<BuilderState["conversionPlace"], string> = platform === "google"
    ? {
        instant_form: "Lead form Google",
        landing_page: "Landing page con GCLID",
        dual: "Landing + form Google",
      }
    : {
        instant_form: "Modulo Meta nativo",
        landing_page: "Landing page",
        dual: "Modulo Meta + landing",
      };
  return labels[place];
}

/**
 * LaunchChecklist — mostra i controlli pre-lancio in modo gerarchico:
 *   • In testa: i problemi da risolvere (espansi, visibili)
 *   • Sotto: i controlli OK (compatti, collassabili)
 *
 * Evita il "muro di 14 card" che rendeva difficile vedere cosa va sistemato.
 */
function LaunchChecklist({ readiness }: { readiness: ReturnType<typeof getReadinessScore> }) {
  const t = useT();
  const missing = readiness.items.filter((i) => !i.ok);
  const passed = readiness.items.filter((i) => i.ok);
  const [showPassed, setShowPassed] = useState(false);

  return (
    <div className="space-y-4">
      {/* PROBLEMI DA SISTEMARE — sempre espansi se ce ne sono */}
      {missing.length > 0 ? (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <p className="text-sm font-bold text-amber-900">
              {missing.length} {t("controll")}{missing.length === 1 ? "o" : "i"} {t("da sistemare")}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {missing.map((item) => (
              <div key={item.title} className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white">
                    <AlertTriangle className="h-3.5 w-3.5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-950">{item.title}</p>
                    <p className="text-xs leading-relaxed text-slate-600">{item.fix}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
          <div className="flex items-center gap-2">
            <Check className="h-5 w-5 text-emerald-600" />
            <p className="text-sm font-bold text-emerald-900">{t("Tutti i {total} controlli superati — pronto per il lancio", { total: String(readiness.total ?? "") })}</p>
          </div>
        </div>
      )}

      {/* CONTROLLI OK — collassati di default */}
      {passed.length > 0 && (
        <div className="rounded-xl border bg-slate-50/50">
          <button
            type="button"
            onClick={() => setShowPassed(!showPassed)}
            className="flex w-full items-center justify-between p-3 text-left hover:bg-slate-100/60"
          >
            <div className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-600" />
              <p className="text-sm font-semibold text-slate-700">
                {passed.length} {t("controll")}{passed.length === 1 ? "o" : "i"} {t("già OK")}
              </p>
            </div>
            <ChevronRight
              className={cn(
                "h-4 w-4 text-slate-400 transition-transform",
                showPassed && "rotate-90",
              )}
            />
          </button>
          {showPassed && (
            <div className="grid gap-2 border-t bg-white p-3 md:grid-cols-2">
              {passed.map((item) => (
                <div key={item.title} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <p className="truncate text-xs text-slate-700">{item.title}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CampaignTree({ state }: { state: BuilderState }) {
  const t = useT();
  return (
    <div className="space-y-3 text-sm">
      <TreeRow icon={Megaphone} label={t("Campagna")} value={`${state.name} - ${objectiveLabel(state.objective)}`} />
      <TreeRow icon={Target} label={t("Gruppi pubblico")} value={`${state.adSets.length} gruppi: ${state.adSets.map((adSet) => `${adSet.name} (${audienceStrategyLabel(adSet.audienceStrategy)}, ${formatEuro(adSet.dailyBudget * 100)}/giorno)`).join(" · ")}`} indent />
      <TreeRow icon={Users} label={t("Controlli rigidi")} value={`${state.zone} + ${state.radiusKm} km, età ${state.ageMin}-${state.ageMax}, ${genderLabel(state.gender)}, lingua ${state.languages}`} indent />
      <TreeRow icon={MousePointerClick} label={t("Conversione")} value={`${conversionPlaceLabel(state.conversionPlace, state.platform)} - ${state.formIntent === "higher_intent" ? t("maggiore intenzione") : t("più volume")}`} indent />
      <TreeRow icon={ShieldCheck} label={t("Modulo lead")} value={`${state.requiredFields}. Domanda: ${state.qualityQuestion}`} indent />
      <TreeRow icon={Euro} label={t("Budget")} value={t("{importo}/giorno con {modalita}", { importo: formatEuro(getCampaignDailyBudget(state) * 100), modalita: budgetModeLabel(state.budgetMode) })} indent />
      <TreeRow icon={ImageIcon} label={t("Annunci e creatività")} value={`${state.copyVariants.length} copy + ${state.creatives.map((creative) => creativeFormatLabel(creative.format)).join(", ")}`} indent />
      <TreeRow icon={TrendingUp} label={t("Regole performance")} value={t("CPL target {cpl}, opportunità target {percentuale}%, test minimo {giorni} giorni", { cpl: formatEuro(state.targetCpl * 100), percentuale: state.targetOpportunityRate, giorni: state.testDurationDays })} indent />
    </div>
  );
}

function TreeRow({
  icon: Icon,
  label,
  value,
  indent = false,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  indent?: boolean;
}) {
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border bg-slate-50 p-3", indent && "ml-4")}>
      <Icon className="mt-0.5 h-4 w-4 text-orange-600" />
      <div>
        <p className="font-semibold text-slate-950">{label}</p>
        <p className="text-slate-600">{value}</p>
      </div>
    </div>
  );
}

/**
 * CreativeStudioTab — Studio creativo per Meta/Google Ads.
 *
 * Sezioni:
 *   1. Brief unificato + copy AI (5 varianti + hook + CTA)
 *   2. Generatore immagini AI (DALL-E, prompt separato + preview inline)
 *   3. Script video AI (timeline a scene, stili multipli)
 *   4. Upload immagine + video (con preview)
 *   5. Libreria asset (filtri tipo+formato, delete)
 */
function CreativeStudioTab({ companyId }: { companyId?: string }) {
  const t = useT();
  // ─── Brief unificato ──────────────────────────────────────────────
  const [brief, setBrief] = useState("Serramenti premium con sopralluogo gratuito e posa certificata");
  const [segment, setSegment] = useState("serramenti");
  const [zone, setZone] = useState("");

  // ─── Copy generator ───────────────────────────────────────────────
  const [generatedCopy, setGeneratedCopy] = useState<CopyGenResult | null>(null);

  // ─── Image generator (prompt SEPARATO dal brief) ──────────────────
  const [imagePrompt, setImagePrompt] = useState(brief);
  // Traccia l'ultimo brief sincronizzato: se imagePrompt === prevBriefRef.current
  // allora l'utente non ha modificato manualmente il prompt → si può aggiornare.
  const prevBriefRef = useRef(brief);
  useEffect(() => {
    if (imagePrompt === prevBriefRef.current) {
      setImagePrompt(brief);
    }
    prevBriefRef.current = brief;
  }, [brief]); // eslint-disable-line react-hooks/exhaustive-deps
  const [aspectRatio, setAspectRatio] = useState<"1:1" | "4:5" | "9:16" | "16:9">("4:5");
  const [imageQuality, setImageQuality] = useState<"standard" | "hd">("standard");
  const [lastGeneratedImage, setLastGeneratedImage] = useState<{ public_url: string; width_px: number; height_px: number; cost_eur_cents?: number } | null>(null);

  // ─── Video script generator ───────────────────────────────────────
  const [videoDuration, setVideoDuration] = useState<"15" | "30" | "60">("30");
  const [videoStyle, setVideoStyle] = useState<VideoScriptStyle>("problema-soluzione");
  const [generatedScript, setGeneratedScript] = useState<VideoScript | null>(null);

  // ─── Video section tab (script | studio) ─────────────────────────
  const [videoTab, setVideoTab] = useState<"script" | "studio">("script");

  // ─── Brief panel open/closed ──────────────────────────────────────
  const [isBriefOpen, setIsBriefOpen] = useState(false);

  // ─── Libreria asset filters ───────────────────────────────────────
  const [mediaKindFilter, setMediaKindFilter] = useState<"all" | "image" | "video">("all");
  const [mediaFormatFilter, setMediaFormatFilter] = useState<string>("all");

  const { generateCopy, generateImage, generateVideoScript, isGeneratingCopy, isGeneratingImage, isGeneratingScript } = useAdsAi(companyId);
  const qc = useQueryClient();

  // Libreria asset reali da ad_media
  const { data: mediaLib = [] } = useQuery({
    queryKey: ["ad-media-library", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase as any)
          .from("ad_media")
          .select("id, name, public_url, thumbnail_url, kind, aspect_ratio, source, ai_prompt, tags, created_at, width_px, height_px")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(48);
        if (error) {
          const msg = String(error.message ?? "");
          if (msg.includes("does not exist") || msg.includes("schema cache")) return [];
          throw error;
        }
        return (data ?? []) as AdMediaItem[];
      } catch {
        return [];
      }
    },
    enabled: !!companyId,
    staleTime: 30_000,
  });

  // ─── Handlers ────────────────────────────────────────────────────────────────

  const onGenerateCopy = async () => {
    const result = await generateCopy({ brief, segment, zone, variants: 5 });
    if (result) setGeneratedCopy(result);
  };

  const onGenerateImage = async (prompt: string) => {
    setLastGeneratedImage(null);
    const result = await generateImage({
      prompt,
      aspect_ratio: aspectRatio,
      quality: imageQuality,
      tags: [segment, aspectRatio],
    });
    if (result) {
      setLastGeneratedImage(result);
      toast.success(t("Immagine generata e salvata in libreria"), {
        description: `${result.width_px}×${result.height_px}px${result.cost_eur_cents ? ` · ${(result.cost_eur_cents / 100).toFixed(3)}€` : ""}`,
      });
      qc.invalidateQueries({ queryKey: ["ad-media-library", companyId] });
    }
  };

  const onGenerateScript = async () => {
    setGeneratedScript(null);
    const result = await generateVideoScript({ brief, segment, zone, duration: videoDuration, style: videoStyle });
    if (result) setGeneratedScript(result);
  };

  const onGenerateAll = () => {
    void onGenerateCopy();
    void onGenerateImage(brief);
    void onGenerateScript();
  };

  const deleteMedia = async (id: string) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from("ad_media").delete().eq("id", id);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["ad-media-library", companyId] });
      toast.success(t("Asset eliminato dalla libreria"));
    } catch {
      toast.error(t("Errore durante l'eliminazione"));
    }
  };

  // Filtered media library
  const filteredMedia = mediaLib
    .filter(m => mediaKindFilter === "all" || (mediaKindFilter === "image" ? m.kind !== "video" : m.kind === "video"))
    .filter(m => mediaFormatFilter === "all" || m.aspect_ratio === mediaFormatFilter);

  const imageAssetsCount = mediaLib.filter((m) => m.kind !== "video").length + (lastGeneratedImage ? 1 : 0);
  const videoAssetsCount = mediaLib.filter((m) => m.kind === "video").length;
  const hasVerticalAsset =
    mediaLib.some((m) => m.kind !== "video" && (m.aspect_ratio === "4:5" || m.aspect_ratio === "9:16")) ||
    (lastGeneratedImage ? aspectRatio === "4:5" || aspectRatio === "9:16" : false);
  const creativeQaItems = [
    {
      label: t("Copy e hook"),
      ok: Boolean(generatedCopy && generatedCopy.copy_variants.length >= 5 && generatedCopy.hooks.length >= 3),
      detail: generatedCopy
        ? t("{n} copy e {n2} hook generati", { n: generatedCopy.copy_variants.length, n2: generatedCopy.hooks.length })
        : t("Genera copy AI prima del lancio."),
    },
    {
      label: t("Angoli creativi"),
      ok: Boolean(generatedCopy && generatedCopy.copy_variants.length >= 5),
      detail: t("Servono varianti su problema, prova, autorita, urgenza e incentivo."),
    },
    {
      label: t("Asset verticali Meta"),
      ok: hasVerticalAsset,
      detail: hasVerticalAsset ? t("Hai almeno un asset 4:5 o 9:16.") : t("Aggiungi almeno un formato 4:5 o 9:16 per feed, Story e Reels."),
    },
    {
      label: t("Video o script"),
      ok: Boolean(generatedScript || videoAssetsCount > 0),
      detail: generatedScript || videoAssetsCount > 0 ? t("Video/script pronto per test Reels.") : t("Prepara almeno uno script o un video breve."),
    },
    {
      label: t("Google PMax"),
      ok: imageAssetsCount >= 7 && videoAssetsCount > 0,
      detail:
        imageAssetsCount >= 7 && videoAssetsCount > 0
          ? t("Asset sufficienti per un gruppo Performance Max.")
          : t("{imageAssetsCount}/7 immagini e {videoAssetsCount}/1 video: PMax rende meglio con piu asset.", { imageAssetsCount: String(imageAssetsCount ?? ""), videoAssetsCount: String(videoAssetsCount ?? "") }),
    },
  ];
  const creativeQaScore = Math.round(
    (creativeQaItems.filter((item) => item.ok).length / creativeQaItems.length) * 100,
  );

  // ─── Scene colors for video script ───────────────────────────────────────────
  const sceneColors = [
    "border-violet-200 bg-violet-50 text-violet-800",
    "border-blue-200 bg-blue-50 text-blue-800",
    "border-orange-200 bg-orange-50 text-orange-800",
    "border-emerald-200 bg-emerald-50 text-emerald-800",
    "border-rose-200 bg-rose-50 text-rose-800",
  ];

  // ─── Design constants ────────────────────────────────────────────────────────
  const SEGMENT_LABELS: Record<string, string> = {
    serramenti: "Serramenti",
    bagni: "Bagni",
    ristrutturazioni: "Ristrutturazioni",
    fotovoltaico: "Fotovoltaico",
    tetti: "Tetti",
    manutenzione: "Manutenzioni",
    generico: "Edilizia",
  };

  const ASPECT_RATIOS: Array<{ value: "1:1"|"4:5"|"9:16"|"16:9"; rw: number; rh: number; label: string; sub: string }> = [
    { value: "1:1",  rw: 20, rh: 20, label: "1:1",  sub: t("Feed") },
    { value: "4:5",  rw: 17, rh: 22, label: "4:5",  sub: t("Vert.") },
    { value: "9:16", rw: 12, rh: 21, label: "9:16", sub: t("Story") },
    { value: "16:9", rw: 26, rh: 15, label: "16:9", sub: t("Banner") },
  ];

  return (
    <div className="space-y-5">

      {/* ─── BRIEF UNIFICATO ─────────────────────────────────────────── */}
      <div className={cn(
        "overflow-hidden rounded-2xl border shadow-sm transition-all duration-300",
        isBriefOpen
          ? "border-orange-200 bg-gradient-to-br from-orange-50 via-amber-50/50 to-white"
          : "border-orange-100 bg-gradient-to-r from-orange-50/80 to-white"
      )}>
        {!isBriefOpen ? (
          /* Collapsed — brief strip con genera tutto */
          <div className="flex items-center gap-3 px-4 py-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-100">
              <FileText className="h-3.5 w-3.5 text-orange-600" />
            </div>
            {/* Status dot */}
            <div className="relative flex h-2 w-2 shrink-0">
              {brief ? (
                <>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-50" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-orange-500" />
                </>
              ) : (
                <span className="relative inline-flex h-2 w-2 rounded-full bg-slate-300" />
              )}
            </div>
            <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
              {SEGMENT_LABELS[segment] ?? segment}
            </span>
            {zone && (
              <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-500">
                📍 {zone}
              </span>
            )}
            <p className="min-w-0 flex-1 truncate text-sm text-slate-600">
              {brief || <span className="italic text-slate-400">{t("Nessun brief — clicca Modifica per impostarlo")}</span>}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              {brief && (
                <button
                  type="button"
                  onClick={() => { onGenerateAll(); }}
                  disabled={isGeneratingCopy || isGeneratingImage || isGeneratingScript}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-3 py-1 text-[11px] font-semibold text-white shadow-sm transition hover:from-orange-600 hover:to-rose-600 disabled:opacity-60">
                  {(isGeneratingCopy || isGeneratingImage || isGeneratingScript)
                    ? <Loader2 className="h-3 w-3 animate-spin" />
                    : <Sparkles className="h-3 w-3" />
                  }
                  {t("Genera tutto")}
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsBriefOpen(true)}
                className="flex items-center gap-1.5 rounded-lg bg-orange-100 px-2.5 py-1 text-[11px] font-semibold text-orange-700 transition hover:bg-orange-200">
                <Pencil className="h-3 w-3" /> {t("Modifica brief")}
              </button>
            </div>
          </div>
        ) : (
          /* Expanded — full brief form */
          <div className="space-y-3.5 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-100">
                  <FileText className="h-4 w-4 text-orange-600" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">{t("Brief campagna")}</p>
                  <p className="text-[11px] text-slate-500">{t("Condiviso con Copy AI · Immagine AI · Video AI")}</p>
                </div>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-600 max-md:text-[11px]">
                  {t("✦ Sincronizzato")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsBriefOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-orange-100 hover:text-orange-600">
                <ChevronUp className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("Settore")}>
                <Select value={segment} onValueChange={setSegment}>
                  <SelectTrigger aria-label={t("Settore")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="serramenti">{t("Serramenti / Infissi")}</SelectItem>
                    <SelectItem value="bagni">{t("Ristrutturazione bagni")}</SelectItem>
                    <SelectItem value="ristrutturazioni">{t("Ristrutturazioni casa")}</SelectItem>
                    <SelectItem value="fotovoltaico">{t("Fotovoltaico")}</SelectItem>
                    <SelectItem value="tetti">{t("Tetti e facciate")}</SelectItem>
                    <SelectItem value="manutenzione">{t("Manutenzioni")}</SelectItem>
                    <SelectItem value="generico">{t("Generico edilizia")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("Zona (opzionale)")}>
                <Input aria-label={t("Zona (opzionale)")} value={zone} onChange={(e) => setZone(e.target.value)} placeholder={t("Es. Monza e Brianza")} />
              </Field>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium text-slate-700">{t("Descrivi l'offerta e l'angolo di vendita")}</Label>
                <span className={cn("text-[10px] tabular-nums", brief.length > 200 ? "text-amber-600" : "text-slate-400")}>{t("{n} car.", { n: brief.length })}</span>
              </div>
              <Textarea
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                className="min-h-20 resize-none"
                placeholder={t("Serramenti premium con sopralluogo gratuito e posa certificata...")}
              />
            </div>
            <Button
              onClick={() => { onGenerateAll(); setIsBriefOpen(false); }}
              disabled={!brief.trim() || isGeneratingCopy || isGeneratingImage || isGeneratingScript}
              className="w-full bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white shadow-sm">
              {(isGeneratingCopy || isGeneratingImage || isGeneratingScript)
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("Generazione in corso...")}</>
                : <><Sparkles className="mr-2 h-4 w-4" /> {t("Genera tutto con AI — Copy · Immagine · Script")}</>
              }
            </Button>
          </div>
        )}
      </div>

      {/* ─── Flow connector ──────────────────────────────────────────── */}
      {brief && (
        <div className="flex items-center gap-3 px-1">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent to-slate-100" />
          <div className="flex items-center gap-1.5 rounded-full border border-slate-100 bg-white px-2.5 py-1 shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-400" />
            <span className="text-[10px] font-medium text-slate-400 max-md:text-[11px]">{t("Brief attivo → Copy · Immagine · Script")}</span>
          </div>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent to-slate-100" />
        </div>
      )}

      <CreativeQaPanel
        score={creativeQaScore}
        items={creativeQaItems}
        imageAssetsCount={imageAssetsCount}
        videoAssetsCount={videoAssetsCount}
      />

      {/* ─── ROW 1: COPY + IMAGE ─────────────────────────────────────── */}
      <div className="grid gap-5 xl:grid-cols-2">

        {/* COPY AI */}
        <Card className="overflow-hidden">
          <div className="h-0.5 bg-gradient-to-r from-violet-500 to-purple-500" />
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-100">
                  <Sparkles className="h-4 w-4 text-violet-600" />
                </div>
                <div>
                  <CardTitle className="text-base">{t("Copy AI")}</CardTitle>
                  <CardDescription className="text-[11px]">{t("5 varianti · hook · CTA per Meta Ads")}</CardDescription>
                </div>
              </div>
              {brief ? (
                <span className="flex shrink-0 items-center gap-1 rounded-full border border-violet-100 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-600 max-md:text-[11px]">
                  <Check className="h-2.5 w-2.5" /> {SEGMENT_LABELS[segment] ?? segment}
                </span>
              ) : (
                <span className="shrink-0 rounded-full border border-amber-100 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-600 max-md:text-[11px]">
                  {t("Brief mancante")}
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button onClick={onGenerateCopy} disabled={isGeneratingCopy || !brief.trim()} className="w-full bg-violet-600 hover:bg-violet-700">
              {isGeneratingCopy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {isGeneratingCopy ? t("Generazione copy...") : t("Genera 5 copy con AI")}
            </Button>

            {isGeneratingCopy && (
              <div className="space-y-2 rounded-xl border border-violet-100 bg-violet-50/40 p-3">
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="h-16 animate-pulse rounded-lg bg-violet-100/70" />
                ))}
              </div>
            )}

            {!generatedCopy && !isGeneratingCopy && (
              <div className="rounded-xl border border-dashed border-violet-100 bg-gradient-to-b from-violet-50/60 to-transparent p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                  <p className="text-[11px] font-semibold text-violet-700">{t("Genererai in un click:")}</p>
                </div>
                <div className="space-y-2">
                  {[
                    { icon: "✦", label: t("5 varianti copy"), sub: t("Adatti al tuo settore e zona") },
                    { icon: "🪝", label: t("3 hook apertura"), sub: t("Per catturare l'attenzione nei primi 3s") },
                    { icon: "🎯", label: t("CTA suggerite"), sub: t("Frasi d'azione efficaci") },
                    { icon: "🖼️", label: t("Prompt immagine"),  sub: t("Pronti per Immagine AI") },
                  ].map(({ icon, label, sub }) => (
                    <div key={label} className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white text-sm shadow-sm">{icon}</span>
                      <div>
                        <p className="text-[11px] font-semibold leading-none text-violet-800">{label}</p>
                        <p className="mt-0.5 text-[10px] leading-none text-violet-400 max-md:text-[11px]">{sub}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {generatedCopy && (
              <div className="space-y-3 rounded-xl border bg-slate-50/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    {t("Output AI")} {generatedCopy.model_used ? `· ${generatedCopy.model_used}` : ""}
                  </span>
                  <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px] max-md:text-[11px]" onClick={onGenerateCopy} disabled={isGeneratingCopy}>
                    <RefreshCw className="mr-1 h-3 w-3" /> {t("Rigenera")}
                  </Button>
                </div>

                {/* Copy variants */}
                {generatedCopy.copy_variants.map((c, i) => (
                  <div key={i} className="rounded-lg border bg-white p-3 text-sm">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">{t("Variante {i}", { i: i + 1 })}</span>
                      <div className="flex items-center gap-1">
                        <span className={cn("text-[10px] tabular-nums", c.length > 150 ? "text-amber-600" : "text-slate-400")}>{t("{n} car.", { n: c.length })}</span>
                        <Button variant="ghost" size="sm" className="h-6 w-6 p-0"
                          onClick={() => { void navigator.clipboard?.writeText(c); toast.success(t("Copy copiato")); }}>
                          <Copy className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                    <p className="leading-relaxed text-slate-800">{c}</p>
                  </div>
                ))}

                {/* Hooks */}
                {generatedCopy.hooks.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{t("🪝 Hook")}</p>
                    <div className="flex flex-wrap gap-1">
                      {generatedCopy.hooks.map((h, i) => (
                        <button key={i} type="button"
                          onClick={() => { void navigator.clipboard?.writeText(h); toast.success(t("Hook copiato")); }}
                          className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 hover:bg-violet-100">
                          {h}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* CTA */}
                {generatedCopy.cta_suggestions?.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{t("🎯 CTA suggerite")}</p>
                    <div className="flex flex-wrap gap-1">
                      {generatedCopy.cta_suggestions.map((c, i) => (
                        <Badge key={i} variant="outline" className="border-orange-200 bg-orange-50 text-orange-700 text-[10px] max-md:text-[11px]">{c}</Badge>
                      ))}
                    </div>
                  </div>
                )}

                {/* Image prompts → genera immagine */}
                {generatedCopy.image_prompts.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{t("🖼️ Prompt immagine suggeriti")}</p>
                    <div className="space-y-1">
                      {generatedCopy.image_prompts.map((p, i) => (
                        <button key={i} type="button"
                          onClick={() => { setImagePrompt(p); onGenerateImage(p); }}
                          disabled={isGeneratingImage}
                          className="w-full rounded-lg border bg-white p-2 text-left text-xs hover:bg-slate-50 disabled:opacity-50">
                          <span className="mr-1 font-semibold text-orange-600">{t("Genera →")}</span>{p}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Compliance warnings */}
                {generatedCopy.warnings.length > 0 && (
                  <Alert className="border-amber-200 bg-amber-50">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    <AlertTitle>{t("Compliance")}</AlertTitle>
                    <AlertDescription className="text-xs">{generatedCopy.warnings.join(" · ")}</AlertDescription>
                  </Alert>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* IMAGE AI */}
        <Card className="overflow-hidden">
          <div className="h-0.5 bg-gradient-to-r from-eic-amber to-orange-500" />
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100">
                  <Wand2 className="h-4 w-4 text-amber-600" />
                </div>
                <div>
                  <CardTitle className="text-base">{t("Immagine AI")}</CardTitle>
                  <CardDescription className="text-[11px]">{t("DALL-E · preview inline · salvata in libreria")}</CardDescription>
                </div>
              </div>
              {brief && imagePrompt !== brief ? (
                <button type="button" onClick={() => setImagePrompt(brief)}
                  className="flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 transition hover:bg-amber-100 max-md:text-[11px]">
                  <RefreshCw className="h-2.5 w-2.5" /> {t("Sincronizza")}
                </button>
              ) : brief ? (
                <span className="flex shrink-0 items-center gap-1 rounded-full border border-amber-100 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-600 max-md:text-[11px]">
                  <Check className="h-2.5 w-2.5" /> {t("Sincronizzato")}
                </span>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {/* Aspect ratio visual picker */}
            <div>
              <p className="mb-2 text-xs font-medium text-slate-600">{t("Formato")}</p>
              <div className="grid grid-cols-4 gap-2">
                {ASPECT_RATIOS.map(({ value, rw, rh, label, sub }) => (
                  <button key={value} type="button"
                    onClick={() => setAspectRatio(value)}
                    className={cn(
                      "flex flex-col items-center gap-1.5 rounded-xl border-2 py-2.5 transition",
                      aspectRatio === value
                        ? "border-amber-400 bg-amber-50 shadow-sm"
                        : "border-gray-100 bg-gray-50 hover:border-amber-200"
                    )}>
                    <div className="flex h-7 items-center justify-center">
                      <div
                        className={cn("rounded-[3px] border-2 transition",
                          aspectRatio === value ? "border-amber-500 bg-amber-200" : "border-gray-300 bg-gray-100"
                        )}
                        style={{ width: rw, height: rh }}
                      />
                    </div>
                    <div className="text-center">
                      <p className={cn("text-[11px] font-bold leading-none", aspectRatio === value ? "text-amber-700" : "text-gray-500")}>{label}</p>
                      <p className={cn("mt-0.5 text-[9px] leading-none", aspectRatio === value ? "text-amber-500" : "text-gray-400")}>{sub}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Qualità — visual toggle */}
            <div>
              <p className="mb-2 text-xs font-medium text-slate-600">{t("Qualità")}</p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { value: "standard", label: t("Standard"), price: "~0.04€", desc: t("Veloce") },
                  { value: "hd",       label: "HD",       price: "~0.07€", desc: t("Più nitida") },
                ] as const).map(({ value, label, price, desc }) => (
                  <button key={value} type="button"
                    onClick={() => setImageQuality(value)}
                    className={cn(
                      "flex flex-col items-start rounded-xl border-2 px-3 py-2 text-left transition",
                      imageQuality === value
                        ? "border-amber-400 bg-amber-50"
                        : "border-gray-100 bg-gray-50 hover:border-amber-200"
                    )}>
                    <div className="flex w-full items-center justify-between">
                      <span className={cn("text-sm font-bold", imageQuality === value ? "text-amber-800" : "text-gray-700")}>{label}</span>
                      <span className={cn("text-[11px] font-semibold", imageQuality === value ? "text-amber-600" : "text-gray-400")}>{price}</span>
                    </div>
                    <span className={cn("text-[10px]", imageQuality === value ? "text-amber-500" : "text-gray-400")}>{desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Prompt visivo */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <Label className="text-xs font-medium text-slate-600">{t("Prompt visivo")}</Label>
                <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px] text-slate-500 hover:text-amber-600 max-md:text-[11px]"
                  onClick={() => setImagePrompt(brief)}>
                  <RefreshCw className="mr-1 h-3 w-3" /> {t("Da brief")}
                </Button>
              </div>
              <Textarea
                value={imagePrompt}
                onChange={(e) => setImagePrompt(e.target.value)}
                className="min-h-20 resize-none"
                placeholder={t("Operaio che installa finestre, casa ristrutturata, luce naturale, colori caldi...")}
              />
            </div>

            <Button onClick={() => onGenerateImage(imagePrompt)} disabled={isGeneratingImage || !imagePrompt.trim()} className="w-full bg-amber-500 hover:bg-amber-600 text-white">
              {isGeneratingImage ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {isGeneratingImage ? t("DALL-E sta dipingendo...") : t("Genera immagine")}
            </Button>

            {/* Preview inline dopo generazione */}
            {!isGeneratingImage && !lastGeneratedImage && (
              /* Visual placeholder proporzionale al formato scelto */
              <div className="flex justify-center py-1">
                {(() => {
                  const ratioMap: Record<string, { w: number; h: number }> = {
                    "1:1":  { w: 120, h: 120 },
                    "4:5":  { w: 100, h: 125 },
                    "9:16": { w: 72,  h: 128 },
                    "16:9": { w: 160, h: 90 },
                  };
                  const dim = ratioMap[aspectRatio] ?? { w: 100, h: 125 };
                  return (
                    <div
                      className="relative flex items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50"
                      style={{ width: dim.w, height: dim.h }}>
                      <div className="text-center">
                        <Wand2 className="mx-auto mb-1.5 h-5 w-5 text-amber-300" />
                        <p className="text-[10px] font-medium text-amber-400 max-md:text-[11px]">{aspectRatio}</p>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
            {isGeneratingImage && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-amber-200 bg-amber-50 p-6 text-sm text-amber-700">
                <Loader2 className="h-5 w-5 animate-spin" />
                {t("DALL-E sta dipingendo...")}
              </div>
            )}
            {lastGeneratedImage && !isGeneratingImage && (
              <div className="overflow-hidden rounded-xl border shadow-sm">
                <div className="relative">
                  <img loading="lazy" src={lastGeneratedImage.public_url} alt={t("Immagine generata")} className="w-full object-cover" />
                  <div className="absolute right-2 top-2 flex gap-1">
                    <Badge className="bg-black/60 text-white text-[10px] backdrop-blur-sm max-md:text-[11px]">
                      {lastGeneratedImage.width_px}×{lastGeneratedImage.height_px}
                      {lastGeneratedImage.cost_eur_cents ? ` · ${(lastGeneratedImage.cost_eur_cents / 100).toFixed(3)}€` : ""}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center justify-between bg-slate-50 px-3 py-2">
                  <span className="text-[11px] text-slate-500">{t("✅ Salvata in Libreria asset")}</span>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs"
                      onClick={() => window.open(lastGeneratedImage.public_url, "_blank")}>
                      {t("Apri")}
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0"
                      onClick={() => setLastGeneratedImage(null)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            )}

          </CardContent>
        </Card>
      </div>

      {/* ─── ROW 2: VIDEO AI ─────────────────────────────────────────── */}
      <Card className="overflow-hidden">
        <div className="h-0.5 bg-gradient-to-r from-rose-500 to-pink-500" />
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100">
                <Film className="h-4 w-4 text-rose-600" />
              </div>
              <div>
                <CardTitle className="text-base">{t("Video AI")}</CardTitle>
                <CardDescription className="text-[11px]">{t("Pianifica lo script e genera il video con AI.")}</CardDescription>
              </div>
            </div>
            {/* Tab switcher */}
            <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1">
              <button type="button" onClick={() => setVideoTab("script")}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition",
                  videoTab === "script" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
                )}>
                <Clapperboard className="h-3.5 w-3.5" /> {t("Script")}
              </button>
              <button type="button" onClick={() => setVideoTab("studio")}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition",
                  videoTab === "studio" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
                )}>
                <Sparkles className="h-3.5 w-3.5" /> {t("Genera video")}
              </button>
            </div>
          </div>
          {videoTab === "script" && (
            <div className="mt-1">
              {brief ? (
                <span className="flex w-fit items-center gap-1 rounded-full border border-rose-100 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600 max-md:text-[11px]">
                  <Check className="h-2.5 w-2.5" /> {SEGMENT_LABELS[segment] ?? segment} {t("· Brief attivo")}
                </span>
              ) : (
                <span className="flex w-fit items-center gap-1 rounded-full border border-amber-100 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-600 max-md:text-[11px]">
                  {t("Brief mancante — impostalo in cima")}
                </span>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
        {videoTab === "script" && (<>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Durata")}>
              <div className="flex gap-2">
                {(["15", "30", "60"] as const).map((d) => (
                  <button key={d} type="button"
                    onClick={() => setVideoDuration(d)}
                    className={cn(
                      "flex-1 rounded-lg border py-2 text-sm font-semibold transition",
                      videoDuration === d
                        ? "border-rose-500 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    )}>
                    {d}s
                    <span className="ml-1 text-[10px] font-normal text-slate-400 max-md:text-[11px]">
                      {d === "15" ? t("Stories") : d === "30" ? t("Reels") : t("Feed")}
                    </span>
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t("Stile narrativo")}>
              <Select value={videoStyle} onValueChange={(v) => setVideoStyle(v as VideoScriptStyle)}>
                <SelectTrigger aria-label={t("Stile narrativo")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="problema-soluzione">{t("🔥 Problema → Soluzione")}</SelectItem>
                  <SelectItem value="prima-dopo">{t("✨ Prima → Dopo")}</SelectItem>
                  <SelectItem value="testimonial">{t("💬 Testimonial / Cliente")}</SelectItem>
                  <SelectItem value="offerta-diretta">{t("🎯 Offerta diretta + CTA")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>

          {!brief && (
            <div className="rounded-xl border border-dashed border-orange-200 bg-orange-50 px-3 py-2 text-[11px] text-orange-700">
              {t("Inserisci il brief in cima alla pagina prima di generare lo script.")}
            </div>
          )}

          <Button onClick={onGenerateScript} disabled={isGeneratingScript || !brief.trim()} className="w-full bg-rose-600 hover:bg-rose-700">
            {isGeneratingScript ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}
            {isGeneratingScript ? t("Generazione script...") : t("Genera script video AI")}
          </Button>

          {/* Script output — timeline a scene */}
          {generatedScript && !isGeneratingScript && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge className="bg-rose-600 text-white">{generatedScript.total_duration}</Badge>
                  <Badge variant="outline" className="border-slate-200 text-slate-600">{generatedScript.platform}</Badge>
                  {generatedScript.model_used && (
                    <span className="text-[10px] text-slate-400 max-md:text-[11px]">{generatedScript.model_used}</span>
                  )}
                </div>
                <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px] max-md:text-[11px]" onClick={onGenerateScript} disabled={isGeneratingScript}>
                  <RefreshCw className="mr-1 h-3 w-3" /> {t("Rigenera")}
                </Button>
              </div>

              {/* Hook headline */}
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
                <p className="mb-0.5 text-[10px] font-semibold uppercase text-rose-500 max-md:text-[11px]">{t("🪝 Hook video")}</p>
                <p className="text-sm font-semibold text-rose-900">{generatedScript.hook}</p>
              </div>

              {/* Scene timeline */}
              <div className="space-y-2">
                {generatedScript.scenes.map((scene, i) => (
                  <div key={i} className={cn("rounded-xl border p-3", sceneColors[i % sceneColors.length])}>
                    <div className="mb-2 flex items-center gap-2">
                      <div className="flex h-5 w-5 items-center justify-center rounded-full bg-white/70 text-[10px] font-bold">
                        {scene.scene}
                      </div>
                      <span className="text-xs font-semibold">{scene.label}</span>
                      <Badge variant="outline" className="ml-auto border-current/30 bg-white/50 text-[9px] max-md:text-[11px]">
                        ⏱ {scene.duration_seconds}s
                      </Badge>
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      <div>
                        <p className="mb-0.5 text-[9px] font-bold uppercase opacity-70 max-md:text-[11px]">{t("📺 Testo overlay")}</p>
                        <p className="text-xs font-semibold leading-snug">{scene.overlay_text}</p>
                      </div>
                      <div>
                        <p className="mb-0.5 text-[9px] font-bold uppercase opacity-70 max-md:text-[11px]">{t("🎤 Voiceover")}</p>
                        <p className="text-xs leading-snug opacity-90">{scene.voiceover}</p>
                      </div>
                    </div>
                    {scene.visual_direction && (
                      <div className="mt-1.5 rounded-md border border-white/40 bg-white/30 px-2 py-1">
                        <p className="text-[9px] font-bold uppercase opacity-60 max-md:text-[11px]">{t("🎬 Regia")}</p>
                        <p className="text-[11px] opacity-80">{scene.visual_direction}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* CTA finale */}
              <div className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                <ArrowRightCircle className="h-4 w-4 shrink-0 text-orange-600" />
                <div>
                  <p className="text-[10px] font-semibold uppercase text-orange-500 max-md:text-[11px]">{t("CTA finale")}</p>
                  <p className="text-sm font-semibold text-orange-900">{generatedScript.cta_final}</p>
                </div>
                <Button variant="ghost" size="sm" className="ml-auto h-6 px-2 text-xs"
                  onClick={() => { void navigator.clipboard?.writeText(generatedScript.cta_final); toast.success(t("CTA copiata")); }}>
                  <Copy className="h-3 w-3" />
                </Button>
              </div>

              {/* Copy completo per condividere */}
              <Button variant="outline" size="sm" className="w-full text-xs"
                onClick={() => {
                  const fullScript = [
                    `🎬 SCRIPT VIDEO ${generatedScript.total_duration} — ${generatedScript.platform}`,
                    `🪝 Hook: ${generatedScript.hook}`,
                    "",
                    ...generatedScript.scenes.map(s =>
                      `SCENA ${s.scene} (${s.duration_seconds}s) — ${s.label}\n  📺 Overlay: ${s.overlay_text}\n  🎤 Voiceover: ${s.voiceover}${s.visual_direction ? `\n  🎬 Regia: ${s.visual_direction}` : ""}`
                    ),
                    "",
                    `🎯 CTA finale: ${generatedScript.cta_final}`,
                  ].join("\n");
                  void navigator.clipboard?.writeText(fullScript);
                  toast.success(t("Script completo copiato negli appunti"));
                }}>
                <Copy className="mr-2 h-3.5 w-3.5" /> {t("Copia script completo")}
              </Button>
            </div>
          )}
        </>)}

        {/* ─── TAB: GENERA VIDEO ───────────────────────────────────── */}
        {videoTab === "studio" && (
          <VideoAIStudio
            companyId={companyId}
            libraryImages={mediaLib
              .filter(m => m.kind !== "video" && m.public_url)
              .map(m => ({ id: m.id, name: m.name, public_url: m.public_url! }))}
          />
        )}
        </CardContent>
      </Card>

      {/* ─── ROW 3: LIBRERIA ASSET ───────────────────────────────────── */}
      <Card className="overflow-hidden">
        <div className="h-0.5 bg-gradient-to-r from-slate-300 to-slate-200" />
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100">
                <ImageIcon className="h-4 w-4 text-slate-600" />
              </div>
              <div>
                <CardTitle className="text-base">{t("Libreria asset")}</CardTitle>
                <CardDescription className="text-[11px]">
                  {mediaLib.length === 0
                    ? t("Nessun asset ancora · genera o carica")
                    : t("{n} asset · {n2} AI · {n3} upload", { n: mediaLib.length, n2: mediaLib.filter(m => m.source === "ai_generated").length, n3: mediaLib.filter(m => m.source === "upload").length })}
                </CardDescription>
              </div>
            </div>
            {/* Filtri */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border bg-white p-1">
                <Filter className="ml-1 h-3.5 w-3.5 text-slate-400" />
                {(["all", "image", "video"] as const).map((k) => (
                  <button key={k} type="button"
                    onClick={() => setMediaKindFilter(k)}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-medium transition",
                      mediaKindFilter === k ? "bg-orange-50 text-orange-700 ring-1 ring-orange-200" : "text-slate-500 hover:bg-slate-100"
                    )}>
                    {k === "all" ? t("Tutti") : k === "image" ? t("🖼️ Img") : t("🎬 Video")}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 rounded-lg border bg-white p-1">
                {["all", "1:1", "4:5", "9:16", "16:9"].map((f) => (
                  <button key={f} type="button"
                    onClick={() => setMediaFormatFilter(f)}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-medium transition",
                      mediaFormatFilter === f ? "bg-orange-50 text-orange-700 ring-1 ring-orange-200" : "text-slate-500 hover:bg-slate-100"
                    )}>
                    {f === "all" ? t("Tutti") : f}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Upload compatto */}
          <div className="grid gap-3 lg:grid-cols-2">
            <AdMediaUploader
              companyId={companyId}
              onUploaded={(media) => {
                toast.success(t("Immagine salvata in libreria"), { description: media.public_url ? t("Pronta da usare nelle campagne.") : undefined });
                qc.invalidateQueries({ queryKey: ["ad-media-library", companyId] });
              }}
            />
            <AdVideoUploader
              companyId={companyId}
              onUploaded={(media) => {
                toast.success(t("Video salvato in libreria"), { description: media.public_url ? t("Pronto da usare nelle campagne.") : undefined });
                qc.invalidateQueries({ queryKey: ["ad-media-library", companyId] });
              }}
            />
          </div>
          {/* Media grid */}
          {mediaLib.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-slate-50 p-10 text-center">
              <ImageIcon className="mx-auto mb-2 h-6 w-6 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700">{t("Libreria vuota")}</p>
              <p className="mt-1 text-xs text-slate-500">
                {t("Genera un'immagine AI o carica un video per iniziare.")}
              </p>
            </div>
          ) : filteredMedia.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-slate-50 p-8 text-center">
              <Filter className="mx-auto mb-2 h-5 w-5 text-slate-400" />
              <p className="text-sm font-medium text-slate-500">{t("Nessun asset con questi filtri.")}</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredMedia.map((m) => {
                const isVideo = m.kind === "video";
                return (
                  <div key={m.id} className="group overflow-hidden rounded-xl border bg-white transition hover:shadow-md">
                    <div className="relative aspect-square bg-slate-100">
                      {isVideo && m.public_url ? (
                        <>
                          <video
                            src={m.public_url}
                            poster={m.thumbnail_url ?? undefined}
                            className="h-full w-full object-cover"
                            preload="metadata"
                            muted
                            playsInline
                            onMouseEnter={(e) => { void (e.currentTarget as HTMLVideoElement).play(); }}
                            onMouseLeave={(e) => { (e.currentTarget as HTMLVideoElement).pause(); }}
                          />
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                            <div className="rounded-full bg-white/90 p-2 shadow-md">
                              <Play className="h-4 w-4 fill-slate-900 text-slate-900" />
                            </div>
                          </div>
                        </>
                      ) : m.public_url ? (
                        <img src={m.public_url} alt={m.name} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full items-center justify-center">
                          <ImageIcon className="h-8 w-8 text-slate-300" />
                        </div>
                      )}
                      {/* Overlay azioni al hover */}
                      <div className="absolute inset-0 flex items-end justify-end gap-1 p-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button type="button"
                                onClick={() => m.public_url && window.open(m.public_url, "_blank")}
                                className="rounded-md bg-white/90 p-1 shadow-sm hover:bg-white">
                                <ArrowRightCircle className="h-3.5 w-3.5 text-slate-700" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>{t("Apri originale")}</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button type="button"
                                onClick={() => void deleteMedia(m.id)}
                                className="rounded-md bg-white/90 p-1 shadow-sm hover:bg-red-50">
                                <Trash2 className="h-3.5 w-3.5 text-red-500" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>{t("Elimina")}</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </div>
                    <div className="p-2">
                      <p className="truncate text-xs font-semibold text-slate-900">{m.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Badge variant="outline"
                          className={cn("text-[9px]",
                            m.source === "ai_generated"
                              ? "border-violet-200 bg-violet-50 text-violet-700"
                              : "border-slate-200 bg-slate-50 text-slate-600")}>
                          {m.source === "ai_generated" ? t("✨ AI") : t("⬆️ Upload")}
                        </Badge>
                        <Badge variant="outline"
                          className={cn("text-[9px]",
                            isVideo
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-blue-200 bg-blue-50 text-blue-700")}>
                          {isVideo ? "🎬" : "🖼️"}
                        </Badge>
                        {m.aspect_ratio && (
                          <Badge variant="outline" className="text-[9px] text-slate-500 max-md:text-[11px]">{m.aspect_ratio}</Badge>
                        )}
                        {m.width_px && m.height_px && (
                          <span className="text-[9px] text-slate-400 max-md:text-[11px]">{m.width_px}×{m.height_px}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function CreativeQaPanel({
  score,
  items,
  imageAssetsCount,
  videoAssetsCount,
}: {
  score: number;
  items: Array<{ label: string; ok: boolean; detail: string }>;
  imageAssetsCount: number;
  videoAssetsCount: number;
}) {
  const t = useT();
  const missing = items.filter((item) => !item.ok);
  const scoreTone =
    score >= 80
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : score >= 50
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-slate-200 bg-white text-slate-600";

  return (
    <Card className="border-slate-200 bg-white">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              {t("QA creativo advertiser")}
            </CardTitle>
            <CardDescription className="text-xs">
              {t("Controllo finale per evitare campagne con pochi angoli, asset incompleti o formati deboli.")}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={cn("font-semibold", scoreTone)}>
              {score}/100
            </Badge>
            <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">{t("{imageAssetsCount} immagini", { imageAssetsCount: String(imageAssetsCount ?? "") })}</Badge>
            <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">{t("{videoAssetsCount} video", { videoAssetsCount: String(videoAssetsCount ?? "") })}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 md:grid-cols-5">
          {items.map((item) => (
            <div
              key={item.label}
              className={cn(
                "rounded-lg border p-3",
                item.ok ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50",
              )}
            >
              <div className="flex items-center gap-2">
                {item.ok ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                )}
                <p className="text-xs font-semibold text-slate-900">{item.label}</p>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{item.detail}</p>
            </div>
          ))}
        </div>
        {missing.length > 0 && (
          <Alert className="border-amber-200 bg-amber-50">
            <AlertTriangle className="h-4 w-4 text-amber-700" />
            <AlertTitle className="text-sm">{t("Ultimi gap creativi")}</AlertTitle>
            <AlertDescription className="text-xs">
              {missing.map((item) => item.label).join(", ")}{t(". Prima del live conviene chiudere questi punti o tenere budget basso in test.")}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

interface AdMediaItem {
  id: string;
  name: string;
  public_url: string | null;
  thumbnail_url: string | null;
  kind: string;
  aspect_ratio: string | null;
  source: string;
  ai_prompt: string | null;
  tags: string[];
  created_at: string;
  width_px: number | null;
  height_px: number | null;
}

type CopyGenResult = {
  copy_variants: string[];
  hooks: string[];
  cta_suggestions: string[];
  image_prompts: string[];
  warnings: string[];
  model_used?: string;
  cost_eur_cents?: number;
};

function AudiencesTab({ onUseInWizard }: { onUseInWizard?: () => void }) {
  const t = useT();
  const audiences = [
    {
      step: 1,
      name: "Freddo locale Advantage+",
      strategy: "advantage_plus" as const,
      zone: "Provincia + 20/30 km",
      age: "28-65",
      signals: "Ristrutturazione casa, infissi, bagno, detrazioni, risparmio energetico",
      excludes: "clienti chiusi, lead duplicati, aree fuori raggio",
      use: "Lascia che l'algoritmo impari da solo. Pubblico di partenza per ogni nuova campagna.",
      when: "Parti sempre da qui",
      recommended: true,
      // come si usa nel wizard
      wizardAuto: true,
      wizardNote: "Incluso automaticamente in ogni nuova campagna come primo gruppo annunci.",
      wizardPath: "Crea campagna → Gruppi → Strategia: Advantage+",
      ctaLabel: "Crea campagna con questo pubblico",
      color: { card: "border-blue-200", bg: "bg-blue-50/30", icon: "bg-blue-100 text-blue-700", step: "bg-blue-600", cta: "bg-blue-600 hover:bg-blue-700 text-white", wizard: "bg-blue-50 border-blue-100 text-blue-700" },
    },
    {
      step: 2,
      name: "Manuale alta intenzione",
      strategy: "manual" as const,
      zone: "Raggio sopralluoghi",
      age: "35-65",
      signals: "Mutuo, nuova casa, interior design, arredo bagno, fotovoltaico",
      excludes: "studenti, affittuari se non target, comuni non serviti",
      use: "Quando vuoi scegliere tu chi vede l'annuncio. Più controllo, meno volume.",
      when: "Dopo 2-3 settimane di dati",
      recommended: false,
      wizardAuto: false,
      wizardNote: "Si aggiunge manualmente: crea un nuovo AdSet e scegli 'Manuale controllato'.",
      wizardPath: "Crea campagna → Aggiungi gruppo → Strategia: Manuale",
      ctaLabel: "Aggiungi a una campagna",
      color: { card: "border-violet-200", bg: "bg-violet-50/30", icon: "bg-violet-100 text-violet-700", step: "bg-violet-600", cta: "bg-violet-600 hover:bg-violet-700 text-white", wizard: "bg-violet-50 border-violet-100 text-violet-700" },
    },
    {
      step: 3,
      name: "Retargeting caldo",
      strategy: "retargeting" as const,
      zone: "Stessa zona operativa",
      age: "18-65",
      signals: "Visitatori sito, video viewers, engagement pagina, lead aperti CRM",
      excludes: "commesse vinte, preventivi già accettati, spam",
      use: "Mostra l'annuncio a chi ti conosce già. Costo per lead molto più basso.",
      when: "Con 200+ interazioni/mese sulla pagina",
      recommended: false,
      wizardAuto: true,
      wizardNote: "Incluso automaticamente come secondo gruppo nelle nuove campagne.",
      wizardPath: "Crea campagna → Gruppi → Strategia: Retargeting",
      ctaLabel: "Crea campagna con questo pubblico",
      color: { card: "border-orange-200", bg: "bg-orange-50/30", icon: "bg-orange-100 text-orange-700", step: "bg-orange-500", cta: "bg-orange-500 hover:bg-orange-600 text-white", wizard: "bg-orange-50 border-orange-100 text-orange-700" },
    },
    {
      step: 4,
      name: "Lookalike clienti migliori",
      strategy: "lookalike" as const,
      zone: "Provincia/regione",
      age: "25-65",
      signals: "Clienti chiusi con margine buono, commesse sopra media, preventivi accettati",
      excludes: "clienti esistenti e lead recenti",
      use: "Meta trova nuovi clienti simili ai tuoi migliori. Richiede dati storici puliti.",
      when: "Con almeno 50 clienti nel CRM",
      recommended: false,
      wizardAuto: false,
      wizardNote: "Si aggiunge manualmente. Richiede almeno 50 clienti nel CRM per funzionare.",
      wizardPath: "Crea campagna → Aggiungi gruppo → Strategia: Lookalike",
      ctaLabel: "Aggiungi a una campagna",
      color: { card: "border-emerald-200", bg: "bg-emerald-50/30", icon: "bg-emerald-100 text-emerald-700", step: "bg-emerald-600", cta: "bg-emerald-600 hover:bg-emerald-700 text-white", wizard: "bg-emerald-50 border-emerald-100 text-emerald-700" },
    },
  ];

  return (
    <div className="space-y-5">

      {/* ─── Come funziona concretamente ──────────────────────────── */}
      <Card className="border-slate-200 bg-white">
        <CardContent className="pt-5 pb-5">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t("Come funziona nel sistema")}</p>
          <p className="mb-4 text-base font-semibold text-slate-900">
            {t("I pubblici qui sotto sono configurazioni pronte da usare nel wizard campagne.")}
          </p>
          {/* 3 passi concreti */}
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { n: "1", icon: "👆", title: t("Scegli il pubblico"), body: t("Usa la scheda qui sotto che corrisponde alla tua fase.") },
              { n: "2", icon: "🧙", title: t("Clicca Crea campagna"), body: t("Il wizard si apre. Freddo + Retargeting sono già pre-impostati.") },
              { n: "3", icon: "🎯", title: t("Meta gestisce il targeting"), body: t("Nel passo Gruppi trovi la strategia già selezionata e personalizzabile.") },
            ].map((s) => (
              <div key={s.n} className="flex gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-bold text-slate-700">{s.n}</div>
                <div>
                  <p className="text-[11px] font-bold text-slate-800">{s.icon} {s.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{s.body}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
              <Check className="h-3 w-3" /> {t("Freddo + Retargeting: automatici in ogni nuova campagna")}
            </span>
            <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">
              {t("+ Manuale + Lookalike: si aggiungono manualmente")}
            </span>
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200 bg-white">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("Meta e Google: pubblici diversi")}</CardTitle>
          <CardDescription>
            {t("Meta lavora meglio con segnali larghi e creatività; Google deve partire da intenzione, keyword, località e conversioni CRM.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-700" />
              <p className="text-sm font-semibold text-blue-950">{t("Meta: audience signals")}</p>
            </div>
            <div className="grid gap-2 text-xs text-slate-700">
              <p><strong>{t("Base:")}</strong> {t("Advantage+ Audience con zona, lingua ed esclusioni business.")}</p>
              <p><strong>{t("Segmenti:")}</strong> {t("retargeting, engagement, visitatori sito, lead CRM non chiusi.")}</p>
              <p><strong>{t("Decisione:")}</strong> {t("scala solo se CPL, qualita lead e risposta commerciale restano sani.")}</p>
            </div>
          </div>
          <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Search className="h-4 w-4 text-amber-700" />
              <p className="text-sm font-semibold text-amber-950">{t("Google: intento, keyword e segnali")}</p>
            </div>
            <div className="grid gap-2 text-xs text-slate-700">
              <p><strong>{t("Search:")}</strong> {t("gruppi keyword per servizio, match type controllati e negative keyword.")}</p>
              <p><strong>{t("PMax:")}</strong> {t("audience signals da clienti migliori, lead qualificati e zone servibili.")}</p>
              <p><strong>{t("Conversioni:")}</strong> {t("importa appuntamento fissato, vendita vinta e valore commessa dal CRM.")}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ─── Audience cards ────────────────────────────────────────── */}
      <div className="grid gap-4 lg:grid-cols-2">
        {audiences.map((audience) => (
          <Card key={audience.name} className={cn("overflow-hidden", audience.color.card, audience.color.bg)}>
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3">
                  <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold", audience.color.icon)}>
                    {audience.step}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">{audience.name}</CardTitle>
                      {audience.recommended && (
                        <Badge className="bg-blue-600 text-white text-[10px] max-md:text-[11px]">{t("⭐ Inizia qui")}</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{audience.use}</p>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <MiniStat label={t("Località")} value={audience.zone} />
                <MiniStat label={t("Età")} value={audience.age} />
              </div>
              <div className="rounded-lg bg-white/70 p-3">
                <p className="text-[11px] text-slate-500">{t("Segnali / interessi")}</p>
                <p className="mt-0.5 text-xs font-medium text-slate-900">{audience.signals}</p>
              </div>
              <div className="rounded-lg bg-amber-50 p-2.5">
                <p className="text-[11px] text-amber-700">{t("Escludi")}</p>
                <p className="mt-0.5 text-xs font-medium text-amber-900">{audience.excludes}</p>
              </div>

              {/* ─── NEL WIZARD ─────────────────────────────────── */}
              <div className={cn("rounded-xl border p-3 space-y-1.5", audience.color.wizard)}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-wide opacity-70 max-md:text-[11px]">{t("Nel wizard")}</p>
                  {audience.wizardAuto
                    ? <span className="flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold max-md:text-[11px]"><Check className="h-2.5 w-2.5" /> {t("Automatico")}</span>
                    : <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold max-md:text-[11px]">{t("+ Manuale")}</span>
                  }
                </div>
                <p className="text-[11px] font-medium leading-snug">{audience.wizardNote}</p>
                <div className="flex items-center gap-1 opacity-60">
                  <ChevronRight className="h-3 w-3" />
                  <p className="text-[10px] font-mono max-md:text-[11px]">{audience.wizardPath}</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 rounded-lg border border-dashed border-current/20 bg-white/50 px-3 py-2 text-[11px] text-slate-500">
                <Info className="h-3.5 w-3.5 shrink-0" />
                <span>{t("Quando:")} <strong className="text-slate-700">{audience.when}</strong></span>
              </div>

              <Button
                className={cn("w-full", audience.color.cta)}
                onClick={() => {
                  try { sessionStorage.setItem("audiencePreset", audience.strategy); } catch { /* ignore */ }
                  if (onUseInWizard) {
                    onUseInWizard();
                    toast.success(t("Pubblico \"{name}\" pronto", { name: String(audience.name ?? "") }), {
                      description: audience.wizardAuto
                        ? t("Il wizard si apre con questo pubblico già configurato nel gruppo annunci.")
                        : t("Nel wizard: aggiungi un nuovo gruppo e scegli questa strategia."),
                    });
                  }
                }}
              >
                {audience.ctaLabel}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

/**
 * CampaignDetailEditor — vista di dettaglio per una bozza locale.
 *
 * Permette di vedere e modificare velocemente:
 *  • Configurazione campagna (nome, obiettivo, offerta, budget, zona, modulo)
 *  • Ad Set (lista editable con tutti i campi)
 *  • Ads / copy + creatività
 *  • Performance (placeholder finché la pubblicazione live non è attiva)
 *
 * Per modifiche profonde (ricostruzione completa template, regenera copy AI)
 * c'è il pulsante "Modifica completa" che riapre il wizard pre-fillato.
 */
function CampaignDetailEditor({
  draft,
  companyName,
  companyId,
  onUpdate,
  onCreateVariant,
}: {
  draft: LocalCampaignDraft;
  companyName: string;
  companyId?: string;
  onUpdate: (state: BuilderState) => void;
  onEditFull: () => void;
  onCreateVariant?: (variantState: BuilderState) => Promise<void>;
}) {
  const t = useT();
  const [abTestOpen, setAbTestOpen] = useState(false);
  const baseState = draft.builderState ?? DEFAULT_BUILDER;
  const [state, setState] = useState<BuilderState>(baseState);
  const [activeTab, setActiveTab] = useState<"panoramica" | "adsets" | "ads" | "leads" | "performance">("panoramica");
  const readiness = getReadinessScore(state);
  const { generateCopy, isGeneratingCopy } = useAdsAi(companyId);
  const dirty = useMemo(() => JSON.stringify(state) !== JSON.stringify(baseState), [state, baseState]);

  const save = () => {
    onUpdate(state);
    toast.success(t("Modifiche salvate"), { description: t("{name} aggiornata.", { name: String(state.name ?? "") }) });
  };

  const resetChanges = () => setState(baseState);

  const update = <K extends keyof BuilderState>(key: K, value: BuilderState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const updateAdSet = <K extends keyof CampaignAdSet>(id: string, key: K, value: CampaignAdSet[K]) => {
    setState((prev) => ({
      ...prev,
      adSets: prev.adSets.map((adSet) => (adSet.id === id ? { ...adSet, [key]: value } : adSet)),
    }));
  };

  const addAdSet = () => {
    setState((prev) => ({
      ...prev,
      adSets: [
        ...prev.adSets,
        {
          id: `adset-${Date.now()}`,
          name: `Pubblico test ${prev.adSets.length + 1}`,
          angle: "Nuovo angolo da validare",
          audienceStrategy: prev.adSets.length >= 2 ? "lookalike" : "manual",
          zone: prev.zone,
          radiusKm: prev.radiusKm,
          dailyBudget: 8,
          minDailyBudget: 6,
          maxDailyBudget: 14,
          audience: prev.interests,
          excludedAudiences: "Clienti già chiusi, lead duplicati, pubblico non lavorabile",
          ageRange: `${prev.ageMin}-${prev.ageMax}`,
          gender: prev.gender,
          languages: prev.languages,
          optimizationEvent: "qualified_lead",
          placementStrategy: "Feed, Story e Reels con creatività coerenti",
        },
      ],
    }));
  };

  const removeAdSet = (id: string) => {
    setState((prev) => ({ ...prev, adSets: prev.adSets.filter((a) => a.id !== id) }));
  };

  const updateCreative = <K extends keyof CampaignCreative>(id: string, key: K, value: CampaignCreative[K]) => {
    setState((prev) => ({
      ...prev,
      creatives: prev.creatives.map((creative) =>
        creative.id === id ? { ...creative, [key]: value } : creative,
      ),
    }));
  };

  const addCreative = (format: CreativeFormat, angle?: CreativeAngle) => {
    const labels: Record<CreativeFormat, string> = {
      image: "Nuova immagine",
      video: "Nuovo video",
      carousel: "Nuovo carosello",
      story: "Nuova story/reel",
    };
    setState((prev) => ({
      ...prev,
      creatives: [
        ...prev.creatives,
        angle
          ? { ...buildCreativeFromAngle(angle, prev.copyBrief || prev.offer, prev.imagePrompt), id: `creative-${angle}-${Date.now()}` }
          : {
              id: `creative-${format}-${Date.now()}`,
              format,
              title: labels[format],
              hook: "Hook da testare",
              goal: "Capire se questo formato porta lead piu qualificati.",
              prompt:
                format === "carousel"
                  ? `Carosello per ${prev.copyBrief}: problema, errore comune, soluzione, prova, CTA.`
                  : `${labels[format]} per ${prev.copyBrief}: mostra problema, risultato e invito a richiedere preventivo.`,
            },
      ],
    }));
  };

  const removeCreative = (id: string) => {
    setState((prev) => ({ ...prev, creatives: prev.creatives.filter((c) => c.id !== id) }));
  };

  return (
    <div className="space-y-5">
      {/* Sticky action bar visibile solo se ci sono modifiche non salvate */}
      {dirty && (
        <div className="sticky top-4 z-20 flex flex-col gap-3 rounded-2xl border-2 border-orange-300 bg-orange-50 p-3 shadow-md sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span className="font-semibold text-orange-900">{t("Modifiche non salvate")}</span>
            <span className="text-orange-700">{t("— ricordati di salvare prima di uscire.")}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={resetChanges}>
              <X className="h-4 w-4" />
              {t("Annulla")}
            </Button>
            <Button size="sm" onClick={save}>
              <Check className="h-4 w-4" />
              {t("Salva modifiche")}
            </Button>
          </div>
        </div>
      )}

      {/* KPI panoramica bozza */}
      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiItem
            icon={BadgeEuro}
            tone="blue"
            label={t("Budget/giorno")}
            value={formatEuro(getCampaignDailyBudget(state) * 100)}
            detail={budgetModeLabel(state.budgetMode)}
          />
          <KpiItem
            icon={Target}
            tone="orange"
            label={t("CPL target")}
            value={state.targetCpl ? formatEuro(state.targetCpl * 100) : "—"}
            detail={`Opp target ${state.targetOpportunityRate}%`}
          />
          <KpiItem
            icon={Users}
            tone="violet"
            label={t("Ad Set")}
            value={String(state.adSets.length)}
            detail={t("{n} creatività · {annunci} ads matrice", { n: state.creatives.length, annunci: getAdMatrixSize(state) })}
          />
          {/* Prontezza con tono verde (score positivo) — coerente con readiness banner */}
          <KpiItem
            icon={ShieldCheck}
            tone="green"
            label={t("Prontezza")}
            value={`${readiness.score}/100`}
            detail={`${readiness.passed}/${readiness.total} controlli OK`}
          />
        </CardContent>
      </Card>

      {/* Action bar: A/B test + save */}
      <div className="flex flex-wrap justify-between gap-2">
        {onCreateVariant && (
          <Button
            variant="outline"
            onClick={() => setAbTestOpen(true)}
            className="border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100"
          >
            <Sparkles className="h-4 w-4" />
            {t("Crea variante A/B")}
          </Button>
        )}
        {dirty && (
          <Button onClick={save}>
            <Check className="h-4 w-4" />
            {t("Salva modifiche")}
          </Button>
        )}
      </div>

      {/* Dialog A/B test */}
      {onCreateVariant && (
        <ABTestDialog
          open={abTestOpen}
          onOpenChange={setAbTestOpen}
          originalName={state.name}
          originalDailyBudget={state.dailyBudget}
          onConfirm={async ({ variable, variant_name, description, new_value }) => {
            // Costruisci il variantState con la modifica
            const variantState: BuilderState = { ...state, name: variant_name };
            if (variable === "budget" && typeof new_value === "number") {
              variantState.dailyBudget = new_value;
            } else if (variable === "optimization_event" && typeof new_value === "string") {
              variantState.adSets = variantState.adSets.map((a) => ({
                ...a,
                optimizationEvent: new_value as CampaignAdSet["optimizationEvent"],
              }));
            }
            // Aggiungi note al copyBrief per documentare l'intent del test
            variantState.copyBrief = `[A/B TEST — variabile: ${variable}] ${description}\n\n${variantState.copyBrief}`;
            await onCreateVariant(variantState);
            setAbTestOpen(false);
            toast.success(t("Variante A/B creata"), {
              description: t("{variant_name} è ora in bozza. Personalizza la variabile testata.", { variant_name: String(variant_name ?? "") }),
            });
          }}
        />
      )}

      {/* Sub-tabs per le 5 aree di gestione — su mobile scrollable orizzontale */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
        <div className="-mx-4 overflow-x-auto pb-2 sm:mx-0">
          <TabsList className="inline-flex w-auto min-w-full px-4 sm:grid sm:px-0 sm:max-w-2xl sm:grid-cols-5">
            <TabsTrigger value="panoramica" className="gap-2 whitespace-nowrap">
              <FileText className="h-4 w-4" />
              <span className="hidden xs:inline sm:inline">{t("Campagna")}</span>
              <span className="xs:hidden sm:hidden">{t("Camp.")}</span>
            </TabsTrigger>
            <TabsTrigger value="adsets" className="gap-2 whitespace-nowrap">
              <Target className="h-4 w-4" />
              {t("Ad Set (")}{state.adSets.length})
            </TabsTrigger>
            <TabsTrigger value="ads" className="gap-2 whitespace-nowrap">
              <ImageIcon className="h-4 w-4" />
              {t("Ads (")}{state.creatives.length})
            </TabsTrigger>
            <TabsTrigger value="leads" className="gap-2 whitespace-nowrap">
              <Users className="h-4 w-4" />
              Lead
            </TabsTrigger>
            <TabsTrigger value="performance" className="gap-2 whitespace-nowrap">
              <TrendingUp className="h-4 w-4" />
              <span className="hidden xs:inline">{t("Performance")}</span>
              <span className="xs:hidden">{t("Perf.")}</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* CAMPAGNA */}
        <TabsContent value="panoramica" className="mt-4">
          <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t("Configurazione campagna")}</CardTitle>
                <CardDescription>
                  {t("Nome, obiettivo, offerta, budget. Per cambiare il template di partenza usa il wizard completo.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={t("Nome campagna")}>
                    <Input aria-label={t("Nome campagna")} value={state.name} onChange={(e) => update("name", e.target.value)} />
                  </Field>
                  <Field label={t("Obiettivo")}>
                    <Select value={state.objective} onValueChange={(v) => update("objective", v)}>
                      <SelectTrigger aria-label={t("Obiettivo")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="OUTCOME_LEADS">{t("Richieste preventivo")}</SelectItem>
                        <SelectItem value="OUTCOME_TRAFFIC">{t("Visite al sito")}</SelectItem>
                        <SelectItem value="OUTCOME_AWARENESS">{t("Farti conoscere")}</SelectItem>
                        <SelectItem value="OUTCOME_ENGAGEMENT">{t("Messaggi e interazioni")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field label={t("Offerta / motivo per lasciare il contatto")}>
                  <Textarea aria-label={t("Offerta / motivo per lasciare il contatto")}
                    value={state.offer}
                    onChange={(e) => update("offer", e.target.value)}
                    className="min-h-20"
                  />
                </Field>
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label={t("Zona")}>
                    <Input aria-label={t("Zona")} value={state.zone} onChange={(e) => update("zone", e.target.value)} />
                  </Field>
                  <Field label={t("Raggio km")}>
                    <Input aria-label={t("Raggio km")}
                      type="number"
                      min={1}
                      max={80}
                      value={state.radiusKm}
                      onChange={(e) => update("radiusKm", Number(e.target.value || 0))}
                    />
                  </Field>
                  <Field label={t("Budget campagna (€/giorno)")}>
                    <Input aria-label={t("Budget campagna (€/giorno)")}
                      type="number"
                      min={5}
                      max={500}
                      value={state.dailyBudget}
                      onChange={(e) => update("dailyBudget", Number(e.target.value || 0))}
                    />
                  </Field>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={t("Privacy URL")}>
                    <Input aria-label={t("Privacy URL")}
                      value={state.privacyUrl}
                      onChange={(e) => update("privacyUrl", e.target.value)}
                      placeholder="https://..."
                    />
                  </Field>
                  <Field label={t("Landing URL")}>
                    <Input aria-label={t("Landing URL")}
                      value={state.landingUrl}
                      onChange={(e) => update("landingUrl", e.target.value)}
                      placeholder="https://..."
                    />
                  </Field>
                </div>
                <Field label={t("Campi modulo lead")}>
                  <Textarea aria-label={t("Campi modulo lead")}
                    value={state.requiredFields}
                    onChange={(e) => update("requiredFields", e.target.value)}
                    className="min-h-20"
                  />
                </Field>
                <Field label={t("Domanda di qualificazione")}>
                  <Input aria-label={t("Domanda di qualificazione")}
                    value={state.qualityQuestion}
                    onChange={(e) => update("qualityQuestion", e.target.value)}
                  />
                </Field>
                <Field label={t("Follow-up dopo il lead")}>
                  <Textarea aria-label={t("Follow-up dopo il lead")}
                    value={state.followUp}
                    onChange={(e) => update("followUp", e.target.value)}
                    className="min-h-20"
                  />
                </Field>
              </CardContent>
            </Card>

            <Card className="h-fit xl:sticky xl:top-20">
              <CardHeader>
                <CardTitle className="text-base">{t("Anteprima esperienza cliente")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-hidden rounded-2xl border bg-white shadow-sm">
                  <div className="flex items-center gap-3 border-b p-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                      {companyName.trim().charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{companyName}</p>
                      <p className="text-xs text-slate-500">{t("Sponsorizzato")}</p>
                    </div>
                  </div>
                  <div className="p-3">
                    <p className="text-sm leading-relaxed text-slate-900">
                      {state.copyVariants[0] || state.offer}
                    </p>
                  </div>
                  <div className="flex aspect-[4/3] items-center justify-center bg-gradient-to-br from-slate-800 to-orange-500 text-white">
                    <div className="text-center">
                      <ImageIcon className="mx-auto mb-2 h-8 w-8" />
                      <p className="text-sm font-semibold">{t("Creatività AI")}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t p-3">
                    <div>
                      <p className="text-sm font-semibold">{state.name}</p>
                      <p className="text-xs text-slate-500">{objectiveLabel(state.objective)}</p>
                    </div>
                    <Button size="sm" variant="secondary">
                      {t("Richiedi preventivo")}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* AD SET */}
        <TabsContent value="adsets" className="mt-4">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-lg">{t("Ad Set / Gruppi pubblico")}</CardTitle>
                  <CardDescription>
                    {t("Ogni ad set è un pubblico testato separatamente. Mantieni 2-4 ad set per leggibilità dei risultati.")}
                  </CardDescription>
                </div>
                <Button onClick={addAdSet}>
                  <Plus className="h-4 w-4" />
                  {t("Nuovo ad set")}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <AdSetPlanner
                adSets={state.adSets}
                totalBudget={getCampaignDailyBudget(state)}
                onAdd={addAdSet}
                onRemove={removeAdSet}
                onUpdate={updateAdSet}
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ADS / CREATIVITÀ */}
        <TabsContent value="ads" className="mt-4">
          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t("Copy varianti")}</CardTitle>
                <CardDescription>
                  {t("Ogni variante diventa un annuncio separato. Mantieni almeno 3 varianti per testare angoli diversi.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {state.copyVariants.map((copy, index) => (
                  <Field key={`copy-${index}`} label={t("Copy {index}", { index: index + 1 })}>
                    <Textarea
                      value={copy}
                      onChange={(e) => {
                        const next = [...state.copyVariants];
                        next[index] = e.target.value;
                        update("copyVariants", next);
                      }}
                      className="min-h-20"
                    />
                  </Field>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const next = [...state.copyVariants, "Nuova variante copy da personalizzare."];
                      update("copyVariants", next);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    {t("Aggiungi variante")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isGeneratingCopy}
                    onClick={async () => {
                      const aiResult = await generateCopy({
                        brief: state.copyBrief || state.offer || "campagna edilizia",
                        segment: state.templateId,
                        zone: state.zone,
                        offer: state.offer,
                        variants: 5,
                      });
                      if (aiResult?.copy_variants && aiResult.copy_variants.length > 0) {
                        update("copyVariants", aiResult.copy_variants);
                        const cost = aiResult.cost_eur_cents
                          ? ` (${(aiResult.cost_eur_cents / 100).toFixed(3)}€)`
                          : "";
                        toast.success(t("Copy rigenerati con AI{cost}", { cost: String(cost ?? "") }));
                      } else {
                        // Fallback locale
                        update("copyVariants", buildCopyVariants(state));
                      }
                    }}
                  >
                    {isGeneratingCopy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    {isGeneratingCopy ? t("AI in elaborazione...") : t("Rigenera con AI")}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t("Creatività")}</CardTitle>
                <CardDescription>
                  {t("Mix di formati per capire cosa fa il lead più qualificato.")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CreativeMixPlanner
                  creatives={state.creatives}
                  onAdd={addCreative}
                  onRemove={removeCreative}
                  onUpdate={updateCreative}
                />
                <div className="mt-4">
                  <Field label={t("Prompt immagine principale")}>
                    <Textarea aria-label={t("Prompt immagine principale")}
                      value={state.imagePrompt}
                      onChange={(e) => update("imagePrompt", e.target.value)}
                      className="min-h-24"
                    />
                  </Field>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* PERFORMANCE — placeholder until live publishing is enabled */}
        <TabsContent value="leads" className="mt-4">
          <LeadsListPanel
            companyId={companyId}
            platform={state.platform}
            metaCampaignId={draft.metaCampaignId}
            googleCampaignId={draft.googleCampaignId}
          />
        </TabsContent>

        <TabsContent value="performance" className="mt-4">
          <div className="space-y-4">
            <AdsCrmAttributionPanel
              companyId={companyId}
              campaign={{
                id: draft.id,
                name: state.name || draft.name,
                platform: state.platform,
                metaCampaignId: draft.metaCampaignId,
                googleCampaignId: draft.googleCampaignId,
                spentCents: 0,
                targetCplCents: state.targetCpl * 100,
                createdAt: draft.createdAt,
                builderState: {
                  name: state.name,
                  landingUrl: state.landingUrl,
                  targetCpl: state.targetCpl,
                },
              }}
            />
            {state.platform === "google" ? (
              <GoogleCampaignPerformancePanel
                campaignName={state.name || draft.name}
                googleCampaignId={draft.googleCampaignId}
              />
            ) : (
              <PerformancePanel
                companyId={companyId}
                campaignId={draft.metaCampaignId ?? draft.id}
                targetCplCents={state.targetCpl * 100}
              />
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SettingsTab({
  meta,
  google,
  companyId,
  pixelConfig,
}: {
  meta: ReturnType<typeof useMetaConnection>;
  google: ReturnType<typeof useGoogleAdsConnection>;
  companyId?: string;
  pixelConfig: MetaConversionPixelRow | null | undefined;
}) {
  const t = useT();
  /**
   * La lista di controllo contiene solo cose che il sistema sa verificare.
   *
   * Prima erano venti voci e cinque non potevano diventare verdi in nessun
   * modo — «roadmap», «da completare nel wizard», il Pixel scritto a mano
   * come «da collegare» anche quando era già attivo. Il punteggio restava
   * fermo a 9 su 20 per sempre e non diceva più niente a nessuno. I
   * suggerimenti che non sono verificabili stanno sotto, senza contatore.
   */
  const pixelMesso = Boolean(pixelConfig?.pixel_id);
  const pixelProvato = Boolean(
    pixelConfig?.last_event_at ||
      (pixelConfig?.pixel_events_last_24h ?? 0) > 0 ||
      (pixelConfig?.capi_events_last_24h ?? 0) > 0,
  );
  const googleInUso = google.integration?.status === "connected" || google.accounts.length > 0;

  const setupBlocks = [
    {
      title: t("Facebook e Instagram"),
      icon: "🔗",
      body: t("Account, pagina e misurazione: servono per pubblicare."),
      items: [
        { label: t("Account Meta collegato"), ok: meta.integration?.status === "connected", detail: meta.integration?.status === "connected" ? t("collegato") : t("non collegato"), action: { label: t("Collega"), href: "/azienda/impostazioni/lead-forms" } },
        { label: t("Conto pubblicitario scelto"), ok: meta.selectedAdAccounts.length === 1, detail: meta.selectedAdAccounts[0]?.asset_name ?? (meta.adAccounts.length === 0 ? t("nessun conto trovato") : t("{n} conti, scegline uno", { n: meta.adAccounts.length })), action: meta.adAccounts.length === 0 ? { label: t("Crea su Meta"), href: "https://www.facebook.com/adsmanager/", external: true } : { label: t("Scegli"), href: "/azienda/impostazioni/lead-forms" } },
        { label: t("Pagina Facebook"), ok: meta.pages.length > 0, detail: meta.pages.length > 0 ? `${meta.pages.length} ${meta.pages.length === 1 ? "pagina disponibile" : "pagine disponibili"}` : t("nessuna pagina collegata"), action: meta.pages.length === 0 ? { label: t("Collega pagina"), href: "/azienda/impostazioni/lead-forms" } : null },
        // Fuori dal punteggio: con il modulo dentro Facebook la conversione la
        // registra Meta e il Pixel non serve. Serve quando la campagna porta
        // sul sito, perché lì la conversione avviene fuori da Facebook.
        {
          label: t("Pixel attivo"),
          ok: pixelMesso && pixelProvato,
          opzionale: true,
          detail: !pixelMesso
            ? t("serve solo per le campagne che portano al tuo sito")
            : pixelProvato
              ? t("eventi in arrivo")
              : t("configurato, mai testato"),
          action: { label: t("Configura"), href: "?tab=impostazioni#pixel-config" },
        },
      ],
    },
    ...(googleInUso
      ? [
          {
            title: "Google",
            icon: "G",
            body: t("Facoltativo: Facebook e Instagram bastano per partire."),
            items: [
              { label: t("Account Google Ads collegato"), ok: google.integration?.status === "connected", detail: google.integration?.status === "connected" ? t("collegato") : t("non collegato"), action: { label: t("Configura"), href: "/azienda/impostazioni/integrazioni" } },
              { label: t("Numero cliente scelto"), ok: google.accounts.length > 0, detail: google.selectedAccount?.customer_id ?? t("nessun account"), action: google.accounts.length === 0 ? { label: t("Configura"), href: "/azienda/impostazioni/integrazioni" } : null },
            ],
          },
        ]
      : []),
  ];

  // Suggerimenti che il sistema non può spuntare da solo: restano fuori dal
  // contatore, così il punteggio può davvero arrivare a fondo.
  const consigli = [
    { label: t("Rispondi entro 5 minuti"), detail: t("Un messaggio WhatsApp automatico appena arriva la richiesta."), href: "/azienda/automazioni" },
    { label: t("Email di recupero"), detail: t("Per chi non risponde alla prima chiamata."), href: "/azienda/automazioni" },
    { label: t("Prova il modulo"), detail: t("Compila tu stesso il modulo prima di mandare online la campagna."), href: null },
  ];

  // Il punteggio conta solo quello che impedisce di pubblicare.
  const allChecks = setupBlocks.flatMap((b) => b.items).filter((item) => !("opzionale" in item && item.opzionale));
  const doneCount = allChecks.filter((item) => Boolean(item.ok)).length;
  const totalCount = allChecks.length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  // Colori per blocco
  const blockColors = [
    { border: "border-blue-200",   bg: "bg-blue-50/50",   title: "text-blue-900"   },
    { border: "border-amber-200",  bg: "bg-amber-50/50",  title: "text-amber-900"  },
    { border: "border-violet-200", bg: "bg-violet-50/50", title: "text-violet-900" },
    { border: "border-orange-200", bg: "bg-orange-50/50", title: "text-orange-900" },
    { border: "border-emerald-200",bg: "bg-emerald-50/50",title: "text-emerald-900"},
  ];

  return (
    <div className="space-y-5">

      {/* ─── 1. SETUP STATUS — hero checklist ────────────────────── */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck className="h-5 w-5 text-slate-600" />
                {t("Cosa manca per pubblicare")}
              </CardTitle>
              <CardDescription>
                {t("Quando questi passaggi sono tutti verdi puoi mandare online una campagna.")}
              </CardDescription>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold text-slate-900">{doneCount}<span className="text-sm font-normal text-slate-400">/{totalCount}</span></p>
              <p className="text-[11px] text-slate-500">{t("passaggi completati")}</p>
            </div>
          </div>
          {/* Progress bar */}
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100">
            <div
              className={cn("h-full rounded-full transition-all", progressPct === 100 ? "bg-emerald-500" : progressPct > 50 ? "bg-blue-500" : "bg-amber-500")}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" asChild>
              <Link to="/azienda/impostazioni/lead-forms">
                {t("Configura Meta")} <ArrowRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link to="/azienda/impostazioni/integrazioni">
                {t("Configura Google Ads")} <ArrowRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
            <Button size="sm" variant="outline" onClick={() => toast.info(t("Checklist pre-lancio disponibile nella revisione della bozza"))}>
              {t("Checklist pre-lancio")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 xl:grid-cols-2">
            {setupBlocks.map((block, bi) => {
              const col = blockColors[bi];
              const blockChecks = block.items.filter((item) => !("opzionale" in item && item.opzionale));
              const blockDone = blockChecks.filter((item) => Boolean(item.ok)).length;
              return (
                <div key={block.title} className={cn("rounded-xl border p-4", col.border, col.bg)}>
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-base">{block.icon}</span>
                      <p className={cn("text-sm font-semibold", col.title)}>{block.title}</p>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500">{blockDone}/{blockChecks.length}</span>
                  </div>
                  <div className="space-y-2">
                    {block.items.map((item) => (
                      <div key={item.label} className="flex items-center justify-between gap-2 rounded-lg border border-white/80 bg-white/70 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-900">{item.label}</p>
                          <p className="text-[10px] text-slate-500 max-md:text-[11px]">{item.detail}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {!item.ok && item.action && (
                            item.action.external ? (
                              <a href={item.action.href} target="_blank" rel="noopener noreferrer"
                                className="text-[10px] font-semibold text-blue-600 underline hover:text-blue-800 max-md:text-[11px]">
                                {item.action.label} ↗
                              </a>
                            ) : (
                              <Link to={item.action.href}
                                className="text-[10px] font-semibold text-blue-600 underline hover:text-blue-800 max-md:text-[11px]">
                                {item.action.label} →
                              </Link>
                            )
                          )}
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px]",
                              item.ok
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "opzionale" in item && item.opzionale
                                  ? "border-slate-200 bg-slate-50 text-slate-500"
                                  : "border-amber-200 bg-amber-50 text-amber-700",
                            )}
                          >
                            {item.ok ? t("✓ OK") : "opzionale" in item && item.opzionale ? t("Facoltativo") : t("Da fare")}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <p className="text-sm font-semibold text-slate-900">{t("Consigliati, ma non obbligatori")}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {t("Non li possiamo spuntare noi: dipendono da come lavori tu.")}
            </p>
            <ul className="mt-3 space-y-2">
              {consigli.map((c) => (
                <li key={c.label} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                  <span className="font-semibold text-slate-800">{c.label}</span>
                  <span className="text-slate-600">{c.detail}</span>
                  {c.href && (
                    <Link to={c.href} className="font-semibold text-orange-700 underline underline-offset-2">
                      {t("Imposta")}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* ─── 2. PIXEL + CAPI ─────────────────────────────────────── */}
      <PixelConfigCard companyId={companyId} integrationId={meta.integration?.id} />

      {/* ─── 3. SPEND GUARD ──────────────────────────────────────── */}
      <SpendGuardCard companyId={companyId} />

      {/* ─── 4. AUTOMAZIONI ──────────────────────────────────────── */}
      <AutomationRulesEditor companyId={companyId} />

    </div>
  );
}

/**
 * LeadsListPanel — lista dei lead Meta arrivati per la campagna.
 *
 * Mostra:
 *   • Conteggio + countdown 90gg retention Meta
 *   • Lista lead con dati base (nome, telefono, email, città)
 *   • Click su lead → apre dettaglio nel CRM
 *   • Empty state se nessun lead
 */
function LeadsListPanel({
  companyId,
  platform,
  metaCampaignId,
  googleCampaignId,
}: {
  companyId?: string;
  platform?: AdsAttributionProvider;
  metaCampaignId?: string | null;
  googleCampaignId?: string | null;
}) {
  const t = useT();
  const { leads, isLoading, count } = useCampaignLeads({
    companyId,
    platform,
    metaCampaignId,
    googleCampaignId,
    daysBack: 90,
  });
  const providerName = platform === "google" ? "Google Ads" : "Meta";

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-3 py-10 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("Caricamento lead...")}
        </CardContent>
      </Card>
    );
  }

  if (count === 0) {
    return (
      <Card className="border-dashed bg-white/60">
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <Users className="h-6 w-6" />
          </div>
          <p className="text-lg font-bold text-slate-950">{t("Nessun lead arrivato")}</p>
          <p className="max-w-md text-sm text-slate-600">{t("Quando i lead {providerName} entreranno nel CRM li vedrai qui. Tieni d'occhio anche il CRM principale, dove sono raggruppati per source.", { providerName: String(providerName ?? "") })}</p>
          <Button variant="outline" asChild size="sm">
            <Link to="/azienda/clienti">
              <ArrowRight className="h-3 w-3" />
              {t("Vai al CRM clienti")}
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">{t("{count} lead arrivati (ultimi 90 giorni)", { count: String(count ?? "") })}</CardTitle>
            <CardDescription>{t("Lead attribuiti a {providerName} e letti dal CRM aziendale.", { providerName: String(providerName ?? "") })}</CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/azienda/clienti">
              {t("Apri CRM completo")}
              <ArrowRight className="ml-1 h-3 w-3" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-hidden rounded-xl border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Nome")}</TableHead>
                <TableHead>{t("Telefono")}</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>{t("Città")}</TableHead>
                <TableHead>{t("Stato")}</TableHead>
                <TableHead>{t("Data arrivo")}</TableHead>
                <TableHead className="text-right">{t("Azioni")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.slice(0, 50).map((lead) => (
                <TableRow key={lead.id}>
                  <TableCell className="font-medium">{lead.full_name ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{lead.phone ?? "—"}</TableCell>
                  <TableCell className="text-xs">{lead.email ?? "—"}</TableCell>
                  <TableCell>{lead.city ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="border-blue-200 bg-blue-50 text-[10px] text-blue-700 max-md:text-[11px]">
                      {lead.status ?? t("nuovo")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-slate-600">
                    {new Date(lead.created_at).toLocaleDateString(intlCampo(), {
                      day: "2-digit",
                      month: "short",
                    })}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" asChild>
                      <Link to={`/azienda/clienti/${lead.id}`}>
                        <ChevronRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {leads.length > 50 && (
          <p className="mt-3 text-xs text-slate-500">
            {t("Mostrati i primi 50 lead. Apri il CRM per vederli tutti.")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * PerformancePanel — wrapper hook + PerformanceCharts.
 *
 * Tab "Performance" del CampaignDetailEditor: legge da meta_insights_cache
 * tramite useMetaInsights, mostra KPI + 4 grafici (spend/lead/CPL/funnel).
 */
function PerformancePanel({
  companyId,
  campaignId,
  targetCplCents,
}: {
  companyId?: string;
  campaignId: string;
  targetCplCents?: number;
}) {
  const { insights, summary, isLoading, syncNow, isSyncing } = useMetaInsights({
    companyId,
    campaignId,
    daysBack: 30,
  });

  return (
    <PerformanceCharts
      insights={insights}
      summary={summary}
      isLoading={isLoading}
      isSyncing={isSyncing}
      onSync={syncNow}
      targetCplCents={targetCplCents}
    />
  );
}

function GoogleCampaignPerformancePanel({
  campaignName,
  googleCampaignId,
}: {
  campaignName: string;
  googleCampaignId?: string | null;
}) {
  const t = useT();
  const { campaigns, isLoading, refetch } = useGoogleAdsStats();
  const row = useMemo(() => {
    const terms = [googleCampaignId, campaignName].map(normalizeLookup).filter((term) => term.length >= 3);
    return campaigns.find((campaign) => {
      const id = normalizeLookup(campaign.campaign_id);
      const name = normalizeLookup(campaign.campaign_name);
      return terms.some((term) => id.includes(term) || name.includes(term));
    });
  }, [campaigns, campaignName, googleCampaignId]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">{t("Performance Google Ads")}</CardTitle>
            <CardDescription>
              {t("Dati importati da google_ads_stats. Il fatturato resta calcolato dal CRM nel pannello sopra.")}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={refetch}>
            <RefreshCw className={cn("h-3.5 w-3.5", isLoading && "animate-spin")} />
            {t("Aggiorna")}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center gap-2 rounded-lg border bg-white p-3 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("Caricamento Google Ads stats...")}
          </div>
        ) : !row ? (
          <div className="rounded-xl border border-dashed bg-slate-50 p-6 text-center">
            <Search className="mx-auto mb-2 h-6 w-6 text-slate-400" />
            <p className="text-sm font-semibold text-slate-700">{t("Nessuna statistica Google collegata")}</p>
            <p className="mt-1 text-xs text-slate-500">
              {t("Sincronizza Google Ads o importa la campagna con stesso nome/ID per leggere impressioni, click e spesa.")}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <MiniMetric label={t("Spesa")} value={formatEuro(Math.round(row.spend * 100))} />
            <MiniMetric label={t("Impressioni")} value={row.impressions.toLocaleString(intlCampo())} />
            <MiniMetric label={t("Click")} value={row.clicks.toLocaleString(intlCampo())} />
            <MiniMetric label="CTR" value={`${row.ctr.toFixed(2)}%`} />
            <MiniMetric label={t("Conversioni")} value={row.conversions.toLocaleString(intlCampo())} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-white p-3">
      <p className="text-xs font-medium uppercase text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-950">{value}</p>
    </div>
  );
}

/**
 * SpendGuardCard — UI editor per ad_spend_guard.
 *
 * Permette al titolare di impostare:
 *   • Cap mensile (€) — limite di spesa totale del mese
 *   • Cap giornaliero (€) — limite di spesa singolo giorno
 *   • Soglia approvazione per campagna (€/g) — sopra questo va approvazione titolare
 *   • % soglia alert — quando inviare email
 *   • Autopause flags
 *
 * Salvataggio: hook useAdSpendGuard con fallback localStorage se schema non applicato.
 */
function SpendGuardCard({ companyId }: { companyId?: string }) {
  const t = useT();
  const { config, isLoading, update, isUpdating } = useAdSpendGuard(companyId);
  const [draft, setDraft] = useState<AdSpendGuardConfig>(config);
  const [dirty, setDirty] = useState(false);

  // Sincronizza draft quando config cambia (es. primo load DB)
  useEffect(() => {
    if (!dirty) setDraft(config);
  }, [config, dirty]);

  const set = <K extends keyof AdSpendGuardConfig>(key: K, value: AdSpendGuardConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const reset = () => {
    setDraft(config);
    setDirty(false);
  };

  const save = async () => {
    await update({
      monthly_cap_cents: draft.monthly_cap_cents,
      daily_cap_cents: draft.daily_cap_cents,
      campaign_approval_threshold_cents: draft.campaign_approval_threshold_cents,
      alert_threshold_pct: draft.alert_threshold_pct,
      autopause_on_daily_cap: draft.autopause_on_daily_cap,
      autopause_on_monthly_cap: draft.autopause_on_monthly_cap,
      alert_email: draft.alert_email,
      is_active: draft.is_active,
    });
    setDirty(false);
  };

  return (
    <Card className="border-emerald-100 bg-emerald-50/30">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              {t("Spend Guard")}
            </CardTitle>
            <CardDescription>
              {t("Cap di spesa anti-spreco. Il sistema mette in pausa le campagne se superano i limiti.")}
            </CardDescription>
          </div>
          <Badge
            variant="outline"
            className={
              draft.is_active
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-500"
            }
          >
            {draft.is_active ? t("Attivo") : t("Disattivato")}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3 w-3 animate-spin" />
            {t("Caricamento configurazione...")}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("Cap mensile (€)")}>
            <div className="flex items-center gap-2">
              <Input aria-label={t("Cap mensile (€)")}
                type="number"
                min={0}
                step={50}
                value={draft.monthly_cap_cents / 100}
                onChange={(e) => set("monthly_cap_cents", Math.max(0, Number(e.target.value || 0)) * 100)}
              />
              <span className="whitespace-nowrap text-sm text-slate-500">{t("€/mese")}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {t("Quando le campagne sommano questo importo, vengono messe in pausa.")}
            </p>
          </Field>
          <Field label={t("Cap giornaliero (€)")}>
            <div className="flex items-center gap-2">
              <Input aria-label={t("Cap giornaliero (€)")}
                type="number"
                min={0}
                step={10}
                value={draft.daily_cap_cents / 100}
                onChange={(e) => set("daily_cap_cents", Math.max(0, Number(e.target.value || 0)) * 100)}
              />
              <span className="whitespace-nowrap text-sm text-slate-500">{t("€/giorno")}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {t("Limite di spesa totale per giornata (somma di tutte le campagne).")}
            </p>
          </Field>
          <Field label={t("Soglia approvazione per campagna (€/giorno)")}>
            <div className="flex items-center gap-2">
              <Input aria-label={t("Soglia approvazione per campagna (€/giorno)")}
                type="number"
                min={0}
                step={5}
                value={draft.campaign_approval_threshold_cents / 100}
                onChange={(e) =>
                  set("campaign_approval_threshold_cents", Math.max(0, Number(e.target.value || 0)) * 100)
                }
              />
              <span className="whitespace-nowrap text-sm text-slate-500">€/g</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {t("Sopra questa cifra la campagna va mandata in revisione e approvata dal titolare prima di andare online. Metti 0 per togliere il passaggio. Di partenza sono 30 €/giorno.")}
            </p>
          </Field>
          <Field label={t("Soglia alert (%)")}>
            <div className="flex items-center gap-2">
              <Input aria-label={t("Soglia alert (%)")}
                type="number"
                min={0}
                max={100}
                value={draft.alert_threshold_pct}
                onChange={(e) => set("alert_threshold_pct", Math.max(0, Math.min(100, Number(e.target.value || 0))))}
              />
              <span className="whitespace-nowrap text-sm text-slate-500">{t("% del cap")}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {t("Email automatica quando la spesa raggiunge questa % del cap mensile.")}
            </p>
          </Field>
        </div>

        <div className="grid gap-3 rounded-xl border bg-white p-3 md:grid-cols-2">
          <ToggleRow
            label={t("Auto-pausa se supera cap giornaliero")}
            description={t("Mette in pausa tutte le campagne attive.")}
            checked={draft.autopause_on_daily_cap}
            onChange={(v) => set("autopause_on_daily_cap", v)}
          />
          <ToggleRow
            label={t("Auto-pausa se supera cap mensile")}
            description={t("Le campagne ripartono al primo del mese se riattivate.")}
            checked={draft.autopause_on_monthly_cap}
            onChange={(v) => set("autopause_on_monthly_cap", v)}
          />
        </div>

        <Field label={t("Email per alert (opzionale)")}>
          <Input aria-label={t("Email per alert (opzionale)")}
            type="email"
            value={draft.alert_email ?? ""}
            onChange={(e) => set("alert_email", e.target.value || null)}
            placeholder={t("Default: email del titolare azienda")}
          />
        </Field>

        {config.last_autopause_at && (
          <Alert className="border-amber-200 bg-amber-50">
            <AlertTriangle className="h-4 w-4 text-amber-700" />
            <AlertTitle className="text-sm">{t("Ultima auto-pausa")}</AlertTitle>
            <AlertDescription className="text-xs">
              {new Date(config.last_autopause_at).toLocaleString(intlCampo())} —{" "}
              {config.last_autopause_reason ?? t("motivo non specificato")}
            </AlertDescription>
          </Alert>
        )}

        {dirty && (
          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={reset} disabled={isUpdating}>
              {t("Annulla")}
            </Button>
            <Button size="sm" onClick={save} disabled={isUpdating}>
              {isUpdating && <Loader2 className="h-3 w-3 animate-spin" />}
              {t("Salva modifiche")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cn(
        "flex items-start gap-3 rounded-lg border p-3 text-left transition",
        checked ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-white",
      )}
    >
      <div
        className={cn(
          "mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-emerald-500" : "bg-slate-200",
        )}
      >
        <span
          className={cn(
            "h-4 w-4 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        {description && <p className="text-xs text-slate-500">{description}</p>}
      </div>
    </button>
  );
}

/**
 * PixelConfigCard — configurazione Meta Pixel + CAPI token.
 *
 * Permette al titolare di:
 *   • Inserire l'ID del Pixel Meta (15 cifre)
 *   • Inserire il CAPI access token (cifrato server-side)
 *   • Vedere stato salute (last_event_at, event_match_quality_score)
 */
/** Pixel Wizard — 4 step guidati per configurare Meta Pixel + CAPI. */
function PixelConfigCard({ companyId, integrationId }: { companyId?: string; integrationId?: string }) {
  const t = useT();
  const { config, isLoading, save, isSaving } = useMetaPixelConfig(companyId);
  // I Pixel già presenti sul conto pubblicitario. Copiare a mano sedici cifre
  // da Gestione Inserzioni era il passaggio dove la configurazione si fermava.
  const [pixelTrovati, setPixelTrovati] = useState<Array<{ id: string; name: string; last_fired_time: string | null }>>([]);
  const [cercandoPixel, setCercandoPixel] = useState(false);
  const [ricercaFatta, setRicercaFatta] = useState(false);
  const [wizardStep, setWizardStep] = useState(0); // 0=dashboard/intro, 1-4=wizard steps
  const [wizardOpen, setWizardOpen] = useState(false);
  const [pixelId, setPixelId] = useState("");
  const [pixelName, setPixelName] = useState("");
  const [capiToken, setCapiToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [pixelIdError, setPixelIdError] = useState("");
  const [testEventCode, setTestEventCode] = useState("");
  const [testSending, setTestSending] = useState(false);

  useEffect(() => {
    if (config) {
      setPixelId(config.pixel_id ?? "");
      setPixelName(config.pixel_name ?? "");
    }
  }, [config]);

  const hasConfig = !!config?.pixel_id;
  const eventQuality = config?.event_match_quality_score ?? null;

  const cercaPixel = async () => {
    if (!companyId || !integrationId) {
      toast.error(t("Collega prima l'account Meta"));
      return;
    }
    setCercandoPixel(true);
    try {
      const { data, error } = await supabase.functions.invoke<{
        pixels?: Array<{ id: string; name: string; last_fired_time: string | null }>;
        needs_account?: boolean;
        error?: string;
      }>("meta-api-proxy", {
        body: { action: "list-pixels", company_id: companyId, integration_id: integrationId },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.needs_account) {
        toast.error(t("Scegli prima il conto pubblicitario"));
        return;
      }
      setPixelTrovati(data?.pixels ?? []);
      setRicercaFatta(true);
      if ((data?.pixels ?? []).length === 0) {
        toast.info(t("Nessun Pixel sul conto pubblicitario"), {
          description: t("Creane uno in Gestione Inserzioni, oppure inseriscilo a mano qui sotto."),
        });
      }
    } catch (e) {
      toast.error(t("Non sono riuscito a leggere i Pixel"), {
        description: messaggioErrore(e),
      });
    } finally {
      setCercandoPixel(false);
    }
  };

  const validatePixelId = (v: string) => {
    if (!v.trim()) return "Inserisci il Pixel ID";
    if (!/^\d{10,20}$/.test(v.trim())) return "Il Pixel ID deve contenere solo cifre (10-20 caratteri)";
    return "";
  };

  const handleSave = async () => {
    const err = validatePixelId(pixelId);
    if (err) { setPixelIdError(err); return; }
    try {
      await save({
        pixel_id: pixelId.trim(),
        pixel_name: pixelName.trim() || undefined,
        capi_token: capiToken.trim() || undefined,
      });
      setCapiToken("");
      setWizardOpen(false);
      setWizardStep(0);
    } catch (e) {
      toast.error(t("Errore salvataggio Pixel"), {
        description: (e instanceof Error ? e.message : null) ?? t("Riprova o controlla la connessione."),
      });
    }
  };

  // Invia un evento Lead di TEST via CAPI: richiede il test_event_code di
  // Events Manager → compare nella scheda "Eventi di test" senza inquinare i
  // dati reali. La edge function consente le chiamate utente SOLO con
  // test_event_code (e admin dell'azienda).
  const handleSendTest = async () => {
    if (!companyId) return;
    const code = testEventCode.trim();
    if (!code) {
      toast.error(t("Inserisci il test_event_code (Events Manager → Eventi di test)"));
      return;
    }
    setTestSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("meta-capi-send-event", {
        body: {
          company_id: companyId,
          event_name: "Lead",
          event_id: `test-${crypto.randomUUID()}`,
          test_event_code: code,
          action_source: "system_generated",
          user_data: {
            email: "test@ediliziaincloud.it",
            phone: "+39 320 0000000",
            first_name: "Test",
            last_name: "EiC",
            city: "Udine",
            country: "it",
          },
          custom_data: { content_name: "Test CAPI Edilizia in Cloud" },
        },
      });
      if (error) throw error;
      if (data?.success) {
        toast.success(
          `Evento di test inviato (${data.events_received ?? 1} ricevuto). Controlla Events Manager → Eventi di test.`,
        );
      } else {
        throw new Error(data?.detail ?? data?.error ?? "Invio non riuscito");
      }
    } catch (e) {
      toast.error(t("Test CAPI fallito"), {
        description: messaggioErrore(e),
      });
    } finally {
      setTestSending(false);
    }
  };

  const WIZARD_STEPS: Array<{
    title: string;
    description: string;
    guide: Array<{ step: string; text: string }>;
    visual: string | null;
    action: "pixel_id" | "capi_token" | null;
  }> = [
    {
      title: t("Dove si trova il Pixel ID"),
      description: t("Apri Meta Business Manager e segui questi passaggi:"),
      guide: [
        { step: "1", text: t("Vai su business.facebook.com") },
        { step: "2", text: t("Menu → Origini dati → Pixel") },
        { step: "3", text: t("Seleziona il tuo Pixel e copia l'ID numerico") },
        { step: "4", text: t("L'ID è composto da 15-16 cifre (es. 1234567890123456)") },
      ],
      visual: "📊 Meta Business Manager\n└── Origini dati\n    └── Pixel\n        └── 🔢 ID: 1234567890123456",
      action: null,
    },
    {
      title: t("Inserisci il Pixel ID"),
      description: t("Incolla l'ID numerico del tuo Pixel Meta:"),
      guide: [],
      visual: null,
      action: "pixel_id",
    },
    {
      title: t("Genera il CAPI token"),
      description: t("Il token CAPI permette l'attribuzione server-side dei lead:"),
      guide: [
        { step: "1", text: t("Vai su business.facebook.com/events_manager") },
        { step: "2", text: t("Seleziona il tuo Pixel") },
        { step: "3", text: t("Tab Impostazioni → sezione Conversions API") },
        { step: "4", text: t("Clicca 'Genera token di accesso'") },
        { step: "5", text: t("Copia il token generato (inizia con EAA...)") },
      ],
      visual: "📡 Events Manager\n└── Il tuo Pixel\n    └── Impostazioni\n        └── Conversions API\n            └── 🔑 Genera token",
      action: null,
    },
    {
      title: t("Inserisci il CAPI token"),
      description: t("Incolla il token — verrà cifrato e mai esposto:"),
      guide: [],
      visual: null,
      action: "capi_token",
    },
  ];

  const currentWizardStep = WIZARD_STEPS[wizardStep] ?? WIZARD_STEPS[0];

  return (
    <Card className="overflow-hidden border-orange-100">
      <div className="h-0.5 bg-gradient-to-r from-orange-400 to-eic-amber" />
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck className="h-5 w-5 text-orange-600" />
              {t("Pixel Meta + Conversions API")}
            </CardTitle>
            <CardDescription>
              {t("Attribuzione server-side: i lead/commesse vengono inviati a Meta tramite CAPI per ottimizzazione campagne.")}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {hasConfig && (
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                <Check className="mr-1 h-3 w-3" /> {t("Configurato")}
              </Badge>
            )}
            <Button size="sm" variant="outline" className="gap-1.5 text-xs"
              onClick={() => { setWizardOpen((v) => !v); setWizardStep(0); }}>
              {hasConfig ? t("✏️ Modifica") : t("🧙 Configura guidato")}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3 w-3 animate-spin" /> {t("Caricamento...")}
          </div>
        )}

        {/* ── DASHBOARD quando già configurato ─────────────────────────── */}
        {hasConfig && !wizardOpen && (
          <div className="rounded-xl border bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{t("Salute eventi")}</p>
              <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                eventQuality === null ? "bg-slate-100 text-slate-500"
                  : eventQuality >= 7 ? "bg-emerald-100 text-emerald-700"
                  : eventQuality >= 5 ? "bg-amber-100 text-amber-700"
                  : "bg-red-100 text-red-700")}>
                {eventQuality !== null ? t("⚡ {eventQuality}/10 Match Quality", { eventQuality: eventQuality.toFixed(1) }) : t("Nessun dato")}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-2.5">
                <p className="text-[10px] text-slate-400 max-md:text-[11px]">{t("Pixel ID")}</p>
                <p className="font-mono text-sm font-semibold text-slate-800">{config?.pixel_id}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <p className="text-[10px] text-slate-400 max-md:text-[11px]">{t("Ultimo evento")}</p>
                <p className="text-sm font-semibold text-slate-800">
                  {config?.last_event_at ? new Date(config.last_event_at).toLocaleString(intlCampo(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <p className="text-[10px] text-slate-400 max-md:text-[11px]">{t("Eventi 7gg")}</p>
                <p className="text-sm font-semibold text-slate-800">{config?.events_last_7d ?? 0}</p>
              </div>
            </div>
            {eventQuality !== null && eventQuality < 6 && (
              <Alert className="border-amber-200 bg-amber-50">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <AlertDescription className="text-xs">{t("Match Quality basso ({eventQuality}/10). Assicurati di inviare email + telefono hashati negli eventi.", { eventQuality: eventQuality.toFixed(1) })}</AlertDescription>
              </Alert>
            )}

            {/* Invia evento di test → verifica in Events Manager senza inquinare i dati reali */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <p className="text-xs font-bold text-slate-700">{t("🧪 Invia evento di test")}</p>
              <p className="text-[11px] leading-relaxed text-slate-500">
                {t("Copia il")} <b>test_event_code</b> {t("da Events Manager → scheda")} <b>{t("Eventi di test")}</b>{t(", poi invia un evento")} <b>Lead</b> {t("di prova: comparirà lì in pochi secondi, senza toccare le metriche reali.")}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={testEventCode}
                  onChange={(e) => setTestEventCode(e.target.value)}
                  placeholder={t("es. TEST12345")}
                  className="sm:max-w-[220px]"
                />
                <Button
                  size="sm"
                  onClick={handleSendTest}
                  disabled={testSending || !testEventCode.trim()}
                  className="gap-1.5"
                >
                  {testSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span>🧪</span>}
                  {t("Invia evento Lead di test")}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── WIZARD ────────────────────────────────────────────────────── */}
        {(!hasConfig || wizardOpen) && (
          <div className="overflow-hidden rounded-2xl border border-orange-200 bg-white">
            {/* Progress steps */}
            <div className="flex border-b border-orange-100 bg-orange-50/50 px-4 py-3">
              {WIZARD_STEPS.map((s, idx) => (
                <div key={idx} className="flex flex-1 items-center">
                  <button type="button" onClick={() => idx < wizardStep && setWizardStep(idx)}
                    className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition",
                      idx === wizardStep
                        ? "bg-orange-500 text-white shadow-sm"
                        : idx < wizardStep
                          ? "bg-emerald-500 text-white cursor-pointer hover:bg-emerald-600"
                          : "bg-slate-200 text-slate-500 cursor-default")}>
                    {idx < wizardStep ? "✓" : idx + 1}
                  </button>
                  {idx < WIZARD_STEPS.length - 1 && (
                    <div className={cn("mx-1 h-0.5 flex-1 rounded-full transition", idx < wizardStep ? "bg-emerald-400" : "bg-slate-200")} />
                  )}
                </div>
              ))}
            </div>

            {/* Step content */}
            <div className="p-4 space-y-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-orange-500 max-md:text-[11px]">{t("Passo {wizardStep} di {n}", { wizardStep: wizardStep + 1, n: WIZARD_STEPS.length })}</p>
                <h3 className="text-base font-bold text-slate-800">{currentWizardStep.title}</h3>
                <p className="text-sm text-slate-500">{currentWizardStep.description}</p>
              </div>

              {/* Scelta automatica: i Pixel già sul conto pubblicitario */}
              {wizardStep === 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-emerald-900">{t("Lo cerco io")}</p>
                      <p className="text-xs text-emerald-800/80">
                        {t("Leggo i Pixel già presenti sul tuo conto pubblicitario: non devi copiare niente.")}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" disabled={cercandoPixel} onClick={cercaPixel} className="shrink-0 bg-white">
                      {cercandoPixel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                      {ricercaFatta ? t("Cerca di nuovo") : t("Trova i miei Pixel")}
                    </Button>
                  </div>
                  {pixelTrovati.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {pixelTrovati.map((px) => (
                        <li key={px.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setPixelId(px.id);
                              setPixelName(px.name);
                              setPixelIdError("");
                              setWizardStep(1);
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-left transition hover:border-emerald-400"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-slate-900">{px.name}</span>
                              <span className="block font-mono text-[11px] text-slate-500">{px.id}</span>
                            </span>
                            <span className="shrink-0 text-[11px] text-slate-500">
                              {px.last_fired_time ? t("riceve eventi") : t("mai usato")}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {ricercaFatta && pixelTrovati.length === 0 && (
                    <p className="mt-2 text-xs text-emerald-900">
                      {t("Nessun Pixel trovato: segui i passaggi qui sotto per crearne uno.")}
                    </p>
                  )}
                </div>
              )}

              {/* Guide steps */}
              {currentWizardStep.guide.length > 0 && (
                <div className="space-y-2">
                  {currentWizardStep.guide.map(({ step, text }) => (
                    <div key={step} className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-orange-700">{step}</span>
                      <p className="pt-0.5 text-sm text-slate-700">{text}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Visual guide */}
              {currentWizardStep.visual && (
                <div className="rounded-xl border border-slate-200 bg-slate-900 px-4 py-3">
                  <p className="font-mono text-xs leading-relaxed text-emerald-400 whitespace-pre">{currentWizardStep.visual}</p>
                </div>
              )}

              {/* Action: Pixel ID input */}
              {currentWizardStep.action === "pixel_id" && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">{t("Pixel ID *")}</label>
                    <Input
                      value={pixelId}
                      onChange={(e) => { setPixelId(e.target.value.replace(/[^0-9]/g, "")); setPixelIdError(""); }}
                      placeholder={t("Es. 1234567890123456")}
                      inputMode="numeric"
                      className={pixelIdError ? "border-red-400 focus:ring-red-300" : ""}
                    />
                    {pixelIdError && <p className="mt-1 text-[11px] text-red-500">{pixelIdError}</p>}
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">{t("Nome Pixel (opzionale)")}</label>
                    <Input value={pixelName} onChange={(e) => setPixelName(e.target.value)} placeholder={t("Es. Pixel sito principale")} />
                  </div>
                </div>
              )}

              {/* Action: CAPI token input */}
              {currentWizardStep.action === "capi_token" && (
                <div className="space-y-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">{t("CAPI Access Token")}</label>
                  <div className="relative">
                    <Input
                      type={showToken ? "text" : "password"}
                      value={capiToken}
                      onChange={(e) => setCapiToken(e.target.value)}
                      placeholder={hasConfig ? t("Token già salvato. Inserisci nuovo per aggiornare.") : t("EAAxxxxx...")}
                      className="pr-20"
                    />
                    <Button type="button" variant="ghost" size="sm"
                      className="absolute right-1 top-1/2 h-7 -translate-y-1/2 px-2 text-xs"
                      onClick={() => setShowToken((v) => !v)}>
                      {showToken ? t("Nascondi") : t("Mostra")}
                    </Button>
                  </div>
                  <p className="text-[11px] text-slate-500">{t("Il token verrà cifrato server-side e mai esposto al frontend. Puoi saltare questo passo e configurarlo in seguito.")}</p>
                </div>
              )}

              {/* Navigation buttons */}
              <div className="flex items-center justify-between border-t pt-3">
                <Button variant="ghost" size="sm" disabled={wizardStep === 0}
                  onClick={() => setWizardStep((s) => s - 1)}>
                  {t("← Indietro")}
                </Button>

                {wizardStep < WIZARD_STEPS.length - 1 ? (
                  <Button size="sm"
                    className="bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white hover:from-orange-600 hover:to-amber-600"
                    onClick={() => {
                      if (currentWizardStep.action === "pixel_id") {
                        const err = validatePixelId(pixelId);
                        if (err) { setPixelIdError(err); return; }
                      }
                      setWizardStep((s) => s + 1);
                    }}>
                    {t("Avanti →")}
                  </Button>
                ) : (
                  <Button size="sm" disabled={isSaving || !pixelId.trim()}
                    className="bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:from-emerald-600 hover:to-teal-600"
                    onClick={handleSave}>
                    {isSaving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                    {t("✓ Salva configurazione")}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
