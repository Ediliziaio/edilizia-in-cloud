/**
 * Il dettaglio di un'uscita senza fattura (11/12/2026): logica pura, senza database.
 *
 * Un costo nato dalla banca (`chiudi_movimento_senza_fattura`) porta in testa alle note il segno
 * `[BANCA:<uuid del movimento>]`: un trigger lo legge per non contare due volte un debito già
 * registrato. Chi corregge le note a mano non deve perderlo, e chi le legge non deve vedere l'uuid.
 */
import { quoteCommesse, quoteInEuro, type QuotaCommessa } from "@/lib/costi/usciteSenzaFattura";

const SEGNO_BANCA = /^\[BANCA:([0-9a-fA-F-]{36})\]\s*/;

export interface NoteUscita {
  /** Il movimento di banca da cui nasce il costo, se nasce da lì. */
  movimentoBancaId: string | null;
  /** Le note come le ha scritte la persona, senza il segno tecnico. */
  testo: string;
}

export function leggiNoteUscita(notes: string | null | undefined): NoteUscita {
  const grezzo = notes ?? "";
  const m = SEGNO_BANCA.exec(grezzo);
  return { movimentoBancaId: m ? m[1] : null, testo: m ? grezzo.slice(m[0].length) : grezzo };
}

/** Le note da salvare: il testo nuovo, con il segno di banca rimesso in testa se c'era. */
export function noteDaSalvare(originali: string | null | undefined, testoNuovo: string): string | null {
  const { movimentoBancaId } = leggiNoteUscita(originali);
  const testo = testoNuovo.trim();
  if (!movimentoBancaId) return testo || null;
  return testo ? `[BANCA:${movimentoBancaId}] ${testo}` : `[BANCA:${movimentoBancaId}]`;
}

/** Totale con IVA, al centesimo (l'importo salvato è l'imponibile). */
export function totaleConIva(imponibile: number, aliquota: number | null | undefined): { iva: number; totale: number } {
  const base = Math.round(Number(imponibile) * 100);
  const iva = Math.round(base * (Number(aliquota) || 0) / 100);
  return { iva: iva / 100, totale: (base + iva) / 100 };
}

/** «Da classificare»: nessun conto, o il conto generico «altro» con cui nascono le uscite dalla banca. */
export function daClassificare(categoria: string | null | undefined): boolean {
  const c = (categoria ?? "").trim().toLowerCase();
  return c === "" || c === "altro";
}

/**
 * La ripartizione scelta nel dettaglio, pronta per `company_costs`: una commessa → `order_id`,
 * più commesse → `allocations`, nessuna → costo generale. Stessa regola del modulo.
 */
export function colonneRipartizione(commesse: QuotaCommessa[]) {
  return quoteCommesse(commesse);
}

/** Le quote in euro per mostrare la tabella (il centesimo di arrotondamento va distribuito). */
export function righeRipartizione(commesse: QuotaCommessa[], imponibile: number) {
  const scelte = commesse.filter((c) => c.id);
  const base = scelte.length === 1 ? [{ ...scelte[0], pct: "100" }] : scelte;
  const testo = String(imponibile).replace(".", ",");
  const righe = quoteInEuro(base, testo).map((q) => ({
    id: q.id,
    pct: Number(String(q.pct).replace(",", ".")) || 0,
    centesimi: Math.round(Number(String(q.euro ?? "0").replace(",", ".")) * 100),
  }));
  const assegnato = righe.reduce((s, r) => s + r.centesimi, 0);
  const residuo = Math.round(Number(imponibile) * 100) - assegnato;
  return { righe, residuoCentesimi: residuo > 0 ? residuo : 0 };
}

export interface DatiCoerenza {
  amount: number;
  isPaid: boolean;
  /** Somma delle quote in percentuale sulle commesse (0 se nessuna). */
  quotePct: number;
  /** Totale, pagato e residuo dei pagamenti registrati, se si conoscono. */
  pagamenti?: { totale: number; pagato: number; residuo: number } | null;
}

/** Cose che non tornano nell'uscita, in chiave per la frase da mostrare. Vuoto = tutto coerente. */
export function avvisiUscita(d: DatiCoerenza): Array<{ chiave: "importo" | "quoteOltre100" | "quoteGenerale" | "pagatoOltre" | "pagataConResiduo" | "daPagareSaldata"; valore?: number }> {
  const avvisi: ReturnType<typeof avvisiUscita> = [];
  if (!(Number(d.amount) > 0)) avvisi.push({ chiave: "importo" });
  if (d.quotePct > 100.005) avvisi.push({ chiave: "quoteOltre100", valore: d.quotePct });
  else if (d.quotePct > 0 && d.quotePct < 99.995) avvisi.push({ chiave: "quoteGenerale", valore: Math.round((100 - d.quotePct) * 100) / 100 });
  const p = d.pagamenti;
  if (p) {
    if (p.pagato > p.totale + 0.005) avvisi.push({ chiave: "pagatoOltre", valore: Math.round((p.pagato - p.totale) * 100) / 100 });
    else if (d.isPaid && p.residuo > 0.005) avvisi.push({ chiave: "pagataConResiduo", valore: p.residuo });
    else if (!d.isPaid && p.totale > 0 && p.residuo <= 0.005) avvisi.push({ chiave: "daPagareSaldata" });
  }
  return avvisi;
}
