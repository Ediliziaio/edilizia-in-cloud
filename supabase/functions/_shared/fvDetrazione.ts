/**
 * A chi spetta la detrazione IRPEF sulla casa (50% abitazione principale, 36% le altre), in un posto solo:
 * la usano la schermata «Immobile», il calcolo finanziario e la creazione del preventivo.
 *
 * Fino al 22/12/2026 il calcolo guardava soltanto il profilo: a un privato con un capannone dava il 50% mentre
 * la schermata diceva «non applicabile», e a un'azienda con un immobile residenziale la schermata prometteva il
 * 50% che il calcolo non dava.
 */
const PROFILI_PRIVATI = ["privato_prima", "privato_seconda", "privato_isee"];

export type DatiDetrazioneFv = {
  archetipo?: string | null;
  cliente_tipo?: string | null;
  tipologia_immobile?: string | null;
};

export function clientePrivatoFv(d: DatiDetrazioneFv): boolean {
  return PROFILI_PRIVATI.includes(d.archetipo ?? "") && (!d.cliente_tipo || d.cliente_tipo === "privato");
}

/** I preventivi vecchi senza tipologia si leggono come abitazioni: è il valore di partenza della schermata. */
export function immobileResidenzialeFv(d: DatiDetrazioneFv): boolean {
  return (d.tipologia_immobile || "residenziale") === "residenziale";
}

export function detrazioneCasaFv(d: DatiDetrazioneFv): boolean {
  return clientePrivatoFv(d) && immobileResidenzialeFv(d);
}

/** Potenza ammessa e tetti del Reddito Energetico Nazionale (DM 8 agosto 2023, artt. 6, 7 e 9). */
export const REDDITO_ENERGETICO = { kwMin: 2, kwMax: 6, quotaFissa: 2000, perKw: 1500, isee: 15000, iseeFamiglia: 30000, figliFamiglia: 4 };

export type DatiRedditoEnergetico = DatiDetrazioneFv & {
  prima_casa?: boolean | null;
  isee?: number | null;
  numero_figli?: number | null;
  potenza_kwp?: number | null;
};

/** Perché il contributo non si conta, detto a chi prepara il preventivo. `null` = si conta. */
export function motivoSenzaRedditoEnergetico(d: DatiRedditoEnergetico): "cliente" | "isee_mancante" | "isee_alto" | "potenza" | null {
  if (!detrazioneCasaFv(d) || !d.prima_casa) return "cliente";
  if (d.isee == null) return "isee_mancante";
  const soglia = (d.numero_figli ?? 0) >= REDDITO_ENERGETICO.figliFamiglia ? REDDITO_ENERGETICO.iseeFamiglia : REDDITO_ENERGETICO.isee;
  if (!(Number(d.isee) >= 0 && Number(d.isee) < soglia)) return "isee_alto";
  const kw = Number(d.potenza_kwp);
  if (!(kw >= REDDITO_ENERGETICO.kwMin && kw <= REDDITO_ENERGETICO.kwMax)) return "potenza";
  return null;
}

/** Il contributo: 2.000 € più 1.500 € per kW, mai più di quanto costa l'impianto. */
export function contributoRedditoEnergetico(d: DatiRedditoEnergetico, costo: number): number {
  if (motivoSenzaRedditoEnergetico(d) !== null || !(costo > 0)) return 0;
  return Math.round(Math.min(costo, REDDITO_ENERGETICO.quotaFissa + REDDITO_ENERGETICO.perKw * Number(d.potenza_kwp)) * 100) / 100;
}
