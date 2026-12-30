import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("il controllo della bolla doppia non riusa una risposta di prima della registrazione", () => {
  const src = readFileSync("src/components/ddt/NewDDTDialog.tsx", "utf8");
  const query = src.slice(src.indexOf('["ddt-stesso-numero"'), src.indexOf('["ddt-stesso-numero"') + 500);
  expect(query).toContain("staleTime: 0,");
});
