import { readFile } from 'node:fs/promises';

/** Local, private snapshots only. Missing enrichment is optional; missing base is an error. */
export async function loadSearchDemo() {
  const files = ['demo2.json', 'demo2-enrichment.json', 'demo2-financial.json', 'synthetic-cases.json'];
  const fixture = {};
  for (const [index, name] of files.entries()) {
    let data;
    try { data = JSON.parse(await readFile(new URL(`../dev/search-engine/${name}`, import.meta.url), 'utf8')); }
    catch (error) { if (index && error.code === 'ENOENT') continue; throw error; }
    for (const [key, rows] of Object.entries(data)) {
      if (!Array.isArray(rows)) throw new Error(`Invalid local snapshot array: ${key}`);
      const merged = new Map((fixture[key] ?? []).map(row => [key === 'emesse_operative' ? `${row.origine}:${row.id}` : row.id, row]));
      for (const row of rows) {
        if (!row || typeof row.id !== 'string') throw new Error(`Missing snapshot id: ${key}`);
        const identity = key === 'emesse_operative' ? `${row.origine}:${row.id}` : row.id;
        merged.set(identity, { ...merged.get(identity), ...row });
      }
      fixture[key] = [...merged.values()];
    }
  }
  return fixture;
}
