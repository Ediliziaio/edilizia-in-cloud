/**
 * I numeri in fondo a destra della barra di ogni vista dei Rendiconti (19/12/2026): stesso posto, stessa
 * veste in Elenco, Per committente, Da fatturare e Storico mensili. Prima ogni vista li metteva a modo suo
 * (una fascia blu, una riga sopra, una sotto) e passando da una all'altra cambiava tutta la pagina.
 */
import { cn } from "@/lib/utils";

export interface NumeroBarra { etichetta: string; valore: string | number; tono?: "ambra"; spiega?: string; /** Un avviso sotto la cifra, che non allarga la fila. */ nota?: string; attivo?: boolean; onClick?: () => void }

export function NumeriBarra({ numeri, className }: { numeri: Array<NumeroBarra | false | null | undefined>; className?: string }) {
  return (
    <p className={cn("ml-auto flex flex-wrap items-baseline justify-end gap-x-4 gap-y-1 text-xs text-slate-500 max-sm:ml-0 max-sm:justify-start", className)}>
      {numeri.filter(Boolean).map((n) => {
        const x = n as NumeroBarra;
        return (
          <span key={x.etichetta} className="whitespace-nowrap">
            {x.etichetta} <b className={cn("tabular-nums", x.tono === "ambra" ? "text-amber-700" : "text-slate-900")}>{x.valore}</b>
          </span>
        );
      })}
    </p>
  );
}

/** La barra degli strumenti di una vista: ricerca e filtri a sinistra, numeri a destra. */
export const BARRA_VISTA = "flex flex-wrap items-center gap-2";
/** La casella di ricerca, uguale in tutte le viste. */
export const CERCA_VISTA = "relative w-64 max-sm:w-full";
