import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "src/pages/azienda/impostazioni/AIPersonasSessionsTab.tsx"), "utf8");

describe("Assistente AI, scheda Conversazioni precedenti", () => {
  it("gli esempi dell'azienda demo sono gli stessi di Memoria e mappa", () => {
    for (const pezzo of ["DEMO_AI_PERSONAS", "DEMO_MEMORIES", "resolveDemoPersonaKey", "demoPreviewSessions"]) expect(source).toContain(pezzo);
  });

  it("un elenco, non un cruscotto: niente voti né filtri sulla sola prima pagina", () => {
    for (const tolto of ["sessionQualityFilter", "Centro controllo sessioni", "Copertura conversazioni", "Da trasformare", "personasWithoutSessions", "model_used &&"]) {
      expect(source).not.toContain(tolto);
    }
  });

  it("le conversazioni con Silvio ci sono", () => {
    expect(source).toContain('persona.persona_key === "silvio" ||');
  });
});
