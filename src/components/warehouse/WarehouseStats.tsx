/**
 * WarehouseStats — KPI cards per modalità Workflow ordini.
 *
 * Cards CLICCABILI: ognuna applica il filtro corrispondente (toggle on/off).
 * Elimina la duplicazione tra KPI cards e pill quick filter sotto.
 *
 * Cards: In ritardo · In magazzino · In transito · Da ordinare.
 */

import { Package, ShoppingCart, Truck, AlertOctagon } from "lucide-react";
import { WarehouseMetric } from "./WarehouseMetric";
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

export default function WarehouseStats({ riepilogo, activeFilter, onCardClick, visibleCards, isLoading = false, canViewCosts = true }: WarehouseStatsProps) {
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

  if (!visible.size) return null;
  return (
    <div className="warehouse-metrics">
      {/* In Ritardo */}
      {visible.has("overdue") && (
        <WarehouseMetric
          isLoading={isLoading || !riepilogo}
          active={isFilterActive(activeFilter, { kind: "quick", value: "overdue" })}
          onClick={() => handleClick({ kind: "quick", value: "overdue" })}
          accent={stats.overdue.count > 0 ? "red" : "muted"}
          label={t("In ritardo")}
          icon={AlertOctagon}
          value={stats.overdue.count}
          hint={stats.overdue.count > 0 ? t("{commesse} · scaduti", { commesse: commesse(stats.overdue.orders) }) : t("nessun ritardo")}
        />
      )}

      {/* In Magazzino */}
      {visible.has("in_magazzino") && (
        <WarehouseMetric
          isLoading={isLoading || !riepilogo}
          active={isFilterActive(activeFilter, { kind: "status", value: "in_magazzino" })}
          onClick={() => handleClick({ kind: "status", value: "in_magazzino" })}
          accent="emerald"
          label={t("In magazzino")}
          icon={Package}
          value={stats.inMagazzino.count}
          hint={
            stats.inMagazzino.count > 0
              ? `${commesse(stats.inMagazzino.orders)}${canViewCosts ? ` · ${formatCurrency(stats.inMagazzino.value)}` : ""}`
              : t("nessuna riga pronta")
          }
        />
      )}

      {/* In Transito */}
      {visible.has("ordinato") && (
        <WarehouseMetric
          isLoading={isLoading || !riepilogo}
          active={isFilterActive(activeFilter, { kind: "status", value: "ordinato" })}
          onClick={() => handleClick({ kind: "status", value: "ordinato" })}
          accent="blue"
          label={t("In transito")}
          icon={Truck}
          value={stats.ordinati.count}
          hint={
            stats.ordinati.count > 0
              ? `${commesse(stats.ordinati.orders)}${canViewCosts ? ` · ${formatCurrency(stats.ordinati.value)}` : ""}`
              : t("nessun arrivo")
          }
        />
      )}

      {/* Da Ordinare */}
      {visible.has("da_ordinare") && (
        <WarehouseMetric
          isLoading={isLoading || !riepilogo}
          active={isFilterActive(activeFilter, { kind: "status", value: "da_ordinare" })}
          onClick={() => handleClick({ kind: "status", value: "da_ordinare" })}
          accent={stats.daOrdinare.count > 0 ? "amber" : "muted"}
          label={t("Da ordinare")}
          icon={ShoppingCart}
          value={stats.daOrdinare.count}
          hint={
            stats.daOrdinare.count > 0
              ? `${commesse(stats.daOrdinare.orders)}${canViewCosts ? ` · ${formatCurrency(stats.daOrdinare.value)}` : ""}`
              : t("lista vuota")
          }
        />
      )}
    </div>
  );
}
