/**
 * «Cosa manca» detto con due parole da toccare (23/12/2026): arancione scuro e grassetto, senza fondo né riga propria.
 * Sta nella riga dei numeri (`OperationalSummary fascia`) oppure, se la scheda non ha numeri, accanto al titolo dentro
 * `<AccantoPagina>`. Il clic apre il dettaglio sopra la pagina: niente si sposta.
 * Se conta solo «quanti» c'è `DaSistemare`, con il numero in evidenza.
 */
import type { ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Le stesse parole arancioni della commessa: chi le riusa non inventa un'altra misura. */
export const PAROLE_AVVISO =
  "min-h-6 rounded text-left text-xs font-semibold segno-avviso text-orange-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-orange-300";

export function AvvisoInRiga({ testo, largo, className, children }: {
  /** Poche parole: il resto va nel dettaglio. */
  testo: ReactNode;
  /** Per le tabelle e gli elenchi con pulsanti. */
  largo?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger className={cn(PAROLE_AVVISO, className)}>{testo}</PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className={cn("max-h-[min(28rem,70vh)] max-w-[calc(100vw-1.5rem)] space-y-2 overflow-y-auto p-3 text-xs", largo ? "w-[40rem]" : "w-96")}>
        {children}
      </PopoverContent>
    </Popover>
  );
}
