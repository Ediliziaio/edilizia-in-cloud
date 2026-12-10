/**
 * Approvazione a lotti dei rapportini: le parti pure (chi si può scegliere, cosa conta come arretrato).
 * Il «come» si approva sta in lib/campo/approvaMolti.ts; qui solo la scelta delle righe.
 */
import { statoRapportino } from "@/lib/campo/rapportinoStato";

/** Un rapportino in attesa da più di tanti giorni è arretrato. */
export const GIORNI_ARRETRATO = 7;

const giorniTra = (da: string, a: string) =>
  Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${da}T12:00:00Z`)) / 86_400_000);

type Riga = { data_lavoro: string; user_id?: string | null; stato?: string | null; approvato?: boolean | null; annullato_at?: string | null };
const inviato = (r: Riga) => (statoRapportino(r) ?? "inviato") === "inviato";

/** Quanti giorni è fermo, contando dal giorno di lavoro. */
export const giorniFermo = (r: { data_lavoro: string }, oggi: string) => giorniTra(r.data_lavoro, oggi);

/** Da approvare e fermo da più di GIORNI_ARRETRATO giorni. */
export const inArretrato = (r: Riga, oggi: string) =>
  inviato(r) && giorniFermo(r, oggi) > GIORNI_ARRETRATO;

export const contaArretrato = (righe: readonly Riga[], oggi: string) => righe.filter((r) => inArretrato(r, oggi)).length;

/** Si può scegliere solo chi è «da approvare» e che chi guarda può decidere (non il proprio, salvo titolare). */
export const selezionabile = (r: Riga, puoDecidereSu: (autore: string | null | undefined) => boolean) =>
  !r.annullato_at && inviato(r) && puoDecidereSu(r.user_id);

/** La selezione tiene solo ciò che è ancora visibile e selezionabile: filtri e periodo la svuotano da soli. */
export const selezioneValida = (scelti: ReadonlySet<string>, selezionabili: readonly { id: string }[]) => {
  const ammessi = new Set(selezionabili.map((r) => r.id));
  return new Set([...scelti].filter((id) => ammessi.has(id)));
};

/** «Seleziona tutti»: se sono già tutti scelti toglie la selezione, altrimenti li sceglie tutti. */
export const alternaTutti = (scelti: ReadonlySet<string>, selezionabili: readonly { id: string }[]) =>
  selezionabili.length > 0 && selezionabili.every((r) => scelti.has(r.id)) ? new Set<string>() : new Set(selezionabili.map((r) => r.id));
