import { describe, expect, it } from "vitest";
import { noteOrdine } from "@/lib/acquisti/noteOrdine";
import { importoCampo, numeroCampo } from "@/lib/orders/preparazioneForniture";

const CODICE = "dddd0000-0000-4000-a000-000000000001";

describe("le note di un ordine d'acquisto", () => {
  it("il codice interno della commessa non arriva al fornitore", () => {
    expect(noteOrdine(`Generato da commessa ${CODICE}`)).toBeNull();
    expect(noteOrdine(null)).toBeNull();
    expect(noteOrdine("")).toBeNull();
  });

  it("quello che ha scritto la persona resta com'è, a capo compresi", () => {
    expect(noteOrdine(`Generato da commessa ${CODICE}\nConsegna dopo le 14`)).toBe("Consegna dopo le 14");
    expect(noteOrdine(`Chiamare prima\nGenerato da commessa ${CODICE}`)).toBe("Chiamare prima");
    expect(noteOrdine(`Chiamare prima · Generato da commessa ${CODICE}`)).toBe("Chiamare prima");
    expect(noteOrdine("Riga uno\n\nRiga tre")).toBe("Riga uno\n\nRiga tre");
  });

  it("l'ordine nato da un'offerta non ripete il titolo proposto, e tiene quello scritto a mano", () => {
    expect(noteOrdine("Da richiesta d'offerta RDO-2026-0004 — Richiesta d'offerta — O-0002\nConsegna: 5 giorni\nTrasporto incluso"))
      .toBe("Da richiesta d'offerta RDO-2026-0004\nConsegna: 5 giorni\nTrasporto incluso");
    expect(noteOrdine("Da richiesta d'offerta RDO-2026-0005 — Battiscopa e zoccolini\nTrasporto da confermare"))
      .toBe("Da richiesta d'offerta RDO-2026-0005 — Battiscopa e zoccolini\nTrasporto da confermare");
  });

  it("la commessa scritta col suo numero si legge e resta", () => {
    expect(noteOrdine("Generato da commessa PROVA-FATT-VAR")).toBe("Generato da commessa PROVA-FATT-VAR");
  });
});

describe("un importo calcolato, dentro al campo", () => {
  it("ha sempre almeno i centesimi e non perde le cifre che servono", () => {
    expect(importoCampo(310.4)).toBe("310,40");
    expect(importoCampo(1250)).toBe("1250,00");
    expect(importoCampo(0.1234)).toBe("0,1234");
    expect(importoCampo(0)).toBe("0,00");
  });

  it("le quantità restano senza zeri in coda", () => {
    expect(numeroCampo(48.5)).toBe("48,5");
    expect(numeroCampo(12)).toBe("12");
  });
});
