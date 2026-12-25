/** Le sezioni delle scelte del tetto e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazioneTetto } from "@/modules/render-tetto/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { FINITURE, INTERVENTI_TETTO, MANTI, MATERIALI_GRONDAIA, TARGET_FALDE } from "./opzioniTetto";

const lattonerie = (c: ConfigurazioneTetto, t: T) => [
  c.grondaie.attivo && `${t("Grondaie e pluviali")}: ${(nome(MATERIALI_GRONDAIA, c.grondaie.materiale, t) ?? "").toLowerCase()}`,
  c.scossaline?.azione === "sostituisci" && t("Scossaline e colmi in lamiera"),
  c.comignoli?.azione === "rinnova" && t("Comignoli"),
  c.fermaneve?.attivo && t("Fermaneve"),
  c.linea_vita?.attivo && t("Linea vita sul colmo"),
].filter((x): x is string => !!x);
const sole = (c: ConfigurazioneTetto, t: T) => [
  c.lucernari.attivo && c.lucernari.azione !== "mantieni" && `${t("Lucernari")}: ${(c.lucernari.azione === "rimuovi" ? t("Rimuovi tutti") : t("Aggiungi nuovi")).toLowerCase()}`,
  c.pannelli_solari?.attivo && t("Pannelli solari"),
].filter((x): x is string => !!x);
const stesso: T = (frase) => frase;

/** «Solo accessori» senza accessori rifarebbe la foto uguale, e costerebbe lo stesso. */
export const tettoCambia = (c: ConfigurazioneTetto) =>
  c.tipo_intervento !== "lattonerie_accessori" || !!c.isolamento?.attivo || lattonerie(c, stesso).length + sole(c, stesso).length > 0 || !!c.note_libere?.trim();

export function sezioniTetto(c: ConfigurazioneTetto): VoceSezione[] {
  return [
    { id: "intervento", nome: "Intervento" },
    { id: "copertura", nome: "Copertura" },
    { id: "lattonerie", nome: "Lattonerie", modificata: lattonerie(c, stesso).length > 0 },
    { id: "sole", nome: "Lucernari e solare", modificata: sole(c, stesso).length > 0 },
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoTetto(c: ConfigurazioneTetto, t: T): RigaRiepilogo[] {
  const soloAccessori = c.tipo_intervento === "lattonerie_accessori";
  return [
    { sezione: "intervento", nome: t("Intervento"), valore: unisci(nome(INTERVENTI_TETTO, c.tipo_intervento ?? "sostituzione_manto", t), nome(TARGET_FALDE, c.target?.scope ?? "tutto_tetto", t)) },
    { sezione: "copertura", nome: t("Copertura"), valore: unisci(!soloAccessori && nome(MANTI, c.manto.tipo, t), !soloAccessori && c.manto.colore_nome, !soloAccessori && nome(FINITURE, c.manto.finitura, t), c.isolamento?.attivo && `${t("Isolamento")} ${c.isolamento.spessore_cm ?? 10} cm`) || null },
    { sezione: "lattonerie", nome: t("Lattonerie"), valore: lattonerie(c, t).join(" · ") || null },
    { sezione: "sole", nome: t("Lucernari e solare"), valore: sole(c, t).join(" · ") || null },
  ];
}
