/**
 * Rendiconto di periodo dall'azienda: per committente, le giornate confermate non ancora in un rendiconto
 * di periodo (SAL), il loro importo e il periodo coperto, più i rendiconti di periodo ancora aperti.
 * Dal 19/12/2026 anche divise per commessa: chi ha più commesse con lo stesso committente (Impresa
 * Vulcano con Techbau) fa un rendiconto per commessa, e la pagina deve reggere centinaia di righe.
 */
import { situazioneFatturazione, type RigaInput } from "./riepilogoCommittenti";

export interface CommessaPeriodo<T extends RigaInput = RigaInput> {
  orderId: string;
  codice: string | null;
  nome: string;
  giornate: number;
  importo: number;
  senzaPrezzo: number;
  primaData: string | null;
  ultimaData: string | null;
  /** Rendiconti di periodo non fatturati di questa sola commessa (i cumulativi stanno sul committente). */
  aperti: number;
  inAttesa: T[];
}

export interface RigaPeriodoCommittente<T extends RigaInput = RigaInput> {
  chiave: string;
  committenteId: string | null;
  nome: string;
  giornate: number;
  importo: number;
  senzaPrezzo: number;
  primaData: string | null;
  ultimaData: string | null;
  aperti: number;
  /** Le giornate confermate non ancora in un rendiconto di periodo, per data crescente. */
  inAttesa: T[];
  /** Le commesse con giornate in attesa o rendiconti aperti, dalla più ricca. */
  commesse: CommessaPeriodo<T>[];
}

const NOME_VUOTO = "Senza committente";
const tondo = (n: number) => Math.round(n * 100) / 100;
const perData = <T extends RigaInput>(a: T, b: T) => (a.data ?? "").localeCompare(b.data ?? "");

function allarga(g: { primaData: string | null; ultimaData: string | null }, data: string | null) {
  if (!data) return;
  if (!g.primaData || data < g.primaData) g.primaData = data;
  if (!g.ultimaData || data > g.ultimaData) g.ultimaData = data;
}

export function committentiDaFatturare<T extends RigaInput>(
  righe: readonly T[],
  /** Rendiconti di periodo non ancora fatturati, per id committente. */
  apertiPerCommittente: ReadonlyMap<string, number>,
  /** Gli stessi, per id commessa (solo quelli di una commessa sola). */
  apertiPerCommessa: ReadonlyMap<string, number> = new Map(),
): RigaPeriodoCommittente<T>[] {
  const m = new Map<string, RigaPeriodoCommittente<T> & { _c: Map<string, CommessaPeriodo<T>> }>();
  const prendi = (id: string | null, nome: string) => {
    const nomePulito = (nome ?? "").trim() || NOME_VUOTO;
    const chiave = id ?? `nome:${nomePulito}`;
    let g = m.get(chiave);
    if (!g) {
      g = { chiave, committenteId: id, nome: nomePulito, giornate: 0, importo: 0, senzaPrezzo: 0, primaData: null, ultimaData: null,
        aperti: id ? apertiPerCommittente.get(id) ?? 0 : 0, inAttesa: [], commesse: [], _c: new Map() };
      m.set(chiave, g);
    }
    return g;
  };
  const commessa = (g: { _c: Map<string, CommessaPeriodo<T>> }, r: T) => {
    let c = g._c.get(r.order_id);
    if (!c) {
      c = { orderId: r.order_id, codice: r.commessa_codice, nome: r.commessa_nome, giornate: 0, importo: 0, senzaPrezzo: 0,
        primaData: null, ultimaData: null, aperti: apertiPerCommessa.get(r.order_id) ?? 0, inAttesa: [] };
      g._c.set(r.order_id, c);
    }
    return c;
  };
  for (const r of righe) {
    const g = prendi(r.committente_id ?? null, r.committente_nome);
    const c = commessa(g, r);
    if (situazioneFatturazione(r) !== "da_sal") continue;
    const euro = Number(r.totale) || 0;
    const senza = r.senza_prezzo;
    g.giornate += 1; g.importo += euro; g.senzaPrezzo += senza; g.inAttesa.push(r); allarga(g, r.data);
    c.giornate += 1; c.importo += euro; c.senzaPrezzo += senza; c.inAttesa.push(r); allarga(c, r.data);
  }
  return [...m.values()]
    .filter((g) => g.giornate > 0 || g.aperti > 0)
    .map(({ _c, ...g }) => ({
      ...g,
      importo: tondo(g.importo),
      inAttesa: [...g.inAttesa].sort(perData),
      commesse: [..._c.values()]
        .filter((c) => c.giornate > 0 || c.aperti > 0)
        .map((c) => ({ ...c, importo: tondo(c.importo), inAttesa: [...c.inAttesa].sort(perData) }))
        .sort((a, b) => b.importo - a.importo || (a.codice ?? a.nome).localeCompare(b.codice ?? b.nome, "it")),
    }))
    .sort((a, b) => b.importo - a.importo || a.nome.localeCompare(b.nome, "it"));
}

const piega = (s: string | null | undefined) => (s ?? "").toLocaleLowerCase("it").normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Ricerca su committente, codice e nome della commessa. Se il testo trova il committente restano tutte
 * le sue commesse; se trova solo alcune commesse, restano quelle, coi totali del committente rifatti.
 */
export function cercaCommittenti<T extends RigaInput>(righe: readonly RigaPeriodoCommittente<T>[], testo: string): RigaPeriodoCommittente<T>[] {
  const parole = piega(testo).split(/\s+/).filter(Boolean);
  if (parole.length === 0) return [...righe];
  const trova = (...campi: Array<string | null | undefined>) => {
    const t = campi.map(piega).join(" ");
    return parole.every((p) => t.includes(p));
  };
  const out: RigaPeriodoCommittente<T>[] = [];
  for (const g of righe) {
    if (trova(g.nome)) { out.push(g); continue; }
    const commesse = g.commesse.filter((c) => trova(g.nome, c.codice, c.nome));
    if (commesse.length === 0) continue;
    const inAttesa = commesse.flatMap((c) => c.inAttesa).sort(perData);
    const date = inAttesa.map((r) => r.data).filter(Boolean) as string[];
    out.push({
      ...g, commesse, inAttesa,
      aperti: commesse.reduce((s, c) => s + c.aperti, 0),
      giornate: commesse.reduce((s, c) => s + c.giornate, 0),
      importo: tondo(commesse.reduce((s, c) => s + c.importo, 0)),
      senzaPrezzo: commesse.reduce((s, c) => s + c.senzaPrezzo, 0),
      primaData: date[0] ?? null,
      ultimaData: date[date.length - 1] ?? null,
    });
  }
  return out;
}
