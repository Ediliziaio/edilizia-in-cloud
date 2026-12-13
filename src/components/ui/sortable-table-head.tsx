import { ArrowUp, ArrowDown, ArrowUpDown, Info } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { SortConfig } from "@/hooks/useTableSort";

interface SortableTableHeadProps {
  column: string;
  label: string;
  sortConfig: SortConfig | null;
  onSort: (column: string) => void;
  className?: string;
  /** Spiegazione in una riga di cosa c'è nella colonna: compare passando sulla «i». */
  info?: string;
}

export function SortableTableHead({ column, label, sortConfig, onSort, className, info }: SortableTableHeadProps) {
  const isActive = sortConfig?.column === column;
  const Icon = isActive
    ? sortConfig.direction === "asc" ? ArrowUp : ArrowDown
    : ArrowUpDown;

  const justifyClass = className?.includes("text-right")
    ? "justify-end"
    : className?.includes("text-center")
    ? "justify-center"
    : "justify-start";

  return (
    <TableHead
      className={cn("cursor-pointer select-none hover:bg-muted/50 transition-colors", className)}
      onClick={() => onSort(column)}
    >
      <div className={cn("flex items-center gap-1", justifyClass)}>
        <span>{label}</span>
        {info && (
          <span title={info} aria-label={info} role="img" onClick={(e) => e.stopPropagation()} className="inline-flex cursor-help">
            <Info className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </span>
        )}
        <Icon className={cn("h-3.5 w-3.5 shrink-0", isActive ? "text-foreground" : "text-muted-foreground/50")} />
      </div>
    </TableHead>
  );
}
