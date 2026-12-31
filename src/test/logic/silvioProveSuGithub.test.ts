// @vitest-environment node
/** S-46: una prova di Silvio nuova gira su GitHub anche se nessuno la aggiunge a mano. */
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { elenco, proveDaEseguire } from "../../../scripts/prove-silvio-ci.mjs";

it("prende ciò che nessuno lancia e lascia fuori ciò che gira già o non è di Silvio", () => {
  const file = ["silvioNuovo", "silvioNoto", "silvioParziale", "guideA", "commercialGuide", "fattura"].map((n) => `src/test/logic/${n}.test.ts`);
  const ci = "run: vitest run src/test/logic/silvioNoto.test.ts src/test/logic/commercial*.test.ts\nrun: vitest run src/test/logic/silvioParziale.test.ts -t 'uno'";
  expect(proveDaEseguire(file, ci).map((f) => f.split("/").at(-1))).toEqual(["guideA.test.ts", "silvioNuovo.test.ts", "silvioParziale.test.ts"]);
});

it("i file elencati esistono e questa stessa prova è fra loro", () => {
  const file = elenco();
  expect(file).toContain("src/test/logic/silvioProveSuGithub.test.ts");
  expect(file.every((f) => existsSync(f))).toBe(true);
});

it("il lavoro c'è, ed è fra quelli che bloccano la pubblicazione", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  expect(ci).toContain("node scripts/prove-silvio-ci.mjs --esegui");
  expect(ci).toMatch(/needs: \[critical-tests, document-search, silvio-tests\]/);
  expect(ci).toContain('"$SILVIO_RESULT" = success');
});
