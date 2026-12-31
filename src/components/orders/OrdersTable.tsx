import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { apriNuovaScheda, gestiRiga } from "@/lib/nuovaScheda";
import { maturatoMenoCosti, TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { ordinaElementiTabella } from "@/lib/tabelle/ordinaElementiTabella";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import {OrderTrashConfirmDialog} from './OrderTrashConfirmDialog';
import {orderPaymentTiming} from "@/lib/orders/listPayments";
import React, { useState, useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Link, useNavigate } from "react-router-dom";
import { Download, ExternalLink, Eye, Pencil, Trash2, X, ChevronDown, ChevronRight, HardHat, Layers, MoreVertical, Users } from "lucide-react";
import { raggruppaGenerali, sommaFiglie, type RigaAlbero } from "@/lib/orders/listaGenerali";
import { nettoUnitaInLordo } from "@/lib/orders/incassiCommessa";
import { unitaInVendita, type MappaGenerali } from "@/hooks/useCommesseGenerali";
import { NOMI_STATO } from "@/lib/orders/generali/unita";
import { COLORE_STATO } from "@/components/orders/generali/unita/aspetto";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { format } from "date-fns";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { eInterna } from "@/lib/orders/commessaInterna";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PillolaStato } from "@/components/orders/PillolaStato";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card } from "@/components/ui/card";
import type { PrevistoCommessa } from "@/lib/orders/costoPrevistoCommesse";
import { type OrderWithDetails, type OrderStatus, getPendingPayments, getAmountDue, getAmountCollected, getGrossOrderAmount, contrattoPattuito, listinoNonPianificato } from "@/lib/orderUtils";

export interface OrderCosts {
  variableCosts: number;
  grossMargin: number;
  marginPercent: number;
  marginReliable: boolean;
  /** Media delle fasi (0-100), null se non letta. */
  avanzamento?: number | null;
}

/** Percentuale intera, senza decimali inutili. */
const pct = (n: number) => `${Math.round(n)}%`;

interface OrdersTableProps {
  mostraImporti?: boolean;
  riferimentiPipeline?: Map<string,string>;
  pipelineFallback?: string;
  canDelete?: boolean;
  orders: OrderWithDetails[];
  previousReasons?: Record<string,string[]>;
  onDelete: (orderId: string, scollega?: boolean) => void | Promise<unknown>;
  /** Serve solo alla seconda conferma del cestino: elenca cosa verrebbe scollegato. */
  companyId?: string | null;
  isDeleting: boolean;
  orderCosts: Map<string, OrderCosts>;
  /** Costo previsto senza IVA e numero di lavorazioni per commessa: da qui «da sostenere», % sul previsto, margine previsto. */
  costiPrevisti?: Map<string, PrevistoCommessa>;
  costsState?: "ready" | "loading" | "error";
  statuses?: OrderStatus[];
  onBulkStatusChange?: (orderIds: string[], statusId: string) => void;
  canChangeStatus?: (orderId:string,statusId:string)=>boolean;
  onBulkDelete?: (orderIds: string[]) => void;
  /** Se c'è, sulle commesse scelte (o su una sola, dal menu della riga) si può assegnare il personale. */
  onAssegnaPersonale?: (orderIds: string[]) => void;
  /** Se c'è, le commesse scelte si scaricano in Excel, anche se stanno su pagine diverse. */
  onEsportaScelte?: (orderIds: string[]) => void;
  isBulkUpdating?: boolean;
  visibleColumns?: Set<string>;
  columnOrder?: string[];
  salespeopleMap?: Map<string, string[]>;
  laborMap?: Map<string, string[]>;
  supplierMap?: Map<string, string[]>;
  /** Chi è una commessa generale e chi sta dentro quale (useMappaGenerali). */
  mappaGenerali?: MappaGenerali;
  /** Le commesse dentro le generali di questa pagina che la pagina non contiene: servono ai totali. */
  figlieFuoriPagina?: OrderWithDetails[];
  /** Se c'è, le commesse scelte si possono raggruppare in una commessa generale nuova. */
  onRaggruppa?: (orderIds: string[]) => void;
}

const NESSUNA_FIGLIA: OrderWithDetails[] = [];
const SENZA_GENERALI: MappaGenerali = { figliePerGenerale: new Map(), generaleDellaFiglia: new Map() };

/**
 * Incassato di una commessa: rate e fatture, oppure caparre/acconti/saldi dell'unità (modulo Unità)
 * se sono di più. Sono gli stessi soldi registrati in due posti: si prende il più alto, mai la somma.
 */
function incassatoConUnita(o: OrderWithDetails, mappa: MappaGenerali): number {
  if(o.incasso_unita_lordo!=null) return getAmountCollected(o);
  return Math.max(getAmountCollected(o), nettoUnitaInLordo(mappa.incassiUnita?.get(o.id) ?? 0, o.vat_rate));
}
/** Unità libera o prenotata: nessun acquirente con un prezzo pattuito. */
const inVendita = (o: OrderWithDetails, mappa: MappaGenerali) => unitaInVendita(mappa.statoVenditaUnita?.get(o.id));
/**
 * Lo stato da mostrare. Per un'unità è quello di vendita: la sua commessa nasce con lo stato
 * predefinito dell'azienda («Contratto Firmato») anche se nessuno l'ha comprata.
 */
function statoMostrato(o: OrderWithDetails, mappa: MappaGenerali): { name: string; color: string; fisso?: boolean } | null {
  const v = mappa.statoVenditaUnita?.get(o.id);
  // fisso: nome dello stato di vendita (costante, si traduce); gli altri vengono dal database.
  if (v) return { name: NOMI_STATO[v].una, color: COLORE_STATO[v], fisso: true };
  return o.status ? { name: o.status.name, color: o.status.color } : null;
}
/** Il lordo che è un contratto: il listino di un'unità ancora in vendita non lo è. */
const lordoVenduto = (o: OrderWithDetails, mappa: MappaGenerali) => (inVendita(o, mappa) ? 0 : getGrossOrderAmount(o));
/**
 * Il da incassare. Di un'unità ancora in vendita si toglie il listino che
 * nessuna rata scritta a mano copre — non è un credito — e resta solo ciò che
 * qualcuno ha pianificato su quell'unità: la stessa cosa che dicono lo
 * Scadenzario e il previsionale di cassa (`rate_da_incassare`).
 */
function daIncassareConUnita(o: OrderWithDetails, mappa: MappaGenerali): number {
  const listino = inVendita(o, mappa) ? listinoNonPianificato(o) : 0;
  const inPiu = incassatoConUnita(o, mappa) - getAmountCollected(o);
  const permuta = nettoUnitaInLordo(mappa.permuteUnita?.get(o.id) ?? 0, o.vat_rate);
  return Math.max(0, getAmountDue(o) - listino - Math.max(0, inPiu) - permuta);
}

/** Barretta e percentuale accanto alla cifra, sulla stessa riga. */
function Quota({ perc, titolo, barra, forte }: { perc: number; titolo: string; barra: string; forte?: boolean }) {
  return (
    <span className={`flex items-center gap-1.5 text-xs ${forte ? "font-medium text-red-700 dark:text-red-400" : "text-muted-foreground"}`} title={titolo}>
      <span className="h-1.5 w-10 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className={`block h-full rounded-full ${barra}`} style={{ width: `${Math.min(100, Math.max(0, perc))}%` }} />
      </span>
      {pct(perc)}
    </span>
  );
}

export const OrdersTable = React.memo(function OrdersTable({
  mostraImporti = true,
  canDelete = true,
  riferimentiPipeline, pipelineFallback = "Principale",
  orders,
  previousReasons = {},
  onDelete,
  companyId,
  isDeleting,
  orderCosts,
  costiPrevisti,
  costsState = "ready",
  statuses = [],
  onBulkStatusChange,
  canChangeStatus,
  onBulkDelete,
  onAssegnaPersonale,
  onEsportaScelte,
  isBulkUpdating = false,
  visibleColumns = new Set(["date"]),
  columnOrder,
  salespeopleMap = new Map(),
  laborMap = new Map(),
  supplierMap = new Map(),
  mappaGenerali = SENZA_GENERALI,
  figlieFuoriPagina = NESSUNA_FIGLIA,
  onRaggruppa,
}: OrdersTableProps) {
  const t = useT();
  const sortAccessors = useMemo(() => ({
    order_code: (o: OrderWithDetails) => o.order_code || "",
    created_at: (o: OrderWithDetails) => o.created_at,
    description: (o: OrderWithDetails) => o.description || "",
    customer: (o: OrderWithDetails) => o.customer ? `${o.customer.first_name} ${o.customer.last_name}` : "",
    // Contratto più varianti, IVA inclusa: la stessa base di Incassato e Da ricevere.
    totalIvato: (o: OrderWithDetails) => getGrossOrderAmount(o),
    total_amount: (o: OrderWithDetails) => contrattoPattuito(o),
    collected: (o: OrderWithDetails) => incassatoConUnita(o, mappaGenerali),
    due: (o: OrderWithDetails) => daIncassareConUnita(o, mappaGenerali),
    variableCosts: (o: OrderWithDetails) => orderCosts.get(o.id)?.variableCosts ?? 0,
    grossMargin: (o: OrderWithDetails) => {
      const costs = orderCosts.get(o.id);
      return costs?.marginReliable ? costs.grossMargin : Number.NEGATIVE_INFINITY;
    },
    avanzamento: (o: OrderWithDetails) => orderCosts.get(o.id)?.avanzamento ?? -1,
    salesperson: (o: OrderWithDetails) => (salespeopleMap.get(o.id) || []).join(", "),
    labor: (o: OrderWithDetails) => (laborMap.get(o.id) || []).join(", "),
    supplier: (o: OrderWithDetails) => (supplierMap.get(o.id) || []).join(", "),
    payments: (o: OrderWithDetails) => getPendingPayments(o).length,
    status: (o: OrderWithDetails) => o.status?.name || "",
    expected_date: (o: OrderWithDetails) => o.expected_date || "",
    warehouse_arrival_date: (o: OrderWithDetails) => o.warehouse_arrival_date || "",
    work_start_date: (o: OrderWithDetails) => o.work_start_date || "",
    work_end_date: (o: OrderWithDetails) => o.work_end_date || "",
    payment_type: (o: OrderWithDetails) => o.payment_type || "",
    deposit: (o: OrderWithDetails) => (o.deposit_amount || 0) + (o.deposit_2_amount || 0),
    balance: (o: OrderWithDetails) => o.balance_amount || 0,
  }), [orderCosts, salespeopleMap, laborMap, supplierMap, mappaGenerali]);

  const { sortConfig, toggleSort, sortedItems } = useTableSort(orders, sortAccessors);

  const navigate = useNavigate();
  const [scrollContainer, setScrollContainer] = useState<HTMLDivElement | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Conferma eliminazione a livello componente (prima ogni riga montava il suo
  // AlertDialog dentro la cella azioni).
  const [confirmDelete, setConfirmDelete] = useState<OrderWithDetails | null>(null);

  /** Tutta la riga apre la commessa — tranne i controlli veri (checkbox, menu, link). */
  const rowClick = (orderId: string) => (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('button, a, input, [role="checkbox"], [role="menu"], [role="menuitem"], [role="dialog"]')) return;
    navigate(`/azienda/ordini/${orderId}`);
  };

  // Commesse generali ad albero: le commesse dentro stanno sotto la loro generale, che si apre e si chiude.
  const [aperte, setAperte] = useState<Set<string>>(new Set());
  const apriChiudi = (id: string) => setAperte((prima) => {
    const dopo = new Set(prima);
    if (dopo.has(id)) dopo.delete(id); else dopo.add(id);
    return dopo;
  });
  const righe = useMemo<RigaAlbero<OrderWithDetails>[]>(
    () => raggruppaGenerali(
      // Le commesse lette a parte vanno sotto la generale in ordine di codice: create insieme
      // (le unità in serie) hanno la stessa data, e l'ordine per data le mescolava.
      figlieFuoriPagina.length > 0
        ? [...sortedItems, ...[...figlieFuoriPagina].sort((a, b) => (a.order_code ?? "").localeCompare(b.order_code ?? "", "it", { numeric: true }))]
        : sortedItems,
      (id) => mappaGenerali.generaleDellaFiglia.get(id)?.id,
      (id) => mappaGenerali.figliePerGenerale.has(id),
      aperte,
    ),
    [sortedItems, figlieFuoriPagina, mappaGenerali, aperte],
  );
  /** Per una generale i numeri sono la somma delle commesse dentro (più i costi registrati su di lei). */
  const incassato = (o: OrderWithDetails) => incassatoConUnita(o, mappaGenerali);
  const daIncassare = (o: OrderWithDetails) => daIncassareConUnita(o, mappaGenerali);
  const numeriRiga = (riga: RigaAlbero<OrderWithDetails>) => {
    const order = riga.order;
    const generale = mappaGenerali.figliePerGenerale.has(order.id);
    if (!generale) {
      return {
        generale, totalIvato: getGrossOrderAmount(order), collected: incassato(order), due: daIncassare(order),
        variableCosts: orderCosts.get(order.id)?.variableCosts ?? 0,
        unitaInVendita: inVendita(order, mappaGenerali), listinoInVendita: 0,
      };
    }
    return {
      generale,
      unitaInVendita: false,
      // Il totale della generale è il venduto; il listino di ciò che è ancora in vendita sta a parte.
      listinoInVendita: sommaFiglie(riga.figlie, (f) => (inVendita(f, mappaGenerali) ? getGrossOrderAmount(f) : 0)),
      totalIvato: sommaFiglie(riga.figlie, (f) => lordoVenduto(f, mappaGenerali)),
      collected: sommaFiglie(riga.figlie, incassato),
      due: sommaFiglie(riga.figlie, daIncassare),
      variableCosts: sommaFiglie(riga.figlie, (f) => orderCosts.get(f.id)?.variableCosts ?? 0) + (orderCosts.get(order.id)?.variableCosts ?? 0),
    };
  };

  const useVirtual = righe.length > 50;
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);
  const virtualizer = useVirtualizer({
    count: righe.length,
    getScrollElement: () => (useVirtual ? tableBodyRef.current?.closest(".overflow-x-auto") as HTMLElement | null : null),
    estimateSize: () => 44,
    overscan: 10,
    enabled: useVirtual,
  });

  const renderedItems = useVirtual
    ? virtualizer.getVirtualItems().map(vr => ({ vr, riga: righe[vr.index] }))
    : righe.map((riga, i) => ({ vr: { key: riga.order.id, index: i, start: 0, size: 56 }, riga }));

  // Le righe visibili comprendono le commesse di una generale aperta che stanno in un'altra pagina.
  const allSelected = orders.length > 0 && orders.every((o) => selectedIds.has(o.id));
  const someSelected = selectedIds.size > 0 && !allSelected;
  // Una commessa interna non sta in una generale: nel raggruppamento non entra.
  const interne = new Set(orders.filter(eInterna).map((o) => o.id));
  const raggruppabili = Array.from(selectedIds).filter((id) => !interne.has(id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(orders.map((o) => o.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkStatusChange = (statusId: string) => {
    if (onBulkStatusChange && selectedIds.size > 0) {
      onBulkStatusChange(Array.from(selectedIds), statusId);
      clearSelection();
    }
  };

  const handleBulkDelete = () => {
    if (onBulkDelete && selectedIds.size > 0) {
      onBulkDelete(Array.from(selectedIds));
      clearSelection();
    }
  };

  return (
    <Card>
      {/* Le schede solo da telefono: dal tablet in su c'è la tabella con le sue colonne (24/12/2026). */}
      {onAssegnaPersonale && (
        <div className="border-b p-2 md:hidden">
          <Button type="button" variant="outline" className="h-11 w-full" onClick={() => onAssegnaPersonale([])}>
            <Users aria-hidden="true" className="size-4" />
            {t("Assegna personale")}
          </Button>
        </div>
      )}
      <ElencoTelefono etichetta={t("Commesse")} className="md:hidden">
        {righe.map((riga) => {
          const order = riga.order;
          const { generale, totalIvato, collected, due, unitaInVendita: libera, listinoInVendita } = numeriRiga(riga);
          const stato = statoMostrato(order, mappaGenerali);
          const aperta = aperte.has(order.id);
          const interna = eInterna(order);
          const cliente = interna ? t("Commessa interna") : `${order.customer?.first_name ?? ""} ${order.customer?.last_name ?? ""}`.trim();
          const passaggio = visibleColumns.has("pipeline") ? riferimentiPipeline?.get(order.id) ?? pipelineFallback : pipelineFallback;
          const conImporto = mostraImporti && !interna;
          return (
            // Per il titolare (23/11/2026): prima il nome del lavoro. Sotto codice e cliente, a destra importo e stato
            // come in ogni elenco (24/12/2026); quanto manca da ricevere e il resto stanno nella seconda nota.
            <RigaElenco
              key={order.id}
              className={riga.livello === 1 ? "bg-muted/30 pl-4" : undefined}
              segno={riga.figlie.length > 0 && (
                <button
                  type="button"
                  className="-ml-2 flex size-10 items-center justify-center rounded text-muted-foreground"
                  aria-expanded={aperta}
                  aria-label={aperta ? t("Chiudi le commesse dentro") : t("Apri le {n} commesse dentro", { n: riga.figlie.length })}
                  onClick={() => apriChiudi(order.id)}
                >
                  {aperta ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
              )}
              azioni={onAssegnaPersonale && (
                <Button type="button" variant="ghost" size="icon" className="size-11"
                  aria-label={note(t("Assegna personale"), order.order_code || order.description || order.id)}
                  onClick={() => onAssegnaPersonale([order.id])}>
                  <Users aria-hidden="true" className="size-5" />
                </Button>
              )}
              href={`/azienda/ordini/${order.id}`}
              titolo={order.description || "—"}
              nota={note(order.order_code || "—", cliente)}
              valore={!conImporto ? null : libera ? <span className="font-normal text-muted-foreground">{formatCurrency(totalIvato)} {t("listino")}</span>
                : (generale && riga.figlie.length === 0) || (generale && totalIvato === 0 && listinoInVendita > 0) ? "—" : formatCurrency(totalIvato)}
              stato={stato && <span className="inline-flex max-w-full items-center gap-1.5"><span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: stato.color }} /><span className="truncate">{stato.fisso ? t(stato.name) : stato.name}</span></span>}
              altraNota={(conImporto && (due > 0 || (!libera && collected > 0) || (generale && listinoInVendita > 0))) || previousReasons[order.id]?.length > 0 || order.order_type === "appaltatore_lavoro" || passaggio !== pipelineFallback || (riga.livello === 0 && (mappaGenerali?.figliePerGenerale.has(order.id) || mappaGenerali?.generaleDellaFiglia.has(order.id))) ? (
                <span className="flex min-w-0 items-center gap-x-2">
                  {conImporto && (due > 0 ? <StatoRiga tono="arancio">{t("da ricevere {importo}", { importo: formatCurrencyCompact(due) })}</StatoRiga>
                    : !libera && collected > 0 ? <StatoRiga tono="verde">✓ {t("Saldato")}</StatoRiga> : null)}
                  {conImporto && generale && listinoInVendita > 0 && <span>{t("in vendita {importo}", { importo: formatCurrencyCompact(listinoInVendita) })}</span>}
                  {order.order_type === "appaltatore_lavoro" && <HardHat className="h-3 w-3 shrink-0 text-allerta-600" aria-label={t("Lavoro per appaltatore")} />}
                  {riga.livello === 0 && <SegnoGenerale order={order} mappa={mappaGenerali} compatto />}
                  {passaggio !== pipelineFallback && <span className="min-w-0 truncate">{passaggio}</span>}
                  {previousReasons[order.id]?.length > 0 && <StatoRiga tono="arancio">{t("Anno {anno} · {motivi}", { anno: String(new Date(order.created_at).getFullYear() ?? ""), motivi: previousReasons[order.id].join(" · ") })}</StatoRiga>}
                </span>
              ) : undefined}
            />
          );
        })}
      </ElencoTelefono>

      <div className="hidden md:block">
      {/* Bulk Actions Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-0 z-10 flex items-center gap-3 px-4 py-3 bg-primary/10 border-b rounded-t-lg flex-wrap">
          <Badge variant="secondary" className="text-sm font-medium">
            {t(selectedIds.size === 1 ? "{n} selezionato" : "{n} selezionati", { n: selectedIds.size })}
          </Badge>

          {onAssegnaPersonale && (
            <Button variant="outline" size="sm" onClick={() => onAssegnaPersonale(Array.from(selectedIds))}>
              <Users className="h-4 w-4 mr-1" />
              {t("Assegna personale")}
            </Button>
          )}

          {statuses.length > 0 && onBulkStatusChange && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={isBulkUpdating}>
                  {t("Cambia stato")}
                  <ChevronDown className="ml-1 h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {statuses.map((s) => (
                  <DropdownMenuItem key={s.id} disabled={canChangeStatus && Array.from(selectedIds).some(id=>!canChangeStatus(id,s.id))} onClick={() => handleBulkStatusChange(s.id)}>
                    <span
                      className="inline-block h-3 w-3 rounded-full mr-2 shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {onBulkDelete && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" size="sm" disabled={isBulkUpdating}>
                  <Trash2 className="h-4 w-4 mr-1" />
                  {t("Elimina")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t(selectedIds.size === 1 ? "Eliminazione sicura di {n} ordine" : "Eliminazione sicura di {n} ordini", { n: selectedIds.size })}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t(selectedIds.size === 1 ? "Sei sicuro di voler eliminare {n} ordine?" : "Sei sicuro di voler eliminare {n} ordini?", { n: selectedIds.size })}
                    <br />
                    {t("Le commesse verranno spostate nel cestino e potranno essere ripristinate. Fatture e movimenti effettivi restano protetti; le sole rate previste non impediscono il cestinamento.")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={handleBulkDelete}
                  >
                    {t(selectedIds.size === 1 ? "Elimina {n} ordine" : "Elimina {n} ordini", { n: selectedIds.size })}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {onRaggruppa && raggruppabili.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => onRaggruppa(raggruppabili)}>
              <Layers className="h-4 w-4 mr-1" />
              {t("Raggruppa in una generale")}
            </Button>
          )}

          {onEsportaScelte && (
            <Button variant="outline" size="sm" onClick={() => onEsportaScelte(Array.from(selectedIds))}>
              <Download className="h-4 w-4 mr-1" />
              {t("Esporta selezionate")}
            </Button>
          )}

          <Button variant="ghost" size="sm" onClick={clearSelection} className="ml-auto">
            <X className="h-4 w-4 mr-1" />
            {t("Deseleziona")}
          </Button>
        </div>
      )}

      <BarraScorrimentoOrizzontale contenitore={scrollContainer} className="mx-3 my-2" />
      <div className="overflow-x-auto">
        {/* Celle compatte (audit UX 2026-09): il p-4 di default = 32px di sola
            aria per riga. Dal 24/12/2026 ogni commessa sta su una riga sola: quello che
            stava sotto la cifra (imponibile, scadenza, previsto) ha la sua colonna. */}
        {/* Sotto i 1280px celle più strette: la tabella deve stare nella pagina. */}
        <Table wrapperRef={setScrollContainer} className="text-[13px] [&_.text-sm]:text-[13px] [&_thead_th]:text-[13px] [&_thead_th]:h-10 [&_thead_th]:whitespace-nowrap [&_thead_th]:px-2 xl:[&_thead_th]:px-3 [&_tbody_td]:whitespace-nowrap [&_tbody_td]:px-2 xl:[&_tbody_td]:px-3 [&_tbody_td]:py-1.5">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40px]">
                <Checkbox
                  checked={allSelected ? true : someSelected ? "indeterminate" : false}
                  onCheckedChange={toggleAll}
                  aria-label={t("Seleziona tutti")}
                />
              </TableHead>
              {ordinaElementiTabella(<>
              <SortableTableHead key="order_code" column="order_code" label={t("Codice")} sortConfig={sortConfig} onSort={toggleSort} />
              {visibleColumns.has("date") && <SortableTableHead key="date" column="created_at" label={t("Data")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              <SortableTableHead key="description" column="description" label={t("Descrizione")} sortConfig={sortConfig} onSort={toggleSort} />
              {visibleColumns.has("customer") && <SortableTableHead key="customer" column="customer" label={t("Nome Cliente")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("totalIvato") && <SortableTableHead key="totalIvato" column="totalIvato" label={t("Contratto")} info={t("Quanto vale il lavoro, IVA inclusa.")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("imponibile") && <SortableTableHead key="imponibile" column="total_amount" label={t("Imponibile")} info={t("Quanto vale il lavoro senza IVA.")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("collected") && <SortableTableHead key="collected" column="collected" label={t("Incassato")} info={t("Soldi già ricevuti dal cliente, IVA inclusa.")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("due") && <SortableTableHead key="due" column="due" label={t("Da incassare")} info={t("Contratto meno incassato, IVA inclusa.")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("next_due") && <TableHead key="next_due">{t("Prossima scadenza")}</TableHead>}
              {visibleColumns.has("variableCosts") && <SortableTableHead key="variableCosts" column="variableCosts" label={t("Costi variabili")} info={t("In grande i costi già sostenuti: materiali, ditte, persone e spese registrati sulla commessa, senza IVA. Sotto, quanto resta da sostenere rispetto al costo previsto nelle lavorazioni.")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("expected_costs") && <TableHead key="expected_costs" className="text-right">{t("Costo previsto")}</TableHead>}
              {visibleColumns.has("costs_to_go") && <TableHead key="costs_to_go" className="text-right">{t("Da sostenere")}</TableHead>}
              {visibleColumns.has("avanzamento") && <SortableTableHead key="avanzamento" column="avanzamento" label={t("Avanzamento")} info={t("Lavori: media delle lavorazioni. Incassato: sul contratto. Spesi: sul costo previsto. L'avviso compare quando lavori, incassi e costi non vanno di pari passo.")} sortConfig={sortConfig} onSort={toggleSort} />}
              {visibleColumns.has("margin") && <SortableTableHead key="margin" column="grossMargin" label={t("Contratto − costi")} info={t(TITOLO_CONTRATTO_MENO_COSTI)} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("earned") && <TableHead key="earned" className="text-right">{t("Maturato − costi")}</TableHead>}
              {visibleColumns.has("expected_margin") && <TableHead key="expected_margin" className="text-right">{t("Margine previsto")}</TableHead>}
              {visibleColumns.has("deposit") && <SortableTableHead key="deposit" column="deposit" label={t("Acconti")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("balance") && <SortableTableHead key="balance" column="balance" label={t("Saldo")} sortConfig={sortConfig} onSort={toggleSort} className="text-right" />}
              {visibleColumns.has("salesperson") && <SortableTableHead key="salesperson" column="salesperson" label={t("Venditore")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("labor") && <SortableTableHead key="labor" column="labor" label={t("Manodopera")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("supplier") && <SortableTableHead key="supplier" column="supplier" label={t("Fornitore")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("expected_date") && <SortableTableHead key="expected_date" column="expected_date" label={t("Data Posa")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("warehouse_date") && <SortableTableHead key="warehouse_date" column="warehouse_arrival_date" label={t("Arrivo Merce")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("work_start") && <SortableTableHead key="work_start" column="work_start_date" label={t("Inizio Lavori")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("work_end") && <SortableTableHead key="work_end" column="work_end_date" label={t("Fine Lavori")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("payment_type") && <SortableTableHead key="payment_type" column="payment_type" label={t("Tipo Pagamento")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("payments") && <SortableTableHead key="payments" column="payments" label={t("Pagamenti")} sortConfig={sortConfig} onSort={toggleSort} className="" />}
              {visibleColumns.has("pipeline") && <TableHead key="pipeline">{t("Pipeline")}</TableHead>}
              <SortableTableHead key="status" column="status" label={t("Stato")} sortConfig={sortConfig} onSort={toggleSort} />
              </>, columnOrder)}
              <TableHead className="text-right">{t("Azioni")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody
            ref={tableBodyRef}
            style={useVirtual ? { height: `${virtualizer.getTotalSize()}px`, position: "relative", width: "100%" } : undefined}
          >
            {renderedItems.map(({ vr, riga }) => {
              const order = riga.order;
              const { generale, totalIvato, collected, due, variableCosts, unitaInVendita: libera, listinoInVendita } = numeriRiga(riga);
              const stato = statoMostrato(order, mappaGenerali);
              const nienteVenduto = generale && totalIvato === 0 && listinoInVendita > 0;
              const aperta = aperte.has(order.id);
              const pending = getPendingPayments(order);
              const timing = orderPaymentTiming(order);
              const vatRate = order.vat_rate ?? 22;
              const costs = orderCosts.get(order.id);
              // Generale: margine delle commesse dentro meno i costi registrati sulla generale (terreno, oneri…).
              const ricaviFiglie = generale ? sommaFiglie(riga.figlie, contrattoPattuito) : 0;
              const grossMargin = generale
                ? sommaFiglie(riga.figlie, (f) => orderCosts.get(f.id)?.grossMargin ?? 0) - (costs?.variableCosts ?? 0)
                : costs?.grossMargin ?? 0;
              const marginPercent = generale ? (ricaviFiglie > 0 ? (grossMargin / ricaviFiglie) * 100 : 0) : costs?.marginPercent ?? 0;
              const marginReliable = generale
                ? riga.figlie.length > 0 && riga.figlie.every((f) => orderCosts.get(f.id)?.marginReliable)
                : costs?.marginReliable ?? false;
              // Percentuali (07/12/2026): incassato sul contratto, costi sul previsto, margine previsto, avanzamento.
              const imponibile = generale ? ricaviFiglie : contrattoPattuito(order);
              const previstoDi = (id: string) => costiPrevisti?.get(id);
              const previsto = !costiPrevisti ? null : generale
                ? sommaFiglie(riga.figlie, (f) => previstoDi(f.id)?.costo ?? 0) + (previstoDi(order.id)?.costo ?? 0)
                : previstoDi(order.id)?.costo ?? 0;
              const lavorazioni = generale
                ? sommaFiglie(riga.figlie, (f) => previstoDi(f.id)?.lavorazioni ?? 0) + (previstoDi(order.id)?.lavorazioni ?? 0)
                : previstoDi(order.id)?.lavorazioni ?? 0;
              const previstoParziale = generale
                ? riga.figlie.some((f) => previstoDi(f.id)?.parziale) || !!previstoDi(order.id)?.parziale
                : !!previstoDi(order.id)?.parziale;
              const incassatoPct = !libera && totalIvato > 0.01 ? (collected / totalIvato) * 100 : null;
              const spesiPct = costsState === "ready" && previsto != null && previsto > 0 ? (variableCosts / previsto) * 100 : null;
              const margineNetto = imponibile - (previsto ?? 0);
              // Con il previsto a metà il «margine previsto» sarebbe gonfiato: non si mostra.
              const marginePrevisto = previsto != null && previsto > 0 && imponibile > 0 && !previstoParziale
                ? { euro: margineNetto, perc: (margineNetto / imponibile) * 100 } : null;
              const avanzamento = costs?.avanzamento ?? null;
              // Già in pagina: nessuna lettura in più. La generale somma commesse con avanzamenti diversi: non si stima.
              const sulFatto = generale ? null : maturatoMenoCosti({ contratto: imponibile, costi: costs?.variableCosts ?? 0, avanzamentoPct: avanzamento });
              const haLavorazioni = lavorazioni > 0 || (avanzamento ?? 0) > 0;
              const incassiIndietro = haLavorazioni && avanzamento != null && incassatoPct != null && avanzamento - incassatoPct >= 20;
              const costiAvanti = haLavorazioni && !previstoParziale && avanzamento != null && spesiPct != null && spesiPct - avanzamento >= 15;
              const isSelected = selectedIds.has(order.id);
              // Un lavoro per sé: niente cliente, prezzo, incassi o margine da mostrare.
              const interna = eInterna(order);

              return (
                <TableRow
                  key={vr.key}
                  data-state={isSelected ? "selected" : undefined}
                  {...gestiRiga(`/azienda/ordini/${order.id}`, rowClick(order.id))}
                  className={`cursor-pointer ${riga.livello === 1 ? "bg-muted/30" : ""}`}
                  style={useVirtual ? { position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${vr.start}px)` } : undefined}
                >
                  <TableCell>
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleOne(order.id)}
                      aria-label={t("Seleziona commessa {codice}", { codice: order.order_code || order.description || "" })}
                    />
                  </TableCell>
                  {ordinaElementiTabella(<>
                  <TableCell key="order_code" className="font-semibold">
                    <div className={`flex items-center gap-1.5 min-w-0 ${riga.livello === 1 ? "pl-6" : ""}`}>
                      {riga.figlie.length > 0 && (
                        <button
                          type="button"
                          className="-ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
                          aria-expanded={aperta}
                          aria-label={aperta ? t("Chiudi le commesse dentro") : t("Apri le {n} commesse dentro", { n: riga.figlie.length })}
                          onClick={(e) => { e.stopPropagation(); apriChiudi(order.id); }}
                        >
                          {aperta ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      )}
                      {riga.livello === 1 && <span className="text-muted-foreground" aria-hidden="true">└</span>}
                      <Link to={`/azienda/ordini/${order.id}`} className="text-[color:var(--blu)] hover:underline cursor-pointer">
                        {order.order_code || "—"}
                      </Link>
                      {previousReasons[order.id]?.length > 0 && <span className="text-[10px] text-amber-800" title={previousReasons[order.id].map((m) => t(m)).join(" · ")}>{t("Anno {anno} · {motivi}", { anno: new Date(order.created_at).getFullYear(), motivi: previousReasons[order.id].map((m) => t(m)).join(" · ") })}</span>}
                      {order.order_type === "appaltatore_lavoro" && (
                        <Badge
                          variant="outline"
                          className="text-[10px] px-1 py-0 shrink-0 border-amber-500 text-amber-700 bg-amber-50 dark:bg-amber-950/40"
                          title={t("Lavoro per appaltatore")}
                        >
                          <HardHat className="h-2.5 w-2.5" />
                        </Badge>
                      )}
                      {riga.livello === 0 && <SegnoGenerale order={order} mappa={mappaGenerali} />}
                    </div>
                  </TableCell>
                  {/* Colonne secondarie più avanti: con tutte le predefinite la tabella
                      era larga 1.300px e anche a 1440 scorreva di lato (Stato e Azioni
                      fuori). Pagamenti da 1280; Cliente (sotto i 1536 sta sotto la
                      descrizione), Data, Imponibile, Incassato e Costi da 1536. */}
                  {visibleColumns.has("date") && (
                    <TableCell key="date" className="text-muted-foreground text-sm whitespace-nowrap">
                      {format(new Date(order.created_at), "dd/MM/yyyy")}
                    </TableCell>
                  )}
                  <TableCell key="description" className="min-w-[160px] max-w-[240px] xl:max-w-[300px] 2xl:min-w-[220px]" title={order.description ?? undefined}>
                    <span className="block truncate text-sm leading-5 text-slate-800">{order.description}</span>
                  </TableCell>
                  {visibleColumns.has("customer") && (
                    <TableCell key="customer" className="">
                      {interna ? <Badge variant="outline" className="whitespace-nowrap font-normal">{t("Commessa interna")}</Badge> : <span className="block max-w-[160px] truncate" title={order.customer ? `${order.customer.first_name} ${order.customer.last_name}` : undefined}>
                        {order.customer
                          ? `${order.customer.first_name} ${order.customer.last_name}`
                          : "—"}
                      </span>}
                    </TableCell>
                  )}
                  {visibleColumns.has("totalIvato") && (
                    <TableCell key="totalIvato" className="text-right" title={generale ? t("Somma delle commesse dentro") : !interna && !libera && contrattoPattuito(order) > 0 ? t("imponibile {importo}", { importo: formatCurrency(contrattoPattuito(order)) }) : undefined}>
                      {interna ? <span className="text-muted-foreground">—</span> : libera ? (
                        <span className="text-muted-foreground" title={t("Prezzo di listino: l'unità non è ancora venduta")}>
                          {formatCurrency(totalIvato)}<span className="ml-1.5 text-xs">{t("listino")}</span>
                        </span>
                      ) : generale && (riga.figlie.length === 0 || nienteVenduto) ? "—" : <span className={generale ? "italic" : undefined}>{formatCurrency(totalIvato)}</span>}
                      {generale && listinoInVendita > 0 && (
                        <span className="ml-1.5 text-xs text-muted-foreground">{t("in vendita {importo}", { importo: formatCurrency(listinoInVendita) })}</span>
                      )}
                    </TableCell>
                  )}
                  {visibleColumns.has("imponibile") && (
                    <TableCell key="imponibile" className="text-right">
                      {interna ? <span className="text-muted-foreground">—</span> : formatCurrency(generale ? ricaviFiglie : contrattoPattuito(order))}
                    </TableCell>
                  )}
                  {visibleColumns.has("collected") && (
                    <TableCell key="collected" className="text-right">
                      <span className="flex items-center justify-end gap-2">
                        {incassatoPct != null && <Quota perc={incassatoPct} titolo={t("Incassato sul contratto")} barra="bg-emerald-500" />}
                        <span className={collected > 0 ? "text-emerald-600 dark:text-emerald-400" : ""}>{interna ? "—" : formatCurrency(collected)}</span>
                      </span>
                    </TableCell>
                  )}
                  {visibleColumns.has("due") && (
                    <TableCell key="due" className="text-right">
                      {(libera && due <= 0.01) || nienteVenduto ? (
                        <span className="text-xs text-muted-foreground">{libera ? t("Non venduta") : t("Niente di venduto")}</span>
                      ) : (
                      <span className={interna ? "text-muted-foreground" : due > 0 ? "text-allerta-600 dark:text-allerta-400 font-medium" : "text-emerald-600 dark:text-emerald-400"}>
                        {interna ? "—" : formatCurrency(due)}
                      </span>
                      )}
                    </TableCell>
                  )}
                  {visibleColumns.has("next_due") && (
                    <TableCell key="next_due" className={timing.overdueDays && due > 0.01 ? "font-medium text-red-700 dark:text-red-400" : "text-muted-foreground"}>
                      {interna || due <= 0.01 ? "—" : timing.overdueDays ? t("Scaduto da {n} gg", { n: timing.overdueDays }) : timing.nextDate ? format(new Date(`${timing.nextDate}T00:00:00`), "dd/MM/yyyy") : t("Scadenza non indicata")}
                    </TableCell>
                  )}
                  {visibleColumns.has("variableCosts") && (
                    <TableCell key="variableCosts" className="text-right">
                      <span className="flex items-center justify-end gap-2">
                        {spesiPct != null && <Quota perc={spesiPct} titolo={t("{perc} del previsto", { perc: pct(spesiPct) })} barra={variableCosts > (previsto ?? 0) + 0.01 ? "bg-red-500" : "bg-slate-400"} forte={variableCosts > (previsto ?? 0) + 0.01} />}
                        <span className={variableCosts > 0 ? "text-slate-800 dark:text-slate-200" : "text-muted-foreground"}>
                          {costsState === "loading" ? "…" : costsState === "error" ? "—" : formatCurrency(variableCosts)}
                        </span>
                      </span>
                    </TableCell>
                  )}
                  {visibleColumns.has("expected_costs") && (
                    <TableCell key="expected_costs" className="text-right">
                      {costsState !== "ready" || previsto == null ? <span className="text-muted-foreground">{costsState === "loading" ? "…" : "—"}</span>
                        : previsto <= 0 ? <span className="text-xs text-muted-foreground">{t("previsto non indicato")}</span>
                        : <>{previstoParziale && <span className="mr-1.5 text-xs text-orange-700 dark:text-orange-300" title={t("Alcune lavorazioni non hanno ancora il costo previsto: il previsto è più alto di così.")}>{t("previsto parziale")}</span>}{formatCurrency(previsto)}</>}
                    </TableCell>
                  )}
                  {visibleColumns.has("costs_to_go") && (
                    <TableCell key="costs_to_go" className="text-right text-muted-foreground">
                      {costsState === "ready" && previsto != null && previsto > 0 ? formatCurrency(Math.max(0, previsto - variableCosts)) : "—"}
                    </TableCell>
                  )}
                  {visibleColumns.has("avanzamento") && (
                    <TableCell key="avanzamento" className="text-xs">
                      {!haLavorazioni && incassatoPct == null ? <span className="text-muted-foreground">—</span> : (
                        <span className="text-muted-foreground">
                          {haLavorazioni && avanzamento != null ? t("Lavori {perc}", { perc: pct(avanzamento) }) : t("Lavori non pianificati")}
                          {incassatoPct != null && !visibleColumns.has("collected") && <> · {t("Incassato {perc}", { perc: pct(incassatoPct) })}</>}
                          {spesiPct != null && !previstoParziale && !visibleColumns.has("variableCosts") && <> · {t("Spesi {perc}", { perc: pct(spesiPct) })}</>}
                          {costiAvanti ? (
                            <span className="ml-2 font-medium text-red-700" title={t("Hai speso più del previsto rispetto al lavoro fatto: rischio di sforare.")}>● {t("Costi avanti rispetto al lavoro")}</span>
                          ) : incassiIndietro ? (
                            <span className="ml-2 font-medium text-orange-700" title={t("Il lavoro è più avanti degli incassi: stai anticipando i soldi al cliente.")}>● {t("Lavoro avanti, incassi indietro")}</span>
                          ) : null}
                        </span>
                      )}
                    </TableCell>
                  )}
                  {visibleColumns.has("margin") && (
                    <TableCell key="margin" className="text-right">
                      {interna ? <span className="text-muted-foreground">—</span> : costsState !== "ready" ? <span className="text-xs text-muted-foreground">{costsState === "loading" ? t("Verifica margine…") : t("Margine non disponibile")}</span> : marginReliable ? (
                        <span className={`font-medium ${
                          grossMargin < 0 ? "text-destructive" : marginPercent < 20 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
                        }`}>
                          {formatCurrency(grossMargin)} ({pct(marginPercent)})
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                          {t("Costi da completare")}
                        </span>
                      )}
                    </TableCell>
                  )}
                  {visibleColumns.has("earned") && (
                    <TableCell key="earned" className="text-right">
                      {!interna && costsState === "ready" && marginReliable && sulFatto != null ? (
                        <span className={sulFatto < 0 ? "font-medium text-red-700 dark:text-red-400" : "text-muted-foreground"}
                          title={t("Stima: contratto × avanzamento ({n}%) meno i costi registrati. Con i SAL vale la scheda della commessa.", { n: String(Math.round(avanzamento ?? 0)) })}>
                          {t("Stima")} · {formatCurrency(sulFatto)}
                        </span>
                      ) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                  )}
                  {visibleColumns.has("expected_margin") && (
                    <TableCell key="expected_margin" className="text-right">
                      {!interna && costsState === "ready" && marginePrevisto ? (
                        <span className={marginReliable && marginPercent < marginePrevisto.perc - 5 ? "font-medium text-red-700 dark:text-red-400" : "text-muted-foreground"}
                          title={t("Imponibile meno costo previsto nelle lavorazioni. Diventa il margine vero quando i costi sono registrati.")}>
                          {formatCurrency(marginePrevisto.euro)} ({pct(marginePrevisto.perc)})
                        </span>
                      ) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                  )}
                  {visibleColumns.has("deposit") && (
                    <TableCell key="deposit" className="text-right">
                      {interna ? "—" : formatCurrency((order.deposit_amount || 0) + (order.deposit_2_amount || 0))}
                    </TableCell>
                  )}
                  {visibleColumns.has("balance") && (
                    <TableCell key="balance" className="text-right">
                      {interna ? "—" : formatCurrency(order.balance_amount || 0)}
                    </TableCell>
                  )}
                  {visibleColumns.has("salesperson") && (
                    <TableCell key="salesperson" className="text-sm">
                      <span className="block max-w-[140px] truncate" title={(salespeopleMap.get(order.id) || []).join(", ") || undefined}>
                        {(salespeopleMap.get(order.id) || []).join(", ") || "—"}
                      </span>
                    </TableCell>
                  )}
                  {visibleColumns.has("labor") && (
                    <TableCell key="labor" className="text-sm">
                      <span className="block max-w-[140px] truncate" title={(laborMap.get(order.id) || []).join(", ") || undefined}>
                        {(laborMap.get(order.id) || []).join(", ") || "—"}
                      </span>
                    </TableCell>
                  )}
                  {visibleColumns.has("supplier") && (
                    <TableCell key="supplier" className="text-sm">
                      <span className="block max-w-[140px] truncate" title={(supplierMap.get(order.id) || []).join(", ") || undefined}>
                        {(supplierMap.get(order.id) || []).join(", ") || "—"}
                      </span>
                    </TableCell>
                  )}
                  {visibleColumns.has("expected_date") && (
                    <TableCell key="expected_date" className="text-sm text-muted-foreground whitespace-nowrap">
                      {order.expected_date ? format(new Date(order.expected_date), "dd/MM/yyyy") : "—"}
                    </TableCell>
                  )}
                  {visibleColumns.has("warehouse_date") && (
                    <TableCell key="warehouse_date" className="text-sm text-muted-foreground whitespace-nowrap">
                      {order.warehouse_arrival_date ? format(new Date(order.warehouse_arrival_date), "dd/MM/yyyy") : "—"}
                    </TableCell>
                  )}
                  {visibleColumns.has("work_start") && (
                    <TableCell key="work_start" className="text-sm text-muted-foreground whitespace-nowrap">
                      {order.work_start_date ? format(new Date(order.work_start_date), "dd/MM/yyyy") : "—"}
                    </TableCell>
                  )}
                  {visibleColumns.has("work_end") && (
                    <TableCell key="work_end" className="text-sm text-muted-foreground whitespace-nowrap">
                      {order.work_end_date ? format(new Date(order.work_end_date), "dd/MM/yyyy") : "—"}
                    </TableCell>
                  )}
                  {visibleColumns.has("payment_type") && (
                    <TableCell key="payment_type" className="text-sm">
                      {order.payment_type || "—"}
                    </TableCell>
                  )}
                  {visibleColumns.has("payments") && (
                    <TableCell key="payments" className="">
                      {interna ? <span className="text-muted-foreground">—</span> : <Badge className={due <= 0.01 ? "bg-green-100 text-green-800 border-0" : timing.overdueDays ? "bg-red-100 text-red-800 border-0" : "bg-amber-100 text-amber-800 border-0"}>
                        {order.order_type==='appaltatore_lavoro' && order.valorizzazione==='a_misura' && totalIvato<=0 ? t("Da rendicontare · stima nel piano") : totalIvato <= 0 ? t("Importo da definire") : due <= 0.01 ? t("Saldato") : timing.overdueDays ? t("Rate scadute") : t("Da incassare")}
                      </Badge>}
                    </TableCell>
                  )}
                  {visibleColumns.has("pipeline") && <TableCell key="pipeline" className="text-xs">{riferimentiPipeline?.get(order.id) ?? pipelineFallback}</TableCell>}
                  <TableCell key="status">
                    {stato ? (
                      <PillolaStato colore={stato.color}>{stato.fisso ? t(stato.name) : stato.name}</PillolaStato>
                    ) : generale && riga.figlie.length > 0 ? (
                      <StatiFiglie figlie={riga.figlie} mappa={mappaGenerali} />
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  </>, columnOrder)}
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Azioni commessa {codice}", { codice: order.order_code || order.description || "" })}>
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => navigate(`/azienda/ordini/${order.id}`)}>
                          <Eye className="h-4 w-4 mr-2" />{t("Apri")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => apriNuovaScheda(`/azienda/ordini/${order.id}`)}>
                          <ExternalLink className="h-4 w-4 mr-2" />{t("Apri in una nuova scheda")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => navigate(`/azienda/ordini/${order.id}/modifica`)}>
                          <Pencil className="h-4 w-4 mr-2" />{t("Modifica")}
                        </DropdownMenuItem>
                        {onAssegnaPersonale && <DropdownMenuItem onClick={() => onAssegnaPersonale([order.id])}>
                          <Users className="h-4 w-4 mr-2" />{t("Assegna personale")}
                        </DropdownMenuItem>}
                        {canDelete && <DropdownMenuSeparator />}
                        {canDelete &&
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          disabled={isDeleting}
                          onClick={() => setConfirmDelete(order)}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />{t("Elimina")}
                        </DropdownMenuItem>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      </div>{/* end hidden sm:block */}

      {/* Conferma eliminazione unica, pilotata dal menu ⋮ delle righe. */}
      <OrderTrashConfirmDialog open={!!confirmDelete} onOpenChange={v=>!v&&setConfirmDelete(null)} label={confirmDelete?.order_code||confirmDelete?.description} orderId={confirmDelete?.id} companyId={companyId} onConfirm={scollega=>{if(confirmDelete)return onDelete(confirmDelete.id,scollega);}} />
    </Card>
  );
});

/** Generale: «Generale · 5». Commessa dentro una generale: «in C-014». Niente per le commesse normali. */
function SegnoGenerale({ order, mappa, compatto = false }: { order: OrderWithDetails; mappa: MappaGenerali; compatto?: boolean }) {
  const t = useT();
  if (mappa.figliePerGenerale.has(order.id)) {
    const n = mappa.figliePerGenerale.get(order.id) ?? 0;
    return (
      <Badge variant="secondary" className="shrink-0 gap-1 px-1.5 py-0 text-[10px] font-medium" title={n === 1 ? t("Commessa generale con 1 commessa dentro") : t("Commessa generale con {n} commesse dentro", { n })}>
        <Layers className="h-2.5 w-2.5" aria-hidden="true" />
        {compatto ? n : t("Generale · {n}", { n })}
      </Badge>
    );
  }
  const g = mappa.generaleDellaFiglia.get(order.id);
  if (!g) return null;
  return (
    <span className="min-w-0 truncate text-[10px] text-muted-foreground" title={t("Fa parte di {etichetta}", { etichetta: g.etichetta })}>
      {t("in {etichetta}", { etichetta: g.etichetta })}
    </span>
  );
}

/** Generale senza stato suo: gli stati delle commesse dentro, il più frequente in vista e gli altri nel titolo. */
function StatiFiglie({ figlie, mappa }: { figlie: OrderWithDetails[]; mappa: MappaGenerali }) {
  const t = useT();
  const conti = new Map<string, { n: number; colore: string | undefined }>();
  for (const f of figlie) {
    const stato = statoMostrato(f, mappa);
    const nome = stato ? (stato.fisso ? t(stato.name) : stato.name) : t("Senza stato");
    const prima = conti.get(nome);
    conti.set(nome, { n: (prima?.n ?? 0) + 1, colore: stato?.color ?? prima?.colore });
  }
  const ordinati = [...conti.entries()].sort((a, b) => b[1].n - a[1].n);
  const [nome, { n, colore }] = ordinati[0];
  const titolo = ordinati.map(([k, v]) => `${v.n} ${k}`).join(" · ");
  return (
    <span className="inline-flex items-center gap-1 text-xs" title={titolo}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colore ?? "hsl(var(--muted-foreground))" }} aria-hidden="true" />
      <span className="truncate">{n === figlie.length ? t("Tutte: {nome}", { nome }) : `${n} ${nome}`}</span>
      {ordinati.length > 1 && <span className="text-muted-foreground">+{figlie.length - n}</span>}
    </span>
  );
}
