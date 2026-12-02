/** Raw-format detection: never normalize away the evidence before checking client compatibility. */
const oggetto = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const presente = (v: Record<string, unknown>, k: string) => Object.hasOwn(v, k);
export function haDatiFontiIntegraliPos(contenuto: unknown): boolean {
  const c = oggetto(contenuto);
  return (Array.isArray(c.lavorazioni) ? c.lavorazioni : []).some(l => {
    const fonti = oggetto(oggetto(l).fonti_scheda);
    if (presente(fonti, "accorpamento")) return true;
    const voci = oggetto(fonti.computo).voci;
    return (Array.isArray(voci) ? voci : []).some(v => ["descrizione_integrale", "descrizione_oltre_limite", "caratteri_descrizione"].some(k => presente(oggetto(v), k)));
  });
}
export function richiedeFontiIntegraliPos(contenuto: unknown): boolean {
  return presente(oggetto(contenuto), "versione_fonti_integrali") || haDatiFontiIntegraliPos(contenuto);
}
export const supportaFontiIntegraliPos = (body: Record<string, unknown>) => body.versione_client === 2 && body.versione_fonti_integrali_client === 1;
export const ERRORE_CLIENT_FONTI_INTEGRALI = "Questo POS contiene fonti integrali o accorpamenti: ricarica l’editor aggiornato prima di procedere";
export function verificaClientFontiIntegraliPos(contenuto: unknown, body: Record<string, unknown>): void {
  if (richiedeFontiIntegraliPos(contenuto) && !supportaFontiIntegraliPos(body))
    throw Object.assign(new Error(ERRORE_CLIENT_FONTI_INTEGRALI), { status: 409 });
}
/** Persist the format capability even if the user later deletes every source or activity. */
export function versioneFontiIntegraliPos(contenuto: unknown): 1 | undefined {
  const c = oggetto(contenuto);
  if (presente(c, "versione_fonti_integrali") && c.versione_fonti_integrali !== 1)
    throw new Error("Versione delle fonti integrali non supportata: aggiorna il gestionale");
  return richiedeFontiIntegraliPos(c) ? 1 : undefined;
}
