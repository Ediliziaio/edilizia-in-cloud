/**
 * I campi dei testi contrattuali, lato applicazione (22/12/2026).
 *
 * Due famiglie: quelli AUTOMATICI ({{cliente.nome_completo}}…), che il gestionale riempie da sé, e quelli DEL
 * CONTRATTO ({{contratto.penale}}…), che l'azienda inventa nel modello e compila su ogni documento, perché
 * cambiano da un appartamento all'altro. Le regole stanno in `_shared/campiContratto.ts`, le stesse del server.
 */
import { buildMergeContext } from "../../../supabase/functions/_shared/quoteTemplateComposer";
import {
  RIGA_DA_COMPILARE, campiContratto, etichettaDelCampo, valoriPerIlDocumento, type TipoCampoContratto,
} from "../../../supabase/functions/_shared/campiContratto";

export {
  RIGA_DA_COMPILARE, GRUPPI_CAMPI, campiContratto, campiNonValidi, erroriCampiContratto, etichettaDelCampo, leggiValoriContratto,
  gruppoDelCampo, nomeDelCampo, trasformaPunti, trovaPuntiDaCompilare, valoriConNoti,
  type CampoContratto, type PuntoDaCompilare, type TipoCampoContratto,
} from "../../../supabase/functions/_shared/campiContratto";

/** I campi che si riempiono da soli, col nome che capisce chi scrive il contratto. */
export const CAMPI_AUTOMATICI: ReadonlyArray<readonly [chiave: string, nome: string]> = [
  ["cliente.nome_completo", "Nome del cliente"],
  ["cliente.indirizzo", "Indirizzo del cliente"],
  ["cantiere.indirizzo", "Indirizzo del cantiere"],
  ["azienda.ragione_sociale", "Nome della tua azienda"],
  ["azienda.partita_iva", "Partita IVA della tua azienda"],
  ["azienda.indirizzo", "Indirizzo della tua azienda"],
  ["preventivo.numero", "Numero del documento"],
  ["preventivo.data", "Data del documento"],
  ["preventivo.scadenza", "Scadenza dell'offerta"],
  ["preventivo.imponibile", "Importo senza IVA"],
  ["preventivo.iva", "IVA"],
  ["preventivo.totale", "Importo totale"],
  ["preventivo.piano_pagamenti", "Piano dei pagamenti"],
];

export const TIPI_CAMPO: ReadonlyArray<readonly [TipoCampoContratto, string]> = [
  ["testo", "Testo"], ["importo", "Importo in euro"], ["numero", "Numero"], ["data", "Data"],
];

/** Come si chiama un campo per chi legge: «Nome del cliente», «Penale giornaliera». */
export function nomeDelSegnaposto(tag: string): string {
  const chiave = tag.replace(/[{}\s]/g, "");
  return CAMPI_AUTOMATICI.find(([c]) => c === chiave)?.[1]
    ?? (chiave.startsWith("contratto.") ? etichettaDelCampo(chiave.slice(10)) : etichettaDelCampo(chiave.replace(/\./g, "_")));
}

/**
 * Un punto vuoto che il gestionale sa già riempire: «il sig. ____» è il cliente, «l'immobile sito in ____» il
 * cantiere. È solo una proposta: nella pagina si vede e si cambia.
 */
export function automaticoProposto(p: { prima: string; tipo: string }): string | null {
  if (p.tipo !== "testo") return null;
  if (/\b(?:sig\.?(?:ra)?|signor[ae]?|cliente|committente)\s*:?\s*$/i.test(p.prima)) return "cliente.nome_completo";
  if (/\b(?:cantiere|immobile|appartamento|abitazione)\b[^.;]{0,20}\b(?:in|via|presso|a)\s*:?\s*$/i.test(p.prima)) return "cantiere.indirizzo";
  return null;
}

// ── I documenti che tengono una COPIA del testo ─────────────────────────────
// Accordo col committente, contratto scritto, lavori extra, fattura: il testo sta sul documento e si corregge
// a mano. Lì i campi si sostituiscono dentro il testo, invece di restare scritti «{{…}}» fino al cliente.

const SEGNAPOSTO = /\{\{\s*([a-z][a-z0-9_]*\.[a-z][a-z0-9_]*)\s*\}\}/gi;

/** I campi ancora scritti nel testo, nell'ordine in cui compaiono. */
export function segnapostiRimasti(testo: string | null | undefined): string[] {
  return [...new Set([...String(testo ?? "").matchAll(SEGNAPOSTO)].map((m) => m[1].toLowerCase()))];
}

export interface DatiAutomatici {
  quote?: Record<string, unknown>;
  company?: Record<string, unknown>;
  cantiere?: { indirizzo?: string; citta?: string };
}

/** Riempie i campi automatici di cui si conosce il dato. Quelli sconosciuti restano, così si vedono e si compilano. */
export function riempiAutomatici(testo: string, dati: DatiAutomatici): string {
  if (!testo.includes("{{")) return testo;
  const ctx = buildMergeContext({ quote: dati.quote, company: dati.company, cantiere: dati.cantiere } as Parameters<typeof buildMergeContext>[0]) as Record<string, Record<string, unknown> | undefined>;
  return testo.replace(SEGNAPOSTO, (tutto, chiave: string) => {
    const [gruppo, campo] = chiave.toLowerCase().split(".");
    // La data del documento, se non è data, sarebbe quella di oggi: si riempie solo quella vera.
    if (gruppo === "contratto" || (chiave === "preventivo.data" && !dati.quote?.created_at)) return tutto;
    const v = String(ctx[gruppo]?.[campo] ?? "").trim();
    return v || tutto;
  });
}

/** I campi lasciati vuoti diventano righe da riempire a penna: al cliente non arriva mai «{{…}}». */
export const conRigheVuote = (testo: string | null | undefined): string => String(testo ?? "").replace(SEGNAPOSTO, RIGA_DA_COMPILARE);

/** Mette i valori scritti a mano al posto dei campi. Un campo lasciato vuoto resta nel testo. */
export function riempiAMano(testo: string, valori: Record<string, string>): string {
  return testo.replace(SEGNAPOSTO, (tutto, chiave: string) => {
    const k = chiave.toLowerCase();
    const v = (valori[k] ?? "").trim();
    if (!v) return tutto;
    return k.startsWith("contratto.") ? (valorePulito(tutto, k.slice(10), v) ?? tutto) : v;
  });
}
/** Il valore formattato come sul PDF (date e importi in italiano), in testo semplice. */
function valorePulito(tag: string, nome: string, valore: string): string | undefined {
  return valoriPerIlDocumento(tag, { [nome]: valore })[nome]?.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** Il campo, qualunque sia la famiglia, con etichetta e tipo per il riquadro da compilare. */
export function campoDaCompilare(chiave: string): { chiave: string; etichetta: string; tipo: TipoCampoContratto } {
  const c = chiave.startsWith("contratto.") ? campiContratto(`{{${chiave}}}`)[0] : undefined;
  return { chiave, etichetta: c?.etichetta ?? nomeDelSegnaposto(chiave), tipo: c?.tipo ?? "testo" };
}

/**
 * Il testo è lo stesso, coi soli campi riempiti? Chi non può riscrivere le condizioni può comunque compilarle:
 * sono fatte per quello.
 */
export function soloCampiCompilati(prima: string, dopo: string): boolean {
  if (prima === dopo) return true;
  const pezzi = prima.split(/\{\{[^{}]*\}\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return pezzi.length > 1 && new RegExp(`^${pezzi.join("[^\\n]{1,300}?")}$`).test(dopo);
}
