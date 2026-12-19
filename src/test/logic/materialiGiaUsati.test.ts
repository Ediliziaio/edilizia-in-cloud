/**
 * Il conto che mancava: quanto si è già usato di ogni materiale, sommando i rapportini.
 *
 * Quello che il titolare non vedeva: «30 pannelli» su un rapportino non dice se sei a metà del
 * previsto o se hai già sforato. Qui si controlla che il totale si faccia per identità (non per
 * nome), che non addizioni unità diverse, e che il residuo tenga conto anche di quello che si sta
 * scrivendo adesso.
 */
import { describe, expect, it } from "vitest";
import { chiaveArticolo, chiaveMaterialeUsato, restaDelMateriale, sommaMaterialiUsati } from "@/lib/campo/materialiGiaUsati";

const riga = (p: Record<string, unknown>) => ({ nome: "Pannello", quantita: 10, unita: "pz", ...p });

describe("quanto si è già usato", () => {
  it("somma lo stesso materiale su più giornate", () => {
    const t = sommaMaterialiUsati([
      [riga({ order_item_id: "v1", quantita: 30 })],
      [riga({ order_item_id: "v1", quantita: 90 })],
    ]);
    expect(t.get("voce:v1")).toMatchObject({ quantita: 120, unita: "pz", giornate: 2 });
  });

  it("due righe nella stessa giornata fanno una giornata sola", () => {
    const t = sommaMaterialiUsati([[riga({ order_item_id: "v1", quantita: 30 }), riga({ order_item_id: "v1", quantita: 20 })]]);
    expect(t.get("voce:v1")).toMatchObject({ quantita: 50, giornate: 1 });
  });

  it("l'identità vince sul nome: due voci diverse che si chiamano uguale restano separate", () => {
    const t = sommaMaterialiUsati([[riga({ order_item_id: "v1" }), riga({ order_item_id: "v2" })]]);
    expect(t.get("voce:v1")?.quantita).toBe(10);
    expect(t.get("voce:v2")?.quantita).toBe(10);
  });

  it("il materiale libero, che identità non ne ha, si somma per nome", () => {
    const t = sommaMaterialiUsati([[riga({ nome: "Collante" })], [riga({ nome: "collante " })]]);
    expect(t.get("nome:collante")?.quantita).toBe(20);
  });

  it("unità diverse non si addizionano: il totale sparisce e lo dice", () => {
    const t = sommaMaterialiUsati([
      [riga({ order_item_id: "v1", quantita: 5, unita: "sacchi" })],
      [riga({ order_item_id: "v1", quantita: 25, unita: "kg" })],
    ]);
    expect(t.get("voce:v1")).toMatchObject({ quantita: null, unitaDiscordi: true, giornate: 2 });
  });

  it("quantità mancanti, zero o non numeriche non entrano nel conto", () => {
    const t = sommaMaterialiUsati([[
      riga({ order_item_id: "v1", quantita: 0 }),
      riga({ order_item_id: "v2", quantita: null }),
      riga({ order_item_id: "v3", quantita: "abc" }),
    ]]);
    expect(t.size).toBe(0);
  });

  it("l'articolo della commessa e la riga dichiarata si incontrano sulla stessa chiave", () => {
    expect(chiaveArticolo({ id: "v1" })).toBe(chiaveMaterialeUsato({ order_item_id: "v1" }));
    expect(chiaveArticolo({ stock_item_id: "s9" })).toBe(chiaveMaterialeUsato({ stock_item_id: "s9" }));
  });

  describe("quanto resta", () => {
    const gia = { quantita: 120, unita: "pz", giornate: 4, unitaDiscordi: false };
    it("previsto 300, già usati 120, oggi 30: ne restano 150", () => {
      expect(restaDelMateriale(300, gia, 30)).toBe(150);
    });
    it("sforato: il segno resta negativo, perché va detto", () => {
      expect(restaDelMateriale(300, gia, 500)).toBe(-320);
    });
    it("esattamente finito è zero, non negativo", () => {
      expect(restaDelMateriale(300, gia, 180)).toBe(0);
    });
    it("senza previsto non si dice niente", () => {
      expect(restaDelMateriale(null, gia, 30)).toBeNull();
      expect(restaDelMateriale(0, gia, 30)).toBeNull();
    });
    it("con le unità discordi il residuo non si inventa", () => {
      expect(restaDelMateriale(300, { quantita: null, unita: null, giornate: 2, unitaDiscordi: true }, 30)).toBeNull();
    });
  });
});
