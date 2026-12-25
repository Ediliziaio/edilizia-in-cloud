/**
 * I numeri che si possono comprare, come li manda il fornitore, letti in un modo solo.
 *
 * Telnyx risponde con `cost_information: { monthly_cost: "1.00", currency: "USD" }` e `features: [{ name: "sms" }]`.
 * La pagina leggeva `monthly_cost.amount` e `features.includes("sms")`: il prezzo non compariva MAI, il numero finiva
 * registrato senza SMS né voce e la finestra di conferma si rompeva scrivendo gli oggetti al posto dei nomi
 * (22/12/2026). Si accettano tutte e due le forme.
 */
export type NumeroDisponibile = {
  numero: string;
  tipo: string;
  funzioni: string[];
  /** Quanto costa al mese, nella valuta del fornitore. `null` = non lo dice: si scrive, non si finge zero. */
  costo: { importo: number; valuta: string } | null;
};

type Grezzo = {
  phone_number?: unknown;
  phone_number_type?: unknown;
  features?: unknown;
  cost_information?: { monthly_cost?: unknown; currency?: unknown } | null;
  monthly_cost?: { amount?: unknown; currency?: unknown } | null;
};

export function leggiNumeroDisponibile(grezzo: unknown): NumeroDisponibile | null {
  const g = (grezzo ?? {}) as Grezzo;
  if (typeof g.phone_number !== "string" || !g.phone_number) return null;
  const funzioni = (Array.isArray(g.features) ? g.features : [])
    .map((f) => (typeof f === "string" ? f : (f as { name?: unknown } | null)?.name))
    .filter((f): f is string => typeof f === "string" && f !== "");
  const testo = g.cost_information?.monthly_cost ?? g.monthly_cost?.amount;
  const importo = testo == null || testo === "" ? NaN : Number(testo);
  const valuta = g.cost_information?.currency ?? g.monthly_cost?.currency;
  return {
    numero: g.phone_number,
    tipo: typeof g.phone_number_type === "string" ? g.phone_number_type : "local",
    funzioni,
    costo: Number.isFinite(importo) ? { importo, valuta: typeof valuta === "string" && valuta ? valuta : "USD" } : null,
  };
}

/** Lo stesso numero scritto con o senza spazi. */
export const senzaSpazi = (numero: string | null | undefined) => (numero ?? "").replace(/\s+/g, "");
