import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { memo } from "react";
import { ChevronRight } from "lucide-react";
import { getNodeIcon } from "@/components/flow-builder/nodes/nodeIcons";
import { getCategoryColor } from "@/components/flow-builder/nodes/nodeStyles";
import { nomeVoce } from "./nomiPassi";
import type { CatalogItem } from "@/lib/flow-node-catalog";

interface CatalogItemRowProps {
  item: CatalogItem;
  onSelect: (item: CatalogItem) => void;
  onDragStart: (item: CatalogItem) => void;
}

export const CatalogItemRow = memo(function CatalogItemRow({ item, onSelect, onDragStart }: CatalogItemRowProps) {
  const tr = useT();
  const Icon = getNodeIcon(item.id, item.kind);
  const colors = getCategoryColor(item.category);

  return (
    <button
      type="button"
      title={tr(item.description || nomeVoce(item.id))}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("application/flow-node", JSON.stringify(item));
        e.dataTransfer.effectAllowed = "move";
        onDragStart(item);
      }}
      onClick={() => onSelect(item)}
      className="w-full flex items-center gap-2.5 px-3 pl-4 py-2 hover:bg-accent/50 transition-colors group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-grab active:cursor-grabbing"
    >
      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${colors.iconBg}`}>
        <Icon className={`h-3.5 w-3.5 ${colors.text}`} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate text-foreground group-hover:text-primary">
          {tr(nomeVoce(item.id))}
        </p>
        {item.description && (
          <p className="text-[11px] leading-4 text-muted-foreground line-clamp-2 group-focus-visible:line-clamp-none">{tr(item.description)}</p>
        )}
      </div>
      <ChevronRight className="h-3 w-3 text-muted-foreground/50 group-hover:text-primary shrink-0" />
    </button>
  );
});
