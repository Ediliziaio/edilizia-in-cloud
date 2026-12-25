import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Plus } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PUNTO, SchedaPasso } from "./SchedaPasso";

type DatiPartenza = { itemId?: string; onOpenCatalog?: () => void; onAddTrigger?: () => void };

export const TriggerNode = memo(function TriggerNode({ data, selected }: NodeProps) {
  const t = useT();
  const dati = data as DatiPartenza;
  if (!dati.itemId) {
    return (
      <div className="w-[300px]">
        <button type="button" onClick={(e) => { e.stopPropagation(); dati.onOpenCatalog?.(); }}
          className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-primary/50 bg-card px-3 py-3 text-left transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Plus className="h-5 w-5" /></span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{t("Scegli da cosa parte")}</span>
            <span className="block text-xs text-muted-foreground">{t("Per esempio: nuovo contatto, preventivo senza risposta")}</span>
          </span>
        </button>
        <Handle type="source" position={Position.Bottom} className={PUNTO} />
      </div>
    );
  }
  return (
    <div className="relative w-[300px]">
      <SchedaPasso data={data} selected={selected} tipo="trigger" colore={{ iconBg: "bg-emerald-100 dark:bg-emerald-900/40", text: "text-emerald-700 dark:text-emerald-400" }} />
      <button type="button" onClick={(e) => { e.stopPropagation(); dati.onAddTrigger?.(); }}
        aria-label={t("Aggiungi un'altra partenza")} title={t("Aggiungi un'altra partenza")}
        className="nodrag absolute -right-9 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
});
