// «✅ Rapportino registrato per Via Manzoni.» scritto dal modello senza strumenti (07/12/2026).
import { describe, expect, it } from "vitest";
import { dichiaraFatto } from "../../../supabase/functions/whatsapp-ai-processor/esitoSenzaStrumento";

describe("risposta che dichiara un esito", () => {
  it("i casi veri", () => {
    for (const t of ["✅ Rapportino registrato per Via Manzoni.", "Ho inviato il rapportino all'ufficio.", "Spesa registrata, te la rimborsano.",
      "Attività creata per Acquisti.", "💶 Scontrino caricato.", "Piano applicato a ORD-2026-001.", "Perfetto, segnalato il problema del flessibile. L'ufficio lo controllerà."]) expect(dichiaraFatto(t)).toBe(true);
  });
  it("domande, negazioni e risposte normali no", () => {
    for (const t of ["Lo registro per via Manzoni?", "Non ho registrato niente: mi manca il cantiere.", "Per il gasolio del furgone, chi ha pagato?",
      "Il cantiere ORD-2026-001 è al 60%.", "Ciao Marco! Dimmi pure.", "Non l'ho ancora segnalato: dimmi il cantiere.", ""]) expect(dichiaraFatto(t)).toBe(false);
  });
});
