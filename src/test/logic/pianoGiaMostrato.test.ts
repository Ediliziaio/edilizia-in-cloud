// «Ok procedi» dopo aver visto il piano: nessuna seconda conferma (07/12/2026).
import { describe, expect, it } from "vitest";
import { eViaLibera, pianoGiaMostrato } from "../../../supabase/functions/whatsapp-ai-processor/pianoGiaMostrato";

const adesso = Date.parse("2026-12-07T10:30:00Z");
function db(calcoli: Array<{ args_json: unknown; ts: string }>, messaggi = [{ id: "m1" }]) {
  const q = (righe: unknown[]) => {
    const o: any = { select: () => o, eq: () => o, gte: () => o, in: () => o, limit: () => o,
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: righe, error: null }).then(ok) };
    return o;
  };
  return { from: (t: string) => q(t === "whatsapp_messages" ? messaggi : calcoli) };
}
const msg = { company_id: "co", wa_number_id: "n", from_phone: "393483467567" };

describe("via libera esplicito", () => {
  it("riconosce procedi e applica", () => {
    for (const t of ["ok procedi", "procedi", "applicalo", "sì, applicalo", "vai pure", "applica il piano"]) expect(eViaLibera(t)).toBe(true);
  });
  it("una domanda non è un via libera", () => {
    for (const t of ["come procede il cantiere?", "che piano c'è?", "ciao"]) expect(eViaLibera(t)).toBe(false);
  });
});

describe("piano già mostrato per la stessa commessa", () => {
  it("sì se il bot ha calcolato il piano di quella commessa", async () => {
    expect(await pianoGiaMostrato(db([{ args_json: { commessa_codice: "ORD-2026-001" }, ts: "" }]), msg, { commessa_codice: "ord-2026-001" }, adesso)).toBe(true);
  });
  it("no se il piano mostrato era di un'altra commessa", async () => {
    expect(await pianoGiaMostrato(db([{ args_json: { commessa_codice: "ORD-2026-015" }, ts: "" }]), msg, { commessa_codice: "ORD-2026-001" }, adesso)).toBe(false);
  });
  it("no se non c'è stato nessun calcolo recente", async () => {
    expect(await pianoGiaMostrato(db([]), msg, { commessa_codice: "ORD-2026-001" }, adesso)).toBe(false);
    expect(await pianoGiaMostrato(db([{ args_json: { commessa_codice: "ORD-2026-001" }, ts: "" }], []), msg, { commessa_codice: "ORD-2026-001" }, adesso)).toBe(false);
  });
});
