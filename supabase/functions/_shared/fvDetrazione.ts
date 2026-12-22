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
