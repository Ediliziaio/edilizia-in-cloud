/**
 * Gli stati di una variante sono quelli che ammette il database (`ordini_variazione_status_check`), e nessun
 * altro. Fino al 24/12/2026 la pagina del cliente cercava `inviata`, `in_attesa_firma` e `da_firmare`, che non
 * esistono: «Leggi e firma» non è mai comparso. `variantiPortaleCliente.test.tsx` confronta questo elenco col
 * vincolo scritto nelle migrazioni.
 */
export const STATI_VARIANTE = ["bozza", "in_attesa", "approvato", "rifiutato", "annullato"] as const;
export type StatoVariante = (typeof STATI_VARIANTE)[number];

/** Le varianti già decise: approvate, rifiutate dal cliente o annullate dall'impresa. */
export const VARIANTI_DECISE: StatoVariante[] = ["approvato", "rifiutato", "annullato"];

/**
 * Il link di firma `/firma-odv/…` si può ancora usare: non revocato e non scaduto (30 giorni dalla creazione se
 * la scadenza non è scritta). È la stessa regola di `odv_view_by_token`: oltre, la pagina dice «Link non valido».
 */
export function linkFirmaAttivo(v: {
  status: string; firma_token?: string | null; link_revoked_at?: string | null; link_expires_at?: string | null; created_at?: string | null;
}): boolean {
  const scadenza = v.link_expires_at ? Date.parse(v.link_expires_at) : Date.parse(v.created_at ?? "") + 30 * 86400000;
  return v.status === "in_attesa" && !!v.firma_token && !v.link_revoked_at && scadenza > Date.now();
}
