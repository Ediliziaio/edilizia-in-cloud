export interface FigliaRipartizione { id: string; nome: string; importo: number | null }
export interface DatiUnita {
  mq: number | null;
  millesimi: number | null;
  prezzoCorrente?: number | null;
  meseRogito?: string | null;
  statoVendita?: string | null;
  incassiIds?: string[];
}
export type CriterioRipartizione = "millesimi" | "mq" | "importo" | "parti_uguali";

export interface QuotaFiglia { figliaId: string; nome: string; base: number; quota: number; importo: number }

export interface Ripartizione {
  criterio: CriterioRipartizione;
  /** Perché questo criterio, detto a chi legge. */
  motivo: string;
  quote: QuotaFiglia[];
}

const CRITERI: Record<CriterioRipartizione, string> = {
  millesimi: "per millesimi",
  mq: "per m² commerciali",
  importo: "in proporzione all'importo",
  parti_uguali: "in parti uguali",
};
export const nomeCriterio = (c: CriterioRipartizione) => CRITERI[c];

/** Divide `totale` secondo i pesi, al centesimo: i centesimi avanzati vanno ai resti più grandi. */
export function dividiAlCentesimo(totale: number, pesi: number[]): number[] {
  const somma = pesi.reduce((t, p) => t + p, 0);
  if (pesi.length === 0 || somma <= 0) return pesi.map(() => 0);
  const centesimi = Math.round(totale * 100);
  const esatti = pesi.map((p) => (centesimi * p) / somma);
  const interi = esatti.map((e) => Math.floor(e));
  let avanzo = centesimi - interi.reduce((t, v) => t + v, 0);
  const ordine = esatti.map((e, i) => ({ i, resto: e - Math.floor(e) })).sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of ordine) {
    if (avanzo <= 0) break;
    interi[i] += 1;
    avanzo -= 1;
  }
  return interi.map((c) => c / 100);
}

/** Il criterio scelto per la generale; «auto» = millesimi, poi m², poi importo, poi parti uguali. */
export type CriterioScelto = CriterioRipartizione | "auto";

/**
 * I costi registrati sulla generale divisi sulle figlie, in lettura: per millesimi se ogni
 * figlia li ha, altrimenti per m², altrimenti per importo, altrimenti in parti uguali.
 * Con un criterio scelto si usa quello, se ogni figlia ha il dato; se no si torna alla regola
 * automatica e il motivo lo dice.
 */
export function ripartisciCostiComuni(
  figlie: FigliaRipartizione[],
  unita: ReadonlyMap<string, DatiUnita> | null,
  totale: number,
  scelto: CriterioScelto = "auto",
  immobiliare = !!unita?.size,
): Ripartizione {
  if (figlie.length === 0) return { criterio: "parti_uguali", motivo: "Non ci sono commesse dentro questa generale.", quote: [] };
  // Null esplicito = prezzo rimosso. Solo in assenza del campo resta il valore della commessa.
  if (immobiliare && unita) figlie = figlie.map(f => {
    const prezzo = unita.get(f.id)?.prezzoCorrente;
    return prezzo === undefined ? f : { ...f, importo: prezzo };
  });
  const valore = (f: FigliaRipartizione, campo: "millesimi" | "mq") => {
    const v = unita?.get(f.id)?.[campo];
    return v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? v : null;
  };
  const mancanti = (campo: "millesimi" | "mq") => figlie.filter((f) => valore(f, campo) === null).length;
  const note: string[] = [];
  let criterio: CriterioRipartizione;
  let pesi: number[];
  // Un appartamento senza prezzo non può ricevere zero spese solo perché un altro ha già un listino.
  // Negli appalti resta ammessa una lavorazione di importo zero.
  const importiValidi = immobiliare
    ? figlie.every(f => Number.isFinite(f.importo) && (f.importo ?? 0) > 0)
    : figlie.some(f => (f.importo ?? 0) > 0);
  const pesiScelti: number[] | null =
    scelto === "millesimi" && mancanti("millesimi") === 0 ? figlie.map((f) => valore(f, "millesimi")!)
    : scelto === "mq" && mancanti("mq") === 0 ? figlie.map((f) => valore(f, "mq")!)
    : scelto === "importo" && importiValidi ? figlie.map((f) => Math.max(0, f.importo ?? 0))
    : scelto === "parti_uguali" ? figlie.map(() => 1)
    : null;
  if (scelto !== "auto" && pesiScelti) {
    criterio = scelto;
    pesi = pesiScelti;
  } else {
    if (scelto !== "auto") note.push(`scelto ${CRITERI[scelto]}, ma manca il dato su qualche commessa: uso la regola automatica`);
    ({ criterio, pesi } = criterioAutomatico(figlie, valore, mancanti, note, importiValidi));
  }
  // Stessa unità destinataria dei centesimi residui, anche con due viste ordinate diversamente.
  const ordine = figlie.map((_, i) => i);
  if (immobiliare) ordine.sort((a, b) => figlie[a].id.localeCompare(figlie[b].id));
  const quote = dividiAlCentesimo(Math.abs(totale), ordine.map(i => pesi[i]));
  const importi = new Array<number>(figlie.length);
  ordine.forEach((i, k) => { importi[i] = totale < 0 && quote[k] ? -quote[k] : quote[k]; });
  const totPesi = pesi.reduce((t, p) => t + p, 0);
  const motivo = `Ripartiti ${CRITERI[criterio]}${note.length ? ` (${note.join("; ")})` : ""}.`;
  return {
    criterio,
    motivo,
    quote: figlie.map((f, i) => ({
      figliaId: f.id,
      nome: f.nome,
      base: pesi[i],
      quota: totPesi > 0 ? pesi[i] / totPesi : 0,
      importo: importi[i],
    })),
  };
}

function criterioAutomatico(
  figlie: FigliaRipartizione[],
  valore: (f: FigliaRipartizione, campo: "millesimi" | "mq") => number | null,
  mancanti: (campo: "millesimi" | "mq") => number,
  note: string[],
  importiValidi: boolean,
): { criterio: CriterioRipartizione; pesi: number[] } {
  let criterio: CriterioRipartizione;
  let pesi: number[];
  if (mancanti("millesimi") === 0) {
    criterio = "millesimi";
    pesi = figlie.map((f) => valore(f, "millesimi")!);
  } else {
    if (mancanti("millesimi") < figlie.length) note.push(`mancano i millesimi di ${mancanti("millesimi")} su ${figlie.length}`);
    if (mancanti("mq") === 0) {
      criterio = "mq";
      pesi = figlie.map((f) => valore(f, "mq")!);
    } else {
      if (mancanti("mq") < figlie.length) note.push(`mancano i m² di ${mancanti("mq")} su ${figlie.length}`);
      const importi = figlie.map((f) => Math.max(0, f.importo ?? 0));
      if (importiValidi) {
        criterio = "importo";
        pesi = importi;
      } else {
        criterio = "parti_uguali";
        pesi = figlie.map(() => 1);
        note.push(importi.some(i => i > 0) ? "prezzi incompleti, riparto provvisorio" : "nessuna ha un importo");
      }
    }
  }
  return { criterio, pesi };
}
