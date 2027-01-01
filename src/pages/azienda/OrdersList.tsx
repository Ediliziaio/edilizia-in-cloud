import { StellaAccantoAlTitolo } from "@/components/layouts/PostoStella";
import { useSezioniSpente } from "@/hooks/useSezioni";
import { TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { accessoSchedeCommesse } from "@/lib/menu/pagineInterne";
import { commessaModificata } from "@/lib/programmazione/aggiornaCalendario";
import {AvvisoAttesaCommesse} from "@/components/orders/AvvisoAttesaCommesse";
import {withAbortableClientTimeout} from "@/lib/query-timeout";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { useDashboardBillingKPI } from "@/hooks/billing/useDashboardBillingKPI";
import { leggiModalitaCommesse } from "@/lib/finanziamenti/leggiModalitaCommesse";
import {OrdersCarryoverSummary} from "@/components/orders/OrdersAnnualScope";
import { OrdersTrashDialog } from '@/components/orders/OrdersTrashDialog';
import { OrderTrashConfirmDialog } from "@/components/orders/OrderTrashConfirmDialog";
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle} from '@/components/ui/alert-dialog';
import {currentManagementScope, orderEconomicsRow, summarizeOrderEconomics, orderYear, previousOrderReasons, orderScopeGroupIds, type OrderScopeGroup} from "@/lib/orders/annualScope";
import {TICKET_STATI_CHIUSI} from "@/types/tickets";
import {readOrderCustomers, readOrdersPage, readOrdersPreview, soloQuesteCommesse, type OrdersReaderFilters} from "@/lib/orders/listQuery";
import { createAuthorizedOrder } from "@/lib/authorization/orders";
import { parseOrderAdvancedFilters } from "@/lib/orders/advancedFilters";
import { ordiniNelleFasi } from "@/lib/orders/filtriPipeline";
import { useState, useMemo, useCallback, useEffect, useRef, Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { matchesOrderPayment } from "@/lib/orders/listPayments";
import { servonoDettagliElenco, readAllOrderRows, readOrderRowsById, orderMarginKind, orderMarginGroups, ORDER_FOCUS_LABELS, type OrderFocus, type OrderMarginRow } from "@/lib/orders/listScope";
import { leggiEconomiaCommesse, COLONNE_MARGINI_COMMESSE } from "@/lib/economiaCommesse";
import "./OrdersList/orders-list.css";
import { useIsMobile } from "@/hooks/use-mobile";
import { CercaConFiltri, PannelloFiltri } from "@/components/mobile/FiltriMobile";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useDebounce } from "@/hooks/useDebounce";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { leggiCostoPrevistoCommesse } from "@/lib/orders/costoPrevistoCommesse";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { useURLFilters } from "@/hooks/useURLFilters";
import { useTestoNellIndirizzo } from "@/hooks/useTestoNellIndirizzo";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderMoneyAuthorization } from "@/hooks/useOrderMoneyAuthorization";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { orderStatusAction } from "@/lib/authorization/orderAccess";
import { changeAuthorizedOrderStatus } from "@/lib/authorization/orders";
import { useRiepilogoCommesse } from "@/hooks/useRiepilogoCommesse";
import { RiepilogoCommesseScelta } from "@/components/orders/RiepilogoCommesseScelta";
import { CATALOGO_RIQUADRI, commesseInRitardo, margineDelPeriodo, riquadriVisibili, serieVisibili, usaGenerali, type RiquadroRiepilogo } from "@/lib/orders/riepilogoCommesse";
import { useCruscottoGenerali } from "@/hooks/useCruscottoGenerali";
import { Plus, Package, Trash2, LayoutList, Columns3, Upload, MoreHorizontal, ChevronLeft, ChevronRight, ClipboardList, ShoppingCart, AlertTriangle, PieChart, SlidersHorizontal, Columns, ArrowUpDown, FileCheck, FileText, FileSpreadsheet, ChevronDown, Users as UsersIcon, Target, ShieldCheck, ShoppingBag, Euro, TrendingUp, AlertCircle, Settings2, Clock, Wrench, CheckCircle2, FolderOpen, Coins, Percent, Wallet, History, ReceiptEuro, Landmark, Hammer, Building2, Map as MapIcon, FileQuestion, NotebookPen } from "lucide-react";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// 🆕 Sprint S3: Sopralluoghi come tab dentro Commesse
const SopralluoghiList = lazy(() => import("@/pages/azienda/sopralluoghi/SopralluoghiList"));
const RapportiniCommesse = lazy(() => import("@/pages/azienda/RapportiniCommesse"));
// Chi va dove domani: persone, squadre e mezzi trascinati sugli interventi (26/11/2026).
const ProgrammazioneGiornata = lazy(() => import("@/components/programmazione/ProgrammazioneGiornata"));
const AssegnaPersonaleCommesse = lazy(() => import("@/components/orders/AssegnaPersonaleCommesse"));
const OrderCommissionsOverview = lazy(() => import("@/components/orders/OrderCommissionsOverview"));
import { OrdersFilterSidebar, INITIAL_FILTER_STATE, countActiveFilters, type OrdersFilterState } from "@/components/orders/OrdersFilterSidebar";
const PurchaseOrdersList = lazy(() => import("@/pages/azienda/PurchaseOrdersList"));
const SupplierRfqsList = lazy(() => import("@/pages/azienda/SupplierRfqsList"));
const DDTRicezioneList = lazy(() => import("@/pages/azienda/DDTRicezioneList"));
const GlobalErrors = lazy(() => import("@/pages/azienda/GlobalErrors"));
const MarginalitaCantieri = lazy(() => import("@/pages/azienda/MarginalitaCantieri"));
import { format } from "date-fns";
import { annualComparisonPeriod, comparableOrderMonths, orderChartMonthFilter, orderCreatedMonth } from "@/lib/orders/monthlyChart";
import { OrdersMarginSummary } from "@/components/orders/OrdersMarginSummary";
import { OrdersSummaryCard } from "@/components/orders/OrdersSummaryCard";
import { StrisciaRiepilogo, numeriStriscia } from "@/components/orders/telefono/StrisciaRiepilogo";
import { directMarginSummary, groupedSummaryCards, margineCantieriAFine } from "@/lib/orders/summaryIndicators";
import { useOrdersPayables } from "@/hooks/useOrdersPayables";
const OrdersMonthlyChart = lazy(() => import("@/components/orders/OrdersMonthlyChart"));

import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { cgRpc } from "@/hooks/controlloGestione/cgRpc";
import type { BEPResult } from "@/hooks/controlloGestione/useCEriclassificato";
import { useAuth } from "@/contexts/AuthContext";
import { exportToCSV, exportToXLSX } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { seguiLuce } from "@/lib/luceVetro";
import { FiltriInUso } from "@/components/shared/FiltriInUso";
import { RicercaElenco } from "@/components/shared/RicercaElenco";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePipelineLocali } from "@/lib/orders/pipelineLocali";
import { mostraPipelinePrincipale, pipelineOperativa, PIPELINE_PRINCIPALE, SENZA_PIPELINE } from "@/lib/orders/pipelinePrincipale";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useColonneTabella, type TraduciPreferenza } from "@/hooks/useColonneTabella";
import { ElencoColonne, TestaSceltaColonne } from "@/components/tabelle/SceltaColonne";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { PipelineCommesseBoard } from "@/components/orders/PipelineCommesseBoard";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { FiltriCommesseCompatti, OrdersFilters, SceltaStato } from "@/components/orders/OrdersFilters";
import { OrdersTable } from "@/components/orders/OrdersTable";
import { CSVImportDialog } from "@/components/shared/CSVImportDialog";
import { commessaDaRiga } from "@/lib/orders/importaCommesse";
import { messaggioErrore } from "@/lib/orders/sottofasi";
import { CustomerSheetsExportDialog } from "@/components/orders/CustomerSheetsExportDialog";
import { useToast } from "@/hooks/use-toast";
import { type OrderWithDetails, getAmountDue, getAmountCollected, getPendingPayments, deleteOrderCascading, commessaTrattenutaDaiDocumenti, getGrossOrderAmount, contrattoPattuito } from "@/lib/orderUtils";
import { PlanLimitWarning } from "@/components/billing/PlanLimitWarning";
import { ScopriProgressBanner } from "@/components/subscription/UpgradeScopriBanner";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useAppaltatoreModuleEnabled } from "@/hooks/useAppaltatoreModule";
import { OrderTypeChoiceDialog } from "@/components/orders/OrderTypeChoiceDialog";
import { NuovoCondominioDialog } from "@/components/orders/generali/condominio/NuovoCondominioDialog";
import { CommessaInternaDialog } from "@/components/orders/CommessaInternaDialog";
import { RaggruppaDialog } from "@/components/orders/generali/RaggruppaDialog";
import { NuovaGeneraleDialog } from "@/components/orders/generali/NuovaGeneraleDialog";
import { eInterna } from "@/lib/orders/commessaInterna";
import { leggiIdFuoriDalVenduto, leggiMovimentiUnita, unitaInVendita, useImpostazioniCommesseGenerali, useMappaGenerali } from "@/hooks/useCommesseGenerali";
import { modelliAMano, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { NuovoImpiantoWizard } from "@/components/manutenzione/NuovoImpiantoWizard";
import { useAggiornaManutenzioniCommesse } from "@/hooks/useManutenzioniNelleCommesse";
import { percentualeSincera } from "@/lib/formatters";

// MP-CAN-001 — types/constants estratti in ./OrdersList/constants.ts
import {
  type DateRange,
  ORDER_IMPORT_FIELDS,
  EMPTY_ORDERS,
} from "./OrdersList/constants";

/** Commessa cliente spenta e, da telefono, nessuna generale creabile. */
/** I margini più l'avanzamento dei lavori (media delle fasi, orders.percentuale_avanzamento): serve alla colonna Avanzamento. */
const COLONNE_ECONOMIA_ELENCO = `${COLONNE_MARGINI_COMMESSE}, percentuale_avanzamento`;
const NIENTE_DA_CREARE = "Da telefono una commessa generale si legge soltanto: creala dal computer";
const COLONNE_COMMESSE: ColonnaTabella[] = [
  { chiave: "order_code", etichetta: "Codice", fissa: true },
  { chiave: "date", etichetta: "Data commessa" },
  { chiave: "description", etichetta: "Descrizione", fissa: true },
  { chiave: "customer", etichetta: "Cliente" },
  // Accanto al cliente (24/12/2026): in fondo, con le colonne di serie, restava fuori dallo schermo.
  { chiave: "status", etichetta: "Stato", fissa: true },
  { chiave: "totalIvato", etichetta: "Contratto" },
  { chiave: "imponibile", etichetta: "Imponibile" },
  { chiave: "collected", etichetta: "Incassato" },
  { chiave: "due", etichetta: "Da incassare" },
  { chiave: "next_due", etichetta: "Prossima scadenza" },
  { chiave: "variableCosts", etichetta: "Costi variabili" },
  { chiave: "expected_costs", etichetta: "Costo previsto" },
  { chiave: "costs_to_go", etichetta: "Da sostenere" },
  { chiave: "margin", etichetta: "Contratto − costi" },
  { chiave: "earned", etichetta: "Maturato − costi" },
  { chiave: "expected_margin", etichetta: "Margine previsto" },
  { chiave: "avanzamento", etichetta: "Avanzamento" },
  { chiave: "deposit", etichetta: "Acconti", spentaDiSerie: true },
  { chiave: "balance", etichetta: "Saldo", spentaDiSerie: true },
  { chiave: "salesperson", etichetta: "Venditore", spentaDiSerie: true },
  { chiave: "labor", etichetta: "Manodopera", spentaDiSerie: true },
  { chiave: "supplier", etichetta: "Fornitore", spentaDiSerie: true },
  { chiave: "expected_date", etichetta: "Data posa", spentaDiSerie: true },
  { chiave: "warehouse_date", etichetta: "Arrivo merce", spentaDiSerie: true },
  { chiave: "work_start", etichetta: "Inizio lavori", spentaDiSerie: true },
  { chiave: "work_end", etichetta: "Fine lavori", spentaDiSerie: true },
  { chiave: "payment_type", etichetta: "Tipo pagamento", spentaDiSerie: true },
  { chiave: "payments", etichetta: "Pagamenti", spentaDiSerie: true },
  { chiave: "pipeline", etichetta: "Pipeline" },
];
/** Chi può vedere cosa: importi del contratto, costi, margini. */
const COLONNE_IMPORTI = new Set(["totalIvato", "imponibile", "collected", "due", "next_due", "deposit", "balance", "payments", "avanzamento"]);
const COLONNE_COSTI = new Set(["variableCosts", "expected_costs", "costs_to_go", "labor"]);
const COLONNE_MARGINI = new Set(["margin", "earned", "expected_margin"]);
const VECCHIE_COLONNE_COMMESSE = ["orders-visible-columns-v3", "orders-visible-columns-v2"] as const;
const traduciColonneCommesse: TraduciPreferenza = (valore, chiave) => {
  if (!Array.isArray(valore) || !valore.every(v => typeof v === "string")) return null;
  const visibili = new Set<string>(valore);
  if (chiave.endsWith("-v2")) visibili.add("pipeline");
  return {
    ordine: COLONNE_COMMESSE.filter(c => c.fissa || visibili.has(c.chiave)).map(c => c.chiave),
    nascoste: COLONNE_COMMESSE.filter(c => !c.fissa && !visibili.has(c.chiave)).map(c => c.chiave),
  };
};

function OrdersListInner() {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const nativeOrderPerms = usePermissions();
  const moneyAccess = useOrderMoneyAuthorization();
  const orderPerms = moneyAccess.scoped ? { ...nativeOrderPerms, canViewOrderAmounts: nativeOrderPerms.canViewOrderAmounts && moneyAccess.full } : nativeOrderPerms;
  const orderAccess = useOrderAuthorization();
  const { isNative } = useBillingMode();
  const { toast } = useToast();
  const { remainingOrders, currentPlan } = useSubscriptionLimits({ includeUsageCounts: "orders" });
  const [searchParams, setSearchParams] = useSearchParams();
  const isCommercialistaMode = searchParams.get("commercialistaMode") === "1";
  const appaltatoreEnabled = useAppaltatoreModuleEnabled();
  const [showOrderTypeDialog, setShowOrderTypeDialog] = useState(false);
  // Commesse generali accese da Impostazioni: il bivio «Nuova Commessa» le offre accanto alla commessa normale.
  const { modelli: modelliGenerali, configurata: generaliConfigurate, commessaCliente, commessaInterna } = useImpostazioniCommesseGenerali();
  const { scelta: sceltaRiepilogo } = useRiepilogoCommesse(effectiveCompany?.id);
  const [nuovaGenerale, setNuovaGenerale] = useState<ModelloGenerale | null>(null);
  const mappaGenerali = useMappaGenerali();
  const queryClient = useQueryClient();
  const [apertoAlle] = useState(Date.now);
  const refreshOrderScope = useCallback(() => {
    for (const key of ["orders", "orders-global-stats", "orders-pipeline", "orders-monthly-sales-chart"])
      void queryClient.invalidateQueries({queryKey:[key]});
    commessaModificata(queryClient, effectiveCompany?.id);
    for (const queryKey of [queryKeys.calendarOrders.all, queryKeys.dashboard.all, queryKeys.cruscotto.all, queryKeys.cashflow.all])
      void queryClient.invalidateQueries({queryKey});
  }, [queryClient, effectiveCompany?.id]);
  const { params: urlFilters, setParam: setURLParam, setParams: setURLParams } = useURLFilters({
    searchQuery: { key: "q", defaultValue: "" },
    statusFilter: { key: "status", defaultValue: "all" },
    paymentFilter: { key: "payment", defaultValue: "all" },
    generaliFilter: { key: "generali", defaultValue: "all" },
    viewMode: { key: "view", defaultValue: (() => { try { return localStorage.getItem("orders-view-mode") || "table"; } catch { return "table"; } })() },
    customerFilter: { key: "cliente", defaultValue: "all" },
    // Annualità corrente completa + pregresso con lavori, assistenza o saldo aperti.
    yearFilter: { key: "anno", defaultValue: "corrente" },
    monthFilter: { key: "mese", defaultValue: "all" },
    salespersonFilter: { key: "venditore", defaultValue: "all" },
    laborFilter: { key: "manodopera", defaultValue: "all" },
    supplierFilter: { key: "fornitore", defaultValue: "all" },
    controlFocus: { key: "focus", defaultValue: "all" },
    scopeGroup: {key:"gruppo",defaultValue:"all"},
    advancedFilters: { key: "avanzati", defaultValue: "" },
    contractFrom: {key:"contratto_dal", defaultValue:""}, contractTo: {key:"contratto_al", defaultValue:""},
    warehouseFrom: {key:"merce_dal", defaultValue:""}, warehouseTo: {key:"merce_al", defaultValue:""},
    expectedFrom: {key:"posa_dal", defaultValue:""}, expectedTo: {key:"posa_al", defaultValue:""},
    hideCompleted: { key: "nascondi_completati", defaultValue: false, serialize: (v) => v ? "1" : "0", deserialize: (v) => v === "1" },
  });
  // I filtri erano già nell'indirizzo, quindi il tasto indietro li ritrovava; mancava il
  // ritorno dal menu, che va all'indirizzo nudo (26/11/2026). La vista non si ripristina:
  // tabella o schede è una scelta che sta già nel localStorage suo.
  useOperationalViewMemory("commesse", [
    "q", "status", "pipeline", "payment", "generali", "cliente", "anno", "mese", "venditore",
    "manodopera", "fornitore", "focus", "gruppo", "avanzati",
    "contratto_dal", "contratto_al", "merce_dal", "merce_al", "posa_dal", "posa_al",
    "nascondi_completati",
  ], { restoreView: false });

  const [searchQuery, setSearchQuery] = useTestoNellIndirizzo(urlFilters.searchQuery, (v) => setURLParam("searchQuery", v));
  const debouncedSearch = useDebounce(searchQuery, 400);
  const statusFilter = urlFilters.statusFilter;
  const setStatusFilter = useCallback((v: string) => {
    if (v === "all") setURLParam("statusFilter", v);
    else setURLParams({ statusFilter: v, hideCompleted: false });
  }, [setURLParam, setURLParams]);
  const paymentFilter = urlFilters.paymentFilter as "all" | "pending" | "paid" | "overdue";
  const setPaymentFilter = useCallback((v: "all" | "pending" | "paid" | "overdue") => setURLParam("paymentFilter", v), [setURLParam]);
  const generaliFilter = urlFilters.generaliFilter as "all" | "solo" | "senza";
  const setGeneraliFilter = useCallback((v: "all" | "solo" | "senza") => setURLParam("generaliFilter", v), [setURLParam]);
  // Su mobile la pipeline (kanban drag) non è usabile e il toggle è hidden sm:flex:
  // un link condiviso ?view=pipeline (o il localStorage del desktop) lasciava il
  // telefono inchiodato sulla pipeline senza via d'uscita → forziamo la tabella.
  const isMobile = useIsMobile();
  const vistaCompatta = useIsMobile(1024);
  const telefonoStretto = useIsMobile(640);
  // Da telefono una generale si legge soltanto (piano §3.4): la scelta non si offre.
  const modelliCreabili = isMobile ? [] : modelliGenerali;
  const conBivio = appaltatoreEnabled || modelliCreabili.length > 0 || commessaInterna;
  // Commessa cliente spenta e niente da scegliere (da telefono le generali si
  // leggono soltanto): il pulsante non deve portare al flusso cliente.
  const nienteDaCreare = !commessaCliente && !conBivio;
  const navigate = useNavigate();
  const [nuovaManutenzione, setNuovaManutenzione] = useState(false);
  const [nuovoCondominio, setNuovoCondominio] = useState(false);
  const [nuovaInterna, setNuovaInterna] = useState(false);
  const aggiornaManutenzioni = useAggiornaManutenzioniCommesse();
  const [daRaggruppare, setDaRaggruppare] = useState<string[] | null>(null);
  const [daAssegnare, setDaAssegnare] = useState<string[] | null>(null);
  const rawViewMode = urlFilters.viewMode as "table" | "pipeline";
  const viewMode: "table" | "pipeline" = isMobile ? "table" : rawViewMode;
  const archivioTabella = usePipelineLocali(effectiveCompany?.id ?? "");
  const pipelineSelezionata = pipelineOperativa(effectiveCompany?.id, archivioTabella.pipeline, searchParams.get("pipeline"));
  const idsPipeline = useMemo(() => {
    if (!pipelineSelezionata) return null;
    const fasi = new Set(pipelineSelezionata.fasi.map(fase => fase.id));
    return Object.entries(archivioTabella.fasiPerCommessa)
      .filter(([, fase]) => fasi.has(fase)).map(([id]) => id).sort();
  }, [pipelineSelezionata, archivioTabella.fasiPerCommessa]);
  const esclusiPipeline = useMemo(() => pipelineSelezionata ? [] : Object.keys(archivioTabella.fasiPerCommessa).sort(), [pipelineSelezionata, archivioTabella.fasiPerCommessa]);
  const [daCestinarePipeline, setDaCestinarePipeline] = useState<OrderWithDetails | null>(null);
  const riferimentiPipeline = useMemo(() => {
    const fasi = new Map(archivioTabella.pipeline.flatMap(p => p.fasi.map(f => [f.id, p.nome + " · " + f.name] as const)));
    return new Map(Object.entries(archivioTabella.fasiPerCommessa).map(([ordine, fase]) => [ordine, fasi.get(fase) ?? "—"]));
  }, [archivioTabella.pipeline, archivioTabella.fasiPerCommessa]);

  const setViewMode = useCallback((v: "table" | "pipeline") => {
    try { localStorage.setItem("orders-view-mode", v); } catch { /* Safari Private Browsing */ }
    setURLParam("viewMode", v);
  }, [setURLParam]);
  const customerFilter = urlFilters.customerFilter;
  const setCustomerFilter = useCallback((v: string) => setURLParam("customerFilter", v), [setURLParam]);
  const yearFilter = urlFilters.yearFilter;
  const setYearFilter = useCallback((v: string) => setURLParam("yearFilter", v), [setURLParam]);
  const monthFilter = urlFilters.monthFilter;
  const setMonthFilter = useCallback((v: string) => setURLParam("monthFilter", v), [setURLParam]);
  const salespersonFilter = urlFilters.salespersonFilter;
  const setSalespersonFilter = useCallback((v: string) => setURLParam("salespersonFilter", v), [setURLParam]);
  const laborFilter = urlFilters.laborFilter;
  const setLaborFilter = useCallback((v: string) => setURLParam("laborFilter", v), [setURLParam]);
  const supplierFilter = urlFilters.supplierFilter;
  const setSupplierFilter = useCallback((v: string) => setURLParam("supplierFilter", v), [setURLParam]);
  const controlFocus = (urlFilters.controlFocus in ORDER_FOCUS_LABELS ? urlFilters.controlFocus : "all") as OrderFocus;
  const setControlFocus = useCallback((v: OrderFocus) => setURLParam("controlFocus", v), [setURLParam]);
  const scopeGroup: OrderScopeGroup = urlFilters.scopeGroup === "annual" || urlFilters.scopeGroup === "previous" ? urlFilters.scopeGroup : "all";
  const setScopeGroup = (group: OrderScopeGroup) => setURLParam("scopeGroup",group);
  const hideCompleted = urlFilters.hideCompleted;
  const setHideCompleted = useCallback((v: boolean) => setURLParam("hideCompleted", v), [setURLParam]);
  const dateFromURL = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? new Date(`${value}T00:00:00`) : undefined;
  const month = Number(monthFilter);
  const monthYear = /^\d{4}$/.test(yearFilter) ? Number(yearFilter) : new Date().getFullYear();
  const hasMonth = monthFilter !== "all" && Number.isInteger(month) && month >= 0 && month <= 11;
  const selectedMonth = hasMonth ? `${monthYear}-${String(month + 1).padStart(2, "0")}` : null;
  const selectedMonthLabel = hasMonth ? new Date(monthYear, month, 1).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" }) : null;
  const contractDateRange: DateRange = {
    from: dateFromURL(urlFilters.contractFrom) ?? (hasMonth ? new Date(monthYear,month,1) : undefined),
    to: dateFromURL(urlFilters.contractTo) ?? (hasMonth ? new Date(monthYear,month+1,0) : undefined),
  };
  const warehouseDateRange: DateRange = {from:dateFromURL(urlFilters.warehouseFrom),to:dateFromURL(urlFilters.warehouseTo)};
  const expectedDateRange: DateRange = {from:dateFromURL(urlFilters.expectedFrom),to:dateFromURL(urlFilters.expectedTo)};
  const encodeDate = (value: Date | undefined) => value ? format(value,"yyyy-MM-dd") : "";
  const setContractDateRange = (range: DateRange) => setURLParams({monthFilter:"all",contractFrom:encodeDate(range.from),contractTo:encodeDate(range.to)});
  const setWarehouseDateRange = (range: DateRange) => setURLParams({warehouseFrom:encodeDate(range.from),warehouseTo:encodeDate(range.to)});
  const setExpectedDateRange = (range: DateRange) => setURLParams({expectedFrom:encodeDate(range.from),expectedTo:encodeDate(range.to)});
  const [amountMin, setAmountMin] = useState<string>("");
  const [amountMax, setAmountMax] = useState<string>("");
  const [importOpen, setImportOpen] = useState(false);
  const [customerSheetsOpen, setCustomerSheetsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [filtriCompattiAperti, setFiltriCompattiAperti] = useState(false);
  // Il riepilogo blu è sempre aperto, anche da telefono (decisione del founder, 23/11/2026):
  // prima da telefono stava dietro un bottone «Riepilogo» chiuso.
  const riepilogoVisibile = true;
  // Telefono: il riepilogo parte chiuso in una riga, così le commesse cominciano subito sotto la ricerca.
  const [riepilogoAperto, setRiepilogoAperto] = useState(false);
  const riepilogoRef = useRef<HTMLElement>(null);
  useEffect(() => seguiLuce(riepilogoRef.current), []);
  // Visibile al primo accesso; conserva la scelta esplicita di nasconderlo.
  // Su tablet il grafico parte chiuso, sennò la prima commessa finisce in fondo allo schermo (24/12/2026): la
  // scelta fatta lì ha la sua memoria e non cambia quella del computer.
  const chiaveAnalisi = vistaCompatta ? "orders-analisi-aperta-tablet" : "orders-analisi-aperta";
  const [scelteAnalisi, setScelteAnalisi] = useState<Record<string, boolean>>({});
  const analisiAperta = scelteAnalisi[chiaveAnalisi] ?? (() => {
    try { const salvata = localStorage.getItem(chiaveAnalisi); return vistaCompatta ? salvata === "1" : salvata !== "0"; } catch { return !vistaCompatta; }
  })();
  const toggleAnalisi = useCallback(() => {
    const next = !analisiAperta;
    try { localStorage.setItem(chiaveAnalisi, next ? "1" : "0"); } catch { /* private mode */ }
    setScelteAnalisi((v) => ({ ...v, [chiaveAnalisi]: next }));
  }, [analisiAperta, chiaveAnalisi]);
  const sidebarFilters = useMemo(() => parseOrderAdvancedFilters(urlFilters.advancedFilters, INITIAL_FILTER_STATE), [urlFilters.advancedFilters]);
  const setSidebarFilters = (value: OrdersFilterState) => setURLParam("advancedFilters", countActiveFilters(value) ? JSON.stringify(value) : "");

  const [page, setPage] = useState(1);
  const pageSize = 20;

  // 🛠️ 2026-05-10 — Server-side sorting per commesse.
  //
  // Bug originale: il sort nella tabella era solo client-side (useTableSort)
  // → sortava solo le 20 righe della pagina corrente. Per aziende con 100+
  // commesse l'utente non riusciva a vedere "le più care", "le più vecchie"
  // o ordinarle per cliente in modo affidabile.
  //
  // Fix: aggiungiamo sortField/sortDir lato URL+state, mappiamo alle colonne
  // DB sortabili e riordiniamo via Postgres. Le colonne "computed"
  // (totalIvato, margine, costi variabili) restano client-side perché non
  // esistono in DB — limitazione accettabile, l'utente ha tutti i casi
  // pratici (data, importo, codice, cliente, scadenza) coperti server-side.
  type SortableField = "created_at" | "total_amount" | "expected_date"
    | "warehouse_arrival_date" | "work_start_date" | "work_end_date"
    | "order_code" | "description";
  const [sortField, setSortField] = useState<SortableField>(() => {
    try {
      const v = localStorage.getItem("orders-sort-field");
      if (v && ["created_at","total_amount","expected_date","warehouse_arrival_date",
        "work_start_date","work_end_date","order_code","description"].includes(v)) {
        return v as SortableField;
      }
    } catch { /* private browsing */ }
    return "created_at";
  });
  const [sortDir, setSortDir] = useState<"asc" | "desc">(() => {
    try {
      const v = localStorage.getItem("orders-sort-dir");
      return v === "asc" ? "asc" : "desc";
    } catch { return "desc"; }
  });
  // Persist su LocalStorage
  useEffect(() => {
    try { localStorage.setItem("orders-sort-field", sortField); } catch { /* noop */ }
  }, [sortField]);
  useEffect(() => {
    try { localStorage.setItem("orders-sort-dir", sortDir); } catch { /* noop */ }
  }, [sortDir]);
  const isYearCorrente = yearFilter === "corrente";
  const currentYear = Number(new Date().getFullYear());
  const selectedYear = !isYearCorrente && yearFilter !== "all" ? Number(yearFilter) : null;
  const hasSelectedYear = Number.isInteger(selectedYear);

  // Gli stati definiscono anche il perimetro anno corrente + commesse aperte.
  const { data: statuses = [], isLoading: isLoadingStatuses, isError: isStatusesError, refetch: retryStatuses } = useQuery({
    queryKey: ["order-statuses", effectiveCompany?.id],
    queryFn: ({signal}) => withAbortableClientTimeout(async(readSignal) => {
      if (!effectiveCompany?.id) return [];
      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, name, color, position, is_support_phase")
        .eq("company_id", effectiveCompany.id)
        .order("position").abortSignal(readSignal);
      if (error) throw error;
      return data;
    }, "Stati commesse", 20_000, signal),
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
  });

  // La fase Assistenza è lo stato con is_support_phase=true (max 1 per azienda).
  const supportStatusId = statuses.find(s => (s as { is_support_phase?: boolean }).is_support_phase)?.id ?? null;
  // "Completato" = ultimo stato di workflow (massima position) che NON è fase Assistenza.
  // Questo evita il bug: con Assistenza in coda (position > Posa Completata), il reduce
  // precedente restituiva Assistenza come "ultimo", invertendo la semantica di "In Corso".
  const workflowStatuses = statuses.filter(s => !(s as { is_support_phase?: boolean }).is_support_phase);
  const lastStatusId = workflowStatuses.length > 0
    ? workflowStatuses.reduce((max, s) => s.position > max.position ? s : max, workflowStatuses[0]).id
    : null;

  // Il perimetro del pregresso alimenta i filtri prima dei totali aziendali.
  const chiavePerimetro = ["orders-global-stats", "perimetro-gestione-v1", effectiveCompany?.id, yearFilter, currentYear, lastStatusId, supportStatusId, orderPerms.canViewTickets] as const;
  const { data: gestione, dataUpdatedAt: gestioneResultAt, isError: errorePerimetro, refetch: ricaricaPerimetro } = useQuery({
    queryKey: chiavePerimetro,
    queryFn: ({signal}) => withAbortableClientTimeout(async(readSignal) => {
      const companyId = effectiveCompany?.id;
      if (!companyId) throw new Error("Azienda non disponibile.");
      const columns = "id, created_at, customer_id, expected_date, work_start_date, total_amount, vat_rate, vat_breakdown, deposit_amount, deposit_2_amount, balance_amount, deposit_paid, deposit_2_paid, balance_paid, financing_amount, financing_cost, financing_paid, payment_type, current_status_id, deposit_expected_date, deposit_2_expected_date, balance_expected_date, financing_expected_date, installments:order_installments(position, type, amount, is_paid, paid_date, expected_date, fattura:documenti_fiscali(id, importo_pagato)), variazioni:ordini_variazione(status, impatto_economico, offline_signed_on, firmato_il, approval_recorded_at, richiesto_il, created_at)";
      const buildScopeQuery = (projection: string, ids?: string[]) => {
      let query = supabase
        .from("orders")
        .select(projection)
        .eq("company_id", companyId)
        .is("deleted_at", null);
      if (ids) query = query.in("id", ids);
      if (isYearCorrente) query = query.lt("created_at",new Date(currentYear + 1,0,1).toISOString());
      if (!isYearCorrente && hasSelectedYear && selectedYear) {
        query = query
          .gte("created_at", new Date(selectedYear, 0, 1).toISOString())
          .lte("created_at", new Date(selectedYear, 11, 31, 23, 59, 59, 999).toISOString());
      }
      return query.order("id").abortSignal(readSignal);
      };
      const [allRows, tickets] = await Promise.all([
        readOrderRowsById<OrderWithDetails>(
          (from, to) => buildScopeQuery("id").range(from, to) as unknown as PromiseLike<{data: {id: string}[] | null; error: unknown}>,
          ids => buildScopeQuery(columns, ids) as unknown as PromiseLike<{data: OrderWithDetails[] | null; error: unknown}>,
          readSignal,
        )
          .then(rows => leggiModalitaCommesse(companyId, rows as unknown as OrderWithDetails[], readSignal)),
        orderPerms.canViewTickets ? readAllOrderRows((from, to) => supabase.from("tickets")
          .select("order_id").eq("company_id", companyId).not("order_id", "is", null)
          .not("status", "in", `(${TICKET_STATI_CHIUSI.join(",")})`).order("id").range(from, to).abortSignal(readSignal)) : [],
      ]);
      readSignal.throwIfAborted();
      const ticketIds = new Set(tickets.flatMap(ticket => ticket.order_id ? [ticket.order_id] : []));
      const rows = isYearCorrente ? currentManagementScope(allRows,currentYear,lastStatusId,supportStatusId,ticketIds) : allRows;
      const supportOrderIds = rows.filter(order => (!!supportStatusId && order.current_status_id === supportStatusId) || ticketIds.has(order.id)).map(order => order.id);
      return { rows, ticketIds: [...ticketIds], supportOrderIds };
    }, "Perimetro commesse", 20_000, signal),
    enabled: !!effectiveCompany?.id && !isLoadingStatuses && !isStatusesError && !orderPerms.isLoading,
    staleTime: 5 * 60 * 1000,
  });

  const scopeOrders = gestione?.rows ?? EMPTY_ORDERS;
  const paymentIds = useMemo(() => paymentFilter === "all" && sidebarFilters.paymentStatus === "all" ? null :
    scopeOrders.filter(order => matchesOrderPayment(order, paymentFilter) && matchesOrderPayment(order, sidebarFilters.paymentStatus)).map(order => order.id),
    [scopeOrders, paymentFilter, sidebarFilters.paymentStatus]);
  const scopeOrderIds = useMemo(() => scopeOrders.map(order => order.id), [scopeOrders]);
  const listScopeIds = useMemo(() => (
    scopeGroup === "all" ? scopeOrderIds : orderScopeGroupIds(scopeOrders, scopeGroup, currentYear)
  ), [scopeGroup, scopeOrderIds, scopeOrders, currentYear]);
  // Le commesse interne restano in elenco ma non hanno un margine: contate, sembrerebbero tutte in perdita.
  const interne = useMemo(() => new Set(scopeOrders.filter(eInterna).map(order => order.id)), [scopeOrders]);
  const idsConMargine = useMemo(() => scopeOrderIds.filter(id => !interne.has(id)), [scopeOrderIds, interne]);
  const {data: scopeMargins, isPending: scopeMarginsPending, isError: scopeMarginsError, refetch: retryScopeMargins} = useQuery({
    queryKey: ["orders-margin-scope", effectiveCompany?.id, idsConMargine],
    enabled: !!effectiveCompany?.id && !!gestione && (orderPerms.canViewMargins || orderPerms.canViewCosts),
    queryFn: ({ signal }) => withAbortableClientTimeout(readSignal => leggiEconomiaCommesse<OrderMarginRow>(idsConMargine, {
      companyId: effectiveCompany!.id,
      colonne: COLONNE_ECONOMIA_ELENCO,
      signal: readSignal,
    }), "Margini commesse", 20_000, signal),
    staleTime: 2 * 60 * 1000,
  });
  const marginGroups = useMemo(() => orderMarginGroups(isYearCorrente ? listScopeIds.filter(id => !interne.has(id)) : idsConMargine, scopeMargins ?? []), [idsConMargine, interne, listScopeIds, isYearCorrente, scopeMargins]);
  const focusIds = useMemo(() => {
    if (controlFocus === "all") return null;
    if (!orderPerms.canViewMargins) return [];
    if (controlFocus === "missing_data") {
      const missingCosts = new Set(marginGroups.missing_costs);
      return scopeOrders.filter(order => !interne.has(order.id) && (!order.customer_id || !order.current_status_id ||
        (!order.expected_date && !order.work_start_date) || missingCosts.has(order.id))).map(order => order.id);
    }
    return marginGroups[controlFocus];
  }, [controlFocus, marginGroups, scopeOrders, interne, orderPerms.canViewMargins]);
  const needsScope = isYearCorrente || statusFilter === "__assistenza__" || controlFocus !== "all" || paymentIds !== null;
  const richiedeMargini = controlFocus !== "all" && orderPerms.canViewMargins;
  const focusReady = (!needsScope || !!gestione) && (!richiedeMargini || !scopeMarginsPending);
  const scopeError = (needsScope && errorePerimetro) || (richiedeMargini && scopeMarginsError);

  function filterReaderKey() {
    return JSON.stringify([debouncedSearch, statusFilter, paymentFilter, generaliFilter, customerFilter, yearFilter, monthFilter,
      amountMin, amountMax, salespersonFilter, laborFilter, supplierFilter, hideCompleted, lastStatusId, supportStatusId,
      contractDateRange, warehouseDateRange, expectedDateRange, sidebarFilters, focusIds, paymentIds, listScopeIds, gestione?.supportOrderIds]);
  }

  // Senza ricerca né filtri sulle righe, le pagine contano solo generali e commesse normali: le
  // commesse dentro una generale stanno sotto di lei (figlieFuoriPagina), mai sciolte in un'altra
  // pagina. Con un filtro sulle righe si cercano anche quelle dentro, con la loro etichetta «in O-…».
  // Il filtro è valido anche quando non esistono generali. Non dipende dalla
  // loro mappa asincrona: altrimenti l'arrivo della mappa annulla la prima pagina
  // già in lettura e ricomincia gli stessi join da capo.
  const soloPrimoLivello = generaliFilter !== "senza"
    && !debouncedSearch && statusFilter === "all" && paymentFilter === "all" && customerFilter === "all"
    && !amountMin && !amountMax && salespersonFilter === "all" && laborFilter === "all" && supplierFilter === "all"
    && focusIds === null && countActiveFilters(sidebarFilters) === 0
    && !contractDateRange.from && !contractDateRange.to && !warehouseDateRange.from && !warehouseDateRange.to
    && !expectedDateRange.from && !expectedDateRange.to && monthFilter === "all" && !pipelineSelezionata && esclusiPipeline.length === 0;
  const fasePipeline = pipelineSelezionata?.fasi.some(f => f.id === statusFilter) ? statusFilter : null;
  const filtraFasi = pipelineSelezionata && (fasePipeline || sidebarFilters.includeStatuses.length || sidebarFilters.excludeStatuses.length);
  const idsFase = filtraFasi ? ordiniNelleFasi(archivioTabella.fasiPerCommessa, fasePipeline, sidebarFilters.includeStatuses, sidebarFilters.excludeStatuses) : null;
  const focusPipeline = idsPipeline === null ? focusIds : focusIds === null ? idsPipeline : focusIds.filter(id => idsPipeline.includes(id));
  const focusConPipeline = idsFase === null ? focusPipeline : focusPipeline === null ? idsFase : focusPipeline.filter(id => idsFase.includes(id));
  const sidebarLettura: OrdersFilterState = pipelineSelezionata ? { ...sidebarFilters, includeStatuses: [], excludeStatuses: [] } : sidebarFilters;
  const filtriLettura: OrdersReaderFilters = {
    soloPrimoLivello, generaliFilter, companyId:effectiveCompany?.id, periodIds:isYearCorrente ? listScopeIds : null, supportOrderIds:gestione?.supportOrderIds, focusIds: focusConPipeline, excludeOrderIds: esclusiPipeline, paymentIds, salespersonFilter, laborFilter, supplierFilter, sidebarFilters: sidebarLettura, customerFilter, debouncedSearch, statusFilter: fasePipeline ? "all" : statusFilter, supportStatusId, lastStatusId, hideCompleted, amountMin, amountMax, isYearCorrente, monthFilter, currentYear, hasSelectedYear, selectedYear, contractDateRange, warehouseDateRange, expectedDateRange, sortField, sortDir
  };
  const fetchOrderRows = (from: number, to: number, filtroFocus = focusConPipeline, signal?: AbortSignal) =>
    readOrdersPage({ ...filtriLettura, focusIds: filtroFocus }, from, to, signal);

  // Con ordinamento dal più recente, le commesse dell'anno corrente vengono
  // prima del pregresso. Mostriamole anche se ne arrivano meno di una pagina.
  const puoAnticipareElenco = viewMode === "table" && isYearCorrente && scopeGroup === "all" && page === 1
    && sortField === "created_at" && sortDir === "desc" && controlFocus === "all"
    && statusFilter === "all" && paymentIds === null && generaliFilter === "all" && customerFilter === "all"
    && !searchQuery && !debouncedSearch && !hideCompleted && !amountMin && !amountMax
    && salespersonFilter === "all" && laborFilter === "all" && supplierFilter === "all"
    && countActiveFilters(sidebarFilters) === 0 && monthFilter === "all"
    && idsPipeline === null && esclusiPipeline.length === 0 && !archivioTabella.caricamento && !archivioTabella.errore
    && !contractDateRange.from && !contractDateRange.to && !warehouseDateRange.from && !warehouseDateRange.to
    && !expectedDateRange.from && !expectedDateRange.to;
  const chiaveElenco = ["orders", effectiveCompany?.id, page, pageSize, soloPrimoLivello, debouncedSearch, statusFilter, paymentFilter, generaliFilter, customerFilter, yearFilter, monthFilter, amountMin, amountMax, salespersonFilter, laborFilter, supplierFilter, hideCompleted, lastStatusId, supportStatusId, contractDateRange, warehouseDateRange, expectedDateRange, sortField, sortDir, sidebarFilters, focusConPipeline, esclusiPipeline, paymentIds, listScopeIds, gestione?.supportOrderIds] as const;
  const { data: ordersResult, isLoading: isLoadingOrders, isError: isOrdersError, isFetching: isOrdersFetching, error: ordersError, refetch: refetchOrders } = useQuery({
    queryKey: chiaveElenco,
    queryFn: ({ signal }) => withAbortableClientTimeout((readSignal) => {
      const importiDellaPrimaLettura = () => {
        const stato = queryClient.getQueryState(chiavePerimetro);
        // Riuso fra richieste della stessa apertura. Un aggiornamento della
        // lista o del riepilogo continua a leggere gli importi dal server.
        if (!puoAnticipareElenco || !gestione || gestioneResultAt < apertoAlle
          || stato?.dataUpdatedAt !== gestioneResultAt || stato.fetchStatus !== "idle"
          || stato.isInvalidated || queryClient.getQueryState(chiaveElenco)?.dataUpdatedAt) return undefined;
        return new Map(gestione.rows.map(ordine => [ordine.id, ordine]));
      };
      return readOrdersPage(filtriLettura, (page - 1) * pageSize, page * pageSize - 1, readSignal, importiDellaPrimaLettura);
    }, "Elenco commesse", 20_000, signal),
    enabled: !!effectiveCompany?.id && viewMode === "table" && focusReady && !archivioTabella.caricamento && !archivioTabella.errore && !isLoadingStatuses && !isStatusesError,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const {data: primaPagina} = useQuery({
    queryKey: ["orders", effectiveCompany?.id, "prima-pagina", currentYear, pageSize, soloPrimoLivello],
    enabled: !!effectiveCompany?.id && puoAnticipareElenco && !ordersResult,
    queryFn: ({ signal }) => withAbortableClientTimeout((readSignal) => readOrdersPreview({
      ...filtriLettura, isYearCorrente: false, hasSelectedYear: true, selectedYear: currentYear, periodIds: null,
    }, pageSize, readSignal), "Prima pagina commesse", 12_000, signal),
    staleTime: 60_000,
    retry: false,
  });
  const mostraPrimaPagina = puoAnticipareElenco && !ordersResult && (primaPagina?.orders.length ?? 0) > 0;
  const rawOrders = ordersResult?.orders ?? (mostraPrimaPagina ? primaPagina!.orders : EMPTY_ORDERS);
  const conteggioInAttesa = !isStatusesError && !scopeError && !isOrdersError && (mostraPrimaPagina || isOrdersFetching || !ordersResult);
  const elencoInizializzato = !!ordersResult || mostraPrimaPagina || isOrdersError || viewMode === "pipeline";
  // La pagina taglia l'elenco: una generale può stare qui e le sue commesse in un'altra pagina.
  // I totali della sua riga vogliono tutte le sue commesse, quindi quelle mancanti si leggono a parte.
  const idFiglieFuoriPagina = useMemo(() => {
    const qui = new Set(rawOrders.map((o) => o.id));
    return [...mappaGenerali.generaleDellaFiglia.entries()]
      .filter(([figlia, g]) => qui.has(g.id) && !qui.has(figlia))
      .map(([figlia]) => figlia)
      .sort();
  }, [rawOrders, mappaGenerali]);
  const idFiglieSenzaMargini = useMemo(() => {
    if (scopeMarginsError) return idFiglieFuoriPagina;
    const giaRichieste = new Set(scopeOrderIds);
    return idFiglieFuoriPagina.filter(id => !giaRichieste.has(id));
  }, [idFiglieFuoriPagina, scopeOrderIds, scopeMarginsError]);
  // Le commesse scelte possono stare in altre pagine: si leggono tutte, non solo quelle che si vedono ora.
  const { data: righeDaRaggruppare } = useQuery({
    queryKey: ["orders", "da-raggruppare", effectiveCompany?.id, daRaggruppare],
    enabled: !!effectiveCompany?.id && !!daRaggruppare,
    queryFn: async () => (await readOrdersPage(soloQuesteCommesse(effectiveCompany!.id, daRaggruppare!), 0, Infinity)).orders,
  });
  const { data: marginiFuoriPagina = [] } = useQuery({
    queryKey: ["orders-margin-fuori-pagina", effectiveCompany?.id, idFiglieSenzaMargini],
    enabled: !!effectiveCompany?.id && idFiglieSenzaMargini.length > 0 && (orderPerms.canViewMargins || orderPerms.canViewCosts),
    staleTime: 2 * 60 * 1000,
    meta: { silent: true },
    queryFn: ({ signal }) => leggiEconomiaCommesse<OrderMarginRow>(idFiglieSenzaMargini, {
      companyId: effectiveCompany!.id,
      colonne: COLONNE_ECONOMIA_ELENCO,
      signal,
    }),
  });
  const { data: figlieFuoriPagina = EMPTY_ORDERS } = useQuery({
    queryKey: ["orders", "figlie-fuori-pagina", effectiveCompany?.id, idFiglieFuoriPagina],
    enabled: !!effectiveCompany?.id && idFiglieFuoriPagina.length > 0,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async () => (await readOrdersPage(soloQuesteCommesse(effectiveCompany!.id, idFiglieFuoriPagina), 0, Infinity)).orders,
  });
  const totalCount = ordersResult?.totalCount ?? 0;
  const isOrdersLoading = !!effectiveCompany?.id && !isOrdersError && !mostraPrimaPagina && (isLoadingOrders || !ordersResult || !focusReady);

  const { data: availableYears = [] } = useQuery({
    queryKey: ["orders-available-years", effectiveCompany?.id],
    queryFn: async () => {
      const currentYear = new Date().getFullYear();
      if (!effectiveCompany?.id) return [currentYear];
      const { data, error } = await supabase
        .from("orders")
        .select("created_at")
        .eq("company_id", effectiveCompany.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      // Solo anni con commesse VERE (+ il corrente come paracadute a DB vuoto).
      // Prima il set veniva seminato con anno-1 e anno+1 a prescindere: nel
      // menu compariva un "2027" che aprendo mostrava una lista vuota.
      const years = new Set<number>([currentYear]);
      (data || []).forEach((row) => {
        if (!row.created_at) return;
        const year = new Date(row.created_at).getFullYear();
        if (!Number.isNaN(year)) years.add(year);
      });
      return Array.from(years).sort((a, b) => b - a);
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
  });

  const [compareChart, setCompareChart] = useState(false);
  // Il periodo del confronto resta stabile fino al cambio di giorno locale.
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const comparisonYear = isYearCorrente ? currentYear : hasSelectedYear ? selectedYear! : NaN;
  const comparisonPeriod = useMemo(
    () => annualComparisonPeriod(comparisonYear, new Date(todayStart)),
    [comparisonYear, todayStart],
  );
  const comparisonEnabled = compareChart && !!comparisonPeriod;
  const {data: previousChartOrders = [], isPending: comparisonPending, isError: comparisonError, refetch: retryComparison} = useQuery({
    queryKey: ["orders-monthly-sales-chart", "comparison-v1", effectiveCompany?.id, comparisonPeriod?.previousFrom.toISOString(), comparisonPeriod?.previousTo.toISOString()],
    enabled: !!effectiveCompany?.id && elencoInizializzato && riepilogoVisibile && !isMobile && analisiAperta && orderPerms.canViewOrderAmounts && comparisonEnabled,
    queryFn: ({signal}) => withAbortableClientTimeout(async(readSignal) => {
      if (!effectiveCompany?.id || !comparisonPeriod) return [];
      const columns = `
        id, created_at, total_amount, vat_rate, vat_breakdown, payment_type, financing_cost,
        deposit_amount, deposit_paid, deposit_2_amount, deposit_2_paid,
        balance_amount, balance_paid, financing_amount, financing_paid,
        installments:order_installments(position, type, amount, is_paid, paid_date, expected_date, fattura:documenti_fiscali(id, importo_pagato)),
        variazioni:ordini_variazione(status, impatto_economico, offline_signed_on, firmato_il, approval_recorded_at, richiesto_il, created_at)
      `;
      const buildComparisonQuery = (projection: string, ids?: string[]) => {
      let query = supabase.from("orders").select(projection).eq("company_id", effectiveCompany.id).neq("order_type", "interna").is("deleted_at", null)
        .gte("created_at", comparisonPeriod.previousFrom.toISOString())
        .lt("created_at", comparisonPeriod.previousTo.toISOString());
      if (ids) query = query.in("id", ids);
      return query.order("created_at", {ascending:true}).order("id").abortSignal(readSignal);
      };
      const rows = await readOrderRowsById<OrderWithDetails>(
        (from, to) => buildComparisonQuery("id").range(from, to) as unknown as PromiseLike<{data: {id:string}[] | null; error:unknown}>,
        ids => buildComparisonQuery(columns, ids) as unknown as PromiseLike<{data: OrderWithDetails[] | null; error:unknown}>,
        readSignal,
      );
      return leggiModalitaCommesse(effectiveCompany.id, rows, readSignal);
    }, "Andamento commesse", 20_000, signal),
    staleTime: 5 * 60 * 1000,
  });

  const {data: allOrdersForPipeline = [], isPending: pipelinePending, isLoadingError: pipelineError,
    isRefetchError: pipelineRefreshError, isFetching: pipelineFetching, refetch: retryPipeline} = useQuery({
    queryKey: ["orders-pipeline", effectiveCompany?.id, filterReaderKey(), soloPrimoLivello, idsPipeline, esclusiPipeline, sortField, sortDir],
    enabled: !!effectiveCompany?.id && viewMode === "pipeline" && focusReady && !archivioTabella.caricamento && !archivioTabella.errore && !isLoadingStatuses && !isStatusesError,
    queryFn: ({ signal }) => withAbortableClientTimeout(async (readSignal) => {
      const ids = focusConPipeline;
      if (ids?.length === 0) return [];
      return (await fetchOrderRows(0, Infinity, ids, readSignal)).orders;
    }, "Pipeline commesse", 20_000, signal),
    staleTime: 3 * 60 * 1000,
    meta: { silent: true },
  });
  const conteggioNonDisponibile = isStatusesError || scopeError || (viewMode === "pipeline" ? pipelineError || !!archivioTabella.errore : isOrdersError);
  const conteggioFiltri = conteggioNonDisponibile ? null : viewMode === "pipeline"
    ? (pipelinePending ? null : allOrdersForPipeline.length)
    : (conteggioInAttesa ? null : totalCount);

  const caricaRiepilogo = (signal: AbortSignal) =>
    withAbortableClientTimeout(async (readSignal) => {
      if (!effectiveCompany?.id || !gestione) throw new Error("Perimetro commesse non disponibile.");
      const { rows } = gestione;
      const ticketIds = new Set(gestione.ticketIds);
      const [generaliIds, { incassi: incassiUnita, permute: permuteUnita, statoVendita }] = await Promise.all([
        generaliConfigurate ? leggiIdFuoriDalVenduto(effectiveCompany.id) : [],
        generaliConfigurate ? leggiMovimentiUnita(effectiveCompany.id) : { incassi: undefined, permute: undefined, statoVendita: undefined },
      ]);
      readSignal.throwIfAborted();
      const esclusi = new Set(generaliIds);
      for (const [id, stato] of statoVendita ?? []) if (unitaInVendita(stato)) esclusi.add(id);
      // Le generali aggregano le figlie. Le unità libere e prenotate sono ancora a listino.
      const righeCheContano = rows.filter(order => !esclusi.has(order.id));
      const economicRows = righeCheContano.map(order => orderEconomicsRow(order, incassiUnita, permuteUnita));
      const annual = summarizeOrderEconomics(isYearCorrente ? economicRows.filter(order => orderYear(order) === currentYear) : economicRows);
      const previousRows = isYearCorrente ? righeCheContano.filter(order => orderYear(order) < currentYear) : [];
      const previous = summarizeOrderEconomics(isYearCorrente ? economicRows.filter(order => orderYear(order) < currentYear) : []).gross;
      const previousReasons = Object.fromEntries(previousRows.map(order => [order.id,previousOrderReasons(order,currentYear,lastStatusId,supportStatusId,ticketIds)]));
      const reasons = {work:0,support:0,payment:0};
      Object.values(previousReasons).forEach(values => {
        if (values.includes("Lavori aperti")) reasons.work++;
        if (values.includes("Assistenza aperta")) reasons.support++;
        if (values.includes("Saldo da incassare")) reasons.payment++;
      });
      return { annual, economicRows, excludedIds: [...esclusi], incassiUnita, permuteUnita, previous, reasons, previousReasons };
    }, "Riepilogo commesse", 20_000, signal);

  const chiaveRiepilogo = ["orders-global-stats", "riepilogo-v2", effectiveCompany?.id, yearFilter, currentYear,
    lastStatusId, supportStatusId, generaliConfigurate, orderPerms.canViewTickets] as const;
  const {
    data: globalStats, isLoading: isLoadingGlobalStats, isError: erroreRiepilogo, refetch: retryGlobalStats,
  } = useQuery<Awaited<ReturnType<typeof caricaRiepilogo>>>({
    queryKey: [...chiaveRiepilogo, gestioneResultAt],
    queryFn: ({ signal }) => caricaRiepilogo(signal),
    placeholderData: (previous, query) =>
      chiaveRiepilogo.every((value, index) => query?.queryKey[index] === value) ? previous : undefined,
    enabled: !!gestione && elencoInizializzato,
    staleTime: 5 * 60 * 1000,
  });

  const isGlobalStatsError = errorePerimetro || erroreRiepilogo;
  const riepilogoPeriodo = useMemo(() => {
    if (!globalStats) return null;
    const rows = selectedMonth
      ? globalStats.economicRows.filter(row => orderCreatedMonth(row.created_at) === selectedMonth)
      : globalStats.economicRows;
    const economy = selectedMonth ? summarizeOrderEconomics(rows) : globalStats.annual;
    const support = supportStatusId ? rows.filter(row => row.current_status_id === supportStatusId).length : 0;
    const completed = lastStatusId && lastStatusId !== supportStatusId
      ? rows.filter(row => row.current_status_id === lastStatusId).length : 0;
    return { ...economy, rows, support, completed, open: rows.length - support - completed };
  }, [globalStats, selectedMonth, supportStatusId, lastStatusId]);

  // Preferenze personali per azienda, con migrazione delle colonne scelte in precedenza.
  const isColumnAllowed = (key: string) =>
    (!COLONNE_IMPORTI.has(key) || orderPerms.canViewOrderAmounts) &&
    (!COLONNE_COSTI.has(key) || orderPerms.canViewCosts) &&
    (!COLONNE_MARGINI.has(key) || orderPerms.canViewMargins);
  const unaSolaPipeline = !archivioTabella.caricamento && !archivioTabella.errore && archivioTabella.pipeline.length === 0;
  const definizioneColonne = useMemo(() => COLONNE_COMMESSE.filter(c =>
    (!COLONNE_IMPORTI.has(c.chiave) || orderPerms.canViewOrderAmounts) &&
    (!COLONNE_COSTI.has(c.chiave) || orderPerms.canViewCosts) &&
    (!COLONNE_MARGINI.has(c.chiave) || orderPerms.canViewMargins) &&
    // Con una sola pipeline la colonna direbbe «Principale» su ogni riga.
    (c.chiave !== "pipeline" || !unaSolaPipeline)
  ), [orderPerms.canViewOrderAmounts, orderPerms.canViewCosts, orderPerms.canViewMargins, unaSolaPipeline]);
  const colonneCommesse = useColonneTabella("commesse", definizioneColonne, VECCHIE_COLONNE_COMMESSE, traduciColonneCommesse);
  const visibleColumns = colonneCommesse.visibili;

  const mostraDettagli = servonoDettagliElenco(viewMode, isMobile, visibleColumns, orderPerms.canViewCosts);
  const orderIds = useMemo(() => rawOrders.map(o => o.id).sort(), [rawOrders]);

  // Materiali, personale, squadre e venditori delle commesse della pagina, e i
  // fornitori dei materiali, in una lettura sola (23/10/2026): erano cinque
  // richieste, ognuna a ripreparare le regole di accesso della sua tabella.
  // Stesse colonne di prima: il resto della pagina non cambia.
  const { data: dettagli } = useQuery({
    queryKey: ["elenco-commesse-dettagli", effectiveCompany?.id, orderIds],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("elenco_commesse_dettagli", { p_order_ids: orderIds }).abortSignal(signal);
      if (error) throw error;
      return data as {
        materiali: Array<{ order_id: string; purchase_price: number | null; quantity: number | null; vat_rate: number | null; supplier_id: string | null }>;
        personale: Array<{ order_id: string; total_cost: number | null; employee_id: string | null; employee: { id: string; first_name: string; last_name: string } | null }>;
        squadre: Array<{ order_id: string; total_cost: number | null; vat_rate: number | null; external_team_id: string | null; external_team: { id: string; name: string } | null }>;
        venditori: Array<{ order_id: string; commission_amount: number | null; deduction_amount: number | null; salesperson_id: string | null; salesperson: { id: string; first_name: string; last_name: string } | null }>;
        fornitori: Array<{ id: string; name: string }>;
      };
    },
    enabled: !!effectiveCompany?.id && mostraDettagli && orderIds.length > 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const itemCosts = useMemo(() => dettagli?.materiali ?? [], [dettagli]);
  const employeeCosts = useMemo(() => dettagli?.personale ?? [], [dettagli]);
  const externalTeamCosts = useMemo(() => dettagli?.squadre ?? [], [dettagli]);
  const salespeopleData = useMemo(() => dettagli?.venditori ?? [], [dettagli]);

  // Build name maps
  const salespeopleMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const sp of salespeopleData) {
      const p = sp.salesperson;
      if (p) {
        const name = `${p.first_name} ${p.last_name}`;
        const existing = map.get(sp.order_id) || [];
        if (!existing.includes(name)) existing.push(name);
        map.set(sp.order_id, existing);
      }
    }
    return map;
  }, [salespeopleData]);

  const laborMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const e of employeeCosts) {
      const emp = e.employee;
      if (emp) {
        const name = `${emp.first_name} ${emp.last_name}`;
        const existing = map.get(e.order_id) || [];
        if (!existing.includes(name)) existing.push(name);
        map.set(e.order_id, existing);
      }
    }
    for (const costoSquadra of externalTeamCosts) {
      const team = costoSquadra.external_team;
      if (team) {
        const existing = map.get(costoSquadra.order_id) || [];
        if (!existing.includes(team.name)) existing.push(team.name);
        map.set(costoSquadra.order_id, existing);
      }
    }
    return map;
  }, [employeeCosts, externalTeamCosts]);

  const supplierProfiles = useMemo(() => dettagli?.fornitori ?? [], [dettagli]);

  const supplierMap = useMemo(() => {
    const nameMap = new Map(supplierProfiles.map(s => [s.id, s.name]));
    const map = new Map<string, string[]>();
    for (const item of itemCosts) {
      if (!item.supplier_id) continue;
      const name = nameMap.get(item.supplier_id);
      if (name) {
        const existing = map.get(item.order_id) || [];
        if (!existing.includes(name)) existing.push(name);
        map.set(item.order_id, existing);
      }
    }
    return map;
  }, [itemCosts, supplierProfiles]);

  // Options are company-wide; a person on page 3 must be selectable on page 1.
  const {data: filterOptions, isError: filterOptionsError, refetch: retryFilterOptions} = useQuery({
    queryKey:["orders-filter-options",effectiveCompany?.id],
    enabled:!!effectiveCompany?.id && sidebarOpen,
    staleTime:5 * 60 * 1000,
    queryFn:async () => {
      const [salespeople,employees,teams,suppliers] = await Promise.all([
        readAllOrderRows((from,to) => supabase.from("salespeople").select("id, first_name, last_name").eq("company_id",effectiveCompany!.id).order("id").range(from,to)),
        readAllOrderRows((from,to) => supabase.from("employees").select("id, first_name, last_name").eq("company_id",effectiveCompany!.id).order("id").range(from,to)),
        readAllOrderRows((from,to) => supabase.from("external_teams").select("id, name").eq("company_id",effectiveCompany!.id).order("id").range(from,to)),
        readAllOrderRows((from,to) => supabase.from("suppliers").select("id, name").eq("company_id",effectiveCompany!.id).order("id").range(from,to)),
      ]);
      const byName = (a:{name:string},b:{name:string}) => a.name.localeCompare(b.name,"it");
      return {
        salespeople:salespeople.map(person=>({id:person.id,name:`${person.first_name} ${person.last_name}`})).sort(byName),
        labor:[...employees.map(person=>({id:`emp-${person.id}`,name:`${person.first_name} ${person.last_name}`})),...teams.map(team=>({id:`team-${team.id}`,name:team.name}))].sort(byName),
        suppliers:suppliers.map(supplier=>({id:supplier.id,name:supplier.name})).sort(byName),
      };
    },
  });
  const uniqueSalespeople = filterOptions?.salespeople ?? [];
  const uniqueLabor = filterOptions?.labor ?? [];
  const uniqueSuppliers = filterOptions?.suppliers ?? [];

  const orders = rawOrders;

  // Snapshot economico canonico per la pagina corrente. "marginReliable"
  // descrive la completezza minima del dato, non se il margine e' positivo.
  const orderCostsMap = useMemo(() => {
    const map = new Map<string, {
      variableCosts: number;
      grossMargin: number;
      marginPercent: number;
      marginReliable: boolean;
      avanzamento: number | null;
    }>();

    for (const row of [...(scopeMargins ?? []), ...marginiFuoriPagina]) {
      if (!row.id) continue;
      const variableCosts = Number(row.consuntivo || 0);
      map.set(row.id, {
        variableCosts,
        grossMargin: Number(row.margine || 0),
        marginPercent: Number(row.margine_perc || 0),
        marginReliable: orderMarginKind(row) !== "missing_costs",
        avanzamento: row.percentuale_avanzamento == null ? null : Number(row.percentuale_avanzamento),
      });
    }

    return map;
  }, [scopeMargins, marginiFuoriPagina]);

  const { mutateAsync: updateOrderStatus } = useMutation({
    mutationFn: async ({ orderId, statusId }: { orderId: string; statusId: string }) => {
      const current=visibleOrders.find(o=>o.id===orderId);
      if (!orderAccess[orderStatusAction(statuses,{current_status_id:current?.current_status_id},statusId)]) throw new Error(t("Non hai il permesso di modificare questa commessa."));
      if (orderAccess.scoped) {
        if (!effectiveCompany?.id) throw new Error(t("Azienda non trovata"));
        await changeAuthorizedOrderStatus({ companyId: effectiveCompany.id, orderId, statusId });
        return;
      }
      const { error } = await supabase.rpc("change_order_status", {
        p_order_id: orderId,
        p_new_status_id: statusId,
        p_changed_by: user?.id || "",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      refreshOrderScope();
      toast({ title: t("Stato aggiornato"), description: t("La commessa è stata spostata al nuovo stato") });
    },
    onError: () => {
      toast({ title: t("Errore"), description: t("Impossibile aggiornare lo stato della commessa"), variant: "destructive" });
    },
  });

  // Eliminazione commesse: richiede il permesso dedicato "Elimina Ordini"
  // (can_delete_orders) — prima il toggle esisteva nella dialog ma non era
  // applicato da nessuna parte.
  const canDeleteOrders = orderAccess.trash;
  const [trashOpen,setTrashOpen]=useState(false);
  // Creare una commessa scrive su orders: la RLS chiede can_edit_orders, che
  // in DB segue la visibilità salvo «Sola lettura». Il bottone legge lo stesso.
  const canCreateOrders = orderAccess.create;
  const createOrdersBlockedTitle = orderPerms.solaLettura ? t("Sei in sola lettura") : t("Non hai il permesso di modifica");

  const deleteOrderMutation = useMutation({
    mutationFn: async ({ orderId, scollega }: { orderId: string; scollega?: boolean }) => {
      const companyId = effectiveCompany?.id;
      if (!companyId) throw new Error(t("Nessuna azienda selezionata."));
      if (!canDeleteOrders) throw new Error(t("Non hai il permesso di eliminare le commesse (chiedi all'amministratore)."));
      return deleteOrderCascading(orderId, companyId, scollega, orderAccess.scoped);
    },
    onSuccess: () => {
      refreshOrderScope();
      toast({ title: t("Commessa nel cestino"), description: t("Puoi ripristinarla dal cestino dell’elenco commesse") });
    },
    onError: (error) => {
      // Il rifiuto «ci sono documenti collegati» apre la seconda conferma nel dialog: niente toast rosso.
      if (commessaTrattenutaDaiDocumenti(error)) return;
      toast({
        title: t("Errore"),
        description: error instanceof Error ? error.message : t("Impossibile eliminare la commessa"),
        variant: "destructive",
      });
    },
  });

  const [isBulkUpdating, setIsBulkUpdating] = useState(false);

  // 2026-05-27 (perfezione iter 12): Promise.allSettled invece di Promise.all.
  // PRIMA: se una sola commessa falliva (RLS, FK, network) → Promise.all
  // rigettava tutto il batch e l'utente vedeva un toast "Impossibile aggiornare
  // alcune commesse" senza sapere quali erano OK e quali no. Le commesse OK
  // erano state effettivamente aggiornate ma l'UI non lo riflette finché non
  // re-fetcha. Pessimo per bulk da 20+ righe.
  // ORA: tutte le operazioni vengono attese, poi mostro un riepilogo
  // accurato ("18 ok, 2 falliti"). Le query vengono comunque invalidate
  // così l'UI riflette esattamente lo stato server.
  const handleBulkStatusChange = async (orderIds: string[], statusId: string) => {
    setIsBulkUpdating(true);
    try {
      const results = await Promise.allSettled(
        orderIds.map((orderId) => updateOrderStatus({ orderId, statusId }))
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      const ok = results.length - failed;
      refreshOrderScope();
      if (failed === 0) {
        toast({
          title: t("Stato aggiornato"),
          description: t(ok === 1 ? "{n} ordine aggiornato" : "{n} ordini aggiornati", { n: ok }),
        });
      } else if (ok === 0) {
        toast({
          title: t("Aggiornamento fallito"),
          description: t("Nessuna commessa aggiornata ({n} errori). Riprova o contatta l'assistenza.", { n: failed }),
          variant: "destructive",
        });
      } else {
        toast({
          title: t("Aggiornamento parziale"),
          description: t("{ok} aggiornati · {falliti} falliti. Le righe fallite restano col vecchio stato.", { ok, falliti: failed }),
          variant: "destructive",
        });
      }
    } finally {
      setIsBulkUpdating(false);
    }
  };

  // Seconda conferma di gruppo: le commesse che il database ha trattenuto perché hanno documenti collegati.
  const [bloccateDaDocumenti, setBloccateDaDocumenti] = useState<string[]>([]);

  const spostaNelCestino = async (orderIds: string[], scollega: boolean) => {
    const companyId = effectiveCompany?.id;
    if (!companyId) {
      toast({ title: t("Errore"), description: t("Nessuna azienda selezionata."), variant: "destructive" });
      return;
    }
    const results = await Promise.allSettled(
      orderIds.map((orderId) => deleteOrderCascading(orderId, companyId, scollega, orderAccess.scoped))
    );
    const trattenute = scollega ? [] : orderIds.filter((_, i) => {
      const r = results[i];
      return r.status === "rejected" && commessaTrattenutaDaiDocumenti(r.reason);
    });
    const failed = results.filter((r) => r.status === "rejected").length - trattenute.length;
    const ok = results.length - failed - trattenute.length;
    refreshOrderScope();
    setBloccateDaDocumenti(trattenute);
    const primoErrore = (results.find((r) => r.status === "rejected" && !commessaTrattenutaDaiDocumenti(r.reason)) as PromiseRejectedResult | undefined)?.reason?.message;
    if (ok > 0) {
      toast({
        title: t("Commesse nel cestino"),
        description: t(ok === 1 ? "{n} commessa spostata nel cestino" : "{n} commesse spostate nel cestino", { n: ok }),
      });
    }
    if (failed > 0) {
      toast({
        title: ok === 0 ? t("Eliminazione fallita") : t("Eliminazione parziale"),
        description: t("{falliti} non spostate: {motivo}", { falliti: failed, motivo: primoErrore ?? t("verifica permessi o riprova.") }),
        variant: "destructive",
      });
    }
  };

  const handleBulkDelete = async (orderIds: string[]) => {
    if (!canDeleteOrders) {
      toast({ title: t("Permesso mancante"), description: t("Non hai il permesso di eliminare le commesse (chiedi all'amministratore)."), variant: "destructive" });
      return;
    }
    setIsBulkUpdating(true);
    try {
      await spostaNelCestino(orderIds, false);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleStatusChange = async (orderId: string, newStatusId: string) => {
    await updateOrderStatus({ orderId, statusId: newStatusId });
  };

  const hasDateFilters = contractDateRange.from || contractDateRange.to ||
    warehouseDateRange.from || warehouseDateRange.to ||
    expectedDateRange.from || expectedDateRange.to;

  const nAltriFiltri = [
    hasDateFilters, paymentFilter !== "all", generaliFilter !== "all", monthFilter !== "all",
    customerFilter !== "all", supplierFilter !== "all", salespersonFilter !== "all", laborFilter !== "all",
    amountMin || amountMax, controlFocus !== "all", isYearCorrente && scopeGroup !== "all", hideCompleted,
  ].filter(Boolean).length + countActiveFilters(sidebarFilters);
  const nFiltriCompatti = nAltriFiltri + Number(statusFilter !== "all") + Number(yearFilter !== "corrente");
  const hasAnyFilter = !!searchQuery || nFiltriCompatti > 0;

  // Una riga per cliente, anche quando lo stesso cliente ha migliaia di commesse.
  // L'embed vuoto verifica solo l'esistenza di una commessa visibile e attiva.
  const { data: allCustomersWithOrders = [], isError: customersError, refetch: retryCustomers } = useQuery({
    queryKey: ["orders-customer-options", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id && sidebarOpen,
    staleTime: 5 * 60 * 1000,
    queryFn: async ({ signal }) => {
      const clienti = await readOrderCustomers(effectiveCompany!.id, signal);
      return clienti.map(({ id, first_name, last_name }) => ({
        id, name: [first_name, last_name].filter(Boolean).join(" ").trim() || t("Senza nome"),
      })).sort((a, b) => a.name.localeCompare(b.name, "it"));
    },
  });

  // Mantieni in dropdown il cliente attualmente selezionato anche se la
  // query non l'ha (ancora) caricato — evita "Seleziona cliente" che
  // svuota il filtro mentre l'utente sta navigando.
  const uniqueCustomers = useMemo(() => {
    if (allCustomersWithOrders.length > 0) return allCustomersWithOrders;
    // Fallback (mentre carica o se 0 commesse): deriva dalla pagina corrente.
    const map = new Map<string, { id: string; name: string }>();
    orders.forEach((order) => {
      if (order.customer && order.customer_id) {
        map.set(order.customer_id, {
          id: order.customer_id,
          name: `${order.customer.first_name} ${order.customer.last_name}`,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allCustomersWithOrders, orders]);

  const clearAllFilters = () => {
    setSidebarFilters({...INITIAL_FILTER_STATE});
    setSearchQuery("");
    setStatusFilter("all");
    setPaymentFilter("all");
    setGeneraliFilter("all");
    setCustomerFilter("all");
    setYearFilter("corrente");
    setAmountMin("");
    setAmountMax("");
    setMonthFilter("all");
    setSalespersonFilter("all");
    setLaborFilter("all");
    setSupplierFilter("all");
    setControlFocus("all");
    setScopeGroup("all");
    setHideCompleted(false);
    setContractDateRange({ from: undefined, to: undefined });
    setWarehouseDateRange({ from: undefined, to: undefined });
    setExpectedDateRange({ from: undefined, to: undefined });
    setPage(1);
  };

  const handleMonthChange = (value: string) => {
    setURLParams({monthFilter:value,contractFrom:"",contractTo:""});
    setPage(1);
  };
  const handleYearChange = (value: string) => {
    setYearFilter(value);
    setScopeGroup("all");
    setPage(1);
  };

  // Reset page to 1 when any filter changes
  const filterKey = `${searchQuery}|${statusFilter}|${paymentFilter}|${generaliFilter}|${customerFilter}|${yearFilter}|${amountMin}|${amountMax}|${monthFilter}|${salespersonFilter}|${laborFilter}|${supplierFilter}|${controlFocus}|${scopeGroup}|${hideCompleted}|${contractDateRange.from}|${contractDateRange.to}|${warehouseDateRange.from}|${warehouseDateRange.to}|${expectedDateRange.from}|${expectedDateRange.to}|${JSON.stringify(sidebarFilters)}`;
  // Il reset e' intenzionale: evita di lasciare l'utente su una pagina vuota
  // quando un filtro server-side riduce il numero totale di risultati.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setPage(1); }, [filterKey]);

  // Server-side pagination
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const showingFrom = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const showingTo = Math.min(page * pageSize, totalCount);

  // Da telefono la parte blu è il riassunto dei soldi. Fatturato: il registro vendite, come nel cruscotto.
  const { data: kpiFatturazione, isLoading: billingLoading } = useDashboardBillingKPI(
    effectiveCompany?.id ?? null, elencoInizializzato && orderPerms.canViewBilling && sceltaRiepilogo.riquadri.includes("fatturato"));
  const costiSostenuti = useMemo(() => {
    if (!scopeMargins || !riepilogoPeriodo) return null;
    const delPeriodo = new Set(riepilogoPeriodo.ids);
    return scopeMargins.reduce((somma, riga) => (riga.id && delPeriodo.has(riga.id) ? somma + Number(riga.consuntivo ?? 0) : somma), 0);
  }, [scopeMargins, riepilogoPeriodo]);

  const visibleOrders = orders;
  // Il costo previsto delle commesse in pagina: «da sostenere» e % sul previsto (Costi variabili),
  // margine previsto (Margine), costi rispetto al lavoro (Avanzamento).
  const idPrevisto = [...new Set([...visibleOrders, ...figlieFuoriPagina].map((o) => o.id))].sort();
  const { data: costiPrevisti } = useQuery({
    queryKey: ["orders-costo-previsto-v3", effectiveCompany?.id, idPrevisto],
    enabled: !!effectiveCompany?.id && idPrevisto.length > 0 && orderPerms.canViewCosts
      && ["variableCosts", "expected_costs", "costs_to_go", "margin", "earned", "expected_margin", "avanzamento"].some((c) => visibleColumns.has(c)),
    staleTime: 2 * 60 * 1000,
    meta: { silent: true },
    queryFn: () => leggiCostoPrevistoCommesse(idPrevisto),
  });
  const visibleTotalCount = totalCount;
  const visibleShowingFrom = showingFrom;
  const visibleShowingTo = showingTo;

  const monthlySalesChart = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, index) => {
      const date = isYearCorrente || (hasSelectedYear && selectedYear)
        ? new Date(isYearCorrente ? currentYear : selectedYear!, index, 1)
        // dal primo del mese: a fine mese (29-31) setMonth saltava un mese e ne ripeteva un altro
        : new Date(new Date().getFullYear(), new Date().getMonth() - (11 - index), 1);
      date.setDate(1);
      date.setHours(0, 0, 0, 0);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const monthLabel = date.toLocaleDateString(intlCampo(), { month: "short" }).replace(".", "");
      return {
        key,
        mese: hasSelectedYear ? monthLabel : `${monthLabel} '${String(date.getFullYear()).slice(-2)}`,
        venduto: 0,
        incassato: 0,
        commesse: 0,
        daIncassare: 0,
      };
    });
    const byKey = new Map(months.map((month) => [month.key, month]));

    for (const order of globalStats?.economicRows ?? []) {
      const key = orderCreatedMonth(order.created_at);
      const month = key ? byKey.get(key) : undefined;
      if (!month) continue;
      month.commesse += 1;
      month.venduto += order.sold;
      month.incassato += order.collected;
      month.daIncassare += order.pending;
    }

    return months;
  }, [globalStats, hasSelectedYear, selectedYear, isYearCorrente, currentYear]);

  const chartWithComparison = useMemo(() => {
    if (!globalStats || !comparisonEnabled || !comparisonPeriod || comparisonPending || comparisonError) return monthlySalesChart;
    const excluded = new Set(globalStats.excludedIds);
    const previous = previousChartOrders.filter(order => !excluded.has(order.id)).map(order =>
      orderEconomicsRow(order, globalStats.incassiUnita, globalStats.permuteUnita),
    );
    const values = (rows: typeof previous) => rows.map(order => ({
      created_at: order.created_at, venduto: order.sold, incassato: order.collected, daIncassare: order.pending,
    }));
    return comparableOrderMonths(monthlySalesChart, values(globalStats.economicRows), values(previous), comparisonPeriod);
  }, [comparisonEnabled, comparisonPeriod, comparisonPending, comparisonError, monthlySalesChart, globalStats, previousChartOrders]);
  const ordersPerMonth = monthlySalesChart.reduce((sum, entry) => sum + entry.commesse, 0) / monthlySalesChart.length;

  // Export CSV
  // M2 — Export CSV con tutti i filtri attivi (non solo i 20 della pagina corrente)
  const prepareExportData = async (soloQueste?: string[]) => {
    if (!effectiveCompany?.id) return null;
    toast({ title: t("Esportazione in corso...") });

    try {
    const scelte = soloQueste && new Set(soloQueste);
    const allOrders = (await fetchOrderRows(0, Infinity)).orders.filter((o) => !scelte || scelte.has(o.id));
    if (!allOrders.length) { toast({title:t("Nessuna commessa da esportare")}); return null; }

    const exportCostsMap = new Map<string, {variableCosts:number;grossMargin:number;marginPercent:number;marginReliable:boolean}>();
    if (orderPerms.canViewMargins || orderPerms.canViewCosts) {
      const marginRows = await leggiEconomiaCommesse<OrderMarginRow>(allOrders.map(order => order.id), {
        companyId: effectiveCompany.id,
        colonne: COLONNE_MARGINI_COMMESSE,
      });
      for (const row of marginRows) {
        if (!row.id) continue;
        const variableCosts = Number(row.consuntivo || 0);
        exportCostsMap.set(row.id, {
          variableCosts,
          grossMargin: Number(row.margine || 0),
          marginPercent: Number(row.margine_perc || 0),
          marginReliable: orderMarginKind(row) !== "missing_costs",
        });
      }
    }

    const columns: { key: string; label: string }[] = [
      { key: "order_code", label: "Codice Commessa" },
      { key: "customer", label: "Cliente" },
      { key: "description", label: "Descrizione" },
      { key: "total_amount", label: "Imponibile" },
      { key: "vat_amount", label: "IVA" },
      { key: "total_gross", label: "Totale Ivato" },
      { key: "collected", label: "Incassato" },
      { key: "due", label: "Da Incassare" },
      { key: "deposit_amount", label: "Acconto 1" },
      { key: "deposit_2_amount", label: "Acconto 2" },
      { key: "financing_amount", label: "Finanziamento" },
      { key: "balance_amount", label: "Saldo" },
      { key: "variable_costs", label: "Costi Diretti" },
      { key: "gross_margin", label: "Contratto − costi registrati" },
      { key: "margin_percent", label: "Contratto − costi registrati %" },
      { key: "economic_quality", label: "Qualita Dati Economici" },
      { key: "status", label: "Stato" },
      { key: "created_at", label: "Data Contratto" },
      { key: "warehouse_arrival_date", label: "Data Magazzino" },
      { key: "expected_date", label: "Data Posa" },
      { key: "payment_status", label: "Stato Pagamenti" },
    ];
    const financialColumns = new Set(["total_amount","vat_amount","total_gross","collected","due","deposit_amount","deposit_2_amount","financing_amount","balance_amount","payment_status"]);
    const costColumns = new Set(["variable_costs"]);
    const marginColumns = new Set(["gross_margin","margin_percent","economic_quality"]);
    const permittedColumns = columns.filter(column => (!financialColumns.has(column.key) || orderPerms.canViewOrderAmounts) &&
      (!costColumns.has(column.key) || orderPerms.canViewCosts) && (!marginColumns.has(column.key) || orderPerms.canViewMargins));
    const rows = allOrders.map((o) => {
      const pending = getPendingPayments(o);
      // Imponibile e IVA del valore pattuito (contratto più varianti), come il Totale Ivato.
      const imponibile = contrattoPattuito(o);
      const totalGross = getGrossOrderAmount(o);
      const vatAmount = Math.round((totalGross - imponibile) * 100) / 100;
      const collected = getAmountCollected(o);
      const due = getAmountDue(o);
      const costs = exportCostsMap.get(o.id);
      return {
        order_code: o.order_code || "",
        customer: o.customer ? `${o.customer.first_name} ${o.customer.last_name}` : "",
        description: o.description,
        total_amount: String(imponibile),
        vat_amount: String(vatAmount),
        total_gross: String(totalGross),
        collected: String(collected),
        due: String(due),
        deposit_amount: String(o.deposit_amount || 0),
        deposit_2_amount: String(o.deposit_2_amount || 0),
        financing_amount: String(o.financing_amount || 0),
        balance_amount: String(o.balance_amount || 0),
        variable_costs: String(costs?.variableCosts ?? 0),
        gross_margin: costs?.marginReliable ? String(costs.grossMargin) : "",
        margin_percent: costs?.marginReliable ? `${costs.marginPercent.toFixed(1)}%` : "",
        economic_quality: costs?.marginReliable ? "Dati attendibili" : "Costi da completare",
        status: o.status?.name || "",
        created_at: o.created_at ? format(new Date(o.created_at), "dd/MM/yyyy") : "",
        warehouse_arrival_date: o.warehouse_arrival_date ? format(new Date(o.warehouse_arrival_date), "dd/MM/yyyy") : "",
        expected_date: o.expected_date ? format(new Date(o.expected_date), "dd/MM/yyyy") : "",
        payment_status: pending.length > 0 ? pending.join(", ") : "Tutto pagato",
      };
    });
    return { rows, columns:permittedColumns, count: allOrders.length };
    } catch {
      toast({title:t("Esportazione non riuscita"),description:t("Non è stato possibile leggere tutte le commesse. Riprova."),variant:"destructive"});
      return null;
    }
  };

  const exportOrdersCSV = async () => {
    const result = await prepareExportData();
    if (!result) return;
    exportToCSV(result.rows, result.columns, `commesse-${format(new Date(), "yyyy-MM-dd")}.csv`);
    toast({ title: t("CSV esportato — {n} commesse", { n: result.count }) });
  };

  const exportOrdersXLSX = async (soloQueste?: string[]) => {
    const result = await prepareExportData(soloQueste);
    if (!result) return;
    await exportToXLSX(result.rows, result.columns, `commesse-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
    // Una commessa scelta e poi esclusa dai filtri non è fra quelle lette: si dice, non si tace.
    const fuori = (soloQueste?.length ?? result.count) - result.count;
    toast({ title: t("Excel esportato — {n} commesse", { n: result.count }), description: fuori > 0 ? t("Commesse scelte ma nascoste dai filtri, non esportate: {n}", { n: fuori }) : undefined });
  };

  // Export PDF: tabella ordini landscape
  const exportOrdersPDF = async () => {
    const result = await prepareExportData();
    if (!result || result.count === 0) {
      toast({ title: t("Nessuna commessa"), description: t("Non ci sono commesse da esportare."), variant: "destructive" });
      return;
    }
    try {
      const jsPDFModule = await import("jspdf");
      const jsPDF = jsPDFModule.default ?? jsPDFModule.jsPDF;
      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
      doc.setFontSize(14);
      doc.text(`${effectiveCompany?.name ?? "Azienda"} — Commesse`, 40, 40);
      doc.setFontSize(9);
      doc.text(`Esportato il ${format(new Date(), "dd/MM/yyyy HH:mm")} — ${result.count} commesse`, 40, 56);

      const cols = [
        { key: "order_code", label: "Codice", w: 60 },
        { key: "customer", label: "Cliente", w: 150 },
        { key: "description", label: "Descrizione", w: 180 },
        { key: "total_gross", label: "Tot. IVA incl.", w: 70, align: "right" as const },
        { key: "status", label: "Stato", w: 80 },
        { key: "created_at", label: "Contratto", w: 70 },
        { key: "expected_date", label: "Posa", w: 70 },
        { key: "payment_status", label: "Pagamenti", w: 110 },
      ].filter(column => result.columns.some(permitted => permitted.key === column.key));
      let y = 80;
      let x = 40;

      // Header
      doc.setFont("helvetica", "bold");
      doc.setFillColor(240, 240, 240);
      doc.rect(40, y - 12, cols.reduce((a, c) => a + c.w, 0), 18, "F");
      cols.forEach((c) => {
        doc.text(c.label, x + 4, y);
        x += c.w;
      });
      y += 14;
      doc.setFont("helvetica", "normal");

      result.rows.forEach((row, i) => {
        if (y > 550) {
          doc.addPage();
          y = 40;
        }
        x = 40;
        if (i % 2 === 1) {
          doc.setFillColor(250, 250, 250);
          doc.rect(40, y - 10, cols.reduce((a, c) => a + c.w, 0), 14, "F");
        }
        cols.forEach((c) => {
          const val = String(row[c.key as keyof typeof row] ?? "");
          const maxLen = Math.floor(c.w / 5);
          const trimmed = val.length > maxLen ? val.slice(0, maxLen - 1) + "…" : val;
          if (c.align === "right" && val) {
            const formatted = String(row[c.key as keyof typeof row] ?? "").includes(".")
              ? `€ ${Number(row[c.key as keyof typeof row]).toLocaleString("it-IT", { minimumFractionDigits: 2, useGrouping: true })}`
              : trimmed;
            doc.text(formatted, x + c.w - 4, y, { align: "right" });
          } else {
            doc.text(trimmed, x + 4, y);
          }
          x += c.w;
        });
        y += 13;
      });

      doc.save(`commesse-${format(new Date(), "yyyy-MM-dd")}.pdf`);
      toast({ title: t("PDF esportato — {n} commesse", { n: result.count }) });
    } catch (e) {
      toast({
        title: t("Errore export PDF"),
        description: e instanceof Error ? e.message : t("Generazione PDF fallita"),
        variant: "destructive",
      });
    }
  };

  // Export PDF: una scheda completa per ogni cliente con i suoi ordini
  // Export schede clienti PDF: apre dialog con quantity selector + progress bar
  // (vedi CustomerSheetsExportDialog per il fix del bug "1000 schede").
  const openCustomerSheetsDialog = () => setCustomerSheetsOpen(true);

  // Import handler
  const importUserId = user?.id ?? null;
  const handleOrdersImport = useCallback(async (rows: Record<string, string>[]) => {
    if (!orderAccess.create) throw new Error(t("Non hai il permesso di creare commesse."));
    if (!effectiveCompany?.id) return { success: 0, errors: [t("Azienda non trovata")] };

    // Solo i clienti: un'email di un dipendente non può intestare la commessa.
    const { data: clienti, error: clientiErr } = await (supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Array<{ id: string; email?: string | null }> | null; error: { message: string } | null }>;
    }).rpc("get_company_customers", { p_company_id: effectiveCompany.id });
    if (clientiErr) return { success: 0, errors: [t("Clienti non leggibili: {errore}", { errore: clientiErr.message })] };
    const clientePerEmail = new Map((clienti || []).filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c.id]));

    // Get default status
    const { data: defaultStatus } = await supabase
      .from("order_statuses")
      .select("id")
      .eq("company_id", effectiveCompany.id)
      .eq("is_default", true)
      .limit(1);
    const defaultStatusId = defaultStatus?.[0]?.id || null;

    // B5 — fetch codici ordine esistenti per evitare duplicati
    const { data: existingCodes } = await supabase
      .from("orders")
      .select("order_code")
      .eq("company_id", effectiveCompany.id)
      .not("order_code", "is", null);
    const existingCodeSet = new Set<string>((existingCodes || []).flatMap(r => r.order_code ? [r.order_code.trim().toLowerCase()] : []));

    let success = 0;
    const errors: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      try {
        const esito = commessaDaRiga(rows[i], {
          aziendaId: effectiveCompany.id,
          clientePerEmail,
          codiciEsistenti: existingCodeSet,
          statoPredefinito: defaultStatusId,
        });
        if ("errore" in esito) { errors.push(t("Riga {n}: {errore}", { n: i + 1, errore: esito.errore })); continue; }

        // Stessa creazione del modulo Nuova Commessa: stato, storico, rate e autore.
        const rate=esito.rate.map((r) => ({ position: r.position, label: r.label, type: r.type, amount: r.amount, is_paid: false }));
        if(orderAccess.scoped) {
          await createAuthorizedOrder({companyId:effectiveCompany.id,data:esito.ordine,items:[],installments:rate});
        } else {
        const { error } = await (supabase as unknown as {
          rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
        }).rpc("create_order_atomic", {
          p_order_data: esito.ordine,
          p_items: [],
          p_salesperson: null,
          p_user_id: importUserId,
          p_installments: rate,
        });
        if (error) throw error;
        }
        if (esito.codice) existingCodeSet.add(esito.codice.toLowerCase());
        success++;
      } catch (err) {
        errors.push(t("Riga {n}: {errore}", { n: i + 1, errore: messaggioErrore(err, t("Errore")) }));
      }
    }

    refreshOrderScope();
    return { success, errors };
  }, [effectiveCompany, importUserId, refreshOrderScope, t, orderAccess.create, orderAccess.scoped]);

  const hasStatsError = isStatusesError || (isGlobalStatsError && !globalStats);
  const isEconomicStatsLoading = !!effectiveCompany?.id && !hasStatsError && (
    isLoadingGlobalStats ||
    !globalStats
  );

  // Riepilogo commesse: i riquadri e il grafico li sceglie l'azienda; chi guarda vede solo quelli che i suoi permessi consentono.
  const [sceltaRiepilogoAperta, setSceltaRiepilogoAperta] = useState(false);
  const permessiRiepilogo = {
    importi: orderPerms.canViewOrderAmounts, costi: orderPerms.canViewCosts, margini: orderPerms.canViewMargins,
    // Anche a chi fattura con un altro programma: il registro vendite conta pure le fatture importate.
    fatturazione: orderPerms.canViewBilling,
    appalti: modelliGenerali.includes("appalto"), operazioni: modelliGenerali.includes("sviluppo") || modelliGenerali.includes("compravendita"),
  };
  const margineMedio = useMemo(() => directMarginSummary(scopeMargins ?? [], new Set(riepilogoPeriodo?.ids ?? [])), [scopeMargins, riepilogoPeriodo]);
  const completatePeriodo = useMemo(() => {
    const ids = new Set(riepilogoPeriodo?.ids ?? []);
    return new Set((riepilogoPeriodo?.rows ?? []).filter(order => ids.has(order.id) && !!lastStatusId && order.current_status_id === lastStatusId).map(order => order.id));
  }, [riepilogoPeriodo, lastStatusId]);
  const margineConseguito = useMemo(() => directMarginSummary(scopeMargins ?? [], completatePeriodo), [scopeMargins, completatePeriodo]);
  // Margine cantieri a fine lavori (07/12/2026): le commesse aperte contano col costo previsto delle
  // lavorazioni, non coi soli costi registrati, che le facevano sembrare molto più ricche del vero
  // (Demo 2: 39% contro il 3,2% delle commesse finite). Lo calcola il database in una lettura.
  const idsPeriodo = useMemo(() => [...new Set(riepilogoPeriodo?.ids ?? [])].sort(), [riepilogoPeriodo]);
  const { data: previstiPeriodo } = useQuery({
    queryKey: ["orders-costo-previsto-v3", effectiveCompany?.id, idsPeriodo],
    enabled: !!effectiveCompany?.id && idsPeriodo.length > 0 && orderPerms.canViewCosts && riepilogoVisibile,
    staleTime: 2 * 60 * 1000,
    meta: { silent: true },
    queryFn: () => leggiCostoPrevistoCommesse(idsPeriodo),
  });
  const margineAFine = useMemo(() => previstiPeriodo && scopeMargins
    ? margineCantieriAFine(scopeMargins, new Set(idsPeriodo), previstiPeriodo, completatePeriodo) : null,
  [previstiPeriodo, scopeMargins, idsPeriodo, completatePeriodo]);
  /** Costi diretti a fine lavori sul venduto (senza IVA): il complemento del margine cantieri. */
  const incidenzaVariabili = margineAFine && margineAFine.revenue > 0 && margineAFine.count > 0 ? (margineAFine.costs / margineAFine.revenue) * 100 : null;
  const riquadriRiepilogo = groupedSummaryCards(riquadriVisibili(sceltaRiepilogo.riquadri, permessiRiepilogo));
  // Costi fissi sul fatturato (07/12/2026): solo con il Controllo di Gestione attivo, che è l'unico
  // posto dove l'app conosce i costi fissi. Stessa lettura e stessa cache del pareggio del CG.
  const accessoCG = useFeatureAccess("controllo_gestione_v1");
  const leggiFissi = riepilogoVisibile && riquadriRiepilogo.includes("costi") && accessoCG.accessLevel === "enabled"
    && orderPerms.canViewControlloGestione && isYearCorrente && !selectedMonth;
  const { data: pareggio } = useQuery({
    queryKey: [...queryKeys.controlloGestione.bep(currentYear), "reconciled-v1", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id && leggiFissi,
    staleTime: 5 * 60_000,
    meta: { silent: true },
    queryFn: async ({ signal }) => {
      const { data, error } = await cgRpc<BEPResult>("cg_get_bep_safe", { p_anno: currentYear }, signal);
      if (error) throw error;
      return data as BEPResult;
    },
  });
  const fissiSulFatturato = leggiFissi && pareggio && pareggio.ricavi_consuntivi > 0 && pareggio.costi_fissi > 0
    ? (pareggio.costi_fissi / pareggio.ricavi_consuntivi) * 100 : null;
  const costiDaPagare = useOrdersPayables(effectiveCompany?.id, riepilogoPeriodo?.ids ?? [],
    riepilogoVisibile && riquadriRiepilogo.includes("costi") && orderPerms.canViewOrderPayables === true && !!riepilogoPeriodo && !hasStatsError);
  // I numeri delle generali li dà il server, già filtrati per permesso: si chiedono solo se un riquadro li usa.
  const { data: numeriGenerali, isPending: numeriGeneraliPending } = useCruscottoGenerali(elencoInizializzato && usaGenerali(riquadriRiepilogo));
  const nettoIncassato = riepilogoPeriodo?.vat.collected;
  const nettoResiduo = riepilogoPeriodo?.vat.pending;
  const lordoIncassato = riepilogoPeriodo?.gross.collected;
  const lordoResiduo = riepilogoPeriodo?.gross.pending;
  const quotaIncassata = lordoIncassato != null && lordoResiduo != null && lordoIncassato + lordoResiduo > 0 ? Math.max(0, lordoIncassato) / (Math.max(0, lordoIncassato) + Math.max(0, lordoResiduo)) * 100 : null;
  const attesaRiquadro = (id: RiquadroRiepilogo) => {
    const voce = CATALOGO_RIQUADRI.find((c) => c.id === id);
    return voce?.gruppo !== "commesse" ? numeriGeneraliPending : id === "fatturato" ? !elencoInizializzato || billingLoading
      : isEconomicStatsLoading || ((voce?.permesso === "costi" || voce?.permesso === "margini") && scopeMarginsPending);
  };
  const valoriRiepilogo = useMemo(() => {
    const euro = (n: number) => n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" });
    const periodo = selectedMonthLabel ?? (isYearCorrente ? String(currentYear) : t("del periodo"));
    const righe = riepilogoPeriodo?.rows ?? [];
    const ritardo = commesseInRitardo(righe, new Set([lastStatusId, supportStatusId].filter(Boolean)), new Date().toLocaleDateString("en-CA"));
    const margine = scopeMargins && riepilogoPeriodo ? margineDelPeriodo(scopeMargins, new Set(riepilogoPeriodo.ids)) : null;
    const soldi = (n: number | null | undefined) => (n == null ? "—" : euro(n));
    const ta = numeriGenerali?.totaleAppalti;
    const to = numeriGenerali?.totaleOperazioni;
    const quanteCommesse = riepilogoPeriodo?.gross.count ?? 0;
    const valori: Record<RiquadroRiepilogo, { titolo: string; valore: string; nota: string; icona: typeof Euro }> = {
      commesse: { titolo: t("Commesse {anno}", { anno: String(periodo ?? "") }), valore: String(quanteCommesse), icona: ShoppingBag,
        nota: selectedMonthLabel ? t("Per data di creazione") : t("media mese {n}", { n: ordersPerMonth.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) }) },
      // 07/12/2026: i soldi del cliente IVA inclusa, come la tabella sotto; l'imponibile sta nella «i».
      venduto: { titolo: t("Totale acquisito {periodo}", { periodo: String(periodo ?? "") }), valore: soldi(riepilogoPeriodo?.gross.sold), icona: Euro, nota: t("{n} commesse", { n: String(quanteCommesse ?? "") }) },
      incassato: { titolo: t("Incassato {periodo}", { periodo: String(periodo ?? "") }), valore: soldi(riepilogoPeriodo?.gross.collected), icona: TrendingUp,
        // Il cerchio si spiega qui sotto la cifra: una parola dentro il cerchio usciva dal bordo.
        nota: quotaIncassata == null ? "" : t("il {n}% del totale acquisito", { n: String(Math.round(quotaIncassata)) }) },
      da_incassare: { titolo: t("Da incassare {periodo}", { periodo: String(periodo ?? "") }), valore: euro(riepilogoPeriodo?.gross.pending ?? 0), icona: AlertCircle,
        nota: t("residuo sulle commesse") },
      ticket_medio: { titolo: t("Valore medio commessa"), valore: euro(quanteCommesse ? (riepilogoPeriodo?.gross.sold ?? 0) / quanteCommesse : 0), icona: Coins, nota: t("su {n} commesse · IVA inclusa", { n: String(quanteCommesse ?? "") }) },
      costi: { titolo: t("Costi {periodo}", { periodo: String(periodo ?? "") }), valore: costiSostenuti == null ? "—" : euro(costiSostenuti), icona: Wallet, nota: t("senza IVA") },
      margine: { titolo: t("Contratto − costi {periodo}", { periodo: String(periodo ?? "") }), valore: margine ? euro(margine.margine) : "—", icona: Percent,
        nota: !margine ? "" : margine.senzaCosti
          ? t("{percentuale} su {conCosti} valutabili · {senzaCosti} escluse", { percentuale: margine.percentuale == null ? "—" : `${margine.percentuale.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`, conCosti: margine.conCosti, senzaCosti: margine.senzaCosti })
          : t("{percentuale} su {conCosti} con costi", { percentuale: margine.percentuale == null ? "—" : `${margine.percentuale.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`, conCosti: margine.conCosti }) },
      aperte: { titolo: t("Commesse aperte"), valore: String(riepilogoPeriodo?.open ?? 0), icona: FolderOpen, nota: selectedMonthLabel ? t("del mese selezionato") : t("anche degli anni prima") },
      in_ritardo: { titolo: t("In ritardo"), valore: String(ritardo), icona: Clock, nota: t("posa prevista già passata") },
      assistenza: { titolo: t("In assistenza"), valore: String(riepilogoPeriodo?.support ?? 0), icona: Wrench, nota: t("nella fase di assistenza") },
      completate: { titolo: t("Completate"), valore: String(riepilogoPeriodo?.completed ?? 0), icona: CheckCircle2, nota: t("arrivate all'ultima fase") },
      pregresso: { titolo: t("Pregresso da gestire"), valore: String(globalStats?.previous.count ?? 0), icona: History,
        nota: t("{lavori} lavori · {assistenze} assistenze · {saldi} saldi", { lavori: globalStats?.reasons.work ?? 0, assistenze: globalStats?.reasons.support ?? 0, saldi: globalStats?.reasons.payment ?? 0 }) },
      fatturato: { titolo: t("Fatturato {anno}", { anno: String(currentYear ?? "") }),
        valore: kpiFatturazione?.fatturato_ytd_ivato != null ? euro(kpiFatturazione.fatturato_ytd_ivato) : kpiFatturazione?.fatturato_ytd == null ? "—" : euro(kpiFatturazione.fatturato_ytd),
        icona: ReceiptEuro, nota: !isNative && kpiFatturazione && !kpiFatturazione.fatturato_ytd ? t("Nessuna fattura importata.") : kpiFatturazione?.fatturato_ytd_ivato != null ? t("fatture emesse") : t("fatture emesse · senza IVA") },
      appalti_valore: { titolo: t("Valore appalti in corso"), valore: soldi(ta?.valore), icona: Landmark,
        nota: t(ta?.appalti === 1 ? "{n} appalto · eseguito {eseguito}" : "{n} appalti · eseguito {eseguito}", { n: ta?.appalti ?? 0, eseguito: soldi(ta?.eseguito) }) },
      appalti_da_eseguire: { titolo: t("Lavori da eseguire"), valore: soldi(ta?.daEseguire), icona: Hammer, nota: t("su {valore} di appalti", { valore: String(soldi(ta?.valore) ?? "") }) },
      appalti_da_incassare: { titolo: t("Da incassare sugli appalti"), valore: soldi(ta?.daIncassare), icona: AlertCircle, nota: t("fatturato {importo}", { importo: String(soldi(ta?.fatturato) ?? "") }) },
      appalti_margine: { titolo: t("Margine a finire appalti"), valore: soldi(ta?.margineAFinire), icona: Percent, nota: t("stima su {n} appalti con il piano", { n: ta?.conPiano ?? 0 }) },
      unita_vendute: { titolo: t("Unità vendute"), valore: to ? t("{vendute} su {unita}", { vendute: to.vendute, unita: to.unita }) : "—", icona: Building2, nota: t(to?.operazioni === 1 ? "{n} operazione in corso" : "{n} operazioni in corso", { n: to?.operazioni ?? 0 }) },
      unita_libere: { titolo: t("Unità libere"), valore: String(to?.libere ?? 0), icona: Building2, nota: t("su {n} unità", { n: to?.unita ?? 0 }) },
      operazioni_venduto: { titolo: t("Venduto unità"), valore: soldi(to?.venduto), icona: Euro, nota: t("incassato {importo}", { importo: String(soldi(to?.incassato) ?? "") }) },
      operazioni_incassato: { titolo: t("Incassato unità"), valore: soldi(to?.incassato), icona: TrendingUp,
        nota: to?.venduto && to.incassato != null ? t("{n}% del venduto", { n: Math.round((to.incassato / to.venduto) * 100) }) : t("caparre, acconti e saldi") },
      capitale_impegnato: { titolo: t("Capitale impegnato"), valore: soldi(to?.capitaleImpegnato), icona: Wallet, nota: t("costi meno incassi · {n} con il piano", { n: to?.conPiano ?? 0 }) },
      operazioni_margine: { titolo: t("Margine a finire operazioni"), valore: soldi(to?.margineAFinire), icona: Percent, nota: t("stima su {n} operazioni con il piano", { n: to?.conPiano ?? 0 }) },
    };
    return valori;
  }, [globalStats, riepilogoPeriodo, selectedMonthLabel, isYearCorrente, currentYear, lastStatusId, supportStatusId, scopeMargins, costiSostenuti, ordersPerMonth, numeriGenerali, kpiFatturazione, quotaIncassata, isNative, t]);

  const opzioniTabella = viewMode === "table" ? (
    <div role="group" aria-label={t("Opzioni tabella commesse")} className="flex shrink-0 flex-wrap items-center gap-1.5 max-md:p-3">
      {/* 25/11/2026: ordinamento e colonne in un bottone solo. I due menu dell'ordinamento stavano nella riga
          dei filtri e la mandavano a capo; restano qui perché ordinano TUTTE le commesse sul server, mentre
          il clic sull'intestazione della tabella riordina solo la pagina mostrata. */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs max-md:min-h-11" title={`${t("Ordina per")} · ${t("Colonne visibili")}`} aria-label={`${t("Ordina per")} · ${t("Colonne visibili")}`}>
            <ArrowUpDown className="h-3.5 w-3.5" />
            <Columns className="h-3.5 w-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[300px] p-3">
          <div className="mb-3 space-y-1.5 border-b pb-3">
            <p className="text-sm font-medium">{t("Ordina per")}</p>
            <div className="flex items-center gap-1.5">
            <Select value={sortField} onValueChange={(v) => { setSortField(v as typeof sortField); setPage(1); }}>
              <SelectTrigger aria-label={t("Ordina commesse per")} title={t("Ordina per")} className="h-8 min-w-0 flex-1 px-2 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="created_at">{t("Data creazione")}</SelectItem>
                <SelectItem value="order_code">{t("Codice commessa")}</SelectItem>
                <SelectItem value="description">{t("Descrizione")}</SelectItem>
                <SelectItem value="total_amount">{t("Importo imponibile")}</SelectItem>
                <SelectItem value="expected_date">{t("Data posa prevista")}</SelectItem>
                <SelectItem value="warehouse_arrival_date">{t("Arrivo merce")}</SelectItem>
                <SelectItem value="work_start_date">{t("Inizio lavori")}</SelectItem>
                <SelectItem value="work_end_date">{t("Fine lavori")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sortDir} onValueChange={(v) => { setSortDir(v as "asc" | "desc"); setPage(1); }}>
              <SelectTrigger aria-label={t("Direzione ordinamento")} className="h-8 w-[104px] shrink-0 px-2 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="desc">{
                  ["created_at","total_amount","expected_date","warehouse_arrival_date","work_start_date","work_end_date"].includes(sortField)
                    ? t("↓ Recenti")
                    : t("↓ Z → A")
                }</SelectItem>
                <SelectItem value="asc">{
                  ["created_at","total_amount","expected_date","warehouse_arrival_date","work_start_date","work_end_date"].includes(sortField)
                    ? t("↑ Vecchi")
                    : t("↑ A → Z")
                }</SelectItem>
              </SelectContent>
            </Select>
            </div>
          </div>
          <div className="border-t pt-3">
            <TestaSceltaColonne colonne={colonneCommesse} />
            <div className="max-h-[320px] overflow-y-auto"><ElencoColonne colonne={colonneCommesse} /></div>
          </div>
        </PopoverContent>
      </Popover>
      {(sortField !== "created_at" || sortDir !== "desc") && (
        <Button
          variant="ghost"
          size="sm"
          className="col-span-2 h-8 text-xs sm:col-span-1"
          onClick={() => { setSortField("created_at"); setSortDir("desc"); setPage(1); }}
        >
          {t("Ripristina")}
        </Button>
      )}
    </div>
  ) : null;
  const cambiaPipeline = (valore: string) => {
    const next = new URLSearchParams(searchParams);
    const filtri: OrdersFilterState = { ...sidebarFilters, includeStatuses: [], excludeStatuses: [] };
    next.set("pipeline", valore);
    next.delete("status");
    if (countActiveFilters(filtri)) next.set("avanzati", JSON.stringify(filtri)); else next.delete("avanzati");
    setSearchParams(next);
    setPage(1);
  };
  // Le fasi si vedono nella vista Pipeline; nell'elenco lo stato è un filtro come gli altri, senza la fila di
  // pulsanti sopra l'elenco (scelta dell'utente, 24/12/2026).
  const pipelineIniziale = mostraPipelinePrincipale(effectiveCompany?.id) ? PIPELINE_PRINCIPALE : SENZA_PIPELINE;
  const pipelineScelta = pipelineSelezionata?.id ?? pipelineIniziale;
  const opzioniPipeline = <>
    {mostraPipelinePrincipale(effectiveCompany?.id) && <option value={PIPELINE_PRINCIPALE}>{t("Principale")}</option>}
    {archivioTabella.pipeline.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
    {!mostraPipelinePrincipale(effectiveCompany?.id) && <option value={SENZA_PIPELINE}>{t("Senza pipeline")}</option>}
  </>;
  const vista = <VisteElenco valore={viewMode} onCambia={v => setViewMode(v as "table" | "pipeline")} label={t("Vista")}
    viste={[{ id: "table", nome: t("Elenco"), icona: LayoutList, aria: t("Vista tabella") }, { id: "pipeline", nome: t("Pipeline"), icona: Columns3, aria: t("Vista pipeline") }]} />;
  const risultati = <span role="status" aria-live="polite" title={t("Risultati con i filtri attuali")}>
    <strong className="tabular-nums text-slate-900">{conteggioFiltri ?? (conteggioNonDisponibile ? "—" : "…")}</strong> {t("risultati")}
  </span>;
  const barraTablet = <BarraElenco label={t("Filtri")} destra={<>{opzioniTabella}{vista}</>}>
    <div className={RICERCA_ELENCO}>
      <RicercaElenco value={searchQuery} onChange={setSearchQuery} placeholder={t("Cerca commesse")} />
    </div>
    <SceltaStato valore={statusFilter} onScegli={setStatusFilter} statuses={pipelineSelezionata?.fasi ?? statuses} />
    <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setFiltriCompattiAperti(true)} className="h-8 gap-1.5 px-2.5 text-xs">
      <SlidersHorizontal className="size-3.5" aria-hidden="true" />{t("Filtri")}{nFiltriCompatti > 0 && <span className="rounded-full bg-primary px-1.5 text-primary-foreground">{nFiltriCompatti}</span>}
    </Button>
    <span className="whitespace-nowrap text-xs text-slate-600">{risultati}</span>
  </BarraElenco>;
  const filtriCommesse = (<OrdersFilters
            altriFiltri={<Button variant="outline" size="sm" onClick={() => setSidebarOpen(true)} aria-label={t("Apri filtri avanzati")} className="h-8 gap-1 px-2 text-xs"><SlidersHorizontal className="size-3.5" />{t("Filtri")}{countActiveFilters(sidebarFilters) > 0 && <span className="rounded-full bg-primary px-1 text-primary-foreground">{countActiveFilters(sidebarFilters)}</span>}</Button>}
            trailingControls={<>
              {opzioniTabella}
              {vista}</>}
            summary={risultati}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            statuses={pipelineSelezionata?.fasi ?? statuses}
            yearFilter={yearFilter}
            onYearFilterChange={handleYearChange}
            availableYears={availableYears}
            paymentFilter={paymentFilter}
            onPaymentFilterChange={setPaymentFilter}
            generaliFilter={mappaGenerali.figliePerGenerale.size > 0 ? generaliFilter : undefined}
            onGeneraliFilterChange={setGeneraliFilter}
            monthFilter={monthFilter}
            onMonthFilterChange={handleMonthChange}
            hasAnyFilter={hasAnyFilter}
            onClearAllFilters={clearAllFilters}
            hideCompleted={hideCompleted && statusFilter === "all"}
            onHideCompletedChange={(value) => {
              setHideCompleted(value);
              if (value) setStatusFilter("all");
            }}
          />);
  return (
    // pb-20 rimosso: la bottom nav mobile non è più overlay (è sotto il main) — erano 160px di vuoto
    <div className="orders-workspace flex flex-col gap-3">
      <OrderTrashConfirmDialog open={!!daCestinarePipeline} onOpenChange={open => { if (!open) setDaCestinarePipeline(null); }}
        label={daCestinarePipeline?.order_code || daCestinarePipeline?.description} orderId={daCestinarePipeline?.id} companyId={effectiveCompany?.id}
        onConfirm={scollega => daCestinarePipeline ? deleteOrderMutation.mutateAsync({ orderId: daCestinarePipeline.id, scollega }) : Promise.resolve()} />
      {orderPerms.canEditSettingsOrders && effectiveCompany?.id && <RiepilogoCommesseScelta open={sceltaRiepilogoAperta}
        onOpenChange={setSceltaRiepilogoAperta} companyId={effectiveCompany.id} scelta={sceltaRiepilogo}
        gruppi={{ appalti: modelliGenerali.includes("appalto"), operazioni: modelliGenerali.includes("sviluppo") || modelliGenerali.includes("compravendita") }} />}
      {canDeleteOrders && effectiveCompany?.id && <OrdersTrashDialog open={trashOpen} onOpenChange={setTrashOpen} companyId={effectiveCompany.id} onChanged={refreshOrderScope} />}
      <AlertDialog open={bloccateDaDocumenti.length > 0} onOpenChange={v => { if (!v) setBloccateDaDocumenti([]); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(bloccateDaDocumenti.length === 1 ? "{n} commessa ha documenti collegati" : "{n} commesse hanno documenti collegati", { n: bloccateDaDocumenti.length })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Fatture, bolle, costi, acquisti e movimenti non vengono eliminati: perdono solo il collegamento a queste commesse e restano nei loro elenchi, dove potrai assegnarli a un’altra commessa. Quello che è parte della commessa — rate, articoli, SAL, rapportini, ore e provvigioni — la segue nel cestino e torna solo ripristinandola. Lo scollegamento invece non si annulla.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkUpdating}>{t("Lasciale così")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={isBulkUpdating}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async e => {
                e.preventDefault();
                const ids = bloccateDaDocumenti;
                setBloccateDaDocumenti([]);
                setIsBulkUpdating(true);
                try { await spostaNelCestino(ids, true); } finally { setIsBulkUpdating(false); }
              }}
            >{t("Scollega e sposta nel cestino")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Da telefono la testata è quella della pagina: qui solo i comandi, «+» compreso. */}
      {isMobile ? (
        <ComandiPagina
          altre={canDeleteOrders ? [{ etichetta: t("Cestino"), icona: Trash2, onSelect: () => setTrashOpen(true) }] : undefined}
          nuovo={{
            etichetta: t("Nuova commessa"),
            disabled: isCommercialistaMode || !canCreateOrders || nienteDaCreare,
            title: isCommercialistaMode ? t("Sola lettura") : !canCreateOrders ? createOrdersBlockedTitle : nienteDaCreare ? t(NIENTE_DA_CREARE) : undefined,
            onClick: () => (conBivio ? setShowOrderTypeDialog(true) : navigate("/azienda/ordini/nuovo")),
          }}
        />
      ) : (
      <div className="testata-pagina rounded-2xl border border-slate-200 bg-orange-50/40 px-3 sm:px-4 py-2.5 sm:py-3 shadow-sm max-lg:rounded-none max-lg:border-0 max-lg:bg-transparent max-lg:p-0 max-lg:shadow-none flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 max-lg:gap-2 max-lg:rounded-none max-lg:border-0 max-lg:bg-transparent max-lg:p-0 max-lg:shadow-none">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="icona-solo-computer hidden h-9 w-9 md:flex rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber text-white items-center justify-center shrink-0 shadow-[0_3px_10px_rgba(249,115,22,0.28)]">
            <Package className="h-4 w-4" />
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-900 max-md:sr-only">{t("Commesse")}</h1>
            <StellaAccantoAlTitolo />
          </div>
          {/* La pipeline scelta vale per tutta la pagina: sta accanto al titolo, non fra i filtri. */}
          <UniformSelect aria-label={t("Pipeline commesse")} className="h-8 w-auto max-w-[180px] shrink-0 text-xs max-md:hidden" disabled={archivioTabella.caricamento || !!archivioTabella.errore}
            value={pipelineScelta}
            onChange={e => cambiaPipeline(e.target.value)}>
            {opzioniPipeline}
          </UniformSelect>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 lg:flex-wrap lg:justify-end">
          {canDeleteOrders && <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs max-lg:hidden" onClick={() => setTrashOpen(true)}>{t("Cestino")}</Button>}
          {/* Qui c'era anche il selettore dell'anno: lo stesso della riga dei
              filtri sotto (dove ora ha anche «{anno} + precedenti da gestire»). */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-9 rounded-full md:size-8 md:rounded-md" aria-label={t("Altre azioni commesse")}>
                  <MoreHorizontal aria-hidden="true" className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 max-lg:[&_[role=menuitem]]:min-h-11">
                  {!isCommercialistaMode && (
                    <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                      <Upload className="mr-2 size-4" /> {t("Importa commesse")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{t("Esporta commesse filtrate")}</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={exportOrdersCSV}>
                    <FileText className="mr-2 size-4" /> CSV
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void exportOrdersXLSX()}>
                    <FileSpreadsheet className="mr-2 size-4" /> Excel
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={exportOrdersPDF}>
                    <FileText className="mr-2 size-4" /> PDF
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={openCustomerSheetsDialog}>
                    <UsersIcon className="mr-2 size-4" /> {t("PDF schede clienti")}
                  </DropdownMenuItem>
                {vistaCompatta && canDeleteOrders && <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setTrashOpen(true)}>{t("Cestino")}</DropdownMenuItem>
                </>}
              </DropdownMenuContent>
            </DropdownMenu>
          {isCommercialistaMode ? (
            <Button variant="outline" size="sm" disabled className="h-8 px-2.5 text-xs border-blue-200 bg-blue-50 text-blue-700 disabled:opacity-100">
              <ShieldCheck className="h-3.5 w-3.5 mr-1" />
              <span className="hidden sm:inline">{t("Sola lettura")}</span>
              <span className="sm:hidden">{t("Lettura")}</span>
            </Button>
          ) : !canCreateOrders || nienteDaCreare ? (
            /* Il motivo detto per primo è quello vero: il permesso che manca conta più del telefono. */
            <Button
              size="sm"
              disabled
              title={!canCreateOrders ? createOrdersBlockedTitle : t(NIENTE_DA_CREARE)}
              aria-label={t("Nuova Commessa — {motivo}", { motivo: !canCreateOrders ? createOrdersBlockedTitle : t(NIENTE_DA_CREARE) })}
              className="h-8 px-3 text-xs font-semibold md:gap-1 max-md:h-9 max-md:rounded-full max-md:px-3.5 max-md:text-sm max-sm:w-9 max-sm:px-0 max-sm:[&_svg]:mr-0"
            >
              <Plus className="h-3.5 w-3.5 max-md:mr-1" />
              <span className="hidden md:inline">{t("Nuova Commessa")}</span>
              <span className="max-sm:hidden md:hidden" aria-hidden="true">{t("Nuova")}</span>
            </Button>
          ) : conBivio ? (
            <Button
              onClick={() => setShowOrderTypeDialog(true)}
              aria-label={t("Nuova commessa")}
              data-silvio-passo="nuova-commessa"
              size="sm"
              className="tap-compact h-8 px-3 text-xs font-semibold md:gap-1 max-md:h-9 max-md:rounded-full max-md:px-3.5 max-md:text-sm max-sm:w-9 max-sm:px-0 max-sm:[&_svg]:mr-0 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm shadow-orange-500/20 hover:from-orange-600 hover:to-amber-500 hover:shadow-md hover:shadow-orange-500/25 max-md:min-h-11"
            >
              <Plus className="h-3.5 w-3.5 max-md:mr-1" />
              <span className="hidden md:inline">{t("Nuova Commessa")}</span>
              <span className="max-sm:hidden md:hidden" aria-hidden="true">{t("Nuova")}</span>
            </Button>
          ) : (
            <Button
              asChild
              size="sm"
              className="tap-compact h-8 px-3 text-xs font-semibold md:gap-1 max-md:h-9 max-md:rounded-full max-md:px-3.5 max-md:text-sm max-sm:w-9 max-sm:px-0 max-sm:[&_svg]:mr-0 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm shadow-orange-500/20 hover:from-orange-600 hover:to-amber-500 hover:shadow-md hover:shadow-orange-500/25 max-md:min-h-11"
            >
              <Link to="/azienda/ordini/nuovo" aria-label={t("Nuova commessa")} data-silvio-passo="nuova-commessa">
                <Plus className="h-3.5 w-3.5 max-md:mr-1" />
                <span className="hidden md:inline">{t("Nuova Commessa")}</span>
                <span className="max-sm:hidden md:hidden" aria-hidden="true">{t("Nuova")}</span>
              </Link>
            </Button>
          )}
        </div>
      </div>
      )}

      <PlanLimitWarning resourceType="orders" />

      {/* v8.6.84 — Progress banner esteso a TUTTI i piani con max_orders > 0 */}
      {currentPlan?.max_orders != null && currentPlan.max_orders > 0 && (
        <ScopriProgressBanner
          usedOrders={currentPlan.max_orders - remainingOrders}
          maxOrders={currentPlan.max_orders}
          planName={currentPlan?.name ?? t("corrente")}
        />
      )}

      {isMobile && <CercaConFiltri
        valore={searchQuery} onCambia={setSearchQuery}
        segnaposto={t("Cerca commesse")} filtriAttivi={nFiltriCompatti}
        onApriFiltri={() => setFiltriCompattiAperti(true)}
      />}
      {isMobile && pipelineScelta !== pipelineIniziale && <div className="flex items-center gap-2"><label htmlFor="pipeline-commesse-mobile" className="text-xs text-muted-foreground">{t("Pipeline")}</label><UniformSelect id="pipeline-commesse-mobile" aria-label={t("Pipeline commesse")} className="h-9 w-auto max-w-[220px] text-xs" disabled={archivioTabella.caricamento || !!archivioTabella.errore} value={pipelineScelta} onChange={e => cambiaPipeline(e.target.value)}>{opzioniPipeline}</UniformSelect></div>}
      <PannelloFiltri aperto={filtriCompattiAperti} onAperto={setFiltriCompattiAperti}
        attivi={nFiltriCompatti + Number(!!searchQuery)} onAzzera={clearAllFilters}
        risultati={conteggioFiltri ?? undefined}>
        <FiltriCommesseCompatti
          pipeline={isMobile && archivioTabella.pipeline.length > 0 && !archivioTabella.errore ? {
            valore: pipelineScelta, onScegli: cambiaPipeline,
            scelte: [
              ...(pipelineIniziale === PIPELINE_PRINCIPALE ? [{ value: PIPELINE_PRINCIPALE, label: t("Principale") }] : []),
              ...archivioTabella.pipeline.map(p => ({ value: p.id, label: p.nome })),
              ...(pipelineIniziale === SENZA_PIPELINE ? [{ value: SENZA_PIPELINE, label: t("Senza pipeline") }] : []),
            ],
          } : undefined}
          statusFilter={statusFilter} onStatusFilterChange={setStatusFilter} statuses={pipelineSelezionata?.fasi ?? statuses}
          yearFilter={yearFilter} onYearFilterChange={handleYearChange} availableYears={availableYears}
          paymentFilter={paymentFilter} onPaymentFilterChange={setPaymentFilter}
          monthFilter={monthFilter} onMonthFilterChange={handleMonthChange}
          generaliFilter={mappaGenerali.figliePerGenerale.size > 0 ? generaliFilter : undefined}
          onGeneraliFilterChange={setGeneraliFilter}
          hideCompleted={hideCompleted && statusFilter === "all"}
          onHideCompletedChange={value => { setHideCompleted(value); if (value) setStatusFilter("all"); }}
          altriAttivi={nAltriFiltri}
          onAvanzati={() => { setFiltriCompattiAperti(false); setSidebarOpen(true); }}>
          {isMobile && !telefonoStretto && opzioniTabella}
        </FiltriCommesseCompatti>
      </PannelloFiltri>

      <section id="riepilogo-commesse" aria-labelledby="titolo-riepilogo-commesse" hidden={!riepilogoVisibile} ref={riepilogoRef} className="eic-workspace">
        {isMobile && <StrisciaRiepilogo aperto={riepilogoAperto} onCambia={() => setRiepilogoAperto((a) => !a)} errore={isGlobalStatsError || isStatusesError}
          voci={numeriStriscia(riquadriRiepilogo).map((id) => ({ id, nome: valoriRiepilogo[id].titolo, inAttesa: attesaRiquadro(id),
            valore: id === "da_incassare" && riepilogoPeriodo?.gross.pending == null ? "—" : valoriRiepilogo[id].valore }))} />}
        {riepilogoVisibile && (!isMobile || riepilogoAperto) && <div className={`grid gap-3 max-md:mt-2 ${analisiAperta && orderPerms.canViewOrderAmounts && !isMobile ? "xl:grid-cols-2" : ""}`}>
          {/* Due pannelli staccati, riepilogo e grafico, col filo di luce delle pagine «vetro» (scelta dell'utente, 23/12/2026). */}
          <div className="flex min-w-0 flex-col rounded-xl border bg-card p-3 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <Target aria-hidden="true" className="size-5 shrink-0 text-orange-500" />
                <div className="min-w-0">
                  <h2 id="titolo-riepilogo-commesse" className="titolo-pannello text-base font-bold text-foreground">
                    {t("Riepilogo commesse · {periodo}", { periodo: selectedMonthLabel ?? (isYearCorrente ? currentYear : selectedYear ?? t("Tutti gli anni")) })}
                  </h2>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
              {orderPerms.canEditSettingsOrders && !isMobile && effectiveCompany?.id && <button type="button" onClick={() => setSceltaRiepilogoAperta(true)}
                title={t("Scegli i riquadri e il grafico per tutta l'azienda")}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 dark:border-white/15 px-2 text-xs text-muted-foreground hover:bg-orange-50 dark:hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300">
                <Settings2 className="h-3.5 w-3.5" /><span className={analisiAperta ? "xl:sr-only" : ""}>{t("Personalizza")}</span>
              </button>}
              {orderPerms.canViewOrderAmounts && !isMobile && <button type="button" onClick={toggleAnalisi}
                title={analisiAperta ? t("Nascondi andamento") : t("Mostra andamento")} aria-expanded={analisiAperta} aria-controls="orders-annual-chart"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 dark:border-white/15 px-2 text-xs text-muted-foreground hover:bg-orange-50 dark:hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300">
                <PieChart className="h-3.5 w-3.5" /><span className={analisiAperta ? "xl:sr-only" : ""}>{analisiAperta ? t("Nascondi andamento") : t("Mostra andamento")}</span>
                <ChevronDown className={`h-3.5 w-3.5 ${analisiAperta ? "rotate-180" : ""}`} />
              </button>}
              </div>
            </div>
            {/* Il margine medio sta nel cerchio dei Costi: la riga a parte serve solo se quel riquadro non c'è. */}
            {orderPerms.canViewMargins && !riquadriRiepilogo.includes("costi") && <OrdersMarginSummary average={margineMedio} completed={margineConseguito}
              loading={isEconomicStatsLoading || scopeMarginsPending} error={scopeMarginsError || isGlobalStatsError || isStatusesError} />}
            {(isGlobalStatsError || isStatusesError) && <div role="alert" className="mt-3 rounded-lg border border-amber-300 dark:border-amber-500/40 p-3 text-sm text-amber-700 dark:text-amber-300">{t("Riepilogo non disponibile.")} <button type="button" className="underline" onClick={()=>{void retryStatuses();void queryClient.invalidateQueries({queryKey:["orders-global-stats"]});}}>{t("Riprova")}</button></div>}
            {!isGlobalStatsError && !isStatusesError && <div className={`numeri-riepilogo mt-2.5 grid flex-1 grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:max-lg:grid-cols-4 ${analisiAperta ? "" : "xl:grid-cols-4"}`}>
              {riquadriRiepilogo.map((id) => {
                const v = valoriRiepilogo[id];
                const inAttesa = attesaRiquadro(id);
                const ring = id === "incassato" && quotaIncassata != null ? { value: quotaIncassata, label: t("Incassato sul totale acquisito"), color: "arancio" as const, didascalia: t("incassato"),
                    spiegazione: t("Su 100 € acquisiti (IVA inclusa) ne hai già incassati {n}.", { n: String(Math.round(quotaIncassata)) }) }
                  // Costi: quanto del venduto se ne va in costi diretti, sulle stesse commesse con cui si calcola il margine.
                  : id === "costi" && incidenzaVariabili != null ? { value: incidenzaVariabili, label: t("Costi sul totale acquisito"), color: "blu" as const,
                    spiegazione: t("Su 100 € acquisiti (senza IVA) {n} se ne vanno in costi diretti a fine lavori: materiali, ditte, persone. Per i cantieri aperti conta il costo previsto. Calcolato su {commesse} commesse.", { n: String(Math.round(incidenzaVariabili)), commesse: String(margineAFine?.count ?? 0) }) } : undefined;
                const aliquoteMancanti = riepilogoPeriodo?.vat.missing ?? 0;
                const euro0 = (n: number | null | undefined) => n == null ? "—" : n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
                const avvisoAliquote = aliquoteMancanti ? " " + t("{n} commesse senza aliquota IVA: l'imponibile è da verificare.", { n: String(aliquoteMancanti) }) : "";
                const pct1 = (n: number | null) => n == null ? "—" : `${percentualeSincera(n)}%`;
                const info = id === "venduto"
                  ? t("Valore dei contratti, IVA inclusa. Senza IVA: {importo}.", { importo: euro0(riepilogoPeriodo?.vat.sold) }) + avvisoAliquote
                    + (orderPerms.canViewMargins && margineAFine?.percentage != null ? " " + t("Margine cantieri a fine lavori (primo margine): ricavi meno costi diretti, prima dei costi fissi; non è l'EBITDA. Su 100 € acquisiti (senza IVA) ne restano {m}. Per i cantieri aperti conta il costo previsto nelle lavorazioni (o il registrato, se è più alto); per quelli finiti i costi veri. Calcolato su {n} commesse.", { m: String(Math.round(margineAFine.percentage)), n: String(margineAFine.count) })
                      + (margineAFine.senzaPrevisto ? " " + t("{n} commesse aperte senza costo previsto completo sono escluse.", { n: String(margineAFine.senzaPrevisto) }) : "")
                      + (margineConseguito.percentage != null ? " " + t("Sulle commesse completate: {perc}.", { perc: pct1(margineConseguito.percentage) }) : "") : "")
                  : id === "incassato"
                    ? t("Soldi ricevuti dai clienti, IVA inclusa. Il cerchio è la parte incassata del totale acquisito. Senza IVA: incassato {incassato}, da incassare {residuo}.", { incassato: euro0(nettoIncassato), residuo: euro0(nettoResiduo) }) + avvisoAliquote
                  : id === "costi"
                    ? t("Costi registrati sulle commesse, senza IVA (l'IVA sui costi si recupera). Non comprendono i costi fissi dell'azienda. «Da pagare» sono fatture ancora aperte, IVA compresa se dovuta: non vanno sommate ai costi.")
                      + (orderPerms.canViewMargins ? " " + t("Il cerchio è la parte del totale acquisito che se ne va in costi diretti a fine lavori, su {n} commesse; il resto è il margine cantieri, che trovi sul Totale acquisito. Sulle commesse completate il margine è {margine} · {percentuale}.", {
                        n: String(margineAFine?.count ?? 0), margine: euro0(margineConseguito.margin), percentuale: pct1(margineConseguito.percentage) }) : "")
                  : id === "fatturato"
                    ? t("Fatture emesse da tutta l'azienda, non solo sulle commesse. Senza IVA: {importo}.", { importo: euro0(kpiFatturazione?.fatturato_ytd) })
                  : id === "margine" ? t(TITOLO_CONTRATTO_MENO_COSTI)
                  : undefined;
                return <OrdersSummaryCard key={id} id={id} title={v.titolo} value={v.valore}
                  // Il margine sta sul Venduto (07/12/2026): è la parte del venduto che resta, non un dato dei costi.
                  note={id === "costi" && incidenzaVariabili != null
                    ? t("Fine lavori") + " · " + t("il {n}% del totale acquisito", { n: String(Math.round(incidenzaVariabili)) })
                    : id === "venduto" && orderPerms.canViewMargins && margineAFine?.percentage != null
                      ? t("{testo} · margine cantieri {m}%", { testo: v.nota, m: String(Math.round(margineAFine.percentage)) })
                      : v.nota}
                  icon={v.icona} loading={inAttesa} ring={ring}
                  info={info}>
                  {id === "incassato" && <div className="flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground"><span>{t("Da incassare")}</span><strong className="font-bold tabular-nums text-foreground">{isEconomicStatsLoading ? "…" : valoriRiepilogo.da_incassare.valore}</strong></div>}
                  {id === "costi" && <>
                    {fissiSulFatturato != null && <div className="mb-0.5 flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground" title={t("Dal Controllo di Gestione: costi fissi dell'anno (affitti, personale d'ufficio, ammortamenti…) divisi per il fatturato senza IVA.")}><span>{t("Costi fissi")}</span><strong className="whitespace-nowrap font-bold tabular-nums text-foreground"><span className="solo-larga">{t("il {n}% del fatturato", { n: String(Math.round(fissiSulFatturato)) })}</span><span className="solo-stretta">{Math.round(fissiSulFatturato)}%</span></strong></div>}
                    {orderPerms.canViewOrderPayables && <>
                    <div className="flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground"><span>{t("Da pagare")}</span><strong className="font-bold tabular-nums text-foreground">{costiDaPagare.isError ? "—" : costiDaPagare.isPending ? "…" : (costiDaPagare.data ?? 0).toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 })}</strong></div>
                    {costiDaPagare.isError && <button type="button" onClick={() => void costiDaPagare.refetch()} className="mt-1 text-xs text-amber-700 dark:text-amber-300 underline">{t("Costi da pagare non disponibili · Riprova")}</button>}
                    </>}
                  </>}
                </OrdersSummaryCard>;
              })}
            </div>}
            {/* Da telefono restano i numeri: il pregresso è da scrivania. */}
            {!selectedMonth && isYearCorrente && globalStats && !isGlobalStatsError && !isStatusesError && !isMobile && <OrdersCarryoverSummary
              previous={globalStats.previous} reasons={globalStats.reasons} showAmounts={orderPerms.canViewOrderAmounts} />}
          </div>

          {analisiAperta && orderPerms.canViewOrderAmounts && !isMobile && (
          <aside id="orders-annual-chart" className="flex min-w-0 rounded-xl border bg-card p-3 lg:p-4">
            {isStatusesError || isGlobalStatsError ? <div role="alert" className="p-4 text-sm text-amber-800">{t("Andamento non disponibile.")} <Button variant="outline" size="sm" onClick={() => {
              if (isStatusesError) void retryStatuses();
              else if (errorePerimetro) void ricaricaPerimetro();
              else void retryGlobalStats();
            }}>{t("Riprova grafico")}</Button></div> : !globalStats ? (
              <div aria-label={t("Caricamento andamento")} className="flex h-[160px] items-end gap-3 px-4 pb-4">
                {[60,92,48,130,78,155,105,184].map((height,index)=><Skeleton key={index} className="flex-1 rounded-t-md" style={{height}}/>)}
              </div>
            ) : <Suspense fallback={<p className="p-4 text-sm text-muted-foreground" role="status">{t("Caricamento grafico…")}</p>}><OrdersMonthlyChart months={chartWithComparison}
              serie={serieVisibili(sceltaRiepilogo.graficoSerie, permessiRiepilogo)}
              vistaIniziale={sceltaRiepilogo.graficoVista === "numero" ? "count" : "money"}
              formaIniziale={sceltaRiepilogo.graficoForma === "barre" ? "bars" : "lines"}
              comparison={comparisonPeriod ? {year:comparisonPeriod.previousYear, enabled:comparisonEnabled, onToggle:()=>setCompareChart(value=>!value), loading:comparisonPending, error:comparisonError, onRetry:()=>void retryComparison(), label:comparisonPeriod.label} : undefined} period={isYearCorrente ? String(currentYear) : hasSelectedYear ? String(selectedYear) : t("Ultimi 12 mesi")}
              selectedMonth={selectedMonth}
              onSelectMonth={(key) => {const patch=orderChartMonthFilter(key,yearFilter,currentYear,scopeGroup);if(patch){setURLParams(patch);setPage(1);}}} /></Suspense>}
          </aside>
          )}
        </div>}
      </section>

      <OrdersFilterSidebar
        filters={sidebarFilters}
        onFiltersChange={setSidebarFilters}
        statuses={pipelineSelezionata?.fasi ?? statuses}
        ordersCount={conteggioFiltri}
        optionsError={filterOptionsError || customersError}
        onRetryOptions={() => {
          if (filterOptionsError) void retryFilterOptions();
          if (customersError) void retryCustomers();
        }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        salespeople={uniqueSalespeople}
        laborList={uniqueLabor}
        customerFilter={customerFilter}
        onCustomerFilterChange={setCustomerFilter}
        uniqueCustomers={uniqueCustomers}
        supplierFilter={supplierFilter}
        onSupplierFilterChange={setSupplierFilter}
        uniqueSuppliers={uniqueSuppliers}
        contractDateRange={contractDateRange}
        onContractDateRangeChange={setContractDateRange}
        warehouseDateRange={warehouseDateRange}
        onWarehouseDateRangeChange={setWarehouseDateRange}
        expectedDateRange={expectedDateRange}
        onExpectedDateRangeChange={setExpectedDateRange}
      />

      <div className="space-y-2 md:space-y-3">
          {vistaCompatta ? !isMobile && barraTablet : filtriCommesse}
          {hasAnyFilter && <FiltriInUso azzera={clearAllFilters} filtri={[
            !!searchQuery && [searchQuery, () => setSearchQuery("")],
            statusFilter !== "all" && [(pipelineSelezionata?.fasi ?? statuses).find(s => s.id === statusFilter)?.name || t("Stato"), () => setStatusFilter("all")],
            hideCompleted && [t("Senza completate"), () => setHideCompleted(false)],
            controlFocus !== "all" && [t(ORDER_FOCUS_LABELS[controlFocus]), () => setControlFocus("all")],
            yearFilter !== "corrente" && [yearFilter === "all" ? t("Tutti gli anni") : t("Anno") + " " + yearFilter, () => setYearFilter("corrente")],
            isYearCorrente && scopeGroup !== "all" && [scopeGroup === "previous" ? t("Pregresso") : String(currentYear), () => setScopeGroup("all")],
            monthFilter !== "all" && [t("Mese") + " " + (month + 1), () => handleMonthChange("all")],
            monthFilter === "all" && !!(contractDateRange.from || contractDateRange.to) && [t("Contratto"), () => setContractDateRange({from:undefined,to:undefined})],
            !!(warehouseDateRange.from || warehouseDateRange.to) && [t("Data arrivo"), () => setWarehouseDateRange({from:undefined,to:undefined})],
            !!(expectedDateRange.from || expectedDateRange.to) && [t("Data posa"), () => setExpectedDateRange({from:undefined,to:undefined})],
            paymentFilter !== "all" && [paymentFilter === "pending" ? t("Da incassare") : paymentFilter === "paid" ? t("Saldato") : t("Rate scadute"), () => setPaymentFilter("all")],
            generaliFilter !== "all" && [generaliFilter === "solo" ? t("Solo generali") : t("Senza generale"), () => setGeneraliFilter("all")],
            customerFilter !== "all" && [uniqueCustomers.find(c => c.id === customerFilter)?.name || t("Cliente"), () => setCustomerFilter("all")],
            supplierFilter !== "all" && [uniqueSuppliers.find(s => s.id === supplierFilter)?.name || t("Fornitore"), () => setSupplierFilter("all")],
            laborFilter !== "all" && [t("Personale"), () => setLaborFilter("all")],
            salespersonFilter !== "all" && [t("Commerciale"), () => setSalespersonFilter("all")],
            !!(amountMin || amountMax) && [t("Importo") + " " + (amountMin || "0") + " – " + (amountMax || "∞"), () => { setAmountMin(""); setAmountMax(""); }],
            !!sidebarFilters.orderSearch && [sidebarFilters.orderSearch, () => setSidebarFilters({...sidebarFilters, orderSearch: ""})],
            !!(sidebarFilters.dateFrom || sidebarFilters.dateTo) && [t("Data commessa"), () => setSidebarFilters({...sidebarFilters, dateFrom: "", dateTo: ""})],
            !!(sidebarFilters.createdFrom || sidebarFilters.createdTo) && [t("Data creazione"), () => setSidebarFilters({...sidebarFilters, createdFrom: "", createdTo: ""})],
            sidebarFilters.includeStatuses.length > 0 && [t("Stato commessa") + " (" + sidebarFilters.includeStatuses.length + ")", () => setSidebarFilters({...sidebarFilters, includeStatuses: []})],
            sidebarFilters.excludeStatuses.length > 0 && [t("Escludi stati") + " (" + sidebarFilters.excludeStatuses.length + ")", () => setSidebarFilters({...sidebarFilters, excludeStatuses: []})],
            sidebarFilters.paymentStatus !== "all" && [t("Stato pagamento"), () => setSidebarFilters({...sidebarFilters, paymentStatus: "all"})],
            !!(sidebarFilters.amountMin || sidebarFilters.amountMax) && [t("Importo") + " " + (sidebarFilters.amountMin || "0") + " – " + (sidebarFilters.amountMax || "∞"), () => setSidebarFilters({...sidebarFilters, amountMin: "", amountMax: ""})],
            !!sidebarFilters.salespersonId && [uniqueSalespeople.find(s => s.id === sidebarFilters.salespersonId)?.name || t("Commerciale"), () => setSidebarFilters({...sidebarFilters, salespersonId: ""})],
            sidebarFilters.laborIds.length > 0 && [t("Personale") + " (" + sidebarFilters.laborIds.length + ")", () => setSidebarFilters({...sidebarFilters, laborIds: []})],
          ]} />}

          {viewMode === "pipeline" && pipelineRefreshError && !archivioTabella.errore && (
            <div role="alert" className="text-sm text-amber-800">
              {t("Aggiornamento delle commesse non riuscito. Sono visibili le ultime schede caricate.")}
              <Button variant="link" size="sm" disabled={pipelineFetching} onClick={() => void retryPipeline()}>{t("Riprova")}</Button>
            </div>
          )}
          {viewMode === "table" && isOrdersLoading && !scopeError && <AvvisoAttesaCommesse key={effectiveCompany?.id} onRetry={() => {
            if (isLoadingStatuses || isStatusesError) void retryStatuses();
            else if (focusReady) void refetchOrders();
            else if (gestione && richiedeMargini) void retryScopeMargins();
            else void ricaricaPerimetro();
          }}/>}
          {mostraPrimaPagina && (scopeError || isOrdersError
            ? <div role="alert" className="text-sm text-amber-800">{t("Elenco completo non disponibile.")} <Button size="sm" variant="link" onClick={() => { if (scopeError) void ricaricaPerimetro(); else void refetchOrders(); }}>{t("Riprova")}</Button></div>
            : <p role="status" className="text-sm text-muted-foreground">{t("Calcolo del conteggio e del pregresso…")}</p>)}
          {/* Content */}
          {archivioTabella.errore ? (<div role="alert" className="rounded-xl border border-amber-200 p-4">{archivioTabella.errore} <Button onClick={() => void archivioTabella.riprova()}>{t("Riprova")}</Button></div>) : isStatusesError ? (<div role="alert" className="rounded-xl border border-amber-200 p-4">{t("Impossibile caricare gli stati delle commesse.")} <Button onClick={() => void retryStatuses()}>{t("Riprova")}</Button></div>) : scopeError && !mostraPrimaPagina ? (
            <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4">{t("Impossibile verificare i dati necessari per questi filtri.")} <Button variant="outline" onClick={() => {if (controlFocus !== "all") void retryScopeMargins(); void ricaricaPerimetro();}}>{t("Riprova")}</Button></div>
          ) : viewMode === "table" && isOrdersError && !mostraPrimaPagina ? (
            <Card className="border-red-200 bg-red-50/70">
              <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                  <div>
                    <h3 className="font-semibold text-red-950">{t("Errore nel caricamento commesse")}</h3>
                    <p className="mt-1 text-sm text-red-800">
                      {t("La pagina non resta più bloccata in caricamento: puoi riprovare senza ricaricare tutto.")}
                      {ordersError instanceof Error && ordersError.message ? ` ${t("Dettaglio: {dettaglio}", { dettaglio: ordersError.message })}` : ""}
                    </p>
                  </div>
                </div>
                <Button variant="outline" className="border-red-200 bg-white text-red-700 hover:bg-red-100" onClick={() => refetchOrders()}>
                  {t("Riprova")}
                </Button>
              </CardContent>
            </Card>
          ) : viewMode === "table" && isOrdersLoading ? (
            <Card>
              <CardContent className="p-6 space-y-4">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="flex items-center gap-4">
                    <Skeleton className="h-5 w-[80px]" />
                    <Skeleton className="h-5 w-[150px] flex-1" />
                    <Skeleton className="h-5 w-[120px]" />
                    <Skeleton className="h-5 w-[80px]" />
                    <Skeleton className="h-5 w-[70px]" />
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : visibleOrders.length === 0 && viewMode !== "pipeline" && controlFocus === "all" && !hasAnyFilter && globalStats && scopeOrders.length === 0 ? (
            <PaginaVuota
              icona={Package}
              azione={!isCommercialistaMode && canCreateOrders && !nienteDaCreare && (conBivio
                ? <Button variant="outline" size="sm" onClick={() => setShowOrderTypeDialog(true)}><Plus className="mr-1.5 h-4 w-4" />{t("Crea la prima commessa")}</Button>
                : <Button asChild variant="outline" size="sm"><Link to="/azienda/ordini/nuovo"><Plus className="mr-1.5 h-4 w-4" />{t("Crea la prima commessa")}</Link></Button>)}
            >
              {t("Una commessa è un lavoro per un cliente: qui ne segui materiali, squadra, documenti e incassi.")}
            </PaginaVuota>
          ) : visibleOrders.length === 0 && viewMode !== "pipeline" ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 p-6 text-center sm:p-12">
                <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <h3 className="text-lg font-medium mb-2">{t("Nessuna commessa trovata")}</h3>
                <p className="text-muted-foreground mb-4">
                  {controlFocus !== "all"
                    ? t("Nessuna commessa corrisponde al focus operativo selezionato in questa pagina.")
                    : t("Nessuna commessa corrisponde ai filtri selezionati.")}
                </p>
                {/* 2026-05-26 (audit fix P1): aggiunto bottone "Pulisci filtri"
                    quando ci sono commesse in DB ma i filtri attivi le nascondono.
                    Prima l'utente vedeva solo "Mostra tutte" se controlFocus≠"all",
                    ma non aveva escape per altri filtri (status/cliente/anno/etc). */}
                {controlFocus !== "all" ? (
                  <Button variant="outline" onClick={() => setControlFocus("all")}>
                    {t("Rimuovi focus operativo")}
                  </Button>
                ) : null}
                {hasAnyFilter ? (
                  <Button variant="outline" onClick={clearAllFilters} className="gap-2">
                    {t("Pulisci tutti i filtri")}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : viewMode === "pipeline" && archivioTabella.errore ? (<div role="alert">{archivioTabella.errore} <Button variant="outline" onClick={() => void archivioTabella.riprova()}>{t("Riprova")}</Button></div>) : viewMode === "pipeline" && pipelineError ? (<div role="alert" className="rounded-xl border border-amber-200 p-4">{t("Impossibile caricare la pipeline.")} <Button onClick={() => void retryPipeline()}>{t("Riprova")}</Button></div>) : viewMode === "pipeline" && pipelinePending ? (<p role="status">{t("Caricamento pipeline…")}</p>) : viewMode === "pipeline" ? (
            <PipelineCommesseBoard azienda={effectiveCompany?.id ?? ""} key={effectiveCompany?.id} mostraSelettore={false}
              onDelete={canDeleteOrders ? setDaCestinarePipeline : undefined}
              orders={allOrdersForPipeline}
              statuses={statuses}
              showAmounts={orderPerms.canViewOrderAmounts}
              canEditPipeline={orderAccess.edit}
              canChangeStatus={(orderId,target)=>orderAccess[orderStatusAction(statuses,{current_status_id:allOrdersForPipeline.find(o=>o.id===orderId)?.current_status_id},target)]}
              onStatusChange={orderAccess.edit || orderAccess.archive ? handleStatusChange : undefined}
            />
          ) : (
            <div className="space-y-4 max-sm:space-y-0">
              <OrdersTable
                mostraImporti={orderPerms.canViewOrderAmounts}
                riferimentiPipeline={riferimentiPipeline}
                pipelineFallback={archivioTabella.errore ? t("Non disponibile") : archivioTabella.caricamento ? "…" : mostraPipelinePrincipale(effectiveCompany?.id) ? t("Principale") : t("Senza pipeline")}
                canDelete={canDeleteOrders}
                previousReasons={isYearCorrente ? globalStats?.previousReasons : undefined}
                orders={visibleOrders}
                onDelete={(id, scollega) => deleteOrderMutation.mutateAsync({ orderId: id, scollega })}
                companyId={effectiveCompany?.id}
                isDeleting={deleteOrderMutation.isPending}
                orderCosts={orderCostsMap}
                costiPrevisti={costiPrevisti}
                costsState={scopeMarginsError || errorePerimetro ? "error" : scopeMarginsPending ? "loading" : "ready"}
                statuses={statuses}
                onBulkStatusChange={orderAccess.edit || orderAccess.archive ? handleBulkStatusChange : undefined}
                canChangeStatus={(orderId,target)=>orderAccess[orderStatusAction(statuses,{current_status_id:visibleOrders.find(o=>o.id===orderId)?.current_status_id},target)]}
                onBulkDelete={canDeleteOrders ? handleBulkDelete : undefined}
                onAssegnaPersonale={orderPerms.canEditOrders && !orderPerms.solaLettura ? setDaAssegnare : undefined}
                onEsportaScelte={(ids) => void exportOrdersXLSX(ids)}
                isBulkUpdating={isBulkUpdating}
                visibleColumns={new Set([...visibleColumns].filter(isColumnAllowed))}
                columnOrder={colonneCommesse.colonne.map(c => c.chiave)}
                salespeopleMap={salespeopleMap}
                laborMap={laborMap}
                supplierMap={supplierMap}
                mappaGenerali={mappaGenerali}
                figlieFuoriPagina={figlieFuoriPagina}
                onRaggruppa={modelliCreabili.length > 0 && orderAccess.edit ? setDaRaggruppare : undefined}
              />
              {controlFocus === "all" && totalPages > 1 && (
                <div className="flex items-center justify-between px-2">
                  <p className="text-sm text-muted-foreground hidden sm:block">
                    {t("Mostrando {da}–{a} di {totale} commesse", { da: visibleShowingFrom, a: visibleShowingTo, totale: visibleTotalCount })}
                  </p>
                  <p className="text-xs text-muted-foreground sm:hidden">
                    {visibleShowingFrom}–{visibleShowingTo} / {visibleTotalCount}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button aria-label={t("Pagina precedente")} variant="outline" size="sm" className="max-lg:min-h-11 max-lg:min-w-11" onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1}>
                      <ChevronLeft className="h-4 w-4" />
                      <span className="hidden sm:inline ml-1">{t("Precedente")}</span>
                    </Button>
                    <span className="text-sm font-medium px-1">
                      {page} / {totalPages}
                    </span>
                    <Button aria-label={t("Pagina successiva")} variant="outline" size="sm" className="max-lg:min-h-11 max-lg:min-w-11" onClick={() => setPage(Math.min(totalPages, page + 1))} disabled={page >= totalPages}>
                      <span className="hidden sm:inline mr-1">{t("Successivo")}</span>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
      </div>

      <CSVImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title={t("Importa Commesse")}
        fields={ORDER_IMPORT_FIELDS}
        nota={t("Importo totale senza IVA; acconti e saldo con l'IVA. Numeri all'italiana (12.000,50), date come 31/12/2026.")}
        onImport={handleOrdersImport}
      />

      <CustomerSheetsExportDialog
        open={customerSheetsOpen}
        onOpenChange={setCustomerSheetsOpen}
      />

      {/* Bivio iniziale "Nuova Commessa" — solo se c'è da scegliere (Modulo Appaltatori o commesse generali). */}
      <OrderTypeChoiceDialog
        open={showOrderTypeDialog}
        onOpenChange={setShowOrderTypeDialog}
        appaltatore={appaltatoreEnabled}
        commessaCliente={commessaCliente}
        modelliGenerali={modelliCreabili}
        onScegliGenerale={(m) => (m === "manutenzione" ? setNuovaManutenzione(true) : m === "condominio" ? setNuovoCondominio(true) : setNuovaGenerale(m))}
        commessaInterna={commessaInterna}
        onScegliInterna={() => setNuovaInterna(true)}
      />
      {nuovoCondominio && <NuovoCondominioDialog onClose={() => setNuovoCondominio(false)} onCambiaTipo={() => { setNuovoCondominio(false); setShowOrderTypeDialog(true); }} />}
      {nuovaInterna && <CommessaInternaDialog onClose={() => setNuovaInterna(false)} onSalvata={(id) => navigate(`/azienda/ordini/${id}`)} />}
      <NuovaGeneraleDialog
        open={nuovaGenerale !== null}
        onOpenChange={(aperta) => { if (!aperta) setNuovaGenerale(null); }}
        iniziale={nuovaGenerale}
        onCambiaTipo={() => { setNuovaGenerale(null); setShowOrderTypeDialog(true); }}
      />
      {nuovaManutenzione && effectiveCompany?.id && (
        <NuovoImpiantoWizard
          open
          nelleCommesse
          companyId={effectiveCompany.id}
          onClose={() => setNuovaManutenzione(false)}
          onCambiaTipo={() => { setNuovaManutenzione(false); setShowOrderTypeDialog(true); }}
          onSuccess={(macroId) => { aggiornaManutenzioni(); if (macroId) navigate(`/azienda/ordini/${macroId}`); }}
        />
      )}
      {daAssegnare && <Suspense fallback={null}><AssegnaPersonaleCommesse key={effectiveCompany?.id} commesse={daAssegnare} onChiudi={() => setDaAssegnare(null)} /></Suspense>}
      {daRaggruppare && righeDaRaggruppare && (
        <RaggruppaDialog
          righe={righeDaRaggruppare}
          modelli={modelliAMano(modelliGenerali)}
          mappa={mappaGenerali}
          mostraImporti={orderPerms.canViewOrderAmounts}
          onClose={() => setDaRaggruppare(null)}
        />
      )}
    </div>
  );
}

export default function OrdersList() {
  const tr = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  // Le analisi di marginalità hanno una vista a schede anche sul telefono.
  const isMobile = useIsMobile();
  const permissions = usePermissions();
  const orderAccess = useOrderAuthorization();
  const { spenta } = useSezioniSpente();
  // Chi ha solo il permesso «Ufficio acquisti» (senza vedere le commesse) entra
  // direttamente negli acquisti: è l'unica scheda che gli serve e che può leggere.
  const soloAcquisti = !orderAccess.read && !orderAccess.create && permissions.canManagePurchasing;
  const requestedTab = searchParams.get("tab") || (soloAcquisti ? "acquisto" : "ordini");
  const { isFeatureEnabled } = useFeatureFlags();
  const surveysEnabled = isFeatureEnabled("surveys_module");
  const navigate = useNavigate();
  const handleTabChange = (tab: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tab === "ordini") next.delete("tab");
      else next.set("tab", tab);
      return next;
    }, { replace: true });
  };

  const accesso = accessoSchedeCommesse(permissions, orderAccess.read, surveysEnabled, spenta("provvigioni"));
  const tabs = [
    { id: "ordini", label: tr("Commesse"), icon: ClipboardList, show: !soloAcquisti },
    // Giorno per giorno cosa si è lavorato: l'elenco di tutti i cantieri, con le statistiche del mese.
    { id: "rapportini", label: tr("Rapportini"), icon: NotebookPen, show: accesso.rapportini },
    { id: "sopralluoghi", label: tr("Sopralluoghi"), icon: MapIcon, show: accesso.sopralluoghi },
    // Prima degli ordini perche' e' il passo prima: si chiede il prezzo, poi si ordina.
    { id: "offerte", label: tr("Richieste d'offerta"), shortLabel: tr("Offerte"), icon: FileQuestion, show: accesso.offerte },
    // Il centro degli acquisti (23/10/2026): materiali da ordinare, offerte,
    // ordini e consegne in una pipeline. Ha preso il posto di «Acquisti da fare».
    { id: "acquisto", label: tr("Ordini e Acquisti"), shortLabel: tr("Acquisti"), icon: ShoppingCart, show: accesso.acquisto },
    { id: "ddt", label: "Bolle / DDT", icon: FileCheck, show: accesso.ddt },
    { id: "anomalie", label: tr("Anomalie"), icon: AlertTriangle, show: accesso.anomalie },
    { id: "marginalita", label: tr("Marginalità"), icon: PieChart, show: accesso.marginalita },
    { id: "provvigioni", label: tr("Provvigioni"), icon: Euro, show: accesso.provvigioni },
  ].filter((t) => t.show);
  const activeTab = (requestedTab === "programmazione" && permissions.canViewOrders && orderAccess.read) || tabs.some((tab) => tab.id === requestedTab)
    ? requestedTab : (soloAcquisti ? "acquisto" : "ordini");

  useEffect(() => {
    // La vecchia scheda «Quanto lavora Silvio»: i link salvati arrivano dove sta adesso.
    if (requestedTab === "silvio_lavora") {
      navigate("/azienda/impostazioni/silvio-commesse", { replace: true });
      return;
    }
    if (requestedTab !== activeTab) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("tab");
        if (requestedTab === "oggi") {
          for (const key of Array.from(next.keys())) {
            if (key.endsWith("_oggi")) next.delete(key);
          }
        }
        return next;
      }, { replace: true });
    }
  }, [activeTab, navigate, requestedTab, setSearchParams]);

  const pannelli = <>
      {activeTab === "ordini" && (
        <ErrorBoundary title={tr("Errore nella lista commesse")}>
          <OrdersListInner />
        </ErrorBoundary>
      )}

      {activeTab === "programmazione" && (
        <ErrorBoundary title={tr("Errore in Programmazione")}>
          <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">{tr("Caricamento programmazione…")}</div>}>
            <ProgrammazioneGiornata />
          </Suspense>
        </ErrorBoundary>
      )}

      {activeTab === "rapportini" && (
        <ErrorBoundary title={tr("Errore in Rapportini")}>
          <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">{tr("Caricamento rapportini…")}</div>}>
            <RapportiniCommesse />
          </Suspense>
        </ErrorBoundary>
      )}

      {activeTab === "sopralluoghi" && surveysEnabled && (
        <ErrorBoundary title={tr("Errore nel modulo Sopralluoghi")}>
          <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">{tr("Caricamento sopralluoghi…")}</div>}>
            <SopralluoghiList />
          </Suspense>
        </ErrorBoundary>
      )}

      {activeTab === "provvigioni" && (
        <ErrorBoundary title={tr("Errore nel tab Provvigioni")}>
          <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">{tr("Caricamento provvigioni…")}</div>}>
            <OrderCommissionsOverview />
          </Suspense>
        </ErrorBoundary>
      )}

      <Suspense fallback={<p className="p-8 text-center text-sm text-muted-foreground" role="status">{tr("Caricamento sezione…")}</p>}>
      {activeTab === "offerte" && (
        <ErrorBoundary title={tr("Errore nel caricamento richieste d'offerta")}>
          <SupplierRfqsList />
        </ErrorBoundary>
      )}

      {activeTab === "acquisto" && (
        /* Bug fix: rimosso wrapper [&>div:first-child>div:first-child]:hidden
           che nascondeva il nuovo header h-10 w-10 + Esporta/Filtri/Nuovo OdA
           che abbiamo aggiunto a PurchaseOrdersList. Era un hack per nascondere
           il vecchio header ridondante, non più necessario. */
        <PurchaseOrdersList />
      )}

      {activeTab === "ddt" && (
        <ErrorBoundary title={tr("Errore nel caricamento delle bolle")}>
          <DDTRicezioneList />
        </ErrorBoundary>
      )}

      {activeTab === "anomalie" && (
        <GlobalErrors />
      )}

      {activeTab === "marginalita" && (
        <MarginalitaCantieri />
      )}
      </Suspense>
  </>;

  // Programmazione ha la sua testata e la sua barra.
  if (isMobile && activeTab !== "programmazione") {
    const aperta = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
    return (
      <PaginaAzienda titolo={aperta?.label ?? tr("Commesse")} icona={aperta?.icon ?? ClipboardList}
        schede={{ label: tr("Sezioni commesse"), voci: tabs, scelta: activeTab, onCambia: handleTabChange }}>
        {pannelli}
      </PaginaAzienda>
    );
  }

  return (
    <div className="space-y-3 overflow-x-clip">
      {/* ─── Tab navigation ─────────────────────────────────────────── */}
      {/* `hidden` come attributo: con la sola classe lasciava 12px vuoti sopra il titolo di Programmazione. */}
      <Tabs value={activeTab} onValueChange={handleTabChange} hidden={activeTab === "programmazione"} className={activeTab === "programmazione" ? "hidden" : "eic-workspace contents"}>
        <div className="eic-barra-fissa eic-barra-piena">
          <WorkspaceTabs items={tabs} selected={activeTab} label={tr("Sezioni commesse")} />
        </div>
      </Tabs>

      {pannelli}
    </div>
  );
}
