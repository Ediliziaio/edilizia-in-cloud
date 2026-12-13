// Rapportino di squadra dal titolare (07/12/2026): «campo non previsto commessa_codice» tre volte.
import { describe, expect, it } from "vitest";
import { commessaPerLoStrumento } from "../../../supabase/functions/whatsapp-ai-processor/argomentiCommessa";

const rapportino = { properties: { persone: {}, attivita: {}, data_lavoro: {}, cantiere_hint: {}, order_id: {} } };

describe("commessa nel campo che lo strumento accetta", () => {
  it("commessa_codice → cantiere_hint", () => {
    expect(commessaPerLoStrumento(rapportino, { persone: [], commessa_codice: "ORD-2026-001" })).toEqual({ persone: [], cantiere_hint: "ORD-2026-001" });
  });
  it("un codice in order_id → cantiere_hint; un id vero resta", () => {
    expect(commessaPerLoStrumento(rapportino, { order_id: "ORD-2026-001" })).toEqual({ cantiere_hint: "ORD-2026-001" });
    const id = "3dcf1bef-7605-8802-9e25-8609a6a01d40";
    expect(commessaPerLoStrumento(rapportino, { order_id: id })).toEqual({ order_id: id });
  });
  it("non sovrascrive un cantiere_hint già dato e non tocca strumenti senza cantiere_hint", () => {
    expect(commessaPerLoStrumento(rapportino, { cantiere_hint: "via Manzoni", commessa_codice: "ORD-2026-001" })).toEqual({ cantiere_hint: "via Manzoni" });
    expect(commessaPerLoStrumento({ properties: { commessa_codice: {} } }, { commessa_codice: "X-1" })).toEqual({ commessa_codice: "X-1" });
  });
});
