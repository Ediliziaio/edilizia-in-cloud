/**
 * Il valore dei clienti senza le cifre in euro, per chi non ha «Venduto e importi» (24/12/2026).
 *
 * Il database le toglie da sé a chi chiama col proprio accesso; qui però si legge col servizio, che vede tutto.
 * Stesse voci e stessa regola sui consigli di `silvio_compute_customer_ltv`, `silvio_top_value_customers` e
 * `silvio_top_at_risk_customers`. Vuoto, mai zero: nomi, conteggi, rischio e ordine restano.
 */
const CIFRE = new Set(["ltv_totale_12m_eur", "top_cliente_ltv_eur", "fatturato_storico", "ticket_medio", "ltv_12m"]);
/** Un consiglio scritto dall'AI può ripetere una cifra. */
const CON_CIFRA = /€|euro|[0-9]{4}|[0-9][.,][0-9]{3}/i;

export function senzaImporti(valore: unknown): unknown {
  if (Array.isArray(valore)) return valore.map(senzaImporti);
  if (!valore || typeof valore !== "object") return valore;
  return Object.fromEntries(Object.entries(valore).map(([chiave, dato]) => [
    chiave,
    CIFRE.has(chiave) || (chiave === "azione_consigliata" && CON_CIFRA.test(String(dato ?? ""))) ? null : dato,
  ]));
}
