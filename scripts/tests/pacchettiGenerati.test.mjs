import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fuoriElenco, PACCHETTI, ricostruisci } from "../pacchetti-generati.mjs";

/** Un pacchetto di prova in una cartella temporanea, costruito con il modulo indicato. */
function prova(t, modulo) {
  const cartella = mkdtempSync(path.join(tmpdir(), "pacchetti-"));
  t.after(() => rmSync(cartella, { recursive: true, force: true }));
  const [sorgente, pacchetto, script] = ["voce.ts", "_render.mjs", "build.mjs"].map(nome => path.join(cartella, nome));
  writeFileSync(sorgente, "export const voce = ({ id }) => ({ id });");
  writeFileSync(script, `import { build } from ${JSON.stringify(modulo)};\nawait build(${JSON.stringify({ entryPoints: [sorgente], outfile: pacchetto, bundle: true, format: "esm", logLevel: "error" })});`);
  return { sorgente, pacchetto, elenco: { [pacchetto]: [script] } };
}
const cambia = file => writeFileSync(file, "export const voce = ({ id, cost }) => ({ id, cost });");

test("un pacchetto più vecchio del suo codice si vede, e il controllo non lo riscrive", t => {
  const { sorgente, pacchetto, elenco } = prova(t, new URL("../pacchetti-generati.mjs", import.meta.url).href);
  assert.deepEqual(ricostruisci(elenco, ["--controlla"]), [pacchetto], "manca");
  assert.deepEqual(ricostruisci(elenco), [pacchetto], "costruito");
  assert.deepEqual(ricostruisci(elenco, ["--controlla"]), [], "aggiornato");
  const salvato = readFileSync(pacchetto, "utf8");
  cambia(sorgente);
  assert.deepEqual(ricostruisci(elenco, ["--controlla"]), [pacchetto], "vecchio");
  assert.equal(readFileSync(pacchetto, "utf8"), salvato);
});

test("uno script che ignora --controlla e riscrive il file non passa per aggiornato", t => {
  const { sorgente, pacchetto, elenco } = prova(t, import.meta.resolve("esbuild"));
  ricostruisci(elenco);
  cambia(sorgente);
  assert.deepEqual(ricostruisci(elenco, ["--controlla"]), [pacchetto]);
});

test("se uno script si rompe, la rigenerazione si ferma invece di dire «fatto»", t => {
  const { sorgente, elenco } = prova(t, new URL("../pacchetti-generati.mjs", import.meta.url).href);
  writeFileSync(sorgente, "export const = ;");
  t.mock.method(console, "error", () => undefined); // l'errore di esbuild qui è voluto
  assert.throws(() => ricostruisci(elenco), /non è riuscito/);
});

test("un modulo nuovo fuori dall'elenco non passa inosservato", () => {
  const noti = [...Object.keys(PACCHETTI), "supabase/functions/_shared/vendor/pdf/pdfLib.mjs"];
  assert.deepEqual(fuoriElenco([...noti, "supabase/functions/nuova/_render.mjs"]), ["supabase/functions/nuova/_render.mjs"]);
});
