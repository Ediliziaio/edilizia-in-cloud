import { memo } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { CalendarDays, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// Dal 23/12/2026 il periodo dei cruscotti è uno solo (`usePeriodoCruscotti`, nella cornice): questi
// tipi restano qui perché li usa soltanto questo componente.
type CruscottoDatePreset = "today" | "yesterday" | "last7" | "last30" | "month" | "quarter" | "custom";
interface CruscottoFiltersState { datePreset: CruscottoDatePreset; dateFrom: Date; dateTo: Date }

interface Props {
  filters: CruscottoFiltersState;
  onUpdate: (partial: Partial<CruscottoFiltersState>) => void;
  compact?: boolean;
  className?: string;
}

const DATE_PRESETS: { value: CruscottoDatePreset; label: string }[] = [
  { value: "today", label: "Oggi" },
  { value: "yesterday", label: "Ieri" },
  { value: "last7", label: "7 giorni" },
  { value: "last30", label: "30 giorni" },
  { value: "month", label: "Mese" },
  { value: "quarter", label: "90 giorni" },
  { value: "custom", label: "Personalizzato" },
];

export const CruscottoFilters = memo(function CruscottoFilters({ filters, onUpdate, compact, className }: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-2", compact ? "py-1.5" : "py-3", className)}>
      <Filter className="h-4 w-4 text-muted-foreground shrink-0" />

      <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-lg border bg-card p-1 scrollbar-none">
        {DATE_PRESETS.map(p => (
          <Button
            key={p.value}
            aria-pressed={filters.datePreset === p.value}
            variant={filters.datePreset === p.value ? "scelta" : "ghost"}
            size="sm"
            className="h-7 shrink-0 px-2.5 text-xs"
            onClick={() => onUpdate({ datePreset: p.value })}
          >
            {t(p.label)}
          </Button>
        ))}
      </div>

      {filters.datePreset === "custom" && (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" aria-label={t("Intervallo personalizzato: dal {dateFrom} al {dateTo}", { dateFrom: format(filters.dateFrom, "dd MMM yyyy", { locale: dateFnsCampo() }), dateTo: format(filters.dateTo, "dd MMM yyyy", { locale: dateFnsCampo() }) })}>
              <CalendarDays className="h-3.5 w-3.5" />
              {format(filters.dateFrom, "dd MMM", { locale: dateFnsCampo() })} – {format(filters.dateTo, "dd MMM", { locale: dateFnsCampo() })}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="max-h-[var(--radix-popover-content-available-height)] w-auto overflow-y-auto p-0" align="start">
            <Calendar
              mode="range"
              selected={{ from: filters.dateFrom, to: filters.dateTo }}
              onSelect={(range) => {
                if (range?.from) onUpdate({ dateFrom: range.from, dateTo: range.to || range.from });
              }}
              locale={dateFnsCampo()}
              numberOfMonths={isMobile ? 1 : 2}
              className="pointer-events-auto"
            />
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
});
