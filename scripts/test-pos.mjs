/** Suite POS locale e CI: soli test isolati, nessun accesso a servizi aziendali. */
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const supplementari = new Set([
  "confrontoPos", "confrontoFontiPos", "letturaDocumentiPos", "riferimentoPscPos", "requisitiLavorazionePos",
  "documentiTecniciPos", "riesameProprioPos", "consegnaPosEsterno",
]);
const files = ["logic", "ui"].flatMap(area => readdirSync(join(root, "src/test", area))
  .filter(nome => {
    const m = nome.match(/^(\w+)\.test\.tsx?$/);
    return !!m && (/^pos[A-Z]/.test(m[1]) || supplementari.has(m[1]));
  }).map(nome => `src/test/${area}/${nome}`)).sort();
if (!files.length) throw new Error("Nessun test POS trovato: controllo interrotto.");
if (process.argv.includes("--elenco")) {
  console.log(JSON.stringify(files, null, 2));
} else {
  const require = createRequire(import.meta.url);
  const vitest = join(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
  const r = spawnSync(process.execPath, [vitest, "run", "--maxWorkers=2", ...files], { cwd: root, stdio: "inherit" });
  if (r.error || r.signal) throw r.error ?? new Error(`Verifiche POS interrotte: ${r.signal}`);
  process.exit(r.status ?? 1);
}
