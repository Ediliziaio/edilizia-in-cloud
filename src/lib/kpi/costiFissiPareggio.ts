/**
 * I costi fissi del punto di pareggio, con il personale contato una volta sola (21/12/2026).
 *
 * Il pareggio è costi fissi ÷ margine % delle commesse. Quel margine è già al netto di
 * `costo_manodopera`, cioè delle ore interne dei rapportini (`order_employees`) e delle
 * squadre esterne. Prima i costi fissi sommavano:
 *   - gli stipendi di TUTTI i dipendenti attivi (`costoMensileVero`), operai compresi;
 *   - e in più le voci di `company_costs` di categoria stipendi, personale, contributi…
 * Gli operai pesavano due volte (le ore nelle commesse e lo stipendio nei fissi), a volte tre.
 *
 * La regola, la stessa del conto economico del CdG (i cedolini sostituiscono, non si sommano):
 * 1. Il personale ha UNA fonte: gli stipendi dell'anagrafica se ci sono; altrimenti le voci di
 *    personale dei costi fissi. Con l'anagrafica, quelle voci escono dal conto.
 * 2. Da quella fonte si toglie la quota già assorbita dalle commesse: la media mensile delle
 *    ore INTERNE dei rapportini sulla stessa finestra di 12 mesi del venduto. Le squadre esterne
 *    no: sono fatture di terzi, non stipendi. Il residuo (ufficio, tempi morti, ferie) resta
 *    costo fisso; non scende sotto zero.
 */
import { destinazioneCosto } from "@/lib/controlloGestione/strutturaCommessa";

export interface FixedCostBreakdown {
  category: string;
  amount: number;
}

const radice = (valore: string | null | undefined) =>
  (valore ?? "").toLocaleLowerCase("it-IT").normalize("NFD").replace(/[^a-z]/g, "");

/** Categoria di costo che è personale: stipendi, salari, contributi, TFR, F24, cedolini, «personale». */
export function eCategoriaPersonale(categoria: string | null | undefined): boolean {
  if (!categoria || !categoria.trim()) return false;
  if (radice(categoria).startsWith("personal")) return true;
  return destinazioneCosto({ category: categoria }) === "gia_contato";
}

export interface CostiFissiPareggio {
  /** Costi fissi per categoria, SENZA le voci di personale (il personale è una riga a parte). */
  fixedCosts: FixedCostBreakdown[];
  /** Il personale prima di togliere le commesse: anagrafica, o le voci di personale se manca. */
  personaleLordo: number;
  /** Quanto delle voci di personale dei costi fissi è uscito perché c'è l'anagrafica. */
  vociPersonaleEscluse: number;
  /** La parte di personale già nel margine delle commesse (al massimo il personale lordo). */
  quotaNelleCommesse: number;
  /** Il personale che resta costo fisso. */
  personaleResiduo: number;
  /** Costi fissi mensili totali per il pareggio. */
  totale: number;
}

export function costiFissiPareggio({
  parti,
  stipendiAnagrafica,
  manodoperaInternaMensile,
}: {
  /** Le parti mensili dei costi fissi, già per categoria (`partiPerCategoria`). */
  parti: Array<{ categoria: string | null; importo: number }>;
  /** Costo mensile vero dei dipendenti attivi. */
  stipendiAnagrafica: number;
  /** Media mensile delle ore interne dei rapportini sulle commesse (12 mesi). */
  manodoperaInternaMensile: number;
}): CostiFissiPareggio {
  const perCategoria = new Map<string, number>();
  let vociPersonale = 0;
  for (const p of parti) {
    if (eCategoriaPersonale(p.categoria)) {
      vociPersonale += p.importo;
      continue;
    }
    const cat = p.categoria || "Altro";
    perCategoria.set(cat, (perCategoria.get(cat) || 0) + p.importo);
  }
  const fixedCosts = Array.from(perCategoria.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const daAnagrafica = stipendiAnagrafica > 0;
  const personaleLordo = Math.max(0, daAnagrafica ? stipendiAnagrafica : vociPersonale);
  const quotaNelleCommesse = Math.min(personaleLordo, Math.max(0, manodoperaInternaMensile || 0));
  const personaleResiduo = personaleLordo - quotaNelleCommesse;
  const totale = fixedCosts.reduce((s, c) => s + c.amount, 0) + personaleResiduo;
  return {
    fixedCosts,
    personaleLordo,
    vociPersonaleEscluse: daAnagrafica ? vociPersonale : 0,
    quotaNelleCommesse,
    personaleResiduo,
    totale,
  };
}
