// Prova simulata del 07/12/2026: «Preparami un piano per finire ORD-2026-001» →
// quadro_commessa con order_id="ORD-2026-001" (errore, giro sprecato) e conferma
// «Applico il piano a la commessa» senza codice.
import { describe, expect, it } from "vitest";
import { commessaNelCampoGiusto } from "../../../supabase/functions/whatsapp-ai-processor/silvio";
import { confirmationPreview } from "../../../supabase/functions/whatsapp-ai-processor/frozenConfirmation";

const ponte = (codice: string | null) => ({
  ctx: {
    companyId: "co",
    supabase: { from: () => { const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: codice ? { order_code: codice } : null, error: null as Error | null }) }; return q; } },
  },
}) as never;
const ID = "3dcf1bef-7605-8802-9e25-8609a6a01d40";

describe("la commessa nel campo giusto", () => {
  it("un codice passato come order_id va in commessa_codice", async () => {
    expect(await commessaNelCampoGiusto(ponte(null), "quadro_commessa", { order_id: "ORD-2026-001" })).toEqual({ commessa_codice: "ORD-2026-001" });
  });
  it("un id vero resta com'è", async () => {
    expect(await commessaNelCampoGiusto(ponte(null), "quadro_commessa", { order_id: ID })).toEqual({ order_id: ID });
  });
  it("per applicare il piano si aggiunge il codice, perché la conferma lo mostri", async () => {
    expect(await commessaNelCampoGiusto(ponte("ORD-2026-001"), "applica_piano_cantiere", { order_id: ID }))
      .toEqual({ order_id: ID, commessa_codice: "ORD-2026-001" });
  });
  it("uno strumento senza commessa_codice non si tocca", async () => {
    expect(await commessaNelCampoGiusto(ponte(null), "strumento_che_non_esiste", { order_id: "ORD-2026-001" })).toEqual({ order_id: "ORD-2026-001" });
  });
});

describe("conferma del piano leggibile", () => {
  it("con codice e data in formato italiano", () => {
    const t = confirmationPreview("applica_piano_cantiere", { order_id: ID, commessa_codice: "ORD-2026-001", data_fine: "2027-01-21" });
    expect(t).toMatch(/^Applico il piano alla commessa ORD-2026-001:/);
    expect(t).toMatch(/Fine lavori richiesta: 21\/01\/2027/);
    expect(t).not.toMatch(/ a la /);
  });
  it("senza codice: frase corretta comunque", () => {
    expect(confirmationPreview("applica_piano_cantiere", { order_id: ID })).toMatch(/^Applico il piano alla commessa:/);
  });
});
