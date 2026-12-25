import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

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
  const t = useT();
  return (
    <div
      role="group"
      aria-label={label}
      className={`relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-xl border px-3 py-2 bg-card ${active ? "border-orange-300 ring-1 ring-orange-300" : ""} ${onClick ? "transition-colors hover:border-orange-300" : ""}`}
    >
      {onClick && (
        <button
          type="button"
          aria-label={t("Filtra: {label}", { label })}
          aria-pressed={active}
          onClick={onClick}
          className="absolute inset-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
        >
          <span className="sr-only">{t("Mostra le righe corrispondenti")}</span>
        </button>
      )}
      <p className="truncate text-xs font-medium text-muted-foreground" title={label}>{label}</p>
      <p className={`whitespace-nowrap text-base font-semibold tabular-nums ${warning && !/^0\b(?!,[0-9]*[1-9])/.test(String(value)) ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]"}`}>
        {value}
      </p>
      {description && (
        <p className="col-span-2 truncate text-[11px] text-muted-foreground" title={typeof description === "string" ? description : undefined}>{description}</p>
      )}
    </div>
  );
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
