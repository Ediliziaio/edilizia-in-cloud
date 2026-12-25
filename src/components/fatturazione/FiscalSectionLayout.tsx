import { Dato } from "@/components/shared/FasciaNumeri";
import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Shared presentation only: each section retains its own sources and period rules. */
export function FiscalSectionHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-baseline gap-x-2.5">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description && (
          <p className="text-xs text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

/** Una voce dei numeri fiscali: va dentro `FasciaNumeri`. Con `onClick` filtra le righe. */
export function FiscalMetric({
  label,
  value,
  description,
  warning = false,
  onClick,
  active = false,
}: {
  label: string;
  value: ReactNode;
  description?: ReactNode;
  warning?: boolean;
  onClick?: () => void;
  active?: boolean;
}) {
  return <Dato nome={label} valore={value} nota={description} spiega={description} tono={warning ? "fare" : undefined} onClick={onClick} attivo={onClick ? active : undefined} />;
}

export function FiscalSelectFilter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-8 w-auto max-w-44 gap-1 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 rounded-xl">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
