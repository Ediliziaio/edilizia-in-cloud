// Cent e punti base. Arrotonda per eccesso per rispettare il margine obiettivo.
export function stimaOfferta(materiali: number, posa: number, trasporto: number, margine: number, sconto: number) {
  if (![materiali, posa, trasporto, margine, sconto].every(v => Number.isFinite(v) && v >= 0)) return null;
  const costo = [materiali, posa, trasporto].reduce((tot, v) => tot + Math.round(v * 100), 0);
  const m = 10000 - Math.round(margine * 100);
  const s = 10000 - Math.round(sconto * 100);
  if (m <= 0 || s <= 0) return null;
  const minimo = Math.ceil(costo * 10000 / m);
  const lordo = Math.ceil(minimo * 10000 / s);
  if (!Number.isSafeInteger(lordo * 10000)) return null;
  return { costo: costo / 100, lordo: lordo / 100, netto: Math.round(lordo * s / 10000) / 100 };
}
