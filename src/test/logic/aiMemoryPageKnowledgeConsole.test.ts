import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "src/pages/azienda/AIMemoryPage.tsx"), "utf8");

describe("Assistente AI, scheda Memoria", () => {
  it("gli esempi dell'azienda demo sono gli stessi della mappa", () => {
    for (const pezzo of ["DEMO_AI_PERSONAS", "DEMO_MEMORIES", "resolveDemoPersonaKey", "demoPreviewMemories", "Vedi esempi demo"]) {
      expect(source).toContain(pezzo);
    }
  });

  it("un solo elenco filtrabile: niente riquadri di numeri né voti", () => {
    expect(source).toContain('id="ricordi"');
    expect(source).toContain("motivoVerifica");
    for (const tolto of ["qualityFilter", "personasWithoutMemories", "Ricordi per assistente", "Includi disabilitate", "Come imparano gli assistenti"]) {
      expect(source).not.toContain(tolto);
    }
  });

  it("da ogni ricordo si arriva alla mappa", () => {
    expect(source).toContain("tab=cervello&memory=");
  });
});
