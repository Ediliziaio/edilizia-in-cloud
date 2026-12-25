import { useState } from "react";
import { Search, X } from "lucide-react";
import type { Node } from "@xyflow/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CatalogItem } from "@/lib/flow-node-catalog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ActionCatalogList } from "./catalog/ActionCatalogList";
import { TriggerCatalogList } from "./catalog/TriggerCatalogList";
import { FlowBuilderConfigPanel, PANNELLO } from "./FlowBuilderConfigPanel";
import type { WorkflowError } from "./panels/WorkflowErrorsPanel";

interface WorkflowRightPanelProps {
  mode: "catalog" | "config";
  catalogContext: "trigger" | "action";
  /** Dove finisce il passo scelto: «Dopo «Invia email», strada Sì». */
  dove?: string;
  selectedNode: Node | null;
  onUpdateData: (nodeId: string, data: Record<string, any>) => void;
  onDelete: (nodeId: string) => void;
  onDuplicate?: (nodeId: string) => void;
  onMoveUp?: (nodeId: string) => void;
  onMoveDown?: (nodeId: string) => void;
  onAddAfter?: (nodeId: string) => void;
  onClose: () => void;
  onSelectItem: (item: CatalogItem) => void;
  problemi?: WorkflowError[];
  companyId?: string;
  flowId?: string;
  triggerItemId?: string;
  isAdmin?: boolean;
}

export function WorkflowRightPanel({ mode, catalogContext, dove, selectedNode, onSelectItem, isAdmin = false, problemi = [], ...resto }: WorkflowRightPanelProps) {
  if (mode === "config" && selectedNode) {
    // key: lo stato dei campi non deve restare appeso al passo di prima.
    return <FlowBuilderConfigPanel key={selectedNode.id} selectedNode={selectedNode} problemi={problemi} {...resto} />;
  }
  return <CatalogPanel key={catalogContext} partenza={catalogContext === "trigger"} dove={dove} onClose={resto.onClose} onSelectItem={onSelectItem} isAdmin={isAdmin} companyId={resto.companyId} />;
}

const niente = () => {};

function CatalogPanel({ partenza, dove, onClose, onSelectItem, isAdmin, companyId }: {
  partenza: boolean; dove?: string; onClose: () => void; onSelectItem: (item: CatalogItem) => void; isAdmin: boolean; companyId?: string;
}) {
  const tr = useT();
  const [search, setSearch] = useState("");
  const Elenco = partenza ? TriggerCatalogList : ActionCatalogList;
  return (
    <aside aria-label={partenza ? tr("Scegli da cosa parte") : tr("Aggiungi un passo")} className={PANNELLO}>
      <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{partenza ? tr("Scegli da cosa parte") : tr("Aggiungi un passo")}</h2>
          {!partenza && dove && <p className="break-words text-xs text-muted-foreground">{dove}</p>}
        </div>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onClose} aria-label={tr("Chiudi catalogo")}><X className="h-4 w-4" /></Button>
      </div>
      <div className="relative m-3 mb-2">
        <Search aria-hidden="true" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          autoFocus
          placeholder={partenza ? tr("Cosa deve succedere? Es. nuovo contatto") : tr("Cosa vuoi fare? Es. messaggio, attesa")}
          aria-label={tr("Cerca nel catalogo")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (search && e.key === "Escape") { e.stopPropagation(); setSearch(""); } }}
          className="h-9 pl-9 pr-9 text-sm"
        />
        {search && <button type="button" aria-label={tr("Azzera")} className="absolute inset-y-0 right-0 px-2.5" onClick={() => setSearch("")}><X className="h-4 w-4" /></button>}
      </div>
      <div key={search.trim()} className="min-h-0 flex-1 overflow-y-auto">
        <Elenco search={search} onSelect={onSelectItem} onDragStart={niente} isAdmin={isAdmin} companyId={companyId} />
      </div>
    </aside>
  );
}
