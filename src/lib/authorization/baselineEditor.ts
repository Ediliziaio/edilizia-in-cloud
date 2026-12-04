import type { StaffPermissions } from "@/components/users/PermissionsDialog";
import {
  DEFAULT_PERMISSIONS,
  applyEditFollowsView,
} from "@/components/users/permissionsDefaults";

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
