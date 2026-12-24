/** La colonna di un testo lungo (errore, motivo) di `ElencoTabella`: tagliata su una riga, intera toccandola; da telefono sta sulla sua riga, e se manca non si scrive. */
import { TestoLungo, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";

export function colonnaTesto<T>(titolo: string, leggi: (riga: T) => string | null | undefined, className = "text-destructive"): ColonnaElenco<T> {
  return {
    titolo,
    telefono: "intera",
    cella: (riga) => leggi(riga)?.trim() ? <TestoLungo testo={leggi(riga)} className={className} /> : <span className="max-md:hidden">—</span>,
  };
}
