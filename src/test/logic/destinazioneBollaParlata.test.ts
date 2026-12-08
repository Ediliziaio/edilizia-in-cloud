// DDT e subito dopo «mettila nel cantiere di via Manzoni» (07/12/2026): il bot faceva
// comunque la domanda «La merce è arrivata qui?», perché la frase non era riconosciuta.
import { describe, expect, it } from "vitest";
import { leggiDestinazioneBolla } from "../../../supabase/functions/whatsapp-ai-processor/bolleInConversazione";
import { posticipaDomandaBolla } from "../../../supabase/functions/whatsapp-ai-processor/codaConversazione";

describe("destinazione detta a parole subito dopo la foto", () => {
  it.each([
    ["mettila nel cantiere di via Manzoni", { tipo: "cantiere", nome: "via Manzoni" }],
    ["Mettila in magazzino", { tipo: "magazzino", nome: "" }],
    ["portala al cantiere ORD-2026-001", { tipo: "cantiere", nome: "ORD-2026-001" }],
    ["scaricala da Rossi", { tipo: "luogo", nome: "Rossi" }],
    ["metti la merce nel cantiere di via Verdi.", { tipo: "cantiere", nome: "via Verdi" }],
  ])("«%s»", (testo, atteso) => {
    expect(leggiDestinazioneBolla(testo, false, true)).toMatchObject(atteso);
  });
  it("frasi che non sono destinazioni restano fuori", () => {
    expect(leggiDestinazioneBolla("Cantiere Rossi, oggi abbiamo fatto 8 ore", false, true)).toBeNull();
    expect(leggiDestinazioneBolla("mettila nel cantiere di via Manzoni, ho lavorato 8 ore", false, true)).toBeNull();
  });
});

describe("la domanda sulla bolla non parte se la risposta è già in coda", () => {
  const foto = { id: "foto", wa_message_id: "w1", created_at: "2026-12-07T12:26:00Z", company_id: "c", wa_number_id: "n", from_phone: "350" };
  const db = (prossimo: Record<string, unknown> | null) => {
    const q: any = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: prossimo ? [prossimo] : [], error: null as unknown }),
      update: () => q, maybeSingle: async () => ({ data: { id: "t" }, error: null as unknown }) };
    return { from: () => q } as never;
  };
  it("testo «mettila nel cantiere di via Manzoni» 3 secondi dopo: domanda rinviata", async () => {
    expect(await posticipaDomandaBolla(db({ id: "t", message_type: "text", content_text: "mettila nel cantiere di via Manzoni",
      created_at: "2026-12-07T12:26:03Z", metadata: null, ai_extracted_data: null }), foto, "Dove va?")).toBe(true);
  });
  it("un vocale subito dopo: domanda rinviata", async () => {
    expect(await posticipaDomandaBolla(db({ id: "t", message_type: "audio", content_text: null,
      created_at: "2026-12-07T12:26:05Z", metadata: null, ai_extracted_data: null }), foto, "Dove va?")).toBe(true);
  });
  it("niente in coda: la domanda parte", async () => {
    expect(await posticipaDomandaBolla(db(null), foto, "Dove va?")).toBe(false);
  });
});

describe("destinazione della bolla detta a voce (07/12/2026, sera)", () => {
  it("«mandalo in via manzone questo di di te» → il luogo è solo «via manzone»", async () => {
    const { leggiDestinazioneBolla } = await import("../../../supabase/functions/whatsapp-ai-processor/bolleInConversazione");
    expect(leggiDestinazioneBolla("mandalo in via manzone questo di di te", false, true)).toMatchObject({ tipo: "luogo", nome: "via manzone" });
    expect(leggiDestinazioneBolla("portala in via Manzoni, questa bolla grazie", false, true)).toMatchObject({ tipo: "luogo", nome: "via Manzoni" });
    const { conParoleSimili } = await import("../../../supabase/functions/whatsapp-ai-processor/bolleInConversazione");
    expect(conParoleSimili("via manzone", "Costruzioni Rossi Via Manzoni 8 Roma ORD-2026-001")).toBe(true);
    expect(conParoleSimili("via verdi", "Costruzioni Rossi Via Manzoni 8")).toBe(false);
    expect(conParoleSimili("via rosa", "Via Rossi 3")).toBe(false);
    expect(leggiDestinazioneBolla("questa bolla è per via Manzoni", false, true)).toMatchObject({ tipo: "luogo", nome: "via Manzoni" });
  });
});
