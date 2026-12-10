import { numeroDocumento } from "./numeri.ts";
import { normalizzaEvidenze } from "./evidenze.ts";

type Dati = Record<string, unknown>;
export interface ProblemaIntegritaDdt { codice: string; campo: string; messaggio: string }
export interface QuantitaAlternativaDdt { quantita: number | null; unita_misura: string | null; testo: string | null }
const oggetto = (v: unknown): Dati => v && typeof v === "object" && !Array.isArray(v) ? v as Dati : {};
const testo = (v: unknown, max = 800): string => typeof v === "string" ? v.trim().slice(0, max) : "";
const interoPositivo = (v: unknown): number | null => {
  const n = numeroDocumento(v);
  return n !== null && Number.isSafeInteger(n) && n > 0 ? n : null;
};

/** Sinonimi soltanto, senza convertire confezioni, peso, superficie o volume. */
function unita(v: unknown): string {
  const s = testo(v, 40).toLowerCase().normalize("NFKC").replace(/\^/g, "");
  const alias: Record<string, string> = { m: "ml", mt: "ml", metri: "ml", m2: "mq", m3: "mc", nr: "pz", "nr.": "pz", n: "pz", pezzi: "pz", pcs: "pz" };
  return Object.prototype.hasOwnProperty.call(alias, s) ? alias[s] : s;
}

/** Dati aggiuntivi dell'originale: non diventano altre righe né movimenti. */
export function normalizzaQuantitaAlternativeDdt(raw: unknown): Array<QuantitaAlternativaDdt | null> {
  if (!Array.isArray(raw)) return [];
  // Gli indici fanno parte del percorso delle evidenze: non compattare gli
  // elementi illeggibili, altrimenti la fonte di A potrebbe finire su B.
  return raw.slice(0, 8).map(v => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const r = oggetto(v), q = numeroDocumento(r.quantita);
    const um = testo(r.unita_misura, 40).toLowerCase() || null, citazione = testo(r.testo) || null;
    return q === null && !um && !citazione ? null : { quantita: q, unita_misura: um, testo: citazione };
  });
}

/** Segnali conservativi, mai correzioni: la decisione resta alla persona. */
export function problemiIntegritaDdt(raw: unknown, pagineAttese?: number | null): ProblemaIntegritaDdt[] {
  const d = oggetto(raw), intestazione = oggetto(d.intestazione), lettura = oggetto(d.lettura);
  const problemi: ProblemaIntegritaDdt[] = [];
  const aggiungi = (codice: string, campo: string, messaggio: string) => {
    if (!problemi.some(p => p.codice === codice && p.campo === campo)) problemi.push({ codice, campo, messaggio });
  };
  const metadatoErrato = (campo: string) => aggiungi("metadati_integrita_non_validi", campo, "Alcuni metadati di controllo non sono leggibili: confronta i dati con l’originale prima di confermare.");
  if (d.classificazione_documento !== undefined && (d.classificazione_documento === null || typeof d.classificazione_documento !== "object" || Array.isArray(d.classificazione_documento)
    || typeof oggetto(d.classificazione_documento).tipo !== "string" || !testo(oggetto(d.classificazione_documento).tipo))) metadatoErrato("classificazione_documento");
  if (lettura.versioni_conflittuali !== undefined && typeof lettura.versioni_conflittuali !== "boolean") metadatoErrato("lettura.versioni_conflittuali");
  const classificazione = testo(oggetto(d.classificazione_documento).tipo, 80).toLowerCase();
  const causale = testo(intestazione.causale);
  if (classificazione && !["ddt", "cmr"].includes(classificazione) || /\bnoleggi\w*\b/i.test(causale)) {
    aggiungi("tipo_documento_da_verificare", "classificazione_documento", "Controlla la natura del documento: noleggi, contratti e altri allegati non sono automaticamente acquisti di merce.");
  }
  const documenti = Array.isArray(d.documenti_rilevati) ? d.documenti_rilevati.slice(0, 100) : [];
  const identita = new Map<string, Set<string>>();
  for (const v of documenti) {
    // La punteggiatura può separare serie diverse: 1/23 e 12/3 non sono 123.
    const r = oggetto(v), numero = testo(r.numero_documento, 120).toUpperCase().replace(/\s+/g, "");
    if (!numero) continue;
    const date = identita.get(numero) ?? new Set<string>();
    if (testo(r.data_documento, 40)) date.add(testo(r.data_documento, 40));
    identita.set(numero, date);
  }
  if (identita.size > 1 || [...identita.values()].some(date => date.size > 1)) {
    aggiungi("documenti_multipli", "documenti_rilevati", "Il file contiene documenti distinti: scegli o separa le relative pagine prima di registrare la bolla. L’originale resta conservato.");
  }
  if (lettura.versioni_conflittuali === true) {
    aggiungi("versioni_documento_conflittuali", "lettura", "Sono presenti versioni discordanti della stessa bolla: scegli quella valida senza sommare o fondere le righe.");
  }
  const dichiarate = Math.max(interoPositivo(lettura.pagine_totali_dichiarate) ?? 0, interoPositivo(intestazione.n_pagine) ?? 0);
  if (pagineAttese && dichiarate > pagineAttese) {
    aggiungi("pagine_originale_mancanti", "lettura", `Il documento indica ${dichiarate} pagine, ma il file ne contiene ${pagineAttese}: carica le pagine mancanti. Una rilettura dello stesso file non le recupera.`);
  }
  const numerazione = Array.isArray(lettura.pagine_stampate_lette)
    ? lettura.pagine_stampate_lette.map(interoPositivo).filter((p): p is number => p !== null) : null;
  const stampate = numerazione ? new Set(numerazione) : null;
  if (numerazione && stampate && numerazione.length > stampate.size) {
    aggiungi("pagine_stampate_ripetute", "lettura", "Più pagine hanno la stessa numerazione stampata: verifica fotografie duplicate, allegati o documenti da separare.");
  }
  if (stampate?.size && dichiarate && (stampate.size < dichiarate || [...stampate].some(p => p > dichiarate))) {
    aggiungi("pagine_stampate_mancanti", "lettura", "La numerazione stampata non copre tutte le pagine dichiarate: verifica pagine mancanti o fotografie ripetute.");
  }
  const righe = Array.isArray(d.righe_merce) ? d.righe_merce : [];
  const evidenze = normalizzaEvidenze(d.evidenze);
  righe.forEach((v, i) => {
    const r = oggetto(v), q = numeroDocumento(r.quantita), um = unita(r.unita_misura), descrizione = testo(r.descrizione);
    const campo = `righe_merce.${i}`;
    if (r.codice_incompleto !== undefined && typeof r.codice_incompleto !== "boolean") metadatoErrato(`${campo}.codice_incompleto`);
    if (r.quantita_alternative !== undefined && (!Array.isArray(r.quantita_alternative)
      || r.quantita_alternative.slice(0, 8).some(a => !a || typeof a !== "object" || Array.isArray(a)))) metadatoErrato(`${campo}.quantita_alternative`);
    if (q !== null && q <= 0) aggiungi("quantita_non_positiva", `${campo}.quantita`, `Quantità non positiva alla riga ${i + 1}: controlla l’originale e l’eventuale reso, senza modificarne automaticamente il segno.`);
    if (!testo(r.codice_articolo) && /^(?:cantiere(?:\s|:)|materiale\s+caricato\s+da\b|caricato\s+da\b)/i.test(descrizione)) {
      aggiungi("riga_logistica_sospetta", campo, `La riga ${i + 1} sembra una nota di cantiere o di carico: verifica che sia davvero un articolo, senza cancellarla automaticamente.`);
    }
    if (r.codice_incompleto === true) aggiungi("codice_articolo_incompleto", `${campo}.codice_articolo`, `Codice tagliato o illeggibile alla riga ${i + 1}: confermalo sull’originale o con il fornitore, senza completarlo dalla descrizione.`);
    const fonteUm = evidenze.filter(e => e.campo === `${campo}.unita_misura`).map(e => {
      const citazione = e.testo.replace(/^[+-]?\d+(?:[.,]\d+)?\s*/, "");
      return unita(citazione);
    }).filter(u => ["ml", "mq", "mc"].includes(u));
    // La sigla C25/30 + consistenza S4 + DMAX identifica il calcestruzzo a
    // prestazione; non inferire l'unità per tubi/manufatti o dal solo materiale.
    const getto = /\bC\s*\d{1,2}\s*\/\s*\d{1,2}\b/i.test(descrizione)
      && /\bS[1-5]\b/i.test(descrizione) && /\bDMAX\s*\d/i.test(descrizione)
      && !/\b(?:tub[oi]|manufatt[oi]|prefabbricat\w*|canalett\w*|blocch\w*|pal[oi])\b/i.test(descrizione);
    if (["ml", "mq", "mc"].includes(um) && fonteUm.some(u => u !== um) || um === "ml" && getto) {
      aggiungi("unita_dimensionale_sospetta", `${campo}.unita_misura`, `Unità da verificare alla riga ${i + 1}: metri, metri quadrati e metri cubi non sono intercambiabili. Controlla la cella UM sull’originale.`);
    }
    const alternative = normalizzaQuantitaAlternativeDdt(r.quantita_alternative);
    if (alternative.some(a => a && (a.quantita !== q || !unita(a.unita_misura) || unita(a.unita_misura) !== um))) {
      aggiungi("doppia_unita_da_confermare", `${campo}.quantita_alternative`, `La riga ${i + 1} riporta più quantità o unità per la stessa merce: scegli quella da registrare. Pallet, pezzi, peso e superficie non vanno sommati o convertiti automaticamente.`);
    }
  });
  return problemi;
}

/** Una nuova chiamata non risolve documenti mancanti, scelte contabili o codici tagliati. */
export function richiedeVerificaUmanaDdt(p: ProblemaIntegritaDdt): boolean {
  return ["tipo_documento_da_verificare", "documenti_multipli", "versioni_documento_conflittuali", "pagine_originale_mancanti", "pagine_stampate_mancanti", "pagine_stampate_ripetute", "doppia_unita_da_confermare", "codice_articolo_incompleto", "metadati_integrita_non_validi"].includes(p.codice);
}
