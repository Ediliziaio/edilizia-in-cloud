/**
 * Il registro delle distinte e degli addebiti, lato schermo (11/12/2026).
 *
 * Logica pura: i numeri e lo stato di ogni addebito vengono dal database
 * (`distinte_registro`, stessa fonte della quadratura e del rapporto del
 * mattino); qui si filtra e si conta soltanto, senza rifare nessun conto.
 */

export type StatoDistinta = "da_abbinare" | "con_scarto" | "abbinata";

export interface RigaRegistro {
  movimento_id: string | null;
  data: string | null;
  strumento: "riba" | "rid";
  importo_banca: number | null;
  riba_nostre: number;
  importo_nostro: number;
  scarto: number | null;
  scarto_pct: number | null;
  stato: StatoDistinta;
  senza_rate: boolean;
  causale: string | null;
}

export interface Registro {
  permesso: boolean;
  totali: {
    distinte: number; addebitato: number; nostro: number; scarto: number;
    da_abbinare: number; con_scarto: number; senza_rate: number;
  };
  righe: RigaRegistro[];
}

/**
 * La classe che si vede sullo schermo. Lo `stato` del registro non basta: una
 * distinta da abbinare con 120 € di differenza ha stato «da_abbinare», e un
 * addebito senza rate nostre non è una distinta da chiudere ma un addebito da
 * spiegare in un altro modo. Si decide dai dati, in quest'ordine.
 */
export type ClasseDistinta = StatoDistinta | "senza_rate";

export function classeDi(r: RigaRegistro): ClasseDistinta {
  if (r.stato === "abbinata") return "abbinata";
  if (r.senza_rate) return "senza_rate";
  if (r.stato === "con_scarto" || Math.abs(Number(r.scarto ?? 0)) >= 0.005) return "con_scarto";
  return "da_abbinare";
}

export interface FiltroRegistro {
  stato: ClasseDistinta | "tutte";
  strumento: "riba" | "rid" | "tutti";
  cerca: string;
  dal: string;
  al: string;
  /** Id del conto bancario; vuoto = tutti. */
  conto: string;
}

export const FILTRO_VUOTO: FiltroRegistro = { stato: "tutte", strumento: "tutti", cerca: "", dal: "", al: "", conto: "" };

/** Cifre di un importo in centesimi, per cercare «148321» o «148.321,05» nello stesso modo. */
function centesimi(n: number | null | undefined): string {
  return String(Math.round(Math.abs(Number(n ?? 0)) * 100));
}

export function filtraRegistro(
  righe: RigaRegistro[], f: FiltroRegistro, contoDi?: ReadonlyMap<string, string>,
): RigaRegistro[] {
  const testo = f.cerca.trim().toLowerCase();
  const cifre = testo.replace(/[^0-9]/g, "");
  return righe.filter((r) => {
    if (f.stato !== "tutte" && classeDi(r) !== f.stato) return false;
    if (f.strumento !== "tutti" && r.strumento !== f.strumento) return false;
    if (f.conto && (!r.movimento_id || contoDi?.get(r.movimento_id) !== f.conto)) return false;
    if (f.dal && (!r.data || r.data < f.dal)) return false;
    if (f.al && (!r.data || r.data > f.al)) return false;
    if (testo) {
      const nelTesto = (r.causale ?? "").toLowerCase().includes(testo);
      const nellImporto = cifre.length >= 3 && centesimi(r.importo_banca).includes(cifre);
      if (!nelTesto && !nellImporto) return false;
    }
    return true;
  });
}

export interface ConteggioStato { quante: number; importo: number }

/** Quante distinte e quanto valgono, per stato, sull'elenco già filtrato per il resto. */
export function conteggiPerStato(righe: RigaRegistro[]): Record<ClasseDistinta | "tutte", ConteggioStato> {
  const vuoto = (): ConteggioStato => ({ quante: 0, importo: 0 });
  const c = { tutte: vuoto(), da_abbinare: vuoto(), con_scarto: vuoto(), senza_rate: vuoto(), abbinata: vuoto() };
  for (const r of righe) {
    for (const k of ["tutte", classeDi(r)] as const) {
      c[k].quante += 1;
      c[k].importo += Number(r.importo_banca ?? 0);
    }
  }
  return c;
}

/**
 * Prima quello che si può chiudere adesso (da abbinare, poi le differenze), poi
 * gli addebiti senza rate nostre, in fondo le chiuse. Dove c'è da agire pesa
 * l'importo (le distinte grosse prima), altrove la data più recente.
 */
const PESO: Record<ClasseDistinta, number> = { da_abbinare: 0, con_scarto: 1, senza_rate: 2, abbinata: 3 };
export function ordinaRegistro(righe: RigaRegistro[]): RigaRegistro[] {
  return [...righe].sort((a, b) => {
    const ca = classeDi(a); const cb = classeDi(b);
    if (PESO[ca] !== PESO[cb]) return PESO[ca] - PESO[cb];
    if (PESO[ca] <= 1) {
      const d = Number(b.importo_banca ?? 0) - Number(a.importo_banca ?? 0);
      if (d !== 0) return d;
    }
    return String(b.data ?? "").localeCompare(String(a.data ?? ""));
  });
}

/**
 * Le distinte che si possono abbinare in un colpo: da abbinare, con rate nostre
 * e scarto zero. L'abbinamento vero lo decide poi `impedimento` sulla proposta
 * fresca (somma al centesimo): questo è solo il filtro per non provarle tutte.
 */
export function abbinabiInBlocco(righe: RigaRegistro[]): RigaRegistro[] {
  return righe.filter((r) => classeDi(r) === "da_abbinare" && !!r.movimento_id);
}

/**
 * Gli addebiti senza rate nostre sono spese, non distinte: si collegano a una
 * fattura nel riquadro delle uscite senza documento. Qui si raggruppano per
 * causale (cifre, date e segni tolti), così «abbonamento software» di tre mesi
 * è una riga sola e non tre.
 */
export interface GruppoSenzaFattura {
  chiave: string;
  etichetta: string;
  quanti: number;
  totale: number;
  /** L'importo di ognuno, se sono tutti uguali; altrimenti null. */
  importo: number | null;
  dal: string | null;
  al: string | null;
  righe: RigaRegistro[];
}

export function chiaveCausale(causale: string | null | undefined): string {
  return String(causale ?? "")
    .toUpperCase()
    .replace(/\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/g, " ")
    .replace(/[0-9]+/g, " ")
    .replace(/[^A-ZÀ-Ý ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function gruppiSenzaFattura(righe: RigaRegistro[]): GruppoSenzaFattura[] {
  const per = new Map<string, RigaRegistro[]>();
  for (const r of righe) {
    if (classeDi(r) !== "senza_rate") continue;
    const k = chiaveCausale(r.causale) || `riga:${r.movimento_id ?? r.data}`;
    per.set(k, [...(per.get(k) ?? []), r]);
  }
  return [...per.entries()]
    .map(([chiave, rs]) => {
      const date = rs.map((x) => x.data).filter((d): d is string => !!d).sort();
      const importi = new Set(rs.map((x) => Math.round(Number(x.importo_banca ?? 0) * 100)));
      return {
        chiave,
        etichetta: rs[0].causale ?? "",
        quanti: rs.length,
        totale: rs.reduce((a, x) => a + Number(x.importo_banca ?? 0), 0),
        importo: importi.size === 1 ? Number(rs[0].importo_banca ?? 0) : null,
        dal: date[0] ?? null,
        al: date[date.length - 1] ?? null,
        righe: [...rs].sort((a, b) => String(b.data ?? "").localeCompare(String(a.data ?? ""))),
      };
    })
    .sort((a, b) => b.totale - a.totale);
}

/**
 * Il PDF della banca dice a quale addebito appartiene: la somma dei suoi effetti
 * è quanto la banca ha ritirato. `esatti` sono gli addebiti Ri.Ba. ancora aperti
 * con quell'importo al centesimo (se è uno solo, il documento si attacca da sé);
 * `vicini` i più simili, per quando la somma non torna e va scelto a mano.
 */
export function addebitiPerImporto(
  righe: RigaRegistro[], totale: number,
): { esatti: RigaRegistro[]; vicini: RigaRegistro[] } {
  const aperti = righe.filter(
    (r) => r.strumento === "riba" && !!r.movimento_id && classeDi(r) !== "abbinata",
  );
  const scarto = (r: RigaRegistro) => Math.abs(Number(r.importo_banca ?? 0) - totale);
  const esatti = aperti.filter((r) => scarto(r) < 0.005);
  const vicini = aperti
    .filter((r) => scarto(r) >= 0.005)
    .sort((a, b) => scarto(a) - scarto(b) || String(b.data ?? "").localeCompare(String(a.data ?? "")))
    .slice(0, 5);
  return { esatti, vicini };
}
