// Le scelte fatte in «Genera dal computo» e non ancora salvate (23/11/2026).
//
// Chiudere la finestra, ricaricare la pagina o perdere la connessione a metà revisione buttava
// via fasi scelte, righe spente e articoli abbinati a mano. Restano su questo dispositivo, per
// commessa e per computo, finché non si salva o non si ricomincia. Solo scelte: nessun dato del
// computo e nessun prezzo.

import type { CorrezioneFabbisogno } from "./rettificheFabbisogno";
import type { SceltaArticolo } from "./collegaArticoli";

export interface ScelteInSospeso {
  /** Capitolo → fase. */
  scelte: Record<string, string>;
  /** Materiale (chiave) → acceso o spento a mano. */
  accese: Record<string, boolean>;
  /** Materiale (chiave) → articolo scelto a mano. */
  sceltaArticolo: Record<string, SceltaArticolo>;
  correzioni?: Record<string, CorrezioneFabbisogno>;
  salvato_il: string;
}

const PREFISSO = "eic-genera-materiali:v2:";
/** Oltre questo tempo le scelte non si ripropongono: il computo e il catalogo sono cambiati troppo. */
const GIORNI_VALIDITA = 14;

/** Il deposito del browser, o null se non c'è o è bloccato (navigazione privata, criteri aziendali): anche solo leggerlo può lanciare. */
export function depositoLocale(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

export const chiaveSospeso = (companyId: string, userId: string, orderId: string, computoId: string) => `${PREFISSO}${JSON.stringify([companyId, userId, orderId, computoId])}`;
const oggetto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
export const sospesoVuoto = (s: Pick<ScelteInSospeso, "scelte" | "accese" | "sceltaArticolo" | "correzioni">) =>
  !Object.keys(s.scelte).length && !Object.keys(s.accese).length && !Object.keys(s.sceltaArticolo).length && !Object.keys(s.correzioni ?? {}).length;

/** Dati di bozza o provenienza: nessun cast di numeri/identità non verificati. */
export function leggiCorrezioneFabbisogno(x: unknown): CorrezioneFabbisogno | null {
  if (!oggetto(x) || typeof x.chiave !== "string" || !x.chiave || typeof x.impronta_origini !== "string"
    || typeof x.motivazione !== "string" || !x.motivazione.trim() || typeof x.utente !== "string" || !x.utente.trim()
    || typeof x.data !== "string" || !Number.isFinite(Date.parse(x.data))) return null;
  if ([x.quantita_netta, x.sfrido_percentuale].some(n => n !== undefined && (typeof n !== "number" || !Number.isFinite(n) || n < 0))) return null;
  if (x.fornitura !== undefined && !["impresa", "committente", "altra_impresa", "recupero"].includes(String(x.fornitura))) return null;
  if (x.fonte_tecnica !== undefined && typeof x.fonte_tecnica !== "string") return null;
  return { chiave: x.chiave, impronta_origini: x.impronta_origini, motivazione: x.motivazione, utente: x.utente, data: x.data,
    ...(typeof x.quantita_netta === "number" ? { quantita_netta: x.quantita_netta } : {}),
    ...(typeof x.sfrido_percentuale === "number" ? { sfrido_percentuale: x.sfrido_percentuale } : {}),
    ...(x.fornitura ? { fornitura: x.fornitura as CorrezioneFabbisogno["fornitura"] } : {}),
    ...(typeof x.fonte_tecnica === "string" ? { fonte_tecnica: x.fonte_tecnica } : {}) };
}

/** Le scelte lasciate a metà, o null se non ce ne sono, sono vecchie o non si leggono. */
export function leggiSospeso(deposito: Pick<Storage, "getItem"> | null | undefined, chiave: string, adesso: Date = new Date()): ScelteInSospeso | null {
  try {
    const grezzo = deposito?.getItem(chiave);
    if (!grezzo) return null;
    const d: unknown = JSON.parse(grezzo);
    if (!oggetto(d) || !oggetto(d.scelte) || !oggetto(d.accese) || !oggetto(d.sceltaArticolo) || typeof d.salvato_il !== "string") return null;
    const quando = Date.parse(d.salvato_il);
    if (!Number.isFinite(quando) || quando > adesso.getTime() + 60_000 || adesso.getTime() - quando > GIORNI_VALIDITA * 86_400_000) return null;
    const s = { scelte: d.scelte as Record<string, string>, accese: d.accese as Record<string, boolean>,
      sceltaArticolo: d.sceltaArticolo as Record<string, SceltaArticolo>,
      correzioni: oggetto(d.correzioni) ? Object.fromEntries(Object.entries(d.correzioni).flatMap(([k, v]) => { const c = leggiCorrezioneFabbisogno(v); return c && c.chiave === k ? [[k, c]] : []; })) : {}, salvato_il: d.salvato_il };
    return sospesoVuoto(s) ? null : s;
  } catch { return null; }
}

/** Scrive le scelte; se non c'è più niente da ricordare toglie la voce. Non lancia mai. */
export function scriviSospeso(deposito: Pick<Storage, "setItem" | "removeItem"> | null | undefined, chiave: string,
  s: Pick<ScelteInSospeso, "scelte" | "accese" | "sceltaArticolo" | "correzioni">, adesso: Date = new Date()): void {
  try {
    if (sospesoVuoto(s)) deposito?.removeItem(chiave);
    else deposito?.setItem(chiave, JSON.stringify({ scelte: s.scelte, accese: s.accese, sceltaArticolo: s.sceltaArticolo, correzioni: s.correzioni ?? {}, salvato_il: adesso.toISOString() }));
  } catch { /* spazio finito o deposito non disponibile: si lavora come prima, senza ricordare */ }
}

export function cancellaSospeso(deposito: Pick<Storage, "removeItem"> | null | undefined, chiave: string): void {
  try { deposito?.removeItem(chiave); } catch { /* come sopra */ }
}
