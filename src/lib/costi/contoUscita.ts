import type { ContoGenerale } from "@/hooks/useContoGeneraleFattura";

export type ContoUscita = ContoGenerale & { codice_standard?: string | null };
export const nomeConto = (c: ContoUscita) => `${c.codice} · ${c.descrizione}`;
const normalizza = (s: string) => s.toLowerCase().replace(/[_\s]+/g, " ").trim();

// Un ID esplicito ha precedenza. Non indovinare un conto disattivato o una descrizione ambigua.
export function risolviConto(conti: ContoUscita[], categoria?: string | null, id?: string | null) {
  if (id) return conti.find(c => c.id === id);
  const valore = normalizza(categoria ?? "");
  if (!valore || valore === "altro") return;
  const esatti = conti.filter(c => [c.descrizione, nomeConto(c), c.codice].some(s => normalizza(s) === valore));
  if (esatti.length) return esatti.length === 1 ? esatti[0] : undefined;
  // Stessa precedenza di contabilita_conti_per_ruolo. Solo categorie note, mai il testo di un bonifico.
  const ruolo = /^(spes[ae] bancari[ae]|commission[ei] bancari[ae]|oneri bancari|commissioni sepa)$/.test(valore)
    ? "40.02" : valore === "subappalti" ? "30.02" : valore === "materiali" ? "30.01" : null;
  if (!ruolo) return;
  const dedicati = conti.filter(c => c.codice_standard === ruolo);
  if (dedicati.length) return dedicati.length === 1 ? dedicati[0] : undefined;
  return conti.find(c => !c.codice_standard && c.codice === ruolo);
}

export const assegnaConto = (c: ContoUscita) => ({ conto_generale_id: c.id, category: c.descrizione });
