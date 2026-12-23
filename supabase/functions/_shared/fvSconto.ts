/**
 * Lo sconto di un preventivo fotovoltaico che chiede l'approvazione. Lo usano il wizard, che si ferma prima di
 * emettere, e `fv-genera-pdf`, che non prepara il documento della bozza a chi non può approvarlo.
 *
 * Conta quanto il prezzo sta sotto il listino: lo sconto applicato dal calcolo (già tagliato al massimo delle regole
 * e al margine minimo) oppure, col prezzo a corpo, la differenza dal listino — altrimenti scrivere il prezzo a mano
 * sarebbe la scorciatoia per saltare l'approvazione. Senza prezzi di listino non c'è confronto.
 * La soglia è quella di approvazione; se l'azienda non l'ha messa vale lo sconto massimo (10% senza regole, come nel
 * calcolo), che lo sconto non può già superare ma il prezzo a corpo sì. Le regole sono quelle
 * globali, per il fotovoltaico o senza tipo di lavoro, come in `fv-calcolo-finanziario`.
 */
export interface RegolaScontoFv {
  scope: string;
  tipo_lavoro: string | null;
  importo_min: number | null;
  importo_max: number | null;
  approva_oltre_pct: number | null;
  sconto_max_pct: number | null;
  is_active?: boolean | null;
}

/** Lo stesso ripiego di `fv-calcolo-finanziario` e `discountRules.ts`. */
const SCONTO_MASSIMO_SENZA_REGOLE = 10;

export function scontoDaApprovareFv(
  prezzoPieno: number | null | undefined,
  prezzoNetto: number | null | undefined,
  regole: RegolaScontoFv[],
): { pct: number; soglia: number } | null {
  const pieno = Number(prezzoPieno) || 0, netto = Number(prezzoNetto) || 0, sconto = pieno - netto;
  if (!(pieno > 0) || !(netto > 0) || !(sconto > 0)) return null;
  const valide = regole.filter((r) => {
    const tipo = (r.tipo_lavoro ?? "").trim().toLowerCase();
    return r.is_active !== false && r.scope === "globale" && (!tipo || tipo === "fotovoltaico") &&
      pieno >= Number(r.importo_min ?? 0) && (r.importo_max == null || pieno <= Number(r.importo_max));
  });
  const soglia = valide.length
    ? Math.min(...valide.flatMap((r) => [Number(r.sconto_max_pct ?? 0), ...(r.approva_oltre_pct == null ? [] : [Number(r.approva_oltre_pct)])]))
    : SCONTO_MASSIMO_SENZA_REGOLE;
  const pct = (sconto / pieno) * 100;
  return pct > soglia + 0.005 ? { pct, soglia } : null; // mezzo centesimo di punto: gli arrotondamenti in euro
}
