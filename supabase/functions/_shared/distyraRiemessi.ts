/**
 * Lo stesso movimento che torna con un altro riferimento: passa da «in attesa» a contabilizzato, o
 * la banca corregge una registrazione. È la regola della documentazione Distyra («Matching
 * transactions»): se un movimento salvato non torna nella rilettura dei suoi giorni, e ne arriva
 * uno nuovo con stesso conto, importo, valuta e verso entro 3 giorni, è lo stesso e si aggiorna.
 *
 * Due movimenti identici ma veri non si toccano mai: la banca li rimanda tutti e due, quindi
 * nessuno dei due risulta mancante.
 */
export interface MovimentoSalvato {
  id: string; external_transaction_id: string; account_id: string; booking_date: unknown;
  amount: number | string; currency: string; status: string; description: string | null;
  creditor_name: string | null; debtor_name: string | null; metadata?: Record<string, unknown> | null;
}
type MovimentoNuovo = Omit<MovimentoSalvato, "id" | "amount"> & { amount: number };

export const GIORNI_RIEMISSIONE = 3;
const data = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10);
const distanza = (a: unknown, b: unknown) => Math.abs(Date.parse(data(a)) - Date.parse(data(b))) / 86400000;
const pulito = (v: string | null) => String(v ?? "").replace(/\s+/g, " ").trim().toUpperCase();
function stessoTesto(a: MovimentoSalvato, b: MovimentoNuovo) {
  const nomi = [pulito(a.creditor_name ?? a.debtor_name), pulito(b.creditor_name ?? b.debtor_name)];
  const causali = [pulito(a.description), pulito(b.description)];
  return (!!nomi[0] && nomi[0] === nomi[1]) || (!!causali[0] && causali[0] === causali[1]);
}

/** Più severa della documentazione su ciò che è già contabilizzato: lì può esserci una riconciliazione. */
export function puoEssereRiemesso(salvato: MovimentoSalvato, nuovo: MovimentoNuovo): boolean {
  return salvato.account_id === nuovo.account_id && salvato.external_transaction_id !== nuovo.external_transaction_id
    && Number(salvato.amount) === nuovo.amount && salvato.currency === nuovo.currency
    && distanza(salvato.booking_date, nuovo.booking_date) <= GIORNI_RIEMISSIONE
    && (salvato.status !== "booked" || (nuovo.status === "booked" && stessoTesto(salvato, nuovo)));
}

/** Uno a uno, prima le coppie con lo stesso testo e poi le più vicine nel tempo. */
export function abbinaRiemessi<R extends MovimentoNuovo>(
  sospesi: { row: R; candidati: MovimentoSalvato[] }[], nonTornato: (c: MovimentoSalvato) => boolean,
): { row: R; precedente: MovimentoSalvato | null }[] {
  const coppie = sospesi.flatMap(({ row, candidati }) => candidati.filter(nonTornato).map((c) => ({ row, c })))
    .sort((a, b) => Number(stessoTesto(b.c, b.row)) - Number(stessoTesto(a.c, a.row))
      || distanza(a.c.booking_date, a.row.booking_date) - distanza(b.c.booking_date, b.row.booking_date));
  const presi = new Set<string>(), abbinati = new Map<R, MovimentoSalvato>();
  for (const { row, c } of coppie) {
    if (presi.has(c.id) || abbinati.has(row)) continue;
    presi.add(c.id); abbinati.set(row, c);
  }
  return sospesi.map(({ row }) => ({ row, precedente: abbinati.get(row) ?? null }));
}
