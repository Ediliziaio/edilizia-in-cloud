/** La stessa tolleranza del preventivatore ammette tre rate da 33,33%. */
export function pianoRateValido(percentuali: number[]) {
  return (
    percentuali.every((p) => Number.isFinite(p) && p >= 0 && p <= 100) &&
    Math.abs(percentuali.reduce((s, p) => s + p, 0) - 100) < 0.05
  );
}

/** Il saldo assorbe gli arrotondamenti solo per i piani completi. */
export function importiRatePdf(
  totale: number,
  percentuali: number[],
): number[] {
  let residuo = Math.round(totale * 100);
  const completo = pianoRateValido(percentuali);
  const ultima = percentuali.reduce((idx, p, i) => (p > 0 ? i : idx), -1);
  const centesimi = residuo;
  return percentuali.map((p, i) => {
    const quota = Math.round((centesimi * p) / 100);
    if (!completo) return quota / 100;
    const importo = i === ultima ? residuo : Math.min(residuo, quota);
    residuo -= importo;
    return importo / 100;
  });
}
