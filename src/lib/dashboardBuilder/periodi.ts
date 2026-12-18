/**
 * Periodi del Dashboard Studio: l'intervallo di un filtro e quello con cui confrontarlo.
 *
 * Il database (`_dashboard_parse_period`) ragiona in UTC e qui si fa lo stesso,
 * così l'intervallo del confronto combacia con quello del numero principale.
 *
 * Il «periodo prima» non è sempre «altrettanti giorni indietro»: chi guarda
 * «questo mese» al 18 si aspetta il confronto col mese scorso fino al 18, non
 * coi 18 giorni che finiscono il 30. Quindi i periodi di calendario scalano di
 * un mese, un trimestre o un anno; quelli mobili della propria lunghezza.
 */
import type { PeriodPreset, WidgetFilter } from "./types";

export interface Intervallo {
  from: Date;
  to: Date;
}

const GIORNO = 86_400_000;

const inizioGiorno = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const inizioMese = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const inizioTrimestre = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1));
const inizioAnno = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
/** Lunedì, come `date_trunc('week')`. */
const inizioSettimana = (d: Date) => {
  const g = inizioGiorno(d);
  const daLunedi = (g.getUTCDay() + 6) % 7;
  return new Date(g.getTime() - daLunedi * GIORNO);
};

/** Sposta di N mesi tenendo giorno e ora; il 31 su un mese corto diventa l'ultimo giorno (anche il 29/02). */
export function spostaMesi(d: Date, mesi: number): Date {
  const anno = d.getUTCFullYear();
  const mese = d.getUTCMonth() + mesi;
  const ultimoGiorno = new Date(Date.UTC(anno, mese + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    anno, mese, Math.min(d.getUTCDate(), ultimoGiorno),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds(),
  ));
}

/** Un «al» scritto come sola data vale fino a fine giornata: l'ultimo giorno è compreso. */
export function fineGiornataSeSoloData(valore: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(valore) ? `${valore}T23:59:59.999Z` : valore;
}

/** Il filtro come va mandato al database: l'ultimo giorno di un periodo a mano è compreso. */
export function filtroNormalizzato<T extends WidgetFilter | null | undefined>(filtro: T): T {
  if (!filtro || filtro.period !== "custom" || !filtro.to) return filtro;
  return { ...filtro, to: fineGiornataSeSoloData(filtro.to) };
}

/** L'intervallo di un filtro, con le stesse regole del database. */
export function intervalloDelFiltro(filtro: WidgetFilter | null | undefined, adesso = new Date()): Intervallo {
  const periodo = (filtro?.period ?? "this_month") as PeriodPreset;
  const oggi = inizioGiorno(adesso);
  switch (periodo) {
    case "today": return { from: oggi, to: adesso };
    case "yesterday": return { from: new Date(oggi.getTime() - GIORNO), to: new Date(oggi.getTime() - 1) };
    case "last_7_days": return { from: new Date(adesso.getTime() - 7 * GIORNO), to: adesso };
    case "last_30_days": return { from: new Date(adesso.getTime() - 30 * GIORNO), to: adesso };
    case "last_90_days": return { from: new Date(adesso.getTime() - 90 * GIORNO), to: adesso };
    case "this_week": return { from: inizioSettimana(adesso), to: adesso };
    case "last_month": return { from: spostaMesi(inizioMese(adesso), -1), to: new Date(inizioMese(adesso).getTime() - 1) };
    case "this_quarter": return { from: inizioTrimestre(adesso), to: adesso };
    case "last_quarter": return { from: spostaMesi(inizioTrimestre(adesso), -3), to: new Date(inizioTrimestre(adesso).getTime() - 1) };
    case "this_year":
    case "ytd": return { from: inizioAnno(adesso), to: adesso };
    case "last_year": return { from: spostaMesi(inizioAnno(adesso), -12), to: new Date(inizioAnno(adesso).getTime() - 1) };
    case "custom": {
      const from = filtro?.from ? new Date(filtro.from) : inizioMese(adesso);
      const to = filtro?.to ? new Date(fineGiornataSeSoloData(filtro.to)) : adesso;
      return {
        from: Number.isNaN(from.getTime()) ? inizioMese(adesso) : from,
        to: Number.isNaN(to.getTime()) ? adesso : to,
      };
    }
    case "this_month":
    default: return { from: inizioMese(adesso), to: adesso };
  }
}

export type Confronto = "prev_period" | "prev_year";

/** L'intervallo con cui confrontare: stesso tratto del periodo prima, o lo stesso tratto un anno fa. */
export function intervalloDiConfronto(
  filtro: WidgetFilter | null | undefined,
  confronto: Confronto,
  adesso = new Date(),
): Intervallo {
  const { from, to } = intervalloDelFiltro(filtro, adesso);
  if (confronto === "prev_year") return { from: spostaMesi(from, -12), to: spostaMesi(to, -12) };

  const periodo = (filtro?.period ?? "this_month") as PeriodPreset;
  switch (periodo) {
    case "this_month":
    case "last_month":
      return { from: spostaMesi(from, -1), to: fineSpostata(to, -1, periodo === "last_month") };
    case "this_quarter":
    case "last_quarter":
      return { from: spostaMesi(from, -3), to: fineSpostata(to, -3, periodo === "last_quarter") };
    case "this_year":
    case "ytd":
    case "last_year":
      return { from: spostaMesi(from, -12), to: fineSpostata(to, -12, periodo === "last_year") };
    case "this_week":
      return { from: new Date(from.getTime() - 7 * GIORNO), to: new Date(to.getTime() - 7 * GIORNO) };
    case "today":
    case "yesterday":
      return { from: new Date(from.getTime() - GIORNO), to: new Date(to.getTime() - GIORNO) };
    default: {
      // Periodi mobili e a mano: altrettanto tempo, subito prima, senza sovrapporsi.
      const durata = to.getTime() - from.getTime();
      return { from: new Date(from.getTime() - durata - 1), to: new Date(from.getTime() - 1) };
    }
  }
}

/** La fine di un periodo chiuso è «un attimo prima del mese dopo»: spostata, resta la fine del suo mese. */
function fineSpostata(to: Date, mesi: number, periodoChiuso: boolean): Date {
  if (!periodoChiuso) return spostaMesi(to, mesi);
  const inizioDopo = new Date(to.getTime() + 1);
  return new Date(spostaMesi(inizioDopo, mesi).getTime() - 1);
}

/** Il filtro da mandare al database per leggere il periodo di confronto. */
export function filtroDiConfronto(
  filtro: WidgetFilter | null | undefined,
  confronto: Confronto,
  adesso = new Date(),
): WidgetFilter {
  const { from, to } = intervalloDiConfronto(filtro, confronto, adesso);
  return { ...(filtro ?? {}), period: "custom", from: from.toISOString(), to: to.toISOString() };
}
