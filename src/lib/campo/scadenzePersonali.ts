import { statiDocumenti } from "@/lib/personale/statiDocumenti";

/**
 * Le scadenze personali da avvisare in Home (collaudo 23/11/2026): visita medica, corsi, patentini.
 * La pagina Documenti le mostrava già, ma solo a chi la apriva. Stessa regola dell'ufficio e del cron
 * (`statiDocumenti`, soglia = `alert_giorni_prima` del documento; chi è già rinnovato non si avvisa). Prima gli
 * scaduti, poi i più vicini.
 */
export interface DocumentoConScadenza {
  id: string;
  categoria: string;
  titolo: string | null;
  data_scadenza: string | null;
  alert_giorni_prima: number | null;
}

export interface ScadenzaDaAvvisare extends DocumentoConScadenza {
  stato: "scaduto" | "in_scadenza";
}

export function scadenzeDaAvvisare(documenti: readonly DocumentoConScadenza[]): ScadenzaDaAvvisare[] {
  const stati = statiDocumenti(documenti);
  return documenti
    .map(d => ({ ...d, stato: stati.get(d.id)!.stato }))
    .filter((d): d is ScadenzaDaAvvisare => d.stato === "scaduto" || d.stato === "in_scadenza")
    .sort((a, b) => (a.stato === b.stato ? String(a.data_scadenza).localeCompare(String(b.data_scadenza)) : a.stato === "scaduto" ? -1 : 1));
}
