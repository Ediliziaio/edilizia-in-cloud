import { expect, it, vi } from "vitest";
import { FREE_PLAN_ID, MONTH_TRIAL_ID } from "../../../shared/freemium";
import { planBlock } from "../../../supabase/functions/_shared/freePlan";
import { statoAttivazione } from "@/hooks/useBillingActivationGate";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
const free = {
  subscription_plan_id: FREE_PLAN_ID,
  status: "free",
  payment_method: "none",
};
it("Free senza carta, senza estendere l'esenzione ai contratti precedenti", () => {
  expect(statoAttivazione(free, "company_admin").isBlocked).toBe(false);
  expect(
    statoAttivazione({ ...free, subscription_plan_id: null }, "company_admin")
      .isBlocked,
  ).toBe(true);
  expect(
    statoAttivazione({ ...free, status: "expired" }, "company_admin").isBlocked,
  ).toBe(true);
});
function mockDb(data: unknown) {
  const builder = {
    select: () => builder,
    eq: (field: string, id: string) => {
      expect([field, id]).toEqual(["id", "azienda"]);
      return builder;
    },
    single: async () => ({ data, error: null as unknown }),
  };
  return { from: () => builder } as unknown as Parameters<typeof planBlock>[0];
}
for (const key of ["bank_psd2", "sdi_live"] as const) {
  it(
    key + " verifica l'azienda anche con carta e rilegge il piano dopo upgrade",
    async () => {
      expect(
        await planBlock(
          mockDb({ ...free, payment_method: "stripe" }),
          "azienda",
          key,
        ),
      ).toMatchObject({ feature: key });
      expect(
        await planBlock(
          mockDb({ ...free, subscription_plan_id: "pro" }),
          "azienda",
          key,
        ),
      ).toBeNull();
      await expect(planBlock(mockDb(null), "azienda", key)).rejects.toThrow();
    },
  );
}

import {
  checkPaymentMethod,
  gateAiPayment,
} from "../../../supabase/functions/_shared/requirePaymentMethod";
it("l'omaggio abilita solo operazioni AI contabilizzate finché rimane saldo", async () => {
  let credit = 10;
  const db = {
    from(table: string) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: table === "companies" ? free : {
            free_balance_eur: credit,
            balance_eur: 0,
            calls_blocked: false,
          },
        }),
      };
      return chain;
    },
  };
  expect(await gateAiPayment(db, "azienda", {}, "silvio")).toBeNull();
  expect((await checkPaymentMethod(db, "azienda")).allowed).toBe(false);
  expect((await gateAiPayment(db, "azienda", {}))?.status).toBe(402);
  credit = 0;
  expect((await gateAiPayment(db, "azienda", {}, "detta"))?.status).toBe(402);
});

import { verifiedFreeUpgrade } from "../../../shared/freemium";
it("l'upgrade richiede pagamento e corrispondenza di prezzo, cliente, abbonamento", () => {
  const session = {
    mode: "subscription",
    payment_status: "paid",
    amount_total: 100,
    subscription: "sub",
    customer: "cus",
  };
  const sub = {
    id: "sub",
    customer: "cus",
    status: "active",
    items: { data: [{ quantity: 1, price: { id: "price" } }] },
  };
  expect(verifiedFreeUpgrade(session, sub, "price")).toBe(true);
  for (
    const change of [{ customer: "other" }, { subscription: "other" }, {
      payment_status: "unpaid",
    }, { amount_total: 0 }]
  ) {
    expect(verifiedFreeUpgrade({ ...session, ...change }, sub, "price")).toBe(
      false,
    );
  }
  expect(verifiedFreeUpgrade(session, sub, "other")).toBe(false);
});

it("la prova mensile esclude banca e gestionali esterni ma permette lo SdI interno", async () => {
  const db = mockDb({ subscription_plan_id: MONTH_TRIAL_ID });
  expect(await planBlock(db, "azienda", "bank_psd2")).toMatchObject({ feature: "bank_psd2" });
  expect(await planBlock(db, "azienda", "billing_external")).toMatchObject({ feature: "billing_external" });
  expect(await planBlock(db, "azienda", "sdi_live")).toBeNull();
  expect(await planBlock(mockDb({ subscription_plan_id: "pro" }), "azienda", "billing_external")).toBeNull();
});
