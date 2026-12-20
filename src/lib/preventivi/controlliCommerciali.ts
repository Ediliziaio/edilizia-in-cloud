import {
  importiRatePdf,
  pianoRateValido,
} from "@/lib/serramenti/importiRatePdf";
import {
  leggiPianoPagamento,
  pianoCompleto,
  rateConImporti,
} from "./pianoPagamento";
type Riga = {
  prezzo_unitario?: unknown;
  prezzo_totale?: unknown;
  opzionale?: boolean | null;
};
type Scadenza = { label?: string; percentuale: number };
export type DatiCommerciali = {
  righe: readonly Riga[];
  prezzoManuale?: unknown;
  condizioni?: boolean | null;
  condizioniModello?: boolean | null;
  piano?: unknown;
  scadenze?: readonly Scadenza[];
  finanziamentoDaRicalcolare?: boolean;
};
export function controlliCommerciali(d: DatiCommerciali, totale: number) {
  const note: string[] = [];
  const senzaPrezzo = d.righe.flatMap((r, i) => {
    const prezzo = Number(r.prezzo_unitario ?? r.prezzo_totale);
    return !r.opzionale && (!Number.isFinite(prezzo) || prezzo <= 0)
      ? [i + 1]
      : [];
  });
  const aCorpo =
    Number.isFinite(Number(d.prezzoManuale)) && Number(d.prezzoManuale) > 0;
  if (senzaPrezzo.length && !aCorpo)
    note.push("Controlla le voci senza prezzo o a zero");
  if (d.condizioniModello === false)
    note.push("Condizioni contrattuali disattivate nel modello");
  else if (d.condizioni === false)
    note.push("Copia cliente senza condizioni. Verifica la copia per firma.");
  if (d.finanziamentoDaRicalcolare)
    note.push("Ricalcola il finanziamento in Economia");
  const scadenze = d.scadenze ?? [];
  const piano = leggiPianoPagamento(d.piano);
  let rate: { nome: string; importo: number; previsione?: boolean }[] = [];
  if (scadenze.length) {
    const quote = scadenze.map((s) => Number(s.percentuale));
    if (!pianoRateValido(quote))
      note.push("Controlla le percentuali delle rate in Economia");
    else if (totale > 0) {
      const importi = importiRatePdf(totale, quote);
      rate = scadenze.map((r, i) => ({
        nome: r.label || "Rata " + (i + 1),
        importo: importi[i],
      }));
    }
  } else if (d.piano != null) {
    if (!pianoCompleto(piano))
      note.push("Completa il piano dei pagamenti in Economia");
    else if (totale > 0) rate = rateConImporti(piano, totale);
  }
  return { note, rate, senzaPrezzo: aCorpo ? [] : senzaPrezzo };
}
