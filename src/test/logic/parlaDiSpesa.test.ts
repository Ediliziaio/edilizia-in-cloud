// Vocale di rapportino finito sullo scontrino in sospeso (07/12/2026).
import { describe, expect, it } from "vitest";
import { parlaDiSpesa } from "../../../supabase/functions/whatsapp-ai-processor/scontriniInConversazione";

describe("lo scontrino solo se si parla di soldi", () => {
  it("il vocale del rapportino non è una spesa", () => {
    expect(parlaDiSpesa("[Audio trascritto]: Buongiorno! Oggi ho lavorato sette ore nel cantiere di Via Manzoni. Ho finito il massetto nel bagno. Domani ci servono ancora due sacchi di adesivo.", false)).toBe(false);
  });
  it("le spese vere sì", () => {
    for (const t of ["Ho speso 45 euro di gasolio", "L'ho pagato io", "scontrino della ferramenta", "25,00 di viti", "ricevuta del parcheggio", "€ 12 di nastro"]) {
      expect(parlaDiSpesa(t, false)).toBe(true);
    }
  });
  it("con una foto vale sempre (la legge la lettura del documento)", () => {
    expect(parlaDiSpesa(null, true)).toBe(true);
  });
});

describe("dettoScontrino: la parola di chi manda la foto", () => {
  it("scontrino o pagato da me → scontrino, non bolla", async () => {
    const { dettoScontrino } = await import("../../../supabase/functions/whatsapp-ai-processor/scontriniInConversazione");
    expect(dettoScontrino("scontrino del ferramenta, pagato da me")).toBe(true);
    expect(dettoScontrino("l'ho pagato io")).toBe(true);
    expect(dettoScontrino("Ricevuta fiscale del benzinaio")).toBe(true);
    expect(dettoScontrino("bolla della ferramenta")).toBe(false);
    expect(dettoScontrino("scontrino e bolla insieme")).toBe(false);
    expect(dettoScontrino("ha pagato l'azienda")).toBe(false);
    expect(dettoScontrino("materiale arrivato in cantiere")).toBe(false);
  });
});
