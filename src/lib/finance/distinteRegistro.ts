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

export interface FiltroRegistro {
  stato: StatoDistinta | "tutte";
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
    if (f.stato !== "tutte" && r.stato !== f.stato) return false;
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
export function conteggiPerStato(righe: RigaRegistro[]): Record<StatoDistinta | "tutte", ConteggioStato> {
  const vuoto = (): ConteggioStato => ({ quante: 0, importo: 0 });
  const c = { tutte: vuoto(), da_abbinare: vuoto(), con_scarto: vuoto(), abbinata: vuoto() };
  for (const r of righe) {
    for (const k of ["tutte", r.stato] as const) {
      c[k].quante += 1;
      c[k].importo += Number(r.importo_banca ?? 0);
    }
  }
  return c;
}

/** Prima quello che chiede un'azione: da abbinare, poi le differenze, poi le chiuse; dentro, le più recenti. */
const PESO: Record<StatoDistinta, number> = { da_abbinare: 0, con_scarto: 1, abbinata: 2 };
export function ordinaRegistro(righe: RigaRegistro[]): RigaRegistro[] {
  return [...righe].sort(
    (a, b) => PESO[a.stato] - PESO[b.stato] || String(b.data ?? "").localeCompare(String(a.data ?? "")),
  );
}

/**
 * Le distinte che si possono abbinare in un colpo: da abbinare, con rate nostre
 * e scarto zero. L'abbinamento vero lo decide poi `impedimento` sulla proposta
 * fresca (somma al centesimo): questo è solo il filtro per non provarle tutte.
 */
export function abbinabiInBlocco(righe: RigaRegistro[]): RigaRegistro[] {
  return righe.filter(
    (r) => r.stato === "da_abbinare" && !!r.movimento_id && !r.senza_rate && Math.abs(Number(r.scarto ?? 0)) < 0.005,
  );
}
