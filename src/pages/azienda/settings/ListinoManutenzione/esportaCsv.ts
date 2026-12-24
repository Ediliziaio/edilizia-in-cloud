/**
 * Esporta in CSV le tre parti di Manutenzione, con lo stesso formato del listino «Manodopera e servizi»: punto e virgola,
 * decimali con la virgola, testo protetto dalle formule di Excel (neutralizeCsvFormula).
 */
import Papa from "papaparse";
import { neutralizeCsvFormula } from "@/lib/csvExport";
import type { SchedaManutenzione } from "../SettingsTariffe/schede";
import type { ListinoPrezzo, TipoImpianto, TipoIntervento } from "./types";
import { IVA_MANUTENZIONE_PCT, UNITA_LABEL, categoriaBadge } from "./constants";

const testo = (v: string | null | undefined) => neutralizeCsvFormula(v ?? "");
const numero = (n: number | null | undefined, decimali = 2) =>
  n == null || !Number.isFinite(Number(n)) ? "" : Number(n).toFixed(decimali).replace(".", ",");
const stato = (attivo: boolean) => (attivo ? "Attivo" : "Disattivato");

export function csvManutenzione(
  scheda: SchedaManutenzione,
  dati: { tipiImpianto: TipoImpianto[]; tipiIntervento: TipoIntervento[]; listino: ListinoPrezzo[] },
): string {
  if (scheda === "impianti") {
    return Papa.unparse({
      fields: ["Nome", "Icona", "Ordine", "Prezzi collegati", "Stato"],
      data: dati.tipiImpianto.map((t) => [
        testo(t.nome), t.icona ?? "", t.ordine ?? "",
        dati.listino.filter((l) => l.tipo_impianto_id === t.id).length, stato(t.attivo),
      ]),
    }, { delimiter: ";" });
  }
  if (scheda === "interventi") {
    return Papa.unparse({
      fields: ["Nome", "Categoria", "Durata stimata (h)", "Prezzi collegati", "Stato"],
      data: dati.tipiIntervento.map((t) => [
        testo(t.nome), t.categoria ? categoriaBadge(t.categoria).label : "", numero(t.durata_stimata_h, 1),
        dati.listino.filter((l) => l.tipo_intervento_id === t.id).length, stato(t.attivo),
      ]),
    }, { delimiter: ";" });
  }
  const impianto = new Map(dati.tipiImpianto.map((t) => [t.id, t.nome]));
  const intervento = new Map(dati.tipiIntervento.map((t) => [t.id, t.nome]));
  return Papa.unparse({
    fields: ["Impianto", "Intervento", "Unità", "Prezzo", "IVA %", "Prezzo con IVA", "Valido dal", "Valido al", "Note", "Stato"],
    data: dati.listino.map((l) => {
      const prezzo = Number(l.prezzo_base) || 0;
      const iva = l.iva_percentuale ?? IVA_MANUTENZIONE_PCT;
      return [
        testo(l.tipo_impianto?.nome ?? impianto.get(l.tipo_impianto_id)),
        testo(l.tipo_intervento?.nome ?? intervento.get(l.tipo_intervento_id)),
        UNITA_LABEL[l.unita as keyof typeof UNITA_LABEL] ?? testo(l.unita),
        numero(prezzo), iva, numero(prezzo * (1 + iva / 100)),
        l.valido_dal ?? "", l.valido_al ?? "", testo(l.note), stato(l.attivo),
      ];
    }),
  }, { delimiter: ";" });
}

/** Il nome del file: «manutenzione-impianti-2026-12-19.csv». */
export function nomeFileManutenzione(scheda: SchedaManutenzione, oggi = new Date()): string {
  return `manutenzione-${scheda}-${oggi.toISOString().slice(0, 10)}.csv`;
}
