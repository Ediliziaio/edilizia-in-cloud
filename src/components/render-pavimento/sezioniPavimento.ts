/** Le sezioni delle scelte del pavimento e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazionePavimento } from "@/modules/render-pavimento/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { floorUsesTileFormat, woodEssenceApplies, inferVisualEffect } from "../../../shared/render-floor/floorReplacementRules.ts";
import { BATTISCOPA_TIPI, FINITURE, FLOOR_TYPES, PATTERNS, WOOD_ESSENCES } from "./opzioniPavimento";

const battiscopa = (c: ConfigurazionePavimento) => c.battiscopa?.azione === "sostituisci";
/** I materiali continui non hanno uno schema di posa. */
const continuo = (c: ConfigurazionePavimento) =>
  ["cemento_resina", "resina_continua", "microcemento", "moquette", "terrazzo_veneziano"].includes(c.tipo);

export function sezioniPavimento(c: ConfigurazionePavimento): VoceSezione[] {
  return [
    { id: "materiale", nome: "Materiale" },
    { id: "aspetto", nome: "Aspetto" },
    { id: "posa", nome: "Posa" },
    { id: "finiture", nome: "Battiscopa", modificata: battiscopa(c) },
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoPavimento(c: ConfigurazionePavimento, t: T): RigaRiepilogo[] {
  const essenza = woodEssenceApplies(c.tipo, inferVisualEffect(c.tipo, c.effetto_visivo)) ? nome(WOOD_ESSENCES, c.essenza_legno, t) : null;
  return [
    { sezione: "materiale", nome: t("Materiale"), valore: nome(FLOOR_TYPES, c.tipo, t) },
    { sezione: "aspetto", nome: t("Aspetto"), valore: unisci(essenza ?? c.colore_nome, nome(FINITURE, c.finitura, t)) },
    { sezione: "posa", nome: t("Posa"), valore: continuo(c) ? t("Superficie continua, senza fughe") : unisci(nome(PATTERNS, c.pattern_posa, t), floorUsesTileFormat(c.tipo) && c.formato_piastrella) },
    { sezione: "finiture", nome: t("Battiscopa"), valore: battiscopa(c) ? nome(BATTISCOPA_TIPI, c.battiscopa?.tipo, t) ?? t("Sostituisci") : null },
  ];
}
