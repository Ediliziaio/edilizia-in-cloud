import type { IndirizzoTrovato } from "@/lib/indirizzi/ricercaIndirizzi";
import { normalizzaSede } from "../../../supabase/functions/_shared/sedeFiscale";

// Il risultato è una nuova sede. I dettagli mancanti non vanno ereditati dalla precedente.
export function indirizzoFattura(a: Pick<IndirizzoTrovato, "via" | "citta" | "cap" | "provincia">) {
  return normalizzaSede({
    indirizzo_via: a.via,
    indirizzo_comune: a.citta,
    indirizzo_cap: a.cap,
    indirizzo_provincia: a.provincia,
  });
}
