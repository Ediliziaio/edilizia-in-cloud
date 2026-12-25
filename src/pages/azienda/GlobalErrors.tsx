import { useIsMobile } from "@/hooks/use-mobile";
import { ElencoTelefono, RigaElenco, StatoRiga, note, type TonoStato } from "@/components/shared/ElencoTelefono";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { TestataScheda, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { AnomalyDetailDialog, type AnomalyActor } from "@/components/orders/AnomalyDetailDialog";
import { anomalyNotes, anomalyPriority, anomalyClosed } from "@/lib/orders/anomalyWorkflow";
import { usePermissions } from "@/hooks/usePermissions";
import { useSearchParams } from "react-router-dom";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { endOfDay, format, isValid, parseISO, startOfMonth, subMonths } from "date-fns";
import { Link } from "react-router-dom";
import { SlidersHorizontal,
  Package,
  HardHat,
  TrendingDown,
  CalendarDays,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Truck,
  Wrench,
  UserCheck,
  Target,
  UserRound,
  Users,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  FileDown,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { escapeCsvCell } from "@/lib/csvExport";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  Cell,
} from "recharts";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

type NormalizedType =
  | "merce"
  | "fornitura"
  | "logistica"
  | "manodopera"
  | "esecuzione"
  | "altro";
type NormalizedCategory =
  | "fornitore"
  | "misura"
  | "quantita"
  | "lavorazione"
  | "comunicazione"
  | "difetto_prodotto"
  | "difetto_materiale"
  | "danno_materiale"
  | "ritardo"
  | "altro";
type ResponsibilityKey =
  | "supplier"
  | "technical"
  | "site_team"
  | "logistics"
  | "internal"
  | "unassigned";
type SeverityKey = "high" | "medium" | "low";
type AttributionKind = "salesperson" | "employee" | "subcontractor" | "supplier" | "creator" | "unassigned";
type ReviewStatus = "aperta" | "in_verifica" | "assegnata" | "risolta" | "non_imputabile";

const TYPE_META: Record<NormalizedType, { label: string; icon: typeof Package; color: string; chartKey: "supply" | "execution" | "logistics" | "other" }> = {
  merce: { label: "Merce", icon: Package, color: "bg-red-50 text-red-700 border-red-200", chartKey: "supply" },
  fornitura: { label: "Fornitura", icon: Truck, color: "bg-orange-50 text-orange-700 border-orange-200", chartKey: "supply" },
  logistica: { label: "Logistica", icon: Truck, color: "bg-blue-50 text-blue-700 border-blue-200", chartKey: "logistics" },
  manodopera: { label: "Manodopera", icon: HardHat, color: "bg-teal-50 text-teal-700 border-teal-200", chartKey: "execution" },
  esecuzione: { label: "Esecuzione", icon: Wrench, color: "bg-tinta-purple-50 text-tinta-purple-700 border-tinta-purple-200", chartKey: "execution" },
  altro: { label: "Altro", icon: AlertTriangle, color: "bg-slate-50 text-slate-700 border-slate-200", chartKey: "other" },
};

const CATEGORY_META: Record<NormalizedCategory, { label: string; color: string }> = {
  fornitore: { label: "Errore fornitore", color: "hsl(var(--destructive))" },
  misura: { label: "Errore misura", color: "hsl(var(--primary))" },
  quantita: { label: "Errore quantità", color: "hsl(260, 75%, 58%)" },
  lavorazione: { label: "Errore lavorazione", color: "hsl(35, 85%, 50%)" },
  comunicazione: { label: "Comunicazione", color: "hsl(280, 60%, 55%)" },
  difetto_prodotto: { label: "Difetto prodotto", color: "hsl(0, 78%, 58%)" },
  difetto_materiale: { label: "Difetto materiale", color: "hsl(20, 84%, 52%)" },
  danno_materiale: { label: "Danno materiale", color: "hsl(12, 80%, 55%)" },
  ritardo: { label: "Ritardo", color: "hsl(45, 90%, 48%)" },
  altro: { label: "Altro", color: "hsl(var(--muted-foreground))" },
};

const RESPONSIBILITY_META: Record<ResponsibilityKey, { label: string; shortLabel: string; color: string }> = {
  supplier: { label: "Fornitore", shortLabel: "Fornitore", color: "bg-orange-50 text-orange-700 border-orange-200" },
  technical: { label: "Rilievo / tecnico", shortLabel: "Tecnico", color: "bg-blue-50 text-blue-700 border-blue-200" },
  site_team: { label: "Squadra / cantiere", shortLabel: "Cantiere", color: "bg-tinta-purple-50 text-tinta-purple-700 border-tinta-purple-200" },
  logistics: { label: "Logistica / corriere", shortLabel: "Logistica", color: "bg-cyan-50 text-cyan-700 border-cyan-200" },
  internal: { label: "Comunicazione interna", shortLabel: "Interna", color: "bg-amber-50 text-amber-700 border-amber-200" },
  unassigned: { label: "Da assegnare", shortLabel: "Da assegnare", color: "bg-slate-50 text-slate-700 border-slate-200" },
};

const SEVERITY_META: Record<SeverityKey, { label: string; color: string }> = {
  high: { label: "Critica", color: "bg-red-50 text-red-700 border-red-200" },
  medium: { label: "Da gestire", color: "bg-amber-50 text-amber-700 border-amber-200" },
  low: { label: "Minore", color: "bg-slate-50 text-slate-700 border-slate-200" },
};

const ATTRIBUTION_META: Record<AttributionKind, { label: string; shortLabel: string; icon: typeof UserRound; color: string }> = {
  salesperson: { label: "Venditore", shortLabel: "Vend.", icon: UserRound, color: "bg-blue-50 text-blue-700 border-blue-200" },
  employee: { label: "Operaio", shortLabel: "Operaio", icon: HardHat, color: "bg-tinta-purple-50 text-tinta-purple-700 border-tinta-purple-200" },
  subcontractor: { label: "Subappaltatore", shortLabel: "Sub", icon: Users, color: "bg-teal-50 text-teal-700 border-teal-200" },
  supplier: { label: "Fornitore", shortLabel: "Forn.", icon: Truck, color: "bg-orange-50 text-orange-700 border-orange-200" },
  creator: { label: "Registrata da", shortLabel: "Autore", icon: UserCheck, color: "bg-slate-50 text-slate-700 border-slate-200" },
  unassigned: { label: "Da assegnare", shortLabel: "N/D", icon: AlertTriangle, color: "bg-slate-50 text-slate-700 border-slate-200" },
};

/** Il colore dello stato nella riga da telefono, come le pillole della tabella. */
const TONO_REVISIONE: Record<ReviewStatus, TonoStato> = { aperta: "rosso", in_verifica: "arancio", assegnata: "blu", risolta: "verde", non_imputabile: "grigio" };
const REVIEW_STATUS_META: Record<ReviewStatus, { label: string; color: string; icon: typeof Clock3 }> = {
  aperta: { label: "Aperta", color: "bg-red-50 text-red-700 border-red-200", icon: AlertTriangle },
  in_verifica: { label: "In verifica", color: "bg-amber-50 text-amber-700 border-amber-200", icon: Clock3 },
  assegnata: { label: "Assegnata", color: "bg-blue-50 text-blue-700 border-blue-200", icon: ClipboardCheck },
  risolta: { label: "Risolta", color: "bg-green-50 text-green-700 border-green-200", icon: CheckCircle2 },
  non_imputabile: { label: "Non imputabile", color: "bg-slate-50 text-slate-700 border-slate-200", icon: CheckCircle2 },
};

const TYPE_ALIASES: Record<string, NormalizedType> = {
  merce: "merce",
  materiale: "merce",
  fornitura: "fornitura",
  fornitore: "fornitura",
  logistica: "logistica",
  trasporto: "logistica",
  manodopera: "manodopera",
  esecuzione: "esecuzione",
  lavorazione: "esecuzione",
  cantiere: "esecuzione",
  altro: "altro",
};

const CATEGORY_ALIASES: Record<string, NormalizedCategory> = {
  fornitore: "fornitore",
  errore_fornitore: "fornitore",
  misura: "misura",
  misure: "misura",
  errore_misura: "misura",
  errore_misure: "misura",
  quantita: "quantita",
  quantita_errata: "quantita",
  errore_quantita: "quantita",
  lavorazione: "lavorazione",
  errore_lavorazione: "lavorazione",
  comunicazione: "comunicazione",
  errore_comunicazione: "comunicazione",
  difetto_prodotto: "difetto_prodotto",
  prodotto_difettoso: "difetto_prodotto",
  difetto_materiale: "difetto_materiale",
  materiale_difettoso: "difetto_materiale",
  danno_materiale: "danno_materiale",
  danni_materiale: "danno_materiale",
  danni: "danno_materiale",
  ritardo: "ritardo",
  ritardi: "ritardo",
  altro: "altro",
};

type OrderError = {
  id: string;
  error_date: string;
  error_type: string | null;
  error_category: string | null;
  amount: number | null;
  description: string | null;
  order_id: string;
  created_by: string | null;
  review_status?: ReviewStatus | null;
  detailed_cause?: string | null;
  process_origin?: string | null;
  verify_role?: string | null;
  corrective_action?: string | null;
  corrective_due_date?: string | null;
  confirmed_responsibility_kind?: string | null;
  confirmed_responsibility_id?: string | null;
  confirmed_responsibility_name?: string | null;
  ai_cause_summary?: string | null;
  ai_recommendation?: string | null;
  resolved_at?: string | null;
  resolved_by?: string | null;
  updated_at?: string | null;
  orders: { order_code: string | null; description: string | null } | null;
};

type ActorRef = {
  id: string;
  name: string;
  kind: AttributionKind;
};

type ActorMaps = {
  salespeople: Map<string, ActorRef[]>;
  employees: Map<string, ActorRef[]>;
  subcontractors: Map<string, ActorRef[]>;
  suppliers: Map<string, ActorRef[]>;
  creators: Map<string, ActorRef>;
};

type Attribution = {
  actor: ActorRef;
  confidence: "alta" | "media" | "bassa";
  reason: string;
};

type EnrichedOrderError = OrderError & {
  normalizedType: NormalizedType;
  normalizedCategory: NormalizedCategory;
  responsibility: ResponsibilityKey;
  severity: SeverityKey;
  actionHint: string;
  attributions: Attribution[];
  reporter: ActorRef | null;
  reviewStatus: ReviewStatus;
  detailedCause: string | null;
  processOrigin: string | null;
  verifyRole: string | null;
  correctiveAction: string | null;
  aiRecommendation: string | null;
  operationalDetail: string | null;
};

type SortDirection = "asc" | "desc";
type ErrorSortKey =
  | "date"
  | "order"
  | "type"
  | "category"
  | "responsibility"
  | "severity"
  | "amount"
  | "description";

interface FilterState {
  category: string;
  type: string;
  responsibility: string;
  severity: string;
  dateFrom: Date | undefined;
  dateTo: Date | undefined;
}

const EMPTY_FILTERS: FilterState = {
  category: "all",
  type: "all",
  responsibility: "all",
  severity: "all",
  dateFrom: undefined,
  dateTo: undefined,
};

function normalizeKey(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[ -]+/g, "_");
}

function normalizeType(value: string | null | undefined): NormalizedType {
  return TYPE_ALIASES[normalizeKey(value)] ?? "altro";
}

function normalizeCategory(value: string | null | undefined): NormalizedCategory {
  return CATEGORY_ALIASES[normalizeKey(value)] ?? "altro";
}

function inferResponsibility(
  type: NormalizedType,
  category: NormalizedCategory,
): ResponsibilityKey {
  if (type === "fornitura" || ["fornitore", "difetto_prodotto", "difetto_materiale"].includes(category)) {
    return "supplier";
  }
  if (category === "misura") return "technical";
  if (type === "logistica" || ["danno_materiale", "ritardo"].includes(category)) return "logistics";
  if (type === "manodopera" || type === "esecuzione" || category === "lavorazione") return "site_team";
  if (category === "comunicazione") return "internal";
  return "unassigned";
}

function getActionHint(
  responsibility: ResponsibilityKey,
  category: NormalizedCategory,
): string {
  if (category === "misura") return "Rivedi rilievi, tolleranze e approvazione misure prima dell'ordine.";
  if (category === "ritardo") return "Controlla lead time, bolle collegate e promesse fornitore.";
  if (category === "danno_materiale") return "Apri verifica ricezione/bolla e raccogli foto del danno.";
  if (responsibility === "supplier") return "Verifica fornitore, reclamo e impatto su prossimi ordini.";
  if (responsibility === "site_team") return "Collega squadra, lavorazione e azione correttiva sul cantiere.";
  if (responsibility === "internal") return "Allinea note, messaggi e passaggi di consegna interni.";
  return "Assegna un responsabile e collega commessa, fornitore o bolla.";
}

function extractStructuredField(description: string | null | undefined, label: string): string | null {
  if (!description) return null;
  const prefix = `${label}:`;
  const line = description
    .split("\n")
    .map((item) => item.trim())
    .find((item) => item.toLowerCase().startsWith(prefix.toLowerCase()));
  if (!line) return null;
  const value = line.slice(prefix.length).trim();
  return value || null;
}

function normalizeReviewStatus(value: string | null | undefined): ReviewStatus {
  if (value === "in_verifica" || value === "assegnata" || value === "risolta" || value === "non_imputabile") return value;
  return "aperta";
}

function uniqueActors(actors: ActorRef[]): ActorRef[] {
  const map = new Map<string, ActorRef>();
  actors.forEach((actor) => map.set(`${actor.kind}:${actor.id}:${actor.name}`, actor));
  return [...map.values()];
}

function addActors(
  attributions: Attribution[],
  actors: ActorRef[],
  confidence: Attribution["confidence"],
  reason: string,
) {
  uniqueActors(actors).forEach((actor) => {
    attributions.push({ actor, confidence, reason });
  });
}

function inferAttributions(error: OrderError, actorMaps: ActorMaps): Attribution[] {
  const type = normalizeType(error.error_type);
  const category = normalizeCategory(error.error_category);
  const suppliers = actorMaps.suppliers.get(error.order_id) ?? [];
  const employees = actorMaps.employees.get(error.order_id) ?? [];
  const subcontractors = actorMaps.subcontractors.get(error.order_id) ?? [];
  const salespeople = actorMaps.salespeople.get(error.order_id) ?? [];
  const attributions: Attribution[] = [];

  if (type === "fornitura" || ["fornitore", "difetto_prodotto", "difetto_materiale", "ritardo"].includes(category)) {
    addActors(attributions, suppliers, "alta", "Causa collegata a fornitura, materiale o ritardo su commessa con fornitore associato.");
  }
  if (type === "logistica" || category === "danno_materiale") {
    addActors(attributions, suppliers, suppliers.length ? "media" : "bassa", "Possibile responsabilità logistica o consegna materiale.");
    addActors(attributions, subcontractors, "media", "Danno o logistica su commessa con squadra esterna collegata.");
  }
  if (type === "manodopera" || type === "esecuzione" || category === "lavorazione") {
    addActors(attributions, employees, "alta", "Causa collegata a lavorazione o manodopera su commessa con operai assegnati.");
    addActors(attributions, subcontractors, "alta", "Causa collegata a esecuzione su commessa con subappaltatore assegnato.");
  }
  if (category === "misura" || category === "quantita" || category === "comunicazione") {
    addActors(attributions, salespeople, "media", "Causa commerciale/tecnica ricorrente su ordine con venditore associato.");
    addActors(attributions, employees, "media", "Possibile contributo operativo su misura, quantità o passaggio informazioni.");
  }

  if (attributions.length === 0) {
    attributions.push({
      actor: { id: "unassigned", name: "Da assegnare", kind: "unassigned" },
      confidence: "bassa",
      reason: "Non ci sono venditori, operai, subappaltatori o fornitori collegati alla commessa.",
    });
  }

  return attributions;
}

function enrichError(error: OrderError, actorMaps: ActorMaps): EnrichedOrderError {
  const normalizedType = normalizeType(error.error_type);
  const normalizedCategory = normalizeCategory(error.error_category);
  const responsibility = inferResponsibility(normalizedType, normalizedCategory);
  const severity = anomalyPriority(error);
  const reporter = error.created_by ? actorMaps.creators.get(error.created_by) ?? null : null;
  return {
    ...error,
    normalizedType,
    normalizedCategory,
    responsibility,
    severity,
    actionHint: getActionHint(responsibility, normalizedCategory),
    attributions: inferAttributions(error, actorMaps),
    reporter,
    reviewStatus: normalizeReviewStatus(error.review_status),
    detailedCause: error.detailed_cause ?? extractStructuredField(error.description, "Causa precisa"),
    processOrigin: error.process_origin ?? extractStructuredField(error.description, "Origine processo"),
    verifyRole: error.verify_role ?? extractStructuredField(error.description, "Soggetto da verificare"),
    correctiveAction: error.corrective_action ?? extractStructuredField(error.description, "Azione correttiva"),
    aiRecommendation: error.ai_recommendation ?? null,
    operationalDetail: extractStructuredField(anomalyNotes(error).body, "Dettaglio") ?? anomalyNotes(error).body,
  };
}

function countActiveFilters(f: FilterState): number {
  let n = 0;
  if (f.category !== "all") n++;
  if (f.type !== "all") n++;
  if (f.responsibility !== "all") n++;
  if (f.severity !== "all") n++;
  if (f.dateFrom) n++;
  if (f.dateTo) n++;
  return n;
}

function compareSortValues(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
) {
  const normalizedA = typeof a === "number" ? a : String(a ?? "").toLowerCase();
  const normalizedB = typeof b === "number" ? b : String(b ?? "").toLowerCase();
  if (normalizedA < normalizedB) return -1;
  if (normalizedA > normalizedB) return 1;
  return 0;
}

function parseErrorDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = parseISO(value);
  return isValid(parsed) ? parsed : null;
}

function getErrorAmount(value: number | null | undefined): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

function getActorKey(actor: ActorRef): string {
  return `${actor.kind}:${actor.id}`;
}

function getConfidenceScore(confidence: Attribution["confidence"]): number {
  if (confidence === "alta") return 90;
  if (confidence === "media") return 60;
  return 30;
}

function getAttributionAction(item: {
  actor: ActorRef;
  high: number;
  topCause: string;
  amount: number;
  count: number;
}) {
  if (item.actor.kind === "supplier") {
    return item.high > 0
      ? "Apri verifica fornitore: bolla, foto danni, reclamo e blocco riordini critici."
      : "Controlla condizioni fornitore e ricorrenza su materiali/ritardi.";
  }
  if (item.actor.kind === "employee") {
    return "Pianifica confronto operativo: checklist posa, rilievi e correzione processo.";
  }
  if (item.actor.kind === "subcontractor") {
    return "Rivedi SLA subappalto, qualità consegna e trattenute su lavorazioni ricorrenti.";
  }
  if (item.actor.kind === "salesperson") {
    return "Rivedi passaggio commerciale-tecnico: misure, quantità e informazioni cliente.";
  }
  return "Manca un collegamento operativo: assegna venditore, fornitore, squadra o operaio alla commessa.";
}

function formatErrorDate(value: string | null | undefined): string {
  const parsed = parseErrorDate(value);
  return parsed ? format(parsed, "dd/MM/yyyy") : "Data mancante";
}

function csvEscape(value: string | number | null | undefined): string {
  return escapeCsvCell(value, ";");
}

function SortIcon({ active, direction }: { active: boolean; direction: SortDirection }) {
  if (!active) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
  return direction === "asc"
    ? <ArrowUp className="h-3.5 w-3.5" />
    : <ArrowDown className="h-3.5 w-3.5" />;
}

function SortableTableHead({
  children,
  active,
  direction,
  onClick,
  className,
  align = "left",
}: {
  children: React.ReactNode;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  className?: string;
  align?: "left" | "right";
}) {
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
          align === "right" && "ml-auto justify-end",
        )}
      >
        {children}
        <SortIcon active={active} direction={direction} />
      </button>
    </TableHead>
  );
}

function FilterSection({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full items-center justify-between rounded px-1 py-2.5 text-sm font-medium transition-colors hover:bg-muted/50">
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 px-1 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function FilterSelect({
  value,
  onValueChange,
  placeholder,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  children: React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger className="h-8 text-sm">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

export default function GlobalErrors() {
  const t = useT();
  const telefono = useIsMobile();
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  const [params] = useSearchParams();
  const canEdit = permissions.canEditOrders && params.get("commercialistaMode") !== "1";
  const [view, setView] = useState<"register" | "analytics">("register");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(1);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [localFilters, setLocalFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [attributionFilter, setAttributionFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: ErrorSortKey; direction: SortDirection }>({
    key: "date",
    direction: "desc",
  });

  const activeFilterCount = countActiveFilters(filters) + (attributionFilter !== "all" ? 1 : 0);

  const handleOpenFilters = () => {
    setLocalFilters(filters);
    setFiltersOpen(true);
  };

  const handleApplyFilters = () => {
    setPage(1);
    setFilters(localFilters);
    setFiltersOpen(false);
  };

  const handleResetFilters = () => {
    setLocalFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setAttributionFilter("all");
    setStatusFilter("all");
    setSearch("");
    setPage(1);
    setFiltersOpen(false);
  };

  const applyQuickFilter = (patch: Partial<FilterState>) => {
    setPage(1);
    const next = { ...EMPTY_FILTERS, ...patch };
    setLocalFilters(next);
    setFilters(next);
  };

  const handleSort = (key: ErrorSortKey) => {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  const { data: errors = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["global-errors", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const rows: OrderError[] = [];
      for (let start = 0; ; start += 500) {
        const { data, error: queryError } = await supabase.from("order_errors").select("*, orders(order_code, description)")
          .eq("company_id", companyId).order("error_date", { ascending: false }).order("id").range(start, start + 499);
        if (queryError) throw queryError;
        rows.push(...((data ?? []) as unknown as OrderError[]));
        if ((data?.length ?? 0) < 500) return rows;
      }
    },
    enabled: !!companyId,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const errorOrderIds = useMemo(() => [...new Set(errors.map((e) => e.order_id).filter(Boolean))], [errors]);
  const errorCreatorIds = useMemo(() => [...new Set(errors.map((e) => e.created_by).filter(Boolean) as string[])], [errors]);

  const emptyActorMaps = useMemo<ActorMaps>(() => ({
    salespeople: new Map(),
    employees: new Map(),
    subcontractors: new Map(),
    suppliers: new Map(),
    creators: new Map(),
  }), []);

  const { data: actorMaps = emptyActorMaps, isFetching: isFetchingActors } = useQuery({
    queryKey: ["order-error-attribution-actors", companyId, errorOrderIds, errorCreatorIds],
    enabled: !!companyId && errorOrderIds.length > 0,
    queryFn: async (): Promise<ActorMaps> => {
      const [salespeopleRes, employeesRes, teamsRes, itemsRes, creatorsRes] = await Promise.all([
        supabase
          .from("order_salespeople")
          .select("order_id, salesperson_id, salesperson:salespeople(id, first_name, last_name)")
          .in("order_id", errorOrderIds),
        supabase
          .from("order_employees")
          .select("order_id, employee_id, employee:employees(id, first_name, last_name)")
          .in("order_id", errorOrderIds),
        supabase
          .from("order_external_teams")
          .select("order_id, external_team_id, external_team:external_teams(id, name)")
          .in("order_id", errorOrderIds),
        supabase
          .from("order_items")
          .select("order_id, supplier_id, supplier:suppliers(id, name)")
          .in("order_id", errorOrderIds),
        errorCreatorIds.length > 0
          ? supabase
              .from("profiles")
              .select("id, first_name, last_name, email")
              .in("id", errorCreatorIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const firstError = [salespeopleRes.error, employeesRes.error, teamsRes.error, itemsRes.error, creatorsRes.error].find(Boolean);
      if (firstError) throw firstError;

      const maps: ActorMaps = {
        salespeople: new Map(),
        employees: new Map(),
        subcontractors: new Map(),
        suppliers: new Map(),
        creators: new Map(),
      };
      const pushActor = (map: Map<string, ActorRef[]>, orderId: string, actor: ActorRef) => {
        const existing = map.get(orderId) ?? [];
        if (!existing.some((item) => item.kind === actor.kind && item.id === actor.id)) {
          existing.push(actor);
        }
        map.set(orderId, existing);
      };

      (salespeopleRes.data ?? []).forEach((row: any) => {
        const person = row.salesperson;
        if (!person) return;
        const name = `${person.first_name ?? ""} ${person.last_name ?? ""}`.trim() || "Venditore senza nome";
        pushActor(maps.salespeople, row.order_id, { id: row.salesperson_id, name, kind: "salesperson" });
      });
      (employeesRes.data ?? []).forEach((row: any) => {
        const person = row.employee;
        if (!person) return;
        const name = `${person.first_name ?? ""} ${person.last_name ?? ""}`.trim() || "Operaio senza nome";
        pushActor(maps.employees, row.order_id, { id: row.employee_id, name, kind: "employee" });
      });
      (teamsRes.data ?? []).forEach((row: any) => {
        const team = row.external_team;
        if (!team) return;
        pushActor(maps.subcontractors, row.order_id, { id: row.external_team_id, name: team.name || "Subappaltatore senza nome", kind: "subcontractor" });
      });
      (itemsRes.data ?? []).forEach((row: any) => {
        const supplier = row.supplier;
        if (!supplier || !row.supplier_id) return;
        pushActor(maps.suppliers, row.order_id, { id: row.supplier_id, name: supplier.name || "Fornitore senza nome", kind: "supplier" });
      });
      (creatorsRes.data ?? []).forEach((profile: any) => {
        const name = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || profile.email || "Utente";
        maps.creators.set(profile.id, { id: profile.id, name, kind: "creator" });
      });

      return maps;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  const enrichedErrors = useMemo(() => errors.map((item) => enrichError(item, actorMaps)), [errors, actorMaps]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = enrichedErrors.filter((e) => {
      if (statusFilter === "open" && anomalyClosed(e.reviewStatus)) return false;
      if (statusFilter === "overdue" && (anomalyClosed(e.reviewStatus) || !e.corrective_due_date || e.corrective_due_date >= format(new Date(), "yyyy-MM-dd"))) return false;
      if (!["all", "open", "overdue"].includes(statusFilter) && e.reviewStatus !== statusFilter) return false;
      if (filters.category !== "all" && e.normalizedCategory !== filters.category) return false;
      if (filters.type !== "all" && e.normalizedType !== filters.type) return false;
      if (filters.responsibility !== "all" && e.responsibility !== filters.responsibility) return false;
      if (filters.severity !== "all" && e.severity !== filters.severity) return false;
      if (attributionFilter !== "all" && !e.attributions.some((item) => getActorKey(item.actor) === attributionFilter)) return false;
      if (filters.dateFrom || filters.dateTo) {
        const d = parseErrorDate(e.error_date);
        if (!d) return false;
        if (filters.dateFrom && d < filters.dateFrom) return false;
        if (filters.dateTo && d > endOfDay(filters.dateTo)) return false;
      }
      if (q) {
        const haystack = [
          e.description,
          e.orders?.order_code,
          e.orders?.description,
          TYPE_META[e.normalizedType].label,
          CATEGORY_META[e.normalizedCategory].label,
          RESPONSIBILITY_META[e.responsibility].label,
          SEVERITY_META[e.severity].label,
          e.detailedCause,
          e.processOrigin,
          e.verifyRole,
          REVIEW_STATUS_META[e.reviewStatus].label,
          ...e.attributions.map((item) => item.actor.name),
          ...e.attributions.map((item) => ATTRIBUTION_META[item.actor.kind].label),
          e.confirmed_responsibility_name,
          e.reporter?.name,
          e.reporter ? "registrata da" : "",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const getSortValue = (e: EnrichedOrderError, key: ErrorSortKey) => {
      switch (key) {
        case "date":
          return parseErrorDate(e.error_date)?.getTime() ?? 0;
        case "order":
          return e.orders?.order_code ?? e.orders?.description ?? "";
        case "type":
          return TYPE_META[e.normalizedType].label;
        case "category":
          return CATEGORY_META[e.normalizedCategory].label;
        case "responsibility":
          return RESPONSIBILITY_META[e.responsibility].label;
        case "severity":
          return e.severity === "high" ? 3 : e.severity === "medium" ? 2 : 1;
        case "amount":
          return getErrorAmount(e.amount);
        case "description":
          return e.description ?? "";
        default:
          return "";
      }
    };

    return [...result].sort((a, b) => {
      const order = compareSortValues(getSortValue(a, sort.key), getSortValue(b, sort.key));
      return sort.direction === "asc" ? order : -order;
    });
  }, [enrichedErrors, filters, attributionFilter, search, sort, statusFilter]);

  const stats = useMemo(() => {
    const totalLoss = filtered.reduce((s, e) => s + getErrorAmount(e.amount), 0);
    const critical = filtered.filter((e) => e.severity === "high");
    const thisMonthStart = startOfMonth(new Date());
    const thisMonth = filtered
      .filter((e) => {
        const d = parseErrorDate(e.error_date);
        return d ? d >= thisMonthStart : false;
      })
      .reduce((s, e) => s + getErrorAmount(e.amount), 0);

    const responsibilityTotals: Record<ResponsibilityKey, { amount: number; count: number }> = {
      supplier: { amount: 0, count: 0 },
      technical: { amount: 0, count: 0 },
      site_team: { amount: 0, count: 0 },
      logistics: { amount: 0, count: 0 },
      internal: { amount: 0, count: 0 },
      unassigned: { amount: 0, count: 0 },
    };
    const categoryTotals: Record<NormalizedCategory, number> = {
      fornitore: 0,
      misura: 0,
      quantita: 0,
      lavorazione: 0,
      comunicazione: 0,
      difetto_prodotto: 0,
      difetto_materiale: 0,
      danno_materiale: 0,
      ritardo: 0,
      altro: 0,
    };
    const detailedTotals = new Map<string, number>();
    const statusTotals: Record<ReviewStatus, number> = {
      aperta: 0,
      in_verifica: 0,
      assegnata: 0,
      risolta: 0,
      non_imputabile: 0,
    };

    filtered.forEach((e) => {
      responsibilityTotals[e.responsibility].amount += getErrorAmount(e.amount);
      responsibilityTotals[e.responsibility].count += 1;
      categoryTotals[e.normalizedCategory] += 1;
      if (e.detailedCause) detailedTotals.set(e.detailedCause, (detailedTotals.get(e.detailedCause) ?? 0) + 1);
      statusTotals[e.reviewStatus] += 1;
    });

    const topResponsibility = Object.entries(responsibilityTotals)
      .filter(([, value]) => value.count > 0)
      .sort((a, b) => b[1].amount - a[1].amount)[0] as
      | [ResponsibilityKey, { amount: number; count: number }]
      | undefined;
    const topCategory = Object.entries(categoryTotals)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])[0] as [NormalizedCategory, number] | undefined;
    const topDetailedCause = [...detailedTotals.entries()].sort((a, b) => b[1] - a[1])[0];

    return { totalLoss, critical, thisMonth, responsibilityTotals, topResponsibility, topCategory, topDetailedCause, statusTotals };
  }, [filtered]);

  const categoryChart = useMemo(() => {
    const map: Record<NormalizedCategory, number> = {
      fornitore: 0,
      misura: 0,
      quantita: 0,
      lavorazione: 0,
      comunicazione: 0,
      difetto_prodotto: 0,
      difetto_materiale: 0,
      danno_materiale: 0,
      ritardo: 0,
      altro: 0,
    };
    filtered.forEach((e) => {
      map[e.normalizedCategory] += getErrorAmount(e.amount);
    });
    return Object.entries(map)
      .filter(([, amount]) => amount > 0)
      .map(([cat, amount]) => ({
        category: CATEGORY_META[cat as NormalizedCategory].label,
        amount,
        key: cat as NormalizedCategory,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [filtered]);

  const responsibilityChart = useMemo(() => {
    return Object.entries(stats.responsibilityTotals)
      .filter(([, value]) => value.count > 0)
      .map(([key, value]) => ({
        key: key as ResponsibilityKey,
        label: RESPONSIBILITY_META[key as ResponsibilityKey].label,
        count: value.count,
        amount: value.amount,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [stats.responsibilityTotals]);

  const detailedCauseChart = useMemo(() => {
    const map = new Map<string, { cause: string; amount: number; count: number }>();
    filtered.forEach((errorRow) => {
      const cause = errorRow.detailedCause || CATEGORY_META[errorRow.normalizedCategory].label;
      const current = map.get(cause) ?? { cause, amount: 0, count: 0 };
      current.amount += getErrorAmount(errorRow.amount);
      current.count += 1;
      map.set(cause, current);
    });
    return [...map.values()].sort((a, b) => b.amount - a.amount || b.count - a.count).slice(0, 7);
  }, [filtered]);

  const attributionStats = useMemo(() => {
    const map = new Map<string, {
      actor: ActorRef;
      amount: number;
      count: number;
      high: number;
      score: number;
      causes: Map<NormalizedCategory, number>;
      reasons: Set<string>;
    }>();

    filtered.forEach((errorRow) => {
      const amount = getErrorAmount(errorRow.amount);
      uniqueActors(errorRow.attributions.map((item) => item.actor)).forEach((actor) => {
        const attribution = errorRow.attributions.find((item) => getActorKey(item.actor) === getActorKey(actor));
        if (!attribution) return;
        const key = getActorKey(actor);
        const current = map.get(key) ?? {
          actor,
          amount: 0,
          count: 0,
          high: 0,
          score: 0,
          causes: new Map<NormalizedCategory, number>(),
          reasons: new Set<string>(),
        };
        current.amount += amount;
        current.count += 1;
        current.high += errorRow.severity === "high" ? 1 : 0;
        current.score += getConfidenceScore(attribution.confidence);
        current.causes.set(errorRow.normalizedCategory, (current.causes.get(errorRow.normalizedCategory) ?? 0) + 1);
        current.reasons.add(attribution.reason);
        map.set(key, current);
      });
    });

    return [...map.values()]
      .map((item) => {
        const topCause = [...item.causes.entries()].sort((a, b) => b[1] - a[1])[0];
        return {
          ...item,
          avgConfidence: item.count > 0 ? Math.round(item.score / item.count) : 0,
          topCause: topCause ? CATEGORY_META[topCause[0]].label : "Nessuna causa",
          topCauseCount: topCause?.[1] ?? 0,
          firstReason: [...item.reasons][0] ?? "Pattern rilevato dal collegamento alla commessa.",
        };
      })
      .filter((item) => item.actor.kind !== "creator")
      .sort((a, b) => b.amount - a.amount || b.count - a.count);
  }, [filtered]);

  const filteredAttributionStats = useMemo(() => {
    const currentKeys = new Set(filtered.flatMap((errorRow) => errorRow.attributions.map((item) => getActorKey(item.actor))));
    return attributionStats.filter((item) => currentKeys.has(getActorKey(item.actor)));
  }, [attributionStats, filtered]);

  const topAttribution = filteredAttributionStats[0] ?? null;

  const attributionRoleStats = useMemo(() => {
    const map = new Map<AttributionKind, { kind: AttributionKind; amount: number; count: number; actors: number; high: number }>();
    filteredAttributionStats.forEach((item) => {
      const current = map.get(item.actor.kind) ?? {
        kind: item.actor.kind,
        amount: 0,
        count: 0,
        actors: 0,
        high: 0,
      };
      current.amount += item.amount;
      current.count += item.count;
      current.actors += 1;
      current.high += item.high;
      map.set(item.actor.kind, current);
    });
    return [...map.values()].sort((a, b) => b.amount - a.amount || b.count - a.count);
  }, [filteredAttributionStats]);

  const controlPlan = useMemo(() => {
    return filteredAttributionStats
      .filter((item) => item.actor.kind !== "creator")
      .slice(0, 3)
      .map((item) => ({
        key: getActorKey(item.actor),
        title: `${ATTRIBUTION_META[item.actor.kind].label}: ${item.actor.name}`,
        impact: item.amount,
        cases: item.count,
        action: getAttributionAction(item),
      }));
  }, [filteredAttributionStats]);

  const aiExecutiveInsight = useMemo(() => {
    const openCritical = filtered.filter((item) => item.severity === "high" && item.reviewStatus !== "risolta" && item.reviewStatus !== "non_imputabile");
    const topCause = detailedCauseChart[0];
    const topActor = filteredAttributionStats[0];
    if (!topCause && !topActor && openCritical.length === 0) {
      return "Non emergono pattern critici nel perimetro filtrato. Continua a registrare cause precise per migliorare l'analisi.";
    }
    const parts = [];
    if (openCritical.length > 0) parts.push(`${openCritical.length} anomalie critiche sono ancora aperte o in verifica`);
    if (topCause) parts.push(`la causa più costosa è ${topCause.cause} (${formatCurrency(topCause.amount)})`);
    if (topActor) parts.push(`il soggetto più ricorrente da verificare è ${topActor.actor.name}`);
    return `Riepilogo operativo: ${parts.join(", ")}. Azione consigliata: parti dal piano di autocontrollo e chiudi prima le anomalie critiche.`;
  }, [detailedCauseChart, filtered, filteredAttributionStats]);

  const highestLoss = filtered[0]
    ? [...filtered].sort((a, b) => getErrorAmount(b.amount) - getErrorAmount(a.amount))[0]
    : null;

  const unassignedCount = filtered.filter((e) => e.responsibility === "unassigned").length;
  const supplierCount = filtered.filter((e) => e.responsibility === "supplier").length;

  const exportFilteredCsv = () => {
    const headers = [
      "Data",
      "Commessa",
      "Descrizione commessa",
      "Registrata da",
      "Sorgente",
      "Causa",
      "Causa precisa",
      "Origine processo",
      "Soggetto da verificare",
      "Stato gestione",
      "Responsabilita",
      "Priorita",
      "Responsabile confermato",
      "Scadenza intervento",
      "Costo stimato",
      "Costo finale",
      "Recuperi",
      "Attribuzione probabile",
      "Confidenza",
      "Importo",
      "Descrizione anomalia",
      "Azione suggerita",
    ];
    const rows = filtered.map((e) => [
      formatErrorDate(e.error_date),
      e.orders?.order_code ?? "",
      e.orders?.description ?? "",
      e.reporter?.name ?? "",
      TYPE_META[e.normalizedType].label,
      CATEGORY_META[e.normalizedCategory].label,
      e.detailedCause ?? "",
      e.processOrigin ?? "",
      e.verifyRole ?? "",
      REVIEW_STATUS_META[e.reviewStatus].label,
      RESPONSIBILITY_META[e.responsibility].label,
      SEVERITY_META[e.severity].label,
      e.confirmed_responsibility_name ?? "",
      e.corrective_due_date ?? "",
      String(anomalyNotes(e).estimate),
      anomalyNotes(e).finalCost == null ? "" : String(anomalyNotes(e).finalCost),
      String(anomalyNotes(e).recovered),
      e.attributions.map((item) => `${ATTRIBUTION_META[item.actor.kind].label}: ${item.actor.name}`).join(" | "),
      e.attributions.map((item) => item.confidence).join(" | "),
      getErrorAmount(e.amount).toFixed(2),
      e.description ?? "",
      e.actionHint,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map(csvEscape).join(";"))
      .join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `anomalie-ordini-${format(new Date(), "yyyy-MM-dd")}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const monthlyChart = useMemo(() => {
    const now = new Date();
    const months: { label: string; start: Date; end: Date }[] = [];
    for (let i = 5; i >= 0; i--) {
      const s = startOfMonth(subMonths(now, i));
      const e = startOfMonth(subMonths(now, i - 1));
      months.push({ label: format(s, "MMM yy", { locale: dateFnsCampo() }), start: s, end: e });
    }
    return months.map((m) => {
      const row = { month: m.label, fornitura: 0, esecuzione: 0, logistica: 0, altro: 0 };
      filtered.forEach((e) => {
        const d = parseErrorDate(e.error_date);
        if (!d) return;
        if (d < m.start || d >= m.end) return;
        const chartKey = TYPE_META[e.normalizedType].chartKey;
        if (chartKey === "supply") row.fornitura += getErrorAmount(e.amount);
        if (chartKey === "execution") row.esecuzione += getErrorAmount(e.amount);
        if (chartKey === "logistics") row.logistica += getErrorAmount(e.amount);
        if (chartKey === "other") row.altro += getErrorAmount(e.amount);
      });
      return row;
    });
  }, [filtered]);

  const selectedError = errors.find(e => e.id === selectedId);
  const selectedActors: AnomalyActor[] = selectedError ? uniqueActors([
    ...(actorMaps.salespeople.get(selectedError.order_id) ?? []), ...(actorMaps.employees.get(selectedError.order_id) ?? []),
    ...(actorMaps.subcontractors.get(selectedError.order_id) ?? []), ...(actorMaps.suppliers.get(selectedError.order_id) ?? []),
    ...(selectedError.created_by && actorMaps.creators.has(selectedError.created_by) ? [actorMaps.creators.get(selectedError.created_by)!] : []),
  ]) : [];
  const openRows = filtered.filter(e => !anomalyClosed(e.reviewStatus));
  const overdueRows = openRows.filter(e => e.corrective_due_date && e.corrective_due_date < format(new Date(), "yyyy-MM-dd"));
  const pageCount = Math.max(1, Math.ceil(filtered.length / 25));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = filtered.slice((currentPage - 1) * 25, currentPage * 25);
  // Colonne a scelta (07/12/2026): l'ordinamento resta quello delle teste che c'era già.
  const colonneAnomalie = useColonneTabella("anomalie_operative", [
    { chiave: "data", etichetta: t("Data"), fissa: true, ancorata: "inizio" },
    { chiave: "commessa", etichetta: t("Commessa") },
    { chiave: "problema", etichetta: t("Problema") },
    { chiave: "responsabile", etichetta: t("Responsabile effettivo") },
    { chiave: "priorita", etichetta: t("Priorità") },
    { chiave: "scadenza", etichetta: t("Scadenza intervento") },
    { chiave: "impatto", etichetta: t("Impatto economico") },
    { chiave: "stato", etichetta: t("Stato") },
    { chiave: "azioni", etichetta: t("Azioni"), fissa: true, ancorata: "fine" },
  ]);
  const inOrdineAnomalie = (celle: Record<string, ReactNode>) =>
    colonneAnomalie.colonne.map((c) => <Fragment key={c.chiave}>{celle[c.chiave]}</Fragment>);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{t("Impossibile caricare le anomalie. Riprova tra qualche secondo o verifica i permessi aziendali.")}</span>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            {t("Riprova")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Testata comune delle schede di Commesse (25/11/2026): «Nuova anomalia» arancio come gli altri
          «Nuovo» (era l'unico blu, alto 40px), «Esporta» nel «⋯». Poi riepilogo e barra, nello stesso
          ordine delle altre schede (prima la barra veniva sopra il riepilogo). */}
      <TestataScheda
        icona={AlertTriangle} titolo={t("Anomalie operative")}
        altre={[{ gruppo: t("Esporta"), soloComputer: true, etichetta: "CSV (Excel)", icona: FileDown, onSelect: exportFilteredCsv, disabled: filtered.length === 0 }]}
        nuovo={canEdit ? { etichetta: t("Nuova anomalia"), onClick: () => setCreating(true) } : undefined}
      />

      <OperationalSummary label={t("Riepilogo anomalie")} title={t("I problemi da gestire")} icon={AlertTriangle} note={t("Indicatori riferiti ai filtri attivi.")}>
        <OperationalSummaryMetric isLoading={isLoading} label={t("Anomalie aperte")} value={String(openRows.length)} hint={t("Da verificare, assegnare o risolvere")} icon={AlertTriangle} tone="orange" />
        <OperationalSummaryMetric isLoading={isLoading} label={t("Interventi scaduti")} value={String(overdueRows.length)} hint={t("Scadenza correttiva superata, caso ancora aperto")} icon={Clock3} tone={overdueRows.length ? "red" : "green"} />
        <OperationalSummaryMetric isLoading={isLoading} label={t("Costo stimato problemi aperti")} value={formatCurrency(openRows.reduce((sum, e) => sum + anomalyNotes(e).estimate, 0))} hint={t("Stime dei casi aperti nei filtri attivi")} icon={TrendingDown} tone="red" />
      </OperationalSummary>

      <BarraElenco label={t("Filtri")} classeFiltri="max-sm:flex-wrap"
        destra={<>
          {view === "register" && !telefono && <SceltaColonne colonne={colonneAnomalie} compatto />}
          <VisteElenco valore={view} onCambia={setView} label={t("Vista")} viste={[{ id: "register", nome: t("Registro anomalie") }, { id: "analytics", nome: t("Analisi e statistiche") }]} />
        </>}>
          <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              placeholder={t("Cerca anomalia…")}
              aria-label={t("Cerca commessa, causa o responsabile")}
              className="h-8 w-full rounded-md border border-slate-200 bg-background pl-8 pr-3 text-xs shadow-none outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <Select value={statusFilter} onValueChange={value => {setStatusFilter(value);setPage(1);}}><SelectTrigger aria-label={t("Stato anomalie")} className={cn(TENDINA_STATO_BARRA, "max-sm:w-auto max-sm:flex-1")}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{t("Tutti gli stati")}</SelectItem><SelectItem value="open">{t("Da gestire")}</SelectItem><SelectItem value="overdue">{t("Interventi scaduti")}</SelectItem>{Object.entries(REVIEW_STATUS_META).map(([key, meta]) => <SelectItem key={key} value={key}>{t(meta.label)}</SelectItem>)}</SelectContent></Select>
          <Button
            variant="outline"
            size="sm"
            className="relative h-8 shrink-0 px-2.5 text-xs"
            onClick={handleOpenFilters}
            aria-label={t("Apri filtri anomalie")}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 sm:mr-1.5" />
            <span>{t("Filtri")}</span>
            {activeFilterCount > 0 && (
              <span className="ml-1.5 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                {activeFilterCount}
              </span>
            )}
          </Button>
      </BarraElenco>
      {view === "analytics" && <div className="space-y-5">
      <div><h2 className="text-base font-semibold">{t("Impatto economico")}</h2><p className="mt-1 mb-3 text-xs text-muted-foreground">{t("Importo complessivo: {importo} · comprende stime e costi finali netti. I tre valori sotto distinguono solo i costi confermati e non vanno sommati.", { importo: formatCurrency(stats.totalLoss) })}</p><FasciaNumeri>
        <Dato nome={t("Costi finali confermati")} valore={formatCurrency(filtered.reduce((sum, e) => sum + (anomalyNotes(e).finalCost ?? 0), 0))} nota={t("Solo casi con costo finale registrato")} spiega={t("Solo casi con costo finale registrato")} icona={TrendingDown} tono="fare" />
        <Dato nome={t("Importi recuperati")} valore={formatCurrency(filtered.reduce((sum, e) => sum + anomalyNotes(e).recovered, 0))} nota={t("Recuperi già sottratti ai costi finali")} spiega={t("Recuperi già sottratti ai costi finali")} icona={CheckCircle2} />
        <Dato nome={t("Perdita finale netta")} valore={formatCurrency(filtered.reduce((sum, e) => { const n = anomalyNotes(e); return sum + (n.finalCost == null ? 0 : n.finalCost - n.recovered); }, 0))} nota={t("Costo finale meno recuperi; stime escluse")} spiega={t("Costo finale meno recuperi; stime escluse")} icona={Target} tono="urgente" />
      </FasciaNumeri></div>
      <div className="flex flex-wrap items-center gap-2 border-y py-3" aria-label={t("Priorità e azioni anomalie")}>
        <span className="mr-1 text-xs font-semibold text-muted-foreground">{t("Vai ai casi")}</span>
        <Button size="sm" variant="outline" onClick={() => { applyQuickFilter({severity:"high"}); setView("register"); }}>{t("{n} critiche", { n: stats.critical.length })}</Button>
        <Button size="sm" variant="outline" onClick={() => { applyQuickFilter({responsibility:"supplier"}); setView("register"); }}>{t("{n} fornitori da verificare", { n: String(supplierCount ?? "") })}</Button>
        <Button size="sm" variant="outline" onClick={() => { applyQuickFilter({responsibility:"unassigned"}); setView("register"); }}>{t("{n} da assegnare", { n: String(unassignedCount ?? "") })}</Button>
        <Button size="sm" variant="ghost" onClick={() => applyQuickFilter({dateFrom:startOfMonth(new Date()),dateTo:new Date()})}>{t("Questo mese · {importo}", { importo: formatCurrency(stats.thisMonth) })}</Button>
        {highestLoss && <Button size="sm" variant="ghost" onClick={() => setSelectedId(highestLoss.id)}>{t("Caso più costoso · {importo}", { importo: formatCurrency(getErrorAmount(highestLoss.amount)) })}</Button>}
      </div>
      <section aria-label={t("Stato gestione anomalie")} className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        {(Object.entries(REVIEW_STATUS_META) as [ReviewStatus, typeof REVIEW_STATUS_META[ReviewStatus]][]).map(([status, meta]) => <button key={status} className="rounded-md px-2 py-1 hover:bg-muted" onClick={() => {setStatusFilter(status);setPage(1);setView("register");}}>{t(meta.label)} <strong className="ml-1 tabular-nums">{stats.statusTotals[status]}</strong></button>)}
      </section>
      <details className="rounded-lg border px-4 py-2 text-sm"><summary className="cursor-pointer font-medium">{t("Lettura dei dati e suggerimenti")}</summary><p className="mt-2 text-muted-foreground">{aiExecutiveInsight}</p></details>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Cause precise ricorrenti")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {detailedCauseChart.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("Nessuna causa precisa registrata")}</p>
            ) : (
              detailedCauseChart.map((item) => {
                const percentage = stats.totalLoss > 0 ? Math.round((item.amount / stats.totalLoss) * 100) : 0;
                return (
                  <div key={item.cause} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-slate-800">{item.cause}</span>
                      <span className="text-muted-foreground">{formatCurrency(item.amount)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-orange-500"
                        style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">{t("{n} casi · {percento}% degli importi filtrati", { n: String(item.count ?? ""), percento: String(percentage ?? "") })}</p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Importi per causa")}</CardTitle>
          </CardHeader>
          <CardContent>
            {categoryChart.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("Nessun dato")}</p>
            ) : (
              <ResponsiveContainer width="100%" height={210}>
                <BarChart data={categoryChart} layout="vertical" margin={{ left: 32 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" tickFormatter={formatCurrencyCompact} />
                  <YAxis type="category" dataKey="category" width={126} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Bar dataKey="amount" name="Importo" radius={[0, 4, 4, 0]}>
                    {categoryChart.map((entry) => (
                      <Cell key={entry.key} fill={CATEGORY_META[entry.key].color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Aree da verificare")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {responsibilityChart.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("Nessuna responsabilità rilevata")}</p>
            ) : (
              responsibilityChart.map((item) => {
                const percentage = stats.totalLoss > 0 ? Math.round((item.amount / stats.totalLoss) * 100) : 0;
                return (
                  <div key={item.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium">{t(item.label)}</span>
                      <span className="text-muted-foreground">{formatCurrency(item.amount)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-orange-500"
                        style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">{t("{n} casi · {percento}% degli importi filtrati", { n: String(item.count ?? ""), percento: String(percentage ?? "") })}</p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Andamento mensile degli importi")}</CardTitle>
          {isFetching && !isLoading && (
            <p className="text-xs text-muted-foreground">{t("Aggiornamento dati in corso...")}</p>
          )}
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={monthlyChart}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" />
              <YAxis tickFormatter={formatCurrencyCompact} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Legend />
              <Bar dataKey="fornitura" name="Fornitura/merce" stackId="a" fill="hsl(20, 84%, 52%)" />
              <Bar dataKey="esecuzione" name="Esecuzione" stackId="a" fill="hsl(260, 75%, 58%)" />
              <Bar dataKey="logistica" name="Logistica" stackId="a" fill="hsl(205, 80%, 50%)" />
              <Bar dataKey="altro" name="Altro" stackId="a" fill="hsl(var(--muted-foreground))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <details className="rounded-xl border p-4"><summary className="cursor-pointer font-semibold text-sm">{t("Soggetti collegati e piano di verifica")}</summary><div className="mt-4 space-y-4">      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">{t("Soggetti da verificare")}</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Il sistema incrocia anomalie, causa, commessa, venditori, operai, subappaltatori e fornitori collegati. Chi registra l'anomalia resta tracciato, ma non viene contato come causa.")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {attributionFilter !== "all" && (
                <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setAttributionFilter("all")}>
                  <RotateCcw className="mr-1 h-3 w-3" />
                  {t("Tutti")}
                </Button>
              )}
              {isFetchingActors && <span className="text-xs text-muted-foreground">{t("Aggiornamento attribuzioni...")}</span>}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredAttributionStats.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
              <p className="text-sm font-medium text-slate-700">{t("Nessun collegamento persona/fornitore trovato")}</p>
              <p className="mt-1 text-xs text-slate-500">
                {t("Assegna venditori, operai, subappaltatori o fornitori alle commesse per attivare l'analisi automatica.")}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-5">
                {attributionRoleStats.map((role) => {
                  const meta = ATTRIBUTION_META[role.kind];
                  const Icon = meta.icon;
                  return (
                    <div key={role.kind} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <div className="flex items-center gap-2">
                        <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg border", meta.color)}>
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-800">{t(meta.label)}</p>
                          <p className="text-[11px] text-muted-foreground">{t("{n} soggetti", { n: String(role.actors ?? "") })}</p>
                        </div>
                      </div>
                      <div className="mt-2 flex items-end justify-between gap-2">
                        <p className="text-sm font-bold text-slate-950">{formatCurrency(role.amount)}</p>
                        <p className={cn("text-xs font-semibold", role.high > 0 ? "text-red-600" : "text-slate-500")}>{t("{n} casi", { n: String(role.count ?? "") })}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-4">
                {filteredAttributionStats.slice(0, 8).map((item) => {
                  const meta = ATTRIBUTION_META[item.actor.kind];
                  const Icon = meta.icon;
                  const actorKey = getActorKey(item.actor);
                  const active = attributionFilter === actorKey;
                  return (
                    <button
                      key={actorKey}
                      type="button"
                      onClick={() => setAttributionFilter(active ? "all" : actorKey)}
                      className={cn(
                        "rounded-2xl border p-4 text-left transition-all hover:border-orange-200",
                        active ? "border-orange-200 bg-orange-50/70" : "border-slate-200 bg-card",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border", meta.color)}>
                            <Icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-950">{item.actor.name}</p>
                            <p className="text-xs text-muted-foreground">{t(meta.label)}</p>
                          </div>
                        </div>
                        <Badge variant="outline" className={cn("shrink-0 border", meta.color)}>
                          {item.avgConfidence}%
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div>
                          <p className="text-lg font-bold text-slate-950">{formatCurrency(item.amount)}</p>
                          <p className="text-[11px] text-muted-foreground">{t("impatto attribuito")}</p>
                        </div>
                        <div>
                          <p className={cn("text-lg font-bold", item.high > 0 ? "text-red-600" : "text-slate-950")}>{item.count}</p>
                          <p className="text-[11px] text-muted-foreground">{t("casi · {n} critici", { n: String(item.high ?? "") })}</p>
                        </div>
                      </div>
                      <div className="mt-3 rounded-xl bg-white/75 p-2 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">{t("Causa top:")}</span> {item.topCause} ({item.topCauseCount})
                      </div>
                      <p className="mt-2 line-clamp-2 text-[11px] text-muted-foreground">
                        {getAttributionAction(item)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {(topAttribution || controlPlan.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
          {topAttribution && (
            <Card className="border-orange-200 bg-orange-50/65 shadow-sm">
              <CardContent className="grid gap-3 p-4 md:grid-cols-[auto_1fr] md:items-start">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-orange-600">
                  <Target className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-orange-950">{t("Pattern principale rilevato")}</p>
                  <p className="mt-1 text-sm text-orange-800">
                    {t(ATTRIBUTION_META[topAttribution.actor.kind].label)} <strong>{topAttribution.actor.name}</strong> {t("concentra")} {formatCurrency(topAttribution.amount)} {t("su")} {topAttribution.count} {t("anomalie.")} {topAttribution.firstReason}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 border-orange-200 bg-white/80 text-orange-700 hover:bg-white"
                    onClick={() => setAttributionFilter(getActorKey(topAttribution.actor))}
                  >
                    {t("Analizza pattern")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {controlPlan.length > 0 && (
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t("Piano di autocontrollo")}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {t("Suggerimenti da verificare, non responsabilità accertate. Lo stesso caso può coinvolgere più soggetti: non sommare gli importi tra persone.")}
                </p>
              </CardHeader>
              <CardContent className="space-y-2">
                {controlPlan.map((item, index) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setAttributionFilter(item.key)}
                    className="flex w-full gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition-all hover:-translate-y-0.5 hover:border-orange-200 hover:bg-orange-50/40 hover:shadow-sm"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-xs font-bold text-orange-600">
                      {index + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900">{item.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{t("{importo} · {n} casi", { importo: formatCurrency(item.impact), n: String(item.cases ?? "") })}</span>
                      <span className="mt-1 block text-xs text-slate-600">{item.action}</span>
                    </span>
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

</div></details>
      </div>}
      {view === "register" &&
      <Card>
        {/* Testata della tabella bassa (25/11/2026): era p-6, 76px prima delle righe. */}
        <CardHeader className="px-3 py-2">
          <div className="flex min-h-7 items-center justify-between">
            <div className="flex min-w-0 items-baseline gap-2">
              <CardTitle className="text-base">{t("Registro anomalie")}</CardTitle>
              <p className="truncate text-xs text-muted-foreground max-sm:hidden">{t("{n} anomalie · Importi riferiti ai filtri attivi", { n: filtered.length })}</p>
            </div>
            {activeFilterCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground"
                onClick={handleResetFilters}
              >
                <RotateCcw className="mr-1 h-3 w-3" />
                {t("Rimuovi filtri")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-3 pb-3 max-md:p-0">
          {telefono ? (
            visibleRows.length === 0 ? <p className="px-3 py-8 text-center text-sm text-muted-foreground">{isLoading ? t("Caricamento anomalie…") : t("Nessuna anomalia per questi filtri.")}</p> : (
            <ElencoTelefono etichetta={t("Registro anomalie operative")}>
              {visibleRows.map((e) => {
                const inRitardo = !anomalyClosed(e.reviewStatus) && !!e.corrective_due_date && e.corrective_due_date < format(new Date(), "yyyy-MM-dd");
                return (
                  <RigaElenco key={e.id} onApri={() => setSelectedId(e.id)}
                    titolo={e.operationalDetail || t(CATEGORY_META[e.normalizedCategory].label)}
                    nota={note(e.orders?.order_code, formatErrorDate(e.error_date), t(SEVERITY_META[e.severity].label))}
                    altraNota={<>{e.confirmed_responsibility_name || t("Da assegnare")} · {t("Scadenza intervento")} <span className={inRitardo ? "font-medium text-destructive" : undefined}>{e.corrective_due_date ? formatErrorDate(e.corrective_due_date) : t("Da definire")}</span></>}
                    valore={formatCurrency(getErrorAmount(e.amount))}
                    stato={<><StatoRiga tono={TONO_REVISIONE[e.reviewStatus]}>{t(REVIEW_STATUS_META[e.reviewStatus].label)}</StatoRiga> · {anomalyNotes(e).finalCost == null ? t("stima") : t("finale netto")}</>} />
                );
              })}
            </ElencoTelefono>)
          ) : (
          <div className="max-h-[65vh] overflow-auto rounded-lg border">
            <Table aria-label={t("Registro anomalie operative")} className="min-w-[1050px] text-xs [&_th]:whitespace-nowrap [&_th]:px-3 [&_td]:px-3 [&_td]:py-2">
              <TableHeader className="sticky top-0 z-10 bg-background shadow-sm"><TableRow>
                {inOrdineAnomalie({
                  data: <SortableTableHead active={sort.key === "date"} direction={sort.direction} onClick={() => handleSort("date")}>{t("Data")}</SortableTableHead>,
                  commessa: <SortableTableHead active={sort.key === "order"} direction={sort.direction} onClick={() => handleSort("order")}>{t("Commessa")}</SortableTableHead>,
                  problema: <TableHead>{t("Problema")}</TableHead>,
                  responsabile: <TableHead>{t("Responsabile effettivo")}</TableHead>,
                  priorita: <SortableTableHead active={sort.key === "severity"} direction={sort.direction} onClick={() => handleSort("severity")}>{t("Priorità")}</SortableTableHead>,
                  scadenza: <TableHead>{t("Scadenza intervento")}</TableHead>,
                  impatto: <TableHead className="text-right">{t("Impatto economico")}</TableHead>,
                  stato: <TableHead>{t("Stato")}</TableHead>,
                  azioni: <TableHead>{t("Azioni")}</TableHead>,
                })}
              </TableRow></TableHeader>
              <TableBody>{isLoading ? <TableRow><TableCell colSpan={colonneAnomalie.colonne.length}>{t("Caricamento anomalie…")}</TableCell></TableRow> : filtered.length === 0 ? <TableRow><TableCell colSpan={colonneAnomalie.colonne.length} className="py-10 text-center">{t("Nessuna anomalia per questi filtri.")}</TableCell></TableRow> : visibleRows.map(e => <TableRow key={e.id}>
                {inOrdineAnomalie({
                  data: <TableCell className="whitespace-nowrap">{formatErrorDate(e.error_date)}</TableCell>,
                  commessa: <TableCell><Link className="whitespace-nowrap font-medium text-primary hover:underline" to={`/azienda/ordini/${e.order_id}`}>{e.orders?.order_code || t("Apri commessa")}</Link></TableCell>,
                  problema: <TableCell className="max-w-[280px]"><button className="line-clamp-1 text-left font-medium hover:underline" onClick={() => setSelectedId(e.id)}>{e.operationalDetail || t(CATEGORY_META[e.normalizedCategory].label)}</button></TableCell>,
                  responsabile: <TableCell>{e.confirmed_responsibility_name || <span className="text-muted-foreground">{t("Da assegnare")}</span>}</TableCell>,
                  priorita: <TableCell><Badge variant="outline" className={SEVERITY_META[e.severity].color}>{t(SEVERITY_META[e.severity].label)}</Badge></TableCell>,
                  scadenza: <TableCell className={cn("whitespace-nowrap", !anomalyClosed(e.reviewStatus) && e.corrective_due_date && e.corrective_due_date < format(new Date(), "yyyy-MM-dd") && "font-medium text-destructive")}>{e.corrective_due_date ? formatErrorDate(e.corrective_due_date) : t("Da definire")}</TableCell>,
                  impatto: <TableCell className="text-right tabular-nums"><span className="font-semibold">{formatCurrency(getErrorAmount(e.amount))}</span><span className="ml-2 text-xs text-muted-foreground">{anomalyNotes(e).finalCost == null ? t("stima") : t("finale netto")}</span></TableCell>,
                  stato: <TableCell><Badge variant="outline" className={REVIEW_STATUS_META[e.reviewStatus].color}>{t(REVIEW_STATUS_META[e.reviewStatus].label)}</Badge></TableCell>,
                  azioni: <TableCell><Button variant="outline" size="sm" className="h-8 whitespace-nowrap" onClick={() => setSelectedId(e.id)}>{t("Apri dettaglio")}</Button></TableCell>,
                })}
              </TableRow>)}</TableBody>
            </Table>
          </div>
          )}
          {pageCount > 1 && <div className="mt-4 flex items-center justify-between gap-3 text-sm"><span>{t("Pagina {n} di {totale}", { n: currentPage, totale: pageCount })}</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>{t("Precedente")}</Button><Button variant="outline" size="sm" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>{t("Successiva")}</Button></div></div>}
        </CardContent>
      </Card>}

      {companyId && (creating || selectedError) && <AnomalyDetailDialog key={`${companyId}:${creating ? "new" : selectedError?.id}`} companyId={companyId} record={creating ? null : selectedError ?? null} actors={selectedActors} canEdit={canEdit} onClose={() => { setCreating(false); setSelectedId(null); }} />}
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="right" className="flex w-[340px] flex-col sm:w-[380px]">
          <SheetHeader>
            <SheetTitle className="text-base">{t("Filtri avanzati anomalie")}</SheetTitle>
          </SheetHeader>

          <div className="mt-4 flex-1 space-y-1 overflow-y-auto">
            <FilterSection title={t("Sorgente")} defaultOpen>
              <FilterSelect
                value={localFilters.type}
                onValueChange={(v) => setLocalFilters((p) => ({ ...p, type: v }))}
                placeholder={t("Tutte")}
              >
                <SelectItem value="all">{t("Tutte")}</SelectItem>
                {Object.entries(TYPE_META).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {t(v.label)}
                  </SelectItem>
                ))}
              </FilterSelect>
            </FilterSection>

            <FilterSection title={t("Causa")} defaultOpen>
              <FilterSelect
                value={localFilters.category}
                onValueChange={(v) => setLocalFilters((p) => ({ ...p, category: v }))}
                placeholder={t("Tutte")}
              >
                <SelectItem value="all">{t("Tutte")}</SelectItem>
                {Object.entries(CATEGORY_META).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {t(v.label)}
                  </SelectItem>
                ))}
              </FilterSelect>
            </FilterSection>

            <FilterSection title={t("Responsabilità probabile")}>
              <FilterSelect
                value={localFilters.responsibility}
                onValueChange={(v) => setLocalFilters((p) => ({ ...p, responsibility: v }))}
                placeholder={t("Tutte")}
              >
                <SelectItem value="all">{t("Tutte")}</SelectItem>
                {Object.entries(RESPONSIBILITY_META).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {t(v.label)}
                  </SelectItem>
                ))}
              </FilterSelect>
            </FilterSection>

            <FilterSection title={t("Priorità")}>
              <FilterSelect
                value={localFilters.severity}
                onValueChange={(v) => setLocalFilters((p) => ({ ...p, severity: v }))}
                placeholder={t("Tutte")}
              >
                <SelectItem value="all">{t("Tutte")}</SelectItem>
                {Object.entries(SEVERITY_META).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {t(v.label)}
                  </SelectItem>
                ))}
              </FilterSelect>
            </FilterSection>

            <FilterSection title={t("Periodo")}>
              <div className="space-y-2">
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">{t("Dal")}</p>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn("h-8 w-full justify-start text-xs", localFilters.dateFrom && "text-foreground")}
                      >
                        <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                        {localFilters.dateFrom ? format(localFilters.dateFrom, "dd/MM/yyyy") : t("Scegli data")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={localFilters.dateFrom}
                        onSelect={(d) => setLocalFilters((p) => ({ ...p, dateFrom: d }))}
                        className="pointer-events-auto p-3"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">{t("Al")}</p>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn("h-8 w-full justify-start text-xs", localFilters.dateTo && "text-foreground")}
                      >
                        <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                        {localFilters.dateTo ? format(localFilters.dateTo, "dd/MM/yyyy") : t("Scegli data")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={localFilters.dateTo}
                        onSelect={(d) => setLocalFilters((p) => ({ ...p, dateTo: d }))}
                        className="pointer-events-auto p-3"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </FilterSection>
          </div>

          <div className="shrink-0 space-y-2 border-t pt-4">
            <Button className="w-full" onClick={handleApplyFilters}>
              {t("Applica filtri")}
            </Button>
            <Button variant="outline" className="w-full text-sm" onClick={handleResetFilters}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              {t("Ripristina")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
