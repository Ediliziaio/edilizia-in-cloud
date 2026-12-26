/**
 * Ricavi e costi mese per mese dalle stesse voci del conto economico (25/12/2026).
 *
 * I grafici leggevano `cg_get_ce_mensile`, che somma solo i costi con una voce assegnata: con i costi
 * da classificare la linea restava a zero mentre il conto economico dell'anno ne contava milioni, e
 * nessun mese risultava in rosso. Qui i costi sono quelli del conto economico, imposte escluse, come
 * nel pareggio (`cg_get_bep`): la somma dei dodici mesi torna col totale dell'anno.
 */
import type { CEMeseDettaglio, VoceCE } from "@/hooks/controlloGestione/useCEriclassificato";

/** Gli stessi codici del pareggio. 12 (proventi finanziari) e 13 (ricavi extra) si sottraggono. */
const CODICI_COSTO = ["03", "04", "05", "06", "07", "08", "08b", "09", "10", "11", "14"];
const CODICI_IN_MENO = ["12", "13"];
export const CODICE_NON_CLASSIFICATI = "08b";

export function valoreVoce(voci: VoceCE[], codice: string): number {
  return Number(voci.find((v) => v.codice === codice)?.valore) || 0;
}

export function costiTotali(voci: VoceCE[]): number {
  const somma = (codici: string[]) => codici.reduce((s, c) => s + valoreVoce(voci, c), 0);
  return somma(CODICI_COSTO) - somma(CODICI_IN_MENO);
}

/**
 * Ricavi e costi di un mese per il controllo della copertura (Verifica costi). Dalla serie classificata
 * si prendono solo i costi variabili; i fissi sono tutto il resto del conto economico del mese, come nel
 * pareggio. `da_classificare` dice quanta parte dei fissi è lì solo perché non ha ancora una voce.
 */
export function meseCompleto(costiVariabili: number, voci: VoceCE[]) {
  const variabili = Number(costiVariabili) || 0;
  return {
    ricavi: valoreVoce(voci, "01"),
    costi_var: variabili,
    costi_fissi: Math.round((costiTotali(voci) - variabili) * 100) / 100,
    da_classificare: valoreVoce(voci, CODICE_NON_CLASSIFICATI),
  };
}

export interface MeseRicaviCosti {
  mese: number;
  ricavi: number;
  costi: number;
  ricaviCum: number;
  costiCum: number;
}

export function serieRicaviCosti(mesi: CEMeseDettaglio[]): MeseRicaviCosti[] {
  let ricaviCum = 0;
  let costiCum = 0;
  return [...mesi].sort((a, b) => a.mese - b.mese).map(({ mese, voci }) => {
    const ricavi = valoreVoce(voci, "01");
    const costi = costiTotali(voci);
    ricaviCum += ricavi;
    costiCum += costi;
    return { mese, ricavi, costi, ricaviCum, costiCum };
  });
}

/** Quanto dei costi dell'anno non ha ancora una voce: finché c'è, il pareggio è una stima. */
export function nonClassificati(mesi: CEMeseDettaglio[]): number {
  return mesi.reduce((s, m) => s + valoreVoce(m.voci, CODICE_NON_CLASSIFICATI), 0);
}
