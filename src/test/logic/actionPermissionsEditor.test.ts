import { describe, expect, it } from "vitest";
import {
  ACTION_GROUPS,
  actionGroup,
} from "../../../shared/authorization/groups";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
import { parseActionPolicy } from "../../../shared/authorization/policy";
import {
  diffActionPolicies,
  editActions,
  orderConsultationIssues,
  ledgerConsultationIssues,
  billingConsultationIssues,
  variationEditIssues,
  fieldDependencyIssues,
  marketingEmailConsultationIssues,
  reportDecisionDependencyIssues,
} from "../../../shared/authorization/editor";
import type { ActionBinding } from "../../../shared/authorization/types";
const binding: ActionBinding = {
  ready: true,
  read_only_blocked: true,
  scopes: ["legacy", "company"],
};
const read = "can_view_orders.1",
  edit = "can_view_orders.3",
  remove = "can_delete_orders.1";
const bindings = { [read]: binding, [edit]: binding, [remove]: binding };
describe("authorization editor batching and comparison", () => {
  it("groups all actions including email and keeps deletion and prices inside commesse", () => {
    for (const action of AUTHORIZATION_ACTIONS)
      expect(
        ACTION_GROUPS.some((group) => group[0] === actionGroup(action)),
      ).toBe(true);
    for (const resource of [
      "Ordini e Commesse",
      "Elimina Ordini",
      "Importi di vendita",
    ])
      expect(actionGroup({ resource })).toBe("commesse");
    for (const resource of [
      "Email Marketing",
      "Posta operativa",
      "Caselle e mittenti",
    ])
      expect(actionGroup({ resource })).toBe("email");
  });
  it("reports no changes when opening any legacy account", () => {
    expect(
      diffActionPolicies(parseActionPolicy(null), parseActionPolicy(null)),
    ).toEqual({});
  });
  it("applies a batch without enabling unrelated destructive actions or clearing explicit denials", () => {
    const before = parseActionPolicy({
      version: 1,
      actions: { [remove]: { decision: "deny", scope: "legacy" } },
    });
    const after = editActions(
      before,
      [read, edit],
      "allow",
      bindings,
      "company",
    );
    expect(after.actions[remove]).toEqual(before.actions[remove]);
    expect(Object.keys(diffActionPolicies(before, after)).sort()).toEqual(
      [read, edit].sort(),
    );
  });
  it("rejects a mixed batch atomically instead of silently skipping unsupported activities", () => {
    const before = parseActionPolicy(null);
    expect(() =>
      editActions(before, [read, "unknown"], "allow", bindings),
    ).toThrow();
    expect(before.actions).toEqual({});
  });
  it("keeps scopes per activity and rejects a common unsupported scope", () => {
    const limited: Record<string, ActionBinding> = {
      ...bindings,
      [edit]: { ...binding, scopes: ["assigned"] },
    };
    expect(() =>
      editActions(
        parseActionPolicy(null),
        [read, edit],
        "allow",
        limited,
        "company",
      ),
    ).toThrow();
  });
  it("restores inheritance without copying or negating the old effective rights", () => {
    const before = parseActionPolicy({
      version: 1,
      actions: { [read]: { decision: "allow", scope: "company" } },
    });
    const after = editActions(before, [read], "inherit", bindings);
    expect(diffActionPolicies(before, after)).toEqual({
      [read]: { decision: "inherit", scope: "legacy" },
    });
    expect(after.actions).toEqual({});
  });
});

describe("order consultation prerequisites", () => {
  const empty = () => parseActionPolicy(null);
  const rules = (
    actions: Record<string, { decision: string; scope: string }>,
  ) => parseActionPolicy({ version: 1, actions });
  const allow = { decision: "allow", scope: "company" };
  const deny = { decision: "deny", scope: "company" };
  it("leaves every unchanged configuration intact, including older explicit grants", () => {
    const old = rules({ [edit]: allow });
    expect(orderConsultationIssues(old, old, false)).toEqual([]);
    expect(orderConsultationIssues(empty(), empty(), false)).toEqual([]);
  });
  it("blocks a new edit/trash grant without consultation and keeps creation independent", () => {
    expect(
      orderConsultationIssues(
        empty(),
        rules({ [edit]: allow, [remove]: allow, "can_view_orders.2": allow }),
        false,
      ),
    ).toEqual([edit, remove]);
    expect(
      orderConsultationIssues(
        empty(),
        rules({ "can_view_orders.2": allow }),
        false,
      ),
    ).toEqual([]);
  });
  it("requires consultation for each deliberately granted money class", () => {
    const ids = [1, 2, 3].map((n) => `can_view_order_amounts.${n}`);
    const candidate = rules(Object.fromEntries(ids.map((id) => [id, allow])));
    expect(orderConsultationIssues(empty(), candidate, false)).toEqual(ids);
    expect(orderConsultationIssues(empty(), candidate, true)).toEqual([]);
  });
  it("accepts inherited consultation or an explicit consultation grant without rewriting legacy flags", () => {
    const candidate = rules({ [edit]: allow });
    expect(orderConsultationIssues(empty(), candidate, true)).toEqual([]);
    expect(
      orderConsultationIssues(
        empty(),
        rules({ [edit]: allow, [read]: allow }),
        false,
      ),
    ).toEqual([]);
  });
  it("reports a read denial that would strand an existing positive command", () => {
    const old = rules({ [edit]: allow });
    expect(
      orderConsultationIssues(
        old,
        rules({ [edit]: allow, [read]: deny }),
        true,
      ),
    ).toEqual([edit]);
    expect(orderConsultationIssues(old, old, false, true)).toEqual([edit]);
    expect(
      orderConsultationIssues(old, rules({ [edit]: deny, [read]: deny }), true),
    ).toEqual([]);
  });
});

it("keeps native assigned execution valid and rejects only deliberately incompatible field grants", () => {
  const empty = parseActionPolicy(null);
  const policy = (actions: Record<string, "allow" | "deny">) =>
    parseActionPolicy({
      version: 1,
      actions: Object.fromEntries(
        Object.entries(actions).map(([id, decision]) => [
          id,
          { decision, scope: "assigned" },
        ]),
      ),
    });
  expect(
    fieldDependencyIssues(empty, policy({ "trasversale.5.7": "allow" })),
  ).toEqual([]);
  const old = policy({ "trasversale.5.2": "deny", "trasversale.5.6": "allow" });
  expect(fieldDependencyIssues(old, old)).toEqual([]);
  expect(fieldDependencyIssues(empty, old)).toEqual([
    { actionId: "trasversale.5.6", requiredId: "trasversale.5.2" },
  ]);
  const closed = policy({
    "trasversale.5.4": "deny",
    "trasversale.5.7": "allow",
  });
  expect(fieldDependencyIssues(empty, closed)).toEqual([
    { actionId: "trasversale.5.7", requiredId: "trasversale.5.4" },
  ]);
  expect(
    fieldDependencyIssues(
      empty,
      policy({ "trasversale.5.2": "deny", "trasversale.5.1": "allow" }),
    ),
  ).toEqual([]);
});
it("keeps campaign results independent and rejects only a newly incompatible campaign reader denial", () => {
  const empty = parseActionPolicy(null);
  const candidate = parseActionPolicy({
    version: 1,
    actions: {
      "can_view_marketing_email.1": { decision: "deny", scope: "company" },
      "can_view_marketing_email.2": { decision: "allow", scope: "company" },
      "can_view_marketing_email.4": { decision: "allow", scope: "company" },
    },
  });
  expect(marketingEmailConsultationIssues(empty, candidate)).toEqual([
    "can_view_marketing_email.2",
  ]);
  expect(marketingEmailConsultationIssues(candidate, candidate)).toEqual([]);
  expect(
    marketingEmailConsultationIssues(
      empty,
      parseActionPolicy({
        version: 1,
        actions: {
          "can_view_marketing_email.2": { decision: "allow", scope: "company" },
        },
      }),
    ),
  ).toEqual([]);
});

it("keeps own reporting and office correction separate from approval of other people's reports", () => {
  const before = parseActionPolicy(null);
  const policy = (actions: Record<string, "allow" | "deny">) =>
    parseActionPolicy({
      version: 1,
      actions: Object.fromEntries(
        Object.entries(actions).map(([id, decision]) => [
          id,
          { decision, scope: "company" },
        ]),
      ),
    });
  const after = policy({
    "can_view_giornale_lavori.5": "deny",
    "can_view_giornale_lavori.6": "allow",
    "can_view_giornale_lavori.7": "allow",
    "can_view_giornale_lavori.8": "allow",
    "can_view_giornale_lavori.9": "allow",
  });
  expect(reportDecisionDependencyIssues(before, after)).toEqual([
    "can_view_giornale_lavori.6",
    "can_view_giornale_lavori.7",
  ]);
  expect(reportDecisionDependencyIssues(after, after)).toEqual([]);
  expect(
    reportDecisionDependencyIssues(
      before,
      policy({
        "can_view_giornale_lavori.1": "deny",
        "can_view_giornale_lavori.5": "deny",
        "can_view_giornale_lavori.2": "allow",
        "can_view_giornale_lavori.3": "allow",
        "can_view_giornale_lavori.4": "allow",
        "can_view_giornale_lavori.8": "allow",
        "can_view_giornale_lavori.9": "allow",
      }),
    ),
  ).toEqual([]);
  expect(
    reportDecisionDependencyIssues(
      before,
      policy({
        "can_view_giornale_lavori.6": "allow",
      }),
    ),
  ).toEqual([]);
});

it("keeps ledger inheritance intact and requires consultation for deliberate new manual grants", () => {
  const before = parseActionPolicy(null);
  const after = parseActionPolicy({
    version: 1,
    actions: {
      "can_view_prima_nota.2": { decision: "allow", scope: "company" },
      "can_view_prima_nota.4": { decision: "allow", scope: "company" },
    },
  });
  expect(ledgerConsultationIssues(before, before, false)).toEqual([]);
  expect(ledgerConsultationIssues(before, after, false)).toEqual([
    "can_view_prima_nota.2",
    "can_view_prima_nota.4",
  ]);
  expect(ledgerConsultationIssues(before, after, true)).toEqual([]);
  expect(ledgerConsultationIssues(after, after, false)).toEqual([]);
  expect(ledgerConsultationIssues(after, after, false, true)).toEqual([
    "can_view_prima_nota.2",
    "can_view_prima_nota.4",
  ]);
});
it("keeps status and variation prerequisites explicit without replacing native editing with a header grant", () => {
  const before = parseActionPolicy(null);
  const after = parseActionPolicy({
    version: 1,
    actions: {
      "can_view_order_payment_status.1": {
        decision: "allow",
        scope: "company",
      },
      "can_approve_variations.2": { decision: "allow", scope: "company" },
      "can_view_orders.3": { decision: "allow", scope: "company" },
    },
  });
  expect(orderConsultationIssues(before, after, false)).toEqual([
    "can_view_orders.3",
    "can_view_order_payment_status.1",
    "can_approve_variations.2",
  ]);
  expect(variationEditIssues(before, after, false)).toEqual([
    "can_approve_variations.2",
  ]);
  expect(variationEditIssues(before, after, true)).toEqual([]);
  expect(variationEditIssues(after, after, false)).toEqual([]);
});
it("keeps billing sources and export independent while validating deliberate new document commands", () => {
  const before = parseActionPolicy(null);
  const rules = (ids: string[]) =>
    parseActionPolicy({
      version: 1,
      actions: Object.fromEntries(
        ids.map((id) => [id, { decision: "allow", scope: "company" }]),
      ),
    });
  const editAndExport = rules(["can_view_billing.3", "can_view_billing.9"]);
  expect(billingConsultationIssues(before, editAndExport, false)).toEqual([
    "can_view_billing.3",
  ]);
  expect(billingConsultationIssues(before, editAndExport, true)).toEqual([]);
  expect(billingConsultationIssues(before, editAndExport, undefined)).toEqual(
    [],
  );
  expect(
    billingConsultationIssues(
      before,
      rules(["can_view_billing.1", "can_view_billing.3"]),
      false,
    ),
  ).toEqual([]);
  expect(
    billingConsultationIssues(before, rules(["can_view_billing.9"]), false),
  ).toEqual([]);
  expect(
    billingConsultationIssues(editAndExport, editAndExport, false),
  ).toEqual([]);
  expect(
    billingConsultationIssues(editAndExport, editAndExport, false, true),
  ).toEqual(["can_view_billing.3"]);
});
