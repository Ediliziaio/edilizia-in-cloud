import { REGIONI_ITALIANE, type PrezzarioFonte } from "./tipi";

/** I primi caricamenti chiamavano le due province autonome in un altro modo. */
const NOMI_VECCHI: Record<string, string> = {
  "Trento (Prov. Aut.)": "Trentino — P.A. Trento",
  "Bolzano (Prov. Aut.)": "Trentino — P.A. Bolzano",
};

export type StatoEdizione = "manca" | "bozza" | "da_controllare" | "prorogata" | "aggiornata";

export interface RigaRegione {
  regione: string;
  /** Anno più recente fra i prezzari pubblicati. */
  anno: number | null;
  stato: StatoEdizione;
  /** Pubblicati dell'anno più recente: di solito uno, in Toscana uno per provincia. */
  inUso: PrezzarioFonte[];
  /** Pubblicati di anni precedenti, ancora consultabili dalle aziende. */
  precedenti: PrezzarioFonte[];
  bozze: PrezzarioFonte[];
  archiviati: PrezzarioFonte[];
}

/** «… prorogato nel 2026», «… prorogato al 2026»: l'ultimo anno coperto dalla proroga. */
function prorogaFinoAl(f: PrezzarioFonte): number {
  const m = f.nome.match(/prorogat\p{L}*\D{0,20}(\d{4})/iu);
  return m ? Number(m[1]) : 0;
}

function riga(regione: string, fonti: PrezzarioFonte[], annoCorrente: number): RigaRegione {
  const pubblicati = fonti.filter((f) => f.stato === "pubblicato")
    .sort((a, b) => b.anno - a.anno || a.nome.localeCompare(b.nome, "it"));
  const anno = pubblicati[0]?.anno ?? null;
  const inUso = pubblicati.filter((f) => f.anno === anno);
  const stato: StatoEdizione = anno === null ? "manca"
    : anno >= annoCorrente ? "aggiornata"
      : inUso.every((f) => prorogaFinoAl(f) >= annoCorrente) ? "prorogata" : "da_controllare";
  return {
    regione, anno, stato, inUso,
    precedenti: pubblicati.filter((f) => f.anno !== anno),
    bozze: fonti.filter((f) => f.stato === "bozza"),
    archiviati: fonti.filter((f) => f.stato === "archiviato").sort((a, b) => b.anno - a.anno),
  };
}

const ORDINE: Record<StatoEdizione, number> = { manca: 0, bozza: 0, da_controllare: 1, prorogata: 2, aggiornata: 2 };

/**
 * Una riga per regione (anche senza prezzario), prima quelle su cui c'è da fare.
 * Le fonti che non sono di una regione — il PUC del sisma, un ente — stanno in `altre`.
 */
export function prezzariPerRegione(fonti: PrezzarioFonte[], annoCorrente: number): { regioni: RigaRegione[]; altre: RigaRegione[] } {
  const gruppi = new Map<string, PrezzarioFonte[]>(REGIONI_ITALIANE.map((r): [string, PrezzarioFonte[]] => [r, []]));
  for (const f of fonti) {
    const nome = NOMI_VECCHI[f.regione] ?? f.regione;
    gruppi.set(nome, [...(gruppi.get(nome) ?? []), f]);
  }
  const righe = [...gruppi].map(([r, lista]) => riga(r, lista, annoCorrente));
  const note = new Set<string>(REGIONI_ITALIANE);
  return {
    regioni: righe.filter((r) => note.has(r.regione))
      .sort((a, b) => ORDINE[a.stato] - ORDINE[b.stato] || a.regione.localeCompare(b.regione, "it")),
    // Una regione senza prezzario «manca»; un ente non è dovuto: se c'è solo la bozza, è una bozza.
    altre: righe.filter((r) => !note.has(r.regione))
      .map((r) => (r.stato === "manca" && r.bozze.length > 0 ? { ...r, stato: "bozza" as const } : r)),
  };
}
