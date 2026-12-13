import { format, subDays } from "date-fns";
import { unitaConsumoConfrontabile } from "@/lib/distinta/consumiMateriali";
import { leggiQuantitaMovimento } from "./quantitaMovimento";

export type RapportoScorta = {
  id: string;
  data_lavoro: string;
  materiali_usati: unknown;
  stato: string;
  annullato_at: string | null;
};

export function intervalloScorta(oggi: Date) {
  const data = (n: number) => format(subDays(oggi, n), "yyyy-MM-dd");
  return { da: data(30), settimana: data(7), fino: data(1) };
}

/** Giorni interi sulla media degli ultimi 30 giorni completi. Nessuna scrittura o impegno. */
export function autonomiaScorta(rapporti: RapportoScorta[], periodo: ReturnType<typeof intervalloScorta>,
  id: string, unita: string, disponibile: number | null | undefined) {
  const distinti = new Set<string>();
  const giorni = new Set<string>();
  const um = unitaConsumoConfrontabile(unita);
  let mese = 0, settimana = 0, esclusi = 0;
  for (const r of rapporti) {
    if (r.stato !== "approvato" || r.annullato_at || r.data_lavoro < periodo.da || r.data_lavoro > periodo.fino) continue;
    if (distinti.has(r.id)) throw new Error("Rapportino ripetuto");
    distinti.add(r.id);
    if (!Array.isArray(r.materiali_usati)) continue;
    for (const m of r.materiali_usati) {
      if (m?.stock_item_id !== id || m.provenienza !== "magazzino") continue;
      const valore = m.quantita;
      const n = typeof valore === "number" || typeof valore === "string" ? leggiQuantitaMovimento(String(valore)) : null;
      const u = m.unita || m.unita_misura;
      if (!n || typeof u !== "string" || !u.trim() || unitaConsumoConfrontabile(u) !== um
          || !unita.trim() || um === "a corpo" || (["pz","cad"].includes(um) && !Number.isInteger(n))) {
        esclusi++;
        continue;
      }
      mese += n;
      if (r.data_lavoro >= periodo.settimana) settimana += n;
      giorni.add(r.data_lavoro);
    }
  }
  const media = mese / 30;
  // Evita di proiettare un prelievo isolato o consumi ormai interrotti.
  const stimabile = esclusi === 0 && giorni.size >= 3 && settimana > 0 && [...giorni].some(g => g < periodo.settimana);
  const autonomia = stimabile && disponibile != null && Number.isFinite(disponibile) && disponibile >= 0
    ? Math.floor(disponibile / media + 1e-9) : null;
  return { mese, settimana, media, esclusi, autonomia };
}
