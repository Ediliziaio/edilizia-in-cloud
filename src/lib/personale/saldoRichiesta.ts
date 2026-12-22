/**
 * Quanto scala una richiesta di ferie, permesso o ROL e quanto resta dopo. Segue lo stesso conto dell'approvazione
 * nel database (hr_update_richiesta_stato): è un'anteprima, decide sempre il database.
 */
import type { ConfigurazioneContratto } from "@/hooks/useContrattiPersonale";
import type { HrProfilo } from "@/types/hr";
import { isoDay, projectHoliday, workingDates, type Holiday } from "./calendarioLavorativo";
import { saldiEdili, type MovimentoEdile, type RigaRegistro } from "./registroEdile";

export type TipoConSaldo = "ferie" | "permesso" | "rol";
export const conSaldo = (tipo: string): tipo is TipoConSaldo => tipo === "ferie" || tipo === "permesso" || tipo === "rol";
export type Impedimento = "contratto" | "calendario" | "nessun_giorno" | "troppe_ore" | "parziale";
export interface SaldoRichiesta { unita: "giorni" | "ore"; attuale: number; consumo: number | null; dopo: number | null; impedimento?: Impedimento }

export function saldoRichiesta({ richiesta: r, persona, movimenti, contratti, festivita, oggi }: {
  richiesta: { tipo: TipoConSaldo; data_inizio: string; data_fine: string; ore_richieste: number | null };
  persona: Pick<HrProfilo, "id" | "ferie_residue" | "permessi_residui_ore" | "rol_residuo_ore" | "ore_giornaliere" | "giorni_lavorativi">;
  movimenti: readonly RigaRegistro<MovimentoEdile>[]; contratti: readonly ConfigurazioneContratto[]; festivita: Holiday[]; oggi: string;
}): SaldoRichiesta {
  const causale = r.tipo === "ferie" ? "ferie" : r.tipo === "permesso" ? "permesso_retribuito" : null;
  const conto = causale ? saldiEdili([...movimenti], oggi).find((s) => s.causale === causale) : undefined;

  if (conto?.dal && r.data_inizio >= conto.dal) {
    const attuale = (conto.residuo ?? 0) / 60;
    const fermo = (impedimento: Impedimento): SaldoRichiesta => ({ unita: "ore", attuale, consumo: null, dopo: null, impedimento });
    let minuti = 0, giorni = 0;
    for (const d = isoDay(r.data_inizio), fine = isoDay(r.data_fine); d <= fine; d.setUTCDate(d.getUTCDate() + 1)) {
      const giorno = d.toISOString().slice(0, 10);
      const dati = contratti.filter((c) => c.valido_dal <= giorno).sort((a, b) =>
        Number(b.profilo_id === persona.id) - Number(a.profilo_id === persona.id) || b.valido_dal.localeCompare(a.valido_dal) || b.revisione - a.revisione)[0]?.dati;
      if (!dati) return fermo("contratto");
      const eccezione = dati.eccezioni?.[giorno];
      const chiuso = eccezione === undefined && festivita.some((h) => projectHoliday(h, d.getUTCFullYear())?.projectedDate === giorno);
      const previsti = chiuso ? 0 : eccezione ?? dati.minutiSettimana[d.getUTCDay()] ?? 0;
      if (previsti > 0) { minuti += previsti; giorni++; }
    }
    if (!giorni) return fermo("nessun_giorno");
    const ore = r.ore_richieste ?? minuti / 60;
    if (ore > minuti / 60) return fermo("troppe_ore");
    if (giorni > 1 && ore !== minuti / 60) return fermo("parziale");
    return { unita: "ore", attuale, consumo: ore, dopo: attuale - ore };
  }

  const unita = r.tipo === "ferie" ? "giorni" : "ore";
  const attuale = Number((r.tipo === "ferie" ? persona.ferie_residue : r.tipo === "permesso" ? persona.permessi_residui_ore : persona.rol_residuo_ore) ?? 0);
  const fermo = (impedimento: Impedimento): SaldoRichiesta => ({ unita, attuale, consumo: null, dopo: null, impedimento });
  const oreGiorno = Number(persona.ore_giornaliere ?? 0);
  if (!persona.giorni_lavorativi?.length || oreGiorno <= 0) return fermo("calendario");
  const giorni = workingDates(r.data_inizio, r.data_fine, persona.giorni_lavorativi, festivita).length;
  if (!giorni) return fermo("nessun_giorno");
  const ore = r.ore_richieste ?? giorni * oreGiorno;
  if (ore > giorni * oreGiorno) return fermo("troppe_ore");
  const consumo = r.tipo !== "ferie" ? ore : r.ore_richieste == null ? giorni : ore / oreGiorno;
  return { unita, attuale, consumo, dopo: attuale - consumo };
}
