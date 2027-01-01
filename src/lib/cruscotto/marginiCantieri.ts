/**
 * Il margine dei cantieri per l'Economico (23/12/2026), da UNA lettura dell'economia.
 *
 * Il numero è quello della pagina Commesse (`margineCantieriAFine`): una commessa finita vale con
 * i suoi costi veri, una aperta con quanto costerà a fine lavori. Contare solo i costi registrati
 * di un cantiere a metà lo fa sembrare d'oro (Demo 2: 39% contro il 3,2% delle commesse finite).
 * Da qui escono anche l'elenco dal peggiore, le fasce e i cantieri aperti sotto il margine minimo.
 */
import { num, type OrdineMarginalitaRow } from "@/lib/commesse/scostamenti";
import { fasciaMargine, type FasciaMargine } from "@/lib/kpi/definizioniComuni";
import { margineCantieriAFine } from "@/lib/orders/summaryIndicators";

export interface DatiMargini {
  righe: readonly OrdineMarginalitaRow[];
  /** Le commesse degli ultimi dodici mesi: il numero, le fasce e l'elenco. */
  anno: ReadonlySet<string>;
  /** I cantieri aperti e già cominciati, di qualunque anno: quelli da tenere d'occhio. */
  aperti: ReadonlySet<string>;
  finite: ReadonlySet<string>;
  previsti: ReadonlyMap<string, { costo: number; parziale: boolean }>;
  /** Margine minimo dell'azienda; 0 = non impostato. */
  soglia: number;
}

/** «finito»: costi veri. «previsto»: costerà così a fine lavori. «finora»: mancano costi, può solo scendere. */
export type ContoMargine = "finito" | "previsto" | "finora";

export interface RigaMargine {
  id: string;
  nome: string;
  cliente: string | null;
  percento: number;
  /** In euro, IVA esclusa. */
  margine: number;
  conto: ContoMargine;
}

export interface MarginiCantieri {
  /** `null`: nessuna commessa ha i costi per dirlo. */
  percento: number | null;
  /** Quante commesse entrano nel numero, su quante hanno un valore. */
  contate: number;
  conValore: number;
  elenco: RigaMargine[];
  fasce: Record<FasciaMargine, number>;
  sottoSoglia: Array<{ nome: string; percento: number }>;
  senzaCosti: number;
}

export function marginiCantieri({ righe, anno, aperti, finite, previsti, soglia }: DatiMargini): MarginiCantieri {
  const conta = (r: OrdineMarginalitaRow): RigaMargine | null => {
    const ricavo = num(r.preventivo_totale);
    if (ricavo <= 0) return null;
    const provvigioni = Math.max(0, num(r.costo_provvigioni));
    const lavoro = Math.max(0, num(r.consuntivo) - provvigioni);
    const previsto = finite.has(r.id) ? undefined : previsti.get(r.id);
    const completo = !!previsto && previsto.costo > 0 && !previsto.parziale;
    const delLavoro = completo ? Math.max(lavoro, previsto.costo) : lavoro;
    // La provvigione da sola non è il costo del lavoro: senza altro, il margine non si dice.
    if (delLavoro <= 0) return null;
    const costo = delLavoro + provvigioni;
    return {
      id: r.id,
      nome: r.order_code || (r.description ?? "").trim() || r.cliente_nome || "—",
      cliente: r.cliente_nome ?? null,
      percento: ((ricavo - costo) / ricavo) * 100,
      margine: ricavo - costo,
      conto: finite.has(r.id) ? "finito" : completo ? "previsto" : "finora",
    };
  };
  const dalPeggiore = (a: RigaMargine, b: RigaMargine) => a.percento - b.percento;

  const dellAnno = righe.filter((r) => anno.has(r.id));
  const elenco = dellAnno.map(conta).filter((r): r is RigaMargine => r !== null).sort(dalPeggiore);
  const fasce: Record<FasciaMargine, number> = { perdita: 0, basso: 0, medio: 0, buono: 0 };
  for (const r of elenco) {
    const fascia = r.conto === "finora" ? null : fasciaMargine(r.percento);
    if (fascia) fasce[fascia] += 1;
  }

  const inCorso = righe.filter((r) => aperti.has(r.id) && num(r.preventivo_totale) > 0);
  const sottoSoglia = soglia > 0
    ? inCorso.map(conta).filter((r): r is RigaMargine => r !== null && r.percento < soglia).sort(dalPeggiore).map(({ nome, percento }) => ({ nome, percento }))
    : [];

  const aFine = margineCantieriAFine(righe.map((r) => ({
    id: r.id,
    preventivo_totale: num(r.preventivo_totale),
    consuntivo: num(r.consuntivo),
    costo_provvigioni: num(r.costo_provvigioni),
    margine: num(r.margine),
    margine_perc: num(r.margine_perc),
  })), anno, previsti, finite);

  return {
    percento: aFine.percentage,
    contate: aFine.count,
    conValore: dellAnno.filter((r) => num(r.preventivo_totale) > 0).length,
    elenco,
    fasce,
    sottoSoglia,
    senzaCosti: inCorso.filter((r) => num(r.consuntivo) - num(r.costo_provvigioni) <= 0).length,
  };
}
