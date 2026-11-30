import { describe, expect, it } from "vitest";
import { puoInviare, riepilogoCampi, riepilogoCosti, unitaConfrontabile, valutaCampi } from "../../../scripts/ocr-benchmark/metriche";

describe("benchmark OCR con annotazioni indipendenti", () => {
  it("non presenta concordanza o assenza di annotazioni come accuratezza", () => {
    expect(riepilogoCampi([]).tutti).toEqual({ annotati: 0, corretti: 0, accuratezza: null });
    expect(riepilogoCampi([]).critici.accuratezza).toBeNull();
  });
  it.each(["m³", "m3", "MC", "m^3"])("normalizza %s senza perdere esponenti", s => expect(unitaConfrontabile(s)).toBe("mc"));
  it("distingue metri, metri quadri e metri cubi", () => {
    expect(new Set(["m", "m²", "m³"].map(unitaConfrontabile)).size).toBe(3);
    expect(valutaCampi({ um: "ML" }, [{ percorso: "um", atteso: "m³", confronto: "unita", critico: true }])[0].corretto).toBe(false);
  });
  it("preserva codici, valuta numeri italiani e conta i campi critici", () => {
    const r = valutaCampi({ codice: "12/3", q: "2.280,00", righe: [{ um: "m³" }] }, [
      { percorso: "codice", atteso: "1/23", confronto: "esatto" },
      { percorso: "q", atteso: 2280, confronto: "numero", critico: true },
      { percorso: "righe.0.um", atteso: "mc", confronto: "unita", critico: true },
    ]);
    expect(riepilogoCampi(r).tutti).toEqual({ annotati: 3, corretti: 2, accuratezza: 2 / 3 });
    expect(riepilogoCampi(r).critici.accuratezza).toBe(1);
  });
  it("non tratta un campo omesso come null confermato", () => {
    expect(valutaCampi({}, [{ percorso: "q", atteso: null, confronto: "numero" }])[0].corretto).toBe(false);
    expect(valutaCampi({ q: null }, [{ percorso: "q", atteso: null, confronto: "numero" }])[0].corretto).toBe(true);
  });
  it("verifica pallet e pezzi insieme senza imporre la coppia principale", () => {
    const a = [{ percorso: "r", atteso: [{ quantita: 38, unita_misura: "pal" }, { quantita: 2280, unita_misura: "pz" }], confronto: "coppie" as const }];
    expect(valutaCampi({ r: { quantita: 2280, unita_misura: "pz", quantita_alternative: [{ quantita: 38, unita_misura: "pallet" }] } }, a)[0].corretto).toBe(true);
    expect(valutaCampi({ r: { quantita: 38, unita_misura: "pal", quantita_alternative: [{ quantita: 2280, unita_misura: "pz" }] } }, a)[0].corretto).toBe(true);
    expect(valutaCampi({ r: { quantita: 38, unita_misura: "pal" } }, a)[0].corretto).toBe(false);
    expect(valutaCampi({ r: { quantita: 38, unita_misura: "pal", quantita_alternative: [{ quantita: 2280, unita_misura: "kg" }] } }, a)[0].corretto).toBe(false);
  });
  it("rifiuta annotazioni duplicate, numeri non finiti e percorsi ereditati", () => {
    const a = { percorso: "q", atteso: 1, confronto: "numero" as const };
    expect(() => valutaCampi({}, [a, a])).toThrow("duplicata");
    expect(() => valutaCampi({}, [{ ...a, atteso: NaN }])).toThrow("non valida");
    expect(() => valutaCampi({}, [{ ...a, percorso: "__proto__.q" }])).toThrow("non valido");
    expect(valutaCampi(Object.create({ q: 1 }), [a])[0].corretto).toBe(false);
  });
  it("non considera timeout e costi mancanti come zero", () => {
    expect(riepilogoCosti([0.01, null, 0])).toEqual({ tentativi: 3, ricevute: 2, costiIgnoti: 1, costoNotoUsd: 0.01, mediaPerRicevutaUsd: 0.005, costoCompletoNoto: false });
    expect(riepilogoCosti([]).mediaPerRicevutaUsd).toBeNull();
    expect(riepilogoCosti([NaN, -1, Infinity]).costiIgnoti).toBe(3);
  });
  it("ferma nuovi invii a budget, numero chiamate o costo ignoto", () => {
    expect(puoInviare([], 4, 1, 0.25)).toBe(true);
    expect(puoInviare([0.8], 4, 1, 0.25)).toBe(false);
    expect(puoInviare([0.1], 1, 1, 0.25)).toBe(false);
    expect(puoInviare([null], 4, 1, 0.25)).toBe(false);
    expect(puoInviare([], 4, 1, 0)).toBe(false);
    expect(puoInviare([], 4, NaN, 0.25)).toBe(false);
  });
});
