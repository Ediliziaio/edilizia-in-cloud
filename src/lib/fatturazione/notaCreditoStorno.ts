/**
 * Nota di credito ricevuta → fattura da stornare (04/11/2026, caso F di docs/flussi-acquisti-pagamenti.md):
 * qui ci sono i conti della scelta a mano (capienza, quote, controlli prima di salvare).
 *
 * CHI PROPONE la fattura è il database, non questo file: `nota_credito_proposta` legge il riferimento
 * dell'XML (`DatiFattureCollegate`) e la frase del documento («STORNO TOTALE FATT. NR. 822»), e dice con
 * quale percorso. Prima quella lettura stava anche qui, in TypeScript, sul solo XML: due letture della
 * stessa cosa, e una sola delle due leggeva il testo (30/11/2026). Ne resta una.
 *
 * Il collegamento lo conferma sempre una persona (`nota_credito_collega`): niente si collega da solo.
 */

export interface FatturaCandidata {
  id: string;
  numero_fattura: string | null;
  data_fattura: string | null;
  totale_documento: number | string | null;
  stato?: string | null;
  storico_esterno?: boolean | null;
  company_cost_id?: string | null;
  /** Rate ancora aperte. */
  aperto?: number | string | null;
  /** Già stornato da altre note. */
  stornato?: number | string | null;
}

const cent = (v: number | string | null | undefined) => Math.round(Math.abs(Number(v) || 0) * 100);

/**
 * Il numero com'è, senza quello che cambia solo la grafia: spazi e maiuscole, e le parole davanti che alcuni
 * programmi scrivono nel campo («FATTURA nr. 20/2026»). Gli zeri restano: 0012 e 12 possono essere fatture diverse.
 */
export function numeroNormalizzato(numero: string | null | undefined): string {
  return (numero ?? "")
    .toUpperCase()
    .replace(/^\s*(?:FATTURA|FATT\.?|FT\.?)?\s*(?:N(?:R|UM|UMERO)?\s*[.°:]?)?\s+(?=\S)/, "")
    .replace(/\s+/g, "");
}

/** Quanto si può ancora stornare su questa fattura. */
export function capienza(f: FatturaCandidata): number {
  return Math.max(0, cent(f.totale_documento) - cent(f.stornato)) / 100;
}

/** Il primo importo quando si sceglie a mano: quanto manca a coprire la nota, fino a quanto la fattura può ricevere. */
export function quotaIniziale(f: FatturaCandidata, importoNota: number, giaAssegnato: number): number {
  const manca = Math.max(0, Math.round((Math.abs(importoNota) - giaAssegnato) * 100));
  return Math.min(manca, Math.round(capienza(f) * 100)) / 100;
}

/** Perché le quote non si possono salvare, oppure null. Il database ricontrolla. */
export function problemaQuote(quote: { importo: number; capienza: number }[], importoNota: number): string | null {
  if (quote.length === 0) return "Scegli almeno una fattura.";
  if (quote.some((q) => !(q.importo > 0))) return "Ogni fattura ha bisogno di un importo.";
  if (quote.some((q) => Math.round(q.importo * 100) > Math.round(q.capienza * 100) + 1)) return "Un importo supera quanto resta da stornare su quella fattura.";
  const somma = quote.reduce((s, q) => s + Math.round(q.importo * 100), 0);
  if (somma > Math.round(Math.abs(importoNota) * 100) + 1) return "Gli importi superano la nota di credito.";
  return null;
}

/** Quanto vale la nota con qualunque segno: lo stesso conto di nota_credito_importo nel database. */
export function importoNotaCredito(n: { totale_documento?: number | string | null; imponibile_totale?: number | string | null; iva_totale?: number | string | null; ritenuta_importo?: number | string | null }): number {
  const base = cent(n.totale_documento) || cent(n.imponibile_totale) + cent(n.iva_totale);
  return Math.max(0, base - cent(n.ritenuta_importo)) / 100;
}

export interface StornoRiga {
  nota_id: string;
  fattura_id: string;
  importo: number | string;
  credito_residuo: number | string;
}

/** Riepilogo per le righe della pagina: cosa storna ogni nota, cosa riceve ogni fattura. */
export function riassumiStorni(righe: StornoRiga[]) {
  const perNota = new Map<string, { fatture: string[]; importo: number; credito: number }>();
  const perFattura = new Map<string, { note: string[]; importo: number }>();
  for (const r of righe) {
    const n = perNota.get(r.nota_id) ?? { fatture: [], importo: 0, credito: 0 };
    n.fatture.push(r.fattura_id);
    n.importo = (cent(n.importo) + cent(r.importo)) / 100;
    n.credito = (cent(n.credito) + cent(r.credito_residuo)) / 100;
    perNota.set(r.nota_id, n);
    const f = perFattura.get(r.fattura_id) ?? { note: [], importo: 0 };
    f.note.push(r.nota_id);
    f.importo = (cent(f.importo) + cent(r.importo)) / 100;
    perFattura.set(r.fattura_id, f);
  }
  return { perNota, perFattura };
}
