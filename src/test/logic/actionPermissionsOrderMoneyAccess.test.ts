import { afterEach, expect, it } from "vitest";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
import { hasOrderMoneyRules, orderMoneyAuthorization, ORDER_MONEY_ACTIONS as A } from "@/lib/authorization/orderMoneyAccess";
import { protectedOrderMoneyUrl, setOrderMoneyProjection } from "@/lib/orders/protectedOrderMoneyRequests";
import current from "../fixtures/authorization-current-snapshots.json";
import december5 from "../fixtures/authorization-current-snapshots-20261205.json";
import type { AuthorizationResult } from "../../../shared/authorization/types";
const inherited = (_id: string, allowed: boolean): AuthorizationResult => ({ allowed, reason: "legacy" });
const url = "https://local.example.test/rest/v1/order_items?select=id,unit_price&order_id=eq.synthetic";
afterEach(() => setOrderMoneyProjection(false));
it.each([current, december5])("preserves every independent current money capability and every no-override request byte for byte", cohort => {
  for (const sample of cohort.cases) {
    const p = mapDbRowToPermissions(sample.permissions), allowed = sample.expected.canViewOrderAmounts;
    expect(orderMoneyAuthorization(p, inherited, p.canViewOrders)).toEqual({ prices: allowed, contract: allowed, totals: allowed, full: allowed, scoped: false });
    expect(hasOrderMoneyRules(p.actionPolicy)).toBe(false);
    setOrderMoneyProjection(!p.isLoading && !p.isAdmin && (!!p.actionPolicyInvalid || hasOrderMoneyRules(p.actionPolicy)));
    expect(protectedOrderMoneyUrl(url)).toBe(url);
    expect(protectedOrderMoneyUrl(url.replace("order_items?", "orders?"))).toBe(url.replace("order_items?", "orders?"));
  }
});
it.each(Object.values(A))("keeps only the separately granted %s capability and waits for verification", action => {
  const p = { ...mapDbRowToPermissions({}), actionPolicy: { version: 1 as const, actions: { [action]: { decision: "allow" as const, scope: "company" as const } } } };
  const decide = (id: string): AuthorizationResult => ({ allowed: id === action, reason: "legacy" });
  const result = orderMoneyAuthorization(p, decide, true);
  expect([result.prices, result.contract, result.totals]).toEqual(Object.values(A).map(id => id === action));
  expect(result.full).toBe(false);
  expect(orderMoneyAuthorization(p, decide, false).full).toBe(false);
  expect(Object.values(orderMoneyAuthorization(p, decide, true, true)).filter(Boolean)).toEqual([true]); // only routing/scoped remains active
});
it("projects only opt-in reads and keeps aliases, filters, source costs routing and write URLs intact", () => {
  setOrderMoneyProjection(true);
  const projected = new URL(protectedOrderMoneyUrl(url));expect(projected.pathname).toBe("/rest/v1/authorization_order_items");expect(projected.searchParams.get("order_id")).toBe("eq.synthetic");
  const embedded = new URL(protectedOrderMoneyUrl("https://local.example.test/rest/v1/orders?select=id,%20items:order_items!order_id(id,unit_price)"));
  expect(embedded.searchParams.get("select")).toBe("id, items:authorization_order_items!order_id(id,unit_price)");
  expect(new URL(protectedOrderMoneyUrl(url.replace("order_items?", "order_items_senza_prezzi?"))).pathname).toBe("/rest/v1/authorization_order_items");
  for (const method of ["POST", "PATCH", "DELETE"]) expect(protectedOrderMoneyUrl(url, method)).toBe(url);
  const rpc = url.replace("/order_items?", "/rpc/order_items?");expect(protectedOrderMoneyUrl(rpc)).toBe(rpc);
  setOrderMoneyProjection(false);expect(protectedOrderMoneyUrl(url)).toBe(url);
});
