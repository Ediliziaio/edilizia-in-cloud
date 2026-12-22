import { expect, it, vi } from "vitest";
import {
  quotaAllocata,
  costiPerDestinazione,
} from "@/lib/orders/quoteCostoCommessa";
import { direttiPerVoce, type CostoRiga } from "@/hooks/useCostiDirettiPerTipo";
it.each([0.01, 100.01, -0.01, -100.01, 0])(
  "conserva %s anche invertendo l'ordine",
  (amount) => {
    for (const p of [
      [50, 50],
      [33.33, 33.33, 33.34],
      [33.34, 33.33, 33.33],
    ]) {
      const allocations = p.map((pct, i) => ({ pct, order_id: String(i) }));
      const leggi = () =>
        p.map((_, i) => quotaAllocata({ amount, allocations }, String(i)));
      const prima = leggi();
      allocations.reverse();
      expect(leggi()).toEqual(prima);
      expect(prima.reduce((s, n) => s + Math.round(n * 100), 0)).toEqual(
        Math.round(amount * 100),
      );
    }
  },
);
it("preserva gli importi esatti prima delle percentuali arrotondate", () => {
  const allocations = [
    { order_id: "A", importo: 10000.01, pct: 33.3334 },
    { order_id: "B", importo: 19999.99, pct: 66.6666 },
  ];
  expect(quotaAllocata({ amount: 30000, allocations }, "A")).toBe(10000.01);
  expect(quotaAllocata({ amount: 30000, allocations }, "B")).toBe(19999.99);
});
it("legge le parti pertinenti, evita classificazioni inventate se la fonte manca", async () => {
  const costo: CostoRiga = {
    id: "F",
    category: "generale",
    amount: 1000,
    order_id: null,
    purchase_order_id: null,
    order_external_team_id: null,
    suppliers: null,
    allocations: [
      { order_id: "A", pct: 70, importo: 700, righe: [1] },
      { order_id: "B", pct: 30, importo: 300, righe: [2] },
    ],
    ripartizione_categorie: [
      { categoria: "infissi", importo: 700 },
      { categoria: "trasporto", importo: 300 },
    ],
  };
  const db = {
    rpc: vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          { costo_id: "F", parti: [{ categoria: "trasporto", importo: 300 }] },
        ],
      })
      .mockResolvedValueOnce({ data: [] }),
  };
  const mappa = new Map([
    ["infissi", "materiali"],
    ["trasporto", "cantiere"],
  ] as const);
  expect(
    direttiPerVoce(await costiPerDestinazione(db, [costo], "B"), "B", mappa),
  ).toEqual({ cantiere: 300 });
  expect(
    direttiPerVoce(await costiPerDestinazione(db, [costo], "B"), "B", mappa),
  ).toEqual({ da_classificare: 300 });
});
