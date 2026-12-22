/** I periodi proposti in «Esporta i dati». */
import type { PeriodoExport } from "./esportaDatiAzienda";

export type SceltaPeriodo = "tutto" | "anno" | "anno_scorso" | "trimestre_scorso" | "date";

export const PERIODI_EXPORT: Array<{ id: SceltaPeriodo; etichetta: string }> = [
  { id: "tutto", etichetta: "Tutto" },
  { id: "anno", etichetta: "Quest'anno" },
  { id: "anno_scorso", etichetta: "Anno scorso" },
  { id: "trimestre_scorso", etichetta: "Trimestre scorso" },
  { id: "date", etichetta: "Scelgo le date" },
];

const giorno = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** `null` = nessun limite; `undefined` = le due date scritte a mano non vanno bene. */
export function periodoScelto(scelta: SceltaPeriodo, dal: string, al: string, oggi = new Date()): PeriodoExport | null | undefined {
  const anno = oggi.getFullYear();
  switch (scelta) {
    case "tutto": return null;
    case "anno": return { dal: `${anno}-01-01`, al: `${anno}-12-31` };
    case "anno_scorso": return { dal: `${anno - 1}-01-01`, al: `${anno - 1}-12-31` };
    case "trimestre_scorso": {
      const inizio = Math.floor(oggi.getMonth() / 3) * 3 - 3;
      return { dal: giorno(new Date(anno, inizio, 1)), al: giorno(new Date(anno, inizio + 3, 0)) };
    }
    case "date": return dal && al && dal <= al ? { dal, al } : undefined;
  }
}
