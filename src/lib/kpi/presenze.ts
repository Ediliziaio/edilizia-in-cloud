/**
 * Quanti si presentano agli appuntamenti: una regola sola per Marketing, Call center e Report
 * (23/12/2026). Presentati ÷ (presentati + assenti); se per più di metà degli appuntamenti
 * nessuno ha scritto com'è andata, la percentuale non si dice.
 */
import { percentuale } from "@/lib/kpi/definizioniComuni";

/** Sotto questa quota di appuntamenti con esito, la percentuale di presenza non vuol dire niente. */
export const QUOTA_MINIMA_ESITI = 0.5;

export function quotaPresenti({ presentati, assenti, senzaEsito }: { presentati: number; assenti: number; senzaEsito: number }): number | null {
  const conEsito = presentati + assenti;
  const tutti = conEsito + Math.max(0, senzaEsito);
  if (tutti === 0 || conEsito / tutti < QUOTA_MINIMA_ESITI) return null;
  return percentuale(presentati, conEsito);
}
