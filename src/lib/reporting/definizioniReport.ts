/**
 * Cosa vuol dire «vendita», «contatto da campagna» e «appuntamento», per tutte le schede della Reportistica.
 *
 * Una scheda nuova prende la regola da qui: se la riscrive, prima o poi due pagine danno due numeri per la stessa cosa.
 * «Oggi» e «Venditori» leggono dal database (`vendite_opportunita`, `vendite_appuntamenti`), che segue le stesse regole;
 * per gli appuntamenti sarà così quando si applica `docs/migrazioni-proposte/vendite_appuntamenti_solo_commerciali.sql`.
 * `reportStessoNumero.test.ts` confronta le schede fra loro.
 */
import { piattaformaDelContatto } from "@/lib/ads/crmAttribution";
import {
  isMarketingCalendarAppointment, isSalesAppointment, isWonStatus, type CommercialAppointmentRow,
} from "@/lib/reporting/commercialPerformanceReport";
import { valoreVendite, venditeDelPeriodo } from "@/lib/reporting/commercialTrend";

export { isWonStatus, piattaformaDelContatto, valoreVendite, venditeDelPeriodo };

/** Sotto questo numero di casi il numero si legge ma non si giudica. */
export const CASI_MINIMI = 5;

const NON_AVVENUTO = /^(cancell?ed|annullat[oa]|riprogrammato)$/i;

/**
 * Appuntamento di vendita: nel calendario commerciale, non una consegna né un lavoro di cantiere, non annullato e non
 * spostato. Chi non si è presentato conta: l'appuntamento era fissato.
 */
export function appuntamentoDiVendita(a: Omit<CommercialAppointmentRow, "id"> & { id?: string }): boolean {
  const riga = a as CommercialAppointmentRow;
  return isMarketingCalendarAppointment(riga) && isSalesAppointment(riga) && !NON_AVVENUTO.test((a.status ?? "").trim());
}

/** Cosa conta ogni numero, in parole: la riga sotto i numeri di ogni scheda. */
export const COSA_CONTA = {
  vendite: "Una vendita è una trattativa vinta, nel giorno in cui è stata vinta.",
  venditeVenditori: "Una vendita è una trattativa vinta, nel giorno in cui è stata vinta; qui solo quelle con un venditore.",
  venditeCampagne: "Contatti arrivati nel periodo da Meta o Google, e le trattative vinte con loro nello stesso periodo.",
  contattiCampagne: "Contatti arrivati nel periodo da un annuncio Meta o Google: esclusi scheda Google, mappe e recensioni.",
  firmato: "Il ricavo firmato somma i preventivi firmati nel periodo; vinte e importo medio contano le trattative vinte.",
  fonti: "Per le vendite vale la fonte scritta sulla trattativa, anche se il contatto è arrivato prima del periodo.",
  appuntamenti: "Gli appuntamenti sono quelli commerciali: esclusi consegne, cantieri e annullati.",
  appuntamentiVenditori: "Gli appuntamenti sono tutti quelli dei calendari, per ora anche consegne e cantieri.",
  appuntamentiCallCenter: "Gli appuntamenti sono quelli dei contatti arrivati nel periodo; tra i presentati ci sono, per ora, anche quelli solo confermati.",
} as const;
