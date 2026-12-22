/**
 * Da dove viene una riga di «Da pagare», e quindi dove si cambia la sua data (22/12/2026).
 *
 * Una riga nata da un costo non dice di quale rata è: la si ritrova per scadenza e importo, e solo
 * se è una sola. Con due rate uguali non si tira a indovinare: cambierebbe la data di un'altra.
 */
import type { RigaRiba } from "./ribaFineMese";

export interface FatturaRiga {
  id: string; numero_fattura: string | null; data_fattura: string | null; totale_documento: number | null;
  note_interne: string | null; piano_pagamento: unknown;
}
export interface RataRiga { numero: number; scadenza: string | null; importo: number | null; iban: string | null; stato: string; fattura_ricevuta_id: string | null }

export interface OrigineRiga {
  fattura: FatturaRiga | null;
  /** Il numero della rata; null se la fattura si paga in una volta. */
  rata: number | null;
  quanteRate: number;
  iban: string | null;
  /** Chi tiene la data: la fattura (o la sua rata), il costo, o non si sa quale delle rate. */
  data: "fattura" | "costo" | "ambigua" | null;
  /** Dove sta la modalità: sulla fattura (o la sua rata) o, senza rate, sul costo. */
  modalita: "fattura" | "costo" | null;
}

const centesimi = (n: number | null) => Math.round(Number(n ?? 0) * 100);
const vera = (d: string | null) => d && d !== "9999-12-31" ? d.slice(0, 10) : "";

export function origineRiga(r: Pick<RigaRiba, "data" | "importo" | "scadenza">, fatture: readonly FatturaRiga[], rate: readonly RataRiga[]): OrigineRiga {
  const s = r.scadenza;
  const unica = fatture.length === 1 ? fatture[0] : null;
  const piano = Array.isArray(unica?.piano_pagamento) ? unica.piano_pagamento as Array<{ iban?: string | null }> : [];

  if (s.auto_source === "fonte_fattura") {
    const rata = piano.length > 1 ? s.rata_numero ?? null : null;
    return { fattura: unica, rata, quanteRate: Math.max(1, piano.length), iban: piano[(s.rata_numero ?? 1) - 1]?.iban || null,
      modalita: unica && !(piano.length > 1 && !rata) ? "fattura" : null, data: !unica ? null : piano.length > 1 && !rata ? "ambigua" : "fattura" };
  }
  if (s.auto_source !== "fonte_costo") return { fattura: unica, rata: null, quanteRate: 1, iban: null, data: null, modalita: null };

  const vive = rate.filter(x => x.stato !== "stornata");
  if (!vive.length) {
    const data = !fatture.length ? "costo" : unica && piano.length <= 1 ? "fattura" : "ambigua";
    return { fattura: unica, rata: null, quanteRate: Math.max(1, piano.length), iban: piano.length === 1 ? piano[0].iban || null : null, data, modalita: "costo" };
  }
  const uguali = vive.filter(x => x.stato !== "pagata" && vera(x.scadenza) === r.data && centesimi(x.importo) === centesimi(r.importo));
  const rata = uguali.length === 1 ? uguali[0] : null;
  const dellaRata = rata?.fattura_ricevuta_id ? fatture.find(f => f.id === rata.fattura_ricevuta_id) ?? null : null;
  // Il database cambia data e modalità solo alle rate in questi stati: per le altre si passa dalla fattura.
  const siCambia = !!rata && !!dellaRata && ["da_pagare", "avvisata", "insoluta"].includes(rata.stato);
  return {
    fattura: dellaRata ?? unica, rata: rata?.numero ?? null, quanteRate: vive.length, iban: rata?.iban || null,
    data: siCambia ? "fattura" : "ambigua", modalita: siCambia ? "fattura" : null,
  };
}
