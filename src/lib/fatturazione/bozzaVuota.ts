import type { EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";

/**
 * Una bozza in cui non c'è niente di chi l'ha aperta: né cliente, né righe, né dati di trasporto,
 * note o commessa. Data, numero e pagamento non contano: li mette il programma da sé.
 */
export function bozzaSenzaContenuto(state: EditorState): boolean {
  if (!state || !state._initialized) return false;
  const cs = (state.cliente_snapshot ?? {}) as Record<string, unknown>;
  const hasCliente =
    !!state.anagrafica_id ||
    !!(cs.ragione_sociale || cs.business_name || cs.name || cs.nome || cs.cognome);
  const hasRighe = (state.righe ?? []).some((r) =>
    !!(r?.descrizione?.trim?.()) || (r?.prezzo_unitario ?? 0) > 0 || (r?.quantita ?? 0) > 0,
  );
  const hasDdtFields =
    !!state.ddt_causale_trasporto ||
    !!state.ddt_aspetto_beni ||
    !!state.ddt_mezzo_trasporto ||
    !!state.ddt_peso ||
    !!state.ddt_indirizzo_consegna ||
    !!state.ddt_vettore ||
    !!(state.ddt_numero_colli && state.ddt_numero_colli > 0);
  return !hasCliente && !hasRighe && !hasDdtFields && !(
    state.note_documento?.trim() || state.note_interne?.trim() ||
    state.causale?.some((voce) => typeof voce === "string" && voce.trim()) || state.ordine_id
  );
}
