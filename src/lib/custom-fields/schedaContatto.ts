/**
 * Dove sta ogni campo personalizzato nella scheda del contatto (29/12/2026).
 *
 * Prima finivano tutti in fondo, in un unico gruppo: chi chiama segue un ordine di domande e doveva
 * saltare da una parte all'altra. Ora ogni campo può stare in coda ai dati del contatto, a quelli
 * dell'azienda o in un gruppo a parte; chi non sceglie resta in «Campi personalizzati», come prima.
 */
import { regole, trova, vuoto, type Campo } from "./anagrafica";

export const SEZIONI_CONTATTO = ["contatto", "generali", "aggiuntive"] as const;
export type SezioneContatto = (typeof SEZIONI_CONTATTO)[number];

const nome = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** I campi da mostrare, divisi per sezione, nell'ordine in cui arrivano (la posizione scelta in Impostazioni). */
export function campiPerSezione<T extends Campo>(
  campi: T[],
  valoreDi: (id: string) => unknown,
  /** I campi già in scheda, col loro nome e valore. */
  base: Record<string, unknown>,
): Record<SezioneContatto | "altri", T[]> {
  const diBase = new Map(Object.entries(base).map(([k, v]) => [nome(k), v]));
  const out: Record<SezioneContatto | "altri", T[]> = { contatto: [], generali: [], aggiuntive: [], altri: [] };
  for (const c of campi) {
    const valore = valoreDi(c.id);
    // Una copia di un campo già in scheda si mostra solo se dice qualcosa di diverso.
    if (!c.is_required && diBase.has(nome(c.name)) && (vuoto(valore) || nome(valore) === nome(diBase.get(nome(c.name))))) continue;
    const { sezione, mostraSe } = regole(c);
    // Una domanda che dipende da un'altra. Se ha già una risposta, o se l'altra non c'è più, si vede comunque.
    if (mostraSe?.campo && mostraSe.contiene?.trim() && !c.is_required && vuoto(valore) && campi.some((x) => x.id === mostraSe.campo)) {
      const risposta = valoreDi(mostraSe.campo);
      if (vuoto(risposta) || !trova(mostraSe.contiene, risposta)) continue;
    }
    out[sezione && SEZIONI_CONTATTO.includes(sezione) ? sezione : "altri"].push(c);
  }
  return out;
}
