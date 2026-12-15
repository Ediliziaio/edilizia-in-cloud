const giornoMs = 86400000;
export function andamento(
  serie: {giorno:string; db:number; file:number}[],
  campo: "db" | "file",
) {
  const oggi = serie.at(-1)!;
  const giorni = (p: typeof oggi) =>
    (Date.parse(oggi.giorno) - Date.parse(p.giorno)) / giornoMs;
  const delta = (n: number) => {
    const prima = serie.find((p) => giorni(p) === n);
    return prima ? oggi[campo] - prima[campo] : null;
  };
  const mese = serie.filter((p) => giorni(p) <= 30);
  const durata = giorni(mese[0]);
  const stima = (n: number) =>
    durata >= 7 && mese.length >= 8
      ? Math.max(0, oggi[campo] + ((oggi[campo] - mese[0][campo]) / durata) * n)
      : null;
  return [delta(1), delta(30), stima(183), stima(365)];
}
