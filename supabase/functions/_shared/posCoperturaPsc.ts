/** Quali pagine del PSC sono entrate nell'analisi e quali no. Gli elenchi sono intervalli leggibili: «1-3, 7». */
export interface CoperturaPsc {
  revisione: string;
  totale: number;
  usate: string;
  /** Entrate nell'analisi solo con la prima parte del testo. */
  parziali: string;
  escluse: string;
}

export function intervalliPagine(pagine: number[]): string {
  const ordinate = [...new Set(pagine)].sort((a, b) => a - b);
  const gruppi: [number, number][] = [];
  for (const n of ordinate) {
    const ultimo = gruppi.at(-1);
    if (ultimo && n === ultimo[1] + 1) ultimo[1] = n;
    else gruppi.push([n, n]);
  }
  return gruppi.map(([da, a]) => da === a ? `${da}` : `${da}-${a}`).join(", ");
}

/** Le pagine bianche non contano fra quelle rimaste fuori: non c'era niente da analizzare. */
export function coperturaPsc(dati: {
  revisione: string; totale: number; usate: number[]; parziali: number[]; bianche?: number[];
}): CoperturaPsc {
  const totale = Math.max(dati.totale, ...dati.usate);
  const fuori = new Set([...dati.usate, ...(dati.bianche ?? [])]);
  return {
    revisione: dati.revisione, totale,
    usate: intervalliPagine(dati.usate),
    parziali: intervalliPagine(dati.parziali),
    escluse: intervalliPagine(Array.from({ length: totale }, (_, i) => i + 1).filter(n => !fuori.has(n))),
  };
}

export function normalizzaCoperturaPsc(v: unknown): CoperturaPsc | undefined {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  // Un elenco troncato direbbe il falso: se non è valido si scarta tutto il dato.
  const elenco = (x: unknown) => typeof x === "string" && x.length <= 20_000 && /^(?:\d+(?:-\d+)?(?:, \d+(?:-\d+)?)*)?$/.test(x) ? x : null;
  const usate = elenco(o.usate), parziali = elenco(o.parziali), escluse = elenco(o.escluse);
  if (!usate || parziali === null || escluse === null || typeof o.totale !== "number" || !Number.isSafeInteger(o.totale) || o.totale < 1) return undefined;
  return { revisione: typeof o.revisione === "string" ? o.revisione.trim().slice(0, 80) : "", totale: o.totale, usate, parziali, escluse };
}
