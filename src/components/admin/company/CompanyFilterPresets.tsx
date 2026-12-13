import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Clock, X, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FilterPreset {
  key: string;
  label: string;
  icon: typeof Clock;
  description: string;
  color: string;
  count: number;
  apply: () => void;
}

interface CompanyFilterPresetsProps {
  activePreset: string | null;
  onClearPreset: () => void;
  presets: FilterPreset[];
}

export function CompanyFilterPresets({ activePreset, onClearPreset, presets }: CompanyFilterPresetsProps) {
  const [expanded, setExpanded] = useState(false);
  const available = presets.filter(preset => preset.count > 0 || preset.key === activePreset);
  const visiblePresets = available.filter((preset, index) => expanded || index < 4 || preset.key === activePreset);
  const remaining = available.length - visiblePresets.length;
  if (visiblePresets.length === 0) return null;

  return (
    <section aria-label="Priorità aziende" className="flex flex-wrap items-center gap-2">
    <h2 className="mr-1 shrink-0 text-sm font-medium text-muted-foreground">Da controllare</h2>
    <div className="flex min-w-0 items-center gap-2 overflow-x-auto flex-nowrap sm:flex-wrap sm:overflow-x-visible [&::-webkit-scrollbar]:hidden">
      {visiblePresets.map((preset) => {
        const Icon = preset.icon;
        const isActive = activePreset === preset.key;
        return (
          <Button
            key={preset.key}
            variant={isActive ? "default" : "outline"}
            size="sm"
            className={cn(
              "h-7 shrink-0 text-xs gap-1.5 transition-all",
              isActive && "shadow-sm"
            )}
            onClick={isActive ? onClearPreset : preset.apply}
            title={preset.description}
            aria-pressed={isActive}
          >
            <Icon className="h-3 w-3" />
            {preset.label}
            <Badge
              variant="secondary"
              className={cn(
                "ml-0.5 h-4 min-w-[16px] px-1 text-xs font-bold",
                isActive ? "bg-primary-foreground/20 text-primary-foreground" : ""
              )}
            >
              {preset.count}
            </Badge>
          </Button>
        );
      })}
      {(available.length > 4 && (remaining > 0 || expanded)) && <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? "Mostra meno priorità" : `Altre ${remaining} priorità`}<ChevronDown aria-hidden="true" className="h-3 w-3" /></Button>}
      {activePreset && <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={onClearPreset}><X className="h-3 w-3" />Rimuovi filtro</Button>}
    </div>
    </section>
  );
}
