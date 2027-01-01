import { quantitaCoperta, type AffidamentoChiFaCosa } from "./affidamentiCommessa";
import type { RigaElencoLavori } from "./contrattoSubappaltoHtml";

export type RigaRichiesta = Pick<RigaElencoLavori, "fase" | "sottofase" | "descrizione" | "quantita" | "unita" | "comprende"> & {
  id: string;
  ambito: string;
  faseId?: string;
  sottofaseId?: string;
};

export interface RichiestaDaLavorazioni {
  varianteId?: string;
  attivita?: string;
  id: string;
  dittaId: string;
  ditta: string;
  commessa?: string | null;
  periodo: { dal: string | null; al: string | null };
  righe: RigaRichiesta[];
  creataIl: string;
  luogo?: string | null;
  scadenza?: string | null;
  istruzioni?: string | null;
  destinatario?: { indirizzo?: string | null; partitaIva?: string | null; email?: string | null };
  inviataIl?: string;
  pubblicata?: boolean;
  annullataIl?: string;
  motivoAnnullo?: string | null;
  contrattoId?: string;
  offerta?: { data: string; riferimento: string; prezzi: Record<string, number>; contrattoId?: string };
  /** Quello che ha scritto la ditta, da link o portale: resta com'è anche se l'ufficio corregge `offerta`. */
  risposta?: {
    il: string; da: "link" | "portale"; prezzi: Record<string, number>; note: Record<string, string>; escluse: string[];
    messaggio?: string; allegato?: { percorso: string; nome: string };
  };
  rifiuto?: { il: string; da: "link" | "portale"; motivo?: string | null };
  /** Le offerte sostituite, dalla più vecchia: le scrive il database, `il` è quando sono state cambiate. */
  revisioni?: Array<{ offerta: { data: string; riferimento?: string; prezzi: Record<string, number> }; il: string; chi?: string }>;
}

/** La ditta ha detto di no e non ha mandato prezzi: non è più attesa. Un'offerta registrata dopo supera il rifiuto. */
export const nonPartecipa = (r: RichiestaDaLavorazioni) => !!r.rifiuto && !r.offerta && !r.contrattoId;

export interface RegistroSubappalto {
  richieste: RichiestaDaLavorazioni[];
  interne: string[];
}

/** `annullabili`: il database sa annullare ed eliminare. Dove manca, i comandi non si mostrano. */
export type ArchivioSubappalto = RegistroSubappalto & { versione: number; annullabili?: boolean };
type Offerta = NonNullable<RichiestaDaLavorazioni["offerta"]>;
export type OperazioneSubappalto =
  | { tipo: "multiple"; richiesta: RichiestaDaLavorazioni; altre: Array<{id:string; dittaId:string}> }
  | { tipo: "pubblica"; id:string }
  | { tipo: "crea"; richiesta: RichiestaDaLavorazioni }
  | { tipo: "importa"; registro: RegistroSubappalto }
  | { tipo: "invia"; id: string }
  | { tipo: "elimina"; id: string }
  | { tipo: "annulla"; id: string; motivo: string | null }
  | { tipo: "riapri"; id: string }
  | { tipo: "offerta"; id: string; offerta: Omit<Offerta, "contrattoId">; precedente: Offerta | null }
  | { tipo: "contratto"; id: string; contrattoId: string; daOfferta: boolean }
  | { tipo: "interno"; ambito: string; interno: boolean };

export const registroVuoto: RegistroSubappalto = { richieste: [], interne: [] };

export function aggiornaRichiesta(registro: RegistroSubappalto, richiesta: RichiestaDaLavorazioni): RegistroSubappalto {
  return { ...registro, richieste: [richiesta, ...registro.richieste.filter((r) => r.id !== richiesta.id)] };
}

export function situazioneSubappalto(
  chiave: string, quantita: number, registro: RegistroSubappalto,
  quote: readonly AffidamentoChiFaCosa[],
  collegamenti: { bozze: ReadonlySet<string>; aCorpo: number; aCorpoInBozza: number },
) {
  const affidamenti = quote.filter((a) => `v:${a.voce_id}` === chiave);
  const misura = (n: number) => Math.round(n * 1000) / 1000;
  const contratti = affidamenti.filter((a) => a.stato === "a_contratto" || a.contratto_id);
  const eBozza = (id?: string | null) => !!id && collegamenti.bozze.has(id);
  const contrattata = misura(collegamenti.aCorpo + quantitaCoperta(contratti.filter((a) => !eBozza(a.contratto_id))));
  const inContrattoBozza = misura(collegamenti.aCorpoInBozza + quantitaCoperta(contratti.filter((a) => eBozza(a.contratto_id))));
  const inAffidamentoBozza = misura(quantitaCoperta(affidamenti.filter((a) => a.stato === "bozza" && !a.contratto_id)));
  // Una stessa superficie può avere posa a contratto e finitura ancora in bozza.
  // La copertura va calcolata per attività su tutti gli stati insieme.
  const coperta = quantitaCoperta(affidamenti.filter(a => a.stato === "bozza" || a.stato === "a_contratto" || a.contratto_id));
  const residua = Math.max(0, misura(quantita - coperta - collegamenti.aCorpo - collegamenti.aCorpoInBozza));
  const richieste = registro.richieste.filter((r) => r.righe.some((v) =>
    // Una voce che la ditta non fa, o una richiesta rifiutata, torna da chiedere ad altri.
    v.ambito === chiave && !nonPartecipa(r) && !(r.offerta?.prezzi[v.id] == null && r.risposta?.escluse.includes(v.id)) &&
    !r.contrattoId && !(r.offerta?.contrattoId && r.offerta.prezzi[v.id] != null)));
  const offerta = richieste.some((r) => r.righe.some((v) => v.ambito === chiave && r.offerta?.prezzi[v.id] != null));
  // La ditta ha risposto ma questa voce non l'ha quotata: non è più «in attesa», è da definire.
  // Il prezzo si mette quando arriva, e fino ad allora la voce resta da affidare (29/11/2026).
  const senzaPrezzo = richieste.some((r) => r.offerta && r.righe.some((v) => v.ambito === chiave && r.offerta?.prezzi[v.id] == null));
  const interna = registro.interne.includes(chiave);
  const attivita = [...new Set(affidamenti.map(a => a.attivita).filter(Boolean))];
  const stato = attivita.length ? "Attività affidate" : contrattata > 0 && contrattata >= quantita ? "A contratto"
    : inContrattoBozza > 0 && contrattata + inContrattoBozza >= quantita ? "Contratto in bozza"
    : interna ? "Lavoro interno"
    : offerta ? "Offerta ricevuta"
    : senzaPrezzo ? "Prezzo da definire"
    : richieste.some((r) => r.inviataIl) ? "In attesa di offerta"
    : inAffidamentoBozza > 0 ? "Affidamento in bozza"
    : richieste.length ? "Richiesta in bozza"
    : "Da quotare";
  return { attivita, stato, contrattata, inContrattoBozza, inAffidamentoBozza, residua, interna };
}
