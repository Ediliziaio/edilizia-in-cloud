import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import type { AffidamentoChiFaCosa } from "./affidamentiCommessa";
const cent = (n: number) => Math.round(n * 100) / 100;

/** Le righe cambiate da mandare al database, e la differenza d'importo (al centesimo, riga per riga). */
export function righeVariante(
  quote: ReadonlyArray<Pick<AffidamentoChiFaCosa, "id" | "quantita" | "prezzo_unitario" | "stato">>,
  scritte: Readonly<Record<string, { quantita: string; prezzo: string }>>,
): { righe: Array<{ affidamento_id: string; quantita: number; prezzo: number }>; differenza: number; errori: string[] } {
  const righe: Array<{ affidamento_id: string; quantita: number; prezzo: number }> = [];
  const errori: string[] = [];
  let differenza = 0;
  for (const a of quote) {
    const s = scritte[a.id];
    if (!s) continue;
    const q = s.quantita.trim() === "" ? null : parseAssignmentAmount(s.quantita, 3);
    const p = s.prezzo.trim() === "" ? null : parseAssignmentAmount(s.prezzo, 2);
    if (q == null || q < 0 || p == null || p < 0) { errori.push(a.id); continue; }
    const nelContratto = a.stato === "a_contratto";
    const prima = nelContratto ? cent(a.quantita * (a.prezzo_unitario ?? 0)) : 0;
    const dopo = cent(q * p);
    const cambiata = nelContratto ? (Math.abs(q - a.quantita) > 0.0005 || Math.abs(p - (a.prezzo_unitario ?? 0)) > 0.005) : q > 0;
    if (!cambiata) continue;
    righe.push({ affidamento_id: a.id, quantita: q, prezzo: p });
    differenza = cent(differenza + dopo - prima);
  }
  return { righe, differenza, errori };
}
