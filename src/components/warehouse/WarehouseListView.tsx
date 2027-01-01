import { useAuth } from "@/contexts/AuthContext";
import { usePreparationBalances } from "@/hooks/warehouse/usePreparationBalances";
import { fabbisognoMateriale } from "@/lib/magazzino/riepiloghiMagazzino";
import { useState, useRef, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Calendar,
  ChevronDown,
  ExternalLink,
  ShoppingCart,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { isItemUrgent, isItemCritical, getDaysUntilPosa, getUrgencyLabel, MERCE_PRONTA } from "@/types/warehouse";
import type { OrderItemStatus, WarehouseItem, OrderWithItems } from "@/types/warehouse";
import WarehouseItemDetailDialog from "./WarehouseItemDetailDialog";
import WarehouseItemRow from "./WarehouseItemRow";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface WarehouseListViewProps {
  orderGroups: OrderWithItems[];
  onStatusChange: (itemId: string, status: OrderItemStatus) => void;
  onMarkAllInstalled: (items: WarehouseItem[]) => void;
  onBatchStatusChange: (itemIds: string[], status: OrderItemStatus) => void;
  getSupplierName: (supplierId: string | null) => string | null;
  isUpdating: boolean;
  stockItems?: { id: string; name: string; quantity: number }[];
  onUpdateNotes?: (itemId: string, notes: string | null) => void;
  groupBy?: string;
  // M9 — dropdown sezione mobile
  sections?: { id: string; name: string }[];
  onSectionChange?: (itemId: string, sectionId: string | null) => void;
  readOnly?: boolean;
}

function getStatusIndicators(items: WarehouseItem[]) {
  return {
    ready: items.filter(i => i.status !== "installato" && MERCE_PRONTA.includes(i.status)).length,
    onSite: items.filter(i => i.status === "in_cantiere").length,
    ordered: items.filter(i => i.status === "ordinato" || i.status === "in_arrivo").length,
    toOrder: items.filter(i => i.status === "da_ordinare").length,
    installed: items.filter(i => i.status === "installato").length,
  };
}

function WarehouseListView({
  orderGroups,
  onStatusChange,
  onMarkAllInstalled,
  onBatchStatusChange,
  getSupplierName,
  isUpdating,
  stockItems = [],
  onUpdateNotes,
  groupBy,
  sections = [],
  onSectionChange,
  readOnly = false,
}: WarehouseListViewProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const balances = usePreparationBalances(effectiveCompany?.id, orderGroups.map(g => g.orderId));
  // null indica la prima apertura. Un insieme vuoto è una scelta esplicita di chiusura.
  const [sceltaAperture, setExpandedOrders] = useState<Set<string> | null>(null);
  const expandedOrders = useMemo(() => sceltaAperture ?? new Set(
    groupBy === "supplier" ? [] : orderGroups.slice(0, 6).map(group => group.orderId)
  ), [sceltaAperture, groupBy, orderGroups]);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();

  // Always resolve the FRESH item from orderGroups so that after a workflow
  // mutation (e.g. goods receipt) the dialog re-renders with the updated
  // fulfillment_status without needing to be closed and reopened.
  const selectedItem = useMemo<WarehouseItem | null>(() => {
    if (!selectedItemId) return null;
    for (const group of orderGroups) {
      const found = group.items.find((i) => i.id === selectedItemId);
      if (found) return found;
    }
    return null;
  }, [selectedItemId, orderGroups]);

  const isSupplierGroup = groupBy === "supplier";

  const formatDate = (dateStr: string) => format(new Date(dateStr), "dd MMM", { locale: dateFnsCampo() });

  const toggleOrder = useCallback((orderId: string) => {
    setExpandedOrders(prev => {
      const next = new Set(prev ?? expandedOrders);
      if (next.has(orderId)) next.delete(orderId); else next.add(orderId);
      return next;
    });
  }, [expandedOrders]);

  const toggleItemSelection = useCallback((itemId: string) => {
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
      return next;
    });
  }, []);

  const handleBatchAction = useCallback((status: OrderItemStatus) => {
    if (selectedItems.size === 0) return;
    onBatchStatusChange(Array.from(selectedItems), status);
    setSelectedItems(new Set());
  }, [selectedItems, onBatchStatusChange]);

  const handleSelectItem = useCallback((item: WarehouseItem) => {
    setSelectedItemId(item.id);
  }, []);

  // Virtualizer for the order groups list
  const virtualizer = useVirtualizer({
    count: orderGroups.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => {
      const group = orderGroups[index];
      const isExpanded = expandedOrders.has(group.orderId);
      // Header + item rows. Rows need enough room on narrow/mobile layouts
      // because status and item copy stack instead of being squeezed.
      return isExpanded ? 72 + group.items.length * 86 + 48 : 72;
    },
    overscan: 5,
  });

  if (orderGroups.length === 0) {
    return (
      <div className="text-center py-12">
        <Package className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
        <p className="text-muted-foreground">{t("Nessun articolo trovato")}</p>
        <p className="text-sm text-muted-foreground/70 mt-1">
          {t("Aggiungi articoli agli ordini per vederli qui")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {isMobile ? (
        <details className="text-sm text-muted-foreground">
          <summary className="min-h-11 cursor-pointer py-3 font-medium">
            {t("Come leggere le quantità")}
          </summary>
          <p className="pb-2">{t("Le fasi operative sono separate dalle quantità. “Da coprire” è il residuo senza prenotazione: verifica il libero nel deposito e gli ordini in arrivo prima di acquistare.")}</p>
        </details>
      ) : (
        <p className="truncate text-[11px] text-muted-foreground" title={t("Le fasi operative sono separate dalle quantità. “Da coprire” è il residuo senza prenotazione: verifica il libero nel deposito e gli ordini in arrivo prima di acquistare.")}>{t("Le fasi operative sono separate dalle quantità. “Da coprire” è il residuo senza prenotazione: verifica il libero nel deposito e gli ordini in arrivo prima di acquistare.")}</p>
      )}
      {balances.isError && <p role="alert" className="text-sm text-orange-800">{t("Quantità di commessa non verificabili.")} <Button variant="outline" size="sm" onClick={() => void balances.refetch()}>{t("Riprova quantità")}</Button></p>}
      {/* Batch actions bar */}
      {!readOnly && selectedItems.size > 0 && (
        <div className="flex items-center justify-between p-3 bg-primary/5 border rounded-lg">
          <span className="text-sm font-medium">{t("{size} selezionati", { size: String(selectedItems.size ?? "") })}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => handleBatchAction("ordinato")} disabled={isUpdating}>
              {t("Ordinato")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleBatchAction("in_magazzino")} disabled={isUpdating}>
              {t("In magazzino")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleBatchAction("installato")} disabled={isUpdating}>
              {t("Installato")}
            </Button>
          </div>
        </div>
      )}

      {/* Virtualized order groups */}
      {/* Mobile: niente riquadro con scroll suo dentro la pagina che scorre
          (due scroll uno dentro l'altro, col pollice non si sa quale si
          muove, e alla lista restavano ~250px sotto i controlli). Scorre la
          pagina; i gruppi sono chiusi di default e pesano poco. */}
      <div
        ref={parentRef}
        className="overflow-auto max-sm:overflow-visible"
        style={isMobile ? undefined : { maxHeight: "calc(100vh - 280px)" }}
      >
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const group = orderGroups[virtualRow.index];
            const indicators = getStatusIndicators(group.items);
            const totalActiveItems = Math.max(group.items.length - indicators.installed, 0);
            const readyLabel =
              indicators.toOrder > 0
                ? t("Materiali da preparare")
                : indicators.ordered > 0
                  ? t("Merce in arrivo")
                  : totalActiveItems === 0
                    ? t("Installato")
                    : indicators.onSite === totalActiveItems
                      ? t("In cantiere")
                      : indicators.ready >= totalActiveItems
                        ? t("Pronto per uscita")
                        : t("Da controllare");
            const titoloGruppo = isSupplierGroup
              ? group.orderCode
              : [group.orderCode || t("Ordine"), group.customerName].filter(Boolean).join(" · ");
            const isExpanded = expandedOrders.has(group.orderId);
            const urgent = group.items.some(isItemUrgent);
            const critical = group.items.some(isItemCritical);
            const urgentDays = group.items
              .map(getDaysUntilPosa)
              .filter((d): d is number => d !== null && d >= 0 && d <= 7);
            const daysUntil = urgentDays.length > 0 ? Math.min(...urgentDays) : null;

            return (
              <div
                key={group.orderId}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                }}
                ref={virtualizer.measureElement}
                data-index={virtualRow.index}
              >
                <div
                  className={cn(
                    "border rounded-lg transition-colors mb-2",
                    !isSupplierGroup && critical && "border-destructive",
                    !isSupplierGroup && urgent && !critical && "border-orange-500"
                  )}
                >
                  {/* Group header */}
                  <div
                    className={cn(
                      // Mobile: due righe (commessa · data/articoli e «x/y pronti»),
                      // non tre con quattro badge.
                      "flex flex-col gap-3 p-3 cursor-pointer hover:bg-muted/50 transition-colors sm:flex-row sm:items-center sm:justify-between sm:py-2 max-sm:gap-1 max-sm:py-2",
                      isExpanded && "border-b"
                    )}
                    onClick={() => toggleOrder(group.orderId)}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold max-sm:break-words sm:truncate">
                            {titoloGruppo}
                          </span>
                          {!isSupplierGroup && (
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-xs shrink-0 max-sm:hidden",
                                indicators.toOrder > 0 && "border-orange-200 bg-orange-50 text-orange-800",
                                indicators.toOrder === 0 && indicators.ordered > 0 && "border-blue-300 bg-blue-50 text-blue-700",
                                indicators.toOrder === 0 && indicators.ordered === 0 && "border-emerald-300 bg-emerald-50 text-emerald-700",
                              )}
                            >
                              {readyLabel}
                            </Badge>
                          )}
                          {!isSupplierGroup && (urgent || critical) && daysUntil !== null && (
                            <Badge
                              variant="destructive"
                              className={cn("text-xs shrink-0", !critical && "bg-orange-500 hover:bg-orange-600")}
                            >
                              {getUrgencyLabel(daysUntil)}
                            </Badge>
                          )}
                        </div>
                        {!isSupplierGroup && group.expectedDate && (
                          <span className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                            <Calendar className="h-3 w-3" />
                            {t("Lavori:")} {formatDate(group.expectedDate)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {indicators.ordered > 0 && (
                          <Badge variant="outline" className="bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 text-xs max-sm:hidden">{t("{ordered} in arrivo", { ordered: String(indicators.ordered ?? "") })}</Badge>
                        )}
                        {indicators.toOrder > 0 && (
                          <Badge variant="outline" className="bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300 text-xs max-sm:hidden">{t("{toOrder} in fase da ordinare", { toOrder: String(indicators.toOrder ?? "") })}</Badge>
                        )}
                        {totalActiveItems > 0 && (
                          <span className="text-xs tabular-nums text-muted-foreground max-sm:text-sm">
                            {t("{pronti}/{totale} pronti", { pronti: indicators.ready, totale: totalActiveItems })}
                          </span>
                        )}
                      </div>
                      {isExpanded && !readOnly && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs max-sm:hidden"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isSupplierGroup) onBatchStatusChange(group.items.filter(i => i.status === "da_ordinare").map(i => i.id), "ordinato");
                            else onMarkAllInstalled(group.items);
                          }}
                          disabled={isUpdating || (isSupplierGroup && group.items.filter(i => i.status === "da_ordinare").length === 0)}
                        >
                          {isSupplierGroup ? t("Segna tutti come Ordinati") : t("Segna tutti installati")}
                        </Button>
                      )}
                      {/* 26/11/2026: se ci sono articoli da ordinare, si va dritti al pannello «Ordina per fornitore»
                          della commessa, che li raggruppa per fornitore e crea l'ordine con un clic. */}
                      {!isSupplierGroup && !readOnly && indicators.toOrder > 0 && (
                        <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs max-sm:hidden" asChild onClick={(e) => e.stopPropagation()}>
                          <Link to={`/azienda/ordini/${group.orderId}?tab=articoli`} title={t("Ordina")}>
                            <ShoppingCart className="h-3.5 w-3.5" />
                            {t("Ordina")}
                          </Link>
                        </Button>
                      )}
                      {/* «Vai alla commessa» in testata (26/11/2026): prima aveva una riga sua sotto gli articoli. */}
                      {!isSupplierGroup && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 max-sm:hidden" asChild onClick={(e) => e.stopPropagation()}>
                          <Link to={`/azienda/ordini/${group.orderId}`} aria-label={t("Vai alla commessa")} title={t("Vai alla commessa")}>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      )}
                      <button
                        type="button"
                        className="flex size-11 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:ring-ring md:size-7"
                        aria-expanded={isExpanded}
                        aria-label={t("Articoli di {nome}", { nome: titoloGruppo || t("Fornitore") })}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleOrder(group.orderId);
                        }}
                      >
                        <ChevronDown aria-hidden="true" className={cn("size-4 text-muted-foreground transition-transform", isExpanded && "rotate-180")} />
                      </button>
                    </div>
                  </div>

                  {/* Expanded items */}
                  {isExpanded && (
                    <div className="p-2 space-y-1 bg-muted/20">
                      {group.items.map((item) => (
                        <WarehouseItemRow
                          key={item.id}
                          item={item}
                          isSelected={selectedItems.has(item.id)}
                          onToggleSelection={toggleItemSelection}
                          onStatusChange={onStatusChange}
                          onUpdateNotes={onUpdateNotes}
                          onSelectItem={handleSelectItem}
                          supplierName={getSupplierName(item.supplier_id)}
                          stockMatch={item.stock_item_id ? stockItems.find(s => s.id === item.stock_item_id) ?? null : null}
                          preparation={balances.data && !balances.isFetching && item.stock_item_id && !balances.data.get(item.order.id)?.some(r => (r.orderItemId ?? r.id) === item.id && r.verified === false) ? fabbisognoMateriale(Number(item.quantity ?? 0), item.fulfillment_status === "received" ? Number(item.warehouse_reserved_quantity ?? item.quantity ?? 0) : 0, balances.data.get(item.order.id)?.filter(r => (r.orderItemId ?? r.id) === item.id).reduce((s,r) => s+r.usciti,0) ?? 0, balances.data.get(item.order.id)?.filter(r => (r.orderItemId ?? r.id) === item.id).reduce((s,r) => s+r.rientrati,0) ?? 0) : null}
                          isUpdating={isUpdating}
                          isSupplierGroup={isSupplierGroup}
                          sections={sections}
                          onSectionChange={onSectionChange}
                          readOnly={readOnly}
                        />
                      ))}

                      {/* Group actions: da 640px stanno in testata (26/11/2026), qui solo da telefono. */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 sm:hidden">
                        {!readOnly && isSupplierGroup ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-11 text-sm"
                            onClick={() => onBatchStatusChange(
                              group.items.filter(i => i.status === "da_ordinare").map(i => i.id),
                              "ordinato"
                            )}
                            disabled={isUpdating || group.items.filter(i => i.status === "da_ordinare").length === 0}
                          >
                            {t("Segna tutti come Ordinati")}
                          </Button>
                        ) : !readOnly ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-11 text-sm"
                            onClick={() => onMarkAllInstalled(group.items)}
                            disabled={isUpdating}
                          >
                            {t("Segna tutti installati")}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">{t("Vista consulente in sola lettura")}</span>
                        )}
                        {!isSupplierGroup && (
                          <Button variant="ghost" size="sm" asChild className="min-h-11 sm:hidden">
                            <Link to={`/azienda/ordini/${group.orderId}`} className="text-sm">
                              <ExternalLink className="h-3 w-3" />
                              {t("Vai alla commessa")}
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Item detail dialog */}
      <WarehouseItemDetailDialog
        item={selectedItem}
        open={!!selectedItemId}
        onOpenChange={(open) => !open && setSelectedItemId(null)}
        onStatusChange={onStatusChange}
        onUpdateNotes={onUpdateNotes}
        getSupplierName={getSupplierName}
        isUpdating={isUpdating}
        stockMatch={selectedItem?.stock_item_id ? stockItems.find(s => s.id === selectedItem.stock_item_id) ?? null : null}
        readOnly={readOnly}
      />
    </div>
  );
}

export default WarehouseListView;
