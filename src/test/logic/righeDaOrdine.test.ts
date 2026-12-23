import { describe, expect, it } from "vitest";
import { confrontoConOrdine, mantieniLegameOrdine, righeDaOrdine, righeOrdineDellaBolla } from "@/lib/ddt/righeDaOrdine";
import { aggiungiRiga, correggiRiga, rigaBollaVuota, togliRiga } from "@/lib/ddt/righeBolla";
import type { RigaOrdine } from "@/lib/ddt/abbinaRigheOrdine";

/** 23/12/2026 — La bolla aperta da un ordine partiva vuota: si riscriveva a mano ciò che l'ordine sa già. */
const riga = (id: string, extra: Partial<RigaOrdine> = {}): RigaOrdine => ({
  id, description: `Articolo ${id}`, sku: null, unit_of_measure: "mq", quantity: 10, quantity_received: 0, purchase_order_id: "oda", ...extra,
});
const gres = riga("gres", { description: "Gres porcellanato 60×60", quantity: 62.5, quantity_received: 40 });
const colla = riga("colla", { description: "Colla per piastrelle", unit_of_measure: "sacchi", quantity: 12, sku: "COL-25" });

describe("righe con cui parte la bolla", () => {
  it("propone ciò che manca ancora, già legato alla sua riga d'ordine e senza prezzo", () => {
    const righe = righeDaOrdine([gres, colla], "oda");
    expect(righe).toHaveLength(2);
    expect(righe[0]).toMatchObject({
      posizione: 1, descrizione: "Gres porcellanato 60×60", quantita: 22.5, unita_misura: "mq",
      purchase_order_item_id: "gres", abbinamento: "auto", origine: "manuale", prezzo_unitario: null, importo: null,
    });
    expect(righe[1]).toMatchObject({ posizione: 2, codice_articolo: "COL-25", quantita: 12, unita_misura: "sacchi" });
  });
  it("salta ciò che è già arrivato, il su misura e le righe di altri ordini", () => {
    expect(righeDaOrdine([
      riga("arrivata", { quantity_received: 10 }), riga("finestra", { su_misura: true }), riga("altrove", { purchase_order_id: "altro" }), gres,
    ], "oda").map((r) => r.purchase_order_item_id)).toEqual(["gres"]);
  });
  it("non lascia cifre spurie sui decimali", () => {
    expect(righeDaOrdine([riga("a", { quantity: 0.3, quantity_received: 0.1 })], "oda")[0].quantita).toBe(0.2);
  });
});

describe("correggere la riga proposta", () => {
  const pronte = righeDaOrdine([gres, colla], "oda");
  it("la quantità cambia, la riga resta quella dell'ordine", () => {
    const dopo = mantieniLegameOrdine(pronte, correggiRiga(pronte, 0, { quantita: 20 }));
    expect(dopo[0]).toMatchObject({ quantita: 20, purchase_order_item_id: "gres", abbinamento: "auto" });
    expect(dopo[1]).toBe(pronte[1]);
  });
  it.each([{ descrizione: "Gres effetto legno" }, { unita_misura: "scatole" }, { codice_articolo: "X9" }])(
    "se cambia l'articolo (%o) il legame cade e si riabbina", (patch) => {
      expect(mantieniLegameOrdine(pronte, correggiRiga(pronte, 0, patch))[0]).toMatchObject({ purchase_order_item_id: null, abbinamento: null });
    });
  it("aggiungere o togliere una riga non sposta i legami delle altre", () => {
    expect(mantieniLegameOrdine(pronte, aggiungiRiga(pronte)).map((r) => r.purchase_order_item_id ?? null)).toEqual(["gres", "colla", null]);
    expect(mantieniLegameOrdine(pronte, togliRiga(pronte, 0)).map((r) => r.purchase_order_item_id)).toEqual(["colla"]);
  });
});

describe("quale riga d'ordine consegna ogni riga della bolla", () => {
  const letta = (descrizione: string, quantita: number, unita = "mq") => ({ ...rigaBollaVuota(1), descrizione, quantita, unita_misura: unita });
  it("tiene il legame già scritto e riconosce una riga letta con lo stesso nome", () => {
    const righe = [...righeDaOrdine([gres], "oda"), letta("Colla per piastrelle", 12, "sacchi")];
    expect(righeOrdineDellaBolla(righe, [gres, colla], "oda").map((r) => r?.id ?? null)).toEqual(["gres", "colla"]);
  });
  it("tra due articoli uguali non sceglie a caso", () => {
    const doppi = [riga("a", { description: "Mattone pieno" }), riga("b", { description: "Mattone pieno" })];
    expect(righeOrdineDellaBolla([letta("Mattone pieno", 10)], doppi, "oda")).toEqual([null]);
  });
  it("l'abbinamento di un ordine citato sulla bolla vale più della somiglianza", () => {
    const altro = riga("altro", { purchase_order_id: "citato", description: "Colla per piastrelle", unit_of_measure: "sacchi" });
    expect(righeOrdineDellaBolla([letta("Colla per piastrelle", 12, "sacchi")], [colla, altro], "oda", [altro])[0]?.id).toBe("altro");
  });
});

describe("confronto con l'ordine", () => {
  it("dice ordinato, già arrivato, in questa bolla e quanto resta", () => {
    const righe = righeDaOrdine([gres], "oda").map((r) => ({ ...r, quantita: 20 }));
    expect(confrontoConOrdine(righe, [gres], [gres, riga("arrivata", { quantity_received: 10 })], "oda")).toEqual([
      { id: "gres", articolo: "Gres porcellanato 60×60", unita: "mq", ordinato: 62.5, ricevuto: 40, inBolla: 20, residuo: 2.5, inPiu: 0 },
    ]);
  });
  it("dice quanto la bolla porta oltre l'ordine, sommando le righe dello stesso articolo", () => {
    const righe = [{ ...rigaBollaVuota(1), quantita: 20 }, { ...rigaBollaVuota(2), quantita: 5.1 }];
    expect(confrontoConOrdine(righe, [gres, gres], [gres], "oda")[0]).toMatchObject({ inBolla: 25.1, residuo: 0, inPiu: 2.6 });
  });
});
