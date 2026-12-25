import { Warehouse } from "lucide-react";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type WarehouseAccent = "primary" | "emerald" | "blue" | "amber" | "red" | "muted";

export interface WarehouseMetricCard {
  key: string;
  label: string;
  value: string | number;
  hint: string;
  accent: WarehouseAccent;
  onClick?: () => void;
  active?: boolean;
  isLoading?: boolean;
}

const daFare = (card: WarehouseMetricCard) => (card.accent === "red" || card.accent === "amber") && !/^0(,0+)?(\s*€)?$/.test(String(card.value));

/** I numeri del magazzino su una riga, come nelle altre pagine (23/12/2026: erano riquadri alti 72px). */
export function WarehouseMetrics({ cards }: { cards: WarehouseMetricCard[] }) {
  const t = useT();
  const telefono = useIsMobile(640);
  if (!cards.length) return null;
  if (telefono) return <KpiMobili voci={cards.map((c) => ({ label: c.label, valore: c.isLoading ? "—" : String(c.value), onClick: c.onClick, attivo: c.active, tono: daFare(c) ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]" }))} />;
  return (
    <OperationalSummary compatto fascia label={t("Riepilogo magazzino")} title={t("Riepilogo")} icon={Warehouse}>
      {/* In attesa niente suggerimento: «tutto ok» letto prima dei dati sarebbe una bugia. */}
      {cards.map(({ key, accent, hint, ...card }) => <OperationalSummaryMetric key={key} tone={accent} hint={card.isLoading ? undefined : hint} {...card} />)}
    </OperationalSummary>
  );
}
