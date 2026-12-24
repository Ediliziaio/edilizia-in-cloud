import { describe, expect, it } from "vitest";
import { destinazioneOda } from "@/lib/orders/dettagliDocumentoOda";
import {
  destinazioneBollaNuova,
  destinazioneRiga,
  MESSAGGIO_SENZA_MAGAZZINI,
  messaggioErroreConsegna,
  senzaMagazzini,
} from "@/lib/ddt/senzaMagazzini";

describe("bolle senza magazzini (11/11/2026)", () => {
  it("«senza magazzini» solo a elenco caricato, vuoto e senza errori", () => {
    expect(senzaMagazzini({ magazzini: [], caricamento: false })).toBe(true);
    expect(senzaMagazzini({ magazzini: [], caricamento: true })).toBe(false);
    expect(senzaMagazzini({ magazzini: [], caricamento: false, errore: new Error("x") })).toBe(false);
    expect(senzaMagazzini({ magazzini: [{ id: "m" }], caricamento: false })).toBe(false);
  });

  it("le righe partono per il cantiere quando non ci sono magazzini, ma la scelta della riga vale sempre", () => {
    expect(destinazioneRiga({ destinazioneBolla: "magazzino", nessunMagazzino: true })).toBe("cantiere");
    expect(destinazioneRiga({ destinazioneBolla: "magazzino", nessunMagazzino: false })).toBe("magazzino");
    expect(
      destinazioneRiga({ sceltaRiga: "magazzino", destinazioneBolla: "cantiere", nessunMagazzino: true }),
    ).toBe("magazzino");
  });

  it("bolla nuova: col cantiere solo se la commessa è nota; senza magazzini è la partenza", () => {
    const base = { scelta: "magazzino" as const, sceltaToccata: false };
    expect(destinazioneBollaNuova({ ...base, commessaNota: true, nessunMagazzino: true })).toBe("cantiere");
    expect(destinazioneBollaNuova({ ...base, commessaNota: false, nessunMagazzino: true })).toBe("magazzino");
    expect(destinazioneBollaNuova({ ...base, commessaNota: true, nessunMagazzino: false })).toBe("magazzino");
    expect(
      destinazioneBollaNuova({ ...base, sceltaToccata: true, commessaNota: true, nessunMagazzino: true }),
    ).toBe("magazzino");
    expect(
      destinazioneBollaNuova({ scelta: "cantiere", sceltaToccata: true, commessaNota: false, nessunMagazzino: false }),
    ).toBe("magazzino");
  });

  it("finché non si sceglie vale la destinazione dell'ordine; ritiro e altro non dicono dove entra la merce", () => {
    const base = { scelta: "magazzino" as const, sceltaToccata: false, commessaNota: true, nessunMagazzino: false };
    expect(destinazioneBollaNuova({ ...base, dallOrdine: "cantiere" })).toBe("cantiere");
    expect(destinazioneBollaNuova({ ...base, scelta: "cantiere", dallOrdine: "magazzino" })).toBe("magazzino");
    expect(destinazioneBollaNuova({ ...base, dallOrdine: "cantiere", sceltaToccata: true })).toBe("magazzino");
    expect(destinazioneBollaNuova({ ...base, dallOrdine: "cantiere", commessaNota: false })).toBe("magazzino");
    expect(destinazioneBollaNuova({ ...base, dallOrdine: "magazzino", nessunMagazzino: true })).toBe("cantiere");
    for (const dallOrdine of ["ritiro", "altro", null]) expect(destinazioneBollaNuova({ ...base, dallOrdine })).toBe("magazzino");
  });

  it("la destinazione dell'ordine è quella scritta sul documento, poi quella dei collegamenti", () => {
    expect(destinazioneOda({ document_details: { destinazioneTipo: "cantiere" }, delivery_warehouse_id: "w", order_id: "c" })).toBe("cantiere");
    expect(destinazioneOda({ document_details: { destinazioneTipo: "sulla luna" }, delivery_warehouse_id: "w", order_id: "c" })).toBe("magazzino");
    expect(destinazioneOda({ order_id: "c" })).toBe("cantiere");
    expect(destinazioneOda({ delivery_address: "Via Roma 1" })).toBe("altro");
    expect(destinazioneOda({})).toBe("magazzino");
  });

  it("l'errore del database diventa un'indicazione solo per chi non ha magazzini", () => {
    const db = "Magazzino non disponibile o permesso mancante";
    expect(messaggioErroreConsegna(db, true)).toBe(MESSAGGIO_SENZA_MAGAZZINI);
    expect(messaggioErroreConsegna(db, false)).toBe(db);
    expect(messaggioErroreConsegna("Altro errore", true)).toBe("Altro errore");
  });
});
