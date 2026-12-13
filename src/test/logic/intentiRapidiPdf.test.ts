// PDF del preventivo in automatico su WhatsApp (07/12/2026), salvo rifiuto esplicito.
import { describe, expect, it } from "vitest";
import { rifiutaPdf } from "../../../supabase/functions/whatsapp-ai-processor/intentiRapidi";

describe("rifiuto del PDF automatico", () => {
  it("«senza PDF», «non mandarmi il pdf», «niente pdf»", () => {
    for (const t of ["Sì, senza PDF", "salva ma non mandarmi il pdf", "niente pdf grazie"]) expect(rifiutaPdf(t)).toBe(true);
  });
  it("«Sì» e «salva» lo lasciano partire", () => {
    for (const t of ["Sì", "salva", "ok procedi"]) expect(rifiutaPdf(t)).toBe(false);
  });
});
