const numero = (n: number) => String(n).replace(".", ",");
const dettaglio = /(?:^|\n)Prezzo di listino \d+(?:,\d+)? € · Sconto \d+(?:,\d+)?% · Netto \d+(?:,\d+)? €$/;

/** Elimina solo la riga generata da questa applicazione quando cambia il netto. */
export function senzaNotaSconto(nota: string | null) {
  return nota?.replace(dettaglio, "") || null;
}

export function notaSconto(nota: string | null, base: number, pct: number, netto: number) {
  const origine = senzaNotaSconto(nota);
  const pubblico = origine && !/^voce (libera )?del rapportino$/i.test(origine.trim()) ? origine : null;
  return [pubblico, "Prezzo di listino " + numero(base) + " € · Sconto " + numero(pct) + "% · Netto " + numero(netto) + " €"].filter(Boolean).join("\n");
}
