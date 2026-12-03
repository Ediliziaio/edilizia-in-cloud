/** Metodi per i quali l'editor può registrare il conto di addebito del cliente. */
export const METODI_ADDEBITO_CLIENTE = ["MP09", "MP10", "MP11", "MP12", "MP16", "MP17", "MP19", "MP20", "MP21"] as const;

/** Vero se l'editor può raccogliere le coordinate del debitore. */
export const eAddebitoSulCliente = (codice: string | null | undefined): boolean =>
  METODI_ADDEBITO_CLIENTE.includes(String(codice ?? "") as (typeof METODI_ADDEBITO_CLIENTE)[number]);

const normalizzaIban = (iban: unknown): string => String(iban ?? "").replace(/\s/g, "").toUpperCase();

/**
 * Il campo storico è ambiguo per gli addebiti nativi. Nel tracciato FatturaPA
 * 2.4.2.13 l'IBAN indica il beneficiario, quindi usiamo quello storico solo se
 * corrisponde a un conto dell'emittente. Nei documenti importati viene dall'XML.
 */
export function coordinateBeneficiarioAttendibili(
  metodo: string | null | undefined,
  iban: unknown,
  azienda: { iban_principale?: unknown; conti_fatturazione?: unknown },
  origine?: string,
): boolean {
  if (!eAddebitoSulCliente(metodo) || origine === "importata") return true;
  const conto = normalizzaIban(iban);
  if (!conto) return false;
  return conto === normalizzaIban(azienda.iban_principale) ||
    (Array.isArray(azienda.conti_fatturazione) &&
      azienda.conti_fatturazione.some((altro) => conto === normalizzaIban(altro?.iban)));
}
