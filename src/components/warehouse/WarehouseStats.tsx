/**
 * WarehouseStats — KPI cards per modalità Workflow ordini.
 *
 * Cards CLICCABILI: ognuna applica il filtro corrispondente (toggle on/off).
 * Elimina la duplicazione tra KPI cards e pill quick filter sotto.
 *
 * Cards: In Ritardo · In Magazzino · In Transito · Da Ordinare.
 */


import { WarehouseMetrics, type WarehouseMetricCard } from "./WarehouseMetric";
import { formatCurrency } from "@/lib/formatters";
import type { OrderItemStatus } from "@/types/warehouse";
import type { MagazzinoRiepilogo } from "@/hooks/useMagazzinoRiepilogo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type WarehouseStatsFilter =
  | { kind: "all" }
  | { kind: "quick"; value: "overdue" }
  | { kind: "status"; value: OrderItemStatus };

export type WarehouseOrderMetricKey = "overdue" | "in_magazzino" | "ordinato" | "da_ordinare";

interface WarehouseStatsProps {
  /**
   * I conteggi su tutte le righe di commessa dell'azienda (e del magazzino
   * scelto), dal database. Prima si contavano le 50 righe della pagina
   * mostrata, già filtrate: cliccando un riquadro gli altri andavano a zero.
   */
  riepilogo?: MagazzinoRiepilogo["righe"];
  /** Stato corrente del filter (da Warehouse.tsx: status o quick filter). */
  activeFilter: WarehouseStatsFilter;
  /** Click su una KPI card → applica filtro (o lo rimuove se già attivo). */
  onCardClick: (next: WarehouseStatsFilter) => void;
  visibleCards?: WarehouseOrderMetricKey[];
  isLoading?: boolean;
  canViewCosts?: boolean;
  /** Altri numeri scelti dall'azienda (giacenza di singoli materiali). */
  altri?: WarehouseMetricCard[];
}

/** Determina se un certo filtro è attualmente attivo (per highlight visivo). */
function isFilterActive(active: WarehouseStatsFilter, candidate: WarehouseStatsFilter): boolean {
  if (active.kind === "all" && candidate.kind === "all") return true;
  if (active.kind === "quick" && candidate.kind === "quick") return active.value === candidate.value;
  if (active.kind === "status" && candidate.kind === "status") return active.value === candidate.value;
  return false;
}

const vuoto = { count: 0, orders: 0, value: 0 };
const da = (c?: { n: number; commesse: number; valore?: number }) =>
  c ? { count: c.n, orders: c.commesse, value: Number(c.valore ?? 0) } : vuoto;

export default function WarehouseStats({ riepilogo, activeFilter, onCardClick, visibleCards, isLoading = false, canViewCosts = true, altri }: WarehouseStatsProps) {
  const t = useT();
  const commesse = (n: number) => (n === 1 ? t("{n} commessa", { n }) : t("{n} commesse", { n }));
  const stats = {
    overdue: da(riepilogo?.in_ritardo),
    inMagazzino: da(riepilogo?.in_magazzino),
    ordinati: da(riepilogo?.ordinato),
    daOrdinare: da(riepilogo?.da_ordinare),
  };

  /** Toggle: se la card è già il filtro attivo → reset a "all", altrimenti applica. */
  const handleClick = (candidate: WarehouseStatsFilter) => {
    onCardClick(isFilterActive(activeFilter, candidate) ? { kind: "all" } : candidate);
  };

  const visible = new Set<WarehouseOrderMetricKey>(
    visibleCards ?? ["overdue", "in_magazzino", "ordinato", "da_ordinare"],
  );

  const valore = (s: { count: number; orders: number; value: number }, vuoto: string) =>
    s.count > 0 ? `${commesse(s.orders)}${canViewCosts ? ` · ${formatCurrency(s.value)}` : ""}` : vuoto;
  const filtro = (candidate: WarehouseStatsFilter) => ({
    isLoading: isLoading || !riepilogo,
    active: isFilterActive(activeFilter, candidate),
    onClick: () => handleClick(candidate),
  });
  const cards: Array<WarehouseMetricCard & { key: WarehouseOrderMetricKey }> = [
    { key: "overdue", label: t("In Ritardo"), value: stats.overdue.count, accent: "red", hint: stats.overdue.count > 0 ? t("{commesse} · scaduti", { commesse: commesse(stats.overdue.orders) }) : t("nessun ritardo"), ...filtro({ kind: "quick", value: "overdue" }) },
    { key: "in_magazzino", label: t("In Magazzino"), value: stats.inMagazzino.count, accent: "emerald", hint: valore(stats.inMagazzino, t("nessuna riga pronta")), ...filtro({ kind: "status", value: "in_magazzino" }) },
    { key: "ordinato", label: t("In Transito"), value: stats.ordinati.count, accent: "blue", hint: valore(stats.ordinati, t("nessun arrivo")), ...filtro({ kind: "status", value: "ordinato" }) },
    { key: "da_ordinare", label: t("Da Ordinare"), value: stats.daOrdinare.count, accent: "amber", hint: valore(stats.daOrdinare, t("lista vuota")), ...filtro({ kind: "status", value: "da_ordinare" }) },
  ];
  return <WarehouseMetrics cards={[...cards.filter((card) => visible.has(card.key)), ...(altri ?? [])]} />;
}
