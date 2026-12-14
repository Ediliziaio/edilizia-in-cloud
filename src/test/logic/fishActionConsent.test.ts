import { describe, it, expect } from "vitest";
import { fishActionConsent } from "../../../supabase/functions/_shared/fishActionConsent";
const turns = (question: string, user: string) => [
  { role: "agent", text: question, final: true },
  { role: "user", text: user, final: true },
];
describe("Action consent comes from the actual conversation", () => {
  it("does not treat permission to speak or an appointment request as permission to book", () => {
    expect(
      fishActionConsent(
        turns("Può parlare?", "Sì, posso parlare."),
        "fissa_appuntamento",
        { conferma_cliente: "Sì, posso parlare." },
      ).ok,
    ).toBe(false);
    expect(
      fishActionConsent(
        turns("Cosa desidera?", "Vorrei fissare il 18 novembre."),
        "fissa_appuntamento",
        { conferma_cliente: "Sì, confermo." },
      ).ok,
    ).toBe(false);
  });
  it("accepts a genuine unified yes for booking and note, uses actual speech instead of a model quote and rejects corrections", () => {
    const t = turns(
      "Posso prenotarlo e annotarlo per l’ufficio?",
      "Sì, confermo entrambe le azioni.",
    );
    expect(
      fishActionConsent(t, "fissa_appuntamento", {
        conferma_cliente: t[1].text,
      }).ok,
    ).toBe(true);
    expect(
      fishActionConsent(t, "aggiorna_opportunita", {
        conferma_cliente: t[1].text,
      }).ok,
    ).toBe(true);
    expect(
      fishActionConsent(t, "fissa_appuntamento", {
        conferma_cliente: "Inventato",
      }).ok,
    ).toBe(true);
    const corrected = turns(
      "Posso prenotare alle dieci?",
      "Sì, ma facciamo alle quattordici.",
    );
    expect(
      fishActionConsent(corrected, "fissa_appuntamento", {
        conferma_cliente: corrected[1].text,
      }).ok,
    ).toBe(false);
  });
  it("accepts an explicit instruction to annotate but not a refusal alone", () => {
    const t = turns(
      "Vuole fissare?",
      "Può semplicemente annotare che sto valutando.",
    );
    expect(
      fishActionConsent(t, "aggiorna_opportunita", {
        conferma_cliente: t[1].text,
      }).ok,
    ).toBe(true);
    const no = turns("Di cosa ha bisogno?", "Non sono interessata.");
    expect(
      fishActionConsent(no, "aggiorna_opportunita", {
        conferma_cliente: no[1].text,
      }).ok,
    ).toBe(false);
  });
  it("reads persisted provider messages and ignores tool payloads", () => {
    const t = [
      {
        type: "message",
        role: "assistant",
        content: "Conferma il richiamo a questo numero?",
      },
      { type: "message", role: "user", content: "Sì, confermo." },
      { type: "tool_call", role: "user", content: "Inventato" },
    ];
    expect(
      fishActionConsent(t, "richiesta_richiamo", {
        conferma_cliente: "Sì, confermo.",
      }).ok,
    ).toBe(true);
  });
});
it.each([
  "Sì, anzi no",
  "Sì, meglio domani",
  "Sì, alle 16:00",
  "Sì, alle sedici",
  "Non va bene",
  "Sì, spostiamo a lunedì",
])("non prenota quando il cliente corregge o rifiuta: %s", (answer) => {
  expect(
    fishActionConsent(
      turns("Posso prenotare per il 12/05/2027 alle 15:00?", answer),
      "fissa_appuntamento",
      { data: "2027-05-12", ora: "15:00" },
    ).ok,
  ).toBe(false);
});
it("controlla data e ora nel riepilogo numerico", () => {
  const verify = (data: string, ora: string) =>
    fishActionConsent(
      turns("Posso fissare il 12/05/2027 alle 15:00?", "Sì"),
      "fissa_appuntamento",
      { data, ora },
    ).ok;
  expect(verify("2027-05-12", "15:00")).toBe(true);
  expect(verify("2027-05-13", "15:00")).toBe(false);
  expect(verify("2027-05-12", "16:00")).toBe(false);
});

it("non confonde il pronome si con la conferma di apertura", () => {
  for (const answer of ["Si blocca la finestra", "La porta si apre a fatica"]) {
    expect(
      fishActionConsent(turns("Apro il ticket?", answer), "crea_ticket", {}).ok,
    ).toBe(false);
  }
});
it("una nuova domanda senza risposta invalida il sì precedente", () => {
  const dialog = [
    ...turns("Prenoto alle dieci?", "Sì"),
    {
      role: "agent",
      text: "Alle dieci non è più libero. Prenoto alle undici?",
    },
  ];
  expect(
    fishActionConsent(dialog, "fissa_appuntamento", { ora: "11:00" }).ok,
  ).toBe(false);
});
