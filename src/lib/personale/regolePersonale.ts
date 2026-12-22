/** Contratti a termine, presenze da orario e saldi: chi va guardato. Solo persone attive. */
import type { HrProfilo } from "@/types/hr";

type P = Pick<HrProfilo, "attivo" | "tipo_contratto" | "data_cessazione" | "ore_giornaliere" | "giorni_lavorativi" | "ferie_residue" | "permessi_residui_ore" | "rol_residuo_ore">;
const A_TERMINE = new Set(["determinato", "stagionale", "tirocinio", "interinale"]);
export const NON_DIPENDENTI = new Set(["partita_iva", "collaborazione", "consulenza"]);

export const giorniAllaFine = (p: Pick<P, "data_cessazione">, oggi: string) =>
  p.data_cessazione ? Math.round((Date.parse(`${p.data_cessazione}T12:00:00Z`) - Date.parse(`${oggi}T12:00:00Z`)) / 864e5) : null;

/** In scadenza entro il preavviso, oppure già finito con la persona ancora attiva. */
export function contrattoInScadenza(p: P, oggi: string, preavviso: number) {
  const giorni = p.attivo ? giorniAllaFine(p, oggi) : null;
  return giorni != null && giorni <= preavviso;
}
export const contrattoSenzaFine = (p: P) => !!p.attivo && A_TERMINE.has(p.tipo_contratto ?? "") && !p.data_cessazione;
/** Le stesse persone a cui il database applica la regola dell'azienda. */
export const presenzaDaOrarioPossibile = (p: P) => !!p.attivo && !NON_DIPENDENTI.has(p.tipo_contratto ?? "");
export const senzaOrario = (p: P) => presenzaDaOrarioPossibile(p) && (!(Number(p.ore_giornaliere) > 0) || !p.giorni_lavorativi?.length);
export const saldoSottoZero = (p: P) => !!p.attivo && [p.ferie_residue, p.permessi_residui_ore, p.rol_residuo_ore].some((v) => Number(v ?? 0) < 0);
