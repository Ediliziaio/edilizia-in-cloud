import { describe, expect, it } from "vitest";
import { voceVuota } from "@/lib/computo/editorNativo";
import { fasiDaRighe, fasiPerIlDatabase, righeDaPreventivo, righeDaVociComputo, vociDaPreventivo } from "@/lib/orders/fasiDaComputo";

const voce = (capitolo: string, descrizione: string, unita: string, quantita: string, prezzo: string, extra = {}) =>
  ({ ...voceVuota(), capitolo, descrizione, unita, quantita, prezzo, ...extra });

describe("Computo → fasi della commessa (14/11/2026)", () => {
  it("un capitolo, una fase; una riga, una voce con quantità, unità e importo", () => {
    const righe = righeDaVociComputo([
      voce("Demolizioni", "Demolizione tramezze", "mq", "120", "20"),
      voce("Murature", "Tramezza in laterizio", "mq", "80", "40"),
      voce("Demolizioni", "Trasporto a discarica", "mc", "18", "50"),
    ]);
    const fasi = fasiDaRighe(righe, []);
    expect(fasi.map((f) => f.nome)).toEqual(["Demolizioni", "Murature"]);
    expect(fasi[0]).toMatchObject({ importo: 3300, presente: false });
    expect(fasi[0].voci).toEqual([
      { descrizione: "Demolizione tramezze", unita: "mq", quantita: 120, importo: 2400 },
      { descrizione: "Trasporto a discarica", unita: "mc", quantita: 18, importo: 900 },
    ]);
  });

  it("la detrazione riduce la sua fase: 500.000 e -100.000 fanno 400.000 (A03)", () => {
    const [fase] = fasiDaRighe(righeDaVociComputo([
      voce("Opere", "Lavori", "a corpo", "1", "500000"),
      voce("Opere", "A detrarre", "a corpo", "1", "100000", { detrazione: true }),
    ]), []);
    expect(fase.importo).toBe(400000);
    expect(fase.voci.map((v) => [v.quantita, v.importo])).toEqual([[1, 500000], [1, -100000]]);
  });

  it("l'origine: computo con l'id della riga, preventivo e file dal contenuto (A02)", () => {
    const v = { ...voce("A", "x", "mq", "1", "1"), id: "v1", origine: "computo.pdf" };
    expect(righeDaVociComputo([v], { tipo: "computo", id: "k1" })[0]).toMatchObject({ documento: "computo:k1", riga: "v1" });
    const q = righeDaVociComputo([v], { tipo: "preventivo", id: "q1" })[0];
    expect(q.documento).toBe("preventivo:q1");
    expect(q.riga).toBeUndefined();
    expect(righeDaVociComputo([v])[0]).toMatchObject({ documento: "file:computo.pdf" });
    expect(fasiDaRighe(righeDaVociComputo([v], { tipo: "computo", id: "k1" }), [])[0].voci[0]).toMatchObject({ documento: "computo:k1", riga: "v1" });
  });

  it("dal preventivo l'importo è quello della riga, con lo sconto; una riga negativa è una detrazione", () => {
    const voci = vociDaPreventivo([
      { name: "Posa", description: null, quantity: 3, unit_of_measure: "mq", unit_price: 100, line_total: 200, is_optional: false },
      { name: "Sconto", description: null, quantity: 1, unit_of_measure: "a corpo", unit_price: -50, line_total: -50, is_optional: false },
    ], "P");
    expect(righeDaVociComputo(voci).map((r) => r.importo)).toEqual([200, -50]);
    // Toccato il prezzo a mano, vale il conto nuovo.
    expect(righeDaVociComputo([{ ...voci[0], prezzo: "10" }])[0].importo).toBe(30);
  });

  it("le righe senza descrizione restano fuori; senza capitolo: «Lavorazioni»", () => {
    const righe = righeDaVociComputo([
      voce("", "Pulizia finale", "a corpo", "1", "300"),
      voce("Murature", "   ", "mq", "1", "1"),
    ]);
    expect(righe).toEqual([{ capitolo: "Lavorazioni", descrizione: "Pulizia finale", unita: "a corpo", quantita: 1, importo: 300 }]);
  });

  it("le fasi che la commessa ha già sono segnate anche scritte diverse; partono, e le salta il database", () => {
    const fasi = fasiDaRighe(righeDaVociComputo([voce("Demolizioni", "A", "mq", "1", "1"), voce("Murature", "B", "mq", "1", "1")]), ["  demolizioni "]);
    expect(fasi.map((f) => f.presente)).toEqual([true, false]);
    expect(fasiPerIlDatabase(fasi, new Set(["Demolizioni", "Murature"])).map((f) => f.nome)).toEqual(["Demolizioni", "Murature"]);
    expect(fasiPerIlDatabase(fasi, new Set(["Murature"])).map((f) => f.nome)).toEqual(["Murature"]);
  });

  it("dal preventivo: il capitolo se c'è, altrimenti il titolo; le righe opzionali restano fuori", () => {
    const righe = righeDaPreventivo([
      { name: "Massetto", description: null, quantity: 50, unit_of_measure: "mq", line_total: 1500, custom_field_values: { computo: { capitolo: "Sottofondi" } } },
      { name: "Posa pavimento", description: null, quantity: 50, unit_of_measure: "mq", line_total: 1750 },
      { name: "Battiscopa", description: null, quantity: 30, unit_of_measure: "ml", line_total: 300, is_optional: true },
    ], "Bagno Rossi");
    expect(fasiDaRighe(righe, []).map((f) => [f.nome, f.voci.length, f.importo])).toEqual([["Sottofondi", 1, 1500], ["Bagno Rossi", 1, 1750]]);
  });
});
