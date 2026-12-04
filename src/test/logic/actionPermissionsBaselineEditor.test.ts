import { describe, expect, it } from "vitest";
import {
  baselinePermissions,
  patchBaseline,
  previewBaseline,
  baselineModelChanges,
} from "@/lib/authorization/baselineEditor";
import { applyOfficeProfile } from "@/lib/users/officeProfiles";
import snapshots from "../fixtures/authorization-legacy-snapshots.json";
describe("common permission draft and model compatibility", () => {
  it("opens every existing shape without normalizing or generating a patch", () => {
    for (const sample of snapshots.cases) {
      expect(patchBaseline(sample.permissions, {}, {})).toEqual({});
      expect(previewBaseline(sample.permissions, {})).toEqual(
        baselinePermissions(sample.permissions),
      );
    }
  });
  it("keeps sparse changes and removes an edit that was undone", () => {
    const source = {
      can_view_order_amounts: true,
      can_view_costs: false,
      can_manage_purchasing: true,
    };
    const patch = patchBaseline(source, {}, { can_view_order_amounts: false });
    expect(patch).toEqual({ can_view_order_amounts: false });
    expect(
      patchBaseline(source, patch, { can_view_order_amounts: true }),
    ).toEqual({});
    expect(source.can_view_costs).toBe(false);
  });
  it("does not send display defaults when the person has no row yet", () => {
    expect(patchBaseline(null, {}, {})).toEqual({});
    expect(baselinePermissions(null).can_view_order_amounts).toBe(false);
    expect(baselinePermissions(null).can_view_formazione).toBe(false);
    expect(patchBaseline(null, {}, { can_view_order_amounts: true })).toEqual({
      can_view_order_amounts: true,
    });
  });
  it("previews the actual historical readonly normalization without mutating the source", () => {
    const source = {
      can_view_orders: true,
      can_edit_orders: true,
      can_manage_payments: true,
      can_edit_settings_orders: true,
      sola_lettura: false,
    };
    const next = previewBaseline(source, { sola_lettura: true });
    expect(next.can_view_orders).toBe(true);
    expect(next.can_edit_orders).toBe(false);
    expect(next.can_manage_payments).toBe(false);
    expect(next.can_edit_settings_orders).toBe(false);
    expect(source.can_edit_orders).toBe(true);
  });
  it("preserves specific action rules, scope lists and assignments while preparing a model", () => {
    const policy = {
      version: 1,
      actions: { "trasversale.1.6": { decision: "deny", scope: "company" } },
    };
    const source = {
      only_my_warehouse: true,
      only_assigned: true,
      visible_areas: ["tecnico"],
      pipeline_visibili: ["pipeline-retained"],
      action_permissions: policy,
    };
    const current = baselinePermissions(source),
      next = applyOfficeProfile(current, "amministrazione");
    const patch = baselineModelChanges(current, next);
    expect(patch).not.toHaveProperty("action_permissions");
    expect(patch).not.toHaveProperty("visible_areas");
    expect(patch).not.toHaveProperty("pipeline_visibili");
    expect(patch).not.toHaveProperty("only_my_warehouse");
    expect(patch).not.toHaveProperty("only_assigned");
    expect(source.action_permissions).toBe(policy);
  });
  it("rejects unknown and prototype keys or mismatched values", () => {
    for (const key of [
      "constructor",
      "password_reset_required",
      "unknown_field",
    ])
      expect(() => patchBaseline(null, {}, { [key]: true })).toThrow(
        /non riconosciuto/,
      );
    expect(() => patchBaseline(null, {}, { can_view_orders: "true" })).toThrow(
      /non valido/,
    );
  });
});
