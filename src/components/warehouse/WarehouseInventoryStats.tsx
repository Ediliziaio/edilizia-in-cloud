/**
 * WarehouseInventoryStats — i riquadri dell'inventario.
 *
 * I numeri arrivano dal database (magazzino_riepilogo), sul magazzino scelto.
 * Prima si calcolavano qui su tutti gli articoli di tutti i magazzini, fino a
 * mille, con tre regole diverse per «sotto scorta» e il valore che contava
 * anche le giacenze negative.
 *
 *   - Valore: giacenze positive × costo; se manca il costo lo si dice
 *   - Articoli a stock: con giacenza
 *   - Sotto scorta: disponibile sotto il minimo (come il riordino)
 *   - In arrivo: dagli ordini fornitore aperti
 *   - Senza costo: articoli a stock che falsano il valore
 *   - Arrivata, non fatturata e Bolla e fattura non tornano (L8, 07/12/2026): i due
 *     controlli di L5 (`ddt_arrivate_non_fatturate`, `ddt_discordanze`), di tutta l'azienda,
 *     con il valore in euro. Si aprono sull'elenco dei DDT già filtrato.
 */

import { cn } from "@/lib/utils";
import { AlertTriangle, Euro, FileWarning, Package, Scale, Truck, type LucideIcon } from "lucide-react";

import { formatCurrency } from "@/lib/formatters";
import type { MagazzinoRiepilogo } from "@/hooks/useMagazzinoRiepilogo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type WarehouseInventoryMetricKey =
  | "inventory_value"
  | "stock_items"
  | "low_stock"
  | "incoming_7d"
  | "missing_cost"
  | "non_fatturate"
  | "non_tornano";

/** I due controlli fra bolle e fatture: `null` = chi guarda non ha il permesso di vederli. */
export interface ControlliBolleRiepilogo {
  nonFatturate: { bolle: number; valore: number } | null;
  nonTornano: { righe: number; euro: number } | null;
  isLoading?: boolean;
}

interface Props {
  riepilogo?: MagazzinoRiepilogo;
  isLoading?: boolean;
  canViewCosts?: boolean;
  visibleCards?: WarehouseInventoryMetricKey[];
  /** Se fornito, le card diventano cliccabili e invocano questo handler. */
  onCardClick?: (key: WarehouseInventoryMetricKey) => void;
  /** Card attualmente attiva (evidenziata). */
  activeKey?: WarehouseInventoryMetricKey | null;
  controlli?: ControlliBolleRiepilogo;
}


export default function WarehouseInventoryStats({ riepilogo, visibleCards, onCardClick, activeKey, controlli, isLoading = false, canViewCosts = true }: Props) {
  const t = useT();
  const articoli = (n: number) => (n === 1 ? t("{n} articolo", { n }) : t("{n} articoli", { n }));
  const a = riepilogo?.articoli;
  const arrivo = riepilogo?.in_arrivo;
  const conGiacenza = a?.con_giacenza ?? 0;
  const senzaCosto = a?.senza_costo ?? 0;
  const sottoScorta = a?.sotto_scorta ?? 0;
  const inArrivo = arrivo?.articoli ?? 0;

  const bolle = (n: number) => (n === 1 ? t("{n} bolla", { n }) : t("{n} bolle", { n }));
  const nf = controlli?.nonFatturate ?? null;
  const nt = controlli?.nonTornano ?? null;

  const cards: Array<{ key: WarehouseInventoryMetricKey; label: string; value: string; hint: string; icon: LucideIcon; accent: keyof typeof accentMap; loading?: boolean }> = [
    {
      key: "inventory_value" as const,
      label: t("Valore inventario"),
      value: formatCurrency(Number(a?.valore ?? 0)),
      // un valore con articoli senza costo è un valore per difetto: va detto
      hint: senzaCosto > 0 ? t("{senzaCosto} senza costo", { senzaCosto: articoli(senzaCosto) }) : conGiacenza > 0 ? t("{conGiacenza} a stock", { conGiacenza: articoli(conGiacenza) }) : t("magazzino vuoto"),
      icon: Euro,
      accent: senzaCosto > 0 ? ("amber" as const) : ("blue" as const),
    },
    {
      key: "stock_items" as const,
      label: t("Articoli a stock"),
      value: String(conGiacenza),
      hint: (a?.negativi ?? 0) > 0 ? t("{negativi} con giacenza negativa", { negativi: String(articoli(a!.negativi) ?? "") }) : t("{valore} in anagrafica", { valore: String(articoli(a?.n ?? 0) ?? "") }),
      icon: Package,
      accent: (a?.negativi ?? 0) > 0 ? ("red" as const) : ("primary" as const),
    },
    {
      key: "low_stock" as const,
      label: t("Sotto scorta"),
      value: String(sottoScorta),
      hint: sottoScorta > 0 ? t("disponibile sotto il minimo") : t("tutto ok"),
      icon: AlertTriangle,
      accent: sottoScorta > 0 ? ("amber" as const) : ("emerald" as const),
    },
    {
      key: "incoming_7d" as const,
      label: t("In arrivo"),
      value: String(inArrivo),
      hint: inArrivo > 0 ? t("articoli negli ordini fornitore aperti") : t("Nessun arrivo previsto"),
      icon: Truck,
      accent: "blue" as const,
    },
    {
      key: "missing_cost" as const,
      label: t("Senza costo"),
      value: String(senzaCosto),
      hint: senzaCosto > 0 ? t("falsano il valore") : t("anagrafica ok"),
      icon: Euro,
      accent: senzaCosto > 0 ? ("red" as const) : ("emerald" as const),
    },
    ...(nf ? [{
      key: "non_fatturate" as const,
      label: t("Arrivata, non fatturata"),
      value: nf.valore > 0 ? formatCurrency(nf.valore) : nf.bolle > 0 ? bolle(nf.bolle) : "0",
      hint: nf.bolle > 0 ? t("{bolle} senza fattura oltre i termini", { bolle: bolle(nf.bolle) }) : t("tutto fatturato"),
      icon: FileWarning,
      accent: nf.bolle > 0 ? ("amber" as const) : ("emerald" as const),
      loading: controlli?.isLoading,
    }] : []),
    ...(nt ? [{
      key: "non_tornano" as const,
      label: t("Bolla e fattura non tornano"),
      value: nt.righe > 0 ? formatCurrency(nt.euro) : "0",
      hint: nt.righe > 0 ? (nt.righe === 1 ? t("1 riga da decidere") : t("{n} righe da decidere", { n: nt.righe })) : t("tutto torna"),
      icon: Scale,
      accent: nt.righe > 0 ? ("red" as const) : ("emerald" as const),
      loading: controlli?.isLoading,
    }] : []),
  ];

  const visible = new Set<WarehouseInventoryMetricKey>(
    visibleCards ?? ["inventory_value", "stock_items", "low_stock", "incoming_7d", "non_fatturate", "non_tornano"],
  );

  const mostrate = cards.filter((card) => visible.has(card.key) && (canViewCosts || !["inventory_value", "missing_cost"].includes(card.key)));

  return (
    <div className={cn("grid grid-cols-2 gap-2 sm:gap-3", mostrate.length === 6 ? "md:grid-cols-3 xl:grid-cols-6" :
      mostrate.length === 3 ? "sm:grid-cols-3" : mostrate.length === 5 ? "md:grid-cols-3 xl:grid-cols-5" : "md:grid-cols-4")}>
      {mostrate.map(({ key, loading, ...card }) => (
        <KpiCard
          key={key}
          {...card}
          isLoading={loading ?? (isLoading || !riepilogo)}
          onClick={onCardClick ? () => onCardClick(key) : undefined}
          active={activeKey === key}
        />
      ))}
    </div>
  );
}

const accentMap = {
  primary:"bg-blue-50 text-blue-700", emerald:"bg-emerald-50 text-emerald-700",
  amber:"bg-amber-50 text-amber-700", blue:"bg-sky-50 text-sky-700", red:"bg-red-50 text-red-700",
} as const;

function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  accent,
  onClick,
  active,
  isLoading,
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  accent: keyof typeof accentMap;
  onClick?: () => void;
  active?: boolean;
  isLoading: boolean;
}) {
  const Element = onClick ? "button" : "div";
  return (
    <Element {...(onClick ? { type: "button" as const, onClick, "aria-pressed": !!active,
        disabled: isLoading, "aria-label": isLoading ? label : label + " " + value } : {})}
      aria-busy={isLoading} title={isLoading ? undefined : hint}
      className={cn("group flex min-w-0 flex-col items-start gap-1 rounded-xl border bg-card p-3 text-left shadow-sm",
        onClick && "transition-colors hover:border-blue-400 focus-visible:ring-2",
        active && "border-blue-600 bg-blue-50/60 ring-1 ring-blue-600 dark:bg-blue-950")}>
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", accentMap[accent])}><Icon className="size-4" aria-hidden /></span>{label}
      </span>
      <strong className={cn("max-w-full break-words font-bold tabular-nums tracking-tight",value.length > 10 ? "text-lg" : "text-xl")}>{isLoading ? <span role="status" aria-label={label}>—</span> : value}</strong>
      {!isLoading && <span className="text-xs leading-4 text-muted-foreground">{hint}</span>}
    </Element>
  );
}
