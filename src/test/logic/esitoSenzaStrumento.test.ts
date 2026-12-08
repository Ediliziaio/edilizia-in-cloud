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

describe("riepilogo scritto a mano dal modello", () => {
  it("riconosce il riepilogo con «Rispondi SÌ» che non viene da chiedi_conferma", async () => {
    const { confermaScrittaAMano } = await import("../../../supabase/functions/whatsapp-ai-processor/esitoSenzaStrumento");
    expect(confermaScrittaAMano("Inviare il rapportino all’ufficio\nRapportino del 06/12/2026\nOre personali: 6 h\n\nConfermi l’invio?\n\nRispondi *SÌ* per invia all’ufficio oppure *NO* per annulla.")).toBe(true);
    expect(confermaScrittaAMano("Quante ore hai fatto ieri?")).toBe(false);
    expect(confermaScrittaAMano("Ho preparato il riepilogo: controllalo nei bottoni.")).toBe(false);
  });
});
