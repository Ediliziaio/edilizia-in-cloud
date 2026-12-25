/** Le sezioni delle scelte delle persiane e il loro riepilogo, con le stesse parole dei pulsanti. */
import type { ConfigurazionePersiane } from "@/modules/render-persiane/lib/types";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci, type T } from "@/components/render/guscio/parole";
import { TIPI_FISSI, TIPI_SU_GUIDE } from "../../../shared/render-persiane/promptFragments.ts";
import { EFFETTI_LEGNO, MATERIALI, OPERAZIONI, STATI_APERTURA, STATI_TELO, TIPI_PERSIANA } from "./opzioniPersiane";

/** Chi toglie le persiane non ne sceglie di nuove; chi cambia colore tiene il modello che c'è. */
const sceglieModello = (c: ConfigurazionePersiane) => c.operazione !== "rimuovi" && c.operazione !== "cambia_colore";

export function sezioniPersiane(c: ConfigurazionePersiane): VoceSezione[] {
  return [
    { id: "intervento", nome: "Intervento" },
    ...(sceglieModello(c) ? [{ id: "modello", nome: "Modello" }] : []),
    ...(c.operazione !== "rimuovi" ? [{ id: "finitura", nome: "Colore" }] : []),
    { id: "dettagli", nome: "Dettagli" },
    { id: "riepilogo", nome: "Riepilogo" },
  ];
}

export function riepilogoPersiane(c: ConfigurazionePersiane, t: T): RigaRiepilogo[] {
  const aperture = c.target_mode === "selected_openings"
    ? t("{n} aperture scelte", { n: c.selected_opening_ids?.length ?? 0 })
    : c.target_mode === "main_opening" ? t("Solo apertura principale") : t("Tutte le aperture");
  const colore = c.colore_mode === "legno"
    ? nome(EFFETTI_LEGNO, c.effetto_legno ?? "rovere_chiaro", t)
    : unisci(c.colore_nome, c.colore_ral && `RAL ${c.colore_ral}`);
  const stato = c.operazione === "rimuovi" || (sceglieModello(c) && TIPI_FISSI.has(c.tipo))
    ? null
    : nome(sceglieModello(c) && TIPI_SU_GUIDE.has(c.tipo) ? STATI_TELO : STATI_APERTURA, c.stato_apertura, t);
  return [
    { sezione: "intervento", nome: t("Intervento"), valore: unisci(nome(OPERAZIONI, c.operazione, t), aperture) },
    ...(sceglieModello(c) ? [{ sezione: "modello", nome: t("Modello"), valore: nome(TIPI_PERSIANA, c.tipo, t) }] : []),
    ...(c.operazione !== "rimuovi" ? [{ sezione: "finitura", nome: t("Colore"), valore: unisci(sceglieModello(c) && nome(MATERIALI, c.materiale, t), colore) }] : []),
    ...(stato ? [{ sezione: "dettagli", nome: t("Dettagli"), valore: stato }] : []),
  ];
}
