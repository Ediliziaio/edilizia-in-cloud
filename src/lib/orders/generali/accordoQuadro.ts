// L'accordo quadro (docs/piano-nuovi-tipi-di-commessa.md, tappa 7): un tetto di spesa e una scadenza,
// dentro cui il committente chiede un lavoro alla volta. Quello che non si usa entro la scadenza si perde.
import type { RiepilogoGenerale, TotaliGenerale } from "../commesseGenerali.ts";
import { fineAggiornata, giorniTra, type DatiContratto } from "./contratto.ts";

export interface AccordoQuadro {
  tetto: number;
  usato: number;
  /** Negativo: i lavori superano il tetto. */
  resta: number;
  percentuale: number;
  scadenza: string | null;
  /** Giorni alla scadenza; negativi se è passata. */
  mancano: number | null;
  avviso: "oltre" | "quasi_finito" | "scaduto" | "scade" | null;
}

/** Da quanti giorni prima si avvisa che il resto sta per perdersi. */
export const GIORNI_ACCORDO = 90;

export function accordoQuadro(
  r: Pick<RiepilogoGenerale, "generale" | "permessi">, t: Pick<TotaliGenerale, "assegnato">, d: DatiContratto | null | undefined, oggi: string,
): AccordoQuadro | null {
  const appalto = r.generale.dati?.appalto as Record<string, unknown> | undefined;
  const scritto = d?.contratto?.daiDocumenti?.tettoAccordo ?? null;
  if (r.generale.modello !== "appalto" || !r.permessi.importi || (appalto?.forma ? appalto.forma !== "Accordo quadro" : scritto === null)) return null;
  const tetto = scritto ?? r.generale.valore;
  if (tetto === null || tetto <= 0) return null;
  const usato = t.assegnato ?? 0;
  const resta = Math.round((tetto - usato) * 100) / 100;
  const scadenza = (d?.contratto ? fineAggiornata(d.contratto, d.atti).data : null) ?? r.generale.fine?.slice(0, 10) ?? null;
  const mancano = scadenza && !d?.contratto?.dataUltimazione ? giorniTra(oggi, scadenza) : null;
  return {
    tetto, usato, resta, percentuale: Math.round((usato / tetto) * 100), scadenza, mancano,
    avviso: resta < 0 ? "oltre"
      : mancano !== null && mancano < 0 && resta > 0 ? "scaduto"
        : mancano !== null && mancano <= GIORNI_ACCORDO && resta > 0 ? "scade"
          : resta < tetto * 0.1 ? "quasi_finito" : null,
  };
}
