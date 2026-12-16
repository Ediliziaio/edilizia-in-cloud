import { expect, it } from "vitest";
import { resolvePlan } from "../../../supabase/functions/sync-stripe-mrr/plan";
const catalog = ["Pro", "Business"].map((name) => ({
  name,
  id: "id" + name,
  slug: name.toLowerCase(),
  stripe_price_monthly_id: "m" + name,
  stripe_price_yearly_id: "y" + name,
}));
function subscription(
  id: string,
  price: string,
  metadata: Record<string, string> = {},
) {
  return { id, metadata, items: { data: [{ price: { id: price } }] } };
}
it("ripartisce 224 € senza perdere centesimi", () => {
  const rows = [
    [subscription("a", "mPro"), 12700],
    [subscription("b", "inline", { plan_slug: "business" }), 9700],
  ] as const;
  const totals: Record<string, number> = {};
  for (const [sub, cents] of rows) {
    const name = resolvePlan(sub, catalog, []);
    totals[name] = (totals[name] ?? 0) + cents;
  }
  expect(totals).toEqual({ Pro: 12700, Business: 9700 });
  expect(Object.values(totals).reduce((a, b) => a + b)).toBe(22400);
});
it("preferisce il prezzo annuale aggiornato ai vecchi metadati", () => {
  expect(
    resolvePlan(
      subscription("a", "yBusiness", { plan_id: "idPro" }),
      catalog,
      [],
    ),
  ).toBe("Business");
});
it("abbina il solo abbonamento corrispondente", () => {
  const links = [{ stripe_subscription_id: "a", plan_id: "idBusiness" }];
  expect(resolvePlan(subscription("a", "inline"), catalog, links)).toBe(
    "Business",
  );
  expect(resolvePlan(subscription("b", "inline"), catalog, links)).toBe(
    "sconosciuto",
  );
});
it("riconosce ID e nome storico", () => {
  expect(
    resolvePlan(subscription("a", "inline", { plan_id: "idPro" }), catalog, []),
  ).toBe("Pro");
  expect(
    resolvePlan(
      subscription("a", "inline", { plan_name: "Storico" }),
      catalog,
      [],
    ),
  ).toBe("Storico");
});
it("non assegna prezzi ambigui", () => {
  expect(
    resolvePlan(
      subscription("a", "same"),
      catalog.map((p) => ({ ...p, stripe_price_monthly_id: "same" })),
      [],
    ),
  ).toBe("sconosciuto");
});
