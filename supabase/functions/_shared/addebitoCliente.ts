/** Metodi per i quali l'editor può registrare il conto di addebito del cliente. */
export const METODI_ADDEBITO_CLIENTE = ["MP09", "MP10", "MP11", "MP12", "MP16", "MP17", "MP19", "MP20", "MP21"] as const;

/** Vero se l'editor può raccogliere le coordinate del debitore. */
export const eAddebitoSulCliente = (codice: string | null | undefined): boolean =>
  METODI_ADDEBITO_CLIENTE.includes(String(codice ?? "") as (typeof METODI_ADDEBITO_CLIENTE)[number]);

/**
 * Se sul documento che il cliente legge (copia di cortesia, allegato PDF, anteprima) vanno
 * stampate le coordinate del beneficiario, cioè le NOSTRE.
 *
 * Con RiBa, RID o SDD no: è la banca a presentare l'effetto sul conto del cliente, il nostro
 * IBAN non gli serve e averlo lì accanto a quello di addebito confonde — «solitamente facciamo
 * comparire solo l'IBAN del cliente» (03/12/2026). Resta per le fatture ricevute, dove il
 * beneficiario è il fornitore.
 *
 * Vale anche per l'XML: l'IBAN di 2.4.2.13 è facoltativo, e con un addebito non si trasmette.
 */
export const mostraCoordinateBeneficiario = (
  metodo: string | null | undefined,
  origine?: string,
): boolean => origine === "importata" || metodo === "MP05" || !metodo;

type RataStampa = { metodo_pagamento?: string; anticipo_xml?: boolean; iban?: string };
export function pianoStampa(base: string | undefined, rate: RataStampa[]) {
  const diversi = rate.some(r => r.metodo_pagamento && r.metodo_pagamento !== base);
  const usaBase = !rate.length || rate.some(r => (!r.metodo_pagamento || r.metodo_pagamento === base) && !(base === "MP05" && r.iban));
  const dettaglio = (r: RataStampa) => {
    const metodo = r.metodo_pagamento || base;
    return (r.anticipo_xml ? " · anticipo" : "") + (diversi && metodo ? " · " + metodo : "")
      + (metodo === "MP05" && r.iban ? " · IBAN " + r.iban : "");
  };
  return { diversi, usaBase, dettaglio };
}
