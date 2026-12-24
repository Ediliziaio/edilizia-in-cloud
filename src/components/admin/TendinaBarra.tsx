import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Una tendina di `BarraElenco` fatta col menu del sistema (comodo da telefono e con elenchi lunghi), con l'aspetto delle altre. */
export function TendinaBarra({ etichetta, valore, onCambia, children, className, disabled }: {
  etichetta: string;
  valore: string | number;
  onCambia: (valore: string) => void;
  /** Le `<option>`. */
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <span className={cn("relative inline-flex min-w-0 max-w-full shrink-0 max-sm:min-w-[7rem] max-sm:flex-1", className)}>
      <select
        aria-label={etichetta}
        value={valore}
        disabled={disabled}
        onChange={(e) => onCambia(e.target.value)}
        className="tap-compact h-8 w-full min-w-0 appearance-none truncate rounded-md border border-input bg-background pl-2.5 pr-7 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
    </span>
  );
}
