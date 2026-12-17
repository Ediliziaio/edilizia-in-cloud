/**
 * Il «Portafoglio» dello studio (elenco clienti): per ogni azienda lo stato del mese, la priorità
 * con il suo perché, la prossima scadenza, e le viste pronte. Modulo puro.
 *
 * Non ci sono, e non si inventano:
 *  - «Delega in scadenza»: le deleghe non hanno una data di fine;
 *  - «Ultima sincronizzazione»: lo studio legge i dati dell'azienda direttamente, non una copia.
 */
import { avanzamento, situazione, type PeriodoChiusura, type RigaChiusura, type SituazioneChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import type { AziendaOggi } from "@/lib/commercialista/oggiStudio";
import { eAperta, type VoceScadenzario } from "@/lib/commercialista/scadenzarioStudio";

export type VistaPortafoglio = "" | "mie" | "attendo" | "controllo";
export const VISTE_PORTAFOGLIO: ReadonlyArray<{ value: VistaPortafoglio; label: string }> = [
  { value: "", label: "Tutte" },
  { value: "mie", label: "In carico a me" },
  { value: "attendo", label: "Attendo il cliente" },
  { value: "controllo", label: "Pronte per il controllo" },
];
export const vistaValida = (v: string): VistaPortafoglio => (VISTE_PORTAFOGLIO.some((x) => x.value === v) ? (v as VistaPortafoglio) : "");

export interface MesePortafoglio { situazione: SituazioneChiusura; testo: string; fatti: number; totale: number }
export interface RigaPortafoglio {
  company_id: string;
  /** null = la chiusura del mese non è stata letta o l'azienda non c'è. */
  mese: MesePortafoglio | null;
  priorita: AziendaOggi | null;
  prossima: VoceScadenzario | null;
  /** Proposte dello studio che aspettano l'impresa. */
  proposte: number;
}

const TESTO_MESE: Record<SituazioneChiusura, string> = {
  chiusa: "Chiuso", cambiata: "Cambiato dopo la chiusura", pronta: "Pronto per il controllo", da_lavorare: "Da lavorare",
};

export function righePortafoglio(d: {
  oggi: string; mese: PeriodoChiusura; chiusure: RigaChiusura[]; scadenze: VoceScadenzario[];
  priorita: AziendaOggi[]; inAttesa: Array<{ company_id: string }>;
}): Map<string, RigaPortafoglio> {
  const out = new Map<string, RigaPortafoglio>();
  const riga = (id: string) => {
    let r = out.get(id);
    if (!r) out.set(id, (r = { company_id: id, mese: null, priorita: null, prossima: null, proposte: 0 }));
    return r;
  };
  for (const c of d.chiusure) {
    const s = situazione(c, d.mese), a = avanzamento(c, d.mese);
    riga(c.company_id).mese = { situazione: s, testo: TESTO_MESE[s], fatti: a.fatti, totale: a.totale };
  }
  // Le scadute stanno già nella priorità: qui la prima che deve ancora arrivare.
  for (const v of d.scadenze) {
    if (!eAperta(v) || v.scadenza < d.oggi) continue;
    const r = riga(v.company_id);
    if (!r.prossima || v.scadenza < r.prossima.scadenza) r.prossima = v;
  }
  for (const p of d.priorita) riga(p.company_id).priorita = p;
  for (const p of d.inAttesa) riga(p.company_id).proposte += 1;
  return out;
}

/**
 * - mie: le aziende di cui chi guarda è il responsabile;
 * - attendo: la palla è all'impresa (proposte senza risposta, o invito non ancora accettato);
 * - controllo: il mese ha tutti i passi fatti ma non è ancora chiuso.
 */
export function nellaVista(vista: VistaPortafoglio, a: {
  stato: string; responsabile: string | null; io: string | undefined; riga: RigaPortafoglio | undefined;
}): boolean {
  if (vista === "mie") return a.stato === "active" && !!a.io && a.responsabile === a.io;
  if (vista === "attendo") return a.stato === "invited" || (a.riga?.proposte ?? 0) > 0;
  if (vista === "controllo") return a.stato === "active" && a.riga?.mese?.situazione === "pronta";
  return true;
}
