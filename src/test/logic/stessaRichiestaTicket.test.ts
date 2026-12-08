// Ticket doppi dal bot WhatsApp (07/12/2026): la stessa richiesta riscritta non apre un secondo ticket.
import { describe, expect, it } from "vitest";
import { stessaRichiesta } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/crea_segnalazione";

describe("stessa richiesta", () => {
  it("riscritta con parole simili", () => {
    expect(stessaRichiesta("Mancano 20 sacchi di colla per piastrelle", "Mancano 20 sacchi di colla per piastrelle in cantiere")).toBe(true);
  });
  it("richieste diverse", () => {
    expect(stessaRichiesta("Mancano 20 sacchi di colla per piastrelle", "Smerigliatrice rotta, non parte più")).toBe(false);
    expect(stessaRichiesta("", "colla")).toBe(false);
  });
});
