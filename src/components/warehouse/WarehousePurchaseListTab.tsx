import { importiAcquisto } from "@/lib/magazzino/acquistiAMano";
import { arrotondaCentesimi } from "@/lib/numberUtils";
import { Link } from "react-router-dom";
import { linkMateriali } from "@/lib/acquisti/fabbisogno";
import { usePermissions } from "@/hooks/usePermissions";
import { useReorderPreview, daRiassortire } from "@/hooks/warehouse/useReorderPreview";
import { useScopedStorage } from "@/hooks/warehouse/useScopedStorage";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  MoreHorizontal,
  PackagePlus,
  Pencil,
  Search,
  Trash2,
  Truck,
  
  ShoppingCart,
  
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PAYMENT_METHODS as ORDER_PAYMENT_METHODS } from "@/components/orders/OrderItemsList";
import { useWarehouses } from "@/hooks/useWarehouses";
import { useAcquistiAMano } from "@/hooks/warehouse/useAcquistiAMano";
import type { ManualPurchaseItem } from "@/lib/magazzino/acquistiAMano";
import { formatCurrency } from "@/lib/formatters";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
import { cn } from "@/lib/utils";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { useIsMobile } from "@/hooks/use-mobile";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { STATUS_CONFIG, clienteDellaMerce } from "@/types/warehouse";
import type { OrderItemStatus, StockItem, WarehouseItem } from "@/types/warehouse";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { format } from "date-fns";

type PurchaseStatus = Extract<OrderItemStatus, "da_ordinare" | "ordinato" | "in_arrivo" | "in_magazzino">;
type PaymentState = "paid" | "partial" | "unpaid" | "unknown";

type SupplierOption = {
  id: string;
  name: string;
  payment_method?: string | null;
};

type PurchaseRow = {
  id: string;
  source: "manual" | "stock" | "commessa";
  name: string;
  quantity: number;
  unit?: string | null;
  /** Il previsto, quando da comprare ne resta solo una parte. */
  prevista?: number;
  /** Già ordinata, ma non tutta: quanto manca da ordinare e quanto costa. */
  mancante?: number;
  costoMancante?: number | null;
  supplierId: string | null;
  warehouseId: string | null;
  status: PurchaseStatus;
  priority: "alta" | "media" | "bassa";
  dueDate: string | null;
  notes: string;
  estimatedCost: number | null;
  isPaid: boolean;
  paymentState: PaymentState;
  paymentLabel: string;
  paymentDetail: string;
  completed?: boolean;
  meta: string;
  orderItemId?: string;
  orderId?: string;
  orderCode?: string | null;
  customerName?: string | null;
};

type ProductSuggestion = {
  warehouseId: string | null;
  code?: string | null;
  id: string;
  name: string;
  supplierId: string | null;
  quantity: number | null;
  unitCost: number | null;
  source: "stock" | "storico";
};

interface WarehousePurchaseListTabProps {
  companyId: string;
  items: WarehouseItem[];
  stockItems: Array<StockItem | (Pick<StockItem, "id" | "name" | "quantity" | "unit_cost" | "min_stock_level"> & Partial<StockItem>)>;
  suppliers: SupplierOption[];
  warehouseFilter?: string | null;
  onStatusChange?: (itemId: string, status: OrderItemStatus) => void;
  onRegisterArrival?: () => void;
  onReorder?: () => void;
  readOnly?: boolean;
  /** Pulsanti della pagina, in testata. */
  comandi?: ReactNode;
  /** Lista | Pipeline | Calendario | Da comprare, a destra nella barra. */
  sottoViste?: ReactNode;
}

const SOURCE_LABELS: Record<PurchaseRow["source"], string> = {
  manual: "Manuale",
  stock: "Scorta",
  commessa: "Commessa",
};

const PRIORITY_LABELS: Record<PurchaseRow["priority"], string> = { alta: "Alta", media: "Media", bassa: "Bassa" };

const PRIORITY_STYLES: Record<PurchaseRow["priority"], string> = {
  alta: "border-red-200 bg-red-50 text-red-700",
  media: "border-slate-200 bg-slate-50 text-slate-700",
  bassa: "border-slate-200 bg-slate-50 text-slate-700",
};

/**
 * Le stesse colonne per testata e righe. Sono elastiche: a larghezze fisse, su uno schermo da 1440 punti
 * «Entro» e «Azioni» uscivano dal riquadro e non si raggiungevano. Sotto i 1280 i dati stanno a coppie.
 */
const COLONNE = {
  conAzioni: "xl:grid-cols-[1.25rem_minmax(0,1.8fr)_7rem_5rem_6.5rem_minmax(0,1.1fr)_minmax(0,1.5fr)_5.5rem_2.25rem]",
  solaLettura: "xl:grid-cols-[minmax(0,1.8fr)_7rem_5rem_6.5rem_minmax(0,1.1fr)_minmax(0,1.5fr)_5.5rem]",
};

function giorno(data: string): string {
  // Senza l'ora, «2026-07-15» sarebbe mezzanotte di Londra: in altri fusi diventerebbe il giorno prima.
  const d = new Date(data.length === 10 ? `${data}T00:00:00` : data);
  return Number.isNaN(d.getTime()) ? data : format(d, "d MMM yyyy", { locale: dateFnsCampo() });
}

const STATUS_BADGE_STYLES: Record<PurchaseStatus, string> = {
  da_ordinare: "border-amber-200 bg-amber-50 text-amber-700",
  ordinato: "border-blue-200 bg-blue-50 text-blue-700",
  in_arrivo: "border-indigo-200 bg-indigo-50 text-indigo-700",
  in_magazzino: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

const PAYMENT_BADGE_STYLES: Record<PaymentState, string> = {
  paid: "border-emerald-200 bg-emerald-50 text-emerald-700",
  partial: "border-blue-200 bg-blue-50 text-blue-700",
  unpaid: "border-amber-200 bg-amber-50 text-amber-700",
  unknown: "border-slate-200 bg-slate-50 text-slate-600",
};

const PAYMENT_METHODS = [
  ...ORDER_PAYMENT_METHODS,
  { value: "bonifico", label: "Bonifico" },
  { value: "carta", label: "Carta" },
  { value: "assegno", label: "Assegno" },
  { value: "finanziamento", label: "Finanziamento" },
  { value: "rid", label: "RID/SDD" },
].filter((method, index, methods) => methods.findIndex((item) => item.value === method.value) === index);

const PAYMENT_TERMS = [
  { value: "immediato", label: "Pagamento immediato" },
  { value: "consegna", label: "Alla consegna" },
  { value: "30gg", label: "30 giorni data fattura" },
  { value: "acconto_saldo", label: "50% acconto + 50% saldo" },
  { value: "30_70", label: "30% acconto + 70% saldo" },
];

const VAT_RATE_OPTIONS = [0, 10, 22];
const PURCHASE_STATUSES: PurchaseStatus[] = ["da_ordinare", "ordinato", "in_arrivo", "in_magazzino"];

const todayIso = () => new Date().toLocaleDateString("en-CA");

function createEmptyForm(): Omit<ManualPurchaseItem, "id" | "completed"> {
  return {
    name: "",
    quantity: 1,
    unitCost: 0,
    vatRate: 22,
    supplierId: null,
    paymentMethod: null,
    paymentTerm: "consegna",
    expectedPaymentDate: "",
    paid: false,
    paidDate: "",
    depositPaid: false,
    depositExpectedDate: "",
    balancePaid: false,
    balanceExpectedDate: "",
    status: "da_ordinare",
    warehouseId: null,
    orderDate: "",
    arrivalDate: "",
    priority: "media",
    dueDate: "",
    notes: "",
  };
}

function getDaysUntil(date: string | null): number | null {
  if (!date) return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - start.getTime()) / 86400000);
}

function getDefaultPaymentTerm(paymentMethod?: string | null) {
  if (paymentMethod === "50_50") return "acconto_saldo";
  if (paymentMethod === "30_70") return "30_70";
  if (paymentMethod === "bonifico_unico") return "immediato";
  return "consegna";
}

export default function WarehousePurchaseListTab({
  companyId,
  items,
  stockItems,
  suppliers,
  warehouseFilter = null,
  onStatusChange,
  onRegisterArrival,
  onReorder,
  readOnly: solaLettura = false,
  comandi,
  sottoViste,
}: WarehousePurchaseListTabProps) {
  const t = useT();
  const telefono = useIsMobile(640);
  const permessi = usePermissions();
  const mostraCosti = !permessi.isLoading && permessi.canViewCosts;
  const { protocol, candidates, v3 } = useReorderPreview(companyId, warehouseFilter, mostraCosti);
  const { warehouses, defaultWarehouse } = useWarehouses(true);
  // La lista scritta a mano sta nel database (prima nel localStorage del browser).
  const { voci: tutteManuali, setVoci: setManualItems, isError: manualError, isLoading: manualLoading, refetch } = useAcquistiAMano(companyId, solaLettura, mostraCosti);
  const manualItems = useMemo(() => warehouseFilter
    ? tutteManuali.filter(v => v.warehouseId === warehouseFilter) : tutteManuali, [warehouseFilter, tutteManuali]);
  const readOnly = solaLettura || !mostraCosti || manualError || manualLoading;
  const [form, setForm] = useState(createEmptyForm);
  const [costInputMode, setCostInputMode] = useState<"unit" | "total">("unit");
  const [showProductSuggestions, setShowProductSuggestions] = useState(false);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | PurchaseRow["source"]>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | PurchaseStatus>("all");
  const [paymentFilter, setPaymentFilter] = useState<"all" | PaymentState>("all");
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());

  const dismissedStorageKey = `warehouse-purchase-dismissed:${companyId}`;

  const [dismissedRowIds, setDismissedRowIds] = useScopedStorage<Set<string>>(dismissedStorageKey,new Set(),raw=>{
    const parsed:unknown=JSON.parse(raw);return new Set(Array.isArray(parsed)?parsed.filter((id):id is string=>typeof id==='string'):[]);
  },value=>JSON.stringify([...value]));

  const supplierNameById = useMemo(
    () => new Map(suppliers.map((supplier) => [supplier.id, supplier.name])),
    [suppliers],
  );
  const supplierById = useMemo(
    () => new Map(suppliers.map((supplier) => [supplier.id, supplier])),
    [suppliers],
  );
  const warehouseNameById = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name])),
    [warehouses],
  );
  const editingItem = useMemo(
    () => manualItems.find((item) => item.id === editingItemId) ?? null,
    [editingItemId, manualItems],
  );

  const updateManualItem = (id: string, patch: Partial<ManualPurchaseItem>) => {
    if (readOnly) return;
    setManualItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const getPaymentDone = useCallback((item: ManualPurchaseItem) =>
    item.paymentTerm === "acconto_saldo" || item.paymentTerm === "30_70"
      ? item.depositPaid && item.balancePaid
      : item.paid, []);

  const getPaymentState = useCallback((item: ManualPurchaseItem): PaymentState => {
    if (item.paymentTerm === "acconto_saldo" || item.paymentTerm === "30_70") {
      if (item.depositPaid && item.balancePaid) return "paid";
      if (item.depositPaid || item.balancePaid) return "partial";
      return "unpaid";
    }
    return item.paid ? "paid" : "unpaid";
  }, []);

  const getPaymentLabel = useCallback((item: ManualPurchaseItem) => {
    if (item.paymentTerm === "acconto_saldo" || item.paymentTerm === "30_70") {
      if (item.depositPaid && item.balancePaid) return "pagato tutto";
      if (item.depositPaid) return "acconto pagato";
      if (item.balancePaid) return "saldo pagato";
      return "pagamento da fare";
    }
    return item.paid ? "pagato" : "da pagare";
  }, []);

  const getPaymentDetail = useCallback((item: ManualPurchaseItem) => {
    const {acconto: deposit, saldo: balance} = importiAcquisto(item);
    if (item.paymentTerm === "acconto_saldo" || item.paymentTerm === "30_70") {
      return `${t(item.depositPaid ? "Acconto {importo} pagato" : "Acconto {importo} da pagare", { importo: formatCurrency(deposit) })} · ${t(item.balancePaid ? "Saldo {importo} pagato" : "Saldo {importo} da pagare", { importo: formatCurrency(balance) })}`;
    }
    return item.paid ? (item.paidDate ? t("Pagato il {data}", { data: giorno(item.paidDate) }) : t("Pagato")) : t("Pagamento non registrato");
  }, [t]);

  const renderWarehouseArrivalSelect = (
    value: string | null,
    onChange: (warehouseId: string | null) => void,
  ) => (
    <Select value={value ?? "__none__"} onValueChange={(nextValue) => onChange(nextValue === "__none__" ? null : nextValue)}>
      <SelectTrigger>
        <SelectValue placeholder={t("Seleziona magazzino")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">{t("Da decidere")}</SelectItem>
        {warehouses.map((warehouse) => (
          <SelectItem key={warehouse.id} value={warehouse.id}>
            {warehouse.name}{warehouse.is_default ? ` ${t("· predefinito")}` : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const productSuggestions = useMemo<ProductSuggestion[]>(() => {
    const suggestions = new Map<string, ProductSuggestion>();

    stockItems.forEach((item) => {
      const name = typeof item.name === "string" ? item.name.trim() : "";
      if (!name || (warehouseFilter && item.warehouse_id !== warehouseFilter)) return;
      const key = "stock-" + item.id;
      suggestions.set(key, {
        id: key,
        warehouseId: item.warehouse_id ?? null,
        code: item.internal_code || item.barcode,
        name,
        supplierId: item.supplier_id ?? null,
        quantity: Number(item.quantity ?? 0),
        unitCost: Number(item.unit_cost ?? 0) || null,
        source: "stock",
      });
    });

    manualItems.forEach((item) => {
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const key = JSON.stringify([name.toLowerCase(),item.supplierId,item.warehouseId]);
      if (!name || suggestions.has(key)) return;
      suggestions.set(key, {
        id: `manual-${item.id}`,
        warehouseId: item.warehouseId,
        name,
        supplierId: item.supplierId,
        quantity: null,
        unitCost: null,
        source: "storico",
      });
    });

    return Array.from(suggestions.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [manualItems, stockItems, warehouseFilter]);

  const matchingSuggestions = useMemo(() => {
    const normalized = form.name.trim().toLowerCase();
    if (!normalized) return productSuggestions;
    return productSuggestions
      .filter((suggestion) => [suggestion.name, suggestion.code].some(v => v?.toLowerCase().includes(normalized)));
  }, [form.name, productSuggestions]);

  const rows = useMemo<PurchaseRow[]>(() => {
    const visibili = new Set(stockItems.map(item => item.id));
    const stockRows = daRiassortire(candidates.isError || protocol.isError ? [] : candidates.data ?? [], warehouseFilter, visibili)
      .map((item): PurchaseRow => {
        const currentQty = item.available;
        const minQty = item.minLevel;
        const suggestedQty = item.suggested;
        const unitCost = mostraCosti && !item.pricePending ? Number(item.unitCost ?? 0) : 0;
        return {
          id: `stock-${item.stockItemId}`,
          source: "stock",
          name: item.name,
          quantity: suggestedQty,
          unit: item.unit,
          supplierId: item.supplierId ?? null,
          warehouseId: item.warehouseId ?? warehouseFilter ?? null,
          status: "da_ordinare",
          priority: currentQty <= 0 ? "alta" : "media",
          dueDate: null,
          notes: `Disponibili ${formattaQuantitaMovimento(currentQty)} / soglia ${formattaQuantitaMovimento(minQty)}` + (v3 ? ` · In bozze / ordini ${formattaQuantitaMovimento(item.incoming)}` : ""),
          estimatedCost: unitCost > 0 ? unitCost * suggestedQty : null,
          isPaid: false,
          paymentState: "unknown",
          paymentLabel: "pagamento da definire",
          paymentDetail: "pagamento da definire",
          meta: "riordino per scorta minima",
        };
      });

    const commessaRows = items
      .filter((item) => item.status !== "in_magazzino" && PURCHASE_STATUSES.includes(item.status as PurchaseStatus))
      .map((item): PurchaseRow => {
        const dueDate = item.order.expected_date ?? item.order.work_start_date ?? null;
        const daysUntil = getDaysUntil(dueDate);
        const prevista = Number(item.quantity ?? 1);
        const mancante = Number(item.da_comprare ?? 0);
        const daOrdinare = item.status === "da_ordinare";
        // Da ordinare: si compra solo quello che manca, non tutto il previsto.
        const quantity = daOrdinare && mancante > 0 ? mancante : prevista;
        const unitCost = Number(item.purchase_price ?? 0);
        const customerName = clienteDellaMerce(item.order);
        return {
          id: `commessa-${item.id}`,
          source: "commessa",
          name: item.name,
          quantity,
          ...(quantity < prevista ? { prevista } : {}),
          ...(!daOrdinare && mancante > 0 ? { mancante, costoMancante: unitCost > 0 ? unitCost * mancante : null } : {}),
          unit: item.unita_misura,
          supplierId: item.supplier_id,
          warehouseId: item.destination_warehouse_id ?? warehouseFilter ?? null,
          status: PURCHASE_STATUSES.includes(item.status as PurchaseStatus) ? item.status as PurchaseStatus : "da_ordinare",
          priority: daysUntil !== null && daysUntil <= 7 ? "alta" : "media",
          dueDate,
          notes: [item.order.order_code ?? "Commessa", customerName].filter(Boolean).join(" · "),
          estimatedCost: unitCost > 0 ? unitCost * quantity : null,
          isPaid: false,
          paymentState: "unknown",
          paymentLabel: "pagamento da gestire",
          paymentDetail: "Gestito nella commessa/ordine fornitore",
          meta: "fabbisogno collegato a commessa",
          orderItemId: item.id,
          orderId: item.order.id,
          orderCode: item.order.order_code ?? null,
          customerName: customerName || null,
        };
      });

    const manualRows = manualItems
      .map((item): PurchaseRow => {
        const estimatedCost = Number(item.unitCost ?? 0) > 0 ? importiAcquisto(item).totale : null;
        return {
          id: item.id,
          source: "manual",
          name: item.name,
          quantity: Number(item.quantity ?? 1),
          supplierId: item.supplierId ?? null,
          warehouseId: item.warehouseId ?? null,
          status: item.status ?? "da_ordinare",
          priority: item.priority ?? "media",
          dueDate: item.dueDate || null,
          notes: [
            item.notes,
            item.paymentMethod ? `Metodo: ${PAYMENT_METHODS.find((method) => method.value === item.paymentMethod)?.label ?? item.paymentMethod}` : "",
            item.paymentTerm ? `Condizioni: ${PAYMENT_TERMS.find((term) => term.value === item.paymentTerm)?.label ?? item.paymentTerm}` : "",
            item.orderDate ? `Ordinato: ${giorno(item.orderDate)}` : "",
            item.arrivalDate ? `Arrivo: ${giorno(item.arrivalDate)}` : "",
            item.expectedPaymentDate ? `Pagamento previsto: ${giorno(item.expectedPaymentDate)}` : "",
            (item.paymentTerm === "acconto_saldo" || item.paymentTerm === "30_70") && item.depositExpectedDate ? `Acconto previsto: ${giorno(item.depositExpectedDate)}` : "",
            (item.paymentTerm === "acconto_saldo" || item.paymentTerm === "30_70") && item.balanceExpectedDate ? `Saldo previsto: ${giorno(item.balanceExpectedDate)}` : "",
            Number(item.vatRate ?? 0) > 0 ? `IVA ${Number(item.vatRate ?? 0)}%` : "",
          ].filter(Boolean).join(" · "),
          estimatedCost,
          isPaid: getPaymentDone(item),
          paymentState: mostraCosti ? getPaymentState(item) : "unknown",
          paymentLabel: mostraCosti ? getPaymentLabel(item) : "—",
          paymentDetail: mostraCosti ? getPaymentDetail(item) : "",
          completed: item.completed,
          meta: "inserito manualmente",
        };
      });

    return [...manualRows, ...stockRows, ...commessaRows].sort((a, b) => {
      const priorityOrder = { alta: 0, media: 1, bassa: 2 };
      const priorityDelta = priorityOrder[a.priority] - priorityOrder[b.priority];
      if (priorityDelta !== 0) return priorityDelta;
      return (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31");
    });
  }, [getPaymentDetail, getPaymentDone, getPaymentLabel, getPaymentState, items, manualItems, stockItems, warehouseFilter, candidates.data, candidates.isError, protocol.isError, mostraCosti, v3]);

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (dismissedRowIds.has(row.id)) return false;
      const matchesSource = sourceFilter === "all" || row.source === sourceFilter;
      // Ordinata solo in parte: il resto è ancora da ordinare, e chi cerca quello lo deve trovare.
      const matchesStatus = statusFilter === "all" || row.status === statusFilter || (statusFilter === "da_ordinare" && !!row.mancante);
      const matchesPayment = paymentFilter === "all" || row.paymentState === paymentFilter;
      const matchesQuery =
        !normalizedQuery ||
        row.name.toLowerCase().includes(normalizedQuery) ||
        row.notes.toLowerCase().includes(normalizedQuery) ||
        (row.warehouseId ? warehouseNameById.get(row.warehouseId)?.toLowerCase().includes(normalizedQuery) : false) ||
        (row.supplierId ? supplierNameById.get(row.supplierId)?.toLowerCase().includes(normalizedQuery) : false);
      return matchesSource && matchesStatus && matchesPayment && matchesQuery;
    });
  }, [dismissedRowIds, paymentFilter, query, rows, sourceFilter, statusFilter, supplierNameById, warehouseNameById]);

  const totals = useMemo(() => {
    const urgent = rows.filter((row) => row.priority === "alta" && row.status !== "in_magazzino").length;
    const estimated = rows.reduce((sum, row) => sum + (row.status === "da_ordinare" ? row.estimatedCost ?? 0 : row.costoMancante ?? 0), 0);
    const toPay = arrotondaCentesimi(manualItems.reduce((sum, item) => sum + importiAcquisto(item).residuo, 0));
    return {
      total: rows.filter((row) => row.status === "da_ordinare" || row.mancante).length,
      urgent,
      stock: rows.filter((row) => row.source === "stock").length,
      ordered: rows.filter((row) => row.source === "manual" && (row.status === "ordinato" || row.status === "in_arrivo")).length,
      arrived: rows.filter((row) => row.source === "manual" && row.status === "in_magazzino").length,
      estimated,
      toPay,
    };
  }, [rows, manualItems]);

  const selezionabili = filteredRows.filter(r => r.source !== "stock");
  const visibleSelectionKey = selezionabili.map(row=>row.id).join("|");
  const [selectionKey,setSelectionKey] = useState(visibleSelectionKey);
  if(selectionKey!==visibleSelectionKey){
    setSelectionKey(visibleSelectionKey);
    const visibleIds=new Set(selezionabili.map(row=>row.id));
    setSelectedRowIds(current=>new Set([...current].filter(id=>visibleIds.has(id))));
  }

  const selectedRows = useMemo(
    () => filteredRows.filter((row) => row.source !== "stock" && selectedRowIds.has(row.id)),
    [filteredRows, selectedRowIds],
  );

  const allFilteredSelected = selezionabili.length > 0 && selezionabili.every((row) => selectedRowIds.has(row.id));
  const hasPartialSelection = selectedRowIds.size > 0 && !allFilteredSelected;

  const toggleRowSelection = (rowId: string) => {
    if (readOnly) return;
    setSelectedRowIds((current) => {
      const next = new Set(current);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    if (readOnly) return;
    setSelectedRowIds((current) => {
      if (allFilteredSelected) return new Set();
      const next = new Set(current);
      selezionabili.forEach((row) => next.add(row.id));
      return next;
    });
  };

  const updateSelectedRowsStatus = (status: PurchaseStatus) => {
    if (readOnly) return;
    selectedRows.forEach((row) => updateRowStatus(row, status, { openArrival: false }));
    setSelectedRowIds(new Set());
    if (status === "in_magazzino") onRegisterArrival?.();
  };

  const removeSelectedRows = () => {
    if (readOnly) return;
    selectedRows.forEach(removePurchaseRow);
    setSelectedRowIds(new Set());
  };

  const addManualItem = () => {
    if (readOnly) return;
    const name = form.name.trim();
    if (!name) return;
    const id = globalThis.crypto.randomUUID();
    setManualItems((current) => [
      {
        ...form,
        id,
        name,
        quantity: Math.max(1, Number(form.quantity || 1)),
        unitCost: Math.max(0, Number(form.unitCost || 0)),
        vatRate: VAT_RATE_OPTIONS.includes(Number(form.vatRate)) ? Number(form.vatRate) : 22,
        paidDate: form.paid ? form.paidDate : "",
        depositPaid: form.paymentTerm === "acconto_saldo" || form.paymentTerm === "30_70" ? form.depositPaid : false,
        depositExpectedDate: form.paymentTerm === "acconto_saldo" || form.paymentTerm === "30_70" ? form.depositExpectedDate : "",
        balancePaid: form.paymentTerm === "acconto_saldo" || form.paymentTerm === "30_70" ? form.balancePaid : false,
        balanceExpectedDate: form.paymentTerm === "acconto_saldo" || form.paymentTerm === "30_70" ? form.balanceExpectedDate : "",
        status: form.status,
        warehouseId: form.warehouseId ?? warehouseFilter ?? defaultWarehouse?.id ?? null,
        orderDate: form.status === "da_ordinare" ? "" : form.orderDate || todayIso(),
        arrivalDate: form.status === "in_magazzino" ? form.arrivalDate || todayIso() : form.arrivalDate,
        completed: false,
      },
      ...current,
    ]);
    setForm(createEmptyForm());
    setAddDialogOpen(false);
  };

  const openAddDialog = () => {
    if (readOnly) return;
    setForm({ ...createEmptyForm(), warehouseId: warehouseFilter ?? defaultWarehouse?.id ?? null });
    setCostInputMode("unit");
    setShowProductSuggestions(false);
    setAddDialogOpen(true);
  };

  const updateRowStatus = (
    row: PurchaseRow,
    status: PurchaseStatus,
    options: { openArrival?: boolean } = {},
  ) => {
    if (readOnly) return;
    if (row.source === "manual") {
      const currentItem = manualItems.find((item) => item.id === row.id);
      updateManualItem(row.id, {
        status,
        orderDate: status === "da_ordinare" ? "" : currentItem?.orderDate || todayIso(),
        arrivalDate: status === "in_magazzino" ? currentItem?.arrivalDate || todayIso() : currentItem?.arrivalDate ?? "",
        completed: status === "in_magazzino",
      });
      if (status === "in_magazzino" && options.openArrival !== false) onRegisterArrival?.();
      return;
    }
    if (row.source === "commessa" && row.orderItemId) {
      onStatusChange?.(row.orderItemId, status);
      if (status === "in_magazzino" && options.openArrival !== false) onRegisterArrival?.();
    }
  };

  const selectSuggestion = (suggestion: ProductSuggestion) => {
    const supplierPaymentMethod = suggestion.supplierId ? supplierById.get(suggestion.supplierId)?.payment_method : null;
    setForm((current) => ({
      ...current,
      name: suggestion.name,
      supplierId: suggestion.supplierId,
      paymentMethod: supplierPaymentMethod || null,
      paymentTerm: supplierPaymentMethod ? getDefaultPaymentTerm(supplierPaymentMethod) : "consegna",
      unitCost: suggestion.unitCost ?? 0,
      warehouseId: suggestion.warehouseId ?? current.warehouseId,
    }));
    setShowProductSuggestions(false);
  };

  const updateSupplier = (supplierId: string | null) => {
    const supplierPaymentMethod = supplierId ? supplierById.get(supplierId)?.payment_method : null;
    setForm((current) => ({
      ...current,
      supplierId,
      paymentMethod: supplierPaymentMethod || null,
      paymentTerm: supplierPaymentMethod ? getDefaultPaymentTerm(supplierPaymentMethod) : "consegna",
    }));
  };

  const completeManualItem = (id: string) => {
    if (readOnly) return;
    setManualItems((current) => current.map((item) => (
      item.id === id
        ? { ...item, status: "in_magazzino", completed: true, arrivalDate: item.arrivalDate || todayIso() }
        : item
    )));
  };

  const removeManualItem = (id: string) => {
    if (readOnly) return;
    setManualItems((current) => current.filter((item) => item.id !== id));
  };

  const removePurchaseRow = (row: PurchaseRow) => {
    if (readOnly) return;
    if (row.source === "manual") {
      removeManualItem(row.id);
      return;
    }
    setDismissedRowIds((current) => {
      const next = new Set(current);
      next.add(row.id);
      return next;
    });
  };

  const formQuantity = Math.max(1, Number(form.quantity || 1));
  const formUnitCost = Math.max(0, Number(form.unitCost || 0));
  const formVatRate = Math.max(0, Number(form.vatRate || 0));
  const formSubtotal = formQuantity * formUnitCost;
  const formVatAmount = formSubtotal * (formVatRate / 100);
  const formTotal = formSubtotal + formVatAmount;
  const paymentTermLabel = PAYMENT_TERMS.find((term) => term.value === form.paymentTerm)?.label ?? "Da definire";
  const depositPercent = form.paymentTerm === "30_70" ? 0.3 : 0.5;
  const balancePercent = 1 - depositPercent;
  const depositAmount = arrotondaCentesimi(arrotondaCentesimi(formTotal) * depositPercent);
  const balanceAmount = arrotondaCentesimi(arrotondaCentesimi(formTotal) - depositAmount);

  const getUnitCostFromTotal = (total: number, quantity = formQuantity, vatRate = formVatRate) => {
    const vatFactor = 1 + Math.max(0, Number(vatRate || 0)) / 100;
    return Math.max(0, total / Math.max(1, quantity) / vatFactor);
  };

  const updateQuantity = (quantity: number) => {
    const nextQuantity = Math.max(1, Number(quantity || 1));
    const currentTotal = formTotal;
    setForm((current) => ({
      ...current,
      quantity: nextQuantity,
      unitCost: costInputMode === "total" && currentTotal > 0
        ? getUnitCostFromTotal(currentTotal, nextQuantity, current.vatRate)
        : current.unitCost,
    }));
  };

  const updateUnitCost = (unitCost: number) => {
    setCostInputMode("unit");
    setForm((current) => ({ ...current, unitCost: Math.max(0, Number(unitCost || 0)) }));
  };

  const updateTotalCost = (total: number) => {
    setCostInputMode("total");
    setForm((current) => ({
      ...current,
      unitCost: getUnitCostFromTotal(Number(total || 0), Math.max(1, Number(current.quantity || 1)), current.vatRate),
    }));
  };

  const updateVatRate = (vatRate: number) => {
    const nextVatRate = VAT_RATE_OPTIONS.includes(vatRate) ? vatRate : 22;
    const currentTotal = formTotal;
    setForm((current) => ({
      ...current,
      vatRate: nextVatRate,
      unitCost: costInputMode === "total" && currentTotal > 0
        ? getUnitCostFromTotal(currentTotal, Math.max(1, Number(current.quantity || 1)), nextVatRate)
        : current.unitCost,
    }));
  };

  return (
    <div className="space-y-3">
      {manualError && <p role="alert">{t("Dati non disponibili")} <Button variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button></p>}
      {dismissedRowIds.size > 0 && <Button variant="outline" size="sm" onClick={() => setDismissedRowIds(new Set())}>{t("Mostra tutti gli articoli")}</Button>}
      {protocol.isError || candidates.isError ? (
        <div role="alert" className="rounded-lg border border-amber-300 p-3 text-sm">
          {t("Impossibile verificare il fabbisogno.")} <Button size="sm" variant="outline"
            onClick={() => { if (protocol.isError) void protocol.refetch(); else void candidates.refetch(); }}>{t("Riprova")}</Button>
        </div>
      ) : !candidates.isSuccess && <p role="status">{t("Verifica giacenze e ordini aperti…")}</p>}
      <ComandiPagina azioni={comandi} nuovo={!readOnly && { etichetta: t("Aggiungi acquisto"), breve: t("Aggiungi"), onClick: openAddDialog }} />
      {telefono ? (
        <KpiMobili voci={[
          { label: t("Da acquistare"), valore: totals.total, tono: "text-[color:var(--blu)]" },
          { label: t("Urgenti"), valore: totals.urgent, tono: totals.urgent > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]" },
          ...(mostraCosti ? [
            { label: t("Importo da acquistare"), valore: manualError || manualLoading || !candidates.isSuccess || protocol.isError ? "—" : formatCurrency(totals.estimated), tono: "text-[color:var(--blu)]" },
            { label: `${t("Da pagare")} · ${t("Manuale")}`, valore: manualError || manualLoading ? "—" : formatCurrency(totals.toPay), tono: "text-[color:var(--blu)]" },
          ] : []),
        ]} />
      ) : <OperationalSummary compatto fascia label={t("Lista acquisti operativa")} title={t("Riepilogo")} icon={ShoppingCart}
        note={readOnly
          ? t("Vista consulente: acquisti, fabbisogni e scorte sono consultabili senza azioni operative.")
          : t("Aggiungi prodotti manuali o usa i suggerimenti da inventario e storico acquisti. Quando una voce scritta a mano è ordinata, entra nei Costi e nel previsionale con acconto e saldo.")}>
        <OperationalSummaryMetric label={t("Da acquistare")} value={totals.total} hint={t("righe operative")} />
        <OperationalSummaryMetric label={t("Urgenti")} value={totals.urgent} hint={t("lavori vicini o scorta zero")} tone="orange" />
        {mostraCosti && <>
          <OperationalSummaryMetric label={t("Importo da acquistare")} value={manualError || manualLoading || !candidates.isSuccess || protocol.isError ? "—" : formatCurrency(totals.estimated)} hint={t("Importo stimato")} />
          <OperationalSummaryMetric label={`${t("Da pagare")} · ${t("Manuale")}`} value={manualError || manualLoading ? "—" : formatCurrency(totals.toPay)} hint={t("{ordered} ordinati/in arrivo · {arrived} arrivati", { ordered: String(totals.ordered ?? ""), arrived: String(totals.arrived ?? "") })} />
        </>}
      </OperationalSummary>}

      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Aggiungi prodotto da acquistare")}</DialogTitle>
            <DialogDescription>
              {t("Cerca tra i materiali già presenti o inserisci un nuovo prodotto per la prossima spesa.")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            <div className="space-y-2">
              <Label htmlFor="purchase-name">{t("Prodotto")}</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    id="purchase-name"
                    value={form.name}
                    onClick={() => setShowProductSuggestions(true)}
                    onChange={(event) => {
                      setShowProductSuggestions(true);
                      setForm((current) => ({ ...current, name: event.target.value }));
                  }}
                  className="pl-9"
                  placeholder={t("Cerca o scrivi un prodotto...")}
                />
              </div>

              {!showProductSuggestions ? (
                <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  {form.name.trim()
                    ? t("Prodotto selezionato. Clicca nel campo per cambiare articolo o cercarne un altro.")
                    : t("Clicca nel campo per aprire l'elenco prodotti, poi cerca o scrivi un nuovo articolo.")}
                </div>
              ) : matchingSuggestions.length > 0 ? (
                <div className="max-h-64 overflow-y-auto rounded-md border bg-muted/20 p-1">
                  {matchingSuggestions.map((suggestion) => (
                    <button
                      key={suggestion.id}
                      type="button"
                      onClick={() => selectSuggestion(suggestion)}
                      className="flex w-full items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-sm hover:bg-background"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{suggestion.name}{suggestion.code ? " · " + suggestion.code : ""}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {suggestion.warehouseId && warehouseNameById.has(suggestion.warehouseId) && warehouseNameById.get(suggestion.warehouseId) + " · "}
                          {suggestion.supplierId ? supplierNameById.get(suggestion.supplierId) ?? t("Fornitore salvato") : t("Fornitore da decidere")}
                          {suggestion.source === "stock" && suggestion.quantity !== null ? " · " + t("giacenza {quantity}", { quantity: String(suggestion.quantity ?? "") }) : ""}
                        </span>
                      </span>
                      <Badge variant="outline">{suggestion.source === "stock" ? t("Inventario") : t("Storico")}</Badge>
                    </button>
                  ))}
                </div>
              ) : form.name.trim() ? (
                <div className="rounded-md border border-dashed p-3 text-sm">
                  <p className="font-medium">{t("Nuovo prodotto")}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("Nessun articolo trovato. Verrà creata una nuova riga acquisto con questo nome.")}
                  </p>
                </div>
              ) : (
                <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  {t("Inizia a scrivere oppure scorri l'elenco dei prodotti già usati.")}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-[110px_150px_150px_120px]">
              <div className="space-y-2">
                <Label htmlFor="purchase-qty">{t("Quantità")}</Label>
                <Input
                  id="purchase-qty"
                  type="number"
                  min={1}
                  value={form.quantity}
                  onChange={(event) => updateQuantity(Number(event.target.value))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-unit-cost">{t("Costo unitario")}</Label>
                <Input
                  id="purchase-unit-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  value={Number(form.unitCost.toFixed(2))}
                  onChange={(event) => updateUnitCost(Number(event.target.value))}
                  placeholder="0,00"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-total-cost">{t("Costo totale")}</Label>
                <Input
                  id="purchase-total-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  value={Number(formTotal.toFixed(2))}
                  onChange={(event) => updateTotalCost(Number(event.target.value))}
                  placeholder="0,00"
                />
              </div>
              <div className="space-y-2">
                <Label>{t("IVA %")}</Label>
                <Select
                  value={String(form.vatRate)}
                  onValueChange={(value) => updateVatRate(Number(value))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VAT_RATE_OPTIONS.map((rate) => (
                      <SelectItem key={rate} value={String(rate)}>
                        {rate}%
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-[1fr_1fr_160px]">
              <div className="space-y-2">
                <Label>{t("Fornitore acquisto")}</Label>
                <Select
                  value={form.supplierId ?? "__none__"}
                  onValueChange={(value) => updateSupplier(value === "__none__" ? null : value)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Fornitore")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("Da decidere")}</SelectItem>
                    {suppliers.map((supplier) => (
                        <SelectItem key={supplier.id} value={supplier.id}>
                          {supplier.name}
                          {supplier.payment_method
                            ? ` · ${PAYMENT_METHODS.find((method) => method.value === supplier.payment_method)?.label ?? supplier.payment_method}`
                            : ""}
                        </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("Magazzino di arrivo")}</Label>
                {renderWarehouseArrivalSelect(form.warehouseId, (warehouseId) => setForm((current) => ({ ...current, warehouseId })))}
              </div>
              <div className="space-y-2">
                <Label>{t("Priorità")}</Label>
                <Select
                  value={form.priority}
                  onValueChange={(value) => setForm((current) => ({ ...current, priority: value as ManualPurchaseItem["priority"] }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="alta">{t("Alta")}</SelectItem>
                    <SelectItem value="media">{t("Media")}</SelectItem>
                    <SelectItem value="bassa">{t("Bassa")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>{t("Stato acquisto")}</Label>
                <Select
                  value={form.status}
                  onValueChange={(value) => setForm((current) => ({
                    ...current,
                    status: value as PurchaseStatus,
                    orderDate: value === "da_ordinare" ? "" : current.orderDate || todayIso(),
                    arrivalDate: value === "in_magazzino" ? current.arrivalDate || todayIso() : current.arrivalDate,
                  }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PURCHASE_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {t(STATUS_CONFIG[status].label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-order-date">{t("Data ordine")}</Label>
                <Input
                  id="purchase-order-date"
                  type="date"
                  value={form.orderDate}
                  disabled={form.status === "da_ordinare"}
                  onChange={(event) => setForm((current) => ({ ...current, orderDate: event.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-arrival-date">{t("Arrivo previsto/reale")}</Label>
                <Input
                  id="purchase-arrival-date"
                  type="date"
                  value={form.arrivalDate}
                  onChange={(event) => setForm((current) => ({ ...current, arrivalDate: event.target.value }))}
                />
              </div>
            </div>

            <div className="rounded-lg border bg-muted/20 p-3">
              <div className="grid gap-3 lg:grid-cols-[1fr_1fr_150px]">
                <div className="space-y-2">
                  <Label>{t("Modalità di pagamento")}</Label>
                  <Select
                    value={form.paymentMethod ?? "__none__"}
                    onValueChange={(value) => setForm((current) => ({ ...current, paymentMethod: value === "__none__" ? null : value }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("Da definire")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t("Da definire")}</SelectItem>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method.value} value={method.value}>
                          {t(method.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>{t("Condizioni pagamento")}</Label>
                  <Select
                    value={form.paymentTerm ?? "consegna"}
                    onValueChange={(value) => setForm((current) => ({
                      ...current,
                      paymentTerm: value,
                      paid: value === "acconto_saldo" || value === "30_70" ? false : current.paid,
                      paidDate: value === "acconto_saldo" || value === "30_70" ? "" : current.paidDate,
                    }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_TERMS.map((term) => (
                        <SelectItem key={term.value} value={term.value}>
                          {t(term.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="rounded-md border bg-background p-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("Totale")}</p>
                  <p className="mt-1 text-lg font-bold">{formatCurrency(formTotal)}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {t("{imponibile} + IVA {iva}", { imponibile: formatCurrency(formSubtotal), iva: formatCurrency(formVatAmount) })}
                  </p>
                </div>
              </div>

              {form.paymentTerm === "acconto_saldo" || form.paymentTerm === "30_70" ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-md border bg-background p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">{t("Acconto ({valore}%)", { valore: Math.round(depositPercent * 100) })}</p>
                        <p className="text-xs text-muted-foreground">{formatCurrency(depositAmount)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t("Pagato")}</span>
                        <Switch
                          checked={form.depositPaid}
                          onCheckedChange={(checked) => setForm((current) => ({ ...current, depositPaid: checked }))}
                        />
                      </div>
                    </div>
                    <Label htmlFor="purchase-deposit-date" className="mt-3 block text-xs">{t("Data prevista acconto")}</Label>
                    <Input
                      id="purchase-deposit-date"
                      type="date"
                      value={form.depositExpectedDate}
                      onChange={(event) => setForm((current) => ({ ...current, depositExpectedDate: event.target.value }))}
                      className="mt-1"
                    />
                  </div>

                  <div className="rounded-md border bg-background p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">{t("Saldo ({valore}%)", { valore: Math.round(balancePercent * 100) })}</p>
                        <p className="text-xs text-muted-foreground">{formatCurrency(balanceAmount)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t("Pagato")}</span>
                        <Switch
                          checked={form.balancePaid}
                          onCheckedChange={(checked) => setForm((current) => ({ ...current, balancePaid: checked }))}
                        />
                      </div>
                    </div>
                    <Label htmlFor="purchase-balance-date" className="mt-3 block text-xs">{t("Data prevista saldo")}</Label>
                    <Input
                      id="purchase-balance-date"
                      type="date"
                      value={form.balanceExpectedDate}
                      onChange={(event) => setForm((current) => ({ ...current, balanceExpectedDate: event.target.value }))}
                      className="mt-1"
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_160px_1fr] sm:items-end">
                  <div className="space-y-2">
                    <Label htmlFor="purchase-payment-date">{t("Data prevista pagamento")}</Label>
                    <Input
                      id="purchase-payment-date"
                      type="date"
                      value={form.expectedPaymentDate}
                      onChange={(event) => setForm((current) => ({ ...current, expectedPaymentDate: event.target.value }))}
                    />
                  </div>
                  <div className="flex h-10 items-center justify-between gap-3 rounded-md border bg-background px-3">
                    <span className="text-sm">{t("Pagato")}</span>
                    <Switch
                      checked={form.paid}
                      onCheckedChange={(checked) => setForm((current) => ({ ...current, paid: checked, paidDate: checked ? current.paidDate : "" }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="purchase-paid-date">{t("Data pagamento")}</Label>
                    <Input
                      id="purchase-paid-date"
                      type="date"
                      value={form.paidDate}
                      disabled={!form.paid}
                      onChange={(event) => setForm((current) => ({ ...current, paidDate: event.target.value }))}
                    />
                  </div>
                </div>
              )}

              <p className="mt-3 text-xs text-muted-foreground">{t("Piano: {paymentTermLabel}. Il costo totale alimenta il budget stimato della lista acquisti.", { paymentTermLabel: t(paymentTermLabel) })}</p>
            </div>

            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
              <div className="space-y-2">
                <Label htmlFor="purchase-date">{t("Serve entro")}</Label>
                <Input
                  id="purchase-date"
                  type="date"
                  min={todayIso()}
                  value={form.dueDate}
                  onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-notes">{t("Note acquisto")}</Label>
                <Textarea
                  id="purchase-notes"
                  rows={3}
                  value={form.notes}
                  onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                  placeholder={t("Misure, marca preferita, cantiere, urgenze...")}
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAddDialogOpen(false)}>
              {t("Annulla")}
            </Button>
            <Button type="button" onClick={addManualItem} disabled={!form.name.trim()} className="gap-2">
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
              {t("Aggiungi alla lista")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingItem} onOpenChange={(open) => !open && setEditingItemId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {editingItem && (
            <>
              <DialogHeader>
                <DialogTitle>{t("Gestisci acquisto")}</DialogTitle>
                <DialogDescription>
                  {t("Aggiorna stato, pagamento e magazzino di arrivo senza perdere la storia della riga.")}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-sm font-semibold">{editingItem.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("Quantità {n}", { n: editingItem.quantity })} · {editingItem.unitCost > 0 ? formatCurrency(editingItem.quantity * editingItem.unitCost * (1 + editingItem.vatRate / 100)) : t("costo non inserito")}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("Stato acquisto")}</Label>
                    <Select
                      value={editingItem.status}
                      onValueChange={(value) => updateManualItem(editingItem.id, {
                        status: value as PurchaseStatus,
                        orderDate: value === "da_ordinare" ? "" : editingItem.orderDate || todayIso(),
                        arrivalDate: value === "in_magazzino" ? editingItem.arrivalDate || todayIso() : editingItem.arrivalDate,
                        completed: value === "in_magazzino" ? true : editingItem.completed,
                      })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PURCHASE_STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            {t(STATUS_CONFIG[status].label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label>{t("Magazzino di arrivo")}</Label>
                    {renderWarehouseArrivalSelect(editingItem.warehouseId, (warehouseId) => updateManualItem(editingItem.id, { warehouseId }))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("Data ordine")}</Label>
                    <Input
                      type="date"
                      value={editingItem.orderDate}
                      disabled={editingItem.status === "da_ordinare"}
                      onChange={(event) => updateManualItem(editingItem.id, { orderDate: event.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("Arrivo previsto/reale")}</Label>
                    <Input
                      type="date"
                      value={editingItem.arrivalDate}
                      onChange={(event) => updateManualItem(editingItem.id, { arrivalDate: event.target.value })}
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("Fornitore")}</Label>
                    <Select
                      value={editingItem.supplierId ?? "__none__"}
                      onValueChange={(value) => {
                        const supplierId = value === "__none__" ? null : value;
                        const supplierPaymentMethod = supplierId ? supplierById.get(supplierId)?.payment_method : null;
                        updateManualItem(editingItem.id, {
                          supplierId,
                          paymentMethod: supplierPaymentMethod || editingItem.paymentMethod,
                          paymentTerm: supplierPaymentMethod ? getDefaultPaymentTerm(supplierPaymentMethod) : editingItem.paymentTerm,
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{t("Da decidere")}</SelectItem>
                        {suppliers.map((supplier) => (
                          <SelectItem key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("Modalità pagamento")}</Label>
                    <Select
                      value={editingItem.paymentMethod ?? "__none__"}
                      onValueChange={(value) => updateManualItem(editingItem.id, { paymentMethod: value === "__none__" ? null : value })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{t("Da definire")}</SelectItem>
                        {PAYMENT_METHODS.map((method) => (
                          <SelectItem key={method.value} value={method.value}>
                            {t(method.label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/20 p-3">
                  <div className="space-y-2">
                    <Label>{t("Condizioni pagamento")}</Label>
                    <Select
                      value={editingItem.paymentTerm ?? "consegna"}
                      onValueChange={(value) => updateManualItem(editingItem.id, {
                        paymentTerm: value,
                        paid: value === "acconto_saldo" || value === "30_70" ? false : editingItem.paid,
                        paidDate: value === "acconto_saldo" || value === "30_70" ? "" : editingItem.paidDate,
                      })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAYMENT_TERMS.map((term) => (
                          <SelectItem key={term.value} value={term.value}>
                            {t(term.label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {editingItem.paymentTerm === "acconto_saldo" || editingItem.paymentTerm === "30_70" ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-md border bg-background p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold">{t("Acconto")}</p>
                            <p className="text-xs text-muted-foreground">{t("pagamento iniziale")}</p>
                          </div>
                          <Switch
                            checked={editingItem.depositPaid}
                            onCheckedChange={(checked) => updateManualItem(editingItem.id, { depositPaid: checked })}
                          />
                        </div>
                        <Input
                          type="date"
                          value={editingItem.depositExpectedDate}
                          onChange={(event) => updateManualItem(editingItem.id, { depositExpectedDate: event.target.value })}
                          className="mt-3"
                        />
                      </div>
                      <div className="rounded-md border bg-background p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold">{t("Saldo")}</p>
                            <p className="text-xs text-muted-foreground">{t("pagamento finale")}</p>
                          </div>
                          <Switch
                            checked={editingItem.balancePaid}
                            onCheckedChange={(checked) => updateManualItem(editingItem.id, { balancePaid: checked })}
                          />
                        </div>
                        <Input
                          type="date"
                          value={editingItem.balanceExpectedDate}
                          onChange={(event) => updateManualItem(editingItem.id, { balanceExpectedDate: event.target.value })}
                          className="mt-3"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_140px_1fr] sm:items-end">
                      <div className="space-y-2">
                        <Label>{t("Pagamento previsto")}</Label>
                        <Input
                          type="date"
                          value={editingItem.expectedPaymentDate}
                          onChange={(event) => updateManualItem(editingItem.id, { expectedPaymentDate: event.target.value })}
                        />
                      </div>
                      <div className="flex h-10 items-center justify-between gap-3 rounded-md border bg-background px-3">
                        <span className="text-sm">{t("Pagato")}</span>
                        <Switch
                          checked={editingItem.paid}
                          onCheckedChange={(checked) => updateManualItem(editingItem.id, { paid: checked, paidDate: checked ? editingItem.paidDate || todayIso() : "" })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>{t("Data pagamento")}</Label>
                        <Input
                          type="date"
                          value={editingItem.paidDate}
                          disabled={!editingItem.paid}
                          onChange={(event) => updateManualItem(editingItem.id, { paidDate: event.target.value })}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {editingItem.status === "in_magazzino" && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                    {t("Merce arrivata: registra il DDT/carico per farla entrare nell'inventario reale.")}
                  </div>
                )}
              </div>

              <DialogFooter>
                {editingItem.status === "in_magazzino" && (
                  <Button type="button" className="gap-2" onClick={onRegisterArrival}>
                    <Truck className="h-4 w-4" aria-hidden="true" />
                    {t("Registra DDT/carico")}
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => setEditingItemId(null)}>
                  {t("Chiudi")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <BarraElenco label={t("Lista acquisti operativa")} destra={sottoViste} classeFiltri="max-sm:flex-wrap">
        <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-8 pl-8 sm:text-xs max-sm:h-9"
            placeholder={t("Cerca prodotto, fornitore o commessa...")}
          />
        </div>
        <Select value={sourceFilter} onValueChange={(value) => setSourceFilter(value as typeof sourceFilter)}>
          <SelectTrigger className="h-8 w-[145px] shrink-0 text-xs max-sm:h-9 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tutte le fonti")}</SelectItem>
            <SelectItem value="manual">{t("Manuali")}</SelectItem>
            <SelectItem value="stock">{t("Scorte")}</SelectItem>
            <SelectItem value="commessa">{t("Commesse")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
          <SelectTrigger className="h-8 w-[145px] shrink-0 text-xs max-sm:h-9 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
            {PURCHASE_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {t(STATUS_CONFIG[status].label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={paymentFilter} onValueChange={(value) => setPaymentFilter(value as typeof paymentFilter)}>
          <SelectTrigger className="h-8 w-[145px] shrink-0 text-xs max-sm:h-9 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tutti i pagamenti")}</SelectItem>
            <SelectItem value="unpaid">{t("Da pagare")}</SelectItem>
            <SelectItem value="partial">{t("Acconto/saldo parz.")}</SelectItem>
            <SelectItem value="paid">{t("Pagati")}</SelectItem>
            <SelectItem value="unknown">{t("Da definire")}</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      {!readOnly && selectedRowIds.size > 0 && (
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-blue-950">
                {selectedRowIds.size === 1 ? t("{n} riga selezionata", { n: 1 }) : t("{n} righe selezionate", { n: selectedRowIds.size })}
              </p>
              <p className="text-xs text-blue-800">
                {t("Applica un'azione comune agli acquisti selezionati.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => updateSelectedRowsStatus("ordinato")}>
                {t("Segna ordinato")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => updateSelectedRowsStatus("in_arrivo")}>
                {t("In arrivo")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => updateSelectedRowsStatus("in_magazzino")}>
                {t("Arrivato")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setSelectedRowIds(new Set())}>
                {t("Annulla selezione")}
              </Button>
              <Button type="button" size="sm" variant="destructive" disabled={selectedRows.some(r => r.source !== "manual")} onClick={removeSelectedRows}>
                {t("Elimina")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {filteredRows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <ClipboardList className="h-12 w-12 text-muted-foreground/40" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">{t("Nessun prodotto da acquistare")}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Aggiungi una riga manuale o controlla le soglie minime dell'inventario.")}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-background">
          <div
            className={cn(
              "hidden border-b bg-muted/50 py-2 pl-5 pr-4 text-xs font-medium text-muted-foreground xl:grid xl:items-center xl:gap-3",
              readOnly ? COLONNE.solaLettura : COLONNE.conAzioni,
            )}
          >
            {!readOnly && (
              <Checkbox
                checked={allFilteredSelected ? true : hasPartialSelection ? "indeterminate" : false}
                onCheckedChange={toggleAllFiltered}
                aria-label={t("Seleziona tutti gli acquisti visibili")}
              />
            )}
            <span>{t("Articolo")}</span>
            <span>{t("Stato")}</span>
            <span className="text-right">{t("Q.tà")}</span>
            <span className="text-right">{t("Importo")}</span>
            <span>{t("Pagamento")}</span>
            <span>{t("Fornitore / arrivo")}</span>
            <span>{t("Entro")}</span>
            {!readOnly && <span className="text-right">{t("Azioni")}</span>}
          </div>
          {filteredRows.map((row) => {
            const daysUntil = getDaysUntil(row.dueDate);
            const isOverdue = daysUntil !== null && daysUntil < 0;
            const canEditRow = !readOnly && row.source === "manual";
            const selected = selectedRowIds.has(row.id);
            return (
              <Card key={row.id} className="rounded-none border-0 border-b shadow-none last:border-b-0">
                <CardContent className="p-0">
                  <div
                    role={canEditRow ? "button" : undefined}
                    tabIndex={canEditRow ? 0 : undefined}
                    onClick={() => canEditRow && setEditingItemId(row.id)}
                    onKeyDown={(event) => {
                      if (!canEditRow) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setEditingItemId(row.id);
                      }
                    }}
                    className={cn(
                      "relative grid gap-x-3 gap-y-3 border-l-4 border-l-slate-200 p-4 transition-colors hover:border-l-blue-500 hover:bg-slate-50/50 xl:items-center",
                      readOnly ? cn("grid-cols-2", COLONNE.solaLettura) : cn("grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)]", COLONNE.conAzioni),
                      canEditRow && "cursor-pointer",
                      selected && "border-l-blue-600 bg-blue-50/60 hover:bg-blue-50",
                    )}
                  >
                    {!readOnly && (
                      <div className="flex items-start pt-0.5 xl:items-center xl:pt-0" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          disabled={row.source === "stock"}
                          checked={selected}
                          onCheckedChange={() => toggleRowSelection(row.id)}
                          aria-label={t("Seleziona {name}", { name: String(row.name ?? "") })}
                        />
                      </div>
                    )}
                    <div className={cn("col-span-2 min-w-0 xl:col-auto", !readOnly && "max-xl:pr-10")}>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="min-w-0 truncate text-sm font-semibold" title={row.name}>
                          {row.name}
                        </p>
                        <Badge variant="outline" className={cn("px-1.5 py-0 text-[11px] font-medium", PRIORITY_STYLES[row.priority])} title={t("Priorità")}>
                          {t(PRIORITY_LABELS[row.priority])}
                        </Badge>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={row.source === "manual" ? row.notes || undefined : undefined}>
                        <span title={t(row.meta)}>{t(SOURCE_LABELS[row.source])}</span>
                        {row.source === "commessa" && row.orderId
                          ? <> · <Link to={linkMateriali({ order_id: row.orderId, phase_id: null })} className="underline-offset-2 hover:underline">
                              {[row.orderCode ?? t("senza codice"), row.customerName].filter(Boolean).join(" · ")}
                            </Link></>
                          : row.notes ? <> · {row.notes}</> : null}
                      </p>
                    </div>

                    <div className={cn("min-w-0", !readOnly && "col-start-2", "xl:col-auto")}>
                      <p className="mb-1 text-xs font-medium text-muted-foreground xl:hidden">{t("Stato")}</p>
                      {readOnly || row.source === "stock" ? (
                        <Badge variant="outline" className={cn("text-[11px] leading-none", STATUS_BADGE_STYLES[row.status])}>
                          {t(STATUS_CONFIG[row.status].label)}
                        </Badge>
                      ) : (
                        <div onClick={(event) => event.stopPropagation()}>
                          <Select
                            value={row.status}
                            onValueChange={(value) => updateRowStatus(row, value as PurchaseStatus)}
                          >
                            <SelectTrigger className={cn("h-8 w-full min-w-0 px-2 text-xs leading-none", STATUS_BADGE_STYLES[row.status])}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {PURCHASE_STATUSES.map((status) => (
                                <SelectItem key={status} value={status}>
                                  {t(STATUS_CONFIG[status].label)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>

                    <div className="xl:text-right">
                      <p className="mb-1 text-xs font-medium text-muted-foreground xl:hidden">{t("Quantità")}</p>
                      <p className="text-sm font-semibold tabular-nums">
                        {formattaQuantitaMovimento(row.quantity)}{row.unit ? <span className="text-xs font-normal text-muted-foreground"> {row.unit}</span> : null}
                      </p>
                      {row.prevista != null && <p className="text-[11px] tabular-nums text-muted-foreground">
                        {t("su {quantita} {unita}", { quantita: formattaQuantitaMovimento(row.prevista), unita: row.unit ?? "" }).trim()}
                      </p>}
                      {row.mancante != null && <p className="text-[11px] font-medium tabular-nums text-amber-700 dark:text-amber-400">
                        {t("Da ordinare {quantita} {unita}", { quantita: formattaQuantitaMovimento(row.mancante), unita: row.unit ?? "" }).trim()}
                      </p>}
                    </div>

                    <div className={cn(!readOnly && "col-start-2", "xl:col-auto xl:text-right")}>
                      <p className="mb-1 text-xs font-medium text-muted-foreground xl:hidden">{t("Importo")}</p>
                      <p className="text-sm font-semibold tabular-nums">
                        {!mostraCosti ? "—" : row.estimatedCost !== null ? formatCurrency(row.estimatedCost) : t("Da stimare")}
                      </p>
                      {mostraCosti && row.source === "manual" && <p className="text-[11px] text-muted-foreground">{t("IVA incl.")}</p>}
                    </div>

                    <div className="min-w-0">
                      <p className="mb-1 text-xs font-medium text-muted-foreground xl:hidden">{t("Pagamento")}</p>
                      {row.paymentState === "unknown" ? (
                        <p className="text-xs text-muted-foreground first-letter:uppercase">{t(row.paymentDetail || row.paymentLabel)}</p>
                      ) : (
                        <>
                          <Badge variant="outline" className={cn("px-1.5 py-0 text-[11px] font-medium", PAYMENT_BADGE_STYLES[row.paymentState])}>
                            <span className="inline-block first-letter:uppercase">{t(row.paymentLabel)}</span>
                          </Badge>
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{t(row.paymentDetail)}</p>
                        </>
                      )}
                    </div>

                    <div className={cn("min-w-0", !readOnly && "col-start-2", "xl:col-auto")}>
                      <p className="mb-1 text-xs font-medium text-muted-foreground xl:hidden">{t("Fornitore / arrivo")}</p>
                      <p className="line-clamp-2 break-words text-sm font-medium" title={row.supplierId ? supplierNameById.get(row.supplierId) : undefined}>
                        {row.supplierId ? supplierNameById.get(row.supplierId) ?? t("Fornitore") : t("Fornitore da decidere")}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {row.warehouseId ? warehouseNameById.get(row.warehouseId) ?? t("Magazzino") : t("Magazzino da decidere")}
                      </p>
                    </div>

                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground xl:hidden">{t("Entro")}</p>
                      <p className={cn("whitespace-nowrap text-sm", isOverdue && "font-medium text-red-600")}>
                        {row.dueDate ? giorno(row.dueDate) : t("Non definito")}
                      </p>
                      {daysUntil !== null && (
                        <p className={cn("text-xs text-muted-foreground", isOverdue && "text-red-600")}>
                          {isOverdue ? t("scaduto") : t("{daysUntil} giorni", { daysUntil: String(daysUntil ?? "") })}
                        </p>
                      )}
                    </div>

                    {!readOnly && (
                      <div className="flex justify-end max-xl:absolute max-xl:right-3 max-xl:top-3" onClick={(event) => event.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={t("Azioni per {name}", { name: String(row.name ?? "") })}
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuLabel>{t("Azioni acquisto")}</DropdownMenuLabel>
                          {row.source === "manual" ? (
                            <>
                              <DropdownMenuItem onClick={() => setEditingItemId(row.id)}>
                                <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                                {t("Modifica acquisto")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => completeManualItem(row.id)}>
                                <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                                {t("Segna arrivato")}
                              </DropdownMenuItem>
                            </>
                          ) : (
                            row.orderId ? <DropdownMenuItem asChild>
                              <Link to={linkMateriali({ order_id: row.orderId, phase_id: null })}>{t("Apri commessa")}</Link>
                            </DropdownMenuItem> : <DropdownMenuItem disabled={!onReorder} onClick={onReorder}>{t("Riordina sotto scorta")}</DropdownMenuItem>
                          )}
                          {row.status === "in_magazzino" && (
                            <DropdownMenuItem onClick={onRegisterArrival}>
                              <Truck className="mr-2 h-4 w-4" aria-hidden="true" />
                              {t("Registra DDT/carico")}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-red-600 focus:text-red-600"
                            onClick={() => removePurchaseRow(row)}
                          >
                            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                            {row.source === "manual" ? t("Elimina") : t("Nascondi")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
