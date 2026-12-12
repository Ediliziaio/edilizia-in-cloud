import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function leggi(snapshot) {
  const { aziende, eventi, versione, istante } = snapshot;
  if (versione !== 1 || !Number.isFinite(Date.parse(istante)) || !Array.isArray(aziende)
      || !aziende.length || !aziende.every(x => uuid.test(x)) || !Array.isArray(eventi))
    throw Error("Fotografia incompleta");
  const scope = new Set(aziende);
  const keys = new Map();
  for (const row of eventi) {
    if (!Array.isArray(row) || row.length !== 3 || !scope.has(row[0])
      || typeof row[1] !== "string" || !/^[a-z_]+$/.test(row[1]) || !uuid.test(row[2]))
      throw Error("Posizione priva di riferimento univoco");
    const id = createHash("sha256").update(JSON.stringify(row)).digest("hex");
    keys.set(id, row[1]);
  }
  return { scope: [...scope].sort().join(","), keys, time: Date.parse(istante) };
}

export function confronto(prima, dopo) {
  const a = leggi(prima), b = leggi(dopo);
  if (a.scope !== b.scope || b.time < a.time) throw Error("Perimetro o cronologia non confrontabili");
  return [...new Set([...a.keys.keys(), ...b.keys.keys()])].sort().map(id => ({
    id, tipo: b.keys.get(id) ?? a.keys.get(id),
    stato: !b.keys.has(id) ? "non più rilevato" : a.keys.has(id) ? "persistente" : "nuovo",
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw Error("Indicare due fotografie JSON in ordine temporale");
  const [prima, dopo] = process.argv.slice(2).map(p => JSON.parse(readFileSync(p, "utf8")));
  console.log(JSON.stringify({ da: prima.istante, a: dopo.istante, eventi: confronto(prima, dopo) }, null, 2));
}
