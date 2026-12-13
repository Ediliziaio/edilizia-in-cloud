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
      "Rapportino di oggi in via Manzoni: Marco Verdi 8 ore sul massetto del bagno, Marco Operaio 7 ore a posare le piastrelle in cucina",
      "Oggi in via Manzoni ho lavorato 8 ore, finito il massetto del bagno",
      "Preventivo per Mario Bianchi, rifacimento bagno",
    ]) expect(richiestaAutonoma(t)).toBe(true);
  });
  it("risposte brevi e seguiti tengono la chat", () => {
    for (const t of ["Acquisti", "il 2", "Sì", "ok procedi", "Io, con i miei soldi", "e quella di via Verdi?", "anche per lui", "crea la stessa per Marco", "rifallo per ORD-2026-015", "quello di via Manzoni 8 di Costruzioni Rossi, non l'altro che avevi detto prima"]) {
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

describe("dopo una domanda del bot la risposta tiene la chat", () => {
  const chat = [{ role: "user", content: "Rapportino di oggi: Marco 8 ore, Luca 7" }, { role: "assistant", content: "Quale cantiere di via Manzoni?\n1. ORD-2026-001\n2. ORD-2026-015\n\nRispondi con il numero." }];
  it("«È ORD-2026-001, quello di Costruzioni Rossi» resta legato al rapportino", () => {
    expect(cronologiaUtile(chat, "È ORD-2026-001, Costruzioni Rossi, il bagno e la cucina")).toEqual(chat);
  });
  it("ma una richiesta esplicita nuova parte da zero", () => {
    expect(cronologiaUtile(chat, "Preparami un piano per finire ORD-2026-015")).toEqual([]);
  });
});

describe("una richiesta nuova tiene l'ultimo esito appena dato", () => {
  it("«Mandami il PDF del preventivo» dopo «Bozza OFF-2026-022 salvata»", () => {
    const chat = [{ role: "user", content: "Sì" }, { role: "assistant", content: "Bozza OFF-2026-022 salvata: 18 voci. Totale 6.529,97 €." }];
    expect(cronologiaUtile(chat, "Mandami il PDF del preventivo qui")).toEqual([chat[1]]);
  });
  it("ma non una domanda rimasta aperta (Giulia)", () => {
    const chat = [{ role: "user", content: "Crea un'attività per Giulia" }, { role: "assistant", content: "Giulia non è negli uffici. Quale ufficio?" }];
    expect(cronologiaUtile(chat, "Preparami un piano per finire ORD-2026-015")).toEqual([]);
  });
});

describe("domanda del bot senza punto interrogativo finale (computo, 07/12/2026)", () => {
  const chat = [{ role: "user", content: "Fammi il computo per Luca Ferri…" }, { role: "assistant",
    content: "Anteprima per Luca Ferri…\n\n*Mancanza:* lavabo non indicato — lo salto o aggiungo uno standard?\n\nConfermami e salvo il computo come bozza." }];
  it("la risposta lunga resta legata all'anteprima", () => {
    expect(cronologiaUtile(chat, "Ok procedi: rimozione e installazione sanitari quantità 1, niente lavabo e niente cassetta")).toEqual(chat);
  });
  it("la scelta tra le opzioni del bot tiene la chat anche se comincia con un verbo", () => {
    const chat = [
      { role: "user", content: "Rapportino ORD-2026-001 di oggi: io 8 ore e Davide 7 ore" },
      { role: "assistant", content: "Non sei nella squadra di ORD-2026-001.\n\nCosa faccio?\n\n*1.* Registra solo Davide\n*2.* Annulla\n\nRispondi con il numero." },
    ];
    expect(cronologiaUtile(chat, "Registra solo Davide")).toHaveLength(2);
    expect(cronologiaUtile(chat, "Registra le ore di ieri per Giovanni in via Verdi")).toHaveLength(0);
  });
});

