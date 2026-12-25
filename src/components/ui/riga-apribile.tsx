import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * La riga che apre un `<details>`: testo a sinistra, freccia sottile a destra che gira quando è aperto.
 * Sta al posto del triangolo del browser, che cambia forma e misura da un sistema all'altro.
 */
export function RigaApribile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <summary className={cn("flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden", className)}>
      <span className="min-w-0">{children}</span>
      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform [details[open]>summary>&]:rotate-180" aria-hidden="true" />
    </summary>
  );
}
