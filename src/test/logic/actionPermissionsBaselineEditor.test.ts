import { derivedAfterSnapshot } from "../../../scripts/authorization/derived-after-snapshot.mjs";
import { describe, expect, it } from "vitest";
import {
  baselinePermissions,
  patchBaseline,
  previewBaseline,
  baselineModelChanges,
  baselineDetailedModeChanges,
  baselineModuleChanges,
  baselineReviewChanges,
} from "@/lib/authorization/baselineEditor";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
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
  it("keeps all 115 effective capabilities when separating view and edit on existing shapes", () => {
    for (const sample of snapshots.cases) {
      const current = baselinePermissions(sample.permissions);
      const changes = baselineDetailedModeChanges(current, true);
      expect(
        mapDbRowToPermissions({
          ...previewBaseline(sample.permissions, changes),
        }),
      ).toEqual({ ...derivedAfterSnapshot(sample.permissions), ...sample.expected });
      expect(changes).not.toHaveProperty("can_view_costs");
      expect(changes).not.toHaveProperty("visible_areas");
      expect(changes).not.toHaveProperty("pipeline_visibili");
    }
  });
  it("keeps the purchasing cost projection separate from a generic cost grant", () => {
    const source = {
      can_view_orders: true,
      can_edit_orders: true,
      can_manage_purchasing: true,
      can_view_costs: false,
    };
    const patch = baselineDetailedModeChanges(
      baselinePermissions(source),
      true,
    );
    expect(patch.can_edit_orders).toBeUndefined();
    expect(patch.can_view_costs).toBeUndefined();
    expect(patch.can_view_controllo_gestione).toBeUndefined();
    expect(
      mapDbRowToPermissions({ ...previewBaseline(source, patch) }),
    ).toEqual(mapDbRowToPermissions(source));
    const billing = {
      can_view_billing: true,
      can_view_controllo_gestione: false,
      permessi_dettagliati: false,
    };
    expect(
      baselineReviewChanges(
        billing,
        baselineDetailedModeChanges(baselinePermissions(billing), true),
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "can_view_controllo_gestione",
          preservesAccess: true,
        }),
      ]),
    );
  });
  it("shows restored edit rights before leaving detailed mode and all readonly effects", () => {
    const source = {
      permessi_dettagliati: true,
      can_view_orders: true,
      can_edit_orders: false,
      can_manage_payments: true,
    };
    const patch = baselineDetailedModeChanges(
      baselinePermissions(source),
      false,
    );
    expect(baselineReviewChanges(source, patch)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "can_edit_orders",
          before: false,
          after: true,
        }),
        expect.objectContaining({
          key: "permessi_dettagliati",
          before: true,
          after: false,
        }),
      ]),
    );
    expect(
      baselineReviewChanges(
        { ...source, can_edit_orders: true },
        { sola_lettura: true },
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "can_edit_orders",
          before: true,
          after: false,
        }),
        expect.objectContaining({
          key: "can_manage_payments",
          before: true,
          after: false,
        }),
      ]),
    );
  });
  it("removes a paired edit when hiding a module, and never enables unrelated actions", () => {
    expect(
      baselineModuleChanges("can_view_orders", "can_edit_orders", false),
    ).toEqual({ can_view_orders: false, can_edit_orders: false });
    expect(
      baselineModuleChanges("can_view_orders", "can_edit_orders", true),
    ).toEqual({ can_view_orders: true });
    expect(baselineModuleChanges("can_delete_orders", null, true)).toEqual({
      can_delete_orders: true,
    });
    expect(baselineReviewChanges({ can_edit_orders: true }, {})).toEqual([]);
  });
});
