import type { RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";
import type { RigaPercorso } from "@/lib/agenzia/kpi";

export const centesimi = (n: number) => Math.round(n * 100) / 100;
export function importo(s: string) {
  if (!/^-?\d{1,10}([.,]\d{1,2})?$/.test(s.trim())) return null;
  return Number(s.trim().replace(",", "."));
}

export function controlloStudio(r: RigaQuadroStudio) {
  const controlli = [
    [r.scartate, "fatture scartate"],
    [r.bozze, "bozze"],
    [r.da_contabilizzare, "fatture da registrare"],
    [r.possibili_doppioni, "possibili doppioni"],
    [r.incassi_scaduti, "incassi scaduti"],
    [r.pagamenti_scaduti, "pagamenti scaduti"],
  ] as const;
  if (!controlli.every(([n]) => Number.isFinite(n))) return null;
  const problemi = controlli.filter(([n]) => n > 0).map(([, nome]) => nome);
  return { problemi, totale: controlli.length, urgenti: r.scartate > 0 || r.pagamenti_scaduti > 0 };
}

export function simulazioneCassa(saldo: number, periodi: { entrate: number; uscite: number }[], ritardo: boolean) {
  let cassa = saldo;
  return periodi.map(({ entrate, uscite }, i) => {
    const incasso = ritardo ? (periodi[i - 1]?.entrate ?? 0) : entrate;
    cassa = centesimi(cassa + incasso - uscite);
    return { giorni: (i + 1) * 30, incasso, uscite, cassa };
  });
}

export function economia(
  r: RigaPercorso,
  margine: number | null,
  accettati: number | null,
  cantieri: number | null,
) {
  const spesa = Number(r.spesa);
  const costo = (n: number | null) =>
    n && Number.isInteger(n) && n > 0 && spesa > 0 ? centesimi(spesa / n) : null;
  const valore = Number(r.valore_ordini);
  const lordo =
    valore > 0 && margine !== null && margine <= 100 && Number.isFinite(margine)
      ? centesimi((valore * margine) / 100)
      : null;
  return {
    preventivo: costo(accettati),
    cantiere: costo(cantieri),
    lordo,
    netto: lordo === null || !(spesa > 0) ? null : centesimi(lordo - spesa),
    pareggio: valore > 0 && spesa > 0 ? centesimi((spesa / valore) * 100) : null,
  };
}

export function indiceAttenzione(avvisi: readonly { grave: boolean }[]) {
  // Indice di priorità, non una previsione statistica.
  return Math.max(0, 100 - avvisi.reduce((tot, a) => tot + (a.grave ? 30 : 10), 0));
}
