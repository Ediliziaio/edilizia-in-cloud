import type { Scrittura } from "./libroGiornale";
import { italiano, type Traduttore } from "@/lib/campo/lingua/traduttore";

type StatoEsercizio = { chiuso_il: string | null; stampato_fino_al: string | null } | null | undefined;

/** Le scritture chieste da una persona col pulsante della loro sezione: annullate, si rifanno da lì. */
export const ORIGINI_COMANDATE = [
  "ammortamenti", "tfr", "rimanenze", "ratei_risconti", "riapertura_ratei_risconti", "imposte",
  "liquidazione_iva", "cessione_cespite", "apertura", "chiusura",
] as const;

/** Le scritture che il giro automatico fa dai documenti: annullate, il documento resta fuori finché non lo si riprende. */
export const ORIGINI_AUTOMATICHE = [
  "fattura_emessa", "fattura_ricevuta", "pagamento", "incasso", "prima_nota", "pagamento_banca",
  "incasso_documento", "incasso_fattura", "ritenuta_subita", "f24", "cedolini",
] as const;
// I due elenchi sono gli stessi di private.contabilita_origine_comandata e _automatica: li confronta un test.

const fra = (elenco: readonly string[], origine: string) => elenco.includes(origine);

/** Solo queste il giro automatico le riscriverebbe: per le altre «corretta a mano» non cambia niente. */
export const dalGiroAutomatico = (s: Pick<Scrittura, "origine">) => fra(ORIGINI_AUTOMATICHE, s.origine);

/** Che cosa resta da fare dopo aver annullato una scrittura, da dire prima della conferma. Vuoto per quelle a mano. */
export function dopoLAnnullo(s: Pick<Scrittura, "origine">, azione: "storno" | "eliminazione", t: Traduttore = italiano): string {
  if (s.origine === "manuale") return "";
  if (fra(ORIGINI_COMANDATE, s.origine)) return t("Per registrarla di nuovo torna dove è nata: Fine anno, liquidazione IVA, registro dei cespiti o saldi iniziali.");
  // L'accredito POS si registra dalle chiusure di cassa: stornato non resta fra gli esclusi, eliminato sì.
  if (azione === "storno" && !fra(ORIGINI_AUTOMATICHE, s.origine)) return t("Nasce da un accredito POS: per registrarlo di nuovo scollega e ricollega l'accredito nelle chiusure di cassa.");
  return t("Nasce da un documento: quel documento resta fuori dal giornale finché non lo riprendi da «Documenti tenuti fuori».");
}

/** Le scritture che si annullano da un'altra parte: qui il pulsante darebbe solo un errore. */
export function doveSiAnnulla(s: Pick<Scrittura, "origine">, t: Traduttore = italiano): string | null {
  if (s.origine === "cessione_cespite") return t("La cessione si annulla dal registro dei cespiti, con «Annulla cessione»: così anche il bene torna in servizio.");
  if (s.origine === "riapertura_ratei_risconti") return t("Questa scrittura riapre i ratei e risconti dell'anno prima: annulla quella del 31/12 e questa la segue.");
  return null;
}

const giornoDopo = (giorno: string) => new Date(Date.parse(`${giorno}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

/**
 * La data da proporre per uno storno. Lo storno di una scrittura del 2025 fatto a marzo 2026 con la data di
 * oggi lascia sbagliato il 2025 e sposta la correzione sul 2026: finché l'esercizio è aperto si propone un
 * giorno di quell'esercizio, dopo la scrittura e dopo l'ultima stampa definitiva. A esercizio chiuso, oggi.
 */
export function dataPropostaStorno(s: Pick<Scrittura, "esercizio" | "data_registrazione">, esercizio: StatoEsercizio, oggi: string): string {
  const fine = `${s.esercizio}-12-31`;
  const primaUtile = [s.data_registrazione, ...(esercizio?.stampato_fino_al ? [giornoDopo(esercizio.stampato_fino_al)] : [])].sort().at(-1)!;
  if (esercizio?.chiuso_il || primaUtile > fine) return oggi > s.data_registrazione ? oggi : s.data_registrazione;
  if (oggi < primaUtile) return primaUtile;
  return oggi > fine ? fine : oggi;
}

/**
 * La data da proporre per una scrittura nuova: dentro l'esercizio che si sta guardando, finché è aperto.
 * Con la data di oggi, una scrittura aggiunta dal 2025 finiva nel 2026 e nell'elenco non compariva.
 */
export function dataPropostaScrittura(anno: number, esercizio: StatoEsercizio, oggi: string): string {
  return dataPropostaStorno({ esercizio: anno, data_registrazione: `${anno}-01-01` }, esercizio, oggi);
}

export function scritturaProvvisoria(s: Scrittura, esercizio: StatoEsercizio): boolean {
  return esercizio !== undefined && !esercizio?.chiuso_il && !s.storno_di && !s.stornata
    && (!esercizio?.stampato_fino_al || s.data_registrazione > esercizio.stampato_fino_al);
}

export function percheScritturaNonRettificabile(s: Scrittura, stornate: ReadonlySet<string>, t: Traduttore = italiano): string | null {
  if (s.storno_di) return t("È già uno storno.");
  if (stornate.has(s.id) || s.stornata) return t("La scrittura è già stata stornata.");
  if (s.origine !== "manuale") return t("La scrittura nasce da un documento: correggi il documento di origine e aggiorna le scritture.");
  return null;
}

/**
 * Finché il periodo è provvisorio una scrittura si corregge o si elimina com'è, anche
 * quando nasce da un documento (25/11/2026): la correzione a mano vince sulla
 * generazione automatica, che da lì in poi la lascia stare. Nei periodi stampati e
 * negli esercizi chiusi resta lo storno.
 */
export function percheScritturaNonCorreggibile(
  s: Scrittura,
  stornate: ReadonlySet<string>,
  esercizio: StatoEsercizio,
): string | null {
  if (s.storno_di) return "È già uno storno.";
  if (stornate.has(s.id) || s.stornata) return "La scrittura è già stata stornata.";
  if (scritturaProvvisoria(s, esercizio)) return null;
  return percheScritturaNonRettificabile(s, stornate);
}
