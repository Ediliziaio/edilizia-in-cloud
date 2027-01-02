/**
 * La data di una bolla è quella scritta sul documento, non il giorno in cui l'ufficio
 * l'ha registrata (30/11/2026).
 *
 * `ddt_ricezione` non ha una colonna per la data del documento: ha `data_ricezione`, che è il
 * giorno in cui l'arrivo è stato registrato, e la data letta dal foglio sta in
 * `ai_lettura -> intestazione -> data_ddt`. Fino al 30/11/2026 il collegamento a mano
 * (`salvaCollegamentoDdt`) e il piano dei prezzi confrontavano il riferimento della fattura con
 * `data_ricezione`: chi caricava oggi una bolla di tre settimane fa — cioè chi lavora l'arretrato
 * su fatture vecchie — usciva dalla tolleranza di ±10 giorni, il riferimento della fattura non
 * veniva riconosciuto e ne nasceva uno doppio, lasciando quello vero «da collegare».
 *
 * Il database la regola l'aveva già, in `public.ddt_ingresso_duplicati`:
 *
 *     coalesce(nullif(d.ai_lettura#>>'{intestazione,data_ddt}',''), d.data_ricezione::text)
 *
 * Qui è scritta una volta per il client, e `ddtDataDocumentoSql` tiene la stessa forma in SQL,
 * così il confronto fra una bolla e una fattura non dipende da chi lo fa.
 *
 * Una bolla registrata a mano, senza lettura AI, non cambia comportamento: la sua unica data
 * resta `data_ricezione`, ed è quella del documento perché è l'operatore a scriverla.
 */
import { dataIso } from "./normalizza.ts";

/** Quanto basta sapere di una bolla per datarla. */
export interface BollaDatabile {
  data_ricezione?: string | null;
  ai_lettura?: unknown;
}

/** La data letta dall'intestazione del documento, se c'è e se è una data. */
export function dataLettaDalDocumento(aiLettura: unknown): string | null {
  if (!aiLettura || typeof aiLettura !== "object") return null;
  const intestazione = (aiLettura as { intestazione?: unknown }).intestazione;
  if (!intestazione || typeof intestazione !== "object") return null;
  return dataIso((intestazione as { data_ddt?: unknown }).data_ddt as string | null | undefined);
}

/**
 * La data della bolla: quella del documento se il foglio la dice, altrimenti il giorno
 * in cui è stata registrata. È questa che si confronta con la data scritta in fattura.
 */
export function dataBolla(b: BollaDatabile | null | undefined): string | null {
  if (!b) return null;
  return dataLettaDalDocumento(b.ai_lettura) ?? dataIso(b.data_ricezione);
}

/**
 * Il giorno in cui la bolla è stata registrata, quando è diverso da quello del documento.
 * Serve a mostrarlo accanto alla data del documento senza confonderli; `null` quando
 * coincidono o quando non c'è niente da aggiungere.
 */
export function giornoRegistrazioneDiverso(b: BollaDatabile | null | undefined): string | null {
  if (!b) return null;
  const arrivo = dataIso(b.data_ricezione);
  return arrivo && arrivo !== dataBolla(b) ? arrivo : null;
}
