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
