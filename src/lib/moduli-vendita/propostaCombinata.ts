export const livelli = ["Essential", "Comfort", "Premium"] as const;
export type RigaOfferta = {
  modello: string;
  categoria?: "prodotto" | "posa" | "nolo" | "trasporto" | "smaltimento";
  descrizione: string;
  quantita: number;
  unita: string;
  prezzo: number;
  costo: number;
  iva: number;
  livello: number;
  optional: boolean;
  incluso: boolean;
  giorni: number;
};
export type Proposta = {
  consigliata?: number;
  azienda: string;
  cliente: string;
  video: string;
  righe: RigaOfferta[];
  rate: number;
};
export const euro = (cent: number) =>
  (cent / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
export function validaRiga(r: RigaOfferta) {
  return (
    Math.abs(r.prezzo * 100 - Math.round(r.prezzo * 100)) < 1e-6 &&
    (!r.categoria ||
      ["prodotto", "posa", "nolo", "trasporto", "smaltimento"].includes(
        r.categoria,
      )) &&
    typeof r.optional === "boolean" &&
    typeof r.incluso === "boolean" &&
    !!r.descrizione.trim() &&
    !!r.unita.trim() &&
    r.quantita > 0 &&
    r.prezzo >= 0 &&
    r.costo >= 0 &&
    r.iva >= 0 &&
    r.iva <= 100 &&
    Number.isInteger(r.giorni) &&
    r.giorni > 0 &&
    r.giorni <= 3650 &&
    Number.isInteger(r.livello) &&
    r.livello >= 0 &&
    r.livello < 3 &&
    [r.prezzo, r.costo, r.quantita, r.iva].every(Number.isFinite) &&
    Math.max(r.prezzo, r.costo) * r.quantita < 1e10
  );
}
export function riepilogo(righe: RigaOfferta[], livello: number) {
  let netto = 0,
    iva = 0,
    costi = 0,
    giorni = 0;
  const voci = righe
    .filter((r) => r.livello <= livello && (!r.optional || r.incluso))
    .map((r) => {
      const importo = Math.round(r.quantita * r.prezzo * 100);
      netto += importo;
      iva += Math.round((importo * r.iva) / 100);
      costi += Math.round(r.quantita * r.costo * 100);
      const inizio = giorni + 1;
      giorni += r.giorni;
      return { r, importo, inizio, fine: giorni };
    });
  return {
    voci,
    netto,
    iva,
    totale: netto + iva,
    margine: netto - costi,
    giorni,
  };
}
export function scadenze(totale: number, n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 36)
    throw Error("Numero rate non valido");
  const base = Math.floor(totale / n);
  return Array.from({ length: n }, (_, i) => base + (i < totale % n ? 1 : 0));
}
export function piano(totale: number, n: number) {
  const rate = scadenze(totale, n),
    count = rate.filter((x) => x === rate[0]).length;
  return (
    count +
    " × " +
    euro(rate[0]) +
    (count < n ? " + " + (n - count) + " × " + euro(rate[n - 1]) : "")
  );
}
export function videoValido(url: string) {
  if (!url) return true;
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" && !u.username && !u.password && url.length < 600
    );
  } catch {
    return false;
  }
}

export function righePreventivo(
  righe: RigaOfferta[],
  livello: number,
  offset: number,
): import("@/types/quoteItem").QuoteItemPro[] {
  if (!righe.every(validaRiga)) throw Error("Righe non valide");
  return riepilogo(righe, livello).voci.map(({ r }, i) => ({
    item_type: r.categoria === "prodotto" ? "product" : "service",
    item_category: r.categoria || "posa",
    name: r.descrizione,
    description: "",
    quantity: r.quantita,
    unit_price: r.prezzo,
    discount_percent: 0,
    vat_rate: r.iva,
    unit_of_measure: r.unita,
    sort_order: offset + i,
    prezzo_acquisto: r.costo,
    mostra_nel_pdf: true,
    is_optional: false,
  }));
}
