/**
 * Rendiconto di periodo dall'azienda: per committente, le giornate confermate non ancora in un rendiconto
 * di periodo (SAL), il loro importo e il periodo coperto, più i rendiconti di periodo ancora aperti.
 */
import { situazioneFatturazione, type RigaInput } from "./riepilogoCommittenti";

export interface RigaPeriodoCommittente<T extends RigaInput = RigaInput> {
  chiave: string;
  committenteId: string | null;
  nome: string;
  giornate: number;
  importo: number;
  primaData: string | null;
  ultimaData: string | null;
  aperti: number;
  /** Le giornate confermate non ancora in un rendiconto di periodo, per data crescente. */
  inAttesa: T[];
}

const NOME_VUOTO = "Senza committente";

export function committentiDaFatturare<T extends RigaInput>(
  righe: readonly T[],
  /** Rendiconti di periodo non ancora fatturati, per id committente. */
  apertiPerCommittente: ReadonlyMap<string, number>,
): RigaPeriodoCommittente<T>[] {
  const m = new Map<string, RigaPeriodoCommittente<T>>();
  const prendi = (id: string | null, nome: string) => {
    const nomePulito = (nome ?? "").trim() || NOME_VUOTO;
    const chiave = id ?? `nome:${nomePulito}`;
    let g = m.get(chiave);
    if (!g) {
      g = { chiave, committenteId: id, nome: nomePulito, giornate: 0, importo: 0, primaData: null, ultimaData: null, aperti: id ? apertiPerCommittente.get(id) ?? 0 : 0, inAttesa: [] };
      m.set(chiave, g);
    }
    return g;
  };
  for (const r of righe) {
    const g = prendi(r.committente_id ?? null, r.committente_nome);
    if (situazioneFatturazione(r) !== "da_sal") continue;
    g.giornate += 1;
    g.inAttesa.push(r);
    g.importo += Number(r.totale) || 0;
    if (r.data) {
      if (!g.primaData || r.data < g.primaData) g.primaData = r.data;
      if (!g.ultimaData || r.data > g.ultimaData) g.ultimaData = r.data;
    }
  }
  return [...m.values()]
    .filter((g) => g.giornate > 0 || g.aperti > 0)
    .map((g) => ({ ...g, inAttesa: [...g.inAttesa].sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "")), importo: Math.round(g.importo * 100) / 100 }))
    .sort((a, b) => b.importo - a.importo || a.nome.localeCompare(b.nome, "it"));
}
