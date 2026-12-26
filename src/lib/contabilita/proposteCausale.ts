/**
 * I conti proposti da una causale (25/12/2026): chi registra a mano sceglie «Stipendi» e trova già le righe,
 * senza importi. Prima si guarda come l'azienda ha scritto l'ultima volta la stessa causale; se è la prima,
 * i conti usuali del piano standard. È solo un aiuto alla compilazione: si cambia tutto e non salva niente.
 */
import type { ContoContabile, RigaBozza, Scrittura } from "./libroGiornale";
import { importo } from "./libroGiornale";

export type Lato = "dare" | "avere";
export interface Proposta {
  righe: RigaBozza[];
  /** Per ogni riga, da che parte va di solito l'importo. */
  lati: Lato[];
  /** La scrittura da cui vengono; null se sono i conti usuali. */
  da: Pick<Scrittura, "data_registrazione"> | null;
}

/** I conti usuali per causale: codici del piano standard, «» dove il conto dipende dal caso. */
const USUALI: Record<string, ReadonlyArray<readonly [Lato, string]>> = {
  "Pagamento F24": [["dare", "13.12"], ["dare", "13.20"], ["dare", "13.11"], ["avere", "06.01"]],
  "Stipendi": [["dare", "30.10"], ["dare", "30.11"], ["avere", "13.30"], ["avere", "13.20"], ["avere", "13.12"]],
  "Ammortamento": [["dare", "30.21"], ["avere", "02.92"]],
  "Rateo": [["dare", ""], ["avere", "14.01"]],
  "Risconto": [["dare", "07.02"], ["avere", ""]],
  "Accantonamento": [["dare", "30.31"], ["avere", "11.01"]],
};

const riga = (conto_id: string): RigaBozza => ({ conto_id, dare: "", avere: "", descrizione: "" });

export function proponiConti(causale: string, conti: readonly ContoContabile[], scritture: readonly Scrittura[]): Proposta | null {
  const usabile = new Map(conti.filter((c) => c.movimentabile && c.attivo).map((c) => [c.id, c]));
  const nome = causale.trim().toLowerCase();
  if (!nome) return null;
  const stornate = new Set(scritture.flatMap((s) => [...(s.storno_di ? [s.storno_di] : []), ...(s.stornata ? [s.id] : [])]));
  const ultima = scritture
    .filter((s) => s.origine === "manuale" && !s.storno_di && !stornate.has(s.id) && s.causale.trim().toLowerCase() === nome
      && s.contabilita_righe.length > 1 && s.contabilita_righe.every((r) => usabile.has(r.conto_id)))
    .reduce<Scrittura | null>((u, s) => (!u || s.data_registrazione > u.data_registrazione
      || (s.data_registrazione === u.data_registrazione && s.numero > u.numero) ? s : u), null);
  if (ultima) {
    const righe = [...ultima.contabilita_righe].sort((a, b) => a.riga - b.riga);
    return { righe: righe.map((r) => riga(r.conto_id)), lati: righe.map((r) => (Number(r.dare) ? "dare" : "avere")), da: ultima };
  }
  const usuali = USUALI[causale.trim()];
  if (!usuali) return null;
  const perCodice = new Map<string, string>();
  for (const c of usabile.values()) {
    const codice = c.codice_standard ?? c.codice;
    if (!perCodice.has(codice)) perCodice.set(codice, c.id);
  }
  // Un piano proprio senza quei ruoli: meglio nessuna proposta che righe vuote senza spiegazione.
  const trovati = usuali.map(([lato, codice]) => ({ lato, codice, id: codice ? perCodice.get(codice) : "" })).filter((x) => x.id !== undefined);
  if (!trovati.some((x) => x.id) || trovati.length < 2) return null;
  return { righe: trovati.map((x) => riga(x.id!)), lati: trovati.map((x) => x.lato), da: null };
}

/** Un importo come si scrive nel campo: «1234,56». */
export const importoNelCampo = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace(".", ",").replace(/,00$/, "");

const leggi = (testo: string) => { const n = importo(testo); return Number.isNaN(n) ? 0 : n; };

/**
 * Quanto manca perché dare e avere siano uguali, senza contare la riga `esclusa`: positivo se manca in avere.
 * È il valore che «=» scrive nel campo.
 */
export function mancaPerQuadrare(righe: readonly RigaBozza[], esclusa = -1): number {
  const cent = righe.reduce((n, r, i) => (i === esclusa ? n : n + Math.round(leggi(r.dare) * 100) - Math.round(leggi(r.avere) * 100)), 0);
  return cent / 100;
}

/** «Pareggia»: la differenza va sulla riga che aspetta ancora un importo — prima quelle che di solito stanno da quella parte (`lati`) — o su una riga nuova. */
export function pareggia(righe: readonly RigaBozza[], lati: readonly Lato[] = []): RigaBozza[] {
  const manca = mancaPerQuadrare(righe);
  if (manca === 0) return [...righe];
  const senza = (r: RigaBozza) => !r.dare.trim() && !r.avere.trim();
  const lato: Lato = manca > 0 ? "avere" : "dare";
  const giusta = righe.findIndex((r, i) => r.conto_id && senza(r) && lati[i] === lato);
  // Una riga che di solito sta dall'altra parte non si usa: lì l'importo sarebbe sbagliato.
  const conConto = giusta >= 0 ? giusta : righe.findIndex((r, i) => r.conto_id && senza(r) && !lati[i]);
  const vuota = conConto >= 0 ? conConto : righe.findIndex((r) => !r.conto_id && senza(r));
  const valore = { [lato]: importoNelCampo(Math.abs(manca)) };
  return vuota >= 0 ? righe.map((r, i) => (i === vuota ? { ...r, ...valore } : r)) : [...righe, { ...riga(""), ...valore }];
}
