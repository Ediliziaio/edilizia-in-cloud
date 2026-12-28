import { oggiIso } from "./collegamentiFinanza";
import { filtraRigheScadenzario } from "./ricercaScadenzario";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";

/** Dove sta ciò che si cerca, quando nel periodo scelto non c'è niente (difetto 73). */
export type TrovateAltrove = {
  n: number;
  /** Il mese, se stanno tutte nello stesso; null se sono in più mesi o senza data. */
  mese: { anno: number; mese: number } | null;
  /** Vero se si vedono solo lasciando la linguetta scelta per «Tutte». */
  suTutte: boolean;
};

/** Le righe trovate fuori dal periodo, sulle stesse già lette per l'elenco: nessuna lettura in più. */
export function trovateAltrove(righe: readonly Scadenza[], filtri: ScadenzarioFilters, oggi = oggiIso()): TrovateAltrove | null {
  const ovunque: ScadenzarioFilters = { ...filtri, dateFrom: null, dateTo: null, includiSenzaData: true };
  let trovate = filtraRigheScadenzario(righe, ovunque, oggi);
  const suTutte = trovate.length === 0;
  if (suTutte) {
    trovate = filtraRigheScadenzario(righe, { ...ovunque, status: undefined, soloAperte: false, soloScadute: false, soloSenzaData: false }, oggi);
  }
  if (!trovate.length) return null;
  const mesi = new Set(trovate.map((r) => r.due_date?.slice(0, 7) ?? ""));
  const [unico] = mesi;
  const mese = mesi.size === 1 && unico ? { anno: Number(unico.slice(0, 4)), mese: Number(unico.slice(5, 7)) } : null;
  return { n: trovate.length, mese, suTutte };
}
