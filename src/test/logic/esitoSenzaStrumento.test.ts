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

describe("percorsi di menu inventati (08/12/2026)", async () => {
  const { senzaPercorsiMenu } = await import("../../../supabase/functions/whatsapp-ai-processor/esitoSenzaStrumento");
  it("un percorso con le frecce diventa «nell'app»", () => {
    expect(senzaPercorsiMenu("Chiedi a chi gestisce la tesoreria di verificare in *Economia → Incassi* il totale da incassare."))
      .toBe("Chiedi a chi gestisce la tesoreria di verificare nell'app il totale da incassare.");
    expect(senzaPercorsiMenu("Prova a controllare direttamente in Economia → Incassi oppure chiedi al responsabile."))
      .toBe("Prova a controllare direttamente nell'app oppure chiedi al responsabile.");
    expect(senzaPercorsiMenu("Lo trovi nella sezione Commesse > Dettaglio > Documenti."))
      .toBe("Lo trovi nell'app.");
  });
  it("non lascia «vai nell'app» doppio", () => {
    expect(senzaPercorsiMenu("Nell'app vai in *Commesse → Cartongesso Marchetti* (o cerca il codice ORD-2026-037)."))
      .toBe("Apri l'app (o cerca il codice ORD-2026-037).");
    expect(senzaPercorsiMenu("Per vederlo vai su Commesse → Avanzamento."))
      .toBe("Per vederlo apri l'app.");
  });
  it("non tocca il resto", () => {
    const t = "Il cantiere Marchetti è al 45%. Fasi: posa → stuccatura completate? No, la posa manca.";
    expect(senzaPercorsiMenu("Rapportino di 8 ore inviato all'ufficio.")).toBe("Rapportino di 8 ore inviato all'ufficio.");
    expect(senzaPercorsiMenu("Margine € 4.700 (16,8%).")).toBe("Margine € 4.700 (16,8%).");
    expect(senzaPercorsiMenu("*Fase: Massetto → completata*")).toBe("*Fase: Massetto → completata*");
    expect(senzaPercorsiMenu("*Avanzamento: 40% → 45%*")).toBe("*Avanzamento: 40% → 45%*");
    expect(senzaPercorsiMenu(t).startsWith("Il cantiere Marchetti è al 45%.")).toBe(true);
  });
});
