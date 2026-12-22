import { stimaPersonale } from "@/lib/costsUtils";
import { useRicorrenzeCosti } from "@/hooks/useRicorrenzeCosti";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { METODI_PAGAMENTO_COSTO } from "@/lib/costi/metodiPagamento";
import { registerExpensePayment } from "@/lib/orders/expensePayments";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { format, addMonths, endOfMonth, startOfMonth } from "date-fns";
import {
  AlertTriangle, ArrowRight, CalendarIcon, CheckCircle2, ChevronLeft, ChevronRight, Download, FilterX, Landmark, Link2, ListChecks, MoreHorizontal, Plus, Repeat, Search, Settings2, Upload, Users, WalletCards,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer,
  Tooltip as RechartsTooltip, XAxis, YAxis,
} from "recharts";
import { useAuth } from "@/contexts/AuthContext";
import { resolveCostOrigin } from "@/lib/forecastTypes";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { CSVImportDialog, type ImportField } from "@/components/shared/CSVImportDialog";
import { CostiBankReconcileDialog } from "@/components/costi/CostiBankReconcileDialog";
import { RicorrentiDialog } from "@/components/costi/RicorrentiDialog";
import { NavyStatCard } from "@/components/costi/KpiCard";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatCurrency } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { puoModificareCosti } from "@/lib/permessi/modificaSegueVisibilita";
import { AvvisoSolaLettura } from "@/components/common/AvvisoSolaLettura";
import { BottoneFiltri, KpiMobili, PannelloFiltri, PilloleFiltro } from "@/components/mobile/FiltriMobile";

import { useCompanyCostsData, type PeriodFilter, type StatusFilter, type StatusTabFilter, type UnifiedCost } from "@/hooks/useCompanyCostsData";
import { condizioniCosto, useCompanyCostsMutations, type CostFormData, defaultFormData } from "@/hooks/useCompanyCostsMutations";
import { ResiduoTesoreria } from "@/components/costi/ResiduoTesoreria";
import { CostsStatsCards } from "./CostsStatsCards";
import { CostsTable } from "./CostsTable";
import { CostFormDialog } from "./CostFormDialog";
import { CostsDialogs } from "./CostsDialogs";
import { CostBudgetManager } from "./CostBudgetManager";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const COST_IMPORT_FIELDS: ImportField[] = [
  { key: "name", label: "Nome", required: true },
  { key: "cost_type", label: "Tipo", required: false },
  { key: "amount", label: "Importo", required: true, type: "number" },
  { key: "category", label: "Categoria", required: false },
  { key: "recurrence", label: "Ricorrenza", required: false },
  { key: "due_date", label: "Data Scadenza", required: true, type: "date" },
  { key: "notes", label: "Note", required: false },
];

type CostIntegrationSummary = {
  total: number;
  manual: number;
  linked: number;
  scheduled: number;
  paid: number;
  totalAmount: number;
  manualAmount: number;
  linkedAmount: number;
  /** Euro pianificati (con scadenza) ed euro sostenuti: le percentuali della
   *  Regia si calcolano su QUESTI, non sul conteggio righe — 100 stipendi da
   *  2.500 € e 1 fattura da 250.000 € non pesano uguale. */
  scheduledAmount: number;
  paidAmount: number;
  amountWithoutEstimates: number;
};

type CostWithRelations = UnifiedCost & {
  supplier?: { name?: string | null } | null;
  recurrence_end_date?: string | null;
  recurrence_auto?: boolean | null;
};

function getDuplicatedDueDate(dueDate?: string | null) {
  if (!dueDate || dueDate === "9999-12-31") return format(new Date(), "yyyy-MM-dd");
  const parsed = new Date(dueDate);
  if (Number.isNaN(parsed.getTime())) return format(new Date(), "yyyy-MM-dd");
  return format(addMonths(parsed, 1), "yyyy-MM-dd");
}

export function CostIntegrationPanel({
  summary,
  missingCategory,
  missingSupplier,
  unscheduled,
  onShowOrderCosts,
  onShowUnscheduled,
  onShowMissingCategories,
  onShowMissingSuppliers,
}: {
  summary: CostIntegrationSummary;
  missingCategory: number;
  missingSupplier: number;
  unscheduled: number;
  onShowOrderCosts: () => void;
  onShowUnscheduled: () => void;
  onShowMissingCategories: () => void;
  onShowMissingSuppliers: () => void;
}) {
  const t = useT();
  const qualityIssues = missingCategory + missingSupplier + unscheduled;
  // «Fornitori» porta a Impostazioni → Fornitori, che chiede un altro permesso di «Costi» (16 persone vedono i costi,
  // 6 i fornitori): il collegamento si mostra solo a chi ci può entrare. «Categorie» no, usa lo stesso permesso dei costi.
  const permissions = usePermissions();
  const puoVedereFornitori = Boolean(permissions.isAdmin || permissions.canViewSettingsSuppliers);
  // In EURO, non in righe: prima 100 stipendi contavano quanto 100 fatture.
  const paidPct = summary.amountWithoutEstimates > 0 ? Math.round((summary.paidAmount / summary.amountWithoutEstimates) * 100) : null;

  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">{t("I costi, in ordine")}</h3>
            <Badge variant={qualityIssues > 0 ? "outline" : "secondary"} className={qualityIssues > 0 ? "border-orange-300 text-orange-700" : ""}>
              {qualityIssues > 0 ? t("{qualityIssues} da sistemare", { qualityIssues: String(qualityIssues ?? "") }) : t("Tutto in ordine")}
            </Badge>
          </div>
        </div>

      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-muted/50/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("Da dove arrivano")}</span>
            <Landmark className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-2 text-lg font-semibold">{t("{manual} costi registrati", { manual: summary.manual + summary.linked })}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t("{manual} inseriti a mano · {linked} arrivati da ordini, personale e provvigioni", { manual: String(summary.manual ?? ""), linked: String(summary.linked ?? "") })}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{t("{totalAmount} in tutto lo storico, stipendi prossimi 12 mesi inclusi", { totalAmount: formatCurrency(summary.totalAmount) })}</p>
          <Button variant="link" size="sm" className="mt-1 h-auto px-0 text-xs" onClick={onShowOrderCosts}>
            {t("Vedi costi collegati")} <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="rounded-xl border border-border bg-muted/50/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("Da sistemare")}</span>
            <ListChecks className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-2 text-lg font-semibold">{qualityIssues > 0 ? t("{qualityIssues} costi incompleti", { qualityIssues: String(qualityIssues ?? "") }) : t("Niente da sistemare")}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t("{missingCategory} senza categoria · {missingSupplier} senza fornitore · {unscheduled} senza scadenza", { missingCategory: String(missingCategory ?? ""), missingSupplier: String(missingSupplier ?? ""), unscheduled: String(unscheduled ?? "") })}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {missingCategory > 0 && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onShowMissingCategories}>{t("Categorie")}</Button>}
            {missingSupplier > 0 && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onShowMissingSuppliers}>{t("Fornitori")}</Button>}
            {unscheduled > 0 && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onShowUnscheduled}>{t("Scadenze")}</Button>}
            {qualityIssues === 0 && <span className="text-xs text-emerald-700 dark:text-emerald-400">{t("Tutti i costi hanno categoria, fornitore e scadenza.")}</span>}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-muted/50/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("Già pagato")}</span>
            <WalletCards className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-2 text-lg font-semibold">{paidPct == null ? "—" : t("{paidPct}% escluse le stime del personale", { paidPct: String(paidPct) })}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
              <Link to="/azienda/impostazioni/categorie-costi">
                <Settings2 className="h-3.5 w-3.5" /> {t("Categorie")}
              </Link>
            </Button>
            {puoVedereFornitori && (
              <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                <Link to="/azienda/impostazioni/fornitori">
                  <Users className="h-3.5 w-3.5" /> {t("Fornitori")}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Preset di filtro applicabili via URL (?preset=...) quando si arriva alla
// tab Spese da un drill-down della tab Pianificazione.
type SpesePreset =
  | "order"
  | "unscheduled"
  | "missing-categories"
  | "missing-suppliers"
  | "sostenuti"
  | "previsti"
  | "in_ritardo"
  | "in_scadenza"
  | "senza_scadenza"
  // dal riquadro «RiBa ai fornitori» della Tesoreria: solo i debiti a RiBa
  | "riba";

const STATUS_TAB_PRESETS: StatusTabFilter[] = ["sostenuti", "previsti", "in_ritardo", "in_scadenza", "senza_scadenza"];

export default function CompanyCostsManager({
  view = "spese",
  typeLock = "fixed",
}: {
  /**
   * "spese"          → gestione operativa (filtri, tabella, pagamenti, import)
   * "pianificazione" → regia integrazioni, statistiche, budget
   */
  view?: "spese" | "pianificazione";
  /**
   * La vista spese vive in DUE tab gemelle: "fixed" (la struttura: affitti,
   * leasing, utenze, ricorrenti) e "variable" (i cantieri: materiali,
   * subappalti, provvigioni). Ogni tab ha la sua testata KPI e la sua lista.
   */
  typeLock?: "fixed" | "variable";
}) {
  const t = useT();
  const [proiezionePrima, proiezioneDopo = ""] = t("La proiezione di cassa (30/60/90 giorni e 13 settimane) vive nel {link}.").split("{link}");
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  // La modifica segue la visibilità, come le altre aree operative (migration
  // 20280921220000, 21/09/2026): chi ha «Costi» in vista e non è in sola
  // lettura può anche scrivere, non solo l'amministratore.
  const permissions = usePermissions();
  const soloLettura = !puoModificareCosti(permissions);

  // Preset letto UNA volta al mount (inizializza i filtri sotto), poi ripulito
  // dalla URL per non ri-applicarlo alla prossima visita della tab.
  const [preset] = useState<SpesePreset | null>(() =>
    view === "spese" ? (searchParams.get("preset") as SpesePreset | null) : null,
  );

  /** Naviga alla tab Spese applicando un preset di filtro. */
  const goToSpese = (p: SpesePreset, target?: "spese-fisse" | "spese-variabili") => {
    // Senza target esplicito: i preset "strutturali" (moduli, fornitori,
    // categorie) vivono tra le variabili; per quelli di stato si atterra
    // dove ci sono piu' voci che combaciano.
    let tab = target;
    if (!tab) {
      if (["order", "unscheduled", "missing-suppliers", "missing-categories"].includes(p)) {
        tab = "spese-variabili";
      } else {
        const lists = data.statusTabLists as Record<string, { cost_type?: string }[]>;
        const key = p === "sostenuti" ? "sostenuti" : p === "previsti" ? "previsti" : p === "in_ritardo" ? "inRitardo" : p === "in_scadenza" ? "inScadenza" : "senzaScadenza";
        const list = lists[key] ?? [];
        const fissi = list.filter((c) => c.cost_type === "fixed").length;
        tab = fissi >= list.length - fissi ? "spese-fisse" : "spese-variabili";
      }
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", tab!);
        next.set("preset", p);
        return next;
      },
      { replace: false },
    );
  };

  // Dialog states
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCost, setEditingCost] = useState<UnifiedCost | null>(null);
  const [formData, setFormData] = useState<CostFormData>(defaultFormData);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [payDialogOpen, setPayDialogOpen] = useState(false);
  const [payingCostId, setPayingCostId] = useState<string | null>(null);
  const [bankReconcileOpen, setBankReconcileOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [paymentMethod, setPaymentMethod] = useState<string>("bonifico");
  const [importOpen, setImportOpen] = useState(false);
  // Mobile: i filtri stanno in un pannello dal basso.
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const [taskCostId, setTaskCostId] = useState<string | null>(null);

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteGroupName, setDeleteGroupName] = useState<string | null>(null);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  // 🛠️ 2026-05-10: previene double-submit del bottone "Genera ora" (#7 audit fix).
  const [ricorrentiOpen, setRicorrentiOpen] = useState(false);
  // Mese selezionato con le frecce o dal grafico: filtra tramite il canale
  // "custom" gia' esistente (query-side), cosi' fascia, chip e tabella
  // restano coerenti da soli.
  const [selectedMonth, setSelectedMonth] = useState<Date | null>(null);

  // Filters (inizializzati dall'eventuale preset in URL)
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [supplierFilter, setSupplierFilter] = useState<string>(preset === "missing-suppliers" ? "none" : "all");
  const [categoryFilter, setCategoryFilter] = useState<string>(preset === "missing-categories" ? "none" : "all");
  // «Fammi vedere solo le RiBa»: prima non si poteva chiedere.
  const [methodFilter, setMethodFilter] = useState<string>(preset === "riba" ? "riba" : "all");
  const [originFilter, setOriginFilter] = useState<"all" | "manual" | "order">(
    preset === "order" ? "order" : preset === "missing-categories" || preset === "missing-suppliers" ? "manual" : "all",
  );
  const [customDateRange, setCustomDateRange] = useState<{ start: Date; end: Date } | null>(null);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [statusTabFilter, setStatusTabFilter] = useState<StatusTabFilter>(
    preset === "unscheduled"
      ? "senza_scadenza"
      : preset && STATUS_TAB_PRESETS.includes(preset as StatusTabFilter)
        ? (preset as StatusTabFilter)
        : "all",
  );

  // Ripulisci il preset dalla URL dopo averlo applicato (evita ri-applicazioni
  // al prossimo mount della tab).
  useEffect(() => {
    if (view !== "spese" || !searchParams.get("preset")) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        // Conserva la scheda risolta prima di consumare il preset dei link storici.
        if (next.get("tab") === "spese") next.set("tab", typeLock === "fixed" ? "spese-fisse" : "spese-variabili");
        next.delete("preset");
        return next;
      },
      { replace: true },
    );
  }, [view, searchParams, setSearchParams, typeLock]);

  // Data hook
  const data = useCompanyCostsData(companyId, {
    periodFilter, statusFilter, searchQuery, supplierFilter, categoryFilter, originFilter, customDateRange, statusTabFilter,
    methodFilter,
  }, selectedYear);

  const hasActiveFilters = periodFilter !== "all" ||
    statusFilter !== "all" ||
    searchQuery.trim().length > 0 ||
    supplierFilter !== "all" ||
    categoryFilter !== "all" ||
    methodFilter !== "all" ||
    originFilter !== "all" ||
    statusTabFilter !== "all" ||
    !!customDateRange;

  const vaiAlMese = (mese: Date) => {
    const inizio = startOfMonth(mese);
    setSelectedMonth(inizio);
    setPeriodFilter("custom");
    setCustomDateRange({ start: inizio, end: endOfMonth(inizio) });
  };
  const stepMese = (delta: number) => {
    vaiAlMese(addMonths(selectedMonth ?? startOfMonth(new Date()), selectedMonth ? delta : delta > 0 ? 0 : delta));
  };

  const resetFilters = () => {
    setSelectedMonth(null);
    setPeriodFilter("all");
    setStatusFilter("all");
    setSearchQuery("");
    setSupplierFilter("all");
    setCategoryFilter("all");
    setMethodFilter("all");
    setOriginFilter("all");
    setCustomDateRange(null);
    setStatusTabFilter("all");
  };

  const operationalControl = useMemo(() => {
    const allCosts = (data.allCostsUnfiltered || []) as CostWithRelations[];
    const manualCosts = allCosts.filter((cost) => !cost.isFromOrder);
    const missingCategory = manualCosts.filter((cost) => !cost.category).length;
    const missingSupplier = manualCosts.filter((cost) => cost.cost_type === "variable" && !cost.supplier_id && !cost.supplierName).length;
    const linkedToOrders = allCosts.filter((cost) => cost.order_id || cost.order).length;
    const unscheduled = allCosts.filter((cost) => !cost.is_paid && (!cost.due_date || cost.due_date === "9999-12-31")).length;

    return {
      missingCategory,
      missingSupplier,
      linkedToOrders,
      unscheduled,
      overdueCount: data.stats.overdueCount,
      overdueAmount: data.stats.totalOverdue,
    };
  }, [data.allCostsUnfiltered, data.stats.overdueCount, data.stats.totalOverdue]);

  const integrationSummary = useMemo<CostIntegrationSummary>(() => {
    const allCosts = (data.allCostsUnfiltered || []).filter(c => !c.annullato_il);
    const manualCosts = allCosts.filter((cost: UnifiedCost) => !cost.isFromOrder);
    const orderCosts = allCosts.filter((cost: UnifiedCost) => cost.isFromOrder);
    const sum = (items: UnifiedCost[]) => items.reduce((total, cost) => total + Number(cost.amount || 0), 0);

    const scheduledCosts = allCosts.filter((cost: UnifiedCost) => cost.due_date && cost.due_date !== "9999-12-31");
    const documentati = allCosts.filter(c => !stimaPersonale(c));
    const paidCosts = documentati.filter((cost: UnifiedCost) => cost.is_paid);
    return {
      total: allCosts.length,
      manual: manualCosts.length,
      linked: orderCosts.length,
      scheduled: scheduledCosts.length,
      paid: paidCosts.length,
      totalAmount: sum(allCosts),
      manualAmount: sum(manualCosts),
      linkedAmount: sum(orderCosts),
      scheduledAmount: sum(scheduledCosts),
      paidAmount: sum(paidCosts),
      amountWithoutEstimates: sum(documentati),
    };
  }, [data.allCostsUnfiltered]);

  const showOverdueCosts = () => {
    setPeriodFilter("all");
    setSearchQuery("");
    setCustomDateRange(null);
    setOriginFilter("all");
    setStatusFilter("all");
    setSupplierFilter("all");
    setCategoryFilter("all");
    setStatusTabFilter("in_ritardo");
  };




  // Mutations hook
  const mutations = useCompanyCostsMutations({
    companyId,
    editingCostId: editingCost?.id || null,
    formRecurrence: formData.recurrence,
    onSaveSuccess: () => {
      setDialogOpen(false);
      setEditingCost(null);
      setFormData(defaultFormData);
    },
    onPaySuccess: () => {
      setPayDialogOpen(false);
      setPayingCostId(null);
      setPaymentDate(format(new Date(), "yyyy-MM-dd"));
      setPaymentMethod("bonifico");
    },
  });

  // Non lasciare selezioni o conferme di eliminazione su righe ormai invisibili.
  const ambito = JSON.stringify([companyId, periodFilter, customDateRange, statusFilter,
    searchQuery, supplierFilter, categoryFilter, methodFilter, originFilter, statusTabFilter]);
  const [ambitoSelezione, setAmbitoSelezione] = useState(ambito);
  if (ambitoSelezione !== ambito) {
    setAmbitoSelezione(ambito);
    setSelectedIds(new Set());
    setBulkDeleteConfirm(false);
  }

  // Handlers
  const openCreate = (type: string) => {
    setEditingCost(null);
    setFormData({ ...defaultFormData, cost_type: type });
    setDialogOpen(true);
  };

  const openEdit = (cost: UnifiedCost) => {
    const editableCost = cost as CostWithRelations & Parameters<typeof condizioniCosto>[0];
    let condizioni;
    try {
      condizioni = condizioniCosto(editableCost);
    } catch {
      toast({title:t("Riparto non leggibile. Verifica le quote prima di modificare il costo."),variant:"destructive"});
      return;
    }
    setEditingCost(cost);
    setFormData({
      ...condizioni,
      name: cost.name,
      cost_type: cost.cost_type,
      amount: String(cost.amount),
      category: cost.category || "",
      recurrence: cost.recurrence,
      due_date: cost.due_date,
      notes: cost.notes || "",
      order_id: cost.order_id || "none",
      supplier_id: cost.supplier_id || "none",
      vat_rate: String(cost.vat_rate ?? 22),
      is_gross: false,
      end_date: editableCost.recurrence_end_date || "",
      recurrence_auto: Boolean(editableCost.recurrence_auto),
    });
    setDialogOpen(true);
  };

  // «Apri il costo» da altre pagine (Contabilità → Da verificare, Costi → Utenze): /azienda/costi?costo=<id>.
  // Si legge il costo da solo, così si apre anche se è fuori dal periodo mostrato.
  const costoDaLink = searchParams.get("costo");
  useEffect(() => {
    if (!costoDaLink || !companyId) return;
    let vivo = true;
    void supabase
      .from("company_costs")
      .select("*, order:orders(id, order_code), supplier:suppliers(id, name, product_category, vat_rate)")
      .eq("company_id", companyId)
      .eq("id", costoDaLink)
      .maybeSingle()
      .then(({ data: trovato }) => {
        if (!vivo) return;
        if (trovato) openEdit(trovato as unknown as UnifiedCost);
        else toast({ title: t("Costo non trovato"), variant: "destructive" });
        // Si toglie il parametro ma si resta nelle spese: senza «tab» la pagina tornerebbe alla
        // panoramica e chiuderebbe la scheda appena aperta.
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("costo");
          if (!next.get("tab")) next.set("tab", typeLock === "fixed" ? "spese-fisse" : "spese-variabili");
          return next;
        }, { replace: true });
      });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costoDaLink, companyId]);

  const openDuplicate = (cost: UnifiedCost) => {
    const duplicableCost = cost as CostWithRelations;
    setEditingCost(null);
    setFormData({
      name: cost.name,
      cost_type: cost.cost_type,
      amount: String(cost.amount),
      category: cost.category || "",
      recurrence: cost.recurrence,
      due_date: getDuplicatedDueDate(cost.due_date),
      notes: cost.notes || "",
      order_id: cost.order_id || "none",
      supplier_id: cost.supplier_id || "none",
      vat_rate: String(cost.vat_rate ?? 22),
      is_gross: false,
      end_date: duplicableCost.recurrence_end_date || "",
      recurrence_auto: Boolean(duplicableCost.recurrence_auto),
    });
    setDialogOpen(true);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = (selectableIds: string[]) => {
    const allSelected = selectableIds.every(id => selectedIds.has(id));
    setSelectedIds(allSelected ? new Set() : new Set(selectableIds));
  };

  const handleMarkPaid = (id: string) => {
    setPayingCostId(id);
    // Parte dal metodo del costo, se ce l'ha: una RiBa letta dall'XML della
    // fattura diventava «bonifico» alla prima conferma, perché il dialogo
    // ripartiva sempre da lì.
    const metodo = (data.allCostsUnfiltered || [])
      .find((c) => c.id === id) as { payment_method?: string | null } | undefined;
    setPaymentMethod(metodo?.payment_method || "bonifico");
    setPayDialogOpen(true);
  };

  const handlePaymentConfirm = () => {
    if (!payingCostId || !paymentDate) return;
    const derivedCost = data.allOrderDerivedCosts.find(c => c.id === payingCostId);
    const origin = resolveCostOrigin(payingCostId, derivedCost?.realOrderItemId);

    switch (origin.type) {
      case "order-item":
        mutations.markOrderItemPaidMutation.mutate({ id: origin.realId, date: paymentDate, paymentType: origin.paymentType! });
        break;
      case "ext-team":
        mutations.markExtTeamPaidMutation.mutate({ id: origin.realId, date: paymentDate });
        break;
      case "commission":
        mutations.markCommissionPaidMutation.mutate({ id: origin.realId, date: paymentDate });
        break;
      case "employee-salary":
        // Riga sintetica calcolata dal contratto: non c'è nulla da aggiornare
        // nel DB (prima finiva in UPDATE company_costs con id non-uuid → 22P02).
        toast({
          title: t("Gli stipendi non si registrano da qui"),
          description: t("Sono stime da contratto. Verifica gli stipendi effettivi in Personale e i pagamenti in Tesoreria."),
        });
        break;
      default:
        mutations.markPaidMutation.mutate({ id: payingCostId, date: paymentDate, paymentMethod });
    }
  };

  // Riconciliazione bancaria: segna pagato un costo alla data del movimento,
  // instradando sulla mutation giusta per origine (stesso dispatch del dialog
  // di pagamento manuale). async per permettere la conferma sequenziale.
  const paySingleCostFromBank = async (cost: UnifiedCost, date: string, txId: string) => {
    const origin = resolveCostOrigin(cost.id, cost.realOrderItemId);
    switch (origin.type) {
      case "order-item":
        await mutations.markOrderItemPaidMutation.mutateAsync({ id: origin.realId, date, paymentType: origin.paymentType! });
        break;
      case "ext-team":
        await mutations.markExtTeamPaidMutation.mutateAsync({ id: origin.realId, date });
        break;
      case "commission":
        await mutations.markCommissionPaidMutation.mutateAsync({ id: origin.realId, date });
        break;
      case "employee-salary":
        // Non dovrebbe mai arrivare qui (gli stipendi non entrano nel dialog),
        // ma se succede meglio fermarsi che corrompere un uuid.
        throw new Error("Gli stipendi non si riconciliano con la banca");
      default:
        await registerExpensePayment({costId:cost.id,requestId:crypto.randomUUID(),date,method:'bonifico',bankId:txId});
        refreshFinancialQueries(queryClient);
        return;
    }

    // La correzione vera della riconciliazione: il MOVIMENTO BANCARIO viene
    // marcato, non solo il costo. Senza, il Controllo di Gestione contava lo
    // stesso euro due volte (costo in company_costs + uscita bancaria "libera").
    // linked_cost_id solo per i costi manuali (i derivati non hanno una riga
    // in company_costs); lo stato vale per tutti.
    const { error: txError } = await supabase
      .from("bank_transactions")
      .update({
        reconciliation_status: "reconciled",
        reconciled_at: new Date().toISOString(),
      } as never)
      .eq("id", txId)
      .eq("company_id", companyId!);
    if (txError) {
      // Il pagamento resta registrato. Mostrare l'errore e ricaricare le fonti.
      toast({
        title: t("Costo pagato, ma il movimento bancario non è stato marcato"),
        description: txError.message,
        variant: "destructive",
      });
      refreshFinancialQueries(queryClient);
      throw new Error(t("Verifica il movimento in Tesoreria prima di riprovare."));
    }
    refreshFinancialQueries(queryClient);
  };

  const handleMarkOrderItemUnpaid = (cost: UnifiedCost) => {
    const origin = resolveCostOrigin(cost.id, cost.realOrderItemId);

    switch (origin.type) {
      case "order-item":
        mutations.markOrderItemUnpaidMutation.mutate({ id: origin.realId, paymentType: origin.paymentType! });
        break;
      case "ext-team":
        mutations.markExtTeamUnpaidMutation.mutate(origin.realId);
        break;
      case "commission":
        mutations.markCommissionUnpaidMutation.mutate(origin.realId);
        break;
    }
  };

  // Get items for current tab considering status tab filter
  const getItemsForTab = (tab: string) => {
    if (statusTabFilter !== "all") {
      // When a status tab is active, show filtered items split by cost type
      const items = data.statusTabFilteredCosts;
      if (tab === "fixed") return items.filter(c => c.cost_type === "fixed");
      if (tab === "variable") return items.filter(c => c.cost_type === "variable");
      return items;
    }
    if (tab === "fixed") return data.fixedCosts;
    if (tab === "variable") return data.variableCostsWithOrders;
    return data.allCostsSorted;
  };

  // Sintesi ricorrenti per la testata della tab Spese fisse: quante voci
  // madri attive e quanto valgono al mese (annuali /12, trimestrali /3).
  // Stato reale delle uscite: la vista sa quando escono davvero i soldi quando
  // i termini sono "30 gg data fattura" o "60 gg fine mese", e la data si
  // sposta con la fattura del fornitore invece di restare quella digitata.
  const { data: statoUscitaById } = useQuery({
    queryKey: ["uscite-stato", companyId],
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const data=await leggiTutteLeRighe((da,a)=>supabase.from("v_uscite_stato")
        .select("id, data_pagamento, giorni_al_pagamento, stato_uscita",{count:"exact"})
        .eq("company_id",companyId!).eq("is_paid",false).order("id").range(da,a));
      const mappa = new Map<string, { data_pagamento: string | null; giorni: number | null; stato: string }>();
      for (const r of (data ?? []) as Array<{ id: string; data_pagamento: string | null; giorni_al_pagamento: number | null; stato_uscita: string }>) {
        mappa.set(r.id, { data_pagamento: r.data_pagamento, giorni: r.giorni_al_pagamento, stato: r.stato_uscita });
      }
      return mappa;
    },
  });

  const ricorrentiSintesi = useRicorrenzeCosti(companyId,view==="spese"&&typeLock==="fixed");

  if (data.isLoading) {
    return (
      <Card>
        <CardHeader><Skeleton className="h-8 w-48" /></CardHeader>
        <CardContent className="space-y-4">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
        </CardContent>
      </Card>
    );
  }

  // ── Vista PIANIFICAZIONE: regia, statistiche, budget e semaforo cassa ──────
  if (view === "pianificazione") {
    return (
      <div className="space-y-6">
        <CostIntegrationPanel
          summary={integrationSummary}
          missingCategory={operationalControl.missingCategory}
          missingSupplier={operationalControl.missingSupplier}
          unscheduled={operationalControl.unscheduled}
          onShowOrderCosts={() => goToSpese("order")}
          onShowUnscheduled={() => goToSpese("unscheduled")}
          onShowMissingCategories={() => goToSpese("missing-categories")}
          onShowMissingSuppliers={() => goToSpese("missing-suppliers")}
        />

        <ResiduoTesoreria dal={selectedYear+"-01-01"} al={selectedYear+"-12-31"}/>
        <CostsStatsCards
          monthlyDistribution={data.monthlyDistribution}
          yearlyStats={data.yearlyStats}
          senzaScadenza={data.senzaScadenzaStats}
          selectedYear={selectedYear}
          onYearChange={setSelectedYear}
          activeStatusTab="all"
          onStatusTabChange={(tab) => {
            if (tab !== "all" && STATUS_TAB_PRESETS.includes(tab)) goToSpese(tab as SpesePreset);
          }}
          categoryDistribution={data.categoryDistribution}
          availableYears={data.availableYears}
          fixedCostsTrend={data.fixedCostsTrend}
          breakEvenData={data.breakEvenData}
          rateFinanziamenti={data.rateFinanziamenti}
          circolante={data.circolante}
          mediaUsciteMensili={(() => {
            // Media (fissi+variabili) sugli ultimi 6 mesi CON dati della serie
            // stabile: e' l'"uscite mensili" della formula del circolante.
            const ultimi = data.andamentoMensile.slice(-7, -1).map((m: { fixed: number; variable: number }) => m.fixed + m.variable).filter((v: number) => v > 0);
            return ultimi.length >= 3 ? ultimi.reduce((s: number, v: number) => s + v, 0) / ultimi.length : 0;
          })()}
        />

        <CostBudgetManager dynamicCategories={data.dynamicCategories} allCostsSorted={data.allCostsUnfiltered} soloLettura={soloLettura} />

        {/* Il "Semaforo Cassa 30/60/90" rifaceva qui il lavoro del Previsionale
            (che ha anche le 13 settimane): un rimando basta. */}
        <p className="text-sm text-muted-foreground">
          {proiezionePrima}<Link to="/azienda/previsionale" className="font-medium text-primary underline-offset-2 hover:underline">{t("Previsionale")}</Link>{proiezioneDopo}
        </p>
      </div>
    );
  }

  // ── Vista SPESE: gestione operativa (filtri, tabella, pagamenti) ───────────
  // Numeri della fascia in testata: pochi, nudi, cliccabili. Seguono i filtri.
  const eur0 = (v: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(v);
  const vociTipo = getItemsForTab(typeLock).filter(c=>!c.annullato_il) as { amount?: number | string | null; isFromOrder?: boolean; supplier_id?: string | null; supplierName?: string | null }[];
  const sommaVoci = (list: { amount?: number | string | null }[]) => list.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const perTipo = (list: { cost_type?: string }[]) => list.filter((c) => c.cost_type === typeLock);
  const scadutiTipo = perTipo(data.statusTabLists.inRitardo) as { amount?: number | string | null }[];
  const daModuliTipo = vociTipo.filter((c) => c.isFromOrder);
  const senzaFornitoreTipo = vociTipo.filter((c) => !c.isFromOrder && !c.supplier_id && !c.supplierName);

  // Mobile: periodo, stato, fornitore e categoria in un pannello dal basso.
  const nFiltriMobile = [periodFilter !== "all" || !!selectedMonth, statusTabFilter !== "all", supplierFilter !== "all", categoryFilter !== "all", methodFilter !== "all"].filter(Boolean).length;
  const contaStato = (lista: { cost_type?: string }[]) => lista.filter((c) => c.cost_type === typeLock).length;

  return (
    <>
      {/* Mobile: senza la scheda intorno, due numeri (il secondo filtra gli
          scaduti) al posto della testata blu con quattro numeri e spiegazioni. */}
      <Card className="overflow-hidden rounded-2xl border-border shadow-sm max-sm:overflow-visible max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
        {/* Testata NAVY in stile "Riepilogo commesse": il blu scuro fa da
            contrasto e le card bordate portano i numeri che contano. Ogni
            card cliccabile filtra (anello arancio quando attiva). Le azioni
            vivono nella riga dei filtri, sotto. */}
        <div className="bg-eic-navy-deep p-4 text-white sm:p-5 max-sm:hidden">
          {/* Senza il titoletto con lo slogan («La struttura: li paghi
              comunque»): la linguetta aperta dice già quali spese sono. */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
            <NavyStatCard
              label={t("Totale")}
              value={eur0(sommaVoci(vociTipo))}
              sub={`${vociTipo.length} voci · senza IVA`}
              icon={WalletCards}
              tone="text-orange-100"
            />
            <NavyStatCard
              label={t("Scaduti")}
              value={scadutiTipo.length > 0 ? eur0(sommaVoci(scadutiTipo)) : "0"}
              sub={scadutiTipo.length > 0 ? `${scadutiTipo.length} da gestire` : "nessuno in ritardo"}
              icon={AlertTriangle}
              tone={scadutiTipo.length > 0 ? "text-amber-300" : "text-emerald-200"}
              onClick={showOverdueCosts}
              active={statusTabFilter === "in_ritardo"}
            />
            {typeLock === "fixed" ? (
              <NavyStatCard
                label={t("Ricorrenti aziendali")}
                value={ricorrentiSintesi.isError || !ricorrentiSintesi.data ? "—" : <>{eur0(ricorrentiSintesi.data.mensile)}<span className="text-sm font-normal text-blue-50/70">/mese</span></>}
                // 15/11/2026: le voci senza generazione automatica non creano i mesi in Costi
                sub={ricorrentiSintesi.isError ? "Dati non disponibili" : !ricorrentiSintesi.data ? "Caricamento…" : `${ricorrentiSintesi.data.attive} voci${ricorrentiSintesi.data?.senzaAuto ? ` · ${ricorrentiSintesi.data.senzaAuto} non si generano` : ""}${soloLettura ? "" : " · gestisci"}`}
                icon={Repeat}
                onClick={soloLettura ? undefined : () => setRicorrentiOpen(true)}
              />
            ) : (
              <NavyStatCard
                label={t("Da moduli")}
                value={String(daModuliTipo.length)}
                sub="ordini, team, provvigioni"
                icon={Link2}
                onClick={() => setOriginFilter(originFilter === "order" ? "all" : "order")}
                active={originFilter === "order"}
              />
            )}
            {typeLock === "fixed" ? (
              <NavyStatCard
                label={t("Pagato")}
                value={eur0(sommaVoci(perTipo(data.statusTabLists.sostenuti) as { amount?: number | string | null }[]))}
                sub={t("Escluse le stime del personale")}
                icon={CheckCircle2}
                tone="text-emerald-200"
                onClick={() => setStatusTabFilter(statusTabFilter === "sostenuti" ? "all" : "sostenuti")}
                active={statusTabFilter === "sostenuti"}
              />
            ) : (
              <NavyStatCard
                label={t("Senza fornitore")}
                value={String(senzaFornitoreTipo.length)}
                sub={senzaFornitoreTipo.length > 0 ? "da completare" : "tutti assegnati"}
                icon={Users}
                tone={senzaFornitoreTipo.length > 0 ? "text-amber-200" : "text-emerald-200"}
                onClick={() => { setSupplierFilter(supplierFilter === "none" ? "all" : "none"); setOriginFilter("manual"); }}
                active={supplierFilter === "none"}
              />
            )}
          </div>
        </div>
        <CardContent className="space-y-4 pt-4 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:space-y-0 max-sm:p-0">
          {data.isError && (
            <Alert className="border-red-200 bg-red-50 text-red-900">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span>{t("Alcuni dati dei costi non sono stati caricati: {errorMessage}", { errorMessage: String(data.errorMessage ?? "") })}</span>
                <Button variant="outline" size="sm" onClick={data.refetchAll}>
                  {t("Riprova")}
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {/* Filtri: una riga nuda — cerca, periodo, e il resto in un popover.
              Niente scatola dentro la scatola: la tabella deve iniziare subito. */}
          <div className="flex flex-wrap items-center gap-2 max-sm:hidden">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input placeholder={t("Cerca tra i costi...")} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="h-9 pl-9" />
            </div>
            <div className="flex items-center gap-0.5">
              <Button variant="ghost" size="icon" className="h-9 w-7" aria-label={t("Mese precedente")} onClick={() => stepMese(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Select value={periodFilter} onValueChange={(v) => {
                setSelectedMonth(null);
                setPeriodFilter(v as PeriodFilter);
                if (v !== "custom") setCustomDateRange(null);
              }}>
                <SelectTrigger className="h-9 w-[150px]">
                  <SelectValue placeholder={t("Periodo")}>
                    {selectedMonth
                      ? format(selectedMonth, "MMMM yyyy", { locale: dateFnsCampo() }).replace(/^./, (c) => c.toUpperCase())
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti i periodi")}</SelectItem>
                <SelectItem value="this_month">{t("Questo mese")}</SelectItem>
                <SelectItem value="next_month">{t("Prossimo mese")}</SelectItem>
                <SelectItem value="last_3_months">{t("Ultimi 3 mesi")}</SelectItem>
                <SelectItem value="this_year">{t("Quest'anno")}</SelectItem>
                <SelectItem value="custom">{t("Personalizzato")}</SelectItem>
              </SelectContent>
              </Select>
              <Button variant="ghost" size="icon" className="h-9 w-7" aria-label={t("Mese successivo")} onClick={() => stepMese(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {periodFilter === "custom" && !selectedMonth && (
              <div className="flex items-center gap-1.5">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className={cn("gap-1 text-xs", !customDateRange?.start && "text-muted-foreground")}>
                      <CalendarIcon className="h-3.5 w-3.5" />
                      {customDateRange?.start ? format(customDateRange.start, "dd/MM/yy") : t("Da")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={customDateRange?.start}
                      onSelect={(d) => d && setCustomDateRange(prev => ({ start: d, end: prev?.end || d }))}
                      className="p-3 pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
                <span className="text-xs text-muted-foreground">–</span>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className={cn("gap-1 text-xs", !customDateRange?.end && "text-muted-foreground")}>
                      <CalendarIcon className="h-3.5 w-3.5" />
                      {customDateRange?.end ? format(customDateRange.end, "dd/MM/yy") : "A"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={customDateRange?.end}
                      onSelect={(d) => d && setCustomDateRange(prev => ({ start: prev?.start || d, end: d }))}
                      className="p-3 pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            )}
            {/* Fornitore e categoria vivono nel popover: usati di rado,
                non meritano una riga fissa. Il badge dice se sono attivi. */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 gap-1.5">
                  <FilterX className="h-3.5 w-3.5" />
                  {t("Filtri")}
                  {(supplierFilter !== "all" || categoryFilter !== "all" || methodFilter !== "all") && (
                    <Badge className="h-4 min-w-4 rounded-full bg-orange-500 px-1 text-[10px]">
                      {(supplierFilter !== "all" ? 1 : 0) + (categoryFilter !== "all" ? 1 : 0) + (methodFilter !== "all" ? 1 : 0)}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64 space-y-2 p-3">
            <Select value={supplierFilter} onValueChange={setSupplierFilter}>
              <SelectTrigger className="w-full"><SelectValue placeholder={t("Fornitore")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti i fornitori")}</SelectItem>
                <SelectItem value="none">{t("Senza fornitore")}</SelectItem>
                {data.suppliers.map((s: { id: string; name: string }) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-full"><SelectValue placeholder={t("Categoria")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutte le categorie")}</SelectItem>
                <SelectItem value="none">{t("Senza categoria")}</SelectItem>
                {data.dynamicCategories.map((cat) => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={methodFilter} onValueChange={setMethodFilter}>
              <SelectTrigger className="w-full"><SelectValue placeholder={t("Metodo di pagamento")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti i metodi")}</SelectItem>
                <SelectItem value="none">{t("Senza metodo")}</SelectItem>
                {METODI_PAGAMENTO_COSTO.map((m) => (
                  <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
              </PopoverContent>
            </Popover>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters} className="h-9 gap-1.5 text-muted-foreground">
                <FilterX className="h-3.5 w-3.5" /> {t("Pulisci")}
              </Button>
            )}
            {/* Azioni a destra della stessa riga: la testata navy e' solo numeri. */}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {permissions.canReconcileBankTransactions && !soloLettura && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setBankReconcileOpen(true)}
                  className="h-9 gap-1 border-orange-300 text-orange-700 hover:bg-orange-50"
                >
                  <Landmark className="h-4 w-4" /> {t("Riconcilia banca")}
                </Button>
              )}
              {/* Importa ed Esporta nel menu «⋯»: con Riconcilia e Nuovo erano
                  quattro bottoni e a 768 la riga andava a capo. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-9 w-9" aria-label={t("Altre azioni")} title={t("Altre azioni")}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!soloLettura && (
                    <DropdownMenuItem className="gap-2" onSelect={() => setImportOpen(true)}>
                      <Upload className="h-4 w-4" /> {t("Importa")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className="gap-2" onSelect={() => { data.exportCostsCSV(); toast({ title: t("CSV esportato") }); }}>
                    <Download className="h-4 w-4" /> {t("Esporta CSV")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {!soloLettura && (
                <Button size="sm" onClick={() => openCreate(typeLock)} className="h-9 gap-1 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm hover:from-orange-600 hover:to-amber-600">
                  <Plus className="h-4 w-4" /> {typeLock === "fixed" ? t("Nuovo costo fisso") : t("Nuovo costo variabile")}
                </Button>
              )}
            </div>
          </div>

          {/* Mobile: in cima alla colonna (order -1). Stanno qui, dopo la riga
              dei filtri del desktop, perché da primi figli nascosti
              sposterebbero il desktop di 16px. */}
          <KpiMobili
            className="sm:hidden max-sm:-order-1"
            voci={[
              { label: t("Totale"), valore: eur0(sommaVoci(vociTipo)) },
              {
                label: t("Scaduti"),
                valore: scadutiTipo.length > 0 ? eur0(sommaVoci(scadutiTipo)) : "0",
                tono: scadutiTipo.length > 0 ? "text-rose-600" : undefined,
                onClick: () => (statusTabFilter === "in_ritardo" ? setStatusTabFilter("all") : showOverdueCosts()),
                attivo: statusTabFilter === "in_ritardo",
              },
            ]}
          />
          {/* Mobile: ricerca, filtri e «+» su una riga; riconcilia, importa ed
              esporta restano al desktop. */}
          <div className="flex items-center gap-2 sm:hidden max-sm:-order-1">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input placeholder={t("Cerca")} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="h-9 bg-background pl-9 text-sm" />
            </div>
            <BottoneFiltri attivi={nFiltriMobile} onClick={() => setFiltriMobileAperti(true)} />
            {!soloLettura && (
              <Button
                size="icon"
                onClick={() => openCreate(typeLock)}
                aria-label={typeLock === "fixed" ? t("Nuovo costo fisso") : t("Nuovo costo variabile")}
                className="tap-compact h-9 w-9 shrink-0 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white hover:from-orange-600 hover:to-amber-600"
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
          {soloLettura && (
            <AvvisoSolaLettura>
              {permissions.studioDelegato
                ? t("Lo studio consulta i costi registrati. Costi presi dalle commesse e nomi dei fornitori li vede solo l'azienda.")
                : t("Sola lettura: qui serve il permesso «Costi», e chi ce l'ha in «Sola lettura» non può scrivere.")}
            </AvvisoSolaLettura>
          )}

          {/* Andamento mensile in stile Commesse: barre blu (spese del mese),
              barre arancio (gia' pagato), linea nera (numero voci, asse destro).
              Cliccare la barra di un mese lo filtra; ricliccarla toglie il
              filtro. La serie e' stabile, non si restringe coi filtri. */}
          {(() => {
            const serie = data.andamentoMensile.map((m: { ym: string; label: string; fixed: number; fixedPagato: number; fixedN: number; variable: number; variablePagato: number; variableN: number }) => ({
              ym: m.ym,
              label: m.label,
              totale: typeLock === "fixed" ? m.fixed : m.variable,
              pagato: typeLock === "fixed" ? m.fixedPagato : m.variablePagato,
              n: typeLock === "fixed" ? m.fixedN : m.variableN,
            }));
            if (serie.every((m) => m.totale === 0)) return null;
            const selYm = selectedMonth ? format(selectedMonth, "yyyy-MM") : null;
            const clickMese = (ym: string | undefined) => {
              if (!ym) return;
              if (selYm === ym) resetFilters();
              else vaiAlMese(new Date(`${ym}-01T00:00:00`));
            };
            return (
              // Mobile no: grafico a doppio asse illeggibile a 375px.
              <div className="rounded-xl border border-border bg-gradient-to-br from-card to-orange-50/40 p-3 sm:p-4 max-sm:hidden">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase text-muted-foreground">{t("Andamento 12 mesi")}</p>
                    <h3 className="mt-0.5 text-base font-semibold text-foreground">
                      {typeLock === "fixed" ? t("Spese fisse e pagamenti") : t("Spese variabili e pagamenti")}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
                    <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-blue-600" /> {t("Spese")}</span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-orange-500" /> {t("Pagato")}</span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-foreground" /> {t("N. voci")}</span>
                    <span className="text-muted-foreground">{t("clicca un mese per filtrarlo")}</span>
                  </div>
                </div>
                <div className="mt-3 h-[220px] rounded-xl border border-border/60 bg-card p-3 shadow-sm">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={serie} margin={{ top: 8, right: 2, left: -10, bottom: 0 }}>
                      <defs>
                        <pattern id="spese-punti" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="hsl(var(--muted-foreground))" fillOpacity={0.22} /></pattern>
                        <linearGradient id="spese-tot" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.95} /><stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0.55} /></linearGradient>
                        <linearGradient id="spese-pag" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="hsl(var(--chart-3))" stopOpacity={0.95} /><stop offset="100%" stopColor="hsl(var(--chart-3))" stopOpacity={0.55} /></linearGradient>
                      </defs>
                      <CartesianGrid fill="url(#spese-punti)" strokeDasharray="4 6" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} stroke="hsl(var(--muted-foreground))" />
                      <YAxis
                        yAxisId="money"
                        tickLine={false}
                        axisLine={false}
                        fontSize={10}
                        stroke="hsl(var(--muted-foreground))"
                        tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`}
                      />
                      <YAxis
                        yAxisId="count"
                        orientation="right"
                        tickLine={false}
                        axisLine={false}
                        fontSize={10}
                        stroke="hsl(var(--muted-foreground))"
                        allowDecimals={false}
                      />
                      <RechartsTooltip
                        cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
                        contentStyle={{
                          borderRadius: 12,
                          background: "hsl(var(--popover))",
                          color: "hsl(var(--popover-foreground))",
                          border: "1px solid hsl(var(--border))",
                          boxShadow: "0 12px 30px rgba(15, 23, 42, 0.12)",
                        }}
                        formatter={(value, name) => {
                          if (name === "n") return [Number(value).toLocaleString(intlCampo()), t("N. voci")];
                          return [
                            Number(value).toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }),
                            name === "totale" ? t("Spese") : t("Pagato"),
                          ];
                        }}
                        labelFormatter={(label) => t("Mese: {mese}", { mese: String(label) })}
                      />
                      <Bar
                        yAxisId="money"
                        dataKey="totale"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={22}
                        className="cursor-pointer"
                        onClick={(entry: { ym?: string; payload?: { ym?: string } }) => clickMese(entry?.ym ?? entry?.payload?.ym)}
                      >
                        {serie.map((m) => (
                          <Cell key={m.ym} fill="url(#spese-tot)" fillOpacity={selYm && selYm !== m.ym ? 0.5 : 1} />
                        ))}
                      </Bar>
                      <Bar
                        yAxisId="money"
                        dataKey="pagato"
                        fill="url(#spese-pag)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={22}
                        className="cursor-pointer"
                        onClick={(entry: { ym?: string; payload?: { ym?: string } }) => clickMese(entry?.ym ?? entry?.payload?.ym)}
                      />
                      <Line
                        yAxisId="count"
                        type="monotone"
                        dataKey="n"
                        stroke="hsl(var(--foreground))"
                        strokeWidth={2}
                        dot={{ r: 3, fill: "hsl(var(--foreground))", strokeWidth: 0 }}
                        activeDot={{ r: 4 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })()}

          <CostsTable
            soloLettura={soloLettura}
            statoUscitaById={statoUscitaById}
                  leftSlot={<div className="flex gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0 [&>button]:shrink-0">
            {([
              // Conteggi del SOLO tipo di questa tab: la tab gemella ha i suoi.
              { value: "all" as StatusTabFilter, label: t("Tutti"), count: getItemsForTab(typeLock).length },
              { value: "sostenuti" as StatusTabFilter, label: t("Sostenuti"), count: data.statusTabLists.sostenuti.filter((c: { cost_type?: string }) => c.cost_type === typeLock).length },
              { value: "previsti" as StatusTabFilter, label: t("Previsti"), count: data.statusTabLists.previsti.filter((c: { cost_type?: string }) => c.cost_type === typeLock).length },
              { value: "in_ritardo" as StatusTabFilter, label: t("In ritardo"), count: data.statusTabLists.inRitardo.filter((c: { cost_type?: string }) => c.cost_type === typeLock).length },
              { value: "in_scadenza" as StatusTabFilter, label: t("In scadenza"), count: data.statusTabLists.inScadenza.filter((c: { cost_type?: string }) => c.cost_type === typeLock).length },
              { value: "senza_scadenza" as StatusTabFilter, label: t("Senza scadenza"), count: data.statusTabLists.senzaScadenza.filter((c: { cost_type?: string }) => c.cost_type === typeLock).length },
            ]).filter(tab => tab.count > 0 || tab.value === "all" || tab.value === statusTabFilter).map(tab => (
              <Button
                key={tab.value}
                variant={statusTabFilter === tab.value ? "default" : "outline"}
                size="sm"
                className={cn(
                  "text-xs gap-1",
                  tab.value === "in_ritardo" && tab.count > 0 && statusTabFilter !== tab.value && "border-red-300 text-red-700 dark:text-red-400 dark:border-red-700 dark:text-red-400",
                  tab.value === "in_scadenza" && tab.count > 0 && statusTabFilter !== tab.value && "border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-400",
                  tab.value === "senza_scadenza" && tab.count > 0 && statusTabFilter !== tab.value && "border-slate-300 text-muted-foreground",
                )}
                onClick={() => setStatusTabFilter(tab.value)}
              >
                {tab.label} ({tab.count})
              </Button>
            ))}
          </div>}
                  items={getItemsForTab(typeLock)}
                  type={typeLock}
                  selectedIds={selectedIds}
                  costNameCounts={data.costNameCounts}
                  onToggleSelect={toggleSelect}
                  onToggleSelectAll={toggleSelectAll}
                  onClearSelection={() => setSelectedIds(new Set())}
                  onOpenCreate={openCreate}
                  onOpenEdit={openEdit}
                  onOpenDuplicate={openDuplicate}
                  onDelete={setDeleteConfirmId}
                  onDeleteGroup={setDeleteGroupName}
                  onBulkDelete={() => setBulkDeleteConfirm(true)}
                  onBulkMarkPaid={(ids) => mutations.bulkMarkPaidMutation.mutate(ids)}
                  onBulkMarkUnpaid={(ids) => mutations.bulkMarkUnpaidMutation.mutate(ids)}
                  onMarkPaid={handleMarkPaid}
                  onMarkUnpaid={(id) => mutations.markUnpaidMutation.mutate(id)}
                  onMarkOrderItemUnpaid={handleMarkOrderItemUnpaid}
                  onOpenTasks={setTaskCostId}
                  bulkMarkPaidPending={mutations.bulkMarkPaidMutation.isPending}
                  bulkMarkUnpaidPending={mutations.bulkMarkUnpaidMutation.isPending}
                />
        </CardContent>
      </Card>

      <CostFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        formData={formData}
        setFormData={setFormData}
        editingCost={editingCost}
        suppliers={data.suppliers}
        orders={data.orders}
        dynamicCategories={data.dynamicCategories}
        onSave={(fd) => mutations.saveMutation.mutate(fd)}
        isSaving={mutations.saveMutation.isPending}
        onClose={() => { setEditingCost(null); setFormData(defaultFormData); }}
      />

      <CostsDialogs
        deleteConfirmId={deleteConfirmId}
        onDeleteConfirmChange={setDeleteConfirmId}
        onDeleteConfirm={(id) => mutations.deleteMutation.mutate(id)}
        deleteGroupName={deleteGroupName}
        onDeleteGroupChange={setDeleteGroupName}
        onDeleteGroupConfirm={(name) => { mutations.deleteGroupMutation.mutate(name); setDeleteGroupName(null); }}
        costNameCounts={data.costNameCounts}
        bulkDeleteConfirm={bulkDeleteConfirm}
        onBulkDeleteChange={setBulkDeleteConfirm}
        onBulkDeleteConfirm={() => { mutations.bulkDeleteMutation.mutate(Array.from(selectedIds)); setSelectedIds(new Set()); setBulkDeleteConfirm(false); }}
        selectedCount={selectedIds.size}
        payDialogOpen={payDialogOpen}
        onPayDialogChange={(open) => { setPayDialogOpen(open); if (!open) { setPayingCostId(null); setPaymentDate(format(new Date(), "yyyy-MM-dd")); setPaymentMethod("bonifico"); } }}
        payingCostId={payingCostId}
        paymentDate={paymentDate}
        onPaymentDateChange={setPaymentDate}
        paymentMethod={paymentMethod}
        onPaymentMethodChange={setPaymentMethod}
        onPaymentConfirm={handlePaymentConfirm}
        isPaymentPending={mutations.markPaidMutation.isPending || mutations.markOrderItemPaidMutation.isPending || mutations.markExtTeamPaidMutation.isPending || mutations.markCommissionPaidMutation.isPending}
        taskCostId={taskCostId}
        onTaskDialogChange={(open) => { if (!open) setTaskCostId(null); }}
      />

      <CSVImportDialog open={importOpen} onOpenChange={setImportOpen} title={t("Importa Costi")} fields={COST_IMPORT_FIELDS} onImport={mutations.handleCostsImport} />

      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={nFiltriMobile}
        onAzzera={resetFilters}
        risultati={getItemsForTab(typeLock).length}
      >
        <PilloleFiltro
          titolo={t("Periodo")}
          valore={selectedMonth ? "custom" : periodFilter}
          onScegli={(v) => {
            setSelectedMonth(null);
            setCustomDateRange(null);
            setPeriodFilter(v as PeriodFilter);
          }}
          scelte={[
            { value: "all", label: t("Tutti") },
            { value: "this_month", label: t("Questo mese") },
            { value: "next_month", label: t("Prossimo mese") },
            { value: "last_3_months", label: t("Ultimi 3 mesi") },
            { value: "this_year", label: t("Quest'anno") },
            ...(selectedMonth || periodFilter === "custom" ? [{ value: "custom", label: selectedMonth ? format(selectedMonth, "MMMM yyyy", { locale: dateFnsCampo() }) : t("Personalizzato") }] : []),
          ]}
        />
        <PilloleFiltro
          titolo={t("Stato")}
          valore={statusTabFilter}
          onScegli={(v) => setStatusTabFilter(v as StatusTabFilter)}
          scelte={[
            { value: "all", label: t("Tutti"), n: getItemsForTab(typeLock).length },
            { value: "sostenuti", label: t("Pagati"), n: contaStato(data.statusTabLists.sostenuti) },
            { value: "previsti", label: t("Previsti"), n: contaStato(data.statusTabLists.previsti) },
            { value: "in_ritardo", label: t("In ritardo"), n: contaStato(data.statusTabLists.inRitardo) },
            { value: "in_scadenza", label: t("In scadenza"), n: contaStato(data.statusTabLists.inScadenza) },
            { value: "senza_scadenza", label: t("Senza scadenza"), n: contaStato(data.statusTabLists.senzaScadenza) },
          ].filter((c) => c.n > 0 || c.value === "all" || c.value === statusTabFilter)}
        />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Fornitore")}</p>
            <Select value={supplierFilter} onValueChange={setSupplierFilter}>
              <SelectTrigger className="tap-compact h-9 text-xs"><SelectValue placeholder={t("Fornitore")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti")}</SelectItem>
                <SelectItem value="none">{t("Senza fornitore")}</SelectItem>
                {data.suppliers.map((s: { id: string; name: string }) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Categoria")}</p>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="tap-compact h-9 text-xs"><SelectValue placeholder={t("Categoria")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutte")}</SelectItem>
                <SelectItem value="none">{t("Senza categoria")}</SelectItem>
                {data.dynamicCategories.map((cat) => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Metodo di pagamento")}</p>
            <Select value={methodFilter} onValueChange={setMethodFilter}>
              <SelectTrigger className="tap-compact h-9 text-xs"><SelectValue placeholder={t("Metodo")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti")}</SelectItem>
                <SelectItem value="none">{t("Senza metodo")}</SelectItem>
                {METODI_PAGAMENTO_COSTO.map((m) => (
                  <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </PannelloFiltri>

      <RicorrentiDialog
        open={ricorrentiOpen}
        onOpenChange={setRicorrentiOpen}
        companyId={companyId}
        onGenerated={() => setRicorrentiOpen(false)}
      />
      {bankReconcileOpen && permissions.canReconcileBankTransactions && !soloLettura && <CostiBankReconcileDialog
        key={companyId}
        open={bankReconcileOpen}
        onOpenChange={setBankReconcileOpen}
        companyId={companyId}
        unpaidCosts={((data.allCostsUnfiltered || []) as UnifiedCost[]).filter(
          // Niente stipendi tra le proposte: non si riconciliano con la banca
          // (il pagamento e' presunto a fine mese) e la conferma li rifiuta —
          // proporli significava far esplodere il "Conferma tutti" a meta'.
          (c) => !c.is_paid && resolveCostOrigin(c.id, c.realOrderItemId).type !== "employee-salary",
        )}
        puoAprireTesoreria={permissions.canViewTesoreria && permissions.canViewBankBalances}
        onPayCost={paySingleCostFromBank}
      />}
    </>
  );
}
