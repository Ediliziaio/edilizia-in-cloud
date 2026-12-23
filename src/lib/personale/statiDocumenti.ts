import { calcStato, type HrDocumentoStato } from "@/types/hrDocumenti";
import { sostituzioniDocumenti, type DocumentoDatato } from "../../../supabase/functions/_shared/documentiSostituiti";

export interface StatoDocumento<D> {
  stato: HrDocumentoStato;
  /** Il documento più recente che ha preso il posto di questo. */
  sostituitoDa?: D;
  /** Forse è già rinnovato con questo, ma dal titolo non si capisce: lo dice l'ufficio. */
  forseDa?: D;
}

/**
 * Lo stato di ogni documento sapendo degli altri della stessa persona: chi è scaduto o in scadenza ma ha già il suo
 * rinnovo è «Sostituito», e non conta più fra le cose da fare. Una regola sola per ufficio, app e avvisi.
 */
export function statiDocumenti<D extends DocumentoDatato & { alert_giorni_prima: number | null }>(documenti: readonly D[]): Map<string, StatoDocumento<D>> {
  const sostituzioni = sostituzioniDocumenti(documenti);
  return new Map(documenti.map((d): [string, StatoDocumento<D>] => {
    const stato = calcStato(d.data_scadenza, d.alert_giorni_prima);
    const s = stato === "scaduto" || stato === "in_scadenza" ? sostituzioni.get(d.id) : undefined;
    if (!s) return [d.id, { stato }];
    if (s.certa) return [d.id, { stato: "sostituito", sostituitoDa: s.da }];
    // Un «forse» già scaduto anche lui non aiuta a decidere.
    return [d.id, calcStato(s.da.data_scadenza, 0) === "scaduto" ? { stato } : { stato, forseDa: s.da }];
  }));
}
