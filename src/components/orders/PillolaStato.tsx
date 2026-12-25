import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Lo stato di una commessa: pillola pastello con il pallino pieno. Il colore lo sceglie l'azienda nella pipeline;
 * fondo e testo ne derivano (`.pillola-stato`, styles/cornice-azienda.css), così anche un giallo o un celeste
 * chiaro restano leggibili.
 */
export function PillolaStato({ colore, children, className }: { colore: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("pillola-stato", className)} style={{ "--stato": colore } as React.CSSProperties}>
      <span className="pillola-stato-pallino" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  );
}
