import type { StaffPermissions } from "@/components/users/PermissionsDialog";
import {
  DEFAULT_PERMISSIONS,
  applyEditFollowsView,
  type BooleanPermissionKey,
} from "@/components/users/permissionsDefaults";
import { permissionChanges } from "@/lib/users/permissionChanges";

export type BaselinePatch = Record<string, boolean | string | null | string[]>;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Display defaults never become an automatic save/backfill. */
export function baselinePermissions(
  source: Record<string, unknown> | null,
  patch: BaselinePatch = {},
): StaffPermissions {
  return {
    ...DEFAULT_PERMISSIONS,
    can_view_formazione: false,
    can_view_order_amounts: source !== null,
    ...source,
    ...patch,
  } as StaffPermissions;
}
export function patchBaseline(
  source: Record<string, unknown> | null,
  current: BaselinePatch,
  changes: BaselinePatch,
): BaselinePatch {
  const next = { ...current };
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(DEFAULT_PERMISSIONS, key))
      throw new Error("Campo dei permessi non riconosciuto.");
    const example = (DEFAULT_PERMISSIONS as unknown as Record<string, unknown>)[
      key
    ];
    if (
      (typeof example === "boolean" && typeof value !== "boolean") ||
      (Array.isArray(example) &&
        (!Array.isArray(value) ||
          value.some((item) => typeof item !== "string"))) ||
      (example === null && value !== null && typeof value !== "string")
    )
      throw new Error("Valore dei permessi non valido.");
    const original = (
      baselinePermissions(source) as unknown as Record<string, unknown>
    )[key];
    if (same(original, value)) delete next[key];
    else next[key] = value;
  }
  return next;
}
/** Match the historical normalization only for a genuine coarse edit. */
export function previewBaseline(
  source: Record<string, unknown> | null,
  patch: BaselinePatch,
): StaffPermissions {
  const row = baselinePermissions(source, patch);
  if (!Object.keys(patch).length) return row;
  const next = applyEditFollowsView(row);
  next.can_edit_marketing =
    next.can_edit_marketing_contacts || next.can_edit_marketing_opportunities;
  return next;
}
export function baselineModelChanges(
  current: StaffPermissions,
  next: StaffPermissions,
): BaselinePatch {
  const changes: BaselinePatch = {};
  for (const key of Object.keys(
    DEFAULT_PERMISSIONS,
  ) as (keyof StaffPermissions)[]) {
    const value = next[key];
    if (value !== undefined && !same(current[key], value)) changes[key] = value;
  }
  return changes;
}

/** Switching the editor mode is not a request to revoke inherited writes. */
export function baselineDetailedModeChanges(
  current: StaffPermissions,
  enabled: boolean,
): BaselinePatch {
  if (!!current.permessi_dettagliati === enabled) return {};
  const next = {
    ...applyEditFollowsView(current),
    permessi_dettagliati: enabled,
  };
  if (enabled && !current.permessi_dettagliati) {
    // This is the one view derived from the old editor mode in the runtime
    // mapper. Use raw costs: purchasing must not become a generic cost grant.
    next.can_view_controllo_gestione = !!(
      current.can_view_controllo_gestione ||
      current.can_view_cruscotto ||
      current.can_view_billing ||
      current.can_view_costs
    );
  }
  return baselineModelChanges(current, next);
}

export function baselineModuleChanges(
  viewKey: BooleanPermissionKey,
  editKey: BooleanPermissionKey | null,
  value: boolean,
): BaselinePatch {
  return {
    [viewKey]: value,
    ...(!value && editKey ? { [editKey]: false } : {}),
  };
}

/** Include the effects of readonly/editor mode, not only the clicked switch. */
export function baselineReviewChanges(
  source: Record<string, unknown> | null,
  patch: BaselinePatch,
) {
  if (!Object.keys(patch).length) return [];
  const before = baselinePermissions(source),
    after = previewBaseline(source, patch);
  const effects = permissionChanges(before, after);
  const keys = new Set(effects.map((change) => change.key));
  return [
    ...effects,
    ...Object.keys(patch)
      .filter((key) => !keys.has(key))
      .map((key) => ({
        key,
        before: (before as unknown as Record<string, unknown>)[key],
        after: (after as unknown as Record<string, unknown>)[key],
      })),
  ].map((change) => ({
    ...change,
    preservesAccess:
      change.key === "can_view_controllo_gestione" &&
      !before.permessi_dettagliati &&
      !!after.permessi_dettagliati &&
      !!after.can_view_controllo_gestione &&
      !!(
        before.can_view_cruscotto ||
        before.can_view_billing ||
        before.can_view_costs
      ),
  }));
}
