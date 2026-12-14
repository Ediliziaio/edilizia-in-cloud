/** I costi non diventano mai automaticamente prezzi cliente. Le chiavi null
 * vengono ignorate dall'importatore anche in aggiornamento (non azzerano il listino).
 */
export function prezziPerImport<T extends object>(riga: T, importaVendita: boolean): T & Record<string, unknown> {
  return { ...riga, ...(!importaVendita ? { base_price: null, list_price: null, prezzo_orario: null } : {}) };
}

const PREZZO_GENERICO = /^\s*(prezzo|prezzo unitario|importo|price)\s*\*?\s*$/i;
const PREZZI_VENDITA = ["base_price", "list_price", "prezzo_orario"] as const;

/** Cosa scriverebbe il file, da mostrare prima della conferma. */
export function riepilogoPrezzi(righe: { raw: Record<string, string>; normalized: Record<string, unknown>; errors: string[] }[]) {
  const valide = righe.filter((r) => r.errors.length === 0);
  const pieno = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const nomi = new Map<string, number>();
  for (const r of valide) {
    const n = String(r.normalized.name ?? "").trim().toLowerCase();
    if (n) nomi.set(n, (nomi.get(n) ?? 0) + 1);
  }
  return {
    conCosto: valide.filter((r) => pieno(r.normalized.cost) || pieno(r.normalized.costo_orario)).length,
    conVendita: valide.filter((r) => PREZZI_VENDITA.some((k) => pieno(r.normalized[k]))).length,
    /** Colonne «Prezzo» che non dicono se è un costo o una vendita: non le legge nessuno. */
    ambigue: Object.keys(righe[0]?.raw ?? {}).filter((h) => PREZZO_GENERICO.test(h)),
    /** Stesso importo in «Costo» e nel prezzo di vendita: di solito è un listino di vendita copiato nel costo. */
    costoUgualeVendita: valide.filter((r) => {
      const costo = r.normalized.cost;
      return pieno(costo) && costo !== 0 && (r.normalized.list_price ?? r.normalized.base_price) === costo;
    }).length,
    nomiDoppi: [...nomi].filter(([, quante]) => quante > 1).map(([n]) => n),
  };
}
