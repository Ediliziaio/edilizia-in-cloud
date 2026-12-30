import { usePortaleAuthorization } from "@/hooks/usePortaleAuthorization";
import { MODELLI_CORSO } from "@/lib/formazione/modelliCorso";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookMarked,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  ExternalLink,
  FileArchive,
  FileText,
  Flag,
  GraduationCap,
  Library,
  ListChecks,
  PlayCircle,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Video,
  WandSparkles,
} from "lucide-react";
import { toast } from "sonner";

import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { AccantoPagina, ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import {
  PORTAL_ALLOWED_MATERIAL_MIME_TYPES,
  PORTAL_MAX_MATERIAL_SIZE_BYTES,
  PORTAL_MATERIAL_ACCEPT,
  createPortalMaterialSignedUrl,
  isPortalLearningUnavailable,
  listPortalCourseEnrollments,
  listPortalCourses,
  logPortalCourseActivity,
  savePortalCourseEnrollment,
  savePortalCourse,
  uploadPortalMaterial,
} from "@/lib/portalLearningApi";
import { cn } from "@/lib/utils";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import {
  avanzamentoCorso,
  leggiModuliSpuntati,
  moduliDaMostrare,
  salvaModuliSpuntati,
} from "@/lib/formazione/avanzamentoCorsi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useSpunteAccount } from "@/hooks/useSpunteAccount";
import { leggiSpunteLocali, salvaSpunteAccount, scriviPreseVisione } from "@/lib/formazione/spunteAccount";

type PortalCourseStatus = "bozza" | "pubblicato" | "revisione";
type PortalArea = "sicurezza" | "procedure" | "commerciale" | "onboarding" | "tecnica";
type PortalAudience = "tutti" | "operai" | "ufficio" | "commerciali" | "capicantiere";
type PortalAssetType = "video" | "pdf" | "procedura" | "quiz" | "link" | "testo" | "immagine" | "documento";
type LearnerCourseFilter = "tutti" | "in_corso" | "da_iniziare" | "completati";
type PortalLessonBlockType =
  | "video"
  | "testo"
  | "pdf"
  | "checklist"
  | "quiz"
  | "download"
  | "link"
  | "presa_visione";
type PortalLessonBlockStatus = "pronto" | "manca_risorsa" | "consigliato";
type PortalLearnerView = "library" | "course";
type PortalCourseExperienceView = "overview" | "lesson";

interface PortalAsset {
  id: string;
  title: string;
  type: PortalAssetType;
  duration: string;
  moduleId?: string;
  source?: string;
  downloadUrl?: string;
  downloadable?: boolean;
  content?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
}

interface PortalLessonBlock {
  id: string;
  title: string;
  description: string;
  type: PortalLessonBlockType;
  status: PortalLessonBlockStatus;
  asset?: PortalAsset;
}

interface PortalAcknowledgementItem {
  id: string;
  title: string;
  description: string;
  courseTitle: string;
  moduleTitle: string;
  required: boolean;
  asset?: PortalAsset;
}

interface PortalModule {
  id: string;
  title: string;
  description: string;
  lessons: number;
  duration: string;
  completedRate: number;
}

interface PortalCourse {
  id: string;
  title: string;
  description: string;
  area: PortalArea;
  audience: PortalAudience;
  status: PortalCourseStatus;
  owner: string;
  updatedAt: string;
  enrolled: number;
  completion: number;
  modules: PortalModule[];
  assets: PortalAsset[];
  /**
   * Origine del corso dal punto di vista dell'azienda corrente.
   *   - "own"      → corso creato dall'azienda stessa (modificabile).
   *   - "platform" → corso del Superadmin concesso via grant (READ-ONLY:
   *     niente edit/delete/add module/upload asset; solo enrollment e
   *     tracking progress dei propri utenti).
   * Quando undefined, trattiamo come "own" per retrocompatibilità.
   */
  sourceType?: "own" | "platform";
  /** company_id del proprietario originale (utile per signed URL storage cross-company). */
  ownerCompanyId?: string;
}

interface PortalTemplate {
  id: string;
  title: string;
  description: string;
  area: PortalArea;
  audience: PortalAudience;
  modules: PortalModule[];
  assets: PortalAsset[];
}

const STORAGE_KEY = "eic-personale-portale-courses-v1";
const LEARNER_STATE_KEY = "eic-personale-portale-learner-state-v1";

function getPortalStorageKey(companyId: string | null | undefined) {
  return companyId ? `${STORAGE_KEY}:${companyId}` : STORAGE_KEY;
}

interface PortalLearnerState {
  completedModules: Record<string, boolean>;
  acknowledgements: Record<string, string>;
}

function getPortalLearnerStateKey(companyId: string | null | undefined, userId: string | null | undefined) {
  return [LEARNER_STATE_KEY, companyId ?? "locale", userId ?? "preview"].join(":");
}

function loadPortalLearnerState(companyId: string | null | undefined, userId: string | null | undefined): PortalLearnerState {
  const emptyState: PortalLearnerState = { completedModules: {}, acknowledgements: {} };
  if (typeof window === "undefined") return emptyState;

  try {
    const raw = window.localStorage.getItem(getPortalLearnerStateKey(companyId, userId));
    if (!raw) return emptyState;
    const parsed = JSON.parse(raw) as Partial<PortalLearnerState>;
    return {
      completedModules: parsed.completedModules && typeof parsed.completedModules === "object" ? parsed.completedModules : {},
      acknowledgements: parsed.acknowledgements && typeof parsed.acknowledgements === "object" ? parsed.acknowledgements : {},
    };
  } catch {
    return emptyState;
  }
}

const areaLabels: Record<PortalArea, string> = {
  sicurezza: "Sicurezza",
  procedure: "Procedure",
  commerciale: "Commerciale",
  onboarding: "Nuovi assunti",
  tecnica: "Tecnica",
};

const audienceLabels: Record<PortalAudience, string> = {
  tutti: "Tutta azienda",
  operai: "Operai",
  ufficio: "Ufficio",
  commerciali: "Commerciali",
  capicantiere: "Capicantiere",
};

const assetIcon: Record<PortalAssetType, typeof Video> = {
  video: Video,
  pdf: FileText,
  procedura: ClipboardCheck,
  quiz: CheckCircle2,
  link: Library,
  testo: FileText,
  immagine: Eye,
  documento: FileArchive,
};

const assetTypeLabels: Record<PortalAssetType, string> = {
  video: "Video",
  pdf: "PDF",
  procedura: "Procedura",
  quiz: "Quiz",
  link: "Link",
  testo: "Testo",
  immagine: "Immagine",
  documento: "Documento",
};

const contentAssetTypes = new Set<PortalAssetType>(["testo", "procedura", "quiz"]);
const learnerCourseFilters: LearnerCourseFilter[] = ["tutti", "in_corso", "da_iniziare", "completati"];

function isLearnerCourseFilter(value: string | null): value is LearnerCourseFilter {
  return Boolean(value && learnerCourseFilters.includes(value as LearnerCourseFilter));
}

function isPortalCourseExperienceView(value: string | null): value is PortalCourseExperienceView {
  return value === "overview" || value === "lesson";
}

const lessonBlockLabels: Record<PortalLessonBlockType, string> = {
  video: "Video",
  testo: "Testo",
  pdf: "PDF",
  checklist: "Checklist",
  quiz: "Quiz",
  download: "Download",
  link: "Link",
  presa_visione: "Presa visione",
};

const lessonBlockIcon: Record<PortalLessonBlockType, typeof Video> = {
  video: Video,
  testo: FileText,
  pdf: FileText,
  checklist: ClipboardCheck,
  quiz: CheckCircle2,
  download: Download,
  link: ExternalLink,
  presa_visione: ShieldCheck,
};

/** La copia tenuta nel browser: serve se la rete non risponde. Senza copia si parte vuoti, mai da corsi inventati. */
function loadCourses(companyId?: string | null): PortalCourse[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(getPortalStorageKey(companyId)) ?? "[]") as PortalCourse[];
    return Array.isArray(parsed) ? parsed.map(normalizePortalCourse) : [];
  } catch {
    return [];
  }
}

function normalizePortalCourse(course: PortalCourse): PortalCourse {
  return { ...course, modules: Array.isArray(course.modules) ? course.modules : [], assets: Array.isArray(course.assets) ? course.assets : [] };
}

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function isHttpUrl(value?: string) {
  return /^https?:\/\//i.test(value?.trim() ?? "");
}

function withPortalTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}

function getAssetModuleTitle(course: PortalCourse, asset: PortalAsset) {
  if (!asset.moduleId) return "Generale";
  return course.modules.find((module) => module.id === asset.moduleId)?.title ?? "Modulo collegato";
}

function getAssetActionLabel(asset: PortalAsset) {
  if (asset.content && !asset.downloadUrl && !asset.source) return "Apri";
  if (asset.type === "video") return "Guarda";
  if (asset.type === "link") return "Apri";
  if (asset.type === "testo" || asset.type === "procedura" || asset.type === "quiz") return "Apri";
  if (asset.type === "immagine") return "Visualizza";
  return asset.downloadable === false ? "Visualizza" : "Scarica";
}

function formatFileSize(size?: number) {
  if (!size || size <= 0) return "";
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function hasAssetResource(asset: PortalAsset) {
  return Boolean(asset.downloadUrl || asset.source || asset.content);
}

function isExplicitAcknowledgementAsset(asset: PortalAsset) {
  const searchableText = `${asset.title} ${asset.content ?? ""}`.toLowerCase();
  return /presa visione|conferma lettura|dichiara di aver letto|obbligatorio|regolamento|policy|privacy|attestato|firma presa visione|firma obbligatoria/.test(searchableText);
}

function isComplianceCourse(course?: PortalCourse) {
  return course?.area === "sicurezza" || course?.area === "procedure";
}

function isAcknowledgementCapableAsset(asset: PortalAsset) {
  return asset.type === "quiz" || asset.type === "procedura" || asset.type === "pdf" || asset.type === "documento" || asset.type === "testo";
}

function requiresAssetAcknowledgement(asset: PortalAsset, course?: PortalCourse) {
  const searchableText = `${asset.title} ${asset.content ?? ""} ${course?.title ?? ""} ${course?.description ?? ""}`.toLowerCase();
  return (
    asset.type === "quiz" ||
    isExplicitAcknowledgementAsset(asset) ||
    (isComplianceCourse(course) &&
      isAcknowledgementCapableAsset(asset) &&
      /manuale|procedura|regolamento|policy|privacy|sicurezza|dpi|verifica|attestato|obbligatorio/.test(searchableText))
  );
}

function getLessonBlockType(asset: PortalAsset): PortalLessonBlockType {
  if (isExplicitAcknowledgementAsset(asset) && asset.type !== "video" && asset.type !== "pdf") return "presa_visione";
  if (asset.type === "video") return "video";
  if (asset.type === "quiz") return "quiz";
  if (asset.type === "procedura") return "checklist";
  if (asset.type === "pdf") return "pdf";
  if (asset.type === "testo") return "testo";
  if (asset.type === "link") return "link";
  return asset.downloadable === false ? "testo" : "download";
}

function getLessonBlockDescription(asset: PortalAsset, course?: PortalCourse) {
  if (!hasAssetResource(asset)) return "Risorsa da collegare prima della pubblicazione.";
  if (requiresAssetAcknowledgement(asset, course)) return "Richiede conferma di lettura o completamento.";
  if (asset.type === "video") return "Contenuto principale da guardare.";
  if (asset.type === "quiz") return "Verifica finale o controllo apprendimento.";
  if (asset.type === "procedura") return "Checklist operativa da seguire.";
  if (asset.type === "pdf" || asset.type === "documento") return "Materiale scaricabile o consultabile.";
  if (asset.type === "link") return "Risorsa esterna collegata.";
  return "Contenuto testuale del modulo.";
}

function getRecommendedLessonBlocks(course: PortalCourse, module?: PortalModule, assets: PortalAsset[] = []): PortalLessonBlock[] {
  const hasVideo = assets.some((asset) => asset.type === "video");
  const hasReadableContent = assets.some((asset) => asset.type === "testo" || asset.type === "procedura");
  const hasDownload = assets.some((asset) => asset.type === "pdf" || asset.type === "documento" || asset.downloadable);
  const hasQuiz = assets.some((asset) => asset.type === "quiz");
  const hasAcknowledgement = assets.some((asset) => requiresAssetAcknowledgement(asset, course));
  const recommendations: PortalLessonBlock[] = [];
  const moduleId = module?.id ?? "generale";

  if (!hasVideo) {
    recommendations.push({
      id: `${course.id}:${moduleId}:recommended-video`,
      type: "video",
      title: "Intro video",
      description: "Consigliato per dare ritmo alla lezione.",
      status: "consigliato",
    });
  }
  if (!hasReadableContent) {
    recommendations.push({
      id: `${course.id}:${moduleId}:recommended-text`,
      type: "testo",
      title: "Testo operativo",
      description: "Sintesi chiara con passi e regole da seguire.",
      status: "consigliato",
    });
  }
  if (!hasDownload) {
    recommendations.push({
      id: `${course.id}:${moduleId}:recommended-download`,
      type: "download",
      title: "Materiale scaricabile",
      description: "PDF, manuale, procedura o allegato utile.",
      status: "consigliato",
    });
  }
  if (!hasQuiz) {
    recommendations.push({
      id: `${course.id}:${moduleId}:recommended-quiz`,
      type: "quiz",
      title: "Verifica finale",
      description: "Domande rapide per controllare la comprensione.",
      status: "consigliato",
    });
  }
  if (!hasAcknowledgement && (course.area === "sicurezza" || course.area === "procedure")) {
    recommendations.push({
      id: `${course.id}:${moduleId}:recommended-ack`,
      type: "presa_visione",
      title: "Presa visione",
      description: "Firma o conferma necessaria per procedure critiche.",
      status: "consigliato",
    });
  }

  return recommendations;
}

function getLessonBlocksForModule(course: PortalCourse, module?: PortalModule, includeGeneral = true): PortalLessonBlock[] {
  const moduleAssets = module ? course.assets.filter((asset) => asset.moduleId === module.id) : [];
  const generalAssets = includeGeneral ? course.assets.filter((asset) => !asset.moduleId) : [];
  const assets = module ? [...moduleAssets, ...generalAssets] : course.assets;
  const assetBlocks = assets.map((asset) => ({
    id: `${course.id}:${module?.id ?? asset.moduleId ?? "generale"}:${asset.id}`,
    title: asset.title,
    description: getLessonBlockDescription(asset, course),
    type: getLessonBlockType(asset),
    status: hasAssetResource(asset) ? "pronto" : "manca_risorsa",
    asset,
  }) satisfies PortalLessonBlock);

  return [...assetBlocks, ...getRecommendedLessonBlocks(course, module, assets)];
}

function getAcknowledgementItems(course: PortalCourse, module?: PortalModule): PortalAcknowledgementItem[] {
  const moduleAssets = module ? course.assets.filter((asset) => asset.moduleId === module.id) : [];
  const generalAssets = course.assets.filter((asset) => !asset.moduleId);
  const scopedAssets = module ? [...moduleAssets, ...generalAssets] : course.assets;
  const assetItems = scopedAssets
    .filter((asset) => requiresAssetAcknowledgement(asset, course))
    .map((asset) => ({
      id: `${course.id}:${asset.id}`,
      title: asset.title,
      description:
        asset.type === "quiz"
          ? "Verifica o quiz collegato al percorso."
          : "Documento o contenuto che richiede conferma di lettura.",
      courseTitle: course.title,
      moduleTitle: getAssetModuleTitle(course, asset),
      required: true,
      asset,
    }));

  if (assetItems.length > 0) return assetItems;
  if (course.area !== "sicurezza" && course.area !== "procedure") return [];

  return [
    {
      id: `${course.id}:${module?.id ?? "course"}:acknowledgement`,
      title: module ? `Presa visione ${module.title}` : `Presa visione ${course.title}`,
      description: "Conferma richiesta per tracciare procedure, sicurezza o regole operative.",
      courseTitle: course.title,
      moduleTitle: module?.title ?? "Corso completo",
      required: true,
    },
  ];
}

function inferAssetType(file: File): PortalAssetType {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("image/")) return "immagine";
  if (file.type === "application/pdf") return "pdf";
  if (file.type.startsWith("text/")) return "testo";
  return "documento";
}

function getAssetStorageHint(asset: PortalAsset) {
  const fileSize = formatFileSize(asset.fileSize);
  if (asset.fileName && fileSize) return `${asset.fileName} · ${fileSize}`;
  if (asset.fileName) return asset.fileName;
  if (asset.source) return asset.source;
  if (asset.content) return "Anteprima disponibile nel portale";
  return "Da collegare in gestione";
}

function validateMaterialFile(file: File) {
  if (file.size > PORTAL_MAX_MATERIAL_SIZE_BYTES) {
    return `File troppo grande: massimo ${formatFileSize(PORTAL_MAX_MATERIAL_SIZE_BYTES)}.`;
  }
  if (file.type && !PORTAL_ALLOWED_MATERIAL_MIME_TYPES.includes(file.type)) {
    return "Formato non supportato. Usa PDF, video, immagini, testo, DOCX o PPTX.";
  }
  return null;
}

function getCourseQuality(course?: PortalCourse) {
  if (!course) {
    return {
      score: 0,
      checks: [
        { label: "Corso selezionato", done: false },
        { label: "Moduli presenti", done: false },
        { label: "Materiali caricati", done: false },
        { label: "Accessi definiti", done: false },
      ],
    };
  }

  const moduleIds = new Set(course.modules.map((module) => module.id));
  const assetsHaveContent = course.assets.every((asset) =>
    Boolean(
      asset.content ||
        isHttpUrl(asset.downloadUrl) ||
        isHttpUrl(asset.source) ||
        (asset.source && !asset.source.startsWith("locale/")),
    ),
  );
  const noOrphanAssets = course.assets.every((asset) => !asset.moduleId || moduleIds.has(asset.moduleId));
  const checks = [
    { label: "Titolo e descrizione completi", done: Boolean(course.title.trim() && course.description.trim()) },
    { label: "Almeno 2 moduli", done: course.modules.length >= 2 },
    { label: "Materiali apribili", done: course.assets.length > 0 && assetsHaveContent },
    { label: "Materiali senza orfani", done: noOrphanAssets },
    { label: "Pubblico definito", done: Boolean(course.audience) },
  ];
  const score = Math.round((checks.filter((check) => check.done).length / checks.length) * 100);
  return { score, checks };
}

function getLearnerCourseStatus(course: PortalCourse, completion = course.completion): LearnerCourseFilter {
  if (completion >= 100) return "completati";
  if (completion <= 0) return "da_iniziare";
  return "in_corso";
}

function cloneTemplateCourse(template: PortalTemplate): PortalCourse {
  const moduleIdMap = new Map(template.modules.map((module) => [module.id, createId("module")]));
  return {
    id: createId("course"),
    title: template.title,
    description: template.description,
    area: template.area,
    audience: template.audience,
    status: "bozza",
    owner: "Team",
    updatedAt: "Creato ora",
    enrolled: 0,
    completion: 0,
    modules: template.modules.map((module) => ({ ...module, id: moduleIdMap.get(module.id) ?? createId("module") })),
    assets: template.assets.map((asset) => ({
      ...asset,
      id: createId("asset"),
      moduleId: asset.moduleId ? moduleIdMap.get(asset.moduleId) : undefined,
    })),
  };
}

/**
 * Dal 22/12/2026 questa pagina la apre solo il Superadmin (portalContext="admin"), sulla PLATFORM_ADMIN_COMPANY_ID: chi
 * riceve i corsi si decide in AdminPortaleDistributionBar, quindi non si parla di operai o capicantiere. Nelle aziende i
 * corsi si fanno in «Crea corsi» (CreaCorsiPage) e si seguono in «La mia formazione» (FormazioneDipendente).
 */
export interface PortalePageProps {
  portalContext?: "azienda" | "admin";
}

export default function PortalePage({ portalContext = "azienda" }: PortalePageProps = {}) {
  // Le azioni del Portale formativo: un «nega» del titolare ferma il gesto e lo dice.
  const portale = usePortaleAuthorization();
  const negatoPortale = (consentito: boolean) => {
    if (consentito) return false;
    toast.error(t("Il titolare ti ha tolto questa operazione del Portale formativo."), { id: "portale-negato" });
    return true;
  };
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  const userId = user?.id ?? null;
  const isAdminContext = portalContext === "admin";
  const [courses, setCourses] = useState<PortalCourse[]>(() =>
    isAdminContext ? [] : loadCourses(companyId),
  );
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id ?? "");
  const [remoteEnabled, setRemoteEnabled] = useState(false);
  const [activeTab, setActiveTab] = useState("preview");
  const [search, setSearch] = useState("");
  const [areaFilter, setAreaFilter] = useState<PortalArea | "tutte">("tutte");
  const [courseDialogOpen, setCourseDialogOpen] = useState(false);
  const [assetDialogOpen, setAssetDialogOpen] = useState(false);
  const [accessDialogOpen, setAccessDialogOpen] = useState(false);
  const [assetUploading, setAssetUploading] = useState(false);
  const [assetPreview, setAssetPreview] = useState<PortalAsset | null>(null);
  const [courseDraft, setCourseDraft] = useState({
    title: "",
    description: "",
    area: "onboarding" as PortalArea,
    audience: "tutti" as PortalAudience,
  });
  const [assetDraft, setAssetDraft] = useState({
    title: "",
    type: "pdf" as PortalAssetType,
    duration: "",
    moduleId: "generale",
    source: "",
    content: "",
    file: null as File | null,
    downloadable: true,
  });
  const mountedRef = useRef(true);
  const saveStateRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    saving: boolean;
    pending: PortalCourse | null;
  }>({
    timer: null,
    saving: false,
    pending: null,
  });

  const flushPortalSave = () => {
    if (!remoteEnabled || !companyId || saveStateRef.current.saving || !saveStateRef.current.pending) return;

    const courseToSave = saveStateRef.current.pending;
    saveStateRef.current.pending = null;
    saveStateRef.current.saving = true;

    withPortalTimeout(savePortalCourse(companyId, courseToSave), 10_000, "Salvataggio remoto del Portale troppo lento.")
      .catch((error) => {
        if (!mountedRef.current) return;
        if (!isPortalLearningUnavailable(error)) {
          toast.error(t("Salvataggio remoto non riuscito"), {
            description: t("La modifica resta salvata localmente. Riprova quando la sincronizzazione è disponibile."),
          });
        }
      })
      .finally(() => {
        saveStateRef.current.saving = false;
        if (mountedRef.current && saveStateRef.current.pending) {
          flushPortalSave();
        }
      });
  };

  useEffect(() => {
    const saveState = saveStateRef.current;
    return () => {
      mountedRef.current = false;
      if (saveState.timer) {
        clearTimeout(saveState.timer);
      }
    };
  }, []);

  useEffect(() => {
    // In admin NON si riparte dalla copia nel browser: si parte vuoti e si aspetta il database.
    setCourses(isAdminContext ? [] : loadCourses(companyId));
  }, [companyId, isAdminContext]);

  useEffect(() => {
    if (!companyId) return;
    // In admin context il single source of truth è il DB Supabase (RLS
    // scoped sulla PLATFORM_ADMIN_COMPANY_ID). Il backup localStorage è
    // utile per aziende offline-first ma per il superadmin sarebbe solo
    // un punto di drift con la realtà.
    if (isAdminContext) return;
    try {
      window.localStorage.setItem(getPortalStorageKey(companyId), JSON.stringify(courses));
    } catch {
      // La pagina deve restare utilizzabile anche se il browser blocca lo storage locale.
    }
  }, [companyId, courses, isAdminContext]);

  useEffect(() => {
    let active = true;
    if (!companyId) {
      setRemoteEnabled(false);
      return () => {
        active = false;
      };
    }

    // Sync resiliente: la prima query può scadere se il mount scatena molte
    // richieste supabase in parallelo (badge sidebar, dashboard, audience,
    // enrollments…) e il pooler è momentaneamente sotto carico. Invece di
    // cadere subito in "modalità locale", riproviamo fino a 3 volte con
    // backoff crescente e timeout più generosi sui tentativi successivi.
    const fetchRemoteCoursesWithRetry = async (): Promise<
      Awaited<ReturnType<typeof listPortalCourses>>
    > => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          return await withPortalTimeout(
            listPortalCourses(companyId),
            attempt === 1 ? 9_000 : 15_000,
            "La sincronizzazione del Portale sta impiegando troppo tempo.",
          );
        } catch (error) {
          lastError = error;
          if (attempt < 3 && active) {
            await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
          }
        }
      }
      throw lastError;
    };
    fetchRemoteCoursesWithRetry()
      .then((remoteCourses) => {
        if (!active) return;
        setRemoteEnabled(true);
        // Un'azienda senza corsi vede che non ne ha. Fino al 22/12/2026 qui se ne salvavano tre di esempio, due già
        // pubblicati e segnati «obbligatori», in ogni azienda che apriva la pagina.
        setCourses(remoteCourses.map(normalizePortalCourse));
        setSelectedCourseId((current) =>
          remoteCourses.some((course) => course.id === current) ? current : remoteCourses[0]?.id ?? "",
        );
      })
      .catch((error) => {
        if (!active) return;
        setRemoteEnabled(false);
        if (!isPortalLearningUnavailable(error)) {
          toast.error(t("Portale in modalità locale"), {
            description: t("Non riesco a sincronizzare i corsi ora, ma puoi continuare a lavorare."),
          });
        }
      });

    return () => {
      active = false;
    };
  }, [companyId]);

  useEffect(() => {
    if (!courses.some((course) => course.id === selectedCourseId)) {
      setSelectedCourseId(courses[0]?.id ?? "");
    }
  }, [courses, selectedCourseId]);

  const selectedCourse = courses.find((course) => course.id === selectedCourseId) ?? courses[0];

  // ── Read-only enforcement per corsi platform concessi via grant ──────
  // Un corso con sourceType="platform" è di proprietà del Superadmin: l'azienda
  // riceve accesso read-only via portal_course_grants. Le RLS DB già bloccano
  // gli UPDATE/INSERT cross-company, ma vogliamo intercettare a livello UI
  // per UX pulita (niente bottoni che falliscono al click).
  const isCourseReadOnly = selectedCourse?.sourceType === "platform";

  const persistCourse = (course: PortalCourse) => {
    // Niente sync remoto per i corsi platform (read-only).
    // Il PortalePage usa lo stato locale anche per i corsi platform — i grants
    // gestiscono la SELECT, ma una UPDATE accidentale verrebbe respinta dalla
    // RLS WITH CHECK. Guardia client per evitare il network roundtrip.
    if (course.sourceType === "platform") return;
    if (!remoteEnabled || !companyId) return;
    saveStateRef.current.pending = course;
    if (saveStateRef.current.timer) {
      clearTimeout(saveStateRef.current.timer);
    }
    saveStateRef.current.timer = setTimeout(flushPortalSave, 350);
  };

  const filteredCourses = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    return courses.filter((course) => {
      const matchesArea = areaFilter === "tutte" || course.area === areaFilter;
      const matchesSearch =
        !normalized ||
        course.title.toLowerCase().includes(normalized) ||
        course.description.toLowerCase().includes(normalized) ||
        areaLabels[course.area].toLowerCase().includes(normalized);
      return matchesArea && matchesSearch;
    });
  }, [areaFilter, courses, search]);

  const stats = useMemo(() => {
    const published = courses.filter((course) => course.status === "pubblicato").length;
    const totalEnrolled = courses.reduce((sum, course) => sum + course.enrolled, 0);
    const avgCompletion = courses.length
      ? Math.round(courses.reduce((sum, course) => sum + course.completion, 0) / courses.length)
      : 0;
    const assets = courses.reduce((sum, course) => sum + course.assets.length, 0);
    const inReview = courses.filter((course) => course.status === "revisione").length;
    return { published, totalEnrolled, avgCompletion, assets, inReview };
  }, [courses]);

  const quality = useMemo(() => getCourseQuality(selectedCourse), [selectedCourse]);

  // Creazione a 1 clic: niente dialog a monte. Crea una bozza con default
  // sensati e apre subito «Contenuti» — titolo e impostazioni si modificano
  // in-place lì (vedi editable title + "Impostazioni" nel CourseBuilder).
  const createCourseQuick = () => {
    if (negatoPortale(portale.crea)) return;
    const newCourse: PortalCourse = {
      id: createId("course"),
      title: "Nuovo corso senza titolo",
      description: "Nuovo percorso formativo pronto per essere strutturato in moduli.",
      area: "onboarding",
      audience: "tutti",
      status: "bozza",
      owner: "Team",
      updatedAt: "Creato ora",
      enrolled: 0,
      completion: 0,
      modules: [
        {
          id: createId("module"),
          title: "Modulo introduttivo",
          description: "Aggiungi lezioni, video, PDF o procedure operative.",
          lessons: 0,
          duration: "Da completare",
          completedRate: 0,
        },
      ],
      assets: [],
    };

    setCourses((prev) => [newCourse, ...prev]);
    setSelectedCourseId(newCourse.id);
    setActiveTab("builder");
    persistCourse(newCourse);
    toast.success(t("Bozza creata — dai un titolo e aggiungi i contenuti."));
  };

  // Patch dei metadati del corso selezionato. persistCourse è già debounced
  // (350ms) e ignora i corsi platform → sicuro anche a ogni battuta del titolo.
  const updateCourseMeta = (patch: Partial<PortalCourse>) => {
    if (!selectedCourse || selectedCourse.sourceType === "platform") return;
    if (negatoPortale(portale.modifica)) return;
    const updated: PortalCourse = { ...selectedCourse, ...patch, updatedAt: "Modificato ora" };
    setCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    persistCourse(updated);
  };

  // Apre il dialog "Impostazioni corso" precompilato dal corso selezionato.
  const openCourseSettings = () => {
    if (!selectedCourse) return;
    setCourseDraft({
      title: selectedCourse.title,
      description: selectedCourse.description,
      area: selectedCourse.area,
      audience: selectedCourse.audience,
    });
    setCourseDialogOpen(true);
  };

  const saveCourseSettings = () => {
    if (!selectedCourse) return;
    if (!courseDraft.title.trim()) {
      toast.error(t("Il titolo non può essere vuoto."));
      return;
    }
    updateCourseMeta({
      title: courseDraft.title.trim(),
      description: courseDraft.description.trim() || selectedCourse.description,
      area: courseDraft.area,
      audience: courseDraft.audience,
    });
    setCourseDialogOpen(false);
    toast.success(t("Impostazioni corso salvate."));
  };

  const createFromTemplate = (template: PortalTemplate) => {
    const newCourse = cloneTemplateCourse(template);
    setCourses((prev) => [newCourse, ...prev]);
    setSelectedCourseId(newCourse.id);
    setActiveTab("builder");
    persistCourse(newCourse);
    toast.success(t("Template corso creato come bozza."));
  };

  // Aggiunta modulo a 1 clic: crea un modulo con titolo default e lo accoda —
  // titolo e descrizione si modificano poi in-place nella card (updateModule).
  const addModule = () => {
    if (!selectedCourse || selectedCourse.sourceType === "platform") return;
    if (negatoPortale(portale.modifica)) return;
    const module: PortalModule = {
      id: createId("module"),
      title: "Nuovo modulo",
      description: "Aggiungi lezioni, materiali e verifica.",
      lessons: 0,
      duration: "Da definire",
      completedRate: 0,
    };

    const nextCourse = { ...selectedCourse, modules: [...selectedCourse.modules, module], updatedAt: "Aggiornato ora" };
    setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
    persistCourse(nextCourse);
    toast.success(t("Modulo aggiunto — dagli titolo e contenuti qui sotto."));
  };

  // Patch inline di un modulo (titolo/descrizione). persistCourse è debounced.
  const updateModule = (moduleId: string, patch: Partial<PortalModule>) => {
    if (!selectedCourse || selectedCourse.sourceType === "platform") return;
    if (negatoPortale(portale.modifica)) return;
    const nextCourse: PortalCourse = {
      ...selectedCourse,
      modules: selectedCourse.modules.map((m) => (m.id === moduleId ? { ...m, ...patch } : m)),
      updatedAt: "Modificato ora",
    };
    setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
    persistCourse(nextCourse);
  };

  const addAsset = async () => {
    if (!selectedCourse || assetUploading) return;
    if (!assetDraft.title.trim()) {
      toast.error(t("Inserisci il nome del contenuto."));
      return;
    }
    if (!assetDraft.file && !assetDraft.source.trim() && !assetDraft.content.trim()) {
      toast.error(t("Aggiungi un file, un link o un testo."));
      return;
    }
    if (assetDraft.file) {
      const validationError = validateMaterialFile(assetDraft.file);
      if (validationError) {
        toast.error(validationError);
        return;
      }
    }

    setAssetUploading(true);
    try {
      let uploaded: Awaited<ReturnType<typeof uploadPortalMaterial>> | null = null;
      if (assetDraft.file && companyId) {
        try {
          uploaded = await withPortalTimeout(
            uploadPortalMaterial(companyId, selectedCourse.id, assetDraft.file),
            60_000,
            "Upload materiale oltre 60 secondi.",
          );
        } catch (error) {
          toast.warning(t("Upload remoto non disponibile"), {
            description: String(
              (error as { message?: string })?.message ??
                "Il materiale viene salvato come riferimento locale e potrai ricaricarlo quando lo storage e attivo.",
            ),
          });
        }
      }
      if (assetDraft.file && !companyId) {
        toast.info(t("File agganciato come bozza locale."), {
          description: t("Quando la sincronizzazione aziendale e disponibile verra caricato nello storage."),
        });
      }

      const manualSource = assetDraft.source.trim();
      const internalReference = manualSource && !isHttpUrl(manualSource) && !assetDraft.file ? manualSource : "";
      const source = uploaded?.path ?? (isHttpUrl(manualSource) ? manualSource : assetDraft.file ? `locale/${assetDraft.file.name}` : undefined);
      const linkedModuleId =
        assetDraft.moduleId !== "generale" && selectedCourse.modules.some((module) => module.id === assetDraft.moduleId)
          ? assetDraft.moduleId
          : undefined;
      const content = [assetDraft.content.trim(), internalReference ? `Riferimento interno: ${internalReference}` : ""]
        .filter(Boolean)
        .join("\n\n");
      const asset: PortalAsset = {
        id: createId("asset"),
        title: assetDraft.title.trim(),
        type: assetDraft.type,
        duration: assetDraft.duration.trim() || "Da definire",
        moduleId: linkedModuleId,
        source,
        downloadUrl: source,
        downloadable: assetDraft.downloadable,
        content: content || undefined,
        fileName: uploaded?.fileName ?? assetDraft.file?.name,
        fileSize: uploaded?.fileSize ?? assetDraft.file?.size,
        mimeType: uploaded?.mimeType ?? assetDraft.file?.type,
      };

      const nextCourse = { ...selectedCourse, assets: [asset, ...selectedCourse.assets], updatedAt: "Aggiornato ora" };
      setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
      persistCourse(nextCourse);
      setAssetDialogOpen(false);
      setAssetDraft({
        title: "",
        type: "pdf",
        duration: "",
        moduleId: "generale",
        source: "",
        content: "",
        file: null,
        downloadable: true,
      });
      toast.success(t("Materiale aggiunto al corso."));
    } finally {
      setAssetUploading(false);
    }
  };

  const updateSelectedCourse = (patch: Partial<PortalCourse>) => {
    if (!selectedCourse) return;
    // Corso della piattaforma (concesso via grant): sola lettura. Senza questo
    // guard la UI mostrava il nuovo stato/pubblico ma persistCourse lo scartava
    // in silenzio → modifica "fantasma" che spariva al reload.
    if (selectedCourse.sourceType === "platform") {
      toast.info(t("Corso fornito dalla piattaforma: è in sola lettura."));
      return;
    }
    const nextCourse = { ...selectedCourse, ...patch, updatedAt: "Aggiornato ora" };
    setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
    persistCourse(nextCourse);
  };

  const changeCourseStatus = (status: PortalCourseStatus) => {
    if (!selectedCourse) return false;
    if (selectedCourse.sourceType === "platform") {
      toast.info(t("Corso fornito dalla piattaforma: è in sola lettura."));
      return false;
    }
    // Il salvataggio riscrive anche moduli e materiali: pubblicare chiede pure «modificare».
    if (negatoPortale(portale.modifica && (status === "pubblicato" || selectedCourse.status === "pubblicato" ? portale.pubblica : true))) return false;
    if (status === "pubblicato") {
      const publishQuality = getCourseQuality(selectedCourse);
      if (publishQuality.score < 80) {
        toast.error(t("Corso non pronto per la pubblicazione."), {
          description: t("Completa moduli, materiali e accessi prima di renderlo visibile agli utenti."),
        });
        setActiveTab("builder");
        return false;
      }
    }
    updateSelectedCourse({ status });
    return true;
  };

  const duplicateCourse = () => {
    if (!selectedCourse) return;
    if (negatoPortale(portale.crea)) return;
    const moduleIdMap = new Map(selectedCourse.modules.map((module) => [module.id, createId("module")]));
    const copy: PortalCourse = {
      ...selectedCourse,
      id: createId("course"),
      title: `${selectedCourse.title} - copia`,
      status: "bozza",
      enrolled: 0,
      completion: 0,
      updatedAt: "Creato ora",
      // La copia è SEMPRE dell'azienda corrente: senza questo reset, duplicare
      // un corso concesso dalla piattaforma manteneva sourceType="platform" →
      // persistCourse la scartava e la copia spariva al reload.
      sourceType: "own",
      ownerCompanyId: companyId ?? selectedCourse.ownerCompanyId,
      modules: selectedCourse.modules.map((module) => ({
        ...module,
        id: moduleIdMap.get(module.id) ?? createId("module"),
      })),
      assets: selectedCourse.assets.map((asset) => ({
        ...asset,
        id: createId("asset"),
        moduleId: asset.moduleId ? moduleIdMap.get(asset.moduleId) : undefined,
      })),
    };
    setCourses((prev) => [copy, ...prev]);
    setSelectedCourseId(copy.id);
    persistCourse(copy);
    toast.success(t("Corso duplicato come bozza."));
  };

  const removeAsset = (assetId: string) => {
    if (!selectedCourse) return;
    const asset = selectedCourse.assets.find((item) => item.id === assetId);
    if (asset && !window.confirm(t("Rimuovere il materiale \"{title}\" dal corso?", { title: String(asset.title ?? "") }))) return;
    const nextCourse = {
      ...selectedCourse,
      assets: selectedCourse.assets.filter((asset) => asset.id !== assetId),
      updatedAt: "Aggiornato ora",
    };
    setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
    persistCourse(nextCourse);
    toast.success(t("Materiale rimosso dal corso."));
  };

  const removeModule = (moduleId: string) => {
    if (!selectedCourse) return;
    if (selectedCourse.modules.length <= 1) {
      toast.error(t("Mantieni almeno un modulo nel corso."));
      return;
    }
    const module = selectedCourse.modules.find((item) => item.id === moduleId);
    if (module && !window.confirm(t("Rimuovere il modulo \"{title}\"? I materiali collegati resteranno nel corso.", { title: String(module.title ?? "") }))) {
      return;
    }
    const nextCourse = {
      ...selectedCourse,
      modules: selectedCourse.modules.filter((module) => module.id !== moduleId),
      assets: selectedCourse.assets.map((asset) =>
        asset.moduleId === moduleId ? { ...asset, moduleId: undefined } : asset,
      ),
      updatedAt: "Aggiornato ora",
    };
    setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
    persistCourse(nextCourse);
    toast.success(t("Modulo rimosso."), {
      description: t("Gli eventuali materiali collegati sono stati spostati tra i contenuti generali."),
    });
  };

  const moveModule = (moduleId: string, direction: "up" | "down") => {
    if (!selectedCourse) return;
    const index = selectedCourse.modules.findIndex((module) => module.id === moduleId);
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= selectedCourse.modules.length) return;
    const modules = [...selectedCourse.modules];
    const [module] = modules.splice(index, 1);
    modules.splice(targetIndex, 0, module);
    const nextCourse = { ...selectedCourse, modules, updatedAt: "Aggiornato ora" };
    setCourses((prev) => prev.map((course) => (course.id === selectedCourse.id ? nextCourse : course)));
    persistCourse(nextCourse);
    toast.success(t("Ordine moduli aggiornato."));
  };

  const openAssetAction = async (asset: PortalAsset) => {
    const target = asset.downloadUrl ?? asset.source;
    const isLocalDraftFile = target?.startsWith("locale/");

    if (asset.content && (contentAssetTypes.has(asset.type) || !target || isLocalDraftFile)) {
      setAssetPreview(asset);
      return;
    }
    if (!target) {
      toast.error(t("Questo materiale non ha ancora un file o link collegato."));
      return;
    }
    if (target.startsWith("http")) {
      window.open(target, "_blank", "noopener,noreferrer");
      return;
    }
    if (target.startsWith("locale/")) {
      toast.info(t("Materiale in bozza locale"), {
        description: t("Il file sara apribile dopo upload nello storage del Portale."),
      });
      return;
    }
    try {
      const signedUrl = await withPortalTimeout(
        createPortalMaterialSignedUrl(target),
        10_000,
        "Apertura materiale troppo lenta.",
      );
      window.open(signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(t("Impossibile aprire il materiale"), {
        description: String((error as { message?: string })?.message ?? "Riprova piu tardi."),
      });
    }
  };

  const togglePublish = () => {
    if (!selectedCourse) return;
    const nextStatus: PortalCourseStatus = selectedCourse.status === "pubblicato" ? "revisione" : "pubblicato";
    if (changeCourseStatus(nextStatus)) {
      toast.success(nextStatus === "pubblicato" ? t("Corso pubblicato nel Portale.") : t("Corso riportato in revisione."));
    }
  };

  return (
    <div className="space-y-3">
      <ComandiPagina
        azioni={
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label={t("Carica materiale")} disabled={isCourseReadOnly} title={isCourseReadOnly ? t("Corso piattaforma · sola lettura") : undefined} onClick={() => setAssetDialogOpen(true)}>
            <UploadCloud aria-hidden="true" />
            <span className="max-sm:sr-only">{t("Carica materiale")}</span>
          </Button>
        }
        nuovo={{ etichetta: t("Nuovo corso"), breve: t("Nuovo"), onClick: createCourseQuick }}
      />
      <AccantoPagina>
        <VisteElenco
          comeSchede
          label={t("Corsi")}
          valore={activeTab}
          onCambia={setActiveTab}
          viste={[{ id: "corsi", nome: t("Corsi") }, { id: "builder", nome: t("Contenuti") }, { id: "preview", nome: t("Pagina utente") }]}
        />
      </AccantoPagina>

      {/* Dialog "Impostazioni corso": modifica i metadati del corso
          selezionato. Aperto da «Contenuti» (openCourseSettings), non più
          alla creazione. */}
      <Dialog open={courseDialogOpen} onOpenChange={setCourseDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("Impostazioni corso")}</DialogTitle>
            <DialogDescription>
              {t("Modifica titolo, descrizione, area e pubblico del corso selezionato.")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="course-title">
                {t("Titolo corso")}
              </label>
              <Input
                id="course-title"
                value={courseDraft.title}
                onChange={(event) => setCourseDraft((prev) => ({ ...prev, title: event.target.value }))}
                placeholder={t("Es. Procedura posa serramenti")}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="course-description">
                {t("Descrizione")}
              </label>
              <Textarea
                id="course-description"
                value={courseDraft.description}
                onChange={(event) => setCourseDraft((prev) => ({ ...prev, description: event.target.value }))}
                placeholder={t("Cosa deve imparare il team e quando usare questo percorso.")}
                rows={4}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="course-area">{t("Area")}</label>
                <Select
                  value={courseDraft.area}
                  onValueChange={(value) => setCourseDraft((prev) => ({ ...prev, area: value as PortalArea }))}
                >
                  <SelectTrigger id="course-area">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(areaLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {/* Select Audience nascosta in admin context (operai/
                  capicantiere non hanno senso per team Superadmin).
                  courseDraft.audience resta "tutti" come default →
                  conforme allo schema DB. */}
              {!isAdminContext && (
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="course-access">{t("Accesso")}</label>
                  <Select
                    value={courseDraft.audience}
                    onValueChange={(value) =>
                      setCourseDraft((prev) => ({ ...prev, audience: value as PortalAudience }))
                    }
                  >
                    <SelectTrigger id="course-access">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(audienceLabels).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCourseDialogOpen(false)}>
              {t("Annulla")}
            </Button>
            <Button onClick={saveCourseSettings}>
              {t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={assetDialogOpen} onOpenChange={setAssetDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Aggiungi materiale")}</DialogTitle>
            <DialogDescription>
              {t("Inserisci video, PDF, link, quiz o procedura nel corso selezionato.")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              {t("Corso selezionato:")} <span className="font-semibold text-foreground">{selectedCourse?.title}</span>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-title">
                {t("Nome contenuto")}
              </label>
              <Input
                id="asset-title"
                value={assetDraft.title}
                onChange={(event) => setAssetDraft((prev) => ({ ...prev, title: event.target.value }))}
                placeholder={t("Es. Video sopralluogo consultivo")}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-type">{t("Tipo")}</label>
                <Select
                  value={assetDraft.type}
                  onValueChange={(value) =>
                    setAssetDraft((prev) => ({
                      ...prev,
                      type: value as PortalAssetType,
                      downloadable: value === "video" || value === "testo" ? false : prev.downloadable,
                    }))
                  }
                >
                  <SelectTrigger id="asset-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(assetTypeLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-duration">
                  {t("Durata / dettaglio")}
                </label>
                <Input
                  id="asset-duration"
                  value={assetDraft.duration}
                  onChange={(event) => setAssetDraft((prev) => ({ ...prev, duration: event.target.value }))}
                  placeholder={t("Es. 12 min")}
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-module">{t("Modulo collegato")}</label>
              <Select
                value={assetDraft.moduleId}
                onValueChange={(value) => setAssetDraft((prev) => ({ ...prev, moduleId: value }))}
              >
                <SelectTrigger id="asset-module">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="generale">{t("Materiale generale del corso")}</SelectItem>
                  {selectedCourse?.modules.map((module) => (
                    <SelectItem key={module.id} value={module.id}>
                      {module.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-file">
                {t("Carica file")}
              </label>
              <Input
                id="asset-file"
                type="file"
                accept={PORTAL_MATERIAL_ACCEPT}
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (file) {
                    const validationError = validateMaterialFile(file);
                    if (validationError) {
                      toast.error(validationError);
                      event.currentTarget.value = "";
                      setAssetDraft((prev) => ({ ...prev, file: null }));
                      return;
                    }
                  }
                  setAssetDraft((prev) => ({
                    ...prev,
                    file,
                    type: file ? inferAssetType(file) : prev.type,
                    title: prev.title || file?.name.replace(/\.[^.]+$/, "") || "",
                    duration: prev.duration || (file ? formatFileSize(file.size) : ""),
                    downloadable: file?.type.startsWith("video/") ? false : prev.downloadable,
                  }));
                }}
                className="cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1 file:text-sm file:font-medium file:text-foreground"
              />
              {assetDraft.file && (
                <p className="text-xs text-muted-foreground">
                  {assetDraft.file.name} · {formatFileSize(assetDraft.file.size)} · {assetDraft.file.type || t("file")}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-source">
                {t("Link o riferimento alternativo")}
              </label>
              <Input
                id="asset-source"
                value={assetDraft.source}
                onChange={(event) => setAssetDraft((prev) => ({ ...prev, source: event.target.value }))}
                placeholder={t("Es. https://video-corso.it oppure cartella/nota interna")}
              />
              <p className="text-xs text-muted-foreground">
                {t("Se carichi un file viene salvato nel bucket privato; se inserisci un URL viene aperto come link.")}
              </p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="asset-content">
                {t("Testo, istruzioni o procedura")}
              </label>
              <Textarea
                id="asset-content"
                value={assetDraft.content}
                onChange={(event) => setAssetDraft((prev) => ({ ...prev, content: event.target.value }))}
                placeholder={t("Scrivi qui una lezione testuale, una checklist, una procedura o le domande del quiz.")}
                rows={4}
              />
            </div>
            <label className="flex items-start gap-3 rounded-md border px-3 py-2">
              <Checkbox
                checked={assetDraft.downloadable}
                onCheckedChange={(checked) =>
                  setAssetDraft((prev) => ({ ...prev, downloadable: checked === true }))
                }
              />
              <span>
                <span className="block text-sm font-semibold text-foreground">{t("Scaricabile dall'utente")}</span>
                <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                  {t("Disattiva per video o contenuti che devono restare solo in consultazione.")}
                </span>
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssetDialogOpen(false)} disabled={assetUploading}>
              {t("Annulla")}
            </Button>
            <Button onClick={addAsset} disabled={assetUploading}>
              {assetUploading ? t("Caricamento...") : t("Aggiungi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {activeTab !== "preview" && (
        <NumeriPagina titolo={t("Corsi")} icona={BookMarked} numeri={[
          { nome: t("Corsi pubblicati"), valore: stats.published },
          { nome: t("In revisione"), valore: stats.inReview, tono: "attenzione" },
          { nome: t("Iscrizioni team"), valore: stats.totalEnrolled },
          { nome: t("Completamento"), valore: `${stats.avgCompletion}%` },
          { nome: t("Materiali"), valore: stats.assets },
        ]} />
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsContent value="corsi" className="mt-0 space-y-3">
          <BarraElenco label={t("Corsi")}>
            <CampoRicerca etichetta={t("Cerca corso, manuale o procedura")} placeholder={t("Cerca corso, manuale o procedura")} valore={search} onCambia={setSearch} />
            <TendinaBarra etichetta={t("Filtra corsi per area")} valore={areaFilter} onCambia={(value) => setAreaFilter(value as PortalArea | "tutte")}>
              <option value="tutte">{t("Tutte le aree")}</option>
              {Object.entries(areaLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </TendinaBarra>
          </BarraElenco>

          <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(22rem,1fr)]">
            <div className="min-w-0 space-y-3">
              <Card className="overflow-hidden">
                {filteredCourses.length === 0 ? (
                  <StatoVuoto icona={Search} titolo={t("Nessun corso trovato")} testo={t("Modifica ricerca o filtro per vedere altri contenuti.")} />
                ) : (
                  <ElencoTabella
                    nome={t("Corsi")}
                    righe={filteredCourses}
                    chiave={(course) => course.id}
                    scelta={selectedCourse?.id}
                    onRiga={(course) => setSelectedCourseId(course.id)}
                    colonne={[
                      { titolo: t("Corso"), suggerimento: (course) => course.description, classe: "max-w-72 truncate", cella: (course) => (
                        <button type="button" aria-pressed={course.id === selectedCourse?.id} onClick={() => setSelectedCourseId(course.id)} className="max-w-full text-left hover:underline md:truncate">{course.title}</button>
                      ) },
                      { titolo: t("Area"), cella: (course) => t(areaLabels[course.area]) },
                      { titolo: t("Stato"), telefono: "destra", cella: (course) => <StatoCorso course={course} /> },
                      { titolo: t("Moduli"), numero: true, cella: (course) => course.modules.length },
                      { titolo: t("Iscritti"), numero: true, cella: (course) => course.enrolled ?? "—" },
                      { titolo: t("Completato"), numero: true, cella: (course) => (course.completion == null ? "—" : `${course.completion}%`) },
                    ]}
                  />
                )}
              </Card>

              <Riquadro pieno icona={WandSparkles} titolo={t("Parti da un modello")}>
                <ul className="divide-y">
                  {MODELLI_CORSO.map((template) => (
                    <li key={template.id} className="flex items-center gap-3 px-3 py-2 sm:px-4">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{template.title}</p>
                        <p className="text-xs text-muted-foreground">{template.description}</p>
                      </div>
                      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label={`${t("Usa questo modello")}: ${template.title}`} onClick={() => createFromTemplate(template)}>{t("Usa")}</Button>
                    </li>
                  ))}
                </ul>
              </Riquadro>
            </div>

            <div className="min-w-0 space-y-3">
              <CourseDetailPanel
                course={selectedCourse}
                onPublish={togglePublish}
                onDuplicate={duplicateCourse}
                onOpenAccess={() => setAccessDialogOpen(true)}
                hideAudienceUi={isAdminContext}
              />
              <QualitaCorso course={selectedCourse} quality={quality} onOpenModule={() => { addModule(); setActiveTab("builder"); }} onOpenAsset={() => setAssetDialogOpen(true)} />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="builder" className="mt-0">
          <CourseBuilder
            laterale={<QualitaCorso course={selectedCourse} quality={quality} onOpenModule={addModule} onOpenAsset={() => setAssetDialogOpen(true)} />}
            course={selectedCourse}
            onAddAsset={() => setAssetDialogOpen(true)}
            onAddModule={addModule}
            onPublish={togglePublish}
            onMoveModule={moveModule}
            onRemoveModule={removeModule}
            onRemoveAsset={removeAsset}
            onOpenAsset={openAssetAction}
            onUpdateTitle={(title) => updateCourseMeta({ title })}
            onOpenSettings={openCourseSettings}
            onCreateCourse={createCourseQuick}
            onUpdateModule={updateModule}
          />
        </TabsContent>

        <TabsContent value="preview" className="mt-0">
          <PortalPreview
            course={selectedCourse}
            courses={courses}
            companyId={companyId}
            userId={userId}
            onOpenAsset={openAssetAction}
            nomeAcademy={
              !isAdminContext && effectiveCompany?.name ? `${nomeSenzaFormaGiuridica(effectiveCompany.name)} Academy` : "Academy"
            }
          />
        </TabsContent>
      </Tabs>

      <Dialog open={accessDialogOpen} onOpenChange={setAccessDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Gestisci accessi corso")}</DialogTitle>
            <DialogDescription>
              {t("Decidi chi vede il percorso nel portale e in quale stato pubblicarlo.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-md border bg-muted/40 px-3 py-2">
              <p className="text-sm font-semibold text-foreground">{selectedCourse?.title}</p>
              <p className="text-xs text-muted-foreground">{selectedCourse?.description}</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-muted-foreground" htmlFor="course-audience">{t("Pubblico")}</label>
              <Select
                value={selectedCourse?.audience ?? "tutti"}
                onValueChange={(value) => updateSelectedCourse({ audience: value as PortalAudience })}
              >
                <SelectTrigger id="course-audience">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(audienceLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {(["bozza", "revisione", "pubblicato"] as PortalCourseStatus[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    if (changeCourseStatus(status)) {
                      toast.success(status === "pubblicato" ? t("Corso pubblicato nel Portale.") : t("Stato corso aggiornato."));
                    }
                  }}
                  className={cn(
                    "rounded-md border px-3 py-2 text-left text-sm transition hover:bg-muted/50",
                    selectedCourse?.status === status && "border-orange-400 bg-orange-50 dark:bg-orange-500/10",
                  )}
                >
                  <span className="font-semibold">{t(STATI_CORSO[status].nome)}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {status === "pubblicato" ? t("Visibile") : status === "revisione" ? t("Controllo") : t("Privato")}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setAccessDialogOpen(false)}>
              {t("Salva accessi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(assetPreview)} onOpenChange={(open) => !open && setAssetPreview(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{assetPreview?.title ?? t("Materiale corso")}</DialogTitle>
            <DialogDescription>
              {assetPreview ? `${assetTypeLabels[assetPreview.type]} · ${assetPreview.duration}` : t("Contenuto del corso")}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto rounded-md border bg-muted/40 p-3">
            <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-6">
              {assetPreview?.content ?? "Nessun testo disponibile per questo materiale."}
            </pre>
          </div>
          <DialogFooter>
            <Button onClick={() => setAssetPreview(null)}>
              {t("Chiudi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const STATI_CORSO: Record<PortalCourseStatus, { nome: string; tono: TonoNumero }> = {
  bozza: { nome: "Bozza", tono: "spento" },
  pubblicato: { nome: "Pubblicato", tono: "buono" },
  revisione: { nome: "In revisione", tono: "attenzione" },
};

function StatoCorso({ course }: { course: PortalCourse }) {
  const t = useT();
  const stato = STATI_CORSO[course.status];
  return (
    <span className="inline-flex flex-wrap gap-x-2">
      <Stato tono={stato.tono}>{t(stato.nome)}</Stato>
      {course.sourceType === "platform" && <Stato tono="attenzione" title={t("Corso reso disponibile dalla piattaforma EdiliziaInCloud — sola lettura")}>{t("Piattaforma")}</Stato>}
    </span>
  );
}

/** Cosa manca al corso scelto e i due passi per completarlo. */
function QualitaCorso({ course, quality, onOpenModule, onOpenAsset }: {
  course?: PortalCourse;
  quality: ReturnType<typeof getCourseQuality>;
  onOpenModule: () => void;
  onOpenAsset: () => void;
}) {
  const t = useT();
  const azioni = [
    {
      titolo: course && course.modules.length < 2 ? t("Aggiungi almeno un secondo modulo") : t("Controlla ordine moduli"),
      testo: t("Percorsi brevi, ordinati e progressivi vengono completati di più."),
      apri: onOpenModule,
      icona: ListChecks,
    },
    {
      titolo: course && course.assets.length === 0 ? t("Collega un materiale pratico") : t("Aggiorna libreria contenuti"),
      testo: t("PDF, video, procedure e quiz rendono il portale realmente operativo."),
      apri: onOpenAsset,
      icona: UploadCloud,
    },
  ];
  return (
    <Riquadro icona={ListChecks} titolo={t("Qualità corso")} azioni={<span className="text-sm font-semibold tabular-nums">{quality.score}%</span>}>
      <Progress value={quality.score} className="h-1.5" />
      <ul className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {quality.checks.map((check) => (
          <li key={check.label} className={cn("flex items-center gap-1.5", check.done ? "text-muted-foreground" : "font-medium text-orange-700 dark:text-orange-300")}>
            {check.done ? <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-emerald-600" /> : <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
            {t(check.label)}
          </li>
        ))}
      </ul>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t("Prossime azioni")}</p>
        {azioni.map(({ titolo, testo, apri, icona: Icona }) => (
          <button key={titolo} type="button" onClick={apri} className="flex w-full items-start gap-2 rounded-md border px-2.5 py-2 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Icona aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
            <span><span className="block text-xs font-medium">{titolo}</span><span className="block text-xs text-muted-foreground">{testo}</span></span>
          </button>
        ))}
      </div>
    </Riquadro>
  );
}

function CourseDetailPanel({
  course,
  onPublish,
  onDuplicate,
  onOpenAccess,
  hideAudienceUi = false,
}: {
  course?: PortalCourse;
  onPublish: () => void;
  onDuplicate: () => void;
  onOpenAccess: () => void;
  /**
   * Quando true (admin context), nasconde "Accesso" tile + bottone "Accessi"
   * (che apriva il dialog azienda con audience operai/capicantiere — non senso
   * per superadmin). La gestione access cross-azienda è in
   * AdminPortaleDistributionBar.
   */
  hideAudienceUi?: boolean;
}) {
  const t = useT();
  const isPlatform = course?.sourceType === "platform";
  if (!course) {
    return <Card><StatoVuoto icona={GraduationCap} titolo={t("Seleziona un corso per vedere dettagli e moduli.")} /></Card>;
  }

  return (
    <Riquadro pieno icona={BookMarked} titolo={course.title} nota={course.description}>
      <div className="space-y-3 p-3 sm:px-4">
        {isPlatform && <Avviso>{t("Corso fornito dalla piattaforma EdiliziaInCloud — sola lettura")}</Avviso>}
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
          <InfoTile label={t("Stato")} value={<StatoCorso course={course} />} />
          <InfoTile label={t("Area")} value={t(areaLabels[course.area])} />
          {/* A chi è rivolto (operai, capicantiere) vale solo in azienda. */}
          {!hideAudienceUi && (
            <InfoTile label={t("Accesso")} value={t(audienceLabels[course.audience])} />
          )}
          <InfoTile label={t("Proprietario")} value={course.owner} />
          <InfoTile label={t("Completamento medio")} value={course.completion == null ? "—" : `${course.completion}%`} />
        </dl>
        <p className="text-xs text-muted-foreground">{course.updatedAt}</p>
        <div className="flex flex-wrap gap-2 [&_button]:h-8 [&_button]:text-xs">
          <Button
            variant="outline"
            onClick={onPublish}
            disabled={isPlatform}
            className="gap-1.5"
            title={isPlatform ? t("Modifiche bloccate: il corso appartiene alla piattaforma") : undefined}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {course.status === "pubblicato" ? t("Revisione") : t("Pubblica")}
          </Button>
          {!hideAudienceUi && (
            <Button variant="outline" onClick={onOpenAccess} disabled={isPlatform} className="gap-1.5">
              <Settings2 className="h-3.5 w-3.5" />
              {t("Accessi")}
            </Button>
          )}
          <Button variant="outline" onClick={onDuplicate} className="gap-1.5">
            <Copy className="h-3.5 w-3.5" />
            {t("Duplica")}
          </Button>
        </div>
      </div>
      <div className="border-t">
        <p className="px-3 pb-1 pt-2.5 text-xs font-medium text-muted-foreground sm:px-4">{t("Moduli corso")} ({course.modules.length})</p>
        <ol className="divide-y">
          {course.modules.map((module, index) => (
            <li key={module.id} className="px-3 py-2 text-xs sm:px-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-sm font-medium">{index + 1}. {module.title}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{[module.duration, `${module.completedRate}%`].filter(Boolean).join(" · ")}</span>
              </div>
              {module.description && <p className="mt-0.5 text-muted-foreground">{module.description}</p>}
            </li>
          ))}
        </ol>
      </div>
    </Riquadro>
  );
}

function InfoTile({ label, value }: { label: string; value: ReactNode }) {
  return <div className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">{label}</dt><dd className="text-sm font-semibold tabular-nums">{value}</dd></div>;
}

function CourseBuilder({
  course,
  onAddAsset,
  onAddModule,
  onPublish,
  onMoveModule,
  onRemoveModule,
  onRemoveAsset,
  onOpenAsset,
  onUpdateTitle,
  onOpenSettings,
  onCreateCourse,
  onUpdateModule,
  laterale,
}: {
  course?: PortalCourse;
  /** Accanto ai moduli: cosa manca al corso. */
  laterale?: ReactNode;
  onAddAsset: () => void;
  onAddModule: () => void;
  onPublish: () => void;
  onMoveModule: (moduleId: string, direction: "up" | "down") => void;
  onRemoveModule: (moduleId: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onOpenAsset: (asset: PortalAsset) => void;
  onUpdateTitle?: (title: string) => void;
  onOpenSettings?: () => void;
  onCreateCourse?: () => void;
  onUpdateModule?: (moduleId: string, patch: Partial<PortalModule>) => void;
}) {
  const t = useT();
  if (!course) {
    return (
      <Card>
        <StatoVuoto icona={GraduationCap} titolo={t("Nessun corso selezionato")} testo={t("Crea un nuovo corso e inizia subito a strutturarlo, oppure scegline uno dalla scheda «Corsi».")}
          azione={onCreateCourse && <Button variant="outline" size="sm" onClick={onCreateCourse}>{t("Crea corso")}</Button>} />
      </Card>
    );
  }
  const isPlatform = course.sourceType === "platform";

  const assetsByType = course.assets.reduce<Record<PortalAssetType, number>>((acc, asset) => {
    acc[asset.type] = (acc[asset.type] ?? 0) + 1;
    return acc;
  }, {} as Record<PortalAssetType, number>);
  const unlinkedAssetCount = course.assets.filter((asset) => !asset.moduleId).length;

  const bloccato = isPlatform ? t("Corso piattaforma · sola lettura") : undefined;
  const campo = "w-full rounded-md border border-transparent bg-transparent px-1.5 py-0.5 outline-none hover:border-input focus-visible:border-input focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="space-y-3">
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
            <div className="min-w-0 flex-[1_1_16rem]">
              {isPlatform ? (
                <h2 className="text-sm font-semibold">{course.title}</h2>
              ) : (
                <input
                  value={course.title}
                  onChange={(event) => onUpdateTitle?.(event.target.value)}
                  placeholder={t("Titolo del corso")}
                  aria-label={t("Titolo corso")}
                  className={cn(campo, "-ml-1.5 text-sm font-semibold")}
                />
              )}
            </div>
            <div className="flex flex-wrap gap-2 [&_button]:h-8 [&_button]:gap-1.5 [&_button]:text-xs">
              {!isPlatform && onOpenSettings && (
                <Button variant="outline" size="sm" onClick={onOpenSettings}><Settings2 className="h-3.5 w-3.5" />{t("Impostazioni")}</Button>
              )}
              <Button variant="outline" size="sm" onClick={onAddModule} disabled={isPlatform} title={bloccato}><Plus className="h-3.5 w-3.5" />{t("Modulo")}</Button>
              <Button variant="outline" size="sm" onClick={onAddAsset} disabled={isPlatform} title={bloccato}><UploadCloud className="h-3.5 w-3.5" />{t("Materiale")}</Button>
              <Button variant="outline" size="sm" onClick={onPublish} disabled={isPlatform} title={bloccato}><CheckCircle2 className="h-3.5 w-3.5" />{course.status === "pubblicato" ? t("Revisione") : t("Pubblica")}</Button>
            </div>
          </div>
          {isPlatform && (
            <Avviso className="mx-3 mb-3">
              {t("Il contenuto è gestito centralmente, non è modificabile dalla tua azienda. Puoi però iscrivere il tuo team e tracciarne il completamento.")}
            </Avviso>
          )}
          <Valori className="border-t px-3 py-2 sm:px-4" voci={[
            { nome: t("Moduli"), valore: course.modules.length },
            { nome: t("Materiali"), valore: course.assets.length },
            { nome: t("Video"), valore: assetsByType.video ?? 0 },
            { nome: t("Documenti"), valore: (assetsByType.pdf ?? 0) + (assetsByType.documento ?? 0) },
          ]} />

          <ol className="divide-y border-t">
            {course.modules.map((module, index) => {
              const moduleAssets = course.assets.filter((asset) => asset.moduleId === module.id);
              const moduleLessonBlocks = getLessonBlocksForModule(course, module, false);
              return (
                <li key={module.id} className="space-y-2 px-3 py-3 sm:px-4">
                  <div className="flex items-start gap-2">
                    <span aria-hidden="true" className="w-5 shrink-0 pt-1 text-right text-sm font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      {isPlatform ? (
                        <>
                          <h3 className="text-sm font-semibold">{module.title}</h3>
                          <p className="text-xs text-muted-foreground">{module.description}</p>
                        </>
                      ) : (
                        <>
                          <input
                            value={module.title}
                            onChange={(event) => onUpdateModule?.(module.id, { title: event.target.value })}
                            placeholder={t("Titolo del modulo")}
                            aria-label={t("Titolo modulo {index}", { index: index + 1 })}
                            className={cn(campo, "text-sm font-semibold")}
                          />
                          <input
                            value={module.description}
                            onChange={(event) => onUpdateModule?.(module.id, { description: event.target.value })}
                            placeholder={t("Descrizione breve del modulo")}
                            aria-label={t("Descrizione modulo {index}", { index: index + 1 })}
                            className={cn(campo, "text-xs text-muted-foreground")}
                          />
                        </>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-0.5 [&_button]:h-7 [&_button]:w-7">
                      <Button variant="ghost" size="icon" disabled={index === 0 || isPlatform} onClick={() => onMoveModule(module.id, "up")} aria-label={t("Sposta modulo su")}><ArrowUp className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" disabled={index === course.modules.length - 1 || isPlatform} onClick={() => onMoveModule(module.id, "down")} aria-label={t("Sposta modulo giu")}><ArrowDown className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={() => onRemoveModule(module.id)} disabled={isPlatform} aria-label={t("Rimuovi modulo")}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  <div className="space-y-2 sm:pl-7">
                    <Valori voci={[
                      { nome: t("Lezioni"), valore: module.lessons ?? 0 },
                      { nome: t("Durata"), valore: module.duration || "—" },
                      { nome: t("Materiali"), valore: moduleAssets.length },
                    ]} />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="text-muted-foreground">{t("Contenuti modulo")}</span>
                      {moduleAssets.map((asset) => {
                        const Icon = assetIcon[asset.type];
                        const isOpenable = hasAssetResource(asset);
                        return (
                          <button key={asset.id} type="button" onClick={() => onOpenAsset(asset)} disabled={!isOpenable} title={isOpenable ? undefined : t("Da collegare")}
                            className={cn("inline-flex max-w-full items-center gap-1 font-medium", isOpenable ? "underline-offset-2 hover:underline" : "cursor-not-allowed text-orange-700 dark:text-orange-300")}>
                            <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{asset.title}</span>
                          </button>
                        );
                      })}
                      {moduleAssets.length === 0 && <span>{t("Nessun contenuto collegato: aggiungi video, PDF, testo o quiz.")}</span>}
                      <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-xs" onClick={onAddAsset} disabled={isPlatform} title={bloccato}><Plus className="h-3.5 w-3.5" />{t("Aggiungi")}</Button>
                    </div>
                    <div className="rounded-md bg-muted/40 px-3 py-2">
                      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                        <p className="font-medium" title={t("Blocchi consigliati per una lezione chiara e tracciabile.")}>{t("Sequenza lezione")}</p>
                        <span className="tabular-nums text-muted-foreground">{t("{n}/{n2} pronti", { n: moduleLessonBlocks.filter((block) => block.status === "pronto").length, n2: moduleLessonBlocks.length })}</span>
                      </div>
                      <LessonBlockStrip
                        blocks={moduleLessonBlocks}
                        onOpenBlock={(block) => {
                          if (block.asset) {
                            onOpenAsset(block.asset);
                            return;
                          }
                          toast.info(t("Blocco consigliato"), {
                            description: t("Nessun contenuto collegato: aggiungi video, PDF, testo o quiz."),
                          });
                        }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>

        <div className="min-w-0 space-y-3">
          {laterale}
          <Riquadro icona={WandSparkles} titolo={t("Sequenza lezione")} nota={t("Ogni modulo dovrebbe alternare video, testo operativo, allegato, verifica e presa visione quando serve.")}>
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
              {(["video", "testo", "download", "quiz", "presa_visione"] as PortalLessonBlockType[]).map((blockType) => {
                const Icon = lessonBlockIcon[blockType];
                return <li key={blockType} className="flex items-center gap-1.5"><Icon aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />{t(lessonBlockLabels[blockType])}</li>;
              })}
            </ul>
          </Riquadro>
        </div>
      </div>

      <Riquadro pieno icona={FileArchive} titolo={`${t("Libreria materiale")} (${course.assets.length})`} nota={t("Contenuti collegati al corso selezionato.")}>
        {unlinkedAssetCount > 0 && (
          <Avviso className="m-3">{t("{unlinkedAssetCount} materiale/i generali non collegati a un modulo. Collegarli rende piu chiara la vista utente.", { unlinkedAssetCount: String(unlinkedAssetCount ?? "") })}</Avviso>
        )}
        {course.assets.length === 0 ? (
          <StatoVuoto icona={FileArchive} titolo={t("Nessun materiale ancora caricato.")} />
        ) : (
          <ElencoTabella
            nome={t("Libreria materiale")}
            righe={course.assets}
            chiave={(asset) => asset.id}
            colonne={[
              { titolo: t("Materiale"), classe: "max-w-64 truncate", suggerimento: (asset) => asset.title, cella: (asset) => asset.title },
              { titolo: t("Tipo"), telefono: "destra", cella: (asset) => t(assetTypeLabels[asset.type]) },
              { titolo: t("Durata"), cella: (asset) => asset.duration || "—" },
              { titolo: t("Modulo"), classe: "max-w-56 truncate", suggerimento: (asset) => getAssetModuleTitle(course, asset), cella: (asset) => getAssetModuleTitle(course, asset) },
              { titolo: t("Utente"), cella: (asset) => <Stato tono={asset.downloadable === false ? "neutro" : "buono"}>{asset.downloadable === false ? t("Solo visione") : t("Scaricabile")}</Stato> },
              { titolo: t("File"), classe: "max-w-56 truncate text-muted-foreground", suggerimento: (asset) => asset.mimeType ?? getAssetStorageHint(asset), cella: (asset) => getAssetStorageHint(asset) },
              { titolo: t("Formato"), telefono: "no", classe: "max-w-40 truncate text-muted-foreground", cella: (asset) => asset.mimeType || "—" },
            ]}
            comandi={(asset) => {
              const isOpenable = hasAssetResource(asset);
              return (
                <>
                  <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => onOpenAsset(asset)} disabled={!isOpenable}>
                    {asset.type === "link" ? <ExternalLink className="h-3.5 w-3.5" /> : asset.downloadable === false || asset.content ? <Eye className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                    {isOpenable ? getAssetActionLabel(asset) : t("Da collegare")}
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => onRemoveAsset(asset.id)} disabled={isPlatform} aria-label={t("Rimuovi materiale")}><Trash2 className="h-4 w-4" /></Button>
                </>
              );
            }}
          />
        )}
      </Riquadro>
    </div>
  );
}

function LessonBlockStrip({ blocks, onOpenBlock }: { blocks: PortalLessonBlock[]; onOpenBlock?: (block: PortalLessonBlock) => void }) {
  const t = useT();
  if (blocks.length === 0) return <p className="text-xs text-muted-foreground">{t("Nessun blocco lezione disponibile.")}</p>;

  return (
    <ol className="grid gap-x-6 gap-y-1 text-xs lg:grid-cols-2">
      {blocks.map((block) => {
        const Icon = lessonBlockIcon[block.type];
        const isInteractive = Boolean(onOpenBlock) && (Boolean(block.asset) || block.status === "consigliato" || block.type === "presa_visione");
        return (
          <li key={block.id}>
            <button type="button" disabled={!isInteractive} title={block.description} onClick={() => onOpenBlock?.(block)}
              className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed">
              <Icon aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0", block.status === "pronto" ? "text-emerald-600" : "text-muted-foreground")} />
              <span className="shrink-0 font-medium">{block.title}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{block.description}</span>
              <Stato tono={block.status === "pronto" ? "buono" : block.status === "manca_risorsa" ? "attenzione" : "spento"}>
                {block.status === "pronto" ? t(lessonBlockLabels[block.type]) : block.status === "manca_risorsa" ? t("Da collegare") : t("Suggerito")}
              </Stato>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function azioneCorso(avanzamento: number): string {
  if (avanzamento >= 100) return "Rivedi";
  if (avanzamento > 0) return "Riprendi";
  return "Inizia";
}

/** «Demo Azienda S.r.l.» → «Demo Azienda»: nel nome del portale la forma giuridica stona. */
function nomeSenzaFormaGiuridica(nome: string): string {
  const pulito = nome
    .replace(/[\s,]+(s\.?\s?r\.?\s?l\.?(\s?s\.?)?|s\.?\s?p\.?\s?a\.?|s\.?\s?n\.?\s?c\.?|s\.?\s?a\.?\s?s\.?)$/i, "")
    .trim();
  return pulito || nome;
}

function PortalPreview({
  course,
  courses,
  companyId,
  userId,
  onOpenAsset,
  nomeAcademy = "Academy",
}: {
  course?: PortalCourse;
  courses: PortalCourse[];
  companyId?: string | null;
  userId?: string | null;
  onOpenAsset: (asset: PortalAsset) => void;
  /** Il nome del portale: «<azienda> Academy». Era scritto fisso «Demo Azienda Academy». */
  nomeAcademy?: string;
}) {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const learnerCourses = useMemo(() => {
    const visibleCourses = courses.filter((item) => item.status === "pubblicato");
    const baseCourses = visibleCourses.length > 0 ? visibleCourses : courses;

    if (!course || baseCourses.some((item) => item.id === course.id)) {
      return baseCourses;
    }

    return [course, ...baseCourses];
  }, [course, courses]);
  const requestedCourseId = searchParams.get("portalCourse");
  const requestedCourse = requestedCourseId
    ? learnerCourses.find((item) => item.id === requestedCourseId)
    : undefined;
  const requestedModuleId = searchParams.get("portalModule") ?? "";
  const requestedLearnerFilter = isLearnerCourseFilter(searchParams.get("portalFilter"))
    ? (searchParams.get("portalFilter") as LearnerCourseFilter)
    : "tutti";
  const requestedLearnerView: PortalLearnerView =
    searchParams.get("portalView") === "course" && requestedCourse ? "course" : "library";
  const requestedCourseExperienceView: PortalCourseExperienceView =
    requestedLearnerView === "course" && isPortalCourseExperienceView(searchParams.get("portalMode"))
      ? (searchParams.get("portalMode") as PortalCourseExperienceView)
      : "overview";
  const [learnerSearch, setLearnerSearch] = useState("");
  const [learnerFilter, setLearnerFilter] = useState<LearnerCourseFilter>(requestedLearnerFilter);
  const [learnerView, setLearnerView] = useState<PortalLearnerView>(requestedLearnerView);
  const [courseExperienceView, setCourseExperienceView] =
    useState<PortalCourseExperienceView>(requestedCourseExperienceView);
  const [learnerCourseId, setLearnerCourseId] = useState(
    requestedCourse?.id ?? course?.id ?? learnerCourses[0]?.id ?? "",
  );
  // Avanzamento della persona (non del corso): stessa regola e stesso archivio
  // di «La mia formazione» (lib/formazione/avanzamentoCorsi). I moduli spuntati
  // stanno nel browser in una chiave per corso; l'avanzamento vero nel database.
  // Prima i moduli non fatti valevano il loro `completedRate` — un dato del
  // corso — e la stessa persona vedeva 72% qui e 0% nell'altra pagina.
  const [versioneModuliSpuntati, setVersioneModuliSpuntati] = useState(0);
  const versioneSpunte = useSpunteAccount(companyId, userId);
  const [avanzamentoSalvato, setAvanzamentoSalvato] = useState<Record<string, number>>({});
  const completedPreviewModules = useMemo(() => {
    const mappa: Record<string, boolean> = {};
    for (const item of learnerCourses) {
      const idModuli = item.modules.map((module) => module.id);
      const mostrati = moduliDaMostrare(
        leggiModuliSpuntati(companyId, userId, item.id),
        avanzamentoSalvato[item.id] ?? 0,
        idModuli,
      );
      for (const id of mostrati) mappa[`${item.id}:${id}`] = true;
    }
    return mappa;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- versioneModuliSpuntati: rilettura dopo un salvataggio
  }, [learnerCourses, companyId, userId, avanzamentoSalvato, versioneModuliSpuntati, versioneSpunte]);
  const [acknowledgedPreviewItems, setAcknowledgedPreviewItems] = useState<Record<string, string>>(
    () => loadPortalLearnerState(companyId, userId).acknowledgements,
  );
  const [activePreviewAssetId, setActivePreviewAssetId] = useState("");
  const lastSyncedSelectedCourseId = useRef<string | undefined>(course?.id);
  const selectedCourseFirstModuleId = course?.modules[0]?.id ?? "";
  const activeLearnerCourse =
    learnerCourses.find((item) => item.id === learnerCourseId) ?? learnerCourses[0] ?? course;
  const [activeModuleId, setActiveModuleId] = useState(
    requestedModuleId || (activeLearnerCourse?.modules[0]?.id ?? ""),
  );
  const hasLearnerModules = (activeLearnerCourse?.modules.length ?? 0) > 0;
  const activeModule = activeLearnerCourse?.modules.find((module) => module.id === activeModuleId)
    ?? activeLearnerCourse?.modules[0];
  const getPreviewModuleCompletion = useCallback(
    (
      module: PortalModule,
      courseId = activeLearnerCourse?.id ?? "",
      completedState = completedPreviewModules,
    ) => (completedState[`${courseId}:${module.id}`] ? 100 : 0),
    [activeLearnerCourse?.id, completedPreviewModules],
  );
  const getCourseCompletion = useCallback(
    (targetCourse?: PortalCourse, completedState = completedPreviewModules) =>
      targetCourse
        ? avanzamentoCorso(
            targetCourse.modules.length,
            targetCourse.modules.filter((module) => completedState[`${targetCourse.id}:${module.id}`]).length,
            avanzamentoSalvato[targetCourse.id] ?? 0,
          )
        : 0,
    [avanzamentoSalvato, completedPreviewModules],
  );
  const previewCourseCompletion = getCourseCompletion(activeLearnerCourse);
  const isActiveModuleCompleted = activeModule ? getPreviewModuleCompletion(activeModule) >= 100 : false;
  const courseAssets = activeLearnerCourse?.assets ?? [];
  const activeModuleAssets = activeModule ? courseAssets.filter((asset) => asset.moduleId === activeModule.id) : [];
  const generalCourseAssets = courseAssets.filter((asset) => !asset.moduleId);
  const moduleAssets = activeModule ? [...activeModuleAssets, ...generalCourseAssets] : courseAssets;
  const activePreviewAsset =
    moduleAssets.find((asset) => asset.id === activePreviewAssetId) ??
    moduleAssets.find((asset) => asset.type === "video") ??
    moduleAssets[0];
  const activeAcknowledgementItems = activeLearnerCourse ? getAcknowledgementItems(activeLearnerCourse, activeModule) : [];
  const signedAcknowledgementCount = activeAcknowledgementItems.filter((item) => acknowledgedPreviewItems[item.id]).length;
  const hasGeneralCourseAssets = generalCourseAssets.length > 0;
  const nextModuleIndex = activeLearnerCourse?.modules.findIndex((module) => module.id === activeModule?.id) ?? 0;
  const nextModule = activeLearnerCourse?.modules[nextModuleIndex + 1];
  const filteredLearnerCourses = useMemo(() => {
    const normalized = learnerSearch.trim().toLowerCase();
    return learnerCourses.filter((item) => {
      const completion = getCourseCompletion(item);
      const matchesFilter = learnerFilter === "tutti" || getLearnerCourseStatus(item, completion) === learnerFilter;
      const matchesSearch =
        !normalized ||
        item.title.toLowerCase().includes(normalized) ||
        item.description.toLowerCase().includes(normalized) ||
        areaLabels[item.area].toLowerCase().includes(normalized);
      return matchesFilter && matchesSearch;
    });
  }, [getCourseCompletion, learnerCourses, learnerFilter, learnerSearch]);
  const unlockedModules = learnerCourses.reduce((sum, item) => sum + item.modules.length, 0);
  const unlockedAssets = learnerCourses.reduce((sum, item) => sum + item.assets.length, 0);
  const completedCourses = learnerCourses.filter((item) => {
    return getCourseCompletion(item) >= 100;
  }).length;
  const currentModuleNumber = activeLearnerCourse?.modules.findIndex((module) => module.id === activeModule?.id) ?? 0;
  const readableModuleNumber = currentModuleNumber >= 0 ? currentModuleNumber + 1 : 1;
  const remainingModules = activeLearnerCourse?.modules.filter(
    (module) => getPreviewModuleCompletion(module, activeLearnerCourse.id) < 100,
  ).length ?? 0;
  const completedModulesCount = activeLearnerCourse?.modules.length
    ? activeLearnerCourse.modules.length - remainingModules
    : 0;
  const materialAssets = courseAssets.filter((asset) => asset.type !== "quiz");
  const scrollToPreviewSection = (elementId: string) => {
    document.getElementById(elementId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const scrollCourseToTop = () => {
    document.getElementById("portal-course-detail")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const scheduleCourseScrollToTop = () => {
    window.setTimeout(scrollCourseToTop, 0);
  };

  const updateLearnerUrl = useCallback(({
    view,
    courseId,
    moduleId,
    mode,
    filter,
  }: {
    view?: PortalLearnerView;
    courseId?: string | null;
    moduleId?: string | null;
    mode?: PortalCourseExperienceView | null;
    filter?: LearnerCourseFilter | null;
  }) => {
    const nextParams = new URLSearchParams(searchParams);

    if (view) nextParams.set("portalView", view);
    if (filter) nextParams.set("portalFilter", filter);

    if (view === "library") {
      nextParams.delete("portalCourse");
      nextParams.delete("portalModule");
      nextParams.delete("portalMode");
    } else {
      if (courseId) nextParams.set("portalCourse", courseId);
      if (moduleId) nextParams.set("portalModule", moduleId);
      if (mode) nextParams.set("portalMode", mode);
    }

    if (courseId === null) nextParams.delete("portalCourse");
    if (moduleId === null) nextParams.delete("portalModule");
    if (mode === null) nextParams.delete("portalMode");
    if (filter === null) nextParams.delete("portalFilter");

    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const persistLearnerProgress = (targetCourse: PortalCourse, progressPercent: number) => {
    if (!companyId || !userId) return;

    withPortalTimeout(
      savePortalCourseEnrollment(companyId, userId, targetCourse.id, progressPercent),
      8_000,
      "Aggiornamento avanzamento Portale troppo lento.",
    ).catch(() => {
      // L'avanzamento resta comunque salvato nello storage locale e viene riproposto alla prossima apertura.
    });
  };

  const recordLearnerActivity = (
    targetCourse: PortalCourse,
    eventType: string,
    metadata: Record<string, unknown>,
  ) => {
    if (!companyId) return;

    withPortalTimeout(
      logPortalCourseActivity(companyId, targetCourse.id, eventType, metadata),
      8_000,
      "Registro attivita Portale troppo lento.",
    ).catch(() => {
      // Il log remoto e di supporto: non deve bloccare l'esperienza dell'utente.
    });
  };

  const openLearnerCourse = (selectedCourse: PortalCourse, moduleId = selectedCourse.modules[0]?.id ?? "") => {
    setLearnerCourseId(selectedCourse.id);
    setActiveModuleId(moduleId);
    setActivePreviewAssetId("");
    setCourseExperienceView("overview");
    setLearnerView("course");
    updateLearnerUrl({
      view: "course",
      courseId: selectedCourse.id,
      moduleId: moduleId || null,
      mode: "overview",
    });
    toast.success(t("Corso aperto: {title}", { title: String(selectedCourse.title ?? "") }));
    scheduleCourseScrollToTop();
  };

  const backToLearnerLibrary = useCallback(() => {
    setCourseExperienceView("overview");
    setLearnerView("library");
    updateLearnerUrl({ view: "library" });
    window.requestAnimationFrame(() => scrollToPreviewSection("portal-preview-root"));
  }, [updateLearnerUrl]);

  const openLearnerLesson = (
    moduleId = activeModule?.id ?? activeLearnerCourse?.modules[0]?.id ?? "",
    focusAssetId?: string,
  ) => {
    const targetModuleId = moduleId || activeModule?.id || activeLearnerCourse?.modules[0]?.id || "";

    if (!targetModuleId) {
      toast.info(t("Aggiungi almeno un modulo per aprire la pagina lezione."));
      setCourseExperienceView("overview");
      updateLearnerUrl({
        view: "course",
        courseId: activeLearnerCourse?.id ?? null,
        moduleId: null,
        mode: "overview",
      });
      scheduleCourseScrollToTop();
      return;
    }

    setActiveModuleId(targetModuleId);
    setActivePreviewAssetId(focusAssetId ?? "");
    setCourseExperienceView("lesson");
    updateLearnerUrl({
      view: "course",
      courseId: activeLearnerCourse?.id ?? null,
      moduleId: targetModuleId,
      mode: "lesson",
    });
    window.setTimeout(() => scrollToPreviewSection("portal-preview-player"), 0);
  };

  const openLearnerMaterials = () => {
    setCourseExperienceView("lesson");
    updateLearnerUrl({
      view: "course",
      courseId: activeLearnerCourse?.id ?? null,
      moduleId: activeModule?.id ?? null,
      mode: "lesson",
    });
    window.setTimeout(() => scrollToPreviewSection("portal-preview-materials"), 0);
  };

  const signAcknowledgement = (item: PortalAcknowledgementItem) => {
    if (!activeLearnerCourse) return;
    const signedAt = new Date().toLocaleString("it-IT", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });

    setAcknowledgedPreviewItems((prev) => ({
      ...prev,
      [item.id]: signedAt,
    }));
    if (item.asset) setActivePreviewAssetId(item.asset.id);
    if (companyId && userId) {
      const corso = activeLearnerCourse.id;
      scriviPreseVisione(companyId, userId, corso, { ...leggiSpunteLocali(companyId, userId, corso).preseVisione, [item.id]: signedAt });
      void salvaSpunteAccount(companyId, userId, corso);
    }
    recordLearnerActivity(activeLearnerCourse, "acknowledgement_signed", {
      acknowledgementId: item.id,
      title: item.title,
      moduleTitle: item.moduleTitle,
      signedAt,
    });
    toast.success(t("Presa visione registrata: {title}", { title: String(item.title ?? "") }));
  };

  useEffect(() => {
    // Dal vecchio stato locale del Portale si riprendono solo le prese visione:
    // i moduli spuntati ora stanno nell'archivio comune con «La mia formazione».
    const prese = { ...loadPortalLearnerState(companyId, userId).acknowledgements };
    // Più quelle arrivate dall'account; quelle già fatte qui ci finiscono al primo allineamento.
    if (companyId && userId) {
      for (const item of learnerCourses) {
        for (const [id, quando] of Object.entries(prese)) {
          if (!id.startsWith(`${item.id}:`)) continue;
          const salvate = leggiSpunteLocali(companyId, userId, item.id).preseVisione;
          if (salvate[id]) continue;
          scriviPreseVisione(companyId, userId, item.id, { ...salvate, [id]: quando });
          void salvaSpunteAccount(companyId, userId, item.id);
        }
        Object.assign(prese, leggiSpunteLocali(companyId, userId, item.id).preseVisione);
      }
    }
    // Stesso contenuto, stesso oggetto: `learnerCourses` può cambiare a ogni disegno.
    setAcknowledgedPreviewItems((prima) => (JSON.stringify(prima) === JSON.stringify(prese) ? prima : prese));
  }, [companyId, userId, learnerCourses, versioneSpunte]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        getPortalLearnerStateKey(companyId, userId),
        JSON.stringify({
          // I moduli qui non si scrivono più (vedi leggiModuliSpuntati).
          completedModules: {},
          acknowledgements: acknowledgedPreviewItems,
        } satisfies PortalLearnerState),
      );
    } catch {
      // Se lo storage locale non e disponibile, la preview resta comunque utilizzabile.
    }
  }, [acknowledgedPreviewItems, companyId, userId]);

  useEffect(() => {
    if (!companyId || !userId || learnerCourses.length === 0) return;
    let active = true;

    withPortalTimeout(
      listPortalCourseEnrollments(companyId, userId),
      8_000,
      "Caricamento avanzamento Portale troppo lento.",
    )
      .then((enrollments) => {
        if (!active) return;
        // Solo il numero: quali moduli mostrare spuntati lo decide
        // moduliDaMostrare, come in «La mia formazione».
        const salvati: Record<string, number> = {};
        for (const enrollment of enrollments) salvati[enrollment.courseId] = enrollment.progressPercent ?? 0;
        setAvanzamentoSalvato(salvati);
      })
      .catch(() => {
        // Fallback locale: non mostriamo errori all'utente per un dato di avanzamento accessorio.
      });

    return () => {
      active = false;
    };
  }, [companyId, learnerCourses, userId]);

  useEffect(() => {
    const urlFilter = isLearnerCourseFilter(searchParams.get("portalFilter"))
      ? (searchParams.get("portalFilter") as LearnerCourseFilter)
      : "tutti";

    if (urlFilter !== learnerFilter) {
      setLearnerFilter(urlFilter);
    }

    const urlCourseId = searchParams.get("portalCourse");
    const urlCourse = urlCourseId ? learnerCourses.find((item) => item.id === urlCourseId) : undefined;

    if (searchParams.get("portalView") !== "course" || !urlCourse) {
      if (searchParams.get("portalView") === "library" && learnerView !== "library") {
        setCourseExperienceView("overview");
        setLearnerView("library");
      }
      return;
    }

    const urlModuleId = searchParams.get("portalModule");
    const nextModuleId =
      urlModuleId && urlCourse.modules.some((module) => module.id === urlModuleId)
        ? urlModuleId
        : urlCourse.modules[0]?.id ?? "";
    const nextMode = isPortalCourseExperienceView(searchParams.get("portalMode"))
      ? (searchParams.get("portalMode") as PortalCourseExperienceView)
      : "overview";

    if (learnerView !== "course") setLearnerView("course");
    if (learnerCourseId !== urlCourse.id) setLearnerCourseId(urlCourse.id);
    if (activeModuleId !== nextModuleId) setActiveModuleId(nextModuleId);
    if (courseExperienceView !== nextMode) setCourseExperienceView(nextMode);
  }, [
    activeModuleId,
    courseExperienceView,
    learnerCourseId,
    learnerCourses,
    learnerFilter,
    learnerView,
    searchParams,
  ]);

  useEffect(() => {
    if (learnerView !== "course") return;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        backToLearnerLibrary();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [backToLearnerLibrary, learnerView]);

  const completeActiveModule = () => {
    if (!activeLearnerCourse || !activeModule) return;
    const idModuli = activeLearnerCourse.modules.map((module) => module.id);
    const prossimi = [
      ...new Set([
        ...idModuli.filter((id) => completedPreviewModules[`${activeLearnerCourse.id}:${id}`]),
        activeModule.id,
      ]),
    ];
    const nextProgress = avanzamentoCorso(idModuli.length, prossimi.length);
    const willCompleteCourse = prossimi.length >= idModuli.length;
    salvaModuliSpuntati(companyId, userId, activeLearnerCourse.id, prossimi);
    void salvaSpunteAccount(companyId, userId, activeLearnerCourse.id);
    setVersioneModuliSpuntati((versione) => versione + 1);
    setAvanzamentoSalvato((prev) => ({
      ...prev,
      [activeLearnerCourse.id]: Math.max(prev[activeLearnerCourse.id] ?? 0, nextProgress),
    }));
    persistLearnerProgress(activeLearnerCourse, nextProgress);
    recordLearnerActivity(activeLearnerCourse, "module_completed", {
      moduleId: activeModule.id,
      moduleTitle: activeModule.title,
      progressPercent: nextProgress,
      courseCompleted: willCompleteCourse,
    });
    toast.success(
      willCompleteCourse
        ? t("Corso completato.")
        : nextModule
          ? t("Lezione completata. Puoi passare al modulo successivo.")
          : t("Lezione completata. Restano moduli precedenti da chiudere."),
    );
  };

  useEffect(() => {
    if (!activeLearnerCourse) return;
    if (!learnerCourses.some((item) => item.id === learnerCourseId)) {
      setLearnerCourseId(activeLearnerCourse.id);
    }
  }, [activeLearnerCourse, learnerCourseId, learnerCourses]);

  useEffect(() => {
    if (!course?.id || lastSyncedSelectedCourseId.current === course.id) return;
    if (searchParams.get("portalCourse")) return;
    if (!learnerCourses.some((item) => item.id === course.id)) return;

    lastSyncedSelectedCourseId.current = course.id;
    setLearnerCourseId(course.id);
    setActiveModuleId(selectedCourseFirstModuleId);
    setActivePreviewAssetId("");
    setCourseExperienceView("overview");
    setLearnerView("library");
  }, [course?.id, learnerCourses, searchParams, selectedCourseFirstModuleId]);

  useEffect(() => {
    if (!activeLearnerCourse) return;
    const hasModule = activeLearnerCourse.modules.some((module) => module.id === activeModuleId);
    if (!hasModule) {
      setActiveModuleId(activeLearnerCourse.modules[0]?.id ?? "");
    }
  }, [activeLearnerCourse, activeModuleId]);

  if (!activeLearnerCourse) {
    return (
      <Card>
        <StatoVuoto icona={GraduationCap} titolo={t("Nessun corso disponibile nella pagina utente")}
          testo={t("Crea un corso o pubblicane almeno uno per vedere la libreria che useranno dipendenti, collaboratori e team di cantiere.")} />
      </Card>
    );
  }

  const cambiaVistaCorso = (vista: PortalCourseExperienceView) => {
    if (vista === "lesson") {
      openLearnerLesson();
      return;
    }
    setCourseExperienceView("overview");
    updateLearnerUrl({
      view: "course",
      courseId: activeLearnerCourse.id,
      moduleId: activeModule?.id ?? null,
      mode: "overview",
    });
    scheduleCourseScrollToTop();
  };
  const daCompletare = remainingModules === 0
    ? t("Corso completato")
    : remainingModules === 1
      ? t("1 modulo da completare")
      : t("{remainingModules} moduli da completare", { remainingModules: String(remainingModules ?? "") });

  return (
    <section id="portal-preview-root" className="space-y-3">
      {learnerView === "library" ? (
        <>
          <Riquadro
            icona={GraduationCap}
            titolo={nomeAcademy}
            nota={t("Anteprima amministratore: può includere corsi in bozza oltre a quelli pubblicati. Non rappresenta i permessi di un utente finale.")}
            azioni={<Valori voci={[
              { nome: t("Corsi"), valore: learnerCourses.length },
              { nome: t("Moduli"), valore: unlockedModules },
              { nome: t("Materiali"), valore: unlockedAssets },
              { nome: t("Completati"), valore: completedCourses },
            ]} />}
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 flex-[1_1_18rem]">
                <p className="text-xs text-muted-foreground">
                  {previewCourseCompletion > 0 && previewCourseCompletion < 100 ? t("Continua da dove eri rimasto") : t("Il tuo corso")}
                </p>
                <h3 className="text-sm font-semibold">{activeLearnerCourse.title}</h3>
                <p className="text-xs text-muted-foreground">{activeLearnerCourse.description}</p>
              </div>
              <div className="flex w-40 items-center gap-2 text-xs tabular-nums">
                <Progress value={previewCourseCompletion} className="h-1.5 flex-1" />{previewCourseCompletion}%
              </div>
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO}
                onClick={() => openLearnerCourse(activeLearnerCourse, activeModule?.id ?? activeLearnerCourse.modules[0]?.id ?? "")}>
                <PlayCircle aria-hidden="true" />
                {previewCourseCompletion >= 100 ? t("Rivedi corso") : previewCourseCompletion > 0 ? t("Riprendi corso") : t("Inizia corso")}
              </Button>
            </div>
          </Riquadro>

          <BarraElenco label={t("I tuoi corsi sbloccati")}>
            <CampoRicerca etichetta={t("Cerca corsi e procedure")} placeholder={t("Cerca corsi e procedure")} valore={learnerSearch} onCambia={setLearnerSearch} />
            <TendinaBarra etichetta={t("Avanzamento")} valore={learnerFilter} onCambia={(valore) => {
              setLearnerFilter(valore as LearnerCourseFilter);
              updateLearnerUrl({ filter: valore as LearnerCourseFilter });
            }}>
              <option value="tutti">{t("Tutti")}</option>
              <option value="in_corso">{t("In corso")}</option>
              <option value="da_iniziare">{t("Da iniziare")}</option>
              <option value="completati">{t("Completati")}</option>
            </TendinaBarra>
          </BarraElenco>

          <Card className="overflow-hidden">
            {filteredLearnerCourses.length === 0 ? (
              <StatoVuoto icona={Search} titolo={t("Nessun corso trovato")} testo={t("Cambia ricerca o filtro per vedere altri corsi sbloccati.")} />
            ) : (
              <ElencoTabella
                nome={t("I tuoi corsi sbloccati")}
                righe={filteredLearnerCourses}
                chiave={(item) => item.id}
                scelta={activeLearnerCourse.id}
                colonne={[
                  { titolo: t("Corso"), classe: "max-w-72 truncate", suggerimento: (item) => item.description, cella: (item) => item.title },
                  { titolo: t("Area"), cella: (item) => t(areaLabels[item.area]) },
                  { titolo: t("Programma"), telefono: "no", soloLargo: true, classe: "max-w-64 truncate text-muted-foreground", suggerimento: (item) => programma(item), cella: (item) => programma(item) || "—" },
                  { titolo: t("Moduli"), numero: true, cella: (item) => item.modules.length },
                  { titolo: t("Materiali"), numero: true, cella: (item) => item.assets.length },
                  { titolo: t("Stato"), telefono: "destra", cella: (item) => <StatoAvanzamento valore={getCourseCompletion(item)} /> },
                  { titolo: t("Avanzamento"), numero: true, cella: (item) => `${getCourseCompletion(item)}%` },
                ]}
                comandi={(item) => (
                  <Button data-apri-corso={item.id} variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => openLearnerCourse(item)}>{t(azioneCorso(getCourseCompletion(item)))}</Button>
                )}
              />
            )}
          </Card>
        </>
      ) : typeof document === "undefined" ? null : (
        <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) backToLearnerLibrary(); }}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Content
              asChild
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                document.getElementById("portal-course-back")?.focus();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                // La riga c'è due volte (tabella e telefono): si torna su quella che si vede.
                window.requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>(`[data-apri-corso="${CSS.escape(activeLearnerCourse.id)}"]`)].find((nodo) => nodo.offsetParent)?.focus());
              }}
            >
              <section
                id="portal-course-detail"
                aria-label={t("Pagina corso {title}", { title: String(activeLearnerCourse.title ?? "") })}
                className="fixed inset-0 z-[9999] isolate min-h-dvh overflow-y-auto overscroll-contain bg-background"
              >
                <div className="sticky top-0 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-3 py-2 sm:px-4">
                  <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-2.5">
                    <Button
                      id="portal-course-back"
                      aria-label={courseExperienceView === "lesson" ? t("Torna al corso") : t("Torna alla piattaforma")}
                      variant="outline"
                      size="sm"
                      className={BOTTONE_SECONDARIO}
                      // Dalla lezione si torna alla panoramica del corso, dalla panoramica alla libreria.
                      onClick={() => (courseExperienceView === "lesson" ? cambiaVistaCorso("overview") : backToLearnerLibrary())}
                    >
                      <ArrowLeft aria-hidden="true" />
                      <span className="max-sm:hidden">{courseExperienceView === "lesson" ? t("Torna al corso") : t("Torna alla piattaforma")}</span>
                    </Button>
                    <DialogPrimitive.Title className="truncate text-sm font-semibold sm:text-base">{activeLearnerCourse.title}</DialogPrimitive.Title>
                  </div>
                  <Valori className="max-lg:hidden" voci={[
                    { nome: t("Modulo"), valore: `${hasLearnerModules ? readableModuleNumber : 0}/${activeLearnerCourse.modules.length}` },
                    { nome: t("Lezione"), valore: activeModule?.duration || "—" },
                    { nome: t("Materiali"), valore: moduleAssets.length },
                  ]} />
                  <div className="flex items-center gap-2">
                    <VisteElenco label={t("Corso")} valore={courseExperienceView} onCambia={cambiaVistaCorso} viste={[{ id: "overview", nome: t("Panoramica") }, { id: "lesson", nome: t("Lezione") }]} />
                    <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={openLearnerMaterials}><FileArchive aria-hidden="true" />{t("Materiali")}</Button>
                  </div>
                </div>

                <div className="space-y-3 p-3 sm:p-4">
                  {courseExperienceView === "overview" ? (
                    <>
                      <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-3 sm:p-4">
                        <div className="min-w-0 flex-[1_1_20rem] space-y-1">
                          <p className="text-sm">{activeLearnerCourse.description}</p>
                          <p className="text-xs text-muted-foreground">{t(areaLabels[activeLearnerCourse.area])} · {t(audienceLabels[activeLearnerCourse.audience])} · {t("Sbloccato")}</p>
                        </div>
                        <div className="w-full space-y-1 sm:w-56">
                          <p className="flex items-baseline justify-between text-xs text-muted-foreground"><span>{daCompletare}</span><span className="text-sm font-semibold tabular-nums text-foreground">{previewCourseCompletion}%</span></p>
                          <Progress value={previewCourseCompletion} className="h-1.5" />
                        </div>
                        <Button size="sm" className="h-8 gap-1.5 max-sm:w-full" onClick={() => openLearnerLesson(activeModule?.id ?? activeLearnerCourse.modules[0]?.id ?? "")} disabled={!hasLearnerModules}>
                          <PlayCircle aria-hidden="true" className="h-4 w-4" />
                          {hasLearnerModules ? t("Avvia lezione") : t("Aggiungi moduli")}
                        </Button>
                      </Card>
                      <LearnerCourseOverview
                        course={activeLearnerCourse}
                        activeModuleId={activeModule?.id ?? ""}
                        remainingModules={remainingModules}
                        completedModules={completedModulesCount}
                        courseAssets={courseAssets}
                        materialAssets={materialAssets}
                        onOpenLesson={(moduleId) => openLearnerLesson(moduleId)}
                        onOpenLessonAsset={(moduleId, asset) => openLearnerLesson(moduleId, asset.id)}
                        getModuleCompletion={(module) => getPreviewModuleCompletion(module, activeLearnerCourse.id)}
                        onOpenAsset={onOpenAsset}
                      />
                    </>
                  ) : (
                    <div className="grid items-start gap-3 xl:grid-cols-[22rem_minmax(0,1fr)]">
                      {/* Da telefono prima la lezione: il programma sta in «Panoramica». */}
                      <aside className="space-y-3 max-sm:hidden xl:sticky xl:top-16">
                        <Riquadro pieno titolo={`${t("Programma corso")} (${activeLearnerCourse.modules.length})`} nota={t("Scegli un modulo e guarda i contenuti sotto.")}>
                          <ol className="divide-y">
                            {activeLearnerCourse.modules.map((module, index) => {
                              const previewRate = getPreviewModuleCompletion(module, activeLearnerCourse.id);
                              const isActiveMod = module.id === activeModule?.id;
                              const moduleLessons = activeLearnerCourse.assets.filter((item) => item.moduleId === module.id);
                              return (
                                <li key={module.id} className={cn(isActiveMod && "bg-orange-50/60 dark:bg-white/5")}>
                                  <button type="button" aria-current={isActiveMod || undefined} className="flex w-full gap-2.5 px-3 py-2 text-left text-xs hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" onClick={() => openLearnerLesson(module.id)}>
                                    <NumeroModulo numero={index + 1} fatto={previewRate >= 100} />
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-sm font-medium">{module.title}</span>
                                      {module.description && <span className="block text-muted-foreground">{module.description}</span>}
                                      <span className="block tabular-nums text-muted-foreground">{[module.duration, moduleLessons.length === 1 ? t("1 lezione") : t("{n} lezioni", { n: moduleLessons.length }), `${previewRate}%`].filter(Boolean).join(" · ")}</span>
                                    </span>
                                  </button>
                                  {isActiveMod && moduleLessons.length > 0 && (
                                    <ul className="pb-2 pl-9 pr-2">
                                      {moduleLessons.map((lesson, lessonIndex) => (
                                        <li key={lesson.id}><RigaLezione lesson={lesson} numero={lessonIndex + 1} scelta={lesson.id === activePreviewAssetId} onApri={() => openLearnerLesson(module.id, lesson.id)} /></li>
                                      ))}
                                    </ul>
                                  )}
                                </li>
                              );
                            })}
                          </ol>
                          {activeLearnerCourse.modules.length === 0 && (
                            <p className="px-3 py-4 text-center text-xs text-muted-foreground">{t("Nessun modulo pubblicato. La vista lezione resta bloccata finche non viene aggiunto contenuto.")}</p>
                          )}
                        </Riquadro>

                        <Riquadro titolo={t("Il tuo percorso")} azioni={<StatoAvanzamento valore={previewCourseCompletion} />}>
                          <div className="flex items-center gap-2 text-xs tabular-nums"><Progress value={previewCourseCompletion} className="h-1.5 flex-1" />{previewCourseCompletion}%</div>
                          <Valori voci={[{ nome: t("Moduli"), valore: activeLearnerCourse.modules.length }, { nome: t("Materiali"), valore: courseAssets.length }]} />
                        </Riquadro>
                      </aside>

                      <div className="min-w-0 space-y-3">
                        <LearnerLessonPlayer
                          module={activeModule}
                          asset={activePreviewAsset}
                          isCompleted={isActiveModuleCompleted}
                          nextModule={nextModule}
                          onComplete={completeActiveModule}
                          onNextModule={() => {
                            if (!nextModule) return;
                            openLearnerLesson(nextModule.id);
                          }}
                          onOpenAsset={onOpenAsset}
                        />

                        <div id="portal-preview-materials" className="scroll-mt-16">
                          <Riquadro pieno icona={FileArchive} titolo={t("Materiali, quiz e allegati")}
                            nota={hasGeneralCourseAssets ? t("Risorse del modulo piu materiali generali del corso.") : t("Risorse, PDF, video, procedure e quiz collegati al modulo.")}>
                            {moduleAssets.length === 0 ? (
                              <p className="px-3 py-4 text-center text-xs text-muted-foreground">{t("Nessun materiale per questo modulo.")}</p>
                            ) : (
                              <ul className="divide-y">
                                {moduleAssets.map((asset) => (
                                  <LearnerAssetRow
                                    key={asset.id}
                                    asset={asset}
                                    course={activeLearnerCourse}
                                    active={asset.id === activePreviewAsset?.id}
                                    onSelect={() => {
                                      setActivePreviewAssetId(asset.id);
                                      scrollToPreviewSection("portal-preview-player");
                                    }}
                                    onOpen={() => onOpenAsset(asset)}
                                  />
                                ))}
                              </ul>
                            )}
                          </Riquadro>
                        </div>

                        <LearnerAcknowledgementPanel
                          items={activeAcknowledgementItems}
                          signatures={acknowledgedPreviewItems}
                          signedCount={signedAcknowledgementCount}
                          onSign={signAcknowledgement}
                          onOpenAsset={(asset) => {
                            setActivePreviewAssetId(asset.id);
                            scrollToPreviewSection("portal-preview-player");
                          }}
                        />

                        {/* Da telefono il percorso prosegue dai comandi della lezione. Note, chiarimenti e attestati non ci sono ancora. */}
                        <div className="grid items-start gap-3 max-sm:hidden lg:grid-cols-3 [&_button]:h-8 [&_button]:text-xs">
                          <Riquadro titolo={t("Azioni studente")}>
                            <p className="text-xs text-muted-foreground">{t("Note e richieste di chiarimento non sono ancora disponibili. Le conferme richieste sono nel registro presa visione.")}</p>
                            <div className="flex flex-wrap gap-2">
                              <Button variant="outline" size="sm" disabled title={t("Le note del corso non sono ancora disponibili")}>{t("Aggiungi nota")}</Button>
                              <Button variant="outline" size="sm" disabled title={t("Le richieste di chiarimento non sono ancora disponibili")}>{t("Chiedi chiarimento")}</Button>
                              <Button variant="outline" size="sm" onClick={() => scrollToPreviewSection("portal-preview-acknowledgement")}>{t("Registro presa visione")}</Button>
                            </div>
                          </Riquadro>
                          <Riquadro icona={Flag} titolo={t("Prossimo passo")}>
                            <p className="text-xs text-muted-foreground">
                              {nextModule ? t("Continua con: {title}.", { title: String(nextModule.title ?? "") }) : t("Rivedi i materiali del corso e verifica le conferme richieste.")}
                            </p>
                            {nextModule && <Button variant="outline" size="sm" onClick={() => openLearnerLesson(nextModule.id)}>{t("Apri modulo")}</Button>}
                          </Riquadro>
                          <Riquadro icona={ShieldCheck} titolo={t("Attestato")}>
                            <p className="text-xs text-muted-foreground">{t("La generazione dell’attestato interno non è ancora disponibile.")}</p>
                            <Button variant="outline" size="sm" disabled>{t("Vedi attestato")}</Button>
                          </Riquadro>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      )}
    </section>
  );
}

const programma = (course: PortalCourse) => course.modules.map((module) => module.title).join(" · ");

function StatoAvanzamento({ valore }: { valore: number }) {
  const t = useT();
  return <Stato tono={valore >= 100 ? "buono" : valore > 0 ? "neutro" : "spento"}>{valore >= 100 ? t("Completato") : valore > 0 ? t("In corso") : t("Da iniziare")}</Stato>;
}

function NumeroModulo({ numero, fatto }: { numero: number; fatto: boolean }) {
  return <span className="flex h-5 w-5 shrink-0 items-center justify-center text-sm font-semibold tabular-nums text-muted-foreground">{fatto ? <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-emerald-600" /> : numero}</span>;
}

function RigaLezione({ lesson, numero, scelta, onApri }: { lesson: PortalAsset; numero: number; scelta?: boolean; onApri: () => void }) {
  const t = useT();
  const Icona = assetIcon[lesson.type];
  return (
    <button type="button" onClick={onApri} aria-current={scelta || undefined} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scelta && "bg-orange-50 font-medium dark:bg-orange-500/10")}>
      <Icona aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{numero}. {lesson.title}</span>
      <span className="shrink-0 text-muted-foreground">{[t(assetTypeLabels[lesson.type]), lesson.duration].filter(Boolean).join(" · ")}</span>
    </button>
  );
}

function LearnerCourseOverview({
  course,
  activeModuleId,
  remainingModules,
  completedModules,
  courseAssets,
  materialAssets,
  onOpenLesson,
  onOpenLessonAsset,
  getModuleCompletion,
  onOpenAsset,
}: {
  course: PortalCourse;
  activeModuleId: string;
  remainingModules: number;
  completedModules: number;
  courseAssets: PortalAsset[];
  materialAssets: PortalAsset[];
  onOpenLesson: (moduleId: string) => void;
  onOpenLessonAsset: (moduleId: string, asset: PortalAsset) => void;
  getModuleCompletion: (module: PortalModule) => number;
  onOpenAsset: (asset: PortalAsset) => void;
}) {
  const t = useT();
  const hasModules = course.modules.length > 0;
  // Durata totale reale (somma dei minuti dei moduli). Sostituisce il conteggio
  // "lezioni" che era un numero seed slegato dal contenuto effettivo.
  const totalDurationMin = course.modules.reduce((sum, module) => sum + (parseInt(module.duration, 10) || 0), 0);
  const totalDurationLabel =
    totalDurationMin >= 60 ? `${Math.floor(totalDurationMin / 60)}h ${totalDurationMin % 60}m` : `${totalDurationMin} min`;
  const firstOpenModule = course.modules.find((module) => getModuleCompletion(module) < 100) ?? course.modules[0];
  // Materiali "generali" = non collegati a nessun modulo. I materiali di un
  // modulo sono gia' le sue lezioni (accordion sopra): mostrarli anche qui
  // sarebbe un doppione. Quindi la sezione Risorse elenca SOLO i generali e,
  // se non ce ne sono, sparisce del tutto.
  const generalAssets = courseAssets.filter((asset) => !asset.moduleId);
  // Accordion moduli: ogni modulo si espande per mostrare le sue lezioni (gli
  // asset con quel moduleId). Default: espanso il primo modulo da completare.
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  return (
    <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-3">
        <Riquadro pieno icona={ListChecks} titolo={t("Moduli del corso")} nota={t("{remainingModules} da completare", { remainingModules: String(remainingModules ?? "") })}>
          {course.modules.length === 0 ? (
            <StatoVuoto icona={BookOpenCheck} titolo={t("Nessun modulo nel corso")} testo={t("Aggiungi moduli per rendere il corso operativo.")} />
          ) : (
            <ol className="divide-y">
              {course.modules.map((module, index) => {
                const moduleCompletion = getModuleCompletion(module);
                const moduleLessons = course.assets.filter((asset) => asset.moduleId === module.id);
                const isExpanded = expandedModules[module.id] ?? module.id === firstOpenModule?.id;
                return (
                  <li key={module.id} className={cn("px-3 py-2.5 sm:px-4", module.id === activeModuleId && "bg-orange-50/60 dark:bg-white/5")}>
                    <div className="flex items-start gap-2.5">
                      <button type="button" aria-expanded={isExpanded} onClick={() => setExpandedModules((prev) => ({ ...prev, [module.id]: !isExpanded }))} className="flex min-w-0 flex-1 gap-2.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <NumeroModulo numero={index + 1} fatto={moduleCompletion >= 100} />
                        <span className="min-w-0 flex-1 text-xs">
                          <span className="flex items-center gap-1.5 text-sm font-medium">{module.title}<ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", isExpanded && "rotate-180")} /></span>
                          {module.description && <span className="block text-muted-foreground">{module.description}</span>}
                          <span className="flex flex-wrap gap-x-2 tabular-nums text-muted-foreground">
                            {[module.duration, moduleLessons.length === 1 ? t("1 lezione") : t("{n} lezioni", { n: moduleLessons.length }), `${moduleCompletion}%`].filter(Boolean).join(" · ")}
                            <StatoAvanzamento valore={moduleCompletion} />
                          </span>
                        </span>
                      </button>
                      <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => onOpenLesson(module.id)}>{moduleCompletion >= 100 ? t("Rivedi") : moduleCompletion > 0 ? t("Riprendi") : t("Apri")}</Button>
                    </div>
                    {isExpanded && (
                      <div className="mt-1.5 sm:pl-7">
                        {moduleLessons.length > 0 ? (
                          <ul>
                            {moduleLessons.map((lesson, lessonIndex) => <li key={lesson.id}><RigaLezione lesson={lesson} numero={lessonIndex + 1} onApri={() => onOpenLessonAsset(module.id, lesson)} /></li>)}
                          </ul>
                        ) : (
                          <p className="px-2 text-xs text-muted-foreground">{t("Contenuti in preparazione per questo modulo.")}</p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Riquadro>

        {generalAssets.length > 0 && (
          <Riquadro pieno icona={FileArchive} titolo={t("Materiali generali")} nota={t("Non collegati a un modulo specifico.")}>
            <ul className="divide-y">
              {generalAssets.map((asset) => (
                <LearnerAssetRow
                  key={asset.id}
                  asset={asset}
                  course={course}
                  onSelect={firstOpenModule?.id ? () => onOpenLesson(firstOpenModule.id) : undefined}
                  onOpen={() => onOpenAsset(asset)}
                />
              ))}
            </ul>
          </Riquadro>
        )}
      </div>

      <aside className="space-y-3">
        <Riquadro icona={BookMarked} titolo={t("Il corso in sintesi")}>
          <Valori voci={[
            { nome: t("Moduli"), valore: course.modules.length },
            { nome: t("Durata"), valore: totalDurationLabel },
            { nome: t("Completati"), valore: completedModules },
            { nome: t("Materiali"), valore: materialAssets.length },
          ]} />
        </Riquadro>
        {/* Da telefono ripeterebbe «Avvia lezione» qui sopra. */}
        <Riquadro className="max-sm:hidden" icona={Flag} titolo={t("Prossimo passo")}>
          <p className="text-xs text-muted-foreground">
            {firstOpenModule
              ? t("Apri \"{title}\" e completa i contenuti del modulo.", { title: String(firstOpenModule.title ?? "") })
              : t("Aggiungi moduli per rendere il corso operativo.")}
          </p>
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onOpenLesson(firstOpenModule?.id ?? course.modules[0]?.id ?? "")} disabled={!hasModules}>
            {hasModules ? t("Vai alla lezione") : t("Aggiungi modulo")}
          </Button>
        </Riquadro>
      </aside>
    </div>
  );
}

function LearnerLessonPlayer({
  module,
  asset,
  isCompleted,
  nextModule,
  onComplete,
  onNextModule,
  onOpenAsset,
}: {
  module?: PortalModule;
  asset?: PortalAsset;
  isCompleted: boolean;
  nextModule?: PortalModule;
  onComplete: () => void;
  onNextModule: () => void;
  onOpenAsset: (asset: PortalAsset) => void;
}) {
  const t = useT();
  const SelectedIcon = asset ? assetIcon[asset.type] : PlayCircle;
  const isVideo = asset?.type === "video";
  const previewTitle = asset?.title ?? module?.title ?? "Lezione";
  const previewDescription =
    asset?.content ??
    module?.description ??
    "Seleziona un modulo o un materiale per vedere video, risorse e contenuti collegati alla lezione.";
  const durationLabel = asset?.duration ?? module?.duration ?? "Da definire";
  const resourceLabel = asset ? getAssetStorageHint(asset) : "Nessun materiale selezionato";

  return (
    <Card id="portal-preview-player" className="scroll-mt-16 overflow-hidden">
      <div className="flex flex-col items-center gap-1 border-b bg-muted/40 px-4 py-6 text-center max-sm:py-4">
        {isCompleted ? <CheckCircle2 aria-hidden="true" className="h-8 w-8 text-emerald-600" /> : <SelectedIcon aria-hidden="true" className="h-8 w-8 text-orange-600" />}
        <p className="text-xs text-muted-foreground">
          {[isVideo ? t("Anteprima video") : t("Anteprima contenuto"), asset ? t(assetTypeLabels[asset.type]) : t("Lezione"), durationLabel].join(" · ")}
        </p>
        <h4 className="text-base font-semibold">{previewTitle}</h4>
        <p className="max-w-3xl whitespace-pre-line text-xs text-muted-foreground">{previewDescription}</p>
        <p className="text-xs text-muted-foreground">{resourceLabel}</p>
        {asset && (
          <Button variant="outline" size="sm" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => onOpenAsset(asset)}>
            {asset.type === "link" ? <ExternalLink className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {t("Apri contenuto completo")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-3 sm:px-4">
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="text-xs text-muted-foreground">{t("Lezione corrente")}</p>
          <h4 className="text-sm font-semibold">{module?.title ?? t("Modulo introduttivo")}</h4>
          <p className="text-xs text-muted-foreground">{module?.description ?? t("Apri un modulo per vedere contenuti, materiali e avanzamento.")}</p>
        </div>
        <div className="flex gap-2 max-sm:w-full [&_button]:h-8 [&_button]:text-xs max-sm:[&_button]:flex-1">
          <Button size="sm" onClick={onComplete} disabled={isCompleted}>{isCompleted ? t("Lezione completata") : t("Completa lezione")}</Button>
          {nextModule && <Button variant="outline" size="sm" onClick={onNextModule}>{t("Prossimo modulo")}</Button>}
        </div>
      </div>
    </Card>
  );
}

function LearnerAcknowledgementPanel({
  items,
  signatures,
  signedCount,
  onSign,
  onOpenAsset,
}: {
  items: PortalAcknowledgementItem[];
  signatures: Record<string, string>;
  signedCount: number;
  onSign: (item: PortalAcknowledgementItem) => void;
  onOpenAsset: (asset: PortalAsset) => void;
}) {
  const t = useT();
  return (
    <div id="portal-preview-acknowledgement" className={cn("scroll-mt-16", items.length === 0 && "max-sm:hidden")}>
      <Riquadro
        pieno={items.length > 0}
        icona={ShieldCheck}
        titolo={items.length === 0 ? t("Presa visione non richiesta") : t("Registro presa visione")}
        nota={items.length === 0 ? t("Per questo modulo non ci sono documenti obbligatori o quiz da firmare.") : t("L'utente vede cosa deve confermare, quale documento riguarda e lo stato della firma.")}
        azioni={items.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">{t("{signedCount}/{n} firmate", { signedCount: String(signedCount ?? ""), n: items.length })}</span>}
      >
        {items.length > 0 && (
          <ul className="divide-y">
            {items.map((item) => {
              const signedAt = signatures[item.id];
              const documento = item.asset;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 text-xs sm:px-4">
                  <div className="min-w-0 flex-[1_1_16rem]">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">{item.title}<Stato tono={signedAt ? "buono" : "attenzione"}>{signedAt ? t("Firmata") : t("Da firmare")}</Stato></p>
                    <p className="text-muted-foreground">{item.description}</p>
                    <p className="text-muted-foreground">{item.courseTitle} · {item.moduleTitle}{signedAt ? ` · ${t("registrata {signedAt}", { signedAt: String(signedAt ?? "") })}` : ""}</p>
                  </div>
                  <div className="flex gap-2 [&_button]:h-8 [&_button]:text-xs">
                    {documento && <Button variant="outline" size="sm" onClick={() => onOpenAsset(documento)}>{t("Apri")}</Button>}
                    <Button variant="outline" size="sm" onClick={() => onSign(item)}>{signedAt ? t("Aggiorna firma") : t("Firma presa visione")}</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Riquadro>
    </div>
  );
}

function LearnerAssetRow({
  asset,
  course,
  active,
  onSelect,
  onOpen,
}: {
  asset: PortalAsset;
  course: PortalCourse;
  active?: boolean;
  onSelect?: () => void;
  onOpen: () => void;
}) {
  const t = useT();
  const Icon = assetIcon[asset.type];
  const isOpenable = hasAssetResource(asset);
  const contenuto = (
    <>
      <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{asset.title}</span>
        <span className="block text-muted-foreground">{[t(assetTypeLabels[asset.type]), getAssetModuleTitle(course, asset), asset.duration].filter(Boolean).join(" · ")}</span>
        <span className={cn("block truncate", isOpenable ? "text-muted-foreground" : "text-orange-700 dark:text-orange-300")}>{getAssetStorageHint(asset)}</span>
      </span>
    </>
  );

  return (
    <li className={cn("flex items-center gap-3 px-3 py-2 text-xs sm:px-4", active && "bg-orange-50/60 dark:bg-white/5")}>
      {onSelect
        ? <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-start gap-2.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{contenuto}</button>
        : <div className="flex min-w-0 flex-1 items-start gap-2.5">{contenuto}</div>}
      <Button variant="outline" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={onOpen} disabled={!isOpenable}>
        {asset.type === "link" ? <ExternalLink className="h-3.5 w-3.5" /> : asset.downloadable === false || asset.content ? <Eye className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
        {isOpenable ? getAssetActionLabel(asset) : t("Da collegare")}
      </Button>
    </li>
  );
}
