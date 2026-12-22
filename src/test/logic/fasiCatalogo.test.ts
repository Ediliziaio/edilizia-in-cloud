import { expect, it } from "vitest";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { quoteBuilder } from "@/lib/moduli-vendita/quoteBuilders";
import { readFileSync } from "node:fs";

const editor = {
  serramenti: "sr", fotovoltaico: "fv", ristrutturazione: "rst", bagni: "bagni", tetti: "tetti",
  climatizzazione: "clm", elettrico: "ele", termoidraulico: "idr", pavimenti: "pav", piscine: "pis",
};
const collegati = SALES_AREAS.flatMap(area => area.interventions.map(item => quoteBuilder(area,item))).filter(b => b?.connected);
it(`copre tutti i ${collegati.length} percorsi attivi del catalogo`, () => {
  expect(new Set(collegati.map(b => b!.engine))).toEqual(new Set(Object.keys(editor)));
});
it.each(Object.entries(editor))("%s usa il selettore sul progetto originale", (nome, codice) => {
  const file = nome === "serramenti" ? "src/components/serramenti/StepPdf.tsx"
    : nome === "fotovoltaico" ? "src/pages/azienda/fotovoltaico/FotovoltaicoWizard.tsx"
    : `src/pages/azienda/${nome}/${nome[0].toUpperCase()+nome.slice(1)}Wizard/StepPdf.tsx`;
  const sorgente = readFileSync(file, "utf8");
  if (nome === "fotovoltaico") expect(sorgente).toMatch(/<FaseCommerciale[^>]*modulo="fv"/);
  else {
    expect(sorgente).toContain(`moduleKey="${codice}"`);
    expect(sorgente).toContain("<InviaFirmaCard statoProgetto=");
  }
});
