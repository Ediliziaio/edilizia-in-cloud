import { Button } from "@/components/ui/button";
import { X, FilterX } from "lucide-react";

interface ActiveFilter {
  key: string;
  label: string;
  value: string;
  onClear: () => void;
}

interface CompanyActiveFiltersProps {
  filters: ActiveFilter[];
  totalCount: number | null;
  filteredCount: number | null;
  onClearAll: () => void;
}

export function CompanyActiveFilters({ filters, totalCount, filteredCount, onClearAll }: CompanyActiveFiltersProps) {
  const activeFilters = filters.filter((f) => f.value !== "all" && f.value !== "");

  return (
    <>
      <span className="text-xs font-medium text-muted-foreground">
        {filteredCount === null ? "Risultati in aggiornamento" : totalCount === null ? `${filteredCount} aziende nei risultati` : `${filteredCount} di ${totalCount} aziende`}
      </span>
      {activeFilters.map((filter) => (
        <span
          key={filter.key}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 pl-2.5 pr-1 text-xs text-blue-900"
        >
          <span className="text-blue-700">{filter.label}:</span>
          <span className="font-medium">{filter.value}</span>
          <button
            type="button"
            aria-label={`Rimuovi filtro ${filter.label}: ${filter.value}`}
            onClick={filter.onClear}
            className="ml-0.5 rounded-full p-0.5 hover:bg-blue-200 transition-colors"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {activeFilters.length > 1 && (
        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-muted-foreground" onClick={onClearAll}>
          <FilterX className="h-3 w-3" /> Rimuovi tutti
        </Button>
      )}
    </>
  );
}
