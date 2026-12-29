import { leggiDDTdaAI } from "./letturaAI";

/** Le poche cose lette dall'AI che servono all'elenco delle bolle non ancora registrate. */
export interface LetturaIngresso {
  numero: string | null;
  data: string | null;
  fornitore: string | null;
  corriere: string | null;
  ordine: string | null;
  righe: { descrizione: string; quantita: number | null; unita_misura: string | null }[];
  /** L'AI dice che il foglio non è una bolla (per esempio un rapportino fotografato). */
  nonBolla: boolean;
}

/** Dai campi estratti in SQL alla lettura: passa dalla stessa traduzione della scheda, così i valori coincidono. */
export function letturaIngresso(r: Record<string, unknown>): LetturaIngresso {
  const l = leggiDDTdaAI({
    intestazione: { numero_ddt: r.numero, data_ddt: r.data },
    mittente: { ragione_sociale: r.fornitore },
    vettore: { ragione_sociale: r.corriere },
    righe_merce: r.righe,
  });
  const ordine = typeof r.ordine === "string" ? r.ordine.trim() : "";
  return {
    numero: l.numero, data: l.data, fornitore: l.fornitoreNome, corriere: l.corriere,
    ordine: ordine && ordine.toLowerCase() !== "null" ? ordine : null,
    righe: l.righe.map((x) => ({ descrizione: x.descrizione, quantita: x.quantita, unita_misura: x.unita_misura })),
    // «altro» con un numero e delle righe resta una bolla da controllare: il dubbio lo scioglie l'ufficio.
    nonBolla: r.tipo === "altro" && !l.numero && l.righe.length === 0,
  };
}
