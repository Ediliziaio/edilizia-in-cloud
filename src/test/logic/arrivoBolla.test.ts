import { describe, expect, it } from "vitest";
import { arrivoBolla, arrivoDaConferma, inAttesaDiArrivo } from "@/lib/ddt/arrivoBolla";

/** 23/12/2026 — A merce confermata tutta, la bolla restava «Attesa»: lo stato si calcola dalle consegne. */
const consegna = (id: string, riga_id: string, quantita: number, extra: Record<string, unknown> = {}) => ({ id, riga_id, quantita, tipo: "ingresso", ...extra });

describe("quanto di una bolla è arrivato", () => {
  it("senza righe di merce, o senza consegne, non c'è niente da dire", () => {
    expect(arrivoBolla([], [])).toBeNull();
    expect(arrivoBolla([{ id: "a", quantita: 0 }, { id: "b", quantita: null }], [])).toBeNull();
    expect(arrivoBolla([{ id: "a", quantita: 5 }], [])).toBeNull();
  });
  it("in parte finché resta qualcosa, tutta quando ogni riga è chiusa", () => {
    const righe = [{ id: "a", quantita: 40 }, { id: "b", quantita: 2 }];
    expect(arrivoBolla(righe, [consegna("1", "a", 40)])).toBe("in_parte");
    expect(arrivoBolla(righe, [consegna("1", "a", 25), consegna("2", "a", 15), consegna("3", "b", 2)])).toBe("tutta");
  });
  it("i decimali si sommano giusti", () => {
    expect(arrivoBolla([{ id: "a", quantita: 0.3 }], [consegna("1", "a", 0.1), consegna("2", "a", 0.2)])).toBe("tutta");
  });
  it("rendere merce entrata con la stessa riga non chiude altra merce", () => {
    const reso = consegna("2", "a", 6, { tipo: "reso", consegna_origine_id: "1" });
    expect(arrivoBolla([{ id: "a", quantita: 10 }], [consegna("1", "a", 4), reso])).toBe("in_parte");
  });
  it("una riga registrata dalle procedure vecchie è chiusa anche senza consegne", () => {
    expect(arrivoBolla([{ id: "a", quantita: 10, movimento_id: "m" }], [])).toBe("tutta");
    expect(arrivoBolla([{ id: "a", quantita: 10, arrivo_registrato_il: "2026-12-01" }, { id: "b", quantita: 1 }], [])).toBe("in_parte");
  });
  it("conta anche la merce entrata prima e poi collegata alla bolla; se non si legge non inventa «Attesa»", () => {
    const righe = [{ id: "a", quantita: 10 }];
    expect(arrivoBolla(righe, [], new Map([["a", 10]]))).toBe("tutta");
    expect(arrivoBolla(righe, [], new Map([["a", 4]]))).toBe("in_parte");
    expect(arrivoBolla(righe, [consegna("1", "a", 6)], new Map([["a", 4]]))).toBe("tutta");
    expect(arrivoBolla(righe, [], new Map())).toBeNull();
    // Quote non lette: si dice solo quello che le consegne bastano a provare.
    expect(arrivoBolla(righe, [], null)).toBe("non_letto");
    expect(arrivoBolla(righe, [consegna("1", "a", 10)], null)).toBe("tutta");
  });
  it("dal conto già fatto dal database dice la stessa cosa", () => {
    expect(arrivoDaConferma(undefined)).toBeNull();
    expect(arrivoDaConferma({ righe: 0, righe_aperte: 0 }, true)).toBeNull();
    expect(arrivoDaConferma({ righe: 2, righe_aperte: 0 })).toBe("tutta");
    expect(arrivoDaConferma({ righe: 2, righe_aperte: 1 })).toBe("in_parte");
    // tutte le righe ancora aperte, ma una parte della merce è già stata confermata
    expect(arrivoDaConferma({ righe: 2, righe_aperte: 2 }, true)).toBe("in_parte");
    expect(arrivoDaConferma({ righe: 2, righe_aperte: 2 })).toBeNull();
  });
  it("vale solo finché nessuno ha detto altro", () => {
    expect([null, "atteso", "attesa", "verificato", "non_conforme"].map(inAttesaDiArrivo)).toEqual([false, true, true, false, false]);
  });
});
