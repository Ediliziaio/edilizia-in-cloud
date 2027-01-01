import { isValidHttpsUrl } from "@/lib/ads/httpsUrl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowRightCircle,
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
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Users,
  Wand2,
  X,
  MessageCircleQuestion,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { CampaignPageField } from "@/components/ads/CampaignPageField";
import { selectCampaignPage, type CampaignPage } from "../../../../supabase/functions/_shared/metaAdsPublicationSafety";
import { MetaIntegrationWizard } from "@/components/integrations/MetaIntegrationWizard";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";


import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  buildMetaPublishRequest,
  metaCampaignToDraft,
  type AdsCampaignStatus,
  type AdsLocalCampaignDraft,
} from "@/lib/ads/campaignState";
import { cn } from "@/lib/utils";
import { edgeErrorDetail } from "@/lib/edgeFunctionError";
import { metaCampaignKeys, useMetaCampaigns } from "@/hooks/useMetaCampaigns";
import { useGoogleAdsCampaigns } from "@/hooks/useGoogleAdsCampaigns";
import { useAdsAi, type VideoScript, type VideoScriptStyle } from "@/hooks/useAdsAi";
import { useAdSpendGuard } from "@/hooks/useAdSpendGuard";
import { useMetaPixelConfig } from "@/hooks/useMetaPixelConfig";
import { AdsBotChatPanel } from "@/components/ads/AdsBotChatPanel";
import { useMetaInsights } from "@/hooks/useMetaInsights";
import { CampagneHome, type CampagnaElenco, type Collegamento } from "@/components/ads/CampagneHome";
import { CreazioneGuidata } from "@/components/ads/CreazioneGuidata";
import { DettaglioCampagna, type Mancanza } from "@/components/ads/DettaglioCampagna";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useDecidiCampagna } from "@/hooks/useDecidiCampagna";
import { useNumeriInserzioni } from "@/hooks/useNumeriInserzioni";
import { dividiBudget, gruppoLavoro, linkConCampagna, nomeCampagna, type RisposteGuidate } from "@/lib/ads/creazioneGuidata";
import type { CampagnaDaContare } from "@/lib/ads/numeriInserzioni";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { useIsMobile } from "@/hooks/use-mobile";
import { GuidaPubblici } from "@/components/ads/GuidaPubblici";
import { ImpostazioniPubblicita } from "@/components/ads/ImpostazioniPubblicita";
import { useAdsNotifications } from "@/hooks/useAdsNotifications";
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
import type { GoogleAdsCampaignRow } from "@/types/googleAds";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

type AdsTab = "campagne" | "creativita" | "pubblici" | "impostazioni";
type CampaignStatus = AdsCampaignStatus;
type ViewMode = "guidata" | "list" | "wizard" | "quickstart" | "detail";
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
  /** Le risposte della creazione guidata: servono a riaprire la bozza con le stesse domande. */
  risposteGuidate?: RisposteGuidate;
}

const TABS: Array<{ value: AdsTab; label: string; icon: LucideIcon }> = [
  { value: "campagne", label: "Campagne", icon: Megaphone },
  { value: "creativita", label: "Immagini e testi", icon: Wand2 },
  { value: "pubblici", label: "A chi mostrarli", icon: Target },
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

  if (!state) {
    return { blockers: [{ testo: "Questa bozza è vuota: aprila e completala", fare: "modifica" }] as Mancanza[] };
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

  const checks: (Mancanza & { ok: boolean })[] = [
    { ok: meta.integration?.status === "connected", testo: "Collega Facebook", fare: "collega" },
    // Deve esserci ESATTAMENTE un conto scelto: con un utente agenzia (decine di conti di altri clienti) il primo
    // dell'elenco sarebbe quello sbagliato.
    { ok: meta.selectedAdAccounts.length === 1, testo: "Scegli un solo conto pubblicitario", fare: "collega" },
    { ok: meta.pages.length > 0, testo: "Collega la pagina Facebook da cui escono gli annunci", fare: "collega" },
    { ok: meta.pages.length === 0 || !selectCampaignPage(meta.pages, state).error, testo: "Scegli la pagina Facebook dell'annuncio", fare: "modifica" },
    // Il modulo dentro Facebook non viene creato da `meta-ads-create-campaign`: senza un link l'annuncio porterebbe a
    // facebook.com e si pagherebbero clic che non possono diventare contatti.
    { ok: isValidHttpsUrl(state.landingUrl), testo: "Manca la pagina dove arriva chi tocca l'annuncio", fare: "modifica" },
    { ok: !pixelObbligatorio || Boolean(pixelConfig?.pixel_id), testo: "Collega il Pixel di Facebook: senza, non sa quali visite diventano richieste", fare: "impostazioni" },
    { ok: !pixelObbligatorio || !pixelConfig?.pixel_id || pixelTested, testo: "Il Pixel non ha ancora ricevuto niente: apri il tuo sito e fai una prova", fare: "impostazioni" },
    { ok: privacyOk, testo: "Manca il link all'informativa privacy", fare: "modifica" },
    { ok: landingHasUtm, testo: "Il link del sito non dice da quale campagna arriva la persona: aggiungi utm_campaign", fare: "modifica" },
    { ok: getCampaignDailyBudget(state) >= 10 && getBudgetPerAd(state) >= 1.5, testo: "Il budget è troppo basso: servono almeno 10 € al giorno", fare: "modifica" },
    { ok: state.creatives.length >= 3 && state.imagePrompt.trim().length >= 40, testo: "Mancano gli annunci: servono foto e testi", fare: "modifica" },
    { ok: state.followUp.trim().length >= 20, testo: "Scrivi cosa succede quando arriva un contatto", fare: "modifica" },
    { ok: readiness.score >= 80, testo: "La campagna non è completa: mancano ancora alcune risposte", fare: "modifica" },
    // Sopra la soglia la creazione viene rifiutata senza l'ok del titolare: meglio dirlo qui.
    { ok: sogliaApprovazioneCent <= 0 || getCampaignDailyBudget(state) * 100 <= sogliaApprovazioneCent || Boolean(draft.approvedAt), testo: "Il budget è sopra la soglia: serve l'ok del titolare", fare: "ok" },
  ];

  return { blockers: checks.filter((check) => !check.ok).map(({ testo, fare }): Mancanza => ({ testo, fare })) };
}

function useMetaConnection(companyId: string | undefined, enabled: boolean) {
  const { data: integration, isLoading: integrationLoading, isError: integrationError, refetch: refetchIntegration } = useQuery({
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

  const { data: assets = [], isLoading: assetsLoading, isError: assetsError, refetch: refetchAssets } = useQuery({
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
    isError: integrationError || assetsError,
    riprova: () => { void refetchIntegration(); void refetchAssets(); },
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

function useGoogleAdsConnection(companyId: string) {
  return useQuery({
    queryKey: ["google-ads-connection", companyId, "pubblicita"],
    queryFn: async () => {
      // Stessa connessione usata da OAuth e dalla sincronizzazione delle campagne.
      const { data, error } = await supabase
        .from("google_ads_connections")
        .select("status,customer_id")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return {
        collegato: data?.status === "connected" || data?.status === "needs_customer_selection",
        numeroCliente: data?.status === "connected" ? data.customer_id : null,
        daRicollegare: !!data && data.status !== "connected" && data.status !== "needs_customer_selection",
      };
    },
    staleTime: 0,
    refetchOnWindowFocus: "always",
  });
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

/**
 * Una bozza Meta letta dal database può mancare di pezzi (vecchia, o fatta altrove). Le parti tecniche prendono il valore di
 * serie; i testi restano vuoti: con quelli dell'esempio una campagna di Napoli risultava «Monza e Brianza, infissi».
 */
function completaStatoMeta(stato: Partial<BuilderState> | null | undefined): BuilderState | undefined {
  if (!stato || !Object.keys(stato).length) return undefined;
  const pieno: BuilderState = { ...DEFAULT_BUILDER, name: "", offer: "", zone: "", interests: "", imagePrompt: "", copyBrief: "", copyVariants: [], adSets: [], creatives: [], ...stato };
  for (const k of Object.keys(DEFAULT_BUILDER) as (keyof BuilderState)[]) if (pieno[k] === null) Object.assign(pieno, { [k]: Array.isArray(DEFAULT_BUILDER[k]) ? [] : typeof DEFAULT_BUILDER[k] === "string" ? "" : DEFAULT_BUILDER[k] });
  return pieno;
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

export default function AdsManagerBeta() {
  const t = useT();
  const { effectiveCompany, role, isLoading } = useAuth();
  const companyId = effectiveCompany?.id;
  if (!companyId) return isLoading ? <CaricoCampagna /> : <p role="status" className="p-6">{t("Nessuna azienda selezionata.")}</p>;
  return <GestionePubblicita key={companyId} companyId={companyId} effectiveCompany={effectiveCompany} role={role} />;
}

function GestionePubblicita({ companyId, effectiveCompany, role }: {
  companyId: string;
  effectiveCompany: NonNullable<ReturnType<typeof useAuth>["effectiveCompany"]>;
  role: ReturnType<typeof useAuth>["role"];
}) {
  const t = useT();
  const companyName = effectiveCompany?.name ?? "La tua azienda";
  const isAdmin = role === "company_admin" || role === "super_admin";
  // Picker account pubblicitario: serve quando l'utente Meta (agenzia) ha più
  // account e bisogna scegliere quello dell'azienda. Solo admin (RLS enforced).
  const [adAccountPickerOpen, setAdAccountPickerOpen] = useState(false);
  const [consiglio, setConsiglio] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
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
  const google = useGoogleAdsConnection(companyId);
  const pixel = useMetaPixelConfig(companyId);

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
    isError: campaignsError,
    refetch: refetchCampaigns,
  } = useMetaCampaigns(companyId);

  const {
    campaigns: googleDbCampaigns,
    saveDraft: saveGoogleDraftDb,
    updateDraft: updateGoogleDraftDb,
    deleteDraft: deleteGoogleDraftDb,
    findCampaign: findGoogleDbCampaign,
    isLoading: googleCampaignsLoading,
    isError: googleCampaignsError,
    refetch: refetchGoogleCampaigns,
  } = useGoogleAdsCampaigns(companyId);

  // Wrapper di compatibilità con la vecchia API (drafts/saveDraft/etc.)
  // Adatta MetaCampaignRow → LocalCampaignDraft per riusare i componenti esistenti
  const metaDrafts: LocalCampaignDraft[] = useMemo(
    () =>
      dbCampaigns.map((c) => {
        const draft = toLocalCampaignDraft(metaCampaignToDraft(c));
        return { ...draft, builderState: completaStatoMeta(draft.builderState) };
      }),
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

  const { decidi } = useDecidiCampagna(companyId);
  const requestReview = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        await updateCampaignStatus({ id, status: "review", publish_error: null });
        return true;
      } catch (err) {
        toast.error(t("Richiesta non inviata"), { description: String((err as Error).message ?? err) });
        return false;
      }
    },
    [updateCampaignStatus, t],
  );

  // Il tetto di spesa dell'azienda: serve al pannello dei numeri e al
  // controllo che precede la pubblicazione, quindi si legge prima di entrambi.
  const { config: spendGuardConfig, isError: limitiNonLetti } = useAdSpendGuard(companyId);

  const publishingRef = useRef(false);
  const publishDraft = useCallback(
    async (draft: LocalCampaignDraft) => {
      if (publishingRef.current) return;
      if (!companyId) throw new Error("no_company_id");
      if (draft.builderState?.platform === "google") {
        throw new Error(t("Da qui non si può ancora creare una campagna su Google"));
      }
      const publishQa = getPublishQa(draft, meta, pixel.config, spendGuardConfig.campaign_approval_threshold_cents);
      if (publishQa.blockers.length > 0) {
        throw new Error(t(publishQa.blockers[0].testo));
      }
      publishingRef.current = true;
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
        toast.success(t("Campagna creata su Facebook, ferma"), {
          description: [
            t("Non sta spendendo: quando sei pronto, avviala."),
            ...(data?.avvisi ?? []),
          ].join(" "),
        });
      } finally {
        publishingRef.current = false;
      }
    },
    [companyId, meta, pixel.config, queryClient, spendGuardConfig.campaign_approval_threshold_cents, t],
  );

  /** Avvia o ferma la campagna su Facebook. `true` = Facebook ha confermato. */
  const cambiaStato = useCallback(
    async (id: string, azione: "avvia" | "pausa"): Promise<boolean> => {
      if (!companyId) return false;
      try {
        const { data, error } = await supabase.functions.invoke<{ success?: boolean; error?: string; detail?: string }>("meta-ads-update-campaign", {
          body: { company_id: companyId, campaign_id: id, action: azione === "pausa" ? "pause" : "activate" },
        });
        if (error) throw new Error(await edgeErrorDetail(error, "aggiornamento_fallito"));
        if (data?.error || data?.success === false) throw new Error(data?.detail ?? data?.error ?? "aggiornamento_fallito");
        await queryClient.invalidateQueries({ queryKey: metaCampaignKeys.byCompany(companyId) });
        toast.success(azione === "pausa" ? t("Campagna messa in pausa") : t("Campagna avviata"), {
          description: azione === "pausa" ? t("Facebook ha smesso di mostrare gli annunci: la spesa si ferma.") : t("Facebook mostra gli annunci e comincia a spendere."),
        });
        return true;
      } catch (err) {
        const messaggio = testoGrezzoErrore(err);
        toast.error(azione === "pausa" ? t("La campagna non si è fermata") : t("La campagna non è partita"), {
          description: messaggio === "forbidden_requires_company_admin" ? t("Solo il titolare può avviare una campagna.")
            : messaggio === "aggiornamento_fallito" ? t("Facebook non ha risposto. Riprova tra poco; se è urgente, fermala da Gestione inserzioni.") : messaggio,
        });
        return false;
      }
    },
    [companyId, queryClient, t],
  );

  const view: ViewMode =
    mode === "guidata"
      ? "guidata"
      : mode === "quickstart"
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
  const openGuidata = () => setSearchParams({ mode: "guidata" });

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

  const openDetail = (id: string) => setSearchParams({ detail: id });
  const backToList = (tab: AdsTab = "campagne") => setSearchParams({ tab });
  /** Una bozza nata dalle domande si riapre con le domande; le altre con tutte le opzioni. */
  const modifica = (id: string) =>
    setSearchParams(findDraft(id)?.builderState?.risposteGuidate ? { mode: "guidata", edit: id } : { mode: "edit", edit: id });

  const contoScelto = meta.selectedAdAccounts.length === 1 ? meta.selectedAdAccounts[0]?.asset_name ?? null : null;
  const limiteMese = spendGuardConfig.is_active && !limitiNonLetti ? spendGuardConfig.monthly_cap_cents : 0;
  const campagneDaContare = useMemo<CampagnaDaContare[]>(
    () => drafts.map((d) => {
      const piattaforma = d.builderState?.platform ?? "meta";
      const codice = (piattaforma === "google" ? d.googleCampaignId : d.metaCampaignId) ?? null;
      return {
        id: d.id, nome: d.name, piattaforma, codice, inCorso: d.status === "active", pubblicata: !!codice,
        pubblicataIl: dbCampaigns.find((c) => c.id === d.id)?.last_published_at ?? null, obiettivoCostoCent: d.targetCplCents,
      };
    }),
    [drafts, dbCampaigns],
  );
  const { da, a } = usePeriodoCruscotti();
  const numeri = useNumeriInserzioni(companyId, campagneDaContare, da, a, {
    cliente: google.data?.numeroCliente ?? null, inAttesa: google.isLoading, errore: google.isError || !!google.data?.daRicollegare,
    riprova: () => { void google.refetch(); },
  });
  const { syncNow, isSyncing } = useMetaInsights({ companyId });
  const elenco = useMemo<CampagnaElenco[]>(
    () => drafts.map((d) => ({
      id: d.id, nome: d.name, piattaforma: d.builderState?.platform ?? "meta", stato: d.status,
      codice: d.metaCampaignId ?? d.googleCampaignId ?? null,
      // Finché è una bozza vale quello che verrà mandato; dopo, quello registrato alla creazione.
      budgetGiornoCent: !d.metaCampaignId && !d.googleCampaignId && d.builderState?.adSets?.length ? getCampaignDailyBudget(d.builderState) * 100 : d.budgetCents,
      obiettivoCostoCent: d.targetCplCents, errore: d.publishError, approvata: !!d.approvedAt,
    })),
    [drafts],
  );

  const scaduto = !!meta.integration && meta.integration.status !== "connected";
  const vaiAlCollegamento = "/azienda/impostazioni/lead-forms";
  const apriScelta = () => setAdAccountPickerOpen(true);
  const collegamento: Collegamento | null = meta.isLoading ? null
    : meta.isError ? { titolo: t("Non riesco a controllare il collegamento con Facebook"), motivo: t("Riprova tra poco."), azione: { etichetta: t("Riprova"), onClick: meta.riprova } }
    : !meta.integration ? { titolo: t("Facebook non è collegato"), motivo: t("Serve per creare le campagne e leggere quanto spendono."), azione: { etichetta: t("Collega"), to: vaiAlCollegamento } }
    : scaduto ? { titolo: t("Il collegamento con Facebook è scaduto"), motivo: t("Le campagne già partite continuano a spendere, ma da qui non si vedono più e non si fermano."), azione: { etichetta: t("Ricollega"), to: vaiAlCollegamento } }
    : meta.selectedAdAccounts.length !== 1 ? { titolo: t("Scegli il conto pubblicitario"), motivo: t("È quello da cui Facebook prende i soldi: ne serve uno solo."), azione: isAdmin ? { etichetta: t("Scegli"), onClick: apriScelta } : { etichetta: t("Vedi"), to: vaiAlCollegamento } }
    : meta.pages.length === 0 ? { titolo: t("Manca la pagina Facebook"), motivo: t("Gli annunci escono a nome della tua pagina."), azione: isAdmin ? { etichetta: t("Scegli"), onClick: apriScelta } : { etichetta: t("Vedi"), to: vaiAlCollegamento } }
    : null;
  const apriCollegamento = () => (isAdmin && meta.integration?.status === "connected" ? apriScelta() : navigate(vaiAlCollegamento));
  const sceltaConto = (
    <MetaIntegrationWizard open={adAccountPickerOpen} onOpenChange={setAdAccountPickerOpen} integration={meta.integration ?? null} initialStep="ad_account"
      onComplete={() => { queryClient.invalidateQueries({ queryKey: ["ads-manager-beta"] }); }} />
  );
  const togli = async (id: string) => {
    try { await removeDraft(id); return true; }
    catch (err) { toast.error(t("La campagna non è stata tolta"), { description: String((err as Error).message ?? err) }); return false; }
  };

  // Modulo aperto a tutte le aziende: il gate è il permesso
  // canViewMarketingDashboard. Ogni azienda collega i propri account
  // Meta e Google e vede soltanto i propri dati.

  const campagnaNonDisponibile = () => {
    if (campaignsLoading || googleCampaignsLoading) return <CaricoCampagna />;
    const nonLetta = campaignsError || googleCampaignsError;
    return (
      <PaginaAzienda titolo={t("Pubblicità")} icona={Megaphone}>
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-4 text-sm">
          <p className="min-w-0 flex-1 font-semibold">{nonLetta ? t("La campagna non si è caricata.") : t("Questa campagna non c'è più.")}</p>
          {nonLetta && <Button size="sm" variant="outline" onClick={() => { void refetchCampaigns(); void refetchGoogleCampaigns(); }}>{t("Riprova")}</Button>}
          <Button size="sm" variant="outline" onClick={() => backToList()}>{t("Tutte le campagne")}</Button>
        </div>
      </PaginaAzienda>
    );
  };

  // Il modulo inizializza i campi al montaggio. Un link di modifica
  // non deve mai aprire un modulo vuoto, neanche durante il caricamento.
  const editingDraft = editId ? findDraft(editId) : null;
  if ((view === "guidata" || view === "wizard") && editId && !editingDraft) {
    return campagnaNonDisponibile();
  }

  // ---- CREAZIONE GUIDATA ----
  if (view === "guidata") {
    const inModifica = editingDraft;
    return (
      <PaginaAzienda titolo={inModifica ? t("Modifica campagna") : t("Nuova campagna")} icona={Megaphone}
        azioni={!isMobile && !inModifica ? <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setProviderDialogOpen(true)}>{t("Tutte le opzioni")}</Button> : undefined}>
        <CreazioneGuidata
          key={inModifica?.id ?? "nuova"}
          companyId={companyId}
          companyName={companyName}
          citta={effectiveCompany?.operational_city ?? effectiveCompany?.legal_city ?? null}
          privacyPrecedente={drafts.find((d) => isValidHttpsUrl(d.builderState?.privacyUrl))?.builderState?.privacyUrl}
          pagine={meta.pages.map((p) => ({ asset_id: p.asset_id, asset_name: p.asset_name }))}
          limiteMeseCent={limiteMese}
          sogliaOkCent={spendGuardConfig.campaign_approval_threshold_cents}
          iniziali={inModifica?.builderState?.risposteGuidate ?? null}
          onAnnulla={() => (inModifica ? openDetail(inModifica.id) : backToList())}
          onSalva={async (risposte) => {
            try {
              const stato = statoDaRisposte(risposte, meta.pages.length === 1 ? meta.pages[0].asset_id : risposte.pagina);
              if (inModifica) { await updateDraft(inModifica.id, stato); openDetail(inModifica.id); }
              else openDetail((await saveDraft(stato)).id);
              toast.success(t("Campagna salvata"), { description: t("È una bozza: non sta spendendo.") });
              return true;
            } catch (err) {
              toast.error(t("La campagna non è stata salvata"), { description: String((err as Error).message ?? err) });
              return false;
            }
          }}
        />
        <ProviderChoiceDialog open={providerDialogOpen} onOpenChange={setProviderDialogOpen} onConfirm={handleProviderConfirmed} />
      </PaginaAzienda>
    );
  }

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
    const initialState = editingDraft?.builderState ?? null;

    return (
      <PaginaAzienda titolo={editingDraft ? editingDraft.name || t("Modifica campagna") : t("Nuova campagna")} icona={Megaphone}
        azioni={<>
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => backToList()}><ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />{t("Tutte le campagne")}</Button>
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => setConsiglio(true)}><MessageCircleQuestion aria-hidden="true" className="h-3.5 w-3.5" />{t("Chiedi un consiglio")}</Button>
        </>}>
          {sceltaConto}
            <CampaignBuilderTab
              key={editingDraft?.id ?? "nuova"}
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
        <AdsBotChatPanel
          aperto={consiglio}
          onAperto={setConsiglio}
          companyId={companyId}
          context={{
            platform: editingDraft?.builderState?.platform ?? "meta",
            selected_campaign_id: editingDraft?.id,
          }}
        />
      </PaginaAzienda>
    );
  }

  // ---- UNA CAMPAGNA ----
  if (view === "detail" && detailId) {
    const draft = findDraft(detailId);
    const riga = elenco.find((c) => c.id === detailId);
    if (!draft || !riga) {
      return campagnaNonDisponibile();
    }
    const stato = draft.builderState, google = riga.piattaforma === "google";
    return <>
      <DettaglioCampagna
        key={draft.id}
        companyId={companyId}
        companyName={companyName}
        campagna={{
          ...riga,
          offerta: stato?.offer ?? "", privacy: stato?.metaLeadForm?.privacyPolicyUrl || stato?.privacyUrl || "",
          zona: stato?.metaGeoLocations?.filter((g) => !g.excluded).map((g) => g.name).join(", ") || stato?.zone || "",
          raggioKm: stato?.metaGeoLocations?.length ? null : stato?.radiusKm ?? null,
          eta: stato?.ageMin && stato?.ageMax ? `${stato.ageMin}-${stato.ageMax}` : "",
          pagina: google ? null : (selectCampaignPage(meta.pages as CampaignPage[], stato ?? {}).page as { asset_name?: string } | undefined)?.asset_name ?? null,
          // Facebook riceve un annuncio per pubblico: gli altri testi restano nella bozza.
          testi: (stato?.copyVariants ?? []).slice(0, google ? undefined : Math.max(1, Math.min(stato?.adSets?.length ?? 0, stato?.creatives?.length ?? 0))),
          fotoIds: stato?.selectedMediaIds ?? [],
          pubblici: (stato?.adSets ?? []).map((p) => ({ id: p.id, nome: p.name, budgetCent: p.dailyBudget * 100 })),
        }}
        campagne={numeri.campagne}
        numeri={numeri}
        mancanze={google ? [] : getPublishQa(draft, meta, pixel.config, spendGuardConfig.campaign_approval_threshold_cents).blockers.map((m) => ({ ...m, testo: t(m.testo) }))}
        puoDecidere={isAdmin}
        conto={contoScelto}
        limiteMeseCent={limiteMese}
        onIndietro={() => backToList()}
        onModifica={() => modifica(draft.id)}
        onDuplica={async () => {
          if (!stato) return;
          try {
            const copia = await saveDraft({ ...stato, name: t("{nome} (copia)", { nome: draft.name }) });
            toast.success(t("Copia creata, in bozza"));
            openDetail(copia.id);
          } catch (err) { toast.error(t("La copia non è riuscita"), { description: String((err as Error).message ?? err) }); }
        }}
        onElimina={async () => { if (await togli(draft.id)) backToList(); }}
        onStato={(azione) => cambiaStato(draft.id, azione)}
        onCrea={async () => {
          try { await publishDraft(draft); return true; }
          catch (err) { toast.error(t("La campagna non è stata creata"), { description: String((err as Error).message ?? err) }); return false; }
        }}
        onChiediOk={async () => {
          const ok = await requestReview(draft.id);
          if (ok) toast.success(t("Richiesta inviata al titolare"));
          return ok;
        }}
        onApprova={async () => (draft.status === "review" || await requestReview(draft.id)) && decidi(draft.id, true)}
        onCollega={apriCollegamento}
        onAggiorna={google || !draft.metaCampaignId ? undefined : () => { syncNow(); }}
        aggiornamento={isSyncing}
        onConsiglio={() => setConsiglio(true)}
      />
      {sceltaConto}
      <AdsBotChatPanel aperto={consiglio} onAperto={setConsiglio} companyId={companyId} context={{ selected_campaign_id: draft.id, platform: riga.piattaforma }} />
    </>;
  }

  // ---- ELENCO ----
  return (
    <>
      <PaginaAzienda titolo={t("Pubblicità")} icona={Megaphone}
        schede={{ label: t("Sezioni della pubblicità"), voci: (isMobile ? TABS.slice(0, 1) : TABS).map((tab) => ({ id: tab.value, label: t(tab.label), icon: tab.icon })), scelta: activeTab, onCambia: (id) => setSearchParams({ tab: id }) }}
        azioni={activeTab === "campagne" && !isMobile ? <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => setConsiglio(true)}><MessageCircleQuestion aria-hidden="true" className="h-3.5 w-3.5" />{t("Chiedi un consiglio")}</Button> : undefined}
        nuovo={activeTab === "campagne" ? { etichetta: t("Nuova campagna"), breve: t("Nuova"), onClick: openGuidata } : undefined}>
        <TabsContent value="campagne" className="mt-0">
          <CampagneHome
            campagne={elenco}
            numeri={numeri}
            elencoInAttesa={campaignsLoading || googleCampaignsLoading}
            elencoNonLetto={campaignsError || googleCampaignsError}
            onRiprovaElenco={() => { void refetchCampaigns(); void refetchGoogleCampaigns(); }}
            collegamento={collegamento}
            conto={contoScelto}
            limiteMeseCent={limiteMese}
            puoDecidere={isAdmin}
            onCrea={openGuidata}
            onApri={openDetail}
            onModifica={modifica}
            onElimina={async (id) => { await togli(id); }}
            onStato={cambiaStato}
            onDecidi={decidi}
          />
        </TabsContent>
        <TabsContent value="creativita" className="mt-0"><CreativeStudioTab companyId={companyId} /></TabsContent>
        <TabsContent value="pubblici" className="mt-0"><GuidaPubblici /></TabsContent>
        <TabsContent value="impostazioni" className="mt-0"><ImpostazioniPubblicita companyId={companyId} puoCambiare={isAdmin} onScegliConto={isAdmin ? apriScelta : undefined}
            collegamenti={{
              facebook: !meta.integration ? "no" : scaduto ? "scaduto" : "si", conto: contoScelto, contiTrovati: meta.adAccounts.length, pagine: meta.pages.map((p) => p.asset_name ?? p.asset_id),
              google: {
                collegato: google.data?.collegato ?? false, numeroCliente: google.data?.numeroCliente ?? null,
                daRicollegare: google.data?.daRicollegare, inAttesa: google.isLoading, nonLetto: google.isError, riprova: () => { void google.refetch(); },
              },
              integrationId: meta.integration?.id, inAttesa: meta.isLoading, nonLetto: meta.isError, riprova: meta.riprova,
            }} /></TabsContent>
      </PaginaAzienda>
      {sceltaConto}
      <AdsBotChatPanel aperto={consiglio} onAperto={setConsiglio} companyId={companyId} />
    </>
  );
}

function CaricoCampagna() {
  const t = useT();
  return <PaginaAzienda titolo={t("Pubblicità")} icona={Megaphone}><div role="status" className="h-40 animate-pulse rounded-xl border bg-muted/40"><span className="sr-only">{t("Carico la campagna…")}</span></div></PaginaAzienda>;
}

/** Dalle risposte della guidata alla bozza che già sanno leggere la procedura completa e la creazione su Facebook. */
function statoDaRisposte(r: RisposteGuidate, pagina: string): BuilderState {
  const { gruppo, interessi } = gruppoLavoro(r.lavoro);
  const name = nomeCampagna(r);
  const immagine = `Foto reale di un lavoro finito: ${r.lavoro.trim()}, casa italiana, zona ${r.zona.trim()}, luce naturale.`;
  const [primo, secondo] = dividiBudget(r.budget);
  const base: BuilderState = {
    ...DEFAULT_BUILDER, templateId: gruppo, name, offer: r.offerta.trim(), dailyBudget: r.budget, zone: r.zona.trim(), radiusKm: r.raggioKm,
    interests: interessi, privacyUrl: r.privacy, landingUrl: linkConCampagna(r.arrivo, name), conversionPlace: "landing_page",
    imagePrompt: immagine, copyBrief: r.offerta.trim(), copyVariants: r.testi.map((x) => x.trim()), copyDescriptions: [], targetCpl: r.costoContatto,
    offerStrategy: { serviceArea: `${r.zona.trim()}, ${r.raggioKm} km` }, selectedMediaIds: r.foto.map((f) => f.id), pageMetaId: pagina || undefined,
    risposteGuidate: r,
  };
  base.adSets = buildDefaultAdSets(base).map((p, i) => ({
    ...p, name: `Annuncio ${i + 1}, ${r.zona.trim()}`, audienceStrategy: "advantage_plus" as const, audience: interessi, radiusKm: r.raggioKm,
    dailyBudget: i === 0 ? primo : secondo, ageRange: `${base.ageMin}-${base.ageMax}`,
    // Si arriva su una pagina del sito: Facebook va ottimizzato per chi la apre davvero.
    optimizationEvent: "landing_page_view" as const,
  }));
  base.creatives = buildDefaultCreatives(base);
  return base;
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
                        : "border-orange-300 bg-orange-50 text-orange-800",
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
                <Alert className="border-orange-200 bg-orange-50">
                  <AlertTriangle className="h-4 w-4 text-orange-700" />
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
              <Alert className="border-orange-200 bg-orange-50">
                <Info className="h-4 w-4 text-orange-700" />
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
              <Badge variant="outline" className={readiness.score >= 80 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-orange-200 bg-orange-50 text-orange-700"}>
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
          className={score >= 75 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-orange-200 bg-orange-50 text-orange-700"}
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
              <div key={item.title} className="rounded-xl border border-orange-200 bg-orange-50 p-3">
                <p className="text-sm font-semibold text-orange-900">{item.title}</p>
                <p className="text-xs leading-relaxed text-orange-800">{item.fix}</p>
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
            ? "border-orange-200 bg-orange-50 text-orange-700"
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
              field.kind === "custom" ? "border-blue-200 bg-blue-50 text-blue-900" : "border-slate-200 bg-slate-50 text-slate-700",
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
            <AlertTriangle className="h-4 w-4 text-orange-600" />
            <p className="text-sm font-bold text-orange-900">
              {missing.length} {t("controll")}{missing.length === 1 ? "o" : "i"} {t("da sistemare")}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {missing.map((item) => (
              <div key={item.title} className="rounded-xl border border-orange-200 bg-orange-50 p-3">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 text-white">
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
export function CreativeStudioTab({ companyId }: { companyId?: string }) {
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
  const mediaQuery = useQuery({
    queryKey: ["ad-media-library", companyId],
    queryFn: async () => {
      if (!companyId) throw new Error("no_company_id");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("ad_media")
        .select("id, name, public_url, thumbnail_url, kind, aspect_ratio, source, ai_prompt, tags, created_at, width_px, height_px")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(48);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("invalid_ad_media");
      return data as AdMediaItem[];
    },
    enabled: !!companyId,
    retry: false,
    staleTime: 30_000,
  });
  const mediaReady = !!companyId && mediaQuery.isSuccess && !mediaQuery.isFetching && !mediaQuery.isPaused;
  const mediaLib = mediaReady ? mediaQuery.data : [];
  const mediaStatus = !companyId ? t("Seleziona un’azienda.")
    : mediaQuery.isFetching ? t("Caricamento…")
    : t("Libreria asset non disponibile.");
  const mediaScope = t("La libreria e i filtri considerano solo i 48 file più recenti.");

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
    "border-blue-200 bg-blue-50 text-blue-800",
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
          ? "border-orange-200 bg-orange-50"
          : "border-orange-100 bg-orange-50/80"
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
              <button aria-label={t("Chiudi")}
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
                <span className={cn("text-[10px] tabular-nums", brief.length > 200 ? "text-orange-600" : "text-slate-400")}>{t("{n} car.", { n: brief.length })}</span>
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

      {mediaReady ? <CreativeQaPanel
        score={creativeQaScore}
        items={creativeQaItems}
        imageAssetsCount={imageAssetsCount}
        videoAssetsCount={videoAssetsCount}
        mediaScope={mediaScope}
      /> : <p className="text-sm text-slate-600">{mediaStatus}</p>}

      {/* ─── ROW 1: COPY + IMAGE ─────────────────────────────────────── */}
      <div className="grid gap-5 xl:grid-cols-2">

        {/* COPY AI */}
        <Card className="overflow-hidden">
          <div className="h-0.5 bg-gradient-to-r from-blue-500 to-blue-500" />
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-100">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                </div>
                <div>
                  <CardTitle className="text-base">{t("Copy AI")}</CardTitle>
                  <CardDescription className="text-[11px]">{t("5 varianti · hook · CTA per Meta Ads")}</CardDescription>
                </div>
              </div>
              {brief ? (
                <span className="flex shrink-0 items-center gap-1 rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600 max-md:text-[11px]">
                  <Check className="h-2.5 w-2.5" /> {SEGMENT_LABELS[segment] ?? segment}
                </span>
              ) : (
                <span className="shrink-0 rounded-full border border-orange-100 bg-orange-50 px-2 py-0.5 text-[10px] font-medium text-orange-600 max-md:text-[11px]">
                  {t("Brief mancante")}
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button onClick={onGenerateCopy} disabled={isGeneratingCopy || !brief.trim()} className="w-full bg-blue-600 hover:bg-blue-700">
              {isGeneratingCopy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {isGeneratingCopy ? t("Generazione copy...") : t("Genera 5 copy con AI")}
            </Button>

            {isGeneratingCopy && (
              <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/40 p-3">
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="h-16 animate-pulse rounded-lg bg-blue-100/70" />
                ))}
              </div>
            )}

            {!generatedCopy && !isGeneratingCopy && (
              <div className="rounded-xl border border-dashed border-blue-100 bg-blue-50/60 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-blue-400" />
                  <p className="text-[11px] font-semibold text-blue-700">{t("Genererai in un click:")}</p>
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
                        <p className="text-[11px] font-semibold leading-none text-blue-800">{label}</p>
                        <p className="mt-0.5 text-[10px] leading-none text-blue-400 max-md:text-[11px]">{sub}</p>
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
                        <span className={cn("text-[10px] tabular-nums", c.length > 150 ? "text-orange-600" : "text-slate-400")}>{t("{n} car.", { n: c.length })}</span>
                        <Button aria-label={t("Copia")} variant="ghost" size="sm" className="h-6 w-6 p-0"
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
                          className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-100">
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
                  <Alert className="border-orange-200 bg-orange-50">
                    <AlertTriangle className="h-4 w-4 text-orange-700" />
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
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-100">
                  <Wand2 className="h-4 w-4 text-orange-600" />
                </div>
                <div>
                  <CardTitle className="text-base">{t("Immagine AI")}</CardTitle>
                  <CardDescription className="text-[11px]">{t("DALL-E · preview inline · salvata in libreria")}</CardDescription>
                </div>
              </div>
              {brief && imagePrompt !== brief ? (
                <button type="button" onClick={() => setImagePrompt(brief)}
                  className="flex shrink-0 items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700 transition hover:bg-orange-100 max-md:text-[11px]">
                  <RefreshCw className="h-2.5 w-2.5" /> {t("Sincronizza")}
                </button>
              ) : brief ? (
                <span className="flex shrink-0 items-center gap-1 rounded-full border border-orange-100 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-600 max-md:text-[11px]">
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
                        ? "border-orange-400 bg-orange-50 shadow-sm"
                        : "border-gray-100 bg-gray-50 hover:border-orange-200"
                    )}>
                    <div className="flex h-7 items-center justify-center">
                      <div
                        className={cn("rounded-[3px] border-2 transition",
                          aspectRatio === value ? "border-orange-500 bg-orange-200" : "border-gray-300 bg-gray-100"
                        )}
                        style={{ width: rw, height: rh }}
                      />
                    </div>
                    <div className="text-center">
                      <p className={cn("text-[11px] font-bold leading-none", aspectRatio === value ? "text-orange-700" : "text-gray-500")}>{label}</p>
                      <p className={cn("mt-0.5 text-[9px] leading-none", aspectRatio === value ? "text-orange-500" : "text-gray-400")}>{sub}</p>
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
                        ? "border-orange-400 bg-orange-50"
                        : "border-gray-100 bg-gray-50 hover:border-orange-200"
                    )}>
                    <div className="flex w-full items-center justify-between">
                      <span className={cn("text-sm font-bold", imageQuality === value ? "text-orange-800" : "text-gray-700")}>{label}</span>
                      <span className={cn("text-[11px] font-semibold", imageQuality === value ? "text-orange-600" : "text-gray-400")}>{price}</span>
                    </div>
                    <span className={cn("text-[10px]", imageQuality === value ? "text-orange-500" : "text-gray-400")}>{desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Prompt visivo */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <Label className="text-xs font-medium text-slate-600">{t("Prompt visivo")}</Label>
                <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px] text-slate-500 hover:text-orange-600 max-md:text-[11px]"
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

            <Button onClick={() => onGenerateImage(imagePrompt)} disabled={isGeneratingImage || !imagePrompt.trim()} className="w-full bg-orange-500 hover:bg-orange-600 text-white">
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
                      className="relative flex items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-orange-200 bg-orange-50"
                      style={{ width: dim.w, height: dim.h }}>
                      <div className="text-center">
                        <Wand2 className="mx-auto mb-1.5 h-5 w-5 text-orange-300" />
                        <p className="text-[10px] font-medium text-orange-400 max-md:text-[11px]">{aspectRatio}</p>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
            {isGeneratingImage && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-orange-200 bg-orange-50 p-6 text-sm text-orange-700">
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
                    <Button aria-label={t("Rimuovi")} variant="ghost" size="sm" className="h-7 w-7 p-0"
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
                <span className="flex w-fit items-center gap-1 rounded-full border border-orange-100 bg-orange-50 px-2 py-0.5 text-[10px] font-medium text-orange-600 max-md:text-[11px]">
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
                <Button aria-label={t("Copia")} variant="ghost" size="sm" className="ml-auto h-6 px-2 text-xs"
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
                  {mediaScope}
                  {mediaReady && <span className="block">{mediaLib.length === 0
                    ? t("Nessun asset ancora · genera o carica")
                    : t("{n} asset · {n2} AI · {n3} upload", { n: mediaLib.length, n2: mediaLib.filter(m => m.source === "ai_generated").length, n3: mediaLib.filter(m => m.source === "upload").length })}</span>}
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
          {!mediaReady ? (
            <div role={mediaQuery.isError && !mediaQuery.isFetching ? "alert" : "status"} className="space-y-2 p-4 text-center text-sm">
              <p>{mediaStatus}</p>
              {companyId && !mediaQuery.isFetching && (
                <Button type="button" variant="outline" onClick={() => void mediaQuery.refetch()}>{t("Riprova")}</Button>
              )}
            </div>
          ) : mediaLib.length === 0 ? (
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
                              <button aria-label={t("Apri")} type="button"
                                onClick={() => m.public_url && window.open(m.public_url, "_blank")}
                                className="rounded-md bg-white/90 p-1 shadow-sm hover:bg-white">
                                <ArrowRightCircle className="h-3.5 w-3.5 text-slate-700" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>{t("Apri originale")}</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button aria-label={t("Elimina")} type="button"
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
                              ? "border-blue-200 bg-blue-50 text-blue-700"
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
  mediaScope,
  score,
  items,
  imageAssetsCount,
  videoAssetsCount,
}: {
  mediaScope: string;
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
        ? "border-orange-200 bg-orange-50 text-orange-700"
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
              {t("Controllo finale per evitare campagne con pochi angoli, asset incompleti o formati deboli.")} {mediaScope}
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
                  <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
                )}
                <p className="text-xs font-semibold text-slate-900">{item.label}</p>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{item.detail}</p>
            </div>
          ))}
        </div>
        {missing.length > 0 && (
          <Alert className="border-orange-200 bg-orange-50">
            <AlertTriangle className="h-4 w-4 text-orange-700" />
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
