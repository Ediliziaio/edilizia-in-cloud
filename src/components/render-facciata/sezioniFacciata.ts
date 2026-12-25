/** Le sezioni delle scelte della facciata e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazioneFacciata } from "@/modules/render-facciata/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { CLADDING_OPTIONS, CLADDING_ZONES, FINISH_OPTIONS, INSULATION_ZONES, INTERVENTION_OPTIONS, PAINT_ZONES } from "./opzioniFacciata";

const AZIONI: Record<string, string> = { aggiungi: "Aggiungi", rimuovi: "Rimuovi", sostituisci: "Sostituisci", vernicia: "Vernicia" };
const ELEMENTI: [keyof ConfigurazioneFacciata["elementi"], string][] = [
  ["cornici_finestre", "Cornici finestre"],
  ["marcapiani", "Marcapiani"],
  ["davanzali", "Davanzali"],
  ["zoccolatura", "Zoccolatura"],
  ["gronde", "Gronde e pluviali"],
  ["balconi_ringhiere", "Balconi e ringhiere"],
  ["persiane", "Persiane e scuri"],
];
const elementiCambiati = (c: ConfigurazioneFacciata) =>
  ELEMENTI.filter(([k]) => { const azione = c.elementi[k]?.azione; return !!azione && azione !== "mantieni"; });

/** Almeno una cosa cambia: altrimenti il render rifarebbe la foto e costerebbe lo stesso. */
export const facciataCambia = (c: ConfigurazioneFacciata) =>
  c.intonaco.attivo || c.rivestimento.attivo || c.cappotto.attivo || elementiCambiati(c).length > 0;

export function sezioniFacciata(c: ConfigurazioneFacciata): VoceSezione[] {
  return [
    { id: "tipo", nome: "Intervento" },
    { id: "intonaco", nome: "Intonaco", modificata: c.intonaco.attivo },
    { id: "rivestimento", nome: "Rivestimento", modificata: c.rivestimento.attivo },
    { id: "cappotto", nome: "Cappotto", modificata: c.cappotto.attivo },
    { id: "elementi", nome: "Dettagli", modificata: elementiCambiati(c).length > 0 },
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoFacciata(c: ConfigurazioneFacciata, t: T): RigaRiepilogo[] {
  return [
    { sezione: "tipo", nome: t("Intervento"), valore: nome(INTERVENTION_OPTIONS, c.tipo_intervento, t) },
    { sezione: "intonaco", nome: t("Intonaco"), valore: c.intonaco.attivo ? unisci(c.intonaco.colore_nome, nome(FINISH_OPTIONS, c.intonaco.finitura, t), nome(PAINT_ZONES, c.intonaco.zona, t)) : null },
    { sezione: "rivestimento", nome: t("Rivestimento"), valore: c.rivestimento.attivo ? unisci(nome(CLADDING_OPTIONS, c.rivestimento.tipo, t), nome(CLADDING_ZONES, c.rivestimento.zona, t)) : null },
    { sezione: "cappotto", nome: t("Cappotto"), valore: c.cappotto.attivo ? unisci(`${c.cappotto.spessore_cm} cm`, nome(INSULATION_ZONES, c.cappotto.zona, t)) : null },
    { sezione: "elementi", nome: t("Dettagli"), valore: elementiCambiati(c).map(([k, n]) => `${t(n)}: ${t(AZIONI[c.elementi[k]!.azione] ?? c.elementi[k]!.azione).toLowerCase()}`).join(" · ") || null },
  ];
}
