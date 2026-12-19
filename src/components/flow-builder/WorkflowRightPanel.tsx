import { useState } from "react";
import { X, Search, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { type CatalogItem } from "@/lib/flow-node-catalog";
import { FlowBuilderConfigPanel } from "./FlowBuilderConfigPanel";
import { TriggerCatalogList } from "./catalog/TriggerCatalogList";
import { ActionCatalogList } from "./catalog/ActionCatalogList";
import type { Node } from "@xyflow/react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type PanelMode = "catalog" | "config";
type CatalogTab = "trigger" | "action" | "condition";
type CatalogContext = "trigger" | "action";

interface WorkflowRightPanelProps {
  mode: PanelMode;
  catalogTab: CatalogTab;
  catalogContext: CatalogContext;
  onCatalogTabChange: (tab: CatalogTab) => void;
  selectedNode: Node | null;
  onUpdateData: (nodeId: string, data: Record<string, any>) => void;
  onDelete: (nodeId: string) => void;
  onClose: () => void;
  onSave?: () => void;
  onDragStart: (item: CatalogItem) => void;
  onSelectItem?: (item: CatalogItem) => void;
  companyId?: string;
  flowId?: string;
  triggerItemId?: string;
  isAdmin?: boolean;
}

export function WorkflowRightPanel({
  mode,
  catalogTab,
  catalogContext,
  onCatalogTabChange,
  selectedNode,
  onUpdateData,
  onDelete,
  onClose,
  onSave,
  onDragStart,
  onSelectItem,
  companyId,
  flowId,
  triggerItemId,
  isAdmin = false,
}: WorkflowRightPanelProps) {
  if (mode === "config" && selectedNode) {
    return (
      <FlowBuilderConfigPanel
        // key per nodo: senza, lo stato interno (isDirty, form) restava
        // appeso al nodo precedente cambiando selezione.
        key={selectedNode.id}
        selectedNode={selectedNode}
        onUpdateData={onUpdateData}
        onDelete={onDelete}
        onClose={onClose}
        onSave={onSave}
        companyId={companyId}
        flowId={flowId}
        triggerItemId={triggerItemId}
      />
    );
  }

  return (
    <CatalogPanel
      key={catalogContext}
      catalogTab={catalogTab}
      catalogContext={catalogContext}
      onCatalogTabChange={onCatalogTabChange}
      onClose={onClose}
      onDragStart={onDragStart}
      onSelectItem={onSelectItem}
      isAdmin={isAdmin}
      companyId={companyId}
    />
  );
}

// Build visible tabs based on context
const TRIGGER_TABS: { key: CatalogTab; label: string }[] = [
  { key: "trigger", label: "Partenza" },
];

const ACTION_TABS: { key: CatalogTab; label: string }[] = [
  { key: "action", label: "Azioni" },
  { key: "condition", label: "Condizioni" },
];

function CatalogPanel({
  catalogTab,
  catalogContext,
  onCatalogTabChange,
  onClose,
  onDragStart,
  onSelectItem,
  isAdmin = false,
  companyId,
}: {
  catalogTab: CatalogTab;
  catalogContext: CatalogContext;
  onCatalogTabChange: (tab: CatalogTab) => void;
  onClose: () => void;
  onDragStart: (item: CatalogItem) => void;
  onSelectItem?: (item: CatalogItem) => void;
  isAdmin?: boolean;
  companyId?: string;
}) {
  const tr = useT();
  const [search, setSearch] = useState("");

  const visibleTabs = catalogContext === "trigger" ? TRIGGER_TABS : ACTION_TABS;

  // Ensure current tab is valid for context
  const effectiveTab = visibleTabs.some(t => t.key === catalogTab) ? catalogTab : visibleTabs[0].key;

  const handleSelect = (item: CatalogItem) => {
    onSelectItem?.(item);
  };

  const headerLabel = catalogContext === "trigger"
    ? tr("Scegli da cosa parte")
    : effectiveTab === "condition"
      ? tr("Aggiungi Condizione")
      : tr("Aggiungi Azione");

  return (
    <div className="flex h-full w-[380px] flex-col border-l bg-background max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full max-md:border-l-0 max-md:shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">{headerLabel}</span>
        </div>
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onClose} aria-label={tr("Chiudi catalogo")}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Search */}
      <div className="p-3 pb-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder={catalogContext === "trigger" ? tr("Cerca un evento di avvio…") : tr("Cerca un’azione o una condizione…")}
            aria-label={tr("Cerca nel catalogo")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={event => {
              if (search && event.key === "Escape") {
                event.stopPropagation();
                setSearch("");
              }
            }}
            className="h-8 pl-8 pr-9 text-xs"
          />
          {search && <button type="button" aria-label={tr("Azzera")}
            className="absolute inset-y-0 right-0 px-2" onClick={() => setSearch("")}>
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>

      {/* Catalog type tabs — only show if more than 1 */}
      {visibleTabs.length > 1 && (
        <div className="flex border-b">
          {visibleTabs.map((tab) => (
            <button
              key={tab.key}
              aria-pressed={effectiveTab === tab.key}
              onClick={() => onCatalogTabChange(tab.key)}
              className={cn(
                "flex-1 py-2 text-xs font-semibold transition-colors",
                effectiveTab === tab.key
                  ? "border-b-2 border-primary text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tr(tab.label)}
            </button>
          ))}
        </div>
      )}

      {/* Items */}
      <ScrollArea key={effectiveTab + search.trim()} className="min-h-0 flex-1">
        {effectiveTab === "trigger" && (
          <TriggerCatalogList search={search} onSelect={handleSelect} onDragStart={onDragStart} isAdmin={isAdmin} companyId={companyId} />
        )}
        {(effectiveTab === "action" || effectiveTab === "condition") && (
          <ActionCatalogList
            search={search}
            onSelect={handleSelect}
            onDragStart={onDragStart}
            includeConditions={true}
            onlyConditions={effectiveTab === "condition"}
            isAdmin={isAdmin}
            companyId={companyId}
          />
        )}
      </ScrollArea>
    </div>
  );
}
