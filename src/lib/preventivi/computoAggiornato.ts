/**
 * Il documento del cliente di un computo (`quotes`) è una fotografia: nasce all'invio o al «vinto» e non segue le
 * modifiche fatte dopo. Uno sconto messo dopo l'invio restava solo nel computo: segnando vinto il preventivo dall'elenco
 * vinceva la fotografia vecchia, e la commessa nasceva a prezzo pieno (29/12/2026).
 */
import { preventivoAperto } from "./prefillPreventivo";

export const importoDiverso = (documento: number | null | undefined, computo: number | null | undefined) =>
  documento != null && computo != null && Math.abs(Number(documento) - Number(computo)) > 0.01;

/** Il computo è cambiato dopo il suo documento? Un preventivo già deciso resta quello accettato: non conta. */
export function computoCambiatoDopoIlDocumento(
  documento: { status: string; total: number | null; updated_at: string | null } | null | undefined,
  computo: { importo: number | null; data: string },
): boolean {
  if (!documento || !preventivoAperto(documento.status)) return false;
  if (importoDiverso(documento.total, computo.importo)) return true;
  // Modificato dopo l'invio torna in bozza: a parità di totale possono essere cambiate voci, sconto o rate.
  return documento.status === "bozza" && !!documento.updated_at && Date.parse(computo.data) > Date.parse(documento.updated_at);
}
