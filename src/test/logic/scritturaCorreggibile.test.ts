/**
 * Correggere il giornale quando c'è un errore (25/11/2026). Fino a ieri una scrittura
 * nata da una fattura non si poteva né modificare né eliminare: l'unica via era rifare
 * il documento. Adesso, finché il periodo è provvisorio, si corregge e si elimina com'è;
 * nei periodi stampati e negli esercizi chiusi resta lo storno.
 */
import { describe, expect, it } from "vitest";
import type { Scrittura } from "@/lib/contabilita/libroGiornale";
import { readFileSync } from "node:fs";
import {
  dataPropostaScrittura,
  dataPropostaStorno,
  dalGiroAutomatico,
  dopoLAnnullo,
  doveSiAnnulla,
  ORIGINI_AUTOMATICHE,
  ORIGINI_COMANDATE,
  percheScritturaNonCorreggibile,
  percheScritturaNonRettificabile,
  scritturaProvvisoria,
} from "@/lib/contabilita/rettificaScrittura";

const scrittura = (extra: Partial<Scrittura> = {}): Scrittura => ({
  id: "s1", esercizio: 2026, numero: 317, data_registrazione: "2026-09-30",
  causale: "Fattura ricevuta", descrizione: "INERTI VALFINO SRL", documento_numero: "2026-FT1-0001855",
  documento_data: "2026-09-30", origine: "fattura_ricevuta", storno_di: null, contabilita_righe: [], ...extra,
});

type StatoEsercizio = { chiuso_il: string | null; stampato_fino_al: string | null };
const aperto: StatoEsercizio = { chiuso_il: null, stampato_fino_al: null };
const nessunoStorno = new Set<string>();
const stampato: StatoEsercizio = { chiuso_il: null, stampato_fino_al: "2026-10-31" };

describe("quando una scrittura si può correggere", () => {
  it("una scrittura da fattura in un periodo provvisorio si corregge", () => {
    expect(percheScritturaNonCorreggibile(scrittura(), nessunoStorno, aperto)).toBeNull();
  });

  it("col giornale stampato fino a quella data serve lo storno", () => {
    const motivo = percheScritturaNonCorreggibile(scrittura(), nessunoStorno, stampato);
    expect(motivo).toContain("documento");
    expect(scritturaProvvisoria(scrittura(), stampato)).toBe(false);
  });

  it("con l'esercizio chiuso serve lo storno", () => {
    expect(percheScritturaNonCorreggibile(scrittura(), nessunoStorno, { chiuso_il: "2027-03-31", stampato_fino_al: null } as StatoEsercizio)).not.toBeNull();
  });

  it("uno storno e una scrittura già stornata restano intoccabili", () => {
    expect(percheScritturaNonCorreggibile(scrittura({ storno_di: "s0", origine: "storno" }), nessunoStorno, aperto)).toBe("È già uno storno.");
    expect(percheScritturaNonCorreggibile(scrittura({ stornata: true }), nessunoStorno, aperto)).toBe("La scrittura è già stata stornata.");
    expect(percheScritturaNonCorreggibile(scrittura(), new Set(["s1"]), aperto)).toBe("La scrittura è già stata stornata.");
  });

  it("una scrittura a mano resta correggibile come prima", () => {
    expect(percheScritturaNonCorreggibile(scrittura({ origine: "manuale" }), nessunoStorno, aperto)).toBeNull();
    expect(percheScritturaNonRettificabile(scrittura({ origine: "manuale" }), nessunoStorno)).toBeNull();
  });

  it("la regola vecchia dello storno non è cambiata: da documento, solo il documento", () => {
    expect(percheScritturaNonRettificabile(scrittura(), nessunoStorno)).toContain("nasce da un documento");
  });

  it("senza lo stato dell'esercizio non si rischia: vale la regola vecchia", () => {
    expect(percheScritturaNonCorreggibile(scrittura(), nessunoStorno, undefined)).toContain("nasce da un documento");
  });
});

describe("dopo uno storno o un'eliminazione", () => {
  const sql = readFileSync("supabase/migrations/20300115092000_contabilita_scritture_a_comando.sql", "utf8");
  const elencoSql = (nome: string) => {
    const corpo = sql.slice(sql.indexOf(`FUNCTION private.${nome}(`));
    return [...corpo.slice(corpo.indexOf(" IN ("), corpo.indexOf("$function$;")).matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).sort();
  };

  it("la pagina e il database dividono le origini allo stesso modo", () => {
    expect([...ORIGINI_COMANDATE].sort()).toEqual(elencoSql("contabilita_origine_comandata"));
    expect([...ORIGINI_AUTOMATICHE].sort()).toEqual(elencoSql("contabilita_origine_automatica"));
  });

  it("dice come si rimette: dal documento, dalla sua sezione, dalle chiusure di cassa", () => {
    expect(dopoLAnnullo({ origine: "manuale" }, "storno")).toBe("");
    expect(dopoLAnnullo({ origine: "fattura_ricevuta" }, "storno")).toContain("Documenti tenuti fuori");
    expect(dopoLAnnullo({ origine: "ammortamenti" }, "eliminazione")).toContain("Fine anno");
    expect(dopoLAnnullo({ origine: "accredito_pos" }, "storno")).toContain("chiusure di cassa");
    expect(dopoLAnnullo({ origine: "accredito_pos" }, "eliminazione")).toContain("Documenti tenuti fuori");
  });

  it("«corretta a mano» riguarda solo le scritture che il giro automatico riscriverebbe", () => {
    expect(dalGiroAutomatico({ origine: "fattura_ricevuta" })).toBe(true);
    for (const origine of ["apertura", "ammortamenti", "liquidazione_iva", "accredito_pos", "manuale"] as const)
      expect(dalGiroAutomatico({ origine })).toBe(false);
  });

  it("cessione e riapertura dei ratei si annullano da un'altra parte", () => {
    expect(doveSiAnnulla({ origine: "cessione_cespite" })).toContain("registro dei cespiti");
    expect(doveSiAnnulla({ origine: "riapertura_ratei_risconti" })).toContain("31/12");
    expect(doveSiAnnulla({ origine: "fattura_ricevuta" })).toBeNull();
  });

  it("lo storno di una scrittura di un anno ancora aperto resta in quell'anno", () => {
    const vecchia = { esercizio: 2025, data_registrazione: "2025-09-30" };
    expect(dataPropostaStorno(vecchia, aperto, "2026-03-10")).toBe("2025-12-31");
    expect(dataPropostaStorno(vecchia, null, "2025-10-05")).toBe("2025-10-05");
    // Stampato fino a ottobre: il primo giorno libero è il 1° novembre.
    expect(dataPropostaStorno(vecchia, { chiuso_il: null, stampato_fino_al: "2025-10-31" }, "2025-10-05")).toBe("2025-11-01");
  });

  it("a esercizio chiuso o tutto stampato lo storno va ad oggi, mai prima della scrittura", () => {
    const vecchia = { esercizio: 2025, data_registrazione: "2025-09-30" };
    expect(dataPropostaStorno(vecchia, { chiuso_il: "2026-02-01T10:00:00Z", stampato_fino_al: null }, "2026-03-10")).toBe("2026-03-10");
    expect(dataPropostaStorno(vecchia, { chiuso_il: null, stampato_fino_al: "2025-12-31" }, "2026-03-10")).toBe("2026-03-10");
    expect(dataPropostaStorno({ esercizio: 2026, data_registrazione: "2026-12-31" }, aperto, "2026-12-22")).toBe("2026-12-31");
  });
});

describe("la data di una scrittura nuova resta nell'esercizio che si guarda", () => {
  it("dal 2025 aperto, a dicembre 2026, propone il 31/12/2025 e non oggi", () => {
    expect(dataPropostaScrittura(2025, null, "2026-12-22")).toBe("2025-12-31");
  });
  it("nell'esercizio in corso propone oggi", () => {
    expect(dataPropostaScrittura(2026, null, "2026-12-22")).toBe("2026-12-22");
  });
  it("dopo una stampa definitiva parte dal giorno dopo", () => {
    expect(dataPropostaScrittura(2026, { chiuso_il: null, stampato_fino_al: "2026-12-31" }, "2026-12-22")).toBe("2026-12-22");
    expect(dataPropostaScrittura(2027, { chiuso_il: null, stampato_fino_al: "2027-01-31" }, "2027-01-10")).toBe("2027-02-01");
  });
  it("a esercizio chiuso propone oggi", () => {
    expect(dataPropostaScrittura(2025, { chiuso_il: "2026-05-01T10:00:00Z", stampato_fino_al: null }, "2026-12-22")).toBe("2026-12-22");
  });
});
