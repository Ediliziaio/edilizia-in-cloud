import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { cn } from "@/lib/utils";

/** Riquadro con un numero nello stile comune (`eic-numero`); con `onClick` fa da filtro. */
export function RiquadroNumero({ icon, label, value, hint, attenzione, isLoading, active, onClick, className }: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: string;
  /** Arancione al posto del blu: solo per ciò che chiede attenzione. */
  attenzione?: boolean;
  isLoading?: boolean;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const contenuto = (
    <ContenutoNumero
      icon={icon}
      etichetta={label}
      nota={isLoading ? undefined : hint}
      valore={isLoading ? <span className="inline-block h-4 w-8 animate-pulse rounded bg-muted align-middle" /> : value}
    />
  );
  const comuni = { className: cn("eic-numero", className), "data-colore": attenzione ? "arancio" : undefined };
  if (!onClick) return <div {...comuni}>{contenuto}</div>;
  return <button type="button" role="button" onClick={onClick} aria-pressed={!!active} {...comuni}>{contenuto}</button>;
}
