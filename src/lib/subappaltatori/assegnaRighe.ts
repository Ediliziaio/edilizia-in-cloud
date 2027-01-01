/**
 * «Assegna lavorazioni»: i conti e i controlli delle righe, senza rete e senza React.
 *
 * Una riga = una ditta su una voce, con la sua quantità e il suo prezzo. Le quantità vanno al millesimo
 * e i prezzi al centesimo: si lavora su interi, così 0,1 + 0,2 non lascia resti. Un prezzo mancante non è
 * zero: la riga si conta a parte e non entra nell'impegno. Chi decide davvero è affida_righe, nel database.
 */
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { chiaveAttivita, quoteAttivita, type AffidamentoChiFaCosa, type VoceChiFaCosa } from "./affidamentiCommessa";

export type VoceDaAssegnare = VoceChiFaCosa & { /** Costo previsto della posa per unità; null o 0 = non stimato. */ costo_manodopera?: number | null };
export type Comprende = AffidamentoChiFaCosa["comprende"];
export interface RigaAssegnazione {
  id: string; voce_id: string; attivita: string; ditta: string; quantita: string; prezzo: string; comprende: Comprende;
  /** «mano» = l'ha scritto la persona: il listino non lo sovrascrive più. */
  origine: "listino" | "costo" | "mano" | "";
}
export interface RigaInvio {
  voce_id: string; subappaltatore_id: string; quantita: number; prezzo: number | null; comprende: Comprende; attivita: string;
  gia_affidata: number; gia_ditta: number;
}

const mille = (n: number) => Math.round(n * 1000);
const cent = (n: number) => Math.round(n * 100);
export const leggiQuantita = (s: string) => (s.trim() ? parseAssignmentAmount(s, 3) : null);
/** null = non scritto; NaN = scritto male o con più di due decimali. */
export function leggiPrezzo(s: string): number | null {
  if (!s.trim()) return null;
  const p = parseAssignmentAmount(s, 4);
  return p == null || Math.abs(p * 100 - Math.round(p * 100)) > 1e-6 ? NaN : p;
}
/** Quantità × prezzo arrotondato al centesimo; null se manca uno dei due. */
export function importoRiga(quantita: number | null, prezzo: number | null): number | null {
  if (quantita == null || prezzo == null || Number.isNaN(prezzo)) return null;
  return Math.round((mille(quantita) * cent(prezzo)) / 1000) / 100;
}
const gruppo = (voce: string, attivita: string) => `${voce}|${chiaveAttivita(attivita)}`;

/** Quanto resta di ogni voce (per quella attività) prima delle righe nuove. */
export function disponibile(voce: VoceDaAssegnare, attivita: string, affidamenti: readonly AffidamentoChiFaCosa[]): number {
  const gia = quoteAttivita(affidamenti.filter((a) => a.voce_id === voce.id), attivita).reduce((s, a) => s + mille(a.quantita), 0);
  return Math.max(0, mille(voce.quantita) - gia) / 1000;
}

export type ErroreRiga = { campo: "ditta" | "quantita" | "prezzo"; codice: "ditta" | "doppia" | "quantita" | "residuo" | "prezzo" | "altro_prezzo"; residuo?: number; prezzo?: number | null };

/** Il primo problema di ogni riga. Le righe buone non compaiono nella mappa. */
export function controllaRighe(righe: readonly RigaAssegnazione[], voci: readonly VoceDaAssegnare[], affidamenti: readonly AffidamentoChiFaCosa[]) {
  const errori = new Map<string, ErroreRiga>();
  const perId = new Map(voci.map((v) => [v.id, v]));
  const chieste = new Map<string, number>(), viste = new Set<string>();
  for (const r of righe) chieste.set(gruppo(r.voce_id, r.attivita), (chieste.get(gruppo(r.voce_id, r.attivita)) ?? 0) + mille(leggiQuantita(r.quantita) ?? 0));
  for (const r of righe) {
    const voce = perId.get(r.voce_id);
    const q = leggiQuantita(r.quantita), p = leggiPrezzo(r.prezzo);
    const g = gruppo(r.voce_id, r.attivita), resta = voce ? disponibile(voce, r.attivita, affidamenti) : 0;
    const mia = quoteAttivita(affidamenti.filter((a) => a.voce_id === r.voce_id && a.subappaltatore_id === r.ditta && a.stato === "bozza"), r.attivita)[0];
    if (!r.ditta) errori.set(r.id, { campo: "ditta", codice: "ditta" });
    else if (viste.has(`${g}|${r.ditta}`)) errori.set(r.id, { campo: "ditta", codice: "doppia" });
    else if (q == null || q <= 0) errori.set(r.id, { campo: "quantita", codice: "quantita" });
    else if ((chieste.get(g) ?? 0) > mille(resta)) errori.set(r.id, { campo: "quantita", codice: "residuo", residuo: resta });
    else if (Number.isNaN(p)) errori.set(r.id, { campo: "prezzo", codice: "prezzo" });
    else if (mia && (mia.prezzo_unitario !== p || mia.comprende !== r.comprende)) errori.set(r.id, { campo: "prezzo", codice: "altro_prezzo", prezzo: mia.prezzo_unitario });
    if (r.ditta) viste.add(`${g}|${r.ditta}`);
  }
  return errori;
}

/** Le righe da mandare, con ciò che la persona vedeva: se nel frattempo è cambiato, il database rifiuta. */
export function righeDaInviare(righe: readonly RigaAssegnazione[], affidamenti: readonly AffidamentoChiFaCosa[]): RigaInvio[] {
  return righe.map((r) => {
    const quote = quoteAttivita(affidamenti.filter((a) => a.voce_id === r.voce_id), r.attivita);
    const somma = (lista: readonly AffidamentoChiFaCosa[]) => lista.reduce((s, a) => s + mille(a.quantita), 0) / 1000;
    return {
      voce_id: r.voce_id, subappaltatore_id: r.ditta, quantita: leggiQuantita(r.quantita) ?? 0, prezzo: leggiPrezzo(r.prezzo),
      comprende: r.comprende, attivita: r.attivita.trim().replace(/\s+/g, " "),
      gia_affidata: somma(quote), gia_ditta: somma(quote.filter((a) => a.subappaltatore_id === r.ditta && a.stato === "bozza")),
    };
  });
}

const costoUnitario = (v: VoceDaAssegnare, comprende: Comprende) => {
  const posa = Number(v.costo_manodopera);
  return posa > 0 ? cent(posa) + (comprende === "fornitura_e_posa" ? cent(Number(v.costo_materiali) || 0) : 0) : null;
};

export interface RiepilogoAssegnazione {
  righe: number; ditte: number; senzaPrezzo: number;
  nuovo: number; complessivo: number;
  /** Costo previsto delle voci toccate; null = almeno una voce non ha una stima. */
  budget: number | null; residuo: number | null;
  /** Impegno − budget della stessa quantità: positivo = si spende più del previsto. */
  scostamento: number | null; scostamentoPct: number | null;
  motivo: "stima" | "attivita" | "prezzo" | null;
}

/** Il confronto è sulle voci toccate dalle righe, comprese le quote già affidate su quelle voci. */
export function riepilogoAssegnazione(righe: readonly RigaAssegnazione[], voci: readonly VoceDaAssegnare[], affidamenti: readonly AffidamentoChiFaCosa[]): RiepilogoAssegnazione {
  const ids = new Set(righe.map((r) => r.voce_id)), perId = new Map(voci.map((v) => [v.id, v]));
  const quote = affidamenti.filter((a) => ids.has(a.voce_id));
  let nuovo = 0, gia = 0, senzaPrezzo = 0, budgetPari = 0, budget = 0, stima = true;
  const conta = (voce_id: string, comprende: Comprende, q: number | null, p: number | null) => {
    const importo = importoRiga(q, p), v = perId.get(voce_id), u = v ? costoUnitario(v, comprende) : null;
    if (importo == null) senzaPrezzo++;
    if (u == null) stima = false; else if (q != null) budgetPari += Math.round((mille(q) * u) / 1000);
    return importo == null ? 0 : cent(importo);
  };
  for (const r of righe) nuovo += conta(r.voce_id, r.comprende, leggiQuantita(r.quantita), leggiPrezzo(r.prezzo));
  for (const a of quote) gia += conta(a.voce_id, a.comprende, a.quantita, a.prezzo_unitario);
  for (const id of ids) {
    const v = perId.get(id);
    if (!v) { stima = false; continue; }
    // La parte ancora libera si conta come la riga che la sta coprendo; con soluzioni miste, come sola posa.
    const modi = new Set([...righe.filter((r) => r.voce_id === id), ...quote.filter((a) => a.voce_id === id)].map((r) => r.comprende));
    const u = costoUnitario(v, modi.size === 1 ? [...modi][0] : "posa");
    if (u == null) stima = false; else budget += Math.round((mille(v.quantita) * u) / 1000);
  }
  const attivita = [...righe, ...quote].some((r) => !!chiaveAttivita(r.attivita));
  const confronta = stima && !attivita && !senzaPrezzo && budgetPari > 0;
  const euro = (c: number) => c / 100;
  return {
    righe: righe.length, ditte: new Set(righe.map((r) => r.ditta).filter(Boolean)).size, senzaPrezzo,
    nuovo: euro(nuovo), complessivo: euro(nuovo + gia),
    budget: stima && ids.size ? euro(budget) : null, residuo: stima && ids.size ? euro(budget - nuovo - gia) : null,
    scostamento: confronta ? euro(nuovo + gia - budgetPari) : null,
    scostamentoPct: confronta ? Math.round(((nuovo + gia - budgetPari) / budgetPari) * 1000) / 10 : null,
    motivo: !stima ? "stima" : attivita ? "attivita" : senzaPrezzo ? "prezzo" : null,
  };
}

// ── Bozza su questo dispositivo: non impegna quantità e non avvisa nessuno ──
export interface BozzaAssegnazione { righe: RigaAssegnazione[]; attivita: string; salvata: number }
const DURATA = 30 * 24 * 60 * 60 * 1000;
export const chiaveBozzaAssegnazione = (utente: string | undefined, azienda: string, ordine: string, ditta?: string) =>
  utente ? `eic:bozza-assegnazione:${utente}/${azienda}/${ordine}${ditta ? `/${ditta}` : ""}` : null;
export function leggiBozzaAssegnazione(chiave: string | null, adesso = Date.now()): BozzaAssegnazione | null {
  if (!chiave) return null;
  try {
    const b = JSON.parse(localStorage.getItem(chiave) ?? "null") as BozzaAssegnazione | null;
    const testo = (x: unknown) => typeof x === "string";
    if (b && adesso - Number(b.salvata) < DURATA && testo(b.attivita) && Array.isArray(b.righe) && b.righe.length
      && b.righe.every((r) => r && [r.id, r.voce_id, r.attivita, r.ditta, r.quantita, r.prezzo, r.origine].every(testo) && (r.comprende === "posa" || r.comprende === "fornitura_e_posa"))) return b;
    localStorage.removeItem(chiave);
  } catch { /* bozza illeggibile: si riparte */ }
  return null;
}
export function salvaBozzaAssegnazione(chiave: string | null, righe: RigaAssegnazione[], attivita: string, adesso = Date.now()): boolean {
  if (!chiave) return false;
  try { localStorage.setItem(chiave, JSON.stringify({ righe, attivita, salvata: adesso })); return true; } catch { return false; }
}
export function togliBozzaAssegnazione(chiave: string | null) {
  try { if (chiave) localStorage.removeItem(chiave); } catch { /* niente */ }
}

/** Le ultime ditte scelte, per trovarle in cima la volta dopo. */
export function ditteRecenti(azienda: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(`eic:ditte-recenti:${azienda}`) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 5) : []; } catch { return []; }
}
export function ricordaDitta(azienda: string, id: string) {
  try { localStorage.setItem(`eic:ditte-recenti:${azienda}`, JSON.stringify([id, ...ditteRecenti(azienda).filter((x) => x !== id)].slice(0, 5))); } catch { /* facoltativo */ }
}
