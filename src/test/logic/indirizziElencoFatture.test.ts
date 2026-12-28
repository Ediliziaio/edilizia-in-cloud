import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Senza il rimando, «documenti/:id» prende la parola per il numero di un documento e risponde «non si è caricato».
it.each(["fatture", "fatture-emesse"])("l'indirizzo documenti/%s porta all'elenco", (nome) => {
  const rotte = readFileSync("src/routes/companyRoutes.tsx", "utf8");
  expect(rotte).toContain(`<Route path="documenti/${nome}" element={<Navigate to="/azienda/documenti" replace />} />`);
});
