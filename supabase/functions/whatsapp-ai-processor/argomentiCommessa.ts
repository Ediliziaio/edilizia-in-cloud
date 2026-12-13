/**
 * La commessa scritta dal modello nel campo che lo strumento del bot accetta (07/12/2026).
 *
 * Prova simulata: rapportino di squadra dal titolare → il modello passa
 * commessa_codice a crea_rapportino, che accetta solo cantiere_hint/order_id →
 * «campo non previsto commessa_codice». Si sposta il codice in cantiere_hint
 * (e un order_id che non è un id, idem). Funzione pura.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Schema = { properties?: Record<string, unknown> } | null | undefined;

export function commessaPerLoStrumento(schema: Schema, input: Record<string, unknown>): Record<string, unknown> {
  const campi = schema?.properties ?? {};
  if (!("cantiere_hint" in campi)) return input;
  const out = { ...input };
  if (typeof out.commessa_codice === "string" && !("commessa_codice" in campi)) {
    if (!out.cantiere_hint) out.cantiere_hint = out.commessa_codice;
    delete out.commessa_codice;
  }
  if (typeof out.order_id === "string" && !UUID.test(out.order_id.trim())) {
    if (!out.cantiere_hint) out.cantiere_hint = out.order_id;
    delete out.order_id;
  }
  return out;
}
