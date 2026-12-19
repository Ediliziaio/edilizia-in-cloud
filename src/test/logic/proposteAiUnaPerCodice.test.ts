import { describe, it, expect } from "vitest";
import { proposteAiUnaPerCodice } from "@/lib/distinta/proposteAiUnaPerCodice";
import { trovaScomposizione } from "@/lib/distinta/generaDistinta";

const proposta = (id: string, codice: string | null, created_at: string) => ({
  id, nome: `Ricetta ${id}`, codice_prezzario: codice, created_at,
  parole_chiave: [] as string[], unita_misura: "m²", attiva: false,
  componenti: [] as { descrizione: string; quantita_per_unita: number }[],
});

describe("proposteAiUnaPerCodice", () => {
  it("di due proposte sullo stesso codice tiene la più recente", () => {
    const r = proposteAiUnaPerCodice([
      proposta("vecchia", "A.01", "2026-12-01T10:00:00Z"),
      proposta("nuova", "A.01", "2026-12-09T13:30:00Z"),
    ]);
    expect(r.map(p => p.id)).toEqual(["nuova"]);
  });

  it("il codice si confronta senza spazi e senza maiuscole", () => {
    const r = proposteAiUnaPerCodice([
      proposta("a", " a.01 ", "2026-12-01T10:00:00Z"),
      proposta("b", "A.01", "2026-12-09T13:30:00Z"),
    ]);
    expect(r).toHaveLength(1);
  });

  it("le proposte senza codice restano tutte: lì decidono le parole chiave", () => {
    const r = proposteAiUnaPerCodice([
      proposta("x", null, "2026-12-01T10:00:00Z"),
      proposta("y", "", "2026-12-09T13:30:00Z"),
    ]);
    expect(r).toHaveLength(2);
  });

  it("codici diversi convivono", () => {
    const r = proposteAiUnaPerCodice([
      proposta("a", "A.01", "2026-12-01T10:00:00Z"),
      proposta("b", "B.02", "2026-12-01T10:00:00Z"),
    ]);
    expect(r).toHaveLength(2);
  });

  it("è il difetto vero: senza la scrematura due proposte sullo stesso codice non ne fanno scegliere nessuna", () => {
    const dati = { codice: "A.01", testo: "cappotto termico", unita: "m²" };
    const doppie = [
      { ...proposta("a", "A.01", "2026-12-01T10:00:00Z"), attiva: true },
      { ...proposta("b", "A.01", "2026-12-09T13:30:00Z"), attiva: true },
    ];
    // Due proposte pari merito: trovaScomposizione non sceglie, la voce resta «da scomporre».
    expect(trovaScomposizione(doppie as never, dati)).toBeNull();
    // Scremate, la voce viene riconosciuta.
    const una = proposteAiUnaPerCodice(doppie).map(p => ({ ...p, attiva: true }));
    expect(trovaScomposizione(una as never, dati)?.id).toBe("b");
  });
});
