import { createElement, memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { getCatalogItem } from "@/lib/flow-node-catalog";
import { getTriggerIcon } from "./nodeIcons";
import { AlertTriangle, Plus } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function TriggerNodeComponent({ data, selected }: NodeProps) {
  const t = useT();
  const catalog = getCatalogItem(data.itemId as string);
  const isEmpty = !data.itemId;

  // Empty state — dashed card
  if (isEmpty) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={t("Scegli da cosa parte il flusso")}
        onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); (data as any).onOpenCatalog?.(); } }}
        onClick={() => (data as any).onOpenCatalog?.()}
        className={`w-[300px] rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 px-5 py-5 cursor-pointer transition-colors hover:border-primary/70 hover:bg-primary/10 ${selected ? "ring-2 ring-primary shadow-lg" : ""}`}
      >
        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="rounded-full bg-primary/10 p-2 text-primary/70">
            <Plus className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-primary/80">{t("Scegli da cosa parte il flusso")}</p>
          <p className="max-w-[200px] text-[11px] leading-tight text-muted-foreground">
            {t("Scegli l'evento che avvia l'automazione (es. nuovo contatto, preventivo accettato…)")}
          </p>
        </div>
        <Handle type="source" position={Position.Bottom} className="!bg-primary !w-3 !h-3 !border-2 !border-background" />
      </div>
    );
  }

  // Populated state
  const icon = createElement(getTriggerIcon(data.itemId as string), { className: "h-4 w-4" });

  return (
    <div className="relative group w-[300px]">
      <div
        className={`w-full rounded-xl border-2 bg-card shadow-sm transition-shadow duration-150 hover:shadow-md border-emerald-400 dark:border-emerald-600 ${selected && !data.hasError && !data.hasWarning ? "ring-2 ring-primary ring-offset-1 shadow-lg" : ""} ${data.hasError ? "!border-destructive ring-1 ring-destructive" : data.hasWarning ? "!border-amber-500 ring-1 ring-amber-300" : ""}`}
      >
        {/* Colored header bar */}
        <div className="flex items-center gap-2 rounded-t-[10px] bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5">
          <div className="rounded-lg bg-emerald-100 dark:bg-emerald-900/60 p-1.5 text-emerald-600 dark:text-emerald-400">
            {icon}
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
            {t("Partenza")}
          </span>
        </div>
        {/* Body */}
        <div className="px-4 py-3">
          <p className="truncate text-sm font-medium text-foreground">
            {(data.label as string) || (catalog?.label ? t(catalog.label) : t("Partenza"))}
          </p>
          {!data.validationMessage && catalog?.description && (
            <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground line-clamp-2">
              {t(catalog.description)}
            </p>
          )}
          {(data.hasError || data.hasWarning) && (
            <p className={`mt-1.5 flex items-center gap-1 text-[10px] font-medium ${data.hasError ? "text-destructive" : "text-amber-600"}`}>
              <AlertTriangle className="h-3 w-3" />
              <span className="line-clamp-2 text-[11px]" title={data.validationMessage as string | undefined}>
                {(data.validationMessage as string) || t("Da verificare")}
              </span>
            </p>
          )}
        </div>
        <Handle type="target" position={Position.Top} className="!bg-emerald-500 !w-3 !h-3 !border-2 !border-background !opacity-0" />
        <Handle type="source" position={Position.Bottom} className="!bg-emerald-500 !w-3 !h-3 !border-2 !border-background" />
      </div>

      {/* "+" button on right side — add parallel trigger */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          (data as any).onAddTrigger?.();
        }}
        className="absolute -right-8 top-1/2 -translate-y-1/2 opacity-100 transition-opacity flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white shadow-md border-2 border-background"
        aria-label={t("Aggiungi un'altra partenza")}
        title={t("Aggiungi un'altra partenza")}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export const TriggerNode = memo(TriggerNodeComponent);
