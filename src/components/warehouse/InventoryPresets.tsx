import { INVENTORY_METRIC_LABELS } from "@/lib/magazzino/filtriInventario";
import { ClipboardList, Warehouse } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { WarehouseInventoryMetricKey } from "./WarehouseInventoryStats";

const physical: WarehouseInventoryMetricKey[] = ["stock_items", "low_stock", "incoming_7d"];

export function InventoryPresets({ permitted, selected, onChange }: {
  permitted: WarehouseInventoryMetricKey[];
  selected: WarehouseInventoryMetricKey[];
  onChange: (keys: WarehouseInventoryMetricKey[]) => void;
}) {
  const t = useT();
  const stock = permitted.filter(key => physical.includes(key));
  if (stock.length === permitted.length) return null;
  const options = [
    { label: t("Magazzino"), icon: Warehouse, keys: stock },
    { label: t("Ufficio"), icon: ClipboardList, keys: permitted },
  ];
  return (
    <div role="group" aria-label={t("Inventario")} className="grid gap-2 sm:grid-cols-2">
      {options.map(({ label, icon: Icon, keys }) => {
        const active = permitted.every(key => selected.includes(key) === keys.includes(key));
        return (
          <button type="button" key={label} aria-pressed={active} onClick={() => onChange(keys)}
            className="rounded-lg border p-3 text-left hover:bg-muted aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300">
            <span className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4" aria-hidden />{label}</span>
            <span className="mt-1 block text-xs leading-5">{keys.map(key => t(INVENTORY_METRIC_LABELS[key])).join(" · ")}</span>
          </button>
        );
      })}
    </div>
  );
}
