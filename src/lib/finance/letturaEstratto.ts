/** Lettura di un estratto conto da CSV o Excel: importi e colonne proposte. */

/**
 * «1.234,56» o «1234.56» → numero. In un CSV «1.234» sono milleduecentotrentaquattro euro; in Excel il
 * numero arriva già come tale e il punto è il decimale: per questo `puntiMigliaia` vale solo per i CSV.
 */
export function importoEstratto(v: unknown, puntiMigliaia = false): number {
  if (v == null) return NaN;
  let s = String(v).trim().replace(/[€\s]/g, "");
  if (s === "") return NaN;
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) s = s.replace(",", ".");
  else if (puntiMigliaia && /^[-+]?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export interface ColonneEstratto { date: string; desc: string; amount: string; entrate: string; uscite: string }
export const NESSUNA_COLONNA = "__none__";

/** La prima parola in elenco che trova una colonna vince: conta la parola, non l'ordine del file. */
function trova(intestazioni: readonly string[], parole: readonly string[]): string {
  for (const p of parole) {
    const h = intestazioni.find((x) => x.toLowerCase().includes(p));
    if (h) return h;
  }
  return NESSUNA_COLONNA;
}

export function colonneEstratto(intestazioni: readonly string[]): { colonne: ColonneEstratto; modo: "single" | "split" } {
  // «Data operazione» non è una descrizione e «Data accredito» non è un'entrata; il saldo non è un importo.
  const senzaDate = intestazioni.filter((h) => !/\b(data|date|valuta|saldo)\b/i.test(h));
  const entrate = trova(senzaDate, ["entrate", "accredit", "avere", "dare in"]);
  const uscite = trova(senzaDate.filter((h) => h !== entrate), ["uscite", "addebit", "dare", "avere out"]);
  const divise = entrate !== NESSUNA_COLONNA && uscite !== NESSUNA_COLONNA;
  const amount = trova(senzaDate.filter((h) => !divise || (h !== entrate && h !== uscite)), ["importo", "amount"]);
  return {
    colonne: {
      date: trova(intestazioni, ["data operazione", "data contabile", "data", "date", "valuta"]),
      desc: trova(senzaDate, ["descr", "causale", "dettagli", "operazione"]),
      amount, entrate, uscite,
    },
    modo: divise && amount === NESSUNA_COLONNA ? "split" : "single",
  };
}

/** Quante righe hanno già sul conto un movimento con stessa data e stesso importo (letto da un altro file). */
export function possibiliDoppioni(
  righe: readonly { booking_date: string; amount: number }[],
  presenti: readonly { booking_date: string; amount: number }[],
): number {
  const chiave = (r: { booking_date: string; amount: number }) => `${r.booking_date.slice(0, 10)}|${Math.round(Number(r.amount) * 100)}`;
  const quanti = new Map<string, number>();
  for (const p of presenti) quanti.set(chiave(p), (quanti.get(chiave(p)) ?? 0) + 1);
  let n = 0;
  for (const r of righe) {
    const k = chiave(r), c = quanti.get(k) ?? 0;
    if (c > 0) { n++; quanti.set(k, c - 1); }
  }
  return n;
}
