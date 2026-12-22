import { describe, expect, it } from "vitest";
import { giornateDaRigheSciolte, type RigaSciolta } from "./rendicontiAzienda";

// Le righe confermate scritte direttamente sulla commessa entrano nel rendiconto di periodo come quelle
// dei rendiconti del giorno: «Da fatturare» le deve contare (19/12/2026, Demo 2: 1.908 € mostrati, 24.981 composti).
describe("giornateDaRigheSciolte", () => {
  it("un giorno di una commessa fa una giornata confermata, da mettere nel rendiconto", () => {
    const g = giornateDaRigheSciolte([
      { order_id: "a", data: "2026-10-06", importo: 1000, prezzo_unitario: 50, categoria: "manodopera" },
      { order_id: "a", data: "2026-10-06", importo: 200.1, prezzo_unitario: 10, categoria: "mezzo" },
      { order_id: "a", data: "2026-10-07", importo: 0, prezzo_unitario: null, categoria: null },
      { order_id: "b", data: "2026-10-06", importo: 300, prezzo_unitario: 30, categoria: "trasporto" },
    ]);
    expect(g).toHaveLength(3);
    const primo = g.find((x) => x.order_id === "a" && x.data === "2026-10-06")!;
    expect(primo).toMatchObject({ stato: "confermato", sal_id: null, righe: 2, totale: 1200.1, senza_prezzo: 0, n_manodopera: 1, n_mezzi: 1 });
    expect(g.find((x) => x.data === "2026-10-07")).toMatchObject({ righe: 1, senza_prezzo: 1, n_voci: 1, totale: 0 });
    expect(new Set(g.map((x) => x.id)).size).toBe(3);
  });
});

it("distingue due prezzi da completare da uno zero manuale nello stesso gruppo", () => {
  const righe = [false, false, true].map((prezzo_a_mano): RigaSciolta => ({
    order_id: "A", data: "2026-12-01", importo: 0, prezzo_unitario: 0, prezzo_a_mano, categoria: null,
  }));
  expect(giornateDaRigheSciolte(righe)[0].senza_prezzo).toBe(2);
});
