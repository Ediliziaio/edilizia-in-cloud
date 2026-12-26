/** Le sezioni delle scelte della stanza e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazioneStanza } from "@/modules/render-stanza/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { roomVisualChoices } from "../../../shared/render-references/roomVisualCatalog.ts";
import { INTENSITA, TIPI_STANZA } from "./opzioniStanza";

const interventi = (c: ConfigurazioneStanza): string[] => ([
  [c.verniciatura.attivo, "Verniciatura pareti"],
  [c.pavimento.attivo, "Pavimento"],
  [c.arredo.attivo, "Arredo"],
  [c.soffitto.attivo, "Soffitto"],
  [c.illuminazione.attivo, "Illuminazione"],
  [c.carta_da_parati.attivo, "Carta da parati"],
  [c.rivestimento_pareti.attivo, "Rivestimento pareti"],
  [c.tende.attivo, "Tende"],
  [c.tipo_stanza === "cucina" && c.restyling_cucina?.attivo, "Restyling cucina"],
  [c.spazi_dettagli?.attivo, "Spazi e dettagli"],
] as [boolean | undefined, string][]).filter(([attivo]) => attivo).map(([, n]) => n);

/** «Leggero» cambia solo gli interventi scelti: senza nessuno rifarebbe la foto uguale, e costerebbe lo stesso. */
export const stanzaCambia = (c: ConfigurazioneStanza) =>
  c.intensita !== "leggero" || interventi(c).length > 0 || !!c.note_libere?.trim();

export function sezioniStanza(c: ConfigurazioneStanza): VoceSezione[] {
  return [
    { id: "ambiente", nome: "Stanza e idee" },
    { id: "stile", nome: "Stile" },
    { id: "interventi", nome: "Interventi", modificata: interventi(c).length > 0 },
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoStanza(c: ConfigurazioneStanza, t: T): RigaRiepilogo[] {
  return [
    { sezione: "ambiente", nome: t("Stanza"), valore: nome(TIPI_STANZA, c.tipo_stanza, t) },
    { sezione: "ambiente", nome: t("Richiesta"), valore: c.note_libere?.trim() || t("Nessuna") },
    { sezione: "stile", nome: t("Stile"), valore: unisci(nome(roomVisualChoices("style", c), c.stile_target, t), nome(INTENSITA, c.intensita, t)) },
    { sezione: "interventi", nome: t("Interventi"), valore: interventi(c).map((n) => t(n)).join(" · ") || null },
  ];
}
