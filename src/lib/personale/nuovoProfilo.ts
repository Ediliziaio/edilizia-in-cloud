import type {HrProfilo} from "@/types/hr";
/** A contract, nationality or opening leave balance is company/person specific.
 * New records stay incomplete until HR supplies those values; existing records
 * and explicitly supplied zero balances must retain their meaning. */
export const NUOVO_PROFILO_CONTRATTO: Pick<HrProfilo, "tipo_contratto"|"orario_tipo"|"ore_settimanali"|"ore_giornaliere"|"pausa_pranzo_minuti"|"giorni_lavorativi"|"ferie_anno_giorni"|"ferie_residue"|"permessi_anno_ore"|"permessi_residui_ore"|"rol_anno_ore"|"rol_residuo_ore"|"ccnl"|"nazionalita"> = {
  tipo_contratto: null,
  orario_tipo: null,
  ore_settimanali: null,
  ore_giornaliere: null,
  pausa_pranzo_minuti: null,
  giorni_lavorativi: [] as string[],
  ferie_anno_giorni: null,
  ferie_residue: null,
  permessi_anno_ore: null,
  permessi_residui_ore: null,
  rol_anno_ore: null,
  rol_residuo_ore: null,
  ccnl: null,
  nazionalita: null,
};
