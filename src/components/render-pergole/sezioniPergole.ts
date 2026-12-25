/** Le sezioni delle scelte della pergola e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazionePergole } from "@/modules/render-pergole/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { coperturaEffettiva, materialeCoerente } from "../../../shared/render-pergole/pergolaCoerenza.ts";
import { CHIUSURE, COPERTURE, LUCI, MATERIALI, OPERAZIONI, TIPI, ZONE } from "./opzioniPergole";

export const SEZIONI_PERGOLE: VoceSezione[] = [
  { id: "intervento", nome: "Intervento" },
  { id: "zona", nome: "Posizione" },
  { id: "struttura", nome: "Struttura" },
  { id: "copertura", nome: "Copertura e luci" },
  { id: "riepilogo", nome: "Riepilogo" },
];

export function riepilogoPergole(c: ConfigurazionePergole, t: T): RigaRiepilogo[] {
  const copertura = coperturaEffettiva(c.operazione, c.struttura.tipo, c.copertura.tipo) ?? c.copertura.tipo;
  return [
    { sezione: "intervento", nome: t("Intervento"), valore: nome(OPERAZIONI, c.operazione, t) },
    { sezione: "zona", nome: t("Posizione"), valore: nome(ZONE, c.installazione.zona, t) },
    { sezione: "struttura", nome: t("Struttura"), valore: unisci(nome(TIPI, c.struttura.tipo, t), nome(MATERIALI, materialeCoerente(c.struttura.tipo, c.struttura.materiale), t), c.struttura.colore_nome) },
    { sezione: "copertura", nome: t("Copertura e luci"), valore: unisci(nome(COPERTURE, copertura, t), c.chiusure_laterali.tipo !== "nessuna" && nome(CHIUSURE, c.chiusure_laterali.tipo, t), c.illuminazione !== "nessuna" && nome(LUCI, c.illuminazione, t)) },
  ];
}
