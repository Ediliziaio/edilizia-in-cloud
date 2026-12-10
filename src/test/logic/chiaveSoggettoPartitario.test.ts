import { describe, expect, it } from "vitest";
import { chiaveSoggetto } from "@/lib/contabilita/mastrini";

describe("chiaveSoggetto: la stessa controparte ha la stessa chiave", () => {
  it("toglie le diciture della banca davanti al nome", () => {
    expect(chiaveSoggetto("BONIFICO A DEBITO a favore di general service s.r.l.")).toBe("GENERAL SERVICE SRL");
    expect(chiaveSoggetto("DEBITO A FAVORE DI GENERAL SERVICE SRL")).toBe("GENERAL SERVICE SRL");
    expect(chiaveSoggetto("Pagamento a General Service S.r.l.")).toBe("GENERAL SERVICE SRL");
  });
  it("toglie il riferimento al documento in coda e l'effetto", () => {
    expect(chiaveSoggetto("PAGAMENTO EFFETTO SU FT 450000817 SACES SRL")).toBe("SACES SRL");
    expect(chiaveSoggetto("BONIFICO A CREDITO edil soffitti s r l ft. n. 13 del 02/05")).toBe("EDIL SOFFITTI SRL");
  });
  it("uniforma le forme societarie senza fondere ditte diverse", () => {
    expect(chiaveSoggetto("Ranieri Impiantistica S.R.L.")).toBe(chiaveSoggetto("ranieri impiantistica srl"));
    expect(chiaveSoggetto("Rossi Srl")).not.toBe(chiaveSoggetto("Rossi Spa"));
  });
  it("senza descrizione resta «SENZA NOME»", () => {
    expect(chiaveSoggetto(null)).toBe("SENZA NOME");
    expect(chiaveSoggetto("  ")).toBe("SENZA NOME");
  });
});
