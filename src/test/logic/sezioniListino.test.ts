/** Il listino del committente diviso per sezioni (29/11/2026). */
import { describe, it, expect } from "vitest";
import { SEZIONI_LISTINO, dividiPerSezione, nomeVoceNormale, rigaTrovata, righeScollegate, sezioneDelTipo, voceGeneraleDellaRiga } from "@/lib/appalto/sezioniListino";
import { datiDaAccordo } from "@/lib/contratti/contrattoCliente";

describe("sezioni del listino del committente", () => {
  it("i sei tipi dell'import diventano sezioni, col titolo e l'unità del tipo", () => {
    expect(SEZIONI_LISTINO.map((s) => s.tipo)).toEqual(["manodopera", "trasporto", "lavorazione", "nolo", "materiale", "forfait"]);
    expect(sezioneDelTipo("manodopera")).toMatchObject({ titolo: "Personale", unita: "ora" });
    expect(sezioneDelTipo("trasporto").unita).toBe("viaggio");
    expect(sezioneDelTipo("materiale").titolo).toBe("Materiali");
  });

  it("un tipo mai visto finisce in «Altre voci», non sparisce", () => {
    expect(sezioneDelTipo("sabbiatura").titolo).toBe("Altre voci");
    const gruppi = dividiPerSezione([{ tipo: "manodopera" }, { tipo: "sabbiatura" }]);
    expect(gruppi.map((g) => g.sezione.titolo)).toEqual(["Personale", "Altre voci"]);
  });

  it("le sezioni vuote restano fuori e l'ordine è quello dei tipi", () => {
    const gruppi = dividiPerSezione([{ tipo: "materiale" }, { tipo: "manodopera" }, { tipo: "materiale" }]);
    expect(gruppi.map((g) => [g.sezione.titolo, g.righe.length])).toEqual([["Personale", 1], ["Materiali", 2]]);
  });

  it("la ricerca guarda descrizione e unità, senza badare alle maiuscole", () => {
    const r = { descrizione: "Operaio specializzato", unita_misura: "ora" };
    expect(rigaTrovata(r, "")).toBe(true);
    expect(rigaTrovata(r, "SPECIALIZZ")).toBe(true);
    expect(rigaTrovata(r, "ora")).toBe(true);
    expect(rigaTrovata(r, "escavatore")).toBe(false);
  });

  it("nell'allegato del contratto le voci escono per sezione, col titolo della sezione", () => {
    const dati = datiDaAccordo({
      societari: null, companyId: "a", committente: { business_name: "Edil Spa" },
      accordo: { nome: "Accordo", valido_dal: "2026-01-01", condizioni: "" },
      tariffe: [
        { tipo: "materiale", descrizione: "Guaina", unita_misura: "mq", prezzo_unitario: 12 },
        { tipo: "manodopera", descrizione: "Operaio", unita_misura: "ora", prezzo_unitario: 32 },
        { tipo: "materiale", descrizione: "Primer", unita_misura: "kg", prezzo_unitario: 5 },
        { tipo: "nolo", descrizione: "Escavatore", unita_misura: "ora", prezzo_unitario: 45 },
      ],
    });
    expect(dati.elenco.map((r) => [r.fase, r.descrizione])).toEqual([
      ["Personale", "Operaio"], ["Noli", "Escavatore"], ["Materiali", "Guaina"], ["Materiali", "Primer"],
    ]);
  });
});

describe("righe del committente scollegate dal listino generale (10/12/2026)", () => {
  const voci = [{ id: "g1", nome: "Escavatore 16qli - a freddo" }, { id: "g2", nome: "Ore in economia operai" }];
  it("il nome uguale, a meno di maiuscole, spazi e trattini, basta: come nel database", () => {
    expect(nomeVoceNormale("ESCAVATORE 16 QLI - A FREDDO")).toBe(nomeVoceNormale("Escavatore 16qli - a freddo"));
    expect(voceGeneraleDellaRiga({ descrizione: "ESCAVATORE 16 QLI - A FREDDO" }, voci)).toMatchObject({ voce: { id: "g1" }, per: "nome" });
    expect(voceGeneraleDellaRiga({ descrizione: "OPERAIO COMUNE", tariffa_id: "g2" }, voci)).toMatchObject({ voce: { id: "g2" }, per: "collegamento" });
  });
  it("scollegata è la riga scritta senza collegamento e senza un nome uguale; le tolte e le vuote no", () => {
    const righe = [
      { descrizione: "ESCAVATORE 16 QLI - A FREDDO" },
      { descrizione: "RENAULT MIDLUM GRU - A FREDDO" },
      { descrizione: "OPERAIO COMUNE", tariffa_id: "g2" },
      { descrizione: "ESCAVATORE 16 QLI A FREDDO ²" },
      { descrizione: "TRAKKER", tolta: true },
      { descrizione: "  " },
    ];
    expect(righeScollegate(righe, voci).map((r) => r.descrizione)).toEqual(["RENAULT MIDLUM GRU - A FREDDO"]);
  });
});
