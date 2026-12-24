import { Search, X } from "lucide-react";
import { RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** `classeFiltri` di una `BarraElenco` con due o più tendine: da telefono la ricerca prende una riga, le tendine si dividono la successiva. */
export const FILTRI_A_CAPO = "max-sm:flex-wrap max-sm:[&_[role=combobox]]:w-auto max-sm:[&_[role=combobox]]:min-w-[7rem] max-sm:[&_[role=combobox]]:flex-1";

/** La ricerca di una `BarraElenco`, con la crocetta che la svuota. `rigaIntera` va insieme a `FILTRI_A_CAPO`. */
export function CampoRicerca({ etichetta, placeholder = etichetta, valore, onCambia, rigaIntera }: {
  /** Nome per i lettori di schermo; senza `placeholder` è anche il testo grigio. */
  etichetta: string;
  placeholder?: string;
  valore: string;
  onCambia: (testo: string) => void;
  rigaIntera?: boolean;
}) {
  return (
    <div className={cn(RICERCA_ELENCO, rigaIntera && "max-sm:basis-full")}>
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input aria-label={etichetta} placeholder={placeholder} value={valore} onChange={(e) => onCambia(e.target.value)} className="ricerca-piena h-8 px-8 text-xs" />
      {valore && (
        <button type="button" aria-label="Pulisci ricerca" onClick={() => onCambia("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted">
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
