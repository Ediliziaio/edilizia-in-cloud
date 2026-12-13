import type { LucideIcon } from "lucide-react";
import "./WarehouseCompact.css";

export type WarehouseAccent = "primary" | "emerald" | "blue" | "amber" | "red" | "muted";

export function WarehouseMetric({ label, value, hint, icon: Icon, accent, onClick, active, isLoading }: {
  label: string;
  value: string | number;
  hint: string;
  icon: LucideIcon;
  accent: WarehouseAccent;
  onClick?: () => void;
  active?: boolean;
  isLoading: boolean;
}) {
  const Element = onClick ? "button" : "div";
  return (
    <Element {...(onClick ? { type: "button" as const, onClick, "aria-pressed": !!active,
        disabled: isLoading, "aria-label": isLoading ? label : label + " " + value } : {})}
      aria-busy={isLoading} title={isLoading ? undefined : hint}
      className="warehouse-metric" data-accent={accent}>
      <span><Icon size={15} aria-hidden />{label}</span>
      <strong>{isLoading ? <span role="status" aria-label={label}>—</span> : value}</strong>
      {!isLoading && <small>{hint}</small>}
    </Element>
  );
}
