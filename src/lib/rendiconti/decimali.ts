// Stessa aritmetica decimale di numeric in PostgreSQL. Un solo arrotondamento per riga.
function frazione(n: number) {
  if (!Number.isFinite(n)) throw new RangeError("Valore non valido");
  const [mantissa, esponente = "0"] = String(n).split("e");
  const scala = (mantissa.split(".")[1]?.length ?? 0) - Number(esponente);
  return [
    BigInt(mantissa.replace(".", "")) * 10n ** BigInt(Math.max(-scala, 0)),
    10n ** BigInt(Math.max(scala, 0)),
  ];
}

function euro(n: bigint, d: bigint) {
  const segno = n < 0n ? -1n : 1n;
  return Number(segno * ((segno * n * 200n + d) / (2n * d))) / 100;
}

export function importoDecimale(quantita: number, prezzo: number, variazione = 0) {
  const [q, a] = frazione(quantita);
  const [p, b] = frazione(prezzo);
  const [v, c] = frazione(variazione);
  return euro(q * p * (100n * c + v), a * b * 100n * c);
}

export function calcolaIva(totale: number, aliquota: number, compresa: boolean) {
  const [n, d] = frazione(totale);
  const [p, b] = frazione(aliquota);
  return compresa ? euro(n * 100n * b, d * (100n * b + p)) : euro(n * p, d * 100n * b);
}
