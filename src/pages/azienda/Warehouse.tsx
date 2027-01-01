import { usePostoRicordato } from "@/lib/mobile/postoRicordato";
import { INVENTORY_METRIC_LABELS } from "@/lib/magazzino/filtriInventario";
import { InventoryPresets } from "@/components/warehouse/InventoryPresets";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, MenuAltre, type VoceAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import type { WarehouseMetricCard } from "@/components/warehouse/WarehouseMetric";
import { useAuth } from "@/contexts/AuthContext";
import { useScopedStorage } from "@/hooks/warehouse/useScopedStorage";
import { useState, useCallback, useMemo, useRef, lazy, Suspense } from "react";
import { useApriDaIndirizzo } from "@/hooks/useApriDaIndirizzo";
import { FiltriInUso } from "@/components/shared/FiltriInUso";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import type { OrderItemStatus } from "@/types/warehouse";
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors,
  type DragStartEvent, type DragEndEvent,
} from "@dnd-kit/core";
import {
  Warehouse as WarehouseIcon,
  X,
  List,
  Download,
  Printer,
  AlertTriangle,
  
  RefreshCw,
  GripVertical,
  ScanLine,
  Package,
  Plus,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Settings as SettingsIcon,
  Settings2,
  ArrowLeftRight,
  ArrowDownToLine,
  ArrowUpFromLine,
  Trash2,
  ShoppingCart,
  Undo2,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  History,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { BarcodeScanner } from "@/components/warehouse/BarcodeScanner";
import { StockUnitsDrilldownSheet } from "@/components/warehouse/StockUnitsDrilldownSheet";
import { Card, CardContent } from "@/components/ui/card";
import { RicercaElenco } from "@/components/shared/RicercaElenco";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PrelieviCampoCard } from "@/components/warehouse/PrelieviCampoCard";
import { RitiriDalCantiere } from "@/components/warehouse/RitiriDalCantiere";
import { AcquistiCampoCard } from "@/components/warehouse/AcquistiCampoCard";
import { RigheDaAbbinareCard } from "@/components/warehouse/RigheDaAbbinareCard";
import { ImpostazionePrelievoCampo } from "@/components/warehouse/ImpostazionePrelievoCampo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SlidersHorizontal } from "lucide-react";

import type { InventoryFilter } from "@/lib/magazzino/filtriInventario";

import WarehouseStats, { type WarehouseOrderMetricKey } from "@/components/warehouse/WarehouseStats";
import { useMagazzinoRiepilogo } from "@/hooks/useMagazzinoRiepilogo";
import { useBolleNonFatturate, useDiscordanzeBolle, usePuoVedereControlliBolle } from "@/hooks/useControlliBolle";
import WarehouseInventoryStats, { type ControlliBolleRiepilogo, type WarehouseInventoryMetricKey } from "@/components/warehouse/WarehouseInventoryStats";
import WarehouseKanbanView from "@/components/warehouse/WarehouseKanbanView";
import WarehouseCalendarView from "@/components/warehouse/WarehouseCalendarView";
import WarehouseListView from "@/components/warehouse/WarehouseListView";
import WarehouseStockTab from "@/components/warehouse/WarehouseStockTab";
import WarehouseLottiTab from "@/components/warehouse/WarehouseLottiTab";
import { WarehouseDDTTab } from "@/components/warehouse/WarehouseDDTTab";
import { WarehouseUsciteTab } from "@/components/warehouse/WarehouseUsciteTab";
import WarehousePurchaseListTab from "@/components/warehouse/WarehousePurchaseListTab";
import { ArrivoMerceEntryDialog } from "@/components/warehouse/ArrivoMerceEntryDialog";

import { WarehouseValorizzazionePanel } from "@/components/warehouse/WarehouseValorizzazionePanel";
import WarehouseMovementsTab from "@/components/warehouse/WarehouseMovementsTab";
import { LowStockReorderDialog } from "@/components/warehouse/LowStockReorderDialog";
import { LottiScadenzaAlert } from "@/components/warehouse/LottiScadenzaAlert";
import { MagazzinoVisteSwitch } from "@/components/warehouse/MagazzinoVisteSwitch";

import { STATUS_CONFIG, clienteDellaMerce } from "@/types/warehouse";
import { testoDelNumero } from "@/lib/parseDecimalIT";
import { usePermissions } from "@/hooks/usePermissions";
import type { WarehouseItem, StockItem } from "@/types/warehouse";
import { useWarehouseData } from "@/hooks/useWarehouseData";
import { useLowStockAlerts } from "@/hooks/useMagazzinoLive";
import { useWarehouseSections } from "@/hooks/useWarehouseSections";
import { useWarehouses } from "@/hooks/useWarehouses";
import { WarehousePendingOperations } from "@/components/warehouse/WarehousePendingOperations";
import { WarehouseTransferPanel } from "@/components/warehouse/WarehouseTransferPanel";
import type { ViewMode, GroupBy } from "@/hooks/useWarehouseData";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import {
  gruppiVisibili,
  gruppoDi,
  vistaDelGruppo,
  VISTE_MOBILE,
  type GruppoMagazzino,
} from "@/lib/magazzino/vistaMagazzino";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { formatCurrency } from "@/lib/formatters";
import { downloadFile, exportToCSV as exportCsvFile, type CsvColumn } from "@/lib/csvExport";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// Aperto solo quando l'arrivo è legato a un ordine: fuori dal bundle del magazzino.
const ContaMagazzino = lazy(() => import("@/components/warehouse/ContaMagazzino"));
const RimanenzeAllaData = lazy(() => import("@/components/warehouse/RimanenzeAllaData"));
const ResoCantiereDialog = lazy(() => import("@/components/warehouse/ResoCantiereDialog").then((module) => ({ default: module.ResoCantiereDialog })));
const OdaArrivoMerceSheet = lazy(() =>
  import("@/components/warehouse/OdaArrivoMerceSheet").then((m) => ({ default: m.OdaArrivoMerceSheet })),
);

const WAREHOUSE_ORDER_STATUSES: OrderItemStatus[] = [
  "da_ordinare",
  "ordinato",
  "in_arrivo",
  "in_magazzino",
  "prenotato",
  "installato",
];

const ICONE_GRUPPI: Record<GruppoMagazzino, LucideIcon> = { giacenze: Boxes, preparare: ClipboardList, arrivi: Truck, movimenti: History };

const WAREHOUSE_TYPE_LABEL: Record<string, string> = {
  main: "Principale",
  secondary: "Secondario",
  site: "Cantiere",
  vehicle: "Veicolo",
};

type StockActionRequest = {
  type: "receive" | "ship";
  item?: StockItem;
  nonce: number;
} | null;

type MaterialMetricCard = {
  id: string;
  stockItemId: string;
  label?: string;
};

type MetricPreferences = {
  order: WarehouseOrderMetricKey[];
  inventory: WarehouseInventoryMetricKey[];
  materialCards: MaterialMetricCard[];
  /** L8: i riquadri dei controlli bolla/fattura sono già stati proposti a questa scelta. */
  controlliBolle?: boolean;
};

const DEFAULT_ORDER_METRICS: WarehouseOrderMetricKey[] = [
  "overdue",
  "in_magazzino",
  "ordinato",
  "da_ordinare",
];

const DEFAULT_INVENTORY_METRICS: WarehouseInventoryMetricKey[] = [
  "inventory_value",
  "stock_items",
  "low_stock",
  "incoming_7d",
  "non_fatturate",
  "non_tornano",
];

// L8 (07/12/2026): i due controlli bolla/fattura entrano anche nelle scelte già salvate,
// una volta sola; chi poi li toglie non se li ritrova.
const CONTROLLI_BOLLE_METRICS: WarehouseInventoryMetricKey[] = ["non_fatturate", "non_tornano"];

// «Quantità totale», «Materiali critici» e «In esaurimento» tolti il 22/10:
// la prima sommava pezzi, metri e chili; le altre due ripetevano «sotto
// scorta» con altre soglie. Chi li aveva scelti torna ai riquadri di base.
const ALL_INVENTORY_METRICS: WarehouseInventoryMetricKey[] = [
  ...DEFAULT_INVENTORY_METRICS,
  "missing_cost",
];

const DEFAULT_METRIC_PREFERENCES: MetricPreferences = {
  order: DEFAULT_ORDER_METRICS,
  inventory: DEFAULT_INVENTORY_METRICS,
  materialCards: [],
  controlliBolle: true,
};

const ORDER_METRIC_LABELS: Record<WarehouseOrderMetricKey, string> = {
  overdue: "In ritardo",
  in_magazzino: "In magazzino",
  ordinato: "In transito",
  da_ordinare: "Da ordinare",
};

const LocalWarehouseShell = import.meta.env.DEV ? lazy(() => import("../../../dev/magazzino-local/LocalWarehouseShell")) : null;
export default function Warehouse() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const scope = `${effectiveCompany?.id ?? "none"}:${user?.id ?? "none"}`;
  const local = import.meta.env.DEV && typeof window !== "undefined" && ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
    && (new URLSearchParams(window.location.search).get("warehouseLocal") === "1" || sessionStorage.getItem("eic-magazzino-local-preview") === "1");
  if (local && LocalWarehouseShell) return <Suspense fallback={<p className="p-6">{t("Collegamento al Magazzino locale…")}</p>}><LocalWarehouseShell><WarehousePage key={scope} /></LocalWarehouseShell></Suspense>;
  return <WarehousePage key={scope} />;
}

function WarehousePage() {
  const { user } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  // «Gestisci magazzini» (creare, zone, magazzinieri assegnati) è
  // dell'amministratore, come la pagina: agli altri portava ad «Accesso riservato».
  const permissions = usePermissions();
  const gestisceMagazzini = permissions.isAdmin;
  const canViewCosts = permissions.canViewCosts && !permissions.isLoading;
  const [searchParams] = useSearchParams();
  const isReadOnly = searchParams.get("commercialistaMode") === "1" || permissions.isLoading || permissions.solaLettura || !permissions.canEditWarehouse;
  const workflowReadOnly = isReadOnly || !permissions.canEditOrders;
  const {
    items,
    filteredItems,
    filteredGroups,
    purchaseItems, loadingPurchases, purchaseError, reloadPurchases,
    suppliers,
    stockItems,
    isStockLoading,
    isStockError,
    refetchStock,
    uniqueOrders,
    page,
    setPage,
    totalPages,
    totalCount,
    viewMode: viewModeScelto,
    setViewMode,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    orderFilter,
    setOrderFilter,
    supplierFilter,
    setSupplierFilter,
    sectionFilter,
    setSectionFilter,
    warehouseFilter,
    magazzinoMerce,
    setWarehouseFilter,
    groupBy,
    setGroupBy,
    quickFilter,
    setQuickFilter,
    lottoFilter,
    setLottoFilter,
    lotti,
    isLoading,
    isError,
    isUpdating,
    hasActiveFilters,
    handleStatusChange,
    handleMarkAllInstalled,
    handleBatchStatusChange,
    handleBatchSectionChange,
    handleUpdateNotes,
    getSupplierName,
    clearFilters,
    refetch,
    effectiveCompany,
  } = useWarehouseData(canViewCosts, searchParams.has("ordine") && searchParams.get("ordine") !== "all" ? "list" : "stock");
  // i riquadri si contano nel database su tutti i dati, non sulla pagina mostrata
  // L8: arrivata e non fatturata, bolla e fattura che non tornano (di tutta l'azienda).
  const puoControlliBolle = usePuoVedereControlliBolle();
  const bolleNonFatturate = useBolleNonFatturate();
  const discordanzeBolle = useDiscordanzeBolle();
  const controlliBolle = useMemo<ControlliBolleRiepilogo | undefined>(() => {
    if (!puoControlliBolle) return undefined;
    const nf = bolleNonFatturate.data ? [...bolleNonFatturate.data.values()] : [];
    const nt = discordanzeBolle.data ?? [];
    return {
      nonFatturate: bolleNonFatturate.isError ? null : { bolle: nf.length, valore: nf.reduce((s, b) => s + Number(b.valore ?? 0), 0) },
      nonTornano: discordanzeBolle.isError ? null : { righe: nt.length, euro: nt.reduce((s, r) => s + Math.abs(Number(r.differenza_euro ?? 0)), 0) },
      isLoading: bolleNonFatturate.isLoading || discordanzeBolle.isLoading,
    };
  }, [puoControlliBolle, bolleNonFatturate.data, bolleNonFatturate.isError, bolleNonFatturate.isLoading, discordanzeBolle.data, discordanzeBolle.isError, discordanzeBolle.isLoading]);
  // Mobile: lista, da comprare, inventario e movimenti.
  const isMobile = useIsMobile();
  // «Scadenze» non ha più una scheda: apre le giacenze. Stessa regola di
  // vistaEffettiva(), scritta qui perché il React Compiler non perda la
  // memoizzazione del resto del componente.
  const vistaScelta: ViewMode = viewModeScelto === "scadenze" ? "stock" : viewModeScelto;
  const viewMode: ViewMode = vistaScelta === "valuation" && !canViewCosts ? "stock" : isMobile && !VISTE_MOBILE.includes(vistaScelta) ? "list" : vistaScelta;
  // I riquadri di «Da preparare» contano la merce delle commesse, gli altri le giacenze: ognuno col suo filtro.
  const { data: riepilogo, isLoading: riepilogoLoading, isError: riepilogoError, isFetching: riepilogoFetching, refetch: refetchRiepilogo } = useMagazzinoRiepilogo(
    gruppoDi(viewMode) === "preparare" ? magazzinoMerce : warehouseFilter ?? null);
  const daLavorare = riepilogo?.righe.da_lavorare?.n ?? 0, urgenti = riepilogo?.righe.urgenti?.n ?? 0;
  // Tornando a un gruppo si ritrova la sotto-vista lasciata.
  const ultimePerGruppo = useRef<Partial<Record<GruppoMagazzino, ViewMode>>>({});

  const { sections } = useWarehouseSections();
  const {
    warehouses,
    isLoading: warehousesLoading,
  } = useWarehouses(true);
  const piuMagazzini = usePostoRicordato(`magazzini:${effectiveCompany?.id ?? ""}`, warehousesLoading ? undefined : warehouses.length > 1);
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const { data: tuttiSottoScorta = [] } = useLowStockAlerts(effectiveCompany?.id ?? null);
  // Con un magazzino scelto il riquadro «sotto scorta» conta solo i suoi
  // articoli: banner e riordino lo stesso (prima dicevano 7 contro 2).
  const articoliDelMagazzino = useMemo(
    () => (warehouseFilter ? new Set(stockItems.filter((i) => i.warehouse_id === warehouseFilter).map((i) => i.id)) : null),
    [stockItems, warehouseFilter],
  );
  const lowStockAlerts = useMemo(
    () => (articoliDelMagazzino ? tuttiSottoScorta.filter((a) => articoliDelMagazzino.has(a.stock_item_id)) : tuttiSottoScorta),
    [tuttiSottoScorta, articoliDelMagazzino],
  );
  const [reorderOpen, setReorderOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [contaOpen, setContaOpen] = useState(false);
  const [rimanenzeOpen, setRimanenzeOpen] = useState(false);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [serialsSheetOpen, setSerialsSheetOpen] = useState(false);
  const [stockMetricFilter, setStockMetricFilter] = useState<InventoryFilter>(() => searchParams.get("scorta") === "minima" ? "low_stock" : "all");
  const [stockActionRequest, setStockActionRequest] = useState<StockActionRequest>(null);
  // «Registra arrivo merce» passa sempre dalla domanda «di quale ordine è?»:
  // il carico libero resta, ma come seconda scelta dichiarata.
  const clearStockAction = useCallback(() => setStockActionRequest(null), []);
  const [arrivoChooserOpen, setArrivoChooserOpen] = useState(false);
  const [arrivalItem, setArrivalItem] = useState<StockItem | undefined>();
  const [arrivoOdaId, setArrivoOdaId] = useState<string | null>(null);
  const [metricsDialogOpen, setMetricsDialogOpen] = useState(false);
  const [prelievoSettingsOpen, setPrelievoSettingsOpen] = useState(false);
  const [selectedMaterialMetricId, setSelectedMaterialMetricId] = useState<string>("");
  const legacyMetricKey = effectiveCompany?.id
    ? `warehouse-metric-preferences:${effectiveCompany.id}`
    : null;

  const metricStorageKey = legacyMetricKey && user?.id ? `${legacyMetricKey}:${user.id}` : null;
  const permittedMetrics = ALL_INVENTORY_METRICS.filter(key => {
    if (CONTROLLI_BOLLE_METRICS.includes(key)) return puoControlliBolle;
    return canViewCosts || (key !== "inventory_value" && key !== "missing_cost");
  });
  const [metricPreferences, setMetricPreferences] = useScopedStorage<MetricPreferences>(metricStorageKey, DEFAULT_METRIC_PREFERENCES, (raw) => {
      const parsed = JSON.parse(raw) as Partial<MetricPreferences>;
      return {
        order: parsed.order?.filter((key): key is WarehouseOrderMetricKey =>
          DEFAULT_ORDER_METRICS.includes(key as WarehouseOrderMetricKey),
        ) ?? DEFAULT_ORDER_METRICS,
        inventory: (() => {
          const scelti = parsed.inventory?.filter((key): key is WarehouseInventoryMetricKey =>
            ALL_INVENTORY_METRICS.includes(key as WarehouseInventoryMetricKey),
          );
          // chi aveva scelto solo riquadri tolti non deve ritrovarsi senza numeri
          if (parsed.inventory?.length === 0 && parsed.controlliBolle) return [];
          if (!scelti || scelti.length === 0) return DEFAULT_INVENTORY_METRICS;
          return parsed.controlliBolle ? scelti : [...scelti, ...CONTROLLI_BOLLE_METRICS.filter((k) => !scelti.includes(k))];
        })(),
        materialCards: Array.isArray(parsed.materialCards) ? parsed.materialCards : [],
        controlliBolle: true,
      };
  }, undefined, legacyMetricKey ?? undefined);

  const materialMetricCards = useMemo(
    () =>
      metricPreferences.materialCards
        .map((card) => {
          const item = stockItems.find((stockItem) => stockItem.id === card.stockItemId && (!warehouseFilter || stockItem.warehouse_id === warehouseFilter));
          return item ? { ...card, item } : null;
        })
        .filter((card): card is MaterialMetricCard & { item: NonNullable<typeof stockItems[number]> } => Boolean(card)),
    [metricPreferences.materialCards, stockItems, warehouseFilter],
  );

  // Multi-selection state for order items DnD
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [draggingItem, setDraggingItem] = useState<WarehouseItem | null>(null);

  const toggleItemSelection = useCallback((itemId: string) => {
    setSelectedItemIds(prev => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }, [setSelectedItemIds]);

  // Le query a freddo restituiscono array vuoti con identità diversa: il
  // perimetro dipende dalle righe visibili, non dall’identità dell’array.
  const selectionScope = JSON.stringify([effectiveCompany?.id, warehouseFilter, page, viewMode, workflowReadOnly, filteredItems.map((item) => item.id)]);
  const [previousSelectionScope, setPreviousSelectionScope] = useState(selectionScope);
  if (previousSelectionScope !== selectionScope) {
    setPreviousSelectionScope(selectionScope);
    setSelectedItemIds(new Set());
    setDraggingItem(null);
  }

  // DnD sensors
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const item = filteredItems.find(i => i.id === event.active.id);
    if (item) setDraggingItem(item);
  }, [filteredItems]);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setDraggingItem(null);
    if (workflowReadOnly) return;
    const { active, over } = event;
    if (!over) return;

    const itemId = active.id as string;

    // Check if dropped on a map section
    const sectionId = over.data.current?.sectionId as string | undefined;
    if (sectionId) {
      const idsToMove = selectedItemIds.has(itemId) && selectedItemIds.size > 1
        ? Array.from(selectedItemIds)
        : [itemId];
      const resolvedSectionId = sectionId === "__none__" ? null : sectionId;
      handleBatchSectionChange(idsToMove, resolvedSectionId);
      setSelectedItemIds(new Set());
      return;
    }

    // Check if dropped on a kanban status column
    const newStatus = over.id as string;
    if (WAREHOUSE_ORDER_STATUSES.includes(newStatus as OrderItemStatus)) {
      const item = filteredItems.find(i => i.id === itemId);
      if (item && item.status !== newStatus) {
        handleStatusChange(itemId, newStatus as OrderItemStatus);
      }
    }
  }, [workflowReadOnly, selectedItemIds, setSelectedItemIds, handleBatchSectionChange, filteredItems, handleStatusChange]);

  // M9 — wrapper single-item per il dropdown sezione mobile
  const handleSingleSectionChange = useCallback((itemId: string, sectionId: string | null) => {
    handleBatchSectionChange([itemId], sectionId);
  }, [handleBatchSectionChange]);

  const readonlyWarehouseAction = useCallback(() => {
    // Modalita commercialista: il magazzino e' consultabile ma non modificabile.
  }, []);

  const apriArrivoMerce = (item?: StockItem) => { if (!isReadOnly) { setArrivalItem(item); setArrivoChooserOpen(true); } };
  useApriDaIndirizzo("arrivo", !isReadOnly && !isScopriPlan, () => apriArrivoMerce());
  if (isScopriPlan) return <UpgradeScopriWall type="magazzino" inline />;

  if (!effectiveCompany) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        {t("Seleziona un'azienda per visualizzare il magazzino.")}
      </div>
    );
  }

  const gruppoAttivo = gruppoDi(viewMode);
  const gruppi = gruppiVisibili(isMobile).map((g) => ({ ...g, viste: g.viste.filter((v) => canViewCosts || v.key !== "valuation") }));

  const isWorkflowView = viewMode === "list" || viewMode === "kanban" || viewMode === "calendar";

  // ─── Filtro attivo per WarehouseStats cards cliccabili ───
  // Le KPI cards sono cliccabili e applicano filtro: status (in_magazzino/ordinato/da_ordinare)
  // o quick (overdue). Lo derivo dallo stato esistente per evitare duplicazione.
  const activeStatsFilter: import("@/components/warehouse/WarehouseStats").WarehouseStatsFilter =
    quickFilter === "overdue"
      ? { kind: "quick", value: "overdue" }
      : statusFilter === "in_magazzino" || statusFilter === "ordinato" || statusFilter === "da_ordinare"
        ? { kind: "status", value: statusFilter as OrderItemStatus }
        : { kind: "all" };

  const handleStatsCardClick = (next: import("@/components/warehouse/WarehouseStats").WarehouseStatsFilter) => {
    // Le KPI workflow sono sempre visibili anche in modalità inventario.
    // Se l'utente clicca da inventario → forziamo lo switch a workflow,
    // altrimenti il filtro non avrebbe nessun effetto visibile.
    if (!isWorkflowView) setViewMode("list");
    if (next.kind === "all") {
      setQuickFilter("all");
      setStatusFilter("all");
      return;
    }
    if (next.kind === "quick") {
      setStatusFilter("all");
      setQuickFilter(next.value);
      return;
    }
    if (next.kind === "status") {
      setQuickFilter("all");
      setStatusFilter(next.value);
    }
  };



  const openStockAction = (type: "receive" | "ship", item?: StockItem) => {
    if (isReadOnly) return;
    setViewMode("stock");
    setStockActionRequest({ type, item, nonce: Date.now() });
  };

  const handleViewModeChange = (value: string) => {
    const nextViewMode = value as ViewMode;
    setViewMode(nextViewMode);
    ultimePerGruppo.current = { ...ultimePerGruppo.current, [gruppoDi(nextViewMode)]: nextViewMode };
    if (nextViewMode === "stock") {
      setStockMetricFilter("all");
      setStockActionRequest(null);
    }
  };

  const handleGruppoChange = (value: string) => {
    handleViewModeChange(vistaDelGruppo(value as GruppoMagazzino, ultimePerGruppo.current, isMobile));
  };

  // Ogni numero apre l'elenco corrispondente; il riordino resta un'azione esplicita.
  const handleInventoryCardClick = (key: WarehouseInventoryMetricKey) => {
    // i controlli bolla/fattura si guardano sull'elenco dei DDT, già filtrato
    if (key === "non_fatturate" || key === "non_tornano") {
      navigate(`/azienda/ordini?tab=ddt&ddt_focus=${key}`);
      return;
    }
    setStockMetricFilter(viewMode === "stock" && stockMetricFilter === key ? "all" : key);
    setViewMode("stock");
  };

  const toggleOrderMetric = (key: WarehouseOrderMetricKey) => {
    setMetricPreferences((current) => {
      const next = current.order.includes(key)
        ? current.order.filter((item) => item !== key)
        : [...current.order, key];
      return { ...current, order: next };
    });
  };

  const toggleInventoryMetric = (key: WarehouseInventoryMetricKey) => {
    setMetricPreferences((current) => {
      const next = current.inventory.includes(key)
        ? current.inventory.filter((item) => item !== key)
        : [...current.inventory, key];
      return { ...current, inventory: next };
    });
  };

  const addMaterialMetricCard = () => {
    if (!selectedMaterialMetricId) return;
    setMetricPreferences((current) => {
      if (current.materialCards.some((card) => card.stockItemId === selectedMaterialMetricId)) return current;
      const id = globalThis.crypto?.randomUUID?.() ?? `${selectedMaterialMetricId}-${Date.now()}`;
      return {
        ...current,
        materialCards: [...current.materialCards, { id, stockItemId: selectedMaterialMetricId }],
      };
    });
    setSelectedMaterialMetricId("");
  };

  const removeMaterialMetricCard = (cardId: string) => {
    setMetricPreferences((current) => ({
      ...current,
      materialCards: current.materialCards.filter((card) => card.id !== cardId),
    }));
  };

  const resetMetricPreferences = () => {
    setMetricPreferences(DEFAULT_METRIC_PREFERENCES);
    setSelectedMaterialMetricId("");
  };

  const exportDate = format(new Date(), "yyyy-MM-dd");
  const exportCsv = (filename: string, columns: CsvColumn[], rows: Record<string, string>[]) => {
    exportCsvFile(rows, columns, filename);
  };
  const exportJson = (filename: string, payload: unknown) => {
    downloadFile(JSON.stringify(payload, null, 2), filename, "application/json");
  };
  const warehouseNameById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name]));
  const sectionNameById = new Map(sections.map((section) => [section.id, section.name]));
  const formatItemCustomer = (item: { order?: Parameters<typeof clienteDellaMerce>[0] }) => clienteDellaMerce(item.order);
  const orderItemColumns: CsvColumn[] = [
    { key: "articolo", label: "Articolo" },
    { key: "quantita", label: "Quantità" },
    { key: "unita", label: "Unità" },
    { key: "stato", label: "Stato" },
    { key: "fornitore", label: "Fornitore" },
    { key: "commessa", label: "Commessa" },
    { key: "cliente", label: "Cliente" },
    { key: "magazzino_arrivo", label: "Magazzino arrivo" },
    { key: "zona", label: "Zona" },
    ...(canViewCosts ? [{ key: "costo", label: "Costo" }] : []),
    { key: "data_lavori", label: "Data lavori" },
    { key: "note", label: "Note" },
  ];
  const mapOrderItemForExport = (item: typeof items[number]) => ({
    articolo: item.name,
    quantita: testoDelNumero(Number(item.quantity ?? 0)),
    unita: item.unita_misura || "pz",
    stato: STATUS_CONFIG[item.status]?.label ?? item.status,
    fornitore: getSupplierName(item.supplier_id) ?? "",
    commessa: item.order.order_code ?? "",
    cliente: formatItemCustomer(item),
    magazzino_arrivo: item.destination_warehouse_id ? warehouseNameById.get(item.destination_warehouse_id) ?? "" : "",
    zona: item.section_id ? sectionNameById.get(item.section_id) ?? "" : "",
    costo: canViewCosts && item.purchase_price != null ? testoDelNumero(Number(item.purchase_price)) : "",
    data_lavori: item.order.expected_date ?? item.order.work_start_date ?? "",
    note: item.notes ?? "",
  });
  const exportWorkflowCsv = () => {
    exportCsv(`magazzino_commesse_${exportDate}.csv`, orderItemColumns, filteredItems.map(mapOrderItemForExport));
  };
  const exportPurchasesCsv = () => {
    exportCsv(`magazzino_lista_acquisti_${exportDate}.csv`, orderItemColumns, purchaseItems.map(mapOrderItemForExport));
  };
  const exportInventoryCsv = () => {
    exportCsv(
      `magazzino_inventario_${exportDate}.csv`,
      [
        { key: "articolo", label: "Articolo" },
        { key: "quantita", label: "Quantità" },
        ...(canViewCosts ? [{ key: "costo_unitario", label: "Costo unitario" }, { key: "iva", label: "IVA" }, { key: "valore", label: "Valore" }] : []),
        { key: "fornitore", label: "Fornitore" },
        { key: "magazzino", label: "Magazzino" },
        { key: "zona", label: "Zona" },
        { key: "soglia", label: "Soglia minima" },
        { key: "barcode", label: "Barcode" },
        { key: "codice_interno", label: "Codice interno" },
      ],
      // il magazzino scelto in testata, come i riquadri: prima uscivano tutti
      stockItems.filter((item) => !warehouseFilter || item.warehouse_id === warehouseFilter).map((item) => ({
        articolo: item.name,
        quantita: testoDelNumero(Number(item.quantity ?? 0)),
        costo_unitario: canViewCosts ? testoDelNumero(Number(item.unit_cost ?? 0)) : "",
        iva: item.vat_rate != null ? `${item.vat_rate}%` : "",
        valore: canViewCosts ? testoDelNumero(Math.round((item.quantity ?? 0) * (item.unit_cost ?? 0) * 100) / 100) : "",
        fornitore: getSupplierName(item.supplier_id) ?? "",
        magazzino: item.warehouse_id ? warehouseNameById.get(item.warehouse_id) ?? "" : "",
        zona: item.section_id ? sectionNameById.get(item.section_id) ?? "" : "",
        soglia: testoDelNumero(Number(item.min_stock_level ?? 0)),
        barcode: item.barcode ?? "",
        codice_interno: item.internal_code ?? "",
      })),
    );
  };
  const exportWarehousesCsv = () => {
    exportCsv(
      `magazzino_depositi_zone_${exportDate}.csv`,
      [
        { key: "tipo", label: "Tipo record" },
        { key: "nome", label: "Nome" },
        { key: "categoria", label: "Categoria" },
        { key: "indirizzo", label: "Indirizzo" },
        { key: "descrizione", label: "Descrizione" },
        { key: "stato", label: "Stato" },
      ],
      [
        ...warehouses.map((warehouse) => ({
          tipo: "Magazzino",
          nome: warehouse.name,
          categoria: WAREHOUSE_TYPE_LABEL[warehouse.type] ?? warehouse.type,
          indirizzo: [warehouse.address, warehouse.city, warehouse.province].filter(Boolean).join(", "),
          descrizione: warehouse.notes ?? "",
          stato: warehouse.is_active ? "Attivo" : "Disattivato",
        })),
        ...sections.map((section) => ({
          tipo: "Zona",
          nome: section.name,
          categoria: "Zona operativa",
          indirizzo: "",
          descrizione: section.description ?? "",
          stato: "Attiva",
        })),
      ],
    );
  };
  const exportDocumentsManifest = () => {
    exportJson(`magazzino_documenti_ddt_manifest_${exportDate}.json`, {
      generated_at: new Date().toISOString(),
      scope: warehouseFilter ? warehouseNameById.get(warehouseFilter) : "Tutti i magazzini",
      note: "Manifest per documenti di magazzino: bolle, foto ricezione, allegati commessa e riferimenti ordine.",
      linked_orders: uniqueOrders,
      ddt_related_items: items
        .filter((item) => item.status === "in_arrivo" || item.status === "in_magazzino")
        .map(mapOrderItemForExport),
    });
  };
  const exportCompletePackage = () => {
    exportJson(`magazzino_export_completo_${exportDate}.json`, {
      generated_at: new Date().toISOString(),
      company: effectiveCompany?.name,
      filters: {
        warehouse: warehouseFilter ? warehouseNameById.get(warehouseFilter) : "Tutti",
        searchQuery,
        statusFilter,
        orderFilter,
        supplierFilter,
        sectionFilter,
        quickFilter,
      },
      commesse: filteredItems.map(mapOrderItemForExport),
      lista_acquisti: purchaseItems.map(mapOrderItemForExport),
      inventario: stockItems.filter((item) => !warehouseFilter || item.warehouse_id === warehouseFilter).map((item) => canViewCosts ? item : { ...item, unit_cost: undefined, vat_rate: undefined }),
      magazzini: warehouses,
      zone: sections,
      documenti_manifest: {
        linked_orders: uniqueOrders,
        ddt_related_count: items.filter((item) => item.status === "in_arrivo" || item.status === "in_magazzino").length,
      },
    });
  };

  const warehouseSelect = (
              <Select
                value={warehouseFilter ?? "__all__"}
                onValueChange={(value) => setWarehouseFilter(value === "__all__" ? null : value)}
                disabled={warehousesLoading}
              >
                <SelectTrigger aria-label={t("Filtra per magazzino")} className="h-8 w-full min-w-0 text-xs max-sm:h-9 sm:w-[240px]">
                  {/* Chiuso basta il nome: «predefinito» e il tipo si leggono nell'elenco. */}
                  <SelectValue placeholder={t("Scegli magazzino")}>
                    {warehouseFilter ? warehouses.find((w) => w.id === warehouseFilter)?.name : t("Tutti i magazzini")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">
                    {t("Tutti i magazzini")}
                  </SelectItem>
                  {warehouses.map((warehouse) => (
                    <SelectItem key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                      {warehouse.is_default ? ` ${t("· predefinito")}` : ""}
                      {" · "}
                      {t(WAREHOUSE_TYPE_LABEL[warehouse.type] ?? warehouse.type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
  );
  // I comandi stanno in testata, uguali in tutte le viste (23/12/2026: erano in fondo alla riga dei filtri).
  const puoVedereFabbisogno = permissions.canViewOrders || permissions.canManagePurchasing;
  const pulsanteCarica = isReadOnly ? null : (evidenza: boolean) => (
    <Button size="sm" variant={evidenza ? "default" : "outline"} className={cn(evidenza ? BOTTONE_NUOVO : BOTTONE_SECONDARIO, !evidenza && "max-sm:hidden")} onClick={() => apriArrivoMerce()} aria-label={t("Carica merce")}><ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />{t("Carica")}</Button>
  );
  const warehouseActions = (
    <>
      {puoVedereFabbisogno && <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-lg:hidden")} onClick={() => navigate("/azienda/fabbisogno-materiali")}><Package aria-hidden="true" />{t("Fabbisogno materiali")}</Button>}
      {isReadOnly ? <Badge variant="outline" className="h-8 px-2.5">{t("Sola lettura")}</Badge> : <>
        <Button size="sm" className={BOTTONE_SECONDARIO} variant="outline" onClick={() => openStockAction("ship")} aria-label={t("Preleva merce")}><ArrowUpFromLine aria-hidden="true" />{t("Preleva")}</Button>
        {/* «Reso» sta in «Altre azioni» sotto i 1536px. */}
        {permissions.canEditOrders && <Button size="sm" className={cn(BOTTONE_SECONDARIO, "max-2xl:hidden")} variant="outline" onClick={() => setReturnOpen(true)} aria-label={t("Reso da cantiere")}><Undo2 aria-hidden="true" />{t("Reso")}</Button>}
      </>}
    </>
  );
  const magazzinoScelto = warehouses.find((w) => w.id === warehouseFilter);
  const vociMagazzino: VoceAltre[] = [
    ...(puoVedereFabbisogno ? [{ etichetta: t("Fabbisogno materiali"), icona: Package, onSelect: () => navigate("/azienda/fabbisogno-materiali"), classe: "lg:hidden" }] : []),
    ...(!isReadOnly && permissions.canEditOrders ? [{ etichetta: t("Reso da cantiere"), icona: Undo2, onSelect: () => setReturnOpen(true), classe: "2xl:hidden" }] : []),
    ...(!isReadOnly ? [{ etichetta: t("Trasferisci tra magazzini"), icona: ArrowLeftRight, onSelect: () => setTransferOpen(true) }] : []),
    ...(!isReadOnly ? [{ etichetta: t("Conta del magazzino"), icona: ClipboardCheck, onSelect: () => setContaOpen(true) }] : []),
    { etichetta: t("Rimanenze a una data"), icona: FileText, onSelect: () => setRimanenzeOpen(true) },
    ...(!isReadOnly && gestisceMagazzini ? [{ etichetta: t("Gestisci magazzini"), icona: SettingsIcon, onSelect: () => navigate("/azienda/magazzino/gestione") }] : []),
    ...(!isReadOnly ? [
      { etichetta: `${t("Riordina sotto scorta")}${lowStockAlerts.length > 0 ? ` (${lowStockAlerts.length})` : ""}`, icona: ShoppingCart, onSelect: () => setReorderOpen(true), disabled: lowStockAlerts.length === 0 },
      { etichetta: t("Impostazioni prelievi dal cantiere"), icona: Settings2, onSelect: () => setPrelievoSettingsOpen(true) },
    ] : []),
    { etichetta: t("Personalizza i riquadri"), icona: Settings2, onSelect: () => setMetricsDialogOpen(true) },
  ];
  // Le esportazioni sono lavoro da scrivania: da telefono non ci sono.
  const esportazioni = <>
                  <DropdownMenuSeparator />
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Download className="h-4 w-4 mr-2" />
                      {t("Esporta")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-64">
                  <DropdownMenuItem onClick={exportWorkflowCsv}>
                    <List className="h-4 w-4 mr-2" />
                    {t("Lista commesse CSV")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={exportPurchasesCsv}>
                    <ShoppingCart className="h-4 w-4 mr-2" />
                    {t("Lista acquisti CSV")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={exportInventoryCsv} disabled={isStockLoading || isStockError}>
                    <Package className="h-4 w-4 mr-2" />
                    {t("Inventario del magazzino CSV")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={exportWarehousesCsv}>
                    <WarehouseIcon className="h-4 w-4 mr-2" />
                    {t("Magazzini e zone CSV")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={exportDocumentsManifest}>
                    <FileText className="h-4 w-4 mr-2" />
                    {t("Documenti e bolle JSON")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={exportCompletePackage} disabled={isStockLoading || isStockError || loadingPurchases || purchaseError}>
                    <Download className="h-4 w-4 mr-2" />
                    {t("Pacchetto completo JSON")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => window.print()}>
                    <Printer className="h-4 w-4 mr-2" />
                    {t("Stampa lista")}
                  </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </>;
  const comandiComuni = <>
    {warehouseActions}
    <MenuAltre etichetta={t("Altre azioni del magazzino")} voci={vociMagazzino} larghezza="w-64">{esportazioni}</MenuAltre>
  </>;
  // Nelle viste con un'azione propria (nuovo lotto, nuovo acquisto) l'arancione è di quella.
  const comandiConCarica = <>{pulsanteCarica?.(false)}{comandiComuni}</>;
  const sottoViste = <MagazzinoVisteSwitch gruppi={gruppi} gruppoAttivo={gruppoAttivo} vista={viewMode} onVista={handleViewModeChange} />;
  // Queste viste hanno i loro numeri: quelli del magazzino non si ripetono.
  const numeriPropri = viewMode === "purchase_list" || viewMode === "valuation" || viewMode === "movements";
  const comandiPropri = viewMode === "stock" || viewMode === "lotti" || viewMode === "purchase_list" || viewMode === "ddt";
  const giacenzeScelte: WarehouseMetricCard[] = !isStockLoading && !isStockError ? materialMetricCards.map((card) => {
    const quantity = Number(card.item.quantity ?? 0);
    const unitCost = Number(card.item.unit_cost ?? 0);
    return { key: card.id, accent: "blue", label: card.label || card.item.name, value: String(quantity),
      hint: canViewCosts && unitCost > 0 ? t("{valore} valore", { valore: formatCurrency(quantity * unitCost) }) : t("giacenza fisica") };
  }) : [];
  const filtriAvanzati = [statusFilter, orderFilter, supplierFilter, sectionFilter, lottoFilter].filter((valore) => valore !== "all").length;
  const filtriVeloci = [
    { id: "all", nome: t("Tutti") },
    { id: "active", nome: t("Da lavorare"), n: daLavorare },
    { id: "urgent", nome: t("Urgenti"), n: urgenti },
    { id: "thisWeek", nome: t("Questa settimana") },
    { id: "nextWeek", nome: t("Prossima settimana") },
  ] as const;

  return (
    <PaginaAzienda
      titolo={t("Magazzino")}
      icona={WarehouseIcon}
      accanto={(!isMobile || piuMagazzini || warehouseFilter) ? warehouseSelect : undefined}
      schede={{
        label: t("Magazzino"),
        voci: gruppi.map((g) => ({ id: g.key, label: t(g.label), icon: ICONE_GRUPPI[g.key] })),
        scelta: gruppoAttivo,
        onCambia: handleGruppoChange,
      }}
      className="print:space-y-4"
    >
      {!comandiPropri && <ComandiPagina azioni={comandiComuni} nuovo={pulsanteCarica?.(true)} />}
      <WarehousePendingOperations />
      {riepilogoFetching && <span role="status" className="sr-only">{t("Aggiornamento del riepilogo…")}</span>}

      {/* Print header */}
      <div className="hidden print:block">
        <h1 className="text-2xl font-bold">{t("Magazzino - {name}", { name: String(effectiveCompany.name ?? "") })}</h1>
        <p className="text-sm text-muted-foreground">{t("Generato il {valore}", { valore: format(new Date(), "dd MMMM yyyy", { locale: dateFnsCampo() }) })}</p>
      </div>

      {/* Error state */}
      {isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("Errore di caricamento")}</AlertTitle>
          <AlertDescription className="flex items-center justify-between">
            <span>{t("Impossibile caricare i dati del magazzino.")}</span>
            <Button variant="outline" size="sm" onClick={refetch} className="ml-4">
              <RefreshCw className="h-4 w-4" />
              {t("Riprova")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {isStockError && <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertTitle>{t("Inventario non disponibile")}</AlertTitle><AlertDescription>{t("Articoli ed esportazione dell’inventario non sono aggiornati.")} <Button variant="outline" size="sm" onClick={() => void refetchStock()}>{t("Riprova inventario")}</Button></AlertDescription></Alert>}

      {!numeriPropri && <div className="space-y-3 print:hidden">
        {riepilogoError && <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {t("Riepilogo non aggiornato")}
          <Button variant="outline" size="sm" onClick={() => void refetchRiepilogo()}>{t("Riprova riepilogo")}</Button>
        </p>}
        {/* Senza dati restano solo l'errore e «Riprova»: i numeri in attesa per sempre sembrerebbero in arrivo. */}
        {riepilogoError && !riepilogo ? null : gruppoAttivo === "preparare" ? (
          <WarehouseStats riepilogo={riepilogo?.righe} activeFilter={activeStatsFilter} onCardClick={handleStatsCardClick} isLoading={riepilogoLoading} canViewCosts={canViewCosts} visibleCards={metricPreferences.order} altri={giacenzeScelte} />
        ) : (
          <WarehouseInventoryStats riepilogo={riepilogo} visibleCards={metricPreferences.inventory} onCardClick={handleInventoryCardClick} activeKey={viewMode === "stock" && stockMetricFilter !== "all" ? stockMetricFilter : null} isLoading={riepilogoLoading} canViewCosts={canViewCosts} controlli={controlliBolle} altri={giacenzeScelte} />
        )}
      </div>}
      <div className="space-y-2 empty:hidden print:hidden">
        {!isReadOnly && <PrelieviCampoCard />}
        <AcquistiCampoCard />
        <RigheDaAbbinareCard />
      </div>

      <Dialog open={prelievoSettingsOpen} onOpenChange={setPrelievoSettingsOpen}>
        <DialogContent><DialogHeader><DialogTitle>{t("Prelievi dal cantiere")}</DialogTitle><DialogDescription>{t("Scegli se le richieste di materiale devono essere approvate dall’ufficio.")}</DialogDescription></DialogHeader>{!isReadOnly && <ImpostazionePrelievoCampo />}</DialogContent>
      </Dialog>

      <Dialog open={metricsDialogOpen} onOpenChange={setMetricsDialogOpen}>
        <DialogContent struttura="scorrevole" className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("Personalizza card magazzino")}</DialogTitle>
            <DialogDescription>
              {t("Mostra solo le metriche utili e aggiungi card dedicate alla giacenza dei singoli materiali.")}
            </DialogDescription>
          </DialogHeader>

          <InventoryPresets permitted={permittedMetrics} selected={metricPreferences.inventory}
            onChange={inventory => setMetricPreferences(current => ({ ...current, inventory }))} />

          <div className="grid gap-5 py-2 lg:grid-cols-2">
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">{t("Workflow commesse")}</h3>
                <p className="text-xs text-muted-foreground">{t("Card cliccabili che filtrano le commesse.")}</p>
              </div>
              <div className="space-y-2">
                {DEFAULT_ORDER_METRICS.map((metric) => (
                  <Label key={metric} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm sm:min-h-9">
                    <Checkbox
                      checked={metricPreferences.order.includes(metric)}
                      onCheckedChange={() => toggleOrderMetric(metric)}
                    />
                    <span>{t(ORDER_METRIC_LABELS[metric])}</span>
                  </Label>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">{t("Inventario")}</h3>
                <p className="text-xs text-muted-foreground">{t("Metriche sintetiche su giacenze e valore.")}</p>
              </div>
              <div className="space-y-2">
                {permittedMetrics.map((metric) => (
                  <Label key={metric} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm sm:min-h-9">
                    <Checkbox
                      checked={metricPreferences.inventory.includes(metric)}
                      onCheckedChange={() => toggleInventoryMetric(metric)}
                    />
                    <span>{t(INVENTORY_METRIC_LABELS[metric])}</span>
                  </Label>
                ))}
              </div>
            </section>

            <section className="space-y-3 lg:col-span-2">
              <div>
                <h3 className="text-sm font-semibold">{t("Card materiali")}</h3>
                <p className="text-xs text-muted-foreground">{t("Aggiungi una card per controllare la giacenza di un materiale preciso.")}</p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                  value={selectedMaterialMetricId}
                  onValueChange={setSelectedMaterialMetricId}
                  disabled={stockItems.length === 0}
                >
                  <SelectTrigger className="min-w-0 flex-1">
                    <SelectValue placeholder={t("Scegli materiale")} />
                  </SelectTrigger>
                  <SelectContent>
                    {stockItems.map((item) => (
                      <SelectItem
                        key={item.id}
                        value={item.id}
                        disabled={metricPreferences.materialCards.some((card) => card.stockItemId === item.id)}
                      >
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  onClick={addMaterialMetricCard}
                  disabled={!selectedMaterialMetricId}
                  className="gap-2"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t("Aggiungi card")}
                </Button>
              </div>

              {materialMetricCards.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {materialMetricCards.map((card) => (
                    <div key={card.id} className="flex items-center justify-between gap-3 rounded-md border p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{card.item.name}</p>
                        <p className="text-xs text-muted-foreground">{t("Giacenza: {valore}", { valore: Number(card.item.quantity ?? 0) })}</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeMaterialMetricCard(card.id)}
                        aria-label={t("Rimuovi card {name}", { name: String(card.item.name ?? "") })}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                  {t("Nessuna card materiale aggiunta.")}
                </div>
              )}
            </section>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="ghost" onClick={resetMetricPreferences}>
              {t("Ripristina riquadri predefiniti")}
            </Button>
            <Button type="button" onClick={() => setMetricsDialogOpen(false)}>
              {t("Fine")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Banner alert lotti scadenza (compatto, dismissible) */}
      <LottiScadenzaAlert compact />

      {/* Ricerca e filtri su una riga, viste a destra: come in Commesse. Le altre viste hanno la loro barra. */}
      {isWorkflowView && <BarraElenco
        className="print:hidden"
        label={t("Cerca articolo")}
        destra={sottoViste}
        sotto={
          <div className="flex gap-1.5 overflow-x-auto scrollbar-none pt-2 sm:hidden" role="group" aria-label={t("Filtri")}>
            {filtriVeloci.map((voce) => (
              <Button key={voce.id} variant="outline" size="sm" aria-pressed={quickFilter === voce.id} onClick={() => setQuickFilter(voce.id)}
                className="tap-compact h-7 shrink-0 gap-1 rounded-full px-3 text-xs font-medium aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 aria-pressed:shadow-none">
                {voce.nome}{"n" in voce && voce.n > 0 && <span className="font-bold tabular-nums">{voce.n}</span>}
              </Button>
            ))}
          </div>
        }
      >
        <div className={RICERCA_ELENCO}>
          <RicercaElenco value={searchQuery} onChange={setSearchQuery} placeholder={t("Cerca articolo...")} label={t("Cerca articolo")} />
        </div>
        <Button variant="outline" size="icon" className="tap-compact h-9 w-9 shrink-0 sm:hidden" onClick={() => setScannerOpen(true)} title={t("Scansiona barcode")} aria-label={t("Scansiona barcode")}>
          <ScanLine className="h-4 w-4" />
        </Button>
        {/* «In ritardo» non c'è: è già un numero cliccabile qui sopra. */}
        <Select value={quickFilter === "overdue" ? "" : quickFilter} onValueChange={(v) => setQuickFilter(v as typeof quickFilter)}>
          <SelectTrigger aria-label={t("Quando")} className="h-8 w-[160px] shrink-0 text-xs max-sm:hidden"><SelectValue placeholder={t("In ritardo")} /></SelectTrigger>
          <SelectContent>
            {filtriVeloci.map((voce) => <SelectItem key={voce.id} value={voce.id}>{voce.nome}{"n" in voce && voce.n > 0 ? ` (${voce.n})` : ""}</SelectItem>)}
          </SelectContent>
        </Select>
        {viewMode === "list" && (
          <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
            <SelectTrigger className="h-8 w-[150px] shrink-0 text-xs max-lg:hidden" aria-label={t("Raggruppa per")}>
              <SelectValue placeholder={t("Raggruppa per")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="order">{t("Per commessa")}</SelectItem>
              <SelectItem value="date">{t("Per data lavori")}</SelectItem>
              <SelectItem value="status">{t("Per stato")}</SelectItem>
              <SelectItem value="supplier">{t("Per fornitore")}</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Button variant="outline" onClick={() => setFiltersSheetOpen(true)} className={cn(BOTTONE_SECONDARIO, "tap-compact shrink-0 max-sm:h-9")} title={t("Apri filtri avanzati")} aria-label={t("Filtri")}>
          <SlidersHorizontal aria-hidden="true" />
          <span className="hidden sm:inline">{t("Filtri")}</span>
          {filtriAvanzati > 0 && <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">{filtriAvanzati}</Badge>}
        </Button>
        <Button variant="outline" onClick={() => setSerialsSheetOpen(true)} className={cn(BOTTONE_SECONDARIO, "shrink-0 max-sm:hidden max-lg:w-8 max-lg:px-0")} title={t("Cerca tra tutti i seriali del magazzino")}>
          <Package aria-hidden="true" />
          <span className="max-lg:sr-only">{t("Seriali")}</span>
        </Button>
      </BarraElenco>}
      {isWorkflowView && <div className="flex flex-wrap items-center gap-2 print:hidden">
        {permissions.canViewOrders && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(orderFilter) &&
          <Button variant="outline" size="sm" asChild className="max-sm:min-h-11">
            <Link to={`/azienda/ordini/${orderFilter}?tab=articoli&vista_materiali=articoli`}>{t("Torna alla commessa")}</Link>
          </Button>}
        <FiltriInUso azzera={clearFilters} filtri={[
          !!searchQuery && [searchQuery, () => setSearchQuery("")],
          orderFilter !== "all" && [uniqueOrders.find(o => o.id === orderFilter)?.code || t("Commessa"), () => setOrderFilter("all")],
          statusFilter !== "all" && [t(STATUS_CONFIG[statusFilter as OrderItemStatus]?.label ?? "Stato"), () => setStatusFilter("all")],
          quickFilter !== "all" && [filtriVeloci.find(f => f.id === quickFilter)?.nome ?? t("In ritardo"), () => setQuickFilter("all")],
          supplierFilter !== "all" && [suppliers.find(s => s.id === supplierFilter)?.name || t("Fornitore"), () => setSupplierFilter("all")],
          sectionFilter !== "all" && [sectionNameById.get(sectionFilter) || t("Zona"), () => setSectionFilter("all")],
          lottoFilter !== "all" && [lotti.find(l => l.id === lottoFilter)?.codice_lotto || t("Lotto"), () => setLottoFilter("all")],
        ]} />
      </div>}

      {/* Sheet filtri avanzati — sidebar destra, dismiss on outside click */}
      <Sheet open={filtersSheetOpen} onOpenChange={setFiltersSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5" />
              {t("Filtri avanzati")}
            </SheetTitle>
            <SheetDescription>
              {t("Filtra gli articoli per stato, ordine, fornitore o zona del magazzino.")}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto space-y-4 py-4">
            {/* Da telefono e tablet non sta nella barra. */}
            {viewMode === "list" && <div className="space-y-2 lg:hidden">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("Raggruppa per")}
              </label>
              <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
                <SelectTrigger aria-label={t("Raggruppa per")}><SelectValue placeholder={t("Raggruppa per")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="order">{t("Per commessa")}</SelectItem>
                  <SelectItem value="date">{t("Per data lavori")}</SelectItem>
                  <SelectItem value="status">{t("Per stato")}</SelectItem>
                  <SelectItem value="supplier">{t("Per fornitore")}</SelectItem>
                </SelectContent>
              </Select>
            </div>}
            <div className="space-y-2">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("Stato")}
              </label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Stato")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
                  {Object.entries(STATUS_CONFIG).map(([status, config]) => (
                    <SelectItem key={status} value={status}>
                      {t(config.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("Ordine")}
              </label>
              <Select value={orderFilter} onValueChange={setOrderFilter}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Ordine")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutti gli ordini")}</SelectItem>
                  {uniqueOrders.map((order) => (
                    <SelectItem key={order.id} value={order.id}>
                      {order.code} - {order.customer}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("Fornitore")}
              </label>
              <Select value={supplierFilter} onValueChange={setSupplierFilter}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Fornitore")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutti i fornitori")}</SelectItem>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {sections.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t("Zona magazzino")}
                </label>
                <Select value={sectionFilter} onValueChange={setSectionFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Zona")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutte le zone")}</SelectItem>
                    <SelectItem value="__none__">{t("Nessuna zona")}</SelectItem>
                    {sections.map((section) => (
                      <SelectItem key={section.id} value={section.id}>
                        {section.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Filtro lotto: mostrato solo se ci sono lotti registrati per la
                company. Utile per fotovoltaico/impiantistica → "mostrami solo
                gli articoli del bancale ricevuto a giugno (LOT-2026-0042)". */}
            {lotti.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t("Lotto / Bancale")}
                </label>
                <Select value={lottoFilter} onValueChange={setLottoFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Lotto")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti i lotti")}</SelectItem>
                    {lotti.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.codice_lotto}
                        {l.descrizione ? ` · ${l.descrizione}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <SheetFooter className="flex-row gap-2 sm:flex-row sm:gap-2">
            <Button
              variant="outline"
              onClick={() => {
                clearFilters();
                setFiltersSheetOpen(false);
              }}
              disabled={!hasActiveFilters}
              className="flex-1"
            >
              <X className="h-4 w-4" />
              {t("Pulisci tutto")}
            </Button>
            <Button onClick={() => setFiltersSheetOpen(false)} className="flex-1">
              {t("Applica")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Content based on view mode */}
      {viewMode === "purchase_list" ? (
        purchaseError || isStockError ? (
          <Alert variant="destructive"><AlertDescription>{t("Dati non disponibili")} <Button variant="outline" size="sm"
            onClick={() => { void reloadPurchases(); void refetchStock(); }}>{t("Riprova")}</Button></AlertDescription></Alert>
        ) : loadingPurchases || isStockLoading ? <p role="status">{t("Caricamento…")}</p> :
        <WarehousePurchaseListTab
          companyId={effectiveCompany.id}
          items={purchaseItems}
          onReorder={!isReadOnly && permissions.canManagePurchasing ? () => setReorderOpen(true) : undefined}
          stockItems={stockItems}
          suppliers={suppliers}
          warehouseFilter={warehouseFilter}
          onStatusChange={workflowReadOnly ? readonlyWarehouseAction : handleStatusChange}
          onRegisterArrival={isReadOnly ? readonlyWarehouseAction : apriArrivoMerce}
          readOnly={isReadOnly}
          comandi={comandiConCarica}
          sottoViste={sottoViste}
        />
      ) : viewMode === "ddt" ? (
        <WarehouseDDTTab warehouseFilter={warehouseFilter} onRegisterArrival={isReadOnly ? undefined : apriArrivoMerce} comandi={comandiComuni} nuovo={pulsanteCarica?.(true)} sottoViste={sottoViste} />
      ) : viewMode === "uscite" ? (
        <WarehouseUsciteTab warehouseFilter={warehouseFilter} readOnly={isReadOnly} sottoViste={sottoViste} />
      ) : viewMode === "lotti" ? (
        <WarehouseLottiTab readOnly={isReadOnly} comandi={isReadOnly ? comandiComuni : comandiConCarica} sottoViste={sottoViste} />
      ) : viewMode === "valuation" ? (
        <WarehouseValorizzazionePanel warehouseId={warehouseFilter ?? null} magazzino={magazzinoScelto ? { id: magazzinoScelto.id, nome: magazzinoScelto.name } : null} sottoViste={sottoViste} />
      ) : viewMode === "ritiri" ? (
        <RitiriDalCantiere sottoViste={sottoViste} />
      ) : viewMode === "movements" ? (
        <WarehouseMovementsTab companyId={effectiveCompany.id} warehouseFilter={warehouseFilter} sottoViste={sottoViste} />
      ) : viewMode === "stock" ? (
          <WarehouseStockTab
            key={`${effectiveCompany.id}:${warehouseFilter ?? "all"}`}
            warehouseFilter={warehouseFilter}
            primaryActions={warehouseActions}
            nuovo={pulsanteCarica?.(true)}
            sottoViste={sottoViste}
            altreVoci={vociMagazzino}
            esportazioni={esportazioni}
            onReorder={isReadOnly ? undefined : () => setReorderOpen(true)}
            actionRequest={stockActionRequest}
            onActionHandled={clearStockAction}
            onRegisterArrival={apriArrivoMerce}
            showMovementActions={false}
            metricFilter={stockMetricFilter}
            onMetricFilterChange={setStockMetricFilter}
            readOnly={isReadOnly}
          />
      ) : isLoading ? (
        <div
          className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          <span className="text-sm">{t("Caricamento articoli…")}</span>
        </div>
      ) : isError ? null : filteredItems.length === 0 && !hasActiveFilters ? (
        <PaginaVuota icona={Package} azione={!isReadOnly && <Button variant="outline" size="sm" onClick={() => apriArrivoMerce()}>{t("Carica la prima merce")}</Button>}>
          {t("Qui vedi cosa hai in magazzino, dove sta e cosa sta finendo.")}
        </PaginaVuota>
      ) : filteredItems.length === 0 ? (
        <Card>
          <CardContent className="py-14 flex flex-col items-center justify-center gap-3 text-center">
            <Package className="h-12 w-12 text-muted-foreground/40" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-foreground">
                {t("Nessun articolo trovato")}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("Prova a modificare i filtri o la ricerca.")}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={clearFilters}>{t("Rimuovi filtri")}</Button>
          </CardContent>
        </Card>
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          {/* Selection bar */}
          {!workflowReadOnly && selectedItemIds.size > 0 && (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="py-3 flex items-center gap-3">
                <span className="text-sm font-medium">
                  {selectedItemIds.size === 1 ? t("{n} articolo selezionato", { n: 1 }) : t("{n} articoli selezionati", { n: selectedItemIds.size })}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("Trascina sulla mappa per assegnare zona")}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  onClick={() => setSelectedItemIds(new Set())}
                >
                  <X className="h-4 w-4" />
                  {t("Deseleziona")}
                </Button>
              </CardContent>
            </Card>
          )}

          {viewMode === "list" && (
            <WarehouseListView
              orderGroups={filteredGroups}
              onStatusChange={workflowReadOnly ? readonlyWarehouseAction : handleStatusChange}
              onMarkAllInstalled={workflowReadOnly ? readonlyWarehouseAction : handleMarkAllInstalled}
              onBatchStatusChange={workflowReadOnly ? readonlyWarehouseAction : handleBatchStatusChange}
              getSupplierName={getSupplierName}
              isUpdating={isUpdating}
              stockItems={stockItems}
              onUpdateNotes={workflowReadOnly ? readonlyWarehouseAction : handleUpdateNotes}
              groupBy={groupBy}
              sections={sections}
              onSectionChange={workflowReadOnly ? readonlyWarehouseAction : handleSingleSectionChange}
              readOnly={workflowReadOnly}
            />
          )}

          {viewMode === "kanban" && (
            <WarehouseKanbanView
              items={filteredItems}
              onStatusChange={workflowReadOnly ? readonlyWarehouseAction : handleStatusChange}
              onUpdateNotes={workflowReadOnly ? readonlyWarehouseAction : handleUpdateNotes}
              getSupplierName={getSupplierName}
              isUpdating={isUpdating}
              selectedIds={selectedItemIds}
              onToggleSelection={workflowReadOnly ? readonlyWarehouseAction : toggleItemSelection}
              readOnly={workflowReadOnly}
            />
          )}

          {viewMode === "calendar" && (
            <WarehouseCalendarView items={filteredItems} />
          )}

          {/* Drag Overlay */}
          <DragOverlay dropAnimation={null}>
            {draggingItem && (
              <div className="bg-background border rounded-md shadow-lg px-4 py-2 flex items-center gap-2 text-sm font-medium opacity-90">
                <GripVertical className="h-4 w-4 text-muted-foreground" />
                {draggingItem.name}
                {selectedItemIds.has(draggingItem.id) && selectedItemIds.size > 1 && (
                  <Badge variant="secondary" className="ml-1 text-xs">
                    +{selectedItemIds.size - 1}
                  </Badge>
                )}
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}

      {/* Pagination */}
      {isWorkflowView && totalPages > 1 && (
        <div className="flex items-center justify-between print:hidden">
          <p className="text-sm text-muted-foreground">
            {t(totalCount === 1 ? "{n} articolo totali — Pagina {pagina} di {totale}" : "{n} articoli totali — Pagina {pagina} di {totale}", { n: totalCount, pagina: page + 1, totale: totalPages })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(Math.max(0, page - 1))}
              disabled={page === 0}
            >
              <ChevronLeft className="h-4 w-4" />
              {t("Precedente")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
              disabled={page >= totalPages - 1}
            >
              {t("Successiva")}
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* M7 — Barcode/QR scanner (mobile) */}
      <BarcodeScanner
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScan={(result) => setSearchQuery(result)}
      />

      {!isReadOnly && returnOpen && <Suspense fallback={null}><ResoCantiereDialog key={effectiveCompany.id} onOpenChange={setReturnOpen} warehouseId={warehouseFilter} /></Suspense>}

      {!isReadOnly && contaOpen && <Suspense fallback={null}><ContaMagazzino companyId={effectiveCompany.id} magazzini={warehouses} magazzinoIniziale={warehouseFilter} onClose={() => setContaOpen(false)} /></Suspense>}
      {rimanenzeOpen && <Suspense fallback={null}><RimanenzeAllaData companyId={effectiveCompany.id} magazzino={magazzinoScelto ? { id: magazzinoScelto.id, nome: magazzinoScelto.name } : null} onClose={() => setRimanenzeOpen(false)} /></Suspense>}

      <WarehouseTransferPanel
        open={!isReadOnly && transferOpen}
        onOpenChange={setTransferOpen}
      />

      <StockUnitsDrilldownSheet
        open={serialsSheetOpen}
        onOpenChange={setSerialsSheetOpen}
        lotti={lotti}
      />

      {/* Arrivo merce: prima l'ordine, poi il gesto. */}
      {!isReadOnly && arrivoChooserOpen && (
        <ArrivoMerceEntryDialog
          open={arrivoChooserOpen}
          onOpenChange={setArrivoChooserOpen}
          companyId={effectiveCompany.id}
          onSelectOda={setArrivoOdaId}
          onCaricoLibero={() => openStockAction("receive", arrivalItem)}
        />
      )}

      {!isReadOnly && arrivoOdaId && (
        <Suspense fallback={null}>
          <OdaArrivoMerceSheet
            open={!!arrivoOdaId}
            onOpenChange={(v) => !v && setArrivoOdaId(null)}
            odaId={arrivoOdaId}
            companyId={effectiveCompany.id}
            warehouseId={arrivalItem?.warehouse_id ?? warehouseFilter ?? null}
          />
        </Suspense>
      )}

      {/* Riordino sottoscorta → genera ODA raggruppati per fornitore */}
      <LowStockReorderDialog
        open={reorderOpen}
        onOpenChange={setReorderOpen}
        companyId={effectiveCompany.id}
        readOnly={isReadOnly}
        warehouseId={warehouseFilter ?? null}
        articoliVisibili={articoliDelMagazzino}
      />
    </PaginaAzienda>
  );
}
