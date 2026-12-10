import { addDays, format, isMatch, parseISO } from "date-fns";
import type { ScadenzaPagamento } from "@/types/fatturazione";

export const QUOTE_30_30_40 = [30, 30, 40] as const;
export const GIORNI_30_30_40 = [30, 60, 90] as const;

export function primaScadenzaPiano(scadenze: ScadenzaPagamento[]): string | undefined {
  const valide = scadenze.filter(r => typeof r?.data_scadenza === "string" && isMatch(r.data_scadenza, "yyyy-MM-dd"));
  const aperte = valide.filter(r => !r.pagato);
  return (aperte.length ? aperte : valide).map(r => r.data_scadenza).sort()[0];
}

/** Giorni di calendario dalla data del documento, senza conversioni UTC. */
export function dataScadenzaDaGiorni(dataFattura: string, giorni: number): string | null {
  if (!isMatch(dataFattura, "yyyy-MM-dd") || !Number.isInteger(giorni) || giorni < 0 || giorni > 3650) return null;
  return format(addDays(parseISO(dataFattura), giorni), "yyyy-MM-dd");
}

/**
 * Riallinea gli importi delle scadenze quando cambia il totale da pagare (si aggiunge o
 * tocca un articolo DOPO aver scelto le scadenze), mantenendo le proporzioni fra le rate.
 *
 * Prima il piano restava fermo al totale di quando era stato creato: con gli articoli
 * inseriti dopo (o il totale ancora a zero) le scadenze mostravano importo 0 e la somma
 * non tornava mai, finché qualcuno non notava l'avviso e premeva "Correggi" a mano.
 *
 * Se le rate non erano più in pari col totale precedente, vuol dire che l'utente le ha già
 * scostate apposta (importi scritti a mano): qui non si tocca, resta il solito avviso.
 */
export function riallineaScadenzeAlTotale(
  scadenze: ScadenzaPagamento[],
  totalePrecedente: number,
  nuovoTotale: number,
): ScadenzaPagamento[] {
  if (scadenze.length === 0) return scadenze;
  const vecchio = Number.isFinite(totalePrecedente) ? totalePrecedente : 0;
  const nuovo = Number.isFinite(nuovoTotale) ? nuovoTotale : 0;
  if (Math.abs(nuovo - vecchio) < 0.005) return scadenze;

  const sommaAttuale = scadenze.reduce((s, r) => s + (r.importo ?? 0), 0);
  if (Math.abs(sommaAttuale - vecchio) > 0.01) return scadenze;

  const centesimiTotale = Math.round(nuovo * 100);
  // Senza un totale precedente da cui proporzionare (importi tutti a 0), si riparte
  // in parti uguali, come il primo preset.
  const centesimiVecchio = Math.round(vecchio * 100);
  let assegnato = 0;
  return scadenze.map((r, i) => {
    if (i === scadenze.length - 1) {
      return { ...r, importo: (centesimiTotale - assegnato) / 100 };
    }
    const quotaCentesimi = centesimiVecchio > 0
      ? Math.round((Math.round((r.importo ?? 0) * 100) / centesimiVecchio) * centesimiTotale)
      : Math.round(centesimiTotale / scadenze.length);
    assegnato += quotaCentesimi;
    return { ...r, importo: quotaCentesimi / 100 };
  });
}

/** Ripartisce il totale ai centesimi facendo coincidere la somma con il documento. */
export function scadenze30_30_40(
  totale: number,
  dataBase: Date,
  metodo: ScadenzaPagamento["metodo_pagamento"],
): ScadenzaPagamento[] {
  const centesimi = Math.round(totale * 100);
  let percentuale = 0;
  let assegnato = 0;
  return QUOTE_30_30_40.map((quota, i) => {
    percentuale += quota;
    const cumulativo = Math.round(centesimi * percentuale / 100);
    const importo = (cumulativo - assegnato) / 100;
    assegnato = cumulativo;
    return {
      numero_rata: i + 1,
      data_scadenza: format(addDays(dataBase, GIORNI_30_30_40[i]), "yyyy-MM-dd"),
      importo,
      metodo_pagamento: metodo,
      pagato: false,
    };
  });
}

/** Come nello scadenzario, l'incasso copre prima le date più vicine.
 * L'ultima scadenza assorbe le differenze di arrotondamento e gli storni
 * riducono l'importo esigibile a partire dalle ultime scadenze. */
export function ripartoIncassiScadenze(
  scadenze: ScadenzaPagamento[],
  importi: { incassato: number; residuo: number },
) {
  const daRipartire = scadenze.map((rata, indice) => ({
    indice,
    rata,
    centesimi: Math.round(Number(rata?.importo) * 100),
  })).filter(({ rata, centesimi }) =>
    Number.isFinite(centesimi) && centesimi > 0 && /^\d{4}-\d{2}-\d{2}$/.test(rata?.data_scadenza)
      && isMatch(rata.data_scadenza, "yyyy-MM-dd"),
  ).sort((a, b) => a.rata.data_scadenza.localeCompare(b.rata.data_scadenza));
  // Lo scadenzario gestisce un piano solo quando ha almeno due scadenze valide.
  if (daRipartire.length < 2) return new Map<number, { esigibile: number; incassato: number }>();

  let incassatoDaAssegnare = Math.round(importi.incassato * 100);
  let esigibileDaAssegnare = incassatoDaAssegnare + Math.round(importi.residuo * 100);
  return new Map(daRipartire.map(({ indice, centesimi }, posizione) => {
    const esigibile = posizione === daRipartire.length - 1
      ? esigibileDaAssegnare
      : Math.min(centesimi, esigibileDaAssegnare);
    const incassato = Math.min(esigibile, incassatoDaAssegnare);
    esigibileDaAssegnare -= esigibile;
    incassatoDaAssegnare -= incassato;
    return [indice, { esigibile, incassato }];
  }));
}
