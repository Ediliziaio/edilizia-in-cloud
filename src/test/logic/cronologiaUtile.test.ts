// La chat che arriva al modello (07/12/2026): il piano di ORD-2026-015 portava con sé
// un paragrafo sull'attività per Giulia, chiesta prima e mai chiusa.
import { describe, expect, it } from "vitest";
import { cronologiaUtile, richiestaAutonoma } from "../../../supabase/functions/whatsapp-ai-processor/cronologiaUtile";

const u = (content: string) => ({ role: "user", content });
const a = (content: string) => ({ role: "assistant", content });

describe("richiesta nuova e completa: niente chat precedente", () => {
  it("i messaggi veri delle prove", () => {
    for (const t of [
      "Preparami un piano per finire ORD-2026-015",
      "Crea un'attività per Giulia: chiamare il fornitore delle piastrelle per ORD-2026-015, entro venerdì",
      "Come vanno i lavori questo mese?",
      "A che punto è ORD-2026-001?",
    ]) expect(richiestaAutonoma(t)).toBe(true);
  });
  it("risposte brevi e seguiti tengono la chat", () => {
    for (const t of ["Acquisti", "il 2", "Sì", "ok procedi", "Io, con i miei soldi", "e quella di via Verdi?", "anche per lui", "crea la stessa per Marco", "rifallo per ORD-2026-015"]) {
      expect(richiestaAutonoma(t)).toBe(false);
    }
  });
  it("il caso Giulia: col piano nuovo la richiesta di prima non arriva al modello", () => {
    const chat = [u("Crea un'attività per Giulia…"), a("Giulia non è negli uffici. Quale ufficio?")];
    expect(cronologiaUtile(chat, "Preparami un piano per finire ORD-2026-015")).toEqual([]);
    expect(cronologiaUtile(chat, "Acquisti")).toEqual(chat);
  });
});

describe("la chat parte dall'ultimo esito chiuso", () => {
  const chat = [
    u("Crea un'attività per Giulia"), a("Giulia non è negli uffici. Quale ufficio?"),
    u("Preparami un piano per ORD-2026-015"), a("*Piano…*\n\nApplico il piano?"),
    u("ok procedi"), a("✅ Piano applicato a ORD-2026-015: 5 fasi con le date nuove."),
    u("grazie"),
  ];
  it("quello che c'era prima dell'esito si scarta, l'esito resta", () => {
    expect(cronologiaUtile(chat, "e le ore?")).toEqual(chat.slice(5));
  });
  it("anche dopo un annullamento", () => {
    const c = [u("rapportino 8 ore"), a("Confermi?"), u("no"), a("Rapportino annullato."), u("ciao")];
    expect(cronologiaUtile(c, "ciao")).toEqual(c.slice(3));
  });
  it("senza esiti chiusi la chat resta intera", () => {
    const c = [u("Ho speso 45 euro"), a("Chi ha pagato?")];
    expect(cronologiaUtile(c, "Io, con i miei soldi")).toEqual(c);
  });
});
