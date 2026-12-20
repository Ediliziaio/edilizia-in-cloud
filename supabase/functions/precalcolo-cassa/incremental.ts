// Le righe vengono copiate prima delle trasformazioni del registro.
// Le fonti piccole e quelle non elencate vengono sempre rilette al ricalcolo.
export type Versions = Record<string, string>;
export type Blocks = Record<string, unknown[]>;
const dependencies: Record<string, string[]> = {
  items: ["ordini", "articoli"],
  installments: ["ordini"],
  residui: ["acquisti", "articoli", "pagamenti", "fatture", "banca"],
  rateDaIncassare: ["ordini", "fatture", "pagamenti", "banca"],
  incassiRate: ["ordini", "fatture", "pagamenti", "banca"],
};

export function incrementalReads(
  current: Versions,
  previous?: Versions,
  cached?: Blocks,
) {
  const sources: Blocks = {};
  async function read<T>(
    name: string,
    fetch: () => Promise<T[]>,
  ): Promise<T[]> {
    const keys = dependencies[name];
    if (!keys) return fetch();
    const reuse = Array.isArray(cached?.[name]) && ["accesso", ...keys].every(
      (k) => !!current[k] && current[k] === previous?.[k],
    );
    const rows = reuse ? cached![name] as T[] : await fetch();
    sources[name] = structuredClone(rows);
    return rows;
  }
  return { sources, read };
}
