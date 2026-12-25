/** Le sezioni delle scelte della piscina e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazionePiscine } from "@/modules/render-piscine/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { ACCESSI, ACCESSORI, ACQUA, COPING, FORME, OPERAZIONI, RIPRISTINO_LABEL, RIVESTIMENTI, TIPI, ZONE } from "./opzioniPiscine";

const metri = (n: number) => String(n).replace(".", ",");

/** Chi toglie la piscina sceglie solo cosa mettere al suo posto. */
export function sezioniPiscine(c: ConfigurazionePiscine): VoceSezione[] {
  return [
    { id: "intervento", nome: "Intervento" },
    { id: "zona", nome: "Posizione" },
    ...(c.operazione === "remove_existing_pool" ? [] : [
      { id: "vasca", nome: "Vasca" },
      { id: "finiture", nome: "Finiture" },
      { id: "extra", nome: "Accessori", modificata: c.comfort.accessori.length > 0 },
    ]),
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoPiscine(c: ConfigurazionePiscine, t: T): RigaRiepilogo[] {
  const toglie = c.operazione === "remove_existing_pool";
  const { lunghezza_m: lung, larghezza_m: larg } = c.piscina;
  return [
    { sezione: "intervento", nome: t("Intervento"), valore: unisci(nome(OPERAZIONI, c.operazione, t), toglie && c.finiture.superficie_ripristino && t(RIPRISTINO_LABEL[c.finiture.superficie_ripristino])) },
    { sezione: "zona", nome: t("Posizione"), valore: nome(ZONE, c.inserimento.zona, t) },
    ...(toglie ? [] : [
      { sezione: "vasca", nome: t("Vasca"), valore: unisci(nome(TIPI, c.piscina.tipo, t), nome(FORME, c.piscina.forma, t), !!lung && !!larg && `${metri(lung)} × ${metri(larg)} m`) },
      { sezione: "finiture", nome: t("Finiture"), valore: unisci(nome(RIVESTIMENTI, c.finiture.rivestimento_interno, t), nome(ACQUA, c.piscina.colore_acqua, t), nome(COPING, c.finiture.coping, t)) },
      { sezione: "extra", nome: t("Accessori"), valore: unisci(c.comfort.accesso !== "nessuno" && nome(ACCESSI, c.comfort.accesso, t), ...c.comfort.accessori.map((a) => nome(ACCESSORI, a, t))) || null },
    ]),
  ];
}
