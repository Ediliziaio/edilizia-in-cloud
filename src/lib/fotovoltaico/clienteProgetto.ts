/** Il cliente del preventivo fotovoltaico: ragione sociale per aziende ed enti, altrimenti nome e cognome. */
export function clienteDelProgetto(p: {
  cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_nome?: string | null; cliente_cognome?: string | null;
}): string | null {
  const ragione = p.cliente_tipo === "azienda" || p.cliente_tipo === "pa" ? p.cliente_ragione_sociale?.trim() : "";
  return ragione || [p.cliente_nome, p.cliente_cognome].map((x) => x?.trim()).filter(Boolean).join(" ") || null;
}

/** La copia firmata online esiste solo per la firma digitale: carta e importati hanno la loro scansione. */
export function haCopiaFirmataOnline(p: { stato?: string | null; firma_modo?: string | null }): boolean {
  return p.stato === "firmato" && !["carta", "importato"].includes(p.firma_modo ?? "");
}

/**
 * I giorni di validità stampati nel documento: il modello fissato sul preventivo, se c'è, altrimenti
 * quello dell'azienda (la stessa scelta di fv-genera-pdf).
 */
export function giorniValiditaFv(modelloPreventivo: unknown, modelloAzienda: unknown): number {
  const fissato = (modelloPreventivo as { template?: unknown } | null | undefined)?.template;
  const giorni = ((fissato ?? modelloAzienda) as { scadenza_validita_preventivo_giorni?: unknown } | null | undefined)?.scadenza_validita_preventivo_giorni;
  return Number(giorni) || 30;
}
